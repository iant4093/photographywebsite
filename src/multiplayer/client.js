// Visitor-level client for the museum room: publishes the player's pose,
// keeps a snapshot timeline per remote visitor, converts shared timings
// between room and local clocks, and mirrors the room's wheelchair claims.
//
// Every message a client sends is billed on the hosted room, so poses go out
// only when someone would notice: while moving, when the path leaves the
// straight line receivers extrapolate (or poseMaxIntervalMs passes), and
// with nobody else in this world, about once a second just to keep the
// room's snapshot current. When the shared room goes away (resting, full,
// unreachable) the player carries on exactly as they were: their own seat
// stays theirs, everyone else fades out, and chairs others rode stay parked
// where they were last seen.
import { MUSEUM_AVATARS, museumAvatarForVisitor } from '../utils/museumAvatars'
import {
    addMuseumVisitorSample, createMuseumVisitorTimeline,
} from '../utils/museumVisitorMotion'
import { openMuseumConnection } from './connection.js'
import { MAX_HISTORY, TIMING, normalizePose } from './protocol.js'

const CLAIM_RETRY_MS = 800
const CLAIM_OFFLINE_GRANT_MS = 2500
const DENIED_MEMORY_MS = 2500
const PARK_RETRY_MS = 800
const SETTLE_RESEND_MS = 350
const PROP_REPEAT_MS = 300
const PROP_BURST = 4
// How long departing visitors take to fade out, and how soon after a rejoin
// arrivals fade in rather than pop up.
export const MUSEUM_VISITOR_FADE_MS = 700
const REJOIN_FADE_WINDOW_MS = 2500
// Room states in which this visitor explores alone.
const SOLO_STATUSES = new Set(['offline', 'resting', 'limited', 'full', 'incompatible', 'closed'])
// A pose within these of the straight-line guess from the last two sent
// samples tells receivers nothing new.
export const POSE_PREDICTION = Object.freeze({ position: 0.04, yaw: 0.05, height: 0.02, speed: 0.3, crouch: 0.05,
    wheelAngle: 0.4, turnAngle: 0.03 })

const angleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from))

// True when receivers extending `track` (the last two sent { at, pose }) in a
// straight line would already show `pose` at local time `at`.
export function museumPosePredictable(track, pose, at) {
    const alike = (a, b) => a.space === b.space && a.layout === b.layout
        && (a.wheelchair?.id ?? null) === (b.wheelchair?.id ?? null) && (a.seat ?? null) === (b.seat ?? null)
    const last = track.at(-1)
    if (!last || !alike(last.pose, pose)) return false
    // A sample from before boarding, sitting or a portal says nothing about the motion since.
    const before = track.length > 1 && alike(track.at(-2).pose, pose) ? track.at(-2) : null
    const span = before ? last.at - before.at : 0
    const ahead = span > 0 && span <= 1000 ? (at - last.at) / span : 0
    const extend = (from, to) => to + (ahead ? (to - from) * ahead : 0)
    const limit = POSE_PREDICTION
    const x = extend(before?.pose.x, last.pose.x)
    const z = extend(before?.pose.z, last.pose.z)
    const yaw = last.pose.yaw + (ahead ? angleDelta(before.pose.yaw, last.pose.yaw) * ahead : 0)
    const chair = pose.wheelchair
    return Math.hypot(x - pose.x, z - pose.z) < limit.position && Math.abs(angleDelta(yaw, pose.yaw)) < limit.yaw
        && Math.abs((last.pose.height ?? 0) - (pose.height ?? 0)) < limit.height
        && Math.abs((last.pose.speed ?? 0) - (pose.speed ?? 0)) < limit.speed
        && Math.abs((last.pose.crouch ?? 0) - (pose.crouch ?? 0)) < limit.crouch
        && (!chair || (Math.abs(extend(before?.pose.wheelchair.wheelAngle, last.pose.wheelchair.wheelAngle) - chair.wheelAngle) < limit.wheelAngle
            && Math.abs((last.pose.wheelchair.turnAngle ?? 0) - (chair.turnAngle ?? 0)) < limit.turnAngle))
}

function samePose(previous, next) {
    return previous?.space === next.space && previous.layout === next.layout
        && Math.abs(previous.x - next.x) < 0.002 && Math.abs(previous.z - next.z) < 0.002
        && Math.abs(previous.yaw - next.yaw) < 0.005 && Math.abs(previous.height - next.height) < 0.002
        && Math.abs(previous.speed - next.speed) < 0.05 && Math.abs((previous.crouch ?? 0) - (next.crouch ?? 0)) < 0.01
        && previous.wheelchair?.id === next.wheelchair?.id && (previous.seat ?? null) === (next.seat ?? null)
        && previous.emote?.id === next.emote?.id && previous.emote?.startedAt === next.emote?.startedAt
        && Math.abs((previous.wheelchair?.wheelAngle ?? 0) - (next.wheelchair?.wheelAngle ?? 0)) < 0.015
        && Math.abs((previous.wheelchair?.turnAngle ?? 0) - (next.wheelchair?.turnAngle ?? 0)) < 0.005
}

const placeOf = value => typeof value === 'string' ? { space: value, layout: '0' } : { space: value.space, layout: value.layout }
const samePlace = (a, b) => Boolean(a && b) && a.space === b.space && a.layout === b.layout
const avatarFor = (id, avatarId) => MUSEUM_AVATARS.find(avatar => avatar.id === avatarId) ?? museumAvatarForVisitor(id)

export function openMuseumRoom({
    url = 'local',
    simulate = null,
    avatarId = null,
    onRosterChange = () => {},
    requestFrames = () => {},
    onStatus = () => {},
    // Called with (here, others): the room's head count including this
    // visitor (every connection), and how many other visitors are exploring
    // now (null from rooms that do not say; see room.js exploringOthers).
    onPresence = () => {},
    // Called when the room's wheelchair table for the current place changes.
    onWheelchairs = () => {},
    // A join link: { room, invite }. The welcome then says where the visitor
    // holding that invite code is, reported once through
    // onFollow({ found, id?, space?, layout?, x?, z?, yaw?, room, requestedRoom?, status }).
    follow = null,
    onFollow = () => {},
    // Called with { id, prop, state?, restore? } when another visitor here
    // uses a prop, or (restore) with the state the room remembers for one.
    onProp = () => {},
    connect = openMuseumConnection,
    // Local monotonic time for snapshot timelines; Date.now() is the wall clock.
    monotonic = () => performance.now(),
    wallClock = () => Date.now(),
    timers = globalThis,
    events = typeof window === 'undefined' ? null : window,
} = {}) {
    let avatar = avatarId
    let place = null
    let latest = null
    let passage = null
    let arrival = null
    let publishedAt = -Infinity
    // How many visitors the room holds, in any world (from welcome, pong and
    // the room's presence updates).
    let roomCount = 1
    // Alone in the whole room: nobody would see a pose, so none are sent and
    // the link only gets an occasional keep-alive (see connection.js). The
    // room tells everyone when someone arrives, and this visitor wakes at once.
    const quiet = () => roomCount <= 1
    function presence(count, others = null) {
        const wasQuiet = quiet()
        roomCount = count
        onPresence(count, others ?? null)
        if (wasQuiet && !quiet() && connection?.open) {
            connection.wake?.()
            lastSentPose = null
            sendPose()
        }
    }
    // A join link answered with a stale position waits this long for a newer one.
    let followWait = null
    let lastStamp = 0
    let movedAt = -Infinity
    let recent = []
    let stamped = { key: null, t: 0 }
    let lastSentPose = null
    // Recently sent poses with local send times, for the straight-line guess.
    let track = []
    // The newest pose publish() did not send.
    let held = null
    let followPending = Boolean(follow?.invite)
    let solo = false
    let rejoinedAt = -Infinity
    let emoteCache = null
    let parkedSequence = 0
    let request = 0
    let ownChair = null
    let pendingPark = null
    // The room relays prop use (rooms from before it existed do not).
    let propsShared = false
    let propSends = []
    const propSentAt = new Map()
    const visitors = new Map()
    const removals = new Map()
    const chairs = new Map()
    const claims = new Map()

    let connection = null
    // Before the connection's own pagehide handler drops the link (which
    // leaves the world), so a rider's last position still goes out.
    events?.addEventListener('pagehide', reportRide)
    connection = connect({
        url,
        simulate,
        ...(follow?.room ? { room: follow.room } : {}),
        hello: () => ({ ...(avatar ? { avatar } : {}), ...(followPending ? { follow: follow.invite } : {}), props: true }),
        quiet: () => quiet() && !followWait,
        onStatus(status) {
            if (SOLO_STATUSES.has(status)) goSolo()
            if (status !== 'open') checkClaims()
            onStatus(status)
            // A join link that cannot reach its room ends here.
            if (followPending && SOLO_STATUSES.has(status)) answerFollow(null)
        },
        onMessage: receive,
    })
    const clock = connection.clock

    function refreshRoster() {
        onRosterChange([...visitors.values()])
        requestFrames()
    }

    function answerFollow(found) {
        followPending = false
        timers.clearTimeout(followWait)
        followWait = null
        onFollow({ ...(found ?? {}), found: Boolean(found?.space), room: connection?.room ?? follow.room ?? 1,
            ...(follow.room ? { requestedRoom: follow.room } : {}), status: connection?.status ?? null })
    }

    // Visitors others see leaving: shrink away over MUSEUM_VISITOR_FADE_MS.
    function fadeOut(id) {
        const visitor = visitors.get(id)
        if (!visitor || visitor.fadingSince != null) return
        visitor.fadingSince = monotonic()
        cancelRemoval(id)
        removals.set(id, timers.setTimeout(() => {
            removals.delete(id)
            if (visitors.get(id) === visitor && visitors.delete(id)) refreshRoster()
        }, MUSEUM_VISITOR_FADE_MS))
        requestFrames(Math.ceil(MUSEUM_VISITOR_FADE_MS / 16) + 2)
    }

    // The shared room is gone for now. The player's own state is all local and
    // carries on; a chair someone else rode stays where they were last seen.
    function goSolo() {
        if (solo) return
        solo = true
        let parked = false
        for (const [chair, entry] of chairs) {
            if (!entry.rider || entry.rider === connection?.id) continue
            const pose = visitors.get(entry.rider)?.pose
            const at = pose?.wheelchair?.id === chair ? { x: pose.x, z: pose.z, yaw: pose.yaw, wheelAngle: pose.wheelchair.wheelAngle,
                turnAngle: pose.wheelchair.turnAngle ?? 0 } : entry.park
            // Parked here only: a newer park version for the scene, while the
            // room's own news about this chair still wins after a rejoin.
            entry.rider = null
            entry.local = true
            if (at) entry.park = { ...at, seq: entry.seq + 1 }
            parked = true
        }
        for (const id of visitors.keys()) fadeOut(id)
        presence(1, 0)
        if (parked) notifyChairs()
    }

    function notifyChairs() {
        onWheelchairs(new Map(chairs))
        requestFrames()
    }

    const ready = () => connection.open && clock.synced

    function roomEmote(emote) {
        if (!emote) return null
        if (emoteCache?.id !== emote.id || emoteCache.local !== emote.startedAt) {
            emoteCache = { id: emote.id, local: emote.startedAt, room: clock.toRoom(emote.startedAt) }
        }
        return { id: emote.id, startedAt: emoteCache.room }
    }

    function wirePose(pose) {
        const wheelchair = pose.wheelchair && ownChair === pose.wheelchair.id ? pose.wheelchair : null
        return normalizePose({ ...pose, wheelchair, emote: roomEmote(pose.emote) })
    }

    function sendPose() {
        if (!latest || !ready()) return
        // Stamps stay strictly increasing so receivers never see two samples at one instant.
        const stamp = () => (lastStamp = Math.max(clock.stampNow(), lastStamp + 1))
        if (arrival && wallClock() - arrival.startedAt >= TIMING.arrivalMs) arrival = null
        if (passage) {
            const pose = wirePose(passage.pose)
            if (pose) connection.send({ type: 'passage', t: stamp(), paintingId: passage.paintingId, startedAt: clock.toRoom(passage.startedAt), pose })
        } else if (arrival && !arrival.sent) {
            const pose = wirePose(arrival.pose)
            if (pose) connection.send({ type: 'arrival', t: stamp(), paintingId: arrival.paintingId, startedAt: clock.toRoom(arrival.startedAt), pose })
            arrival.sent = true
        } else {
            const pose = wirePose(latest)
            if (!pose) return
            // A heartbeat repeats an unchanged pose with its original stamp: a
            // fresh stamp would claim a moving visitor paused there.
            const key = JSON.stringify(pose)
            const repeat = key === stamped.key
            const t = repeat ? stamped.t : stamp()
            stamped = { key, t }
            // Carry the last two samples so one or two lost packets are filled in by the next.
            const continuing = recent.filter(entry => samePlace(entry.pose, pose) && entry.pose.wheelchair?.id === pose.wheelchair?.id
                && entry.t < t && t - entry.t <= 1000)
            const history = continuing.slice(-MAX_HISTORY).map(({ t: at, pose: earlier }) => ({ t: at, x: earlier.x, z: earlier.z,
                yaw: earlier.yaw, height: earlier.height, speed: earlier.speed, ...(earlier.crouch ? { crouch: earlier.crouch } : {}),
                ...(earlier.wheelchair ? { wheelAngle: earlier.wheelchair.wheelAngle, turnAngle: earlier.wheelchair.turnAngle } : {}) }))
            connection.send({ type: 'pose', t, pose, ...(avatar ? { avatar } : {}), ...(history.length ? { history } : {}) })
            if (!repeat) recent = [...continuing.slice(-MAX_HISTORY + 1), { t, pose }]
            if (lastSentPose?.emote?.startedAt !== pose.emote?.startedAt || lastSentPose?.emote?.id !== pose.emote?.id) {
                connection.send({ type: 'emote', t, emote: pose.emote ?? null })
            }
            lastSentPose = pose
        }
        publishedAt = monotonic()
        track = [...track.slice(-1), { at: publishedAt, pose: latest }]
    }

    function resync() {
        lastSentPose = null
        if (arrival) arrival.sent = false
        sendPose()
        for (const [chair, claim] of claims) {
            if (claim.state === 'pending') sendClaim(chair, claim)
        }
        if (ownChair && claims.get(ownChair)?.state !== 'pending' && place) {
            // Reassert the seat; the room may have released it while we were away.
            const claim = { state: 'pending', req: 0, sentAt: 0, startedAt: monotonic(), resync: true }
            claims.set(ownChair, claim)
            sendClaim(ownChair, claim)
        }
        if (pendingPark) sendPark()
    }

    // Someone else is in this world (and not fading away).
    function company() {
        for (const visitor of visitors.values()) if (visitor.fadingSince == null) return true
        return false
    }

    function changePlace(next) {
        if (samePlace(place, next)) return
        place = next
        latest = null
        lastSentPose = null
        track = []
        held = null
        visitors.clear()
        removals.forEach(timer => timers.clearTimeout(timer))
        removals.clear()
        chairs.clear()
        claims.clear()
        refreshRoster()
        notifyChairs()
    }

    function visitorFor(id, avatarId) {
        let visitor = visitors.get(id)
        if (visitor?.fadingSince != null) {
            // Back before the fade finished: start a fresh timeline, fading in.
            cancelRemoval(id)
            visitors.delete(id)
            visitor = null
        }
        if (!visitor) {
            const time = monotonic()
            visitor = { id, avatarId, avatar: avatarFor(id, avatarId), pose: null, passage: null, arrival: null,
                receivedAt: time, timeline: createMuseumVisitorTimeline(), clock, fadingSince: null,
                fadeIn: time - rejoinedAt < REJOIN_FADE_WINDOW_MS ? time : null }
            visitors.set(id, visitor)
            return { visitor, added: true }
        }
        if (avatarId && avatarId !== visitor.avatarId) {
            visitor.avatarId = avatarId
            visitor.avatar = avatarFor(id, avatarId)
            return { visitor, added: true }
        }
        return { visitor, added: false }
    }

    // How far in the past this visitor is rendered, in real milliseconds.
    function renderLag(visitor) {
        const delay = visitor.timeline.delay ?? visitor.timeline.target
        if (delay == null) return 0
        return Math.max(0, Math.min(600, clock.roomNow() - (monotonic() - delay)))
    }

    function inPlace(pose) {
        return samePlace(place, pose)
    }

    function receivePose(message) {
        if (!inPlace(message.pose)) return
        const { visitor, added } = visitorFor(message.id, message.avatar)
        cancelRemoval(visitor.id)
        const receivedAt = monotonic()
        // The first pose may be the room's snapshot or a heartbeat of a visitor
        // standing still, stamped up to seconds ago. Measuring its age would
        // render this visitor that far in the past until the delay slews back.
        const first = !visitor.timeline.samples.length
        for (const entry of message.history ?? []) {
            const { t, wheelAngle, turnAngle, ...fields } = entry
            const earlier = { ...message.pose, crouch: 0, ...fields }
            if (!earlier.crouch) delete earlier.crouch
            if (earlier.wheelchair) earlier.wheelchair = { ...earlier.wheelchair, wheelAngle, turnAngle }
            if (earlier.emote && earlier.emote.startedAt > t) delete earlier.emote
            // Only a lost sample is new here, and it is timed by when it became
            // available: playing out behind lost packets too keeps the buffer
            // from running dry (and extrapolating past turns) on a lossy link.
            addMuseumVisitorSample(visitor.timeline, t, earlier, receivedAt, { measure: !first })
        }
        const accepted = addMuseumVisitorSample(visitor.timeline, message.t, message.pose, receivedAt, { measure: !first })
        visitor.receivedAt = monotonic()
        if (accepted) {
            visitor.pose = visitor.timeline.samples.at(-1).pose
            if (visitor.passage && message.t > visitor.passage.t) visitor.passage = null
        }
        if (added) refreshRoster()
        requestFrames(message.pose.emote ? 90 : message.pose.wheelchair ? 12 : 6)
    }

    function receiveCrossing(message) {
        if (!inPlace(message.pose)) return
        const { visitor, added } = visitorFor(message.id, message.avatar)
        cancelRemoval(visitor.id)
        const pose = { ...message.pose }
        delete pose.emote
        const startedAt = clock.toLocal(message.startedAt) + renderLag(visitor)
        const crossing = { paintingId: message.paintingId, pose, startedAt, t: message.t }
        if (message.type === 'passage') {
            visitor.passage = crossing
            visitor.arrival = null
        } else {
            visitor.arrival = crossing
            visitor.passage = null
            addMuseumVisitorSample(visitor.timeline, message.t, pose, monotonic())
            visitor.pose = visitor.timeline.samples.at(-1).pose
        }
        visitor.pose ??= pose
        visitor.receivedAt = monotonic()
        if (added) refreshRoster()
        requestFrames(90)
    }

    function cancelRemoval(id) {
        if (!removals.has(id)) return
        timers.clearTimeout(removals.get(id))
        removals.delete(id)
    }

    function receiveLeave(id) {
        const visitor = visitors.get(id)
        if (!visitor) return
        // Let a departing traveller finish disappearing into the painting.
        const remaining = visitor.passage ? visitor.passage.startedAt + TIMING.passageMs + 200 - wallClock() : 0
        if (remaining > 0) {
            cancelRemoval(id)
            removals.set(id, timers.setTimeout(() => {
                removals.delete(id)
                if (visitors.delete(id)) refreshRoster()
            }, remaining))
            return
        }
        // Fade rather than vanish. A quick reconnect (a network blip, a resumed
        // laptop) brings the same visitor straight back out of the fade.
        fadeOut(id)
    }

    function receiveEmote(message) {
        const visitor = visitors.get(message.id)
        if (!visitor) return
        for (const sample of visitor.timeline.samples) {
            if (sample.t < message.t) continue
            sample.pose = { ...sample.pose }
            if (message.emote) sample.pose.emote = message.emote
            else delete sample.pose.emote
        }
        visitor.pose = visitor.timeline.samples.at(-1)?.pose ?? visitor.pose
        requestFrames(90)
    }

    function chairEntry(chair) {
        let entry = chairs.get(chair)
        if (!entry) {
            entry = { chair, rider: null, park: null, seq: 0 }
            chairs.set(chair, entry)
        }
        return entry
    }

    // Chair news can arrive out of order; seq says which is newest.
    function fresh(chair, seq) {
        const entry = chairEntry(chair)
        if (seq <= entry.seq) return null
        entry.seq = seq
        return entry
    }

    function applyPark(message) {
        const entry = fresh(message.chair, message.seq)
        if (!entry) return false
        entry.rider = null
        entry.park = { x: message.x, z: message.z, yaw: message.yaw, wheelAngle: message.wheelAngle,
            turnAngle: message.turnAngle, seq: message.seq }
        return true
    }

    function grant(chair) {
        claims.set(chair, { state: 'granted', at: monotonic() })
        ownChair = chair
    }

    function revoke(chair) {
        if (ownChair !== chair) return
        ownChair = null
        claims.set(chair, { state: 'revoked', at: monotonic() })
    }

    function receiveChairs(list) {
        if (!list) return
        let changed = false
        for (const item of list) {
            const entry = fresh(item.chair, item.seq ?? 0)
            if (!entry) continue
            changed = true
            entry.rider = item.rider
            if (item.x != null && (!entry.park || item.seq > entry.park.seq)) {
                entry.park = { x: item.x, z: item.z, yaw: item.yaw, wheelAngle: item.wheelAngle, turnAngle: item.turnAngle, seq: item.seq }
            }
            const claim = claims.get(item.chair)
            if (ownChair === item.chair && item.rider !== connection.id && claim?.state !== 'pending' && !pendingPark) {
                if (item.rider) revoke(item.chair)
                else resync()
            } else if (item.rider === connection.id && ownChair !== item.chair && pendingPark?.chair !== item.chair) {
                if (claim?.state === 'pending' && (claim.wanted || claim.resync)) grant(item.chair)
                // A grant arrived after we gave up waiting: hand the chair back where it stands.
                else releaseUnwanted(item.chair)
            }
        }
        if (changed) notifyChairs()
    }

    function receive(message) {
        switch (message.type) {
            case 'welcome':
                if (solo) rejoinedAt = monotonic()
                solo = false
                propsShared = message.props === true
                for (const entry of chairs.values()) {
                    if (!entry.local) continue
                    entry.local = false
                    entry.seq = 0
                }
                resync()
                receiveChairs(message.chairs)
                if (message.here !== undefined) presence(message.here, message.others)
                if (followPending) {
                    const found = message.follow ?? null
                    followPending = false
                    // A friend who was quiet is being woken: their next pose comes as `followed`.
                    if (found?.space && found.fresh === false) followWait = timers.setTimeout(() => answerFollow(found), TIMING.followWaitMs)
                    else answerFollow(found)
                }
                return
            case 'presence':
                presence(message.here, message.others)
                return
            case 'followed':
                if (followWait) answerFollow(message.follow)
                return
            case 'alive':
                return
            case 'pong':
                if (message.here !== undefined) presence(message.here, message.others)
                if (place) receiveChairs(message.chairs)
                if (latest && !lastSentPose && ready()) sendPose()
                checkClaims()
                return
            case 'pose':
                receivePose(message)
                return
            case 'passage':
            case 'arrival':
                receiveCrossing(message)
                return
            case 'emote':
                receiveEmote(message)
                return
            case 'leave':
                receiveLeave(message.id)
                return
            case 'prop':
                if (place && message.id !== connection.id) onProp(message)
                return
            case 'chair-grant': {
                if (!inPlace(message)) return
                const entry = fresh(message.chair, message.seq)
                if (!entry) return
                entry.rider = message.rider
                const claim = claims.get(message.chair)
                if (message.rider === connection.id) {
                    if (claim?.state === 'pending' && (claim.resync || claim.wanted)) grant(message.chair)
                    else if (ownChair !== message.chair) releaseUnwanted(message.chair)
                } else if (claim?.state === 'pending' && !claim.resync) {
                    claims.set(message.chair, { state: 'denied', rider: message.rider, at: monotonic() })
                } else revoke(message.chair)
                notifyChairs()
                return
            }
            case 'chair-deny': {
                const claim = claims.get(message.chair)
                if (claim?.state === 'pending' && claim.req === message.req) {
                    // Not in that place on the room yet (our pose is still in flight): retry.
                    if (message.reason === 'elsewhere') claim.sentAt = monotonic()
                    else if (claim.resync) revoke(message.chair)
                    else claims.set(message.chair, { state: 'denied', rider: message.rider ?? null, at: monotonic() })
                    if (message.rider) chairEntry(message.chair).rider = message.rider
                    notifyChairs()
                } else if (pendingPark?.req === message.req) pendingPark = null
                return
            }
            case 'chair-park': {
                if (!inPlace(message)) return
                // The answer to this visitor's own release: the chair stays
                // exactly where they left it here, whatever the room rounded.
                const own = message.req != null && pendingPark?.req === message.req && pendingPark.chair === message.chair
                    ? pendingPark.pose : null
                if (message.req != null && pendingPark?.req === message.req) pendingPark = null
                if (!applyPark(own ? { ...message, ...own } : message)) return
                if (ownChair === message.chair && message.req == null && claims.get(message.chair)?.state !== 'pending') {
                    revoke(message.chair)
                }
                notifyChairs()
                return
            }
        }
    }

    function sendClaim(chair, claim) {
        if (!place || !connection.open) return
        request += 1
        claim.req = request
        claim.sentAt = monotonic()
        connection.send({ type: 'chair-claim', req: request, chair, ...place })
    }

    function sendPark() {
        if (!pendingPark || !connection.open || !samePlace(place, pendingPark.place)) return
        pendingPark.sentAt = monotonic()
        connection.send({ type: 'chair-park', req: pendingPark.req, chair: pendingPark.chair, ...pendingPark.place, ...pendingPark.pose })
    }

    function releaseUnwanted(chair) {
        const entry = chairs.get(chair)
        const pose = entry?.park ?? (latest ? { x: latest.x, z: latest.z, yaw: latest.yaw, wheelAngle: 0, turnAngle: 0 } : null)
        if (pose) release(chair, pose)
    }

    // The room parks a chair near where it last saw the rider, and a rider
    // nobody watches sends poses seldom (alone in the room, none at all).
    // Tell it where the ride ended before getting up, so the chair stays there.
    function finishRide(chair, at) {
        const base = held ?? latest
        if (ownChair !== chair || passage || !base || !samePlace(base, place) || !ready()) return
        const sent = lastSentPose
        if (sent?.wheelchair?.id === chair && Math.hypot(sent.x - at.x, sent.z - at.z) < POSE_PREDICTION.position
            && Math.abs(angleDelta(sent.yaw, at.yaw)) < POSE_PREDICTION.yaw) return
        latest = { ...base, x: at.x, z: at.z, yaw: at.yaw, speed: 0,
            wheelchair: { id: chair, wheelAngle: at.wheelAngle, turnAngle: at.turnAngle } }
        held = null
        sendPose()
    }

    function release(chair, { x, z, yaw, wheelAngle = 0, turnAngle = 0 }) {
        if (!place) return
        finishRide(chair, { x, z, yaw, wheelAngle, turnAngle })
        if (ownChair === chair) ownChair = null
        claims.delete(chair)
        request += 1
        pendingPark = { req: request, chair, place, pose: { x, z, yaw, wheelAngle, turnAngle }, sentAt: 0 }
        sendPark()
    }

    // Retries lost claims/releases and grants locally when no room is reachable.
    function checkClaims() {
        if (!connection) return
        const time = monotonic()
        const offline = !connection.open
        for (const [chair, claim] of claims) {
            if (claim.state === 'pending') {
                if (offline && time - claim.startedAt >= CLAIM_OFFLINE_GRANT_MS) {
                    claims.set(chair, { state: 'granted', at: time, local: true })
                    ownChair = chair
                } else if (!offline && time - claim.sentAt >= CLAIM_RETRY_MS) sendClaim(chair, claim)
            } else if ((claim.state === 'denied' || claim.state === 'revoked') && time - claim.at > DENIED_MEMORY_MS) claims.delete(chair)
        }
        if (pendingPark && !offline && time - pendingPark.sentAt >= PARK_RETRY_MS) sendPark()
    }

    const retryTimer = timers.setInterval(checkClaims, 250)
    // Standing still with company: repeat the pose now and then so receivers
    // keep this visitor. With others in the room but none seen here, repeat
    // it more slowly in case a first pose went missing. Alone, nobody would see it.
    const heartbeat = timers.setInterval(() => {
        const every = company() ? TIMING.heartbeatMs : roomCount > 1 ? TIMING.discoveryHeartbeatMs : Infinity
        if (monotonic() - publishedAt >= every - 100) sendPose()
        const oldest = monotonic() - TIMING.visitorExpiryMs
        for (const [id, visitor] of visitors) if (visitor.receivedAt < oldest) fadeOut(id)
    }, 1000)

    // Leaving the world (or the page) while riding parks the chair where the
    // room last saw this visitor: make that where they are.
    function reportRide() {
        const newest = held ?? latest
        const seat = !passage && newest?.wheelchair
        if (seat && ownChair === seat.id && connection?.open) {
            finishRide(seat.id, { x: newest.x, z: newest.z, yaw: newest.yaw, wheelAngle: seat.wheelAngle, turnAngle: seat.turnAngle })
        }
    }

    function leave() {
        if (!latest && !passage) return
        reportRide()
        latest = null
        passage = null
        arrival = null
        lastSentPose = null
        if (connection.open) connection.send({ type: 'leave' })
    }
    events?.addEventListener('pagehide', leave)
    let hiddenLeave = null
    function onVisibility() {
        timers.clearTimeout(hiddenLeave)
        hiddenLeave = events.document.hidden ? timers.setTimeout(leave, TIMING.hiddenLeaveMs) : null
    }
    events?.document?.addEventListener('visibilitychange', onVisibility)

    const wheelchairs = {
        // Starts (or continues) a claim. Returns 'granted' | 'pending' | 'denied'.
        claim(chair) {
            const existing = claims.get(chair)
            if (ownChair === chair) return 'granted'
            // A refusal stands while that rider still holds the chair.
            if (existing?.state === 'pending' || (existing?.state === 'denied' && chairs.get(chair)?.rider)) {
                existing.wanted = true
                return existing.state
            }
            const offlineRoom = SOLO_STATUSES.has(connection.status)
            if (offlineRoom || !place) {
                ownChair = chair
                claims.set(chair, { state: 'granted', at: monotonic(), local: true })
                return 'granted'
            }
            // Boarding again supersedes a release the room has not confirmed:
            // retrying it after this claim would park the chair under its rider.
            if (pendingPark?.chair === chair) pendingPark = null
            const claim = { state: 'pending', req: 0, sentAt: -Infinity, startedAt: monotonic(), wanted: true }
            claims.set(chair, claim)
            sendClaim(chair, claim)
            return 'pending'
        },
        // { state: 'granted' | 'pending' | 'denied' | 'revoked' | null, rider }
        status(chair) {
            if (ownChair === chair) return { state: 'granted', rider: connection.id }
            const claim = claims.get(chair)
            return { state: claim?.state ?? null, rider: claim?.rider ?? chairs.get(chair)?.rider ?? null }
        },
        // Gives up a pending claim; a grant that still arrives is handed back.
        cancel(chair) {
            const claim = claims.get(chair)
            if (claim?.state === 'pending') claim.wanted = false
            if (ownChair === chair) releaseUnwanted(chair)
            else if (claim?.state !== 'pending') claims.delete(chair)
        },
        release,
        riders() {
            const riders = new Map()
            for (const [chair, entry] of chairs) if (entry.rider && entry.rider !== connection.id) riders.set(chair, entry.rider)
            return riders
        },
        parked() {
            return [...chairs.values()].filter(entry => entry.park && !entry.rider).map(entry => ({ id: entry.chair, ...entry.park }))
        },
    }

    return {
        connection,
        wheelchairs,
        get visitors() { return [...visitors.values()] },
        // Contract aliases for wheelchairs.claim / wheelchairs.release.
        claimWheelchair: chair => wheelchairs.claim(chair),
        releaseWheelchair: (chair, parkedAt) => release(chair, parkedAt),
        get id() { return connection.id },
        // This visitor's own join-link code.
        get invite() { return connection.invite ?? null },
        get status() { return connection.status },
        // Hosted room index and count (1 and 1 for the local room).
        get room() { return connection.room ?? 1 },
        get rooms() { return connection.rooms ?? 1 },
        get restingUntil() { return connection.restingUntil ?? null },
        setAvatar(id) {
            if (id === avatar) return
            avatar = id
            lastSentPose = null
            sendPose()
        },
        // place: a space string or { space, layout } from the client's built world.
        publish(where, { x, z, yaw, height, speed, crouch = 0, seat = null, wheelchair, parkedWheelchair, emote }) {
            const next = placeOf(where)
            changePlace(next)
            if (parkedWheelchair && parkedWheelchair.sequence > parkedSequence) {
                parkedSequence = parkedWheelchair.sequence
                release(parkedWheelchair.id, parkedWheelchair)
            }
            const riding = wheelchair && ownChair === wheelchair.id
            if (wheelchair && !riding && !claims.has(wheelchair.id)) wheelchairs.claim(wheelchair.id)
            const pose = { ...next, x, z, yaw, height, speed: speed < 0.05 ? 0 : speed, ...(crouch > 0.005 ? { crouch } : {}),
                ...(seat ? { seat } : {}), ...(wheelchair ? { wheelchair } : {}), ...(emote ? { emote } : {}) }
            if (!normalizePose({ ...pose, emote: null })) return
            if (quiet() && !passage) {
                // Alone in the room: keep the newest pose for when someone arrives, and
                // tell the room only where (world) and on what (seat, chair) this visitor is.
                const moved = !lastSentPose || !samePlace(lastSentPose, pose) || (lastSentPose.seat ?? null) !== seat
                    || (lastSentPose.wheelchair?.id ?? null) !== (riding ? wheelchair.id : null)
                if (arrival && !samePlace(arrival.pose, next)) arrival = null
                latest = pose
                if (moved) sendPose()
                return
            }
            const changed = latest?.wheelchair?.id !== wheelchair?.id || (latest?.seat ?? null) !== seat || latest?.emote?.startedAt !== emote?.startedAt
                || latest?.emote?.id !== emote?.id || (latest?.crouch > 0) !== (pose.crouch > 0)
            const time = monotonic()
            const watched = company()
            const minimum = !watched ? TIMING.soloPoseIntervalMs : wheelchair ? TIMING.ridePoseIntervalMs : TIMING.poseIntervalMs
            const hold = () => {
                held = pose
                return undefined
            }
            if (!passage && !changed && time - publishedAt < minimum) return hold()
            const still = samePose(latest, pose)
            if (!still) movedAt = time
            // Repeat the resting pose a few times after moving so a lost
            // final packet cannot leave others extrapolating past the stop.
            if (!passage && still && lastSentPose && time - movedAt > SETTLE_RESEND_MS) return
            // Moving in a straight line: receivers already draw this.
            if (!passage && !changed && !still && watched && lastSentPose
                && time - publishedAt < (wheelchair ? TIMING.rideMaxIntervalMs : TIMING.poseMaxIntervalMs)
                && museumPosePredictable(track, pose, time)) return hold()
            // Receivers cannot blend across a seat change, an emote or a crouch:
            // they hold the last sample and then jump. Send where this visitor
            // really was a frame ago first, so that jump stays a frame long.
            if (changed && watched && held && samePlace(held, pose) && lastSentPose && !samePose(latest, held)) {
                latest = held
                sendPose()
            }
            held = null
            passage = null
            if (arrival && !samePlace(arrival.pose, next)) arrival = null
            latest = pose
            sendPose()
        },
        idle() {
            if (passage || !latest || (!latest.height && !latest.speed && !latest.emote)) return
            latest = { ...latest, height: 0, speed: 0 }
            delete latest.emote
            sendPose()
        },
        beginPassage(where, paintingId) {
            if (passage || !latest || !samePlace(latest, placeOf(where))) return
            arrival = null
            const pose = { ...latest }
            delete pose.emote
            passage = { paintingId, pose, startedAt: wallClock() }
            sendPose()
        },
        finishPassage(where, paintingId, { x, z, yaw }) {
            const next = placeOf(where)
            const pose = { ...next, x, z, yaw, height: 0, speed: 0 }
            if (!normalizePose(pose)) return
            changePlace(next)
            passage = null
            latest = pose
            arrival = { paintingId, pose, startedAt: wallClock(), sent: false }
            sendPose()
        },
        // This visitor used a prop in the world it is in. Props left changed
        // (`state`) are told to the room even when nobody else is here, so
        // it can show visitors who come later; a mere ring or honk is not.
        useProp(prop, state) {
            if (!propsShared || !place || !latest || !connection.open) return false
            const lasting = Number.isSafeInteger(state)
            if (!lasting && (quiet() || !company())) return false
            const time = monotonic()
            // Mashing a key: one message per prop per PROP_REPEAT_MS, at most
            // PROP_BURST in any second (the room allows 18/s for everything).
            if (!lasting && time - (propSentAt.get(prop) ?? -Infinity) < PROP_REPEAT_MS) return false
            propSends = propSends.filter(at => time - at < 1000)
            if (propSends.length >= PROP_BURST) return false
            propSends.push(time)
            propSentAt.set(prop, time)
            if (propSentAt.size > 64) propSentAt.delete(propSentAt.keys().next().value)
            connection.send({ type: 'prop', prop, ...(lasting ? { state } : {}) })
            return true
        },
        leave,
        close() {
            leave()
            // Closing the page's own room is not the room going away: nothing to fade.
            solo = true
            timers.clearInterval(retryTimer)
            timers.clearInterval(heartbeat)
            removals.forEach(timer => timers.clearTimeout(timer))
            events?.removeEventListener('pagehide', leave)
            events?.removeEventListener('pagehide', reportRide)
            events?.document?.removeEventListener('visibilitychange', onVisibility)
            timers.clearTimeout(hiddenLeave)
            connection.close()
        },
    }
}
