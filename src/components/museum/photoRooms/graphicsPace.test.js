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
    it('goes on without an answer that is late, and keeps pace again once it has come', () => {
        const { context, gl } = renderer()
        let time = 0
        const pace = createGraphicsPace(gl, { limit: 250, now: () => time })
        pace.mark()
        time = 300
        expect(pace.behind()).toBe(false)
        context.done = true
        expect(pace.behind()).toBe(false)
        context.done = false
        pace.mark()
        expect(context.fenceSync).toHaveBeenCalledTimes(2)
        expect(pace.behind()).toBe(true)
    })
    it('gives a machine that has answered before longer, but not for ever', () => {
        const { context, gl } = renderer()
        let time = 0
        context.done = true
        const before = createGraphicsPace(gl, { limit: 250, now: () => time })
        before.mark()
        before.behind()
        context.done = false
        const pace = createGraphicsPace(gl, { limit: 250, now: () => time })
        pace.mark()
        time = 700
        expect(pace.behind()).toBe(true)
        time = 760
        expect(pace.behind()).toBe(false)
    })
    it('lets one wait in line behind the one being done, never two', () => {
        const { context, gl } = renderer()
        const done = new Set()
        context.fenceSync = vi.fn(() => ({ id: context.fenceSync.mock.calls.length }))
        context.getSyncParameter = vi.fn(({ id }) => (done.has(id) ? context.SIGNALED : 0))
        const pace = createGraphicsPace(gl)
        pace.mark()
        expect([pace.behind(2), pace.behind()]).toEqual([false, true])
        pace.mark()
        expect(pace.behind(2)).toBe(true)
        done.add(1)
        expect([pace.behind(2), pace.behind()]).toEqual([false, true])
        done.add(2)
        expect(pace.behind()).toBe(false)
    })
    it('does without where there is nothing to ask', () => {
        const pace = createGraphicsPace({ getContext: () => ({}) })
        pace.mark()
        expect(pace.behind()).toBe(false)
    })
})
