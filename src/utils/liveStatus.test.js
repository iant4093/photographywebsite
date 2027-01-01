import { afterEach, describe, expect, it, vi } from 'vitest'
import { ago, checkGallery, galleryView, ONION_ANSWER_MS, ONION_QUIET_MS, onionView, onThisClock, statusDeskUrl } from './liveStatus'

const NOW = new Date(2027, 0, 5, 18, 0).getTime()
const MINUTE = 60_000
const report = (change = {}) => ({ at: NOW - 3 * MINUTE, up: true, reason: null, ms: 3100, albums: 104, ...change })
const view = (status = {}, link = 'open', now = NOW) => onionView({ status: { known: true, report: report(), askedAt: null, waiting: [], ...status }, link, now })

describe('onion status words', () => {
    it('says up only on a recent report that opened the site', () => {
        expect(view()).toMatchObject({ tone: 'ok', label: 'Up', detail: 'Opened through Tor in 3.1 s · checked 3 min ago' })
        expect(view({}, 'open', NOW - 3 * MINUTE + ONION_QUIET_MS - 1).label).toBe('Up')
        expect(view({}, 'open', NOW - 3 * MINUTE + ONION_QUIET_MS)).toMatchObject({ tone: 'bad', label: 'No recent report' })
    })

    it('never shows an old result while it can’t hear the desk', () => {
        expect(view({}, 'failed')).toMatchObject({ tone: 'warn', label: 'Can’t tell' })
        expect(onionView({ status: null, link: 'connecting', now: NOW })).toMatchObject({ busy: true })
        expect(onionView({ status: null, link: 'failed', now: NOW }).label).toBe('Can’t tell')
    })

    it('names what is wrong, and tells down from a check that couldn’t run', () => {
        for (const [reason, words] of [['no_answer', /didn’t open through Tor/], ['wrong_answer', /didn’t show your site/], ['pages', /web server/], ['limit', /traffic limit/], [null, /didn’t open/]]) {
            expect(view({ report: report({ up: false, reason }) })).toMatchObject({ tone: 'bad', label: 'Down', detail: expect.stringMatching(words) })
        }
        for (const reason of ['checker', 'no_address', null]) expect(view({ report: report({ up: null, reason }) })).toMatchObject({ tone: 'warn', label: 'Can’t tell' })
    })

    it('waits for an answer, then says none came', () => {
        expect(view({ askedAt: NOW - 1000 })).toMatchObject({ label: 'Checking…', busy: true })
        expect(view({ askedAt: NOW - ONION_ANSWER_MS })).toMatchObject({ tone: 'bad', label: 'No answer', detail: 'The server didn’t answer the check · last heard 3 min ago' })
        expect(view({ askedAt: NOW - ONION_ANSWER_MS, report: null }).detail).toBe('The server didn’t answer the check')
    })

    it('offers a server that asks only when none is reporting', () => {
        const waiting = [{ id: 'a', place: 'Oracle Corporation, Phoenix' }]
        expect(view({ waiting }).label).toBe('Up')
        expect(view({ waiting, known: false, report: null })).toMatchObject({ label: 'Not connected', waiting })
        expect(view({ waiting, report: report({ at: NOW - 2 * ONION_QUIET_MS }) })).toMatchObject({ label: 'New server', waiting })
        expect(view({ known: false, report: null })).toMatchObject({ label: 'Not connected', idle: true })
    })

    it('moves the desk’s times onto this clock', () => {
        const moved = onThisClock({ now: 1000, known: true, report: { at: 400, up: true }, askedAt: 900, waiting: [{ id: 'a', since: 100 }] }, 5000)
        expect(moved).toEqual({ heardAt: 5000, known: true, report: { at: 4400, up: true }, askedAt: 4900, waiting: [{ id: 'a', since: 4100 }] })
        expect(onThisClock({ now: 1 }, 1)).toEqual({ heardAt: 1, known: false, report: null, askedAt: null, waiting: [] })
    })

    it('says when in plain words', () => {
        expect(ago(NOW - 1000, NOW)).toBe('just now')
        expect(ago(NOW - 59 * MINUTE, NOW)).toBe('59 min ago')
        expect(ago(NOW - 90 * MINUTE, NOW)).toMatch(/^at 4:30\sPM$/)
        expect(ago(NOW - 30 * 60 * MINUTE, NOW)).toMatch(/^at Jan 4, 12:00\sPM$/)
    })
})

describe('gallery status words', () => {
    const words = (result, extra = {}) => galleryView({ result: result && { at: NOW, ms: 210, ...result }, checking: false, now: NOW, ...extra })

    it('covers every state', () => {
        expect(words({ state: 'up' })).toMatchObject({ tone: 'ok', label: 'Ready', detail: 'Answered in 0.2 s · checked just now' })
        expect(words({ state: 'up', full: true }).detail).toMatch(/^The room is full · answered/)
        expect(words({ state: 'offline' })).toMatchObject({ tone: 'warn', label: 'Can’t tell', detail: expect.stringMatching(/browser was offline/) })
        expect(words({ state: 'resting', until: NOW + MINUTE })).toMatchObject({ tone: 'warn', label: 'Paused', detail: expect.stringMatching(/free allowance.*until 6:01/) })
        expect(words({ state: 'resting', own: true, until: NaN }).detail).toMatch(/Your network/)
        expect(words({ state: 'down' })).toMatchObject({ tone: 'bad', label: 'Down' })
        expect(words(null, { checking: true })).toMatchObject({ busy: true })
        expect(words(null)).toMatchObject({ label: 'Off', idle: true })
        expect(words({ state: 'up' }, { now: NOW + 20 * MINUTE })).toMatchObject({ tone: 'warn', label: 'Can’t tell' })
    })
})

describe('an idle gallery', () => {
    it('is ready with nobody, one person or more in it, and never a warning', () => {
        for (const [here, people] of [[0, 'Nobody'], [1, '1 person'], [2, '2 people']]) {
            expect(galleryView({ result: { state: 'up', here, ms: 210, at: NOW }, checking: false, now: NOW }))
                .toEqual({ tone: 'ok', label: 'Ready', detail: `${people} in right now · answered in 0.2 s · checked just now` })
        }
    })
})

describe('gallery check', () => {
    afterEach(() => vi.unstubAllGlobals())

    // Each entry is what one connection does: answer with text, or close.
    function sockets(...script) {
        const made = []
        vi.stubGlobal('WebSocket', class {
            constructor(url) {
                if (url === 'bad') throw new SyntaxError('bad')
                Object.assign(this, { url, readyState: 0, sent: [] })
                made.push(this)
                const step = script.shift()
                setTimeout(() => {
                    if (step === undefined) return
                    if (step === 'close' || step === 'crowded') { this.readyState = 3; this.onclose?.({ code: step === 'close' ? 1006 : 4029 }); return }
                    this.readyState = 1
                    this.onopen?.()
                    for (const data of step) this.onmessage?.({ data })
                }, 0)
            }
            send(text) { this.sent.push(JSON.parse(text)) }
            close() { this.readyState = 2 }
        })
        return made
    }

    it('counts any answer of the room as up, says no hello, and closes', async () => {
        const made = sockets(['junk', '{"type":"error","code":"hello-required"}'])
        expect(await checkGallery('wss://room.test/room')).toMatchObject({ state: 'up', full: false, at: expect.any(Number) })
        expect(made).toHaveLength(1)
        expect(made[0].sent.map(({ type }) => type)).toEqual(['ping'])
        expect(made[0].readyState).toBe(2)
    })

    it('takes the head count, also when nobody is in', async () => {
        sockets(['{"type":"presence","here":0}'], ['{"type":"presence","here":1}'], 'crowded')
        expect(await checkGallery('wss://room.test/room')).toMatchObject({ state: 'up', here: 0 })
        expect(await checkGallery('wss://room.test/room')).toMatchObject({ state: 'up', here: 1 })
        expect(await checkGallery('wss://room.test/room')).toMatchObject({ state: 'up' })
    })

    it('blames this browser, not the gallery, when the browser is offline', async () => {
        sockets('close', 'close')
        vi.stubGlobal('navigator', { onLine: false })
        expect((await checkGallery('wss://room.test/room', { pauseMs: 0 })).state).toBe('offline')
    })

    it('tells full and resting from up', async () => {
        sockets(['{"type":"full"}'], ['{"type":"resting","until":5,"reason":"address"}'])
        expect(await checkGallery('wss://room.test/room')).toMatchObject({ state: 'up', full: true })
        expect(await checkGallery('wss://room.test/room')).toMatchObject({ state: 'resting', until: 5, own: true })
    })

    it('needs two failures for down, and gives up on silence', async () => {
        const made = sockets('close', ['{"type":"error"}'])
        expect((await checkGallery('wss://room.test/room', { pauseMs: 0 })).state).toBe('up')
        expect(made).toHaveLength(2)
        sockets('close', undefined)
        expect((await checkGallery('wss://room.test/room', { pauseMs: 0, timeoutMs: 20 })).state).toBe('down')
        expect((await checkGallery('bad', { pauseMs: 0 })).state).toBe('down')
    })

    it('finds the status desk next to the room', () => {
        expect(statusDeskUrl('wss://room.test/room')).toBe('wss://room.test/status')
        expect(statusDeskUrl(null)).toBeNull()
    })
})
