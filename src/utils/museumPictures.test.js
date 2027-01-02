import { afterEach, describe, expect, it, vi } from 'vitest'
import { MUSEUM_COVER_ASPECT, decodeMuseumPicture, fetchMuseumPicture, museumCoverCropRect, museumOriginalWorthwhile } from './museumPictures'

// The start of a PNG: as much as says how large it is.
function png(width, height) {
    const bytes = new Uint8Array(64)
    bytes.set([0x89, 0x50, 0x4e, 0x47])
    new DataView(bytes.buffer).setUint32(16, width)
    new DataView(bytes.buffer).setUint32(20, height)
    return bytes
}
const blobOf = bytes => ({ slice: () => ({ arrayBuffer: async () => bytes.buffer }) })
const bitmaps = (width = 4000, height = 3000) => vi.fn(async (source, ...rest) => {
    const options = rest.at(-1)
    return { width: options?.resizeWidth ?? width, height: options?.resizeHeight ?? height, close: vi.fn() }
})
afterEach(() => vi.unstubAllGlobals())

describe('unpacking a picture', () => {
    it('crops a cover to its frame and keeps a print whole, in one call', async () => {
        const make = bitmaps()
        vi.stubGlobal('createImageBitmap', make)
        const cover = await decodeMuseumPicture(blobOf(png(4000, 3000)), { targetWidth: 960 })
        expect(cover.width / cover.height).toBeCloseTo(MUSEUM_COVER_ASPECT, 2)
        const print = await decodeMuseumPicture(blobOf(png(3000, 4000)), { targetWidth: 960, fit: true })
        expect([print.width, print.height]).toEqual([720, 960])
        expect(make).toHaveBeenCalledTimes(2)
        expect(make.mock.calls.every(call => call.at(-1).imageOrientation === 'flipY')).toBe(true)
    })

    it('leaves a print alone that is no larger than it is shown', async () => {
        const make = bitmaps(800, 600)
        vi.stubGlobal('createImageBitmap', make)
        await decodeMuseumPicture(blobOf(png(800, 600)), { targetWidth: 960, fit: true })
        expect(make.mock.calls[0]).toHaveLength(2)
    })

    it('does it in two steps where the size is not in the header, and lets go of the first', async () => {
        const made = []
        vi.stubGlobal('createImageBitmap', vi.fn(async (source, ...rest) => {
            const options = rest.at(-1)
            made.push({ width: options?.resizeWidth ?? 4000, height: options?.resizeHeight ?? 3000, close: vi.fn() })
            return made.at(-1)
        }))
        const print = await decodeMuseumPicture(blobOf(new Uint8Array(64)), { targetWidth: 1000, fit: true })
        expect([print.width, print.height]).toEqual([1000, 750])
        expect(made[0].close).toHaveBeenCalled()
        expect(made[1].close).not.toHaveBeenCalled()
    })

    it('says so when there is no such picture', async () => {
        vi.stubGlobal('fetch', async () => ({ ok: false, status: 404 }))
        await expect(fetchMuseumPicture('https://x/y.webp')).rejects.toThrow('request failed (404)')
    })

    it('takes the middle of what does not fit the frame', () => {
        expect(museumCoverCropRect(1000, 4000)).toMatchObject({ x: 0, width: 1000 })
        const wide = museumCoverCropRect(4000, 1000)
        expect(wide.x * 2 + wide.width).toBeCloseTo(4000)
        expect(museumCoverCropRect(0, 0)).toMatchObject({ x: 0 })
    })
})

describe('whether to fetch an original', () => {
    const device = ({ coarse = false, deviceMemory = 8, saveData = false }) => {
        vi.stubGlobal('matchMedia', () => ({ matches: coarse }))
        vi.stubGlobal('navigator', { deviceMemory, connection: { saveData } })
    }
    it('does where there is no smaller copy', () => {
        device({})
        expect(museumOriginalWorthwhile(null)).toBe(true)
        expect(museumOriginalWorthwhile(new Error('Museum cover request failed (404)'))).toBe(true)
    })
    it('does not because the line was too slow for the small one', () => {
        device({})
        expect(museumOriginalWorthwhile(new Error('Museum cover timed out while decoding'))).toBe(false)
    })
    it.each([{ coarse: true }, { deviceMemory: 4 }, { saveData: true }])('does not on a phone or a small machine: %o', kind => {
        device(kind)
        expect(museumOriginalWorthwhile(null)).toBe(false)
    })
})
