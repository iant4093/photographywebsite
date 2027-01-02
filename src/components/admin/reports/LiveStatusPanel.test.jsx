import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ getIdToken: vi.fn() }))
vi.mock('../../../context/auth', () => ({ useAuth: () => auth }))

let made
class FakeSocket {
    constructor(url) {
        Object.assign(this, { url, readyState: 0, sent: [] })
        made.push(this)
    }
    send(text) {
        this.sent.push(JSON.parse(text))
        if (this.sent.at(-1).type === 'alive' && !this.dead) this.onmessage({ data: text })
    }
    close() { this.readyState = 3 }
    open() { this.readyState = 1; this.onopen?.() }
    say(message) { this.onmessage?.({ data: JSON.stringify(message) }) }
}

const desk = () => made.filter(({ url }) => url.endsWith('/status')).at(-1)
const room = () => made.filter(({ url }) => url.endsWith('/room')).at(-1)
const status = (change = {}) => ({ type: 'status', now: Date.now(), known: true, connected: true, report: { at: Date.now() - 1000, up: true, ms: 2900 }, askedAt: null, waiting: [], ...change })
const row = (name) => within(screen.getByText(name).closest('li'))
const pass = (ms) => act(() => vi.advanceTimersByTimeAsync(ms))
const hide = (hidden) => act(async () => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    document.dispatchEvent(new Event('visibilitychange'))
})

describe('live status panel', () => {
    let LiveStatusPanel
    beforeEach(async () => {
        vi.useFakeTimers()
        vi.stubEnv('VITE_MULTIPLAYER_URL', 'wss://room.test/room')
        vi.stubGlobal('WebSocket', FakeSocket)
        vi.resetModules()
        made = []
        auth.getIdToken.mockResolvedValue('token')
        LiveStatusPanel = (await import('./LiveStatusPanel')).default
    })
    afterEach(() => {
        delete document.hidden
        vi.useRealTimers()
        vi.unstubAllEnvs()
        vi.unstubAllGlobals()
    })

    async function show() {
        const shown = render(<LiveStatusPanel />)
        await pass(1)
        act(() => { desk().open(); desk().say(status()); room().open(); room().say({ type: 'presence', here: 0 }) })
        await pass(1)
        return shown
    }

    it('signs in, shows both as up, and lets go of the connection with the page', async () => {
        const { unmount } = await show()
        expect(desk().sent[0]).toEqual({ type: 'sign-in', token: 'token' })
        expect(row('Onion site').getByText('Up')).toBeInTheDocument()
        expect(row('Onion site').getByText('Opened through Tor in 2.9 s · checked just now')).toBeInTheDocument()
        expect(row('Multiplayer gallery').getByText('Ready')).toBeInTheDocument()
        expect(row('Multiplayer gallery').getByText(/^Nobody in right now/)).toBeInTheDocument()
        unmount()
        expect(desk().readyState).toBe(3)
    })

    it('checks each one on its own button', async () => {
        await show()
        fireEvent.click(screen.getByRole('button', { name: 'Check the onion site now' }))
        expect(desk().sent.at(-1)).toEqual({ type: 'check' })
        act(() => desk().say(status({ askedAt: Date.now() })))
        expect(row('Onion site').getByText('Checking…')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Check the onion site now' })).toBeDisabled()
        act(() => desk().say(status({ report: { at: Date.now(), up: false, reason: 'no_answer' } })))
        expect(row('Onion site').getByText('Down')).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Check the multiplayer gallery now' }))
        expect(row('Multiplayer gallery').getByText('Checking…')).toBeInTheDocument()
        act(() => room().onclose())
        await pass(1000)
        act(() => room().onerror())
        await pass(1)
        expect(row('Multiplayer gallery').getByText('Down')).toBeInTheDocument()
    })

    it('stops saying up when no new word comes, and checks the gallery again by itself', async () => {
        await show()
        const before = made.length
        await pass(5.5 * 60_000)
        expect(made.length).toBe(before + 1)
        act(() => { room().open(); room().say({ type: 'error' }) })
        await pass(10 * 60_000)
        expect(row('Onion site').getByText('No recent report')).toBeInTheDocument()
        expect(desk().sent.filter(({ type }) => type === 'alive').length).toBeGreaterThan(5)
    })

    it('notices a connection that died without a word', async () => {
        await show()
        const first = desk()
        first.dead = true
        await pass(3 * 45_000)
        expect(first.readyState).toBe(3)
        expect(row('Onion site').getByText('Can’t tell')).toBeInTheDocument()
    })

    it('lets in a new server', async () => {
        await show()
        act(() => desk().say(status({ known: false, report: null, waiting: [{ id: 'abc', place: 'Oracle Corporation, Phoenix', since: 1 }] })))
        expect(screen.queryByRole('button', { name: 'Check the onion site now' })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Let in the server at Oracle Corporation, Phoenix' }))
        expect(desk().sent.at(-1)).toEqual({ type: 'let-in', id: 'abc' })
    })

    it('says it can’t tell when the desk is gone, and tries again', async () => {
        await show()
        act(() => desk().onclose())
        expect(row('Onion site').getByText('Can’t tell')).toBeInTheDocument()
        const first = desk()
        await pass(4100)
        expect(desk()).not.toBe(first)
        await pass(10_000)
        expect(row('Onion site').getByText('Can’t tell')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Check the onion site now' }))
        await pass(1)
        act(() => { desk().open(); desk().say({ type: 'else' }); desk().onmessage({ data: 'junk' }); desk().say(status()) })
        expect(row('Onion site').getByText('Up')).toBeInTheDocument()
        auth.getIdToken.mockRejectedValue(new Error('signed out'))
        act(() => desk().onclose())
        await pass(5000)
        expect(row('Onion site').getByText('Can’t tell')).toBeInTheDocument()
    })

    it('holds no connection while the page is hidden', async () => {
        await show()
        const first = desk()
        await hide(true)
        expect(first.readyState).toBe(3)
        await pass(60_000)
        expect(desk()).toBe(first)
        await hide(false)
        await pass(1)
        expect(desk()).not.toBe(first)
    })

    it('is quiet in a build without the gallery', async () => {
        vi.stubEnv('VITE_MULTIPLAYER_URL', '')
        vi.resetModules()
        LiveStatusPanel = (await import('./LiveStatusPanel')).default
        render(<LiveStatusPanel />)
        await pass(1)
        expect(made).toHaveLength(0)
        expect(row('Multiplayer gallery').getByText('Off')).toBeInTheDocument()
        expect(row('Onion site').getByText('Can’t tell')).toBeInTheDocument()
    })
})
