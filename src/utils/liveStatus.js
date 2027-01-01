// What the admin dashboard says about the two parts that AWS can't see: the
// onion site and the shared 3D gallery. Everything here is plain logic; the
// connections are in hooks/useLiveStatus.js.

const MINUTE = 60_000
// The onion server checks itself every 5 minutes. Past this, its last word no
// longer says anything about now.
export const ONION_QUIET_MS = 15 * MINUTE
// A check takes the server up to about two minutes when Tor is slow.
export const ONION_ANSWER_MS = 3 * MINUTE
export const GALLERY_RECHECK_MS = 5 * MINUTE

const clock = (at, now) => new Intl.DateTimeFormat('en-US', {
    ...(new Date(at).toDateString() === new Date(now).toDateString() ? {} : { month: 'short', day: 'numeric' }),
    hour: 'numeric', minute: '2-digit',
}).format(at)

export function ago(at, now) {
    const minutes = Math.floor((now - at) / MINUTE)
    if (minutes < 1) return 'just now'
    return minutes < 60 ? `${minutes} min ago` : `at ${clock(at, now)}`
}

const seconds = (ms) => `${Math.max(0.1, ms / 1000).toFixed(1)} s`

const ONION_DOWN = {
    no_answer: 'The server is on, but the site didn’t open through Tor',
    wrong_answer: 'The address opened, but it didn’t show your site',
    pages: 'The server is on, but its web server isn’t answering',
    limit: 'Stopped at this month’s traffic limit. It comes back next month',
}
const ONION_UNSURE = {
    no_address: 'The website’s footer has no onion address yet, so there’s nothing to open',
    checker: 'The server is on, but couldn’t connect to Tor to check',
}

// `status` is the newest message from the status desk with its times already
// on this browser's clock; `link` is 'connecting', 'open' or 'failed'.
export function onionView({ status, link, now }) {
    if (!status || link === 'failed') {
        return link === 'failed'
            ? { tone: 'warn', label: 'Can’t tell', detail: 'Couldn’t reach the status service' }
            : { tone: 'info', label: 'Checking…', detail: 'Getting the last report', busy: true }
    }
    const { report, askedAt, known, waiting } = status
    const fresh = Boolean(report) && now - report.at < ONION_QUIET_MS
    if (!fresh && waiting.length) {
        return { tone: 'warn', label: known ? 'New server' : 'Not connected', detail: 'A server is asking to report here', waiting }
    }
    if (!known) return { tone: 'warn', label: 'Not connected', detail: 'The onion server hasn’t called in yet', idle: true }
    const last = report ? ` · last heard ${ago(report.at, now)}` : ''
    if (askedAt && now - askedAt < ONION_ANSWER_MS) {
        return { tone: 'info', label: 'Checking…', detail: 'The server is opening the site through Tor', busy: true }
    }
    if (askedAt) return { tone: 'bad', label: 'No answer', detail: `The server didn’t answer the check${last}` }
    if (!fresh) return { tone: 'bad', label: 'No recent report', detail: `The server went quiet${last}` }
    const checked = `checked ${ago(report.at, now)}`
    if (report.up === true) {
        return { tone: 'ok', label: 'Up', detail: `Opened through Tor${report.ms == null ? '' : ` in ${seconds(report.ms)}`} · ${checked}` }
    }
    if (report.up === false) return { tone: 'bad', label: 'Down', detail: `${ONION_DOWN[report.reason] || ONION_DOWN.no_answer} · ${checked}` }
    return { tone: 'warn', label: 'Can’t tell', detail: `${ONION_UNSURE[report.reason] || ONION_UNSURE.checker} · ${checked}` }
}

export function galleryView({ result, checking, now }) {
    if (checking) return { tone: 'info', label: 'Checking…', detail: 'Opening a live connection', busy: true }
    if (!result) return { tone: 'warn', label: 'Off', detail: 'Shared visits aren’t turned on in this build', idle: true }
    const checked = `checked ${ago(result.at, now)}`
    if (now - result.at > 2 * GALLERY_RECHECK_MS) return { tone: 'warn', label: 'Can’t tell', detail: `Last ${checked}` }
    if (result.state === 'up') {
        // The room sleeps while nobody, or only one person, is in it. A check wakes it, so idle is never down.
        const people = result.full ? 'The room is full' : result.here == null ? '' : result.here === 0 ? 'Nobody in right now'
            : `${result.here} ${result.here === 1 ? 'person' : 'people'} in right now`
        return { tone: 'ok', label: 'Ready', detail: `${people ? `${people} · answered` : 'Answered'} in ${seconds(result.ms)} · ${checked}` }
    }
    if (result.state === 'resting') {
        const until = Number.isFinite(result.until) ? ` until ${clock(result.until, now)}` : ''
        return { tone: 'warn', label: 'Paused', detail: `${result.own ? 'Your network used its share of the free day' : 'Today’s free allowance is used up'}. Visitors explore alone${until} · ${checked}` }
    }
    if (result.state === 'offline') return { tone: 'warn', label: 'Can’t tell', detail: `This browser was offline · ${checked}` }
    return { tone: 'bad', label: 'Down', detail: `Two tries to connect failed. Visitors explore alone · ${checked}` }
}

// Opens the real connection a visitor's browser opens, and waits for the room
// itself to answer. It never says hello, so nobody in the gallery sees anyone
// arrive.
function tryGallery(url, timeoutMs) {
    return new Promise((resolve) => {
        const started = performance.now()
        let socket
        const finish = (outcome) => {
            clearTimeout(timer)
            if (socket) {
                socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null
                if (socket.readyState < 2) socket.close()
            }
            resolve({ ms: Math.round(performance.now() - started), ...outcome })
        }
        const timer = setTimeout(() => finish({ state: 'down' }), timeoutMs)
        try {
            socket = new WebSocket(url)
        } catch {
            finish({ state: 'down' })
            return
        }
        socket.onopen = () => socket.send(JSON.stringify({ type: 'ping', n: 1, t: Date.now() }))
        socket.onmessage = (event) => {
            let message = null
            try { message = JSON.parse(event.data) } catch { /* Not the room. */ }
            if (!message?.type) return
            if (message.type === 'resting') finish({ state: 'resting', until: Number(message.until), own: message.reason === 'address' })
            else {
                const here = message.type === 'presence' && Number.isSafeInteger(message.here) ? message.here : null
                finish({ state: 'up', here, full: message.type === 'full' })
            }
        }
        // Too many connections from this network: the room itself said so, so it is up.
        socket.onclose = (event) => finish({ state: event?.code === 4029 ? 'up' : 'down' })
        socket.onerror = () => finish({ state: 'down' })
    })
}

export async function checkGallery(url, { timeoutMs = 8000, pauseMs = 1000 } = {}) {
    let outcome = await tryGallery(url, timeoutMs)
    if (outcome.state === 'down') {
        // One dropped connection says little, so look twice.
        await new Promise((resolve) => setTimeout(resolve, pauseMs))
        outcome = await tryGallery(url, timeoutMs)
        if (outcome.state === 'down' && navigator.onLine === false) outcome.state = 'offline'
    }
    return { ...outcome, at: Date.now() }
}

// The status desk is in the same Worker as the gallery's rooms.
export const statusDeskUrl = (roomUrl) => (roomUrl ? new URL('/status', roomUrl).href : null)

// Puts the desk's times on this browser's clock, which may be off.
export function onThisClock(message, now = Date.now()) {
    const shift = now - message.now
    return {
        heardAt: now,
        known: message.known === true,
        report: message.report ? { ...message.report, at: message.report.at + shift } : null,
        askedAt: message.askedAt ? message.askedAt + shift : null,
        waiting: Array.isArray(message.waiting) ? message.waiting.map((entry) => ({ ...entry, since: entry.since + shift })) : [],
    }
}
