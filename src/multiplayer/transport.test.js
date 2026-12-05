import { afterEach, describe, expect, it, vi } from 'vitest'
import { museumMultiplayerTarget, parseNetworkSimulation } from './options'
import { CLOSE_CODES, PROTOCOL_VERSION, decodeMessage, encodeMessage } from './protocol'
import { createMuseumRoom } from './room'
import {
    attachLocalRoom, createBroadcastTransport, createRoomTransport, createSharedWorkerTransport, createWebSocketTransport,
    resetBroadcastHostsForTests, simulateNetwork,
} from './transport'

const hello = encodeMessage({ type: 'hello', version: PROTOCOL_VERSION })
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

function recorder() {
    const events = []
    return {
        events,
        handlers: {
            open: () => events.push(['open']),
            message: text => events.push(['message', decodeMessage(text, 'room') ?? text]),
            close: (code, reason) => events.push(['close', code, reason]),
        },
        messages: type => events.filter(([kind, message]) => kind === 'message' && (!type || message.type === type)).map(([, message]) => message),
    }
}

function seeded(seed) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 2 ** 32
    }
}

afterEach(() => {
    vi.useRealTimers()
    resetBroadcastHostsForTests()
})

describe('room transports', () => {
    it('connects straight to a room core and closes in both directions', async () => {
        const room = createMuseumRoom({ maxVisitors: 1 })
        const first = recorder()
        const transport = createRoomTransport(room)(first.handlers)
        await flush()
        expect(first.events[0]).toEqual(['open'])
        transport.send(hello)
        await flush()
        expect(first.messages('welcome')).toHaveLength(1)
        const second = recorder()
        createRoomTransport(room)(second.handlers).send(hello)
        await flush()
        expect(second.messages('full')).toHaveLength(1)
        expect(second.events.at(-1)).toEqual(['close', CLOSE_CODES.full, 'full'])
        transport.close()
        transport.close()
        transport.send(hello)
        expect(room.visitorCount).toBe(0)
    })

    it('adapts a WebSocket and ignores events after close', () => {
        class FakeSocket extends EventTarget {
            static last = null
            constructor(url) {
                super()
                this.url = url
                this.readyState = 0
                this.sent = []
                FakeSocket.last = this
            }
            send(text) { this.sent.push(text) }
            close(code) {
                if (code === 4999) throw new Error('bad code')
                this.closedWith = code
            }
        }
        const record = recorder()
        const transport = createWebSocketTransport('ws://127.0.0.1:8787/room', { WebSocketImpl: FakeSocket })(record.handlers)
        const socket = FakeSocket.last
        transport.send('early')
        socket.readyState = 1
        socket.dispatchEvent(new Event('open'))
        transport.send('hi')
        socket.dispatchEvent(Object.assign(new Event('message'), { data: encodeMessage({ type: 'error', code: 'invalid' }, 'room') }))
        socket.dispatchEvent(Object.assign(new Event('message'), { data: new ArrayBuffer(2) }))
        socket.dispatchEvent(Object.assign(new Event('close'), { code: 0, reason: '' }))
        socket.dispatchEvent(new Event('open'))
        expect(socket.sent).toEqual(['hi'])
        expect(record.events).toEqual([['open'], ['message', { type: 'error', code: 'invalid' }], ['close', 1006, '']])

        const other = recorder()
        const closing = createWebSocketTransport('ws://x', { WebSocketImpl: FakeSocket })(other.handlers)
        closing.close(4999)
        closing.close()
        expect(FakeSocket.last.closedWith).toBeUndefined()
        FakeSocket.last.dispatchEvent(Object.assign(new Event('close'), { code: 1000 }))
        expect(other.events).toEqual([])
    })

    it('reports an unreachable WebSocket as a close', async () => {
        const record = recorder()
        const transport = createWebSocketTransport('nonsense', { WebSocketImpl: function Broken() { throw new Error('nope') } })(record.handlers)
        transport.send('x')
        await flush()
        expect(record.events).toEqual([['close', 1006, 'unreachable']])
        transport.close()
    })

    it('runs the room in a shared worker scope reached through message ports', async () => {
        const scope = {}
        const intervals = []
        const room = attachLocalRoom(scope, createMuseumRoom({ maxVisitors: 1 }), { setInterval: callback => intervals.push(callback) })
        const createWorker = () => {
            const channel = new MessageChannel()
            scope.onconnect({ ports: [channel.port2] })
            return { port: channel.port1 }
        }
        const first = recorder()
        const transport = createSharedWorkerTransport(createWorker)(first.handlers)
        await flush()
        transport.send(hello)
        await vi.waitFor(() => expect(first.messages('welcome')).toHaveLength(1))
        expect(room.visitorCount).toBe(1)
        const second = recorder()
        createSharedWorkerTransport(createWorker)(second.handlers).send(hello)
        await vi.waitFor(() => expect(second.events.at(-1)).toEqual(['close', CLOSE_CODES.full, 'full']))
        transport.close()
        transport.close()
        await vi.waitFor(() => expect(room.visitorCount).toBe(0))
        intervals.forEach(callback => callback())

        const failed = recorder()
        createSharedWorkerTransport(() => { throw new Error('blocked') })(failed.handlers).send('x')
        await flush()
        expect(failed.events).toEqual([['close', 1006, 'worker unavailable']])
        const errored = recorder()
        let worker
        createSharedWorkerTransport(() => (worker = { port: new MessageChannel().port1 }))(errored.handlers)
        worker.onerror()
        worker.onerror()
        expect(errored.events).toEqual([['close', 1006, 'worker error']])
    })

    it('elects a BroadcastChannel host with Web Locks and hands over when it leaves', async () => {
        const waiting = []
        const locks = {
            request(name, callback) {
                const run = () => callback()
                if (waiting.some(entry => entry.name === name)) return new Promise((resolve) => waiting.push({ name, run, resolve }))
                waiting.push({ name, run: null })
                return Promise.resolve(run())
            },
        }
        const intervals = []
        const options = { name: `museum-test-${Math.random()}`, locks, setInterval: callback => intervals.push(callback) }
        const first = recorder()
        const transport = createBroadcastTransport(options)(first.handlers)
        await vi.waitFor(() => expect(first.events[0]).toEqual(['open']))
        transport.send(hello)
        await vi.waitFor(() => expect(first.messages('welcome')).toHaveLength(1))
        transport.send(encodeMessage({ type: 'ping', n: 1, t: 2 }))
        await vi.waitFor(() => expect(first.messages('pong')).toHaveLength(1))
        transport.close()
        transport.close()
        transport.send(hello)
        intervals.forEach(callback => callback())

        // A newly elected host announces itself and clients reconnect.
        const second = recorder()
        createBroadcastTransport(options)(second.handlers)
        await flush()
        const announcer = new BroadcastChannel(options.name)
        announcer.postMessage({ host: true })
        await vi.waitFor(() => expect(second.events.at(-1)).toEqual(['close', 1012, 'host changed']))
        announcer.close()

        const missing = recorder()
        createBroadcastTransport({ locks: null })(missing.handlers).close()
        const unsupported = recorder()
        createBroadcastTransport({ BroadcastChannelImpl: null, locks })(unsupported.handlers)
        await flush()
        expect(unsupported.events).toEqual([['close', 1006, 'broadcast unavailable']])
    })

    it('forwards a host close to the right client only', async () => {
        const locks = { request: (name, callback) => Promise.resolve(callback()) }
        const name = `museum-test-${Math.random()}`
        const room = createMuseumRoom({ maxVisitors: 1 })
        const options = { name, locks, createRoom: () => room, setInterval: () => 0 }
        const first = recorder()
        createBroadcastTransport(options)(first.handlers).send(hello)
        await vi.waitFor(() => expect(first.messages('welcome')).toHaveLength(1))
        const second = recorder()
        createBroadcastTransport(options)(second.handlers).send(hello)
        await vi.waitFor(() => expect(second.events.at(-1)).toEqual(['close', CLOSE_CODES.full, 'full']))
        expect(first.events.some(([kind]) => kind === 'close')).toBe(false)
        const noise = new BroadcastChannel(name)
        noise.postMessage({ to: 'host' })
        noise.postMessage({ to: 'host', from: 'ghost', bye: true })
        noise.postMessage(null)
        noise.close()
        await flush()
    })
})

describe('network simulator', () => {
    function loopback() {
        const delivered = []
        let handlers
        const factory = (next) => {
            handlers = next
            Promise.resolve().then(() => handlers.open())
            return { send: text => delivered.push(text), close: vi.fn() }
        }
        return { factory, delivered, remote: (text) => handlers.message(text), remoteClose: (code) => handlers.close(code, 'bye') }
    }

    it('adds latency and jitter, drops, reorders and duplicates, and stops after close', async () => {
        vi.useFakeTimers()
        const link = loopback()
        const simulated = simulateNetwork(link.factory, { latency: 150, jitter: 60, loss: 0.05, reorder: 0.05, duplicate: 0.02 },
            { random: seeded(3) })
        const record = recorder()
        const transport = simulated(record.handlers)
        await vi.advanceTimersByTimeAsync(149)
        expect(record.events).toEqual([])
        await vi.advanceTimersByTimeAsync(1)
        expect(record.events).toEqual([['open']])
        for (let index = 0; index < 1000; index += 1) {
            transport.send(String(index))
            link.remote(encodeMessage({ type: 'pong', n: index, t: 0, now: 0 }, 'room'))
        }
        await vi.advanceTimersByTimeAsync(89)
        expect(link.delivered).toEqual([])
        await vi.advanceTimersByTimeAsync(600)
        const { stats } = simulated
        expect(stats.sent).toBe(1000)
        expect(stats.dropped / 2000).toBeGreaterThan(0.03)
        expect(stats.dropped / 2000).toBeLessThan(0.07)
        expect(stats.reordered).toBeGreaterThan(0)
        expect(stats.duplicated).toBeGreaterThan(0)
        const order = link.delivered.map(Number)
        expect(order.some((value, index) => index > 0 && value < order[index - 1])).toBe(true)
        expect(record.messages('pong').length).toBe(stats.received)

        transport.send('in flight')
        link.remote(encodeMessage({ type: 'pong', n: 1, t: 0, now: 0 }, 'room'))
        transport.close()
        transport.close()
        transport.send('after')
        await vi.advanceTimersByTimeAsync(1000)
        expect(link.delivered).not.toContain('in flight')
        expect(record.events.filter(([kind]) => kind === 'close')).toEqual([])
    })

    it('delays a remote close by the base latency and passes through with no options', async () => {
        vi.useFakeTimers()
        const link = loopback()
        const record = recorder()
        const transport = simulateNetwork(link.factory, null)(record.handlers)
        await vi.advanceTimersByTimeAsync(0)
        transport.send('x')
        await vi.advanceTimersByTimeAsync(0)
        expect(link.delivered).toEqual(['x'])
        link.remoteClose(4001)
        link.remoteClose(4001)
        await vi.advanceTimersByTimeAsync(0)
        expect(record.events).toEqual([['open'], ['close', 4001, 'bye']])
    })
})

describe('development flags', () => {
    it('parses the multiplayer target and network simulation', () => {
        expect(museumMultiplayerTarget('')).toBeNull()
        expect(museumMultiplayerTarget('?museum-multiplayer=0')).toBeNull()
        expect(museumMultiplayerTarget('?museum-multiplayer=yes')).toBeNull()
        expect(museumMultiplayerTarget('?museum-multiplayer=1')).toEqual({ url: 'local', simulate: null })
        expect(museumMultiplayerTarget(new URLSearchParams('museum-multiplayer=local'))).toEqual({ url: 'local', simulate: null })
        expect(museumMultiplayerTarget('?museum-multiplayer=ws://127.0.0.1:8787/room&museum-net=latency:120,jitter:40,loss:0.03'))
            .toEqual({ url: 'ws://127.0.0.1:8787/room', simulate: { latency: 120, jitter: 40, loss: 0.03, reorder: 0, duplicate: 0 } })
        expect(museumMultiplayerTarget('?museum-multiplayer=wss://')).toBeNull()
        expect(parseNetworkSimulation('loss:3,latency:-5,jitter:x,bogus:1,latency:99999,reorder')).toEqual(
            { latency: 10000, jitter: 0, loss: 1, reorder: 0, duplicate: 0 })
        expect(parseNetworkSimulation('  ')).toBeNull()
        expect(parseNetworkSimulation(null)).toBeNull()
    })
})
