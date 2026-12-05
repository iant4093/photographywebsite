// Interchangeable transports for the museum room. Every factory has the
// shape `(handlers) => transport` where
//   handlers  = { open(), message(text), close(code, reason) }
//   transport = { send(text), close(code, reason) }
// Handlers fire asynchronously, like a WebSocket. After close() no further
// handler is called.
import { createMuseumRoom } from './room.js'

export { parseNetworkSimulation } from './options.js'

const later = callback => Promise.resolve().then(callback)

export function createWebSocketTransport(url, { WebSocketImpl = globalThis.WebSocket } = {}) {
    return (handlers) => {
        let closed = false
        let socket
        try {
            socket = new WebSocketImpl(url)
        } catch {
            later(() => !closed && handlers.close(1006, 'unreachable'))
            return { send() {}, close() { closed = true } }
        }
        socket.addEventListener('open', () => !closed && handlers.open())
        socket.addEventListener('message', event => !closed && typeof event.data === 'string' && handlers.message(event.data))
        socket.addEventListener('close', (event) => {
            if (closed) return
            closed = true
            handlers.close(event.code || 1006, event.reason || '')
        })
        return {
            send(text) {
                if (!closed && socket.readyState === 1) socket.send(text)
            },
            close(code = 1000, reason = '') {
                if (closed) return
                closed = true
                try {
                    socket.close(code, reason)
                } catch {
                    socket.close()
                }
            },
        }
    }
}

// Connects straight to a room core in the same JavaScript realm. Used by
// tests, by the BroadcastChannel host's own tab, and as a solo fallback.
export function createRoomTransport(room) {
    return (handlers) => {
        let closed = false
        const peer = {
            send: text => later(() => !closed && handlers.message(text)),
            close: (code, reason) => later(() => {
                if (closed) return
                closed = true
                handlers.close(code, reason)
            }),
        }
        room.connect(peer)
        later(() => !closed && handlers.open())
        return {
            send(text) {
                if (!closed) room.receive(peer, text)
            },
            close() {
                if (closed) return
                closed = true
                room.disconnect(peer)
            },
        }
    }
}

// Wires a SharedWorker global scope (or any object with onconnect) to a room.
// Messages on a port: {text} both ways, {bye} from the tab, {close, reason} from the room.
export function attachLocalRoom(scope, room = createMuseumRoom(), { setInterval = globalThis.setInterval } = {}) {
    scope.onconnect = (event) => {
        const port = event.ports[0]
        const peer = {
            send: text => port.postMessage({ text }),
            close: (code, reason) => port.postMessage({ close: code, reason }),
        }
        room.connect(peer)
        port.onmessage = ({ data }) => {
            if (typeof data?.text === 'string') room.receive(peer, data.text)
            else if (data?.bye) room.disconnect(peer)
        }
        port.start?.()
    }
    // Tabs that crash never say goodbye; the idle timeout reclaims them.
    setInterval(() => room.sweep(), 1000)
    return room
}

export function createSharedWorkerTransport(createWorker) {
    return (handlers) => {
        let closed = false
        let worker
        try {
            worker = createWorker()
        } catch {
            later(() => !closed && handlers.close(1006, 'worker unavailable'))
            return { send() {}, close() { closed = true } }
        }
        const port = worker.port
        port.onmessage = ({ data }) => {
            if (closed) return
            if (typeof data?.text === 'string') handlers.message(data.text)
            else if (data?.close) {
                closed = true
                handlers.close(data.close, data.reason || '')
                port.close()
            }
        }
        worker.onerror = () => {
            if (closed) return
            closed = true
            handlers.close(1006, 'worker error')
        }
        port.start()
        later(() => !closed && handlers.open())
        return {
            send(text) {
                if (!closed) port.postMessage({ text })
            },
            close() {
                if (closed) return
                closed = true
                port.postMessage({ bye: true })
                port.close()
            },
        }
    }
}

function randomId() {
    return Math.random().toString(36).slice(2, 12) + Date.now().toString(36)
}

const broadcastHosts = new Map()

// Fallback when SharedWorker is missing (Chrome on Android): the first tab to
// take a Web Lock hosts the room and relays over BroadcastChannel. When it
// closes, the lock passes to another tab, which announces itself; clients
// then reconnect and resume.
export function createBroadcastTransport({
    name = 'immersive-gallery-room-v1',
    BroadcastChannelImpl = globalThis.BroadcastChannel,
    locks = globalThis.navigator?.locks,
    createRoom = () => createMuseumRoom(),
    setInterval = globalThis.setInterval,
} = {}) {
    function ensureHost() {
        if (broadcastHosts.has(name)) return
        const host = { room: null, channel: null }
        broadcastHosts.set(name, host)
        locks.request(`${name}-host`, () => new Promise(() => {
            const room = createRoom()
            const channel = new BroadcastChannelImpl(name)
            const ports = new Map()
            const peerFor = (client) => {
                let peer = ports.get(client)
                if (!peer) {
                    peer = {
                        send: text => channel.postMessage({ to: client, text }),
                        close: (code, reason) => {
                            ports.delete(client)
                            channel.postMessage({ to: client, close: code, reason })
                        },
                    }
                    ports.set(client, peer)
                    room.connect(peer)
                }
                return peer
            }
            channel.onmessage = ({ data }) => {
                if (data?.to !== 'host' || typeof data.from !== 'string') return
                if (data.bye) {
                    const peer = ports.get(data.from)
                    ports.delete(data.from)
                    if (peer) room.disconnect(peer)
                } else if (typeof data.text === 'string') room.receive(peerFor(data.from), data.text)
            }
            setInterval(() => room.sweep(), 1000)
            Object.assign(host, { room, channel })
            channel.postMessage({ host: true })
        })).catch(() => broadcastHosts.delete(name))
    }

    return (handlers) => {
        let closed = false
        if (!BroadcastChannelImpl || !locks?.request) {
            later(() => !closed && handlers.close(1006, 'broadcast unavailable'))
            return { send() {}, close() { closed = true } }
        }
        ensureHost()
        const client = randomId()
        const channel = new BroadcastChannelImpl(name)
        const finish = (code, reason) => {
            if (closed) return
            closed = true
            channel.close()
            handlers.close(code, reason)
        }
        channel.onmessage = ({ data }) => {
            if (closed) return
            if (data?.host) finish(1012, 'host changed')
            else if (data?.to !== client) return
            else if (typeof data.text === 'string') handlers.message(data.text)
            else if (data.close) finish(data.close, data.reason || '')
        }
        later(() => !closed && handlers.open())
        return {
            send(text) {
                if (!closed) channel.postMessage({ to: 'host', from: client, text })
            },
            close() {
                if (closed) return
                closed = true
                channel.postMessage({ to: 'host', from: client, bye: true })
                channel.close()
            },
        }
    }
}

export function resetBroadcastHostsForTests() {
    broadcastHosts.clear()
}

// --- Network simulator ---------------------------------------------------

// Wraps a transport factory with one-way latency, uniform ±jitter, random
// loss, extra-delay reordering and duplication, independently per direction.
// Open and close events are delayed by the base latency and never dropped.
export function simulateNetwork(factory, options, {
    random = Math.random, setTimeout = globalThis.setTimeout, clearTimeout = globalThis.clearTimeout,
} = {}) {
    const { latency = 0, jitter = 0, loss = 0, reorder = 0, duplicate = 0 } = options ?? {}
    const stats = { sent: 0, received: 0, dropped: 0, duplicated: 0, reordered: 0 }
    const wrapped = (handlers) => {
        const timers = new Set()
        let closed = false
        const schedule = (callback, delay) => {
            const timer = setTimeout(() => {
                timers.delete(timer)
                callback()
            }, Math.max(0, delay))
            timers.add(timer)
        }
        const transit = () => {
            let delay = latency + (random() * 2 - 1) * jitter
            if (reorder && random() < reorder) {
                stats.reordered += 1
                delay += latency + jitter
            }
            return delay
        }
        const deliver = (callback) => {
            if (loss && random() < loss) {
                stats.dropped += 1
                return
            }
            schedule(callback, transit())
            if (duplicate && random() < duplicate) {
                stats.duplicated += 1
                schedule(callback, transit())
            }
        }
        const inner = factory({
            open: () => schedule(() => !closed && handlers.open(), latency),
            message: text => deliver(() => {
                if (closed) return
                stats.received += 1
                handlers.message(text)
            }),
            close: (code, reason) => schedule(() => {
                if (closed) return
                closed = true
                handlers.close(code, reason)
            }, latency),
        })
        return {
            send(text) {
                if (closed) return
                stats.sent += 1
                deliver(() => inner.send(text))
            },
            close(code, reason) {
                if (closed) return
                closed = true
                timers.forEach(timer => clearTimeout(timer))
                timers.clear()
                inner.close(code, reason)
            },
        }
    }
    wrapped.stats = stats
    return wrapped
}
