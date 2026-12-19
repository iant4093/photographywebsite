import { describe, expect, it, vi } from 'vitest'
import { createMuseumGpuTimer, disableMuseumGpuTimer, enableMuseumGpuTimer, museumGpuTimer } from './museumGpuTimer'

function fakeContext({ extension = true } = {}) {
    let next = 1
    const ready = new Set()
    return {
        ready,
        QUERY_RESULT: 'result',
        QUERY_RESULT_AVAILABLE: 'available',
        getExtension: () => (extension ? { TIME_ELAPSED_EXT: 'elapsed' } : null),
        isContextLost: () => false,
        createQuery: vi.fn(() => next++),
        deleteQuery: vi.fn(),
        beginQuery: vi.fn(),
        endQuery: vi.fn(),
        getQueryParameter: (query, name) => (name === 'available' ? ready.has(query) : query * 1e6),
    }
}

describe('museum GPU timer', () => {
    it('is unavailable without the timer extension', () => {
        expect(createMuseumGpuTimer(fakeContext({ extension: false }))).toBeNull()
        expect(createMuseumGpuTimer(undefined)).toBeNull()
    })

    it('reports finished draws in order, reuses queries and bounds pending ones', () => {
        const context = fakeContext()
        const timer = createMuseumGpuTimer(context)
        for (let frame = 0; frame < 12; frame += 1) {
            timer.begin()
            timer.end()
        }
        // Eight pending at most while the GPU has not answered.
        expect(context.beginQuery).toHaveBeenCalledTimes(8)
        context.ready.add(1).add(2)
        const results = []
        timer.collect(ms => results.push(ms))
        expect(results).toEqual([1, 2])
        timer.begin()
        timer.end()
        expect(context.createQuery).toHaveBeenCalledTimes(8)
        timer.dispose()
        expect(context.deleteQuery).toHaveBeenCalledTimes(8)
    })

    it('keeps one timer per renderer while enabled', () => {
        const context = fakeContext()
        const renderer = { getContext: () => context }
        expect(museumGpuTimer(renderer)).toBeNull()
        const timer = enableMuseumGpuTimer(renderer)
        expect(enableMuseumGpuTimer(renderer)).toBe(timer)
        expect(museumGpuTimer(renderer)).toBe(timer)
        disableMuseumGpuTimer(renderer)
        expect(museumGpuTimer(renderer)).toBeNull()
    })
})
