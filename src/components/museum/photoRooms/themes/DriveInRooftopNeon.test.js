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

    it('keeps every word clear of the frame round it, however long', () => {
        const inside = (sign, border) => {
            const { tubes } = neonGeometry({ tube: 0.03, ...sign, border: null, ...(sign.lines && { lines: sign.lines }) })
            tubes.computeBoundingBox()
            const framed = neonGeometry({ tube: 0.03, ...sign, border: { ...border, colour: '#00ff00' } }).tubes
            framed.computeBoundingBox()
            return { tubes: tubes.boundingBox, framed: framed.boundingBox }
        }
        for (const [text, height, width, tall] of [['TICKETS', 0.28, 1.56, 0.4], ['STARLIGHT', 0.5, 3.36, 0.84], ['LIVE', 0.5, 2.36, 0.76], ['NOODLES', 0.37, 2.5, 0.78]]) {
            const { framed } = inside({ lines: [{ text, height, colour: '#ff0000' }] }, { width, height: tall })
            // Nothing reaches past the frame itself.
            expect(framed.max.x, text).toBeLessThan(width / 2 + 0.04)
            expect(framed.min.x, text).toBeGreaterThan(-width / 2 - 0.04)
        }
        const { tubes } = inside({ scripts: [{ text: 'Snacks', y: -0.45, height: 0.86, colour: '#ff0000' }] }, { width: 4.1, height: 1.22 })
        expect(tubes.max.y).toBeLessThan(0.61 - 0.05)
        expect(tubes.min.y).toBeGreaterThan(-0.61 + 0.05)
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
