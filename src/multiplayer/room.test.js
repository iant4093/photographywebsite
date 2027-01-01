import { describe, expect, it } from 'vitest'
import { CLOSE_CODES, LIMITS, PROTOCOL_VERSION, RATE_LIMIT, TIMING, decodeMessage, encodeMessage } from './protocol'
import { MOVEMENT, createMuseumRoom } from './room'

const MUSEUM = { space: 'museum:abc', layout: 'aaa' }
const OTHER_LAYOUT = { space: 'museum:abc', layout: 'bbb' }
const ALBUM = { space: 'album:x:2', layout: 'ccc' }

function setup(options = {}) {
    const clock = { time: 1_700_000_000_000 }
    let seed = 7
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 2 ** 32
    }
    const persisted = new Map()
    const room = createMuseumRoom({ now: () => clock.time, random,
        persist: (peer, attachment) => persisted.set(peer, attachment), ...options })
    return { room, clock, persisted }
}

function peer(name = 'peer') {
    return {
        name,
        inbox: [],
        closed: null,
        send(text) {
            expect(text.length).toBeLessThanOrEqual(2048)
            const message = decodeMessage(text, 'room')
            expect(message, text).not.toBeNull()
            this.inbox.push(message)
        },
        close(code, reason) { this.closed = { code, reason } },
        take(type) {
            const found = this.inbox.filter(message => !type || message.type === type)
            this.inbox = this.inbox.filter(message => type && message.type !== type)
            return found
        },
        last(type) {
            return this.inbox.filter(message => message.type === type).at(-1)
        },
    }
}

const send = (room, from, message) => room.receive(from, encodeMessage(message))
const pose = (world, extra = {}) => ({ ...world, x: 0, z: 10, yaw: 0, height: 0, speed: 0, ...extra })

function join(room, name, { world = MUSEUM, avatar = 'mei', clock, props = true } = {}) {
    const visitor = peer(name)
    room.connect(visitor, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, avatar, ...(props ? { props } : {}) }))
    const welcome = visitor.last('welcome')
    visitor.id = welcome.id
    visitor.token = welcome.token
    if (world) send(room, visitor, { type: 'pose', t: clock?.time ?? 1_000_000, pose: pose(world) })
    return visitor
}

describe('museum room core', () => {
    it('tells everyone when the head count changes, answers alive, and lets a lone visitor be quiet for long', () => {
        const { room, clock } = setup()
        const first = join(room, 'first', { clock })
        expect(first.last('presence')).toEqual({ type: 'presence', here: 1, others: 0 })
        const second = join(room, 'second', { world: ALBUM, clock })
        expect(first.last('presence')).toEqual({ type: 'presence', here: 2, others: 1 })
        expect(second.last('presence')).toEqual({ type: 'presence', here: 2, others: 1 })
        room.disconnect(second)
        expect(first.last('presence')).toEqual({ type: 'presence', here: 1, others: 0 })
        send(room, first, { type: 'alive' })
        expect(first.last('alive')).toEqual({ type: 'alive' })
        // Alone, the visitor is swept only after loneIdleTimeoutMs; activity the host saw counts.
        clock.time += TIMING.idleTimeoutMs * 2
        expect(room.sweep(clock.time)).toBe(clock.time - TIMING.idleTimeoutMs * 2 + TIMING.loneIdleTimeoutMs)
        room.touch(first, clock.time)
        room.touch(peer('stranger'), clock.time)
        expect(room.sweep(clock.time)).toBe(clock.time + TIMING.loneIdleTimeoutMs)
        expect(first.closed).toBeNull()
        // With company the usual idle timeout applies again.
        const third = join(room, 'third', { clock })
        clock.time += TIMING.idleTimeoutMs
        room.sweep(clock.time)
        expect(first.closed.code).toBe(CLOSE_CODES.idle)
        expect(third.closed.code).toBe(CLOSE_CODES.idle)
    })

    it('counts as exploring only visitors in a world who were heard from lately', () => {
        const { room, clock } = setup()
        const first = join(room, 'first', { clock })
        // Connected but not in a world yet (the entry panel): in the head count, not exploring.
        const second = join(room, 'second', { world: null, clock })
        expect(second.last('welcome')).toMatchObject({ here: 2, others: 1 })
        expect(first.last('presence')).toEqual({ type: 'presence', here: 2, others: 0 })
        send(room, second, { type: 'pose', t: clock.time, pose: pose(ALBUM) })
        expect(first.last('presence')).toEqual({ type: 'presence', here: 2, others: 1 })
        // A tab left in the background leaves its world: no longer anyone's company.
        send(room, second, { type: 'leave' })
        expect(first.last('presence')).toEqual({ type: 'presence', here: 2, others: 0 })
        first.take()
        send(room, second, { type: 'leave' })
        expect(first.take('presence')).toEqual([])
        send(room, second, { type: 'pose', t: clock.time, pose: pose(MUSEUM) })
        expect(first.last('presence')).toEqual({ type: 'presence', here: 2, others: 1 })
        // Moving between worlds changes nobody's count.
        first.take()
        send(room, second, { type: 'pose', t: clock.time, pose: pose(ALBUM) })
        expect(first.take('presence')).toEqual([])
        // A link that dropped without closing goes silent: the clock replies stop counting it
        // well before the idle sweep removes it.
        clock.time += TIMING.visitorExpiryMs - 1
        send(room, first, { type: 'ping', n: 1, t: 1 })
        expect(first.last('pong')).toMatchObject({ here: 2, others: 1 })
        clock.time += 2
        send(room, first, { type: 'ping', n: 2, t: 2 })
        expect(first.last('pong')).toMatchObject({ here: 2, others: 0 })
    })

    it('lets a reloaded page take over its visitor instead of counting it twice', () => {
        const { room, clock } = setup()
        const watcher = join(room, 'watcher', { clock })
        const before = join(room, 'before', { clock })
        send(room, before, { type: 'chair-claim', req: 1, chair: 'wheelchair-1', ...MUSEUM })
        send(room, before, { type: 'pose', t: clock.time + 10, pose: pose(MUSEUM, { x: 3, z: 4,
            wheelchair: { id: 'wheelchair-1', wheelAngle: 0, turnAngle: 0 } }) })
        watcher.take()
        // The old page's socket was never seen closing.
        const after = peer('after')
        room.connect(after, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, resume: { id: before.id, token: before.token },
            reload: true }))
        expect(before.closed.code).toBe(CLOSE_CODES.replaced)
        expect(after.last('welcome')).toMatchObject({ id: before.id, token: before.token, resumed: false, here: 2, others: 1 })
        expect(room.visitorCount).toBe(2)
        // The old session left, and its chair stays where it was ridden to.
        expect(watcher.take()).toEqual([
            expect.objectContaining({ type: 'chair-park', chair: 'wheelchair-1', x: 3, z: 4, by: before.id }),
            { type: 'leave', id: before.id },
            { type: 'presence', here: 2, others: 0 },
        ])
        // A network reconnect (not a reload) keeps the session as before.
        send(room, after, { type: 'pose', t: clock.time + 20, pose: pose(MUSEUM) })
        const again = peer('again')
        room.connect(again, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, resume: { id: before.id, token: before.token } }))
        expect(again.last('welcome')).toMatchObject({ id: before.id, resumed: true })
        expect(room.visitorCount).toBe(2)
    })

    it('passes a quiet friend\'s next pose to the joiner when the welcome had only a stale one', () => {
        const { room, clock } = setup()
        const friend = join(room, 'friend', { world: ALBUM, clock })
        const invite = friend.last('welcome').invite
        clock.time += TIMING.followFreshMs + 1
        const joiner = peer('joiner')
        room.connect(joiner, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, follow: invite }))
        expect(joiner.last('welcome').follow).toMatchObject({ id: friend.id, z: 10, fresh: false })
        // The friend, woken by the presence update, reports where it really is.
        send(room, friend, { type: 'pose', t: clock.time, pose: pose(ALBUM, { z: 14 }) })
        expect(joiner.last('followed')).toEqual({ type: 'followed', follow: { id: friend.id, ...ALBUM, x: 0, z: 14, yaw: 0 } })
        send(room, friend, { type: 'pose', t: clock.time + 100, pose: pose(ALBUM, { z: 15 }) })
        expect(joiner.take('followed')).toHaveLength(1)
        // A fresh position is answered at once, and a late or departed joiner gets nothing.
        const quick = peer('quick')
        room.connect(quick, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, follow: invite }))
        expect(quick.last('welcome').follow).not.toHaveProperty('fresh')
        clock.time += TIMING.followFreshMs + 1
        const late = peer('late')
        const gone = peer('gone')
        room.connect(late, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, follow: invite }))
        room.connect(gone, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, follow: invite }))
        room.disconnect(gone)
        clock.time += TIMING.followWaitMs * 3
        send(room, friend, { type: 'arrival', t: clock.time, paintingId: 'x', startedAt: clock.time, pose: pose(MUSEUM) })
        expect(late.last('followed')).toBeUndefined()
        expect(gone.last('followed')).toBeUndefined()
    })

    it('clamps movement a modified client fakes, but not what the game itself does', () => {
        const { room, clock } = setup()
        const cheat = join(room, 'cheat', { clock })
        const watcher = join(room, 'watcher', { clock })
        const move = (visitor, extra, t = clock.time) => {
            send(room, visitor, { type: 'pose', t, pose: pose(MUSEUM, extra) })
            return watcher.last('pose')
        }
        // Past the settling window after joining, a teleport is clamped.
        clock.time += MOVEMENT.settleMs
        move(cheat, { x: 0 })
        clock.time += 100
        const clamped = move(cheat, { x: 50 })
        expect(clamped.pose.x).toBeCloseTo(MOVEMENT.slack + MOVEMENT.walkSpeed * MOVEMENT.burstSeconds, 3)
        // A speed hack advances only at the game's top speed.
        let x = clamped.pose.x
        for (let step = 0; step < 10; step += 1) {
            clock.time += 100
            x = move(cheat, { x: 50 }).pose.x
        }
        expect(x).toBeLessThanOrEqual(clamped.pose.x + MOVEMENT.walkSpeed * 1 + 1e-6)
        expect(x).toBeGreaterThan(clamped.pose.x + MOVEMENT.walkSpeed * 0.9)
        // A real sprint (5.3 m/s) and a chair at full boost are untouched.
        const honest = join(room, 'honest', { clock })
        clock.time += MOVEMENT.settleMs
        let at = 0
        for (let step = 0; step < 20; step += 1) {
            clock.time += 100
            at += 0.53
            expect(move(honest, { x: at, speed: 5.3 }).pose.x).toBeCloseTo(at, 3)
        }
        send(room, honest, { type: 'chair-claim', req: 1, chair: 'wheelchair-1', ...MUSEUM })
        for (let step = 0; step < 10; step += 1) {
            clock.time += 66
            at += 16 * 0.066
            expect(move(honest, { x: at, speed: 16, wheelchair: { id: 'wheelchair-1', wheelAngle: 0 } }).pose.x).toBeCloseTo(at, 3)
        }
        // After a silence (a visitor alone in the room sends nothing) the whole
        // silence's worth of movement is allowed, at top speed and no more.
        clock.time += 4000
        expect(move(honest, { x: at + 100, speed: 16, wheelchair: { id: 'wheelchair-1', wheelAngle: 0 } }).pose.x)
            .toBeCloseTo(at + MOVEMENT.slack + MOVEMENT.rideSpeed * 4, 3)
        at += MOVEMENT.slack + MOVEMENT.rideSpeed * 4
        // Late, bunched delivery is fine: distance is budgeted on the sender's stamps.
        const stamp = clock.time
        clock.time += 900
        for (let step = 1; step <= 3; step += 1) expect(move(honest, { x: at + step * 1.5, speed: 16,
            wheelchair: { id: 'wheelchair-1', wheelAngle: 0 } }, stamp + step * 100).pose.x).toBeCloseTo(at + step * 1.5, 3)
    })

    it('lets portals, reconnects and join-link placement move a visitor anywhere, once', () => {
        const { room, clock } = setup()
        const traveller = join(room, 'traveller', { clock })
        const watcher = join(room, 'watcher', { world: ALBUM, clock })
        clock.time += MOVEMENT.settleMs
        // Through a portal into the album, then placed beside a friend 20 m away.
        send(room, traveller, { type: 'arrival', t: clock.time, paintingId: 'album-exit-near', startedAt: clock.time, pose: pose(ALBUM, { z: 0 }) })
        clock.time += 600
        send(room, traveller, { type: 'pose', t: clock.time, pose: pose(ALBUM, { z: 20 }) })
        expect(watcher.last('pose').pose.z).toBe(20)
        // An "arrival" within the same world is just a move, and is clamped.
        clock.time += MOVEMENT.settleMs
        send(room, traveller, { type: 'pose', t: clock.time, pose: pose(ALBUM, { z: 20 }) })
        clock.time += 100
        send(room, traveller, { type: 'arrival', t: clock.time, paintingId: 'x', startedAt: clock.time, pose: pose(ALBUM, { z: 90 }) })
        expect(watcher.last('arrival').pose.z).toBeLessThan(26)
        // A reconnecting visitor may have walked on while away.
        clock.time += 10_000
        send(room, traveller, { type: 'hello', version: PROTOCOL_VERSION })
        const back = peer('back')
        room.connect(back, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, resume: { id: traveller.id, token: traveller.token } }))
        send(room, back, { type: 'pose', t: clock.time, pose: pose(ALBUM, { z: -40 }) })
        expect(watcher.last('pose')).toMatchObject({ id: traveller.id, pose: { z: -40 } })
    })

    it('keeps stamps from running backwards or ahead, drops implausible history, and seats one sitter per bench seat', () => {
        const { room, clock } = setup()
        const a = join(room, 'a', { clock })
        const b = join(room, 'b', { clock })
        const watcher = join(room, 'watcher', { clock })
        send(room, a, { type: 'pose', t: clock.time, pose: pose(MUSEUM, { x: 1 }) })
        send(room, a, { type: 'pose', t: clock.time - 500, pose: pose(MUSEUM, { x: 1.1 }) })
        expect(watcher.last('pose').t).toBe(clock.time + 1)
        send(room, a, { type: 'pose', t: clock.time + 60_000, pose: pose(MUSEUM, { x: 1.2 }) })
        expect(watcher.last('pose').t).toBe(clock.time + 2)
        clock.time += MOVEMENT.settleMs
        send(room, a, { type: 'pose', t: clock.time, pose: pose(MUSEUM, { x: 1.3 }),
            history: [{ t: clock.time - 200, x: 30, z: 10, yaw: 0 }, { t: clock.time - 100, x: 1.25, z: 10, yaw: 0 }] })
        expect(watcher.last('pose').history).toBeUndefined()
        send(room, a, { type: 'pose', t: clock.time + 100, pose: pose(MUSEUM, { x: 1.35 }),
            history: [{ t: clock.time + 50, x: 1.32, z: 10, yaw: 0 }] })
        expect(watcher.last('pose').history).toHaveLength(1)

        send(room, a, { type: 'pose', t: clock.time + 200, pose: pose(MUSEUM, { x: 1.35, seat: 'room-1-bench-1:l1' }) })
        expect(watcher.last('pose').pose.seat).toBe('room-1-bench-1:l1')
        send(room, b, { type: 'pose', t: clock.time + 200, pose: pose(MUSEUM, { x: 1.4, seat: 'room-1-bench-1:l1' }) })
        expect(watcher.last('pose').pose.seat).toBeUndefined()
        send(room, b, { type: 'pose', t: clock.time + 300, pose: pose(MUSEUM, { x: 1.4, seat: 'room-1-bench-1:l2' }) })
        expect(watcher.last('pose').pose.seat).toBe('room-1-bench-1:l2')
    })

    it('answers a join link by invite code only, and points full visitors at more rooms', () => {
        const { room, clock } = setup({ rooms: 3, maxVisitors: 3 })
        const friend = join(room, 'friend', { world: ALBUM, clock })
        const invite = friend.last('welcome').invite
        expect(invite).toMatch(/^[0-9a-z]{12}$/)
        const waiting = join(room, 'waiting', { world: null })
        const joiner = peer('joiner')
        room.connect(joiner, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, follow: invite }))
        expect(joiner.last('welcome')).toMatchObject({ rooms: 3, follow: { id: friend.id, ...ALBUM, x: 0, z: 10, yaw: 0 } })
        joiner.id = joiner.last('welcome').id
        expect(friend.last('welcome').follow).toBeUndefined()
        // Every visitor in a world sees the others' ids, but an id is not an invite.
        const extra = peer('extra')
        room.connect(extra, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, follow: waiting.last('welcome').invite }))
        expect(extra.last('full')).toEqual({ type: 'full', maxVisitors: 3, rooms: 3 })
        send(room, joiner, { type: 'leave' })
        const self = peer('self')
        room.disconnect(waiting)
        room.connect(self, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, follow: joiner.last('welcome').invite }))
        // In the room but not standing anywhere yet.
        expect(self.last('welcome').follow).toEqual({ id: joiner.id })
        room.disconnect(self)
        const stranger = peer('stranger')
        room.connect(stranger, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, follow: 'aaaaaaaaaaaa' }))
        expect(stranger.last('welcome').follow).toEqual({})
        // A retried hello is answered with the same invite.
        const first = stranger.last('welcome').invite
        send(room, stranger, { type: 'hello', version: PROTOCOL_VERSION })
        expect(stranger.last('welcome')).toMatchObject({ invite: first, resumed: true })
    })

    it('tells visitors how many people are in the room before they publish a pose', () => {
        const { room, clock } = setup()
        join(room, 'first', { clock })
        const browsing = join(room, 'browsing', { clock, world: null })
        expect(browsing.last('welcome').here).toBe(2)
        join(room, 'third', { clock })
        send(room, browsing, { type: 'ping', n: 1, t: 0 })
        expect(browsing.last('pong').here).toBe(3)
    })

    it('welcomes visitors with anonymous ids, relays poses, and sends late joiners a snapshot', () => {
        const { room, clock } = setup()
        const first = join(room, 'first', { clock })
        expect(first.id).toMatch(/^v[0-9a-z]{10}$/)
        expect(first.last('welcome')).toMatchObject({ version: PROTOCOL_VERSION, now: clock.time, maxVisitors: 12, resumed: false })
        const second = join(room, 'second', { clock, avatar: 'kenji' })
        expect(second.id).not.toBe(first.id)
        expect(second.last('pose')).toMatchObject({ id: first.id, avatar: 'mei', pose: { ...MUSEUM, z: 10 } })
        expect(first.last('pose')).toMatchObject({ id: second.id, avatar: 'kenji' })
        expect(room.visitorCount).toBe(2)

        first.take()
        clock.time += 50
        send(room, second, { type: 'pose', t: clock.time, pose: pose(MUSEUM, { x: 1, speed: 2, avatar: 'x' }), avatar: 'luca' })
        expect(first.last('pose')).toMatchObject({ id: second.id, avatar: 'luca', t: clock.time, pose: { x: 1, speed: 2 } })
        expect(second.last('pose').id).toBe(first.id)

        // Earlier samples ride along only when the stamp was accepted as sent.
        const history = [{ t: clock.time - 100, x: 0.9, z: 10, yaw: 0, height: 0, speed: 2 }]
        send(room, second, { type: 'pose', t: clock.time, pose: pose(MUSEUM, { x: 1.1, speed: 2 }), history })
        expect(first.last('pose').history).toEqual(history)
        // Room time stamps outside the accepted window are replaced by arrival time.
        send(room, second, { type: 'pose', t: clock.time + 60000, pose: pose(MUSEUM, { x: 2 }),
            history: [{ t: clock.time + 59000, x: 2, z: 10, yaw: 0 }] })
        expect(first.last('pose').t).toBe(clock.time)
        expect(first.last('pose').history).toBeUndefined()
        send(room, second, { type: 'pose', t: clock.time - 60000, pose: pose(MUSEUM, { x: 2 }) })
        expect(first.last('pose').t).toBe(clock.time)
    })

    it('isolates spaces and layouts and announces departures to the old space', () => {
        const { room, clock } = setup()
        const first = join(room, 'first', { clock })
        const sameSpaceOtherLayout = join(room, 'other-layout', { clock, world: OTHER_LAYOUT })
        const album = join(room, 'album', { clock, world: ALBUM })
        expect(sameSpaceOtherLayout.take('pose')).toEqual([])
        expect(album.take('pose')).toEqual([])
        expect(first.take('pose')).toEqual([])

        const mover = join(room, 'mover', { clock })
        expect(first.take('pose').map(message => message.id)).toEqual([mover.id])
        send(room, mover, { type: 'pose', t: clock.time, pose: pose(ALBUM) })
        expect(first.last('leave')).toEqual({ type: 'leave', id: mover.id })
        expect(album.last('pose').id).toBe(mover.id)
        expect(mover.last('pose').id).toBe(album.id)
        expect(sameSpaceOtherLayout.inbox.some(message => message.id === mover.id)).toBe(false)

        album.take()
        send(room, mover, { type: 'leave' })
        expect(album.last('leave').id).toBe(mover.id)
        send(room, mover, { type: 'emote', t: clock.time, emote: { id: 'wave', startedAt: clock.time } })
        expect(album.inbox.filter(message => message.type === 'emote')).toEqual([])
    })

    it('rejects a full room with 4001 and an unsupported version with 4002', () => {
        const { room, clock } = setup({ maxVisitors: 2 })
        join(room, 'a', { clock })
        join(room, 'b', { clock })
        const late = peer('late')
        room.connect(late, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION }))
        expect(late.take()).toEqual([{ type: 'full', maxVisitors: 2 }])
        expect(late.closed.code).toBe(CLOSE_CODES.full)
        expect(room.visitorCount).toBe(2)

        const old = peer('old')
        room.connect(old)
        room.receive(old, JSON.stringify({ type: 'hello', version: PROTOCOL_VERSION + 1 }))
        expect(old.take()).toEqual([{ type: 'incompatible', version: PROTOCOL_VERSION, minVersion: expect.any(Number) }])
        expect(old.closed.code).toBe(CLOSE_CODES.incompatible)
    })

    it('requires hello first, answers a retried hello, and reports invalid input without crashing', () => {
        const { room, clock } = setup()
        const visitor = peer()
        room.connect(visitor)
        send(room, visitor, { type: 'ping', n: 1, t: 1 })
        expect(visitor.take()).toEqual([{ type: 'presence', here: 0 }])
        send(room, visitor, { type: 'emote', id: null, t: 1 })
        expect(visitor.take()).toEqual([{ type: 'error', code: expect.any(String) }])
        room.receive(visitor, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION }))
        const welcome = visitor.last('welcome')
        clock.time += 2000
        room.receive(visitor, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION }))
        expect(visitor.last('welcome')).toMatchObject({ id: welcome.id, token: welcome.token, resumed: true })
        visitor.take()
        room.receive(visitor, '{"type":"pose","t":1,"pose":{"x":"1"}}')
        room.receive(visitor, 'x'.repeat(5000))
        expect(visitor.take()).toEqual([{ type: 'error', code: 'invalid' }])
        clock.time += 1500
        room.receive(visitor, 'not json')
        expect(visitor.take()).toEqual([{ type: 'error', code: 'invalid' }])
        send(room, visitor, { type: 'ping', n: 9, t: 12.5 })
        expect(visitor.take()).toEqual([{ type: 'pong', n: 9, t: 12.5, now: clock.time, here: 1, others: 0 }])
        // Receive without connect (a host that forgot) still works.
        const stray = peer()
        room.receive(stray, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION }))
        expect(stray.last('welcome')).toBeTruthy()
    })

    it('throttles floods and disconnects a peer that keeps flooding', () => {
        const { room, clock } = setup()
        const watcher = join(room, 'watcher', { clock })
        const flood = join(room, 'flood', { clock })
        watcher.take()
        for (let index = 0; index < RATE_LIMIT.burst + 20; index += 1) {
            send(room, flood, { type: 'pose', t: clock.time, pose: pose(MUSEUM, { x: index / 100 }) })
        }
        expect(watcher.take('pose').length).toBeLessThanOrEqual(RATE_LIMIT.burst)
        expect(flood.last('error')).toEqual({ type: 'error', code: 'rate-limited' })
        // A steady 20 Hz stream is never throttled.
        clock.time += 5000
        flood.take()
        for (let index = 0; index < 200; index += 1) {
            clock.time += 1000 / RATE_LIMIT.messagesPerSecond
            send(room, flood, { type: 'pose', t: Math.round(clock.time), pose: pose(MUSEUM, { x: index / 100 }) })
        }
        expect(flood.take('error')).toEqual([])
        for (let index = 0; index < RATE_LIMIT.closeAfterDropped + RATE_LIMIT.burst; index += 1) {
            send(room, flood, { type: 'ping', n: index, t: 0 })
        }
        expect(flood.closed.code).toBe(CLOSE_CODES.rateLimited)
        expect(watcher.last('leave').id).toBe(flood.id)
        expect(room.visitorCount).toBe(1)
    })

    it('grants each wheelchair to one rider, denies contenders, and strips unclaimed seats from poses', () => {
        const { room, clock } = setup()
        const a = join(room, 'a', { clock })
        const b = join(room, 'b', { clock })
        const watcher = join(room, 'c', { clock })
        for (const visitor of [a, b, watcher]) visitor.take()
        const claim = (visitor, req, chair = 'wheelchair-1', world = MUSEUM) => send(room, visitor, { type: 'chair-claim', req, chair, ...world })

        // Two claims race; the first to reach the room wins.
        claim(a, 1)
        claim(b, 7)
        expect(a.last('chair-grant')).toMatchObject({ chair: 'wheelchair-1', rider: a.id, req: 1 })
        expect(b.take('chair-grant')).toEqual([expect.objectContaining({ rider: a.id })])
        expect(b.last('chair-deny')).toEqual({ type: 'chair-deny', chair: 'wheelchair-1', req: 7, reason: 'taken', rider: a.id })
        expect(watcher.last('chair-grant')).toMatchObject({ rider: a.id })
        expect(watcher.last('chair-grant').req).toBeUndefined()
        claim(a, 2)
        expect(a.last('chair-grant')).toMatchObject({ req: 2 })
        claim(b, 8, 'wheelchair-1', ALBUM)
        expect(b.last('chair-deny')).toMatchObject({ req: 8, reason: 'elsewhere' })

        const riding = pose(MUSEUM, { speed: 12, wheelchair: { id: 'wheelchair-1', wheelAngle: -3, turnAngle: 0.2 } })
        send(room, b, { type: 'pose', t: clock.time, pose: { ...riding, x: 3 } })
        expect(watcher.last('pose')).toMatchObject({ id: b.id, pose: { speed: 8 } })
        expect(watcher.last('pose').pose.wheelchair).toBeUndefined()
        send(room, a, { type: 'pose', t: clock.time, pose: riding })
        expect(watcher.last('pose').pose.wheelchair.id).toBe('wheelchair-1')

        // Only the rider may park it; the park is echoed with its request id.
        send(room, b, { type: 'chair-park', req: 9, chair: 'wheelchair-1', ...MUSEUM, x: 5, z: 5, yaw: 0 })
        expect(b.last('chair-deny')).toMatchObject({ req: 9, reason: 'not-rider', rider: a.id })
        send(room, a, { type: 'chair-park', req: 3, chair: 'wheelchair-1', ...MUSEUM, x: 1, z: 9, yaw: 0.3, wheelAngle: -3 })
        const parked = a.last('chair-park')
        expect(parked).toMatchObject({ req: 3, x: 1, z: 9, yaw: 0.3, wheelAngle: -3 })
        expect(watcher.last('chair-park')).toMatchObject({ by: a.id, seq: parked.seq })
        // A retried park whose acknowledgement was lost is acknowledged again.
        send(room, a, { type: 'chair-park', req: 3, chair: 'wheelchair-1', ...MUSEUM, x: 1, z: 9, yaw: 0.3 })
        expect(a.take('chair-park').at(-1)).toMatchObject({ req: 3, seq: parked.seq })

        claim(b, 10)
        expect(b.last('chair-grant')).toMatchObject({ rider: b.id, req: 10 })
        // Claiming a second chair releases the first where the rider was.
        send(room, b, { type: 'pose', t: clock.time, pose: { ...riding, x: 2, z: 8 } })
        claim(b, 11, 'wheelchair-2')
        expect(watcher.last('chair-park')).toMatchObject({ chair: 'wheelchair-1', x: 2, z: 8, by: b.id })
        // A park far from the rider is pinned to where the rider is.
        send(room, b, { type: 'chair-park', req: 12, chair: 'wheelchair-2', ...MUSEUM, x: 40, z: 40, yaw: 0 })
        expect(watcher.last('chair-park')).toMatchObject({ chair: 'wheelchair-2', x: 2, z: 8 })
        // A rider who sent nothing for a while (nobody watching) may have
        // driven on that far meanwhile: the chair stays where it was left.
        claim(b, 13, 'wheelchair-2')
        send(room, b, { type: 'pose', t: clock.time, pose: { ...riding, x: 2, z: 8, wheelchair: { ...riding.wheelchair, id: 'wheelchair-2' } } })
        clock.time += 1500
        send(room, b, { type: 'chair-park', req: 14, chair: 'wheelchair-2', ...MUSEUM, x: 2, z: 30, yaw: 0 })
        expect(watcher.last('chair-park')).toMatchObject({ chair: 'wheelchair-2', x: 2, z: 30 })
        claim(b, 15, 'wheelchair-2')
        clock.time += 1500
        send(room, b, { type: 'chair-park', req: 16, chair: 'wheelchair-2', ...MUSEUM, x: 2, z: 70, yaw: 0 })
        expect(watcher.last('chair-park')).toMatchObject({ chair: 'wheelchair-2', x: 2, z: 8 })

        const pong = (() => {
            send(room, watcher, { type: 'ping', n: 1, t: 0 })
            return watcher.last('pong')
        })()
        expect(pong.chairs.map(entry => entry.chair).sort()).toEqual(['wheelchair-1', 'wheelchair-2'])
        // The table is bounded per space, but made-up chair ids cannot lock real
        // chairs out: a new claim forgets the chair nobody rides that changed longest ago.
        for (let index = 3; index <= 9; index += 1) claim(watcher, 20 + index, `wheelchair-${index}`)
        expect(watcher.last('chair-grant')).toMatchObject({ chair: 'wheelchair-9', rider: watcher.id })
        send(room, watcher, { type: 'ping', n: 2, t: 0 })
        const table = watcher.last('pong').chairs.map(entry => entry.chair)
        expect(table.length).toBeLessThanOrEqual(LIMITS.maxChairsPerSpace)
        expect(table).toContain('wheelchair-9')
        // Only a table of chairs that are all ridden refuses a new one.
        const d = join(room, 'd', { clock })
        const e = join(room, 'e', { clock })
        claim(b, 30, 'wheelchair-30')
        claim(d, 31, 'wheelchair-31')
        claim(a, 35, 'wheelchair-35')
        claim(e, 32, 'wheelchair-32')
        expect(e.last('chair-deny')).toMatchObject({ reason: 'unknown' })
        // One chair at a time: boarding another parks the first.
        claim(d, 33, 'wheelchair-30')
        expect(d.last('chair-deny')).toMatchObject({ reason: 'taken', rider: b.id })
        claim(b, 34, 'wheelchair-31')
        expect(b.last('chair-deny')).toMatchObject({ reason: 'taken' })
    })

    it('releases a disconnected rider’s chair where it stopped and tells late joiners', () => {
        const { room, clock } = setup()
        const rider = join(room, 'rider', { clock })
        const watcher = join(room, 'watcher', { clock })
        send(room, rider, { type: 'chair-claim', req: 1, chair: 'wheelchair-2', ...MUSEUM })
        send(room, rider, { type: 'pose', t: clock.time, pose: pose(MUSEUM, { x: 4, z: 6, yaw: 1,
            wheelchair: { id: 'wheelchair-2', wheelAngle: -9, turnAngle: 0.1 } }) })
        room.disconnect(rider)
        room.disconnect(rider)
        expect(watcher.last('chair-park')).toMatchObject({ chair: 'wheelchair-2', x: 4, z: 6, yaw: 1, wheelAngle: -9, by: rider.id })
        expect(watcher.last('leave').id).toBe(rider.id)
        const late = join(room, 'late', { clock })
        expect(late.last('chair-park')).toMatchObject({ chair: 'wheelchair-2', x: 4, z: 6 })
        send(room, late, { type: 'chair-claim', req: 1, chair: 'wheelchair-2', ...MUSEUM })
        expect(late.last('chair-grant').rider).toBe(late.id)
        const later = join(room, 'later', { clock })
        expect(later.last('chair-grant')).toMatchObject({ chair: 'wheelchair-2', rider: late.id })
        // Leaving the space also releases the chair.
        send(room, late, { type: 'pose', t: clock.time, pose: pose(ALBUM) })
        expect(later.last('chair-park')).toMatchObject({ chair: 'wheelchair-2', by: late.id })
    })

    it('resumes a visitor with its token, keeping its id and seat; a stale token gets a new id', () => {
        const { room, clock } = setup()
        const rider = join(room, 'rider', { clock })
        const watcher = join(room, 'watcher', { clock })
        send(room, rider, { type: 'chair-claim', req: 1, chair: 'wheelchair-1', ...MUSEUM })
        watcher.take()
        const replacement = peer('replacement')
        room.connect(replacement, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, resume: { id: rider.id, token: rider.token } }))
        expect(replacement.last('welcome')).toMatchObject({ id: rider.id, resumed: true, chairs: [{ chair: 'wheelchair-1', rider: rider.id }] })
        expect(replacement.last('pose').id).toBe(watcher.id)
        expect(rider.closed.code).toBe(CLOSE_CODES.replaced)
        expect(watcher.take('leave')).toEqual([])
        room.disconnect(rider)
        expect(room.visitorCount).toBe(2)

        const impostor = peer()
        room.connect(impostor, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, resume: { id: rider.id, token: 'zzzzzzzzzzzzzzzzzzzz' } }))
        expect(impostor.last('welcome').id).not.toBe(rider.id)
        // After a restart the old id is free and is kept.
        const fresh = setup().room
        const back = peer()
        fresh.connect(back, encodeMessage({ type: 'hello', version: PROTOCOL_VERSION, resume: { id: rider.id, token: rider.token } }))
        expect(back.last('welcome')).toMatchObject({ id: rider.id, token: rider.token, resumed: false })
    })

    it('restores peers and chair claims from attachments after hibernation', () => {
        const { room, clock, persisted } = setup()
        const rider = join(room, 'rider', { clock })
        const walker = join(room, 'walker', { clock })
        send(room, rider, { type: 'chair-claim', req: 1, chair: 'wheelchair-1', ...MUSEUM })
        send(room, walker, { type: 'chair-claim', req: 1, chair: 'wheelchair-2', ...MUSEUM })
        send(room, walker, { type: 'chair-park', req: 2, chair: 'wheelchair-2', ...MUSEUM, x: 3, z: 9, yaw: 1 })
        clock.time += 1500
        send(room, rider, { type: 'pose', t: clock.time, pose: pose(MUSEUM, { x: 1, wheelchair: { id: 'wheelchair-1', wheelAngle: 2 } }) })
        const attachments = new Map([[rider, room.serialize(rider)], [walker, room.serialize(walker)]])
        expect(persisted.get(rider)).toEqual(attachments.get(rider))
        for (const attachment of attachments.values()) expect(JSON.stringify(attachment).length).toBeLessThan(2048)
        expect(room.serialize(peer())).toBeNull()

        // Worst case: a full chair table with extreme values still fits a 2 KiB attachment with room to spare.
        const { room: crowded, clock: crowdedClock } = setup()
        const owner = join(crowded, 'owner', { clock: crowdedClock, world: { space: `album:${'x'.repeat(100)}`, layout: 'z'.repeat(24) } })
        const ownerWorld = { space: `album:${'x'.repeat(100)}`, layout: 'z'.repeat(24) }
        for (let index = 1; index <= 4; index += 1) {
            send(crowded, owner, { type: 'chair-claim', req: index, chair: `wheelchair-${index + 10}`, ...ownerWorld })
            send(crowded, owner, { type: 'pose', t: crowdedClock.time, pose: pose(ownerWorld, { x: -4999.999, z: -4999.999, yaw: -3.14159,
                wheelchair: { id: `wheelchair-${index + 10}`, wheelAngle: -9999999.999, turnAngle: -63.9999 } }) })
            send(crowded, owner, { type: 'chair-park', req: 20 + index, chair: `wheelchair-${index + 10}`, ...ownerWorld,
                x: -4999.999, z: -4999.999, yaw: -3.14159, wheelAngle: -9999999.999, turnAngle: -63.9999 })
        }
        send(crowded, owner, { type: 'chair-claim', req: 30, chair: 'wheelchair-11', ...ownerWorld })
        send(crowded, owner, { type: 'pose', t: crowdedClock.time, pose: pose(ownerWorld, { x: -4999.999, z: -4999.999, yaw: -3.14159,
            emote: { id: 'renegade', startedAt: crowdedClock.time }, wheelchair: { id: 'wheelchair-11', wheelAngle: -9999999.999, turnAngle: -63.9999 } }) })
        const worst = crowded.serialize(owner)
        expect(worst.chairs).toHaveLength(4)
        if (globalThis.process?.env.MUSEUM_NET_REPORT) globalThis.process.stderr.write(`worst attachment ${JSON.stringify(worst).length} bytes\n`)
        expect(JSON.stringify(worst).length).toBeLessThan(1400)

        const { room: woken, clock: wakeClock } = setup()
        wakeClock.time = clock.time + 60000
        for (const [socket, attachment] of attachments) expect(woken.restore(socket, structuredClone(attachment))).toBe(true)
        expect(woken.visitorCount).toBe(2)
        const late = join(woken, 'late', { clock: wakeClock })
        expect(late.take('chair-grant')).toEqual([expect.objectContaining({ chair: 'wheelchair-1', rider: rider.id })])
        expect(late.last('chair-park')).toMatchObject({ chair: 'wheelchair-2', x: 3, z: 9 })
        expect(late.take('pose').map(message => message.id).sort()).toEqual([rider.id, walker.id].sort())
        send(woken, late, { type: 'chair-claim', req: 1, chair: 'wheelchair-1', ...MUSEUM })
        expect(late.last('chair-deny')).toMatchObject({ reason: 'taken', rider: rider.id })
        rider.take()
        send(woken, rider, { type: 'ping', n: 1, t: 0 })
        expect(rider.last('pong').now).toBe(wakeClock.time)
        woken.disconnect(rider)
        expect(late.last('chair-park')).toMatchObject({ chair: 'wheelchair-1', x: 1, wheelAngle: 2 })

        expect(woken.restore(peer(), null)).toBe(false)
        expect(woken.restore(peer(), { ...attachments.get(walker) })).toBe(false)
        expect(woken.restore(peer(), { ...attachments.get(walker), v: 99 })).toBe(false)
        expect(woken.restore(peer(), { ...attachments.get(walker), id: 'nope' })).toBe(false)
        expect(woken.restore(peer(), { ...attachments.get(walker), avatar: 7 })).toBe(false)
        const garbled = peer()
        expect(woken.restore(garbled, { ...attachments.get(walker), id: 'vzzzzzzzzzz', world: ['bad space', '?'], chairs: 'x' })).toBe(true)
        expect(woken.serialize(garbled).world).toBeNull()
    })

    it('sweeps idle visitors and unwelcomed sockets and reports the next wake time', () => {
        const { room, clock } = setup({ idleTimeoutMs: 5000, pendingTimeoutMs: 1000 })
        expect(room.sweep()).toBeNull()
        const idle = join(room, 'idle', { clock })
        const watcher = join(room, 'watcher', { clock })
        const silent = peer('silent')
        room.connect(silent)
        expect(room.sweep()).toBe(clock.time + 1000)
        clock.time += 1000
        expect(room.sweep()).toBe(clock.time - 1000 + 5000)
        expect(silent.closed.code).toBe(CLOSE_CODES.invalid)
        clock.time += 3000
        send(room, watcher, { type: 'ping', n: 1, t: 0 })
        clock.time += 1000
        expect(room.sweep()).toBe(clock.time - 1000 + 5000)
        expect(idle.closed.code).toBe(CLOSE_CODES.idle)
        expect(watcher.last('leave').id).toBe(idle.id)
        expect(room.visitorCount).toBe(1)
    })

    it('relays passages, arrivals and emotes with room-clamped timing', () => {
        const { room, clock } = setup()
        const traveller = join(room, 'traveller', { clock })
        const watcher = join(room, 'watcher', { clock })
        const albumWatcher = join(room, 'albumWatcher', { clock, world: ALBUM })
        send(room, traveller, { type: 'emote', t: clock.time, emote: { id: 'griddy', startedAt: clock.time + 99999 } })
        expect(watcher.last('emote')).toMatchObject({ id: traveller.id, emote: { id: 'griddy', startedAt: clock.time + TIMING.maxFutureMs } })
        send(room, traveller, { type: 'pose', t: clock.time, pose: pose(MUSEUM, { emote: { id: 'griddy', startedAt: 1 } }) })
        expect(watcher.last('pose').pose.emote.startedAt).toBe(clock.time - TIMING.maxEmoteAgeMs)
        send(room, traveller, { type: 'emote', t: clock.time, emote: null })
        expect(watcher.last('emote').emote).toBeNull()

        send(room, traveller, { type: 'passage', t: clock.time, paintingId: 'p1', startedAt: clock.time + 5000, pose: pose(MUSEUM) })
        expect(watcher.last('passage')).toMatchObject({ paintingId: 'p1', startedAt: clock.time })
        const late = join(room, 'late', { clock })
        expect(late.last('passage')).toMatchObject({ id: traveller.id, paintingId: 'p1' })
        // A passage claimed from a space the traveller is not in is ignored.
        send(room, traveller, { type: 'passage', t: clock.time, paintingId: 'p2', startedAt: clock.time, pose: pose(ALBUM) })
        expect(albumWatcher.take('passage')).toEqual([])

        clock.time += 900
        send(room, traveller, { type: 'arrival', t: clock.time, paintingId: 'exit', startedAt: clock.time - 50, pose: pose(ALBUM) })
        expect(albumWatcher.last('arrival')).toMatchObject({ id: traveller.id, paintingId: 'exit', startedAt: clock.time - 50 })
        expect(watcher.last('leave').id).toBe(traveller.id)
        clock.time += 5000
        const albumLate = join(room, 'albumLate', { clock, world: ALBUM })
        expect(albumLate.last('pose').id).toBeDefined()
    })

    it('relays prop use to visitors in the same world that draw it, and shows later visitors what was left changed', () => {
        const { room, clock, persisted } = setup()
        const ringer = join(room, 'ringer', { clock })
        const neighbour = join(room, 'neighbour', { clock })
        const older = join(room, 'older', { clock, props: false })
        const elsewhere = join(room, 'elsewhere', { clock, world: ALBUM })
        expect(ringer.last('welcome').props).toBe(true)
        expect(persisted.get(ringer).props).toBe(true)
        expect(persisted.get(older).props).toBeUndefined()

        send(room, ringer, { type: 'prop', prop: 'prop:reception-bell' })
        expect(neighbour.take('prop')).toEqual([{ type: 'prop', id: ringer.id, prop: 'prop:reception-bell' }])
        expect(older.take('prop')).toEqual([])
        expect(elsewhere.take('prop')).toEqual([])
        expect(ringer.take('prop')).toEqual([])

        send(room, ringer, { type: 'prop', prop: 'prop:zen-lantern-0', state: 0 })
        send(room, neighbour, { type: 'prop', prop: 'prop:zen-lantern-1', state: 0 })
        send(room, ringer, { type: 'prop', prop: 'prop:zen-lantern-0', state: 1 })
        expect(neighbour.last('prop')).toMatchObject({ id: ringer.id, prop: 'prop:zen-lantern-0', state: 1 })
        // Only lasting changes are remembered, newest per prop, for visitors who arrive later.
        const late = join(room, 'late', { clock })
        expect(late.take('prop')).toEqual([
            { type: 'prop', prop: 'prop:zen-lantern-1', state: 0, restore: true },
            { type: 'prop', prop: 'prop:zen-lantern-0', state: 1, restore: true },
        ])
        expect(join(room, 'lateOlder', { clock, props: false }).take('prop')).toEqual([])
        // Out of a world, nothing is relayed; a made-up flood keeps only the newest per world.
        send(room, elsewhere, { type: 'leave' })
        send(room, elsewhere, { type: 'prop', prop: 'prop:x', state: 3 })
        for (let index = 0; index < LIMITS.maxPropsPerSpace + 5; index += 1) {
            clock.time += 100
            send(room, ringer, { type: 'prop', prop: `prop:junk-${index}`, state: 2 })
        }
        const latest = join(room, 'latest', { clock }).take('prop')
        expect(latest).toHaveLength(LIMITS.maxPropsPerSpace)
        expect(latest.at(-1).prop).toBe(`prop:junk-${LIMITS.maxPropsPerSpace + 4}`)
        // Restored after hibernation, a peer still gets prop news.
        const { room: woken } = setup()
        const back = peer('back')
        expect(woken.restore(back, room.serialize(neighbour))).toBe(true)
        const fresh = join(woken, 'fresh', { clock })
        send(woken, fresh, { type: 'prop', prop: 'prop:lair-red-button' })
        expect(back.last('prop')).toMatchObject({ id: fresh.id, prop: 'prop:lair-red-button' })
    })
})
