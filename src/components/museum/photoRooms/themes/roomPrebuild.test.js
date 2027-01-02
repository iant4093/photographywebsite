import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { museumMoved, museumTaken } from '../../../../utils/museumStill'
import { claimPrebuilds, finishAside, long, piece, prebuildsLeft, prebuildWhenIdle, prebuilt, preferPrebuilds, whenStill } from './roomPrebuild'

describe('what a photo room is built of, ahead of the visit', () => {
    let made
    const task = (name, takes = 6) => () => {
        made.push(name)
        vi.setSystemTime(Date.now() + takes)
        clock += takes
    }
    let clock
    // What a frame leaves over.
    let left
    beforeEach(() => {
        made = []
        clock = 0
        vi.useFakeTimers()
        left = 50
        window.requestIdleCallback = callback => window.setTimeout(() => { const until = clock + left; callback({ timeRemaining: () => Math.max(0, until - clock) }) }, 1)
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
        load('reef', [task('coral'), task('sand'), task('a', 1), task('b', 1), task('c', 1)])
        await vi.advanceTimersByTimeAsync(1)
        expect(made).toEqual(['coral'])
        await vi.advanceTimersByTimeAsync(1)
        expect(made).toEqual(['coral', 'sand'])
        await vi.advanceTimersByTimeAsync(1)
        expect(made).toEqual(['coral', 'sand', 'a', 'b', 'c'])
        expect(prebuildsLeft()).toBe(false)
    })

    it('comes first for the photograph somebody stops at, and the others wait while they stand there', async () => {
        load('reef', [task('coral'), task('sand')])
        load('lair', [task('rocks'), task('lava')])
        museumTaken('photograph', true)
        preferPrebuilds('reef')
        await vi.advanceTimersByTimeAsync(3000)
        expect(made).toEqual(['coral', 'sand'])
        expect([prebuildsLeft('reef'), prebuildsLeft('lair')]).toEqual([false, true])
        museumTaken('photograph', false)
        await vi.advanceTimersByTimeAsync(1000)
        expect(made).toEqual(['coral', 'sand', 'rocks', 'lava'])
    })

    const inParts = (key, count, takes = 1) => piece(key, function* () {
        for (let index = 0; index < count; index += 1) {
            task(`${key}${index}`, takes)()
            yield
        }
        return { key }
    })
    it('goes on in parts while somebody walks, in no more than a frame has left over', async () => {
        const walk = window.setInterval(museumMoved, 20)
        museumMoved()
        left = 5
        const rocks = inParts('rocks', 6)
        load('lair', [long(task('paint')), rocks])
        await vi.advanceTimersByTimeAsync(1)
        // (Two milliseconds are kept back.)
        expect(made).toEqual(['rocks0', 'rocks1', 'rocks2'])
        await vi.advanceTimersByTimeAsync(3)
        expect(made.slice(3)).toEqual(['rocks3', 'rocks4', 'rocks5'])
        expect([rocks().key, prebuildsLeft('lair')]).toEqual(['rocks', true])
        await vi.advanceTimersByTimeAsync(200)
        expect(made).toHaveLength(6)
        left = 1
        load('reef', [inParts('coral', 2)])
        await vi.advanceTimersByTimeAsync(400)
        expect(made).toHaveLength(6)
        window.clearInterval(walk)
        await vi.advanceTimersByTimeAsync(400)
        // (Standing still: first what cannot be done on the way.)
        expect(made.slice(6)).toEqual(['paint', 'coral0', 'coral1'])
    })
    it('makes small ones on the way too', async () => {
        const walk = window.setInterval(museumMoved, 20)
        museumMoved()
        left = 4
        load('zen', [task('a', 1), task('b', 1), long(task('bell')), task('c', 1)])
        await vi.advanceTimersByTimeAsync(1)
        expect(made).toEqual(['a', 'b'])
        await vi.advanceTimersByTimeAsync(300)
        expect(made).toEqual(['a', 'b', 'c'])
        window.clearInterval(walk)
    })
    it('leaves what a piece can be used without for when nothing moves, or for whoever waits for the room', async () => {
        const walk = window.setInterval(museumMoved, 20)
        museumMoved()
        load('reef', [() => { whenStill(task('sand')); whenStill(task('brass')) }])
        load('zen', [() => whenStill(task('moss'))])
        await vi.advanceTimersByTimeAsync(300)
        expect([made, prebuildsLeft('reef')]).toEqual([[], false])
        expect(finishAside('reef')).toBe(true)
        expect([made, finishAside('reef'), made, finishAside('reef')]).toEqual([['sand', 'brass'], false, ['sand', 'brass'], false])
        window.clearInterval(walk)
        await vi.advanceTimersByTimeAsync(400)
        expect(made).toEqual(['sand', 'brass', 'moss'])
    })
    it('is finished there and then for whoever needs it half made, and not begun again', async () => {
        const walk = window.setInterval(museumMoved, 20)
        museumMoved()
        left = 4
        const cave = inParts('cave', 5)
        load('lair', [cave])
        await vi.advanceTimersByTimeAsync(1)
        expect(made).toEqual(['cave0', 'cave1'])
        expect(cave()).toBe(cave())
        expect(made).toEqual([0, 1, 2, 3, 4].map(index => `cave${index}`))
        await vi.advanceTimersByTimeAsync(300)
        expect([made.length, prebuildsLeft()]).toEqual([5, false])
        expect(prebuilt('cave', () => { throw new Error('twice') })).toBe(cave())
        window.clearInterval(walk)
    })

    it('waits for somebody who walks, but not for ever; and a piece that fails holds up nobody', async () => {
        museumMoved()
        const walk = window.setInterval(museumMoved, 20)
        load('zen', [long(() => { throw new Error('no') }), long(task('moss'))])
        await vi.advanceTimersByTimeAsync(4000)
        expect(made).toEqual([])
        await vi.advanceTimersByTimeAsync(9000)
        expect(made).toEqual(['moss'])
        window.clearInterval(walk)
    })
})
