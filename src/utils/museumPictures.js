import { imageHeaderSize } from './imageHeaderSize'
import { museumDecodeSize } from './museumDecodeSize'

// Fetches a picture and unpacks it at the size it is shown, ready to be sent to the
// graphics side. Runs in a worker where there is one (museumPictureWorker): Safari
// unpacks on the thread that asks, and the walk stood still for every frame come near.

// The shape of a cover's frame.
export const MUSEUM_COVER_ASPECT = 2.66 / 1.76

export function museumCoverCropRect(sourceWidth, sourceHeight, aspect = MUSEUM_COVER_ASPECT) {
    const width = Math.max(1, Number(sourceWidth) || 1)
    const height = Math.max(1, Number(sourceHeight) || 1)
    if (width / height > aspect) return { x: (width - height * aspect) / 2, y: 0, width: height * aspect, height }
    return { x: 0, y: (height - width / aspect) / 2, width, height: width / aspect }
}

// WebGL ignores Texture.flipY for bitmaps, so they are turned over as they are unpacked.
const TURNED = { imageOrientation: 'flipY', premultiplyAlpha: 'none' }

// `fit`: the whole picture, at most `targetWidth` on its long side (prints); else
// cropped to a cover's frame and that wide. Without a `targetWidth`, as it is.
export async function decodeMuseumPicture(blob, { targetWidth = 0, fit = false } = {}) {
    if (!(targetWidth > 0)) return createImageBitmap(blob, TURNED)
    const cropOf = (width, height) => (fit ? { x: 0, y: 0, width, height } : museumCoverCropRect(width, height))
    const sizeOf = crop => museumDecodeSize(crop.width, crop.height, targetWidth, { fit, aspect: MUSEUM_COVER_ASPECT })
    // (The high-quality filter cost a print over 100 ms on a slow computer.)
    const resizeQuality = fit ? 'medium' : 'high'
    // With the size known from the file's header, all of it in one call.
    const known = imageHeaderSize(await blob.slice(0, 65536).arrayBuffer())
    if (known) {
        const crop = cropOf(known.width, known.height)
        const size = sizeOf(crop)
        return size.resized ? createImageBitmap(blob, Math.round(crop.x), Math.round(crop.y), Math.round(crop.width), Math.round(crop.height),
            { ...TURNED, resizeWidth: size.width, resizeHeight: size.height, resizeQuality }) : createImageBitmap(blob, TURNED)
    }
    const whole = await createImageBitmap(blob, TURNED)
    const crop = cropOf(whole.width, whole.height)
    const size = sizeOf(crop)
    if (!size.resized) return whole
    try {
        return await createImageBitmap(whole, crop.x, crop.y, crop.width, crop.height, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality })
    } finally {
        whole.close?.()
    }
}

export async function fetchMuseumPicture(url, { highPriority = false, signal, ...size } = {}) {
    const response = await fetch(url, { cache: 'force-cache', credentials: 'omit', priority: highPriority ? 'high' : 'low', signal })
    if (!response.ok) throw new Error(`Museum cover request failed (${response.status})`)
    return decodeMuseumPicture(await response.blob(), size)
}

// Originals run to tens of megabytes. They are for a picture that has no smaller copy
// yet, on a machine that can take one: not for a phone, and not because a line was too
// slow for the small one. `failure`: what the last try came to.
const frugal = () => Boolean(window.matchMedia?.('(pointer: coarse)').matches || navigator.connection?.saveData || (navigator.deviceMemory ?? 8) <= 4)
export const museumOriginalWorthwhile = failure => !/timed out/.test(failure?.message ?? '') && !frugal()
