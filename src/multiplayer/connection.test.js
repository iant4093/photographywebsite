import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOSE_CODES, PROTOCOL_VERSION, decodeMessage, encodeMessage } from './protocol'
import { createMuseumRoom } from './room'
import { RECONNECT, museumRoomUrl, museumTransportFor, openMuseumConnection } from './connection'
import { createRoomTransport } from './transport'

beforeEach(() => {
    vi.useFakeTimers({ now: 1_700_000_000_000 })
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

// A room transport whose socket can be cut from the "network" side.
function controllableRoom(room = createMuseumRoom()) {
    const sockets = []
    const factory = () => (handlers) => {
        const entry = { handlers, alive: true }
        const transport = createRoomTransport(room)({
            open: () => entry.alive && handlers.open(),
            message: text => entry.alive && handlers.message(text),
            close: (code, reason) => entry.alive && handlers.close(code, reason),
        })
        entry.transport = transport
        entry.cut = (code = 1006) => {
            entry.alive = false
            transport.close()
            handlers.close(code, 'cut')
        }
        sockets.push(entry)
        return transport
    }
    return { room, factory, sockets }
}

function open(options) {
    const statuses = []
    const messages = []
    const connection = openMuseumConnection({ events: null, onStatus: status => statuses.push(status),
        onMessage: message => messages.push(message), ...options })
    return { connection, statuses, messages }
}

describe('museum room connection', () => {
    it('handshakes, syncs the room clock with a ping burst, and resumes the same visitor after a drop', async () => {
        const { room, factory, sockets } = controllableRoom()
        const { connection, statuses, messages } = open({ transport: factory, hello: () => ({ avatar: 'mei' }) })
        expect(connection.status).toBe('connecting')
        expect(connection.send({ type: 'leave' })).toBe(false)
        await vi.advanceTimersByTimeAsync(0)
        expect(connection.status).toBe('open')
        expect(connection.open).toBe(true)
        expect(connection.clock.synced).toBe(true)
        const id = connection.id
        expect(id).toMatch(/^v/)
        expect(messages[0]).toMatchObject({ type: 'welcome', id })
        await vi.advanceTimersByTimeAsync(2100)
        expect(messages.filter(message => message.type === 'pong').length).toBeGreaterThanOrEqual(5)
        expect(connection.send({ type: 'leave' })).toBe(true)

        sockets.at(-1).cut()
        expect(connection.status).toBe('reconnecting')
        expect(room.visitorCount).toBe(0)
        await vi.advanceTimersByTimeAsync(RECONNECT.baseMs)
        expect(connection.status).toBe('open')
        expect(connection.id).toBe(id)
        expect(statuses).toEqual(['connecting', 'open', 'reconnecting', 'open'])

        connection.reconnect()
        await vi.advanceTimersByTimeAsync(1)
        expect(connection.id).toBe(id)
        expect(room.visitorCount).toBe(1)
        connection.close()
        connection.close()
        connection.reconnect()
        expect(connection.status).toBe('closed')
        expect(room.visitorCount).toBe(0)
    })

    it('backs off exponentially with jitter up to a cap', async () => {
        const attempts = []
        const failing = () => (handlers) => {
            attempts.push(Date.now())
            Promise.resolve().then(() => handlers.close(1006, 'refused'))
            return { send() {}, close() {} }
        }
        const { connection, statuses } = open({ transport: failing, random: () => 0.999 })
        await vi.advanceTimersByTimeAsync(1_500_000)
        const gaps = attempts.slice(1).map((time, index) => time - attempts[index])
        expect(gaps.slice(0, 5)).toEqual([500, 1000, 2000, 4000, 8000].map(value => Math.floor(value * 0.9995)))
        expect(Math.max(...gaps)).toBeLessThanOrEqual(RECONNECT.maxMs)
        expect(gaps.at(-1)).toBeGreaterThan(RECONNECT.maxMs * 0.99)
        // Never opened: "connecting" for the first few tries, then exploring
        // alone (offline) while the slower retries carry on.
        expect(statuses).toEqual(['connecting', 'offline'])
        expect(attempts.length).toBeGreaterThan(RECONNECT.unreachableAttempts + 3)
        connection.close()
    })

    it('reports a room that stays unreachable after a drop as offline, then recovers', async () => {
        let refuse = false
        const { factory } = controllableRoom()
        const flaky = url => refuse
            ? (handlers) => {
                Promise.resolve().then(() => handlers.close(1006, 'refused'))
                return { send() {}, close() {} }
            }
            : factory(url)
        const { connection, statuses } = open({ transport: flaky, random: () => 0.999 })
        await vi.advanceTimersByTimeAsync(0)
        expect(connection.status).toBe('open')
        refuse = true
        connection.reconnect()
        await vi.advanceTimersByTimeAsync(1000)
        expect(connection.status).toBe('reconnecting')
        await vi.advanceTimersByTimeAsync(9000)
        expect(connection.status).toBe('offline')
        refuse = false
        await vi.advanceTimersByTimeAsync(RECONNECT.maxMs)
        expect(connection.status).toBe('open')
        expect(statuses).toEqual(['connecting', 'open', 'reconnecting', 'offline', 'open'])
        connection.close()
    })

    it('stops on an incompatible room and retries a full one slowly', async () => {
        const full = createMuseumRoom({ maxVisitors: 0 })
        const { connection, statuses } = open({ transport: () => createRoomTransport(full) })
        await vi.advanceTimersByTimeAsync(0)
        expect(connection.status).toBe('full')
        await vi.advanceTimersByTimeAsync(RECONNECT.fullRetryMs - 1)
        expect(statuses).toEqual(['connecting', 'full'])
        const tries = () => full.visitorCount
        expect(tries()).toBe(0)
        await vi.advanceTimersByTimeAsync(1)
        // Still full: the badge stays put while it waits longer each time.
        expect(statuses).toEqual(['connecting', 'full'])
        connection.close()

        const old = (handlers) => {
            const transport = createRoomTransport(createMuseumRoom())(handlers)
            return { ...transport, send: text => transport.send(text.replace(`"version":${PROTOCOL_VERSION}`, '"version":99')) }
        }
        const stale = open({ transport: () => old })
        await vi.advanceTimersByTimeAsync(60_000)
        expect(stale.statuses).toEqual(['connecting', 'incompatible'])
        const closedByCode = open({ transport: () => (handlers) => {
            Promise.resolve().then(() => handlers.close(CLOSE_CODES.incompatible, ''))
            return { send() {}, close() {} }
        } })
        await vi.advanceTimersByTimeAsync(60_000)
        expect(closedByCode.statuses).toEqual(['connecting', 'incompatible'])

        // A household over the hosted room's per-address limit waits like a full room
        // instead of hammering it with fast reconnects.
        let attempts = 0
        const crowded = open({ transport: () => (handlers) => {
            attempts += 1
            Promise.resolve().then(() => handlers.close(CLOSE_CODES.addressLimit, 'too many connections'))
            return { send() {}, close() {} }
        } })
        await vi.advanceTimersByTimeAsync(RECONNECT.fullRetryMs - 1)
        expect(crowded.statuses).toEqual(['connecting', 'full'])
        expect(attempts).toBe(1)
        crowded.connection.close()
    })

    it('resends hello, gives up on a silent room, and reconnects after the room goes quiet', async () => {
        const sent = []
        let answer = false
        const room = createMuseumRoom()
        const flaky = () => (handlers) => {
            const transport = createRoomTransport(room)(handlers)
            return { close: transport.close, send(text) {
                sent.push(decodeMessage(text).type)
                if (answer) transport.send(text)
            } }
        }
        const { connection, statuses } = open({ transport: flaky })
        await vi.advanceTimersByTimeAsync(3000)
        expect(sent.filter(type => type === 'hello').length).toBe(3)
        await vi.advanceTimersByTimeAsync(1000)
        expect(statuses).toEqual(['connecting'])
        answer = true
        await vi.advanceTimersByTimeAsync(2000)
        expect(connection.status).toBe('open')
        answer = false
        await vi.advanceTimersByTimeAsync(12_000)
        expect(statuses).toContain('reconnecting')
        answer = true
        await vi.advanceTimersByTimeAsync(5000)
        expect(connection.status).toBe('open')
        connection.close()
    })

    it('pauses while offline or hidden and resumes on online or pageshow', async () => {
        const { factory } = controllableRoom()
        const events = new EventTarget()
        events.navigator = { onLine: false }
        const { connection, statuses } = open({ transport: factory, events })
        expect(connection.status).toBe('offline')
        events.navigator.onLine = true
        events.dispatchEvent(new Event('online'))
        await vi.advanceTimersByTimeAsync(0)
        expect(connection.status).toBe('open')
        events.dispatchEvent(new Event('offline'))
        expect(connection.status).toBe('offline')
        events.dispatchEvent(new Event('online'))
        await vi.advanceTimersByTimeAsync(0)
        events.dispatchEvent(new Event('pagehide'))
        expect(connection.open).toBe(false)
        events.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }))
        events.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
        await vi.advanceTimersByTimeAsync(0)
        expect(connection.status).toBe('open')
        expect(statuses).toEqual(['offline', 'connecting', 'open', 'offline', 'reconnecting', 'open', 'reconnecting', 'open'])
        connection.close()
        events.dispatchEvent(new Event('online'))
        expect(connection.status).toBe('closed')
    })

    it('resumes the same visitor after a reload instead of adding one, but never in a duplicated tab', async () => {
        const { room, factory, sockets } = controllableRoom()
        const saved = new Map()
        const session = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) }
        const events = new EventTarget()
        events.navigator = { onLine: true }
        // The first page's close never reaches the room.
        const ghostly = () => (handlers) => {
            const link = createRoomTransport(room)(handlers)
            return { send: text => link.send(text), close() {} }
        }
        const first = open({ transport: ghostly, events, session })
        await vi.advanceTimersByTimeAsync(0)
        const { id } = first.connection
        expect(saved.size).toBe(0)
        // A page restored from the back-forward cache keeps its visitor in memory.
        events.dispatchEvent(new Event('pagehide'))
        expect(saved.size).toBe(1)
        events.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
        expect(saved.size).toBe(0)
        await vi.advanceTimersByTimeAsync(0)
        // The old page's socket is still open as far as the room knows: the reload takes over.
        events.dispatchEvent(new Event('pagehide'))
        expect(room.visitorCount).toBe(1)
        const reloaded = open({ transport: factory, events: null, session })
        expect(saved.size).toBe(0)
        await vi.advanceTimersByTimeAsync(0)
        expect(reloaded.connection.id).toBe(id)
        // Taken over as a new page (nothing of the old session kept), not resumed.
        expect(reloaded.messages[0]).toMatchObject({ type: 'welcome', id, resumed: false })
        expect(room.visitorCount).toBe(1)
        // A duplicate of the live tab finds nothing to resume.
        const duplicate = open({ transport: factory, events: null, session })
        await vi.advanceTimersByTimeAsync(0)
        expect(duplicate.connection.id).not.toBe(id)
        expect(room.visitorCount).toBe(2)
        // Another page took this visitor over: carry on as a new one rather than fight over it.
        sockets[0].cut(CLOSE_CODES.replaced)
        await vi.advanceTimersByTimeAsync(RECONNECT.baseMs)
        expect(reloaded.connection.open).toBe(true)
        expect(reloaded.connection.id).not.toBe(id)
        for (const { connection } of [first, reloaded, duplicate]) connection.close()
    })

    it('ignores malformed room traffic and messages before the welcome', async () => {
        const { connection, messages } = open({ transport: () => (handlers) => {
            Promise.resolve().then(() => {
                handlers.open()
                handlers.message('garbage')
                handlers.message(encodeMessage({ type: 'leave', id: 'vabcdefgh1' }, 'room'))
                handlers.message(encodeMessage({ type: 'pong', n: 77, t: 0, now: 5 }, 'room'))
            })
            return { send() {}, close() {} }
        } })
        await vi.advanceTimersByTimeAsync(0)
        expect(messages).toEqual([{ type: 'pong', n: 77, t: 0, now: 5 }])
        connection.close()
    })

    it('walks to the next hosted room when one is full, starting from a join link\'s room', async () => {
        const URL_BASE = 'ws://room.test/room'
        const rooms = new Map([1, 2, 3].map(index => [index, createMuseumRoom({ maxVisitors: index === 3 ? 1 : 1, rooms: 3 })]))
        const asked = []
        const transport = (url) => {
            const index = Number(new URL(url).searchParams.get('room') ?? 1)
            asked.push(index)
            return createRoomTransport(rooms.get(index))
        }
        const first = open({ url: URL_BASE, transport })
        await vi.advanceTimersByTimeAsync(0)
        expect([first.connection.room, first.connection.rooms]).toEqual([1, 3])
        const second = open({ url: URL_BASE, transport })
        await vi.advanceTimersByTimeAsync(1000)
        expect(second.connection.status).toBe('open')
        expect(second.connection.room).toBe(2)
        expect(second.connection.rooms).toBe(3)
        expect(second.statuses).toEqual(['connecting', 'open'])
        // A friend's link to room 3 goes there first.
        const friend = open({ url: URL_BASE, transport, room: 3 })
        await vi.advanceTimersByTimeAsync(1000)
        expect(friend.connection.room).toBe(3)
        asked.length = 0
        // Everything full: try 1, 2, 3 once, then wait, longer each round.
        const late = open({ url: URL_BASE, transport, random: () => 0 })
        await vi.advanceTimersByTimeAsync(2000)
        expect(late.connection.status).toBe('full')
        expect(asked).toEqual([1, 2, 3])
        await vi.advanceTimersByTimeAsync(RECONNECT.fullRetryMs)
        expect(asked).toEqual([1, 2, 3, 1, 2, 3])
        await vi.advanceTimersByTimeAsync(19_000)
        expect(asked).toHaveLength(6)
        await vi.advanceTimersByTimeAsync(3000)
        expect(asked).toHaveLength(9)
        // Room 2 frees up: the next round lands there and remembers it.
        second.connection.close()
        await vi.advanceTimersByTimeAsync(RECONNECT.fullMaxMs)
        expect(late.connection.status).toBe('open')
        expect(late.connection.room).toBe(2)
        for (const each of [first, friend, late]) each.connection.close()
        expect(museumRoomUrl('local', 3)).toBe('local')
        expect(museumRoomUrl(URL_BASE, 1)).toBe(URL_BASE)
        expect(museumRoomUrl(`${URL_BASE}?x=1`, 2)).toBe(`${URL_BASE}?x=1&room=2`)
    })

    it('rests until the time the room gives, remembers it across reloads, and then simply connects', async () => {
        const until = Date.now() + 3_600_000
        let resting = true
        let opened = 0
        const transport = () => (handlers) => {
            opened += 1
            if (!resting) return createRoomTransport(createMuseumRoom())(handlers)
            Promise.resolve().then(() => {
                handlers.open()
                handlers.message(encodeMessage({ type: 'resting', until }, 'room'))
                handlers.close(CLOSE_CODES.resting, 'resting')
            })
            return { send() {}, close() {} }
        }
        const saved = new Map()
        const storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) }
        const first = open({ transport, storage, random: () => 0.5 })
        await vi.advanceTimersByTimeAsync(0)
        expect(first.connection.status).toBe('resting')
        expect(first.connection.restingUntil).toBe(until)
        expect(saved.get('museum-room-resting-until')).toBe(String(until))
        // No retry storm: nothing until the room reopens, plus jitter.
        await vi.advanceTimersByTimeAsync(1_800_000)
        // A reload during the rest does not even open a socket.
        const reload = open({ transport, storage })
        expect(reload.statuses).toEqual(['resting'])
        reload.connection.close()
        await vi.advanceTimersByTimeAsync(1_800_000)
        expect(opened).toBe(1)
        resting = false
        await vi.advanceTimersByTimeAsync(RECONNECT.restingJitterMs / 2)
        expect(first.connection.status).toBe('open')
        expect(first.statuses).toEqual(['connecting', 'resting', 'connecting', 'open'])
        first.connection.close()

        // A refusal without the message rests until 00:00 UTC; storage may be unusable.
        const broken = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') }, removeItem() { throw new Error('denied') } }
        const bare = open({ storage: broken, transport: () => (handlers) => {
            Promise.resolve().then(() => handlers.close(CLOSE_CODES.resting, 'resting'))
            return { send() {}, close() {} }
        } })
        await vi.advanceTimersByTimeAsync(0)
        expect(bare.connection.restingUntil).toBe((Math.floor(Date.now() / 86_400_000) + 1) * 86_400_000)
        bare.connection.reconnect()
        bare.connection.close()

        // A network over its own share stays solo across a reload, without opening a socket.
        saved.set('museum-room-resting-until', `${Date.now() + 60_000}:limited`)
        let attempts = 0
        const capped = open({ storage, transport: () => (handlers) => {
            attempts += 1
            return createRoomTransport(createMuseumRoom())(handlers)
        } })
        expect(capped.statuses).toEqual(['limited'])
        expect(capped.connection.restingUntil).toBe(Date.now() + 60_000)
        await vi.advanceTimersByTimeAsync(60_000 + RECONNECT.restingJitterMs)
        expect(capped.connection.status).toBe('open')
        expect(attempts).toBe(1)
        capped.connection.close()
    })

    it('slows its pings once the clock has settled and backs off a room that keeps dropping visitors', async () => {
        const sent = []
        const room = createMuseumRoom()
        const counting = () => (handlers) => {
            const transport = createRoomTransport(room)(handlers)
            return { ...transport, send(text) {
                sent.push(decodeMessage(text).type)
                transport.send(text)
            } }
        }
        const { connection } = open({ transport: counting })
        await vi.advanceTimersByTimeAsync(10_000)
        const early = sent.filter(type => type === 'ping').length
        await vi.advanceTimersByTimeAsync(60_000)
        const settled = sent.filter(type => type === 'ping').length - early
        expect(settled).toBeGreaterThanOrEqual(11)
        expect(settled).toBeLessThanOrEqual(13)
        connection.close()

        // Accepted, then dropped within seconds, again and again: back off anyway.
        const attempts = []
        const flapping = () => (handlers) => {
            attempts.push(Date.now())
            const transport = createRoomTransport(createMuseumRoom())(handlers)
            setTimeout(() => handlers.close(1011, 'dropped'), 1000)
            return transport
        }
        const flaky = open({ transport: flapping, random: () => 0.999 })
        await vi.advanceTimersByTimeAsync(60_000)
        const gaps = attempts.slice(1).map((time, index) => time - attempts[index])
        expect(gaps.at(-1)).toBeGreaterThan(gaps[0] * 8)
        flaky.connection.close()
    })

    it('chooses a transport for local and WebSocket targets', () => {
        vi.stubGlobal('SharedWorker', undefined)
        expect(museumTransportFor('local')).toBeTypeOf('function')
        vi.stubGlobal('navigator', { locks: { request: vi.fn() } })
        expect(museumTransportFor('local')).toBeTypeOf('function')
        vi.stubGlobal('SharedWorker', class {})
        expect(museumTransportFor('local')).toBeTypeOf('function')
        expect(museumTransportFor('ws://127.0.0.1:8787/room')).toBeTypeOf('function')
    })
})
