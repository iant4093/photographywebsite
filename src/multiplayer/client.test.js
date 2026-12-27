import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { museumVisitorPoseAt } from '../utils/museumVisitorMotion'
import { MUSEUM_VISITOR_FADE_MS, museumPosePredictable, openMuseumRoom } from './client'
import { openMuseumConnection } from './connection'
import { createMuseumRoom } from './room'
import { decodeMessage, encodeMessage, TIMING } from './protocol'
import { createRoomTransport, simulateNetwork } from './transport'

const MUSEUM = { space: 'museum:abc', layout: 'aaa' }
const ALBUM = { space: 'album:x:2', layout: 'ccc' }
const stand = { x: 0, z: 10, yaw: 0, height: 0, speed: 0 }
const rooms = []

beforeEach(() => {
    vi.useFakeTimers({ now: 1_700_000_000_000 })
})

afterEach(() => {
    rooms.splice(0).forEach(room => room.close())
    vi.useRealTimers()
})

function seeded(seed) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 2 ** 32
    }
}

// A visitor on `room`, optionally with a skewed wall clock and a simulated network.
function visit(room, { skew = 0, network = null, avatarId = 'mei', events = null, transport, ...options } = {}) {
    const roster = { current: [] }
    const statuses = []
    const now = () => Date.now() + skew
    let factory = transport ?? (() => createRoomTransport(room.core))
    if (network) {
        const base = factory
        factory = () => simulateNetwork(base(), network, { random: seeded(network.seed ?? 5) })
    }
    const client = openMuseumRoom({
        avatarId,
        onRosterChange: list => { roster.current = list },
        onStatus: status => statuses.push(status),
        connect: settings => openMuseumConnection({ ...settings, transport: factory, now, events, storage: null }),
        monotonic: () => Date.now(),
        wallClock: now,
        events,
        ...options,
    })
    rooms.push(client)
    return { client, roster, statuses }
}

function createRoom() {
    return { core: createMuseumRoom() }
}

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

describe('museum room client', () => {
    it('shares poses as snapshot timelines, announces the chosen avatar, and isolates places', async () => {
        const room = createRoom()
        const first = visit(room)
        await settle()
        first.client.publish(MUSEUM, stand)
        const second = visit(room, { avatarId: 'kenji' })
        const elsewhere = visit(room)
        await settle()
        second.client.publish(MUSEUM, { ...stand, x: 1 })
        elsewhere.client.publish({ ...MUSEUM, layout: 'zzz' }, { ...stand, x: 2 })
        await settle()
        expect(second.roster.current.map(visitor => visitor.id)).toEqual([first.client.id])
        expect(first.roster.current).toHaveLength(1)
        const [visitor] = first.roster.current
        expect(visitor.avatar.id).toBe('kenji')
        expect(visitor.pose).toMatchObject({ ...MUSEUM, x: 1 })
        expect(visitor.timeline.samples).toHaveLength(1)
        expect(elsewhere.roster.current).toEqual([])

        // Throttled to the update rate, then sent.
        second.client.publish(MUSEUM, { ...stand, x: 1.5, speed: 2 })
        await settle()
        expect(visitor.pose.x).toBe(1)
        await settle(110)
        second.client.publish(MUSEUM, { ...stand, x: 1.5, speed: 2 })
        await settle()
        expect(visitor.pose.x).toBe(1.5)
        second.client.setAvatar('luca')
        second.client.setAvatar('luca')
        await settle()
        expect(first.roster.current[0].avatar.id).toBe('luca')

        second.client.idle()
        await settle()
        expect(visitor.pose).toMatchObject({ speed: 0 })
        second.client.idle()
        second.client.leave()
        await settle()
        // A visitor who leaves fades away rather than blinking out.
        expect(first.roster.current).toEqual([expect.objectContaining({ fadingSince: expect.any(Number) })])
        await settle(MUSEUM_VISITOR_FADE_MS)
        expect(first.roster.current).toEqual([])
        second.client.publish(ALBUM, stand)
        await settle()
        expect(first.roster.current).toEqual([])
    })

    it('keeps looping dances in phase across clients with skewed clocks', async () => {
        const room = createRoom()
        const dancer = visit(room, { skew: -2500, network: { latency: 150, jitter: 60 } })
        const watcher = visit(room, { skew: 4000, network: { latency: 90, jitter: 30, seed: 9 } })
        await settle(3000)
        watcher.client.publish(MUSEUM, stand)
        dancer.client.publish(MUSEUM, { ...stand, x: 1 })
        await settle(3000)
        const startedAt = Date.now() - 2500
        dancer.client.publish(MUSEUM, { ...stand, x: 1, emote: { id: 'griddy', startedAt } })
        await settle(1000)
        const [visitor] = watcher.roster.current
        const shown = museumVisitorPoseAt(visitor, Date.now())
        // Same real instant: watcher local time = dancer local time + 6500 ms.
        expect(Math.abs(shown.emote.startedAt - (startedAt + 6500))).toBeLessThan(50)
    })

    it('renders a visitor who stood still before we joined at the normal delay once they move', async () => {
        const room = createRoom()
        const stander = visit(room, { network: { latency: 150, jitter: 60 } })
        await settle(1000)
        stander.client.publish(MUSEUM, stand)
        // The room's snapshot for a newcomer keeps the standing pose's old stamp.
        await settle(1900)
        const newcomer = visit(room, { skew: 2500, network: { latency: 150, jitter: 60, seed: 3 } })
        await settle(1000)
        newcomer.client.publish(MUSEUM, { ...stand, x: 3 })
        await settle(500)
        const [visitor] = newcomer.roster.current
        for (let step = 1; step <= 20; step += 1) {
            stander.client.publish(MUSEUM, { ...stand, z: 10 - step * 0.15, speed: 1.5 })
            await settle(100)
        }
        await settle(400)
        // Two network legs with jitter, the send interval (a straight walk
        // speaks every 200 ms) and a margin; the snapshot's age (about 2 s)
        // would put it far above.
        expect(visitor.timeline.target).toBeLessThan(2 * (150 + 60) + 200 + 50)
        const shown = museumVisitorPoseAt(visitor, Date.now())
        expect(shown.z).toBeLessThan(9)
    })

    it('replays passages after the render delay and lets a traveller finish before leaving', async () => {
        const room = createRoom()
        const traveller = visit(room)
        const watcher = visit(room)
        await settle()
        watcher.client.publish(MUSEUM, stand)
        traveller.client.publish(MUSEUM, { ...stand, x: 1, emote: { id: 'wave', startedAt: Date.now() } })
        await settle(200)
        const [visitor] = watcher.roster.current
        traveller.client.beginPassage(MUSEUM, 'painting-1')
        traveller.client.beginPassage(MUSEUM, 'painting-1')
        await settle()
        expect(visitor.passage).toMatchObject({ paintingId: 'painting-1', pose: { x: 1 } })
        expect(visitor.passage.pose.emote).toBeUndefined()
        expect(visitor.passage.startedAt).toBeGreaterThanOrEqual(Date.now() - 1)
        const late = visit(room)
        await settle()
        late.client.publish(MUSEUM, { ...stand, x: -1 })
        await settle()
        expect(late.roster.current[0].passage).toMatchObject({ paintingId: 'painting-1' })

        traveller.client.finishPassage(ALBUM, 'album-exit-near', { x: 0, z: -2, yaw: 0 })
        await settle()
        // The leave waits for the departure animation to finish.
        const travellerShown = () => watcher.roster.current.some(visitor => visitor.id === traveller.client.id)
        expect(travellerShown()).toBe(true)
        await settle(1400)
        expect(travellerShown()).toBe(false)

        const albumWatcher = visit(room)
        await settle()
        albumWatcher.client.publish(ALBUM, { ...stand, x: 3 })
        traveller.client.beginPassage(ALBUM, 'album-exit-far')
        await settle()
        traveller.client.finishPassage(MUSEUM, 'painting-1', stand)
        await settle()
        expect(watcher.roster.current.find(visitor => visitor.id === traveller.client.id).arrival)
            .toMatchObject({ paintingId: 'painting-1', pose: { ...MUSEUM, x: 0 } })
        traveller.client.finishPassage(MUSEUM, 'x', { x: NaN, z: 0, yaw: 0 })
    })

    it('lets only one of two racing visitors board a chair and mirrors parking', async () => {
        const room = createRoom()
        const a = visit(room, { network: { latency: 40, jitter: 20 } })
        const b = visit(room, { network: { latency: 60, jitter: 20, seed: 11 } })
        const watcher = visit(room)
        await settle(500)
        for (const { client } of [a, b, watcher]) client.publish(MUSEUM, stand)
        await settle(300)
        expect(a.client.wheelchairs.claim('wheelchair-1')).toBe('pending')
        expect(b.client.wheelchairs.claim('wheelchair-1')).toBe('pending')
        expect(a.client.wheelchairs.claim('wheelchair-1')).toBe('pending')
        await settle(400)
        const states = [a, b].map(({ client }) => client.wheelchairs.status('wheelchair-1').state).sort()
        expect(states).toEqual(['denied', 'granted'])
        const [winner, loser] = a.client.wheelchairs.status('wheelchair-1').state === 'granted' ? [a, b] : [b, a]
        expect(loser.client.wheelchairs.status('wheelchair-1').rider).toBe(winner.client.id)
        expect(loser.client.wheelchairs.claim('wheelchair-1')).toBe('denied')
        expect(watcher.client.wheelchairs.riders().get('wheelchair-1')).toBe(winner.client.id)
        expect(winner.client.wheelchairs.claim('wheelchair-1')).toBe('granted')

        winner.client.publish(MUSEUM, { ...stand, x: 1, speed: 9, wheelchair: { id: 'wheelchair-1', wheelAngle: -2, turnAngle: 0.1 } })
        // A pose naming a chair it does not hold is sent without the seat.
        loser.client.publish(MUSEUM, { ...stand, x: -1, wheelchair: { id: 'wheelchair-1', wheelAngle: 0, turnAngle: 0 } })
        await settle(300)
        const seen = watcher.roster.current.find(visitor => visitor.id === winner.client.id)
        expect(seen.pose.wheelchair.id).toBe('wheelchair-1')
        expect(watcher.roster.current.find(visitor => visitor.id === loser.client.id).pose.wheelchair).toBeUndefined()

        winner.client.publish(MUSEUM, { ...stand, x: 2, parkedWheelchair: { id: 'wheelchair-1', x: 1, z: 10, yaw: 0.5,
            wheelAngle: -2, turnAngle: 0.1, sequence: 5 } })
        await settle(400)
        expect(watcher.client.wheelchairs.parked()).toEqual([{ id: 'wheelchair-1', x: 1, z: 10, yaw: 0.5, wheelAngle: -2,
            turnAngle: 0.1, seq: expect.any(Number) }])
        expect(watcher.client.wheelchairs.riders().size).toBe(0)
        expect(winner.client.wheelchairs.status('wheelchair-1').state).toBeNull()
        // Once the chair is free again the earlier refusal no longer applies.
        expect(loser.client.wheelchairs.claim('wheelchair-1')).toBe('pending')
        await settle(400)
        expect(loser.client.wheelchairs.status('wheelchair-1').state).toBe('granted')
    })

    it('parks a disconnected rider’s chair where it stopped', async () => {
        const room = createRoom()
        const rider = visit(room)
        const watcher = visit(room)
        await settle()
        watcher.client.publish(MUSEUM, stand)
        rider.client.publish(MUSEUM, stand)
        await settle()
        rider.client.wheelchairs.claim('wheelchair-2')
        await settle()
        rider.client.publish(MUSEUM, { ...stand, x: 3, z: 7, yaw: 1, speed: 4, wheelchair: { id: 'wheelchair-2', wheelAngle: -5, turnAngle: 0 } })
        await settle()
        rider.client.close()
        await settle()
        expect(watcher.client.wheelchairs.parked()).toEqual([expect.objectContaining({ id: 'wheelchair-2', x: 3, z: 7, yaw: 1 })])
        await settle(MUSEUM_VISITOR_FADE_MS)
        expect(watcher.roster.current).toEqual([])
    })

    it('leaves a chair exactly where a rider nobody watched got up, for them and for everyone after', async () => {
        const room = createRoom()
        // The room's answers to this rider's releases come back rounded off.
        const rounding = () => (handlers) => createRoomTransport(room.core)({ ...handlers, message(text) {
            const message = JSON.parse(text)
            handlers.message(message.type === 'chair-park' ? JSON.stringify({ ...message, x: message.x + 0.25 }) : text)
        } })
        const rider = visit(room, { transport: rounding })
        await settle(2000)
        rider.client.publish(MUSEUM, stand)
        await settle()
        expect(rider.client.wheelchairs.claim('wheelchair-1')).toBe('pending')
        await settle()
        const seat = at => ({ id: 'wheelchair-1', wheelAngle: at, turnAngle: 0 })
        // Alone in the room nothing but the boarding is sent; the ride goes 30 m on.
        for (let step = 0; step <= 30; step += 1) {
            rider.client.publish(MUSEUM, { ...stand, z: 10 - step, speed: step < 30 ? 10 : 0, wheelchair: seat(-step) })
            await settle(100)
        }
        rider.client.publish(MUSEUM, { ...stand, x: 1.2, z: -20, parkedWheelchair: { id: 'wheelchair-1', x: 0, z: -20, yaw: 0,
            wheelAngle: -30, turnAngle: 0, sequence: 1 } })
        await settle()
        expect(rider.client.wheelchairs.parked()).toEqual([expect.objectContaining({ id: 'wheelchair-1', x: 0, z: -20 })])
        const later = visit(room)
        await settle()
        later.client.publish(MUSEUM, stand)
        await settle()
        expect(later.client.wheelchairs.parked()).toEqual([expect.objectContaining({ id: 'wheelchair-1', x: 0, z: -20, wheelAngle: -30 })])
    })

    it('keeps a chair boarded again right after a lost release from being parked by the retry', async () => {
        const room = createRoom()
        let dropPark = true
        // The first chair-park from the rider is lost on the way to the room.
        const lossy = () => (handlers) => {
            const link = createRoomTransport(room.core)(handlers)
            return { ...link, send(text) {
                if (dropPark && JSON.parse(text).type === 'chair-park') {
                    dropPark = false
                    return
                }
                link.send(text)
            } }
        }
        const rider = visit(room, { transport: lossy })
        const other = visit(room)
        await settle()
        rider.client.publish(MUSEUM, stand)
        other.client.publish(MUSEUM, { ...stand, x: 2 })
        await settle()
        rider.client.wheelchairs.claim('wheelchair-1')
        await settle()
        rider.client.releaseWheelchair('wheelchair-1', { x: 0, z: 10, yaw: 0 })
        expect(rider.client.wheelchairs.claim('wheelchair-1')).toBe('pending')
        await settle()
        expect(rider.client.wheelchairs.status('wheelchair-1').state).toBe('granted')
        for (let step = 0; step < 10; step += 1) {
            await settle(250)
            expect(other.client.wheelchairs.riders().get('wheelchair-1')).toBe(rider.client.id)
        }
    })

    it('keeps the seat across a reconnect, and stands up when someone took it meanwhile', async () => {
        const room = createRoom()
        let down = false
        const gate = () => (handlers) => {
            if (down) {
                Promise.resolve().then(() => handlers.close(1006, 'down'))
                return { send() {}, close() {} }
            }
            return createRoomTransport(room.core)(handlers)
        }
        const rider = visit(room, { transport: gate })
        const other = visit(room)
        await settle()
        rider.client.publish(MUSEUM, stand)
        other.client.publish(MUSEUM, { ...stand, x: 2 })
        await settle()
        rider.client.wheelchairs.claim('wheelchair-1')
        await settle()
        const riding = { ...stand, speed: 1, wheelchair: { id: 'wheelchair-1', wheelAngle: 0, turnAngle: 0 } }
        rider.client.publish(MUSEUM, riding)
        await settle()

        rider.client.connection.reconnect()
        await settle(100)
        expect(rider.client.status).toBe('open')
        expect(rider.client.wheelchairs.status('wheelchair-1').state).toBe('granted')
        expect(other.client.wheelchairs.riders().get('wheelchair-1')).toBe(rider.client.id)

        down = true
        rider.client.connection.reconnect()
        await settle(10)
        expect(other.client.wheelchairs.riders().size).toBe(0)
        expect(other.client.wheelchairs.claim('wheelchair-1')).toBe('pending')
        await settle()
        down = false
        await settle(2000)
        expect(rider.client.status).toBe('open')
        expect(rider.client.wheelchairs.status('wheelchair-1').state).toBe('revoked')
        await settle(3000)
        expect(rider.client.wheelchairs.status('wheelchair-1').state).toBeNull()
    })

    it('takes back a seat after a room restart and grants locally when no room answers', async () => {
        let core = createMuseumRoom()
        const rider = visit({ core }, { transport: () => createRoomTransport(core) })
        await settle()
        rider.client.publish(MUSEUM, stand)
        await settle()
        rider.client.wheelchairs.claim('wheelchair-1')
        await settle()
        core = createMuseumRoom()
        rider.client.connection.reconnect()
        await settle(1000)
        const watcher = visit({ core })
        await settle()
        watcher.client.publish(MUSEUM, { ...stand, x: 3 })
        await settle(2100)
        expect(watcher.client.wheelchairs.riders().get('wheelchair-1')).toBe(rider.client.id)

        const lonely = visit(null, { transport: () => (handlers) => {
            Promise.resolve().then(() => handlers.close(1006, 'down'))
            return { send() {}, close() {} }
        } })
        lonely.client.publish(MUSEUM, stand)
        expect(lonely.client.wheelchairs.claim('wheelchair-1')).toBe('pending')
        await settle(3000)
        expect(lonely.client.wheelchairs.status('wheelchair-1').state).toBe('granted')
        lonely.client.wheelchairs.cancel('wheelchair-1')
        expect(lonely.client.wheelchairs.status('wheelchair-1').state).toBeNull()
    })

    it('hands back a grant that arrives after the visitor gave up, and grants offline rooms at once', async () => {
        const room = createRoom()
        const slow = visit(room, { network: { latency: 400, jitter: 0 } })
        const watcher = visit(room)
        await settle(2000)
        slow.client.publish(MUSEUM, stand)
        watcher.client.publish(MUSEUM, stand)
        await settle(1000)
        slow.client.wheelchairs.claim('wheelchair-1')
        slow.client.wheelchairs.cancel('wheelchair-1')
        await settle(2500)
        expect(slow.client.wheelchairs.status('wheelchair-1').state).toBeNull()
        expect(watcher.client.wheelchairs.riders().size).toBe(0)
        expect(watcher.client.wheelchairs.parked()[0]).toMatchObject({ id: 'wheelchair-1' })

        const events = new EventTarget()
        events.navigator = { onLine: false }
        const offline = visit(room, { events })
        expect(offline.client.status).toBe('offline')
        offline.client.publish(MUSEUM, stand)
        expect(offline.client.wheelchairs.claim('wheelchair-2')).toBe('granted')
        events.dispatchEvent(new Event('pagehide'))
    })

    it('leaves the room while the tab stays in the background and returns with the next pose', async () => {
        const room = createRoom()
        const events = new EventTarget()
        events.navigator = { onLine: true }
        events.document = Object.assign(new EventTarget(), { hidden: false })
        const away = visit(room, { events })
        const watcher = visit(room)
        await settle()
        watcher.client.publish(MUSEUM, stand)
        away.client.publish(MUSEUM, stand)
        await settle()
        expect(watcher.roster.current).toHaveLength(1)
        events.document.hidden = true
        events.document.dispatchEvent(new Event('visibilitychange'))
        await settle(TIMING.hiddenLeaveMs - 1000)
        expect(watcher.roster.current).toEqual([expect.objectContaining({ fadingSince: null })])
        await settle(1000 + MUSEUM_VISITOR_FADE_MS)
        expect(watcher.roster.current).toEqual([])
        events.document.hidden = false
        events.document.dispatchEvent(new Event('visibilitychange'))
        away.client.publish(MUSEUM, stand)
        await settle()
        expect(watcher.roster.current).toHaveLength(1)
    })

    it('expires visitors that stop sending', async () => {
        const room = createRoom()
        const quiet = visit(room)
        const watcher = visit(room)
        await settle()
        watcher.client.publish(MUSEUM, stand)
        quiet.client.publish(MUSEUM, stand)
        await settle()
        expect(watcher.roster.current).toHaveLength(1)
        rooms.splice(rooms.indexOf(quiet.client), 1)
        quiet.client.connection.close()
        await settle(1)
        // The room's leave fades it out; a missed leave falls back to expiry.
        await settle(MUSEUM_VISITOR_FADE_MS)
        expect(watcher.roster.current).toHaveLength(0)
    })

    it('reports the room head count from the welcome and each clock reply', () => {
        let feed
        const counts = []
        const client = openMuseumRoom({
            connect: (options) => {
                feed = options.onMessage
                return { clock: { synced: true, stampNow: () => 0, roomNow: () => 0, toRoom: t => t, toLocal: t => t },
                    open: true, id: 'vme0000000', status: 'open', send() {}, close() {} }
            },
            onPresence: (count, others) => counts.push([count, others]),
        })
        rooms.push(client)
        feed({ type: 'welcome', version: 1, id: 'vme0000000', token: 'a'.repeat(20), now: 0, maxVisitors: 12, here: 2, resumed: false })
        feed({ type: 'pong', n: 1, t: 0, now: 0, here: 3, others: 1 })
        feed({ type: 'pong', n: 2, t: 0, now: 0 })
        feed({ type: 'presence', here: 3, others: 2 })
        // Older rooms say only how many are connected.
        expect(counts).toEqual([[2, null], [3, 1], [3, 2]])
    })

    it('orders chair news by sequence so late, stale messages are ignored', async () => {
        let feed
        const sent = []
        const clock = { synced: true, stampNow: () => Date.now(), roomNow: () => Date.now(), toRoom: time => time, toLocal: time => time }
        const client = openMuseumRoom({
            connect: (options) => {
                feed = options.onMessage
                options.onStatus('open')
                return { clock, open: true, id: 'vme0000000', status: 'open', send: message => sent.push(message), close() {} }
            },
            monotonic: () => Date.now(),
        })
        rooms.push(client)
        client.publish(MUSEUM, stand)
        expect(client.claimWheelchair('wheelchair-1')).toBe('pending')
        const claim = sent.find(message => message.type === 'chair-claim')
        feed({ type: 'chair-grant', chair: 'wheelchair-1', rider: 'vme0000000', ...MUSEUM, seq: 5, req: claim.req })
        expect(client.wheelchairs.status('wheelchair-1').state).toBe('granted')
        const park = { type: 'chair-park', chair: 'wheelchair-1', ...MUSEUM, x: 1, z: 1, yaw: 0, wheelAngle: 0, turnAngle: 0 }
        feed({ ...park, seq: 4 })
        feed({ type: 'pong', n: 1, t: 0, now: 0, chairs: [{ chair: 'wheelchair-1', rider: 'vother0000', seq: 3 }] })
        feed({ type: 'chair-grant', chair: 'wheelchair-1', rider: 'vother0000', ...MUSEUM, seq: 2 })
        expect(client.wheelchairs.status('wheelchair-1').state).toBe('granted')
        expect(client.wheelchairs.parked()).toEqual([])
        // News from another place is not ours.
        feed({ ...park, space: 'album:x:2', seq: 50 })
        expect(client.wheelchairs.status('wheelchair-1').state).toBe('granted')
        feed({ ...park, seq: 7 })
        expect(client.wheelchairs.status('wheelchair-1').state).toBe('revoked')
        expect(client.wheelchairs.parked()).toEqual([{ id: 'wheelchair-1', x: 1, z: 1, yaw: 0, wheelAngle: 0, turnAngle: 0, seq: 7 }])
        // A table that says we hold a chair we never asked for hands it back.
        feed({ type: 'pong', n: 2, t: 0, now: 0, chairs: [{ chair: 'wheelchair-2', rider: 'vme0000000', seq: 9 }] })
        expect(sent.at(-1)).toMatchObject({ type: 'chair-park', chair: 'wheelchair-2', x: 0, z: 10 })
        feed({ type: 'chair-deny', chair: 'wheelchair-2', req: sent.at(-1).req, reason: 'not-rider' })
        client.releaseWheelchair('wheelchair-4', { x: 2, z: 3, yaw: 0 })
        expect(sent.at(-1)).toMatchObject({ type: 'chair-park', chair: 'wheelchair-4', x: 2, z: 3 })
        // A grant that names us without a claim is handed back too.
        feed({ type: 'chair-grant', chair: 'wheelchair-3', rider: 'vme0000000', ...MUSEUM, seq: 10 })
        expect(sent.at(-1)).toMatchObject({ type: 'chair-park', chair: 'wheelchair-3' })
        // Remote visitor bookkeeping: emotes patch samples, unknown visitors are ignored.
        feed({ type: 'pose', id: 'vother0000', t: 100, pose: { ...MUSEUM, ...stand } })
        feed({ type: 'emote', id: 'vother0000', t: 100, emote: { id: 'wave', startedAt: 100 } })
        feed({ type: 'emote', id: 'vnobody000', t: 100, emote: null })
        feed({ type: 'leave', id: 'vnobody000' })
        const [visitor] = client.visitors
        expect(visitor.pose.emote).toEqual({ id: 'wave', startedAt: 100 })
        feed({ type: 'emote', id: 'vother0000', t: 50, emote: null })
        expect(visitor.pose.emote).toBeUndefined()
        feed({ type: 'pose', id: 'vother0000', t: 200, pose: { ...ALBUM, ...stand } })
        expect(client.visitors).toHaveLength(1)
        feed({ type: 'leave', id: 'vother0000' })
        vi.advanceTimersByTime(MUSEUM_VISITOR_FADE_MS)
        expect(client.visitors).toHaveLength(0)
    })
})

describe('museum room client message budget, solo switch and join links', () => {
    // Counts what a visitor sends (each is billed on the hosted room) and can
    // deliver room messages to it as if from the network.
    function wired(room) {
        const sent = []
        const links = []
        const transport = () => (handlers) => {
            const link = createRoomTransport(room.core)(handlers)
            links.push(handlers)
            return { ...link, send(text) {
                sent.push(decodeMessage(text).type)
                link.send(text)
            } }
        }
        return { transport, sent, deliver: message => links.at(-1).message(encodeMessage(message, 'room')),
            close: code => links.at(-1).close(code, '') }
    }

    async function walk(client, from, { seconds, step = (t, x) => ({ x, z: from.z }), place = MUSEUM, speed = 2 }) {
        for (let elapsed = 0; elapsed < seconds * 1000; elapsed += 16) {
            const x = from.x + speed * elapsed / 1000
            client.publish(place, { ...stand, ...step(elapsed, x), speed })
            await settle(16)
        }
    }

    it('guesses straight-line motion like a receiver would', () => {
        const at = (ms, x, extra = {}) => ({ at: ms, pose: { ...MUSEUM, ...stand, x, speed: 2, ...extra } })
        const track = [at(0, 0), at(200, 0.4)]
        expect(museumPosePredictable(track, { ...MUSEUM, ...stand, x: 0.6, speed: 2 }, 300)).toBe(true)
        expect(museumPosePredictable(track, { ...MUSEUM, ...stand, x: 0.6, z: 10.1, speed: 2 }, 300)).toBe(false)
        expect(museumPosePredictable(track, { ...MUSEUM, ...stand, x: 0.6, yaw: 0.2, speed: 2 }, 300)).toBe(false)
        expect(museumPosePredictable(track, { ...MUSEUM, ...stand, x: 0.6, speed: 0 }, 300)).toBe(false)
        expect(museumPosePredictable(track, { ...ALBUM, ...stand, x: 0.6, speed: 2 }, 300)).toBe(false)
        expect(museumPosePredictable([at(0, 0)], { ...MUSEUM, ...stand, x: 0.01, speed: 2 }, 100)).toBe(true)
        expect(museumPosePredictable([], { ...MUSEUM, ...stand }, 0)).toBe(false)
        const chair = (ms, x, wheelAngle) => at(ms, x, { wheelchair: { id: 'wheelchair-1', wheelAngle, turnAngle: 0 } })
        const riding = [chair(0, 0, 0), chair(100, 0.4, 1)]
        expect(museumPosePredictable(riding, { ...chair(150, 0.6, 1.5).pose }, 150)).toBe(true)
        expect(museumPosePredictable(riding, { ...chair(150, 0.6, 3).pose }, 150)).toBe(false)
        // Just boarded: the walking sample before it cannot be extended.
        const boarded = [at(0, 0), chair(100, 0.4, 1)]
        expect(museumPosePredictable(boarded, { ...chair(150, 0.4, 1).pose }, 150)).toBe(true)
        expect(museumPosePredictable(boarded, { ...chair(150, 0.6, 1).pose }, 150)).toBe(false)
    })

    it('goes quiet alone in the room, sends about once a second alone in a world, and skips straight-line samples with company', async () => {
        const room = createRoom()
        const wire = wired(room)
        const walker = visit(room, { transport: wire.transport })
        await settle(2000)
        wire.sent.length = 0
        // Alone in the whole room: the first pose places the visitor, then nothing
        // but a keep-alive a minute, however long they walk.
        await walk(walker.client, { x: 0, z: 10 }, { seconds: 4 })
        expect(wire.sent.filter(type => type === 'pose')).toHaveLength(1)
        wire.sent.length = 0
        await walk(walker.client, { x: 8, z: 10 }, { seconds: 2 })
        await settle(128_000)
        expect(wire.sent).toEqual(['alive', 'alive'])
        expect(walker.client.status).toBe('open')
        // Into another world: the room hears where (and only that).
        walker.client.publish(ALBUM, stand)
        expect(wire.sent.at(-1)).toBe('pose')

        // Someone arrives elsewhere: the walker wakes at once with where it is now.
        const elsewhere = visit(room)
        await settle(300)
        expect(wire.sent.slice(-3)).toContain('pose')
        // …and syncs the clock again at the usual pace.
        await settle(1000)
        expect(wire.sent.filter(type => type === 'ping').length).toBeGreaterThan(0)
        walker.client.publish(MUSEUM, stand)
        await settle(1000)
        wire.sent.length = 0
        await walk(walker.client, { x: 0, z: 10 }, { seconds: 4 })
        const alone = wire.sent.filter(type => type === 'pose').length
        expect(alone).toBeGreaterThanOrEqual(3)
        expect(alone).toBeLessThanOrEqual(5)
        // Standing alone in the world, with someone elsewhere in the room: only the
        // discovery heartbeat and pings.
        wire.sent.length = 0
        await settle(15_000)
        expect(wire.sent.filter(type => type === 'pose').length).toBeLessThanOrEqual(3)
        expect(wire.sent.filter(type => type === 'ping').length).toBeLessThanOrEqual(4)
        elsewhere.client.close()

        const watcher = visit(room)
        await settle(500)
        watcher.client.publish(MUSEUM, { ...stand, x: -3 })
        await settle(100)
        expect(walker.roster.current).toHaveLength(1)
        wire.sent.length = 0
        await walk(walker.client, { x: 8, z: 10 }, { seconds: 4 })
        const straight = wire.sent.filter(type => type === 'pose').length
        // 10 Hz before; now the 200 ms ceiling plus the start.
        expect(straight).toBeGreaterThanOrEqual(18)
        expect(straight).toBeLessThanOrEqual(24)
        wire.sent.length = 0
        await walk(walker.client, { x: 16, z: 10 }, { seconds: 4, step: (t, x) => ({ x, z: 10 + Math.sin(t / 150) * 0.6 }) })
        expect(wire.sent.filter(type => type === 'pose').length).toBeGreaterThan(32)
        // The watcher still saw the path: its newest sample is where the walker stopped.
        await settle(1000)
        expect(watcher.roster.current[0].pose.x).toBeCloseTo(24, 0)
        // Standing still with company: a heartbeat every few seconds.
        wire.sent.length = 0
        await settle(9_500)
        const beats = wire.sent.filter(type => type === 'pose').length
        expect(beats).toBeGreaterThanOrEqual(2)
        expect(beats).toBeLessThanOrEqual(4)
    })

    it('finds a still visitor whose first poses were lost, without anyone moving', async () => {
        const room = createRoom()
        // Every pose in either direction is lost for the first two seconds.
        const until = Date.now() + 2000
        const lost = text => Date.now() < until && JSON.parse(text).type === 'pose'
        const lossy = () => (handlers) => {
            const inner = createRoomTransport(room.core)({ ...handlers, message: text => { if (!lost(text)) handlers.message(text) } })
            return { send: text => { if (!lost(text)) inner.send(text) }, close: (...args) => inner.close(...args) }
        }
        const first = visit(room, { transport: lossy })
        const second = visit(room, { transport: lossy })
        await settle(300)
        first.client.publish(MUSEUM, { ...stand, x: -2 })
        second.client.publish(MUSEUM, { ...stand, x: 2 })
        await settle(2500)
        expect(first.roster.current).toHaveLength(0)
        expect(second.roster.current).toHaveLength(0)
        // The room's head count says someone is here: a slow repeat finds them.
        await settle(TIMING.discoveryHeartbeatMs + 1500)
        expect(first.roster.current.map(visitor => visitor.pose.x)).toEqual([2])
        expect(second.roster.current.map(visitor => visitor.pose.x)).toEqual([-2])
    })

    it('answers a join link to a quiet friend with where they are now, not where they last told the room', async () => {
        const room = createRoom()
        const friend = visit(room)
        await settle(2000)
        friend.client.publish(ALBUM, stand)
        await settle(100)
        // Alone, the friend walks on without telling anyone.
        await walk(friend.client, { x: 0, z: 10 }, { seconds: 4, place: ALBUM })
        await settle(TIMING.followFreshMs)
        const answers = []
        visit(room, { follow: { room: 1, invite: friend.client.invite }, onFollow: answer => answers.push(answer) })
        await settle(TIMING.followWaitMs)
        expect(answers).toHaveLength(1)
        expect(answers[0]).toMatchObject({ found: true, ...ALBUM, z: 10 })
        expect(answers[0].x).toBeGreaterThan(7)
        expect(answers[0]).not.toHaveProperty('fresh')

        // A friend who never answers: the last position the room had, after the wait.
        const other = createRoom()
        const heard = []
        const ghost = { send: text => heard.push(decodeMessage(text, 'room')), close: () => {} }
        other.core.connect(ghost, encodeMessage({ type: 'hello', version: 1 }))
        other.core.receive(ghost, encodeMessage({ type: 'pose', t: Date.now(), pose: { ...ALBUM, ...stand, x: 2 } }))
        await settle(TIMING.followFreshMs + 100)
        const stale = []
        visit(other, { follow: { invite: heard[0].invite }, onFollow: answer => stale.push(answer) })
        await settle(TIMING.followWaitMs - 200)
        expect(stale).toEqual([])
        await settle(400)
        expect(stale).toEqual([expect.objectContaining({ found: true, x: 2, fresh: false })])
    })

    it('sends where the visitor was a frame before an emote starts, so receivers jump only a frame', async () => {
        const room = createRoom()
        const walker = visit(room)
        const watcher = visit(room)
        await settle(2000)
        watcher.client.publish(MUSEUM, { ...stand, x: -3 })
        await settle(100)
        await walk(walker.client, { x: 0, z: 10 }, { seconds: 1 })
        const x = 2 * 1000 / 1000
        walker.client.publish(MUSEUM, { ...stand, x, speed: 0, emote: { id: 'wave', startedAt: Date.now() } })
        await settle(50)
        const samples = watcher.roster.current[0].timeline.samples
        const [before, dancing] = samples.slice(-2)
        expect(dancing.pose.emote?.id).toBe('wave')
        expect(before.pose.emote).toBeUndefined()
        // The previous frame's position, not one from up to 200 ms earlier.
        expect(x - before.pose.x).toBeLessThan(0.05)
        expect(dancing.t - before.t).toBeLessThanOrEqual(2)
    })

    it('goes solo without moving anyone: own seat kept, others fade, their chairs stay parked; then rejoins', async () => {
        const room = createRoom()
        const wire = wired(room)
        const me = visit(room, { transport: wire.transport })
        const rider = visit(room)
        await settle(2000)
        me.client.publish(MUSEUM, stand)
        rider.client.publish(MUSEUM, { ...stand, x: 2 })
        await settle(200)
        expect(me.client.wheelchairs.claim('wheelchair-1')).toBe('pending')
        expect(rider.client.wheelchairs.claim('wheelchair-2')).toBe('pending')
        await settle(200)
        me.client.publish(MUSEUM, { ...stand, wheelchair: { id: 'wheelchair-1', wheelAngle: 0, turnAngle: 0 } })
        rider.client.publish(MUSEUM, { ...stand, x: 2, wheelchair: { id: 'wheelchair-2', wheelAngle: 0, turnAngle: 0 } })
        await settle(1000)
        rider.client.publish(MUSEUM, { ...stand, x: 2.5, yaw: 1, wheelchair: { id: 'wheelchair-2', wheelAngle: 2, turnAngle: 0 } })
        await settle(1000)
        expect(me.client.wheelchairs.status('wheelchair-1').state).toBe('granted')
        expect([...me.client.wheelchairs.riders()]).toEqual([['wheelchair-2', rider.client.id]])
        const visitor = me.roster.current[0]

        const until = Date.now() + 60_000
        wire.deliver({ type: 'resting', until })
        expect(me.statuses.at(-1)).toBe('resting')
        expect(me.client.wheelchairs.status('wheelchair-1').state).toBe('granted')
        expect(me.client.wheelchairs.riders().size).toBe(0)
        expect(me.client.wheelchairs.parked()).toEqual([expect.objectContaining({ id: 'wheelchair-2', x: 2.5, yaw: 1, wheelAngle: 2 })])
        expect(visitor.fadingSince).not.toBeNull()
        expect(me.roster.current).toHaveLength(1)
        await settle(MUSEUM_VISITOR_FADE_MS)
        expect(me.roster.current).toHaveLength(0)
        // Still exploring: publishing keeps working locally and claims are granted on the spot.
        me.client.publish(MUSEUM, { ...stand, x: 1, wheelchair: { id: 'wheelchair-1', wheelAngle: 1, turnAngle: 0 } })
        expect(me.client.wheelchairs.claim('wheelchair-3')).toBe('granted')
        me.client.wheelchairs.release('wheelchair-3', { x: 0, z: 0, yaw: 0 })

        // The room is back: the same seat is reclaimed and others fade in.
        rider.client.publish(MUSEUM, { ...stand, x: 3, wheelchair: { id: 'wheelchair-2', wheelAngle: 2, turnAngle: 0 } })
        await settle(60_000 + 121_000)
        expect(me.statuses.at(-1)).toBe('open')
        await settle(3000)
        expect(me.client.wheelchairs.status('wheelchair-1').state).toBe('granted')
        expect(me.roster.current).toHaveLength(1)
        expect(me.roster.current[0].fadeIn).not.toBeNull()
        expect(me.client.wheelchairs.riders().get('wheelchair-2')).toBe(rider.client.id)
    })

    it('answers a join link with where that visitor stands, or that they are gone', async () => {
        const room = createRoom()
        const friend = visit(room)
        await settle(500)
        friend.client.publish(ALBUM, { ...stand, x: 1.5, yaw: 2 })
        await settle(200)
        expect(friend.client.invite).toMatch(/^[0-9a-z]{12}$/)
        const answers = []
        const joiner = visit(room, { follow: { room: 1, invite: friend.client.invite }, onFollow: answer => answers.push(answer) })
        const lost = visit(room, { follow: { invite: 'nobody000000' }, onFollow: answer => answers.push(answer) })
        await settle(500)
        expect(answers).toEqual([
            { id: friend.client.id, ...ALBUM, x: 1.5, z: 10, yaw: 2, found: true, room: 1, requestedRoom: 1, status: 'open' },
            { found: false, room: 1, status: 'open' },
        ])
        expect([joiner.client.room, joiner.client.rooms, joiner.client.restingUntil]).toEqual([1, 1, null])
        // Answered once: a reconnect does not ask again.
        joiner.client.connection.reconnect()
        await settle(500)
        expect(answers).toHaveLength(2)
        expect(lost.client.status).toBe('open')

        const resting = wired(room)
        const late = []
        visit(room, { transport: resting.transport, follow: { invite: friend.client.invite }, onFollow: answer => late.push(answer) })
        resting.close(4013)
        await settle(0)
        expect(late).toEqual([{ found: false, room: 1, status: 'resting' }])
        // A network over its own daily share is told so, and remembers it.
        const capped = wired(room)
        const limited = visit(room, { transport: capped.transport })
        await settle(200)
        capped.deliver({ type: 'resting', until: Date.now() + 60_000, reason: 'address' })
        expect(limited.statuses.at(-1)).toBe('limited')
        expect(limited.client.restingUntil).toBeGreaterThan(Date.now())
        const bare = wired(room)
        const closed = visit(room, { transport: bare.transport })
        bare.close(4014)
        await settle(0)
        expect(closed.statuses.at(-1)).toBe('limited')
    })

    it('shares prop use with others in the same world and remembers what was left changed', async () => {
        const room = createRoom()
        const heard = []
        const ringer = visit(room)
        await settle()
        ringer.client.publish(MUSEUM, stand)
        await settle()
        // Alone: a ring is nobody's news, but a lantern blown out is kept for later.
        expect(ringer.client.useProp('prop:reception-bell')).toBe(false)
        expect(ringer.client.useProp('prop:zen-lantern-0', 0)).toBe(true)
        await settle()
        const listener = visit(room, { onProp: message => heard.push(message) })
        const elsewhere = visit(room, { onProp: message => heard.push({ ...message, elsewhere: true }) })
        await settle()
        listener.client.publish(MUSEUM, { ...stand, x: 1 })
        elsewhere.client.publish(ALBUM, stand)
        await settle(TIMING.discoveryHeartbeatMs)
        expect(heard).toEqual([{ type: 'prop', prop: 'prop:zen-lantern-0', state: 0, restore: true }])

        heard.length = 0
        expect(ringer.client.useProp('prop:reception-bell')).toBe(true)
        // Mashed: one message per prop per 300 ms.
        expect(ringer.client.useProp('prop:reception-bell')).toBe(false)
        expect(ringer.client.useProp('prop:zen-lantern-0', 1)).toBe(true)
        await settle()
        expect(heard).toEqual([
            { type: 'prop', id: ringer.client.id, prop: 'prop:reception-bell' },
            { type: 'prop', id: ringer.client.id, prop: 'prop:zen-lantern-0', state: 1 },
        ])
    })
})

