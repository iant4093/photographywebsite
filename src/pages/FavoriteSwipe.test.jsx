import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
    fetchAlbumsFiltered: vi.fn(),
    fetchAlbumMediaPage: vi.fn(),
    updateImageThumbnail: vi.fn(),
}))
const auth = vi.hoisted(() => ({ getIdToken: vi.fn() }))
vi.mock('../utils/api', () => api)
vi.mock('../utils/adminApi', () => api)
vi.mock('../context/auth', () => ({ useAuth: () => auth }))
vi.mock('../components/PhotoLightbox', () => ({
    default: ({ images, index, ariaLabel, onClose }) => (
        <div role="dialog" aria-label={ariaLabel}>
            <p>{images[index].altText} ({index + 1} / {images.length})</p>
            <button type="button" onClick={onClose}>Close viewer</button>
        </div>
    ),
}))
vi.mock('../utils/mediaUrls', () => ({
    mediaDisplayUrl: (item) => item.url,
    mediaThumbnailUrl: (item) => item.thumb,
    mediaPreviewSrcSet: () => '',
}))

import { selectChoice } from '../test/selectChoice'
import FavoriteSwipe, { SWIPE_THRESHOLD } from './FavoriteSwipe'

const ALBUMS = [
    { albumId: 'a1', title: 'Coast', type: 'photo', imageCount: 4, favoriteCount: 1 },
    { albumId: 'a2', title: 'Hikes', type: 'photo', imageCount: 2, favoriteCount: 0 },
    { albumId: 'a3', title: 'Films', type: 'video', imageCount: 1, favoriteCount: 0 },
]
const photo = (id, extra = {}) => ({ rawKey: `albums/a1/original/${id}.jpg`, url: `https://x.test/${id}.jpg`, thumb: `https://x.test/${id}-t.jpg`, altText: `Photo ${id}`, ...extra })

function ShowLocation() {
    return <span data-testid="location">{useLocation().search}</span>
}

function renderPage(path = '/admin/favorites?tab=swipe') {
    return render(<MemoryRouter initialEntries={[path]}><FavoriteSwipe /><ShowLocation /></MemoryRouter>)
}

async function openCoast() {
    renderPage()
    const control = await screen.findByRole('combobox', { name: 'Album' })
    await waitFor(() => expect(control).not.toBeDisabled())
    selectChoice(control, 'a1')
    await screen.findByRole('region', { name: 'Photos to review in Coast' })
    return control
}

const topImage = () => document.querySelector('.favorite-swipe-card.is-top img')

// jsdom has no PointerEvent; carry the pointer fields the page reads.
class TestPointerEvent extends MouseEvent {
    constructor(type, init = {}) {
        super(type, init)
        this.pointerId = init.pointerId
        this.isPrimary = init.isPrimary
    }
}

describe('Swipe Favorites', () => {
    beforeEach(() => {
        vi.stubGlobal('PointerEvent', TestPointerEvent)
        vi.clearAllMocks()
        auth.getIdToken.mockResolvedValue('admin-token')
        api.fetchAlbumsFiltered.mockResolvedValue(ALBUMS)
        api.fetchAlbumMediaPage
            .mockResolvedValueOnce({ items: [photo('p1'), photo('p2', { isFavorite: true })], nextCursor: 'next' })
            .mockResolvedValueOnce({ items: [photo('p3'), photo('p1'), photo('p4', { isFavorite: false })], nextCursor: null })
        api.updateImageThumbnail.mockResolvedValue({ item: {} })
    })
    afterEach(() => {
        cleanup()
        vi.unstubAllGlobals()
    })

    it('groups photo albums by whether they have favorites and shows only photos not yet favorited', async () => {
        const control = await openCoast()
        expect(screen.getByRole('heading', { level: 1, name: 'Pick favorites' })).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: /Back to/ })).toBeNull()
        expect(api.fetchAlbumsFiltered).toHaveBeenCalledWith({ visibility: 'all', type: 'photo', favorites: '1', limit: 100 }, 'admin-token')
        expect(api.fetchAlbumMediaPage).toHaveBeenNthCalledWith(1, 'admin-token', 'a1', { limit: 100, cursor: null })
        expect(api.fetchAlbumMediaPage).toHaveBeenNthCalledWith(2, 'admin-token', 'a1', { limit: 100, cursor: 'next' })
        expect(topImage()).toHaveAttribute('alt', 'Photo p1')
        expect(screen.getByText('1 of 3 · 0 favorited')).toBeInTheDocument()

        fireEvent.click(control)
        const menu = screen.getByRole('listbox')
        const groups = within(menu).getAllByRole('group')
        expect(groups.map((group) => group.getAttribute('aria-labelledby')).map((id) => document.getElementById(id).textContent))
            .toEqual(['Albums with favorites', 'Albums without favorites'])
        expect(within(groups[0]).getByRole('option').textContent).toBe('Coast · 1 of 4 favorited')
        expect(within(groups[1]).getByRole('option').textContent).toBe('Hikes · 2 photos')
        expect(within(menu).queryByText(/Films/)).toBeNull()
    })

    it('favorites with the button or a right swipe, skips with a left swipe, and undoes either', async () => {
        const control = await openCoast()
        fireEvent.click(screen.getByRole('button', { name: 'Favorite photo' }))
        await waitFor(() => expect(api.updateImageThumbnail).toHaveBeenCalledWith('admin-token', 'a1', 'albums/a1/original/p1.jpg', { isFavorite: true }))
        expect(topImage()).toHaveAttribute('alt', 'Photo p3')
        expect(screen.getByRole('status')).toHaveTextContent('Added to favorites.')
        expect(control).toHaveTextContent('Coast · 2 of 4 favorited')

        const card = () => document.querySelector('.favorite-swipe-card.is-top')
        fireEvent.pointerDown(card(), { pointerId: 1, button: 0, isPrimary: true, clientX: 300, clientY: 200 })
        fireEvent.pointerMove(card(), { pointerId: 1, clientX: 260, clientY: 200 })
        expect(card()).toHaveClass('is-dragging')
        fireEvent.pointerUp(card(), { pointerId: 1, clientX: 300 - SWIPE_THRESHOLD - 5, clientY: 200 })
        expect(topImage()).toHaveAttribute('alt', 'Photo p4')
        expect(screen.getByRole('status')).toHaveTextContent('Skipped.')

        // A short drag snaps back without deciding.
        fireEvent.pointerDown(card(), { pointerId: 2, button: 0, isPrimary: true, clientX: 300, clientY: 200 })
        fireEvent.pointerMove(card(), { pointerId: 2, clientX: 330, clientY: 210 })
        fireEvent.pointerUp(card(), { pointerId: 2, clientX: 330, clientY: 210, timeStamp: 10_000 })
        expect(topImage()).toHaveAttribute('alt', 'Photo p4')
        expect(card()).not.toHaveClass('is-dragging')

        fireEvent.click(screen.getByRole('button', { name: 'Undo last swipe' }))
        expect(topImage()).toHaveAttribute('alt', 'Photo p3')
        expect(api.updateImageThumbnail).toHaveBeenCalledTimes(1)
        fireEvent.click(screen.getByRole('button', { name: 'Undo last swipe' }))
        expect(topImage()).toHaveAttribute('alt', 'Photo p1')
        await waitFor(() => expect(api.updateImageThumbnail).toHaveBeenLastCalledWith('admin-token', 'a1', 'albums/a1/original/p1.jpg', { isFavorite: false }))
        expect(screen.getByRole('status')).toHaveTextContent('Removed from favorites.')
        expect(control).toHaveTextContent('Coast · 1 of 4 favorited')
        expect(screen.getByRole('button', { name: 'Undo last swipe' })).toBeDisabled()
    })

    it('uses arrow keys and undo shortcuts, ignoring keys meant for the album menu', async () => {
        const control = await openCoast()
        fireEvent.keyDown(window, { key: 'ArrowRight' })
        await waitFor(() => expect(api.updateImageThumbnail).toHaveBeenCalledTimes(1))
        fireEvent.keyDown(window, { key: 'ArrowLeft' })
        expect(topImage()).toHaveAttribute('alt', 'Photo p4')
        fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
        expect(topImage()).toHaveAttribute('alt', 'Photo p3')
        fireEvent.keyDown(window, { key: 'Backspace' })
        expect(topImage()).toHaveAttribute('alt', 'Photo p1')
        fireEvent.keyDown(control, { key: 'ArrowRight' })
        fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true })
        fireEvent.keyDown(window, { key: 'ArrowRight', metaKey: true })
        expect(topImage()).toHaveAttribute('alt', 'Photo p1')
    })

    it('sends favorite changes one at a time and puts a failed favorite back', async () => {
        await openCoast()
        let finish
        api.updateImageThumbnail
            .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
            .mockRejectedValueOnce(new Error('Service unavailable'))
        fireEvent.click(screen.getByRole('button', { name: 'Favorite photo' }))
        fireEvent.click(screen.getByRole('button', { name: 'Favorite photo' }))
        await waitFor(() => expect(api.updateImageThumbnail).toHaveBeenCalledTimes(1))
        expect(screen.getByText(/saving…/)).toBeInTheDocument()
        await act(async () => finish({ item: {} }))
        await waitFor(() => expect(api.updateImageThumbnail).toHaveBeenCalledTimes(2))
        expect(await screen.findByRole('alert')).toHaveTextContent('That photo was not favorited: Service unavailable')
        expect(topImage()).toHaveAttribute('alt', 'Photo p3')
        expect(screen.getByText('2 of 3 · 1 favorited')).toBeInTheDocument()
    })

    it('keeps a photo out of the stack when removing its favorite fails', async () => {
        await openCoast()
        fireEvent.click(screen.getByRole('button', { name: 'Favorite photo' }))
        await waitFor(() => expect(api.updateImageThumbnail).toHaveBeenCalledTimes(1))
        api.updateImageThumbnail.mockRejectedValueOnce(new Error('Busy'))
        fireEvent.click(screen.getByRole('button', { name: 'Undo last swipe' }))
        expect(await screen.findByRole('alert')).toHaveTextContent('That photo is still a favorite: Busy')
        expect(topImage()).toHaveAttribute('alt', 'Photo p3')
    })

    it('finishes an album and can show the skipped photos again', async () => {
        await openCoast()
        for (let index = 0; index < 3; index += 1) fireEvent.click(screen.getByRole('button', { name: 'Skip photo' }))
        expect(screen.getByText('All caught up')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Skip photo' })).toBeDisabled()
        api.fetchAlbumMediaPage.mockResolvedValueOnce({ items: [photo('p1'), photo('p3')], nextCursor: null })
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Review skipped photos again' })))
        expect(topImage()).toHaveAttribute('alt', 'Photo p1')
        expect(screen.getByText('1 of 2 · 0 favorited')).toBeInTheDocument()
    })

    it('refreshes expired photo links without reshuffling the stack', async () => {
        await openCoast()
        api.fetchAlbumMediaPage.mockResolvedValueOnce({ items: [photo('p1', { thumb: 'https://x.test/fresh.jpg' })], nextCursor: null })
        await act(async () => fireEvent.error(topImage()))
        expect(topImage()).toHaveAttribute('src', 'https://x.test/fresh.jpg')
        await act(async () => fireEvent.error(topImage()))
        expect(api.fetchAlbumMediaPage).toHaveBeenCalledTimes(3)
    })

    it('asks for a refused photo again after renewing access to the same address', async () => {
        await openCoast()
        api.fetchAlbumMediaPage.mockResolvedValueOnce({ items: [photo('p1')], nextCursor: null })
        const refused = topImage()
        await act(async () => fireEvent.error(refused))
        expect(topImage()).toHaveAttribute('src', refused.getAttribute('src'))
        expect(topImage()).not.toBe(refused)
        // A photo that is really broken is not asked for over and over.
        const again = topImage()
        await act(async () => fireEvent.error(again))
        expect(topImage()).toBe(again)
    })

    it('loads the album list again when a finished save cancels it', async () => {
        const cancelled = new DOMException('Request aborted', 'AbortError')
        api.fetchAlbumsFiltered.mockRejectedValueOnce(cancelled).mockRejectedValueOnce(cancelled)
        await openCoast()
        expect(screen.queryByRole('alert')).toBeNull()
        expect(api.fetchAlbumsFiltered).toHaveBeenCalledTimes(3)
    })

    it('says when every photo is already a favorite, and reports loading failures', async () => {
        api.fetchAlbumMediaPage.mockReset().mockResolvedValueOnce({ items: [photo('p1', { isFavorite: true })], nextCursor: null })
        await openCoast()
        expect(screen.getByText('Every photo in this album is already a favorite.')).toBeInTheDocument()
        expect(screen.queryByText('All caught up')).toBeNull()

        api.fetchAlbumMediaPage.mockRejectedValueOnce(new Error('Gone'))
        selectChoice(screen.getByRole('combobox', { name: 'Album' }), 'a2')
        expect(await screen.findByText('The photos could not be loaded.')).toBeInTheDocument()
        expect(screen.getByRole('alert')).toHaveTextContent('Gone')
        api.fetchAlbumMediaPage.mockResolvedValueOnce({ items: [photo('h1')], nextCursor: null })
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })))
        expect(topImage()).toHaveAttribute('alt', 'Photo h1')
    })

    it('retries the album list', async () => {
        api.fetchAlbumsFiltered.mockRejectedValueOnce(new Error('Offline'))
        renderPage()
        expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
        expect(screen.getByRole('combobox', { name: 'Album' })).toBeDisabled()
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })))
        await waitFor(() => expect(screen.getByRole('combobox', { name: 'Album' })).not.toBeDisabled())
        expect(api.fetchAlbumsFiltered).toHaveBeenCalledTimes(2)
    })
})

const FAVORITE_ALBUMS = [
    { albumId: 'a1', title: 'Coast', type: 'photo', visibility: 'public', imageCount: 4, favoriteCount: 1 },
    { albumId: 'a2', title: 'Hikes', type: 'photo', visibility: 'unlisted', imageCount: 2, favoriteCount: 0 },
    { albumId: 'a3', title: 'Films', type: 'video', visibility: 'public', imageCount: 1, favoriteCount: 2 },
    { albumId: 'a4', title: 'Wedding', type: 'photo', visibility: 'private', ownerEmail: 'client@x.test', imageCount: 3, favoriteCount: 2 },
]
const wedding = (id, extra = {}) => photo(id, { rawKey: `albums/a4/original/${id}.jpg`, ...extra })

describe('All favorites', () => {
    let media
    beforeEach(() => {
        vi.stubGlobal('PointerEvent', TestPointerEvent)
        vi.clearAllMocks()
        auth.getIdToken.mockResolvedValue('admin-token')
        api.fetchAlbumsFiltered.mockResolvedValue(FAVORITE_ALBUMS)
        media = {
            a1: [{ items: [photo('p1'), photo('p2', { isFavorite: true })], nextCursor: null }],
            a4: [
                { items: [wedding('w1', { isFavorite: true }), wedding('w2')], nextCursor: 'more' },
                { items: [wedding('w3', { isFavorite: true })], nextCursor: null },
            ],
        }
        api.fetchAlbumMediaPage.mockReset().mockImplementation(async (token, albumId, { cursor }) => (
            cursor ? media[albumId][1] : media[albumId][0]
        ))
        api.updateImageThumbnail.mockReset().mockResolvedValue({ item: {} })
    })
    afterEach(() => {
        cleanup()
        vi.unstubAllGlobals()
    })

    const album = (name) => screen.getByRole('region', { name })
    const tiles = (name) => within(album(name)).queryAllByRole('button', { name: /^View photo/ })

    it('is the default tab and shows each album with favorites, grouped by album', async () => {
        renderPage('/admin/favorites')
        expect(screen.getByRole('tab', { name: 'All favorites' })).toHaveAttribute('aria-selected', 'true')
        expect(screen.getByText('Every favorited photo, by album.')).toBeInTheDocument()
        expect(await screen.findByText('3 favorites in 2 albums')).toBeInTheDocument()
        await waitFor(() => expect(tiles('Wedding')).toHaveLength(2))
        expect(tiles('Coast')).toHaveLength(1)
        expect(screen.queryByRole('region', { name: 'Hikes' })).toBeNull()
        expect(screen.queryByRole('region', { name: 'Films' })).toBeNull()
        expect(api.fetchAlbumsFiltered).toHaveBeenCalledWith({ visibility: 'all', type: 'photo', favorites: '1', limit: 100 }, 'admin-token')
        expect(new Set(api.fetchAlbumMediaPage.mock.calls.map((call) => call[1]))).toEqual(new Set(['a1', 'a4']))
        expect(within(album('Wedding')).getByRole('button', { name: 'Remove from favorites: photo 2 of 2 in Wedding' })).toBeInTheDocument()
        expect(within(album('Wedding')).getByText('2 favorites · Client · client@x.test')).toBeInTheDocument()
        expect(within(album('Wedding')).getByRole('link', { name: 'Open in Albums' }))
            .toHaveAttribute('href', '/admin/manage?type=photo&scope=client%40x.test&album=a4')
        expect(within(album('Coast')).getByRole('link', { name: 'Open in Albums' }))
            .toHaveAttribute('href', '/admin/manage?type=photo&album=a1')

        selectChoice(screen.getByRole('combobox', { name: 'Album' }), 'a4')
        expect(screen.queryByRole('region', { name: 'Coast' })).toBeNull()
        expect(tiles('Wedding')).toHaveLength(2)

        fireEvent.click(screen.getByRole('button', { name: 'View photo 2 of 2 in Wedding' }))
        expect(await screen.findByRole('dialog', { name: 'Favorites in Wedding' })).toHaveTextContent('Photo w3 (2 / 2)')
    })

    it('shows each album as it loads', async () => {
        let finishWedding
        api.fetchAlbumMediaPage.mockImplementation((token, albumId) => (albumId === 'a4'
            ? new Promise((resolve) => { finishWedding = resolve })
            : Promise.resolve(media.a1[0])))
        renderPage('/admin/favorites')
        await waitFor(() => expect(tiles('Coast')).toHaveLength(1))
        expect(tiles('Wedding')).toHaveLength(0)
        expect(screen.getByRole('status')).toHaveTextContent('Loading favorites…')
        await act(async () => finishWedding({ items: [wedding('w1', { isFavorite: true })], nextCursor: null }))
        expect(tiles('Wedding')).toHaveLength(1)
    })

    it('removes a favorite at once, and Undo adds it back', async () => {
        renderPage('/admin/favorites')
        await waitFor(() => expect(tiles('Wedding')).toHaveLength(2))
        fireEvent.click(screen.getByRole('button', { name: 'Remove from favorites: photo 1 of 2 in Wedding' }))
        expect(tiles('Wedding')).toHaveLength(1)
        expect(screen.getByText('2 favorites in 2 albums')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Remove from favorites: photo 1 of 1 in Wedding' })).toHaveFocus()
        await waitFor(() => expect(api.updateImageThumbnail)
            .toHaveBeenCalledWith('admin-token', 'a4', 'albums/a4/original/w1.jpg', { isFavorite: false }))
        expect(screen.getByText('Removed from favorites.')).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
        expect(tiles('Wedding')).toHaveLength(2)
        expect(album('Wedding').querySelector('img')).toHaveAttribute('src', 'https://x.test/w1-t.jpg')
        await waitFor(() => expect(api.updateImageThumbnail)
            .toHaveBeenLastCalledWith('admin-token', 'a4', 'albums/a4/original/w1.jpg', { isFavorite: true }))
        expect(await screen.findByText('Back in favorites.')).toBeInTheDocument()
        expect(screen.getByText('3 favorites in 2 albums')).toBeInTheDocument()
    })

    it('shows a removed favorite again once it was picked in Swipe', async () => {
        renderPage('/admin/favorites')
        await waitFor(() => expect(tiles('Coast')).toHaveLength(1))
        fireEvent.click(screen.getByRole('button', { name: 'Remove from favorites: photo 1 of 1 in Coast' }))
        await waitFor(() => expect(api.updateImageThumbnail).toHaveBeenCalledTimes(1))
        media.a1 = [{ items: [photo('p2')], nextCursor: null }]
        fireEvent.click(screen.getByRole('tab', { name: 'Swipe' }))
        const control = await screen.findByRole('combobox', { name: 'Album' })
        await waitFor(() => expect(control).not.toBeDisabled())
        selectChoice(control, 'a1')
        fireEvent.click(await screen.findByRole('button', { name: 'Favorite photo' }))
        await waitFor(() => expect(api.updateImageThumbnail).toHaveBeenLastCalledWith('admin-token', 'a1', expect.any(String), { isFavorite: true }))
        media.a1 = [{ items: [photo('p2', { isFavorite: true })], nextCursor: null }]
        fireEvent.click(screen.getByRole('tab', { name: 'All favorites' }))
        await waitFor(() => expect(tiles('Coast')).toHaveLength(1))
    })

    it('loads the album list again when a finished save cancels it', async () => {
        api.fetchAlbumsFiltered.mockRejectedValueOnce(new DOMException('Request aborted', 'AbortError'))
        renderPage('/admin/favorites')
        await waitFor(() => expect(tiles('Coast')).toHaveLength(1))
        expect(screen.queryByRole('alert')).toBeNull()
    })

    it('keeps a photo out while its removal waits behind a save from Swipe', async () => {
        renderPage('/admin/favorites')
        await waitFor(() => expect(tiles('Wedding')).toHaveLength(2))
        const saves = []
        api.updateImageThumbnail.mockImplementation(() => new Promise((resolve) => { saves.push(resolve) }))
        fireEvent.click(screen.getByRole('tab', { name: 'Swipe' }))
        const control = await screen.findByRole('combobox', { name: 'Album' })
        await waitFor(() => expect(control).not.toBeDisabled())
        selectChoice(control, 'a4')
        fireEvent.click(await screen.findByRole('button', { name: 'Favorite photo' }))
        await waitFor(() => expect(saves).toHaveLength(1))
        fireEvent.click(screen.getByRole('tab', { name: 'All favorites' }))
        fireEvent.click(screen.getByRole('button', { name: 'Remove from favorites: photo 1 of 2 in Wedding' }))
        expect(tiles('Wedding')).toHaveLength(1)

        // The server has the new favorite but not the removal yet.
        media.a4[0] = { items: [wedding('w1', { isFavorite: true }), wedding('w2', { isFavorite: true })], nextCursor: 'more' }
        const sources = () => [...album('Wedding').querySelectorAll('img')].map((image) => image.getAttribute('src'))
        await act(async () => saves[0]({ item: {} }))
        await waitFor(() => expect(sources()).toEqual(['https://x.test/w2-t.jpg', 'https://x.test/w3-t.jpg']))
        await waitFor(() => expect(saves).toHaveLength(2))
        await act(async () => saves[1]({ item: {} }))
        expect(sources()).toEqual(['https://x.test/w2-t.jpg', 'https://x.test/w3-t.jpg'])
    })

    it('puts a photo back when removing it fails', async () => {
        api.updateImageThumbnail.mockRejectedValueOnce(new Error('Busy'))
        renderPage('/admin/favorites')
        await waitFor(() => expect(tiles('Coast')).toHaveLength(1))
        fireEvent.click(screen.getByRole('button', { name: 'Remove from favorites: photo 1 of 1 in Coast' }))
        expect(within(album('Coast')).getByText('No favorites left in this album.')).toBeInTheDocument()
        expect(await screen.findByRole('alert')).toHaveTextContent('That photo is still a favorite: Busy')
        expect(tiles('Coast')).toHaveLength(1)
        expect(screen.getByText('3 favorites in 2 albums')).toBeInTheDocument()
    })

    it('switches tabs with clicks and arrow keys, keeps the tab in the URL and the swipe session in place', async () => {
        renderPage('/admin/favorites')
        await waitFor(() => expect(tiles('Wedding')).toHaveLength(2))
        const allTab = screen.getByRole('tab', { name: 'All favorites' })
        const swipeTab = screen.getByRole('tab', { name: 'Swipe' })
        expect(allTab).toHaveAttribute('aria-controls', 'favorites-panel-all')
        expect(swipeTab).toHaveAttribute('tabindex', '-1')

        fireEvent.click(swipeTab)
        expect(swipeTab).toHaveAttribute('aria-selected', 'true')
        expect(screen.getByTestId('location')).toHaveTextContent('?tab=swipe')
        expect(screen.getByText('Swipe right to favorite, left to skip.')).toBeInTheDocument()
        expect(screen.getByRole('tabpanel', { name: 'Swipe' })).toBeVisible()
        expect(document.getElementById('favorites-panel-all')).not.toBeVisible()

        // Swipe one favorite in Coast, then look at All favorites: Coast reloads.
        const control = await screen.findByRole('combobox', { name: 'Album' })
        await waitFor(() => expect(control).not.toBeDisabled())
        media.a1 = [{ items: [photo('p1'), photo('p3'), photo('p2', { isFavorite: true })], nextCursor: null }]
        selectChoice(control, 'a1')
        await waitFor(() => expect(topImage()).toHaveAttribute('alt', 'Photo p1'))
        fireEvent.click(screen.getByRole('button', { name: 'Favorite photo' }))
        await waitFor(() => expect(api.updateImageThumbnail).toHaveBeenCalledTimes(1))
        media.a1 = [{ items: [photo('p1', { isFavorite: true }), photo('p3'), photo('p2', { isFavorite: true })], nextCursor: null }]
        api.fetchAlbumsFiltered.mockResolvedValue(FAVORITE_ALBUMS.map((item) => (item.albumId === 'a1' ? { ...item, favoriteCount: 2 } : item)))

        swipeTab.focus()
        fireEvent.keyDown(swipeTab, { key: 'ArrowLeft' })
        expect(allTab).toHaveAttribute('aria-selected', 'true')
        expect(allTab).toHaveFocus()
        expect(screen.getByTestId('location')).toHaveTextContent('?tab=all')
        await waitFor(() => expect(tiles('Coast')).toHaveLength(2))
        expect(screen.getByText('4 favorites in 2 albums')).toBeInTheDocument()
        // The arrow key moved tabs; it did not skip a photo.
        fireEvent.keyDown(allTab, { key: 'End' })
        expect(swipeTab).toHaveFocus()
        expect(topImage()).toHaveAttribute('alt', 'Photo p3')
        expect(screen.getByText('2 of 2 · 1 favorited')).toBeInTheDocument()
    })

    it('reloads the open swipe album after a favorite is removed in All favorites', async () => {
        renderPage('/admin/favorites?tab=swipe')
        const control = await screen.findByRole('combobox', { name: 'Album' })
        await waitFor(() => expect(control).not.toBeDisabled())
        selectChoice(control, 'a4')
        await waitFor(() => expect(topImage()).toHaveAttribute('alt', 'Photo w2'))

        fireEvent.click(screen.getByRole('tab', { name: 'All favorites' }))
        await waitFor(() => expect(tiles('Wedding')).toHaveLength(2))
        media.a4 = [{ items: [wedding('w1'), wedding('w2'), wedding('w3', { isFavorite: true })], nextCursor: null }]
        api.fetchAlbumsFiltered.mockResolvedValue(FAVORITE_ALBUMS.map((item) => (item.albumId === 'a4' ? { ...item, favoriteCount: 1 } : item)))
        fireEvent.click(screen.getByRole('button', { name: 'Remove from favorites: photo 1 of 2 in Wedding' }))
        await waitFor(() => expect(api.updateImageThumbnail).toHaveBeenCalledTimes(1))

        fireEvent.click(screen.getByRole('tab', { name: 'Swipe' }))
        await waitFor(() => expect(topImage()).toHaveAttribute('alt', 'Photo w1'))
        await waitFor(() => expect(screen.getByRole('combobox', { name: 'Album' })).toHaveTextContent('Wedding · 1 of 3 favorited'))
        expect(api.fetchAlbumsFiltered).toHaveBeenCalledTimes(3)
    })

    it('says when there are no favorites and offers the Swipe tab', async () => {
        api.fetchAlbumsFiltered.mockResolvedValue(FAVORITE_ALBUMS.map((item) => ({ ...item, favoriteCount: 0 })))
        renderPage('/admin/favorites?tab=all')
        expect(await screen.findByText('No favorites yet.')).toBeInTheDocument()
        expect(api.fetchAlbumMediaPage).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', { name: 'Start swiping' }))
        expect(screen.getByRole('tab', { name: 'Swipe' })).toHaveAttribute('aria-selected', 'true')
        expect(screen.getByRole('tab', { name: 'Swipe' })).toHaveFocus()
        expect(screen.getByTestId('location')).toHaveTextContent('?tab=swipe')
    })

    it('retries when the album list or one album fails to load', async () => {
        api.fetchAlbumsFiltered.mockRejectedValueOnce(new Error('Offline'))
        renderPage('/admin/favorites')
        expect(await screen.findByText('Favorites could not be loaded.')).toBeInTheDocument()
        api.fetchAlbumMediaPage.mockImplementation(async (token, albumId) => {
            if (albumId === 'a4') throw new Error('Gone')
            return media.a1[0]
        })
        fireEvent.click(screen.getByRole('button', { name: /try again/i }))
        expect(await within(await screen.findByRole('region', { name: 'Wedding' })).findByText(/could not be loaded/)).toBeInTheDocument()
        api.fetchAlbumMediaPage.mockImplementation(async (token, albumId, { cursor }) => (cursor ? media[albumId][1] : media[albumId][0]))
        fireEvent.click(within(album('Wedding')).getByRole('button', { name: 'Try again' }))
        await waitFor(() => expect(tiles('Wedding')).toHaveLength(2))
    })
})
