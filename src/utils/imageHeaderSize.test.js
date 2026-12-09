import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { imageHeaderSize } from './imageHeaderSize'

const hero = name => readFileSync(resolve(import.meta.dirname, '../../public/images/heroes', name))

it('reads the pixel size of the gallery’s JPEG, WebP and AVIF covers from their first bytes', () => {
    for (const extension of ['jpg', 'webp', 'avif']) {
        for (const width of [640, 1280]) {
            const bytes = hero(`photo-${width}.${extension}`)
            const size = imageHeaderSize(bytes.subarray(0, 65536))
            expect(size, `${width}.${extension}`).toMatchObject({ width })
            expect(size.height).toBeGreaterThan(width / 2)
        }
    }
})

it('reads PNG and lossless WebP headers', () => {
    const png = new Uint8Array(32)
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
    new DataView(png.buffer).setUint32(16, 300)
    new DataView(png.buffer).setUint32(20, 200)
    expect(imageHeaderSize(png)).toEqual({ width: 300, height: 200 })
    const lossless = new Uint8Array(32)
    lossless.set([...'RIFF'].map(c => c.charCodeAt(0)))
    lossless.set([...'WEBPVP8L'].map(c => c.charCodeAt(0)), 8)
    lossless[20] = 0x2f
    new DataView(lossless.buffer).setUint32(21, (99) | (49 << 14), true)
    expect(imageHeaderSize(lossless)).toEqual({ width: 100, height: 50 })
})

it('gives up on rotated JPEGs, truncated files and other formats', () => {
    // SOI, APP1 Exif with Orientation 6 (rotate 90), then SOF0 100x50.
    const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0]
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2, ...exif,
        0xff, 0xc0, 0, 17, 8, 0, 50, 0, 100, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(imageHeaderSize(jpeg)).toBeNull()
    const upright = jpeg.slice()
    upright[4 + 2 + 25] = 1
    expect(imageHeaderSize(upright)).toEqual({ width: 100, height: 50 })
    expect(imageHeaderSize(hero('photo-1280.jpg').subarray(0, 8))).toBeNull()
    expect(imageHeaderSize(new TextEncoder().encode('GIF89a......'))).toBeNull()
})
