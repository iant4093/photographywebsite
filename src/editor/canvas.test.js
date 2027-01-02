import { describe, expect, it, vi } from 'vitest'
import { canvasToBlob, clampedPixels, coverScale, cropForAspect, dimensionsForGeometry, drawGeometry, outputDimensions } from './canvas'
import { freshGeometry } from './adjustments'

describe('editor geometry', () => {
    it('calculates normalized aspect crops', () => {
        const square = cropForAspect(6000, 4000, '1:1')
        expect(square.x).toBeCloseTo(1 / 6)
        expect(square.width).toBeCloseTo(2 / 3)
        expect(square.y).toBe(0)
        expect(square.height).toBe(1)
        expect(cropForAspect(4000, 6000, '16:9').width).toBe(1)
        expect(cropForAspect(4000, 6000, '16:9').height).toBeCloseTo(0.375)
    })

    it('swaps output dimensions after a quarter turn', () => {
        const geometry = { ...freshGeometry(), crop: { x: 0, y: 0, width: 0.5, height: 1 }, quarterTurns: 1 }
        expect(dimensionsForGeometry(6000, 4000, geometry)).toEqual({ width: 4000, height: 3000 })
    })

    it('preserves ratio for long-edge and width exports', () => {
        const geometry = freshGeometry()
        expect(outputDimensions(6000, 4000, geometry)).toEqual({ width: 6000, height: 4000 })
        expect(outputDimensions(6000, 4000, geometry, { mode: 'longEdge', value: 3000 })).toEqual({ width: 3000, height: 2000 })
        expect(outputDimensions(6000, 4000, geometry, { mode: 'width', value: 1200 })).toEqual({ width: 1200, height: 800 })
        expect(outputDimensions(6000, 4000, geometry, { mode: 'height', value: 1000 })).toEqual({ width: 1500, height: 1000 })
    })

    it('handles free, original, invalid, and portrait aspect requests', () => {
        const unchanged = { x: 0, y: 0, width: 1, height: 1 }
        expect(cropForAspect(100, 50, 'free')).toEqual(unchanged)
        expect(cropForAspect(100, 50, 'original')).toEqual(unchanged)
        expect(cropForAspect(100, 50, 'bad')).toEqual(unchanged)
        const portrait = cropForAspect(100, 200, '1:1')
        expect(portrait).toEqual({ x: 0, y: 0.25, width: 1, height: 0.5 })
    })

    it('draws transformed geometry into a bounded canvas', () => {
        const context = Object.fromEntries(['save', 'fillRect', 'translate', 'scale', 'rotate', 'transform', 'drawImage', 'restore'].map((name) => [name, vi.fn()]))
        const target = { width: 0, height: 0, getContext: vi.fn(() => context) }
        const source = { width: 800, height: 600 }
        const geometry = {
            ...freshGeometry(),
            crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.5 },
            quarterTurns: -1,
            rotation: 2,
            flipX: true,
            flipY: true,
            horizontal: 4,
            vertical: -3,
        }
        expect(drawGeometry(source, target, geometry, 150, 200)).toBe(target)
        expect(target).toMatchObject({ width: 150, height: 200 })
        expect(context.scale).toHaveBeenCalledWith(-1, -1)
        expect(context.drawImage).toHaveBeenCalledOnce()
    })

    it('enlarges a straightened or tilted photo just enough to fill the frame', () => {
        const radians = degrees => degrees * Math.PI / 180
        for (const turns of [0, 1, 2, -1]) {
            const [drawWidth, drawHeight] = turns % 2 ? [4000, 6000] : [6000, 4000]
            expect(coverScale(6000, 4000, drawWidth, drawHeight, radians(turns * 90), 0, 0)).toBe(1)
        }
        expect(coverScale(6000, 4000, 6000, 4000, radians(5), 0, 0)).toBeCloseTo(1.127, 3)
        for (const [degrees, skewX, skewY] of [[1, 0, 0], [-12, 0.1, 0], [30, 0, -0.2], [45, 0.15, 0.1], [0, 0.3, 0.3]]) {
            const angle = radians(degrees)
            const scale = coverScale(300, 200, 300, 200, angle, skewX, skewY)
            for (const [cornerX, cornerY] of [[150, 100], [-150, 100], [150, -100], [-150, -100]]) {
                // Undo the rotation, then the tilt, to find the corner on the photo.
                const x = cornerX * Math.cos(angle) + cornerY * Math.sin(angle)
                const y = cornerY * Math.cos(angle) - cornerX * Math.sin(angle)
                const determinant = 1 - skewX * skewY
                expect(Math.abs((x - skewX * y) / determinant)).toBeLessThanOrEqual(150 * scale + 1e-6)
                expect(Math.abs((y - skewY * x) / determinant)).toBeLessThanOrEqual(100 * scale + 1e-6)
            }
        }
    })

    it('hands a canvas the photo’s own pixels instead of a copy', () => {
        const clamped = new Uint8ClampedArray([1, 2, 3, 4])
        expect(clampedPixels(clamped)).toBe(clamped)
        const plain = new Uint8Array([0, 1, 2, 3, 4, 5]).subarray(1, 5)
        expect(clampedPixels(plain).buffer).toBe(plain.buffer)
        expect([...clampedPixels(plain)]).toEqual([1, 2, 3, 4])
        expect(clampedPixels(clamped.buffer).buffer).toBe(clamped.buffer)
        expect([...clampedPixels([300, 5])]).toEqual([255, 5])
    })

    it('resolves or rejects canvas encoding', async () => {
        const blob = new Blob(['image'], { type: 'image/webp' })
        await expect(canvasToBlob({ toBlob: (callback) => callback(blob) }, 'image/webp', 0.9)).resolves.toBe(blob)
        await expect(canvasToBlob({ toBlob: (callback) => callback(null) }, 'image/webp', 0.9)).rejects.toThrow('could not encode')
    })
})
