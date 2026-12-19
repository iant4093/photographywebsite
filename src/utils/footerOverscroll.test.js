import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/react'
import { installFooterOverscroll } from './footerOverscroll'

describe('resting at the footer, then pulling', () => {
    let dispose, onAttempt, onTrigger, onProgress, onCancel, footer, resize
    const advance = (ms = 50) => vi.advanceTimersByTime(ms)
    const rest = () => advance(2100)
    const wheel = (props = {}, target = document.body) => fireEvent.wheel(target, { deltaY: 120, ...props })
    const pullWheel = (count = 24, props = {}, target = document.body) => {
        for (let i = 0; i < count; i++) { wheel(props, target); advance() }
    }
    const point = (y, x = 150) => ({ identifier: 1, clientX: x, clientY: y })
    const startTouch = (y = 650, target = document.body) => fireEvent.touchStart(target, { touches: [point(y)] })
    const moveTouch = (y, target = document.body) => fireEvent.touchMove(target, { touches: [point(y)] })
    const endTouch = () => fireEvent.touchEnd(document.body, { touches: [], changedTouches: [point(400)] })
    const pullTouch = (start = 650, target = document.body) => {
        startTouch(start, target)
        for (let y = start - 15; y >= start - 300; y -= 15) { advance(); moveTouch(y, target) }
    }
    const arriveAtBottom = () => {
        Object.defineProperty(window, 'scrollY', { configurable: true, value: 1200 })
        fireEvent.scroll(window)
    }

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
        vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete')
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback) { resize = callback }
            observe() {}
            disconnect() {}
        })
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
        Object.defineProperty(window, 'scrollY', { configurable: true, value: 1200 })
        Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 2000 })
        footer = document.createElement('footer')
        footer.className = 'linen-footer'
        footer.getBoundingClientRect = () => ({ top: 650, bottom: 800, height: 150 })
        document.body.append(footer)
        onAttempt = vi.fn(); onTrigger = vi.fn(); onProgress = vi.fn(); onCancel = vi.fn()
        dispose = installFooterOverscroll({ onAttempt, onTrigger, onProgress, onCancel })
        advance(1000)
        arriveAtBottom()
        onCancel.mockClear()
    })
    afterEach(() => {
        dispose()
        document.body.replaceChildren()
        document.body.style.overflow = ''
        vi.useRealTimers()
        vi.unstubAllGlobals()
    })

    it('triggers from one long wheel pull after resting at the bottom', () => {
        rest()
        pullWheel(4)
        expect(onAttempt).toHaveBeenCalledTimes(1)
        expect(onProgress.mock.calls.at(-1)[0]).toBeGreaterThan(0.2)
        expect(onTrigger).not.toHaveBeenCalled()
        pullWheel(20)
        expect(onTrigger).toHaveBeenCalledTimes(1)
        pullWheel(40)
        expect(onTrigger).toHaveBeenCalledTimes(1)
    })
    it('ignores scrolling that keeps going into the footer without stopping', () => {
        Object.defineProperty(window, 'scrollY', { configurable: true, value: 1000 })
        fireEvent.scroll(window)
        pullWheel(10)
        arriveAtBottom()
        pullWheel(60)
        expect(onAttempt).not.toHaveBeenCalled()
        expect(onTrigger).not.toHaveBeenCalled()
        expect(onProgress.mock.calls.every(([value]) => value === 0)).toBe(true)
    })
    it('does not show any pull until the visitor has rested for two seconds', () => {
        advance(1900)
        pullWheel(40)
        expect(onProgress.mock.calls.every(([value]) => value === 0)).toBe(true)
        expect(onTrigger).not.toHaveBeenCalled()
    })
    it('rejects a fling and its long momentum tail, then needs a fresh rest', () => {
        Object.defineProperty(window, 'scrollY', { configurable: true, value: 1000 })
        wheel({ deltaY: 500 }); advance()
        arriveAtBottom()
        for (let i = 0; i < 80; i++) { wheel({ deltaY: Math.max(18, 450 * 0.9 ** i) }); advance(20) }
        pullWheel(24)
        expect(onAttempt).not.toHaveBeenCalled()
        rest()
        pullWheel(24)
        expect(onTrigger).toHaveBeenCalledTimes(1)
    })
    it('keeps a short trackpad flick from activating Misty even after resting', () => {
        rest()
        for (const deltaY of [5, 10, 18, 27, 35, 40, 40, 38, 32, 29, 26, 22, 18, 12, 8, 4]) {
            wheel({ deltaY }); advance(16)
        }
        expect(onTrigger).not.toHaveBeenCalled()
        advance(600)
        expect(onProgress).toHaveBeenLastCalledWith(0)
    })
    it('waits for a sustained pull even when a fast burst covers the distance', () => {
        rest()
        for (let i = 0; i < 9; i++) { wheel(); advance(16) }
        expect(onProgress).toHaveBeenLastCalledWith(1)
        expect(onTrigger).not.toHaveBeenCalled()
        advance(600)
        expect(onProgress).toHaveBeenLastCalledWith(0)
        expect(onTrigger).not.toHaveBeenCalled()
    })
    it('does not activate from one oversized wheel event', () => {
        rest()
        wheel({ deltaY: 100000 }); advance(1100)
        expect(onTrigger).not.toHaveBeenCalled()
        expect(onProgress).toHaveBeenLastCalledWith(0)
    })
    it('preserves progress across a brief pause and tiny reverse jitter', () => {
        rest()
        pullWheel(8)
        wheel({ deltaY: -1 }); advance(260)
        pullWheel(14)
        expect(onTrigger).toHaveBeenCalledTimes(1)
    })
    it('requires resting again after a pull is released', () => {
        rest()
        pullWheel(8)
        advance(600)
        expect(onProgress).toHaveBeenLastCalledWith(0)
        pullWheel(30)
        expect(onTrigger).not.toHaveBeenCalled()
        rest()
        pullWheel(4)
        wheel({ deltaY: -30 }); advance()
        expect(onProgress).toHaveBeenLastCalledWith(0)
        pullWheel(30)
        expect(onTrigger).not.toHaveBeenCalled()
    })
    it('accepts slower continuous trackpad input', () => {
        rest()
        pullWheel(110, { deltaY: 12 })
        expect(onTrigger).toHaveBeenCalledTimes(1)
    })
    it.each([{ deltaY: 0.2 }, { deltaX: 200 }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }])('ignores accidental or modified scrolling: %j', props => {
        rest()
        pullWheel(40, props)
        expect(onAttempt).not.toHaveBeenCalled()
        expect(onTrigger).not.toHaveBeenCalled()
    })
    it.each([{ deltaY: 5, deltaMode: 1 }, { deltaY: 1, deltaMode: 2 }])('supports wheel units: %j', props => {
        rest()
        pullWheel(24, props)
        expect(onTrigger).toHaveBeenCalledTimes(1)
    })
    it('requires the actual page bottom and a visible site footer', () => {
        Object.defineProperty(window, 'scrollY', { configurable: true, value: 1000 })
        fireEvent.scroll(window)
        rest(); pullWheel()
        footer.remove()
        arriveAtBottom()
        rest(); pullWheel()
        expect(onAttempt).not.toHaveBeenCalled()
    })
    it('ignores nested scrolling, form controls, open dialogs, and scroll locks', () => {
        const panel = document.createElement('div')
        panel.style.overflowY = 'auto'
        Object.defineProperty(panel, 'scrollHeight', { value: 500 })
        Object.defineProperty(panel, 'clientHeight', { value: 100 })
        const input = document.createElement('textarea')
        document.body.append(panel, input)
        rest(); pullWheel(24, {}, panel)
        rest(); pullWheel(24, {}, input)
        const dialog = document.createElement('div')
        dialog.setAttribute('aria-modal', 'true'); document.body.append(dialog)
        rest(); pullWheel(); dialog.remove()
        document.body.style.overflow = 'hidden'
        rest(); pullWheel()
        expect(onAttempt).not.toHaveBeenCalled()
    })
    it('allows a real pull over footer links without activating the link', () => {
        const link = document.createElement('a')
        link.href = '/terms'; footer.append(link)
        const click = vi.fn(); link.addEventListener('click', click)
        rest()
        pullWheel(24, {}, link)
        expect(onTrigger).toHaveBeenCalledTimes(1)
        expect(click).not.toHaveBeenCalled()
    })
    it('activates during a long touch pull begun after resting, before lifting the finger', () => {
        rest()
        pullTouch()
        expect(onTrigger).toHaveBeenCalledTimes(1)
        moveTouch(300)
        expect(onTrigger).toHaveBeenCalledTimes(1)
        endTouch()
        expect(onProgress).toHaveBeenLastCalledWith(0)
    })
    it('ignores a touch pull that was not preceded by a rest', () => {
        pullTouch()
        expect(onAttempt).not.toHaveBeenCalled()
        rest()
        pullTouch()
        expect(onTrigger).toHaveBeenCalledTimes(1)
    })
    it('ignores a touch drag that scrolls into the footer and keeps going', () => {
        rest()
        Object.defineProperty(window, 'scrollY', { configurable: true, value: 1000 })
        fireEvent.scroll(window)
        startTouch(750); advance(); moveTouch(650)
        arriveAtBottom()
        for (let y = 630; y >= 300; y -= 15) { advance(); moveTouch(y) }
        expect(onAttempt).not.toHaveBeenCalled()
        expect(onTrigger).not.toHaveBeenCalled()
    })
    it('rejects quick touch flicks and short pulls', () => {
        rest()
        startTouch(); advance(50); moveTouch(350); endTouch()
        expect(onTrigger).not.toHaveBeenCalled()
        for (let i = 0; i < 3; i++) {
            rest(); startTouch(); advance(500); moveTouch(560); endTouch()
        }
        expect(onTrigger).not.toHaveBeenCalled()
        expect(onProgress).toHaveBeenLastCalledWith(0)
    })
    it('cancels reversing, horizontal, and multi-touch pulls', () => {
        rest(); startTouch(); advance(100); moveTouch(600); moveTouch(620)
        expect(onProgress).toHaveBeenLastCalledWith(0)
        rest(); startTouch(); fireEvent.touchMove(document.body, { touches: [point(450, 250)] })
        expect(onProgress).toHaveBeenLastCalledWith(0)
        rest(); startTouch()
        fireEvent.touchMove(document.body, { touches: [point(450), { ...point(450), identifier: 2 }] })
        expect(onTrigger).not.toHaveBeenCalled()
    })
    it('supports holding a downward key after resting, with keyup releasing pressure', () => {
        fireEvent.keyDown(document.body, { key: 'PageDown' })
        for (let i = 0; i < 30; i++) { advance(); fireEvent.keyDown(document.body, { key: 'PageDown', repeat: true }) }
        fireEvent.keyUp(document.body, { key: 'PageDown' })
        expect(onAttempt).not.toHaveBeenCalled()
        rest()
        fireEvent.keyDown(document.body, { key: 'PageDown' })
        for (let i = 0; i < 30; i++) { advance(); fireEvent.keyDown(document.body, { key: 'PageDown', repeat: true }) }
        expect(onTrigger).toHaveBeenCalledTimes(1)
        fireEvent.keyUp(document.body, { key: 'PageDown' })
        expect(onProgress).toHaveBeenLastCalledWith(0)
    })
    it('removes listeners and the pending release timer on disposal', () => {
        rest()
        pullWheel(2, { deltaY: 20 }); dispose()
        onProgress.mockClear()
        rest(); pullWheel(); rest(); pullTouch()
        expect(onTrigger).not.toHaveBeenCalled()
        expect(onProgress).not.toHaveBeenCalled()
    })

    it.each(['loading', 'interactive'])('blocks input until the document has finished loading: %s', state => {
        vi.spyOn(document, 'readyState', 'get').mockReturnValue(state)
        rest(); pullWheel(); pullTouch()
        expect(onAttempt).not.toHaveBeenCalled()
        vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete')
        fireEvent.load(window)
        advance(1000)
        pullWheel(24)
        expect(onTrigger).not.toHaveBeenCalled()
        rest()
        pullWheel(24)
        expect(onTrigger).toHaveBeenCalledTimes(1)
    })
    it.each(['busy', 'spinner', 'skeleton'])('blocks a temporary loading footer for as long as content is pending: %s', indicator => {
        const pending = document.createElement('div')
        if (indicator === 'busy') pending.setAttribute('aria-busy', 'true')
        else pending.className = indicator === 'spinner' ? 'animate-spin' : 'skeleton-shimmer'
        document.body.append(pending)
        advance(5000)
        pullWheel(); pullTouch()
        expect(onAttempt).not.toHaveBeenCalled()
        pending.remove(); resize()
        // Keep scrolling while the final page settles: this old gesture cannot activate it.
        pullWheel(40)
        expect(onTrigger).not.toHaveBeenCalled()
        rest()
        pullWheel(24)
        expect(onTrigger).toHaveBeenCalledTimes(1)
    })
    it('cancels a partial pull and pending previews when the page grows, then requires a fresh rest', () => {
        rest()
        pullWheel(4)
        Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 2600 })
        Object.defineProperty(window, 'scrollY', { configurable: true, value: 1800 })
        resize()
        expect(onCancel).toHaveBeenCalledTimes(1)
        expect(onProgress).toHaveBeenLastCalledWith(0)
        pullWheel(40)
        expect(onTrigger).not.toHaveBeenCalled()
        rest()
        pullWheel(24)
        expect(onTrigger).toHaveBeenCalledTimes(1)
    })
    it('ignores a touch drag begun while content is loading even if it finishes mid-drag', () => {
        const pending = document.createElement('div')
        pending.setAttribute('aria-busy', 'true'); document.body.append(pending)
        startTouch()
        pending.remove(); resize(); advance(3000)
        moveTouch(300)
        expect(onTrigger).not.toHaveBeenCalled()
        endTouch(); rest(); pullTouch()
        expect(onTrigger).toHaveBeenCalledTimes(1)
    })
})
