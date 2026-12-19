import exifr from 'exifr'
import sharp from 'sharp'

import { SUPPORTED_SOURCE_TYPES, mediaIdForKey, normalizeAlbumId } from './contract.mjs'

// Screen-sized JPEG derivatives for the public Photo API. They are generated
// only for public photo albums and replace full-resolution originals there.
export const WALLPAPER_VERSION = 1
export const WALLPAPER_WIDTHS = Object.freeze([2560, 3840, 5120])
export const WALLPAPER_JPEG_OPTIONS = Object.freeze({ quality: 92, mozjpeg: true, progressive: true })
export const WALLPAPER_RESIZE_KERNEL = 'lanczos3'
// Revision 1 copies the camera settings (make, model, lens, exposure,
// aperture, ISO and focal length) so wallpaper apps can caption a photo.
export const WALLPAPER_EXIF_VERSION = 1
const CAMERA_TEXT = /^[\x20-\x7e]{1,64}$/
const CAMERA_TAGS = Object.freeze(['Make', 'Model', 'LensModel', 'ExposureTime', 'FNumber', 'ISO', 'FocalLength'])

const SHA256_PATTERN = /^[0-9a-f]{64}$/

// Keys always live under the canonical album prefix, even for albums with an
// approved legacy prefix, exactly like v3 previews.
export function wallpaperKeysFor(albumId, rawKey) {
    const normalizedAlbumId = normalizeAlbumId(albumId)
    const mediaId = mediaIdForKey(rawKey)
    return Object.fromEntries(WALLPAPER_WIDTHS.map((width) => [
        String(width),
        `albums/${normalizedAlbumId}/wallpaper/v${WALLPAPER_VERSION}/${mediaId}-w${width}.jpg`,
    ]))
}

// Storage is spent only where the Photo API can serve the result.
export function wantsWallpapers(resolved) {
    return resolved?.visibility === 'public'
}

// Resize by width and never upscale.
export function wallpaperWidthsFor(orientedWidth) {
    const width = Number(orientedWidth)
    if (!Number.isSafeInteger(width) || width < 1) return []
    return WALLPAPER_WIDTHS.filter((candidate) => candidate <= width)
}

// sharp reports stored (pre-EXIF-rotation) dimensions; wallpapers are cut from
// the auto-oriented image.
export function orientedWidth(metadata) {
    if (Number.isSafeInteger(metadata?.autoOrient?.width)) return metadata.autoOrient.width
    return Number(metadata?.orientation) >= 5 ? metadata?.height : metadata?.width
}

// Every wallpaper object a row tracks, whether committed or registered before
// its write. Lifecycle code (retag/delete) relies on this set; the worker only
// overwrites or deletes keys inside the deterministic candidate set.
export function trackedWallpaperWidths(metadata, candidates) {
    const widths = new Set()
    for (const field of ['wallpaperKeys', 'wallpaperPendingKeys']) {
        const value = metadata?.[field]
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue
        for (const [width, key] of Object.entries(value)) {
            if (candidates[width] && candidates[width] === key) widths.add(width)
        }
    }
    return widths
}

export function committedWallpaperKeys(metadata, candidates) {
    const value = metadata?.wallpaperKeys
    if (!value || typeof value !== 'object' || Array.isArray(value)) return []
    return Object.entries(value)
        .filter(([width, key]) => candidates[width] && candidates[width] === key)
        .map(([, key]) => key)
}

// A complete state matches the current v3 source digest. An empty key map is a
// valid finished state for sources narrower than the smallest wallpaper.
export function isCompleteWallpaperState(metadata, candidates) {
    if (!metadata || Number(metadata.wallpaperVersion) !== WALLPAPER_VERSION) return false
    if (Number(metadata.wallpaperExifVersion) !== WALLPAPER_EXIF_VERSION) return false
    if (typeof metadata.sourceSha256 !== 'string' || !SHA256_PATTERN.test(metadata.sourceSha256)) return false
    if (metadata.wallpaperSourceSha256 !== metadata.sourceSha256) return false
    const keys = metadata.wallpaperKeys
    const dimensions = metadata.wallpaperDimensions
    if (!keys || typeof keys !== 'object' || Array.isArray(keys)) return false
    if (!dimensions || typeof dimensions !== 'object' || Array.isArray(dimensions)) return false
    const widths = Object.keys(keys)
    if (widths.length !== Object.keys(dimensions).length) return false
    return widths.every((width) => {
        const size = dimensions[width]
        return candidates[width] === keys[width]
            && Number(size?.width) === Number(width)
            && Number.isSafeInteger(Number(size?.height))
            && Number(size.height) > 0
    })
}

export function wallpaperState(outputs, candidates) {
    const widths = Object.keys(outputs)
    return {
        keys: Object.fromEntries(widths.map((width) => [width, candidates[width]])),
        dimensions: Object.fromEntries(widths.map((width) => [
            width,
            { width: outputs[width].width, height: outputs[width].height },
        ])),
    }
}

function cameraText(value) {
    if (typeof value !== 'string') return undefined
    const text = value.replace(/\0+$/, '').trim()
    return CAMERA_TEXT.test(text) ? text : undefined
}

const MAX_EXIF_RATIONAL_TERM = 0xffffffff

// EXIF rationals are written as reduced "numerator/denominator" strings. exifr
// hands back the source fraction as a float (1/320 becomes 0.003125), so find
// the simplest fraction that equals it rather than rounding to a fixed
// denominator: a fixed 1/10000 grid turned 1/320 into 31/10000, which wallpaper
// apps show as 1/323. Continued fractions recover the original exactly.
function rational(value) {
    const number = Number(Array.isArray(value) ? value[0] : value)
    if (!Number.isFinite(number) || number <= 0 || number > 100_000) return undefined
    let [previousNumerator, numerator] = [0, 1]
    let [previousDenominator, denominator] = [1, 0]
    let remainder = number
    for (let step = 0; step < 64; step += 1) {
        const whole = Math.floor(remainder)
        const nextNumerator = whole * numerator + previousNumerator
        const nextDenominator = whole * denominator + previousDenominator
        if (nextNumerator > MAX_EXIF_RATIONAL_TERM || nextDenominator > MAX_EXIF_RATIONAL_TERM) break
        ;[previousNumerator, numerator] = [numerator, nextNumerator]
        ;[previousDenominator, denominator] = [denominator, nextDenominator]
        const fraction = remainder - whole
        if (Math.abs(numerator / denominator - number) <= number * 1e-9 || fraction < 1e-12) break
        remainder = 1 / fraction
    }
    if (numerator < 1 || denominator < 1) return undefined
    return `${numerator}/${denominator}`
}

// Only camera settings are copied: never serial numbers, owner or copyright
// fields, GPS, software, capture time, XMP or maker notes.
export async function cameraExif(sourceBytes) {
    let tags
    try {
        tags = await exifr.parse(sourceBytes, {
            pick: [...CAMERA_TAGS],
            translateValues: false,
            reviveValues: false,
            mergeOutput: true,
            silentErrors: true,
        })
    } catch {
        return null
    }
    if (!tags || typeof tags !== 'object') return null
    const iso = Number(Array.isArray(tags.ISO) ? tags.ISO[0] : tags.ISO)
    const ifd0 = { Make: cameraText(tags.Make), Model: cameraText(tags.Model) }
    const settings = {
        LensModel: cameraText(tags.LensModel),
        ExposureTime: rational(tags.ExposureTime),
        FNumber: rational(tags.FNumber),
        ISOSpeedRatings: Number.isSafeInteger(iso) && iso > 0 && iso <= 1_000_000 ? String(iso) : undefined,
        FocalLength: rational(tags.FocalLength),
    }
    const present = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined))
    const exif = { IFD0: present(ifd0), IFD2: present(settings) }
    if (!Object.keys(exif.IFD0).length) delete exif.IFD0
    if (!Object.keys(exif.IFD2).length) delete exif.IFD2
    return Object.keys(exif).length ? exif : null
}

export function wallpaperPipeline(sourceBytes, width, limitInputPixels, exif = null) {
    const pipeline = sharp(sourceBytes, { failOn: 'warning', limitInputPixels })
        .rotate()
        .toColourspace('srgb')
        .resize({ width, withoutEnlargement: true, kernel: WALLPAPER_RESIZE_KERNEL })
        // Embeds an sRGB ICC profile and, when present, only the camera-settings
        // subset from cameraExif. Everything else in the source is dropped.
        .withIccProfile('srgb')
    return (exif ? pipeline.withExif(exif) : pipeline).jpeg(WALLPAPER_JPEG_OPTIONS)
}

// Returns {[width]: {bytes, width, height}} for every tier the source can fill.
// A tier that exceeds the output budget is omitted rather than failing the job.
export async function generateWallpaperOutputs(sourceBytes, {
    limitInputPixels,
    maxOutputBytes,
    checkTime = () => {},
    onSkippedTier = () => {},
} = {}) {
    const metadata = await sharp(sourceBytes, { failOn: 'warning', limitInputPixels }).metadata()
    if (!SUPPORTED_SOURCE_TYPES.has(`image/${metadata.format}`)) throw new Error('Unsupported source image type')
    const outputs = {}
    const exif = await cameraExif(sourceBytes)
    for (const width of wallpaperWidthsFor(orientedWidth(metadata))) {
        checkTime()
        const bytes = await wallpaperPipeline(sourceBytes, width, limitInputPixels, exif).toBuffer()
        if (bytes.length < 1 || bytes.length > maxOutputBytes) {
            onSkippedTier(width)
            continue
        }
        const output = await sharp(bytes, { failOn: 'error' }).metadata()
        if (output.format !== 'jpeg' || output.width !== width || !output.height) {
            throw new Error('Generated wallpaper failed validation')
        }
        outputs[String(width)] = { bytes, width, height: output.height }
    }
    return outputs
}
