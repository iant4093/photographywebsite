// Client connection to a museum room: transport choice, hello/welcome
// handshake, clock sync, liveness, and reconnect with capped exponential
// backoff plus jitter. Higher-level visitor state lives in client.js.
//
// A hosted deployment has several rooms (`?room=N`). A visitor starts in its
// preferred room (1, or the one a join link names) and walks up to the next
// whenever one is full, so visitors fill the lowest room with space. When the
// hosted room rests for the day (it says until when), the visitor explores
// alone and tries again just after that time, remembered across reloads.
import { createRoomClock } from './clock.js'
import { ALIVE_TEXT, CLOSE_CODES, PROTOCOL_VERSION, TIMING, decodeMessage, encodeMessage } from './protocol.js'
import { createMuseumRoom } from './room.js'
import {
    createBroadcastTransport, createRoomTransport, createSharedWorkerTransport, createWebSocketTransport, simulateNetwork,
} from './transport.js'

export { museumMultiplayerTarget } from './options.js'

export const CONNECTION_STATUSES = Object.freeze(['connecting', 'open', 'reconnecting', 'full', 'incompatible', 'offline', 'resting', 'limited', 'closed'])

// After `unreachableAttempts` failed attempts in a row (about 7 s) the room
// counts as unreachable, say down or over a quota Cloudflare enforces itself:
// the visitor is told they are exploring alone while retries carry on, slowing
// to one every few minutes. Only a connection that stayed up `stableMs` resets
// the backoff, so a room that accepts then drops everyone is not hammered.
// Every room full: retry from fullRetryMs, doubling up to fullMaxMs.
export const RECONNECT = Object.freeze({
    baseMs: 500, maxMs: 300_000, fullRetryMs: 15_000, fullMaxMs: 120_000, unreachableAttempts: 4, stableMs: 20_000,
    // A resting room reopens at a known time; spread everyone over this long after it.
    restingJitterMs: 120_000,
})
const HELLO_RESEND_MS = 1000
const SILENCE_MS = 10000
const SYNC_BURST = [150, 400, 800, 1300]
// A pong overdue by this much switches back to fast pings until one arrives.
const PONG_GRACE_MS = 1000
const WALK_DELAY_MS = 150
const RESTING_KEY = 'museum-room-resting-until'
// This tab's visitor, kept from pagehide to the next load only, so a reload
// resumes the same visitor instead of adding one beside a session the room
// has not yet seen close. A duplicated tab never finds it (the live page
// keeps it in memory), so it joins as another visitor.
const IDENTITY_KEY = 'museum-room-visitor'
const DAY_MS = 86_400_000

const nextUtcMidnight = time => (Math.floor(time / DAY_MS) + 1) * DAY_MS

// The hosted URL for room `index`; room 1 is the bare URL older Workers serve.
export function museumRoomUrl(url, index) {
    if (url === 'local' || index === 1) return url
    const target = new URL(url)
    target.searchParams.set('room', String(index))
    return target.href
}

function defaultStorage() {
    try {
        return globalThis.localStorage ?? null
    } catch {
        return null
    }
}

// Only the page's own window has a tab session worth resuming.
function defaultSession(events) {
    try {
        return events && events === globalThis.window ? globalThis.sessionStorage ?? null : null
    } catch {
        return null
    }
}

let soloRoom = null

// Picks the transport for 'local' or a ws(s):// URL.
export function museumTransportFor(url) {
    if (url === 'local') {
        if (typeof SharedWorker === 'function') {
            return createSharedWorkerTransport(() => new SharedWorker(
                new URL('./localRoomWorker.js', import.meta.url), { type: 'module', name: 'museum-room' }))
        }
        if (typeof BroadcastChannel === 'function' && globalThis.navigator?.locks?.request) return createBroadcastTransport()
        soloRoom ??= createMuseumRoom()
        return createRoomTransport(soloRoom)
    }
    return createWebSocketTransport(url)
}

export function openMuseumConnection({
    url = 'local',
    onStatus = () => {},
    onMessage = () => {},
    simulate = null,
    // Extra hello fields (for example { avatar }) read on every (re)connect.
    hello = () => ({}),
    // True while this visitor is alone in the whole room: once the clock is
    // synced, only an `alive` every quietAliveMs (answered without waking
    // the hosted room) keeps the link, and wake() brings the pings back.
    quiet = () => false,
    transport = museumTransportFor,
    now = () => Date.now(),
    clock = createRoomClock({ now }),
    random = Math.random,
    timers = globalThis,
    events = typeof window === 'undefined' ? null : window,
    // Preferred room index (a join link's); the walk starts here.
    room = 1,
    // Keeps the resting time across reloads (localStorage in the browser).
    storage = defaultStorage(),
    // Carries this tab's visitor across a reload (sessionStorage in the browser).
    session = defaultSession(events),
} = {}) {
    let status = null
    let current = null
    let attempt = 0
    let fullAttempt = 0
    let preferred = url === 'local' ? 1 : room
    let roomIndex = preferred
    let rooms = 1
    const tried = new Set()
    let welcomedAt = null
    let restingUntil = 0
    let restingKind = 'resting'
    let lastPingAt = -Infinity
    let lastPongAt = 0
    let pingsSinceWelcome = 0
    let identity = takeIdentity()
    // A reloaded page resumes its visitor but holds none of its old state.
    let reloaded = Boolean(identity)
    // This visitor's join-link code (known before 'open' is reported).
    let invite = null
    let welcomed = false
    let everOpen = false
    let closed = false
    let suspended = false
    let reconnectTimer = null
    let helloTimer = null
    let pingTimer = null
    let syncTimers = []
    let pingSequence = 0
    let lastHeard = 0
    let hellosSent = 0
    let helloSentAt = 0
    const pings = new Map()

    function setStatus(next) {
        if (next === status) return
        status = next
        onStatus(next)
    }

    function clearTimers() {
        timers.clearTimeout(reconnectTimer)
        timers.clearInterval(helloTimer)
        timers.clearInterval(pingTimer)
        syncTimers.forEach(timer => timers.clearTimeout(timer))
        syncTimers = []
        reconnectTimer = helloTimer = pingTimer = null
    }

    function sendRaw(message) {
        if (!current) return false
        current.send(encodeMessage(message, 'client'))
        return true
    }

    function takeIdentity() {
        try {
            const saved = JSON.parse(session?.getItem(IDENTITY_KEY) ?? 'null')
            session?.removeItem(IDENTITY_KEY)
            return saved?.url === url && saved.room === roomIndex && typeof saved.id === 'string' && typeof saved.token === 'string'
                ? { id: saved.id, token: saved.token } : null
        } catch {
            return null
        }
    }

    function keepIdentity(keep) {
        try {
            if (keep && identity) session?.setItem(IDENTITY_KEY, JSON.stringify({ url, room: roomIndex, ...identity }))
            else session?.removeItem(IDENTITY_KEY)
        } catch {
            // Without session storage a reload joins as a new visitor.
        }
    }

    function sendHello() {
        hellosSent += 1
        helloSentAt = now()
        sendRaw({ ...hello(), type: 'hello', version: PROTOCOL_VERSION,
            ...(identity ? { resume: identity, ...(reloaded ? { reload: true } : {}) } : {}) })
    }

    // The opening sync burst does not count toward the regular ping cadence.
    function ping(regular = true) {
        pingSequence += 1
        pingsSinceWelcome += 1
        const sentAt = now()
        if (regular) lastPingAt = sentAt
        pings.set(pingSequence, sentAt)
        if (pings.size > 16) pings.delete(pings.keys().next().value)
        sendRaw({ type: 'ping', n: pingSequence, t: sentAt })
    }

    function drop(code = 1000, reason = '') {
        const transport = current
        current = null
        welcomed = false
        clearTimers()
        transport?.close(code, reason)
    }

    function scheduleReconnect(delay) {
        timers.clearTimeout(reconnectTimer)
        if (closed || suspended) return
        if (delay == null) {
            const ceiling = Math.min(RECONNECT.maxMs, RECONNECT.baseMs * 2 ** attempt)
            delay = ceiling * (0.5 + random() * 0.5)
            attempt += 1
        }
        reconnectTimer = timers.setTimeout(connect, delay)
    }

    const trying = () => attempt >= RECONNECT.unreachableAttempts ? 'offline' : everOpen ? 'reconnecting' : 'connecting'

    // Fast pings until the clock has settled or while a pong is overdue; after
    // that one every few seconds only proves the link is alive.
    function pingDue(time) {
        const settled = pingsSinceWelcome >= TIMING.syncedAfterPings
            && time - Math.max(lastPongAt, welcomedAt) <= TIMING.syncedPingIntervalMs + PONG_GRACE_MS
        return time - lastPingAt >= (settled ? TIMING.syncedPingIntervalMs : TIMING.pingIntervalMs) - 50
    }

    // Stored as "<until>" (the shared room rests) or "<until>:limited"
    // (this network used its own share of the day).
    function readResting() {
        try {
            const [value, kind] = String(storage?.getItem(RESTING_KEY) ?? '').split(':')
            const until = Number(value)
            return Number.isFinite(until) ? { until, kind: kind === 'limited' ? 'limited' : 'resting' } : { until: 0 }
        } catch {
            return { until: 0 }
        }
    }

    function rest(until, kind = 'resting') {
        restingUntil = until
        restingKind = kind
        try {
            storage?.setItem(RESTING_KEY, kind === 'limited' ? `${until}:limited` : String(until))
        } catch {
            // Without storage a reload simply asks the room again.
        }
        drop(1000, kind)
        timers.clearTimeout(reconnectTimer)
        if (!closed && !suspended) {
            reconnectTimer = timers.setTimeout(connect, Math.max(0, until - now()) + random() * RECONNECT.restingJitterMs)
        }
        setStatus(kind)
    }

    // The next room to try in this walk: the preferred one, then 1, 2, …
    function nextRoom() {
        for (const index of [preferred, ...Array.from({ length: rooms }, (_, offset) => offset + 1)]) {
            if (!tried.has(index)) return index
        }
        return null
    }

    function full() {
        const next = nextRoom()
        if (next != null) {
            roomIndex = next
            scheduleReconnect(WALK_DELAY_MS * (0.5 + random()))
            return
        }
        tried.clear()
        roomIndex = preferred
        const delay = Math.min(RECONNECT.fullMaxMs, RECONNECT.fullRetryMs * 2 ** fullAttempt)
        fullAttempt += 1
        setStatus('full')
        scheduleReconnect(delay * (fullAttempt === 1 ? 1 : 0.75 + random() * 0.25))
    }

    function lost(nextStatus, delay) {
        drop(1000, 'reconnect')
        scheduleReconnect(delay)
        setStatus(nextStatus ?? trying())
    }

    function receive(text) {
        const message = decodeMessage(text, 'room')
        if (!message) return
        const receivedAt = now()
        lastHeard = receivedAt
        switch (message.type) {
            case 'welcome': {
                const firstWelcome = !welcomed
                timers.clearInterval(helloTimer)
                helloTimer = null
                // Only an unambiguous single hello gives a usable round trip.
                if (firstWelcome && hellosSent === 1) clock.sample(helloSentAt, message.now, receivedAt)
                identity = { id: message.id, token: message.token }
                reloaded = false
                invite = message.invite ?? invite
                welcomed = true
                everOpen = true
                rooms = message.rooms ?? 1
                preferred = roomIndex
                tried.clear()
                fullAttempt = 0
                restingUntil = 0
                if (firstWelcome) {
                    welcomedAt = receivedAt
                    pingsSinceWelcome = 0
                    lastPingAt = receivedAt
                    syncTimers = SYNC_BURST.map(delay => timers.setTimeout(() => ping(false), delay))
                    pingTimer = timers.setInterval(() => {
                        const time = now()
                        const hushed = quiet() && pingsSinceWelcome >= SYNC_BURST.length
                        if (time - lastHeard > (hushed ? TIMING.quietSilenceMs : SILENCE_MS)) lost()
                        else if (hushed) {
                            if (time - lastPingAt >= TIMING.quietAliveMs) {
                                lastPingAt = time
                                current?.send(ALIVE_TEXT)
                            }
                        } else if (pingDue(time)) ping()
                    }, TIMING.pingIntervalMs)
                }
                setStatus('open')
                onMessage(message)
                return
            }
            case 'pong': {
                const sentAt = pings.get(message.n)
                if (sentAt != null) {
                    pings.delete(message.n)
                    lastPongAt = receivedAt
                    clock.sample(sentAt, message.now, receivedAt)
                }
                onMessage(message)
                return
            }
            case 'full':
                rooms = message.rooms ?? rooms
                tried.add(roomIndex)
                return
            case 'resting':
                rest(clock.synced ? clock.toLocal(message.until) : message.until, message.reason === 'address' ? 'limited' : 'resting')
                return
            case 'incompatible':
                setStatus('incompatible')
                return
            default:
                if (welcomed) onMessage(message)
        }
    }

    function connect() {
        timers.clearTimeout(reconnectTimer)
        if (closed || suspended || current) return
        if (events?.navigator?.onLine === false) {
            setStatus('offline')
            return
        }
        const saved = readResting()
        if (restingUntil > now()) {
            rest(restingUntil, restingKind)
            return
        }
        if (saved.until > now()) {
            rest(saved.until, saved.kind)
            return
        }
        if (status !== 'full') setStatus(trying())
        hellosSent = 0
        welcomedAt = null
        let factory = transport(museumRoomUrl(url, roomIndex))
        if (simulate) factory = simulateNetwork(factory, simulate, { setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout })
        const opening = {}
        const handlers = {
            open() {
                if (current !== opening.transport) return
                lastHeard = now()
                clock.reset()
                sendHello()
                helloTimer = timers.setInterval(() => {
                    if (hellosSent * HELLO_RESEND_MS >= TIMING.helloTimeoutMs) lost()
                    else sendHello()
                }, HELLO_RESEND_MS)
            },
            message(text) {
                if (current === opening.transport) receive(text)
            },
            close(code) {
                if (current !== opening.transport) return
                const wasOpen = welcomed
                current = null
                welcomed = false
                clearTimers()
                if (closed) return
                if (wasOpen && welcomedAt != null && now() - welcomedAt >= RECONNECT.stableMs) attempt = 0
                // Another page took over this visitor: carry on as a new one.
                if (code === CLOSE_CODES.replaced) identity = null
                if (code === CLOSE_CODES.incompatible || status === 'incompatible') setStatus('incompatible')
                // Refused before a `resting` message arrived: rest until 00:00 UTC.
                else if (code === CLOSE_CODES.resting || code === CLOSE_CODES.limited) {
                    const kind = code === CLOSE_CODES.limited ? 'limited' : 'resting'
                    rest(restingUntil > now() && restingKind === kind ? restingUntil : nextUtcMidnight(now()), kind)
                }
                else if (code === CLOSE_CODES.full || tried.has(roomIndex)) {
                    tried.add(roomIndex)
                    full()
                // Too many people on one home or office network fills this room
                // for them: wait and retry slowly rather than move rooms.
                } else if (code === CLOSE_CODES.addressLimit) {
                    setStatus('full')
                    scheduleReconnect(RECONNECT.fullRetryMs)
                } else lost()
            },
        }
        opening.transport = factory(handlers)
        current = opening.transport
    }

    const onOffline = () => {
        drop(1001, 'offline')
        setStatus('offline')
    }
    const onOnline = () => {
        attempt = 0
        if (!closed && !suspended && !current && status !== 'resting' && status !== 'limited') connect()
    }
    const onPageHide = () => {
        suspended = true
        keepIdentity(true)
        drop(1001, 'page hidden')
    }
    const onPageShow = (event) => {
        if (!suspended || !event?.persisted) return
        // Back from the page cache with the visitor still in memory.
        keepIdentity(false)
        suspended = false
        connect()
    }
    events?.addEventListener('offline', onOffline)
    events?.addEventListener('online', onOnline)
    events?.addEventListener('pagehide', onPageHide)
    events?.addEventListener('pageshow', onPageShow)

    connect()

    return {
        clock,
        get status() { return status },
        get id() { return identity?.id ?? null },
        get invite() { return invite },
        get open() { return welcomed },
        // The hosted room this visitor is in (or trying), and how many exist.
        get room() { return roomIndex },
        get rooms() { return rooms },
        // Local time the resting room reopens, while resting.
        get restingUntil() { return status === 'resting' || status === 'limited' ? restingUntil : null },
        send(message) {
            if (!welcomed) return false
            return sendRaw(message)
        },
        // Drops the current transport and reconnects as after a network fault.
        // Someone else arrived: sync the clock again and prove the link at the usual pace.
        wake() {
            pingsSinceWelcome = 0
            lastPingAt = -Infinity
            lastHeard = Math.max(lastHeard, now() - SILENCE_MS / 2)
        },
        reconnect() {
            if (closed) return
            attempt = 0
            restingUntil = 0
            try {
                storage?.removeItem(RESTING_KEY)
            } catch {
                // Nothing remembered.
            }
            lost(everOpen ? 'reconnecting' : 'connecting', 0)
        },
        close() {
            if (closed) return
            closed = true
            drop(1000, 'closed')
            events?.removeEventListener('offline', onOffline)
            events?.removeEventListener('online', onOnline)
            events?.removeEventListener('pagehide', onPageHide)
            events?.removeEventListener('pageshow', onPageShow)
            setStatus('closed')
        },
    }
}
