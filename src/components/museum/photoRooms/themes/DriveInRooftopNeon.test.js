import { describe, expect, it } from 'vitest'
import { NEON_GLSL, neonGeometry, neonLevelAt, neonWidth } from './DriveInRooftopNeon'

describe('neon lettering', () => {
    it('has a tube for every letter the two rooms\' signs use', () => {
        for (const text of ['TICKETS', 'STARLIGHT', 'DRIVE-IN', 'ENTRANCE', 'NOODLES', 'LIVE', 'HOTEL', 'BAR 24H', 'RAMEN', 'ARCADE']) {
            const { tubes, halos } = neonGeometry({ lines: [{ text, height: 1, colour: '#ff0000' }] })
            tubes.computeBoundingBox()
            const { min, max } = tubes.boundingBox
            expect(tubes.getAttribute('position').array.every(Number.isFinite)).toBe(true)
            // One pool of light a letter, and the word centred at its own width.
            expect(halos.getAttribute('position').count / 4).toBe([...text].filter(letter => letter !== ' ').length)
            expect(max.x - min.x).toBeGreaterThan(neonWidth(text) * 0.85)
            expect(max.x - min.x).toBeLessThan(neonWidth(text) + 0.15)
            expect(Math.abs(max.x + min.x)).toBeLessThan(0.2)
        }
    })

    it('burns steadily for the most part, and a failing letter drops out far more often', () => {
        const lit = fault => Array.from({ length: 6000 }, (_, index) => neonLevelAt(index * 0.05, 0.37, fault)).filter(level => level === 1).length / 6000
        expect(lit(0.035)).toBeGreaterThan(0.95)
        expect(lit(0.8)).toBeLessThan(lit(0.035))
        expect(lit(0.8)).toBeGreaterThan(0.5)
        expect(NEON_GLSL).toContain('float neonLevel(')
    })
})
