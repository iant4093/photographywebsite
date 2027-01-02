import * as THREE from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { paintedTexture, reliefMaps, setKitRenderer } from './kit'

const device = vi.hoisted(() => ({ touch: false }))
vi.mock('../../../utils/museumLayers', async original => ({ ...await original(), museumTouch: () => device.touch }))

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

    it('is painted anew for a phone that comes back to the gallery, and kept elsewhere', () => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ fillRect() {} }))
        const paint = () => paintedTexture('kit-painted-test-3', 64, () => {})
        const first = paint()
        const leave = () => { setKitRenderer({ getRenderTarget: () => null, setRenderTarget() {} }); setKitRenderer(null) }
        leave()
        expect(paint()).toBe(first)
        device.touch = true
        leave()
        expect(paint()).not.toBe(first)
        device.touch = false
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

describe('reliefMaps', () => {
    it('are drawn afresh for a renderer that starts again', () => {
        const renderer = () => ({ getRenderTarget: () => null, setRenderTarget() {}, getClearColor: colour => colour, getClearAlpha: () => 1,
            setClearColor() {}, clear() {}, render: vi.fn(), compileAsync: async () => {} })
        const texture = new THREE.Texture({ width: 64, height: 64 })
        const first = renderer()
        setKitRenderer(first)
        const maps = reliefMaps(texture)
        setKitRenderer(first)
        expect(reliefMaps(texture)).toBe(maps)
        setKitRenderer(renderer())
        expect(reliefMaps(texture).normalMap).not.toBe(maps.normalMap)
    })
})
