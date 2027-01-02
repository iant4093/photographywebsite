import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    sharePage,
    shareUrlForAlbumPhoto,
    shareUrlForAlbumVideo,
    shareUrlForPathPhoto,
    shareUrlForPathVideo,
} from './share'

describe('native page sharing', () => {
    afterEach(() => {
        Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
        delete document.execCommand
    })

    it('uses the native share sheet with a page URL', async () => {
        const share = vi.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'share', { configurable: true, value: share })
        await expect(sharePage({ title: 'Album', url: 'https://example.test/album/1' })).resolves.toBe('shared')
        expect(share).toHaveBeenCalledWith({ title: 'Album', url: 'https://example.test/album/1' })
    })

    it('copies the link when native sharing is unavailable and treats cancellation quietly', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
        await expect(sharePage({ url: 'https://example.test/album/1' })).resolves.toBe('copied')
        expect(writeText).toHaveBeenCalledWith('https://example.test/album/1')

        Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: vi.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError')),
        })
        await expect(sharePage({ url: 'https://example.test/album/1' })).resolves.toBe('cancelled')
    })

    it('falls back to copying after a native share failure', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: vi.fn().mockRejectedValue(new Error('unsupported payload')),
        })
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })

        await expect(sharePage({ text: 'View this', url: 'https://example.test/photo' })).resolves.toBe('copied')
        expect(writeText).toHaveBeenCalledWith('https://example.test/photo')
    })

    it('uses the legacy copy path and rejects an unavailable page URL', async () => {
        const execute = vi.fn().mockReturnValue(true)
        Object.defineProperty(document, 'execCommand', { configurable: true, value: execute })
        await expect(sharePage({ url: 'https://example.test/legacy' })).resolves.toBe('copied')
        expect(execute).toHaveBeenCalledWith('copy')

        await expect(sharePage({ url: '' })).rejects.toThrow('shareable link')
    })

    it('shares the current page without an in-page lightbox hash', async () => {
        window.history.replaceState({}, '', '/album/abc?view=public#photo-2')
        const share = vi.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'share', { configurable: true, value: share })
        await expect(sharePage()).resolves.toBe('shared')
        expect(share.mock.calls[0][0].url).toContain('/album/abc?view=public')
        expect(share.mock.calls[0][0].url).not.toContain('#photo-2')
    })

    it('builds canonical exact-media URLs for public and protected album routes', () => {
        expect(shareUrlForAlbumPhoto('album id', 'photo/id')).toBe('http://localhost:3000/album/album%20id?photo=photo%2Fid')
        expect(shareUrlForPathPhoto('/sharedalbum/code-1', 'p2')).toBe('http://localhost:3000/sharedalbum/code-1?photo=p2')
        expect(shareUrlForAlbumVideo('album id', 'video/id')).toBe('http://localhost:3000/video/album%20id?video=video%2Fid')
        expect(shareUrlForPathVideo('/sharedalbum/code-1', 'v2')).toBe('http://localhost:3000/sharedalbum/code-1?video=v2')
    })
})
