import { describe, expect, it } from 'vitest'
import { museumDaylight, museumSeason } from './museumDaylight'

const at = (month, day, hour, minute = 0) => new Date(2026, month, day, hour, minute)

describe('daylight', () => {
    it('runs from night through day to a sunset and back, with lamps carrying the night', () => {
        expect(museumDaylight(at(2, 21, 2)).phase).toBe('night')
        expect(museumDaylight(at(2, 21, 2)).lamps).toBe(1)
        const noon = museumDaylight(at(2, 21, 13))
        expect(noon.phase).toBe('day')
        expect(noon.strength).toBeGreaterThan(0.95)
        const evening = museumDaylight(at(2, 21, 18, 45))
        expect(evening.phase).toBe('dusk')
        // A sunset horizon is warm: more red than blue.
        expect(evening.horizon[0]).toBeGreaterThan(evening.horizon[2])
        for (let minute = 0; minute < 24 * 60; minute += 7) {
            const sky = museumDaylight(at(2, 21, 0, minute))
            for (const value of [sky.strength, sky.lamps, ...sky.top, ...sky.horizon, ...sky.sun]) {
                expect(value).toBeGreaterThanOrEqual(0)
                expect(value).toBeLessThanOrEqual(1)
            }
        }
    })

    it('gives summer longer evenings than winter', () => {
        expect(museumDaylight(at(5, 21, 19, 30)).strength).toBeGreaterThan(museumDaylight(at(11, 21, 19, 30)).strength)
        expect(museumDaylight(at(11, 21, 17)).strength).toBeLessThan(museumDaylight(at(5, 21, 17)).strength)
    })

    it('knows the season and the end of the year', () => {
        expect(museumSeason(at(0, 10, 12))).toMatchObject({ season: 'winter', snow: true, festive: false })
        expect(museumSeason(at(11, 24, 12))).toMatchObject({ season: 'winter', festive: true })
        expect(museumSeason(at(9, 20, 12))).toMatchObject({ season: 'autumn', leaves: true })
        expect(museumSeason(at(3, 20, 12))).toMatchObject({ season: 'spring', blossom: true })
        expect(museumSeason(at(6, 20, 12)).season).toBe('summer')
    })
})
