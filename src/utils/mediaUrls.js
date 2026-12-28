// Public media base: a host, optionally followed by a fixed path on that host
// (the site serves its own public media under /media).
export const cdnDomain = String(import.meta.env.VITE_CLOUDFRONT_DOMAIN || '').replace(/\/+$/, '')
export const cdnBase = cdnDomain && `https://${cdnDomain}`

const DISPLAY_URL_FIELDS = [
    'url',
    'thumbnailUrl',
    'hlsUrl',
    'coverImageUrl',
    'coverThumbnailUrl',
]

export const PREVIEW_VERSION = 3
export const PREVIEW_WIDTHS = [640, 960, 1440, 1920]
export const HERO_COVER_KEY = 'site/hero/home'
export const HERO_MANIFEST_KEY = 'site/hero/manifest.json'
export const HERO_CURRENT_PREFIX = 'site/hero/current'
export const HERO_CURRENT_WIDTHS = Object.freeze([640, 960, 1280, 1920, 2560])
export const HERO_PUBLISHED_EVENT = 'gallery-hero-published'

function safePreviewUrl(value) {
    if (typeof value !== 'string' || value.length > 4096 || /[\s,]/.test(value)) return ''
    try {
        const parsed = new URL(value)
        return parsed.protocol === 'https:' ? value : ''
    } catch {
        return ''
    }
}

export function mediaPreviewCandidates(media) {
    if (!media || typeof media !== 'object' || !Array.isArray(media.previewSrcSet)) return []
    if (media.previewSrcSet.length !== PREVIEW_WIDTHS.length) return []

    const candidates = media.previewSrcSet
        .map((candidate) => ({
            width: Number(candidate?.width),
            url: safePreviewUrl(candidate?.url),
        }))
        .sort((left, right) => left.width - right.width)

    const complete = candidates.every((candidate, index) => (
        candidate.width === PREVIEW_WIDTHS[index] && candidate.url
    ))
    return complete ? candidates : []
}

export function mediaPreviewSrcSet(media) {
    const candidates = mediaPreviewCandidates(media)
    return candidates.length === PREVIEW_WIDTHS.length
        ? candidates.map(({ width, url }) => `${url} ${width}w`).join(', ')
        : ''
}

export function uploadOriginalFilename(value) {
    if (typeof value !== 'string') return ''
    const filename = Array.from(value.replace(/\\/g, '/').split('/').pop())
        .filter((character) => {
            const code = character.codePointAt(0)
            return code > 31 && (code < 127 || code > 159)
        }).join('').trim().slice(0, 255)
    return filename === '.' || filename === '..' ? '' : filename
}

export function mediaBeforeCandidates(media) {
    const before = media?.before
    if (before?.status !== 'ready' || !Array.isArray(before.srcSet) || before.srcSet.length > 4) return []
    const candidates = before.srcSet.map((candidate) => ({
        width: Number(candidate?.width),
        url: safePreviewUrl(candidate?.url),
    })).sort((left, right) => left.width - right.width)
    return candidates.every(({ width, url }, index) => (
        Number.isSafeInteger(width) && width > 0 && width <= 1920 && url
        && (index === 0 || width > candidates[index - 1].width)
    )) ? candidates : []
}

export function mediaBeforeSrcSet(media) {
    return mediaBeforeCandidates(media).map(({ width, url }) => `${url} ${width}w`).join(', ')
}

export function mediaBeforeDisplayUrl(media) {
    return media?.before?.status === 'ready' ? safePreviewUrl(media.before.url) : ''
}

function parseAwsDate(value) {
    const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value || '')
    if (!match) return null
    const [, year, month, day, hour, minute, second] = match
    const timestamp = Date.UTC(
        Number(year),
        Number(month) - 1,
        Number(day),
        Number(hour),
        Number(minute),
        Number(second),
    )
    return Number.isFinite(timestamp) ? timestamp : null
}

export function signedUrlExpiresAt(value) {
    if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return null
    try {
        const url = new URL(value)
        const issuedAt = parseAwsDate(url.searchParams.get('X-Amz-Date') || url.searchParams.get('x-amz-date'))
        const expiresIn = Number(url.searchParams.get('X-Amz-Expires') || url.searchParams.get('x-amz-expires'))
        if (!issuedAt || !Number.isFinite(expiresIn) || expiresIn <= 0) return null
        return issuedAt + (expiresIn * 1000)
    } catch {
        return null
    }
}

export function mediaExpiresAt(media) {
    if (typeof media === 'string') return signedUrlExpiresAt(media)
    if (!media || typeof media !== 'object') return null

    const explicitValue = media.mediaExpiresAt || media.expiresAt
    const numericExpiry = Number(explicitValue)
    let explicitExpiry = null
    if (Number.isFinite(numericExpiry) && numericExpiry > 0) {
        explicitExpiry = numericExpiry < 1_000_000_000_000 ? numericExpiry * 1000 : numericExpiry
    }
    const datedExpiry = typeof explicitValue === 'string' ? Date.parse(explicitValue) : Number.NaN
    if (Number.isFinite(datedExpiry) && datedExpiry > 0) explicitExpiry = datedExpiry

    const candidateUrls = mediaPreviewCandidates(media).map(({ url }) => url)
    const expiries = [...DISPLAY_URL_FIELDS.map((field) => media[field]), ...candidateUrls]
        .map(signedUrlExpiresAt)
        .filter(Number.isFinite)
    if (explicitExpiry) expiries.push(explicitExpiry)
    if (media.before?.status === 'ready') {
        const beforeExpiry = mediaExpiresAt({
            url: mediaBeforeDisplayUrl(media),
            expiresAt: media.before.expiresAt,
        })
        if (beforeExpiry) expiries.push(beforeExpiry)
        expiries.push(...mediaBeforeCandidates(media).map(({ url }) => signedUrlExpiresAt(url)).filter(Number.isFinite))
    }
    return expiries.length > 0 ? Math.min(...expiries) : null
}

export function annotateMediaExpiry(media) {
    if (!media || typeof media !== 'object') return media
    const expiry = mediaExpiresAt(media)
    if (!expiry || media.mediaExpiresAt === expiry) return media
    return { ...media, mediaExpiresAt: expiry }
}

export function cdnUrl(key) {
    if (!key) return ''
    if (/^https?:\/\//i.test(key)) return key
    return cdnBase ? `${cdnBase}/${String(key).replace(/^\/+/, '')}` : ''
}

export function heroCoverUrl() {
    return cdnUrl(HERO_COVER_KEY)
}

export function currentHeroUrl(format = 'jpeg') {
    const extension = format === 'jpeg' ? 'jpg' : format
    if (!['avif', 'webp', 'jpg'].includes(extension)) return ''
    return cdnUrl(`${HERO_CURRENT_PREFIX}/hero.${extension}`)
}

export function currentHeroSrcSet(format = 'jpeg') {
    const extension = format === 'jpeg' ? 'jpg' : format
    if (!['avif', 'webp', 'jpg'].includes(extension)) return ''
    return HERO_CURRENT_WIDTHS
        .map((width) => `${cdnUrl(`${HERO_CURRENT_PREFIX}/hero-${width}.${extension}`)} ${width}w`)
        .join(', ')
}

export function heroManifestUrl(heroType = 'photo') {
    return heroType === 'video' ? cdnUrl('site/hero/video/manifest.json') : cdnUrl(HERO_MANIFEST_KEY)
}

export async function fetchHeroManifest({ signal, heroType = 'photo' } = {}) {
    const url = heroManifestUrl(heroType)
    if (!url) return null
    const [response, { normalizeHeroManifest }] = await Promise.all([
        fetch(url, {
            method: 'GET',
            mode: 'cors',
            credentials: 'omit',
            cache: 'no-cache',
            signal,
        }),
        import('./publicMediaMetadata'),
    ])
    if (!response.ok) return null
    try {
        return normalizeHeroManifest(await response.json(), heroType)
    } catch {
        return null
    }
}

export function heroManifestSrcSet(manifest, format) {
    const candidates = manifest?.variants?.[format]
    return Array.isArray(candidates)
        ? candidates.map(({ width, url }) => `${url} ${width}w`).join(', ')
        : ''
}

export function heroManifestImageUrl(manifest) {
    const candidates = manifest?.variants?.jpeg
    return (candidates?.find(({ width }) => width >= 1280) || candidates?.at(-1))?.url || ''
}

// Share the already-lazy public metadata module with hero validation.
export async function albumCoverPreviewSrcSet(album) {
    const { albumCoverPreviewSrcSet: derive } = await import('./publicMediaMetadata')
    return derive(album)
}

export function albumCoverUrl(album) {
    return album?.coverThumbnailUrl
        || cdnUrl(album?.coverThumbKey)
        || album?.coverImageUrl
        || ''
}

export function mediaThumbnailUrl(media) {
    if (typeof media === 'string') return media
    return media?.thumbnailUrl
        || cdnUrl(media?.thumbKey)
        || media?.url
        || cdnUrl(media?.key)
        || ''
}

export function mediaDisplayUrl(media) {
    if (typeof media === 'string') return media
    return media?.url
        || cdnUrl(media?.rawKey)
        || cdnUrl(media?.key)
        || ''
}

export function mediaHlsUrl(media) {
    if (!media?.hlsUrl) return ''
    return cdnUrl(media.hlsUrl)
}

export function mediaId(media) {
    if (typeof media === 'string') return media
    return media?.id || media?.rawKey || media?.key || ''
}

export function mediaFileName(media, fallback = 'download') {
    const identifier = mediaId(media)
    try {
        const parsed = new URL(identifier)
        return parsed.pathname.split('/').filter(Boolean).pop() || fallback
    } catch {
        return String(identifier).split('/').filter(Boolean).pop() || fallback
    }
}

// Deployment bridge: remove the 404 branch after every environment exposes the
// dedicated download-url routes. Other failures must never reuse a stale URL.
export async function resolveMediaDownloadUrl(request, media) {
    try {
        const response = await request()
        const url = response?.downloadUrl || response?.url
        if (!url) throw new Error('No download URL was returned')
        return url
    } catch (error) {
        if (error?.status !== 404) throw error
        const legacyUrl = media && typeof media === 'object' && media.downloadUrl
            ? media.downloadUrl
            : mediaDisplayUrl(media)
        if (!legacyUrl) throw error
        return legacyUrl
    }
}

// A same-origin CloudFront signed download URL carries no Content-Disposition,
// so the browser takes the name from `download`. For a single album object the
// server-chosen path ends in the object's own file name (what the presigned S3
// fallback names it), which beats the caller's opaque media ID. Archives keep
// the caller's album-title name.
function signedObjectFileName(url) {
    try {
        const { origin, pathname, search } = new URL(url, location.href)
        return origin === location.origin && pathname.startsWith('/private-media/albums/') && search.includes('Signature=')
            ? uploadOriginalFilename(decodeURIComponent(pathname.split('/').pop()))
            : ''
    } catch {
        return ''
    }
}

export function safeDownloadUrl(url) {
    if (typeof url !== 'string') return ''
    const trimmed = url.trim()
    if (!trimmed) return ''
    try {
        const base = typeof location !== 'undefined' ? location.href : undefined
        const parsed = new URL(trimmed, base)
        if (parsed.protocol === 'blob:') return parsed.href
        if (parsed.protocol === 'https:') {
            if (/^https:\/\//i.test(trimmed)) return parsed.href
            if (typeof location !== 'undefined' && parsed.origin === location.origin) return parsed.href
            return ''
        }
        if (parsed.protocol === 'http:' && typeof location !== 'undefined' && parsed.origin === location.origin) {
            return parsed.href
        }
        return ''
    } catch {
        return ''
    }
}

export function startBrowserDownload(url, fileName) {
    const safeUrl = safeDownloadUrl(url)
    if (!safeUrl) return false
    const anchor = document.createElement('a')
    anchor.href = safeUrl
    anchor.download = signedObjectFileName(safeUrl) || fileName
    anchor.rel = 'noopener'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    return true
}
