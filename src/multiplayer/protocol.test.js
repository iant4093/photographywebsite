import { describe, expect, it } from 'vitest'
import { MUSEUM_EMOTES } from '../utils/museumEmotes'
import { MUSEUM_JUMP } from '../utils/museumMovement'
import { MUSEUM_VISITOR_ARRIVAL_MS, MUSEUM_VISITOR_PASSAGE_MS } from '../utils/museumVisitorPassage'
import { MUSEUM_WHEELCHAIR } from '../utils/museumWheelchairs'
import {
    ALIVE_TEXT, CLIENT_MESSAGE_TYPES, EMOTE_IDS, LIMITS, MAX_MESSAGE_BYTES, MESSAGE_TYPES, MIN_PROTOCOL_VERSION, PROTOCOL_VERSION,
    RATE_LIMIT, ROOM_MESSAGE_TYPES, TIMING, createRateLimiter, decodeMessage, encodeMessage, isSupportedProtocolVersion,
    normalizeChairState, normalizePose,
} from './protocol'

const pose = { space: 'museum:abc', layout: 'k3j2', x: 1.23456, z: -2, yaw: 7, height: 0.2, speed: 3 }
const id = 'vabcdef1234'
const token = 'abcdefghij0123456789'
const chairPark = { chair: 'wheelchair-1', space: 'museum:abc', layout: 'k3j2', x: 1, z: 2, yaw: 0.5, wheelAngle: -3, turnAngle: 0.1 }

const CLIENT_SAMPLES = {
    hello: { type: 'hello', version: PROTOCOL_VERSION, avatar: 'mei', resume: { id, token }, follow: 'abcdefgh1234', props: true },
    pose: { type: 'pose', t: 1000, pose: { ...pose, emote: { id: 'griddy', startedAt: 900 } }, avatar: 'mei',
        history: [{ t: 800, x: 1, z: -2.2, yaw: 0, height: 0, speed: 3 }, { t: 900, x: 1.1, z: -2.1, yaw: 0, height: 0, speed: 3 }] },
    passage: { type: 'passage', t: 1000, paintingId: 'painting-1', startedAt: 990, pose },
    arrival: { type: 'arrival', t: 1000, paintingId: 'album-exit-near', startedAt: 990, pose },
    emote: { type: 'emote', t: 1000, emote: { id: 'wave', startedAt: 1000 } },
    leave: { type: 'leave' },
    ping: { type: 'ping', n: 3, t: 123.5 },
    'chair-claim': { type: 'chair-claim', req: 1, chair: 'wheelchair-2', space: 'museum:abc', layout: 'k3j2' },
    'chair-park': { type: 'chair-park', req: 2, ...chairPark },
    alive: { type: 'alive' },
    prop: { type: 'prop', prop: 'prop:zen-lantern-2', state: 0 },
}

const ROOM_SAMPLES = {
    welcome: { type: 'welcome', version: PROTOCOL_VERSION, id, token, now: 5000, maxVisitors: 12, here: 3, rooms: 4, resumed: false, invite: 'abcdefgh1234', props: true,
        follow: { id: 'vfriend0001', space: 'album:a:7', layout: 'k3j2', x: 1, z: 2, yaw: 0.5 },
        chairs: [{ chair: 'wheelchair-1', rider: id, seq: 3 }, { chair: 'wheelchair-2', rider: null, x: 1, z: 2, yaw: 0, wheelAngle: 0, turnAngle: 0, seq: 9 }] },
    pose: { ...CLIENT_SAMPLES.pose, id },
    passage: { ...CLIENT_SAMPLES.passage, id, avatar: 'mei' },
    arrival: { ...CLIENT_SAMPLES.arrival, id },
    emote: { type: 'emote', t: 1000, emote: null, id },
    leave: { type: 'leave', id },
    pong: { type: 'pong', n: 3, t: 123.5, now: 5000, here: 2, chairs: [] },
    'chair-grant': { type: 'chair-grant', chair: 'wheelchair-1', rider: id, space: 'museum:abc', layout: 'k3j2', req: 4, seq: 6 },
    'chair-deny': { type: 'chair-deny', chair: 'wheelchair-1', req: 4, reason: 'taken', rider: id },
    'chair-park': { type: 'chair-park', ...chairPark, seq: 7, by: id, req: 3 },
    full: { type: 'full', maxVisitors: 12, rooms: 2 },
    resting: { type: 'resting', until: 1_800_000_000_000, reason: 'address' },
    alive: { type: 'alive' },
    presence: { type: 'presence', here: 2 },
    followed: { type: 'followed', follow: { id, space: 'album:a:7', layout: 'k3j2', x: 1, z: 2, yaw: 0.5 } },
    incompatible: { type: 'incompatible', version: PROTOCOL_VERSION, minVersion: MIN_PROTOCOL_VERSION },
    error: { type: 'error', code: 'rate-limited' },
    prop: { type: 'prop', id, avatar: 'mei', prop: 'prop:drivein-horn:-3.5,12' },
}

function seeded(seed) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 2 ** 32
    }
}

const WEIRD = [null, undefined, true, false, 0, -1, 1.5, NaN, Infinity, -Infinity, 2 ** 60, '', 'x', 'wheelchair-1',
    'v12345678', '__proto__', [], [1], {}, { id: 'griddy' }, 'a'.repeat(300), -0]

function mutate(value, random, depth = 0) {
    if (Array.isArray(value)) return value.map(item => mutate(item, random, depth + 1))
    if (value && typeof value === 'object') {
        const copy = {}
        for (const [key, item] of Object.entries(value)) {
            const roll = random()
            if (roll < 0.08) continue
            copy[key] = roll < 0.22 ? WEIRD[Math.floor(random() * WEIRD.length)] : mutate(item, random, depth + 1)
        }
        if (random() < 0.05) copy[`extra${depth}`] = WEIRD[Math.floor(random() * WEIRD.length)]
        return copy
    }
    return value
}

describe('museum room protocol', () => {
    it('lists every message type once and mirrors the app constants it validates against', () => {
        expect(new Set(MESSAGE_TYPES).size).toBe(MESSAGE_TYPES.length)
        for (const type of ['hello', 'welcome', 'pose', 'passage', 'arrival', 'emote', 'leave', 'ping', 'pong',
            'chair-claim', 'chair-grant', 'chair-deny', 'chair-park', 'full', 'incompatible', 'error', 'resting']) {
            expect(MESSAGE_TYPES).toContain(type)
        }
        expect(Object.keys(CLIENT_SAMPLES).sort()).toEqual([...CLIENT_MESSAGE_TYPES].sort())
        expect(Object.keys(ROOM_SAMPLES).sort()).toEqual([...ROOM_MESSAGE_TYPES].sort())
        expect(EMOTE_IDS).toEqual(MUSEUM_EMOTES.map(emote => emote.id))
        expect(LIMITS.jumpHeight).toBe(MUSEUM_JUMP.height)
        expect(LIMITS.rideSpeed).toBeGreaterThanOrEqual(MUSEUM_WHEELCHAIR.boostSpeed + 1)
        expect(TIMING.passageMs).toBe(MUSEUM_VISITOR_PASSAGE_MS)
        expect(TIMING.arrivalMs).toBe(MUSEUM_VISITOR_ARRIVAL_MS)
        expect(RATE_LIMIT.messagesPerSecond).toBeLessThanOrEqual(20)
        expect(1000 / TIMING.ridePoseIntervalMs + 1000 / TIMING.pingIntervalMs).toBeLessThan(RATE_LIMIT.messagesPerSecond)
    })

    it('round-trips every message in both directions as canonical JSON', () => {
        for (const message of Object.values(CLIENT_SAMPLES)) {
            const text = encodeMessage(message)
            const decoded = decodeMessage(text)
            expect(decoded.type).toBe(message.type)
            expect(encodeMessage(decoded)).toBe(text)
        }
        for (const message of Object.values(ROOM_SAMPLES)) {
            const text = encodeMessage(message, 'room')
            expect(encodeMessage(decodeMessage(text, 'room'), 'room')).toBe(text)
        }
        expect(decodeMessage(encodeMessage(CLIENT_SAMPLES.pose)).pose).toEqual({ ...pose, x: 1.235, yaw: 0.7168,
            emote: { id: 'griddy', startedAt: 900 } })
        // A direction's types are not accepted from the other side.
        expect(decodeMessage(JSON.stringify(ROOM_SAMPLES.welcome))).toBeNull()
        expect(decodeMessage(JSON.stringify(CLIENT_SAMPLES.hello), 'room')).toBeNull()
        expect(() => encodeMessage({ type: 'pose' })).toThrow(TypeError)
        expect(() => encodeMessage({ type: 'welcome' }, 'room')).toThrow(TypeError)
    })

    it('rejects oversized, unparsable and non-object input', () => {
        const big = JSON.stringify({ ...CLIENT_SAMPLES.ping, pad: 'x'.repeat(MAX_MESSAGE_BYTES) })
        expect(decodeMessage(big)).toBeNull()
        // Multi-byte characters count as UTF-8 bytes, not UTF-16 units.
        const wide = JSON.stringify({ ...CLIENT_SAMPLES.ping, pad: '€'.repeat(700) })
        expect(wide.length).toBeLessThan(MAX_MESSAGE_BYTES)
        expect(decodeMessage(wide)).toBeNull()
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.ping, pad: '€'.repeat(100) }))).toMatchObject({ type: 'ping' })
        for (const text of ['', '{', 'null', '[]', '"pose"', '42', '{"type":"teleport"}', '{"type":"__proto__"}', '{"type":"toString"}']) {
            expect(decodeMessage(text)).toBeNull()
            expect(decodeMessage(text, 'room')).toBeNull()
        }
        expect(decodeMessage(42)).toBeNull()
        expect(() => encodeMessage({ type: 'pose', t: 1, pose: { ...pose, space: 'x'.repeat(129) } })).toThrow()
    })

    it('enforces numeric bounds and clamps harmless overshoot', () => {
        expect(normalizePose({ ...pose, x: NaN })).toBeNull()
        expect(normalizePose({ ...pose, z: Infinity })).toBeNull()
        expect(normalizePose({ ...pose, x: LIMITS.coordinate + 1 })).toBeNull()
        expect(normalizePose({ ...pose, layout: 'NOT-A-HASH' })).toBeNull()
        expect(normalizePose({ ...pose, space: 'has space' })).toBeNull()
        expect(normalizePose({ ...pose, emote: { id: 'moonwalk', startedAt: 1 } })).toBeNull()
        expect(normalizePose({ ...pose, emote: { id: 'wave', startedAt: -1 } })).toBeNull()
        expect(normalizePose({ ...pose, wheelchair: { id: 'chair', wheelAngle: 0 } })).toBeNull()
        expect(normalizePose({ ...pose, wheelchair: { id: 'wheelchair-1', wheelAngle: 1e8 } })).toBeNull()
        expect(normalizePose({ ...pose, wheelchair: { id: 'wheelchair-1', wheelAngle: 0, turnAngle: NaN } })).toBeNull()
        expect(normalizePose({ ...pose, height: 9, speed: 99 })).toMatchObject({ height: LIMITS.jumpHeight + 0.01, speed: LIMITS.walkSpeed })
        expect(normalizePose({ ...pose, height: -1, speed: -2, x: -0.0001 })).toMatchObject({ height: 0, speed: 0, x: 0 })
        const riding = normalizePose({ ...pose, speed: 16.5, wheelchair: { id: 'wheelchair-12', wheelAngle: -40.12345 } })
        expect(riding).toMatchObject({ height: 0, speed: 16.5, wheelchair: { id: 'wheelchair-12', wheelAngle: -40.123, turnAngle: 0 } })
        expect(normalizePose({ ...pose, yaw: -Math.PI * 3 }).yaw).toBeCloseTo(-Math.PI, 3)
        // A crouch is 0..1 and left out when standing or seated.
        expect(normalizePose({ ...pose, crouch: 0.4567 }).crouch).toBe(0.46)
        expect(normalizePose({ ...pose, crouch: 7 }).crouch).toBe(1)
        expect(normalizePose({ ...pose, crouch: -1 })).not.toHaveProperty('crouch')
        expect(normalizePose({ ...pose, crouch: NaN })).toBeNull()
        expect(normalizePose({ ...pose, crouch: 1, wheelchair: { id: 'wheelchair-1', wheelAngle: 0 } })).not.toHaveProperty('crouch')
        // A bench seat id; sitting is still, grounded and upright, and a wheelchair wins.
        expect(normalizePose({ ...pose, seat: 'room-1-bench-2:l1', crouch: 1, height: 0.3, speed: 2 }))
            .toMatchObject({ seat: 'room-1-bench-2:l1', height: 0, speed: 0 })
        expect(normalizePose({ ...pose, seat: 'room-1-bench-2:l1', crouch: 1 })).not.toHaveProperty('crouch')
        expect(normalizePose({ ...pose, seat: 'bench' })).toBeNull()
        expect(normalizePose({ ...pose, seat: 7 })).toBeNull()
        expect(normalizePose({ ...pose, seat: 'b:l1', wheelchair: { id: 'wheelchair-1', wheelAngle: 0 } })).not.toHaveProperty('seat')
        // History samples carry their own crouch: one taken standing up stays standing.
        const crouched = decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.pose, pose: { ...CLIENT_SAMPLES.pose.pose, crouch: 1 },
            history: [{ t: 800, x: 1, z: 1, yaw: 0 }, { t: 900, x: 1, z: 1, yaw: 0, crouch: 0.5 }] }))
        expect(crouched.pose.crouch).toBe(1)
        expect(crouched.history[0]).not.toHaveProperty('crouch')
        expect(crouched.history[1].crouch).toBe(0.5)
        expect(normalizeChairState({ chair: 'wheelchair-1', rider: 'nope' })).toBeNull()
        expect(normalizeChairState({ chair: 'wheelchair-1', x: 1, z: 1, yaw: 0 })).toBeNull()
        expect(normalizeChairState({ chair: 'wheelchair-1', x: 1, z: 1, yaw: 0, seq: 1 })).toMatchObject({ rider: null, wheelAngle: 0 })
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES['chair-park'], x: 1e9 }))).toBeNull()
        expect(decodeMessage(JSON.stringify({ ...ROOM_SAMPLES.welcome, chairs: new Array(9).fill({ chair: 'wheelchair-1' }) }), 'room')).toBeNull()
        expect(decodeMessage(JSON.stringify({ ...ROOM_SAMPLES['chair-deny'], reason: 'because' }), 'room')).toBeNull()
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.hello, version: 1.5 }))).toBeNull()
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.hello, resume: { id, token: 'short' } }))).toBeNull()
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.emote, emote: null }))).toEqual({ type: 'emote', t: 1000, emote: null })
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.emote, emote: { id: 'nope', startedAt: 1 } }))).toBeNull()
        const history = entries => decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.pose, history: entries }))?.history
        expect(history([])).toBeUndefined()
        expect(history([{ t: 900, x: 1, z: 1, yaw: 0 }, { t: 800, x: 1, z: 1, yaw: 0 }])).toBeUndefined()
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.pose, history: [{ t: 1000, x: 1, z: 1, yaw: 0 }] }))).toBeNull()
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.pose, t: 5000, history: [{ t: 1, x: 1, z: 1, yaw: 0 }] }))).toBeNull()
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.pose, history: [{ t: 990, x: NaN, z: 1, yaw: 0 }] }))).toBeNull()
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.pose, history: [{}, {}, {}] }))).toBeNull()
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.pose, history: 'x' }))).toBeNull()
        const seated = decodeMessage(JSON.stringify({ type: 'pose', t: 1000,
            pose: { ...pose, wheelchair: { id: 'wheelchair-1', wheelAngle: 2 } }, history: [{ t: 950, x: 0, z: 0, yaw: 0, wheelAngle: 1 }, { t: 960, x: 0, z: 0, yaw: 0 }] }))
        expect(seated.history).toEqual([{ t: 950, x: 0, z: 0, yaw: 0, height: 0, speed: 3, wheelAngle: 1, turnAngle: 0 },
            { t: 960, x: 0, z: 0, yaw: 0, height: 0, speed: 3, wheelAngle: 2, turnAngle: 0 }])
    })

    it('never throws and only yields re-encodable messages for fuzzed input', () => {
        const random = seeded(1234)
        const samples = [...Object.values(CLIENT_SAMPLES).map(value => [value, 'client']),
            ...Object.values(ROOM_SAMPLES).map(value => [value, 'room'])]
        let accepted = 0
        for (let round = 0; round < 4000; round += 1) {
            const [sample, from] = samples[round % samples.length]
            const value = mutate(sample, random)
            let text = JSON.stringify(value)
            if (random() < 0.1) text = text.slice(0, Math.floor(random() * text.length))
            const decoded = decodeMessage(text, from)
            if (!decoded) continue
            accepted += 1
            expect(decodeMessage(encodeMessage(decoded, from), from)).toEqual(decoded)
        }
        expect(accepted).toBeGreaterThan(100)
        for (let round = 0; round < 500; round += 1) {
            const bytes = Array.from({ length: Math.floor(random() * 80) }, () => String.fromCharCode(Math.floor(random() * 127)))
            expect(decodeMessage(bytes.join(''))).toBeNull()
        }
    })

    it('accepts the current and previous protocol version only', () => {
        expect(isSupportedProtocolVersion(PROTOCOL_VERSION)).toBe(true)
        expect(isSupportedProtocolVersion(MIN_PROTOCOL_VERSION)).toBe(true)
        expect(isSupportedProtocolVersion(PROTOCOL_VERSION + 1)).toBe(false)
        expect(isSupportedProtocolVersion(0)).toBe(false)
        expect(isSupportedProtocolVersion('1')).toBe(false)
        expect(PROTOCOL_VERSION - MIN_PROTOCOL_VERSION).toBeLessThanOrEqual(1)
    })

    it('limits sustained message rates with a burst allowance', () => {
        const limiter = createRateLimiter(0)
        let allowed = 0
        for (let index = 0; index < 100; index += 1) if (limiter.take(0)) allowed += 1
        expect(allowed).toBe(RATE_LIMIT.burst)
        allowed = 0
        for (let time = 0; time <= 10000; time += 10) if (limiter.take(time)) allowed += 1
        expect(allowed).toBeGreaterThanOrEqual(RATE_LIMIT.messagesPerSecond * 10 - 1)
        expect(allowed).toBeLessThanOrEqual(RATE_LIMIT.messagesPerSecond * 10 + 1)
    })

    it('validates join-link follows, room counts and resting times', () => {
        const room = value => decodeMessage(JSON.stringify(value), 'room')
        // A quiet client's keep-alive is one exact string both ways.
        expect(encodeMessage({ type: 'alive' })).toBe(ALIVE_TEXT)
        expect(encodeMessage({ type: 'alive' }, 'room')).toBe(ALIVE_TEXT)
        expect(room({ type: 'presence', here: -1 })).toBeNull()
        expect(room({ type: 'presence' })).toBeNull()
        expect(room({ type: 'followed', follow: {} })).toBeNull()
        expect(room({ ...ROOM_SAMPLES.welcome, follow: { ...ROOM_SAMPLES.welcome.follow, fresh: false } }).follow.fresh).toBe(false)
        expect(room({ ...ROOM_SAMPLES.welcome, follow: { ...ROOM_SAMPLES.welcome.follow, fresh: true } }).follow).not.toHaveProperty('fresh')
        expect(room({ ...ROOM_SAMPLES.welcome, follow: { ...ROOM_SAMPLES.welcome.follow, fresh: 'no' } })).toBeNull()
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.hello, follow: 'nope' }))).toBeNull()
        // A visitor id is not an invite code.
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.hello, follow: 'vfriend0001' }))).toBeNull()
        expect(room({ ...ROOM_SAMPLES.welcome, follow: { id: 'vfriend0001' } }).follow).toEqual({ id: 'vfriend0001' })
        expect(room({ ...ROOM_SAMPLES.welcome, follow: {} }).follow).toEqual({})
        expect(room({ ...ROOM_SAMPLES.welcome, follow: 'x' })).toBeNull()
        expect(room({ ...ROOM_SAMPLES.welcome, invite: 'short' })).toBeNull()
        expect(room({ ...ROOM_SAMPLES.welcome, follow: { id: 'x' } })).toBeNull()
        expect(room({ ...ROOM_SAMPLES.welcome, follow: { ...ROOM_SAMPLES.welcome.follow, x: 1e9 } })).toBeNull()
        expect(room({ ...ROOM_SAMPLES.welcome, follow: undefined })).not.toHaveProperty('follow')
        for (const rooms of [0, LIMITS.maxRooms + 1, 1.5, '2']) {
            expect(room({ ...ROOM_SAMPLES.welcome, rooms })).toBeNull()
            expect(room({ ...ROOM_SAMPLES.full, rooms })).toBeNull()
        }
        expect(room({ type: 'full', maxVisitors: 12 })).toEqual({ type: 'full', maxVisitors: 12 })
        expect(room({ type: 'resting', until: -1 })).toBeNull()
        expect(room({ type: 'resting', until: 5, reason: 'other' })).toBeNull()
        expect(room({ type: 'resting', until: 5 })).toEqual({ type: 'resting', until: 5 })
        expect(room({ type: 'resting' })).toBeNull()
        expect(TIMING.syncedPingIntervalMs).toBeLessThan(TIMING.idleTimeoutMs / 3)
        expect(TIMING.heartbeatMs * 3).toBeLessThan(TIMING.visitorExpiryMs)
    })

    it('accepts a room head count only when it is a sane whole number', () => {
        const welcome = ROOM_SAMPLES.welcome
        for (const here of [-1, 1.5, 13, '3']) {
            expect(decodeMessage(JSON.stringify({ ...welcome, here }), 'room')).toBeNull()
            expect(decodeMessage(JSON.stringify({ ...ROOM_SAMPLES.pong, here: here === 13 ? 65 : here }), 'room')).toBeNull()
        }
        const { here, ...older } = welcome
        expect(here).toBe(3)
        expect(decodeMessage(JSON.stringify(older), 'room')).not.toHaveProperty('here')
    })

    it('validates prop use and the states the room hands back', () => {
        expect(decodeMessage(JSON.stringify({ type: 'prop', prop: 'prop:reception-bell', extra: 1 })))
            .toEqual({ type: 'prop', prop: 'prop:reception-bell' })
        for (const bad of [{ prop: '' }, { prop: 'has space' }, { prop: 'x'.repeat(97) }, { prop: 'p', state: -1 },
            { prop: 'p', state: 1.5 }, { prop: 'p', state: LIMITS.maxPropState + 1 }, { prop: 7 }]) {
            expect(decodeMessage(JSON.stringify({ type: 'prop', ...bad })), JSON.stringify(bad)).toBeNull()
        }
        // From the room: someone's use carries their id; a remembered state is a restore without one.
        expect(decodeMessage(JSON.stringify({ type: 'prop', prop: 'p' }), 'room')).toBeNull()
        expect(decodeMessage(JSON.stringify({ type: 'prop', prop: 'p', state: 1, restore: true }), 'room'))
            .toEqual({ type: 'prop', prop: 'p', state: 1, restore: true })
        expect(decodeMessage(JSON.stringify({ type: 'prop', prop: 'p', restore: true }), 'room')).toBeNull()
        // Older rooms and clients drop the capability flags rather than the message.
        expect(decodeMessage(JSON.stringify({ ...CLIENT_SAMPLES.hello, props: 'yes' })).props).toBeUndefined()
        expect(decodeMessage(JSON.stringify({ ...ROOM_SAMPLES.welcome, props: 1 }), 'room').props).toBeUndefined()
    })
})
