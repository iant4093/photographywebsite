import { describe, expect, it } from 'vitest'
import { neonGeometry, neonWidth, scriptWidth } from './DriveInRooftopNeon'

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

    it('writes the script signs as flowing tubes no wider than their words', () => {
        for (const text of ['Snacks', 'Starlight']) {
            const { tubes, halos } = neonGeometry({ scripts: [{ text, height: 1, colour: '#ff0000' }] })
            tubes.computeBoundingBox()
            const { min, max } = tubes.boundingBox
            expect(tubes.getAttribute('position').array.every(Number.isFinite)).toBe(true)
            expect(halos.getAttribute('position').count / 4).toBe(text.length)
            expect(max.x - min.x).toBeLessThan(scriptWidth(text) + 0.4)
            expect(Math.abs(max.x + min.x)).toBeLessThan(0.3)
            // Capitals and tall letters stand a unit high; only the g goes far below the line.
            expect(max.y).toBeLessThan(1.15)
            expect(min.y).toBeGreaterThan(-0.5)
        }
    })
})
