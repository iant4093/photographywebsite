import { describe, expect, it } from 'vitest'
import { museumHappeningAt, museumHappeningsAt, museumHappeningRandom, nextMuseumHappening } from './museumHappenings'

const pigeon = { id: 'pigeon', every: 300, seconds: 20 }
const comet = { id: 'comet', every: 3600, seconds: 8, chance: 0.5 }

describe('happenings', () => {
    it('happen once per slot, for their length, the same for every visitor', () => {
        const base = 1_800_000_000
        let starts = new Set()
        let live = 0
        for (let t = base; t < base + 300 * 40; t += 1) {
            const occurrence = museumHappeningAt('gallery', pigeon, t)
            if (!occurrence) continue
            live += 1
            starts.add(occurrence.start)
            expect(occurrence.progress).toBeGreaterThanOrEqual(0)
            expect(occurrence.progress).toBeLessThanOrEqual(1)
            expect(Math.floor(occurrence.start / 300)).toBe(Math.floor(occurrence.end / 300))
            expect(museumHappeningAt('gallery', pigeon, t)).toEqual(occurrence)
        }
        expect(starts.size).toBe(40)
        expect(live).toBeGreaterThanOrEqual(40 * 20)
        // Not on a fixed beat, and different rooms differ.
        const gaps = [...starts].sort((a, b) => a - b).map((start, index, list) => start - (list[index - 1] ?? start - 300))
        expect(new Set(gaps.map(Math.round)).size).toBeGreaterThan(10)
        const reef = [...Array(300 * 40).keys()].map(t => museumHappeningAt('reef', pigeon, base + t)?.start).filter(Boolean)
        expect(new Set(reef)).not.toEqual(starts)
    })

    it('skips some slots by chance, finds the next one, and gives stable details', () => {
        const base = 1_800_000_000
        const slots = new Set()
        for (let t = base; t < base + 3600 * 60; t += 2) {
            const occurrence = museumHappeningAt('sky', comet, t)
            if (occurrence) slots.add(Math.floor(occurrence.start / 3600))
        }
        expect(slots.size).toBeGreaterThan(15)
        expect(slots.size).toBeLessThan(45)
        const next = nextMuseumHappening('sky', comet, base)
        expect(museumHappeningAt('sky', comet, next + 1)?.start).toBe(next)
        const occurrence = museumHappeningAt('sky', comet, next + 1)
        expect(museumHappeningRandom(occurrence, 'side')).toBe(museumHappeningRandom({ ...occurrence }, 'side'))
        expect(museumHappeningsAt('sky', [pigeon, comet], next + 1).map(item => item.id)).toContain('comet')
    })
})
