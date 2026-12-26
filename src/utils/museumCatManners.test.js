import { describe, expect, it } from 'vitest'
import { CAT_MANNERS, catChased, catGuest, catVisitSpot, catWatches } from './museumCatManners'

const person = (seed, x, z, more = {}) => ({ seed, x, z, yaw: 0, speed: 0, emote: null, ...more })

describe('the cat\'s manners', () => {
    it('goes up to the same person on every page, whatever order they are in and to the centimetre or so', () => {
        const people = [person(11, 1, 0), person(902, 0, 2), person(4711, -1.2, 1)]
        const chosen = new Set()
        let visits = 0
        for (let slot = 0; slot < 200; slot += 1) {
            const guest = catGuest(people, 0, 0, slot)
            const elsewhere = catGuest([...people].reverse().map(one => ({ ...one, x: one.x + 0.02 })), 0.01, 0, slot)
            expect(elsewhere?.seed).toBe(guest?.seed)
            if (!guest) continue
            visits += 1
            chosen.add(guest.seed)
        }
        expect(chosen.size).toBe(3)
        expect(visits / 200).toBeGreaterThan(CAT_MANNERS.stops - 0.12)
        expect(visits).toBeLessThan(200)
    })

    it('leaves those who walk by, or stand far off, alone', () => {
        for (let slot = 0; slot < 40; slot += 1) {
            expect(catGuest([person(1, 1, 0, { speed: 1.2 }), person(2, 0, CAT_MANNERS.sees + 1)], 0, 0, slot)).toBe(null)
        }
    })

    it('runs from whoever runs at it, not from a runner going the other way or a walker', () => {
        // At (0, 1.5), running towards -z: at the cat.
        const runner = person(1, 0, 1.5, { speed: 5 })
        expect(catChased([runner], 0, 0)).toBe(runner)
        expect(catChased([{ ...runner, yaw: Math.PI }], 0, 0)).toBe(null)
        expect(catChased([{ ...runner, speed: 1.4 }], 0, 0)).toBe(null)
        expect(catChased([{ ...runner, z: 4 }], 0, 0)).toBe(null)
    })

    it('looks up at the noisy one rather than the nearest, unless it has somebody on its mind', () => {
        const [near, dancer] = [person(1, 1, 0), person(2, 4, 0, { emote: 'griddy' })]
        expect(catWatches([near, dancer], 0, 0)).toBe(dancer)
        expect(catWatches([near, { ...dancer, x: 9 }], 0, 0)).toBe(near)
        expect(catWatches([near, dancer], 0, 0, near)).toBe(near)
        expect(catWatches([], 0, 0)).toBe(null)
    })

    it('keeps its distance first, then comes round their legs without a jump, and settles close by', () => {
        const at = seconds => catVisitSpot(3, -2, 1, seconds)
        const away = spot => Math.hypot(spot.x - 3, spot.z + 2)
        expect(away(at(1))).toBeCloseTo(CAT_MANNERS.polite)
        expect(away(at(CAT_MANNERS.looks + 3))).toBeCloseTo(CAT_MANNERS.round)
        expect(away(at(CAT_MANNERS.seconds - 1))).toBeCloseTo(CAT_MANNERS.close)
        for (let t = CAT_MANNERS.looks + 0.1; t < CAT_MANNERS.seconds; t += 0.05) {
            const [a, b] = [at(t), at(t + 0.05)]
            expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.14)
        }
    })
})
