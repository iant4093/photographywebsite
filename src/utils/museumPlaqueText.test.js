import { describe, expect, it } from 'vitest'
import { settleMuseumName } from './museumPlaqueText'

// Half as wide as the size it is set in, letter for letter.
const pen = () => ({ font: '', measureText(text) { return { width: text.length * Number(/(\d+)px/.exec(this.font)[1]) / 2 } } })
const sizes = { most: 30, least: 24, stacked: 20 }

describe('names on plaques and signs', () => {
    it('sets a short name at full size and a longer one a little smaller', () => {
        expect(settleMuseumName(pen(), 'Hikes', 300, sizes)).toEqual({ lines: ['Hikes'], size: 30 })
        const longer = settleMuseumName(pen(), 'Prague and Vienna 2026', 300, sizes)
        expect(longer.lines).toHaveLength(1)
        expect(longer.size).toBeLessThan(30)
        expect(longer.size).toBeGreaterThanOrEqual(24)
    })

    it('breaks a long name between words instead of cutting it short', () => {
        for (const name of ['Architecture and Interiors 1', 'Concerts and Live Performance', 'A Winter Weekend Along the Oregon Coast']) {
            const { lines, size } = settleMuseumName(pen(), name, 300, sizes)
            expect(lines).toHaveLength(2)
            expect(lines.join(' ')).toBe(name)
            expect(Math.max(...lines.map(line => line.length)) * size / 2).toBeLessThanOrEqual(300)
        }
    })
})
