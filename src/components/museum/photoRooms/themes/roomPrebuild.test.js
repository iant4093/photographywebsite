import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { museumMoved, museumTaken } from '../../../../utils/museumStill'
import { claimPrebuilds, prebuildsLeft, prebuildWhenIdle, prebuilt, preferPrebuilds } from './roomPrebuild'

describe('what a photo room is built of, ahead of the visit', () => {
    let made
    const piece = (name, takes = 6) => () => {
        made.push(name)
        vi.setSystemTime(Date.now() + takes)
        clock += takes
    }
    let clock
    beforeEach(() => {
        made = []
        clock = 0
        vi.useFakeTimers()
        window.requestIdleCallback = callback => window.setTimeout(callback, 1)
        const now = performance.now.bind(performance)
        vi.spyOn(performance, 'now').mockImplementation(() => now() + clock)
        vi.advanceTimersByTime(10000)
    })
    afterEach(async () => {
        museumTaken('photograph', false)
        await vi.advanceTimersByTimeAsync(20000)
        delete window.requestIdleCallback
        vi.restoreAllMocks()
        vi.useRealTimers()
    })
    const load = (room, tasks) => { prebuildWhenIdle(tasks); claimPrebuilds(room) }

    it('is made once, whoever asks first', () => {
        const build = vi.fn(() => ({}))
        expect(prebuilt('test|one', build)).toBe(prebuilt('test|one', build))
        expect(build).toHaveBeenCalledTimes(1)
    })

    it('is made a large piece at a time, and as many small ones as make one', async () => {
        load('reef', [piece('coral'), piece('sand'), piece('a', 1), piece('b', 1), piece('c', 1)])
        await vi.advanceTimersByTimeAsync(1)
        expect(made).toEqual(['coral'])
        await vi.advanceTimersByTimeAsync(1)
        expect(made).toEqual(['coral', 'sand'])
        await vi.advanceTimersByTimeAsync(1)
        expect(made).toEqual(['coral', 'sand', 'a', 'b', 'c'])
        expect(prebuildsLeft()).toBe(false)
    })

    it('comes first for the photograph somebody stops at, and the others wait while they stand there', async () => {
        load('reef', [piece('coral'), piece('sand')])
        load('lair', [piece('rocks'), piece('lava')])
        museumTaken('photograph', true)
        preferPrebuilds('reef')
        await vi.advanceTimersByTimeAsync(3000)
        expect(made).toEqual(['coral', 'sand'])
        expect([prebuildsLeft('reef'), prebuildsLeft('lair')]).toEqual([false, true])
        museumTaken('photograph', false)
        await vi.advanceTimersByTimeAsync(1000)
        expect(made).toEqual(['coral', 'sand', 'rocks', 'lava'])
    })

    it('waits for somebody who walks, but not for ever; and a piece that fails holds up nobody', async () => {
        museumMoved()
        const walk = window.setInterval(museumMoved, 20)
        load('zen', [() => { throw new Error('no') }, piece('moss')])
        await vi.advanceTimersByTimeAsync(4000)
        expect(made).toEqual([])
        await vi.advanceTimersByTimeAsync(9000)
        expect(made).toEqual(['moss'])
        window.clearInterval(walk)
    })
})
