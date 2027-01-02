import { afterEach, describe, expect, it, vi } from 'vitest'
import { paintedTexture } from './kit'

describe('paintedTexture', () => {
    afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

    it('keeps the picture and not the canvas, and paints one back for whoever asks', async () => {
        const drawn = []
        const canvases = []
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function () {
            canvases.push(this)
            return { fillRect() {}, setTransform() {}, resetTransform() {}, drawImage: image => drawn.push(image) }
        })
        const bitmap = { width: 256, height: 256 }
        vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap))
        const draw = vi.fn()
        const texture = paintedTexture('kit-painted-test', 256, draw)
        const canvas = canvases[0]
        expect(texture.userData.canvas).toBe(canvas)
        await texture.userData.ready
        expect(texture.image).toBe(bitmap)
        expect(canvas.width * canvas.height).toBe(0)
        // The same size and the same pixels, without painting it anew.
        const again = texture.userData.canvas
        expect([again.width, again.height]).toEqual([256, 256])
        expect(drawn).toEqual([bitmap])
        expect(draw).toHaveBeenCalledOnce()
        expect(paintedTexture('kit-painted-test', 256, draw)).toBe(texture)
    })

    it('keeps the canvas where no picture can be made of it', async () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ fillRect() {} }))
        vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('no') }))
        const texture = paintedTexture('kit-painted-test-2', 128, () => {})
        await texture.userData.ready
        expect(texture.image).toBe(texture.userData.canvas)
        expect(texture.image.width).toBe(128)
    })
})
