import { describe, expect, it } from 'vitest'
import { MUSEUM_DESK_PHONE, museumPhoneRinging } from './museumDeskPhone'
import { museumHappeningAt } from './museumHappenings'

describe('the reception phone', () => {
    it('rings a few double rings inside its happening, and is quiet in between', () => {
        const { rings, burst, gap, happening } = MUSEUM_DESK_PHONE
        for (const at of rings) {
            expect(museumPhoneRinging(at + burst / 2)).toBe(1)
            expect(museumPhoneRinging(at + burst + gap / 2)).toBe(0)
            expect(museumPhoneRinging(at + burst + gap + burst / 2)).toBe(1)
            expect(at + 2 * burst + gap).toBeLessThan(happening.seconds)
        }
        expect(museumPhoneRinging(rings[0] - 0.1)).toBe(0)
        expect(museumPhoneRinging(rings.at(-1) + 2 * burst + gap + 0.1)).toBe(0)
    })

    it('comes round every few minutes', () => {
        const base = 1_800_000_000
        const starts = new Set()
        for (let t = base; t < base + 6 * 3600; t += 2) {
            const occurrence = museumHappeningAt('gallery', MUSEUM_DESK_PHONE.happening, t)
            if (occurrence) starts.add(occurrence.start)
        }
        const perHour = starts.size / 6
        expect(perHour).toBeGreaterThan(4)
        expect(perHour).toBeLessThan(9)
    })
})
