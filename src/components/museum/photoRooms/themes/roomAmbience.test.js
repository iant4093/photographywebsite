import { describe, expect, it } from 'vitest'
import { happeningMarks, occurrenceRandom, swell } from './roomAmbience'

describe('room ambience helpers', () => {
    it('fires each mark once as an occurrence passes it', () => {
        const tracker = {}
        const fired = []
        const marks = [{ at: 0 }, { at: 2 }, { at: 5 }]
        for (let elapsed = 0; elapsed <= 6; elapsed += 0.1) happeningMarks({ start: 100, elapsed }, tracker, marks, mark => fired.push(mark.at))
        expect(fired).toEqual([0, 2, 5])
    })

    it('skips marks long past when arriving mid-way, and starts over for the next occurrence', () => {
        const tracker = {}
        const fired = []
        const marks = [{ at: 1 }, { at: 4 }]
        happeningMarks({ start: 100, elapsed: 3.8 }, tracker, marks, mark => fired.push(mark.at))
        happeningMarks({ start: 100, elapsed: 4.2 }, tracker, marks, mark => fired.push(mark.at))
        expect(fired).toEqual([4])
        happeningMarks(null, tracker, marks, () => fired.push('none'))
        happeningMarks({ start: 400, elapsed: 1.1 }, tracker, marks, mark => fired.push(mark.at))
        expect(fired).toEqual([4, 1])
    })

    it('gives stable, varied details per occurrence', () => {
        const one = { start: 1796660000, roll: 0.3 }
        const values = [1, 2, 3, 4].map(salt => occurrenceRandom(one, salt))
        expect(values.map(salt => salt)).toEqual([1, 2, 3, 4].map(salt => occurrenceRandom({ ...one }, salt)))
        for (const value of values) expect(value).toBeGreaterThanOrEqual(0)
        for (const value of values) expect(value).toBeLessThan(1)
        expect(new Set(values).size).toBe(4)
    })

    it('swells from nothing to full and back', () => {
        expect(swell(0)).toBe(0)
        expect(swell(0.5)).toBe(1)
        expect(swell(1)).toBe(0)
        expect(swell(0.05)).toBeGreaterThan(0)
    })
})
