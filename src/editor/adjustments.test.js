import { describe, expect, it } from 'vitest'
import { ADJUSTMENT_BOUNDS, calculateHistogram, freshAdjustments, keepTonalRange, prewarmSpatialCache, processImagePixels, sanitizeAdjustments, sanitizeGeometry } from './adjustments'
import { BUILT_IN_PRESETS } from './presets'

describe('browser editor adjustments', () => {
    it('creates independent nested defaults', () => {
        const first = freshAdjustments()
        const second = freshAdjustments()
        first.hsl.red.hue = 45
        expect(second.hsl.red.hue).toBe(0)
    })

    it('sanitizes imported controls and crop bounds', () => {
        const controls = sanitizeAdjustments({ exposure: '2', hsl: { blue: { saturation: 500 } }, curve: [0, 20, 50, 80, 100] })
        expect(controls.exposure).toBe(2)
        expect(controls.hsl.blue.saturation).toBe(100)
        expect(controls.curve).toEqual([
            { x: 0, y: 0 }, { x: 25, y: 20 }, { x: 50, y: 50 }, { x: 75, y: 80 }, { x: 100, y: 100 },
        ])
        expect(sanitizeAdjustments({ curve: [{ x: 0, y: 5 }, { x: 34, y: 80 }, { x: 68, y: 20 }, { x: 100, y: 96 }] }).curve).toEqual([
            { x: 0, y: 5 }, { x: 34, y: 80 }, { x: 68, y: 20 }, { x: 100, y: 96 },
        ])
        const geometry = sanitizeGeometry({ crop: { x: 0.8, y: 0.8, width: 0.8, height: 0.8 } })
        expect(geometry.crop.width).toBeCloseTo(0.2)
        expect(geometry.crop.height).toBeCloseTo(0.2)
    })

    it('applies exposure and preserves alpha', () => {
        const pixels = new Uint8ClampedArray([40, 50, 60, 128, 200, 180, 160, 255])
        const output = processImagePixels(pixels, 2, 1, { ...freshAdjustments(), exposure: 1 })
        expect(output[0]).toBeGreaterThan(40)
        expect(output[4]).toBeGreaterThanOrEqual(200)
        expect(output[3]).toBe(128)
        expect(output[7]).toBe(255)
    })

    it('clamps highlights before color edits like the preview', () => {
        const pixel = new Uint8ClampedArray([250, 120, 60, 255])
        const colored = processImagePixels(pixel, 1, 1, { ...freshAdjustments(), exposure: 0.7, saturation: 10 })
        expect([...colored.slice(0, 3)]).toEqual([255, 195, 97])
        const grey = processImagePixels(pixel, 1, 1, { ...freshAdjustments(), exposure: 1, blackAndWhite: true })
        const expected = processImagePixels(new Uint8ClampedArray([255, 240, 120, 255]), 1, 1, { ...freshAdjustments(), blackAndWhite: true })
        expect([...grey]).toEqual([...expected])
    })

    it('keeps brighter tones at least as bright when highlights are pulled far down', () => {
        const greys = Array.from({ length: 128 }, (_, index) => 128 + index)
        const pixels = new Uint8ClampedArray(greys.flatMap((value) => [value, value, value, 255]))
        for (const [exposure, highlights, others, darkest = 90] of [
            [1.5, -100], [1, -100], [2, -60], [0, -100],
            [1, -100, { whites: -50 }], [1.5, -100, { whites: -100 }, 60], [1.5, -100, { shadows: -50 }],
            [1, -100, { blacks: 50 }], [3, -80, { whites: -60, shadows: -40, blacks: 30 }, 40],
        ]) {
            const output = processImagePixels(pixels, greys.length, 1, { ...freshAdjustments(), exposure, highlights, ...others })
            const values = greys.map((_, index) => output[index * 4])
            // Below white, pulling several sliders may bend the curve by a hair.
            expect(values.every((value, index) => value >= Math.max(...values.slice(0, index + 1)) - (others ? 3 : 0))).toBe(true)
            expect(values[0]).toBeGreaterThan(darkest)
        }
    })

    it('keeps black and white apart when the light sliders are pulled to opposite ends', () => {
        const greys = Array.from({ length: 256 }, (_, value) => value)
        const pixels = new Uint8ClampedArray(greys.flatMap((value) => [value, value, value, 255]))
        for (const light of [
            { highlights: -100, shadows: 100 },
            { highlights: -100, shadows: 100, whites: -50, blacks: 50 },
            { highlights: -100, shadows: 100, whites: -100, blacks: 100 },
        ]) {
            const output = processImagePixels(pixels, 256, 1, { ...freshAdjustments(), ...light })
            expect(output[255 * 4] - output[0]).toBeGreaterThan(40)
        }
        // Everything milder, and every film look, comes out as it is set.
        const mild = { ...freshAdjustments(), highlights: -80, shadows: 80 }
        for (const settings of [mild, ...Object.values(BUILT_IN_PRESETS)]) expect(keepTonalRange(settings)).toBe(settings)
    })

    it('copies untouched pixels exactly and reports bounded processing progress', () => {
        const pixels = new Uint8ClampedArray([12, 34, 56, 78, 210, 190, 170, 255])
        const progress = []
        const output = processImagePixels(pixels, 2, 1, freshAdjustments(), { onProgress: (value) => progress.push(value) })
        expect(output).toEqual(pixels)
        expect(output).not.toBe(pixels)
        expect(progress.at(-1)).toBe(1)
        expect(progress.every((value) => value >= 0 && value <= 1)).toBe(true)
    })

    it('creates deterministic grain and clipping indicators', () => {
        const pixels = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255])
        const first = processImagePixels(pixels, 2, 1, { ...freshAdjustments(), grain: 30 })
        const second = processImagePixels(pixels, 2, 1, { ...freshAdjustments(), grain: 30 })
        expect(first).toEqual(second)
        const clipped = processImagePixels(pixels, 2, 1, freshAdjustments(), { clipping: true })
        expect([...clipped.slice(0, 3)]).toEqual([255, 45, 35])
        expect([...clipped.slice(4, 7)]).toEqual([25, 100, 255])
    })

    it('processes every adjustment family together', () => {
        const settings = freshAdjustments()
        Object.assign(settings, {
            exposure: 0.4, contrast: 18, highlights: -22, shadows: 27, whites: 9, blacks: -11,
            gamma: 1.1, temperature: 14, tint: -8, vibrance: 21, saturation: 12,
            curve: [4, 28, 53, 79, 98], texture: 20, clarity: 16, dehaze: 9,
            sharpening: 24, sharpeningRadius: 2, sharpeningDetail: 48,
            noiseLuminance: 12, noiseColor: 8, vignette: -18, grain: 11,
        })
        for (const channel of Object.keys(settings.hsl)) {
            settings.hsl[channel] = { hue: 6, saturation: 9, luminance: 4 }
            settings.bwMixer[channel] = 5
        }
        for (const range of Object.keys(settings.grading)) settings.grading[range].saturation = 15
        const pixels = new Uint8ClampedArray([
            15, 30, 45, 255, 75, 95, 125, 255, 210, 180, 150, 255,
            25, 180, 70, 255, 170, 30, 110, 255, 65, 85, 225, 255,
            245, 215, 55, 255, 100, 100, 100, 255, 5, 5, 5, 255,
        ])
        const color = processImagePixels(pixels, 3, 3, settings)
        expect(color).toHaveLength(pixels.length)
        expect(color).not.toEqual(pixels)
        settings.blackAndWhite = true
        const monochrome = processImagePixels(pixels, 3, 3, settings)
        expect(monochrome[0]).toBe(monochrome[1])
        expect(monochrome[1]).toBe(monochrome[2])
    })

    it('builds four 64-bin histograms', () => {
        const histogram = calculateHistogram(new Uint8ClampedArray([0, 128, 255, 255, 255, 128, 0, 255]))
        expect(histogram.red).toHaveLength(64)
        expect(histogram.red.reduce((sum, value) => sum + value, 0)).toBe(2)
        expect(histogram.blue[63]).toBe(1)
    })

    it('reuses source blur maps across repeated preview renders', () => {
        const pixels = new Uint8ClampedArray(6 * 6 * 4).fill(128)
        const spatialCache = new Map()
        processImagePixels(pixels, 6, 6, { ...freshAdjustments(), clarity: 20 }, { spatialCache })
        const cachedBlur = spatialCache.get('6x6:r5')
        expect(cachedBlur).toBeInstanceOf(Uint8ClampedArray)
        processImagePixels(pixels, 6, 6, { ...freshAdjustments(), clarity: 40 }, { spatialCache })
        expect(spatialCache.size).toBe(1)
        expect(spatialCache.get('6x6:r5')).toBe(cachedBlur)
    })

    it('prewarms the common fine and broad source blurs', () => {
        const pixels = new Uint8ClampedArray(6 * 6 * 4).fill(128)
        const cache = prewarmSpatialCache(pixels, 6, 6)
        expect([...cache.keys()]).toEqual(['6x6:r1', '6x6:r5'])
        const fine = cache.get('6x6:r1')
        prewarmSpatialCache(pixels, 6, 6, [1], cache)
        expect(cache.get('6x6:r1')).toBe(fine)
    })

    it('keeps every built-in film preset untouched inside adjustment bounds', () => {
        for (const [name, preset] of Object.entries(BUILT_IN_PRESETS)) {
            expect(sanitizeAdjustments(preset), name).toEqual(preset)
            for (const [key, [min, max]] of Object.entries(ADJUSTMENT_BOUNDS)) {
                expect(preset[key], `${name}.${key}`).toBeGreaterThanOrEqual(min)
                expect(preset[key], `${name}.${key}`).toBeLessThanOrEqual(max)
            }
        }
    })

    it('clamps extreme and invalid adjustment or geometry inputs safely', () => {
        const clamped = sanitizeAdjustments({
            exposure: 999,
            contrast: -500,
            gamma: 0,
            sharpening: -20,
            sharpeningRadius: 100000,
            sharpeningDetail: 500,
            noiseLuminance: -10,
            noiseColor: 999,
            vignette: 250,
            grain: -5,
        })
        expect(clamped.exposure).toBe(5)
        expect(clamped.contrast).toBe(-100)
        expect(clamped.gamma).toBe(0.25)
        expect(clamped.sharpening).toBe(0)
        expect(clamped.sharpeningRadius).toBe(5)
        expect(clamped.sharpeningDetail).toBe(100)
        expect(clamped.noiseLuminance).toBe(0)
        expect(clamped.noiseColor).toBe(100)
        expect(clamped.vignette).toBe(100)
        expect(clamped.grain).toBe(0)

        const low = sanitizeAdjustments({ exposure: -99, gamma: 99, sharpeningRadius: -5 })
        expect(low.exposure).toBe(-5)
        expect(low.gamma).toBe(3)
        expect(low.sharpeningRadius).toBe(1)

        // Null/empty/non-finite inputs fall back to safe defaults instead of throwing or producing NaN.
        expect(sanitizeAdjustments(null)).toEqual(freshAdjustments())
        expect(sanitizeAdjustments({ gamma: null, sharpeningRadius: '', exposure: Infinity, contrast: NaN })).toEqual(freshAdjustments())
        expect(sanitizeGeometry(null)).toEqual(sanitizeGeometry({}))
        expect(sanitizeGeometry({ rotation: 180, vertical: -90, horizontal: 90 })).toMatchObject({
            rotation: 45,
            vertical: -30,
            horizontal: 30,
        })

        // Extreme pasted JSON processes cleanly without hanging or throwing.
        const pixels = new Uint8ClampedArray([50, 100, 150, 255, 200, 150, 100, 255])
        const output = processImagePixels(pixels, 2, 1, { sharpening: 100, sharpeningRadius: 100000, gamma: -10 })
        expect(output).toHaveLength(pixels.length)
    })

    it('caps spatialCache entries and evicts the oldest entries', () => {
        const spatialCache = new Map()
        for (let size = 2; size <= 10; size += 1) {
            const pixels = new Uint8ClampedArray(size * size * 4).fill(100)
            processImagePixels(pixels, size, size, { ...freshAdjustments(), sharpening: 10, sharpeningRadius: 2 }, { spatialCache })
        }
        expect(spatialCache.size).toBe(6)
        expect(spatialCache.has('2x2:r2')).toBe(false)
        expect(spatialCache.has('4x4:r2')).toBe(false)
        expect(spatialCache.has('5x5:r2')).toBe(true)
        expect(spatialCache.has('10x10:r2')).toBe(true)
    })
})
