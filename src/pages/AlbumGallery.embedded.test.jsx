import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
    fetchAlbumForViewing: vi.fn(),
    requestAlbumOriginalComparison: vi.fn(),
    requestAlbumMediaDownload: vi.fn(),
    requestAlbumZip: vi.fn(),
}))
const auth = vi.hoisted(() => ({ getIdToken: vi.fn() }))
const scroll = vi.hoisted(() => ({ restore: vi.fn() }))
const expiry = vi.hoisted(() => ({ hook: vi.fn(), refresh: vi.fn() }))
const share = vi.hoisted(() => ({ page: vi.fn() }))
const zip = vi.hoisted(() => ({ pollZipJob: vi.fn() }))
const download = vi.hoisted(() => ({ start: vi.fn() }))

vi.mock('../utils/api', () => api)
vi.mock('../context/auth', () => ({ useAuth: () => auth }))
vi.mock('../utils/scroll', () => ({ useScrollRestoration: scroll.restore }))
vi.mock('../utils/useMediaExpiryRefresh', () => ({
    useMediaExpiryRefresh: (...args) => { expiry.hook(...args); return expiry.refresh },
}))
vi.mock('../utils/share', async importOriginal => ({ ...(await importOriginal()), sharePage: share.page }))
vi.mock('../utils/mediaUrls', async importOriginal => ({ ...(await importOriginal()), startBrowserDownload: download.start }))
vi.mock('../utils/zipDownload', () => zip)
vi.mock('../utils/analytics', () => ({ trackAlbumView: vi.fn(), trackPhotoDownload: vi.fn(), trackZipRequest: vi.fn() }))

import { AlbumGalleryContent } from './AlbumGallery'
import { cdnDomain } from '../utils/mediaUrls'

const data = {
    album: { albumId: 'a1', title: 'Coastal Light', createdAt: '2026-01-01', visibility: 'public' },
    images: [
        {
            id: 'one', downloadUrl: `https://${cdnDomain || 'iantruongphotography.com/media'}/albums/a1/original/one.jpg`, url: 'https://media.test/one.jpg', thumbnailUrl: 'https://media.test/one-thumb.jpg',
            width: 2400, height: 1600, exif: { model: 'Canon EOS R7', lens: 'Sigma 18-50mm F2.8' },
            before: { status: 'ready', url: 'https://media.test/one-original.jpg', width: 2400, height: 1600 },
        },
        { id: 'two', url: 'https://media.test/two.jpg', thumbnailUrl: 'https://media.test/two-thumb.jpg', width: 1600, height: 2400 },
    ],
}

function deferred() {
    let resolve
    const promise = new Promise(done => { resolve = done })
    return { promise, resolve }
}

beforeEach(() => {
    vi.clearAllMocks()
    api.fetchAlbumForViewing.mockReset().mockResolvedValue(data)
    auth.getIdToken.mockReset().mockResolvedValue('current-token')
    expiry.hook.mockReset()
    expiry.refresh.mockReset().mockResolvedValue(true)
    share.page.mockReset().mockResolvedValue('copied')
    zip.pollZipJob.mockReset()
    window.history.replaceState({ gallery: true }, '', '/explore/immersive-gallery?photo=two&view=hall')
})

// The album page has a router around it; the embedded gallery has none.
const onPage = { wrapper: MemoryRouter }

describe('embedded album gallery', () => {
    it('partitions 80 photos without repeats and wraps lightboxes within 30 featured or 50 other photos', async () => {
        const images = Array.from({ length: 80 }, (_, index) => ({ id: `photo-${index}`, altText: `Unique photo ${index}`, url: `https://media.test/${index}.jpg`, isFavorite: index < 30 }))
        api.fetchAlbumForViewing.mockResolvedValue({ ...data, images })
        render(<AlbumGalleryContent albumId="a1" embedded />)
        const featured = within(await screen.findByRole('region', { name: 'Featured photos' }))
        const other = within(screen.getByRole('region', { name: 'All photos' }))
        expect(featured.getAllByRole('button')).toHaveLength(30)
        expect(other.getAllByRole('button')).toHaveLength(50)
        expect(new Set(screen.getAllByRole('button', { name: /Open item/ }).map(button => button.getAttribute('aria-label').split('Unique photo ')[1])).size).toBe(80)
        fireEvent.click(featured.getAllByRole('button')[0])
        expect(screen.getByText('1 / 30')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Previous photo' }))
        expect(screen.getByText('30 / 30')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Next photo' }))
        expect(screen.getByText('1 / 30')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Close photo viewer' }))
        fireEvent.click(other.getAllByRole('button')[0])
        expect(screen.getByText('1 / 50')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Previous photo' }))
        expect(screen.getByText('50 / 50')).toBeInTheDocument()
        api.requestAlbumMediaDownload.mockResolvedValue({ downloadUrl: 'https://media.test/download' })
        fireEvent.click(screen.getByTitle('Download Photo'))
        await waitFor(() => expect(api.requestAlbumMediaDownload).toHaveBeenCalledWith('a1', 'photo-79', 'current-token'))
    })

    it('hides dividers without favorites and retains the open photo through a refreshed manifest', async () => {
        render(<AlbumGalleryContent albumId="a1" embedded />)
        fireEvent.click(await screen.findByRole('button', { name: 'Open item 2 from Coastal Light' }))
        expect(screen.queryByRole('heading', { name: 'Featured photos' })).toBeNull()
        expect(screen.queryByRole('heading', { name: 'All photos' })).toBeNull()
        api.fetchAlbumForViewing.mockResolvedValueOnce({ ...data, images: [{ ...data.images[1], isFavorite: true }] })
        await act(async () => expiry.hook.mock.lastCall[1]())
        expect(screen.getByText('1 / 1')).toBeInTheDocument()
        expect(screen.getByText('All photos in this album are featured.')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Next photo' })).toBeNull()
    })

    it('opens a shared photo inside its own section', async () => {
        api.fetchAlbumForViewing.mockResolvedValue({ ...data, images: [{ ...data.images[0], isFavorite: true }, data.images[1]] })
        render(<AlbumGalleryContent albumId="a1" initialPhotoId="two" />, onPage)
        expect(await screen.findByText('1 / 1')).toBeInTheDocument()
        expect(screen.getByRole('dialog')).toBeInTheDocument()
    })

    it('requests a print source only when the private photo button is clicked', async () => {
        const popup = { document: document.implementation.createHTMLDocument(), close: vi.fn() }
        const open = vi.spyOn(window, 'open').mockReturnValue(popup)
        const follow = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
        const printSourceUrl = 'https://media.s3.us-west-2.amazonaws.com/albums/a1/original/one.jpg?X-Amz-Signature=example'
        try {
            api.fetchAlbumForViewing.mockResolvedValue({
                ...data,
                album: { ...data.album, visibility: 'private' },
                images: [{ ...data.images[0], freshDownloadRequired: true }, data.images[1]],
            })
            api.requestAlbumMediaDownload.mockResolvedValue({ printSourceUrl })
            render(<AlbumGalleryContent albumId="a1" />, onPage)
            fireEvent.click(await screen.findByRole('button', { name: 'Open item 1 from Coastal Light' }))
            const order = screen.getByRole('button', { name: 'Order a print of this photo' })
            expect(api.requestAlbumMediaDownload).not.toHaveBeenCalled()
            fireEvent.click(order)
            await waitFor(() => expect(follow).toHaveBeenCalledOnce())
            expect(api.requestAlbumMediaDownload).toHaveBeenCalledWith('a1', 'one', 'current-token', { forPrint: true })
            const link = popup.document.querySelector('a')
            expect(new URL(link.href).searchParams.get('import')).toBe(printSourceUrl)
            expect(link.getAttribute('rel')).toBe('noreferrer')
            expect(popup.opener).toBeNull()
        } finally {
            open.mockRestore()
            follow.mockRestore()
        }
    })

    it.each([false, true])('refreshes album statistics with the gallery photos (embedded: %s)', async embedded => {
        render(<AlbumGalleryContent albumId="a1" embedded={embedded} />, embedded ? undefined : onPage)
        const stats = within(await screen.findByLabelText('Album statistics'))
        expect(stats.getByText('2')).toBeInTheDocument()
        expect(stats.getByText('Sigma 18-50mm F2.8 (1)')).toBeInTheDocument()

        api.fetchAlbumForViewing.mockResolvedValueOnce({ ...data, images: [data.images[1]] })
        await act(async () => expiry.hook.mock.lastCall[1]())
        expect(stats.getByText('1')).toBeInTheDocument()
        expect(stats.queryByText(/Sigma/)).toBeNull()
        expect(stats.getAllByText('Not recorded')).toHaveLength(1)
        expect(stats.getByText('Sirui Nightwalker 75mm T1.2 (1)')).toBeInTheDocument()

        api.fetchAlbumForViewing.mockResolvedValueOnce({
            ...data,
            images: [...data.images, { id: 'three', exif: { model: 'Nikon Z6', lens: 'NIKKOR Z 50mm' } }],
        })
        await act(async () => expiry.hook.mock.lastCall[1]())
        expect(stats.getByText('3')).toBeInTheDocument()
        expect(stats.getByText('Sigma 18-50mm F2.8 (1)')).toBeInTheDocument()
        expect(stats.getByText('NIKKOR Z 50mm (1)')).toBeInTheDocument()
        expect(stats.getByText('Canon EOS R7 · Nikon Z6')).toBeInTheDocument()
    })

    it.each([
        [390, 1],
        [768, 2],
        [1280, 3],
    ])('prioritizes only the first row at a %ipx viewport', async (viewportWidth, firstRowCount) => {
        vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
            matches: viewportWidth >= Number(query.match(/\d+/)?.[0]),
        }))
        const callbacks = new Map()
        const observer = { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() }
        vi.spyOn(globalThis, 'IntersectionObserver').mockImplementation(function (callback, config) {
            callbacks.set(config.rootMargin, callback)
            return observer
        })
        api.fetchAlbumForViewing.mockResolvedValueOnce({
            ...data,
            images: Array.from({ length: 5 }, (_, index) => ({
                ...data.images[0], id: `photo-${index}`, thumbnailUrl: `https://media.test/thumb-${index}.jpg`,
            })),
        })
        render(<AlbumGalleryContent albumId="a1" embedded />)
        await screen.findByRole('heading', { name: 'Coastal Light' })
        // The heading can commit before ProgressiveImage's lazy-observer effects run.
        await waitFor(() => expect(observer.observe).toHaveBeenCalledTimes(10))

        for (let index = 0; index < 5; index++) {
            const image = screen.queryByRole('img', { name: `Item ${index + 1} from Coastal Light` })
            if (index < firstRowCount) {
                expect(image).toHaveAttribute('loading', 'eager')
                expect(image).toHaveAttribute('fetchpriority', 'high')
            } else {
                expect(image).toBeNull()
            }
        }

        // Later rows wait for observer admission, then load without a second lazy gate.
        const targets = [...new Set(observer.observe.mock.calls.map(([target]) => target))]
        const nextRow = targets[firstRowCount]
        act(() => {
            callbacks.get('800px')([{ target: nextRow, isIntersecting: true }])
            callbacks.get('0px')([{ target: nextRow, isIntersecting: true }])
        })
        const laterImage = await screen.findByRole('img', { name: `Item ${firstRowCount + 1} from Coastal Light` })
        expect(laterImage).toHaveAttribute('loading', 'eager')
        expect(laterImage).toHaveAttribute('fetchpriority', 'auto')
    })

    it('loads one original on demand without reloading the album', async () => {
        api.fetchAlbumForViewing.mockResolvedValueOnce({ ...data, images: [{ ...data.images[0], before: { status: 'unresolved' } }] })
        api.requestAlbumOriginalComparison.mockResolvedValueOnce({ before: data.images[0].before })
        render(<AlbumGalleryContent albumId="a1" />, onPage)
        const openPhoto = await screen.findByRole('button', { name: 'Open item 1 from Coastal Light' })
        expect(api.requestAlbumOriginalComparison).not.toHaveBeenCalled()
        fireEvent.click(openPhoto)
        fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
        await waitFor(() => expect(screen.getByAltText(/^Before editing — /)).toHaveAttribute('src', data.images[0].before.url))
        expect(api.requestAlbumOriginalComparison).toHaveBeenCalledWith('a1', 'one', 'current-token', { signal: expect.any(AbortSignal) })
        expect(api.fetchAlbumForViewing).toHaveBeenCalledOnce()
    })

    it('loads explicit album content and its full photo viewer without router state or scroll restoration', async () => {
        const pending = deferred()
        api.fetchAlbumForViewing.mockReturnValueOnce(pending.promise)
        const onSharedPhotoClose = vi.fn()
        const pageUrl = window.location.href
        render(<AlbumGalleryContent albumId="a1" embedded initialPhotoId="two" onSharedPhotoClose={onSharedPhotoClose} />)
        expect(screen.getByRole('status', { name: 'Loading album' })).toBeInTheDocument()
        await waitFor(() => expect(api.fetchAlbumForViewing).toHaveBeenCalledWith('a1', auth.getIdToken, expect.objectContaining({ signal: expect.any(AbortSignal) })))
        await act(async () => pending.resolve(data))
        expect(await screen.findByRole('heading', { name: 'Coastal Light' })).toBeInTheDocument()
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(screen.queryByRole('button', { name: 'Back to Albums' })).toBeNull()
        expect(scroll.restore).not.toHaveBeenCalled()
        expect(document.querySelector('.linen-gallery-page--embedded')).not.toHaveClass('pt-[88px]')

        const trigger = screen.getByRole('button', { name: 'Open item 1 from Coastal Light' })
        trigger.focus()
        fireEvent.click(trigger)
        expect(screen.getByRole('dialog', { name: 'Photo viewer for Coastal Light' })).toBeInTheDocument()
        expect(within(screen.getByRole('dialog')).getByText('Canon EOS R7')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Show original photo' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Download photo' })).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Order a print of this photo' })).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Next photo' }))
        expect(screen.getByText('2 / 2')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Close photo viewer' }))
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(trigger).toHaveFocus()
        expect(window.location.href).toBe(pageUrl)
        expect(window.history.state).toEqual({ gallery: true })
        expect(onSharedPhotoClose).not.toHaveBeenCalled()
    })

    it('shares the actual album rather than the museum URL', async () => {
        render(<AlbumGalleryContent albumId="a1" embedded />)
        fireEvent.click(await screen.findByRole('button', { name: 'Share Coastal Light' }))
        await waitFor(() => expect(share.page).toHaveBeenCalledWith(expect.objectContaining({
            title: 'Coastal Light — Ian Truong Photography',
            url: `${window.location.origin}/album/a1`,
        })))
        fireEvent.click(screen.getByRole('button', { name: 'Open item 1 from Coastal Light' }))
        fireEvent.click(screen.getByRole('button', { name: 'Share photo' }))
        await waitFor(() => expect(share.page).toHaveBeenCalledWith(expect.objectContaining({
            url: `${window.location.origin}/album/a1?photo=one`,
        })))
        expect(window.location.pathname).toBe('/explore/immersive-gallery')
    })

    it('aborts a replaced album and ignores its late initial response', async () => {
        const oldAlbum = deferred()
        api.fetchAlbumForViewing.mockReturnValueOnce(oldAlbum.promise).mockResolvedValue({ ...data, album: { ...data.album, albumId: 'a2', title: 'Forest Light' } })
        const { rerender } = render(<AlbumGalleryContent albumId="a1" embedded />)
        await waitFor(() => expect(api.fetchAlbumForViewing).toHaveBeenCalledTimes(1))
        const oldSignal = api.fetchAlbumForViewing.mock.calls[0][2].signal
        rerender(<AlbumGalleryContent albumId="a2" embedded />)
        expect(await screen.findByRole('heading', { name: 'Forest Light' })).toBeInTheDocument()
        expect(oldSignal.aborted).toBe(true)
        await act(async () => oldAlbum.resolve(data))
        expect(screen.queryByRole('heading', { name: 'Coastal Light' })).toBeNull()
        expect(screen.getByRole('heading', { name: 'Forest Light' })).toBeInTheDocument()
    })

    it('refreshes viewer media in place and discards an old refresh after album replacement', async () => {
        const oldRefresh = deferred()
        api.fetchAlbumForViewing.mockResolvedValueOnce(data).mockReturnValueOnce(oldRefresh.promise).mockResolvedValue({ ...data, album: { ...data.album, albumId: 'a2', title: 'Forest Light' } })
        const { rerender } = render(<AlbumGalleryContent albumId="a1" embedded />)
        await screen.findByRole('heading', { name: 'Coastal Light' })
        auth.getIdToken.mockResolvedValue('refreshed-token')
        let refreshPromise
        act(() => { refreshPromise = expiry.hook.mock.lastCall[1]('media-error') })
        await waitFor(() => expect(api.fetchAlbumForViewing).toHaveBeenCalledWith('a1', auth.getIdToken, expect.objectContaining({ force: true, signal: expect.any(AbortSignal) })))
        const refreshSignal = api.fetchAlbumForViewing.mock.calls[1][2].signal
        rerender(<AlbumGalleryContent albumId="a2" embedded />)
        await screen.findByRole('heading', { name: 'Forest Light' })
        expect(refreshSignal.aborted).toBe(true)
        await act(async () => { oldRefresh.resolve(data); await refreshPromise })
        expect(screen.queryByRole('heading', { name: 'Coastal Light' })).toBeNull()
        expect(screen.getByRole('heading', { name: 'Forest Light' })).toBeInTheDocument()
    })

    it('cancels a pending ZIP when the viewer closes and never starts a late download', async () => {
        const pendingZip = deferred()
        zip.pollZipJob.mockReturnValue(pendingZip.promise)
        const { unmount } = render(<AlbumGalleryContent albumId="a1" embedded />)
        fireEvent.click(await screen.findByRole('button', { name: 'Download All' }))
        await waitFor(() => expect(zip.pollZipJob).toHaveBeenCalledOnce())
        const signal = zip.pollZipJob.mock.calls[0][0].signal
        unmount()
        expect(signal.aborted).toBe(true)
        await act(async () => pendingZip.resolve('https://media.test/album.zip'))
        expect(download.start).not.toHaveBeenCalled()
    })
})
