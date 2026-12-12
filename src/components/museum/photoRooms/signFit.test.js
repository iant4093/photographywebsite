import { describe, expect, it } from 'vitest'
import { fitPlate } from './signFit'

// Roughly Georgia's proportions: half an em a character.
const measure = text => text.length * 0.5

describe('fitPlate', () => {
    it('keeps a short name on the standard plate at full size', () => {
        const fit = fitPlate('Back to Misty', measure)
        expect(fit).toMatchObject({ lines: ['Back to Misty'], font: 0.108, width: 1.4, height: 0.26 })
    })

    it('grows the plate with a longer name, then wraps and shrinks, never running off it', () => {
        const names = ['Back to Boundary West 12-06', `Back to ${'Long album name '.repeat(4).trim()}`, `Back to ${'x'.repeat(60)}`,
            `Back to ${'Sixty characters of an album title that keeps going on '.slice(0, 60)}`]
        const fits = names.map(name => fitPlate(name, measure))
        const overflow = fits.filter(fit => fit.lines.some(line => measure(line) * fit.font > fit.width - 2 * 0.1 + 1e-9)
            || fit.lines.length * fit.font * 1.22 > fit.height + 1e-9 || fit.width > 2.3 + 1e-9)
        expect(overflow).toEqual([])
        expect(fits[0].width).toBeGreaterThan(1.4)
        expect(fits[0].lines).toHaveLength(1)
        // Words wrap onto a second line; one unbroken word shrinks instead.
        expect(fits[3].lines).toHaveLength(2)
        expect(fits[3].height).toBeGreaterThan(0.26)
        expect(fits[2].lines).toHaveLength(2)
        expect(fits.every(fit => fit.lines.join(' ').replace(/\s+/g, ' ') === names[fits.indexOf(fit)])).toBe(true)
    })
})
