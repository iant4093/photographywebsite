import { describe, expect, it, vi } from 'vitest'
import { createGraphicsPace } from './graphicsPace'

function renderer() {
    const context = { SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3, done: false, flush: vi.fn(), deleteSync: vi.fn(), fenceSync: vi.fn(() => ({})) }
    context.getSyncParameter = vi.fn(() => (context.done ? context.SIGNALED : 0))
    return { context, gl: { getContext: () => context } }
}

describe('keeping pace with the graphics side', () => {
    it('is behind from a heavy draw until that is done, and lets go of its fence', () => {
        const { context, gl } = renderer()
        const pace = createGraphicsPace(gl)
        expect(pace.behind()).toBe(false)
        pace.mark()
        expect(pace.behind()).toBe(true)
        context.done = true
        expect(pace.behind()).toBe(false)
        expect(context.deleteSync).toHaveBeenCalledTimes(1)
        expect(pace.behind()).toBe(false)
    })
    it('waits for an answer that never comes once, for a short while, and then for none', () => {
        const { context, gl } = renderer()
        let time = 0
        const pace = createGraphicsPace(gl, { limit: 250, now: () => time })
        pace.mark()
        time = 240
        expect(pace.behind()).toBe(true)
        time = 260
        expect(pace.behind()).toBe(false)
        for (let shader = 0; shader < 30; shader += 1) {
            pace.mark()
            expect(pace.behind()).toBe(false)
        }
        expect(context.fenceSync).toHaveBeenCalledTimes(1)
    })
    it('does without where there is nothing to ask', () => {
        const pace = createGraphicsPace({ getContext: () => ({}) })
        pace.mark()
        expect(pace.behind()).toBe(false)
    })
})
