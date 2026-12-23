import { describe, expect, it } from 'vitest'
import { GRAVITY, JET_SECONDS, JETS, lavaGeysers } from './LairGeysers'

describe('the lava’s jets', () => {
    it('stay under the catwalk, out of the columns and the silo, and are over before the surge is', () => {
        for (const [side, z, start, high] of JETS) {
            expect(high).toBeLessThan(5.5)
            for (const column of [-7.5, -17.5]) expect(Math.abs(z - column)).toBeGreaterThan(1)
            if (side < 0) expect(z > -7.9 || z < -15).toBe(true)
            // The last drop leaves, rises and falls back within the surge's 14 seconds (LairLife).
            expect(start + JET_SECONDS + 2 * Math.sqrt(2 * high / GRAVITY)).toBeLessThan(14.5)
        }
    })
    it('throws every drop from one of them', () => {
        const points = lavaGeysers(10)
        expect(points.geometry.getAttribute('jet').count).toBe(JETS.length * 10)
        expect(points.visible).toBe(false)
    })
})
