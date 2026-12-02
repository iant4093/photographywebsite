import sharp from 'sharp'

import { SUPPORTED_SOURCE_TYPES, mediaIdForKey, normalizeAlbumId } from './contract.mjs'

// Screen-sized JPEG derivatives for the public Photo API. They are generated
// only for public photo albums and replace full-resolution originals there.
export const WALLPAPER_VERSION = 1
export const WALLPAPER_WIDTHS = Object.freeze([2560, 3840, 5120])
export const WALLPAPER_JPEG_OPTIONS = Object.freeze({ quality: 92, mozjpeg: true, progressive: true })
export const WALLPAPER_RESIZE_KERNEL = 'lanczos3'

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

export function wallpaperPipeline(sourceBytes, width, limitInputPixels) {
    return sharp(sourceBytes, { failOn: 'warning', limitInputPixels })
        .rotate()
        .toColourspace('srgb')
        .resize({ width, withoutEnlargement: true, kernel: WALLPAPER_RESIZE_KERNEL })
        // Embeds only an sRGB ICC profile. sharp strips EXIF (including the
        // camera serial), XMP, IPTC and GPS unless metadata is kept explicitly.
        .withIccProfile('srgb')
        .jpeg(WALLPAPER_JPEG_OPTIONS)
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
    for (const width of wallpaperWidthsFor(orientedWidth(metadata))) {
        checkTime()
        const bytes = await wallpaperPipeline(sourceBytes, width, limitInputPixels).toBuffer()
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
