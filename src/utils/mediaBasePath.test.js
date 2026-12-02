import { afterEach, describe, expect, it, vi } from 'vitest'

// The site serves its public media under /media on its own origin, so the
// configured media base can be a host followed by a fixed path.
const albumId = '123e4567-e89b-42d3-a456-426614174000'

async function withMediaBase(value) {
    vi.resetModules()
    vi.stubEnv('VITE_CLOUDFRONT_DOMAIN', value)
    return {
        media: await import('./mediaUrls'),
        prints: await import('./printOrders'),
        metadata: await import('./publicMediaMetadata'),
    }
}

describe('a public media base with a path', () => {
    afterEach(() => {
        vi.unstubAllEnvs()
        vi.resetModules()
    })

    it('builds media URLs under the path and keeps only that namespace printable', async () => {
        const { media, prints } = await withMediaBase('site.test/media/')
        expect(media.cdnBase).toBe('https://site.test/media')
        expect(media.cdnUrl('/albums/a/original/one.jpg')).toBe('https://site.test/media/albums/a/original/one.jpg')
        const printable = (downloadUrl) => prints.pictoremOrderUrl({ downloadUrl })
        expect(printable('https://site.test/media/albums/a/original/one.jpg')).toContain(encodeURIComponent('https://site.test/media/albums/a/original/one.jpg'))
        expect(printable('https://site.test/albums/a/original/one.jpg')).toBe('')
        expect(printable('https://site.test/media-other/albums/a/one.jpg')).toBe('')
        expect(printable('https://elsewhere.test/media/albums/a/one.jpg')).toBe('')
    })

    it('derives album-cover previews from keys under the media path', async () => {
        const { media, metadata } = await withMediaBase('site.test/media')
        const cover = media.cdnUrl(`albums/${albumId}/original/cover.jpg`)
        const srcSet = await metadata.albumCoverPreviewSrcSet({ albumId, coverImageUrl: cover })
        expect(srcSet).toMatch(new RegExp(`^https://site\\.test/media/public-previews/${albumId}/v3/[a-f0-9]{24}-w640\\.webp 640w`))
        await expect(metadata.albumCoverPreviewSrcSet({ albumId, coverImageUrl: `https://site.test/albums/${albumId}/original/cover.jpg` })).resolves.toBe('')
    })
})
