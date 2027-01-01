// Authoritative room core shared by the in-browser local room and the
// Cloudflare Durable Object. Transport-agnostic: a peer is any object with
// send(text) and close(code, reason), for example a WebSocket.
import {
    CHAIR_ID, CLOSE_CODES, INVITE, LIMITS, PROTOCOL_VERSION, RATE_LIMIT, TIMING, TOKEN, VISITOR_ID, AVATAR_ID,
    MIN_PROTOCOL_VERSION, createRateLimiter, decodeMessage, encodeMessage, isSupportedProtocolVersion,
    normalizeChairState, normalizePose,
} from './protocol.js'

const ATTACHMENT_VERSION = 1
const DROP_WINDOW_MS = 10000
// How far from where the room last saw its rider a chair may be parked, plus
// what a chair covers at top speed since that pose (a rider with nobody
// watching sends poses seldom, or not at all while alone in the room).
const PARK_REACH = 6

function randomString(length, random) {
    const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz'
    let text = ''
    for (let index = 0; index < length; index += 1) text += alphabet[Math.floor(random() * alphabet.length) % alphabet.length]
    return text
}

function defaultRandom() {
    const values = new Uint32Array(1)
    globalThis.crypto.getRandomValues(values)
    return values[0] / 2 ** 32
}

const worldKey = ({ space, layout }) => `${space}\n${layout}`
const round3 = value => Math.round(value * 1000) / 1000

// What a modified client may claim about its own movement. Positions are
// client-reported and the room has no walls, but within one world nobody
// moves faster than the game lets them: a 5.3 m/s sprint (griddy and jumps
// are slower) or a 16 m/s chair boost, plus 1 m/s of body separation.
// Distance is budgeted against the sender's own stamps (which may not run
// ahead of the room, nor backwards), so jittery delivery is not penalised.
// `slack` covers sitting down, standing up and boarding (the camera snaps to
// the seat). While poses keep coming at most `burstSeconds` of unused
// allowance may be spent at once; after a silence, the whole silence's worth.
// Entering a world, a portal arrival, a (re)connect and a join-link placement
// open a `settleMs` window in which the first position is taken as given.
export const MOVEMENT = Object.freeze({ walkSpeed: 7, rideSpeed: 17.5, slack: 1.5, burstSeconds: 0.5, settleMs: 2500 })

export function createMuseumRoom({
    now = () => Date.now(),
    maxVisitors = 12,
    idleTimeoutMs = TIMING.idleTimeoutMs,
    // A visitor alone in the room may be quiet (see TIMING.quietAliveMs).
    loneIdleTimeoutMs = TIMING.loneIdleTimeoutMs,
    pendingTimeoutMs = TIMING.pendingTimeoutMs,
    random = defaultRandom,
    // Hosted rooms in this deployment, told to clients so a full room sends them to the next.
    rooms = 1,
    // Called with (peer, attachment) whenever a peer's restorable state
    // changes, so a hibernating host can persist it (serializeAttachment).
    persist = null,
} = {}) {
    const peers = new Map()
    const ids = new Map()
    const worlds = new Map()
    let lastSeq = 0

    function nextSeq() {
        lastSeq = Math.max(now(), lastSeq + 1)
        return lastSeq
    }

    function send(peer, message) {
        try {
            peer.send(encodeMessage(message, 'room'))
        } catch {
            // A closed socket reports its own close event; the host then calls disconnect.
        }
    }

    function close(peer, code, reason) {
        try {
            peer.close(code, reason)
        } catch {
            // Already closed.
        }
    }

    function getWorld(key, create = true) {
        let world = worlds.get(key)
        if (!world && create) {
            const [space, layout] = key.split('\n')
            // props: id -> state for props left changed (kept in memory only:
            // after the hosted room hibernates they are back as built).
            world = { space, layout, chairs: new Map(), props: new Map(), touchedAt: now() }
            worlds.set(key, world)
            evictWorlds()
        }
        if (world) world.touchedAt = now()
        return world
    }

    function evictWorlds() {
        if (worlds.size <= LIMITS.maxSpaces) return
        const occupied = new Set([...peers.values()].map(state => state.world))
        const idle = [...worlds.entries()].filter(([key]) => !occupied.has(key))
            .sort((a, b) => a[1].touchedAt - b[1].touchedAt)
        for (const [key] of idle.slice(0, worlds.size - LIMITS.maxSpaces)) worlds.delete(key)
    }

    function chairTable(key) {
        const world = worlds.get(key)
        if (!world) return []
        return [...world.chairs.values()].slice(0, LIMITS.maxChairsPerSpace).map(entry => ({ ...entry }))
    }

    function attachment(state) {
        const world = state.world ? worlds.get(state.world) : null
        return {
            v: ATTACHMENT_VERSION,
            id: state.id,
            token: state.token,
            invite: state.invite,
            avatar: state.avatar,
            version: state.version,
            ...(state.props ? { props: true } : {}),
            world: world ? [world.space, world.layout] : null,
            pose: state.pose,
            riding: state.riding,
            chairs: world ? chairTable(state.world).filter(entry => entry.x != null)
                .map(entry => ({ ...entry, rider: null })) : [],
        }
    }

    function persistPeer(peer) {
        const state = peers.get(peer)
        if (!persist || !state?.welcomed) return
        state.persistedAt = now()
        persist(peer, attachment(state))
    }

    function persistWorld(key) {
        for (const [peer, state] of peers) if (state.welcomed && state.world === key) persistPeer(peer)
    }

    function welcomedPeers(key, except = null) {
        const list = []
        for (const [peer, state] of peers) {
            if (peer !== except && state.welcomed && state.world === key) list.push([peer, state])
        }
        return list
    }

    function broadcast(key, message, except = null) {
        for (const [peer] of welcomedPeers(key, except)) send(peer, message)
    }

    // Prop news goes only to clients that said they draw it: an older
    // client would take an unknown message for a broken link.
    function broadcastProp(key, message, except) {
        for (const [peer, other] of welcomedPeers(key, except)) if (other.props) send(peer, message)
    }

    function parkChair(state, key, entry, position) {
        Object.assign(entry, position, { rider: null, seq: nextSeq() })
        if (state.riding === entry.chair) state.riding = null
        const world = worlds.get(key)
        return { type: 'chair-park', chair: entry.chair, space: world.space, layout: world.layout,
            x: entry.x, z: entry.z, yaw: entry.yaw, wheelAngle: entry.wheelAngle, turnAngle: entry.turnAngle, seq: entry.seq }
    }

    // Leaves the chair where the rider was last seen (disconnect, space change).
    function releaseRiddenChair(peer, state) {
        if (!state.riding || !state.world) return
        const entry = worlds.get(state.world)?.chairs.get(state.riding)
        state.riding = null
        if (!entry) return
        const pose = state.pose
        const position = pose
            ? { x: pose.x, z: pose.z, yaw: pose.yaw, wheelAngle: pose.wheelchair?.wheelAngle ?? entry.wheelAngle ?? 0,
                turnAngle: pose.wheelchair?.turnAngle ?? entry.turnAngle ?? 0 }
            : entry.x != null ? { x: entry.x, z: entry.z, yaw: entry.yaw, wheelAngle: entry.wheelAngle, turnAngle: entry.turnAngle } : null
        if (!position) {
            entry.rider = null
            entry.seq = nextSeq()
            return
        }
        broadcast(state.world, { ...parkChair(state, state.world, entry, position), by: state.id }, peer)
    }

    function leaveWorld(peer, state) {
        if (!state.world) return
        const key = state.world
        releaseRiddenChair(peer, state)
        broadcast(key, { type: 'leave', id: state.id }, peer)
        state.world = null
        state.passage = null
        persistWorld(key)
    }

    function sendSnapshot(peer, state) {
        const time = now()
        for (const [, other] of welcomedPeers(state.world, peer)) {
            if (!other.pose) continue
            const passage = other.passage && time - other.passage.startedAt < TIMING.passageMs ? other.passage : null
            send(peer, passage
                ? { type: 'passage', id: other.id, avatar: other.avatar ?? undefined, t: other.t, ...passage }
                : { type: 'pose', id: other.id, avatar: other.avatar ?? undefined, t: other.t, pose: other.pose })
        }
        const world = worlds.get(state.world)
        if (state.props) {
            for (const [prop, value] of world?.props ?? []) send(peer, { type: 'prop', prop, state: value, restore: true })
        }
        for (const entry of world?.chairs.values() ?? []) {
            if (entry.rider) {
                send(peer, { type: 'chair-grant', chair: entry.chair, rider: entry.rider, space: world.space, layout: world.layout, seq: entry.seq })
            }
            else if (entry.x != null) {
                send(peer, { type: 'chair-park', chair: entry.chair, space: world.space, layout: world.layout,
                    x: entry.x, z: entry.z, yaw: entry.yaw, wheelAngle: entry.wheelAngle, turnAngle: entry.turnAngle, seq: entry.seq })
            }
        }
    }

    function enterWorld(peer, state, pose) {
        const key = worldKey(pose)
        if (state.world === key) return false
        const arriving = !state.world
        leaveWorld(peer, state)
        state.world = key
        getWorld(key)
        sendSnapshot(peer, state)
        // Someone started exploring: everyone's count of who is here changes.
        if (arriving) announce()
        return true
    }

    function roomTime(value, time, maxAge) {
        return value > time + TIMING.maxFutureMs || value < time - maxAge ? time : value
    }

    function acceptPose(state, pose, time) {
        if (pose.wheelchair && state.riding !== pose.wheelchair.id) {
            delete pose.wheelchair
            pose.speed = Math.min(pose.speed, LIMITS.walkSpeed)
        }
        // One sitter per bench seat: whoever sat first keeps it.
        if (pose.seat) {
            for (const other of peers.values()) {
                if (other !== state && other.welcomed && other.world === state.world && other.pose?.seat === pose.seat) {
                    delete pose.seat
                    break
                }
            }
        }
        if (pose.emote) {
            pose.emote.startedAt = Math.max(time - TIMING.maxEmoteAgeMs, Math.min(pose.emote.startedAt, time + TIMING.maxFutureMs))
        }
        return pose
    }

    // Stamps never run backwards: interpolation would replay old positions.
    function stampOf(state, value, time) {
        const t = roomTime(value, time, TIMING.maxPoseAgeMs)
        return t < state.t ? Math.max(time, state.t + 1) : t
    }

    // Clamps a pose that moved further than the game allows since the last
    // one in this world. Returns true when it did.
    function checkMovement(state, pose, t, time) {
        const anchor = state.anchor
        const fast = Boolean(pose.wheelchair || anchor?.riding)
        const speed = fast ? MOVEMENT.rideSpeed : MOVEMENT.walkSpeed
        let credit = MOVEMENT.slack + speed * MOVEMENT.burstSeconds
        let clamped = false
        if (anchor && anchor.world === state.world && time >= state.freeUntil) {
            // Unused allowance does not pile up while poses keep coming, but a
            // visitor who sent nothing for a while (alone, so quiet) may have
            // walked on at up to top speed meanwhile.
            const elapsed = Math.max(0, t - anchor.t) / 1000
            credit = Math.min(MOVEMENT.slack + speed * Math.max(MOVEMENT.burstSeconds, elapsed), anchor.credit + speed * elapsed)
            const distance = Math.hypot(pose.x - anchor.x, pose.z - anchor.z)
            if (distance > credit) {
                const scale = credit / distance
                pose.x = round3(anchor.x + (pose.x - anchor.x) * scale)
                pose.z = round3(anchor.z + (pose.z - anchor.z) * scale)
                clamped = true
                credit = 0
            } else credit -= distance
        }
        state.anchor = { world: state.world, x: pose.x, z: pose.z, t, riding: Boolean(pose.wheelchair), credit }
        return clamped
    }

    // Earlier samples riding along must fit the same budget, or none are relayed.
    function plausibleHistory(history, pose, t, riding) {
        const speed = riding ? MOVEMENT.rideSpeed : MOVEMENT.walkSpeed
        return history.every(entry => Math.hypot(entry.x - pose.x, entry.z - pose.z) <= MOVEMENT.slack + speed * (t - entry.t) / 1000)
    }

    function settle(state, time) {
        state.anchor = null
        state.freeUntil = time + MOVEMENT.settleMs
    }

    function deny(peer, message, reason, rider) {
        send(peer, { type: 'chair-deny', chair: message.chair, req: message.req, reason, ...(rider ? { rider } : {}) })
    }

    function sendError(peer, state, code, time) {
        if (time - state.errorAt < 1000) return
        state.errorAt = time
        send(peer, { type: 'error', code })
    }

    function handleHello(peer, state, message, time) {
        if (!isSupportedProtocolVersion(message.version)) {
            send(peer, { type: 'incompatible', version: PROTOCOL_VERSION, minVersion: MIN_PROTOCOL_VERSION })
            peers.delete(peer)
            close(peer, CLOSE_CODES.incompatible, 'incompatible')
            return
        }
        const resume = message.resume
        let previousPeer = resume ? ids.get(resume.id) : null
        let previous = previousPeer ? peers.get(previousPeer) : null
        if (previous && previous.token === resume.token && message.reload) {
            // The same visitor's page reloaded before its old socket was seen
            // closing: that session is over (its seat is left where it was),
            // and this one takes its place rather than adding a visitor.
            drop(previousPeer, previous)
            close(previousPeer, CLOSE_CODES.replaced, 'replaced')
            previousPeer = previous = null
        }
        if (previous && previous.token === resume.token) {
            // The same visitor reconnected before its old socket was noticed closing.
            Object.assign(state, previous, { limiter: state.limiter, connectedAt: state.connectedAt, lastSeen: time, dropped: 0, errorAt: -Infinity })
            peers.delete(previousPeer)
            close(previousPeer, CLOSE_CODES.replaced, 'replaced')
        } else {
            if (visitorCount() >= maxVisitors) {
                send(peer, { type: 'full', maxVisitors, ...(rooms > 1 ? { rooms } : {}) })
                peers.delete(peer)
                close(peer, CLOSE_CODES.full, 'full')
                return
            }
            // After a room restart the old id is free again; keep it so others see the same visitor.
            state.id = resume && !ids.has(resume.id) ? resume.id : newId()
            state.token = resume && state.id === resume.id ? resume.token : randomString(20, random)
        }
        state.invite ??= randomString(12, random)
        state.version = message.version
        state.avatar = message.avatar ?? state.avatar ?? null
        state.props = message.props === true
        state.welcomed = true
        // A reconnecting visitor may have walked on while away.
        settle(state, time)
        ids.set(state.id, peer)
        const resumed = Boolean(previous && previous.token === resume.token)
        send(peer, { type: 'welcome', version: PROTOCOL_VERSION, id: state.id, token: state.token, now: time,
            maxVisitors, here: visitorCount(), others: exploringOthers(state, time), ...(rooms > 1 ? { rooms } : {}), invite: state.invite,
            resumed, props: true,
            ...(state.world ? { chairs: chairTable(state.world) } : {}),
            ...(message.follow ? { follow: whereIs(message.follow, state, peer, time) } : {}) })
        if (state.world) sendSnapshot(peer, state)
        persistPeer(peer)
        // A newcomer changes the head count: tell everyone, waking quiet visitors.
        if (!resumed) announce()
    }

    // Outgoing messages are free, so every visitor hears each change at once.
    // `here` counts every connection (quiet clients wake when it passes one);
    // `others` only those exploring now, for the visitor count people see.
    function announce() {
        const here = visitorCount()
        const time = now()
        for (const [peer, state] of peers) {
            if (state.welcomed) send(peer, { type: 'presence', here, others: exploringOthers(state, time) })
        }
    }

    // Other visitors in a world who were heard from lately. A tab in the
    // background leaves its world, and a link that dropped without closing
    // goes silent long before the idle sweep: neither is anyone's company.
    function exploringOthers(self, time) {
        let count = 0
        for (const state of peers.values()) {
            if (state !== self && state.welcomed && state.world && time - state.lastSeen <= TIMING.visitorExpiryMs) count += 1
        }
        return count
    }

    // A join link's target, found by the invite code only that visitor was
    // told: where they last stood, { id } before they step into a world, or
    // {} when nobody in this room holds the code.
    // A target that has been quiet (alone, so not sending poses) is woken by
    // the presence update; its next pose within followWaitMs goes on to the
    // joiner as `followed`, so the joiner lands where the friend really is.
    function whereIs(invite, joiner, joinerPeer, time) {
        let target = null
        for (const state of peers.values()) if (state.welcomed && state.invite === invite && state !== joiner) target = state
        if (!target) return {}
        const pose = target.world ? target.pose : null
        if (!pose) return { id: target.id }
        const fresh = time - target.poseAt <= TIMING.followFreshMs
        if (!fresh) target.followers = [...(target.followers ?? []), { peer: joinerPeer, until: time + TIMING.followWaitMs * 2 }]
        return { id: target.id, space: pose.space, layout: pose.layout, x: pose.x, z: pose.z, yaw: pose.yaw, ...(fresh ? {} : { fresh: false }) }
    }

    function tellFollowers(state, time) {
        state.poseAt = time
        if (!state.followers) return
        for (const { peer, until } of state.followers) {
            if (until < time || !peers.get(peer)?.welcomed || !state.world || !state.pose) continue
            const { space, layout, x, z, yaw } = state.pose
            send(peer, { type: 'followed', follow: { id: state.id, space, layout, x, z, yaw } })
        }
        state.followers = null
    }

    function newId() {
        let id
        do id = `v${randomString(10, random)}`
        while (ids.has(id))
        return id
    }

    function handle(peer, state, message, time) {
        const relay = (key, body) => broadcast(key, { ...body, id: state.id, ...(state.avatar ? { avatar: state.avatar } : {}) }, peer)
        switch (message.type) {
            case 'pose': {
                if (message.avatar) state.avatar = message.avatar
                const changed = enterWorld(peer, state, message.pose)
                if (changed) state.anchor = null
                state.passage = null
                const seated = Boolean(message.pose.wheelchair)
                state.pose = acceptPose(state, message.pose, time)
                state.t = stampOf(state, message.t, time)
                const clamped = checkMovement(state, state.pose, state.t, time)
                // Earlier samples only make sense against the sender's own clock and seat.
                const history = !clamped && state.t === message.t && seated === Boolean(state.pose.wheelchair) && message.history
                    && plausibleHistory(message.history, state.pose, state.t, seated) ? message.history : undefined
                relay(state.world, { type: 'pose', t: state.t, pose: state.pose, ...(history ? { history } : {}) })
                tellFollowers(state, time)
                if (changed || time - state.persistedAt >= 1000) persistPeer(peer)
                return
            }
            case 'passage':
            case 'arrival': {
                // An arrival is a portal into another world, where the visitor
                // may stand anywhere; within the same world it is just a move.
                const crossed = message.type === 'arrival' && enterWorld(peer, state, message.pose)
                if (message.type === 'passage' && state.world !== worldKey(message.pose)) return
                const startedAt = Math.min(time, roomTime(message.startedAt, time, TIMING.maxPassageAgeMs))
                const body = { paintingId: message.paintingId, startedAt, pose: acceptPose(state, message.pose, time) }
                state.t = stampOf(state, message.t, time)
                if (crossed) settle(state, time)
                checkMovement(state, body.pose, state.t, time)
                state.pose = body.pose
                state.passage = message.type === 'passage' ? body : null
                relay(state.world, { type: message.type, t: state.t, ...body })
                tellFollowers(state, time)
                persistPeer(peer)
                return
            }
            case 'emote': {
                if (!state.world || !state.pose) return
                const emote = message.emote ? acceptPose(state, { emote: message.emote }, time).emote : null
                if (emote) state.pose.emote = emote
                else delete state.pose.emote
                relay(state.world, { type: 'emote', t: roomTime(message.t, time, TIMING.maxPoseAgeMs), emote })
                return
            }
            case 'prop': {
                if (!state.world) return
                if (message.state != null) {
                    const props = getWorld(state.world).props
                    // Newest last; made-up ids must not grow the table without end.
                    props.delete(message.prop)
                    props.set(message.prop, message.state)
                    if (props.size > LIMITS.maxPropsPerSpace) props.delete(props.keys().next().value)
                }
                broadcastProp(state.world, { type: 'prop', id: state.id, prop: message.prop,
                    ...(message.state != null ? { state: message.state } : {}) }, peer)
                return
            }
            case 'leave': {
                const left = Boolean(state.world)
                leaveWorld(peer, state)
                state.pose = null
                persistPeer(peer)
                if (left) announce()
                return
            }
            case 'alive':
                // The hosted room answers this itself without waking; the
                // in-browser room (and a room that has not set that up) here.
                send(peer, { type: 'alive' })
                return
            case 'ping':
                // The head count lets the entry panel show who is here before this
                // visitor starts publishing and receives their poses.
                send(peer, { type: 'pong', n: message.n, t: message.t, now: time, here: visitorCount(), others: exploringOthers(state, time),
                    ...(state.world ? { chairs: chairTable(state.world) } : {}) })
                return
            case 'chair-claim': {
                const key = worldKey(message)
                if (state.world !== key) return deny(peer, message, 'elsewhere')
                const world = getWorld(key)
                let entry = world.chairs.get(message.chair)
                if (!entry) {
                    if (world.chairs.size >= LIMITS.maxChairsPerSpace) {
                        // Claims on made-up chair ids must not lock the real ones out:
                        // forget the chair nobody rides that changed longest ago.
                        const idle = [...world.chairs.values()].filter(other => !other.rider).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))[0]
                        if (!idle) return deny(peer, message, 'unknown')
                        world.chairs.delete(idle.chair)
                    }
                    entry = { chair: message.chair, rider: null }
                    world.chairs.set(message.chair, entry)
                }
                if (entry.rider && entry.rider !== state.id) return deny(peer, message, 'taken', entry.rider)
                if (state.riding && state.riding !== message.chair) releaseRiddenChair(peer, state)
                entry.rider = state.id
                entry.seq = nextSeq()
                state.riding = message.chair
                const grant = { type: 'chair-grant', chair: message.chair, rider: state.id, space: world.space, layout: world.layout,
                    seq: entry.seq }
                send(peer, { ...grant, req: message.req })
                broadcast(key, grant, peer)
                persistWorld(key)
                return
            }
            case 'chair-park': {
                const key = worldKey(message)
                const world = worlds.get(key)
                const entry = state.world === key ? world?.chairs.get(message.chair) : null
                if (entry && entry.rider === state.id) {
                    let { x, z } = message
                    const pose = state.pose
                    const reach = PARK_REACH + MOVEMENT.rideSpeed * Math.max(0, time - state.poseAt) / 1000
                    if (pose && Math.hypot(x - pose.x, z - pose.z) > reach) ({ x, z } = pose)
                    const park = parkChair(state, key, entry, { x, z, yaw: message.yaw,
                        wheelAngle: message.wheelAngle, turnAngle: message.turnAngle })
                    state.lastPark = { chair: message.chair, req: message.req }
                    send(peer, { ...park, req: message.req })
                    broadcast(key, { ...park, by: state.id }, peer)
                    persistWorld(key)
                } else if (entry && entry.x != null && state.lastPark?.chair === message.chair && state.lastPark.req === message.req) {
                    // A retried release whose acknowledgement was lost.
                    send(peer, { type: 'chair-park', chair: entry.chair, space: world.space, layout: world.layout, x: entry.x, z: entry.z,
                        yaw: entry.yaw, wheelAngle: entry.wheelAngle, turnAngle: entry.turnAngle, seq: entry.seq, req: message.req })
                } else deny(peer, message, 'not-rider', entry?.rider ?? undefined)
                return
            }
            default:
                sendError(peer, state, 'unexpected', time)
        }
    }

    function createState(time) {
        return { id: null, token: null, invite: null, avatar: null, version: null, welcomed: false, world: null, pose: null, t: time,
            anchor: null, freeUntil: time + MOVEMENT.settleMs, poseAt: -Infinity, followers: null,
            passage: null, riding: null, lastPark: null, props: false, connectedAt: time, lastSeen: time, persistedAt: -Infinity,
            limiter: createRateLimiter(time), dropped: 0, droppedSince: time, errorAt: -Infinity }
    }

    function connect(peer, helloText) {
        if (!peers.has(peer)) peers.set(peer, createState(now()))
        if (helloText != null) receive(peer, helloText)
    }

    function receive(peer, text) {
        const time = now()
        let state = peers.get(peer)
        if (!state) {
            state = createState(time)
            peers.set(peer, state)
        }
        state.lastSeen = time
        if (!state.limiter.take(time)) {
            if (time - state.droppedSince > DROP_WINDOW_MS) {
                state.dropped = 0
                state.droppedSince = time
            }
            state.dropped += 1
            if (state.dropped >= RATE_LIMIT.closeAfterDropped) {
                disconnect(peer)
                close(peer, CLOSE_CODES.rateLimited, 'rate limited')
            } else sendError(peer, state, 'rate-limited', time)
            return
        }
        const message = decodeMessage(text, 'client')
        if (!message) {
            sendError(peer, state, 'invalid', time)
            return
        }
        if (!state.welcomed) {
            if (message.type === 'hello') handleHello(peer, state, message, time)
            // The admin dashboard asks whether the room answers and how many are in, without joining.
            else if (message.type === 'ping') send(peer, { type: 'presence', here: visitorCount() })
            else sendError(peer, state, 'hello-required', time)
            return
        }
        if (message.type === 'hello') {
            // A retried hello whose welcome was lost: answer it again.
            send(peer, { type: 'welcome', version: PROTOCOL_VERSION, id: state.id, token: state.token, now: time,
                maxVisitors, resumed: true, invite: state.invite, props: true, ...(state.world ? { chairs: chairTable(state.world) } : {}) })
            return
        }
        handle(peer, state, message, time)
    }

    function drop(peer, state) {
        peers.delete(peer)
        if (!state.welcomed) return false
        leaveWorld(peer, state)
        if (ids.get(state.id) === peer) ids.delete(state.id)
        return true
    }

    function disconnect(peer) {
        const state = peers.get(peer)
        if (state && drop(peer, state)) announce()
    }

    // Activity the host saw without the room core: an auto-answered `alive`.
    function touch(peer, time) {
        const state = peers.get(peer)
        if (state && time > state.lastSeen) state.lastSeen = time
    }

    function serialize(peer) {
        const state = peers.get(peer)
        return state?.welcomed ? attachment(state) : null
    }

    // Rebuilds a peer after the host was evicted from memory. Returns false
    // when the attachment is unusable; the host should then close the socket.
    function restore(peer, saved) {
        if (!saved || saved.v !== ATTACHMENT_VERSION || typeof saved.id !== 'string' || !VISITOR_ID.test(saved.id)
            || typeof saved.token !== 'string' || !TOKEN.test(saved.token) || !isSupportedProtocolVersion(saved.version)
            || (saved.avatar != null && (typeof saved.avatar !== 'string' || !AVATAR_ID.test(saved.avatar)))) return false
        const existing = ids.get(saved.id)
        if (existing && existing !== peer) return false
        const time = now()
        const state = createState(time)
        Object.assign(state, { id: saved.id, token: saved.token, avatar: saved.avatar ?? null, version: saved.version, welcomed: true,
            props: saved.props === true,
            invite: typeof saved.invite === 'string' && INVITE.test(saved.invite) ? saved.invite : randomString(12, random) })
        if (Array.isArray(saved.world) && saved.world.length === 2) {
            const world = { space: saved.world[0], layout: saved.world[1] }
            const pose = saved.pose ? normalizePose(saved.pose) : null
            if (normalizePose({ ...world, x: 0, z: 0, yaw: 0 })) {
                state.world = worldKey(world)
                state.pose = pose && worldKey(pose) === state.world ? pose : null
                const restored = getWorld(state.world)
                for (const item of Array.isArray(saved.chairs) ? saved.chairs.slice(0, LIMITS.maxChairsPerSpace) : []) {
                    const entry = normalizeChairState(item)
                    if (!entry || entry.x == null) continue
                    const current = restored.chairs.get(entry.chair)
                    if (!current) {
                        if (restored.chairs.size < LIMITS.maxChairsPerSpace) restored.chairs.set(entry.chair, { ...entry, rider: null })
                    } else if (current.seq == null || entry.seq > current.seq) Object.assign(current, { ...entry, rider: current.rider })
                    lastSeq = Math.max(lastSeq, entry.seq)
                }
                if (typeof saved.riding === 'string' && CHAIR_ID.test(saved.riding)) {
                    let entry = restored.chairs.get(saved.riding)
                    if (!entry && restored.chairs.size < LIMITS.maxChairsPerSpace) {
                        entry = { chair: saved.riding, rider: null }
                        restored.chairs.set(saved.riding, entry)
                    }
                    if (entry && !entry.rider) {
                        entry.rider = state.id
                        entry.seq = nextSeq()
                        state.riding = saved.riding
                    }
                }
            }
        }
        peers.set(peer, state)
        ids.set(state.id, peer)
        return true
    }

    function visitorCount() {
        let count = 0
        for (const state of peers.values()) if (state.welcomed) count += 1
        return count
    }

    function sweep(time = now()) {
        // Alone in the room a visitor may be quiet for long spells.
        const idle = visitorCount() > 1 ? idleTimeoutMs : Math.max(idleTimeoutMs, loneIdleTimeoutMs)
        let next = null
        for (const [peer, state] of [...peers]) {
            const deadline = state.welcomed ? state.lastSeen + idle : state.connectedAt + pendingTimeoutMs
            if (deadline <= time) {
                disconnect(peer)
                close(peer, state.welcomed ? CLOSE_CODES.idle : CLOSE_CODES.invalid, state.welcomed ? 'idle' : 'hello timeout')
            } else next = next == null ? deadline : Math.min(next, deadline)
        }
        return next
    }

    return {
        connect,
        receive,
        disconnect,
        serialize,
        restore,
        sweep,
        touch,
        get visitorCount() {
            return visitorCount()
        },
    }
}
