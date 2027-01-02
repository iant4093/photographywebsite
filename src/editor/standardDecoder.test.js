import { afterEach, expect, it, vi } from 'vitest'
import { makePreviewSource } from './standardDecoder'

afterEach(() => vi.unstubAllGlobals())

it('draws a smaller preview from the photo’s own pixels and frees the full-size canvas', () => {
    const drawn = []
    const canvases = []
    vi.stubGlobal('ImageData', class {
        constructor(data, width, height) { Object.assign(this, { data, width, height }) }
    })
    vi.spyOn(document, 'createElement').mockImplementation(() => {
        const canvas = {
            getContext: () => ({
                putImageData: image => drawn.push(image),
                drawImage: vi.fn(),
                getImageData: (x, y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
            }),
        }
        canvases.push(canvas)
        return canvas
    })
    const pixels = new Uint8ClampedArray(40 * 20 * 4).fill(7)
    const preview = makePreviewSource({ pixels, width: 40, height: 20, metadata: { raw: false } }, 10)
    expect(preview).toMatchObject({ width: 10, height: 5, metadata: { raw: false } })
    expect(preview.pixels).toHaveLength(10 * 5 * 4)
    expect(drawn[0].data).toBe(pixels)
    expect(pixels.every(value => value === 7)).toBe(true)
    expect(canvases[0]).toMatchObject({ width: 0, height: 0 })
    expect(canvases[1]).toMatchObject({ width: 10, height: 5 })
})
