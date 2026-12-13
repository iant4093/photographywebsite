// Wire protocol for the shared museum room. Pure ESM: no DOM, no Cloudflare
// APIs, no imports from the renderer. The browser client, the in-browser
// local room and the Cloudflare Durable Object all validate with this module.
//
// Every message is one JSON object with a string `type`. Times named `t`,
// `now` or `startedAt` are ROOM time: milliseconds on the room's clock. The
// one exception is ping/pong `t`, which echoes the client's own clock.

export const PROTOCOL_VERSION = 1
// The room accepts the current version and the one before it so a deploy can
// roll out while older tabs are still open. Version 0 never existed.
export const MIN_PROTOCOL_VERSION = Math.max(1, PROTOCOL_VERSION - 1)

export const MAX_MESSAGE_BYTES = 2048

export const RATE_LIMIT = Object.freeze({
    // Sustained messages per second per peer, with a short burst allowance.
    // The most a real client sends is a pose every ridePoseIntervalMs (15/s)
    // while steering a chair, plus a ping (1/s while syncing) and the odd
    // emote or chair message: about 17/s. A reconnect's resync is a burst.
    messagesPerSecond: 18,
    burst: 30,
    // A peer still flooding after this many dropped messages (within 10 s)
    // is disconnected, and the hosted room counts it against its address.
    closeAfterDropped: 40,
})

export const CLOSE_CODES = Object.freeze({
    idle: 4000,
    full: 4001,
    incompatible: 4002,
    invalid: 4003,
    replaced: 4004,
    rateLimited: 4008,
    // The hosted room is resting until the next UTC day to stay inside its
    // free daily allowance. A `resting` message with the time comes first.
    resting: 4013,
    // This network address used its share of the free day: solo until `until`.
    limited: 4014,
    // Sent by the hosted room when one network address has too many sockets open.
    addressLimit: 4029,
})

// Every incoming message is billed (20 to one request) on the hosted room, so
// clients send only what others need to see. See client.js for how these are used.
export const TIMING = Object.freeze({
    // While moving: at most this often, and at least this often when the
    // path bends away from where receivers would extrapolate it.
    poseIntervalMs: 100,
    poseMaxIntervalMs: 200,
    ridePoseIntervalMs: 66,
    rideMaxIntervalMs: 133,
    // Nobody else in this world renders the pose; it only keeps the room's
    // snapshot (for newcomers and join links) roughly current.
    soloPoseIntervalMs: 1000,
    // Standing still with company: repeat the pose so receivers keep the visitor.
    heartbeatMs: 3000,
    // Others are in the room but none seen in this world yet: their first
    // pose, or ours to them, may have been lost. Repeat ours now and then so a
    // still visitor is found without anyone having to move.
    discoveryHeartbeatMs: 5000,
    // Pings sync the clock quickly at first, then only prove the link is alive.
    pingIntervalMs: 1000,
    syncedPingIntervalMs: 5000,
    syncedAfterPings: 6,
    visitorExpiryMs: 12000,
    // A tab in the background soon gets its timers throttled to once a
    // minute, too rarely to keep others seeing it. Leave cleanly instead,
    // and come back with the next pose once the tab is in front again.
    hiddenLeaveMs: 45000,
    helloTimeoutMs: 3000,
    pendingTimeoutMs: 10000,
    idleTimeoutMs: 30000,
    // Alone in the whole room a client goes quiet: no poses, no pings, just
    // an `alive` every quietAliveMs, which the hosted room answers without
    // waking (WebSocket auto-response). The room then sweeps a lone visitor
    // only after loneIdleTimeoutMs, so its alarm barely runs either, and the
    // client gives up on a silent link after quietSilenceMs.
    quietAliveMs: 60000,
    quietSilenceMs: 150000,
    loneIdleTimeoutMs: 600000,
    // A join link's target that has been quiet is woken by the presence
    // update; the room passes its next pose on to the joiner this long after.
    followFreshMs: 3000,
    followWaitMs: 1500,
    passageMs: 1080,
    arrivalMs: 950,
    // Room-time stamps may run slightly ahead while a client's clock estimate settles.
    maxFutureMs: 1000,
    maxPoseAgeMs: 2000,
    maxPassageAgeMs: 1080 + 4000,
    // Looping dances can run for a long time; their start stays meaningful.
    maxEmoteAgeMs: 60 * 60 * 1000,
})

export const LIMITS = Object.freeze({
    coordinate: 5000,
    jumpHeight: 0.48,
    walkSpeed: 8,
    rideSpeed: 17,
    wheelAngle: 1e7,
    turnAngle: 64,
    maxChairsPerSpace: 4,
    maxSpaces: 64,
    // Hosted rooms 1..maxRooms (`?room=` on the room URL); visitors fill the lowest with space.
    maxRooms: 4,
    // Props whose state (a lantern out, a chest open) the room remembers per world.
    maxPropsPerSpace: 24,
    maxPropState: 255,
})

// Mirrors MUSEUM_EMOTES ids (src/utils/museumEmotes.js); a unit test keeps them in sync.
export const EMOTE_IDS = Object.freeze(['wave', 'laugh', 'point', 'clap', 'backflip', 'worm', 'griddy', 'renegade'])
const EMOTES = new Set(EMOTE_IDS)

export const CLIENT_MESSAGE_TYPES = Object.freeze([
    'hello', 'pose', 'passage', 'arrival', 'emote', 'leave', 'ping', 'chair-claim', 'chair-park', 'alive', 'prop',
])
export const ROOM_MESSAGE_TYPES = Object.freeze([
    'welcome', 'pose', 'passage', 'arrival', 'emote', 'leave', 'pong',
    'chair-grant', 'chair-deny', 'chair-park', 'full', 'incompatible', 'error', 'resting',
    'alive', 'presence', 'followed', 'prop',
])
// A quiet client's keep-alive, answered with the same text. Exact strings:
// the hosted room answers it by auto-response, without waking.
export const ALIVE_TEXT = '{"type":"alive"}'
export const MESSAGE_TYPES = Object.freeze([...new Set([...CLIENT_MESSAGE_TYPES, ...ROOM_MESSAGE_TYPES])])

export const VISITOR_ID = /^v[0-9a-z]{8,16}$/
export const TOKEN = /^[0-9a-z]{16,32}$/
// A visitor's join-link code. Only that visitor is told it, so knowing
// someone's visitor id (every pose carries it) never reveals where they go.
export const INVITE = /^[0-9a-z]{12}$/
export const CHAIR_ID = /^wheelchair-[1-9]\d?$/
export const AVATAR_ID = /^[a-z][a-z0-9-]{0,31}$/
export const SPACE = /^[\x21-\x7e]{1,128}$/
export const LAYOUT = /^[0-9a-z]{1,24}$/
const PAINTING = /^[\x20-\x7e]{1,128}$/
// A usable prop in a world (a bell, a lantern): the id its scene registers.
export const PROP_ID = /^[\x21-\x7e]{1,96}$/
const ERROR_CODE = /^[a-z][a-z-]{0,31}$/
const DENY_REASONS = new Set(['taken', 'elsewhere', 'not-rider', 'unknown'])

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const finite = value => typeof value === 'number' && Number.isFinite(value)
const safeInteger = value => Number.isSafeInteger(value) && value >= 0
const matches = (pattern, value) => typeof value === 'string' && pattern.test(value)
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const round = (value, places) => {
    const scale = 10 ** places
    const rounded = Math.round(value * scale) / scale
    return Object.is(rounded, -0) ? 0 : rounded
}
const wrapAngle = value => Math.atan2(Math.sin(value), Math.cos(value))

function byteLength(text) {
    // Fast path: no UTF-16 unit expands beyond three UTF-8 bytes.
    if (text.length * 3 <= MAX_MESSAGE_BYTES) return text.length
    return new TextEncoder().encode(text).length
}

export function normalizeEmote(value) {
    if (!isObject(value) || !EMOTES.has(value.id) || !safeInteger(value.startedAt)) return null
    return { id: value.id, startedAt: value.startedAt }
}

export function normalizeWheelchair(value) {
    if (!isObject(value) || !matches(CHAIR_ID, value.id) || !finite(value.wheelAngle)
        || Math.abs(value.wheelAngle) > LIMITS.wheelAngle) return null
    const turnAngle = value.turnAngle ?? 0
    if (!finite(turnAngle) || Math.abs(turnAngle) > LIMITS.turnAngle) return null
    return { id: value.id, wheelAngle: round(value.wheelAngle, 3), turnAngle: round(turnAngle, 4) }
}

// Returns a canonical pose (rounded and clamped) or null. Speeds and heights
// are clamped instead of rejected so harmless float overshoot is not fatal.
// A bench seat: `<bench id>:<side l|r><slot>` (see museumBenchSeats).
const BENCH_SEAT = /^[A-Za-z0-9_-]{1,80}:[lr]\d{1,2}$/

export function normalizePose(value) {
    if (!isObject(value) || !matches(SPACE, value.space) || !matches(LAYOUT, value.layout)) return null
    const { x, z, yaw, height = 0, speed = 0, crouch = 0 } = value
    if (![x, z, yaw, height, speed, crouch].every(finite)) return null
    if (Math.abs(x) > LIMITS.coordinate || Math.abs(z) > LIMITS.coordinate) return null
    const wheelchair = value.wheelchair == null ? null : normalizeWheelchair(value.wheelchair)
    if (value.wheelchair != null && !wheelchair) return null
    const emote = value.emote == null ? null : normalizeEmote(value.emote)
    if (value.emote != null && !emote) return null
    if (value.seat != null && (typeof value.seat !== 'string' || !BENCH_SEAT.test(value.seat))) return null
    // Sitting on a bench: still, grounded and upright. A wheelchair wins.
    const seat = wheelchair ? null : value.seat ?? null
    const pose = {
        space: value.space,
        layout: value.layout,
        x: round(x, 3),
        z: round(z, 3),
        yaw: round(wrapAngle(yaw), 4),
        height: wheelchair || seat ? 0 : round(clamp(height, 0, LIMITS.jumpHeight + 0.01), 3),
        speed: seat ? 0 : round(clamp(speed, 0, wheelchair ? LIMITS.rideSpeed : LIMITS.walkSpeed), 2),
    }
    // 0 standing to 1 fully crouched. Omitted when standing, and older
    // clients that do not know the field simply see the visitor stand.
    const crouched = wheelchair || seat ? 0 : round(clamp(crouch, 0, 1), 2)
    if (crouched > 0) pose.crouch = crouched
    if (seat) pose.seat = seat
    if (wheelchair) pose.wheelchair = wheelchair
    if (emote) pose.emote = emote
    return pose
}

// Up to MAX_HISTORY earlier samples ride along with each pose so a lost
// packet is recovered by the next one. Same place and seat as the pose,
// strictly older than it, oldest first.
export const MAX_HISTORY = 2

export function normalizeHistory(value, t, pose) {
    if (!Array.isArray(value) || value.length > MAX_HISTORY) return null
    const history = []
    let previous = -Infinity
    for (const item of value) {
        if (!isObject(item) || !safeInteger(item.t) || item.t <= previous || item.t >= t || t - item.t > 1000) return null
        const sample = normalizePose({ ...pose, ...item, crouch: item.crouch ?? 0, emote: null, wheelchair: pose.wheelchair
            ? { id: pose.wheelchair.id, wheelAngle: item.wheelAngle ?? pose.wheelchair.wheelAngle, turnAngle: item.turnAngle ?? 0 } : null })
        if (!sample) return null
        const entry = { t: item.t, x: sample.x, z: sample.z, yaw: sample.yaw, height: sample.height, speed: sample.speed,
            ...(sample.crouch ? { crouch: sample.crouch } : {}) }
        if (sample.wheelchair) Object.assign(entry, { wheelAngle: sample.wheelchair.wheelAngle, turnAngle: sample.wheelchair.turnAngle })
        history.push(entry)
        previous = item.t
    }
    return history
}

function normalizeChairPark(value) {
    const { x, z, yaw, wheelAngle = 0, turnAngle = 0 } = value
    if (![x, z, yaw, wheelAngle, turnAngle].every(finite)) return null
    if (Math.abs(x) > LIMITS.coordinate || Math.abs(z) > LIMITS.coordinate
        || Math.abs(wheelAngle) > LIMITS.wheelAngle || Math.abs(turnAngle) > LIMITS.turnAngle) return null
    return { x: round(x, 3), z: round(z, 3), yaw: round(wrapAngle(yaw), 4),
        wheelAngle: round(wheelAngle, 3), turnAngle: round(turnAngle, 4) }
}

function worldOf(value) {
    return matches(SPACE, value.space) && matches(LAYOUT, value.layout) ? { space: value.space, layout: value.layout } : null
}

// Chair table entry used in welcome/pong snapshots.
export function normalizeChairState(value) {
    if (!isObject(value) || !matches(CHAIR_ID, value.chair)) return null
    if (value.rider != null && !matches(VISITOR_ID, value.rider)) return null
    // seq orders every change to a chair (grant or park) so a client can
    // drop stale news that arrives late.
    if (value.seq != null && !safeInteger(value.seq)) return null
    const entry = { chair: value.chair, rider: value.rider ?? null }
    if (value.seq != null) entry.seq = value.seq
    if (value.x != null) {
        const parked = normalizeChairPark(value)
        if (!parked || entry.seq == null) return null
        Object.assign(entry, parked)
    }
    return entry
}

function normalizeChairList(value) {
    if (value == null) return undefined
    if (!Array.isArray(value) || value.length > LIMITS.maxChairsPerSpace) return null
    const list = value.map(normalizeChairState)
    return list.every(Boolean) ? list : null
}

const CLIENT = {
    hello(value) {
        if (!safeInteger(value.version) || value.version > 0xffff) return null
        const message = { type: 'hello', version: value.version }
        if (value.avatar != null) {
            if (!matches(AVATAR_ID, value.avatar)) return null
            message.avatar = value.avatar
        }
        if (value.resume != null) {
            if (!isObject(value.resume) || !matches(VISITOR_ID, value.resume.id) || !matches(TOKEN, value.resume.token)) return null
            message.resume = { id: value.resume.id, token: value.resume.token }
        }
        // A join link: ask where this visitor is. Older rooms ignore it.
        if (value.follow != null) {
            if (!matches(INVITE, value.follow)) return null
            message.follow = value.follow
        }
        // This client draws other visitors' prop use. Older rooms ignore it.
        if (value.props === true) message.props = true
        // A reloaded page resuming its visitor: it holds no seat or place any
        // more, so the session it replaces leaves. Older rooms ignore it.
        if (value.reload === true) message.reload = true
        return message
    },
    pose(value) {
        const pose = normalizePose(value.pose)
        if (!pose || !safeInteger(value.t)) return null
        const message = { type: 'pose', t: value.t, pose }
        if (value.avatar != null) {
            if (!matches(AVATAR_ID, value.avatar)) return null
            message.avatar = value.avatar
        }
        if (value.history != null) {
            const history = normalizeHistory(value.history, value.t, pose)
            if (!history) return null
            if (history.length) message.history = history
        }
        return message
    },
    passage(value) {
        const pose = normalizePose(value.pose)
        if (!pose || !safeInteger(value.t) || !safeInteger(value.startedAt) || !matches(PAINTING, value.paintingId)) return null
        delete pose.emote
        return { type: 'passage', t: value.t, paintingId: value.paintingId, startedAt: value.startedAt, pose }
    },
    arrival(value) {
        const pose = CLIENT.passage(value)
        return pose && { ...pose, type: 'arrival' }
    },
    emote(value) {
        if (!safeInteger(value.t)) return null
        if (value.emote == null) return { type: 'emote', t: value.t, emote: null }
        const emote = normalizeEmote(value.emote)
        return emote && { type: 'emote', t: value.t, emote }
    },
    leave() {
        return { type: 'leave' }
    },
    ping(value) {
        return safeInteger(value.n) && finite(value.t) ? { type: 'ping', n: value.n, t: value.t } : null
    },
    alive() {
        return { type: 'alive' }
    },
    'chair-claim'(value) {
        const world = worldOf(value)
        if (!world || !matches(CHAIR_ID, value.chair) || !safeInteger(value.req)) return null
        return { type: 'chair-claim', req: value.req, chair: value.chair, ...world }
    },
    'chair-park'(value) {
        const world = worldOf(value)
        const parked = normalizeChairPark(value)
        if (!world || !parked || !matches(CHAIR_ID, value.chair) || !safeInteger(value.req)) return null
        return { type: 'chair-park', req: value.req, chair: value.chair, ...world, ...parked }
    },
    // A prop used in the sender's current world. `state` is what it was left
    // at, for props that stay changed (a lantern out, a chest open); the room
    // remembers it for visitors who arrive later.
    prop(value) {
        if (!matches(PROP_ID, value.prop)) return null
        if (value.state != null && (!safeInteger(value.state) || value.state > LIMITS.maxPropState)) return null
        return { type: 'prop', prop: value.prop, ...(value.state != null ? { state: value.state } : {}) }
    },
}

function withVisitor(value, build) {
    if (!matches(VISITOR_ID, value.id)) return null
    const message = build()
    if (!message) return null
    message.id = value.id
    if (value.avatar != null) {
        if (!matches(AVATAR_ID, value.avatar)) return null
        message.avatar = value.avatar
    }
    return message
}

// Optional room head count; older rooms omit it.
function presence(value, limit = 64) {
    if (value === undefined) return undefined
    return safeInteger(value) && value >= 0 && value <= limit ? value : null
}

// Optional number of hosted rooms; a client walks to the next one when full.
function roomCount(value) {
    if (value === undefined) return undefined
    return safeInteger(value) && value >= 1 && value <= LIMITS.maxRooms ? value : null
}

// Where the visitor a join link names is: {} when nobody here holds that
// code, { id } when they have not stepped into a world yet.
function normalizeFollow(value) {
    if (value === undefined) return undefined
    if (!isObject(value)) return null
    if (value.id == null) return {}
    if (!matches(VISITOR_ID, value.id)) return null
    if (value.space == null) return { id: value.id }
    const pose = normalizePose({ space: value.space, layout: value.layout, x: value.x, z: value.z, yaw: value.yaw })
    if (value.fresh != null && typeof value.fresh !== 'boolean') return null
    // fresh: false when the position is older than followFreshMs; a
    // `followed` message with a newer one may follow.
    return pose && { id: value.id, space: pose.space, layout: pose.layout, x: pose.x, z: pose.z, yaw: pose.yaw,
        ...(value.fresh === false ? { fresh: false } : {}) }
}

const ROOM = {
    welcome(value) {
        if (!safeInteger(value.version) || !matches(VISITOR_ID, value.id) || !matches(TOKEN, value.token)
            || !safeInteger(value.now) || !safeInteger(value.maxVisitors)) return null
        const chairs = normalizeChairList(value.chairs)
        if (chairs === null) return null
        const here = presence(value.here, value.maxVisitors)
        const others = presence(value.others, value.maxVisitors)
        const rooms = roomCount(value.rooms)
        const follow = normalizeFollow(value.follow)
        if (here === null || others === null || rooms === null || follow === null || (value.invite != null && !matches(INVITE, value.invite))) return null
        return { type: 'welcome', version: value.version, id: value.id, token: value.token, now: value.now,
            maxVisitors: value.maxVisitors, ...(here !== undefined ? { here } : {}), ...(others !== undefined ? { others } : {}),
            ...(rooms ? { rooms } : {}),
            resumed: value.resumed === true, ...(value.invite ? { invite: value.invite } : {}), ...(chairs ? { chairs } : {}),
            ...(follow ? { follow } : {}), ...(value.props === true ? { props: true } : {}) }
    },
    pose: value => withVisitor(value, () => CLIENT.pose(value)),
    passage: value => withVisitor(value, () => CLIENT.passage(value)),
    arrival: value => withVisitor(value, () => CLIENT.arrival(value)),
    emote: value => withVisitor(value, () => CLIENT.emote(value)),
    leave: value => withVisitor(value, () => ({ type: 'leave' })),
    // Someone used a prop, or (restore, without an id) the state the room
    // remembers for one, sent on entering a world.
    prop(value) {
        if (value.restore === true) {
            const message = CLIENT.prop(value)
            return message && message.state != null ? { ...message, restore: true } : null
        }
        return withVisitor(value, () => CLIENT.prop(value))
    },
    alive() {
        return { type: 'alive' }
    },
    // The room's head count changed (sent to everyone, so quiet clients wake).
    // `others`: how many other visitors are exploring a world right now
    // (older rooms omit it).
    presence(value) {
        const here = presence(value.here)
        const others = presence(value.others)
        return here == null || others === null ? null : { type: 'presence', here, ...(others !== undefined ? { others } : {}) }
    },
    // A newer position for the join link the welcome answered.
    followed(value) {
        const follow = normalizeFollow(value.follow)
        return follow?.space ? { type: 'followed', follow } : null
    },
    pong(value) {
        if (!safeInteger(value.n) || !finite(value.t) || !safeInteger(value.now)) return null
        const chairs = normalizeChairList(value.chairs)
        if (chairs === null) return null
        const here = presence(value.here)
        const others = presence(value.others)
        if (here === null || others === null) return null
        return { type: 'pong', n: value.n, t: value.t, now: value.now, ...(here !== undefined ? { here } : {}),
            ...(others !== undefined ? { others } : {}),
            ...(chairs ? { chairs } : {}) }
    },
    'chair-grant'(value) {
        const world = worldOf(value)
        if (!world || !matches(CHAIR_ID, value.chair) || !matches(VISITOR_ID, value.rider)
            || !safeInteger(value.seq) || (value.req != null && !safeInteger(value.req))) return null
        return { type: 'chair-grant', chair: value.chair, rider: value.rider, ...world, seq: value.seq,
            ...(value.req != null ? { req: value.req } : {}) }
    },
    'chair-deny'(value) {
        if (!matches(CHAIR_ID, value.chair) || !safeInteger(value.req) || !DENY_REASONS.has(value.reason)
            || (value.rider != null && !matches(VISITOR_ID, value.rider))) return null
        return { type: 'chair-deny', chair: value.chair, req: value.req, reason: value.reason,
            ...(value.rider != null ? { rider: value.rider } : {}) }
    },
    'chair-park'(value) {
        const world = worldOf(value)
        const parked = normalizeChairPark(value)
        if (!world || !parked || !matches(CHAIR_ID, value.chair) || !safeInteger(value.seq)
            || (value.req != null && !safeInteger(value.req)) || (value.by != null && !matches(VISITOR_ID, value.by))) return null
        return { type: 'chair-park', chair: value.chair, ...world, ...parked, seq: value.seq,
            ...(value.req != null ? { req: value.req } : {}), ...(value.by != null ? { by: value.by } : {}) }
    },
    full(value) {
        const rooms = roomCount(value.rooms)
        if (!safeInteger(value.maxVisitors) || rooms === null) return null
        return { type: 'full', maxVisitors: value.maxVisitors, ...(rooms ? { rooms } : {}) }
    },
    // The hosted room is resting until `until` (epoch ms, normally the next UTC midnight).
    // reason 'address': this network used its own daily share, not the room's.
    resting(value) {
        if (!safeInteger(value.until) || (value.reason != null && value.reason !== 'address')) return null
        return { type: 'resting', until: value.until, ...(value.reason ? { reason: value.reason } : {}) }
    },
    incompatible(value) {
        return safeInteger(value.version) && safeInteger(value.minVersion)
            ? { type: 'incompatible', version: value.version, minVersion: value.minVersion } : null
    },
    error(value) {
        if (!matches(ERROR_CODE, value.code)) return null
        return { type: 'error', code: value.code }
    },
}

function validate(table, value) {
    if (!isObject(value) || typeof value.type !== 'string' || !Object.hasOwn(table, value.type)) return null
    return table[value.type](value)
}

export const validateClientMessage = value => validate(CLIENT, value)
export const validateRoomMessage = value => validate(ROOM, value)

// Parses text from the given direction ('client' = sent by a client to the
// room, 'room' = sent by the room). Returns a canonical message or null.
export function decodeMessage(text, from = 'client') {
    if (typeof text !== 'string' || byteLength(text) > MAX_MESSAGE_BYTES) return null
    let value
    try {
        value = JSON.parse(text)
    } catch {
        return null
    }
    return from === 'room' ? validateRoomMessage(value) : validateClientMessage(value)
}

// Validates then serializes. Throws on a malformed or oversized message so a
// programming error cannot silently put invalid data on the wire.
export function encodeMessage(message, from = 'client') {
    const valid = from === 'room' ? validateRoomMessage(message) : validateClientMessage(message)
    if (!valid) throw new TypeError(`Invalid ${from} message: ${message?.type}`)
    const text = JSON.stringify(valid)
    if (byteLength(text) > MAX_MESSAGE_BYTES) throw new RangeError(`Message exceeds ${MAX_MESSAGE_BYTES} bytes`)
    return text
}

export function isSupportedProtocolVersion(version) {
    return Number.isSafeInteger(version) && version >= MIN_PROTOCOL_VERSION && version <= PROTOCOL_VERSION
}

// Token bucket shared by the room and tests.
export function createRateLimiter(now, { messagesPerSecond, burst } = RATE_LIMIT) {
    let tokens = burst
    let updatedAt = now
    return {
        take(time) {
            tokens = Math.min(burst, tokens + Math.max(0, time - updatedAt) * messagesPerSecond / 1000)
            updatedAt = time
            if (tokens < 1) return false
            tokens -= 1
            return true
        },
    }
}
