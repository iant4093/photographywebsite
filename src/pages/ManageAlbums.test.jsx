import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  fetchDriveBackupStatus: vi.fn(), retryDriveBackup: vi.fn(), fetchAlbumsFilteredPage: vi.fn(), fetchAllAlbums: vi.fn(), readCachedAlbumsPage: vi.fn(), listUsersPage: vi.fn(), updateAlbum: vi.fn(), updateGalleryOrder: vi.fn(), deleteAlbum: vi.fn(), deleteImages: vi.fn(),
  requestUploadUrl: vi.fn(), requestUploadUrls: vi.fn(), uploadFileToS3: vi.fn(), fetchAlbumMediaPage: vi.fn(), addImagesToAlbum: vi.fn(), updateImageThumbnail: vi.fn(),
  currentAuthGeneration: vi.fn(() => 0),
}))
const auth = vi.hoisted(() => ({ getIdToken: vi.fn() }))
const media = vi.hoisted(() => ({ processImage: vi.fn(), processVideo: vi.fn(), extractFrameFromVideoElement: vi.fn() }))

vi.mock('../context/auth', () => ({ useAuth: () => auth }))
vi.mock('../utils/api', () => api)
vi.mock('../utils/adminApi', () => api)
vi.mock('../utils/mediaUtils', () => media)
vi.mock('../utils/mediaUrls', () => ({
  cdnDomain: 'cdn.test',
  cdnBase: 'https://cdn.test',
  mediaDisplayUrl: (item) => item?.url || item?.rawKey,
  mediaThumbnailUrl: (item) => item?.thumbnailUrl || item?.thumbKey,
  mediaId: (item) => item?.id || item?.rawKey,
  albumCoverUrl: (album) => album?.coverThumbnailUrl || album?.coverImageUrl || '',
  mediaPreviewSrcSet: () => '',
  mediaBeforeDisplayUrl: () => '',
  mediaBeforeSrcSet: () => '',
  uploadOriginalFilename: name => name,
}))

import ManageAlbums from './ManageAlbums'
import { clearAdminAlbumSnapshots } from '../hooks/useAdminAlbumCatalog'
import { pendingWorkMessage } from '../hooks/useLeaveGuard'
import { selectChoice } from '../test/selectChoice'

const albums = [
  { albumId: 'photo', title: 'Summer', description: 'A trip', category: 'Travel', type: 'photo', ownerEmail: 'client@example.com', createdAt: '2026-06-01T12:00:00.000Z', s3Prefix: 'albums/photo/', coverImageUrl: 'https://cdn.test/albums/photo/raw.jpg', coverThumbKey: 'albums/photo/thumb.jpg' },
  { albumId: 'uncat', title: 'Loose Photos', type: 'photo', ownerEmail: 'client@example.com', createdAt: '2026-05-01T12:00:00.000Z' },
  { albumId: 'other', title: 'Other Client', type: 'photo', ownerEmail: 'other@example.com', createdAt: '2026-04-01T12:00:00.000Z' },
  { albumId: 'video', title: 'Film', category: 'Video', type: 'video', ownerEmail: 'client@example.com', createdAt: '2026-03-01T12:00:00.000Z' },
]

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.search}</output>
}

function mounted(entry = '/admin/albums') {
  return render(<MemoryRouter initialEntries={[entry]}><ManageAlbums /><LocationProbe /></MemoryRouter>)
}

const currentSearch = () => new URLSearchParams(screen.getByTestId('location').textContent)

async function chooseAction(title, action) {
  fireEvent.click(await screen.findByRole('button', { name: `Actions for ${title}` }))
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: action }))
}

async function answerDialog(name, button) {
  const dialog = await screen.findByRole('dialog', { name })
  fireEvent.click(within(dialog).getByRole('button', { name: button }))
}

describe('ManageAlbums', () => {
  it('opens an album’s photos by clicking its row, and closes them again', async () => {
    api.fetchAlbumMediaPage.mockResolvedValue({ album: albums[0], items: [{ id: 'p1', rawKey: 'albums/photo/raw.jpg', thumbnailUrl: 'https://cdn.test/thumb.jpg' }], nextCursor: null })
    mounted()
    const open = await screen.findByRole('button', { name: 'Summer' })
    expect(open).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(open)
    expect(await screen.findByRole('group', { name: 'Item 1 controls' })).toBeInTheDocument()
    expect(open).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(open)
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Item 1 controls' })).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Arrange' }))
    expect(screen.queryByRole('button', { name: 'Summer' })).toBeNull()
  })

  it('opens an admin photo viewer with zoom, camera settings, and only admin actions', async () => {
    const item = {
      id: 'photo-one', rawKey: 'albums/photo/raw.jpg', thumbnailUrl: 'https://cdn.test/thumb.jpg',
      url: 'https://cdn.test/raw.jpg', width: 1600, height: 1000,
      exif: { model: 'Canon EOS R7', lens: 'Sigma 18-50mm', focalRatio: 'f/4', shutterSpeed: '1/250s', iso: 'ISO 100' },
    }
    api.fetchAlbumMediaPage.mockResolvedValue({ album: albums[0], items: [item], nextCursor: null })
    mounted()
    await chooseAction('Summer', 'Add or remove photos')
    const tile = await screen.findByRole('group', { name: 'Item 1 controls' })
    fireEvent.click(tile.querySelector('img'))

    // The viewer code loads on demand the first time a photo opens.
    const dialog = await screen.findByRole('dialog', { name: 'Manage photo viewer' })
    expect(dialog).toHaveTextContent('Canon EOS R7')
    expect(dialog).toHaveTextContent('Sigma 18-50mm')
    expect(dialog).toHaveTextContent('f/4')
    expect(dialog).toHaveTextContent('1/250s')
    expect(dialog).toHaveTextContent('ISO 100')
    expect(within(dialog).getAllByRole('button', { name: /Set as album cover|Favorite photo|Delete photo/ })).toHaveLength(3)
    expect(within(dialog).queryByRole('button', { name: /Download|Share|Print|Show original/ })).toBeNull()
    const photo = within(dialog).getByRole('img', { name: /^Photograph/ })
    expect(photo).toHaveAttribute('src', item.url)
    fireEvent.load(photo)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zoom in on photo' }))
    expect(within(dialog).getByRole('button', { name: 'Zoom out of photo' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(dialog.querySelector('.linen-lightbox-content'))
    expect(screen.queryByRole('dialog', { name: 'Manage photo viewer' })).toBeNull()
  })

  it('saves admin actions in the viewer and advances after deletion', async () => {
    const items = ['one', 'two', 'three'].map((name) => ({
      id: name, rawKey: `albums/photo/${name}.jpg`, url: `https://cdn.test/${name}.jpg`,
      thumbnailUrl: `https://cdn.test/${name}-thumb.jpg`,
    }))
    api.fetchAlbumMediaPage.mockResolvedValue({ album: albums[0], items, nextCursor: null })
    api.updateImageThumbnail.mockResolvedValue({ item: { ...items[1], isFavorite: true } })
    api.deleteImages.mockResolvedValue({ album: { ...albums[0], imageCount: 2 } })
    mounted()
    await chooseAction('Summer', 'Add or remove photos')
    fireEvent.click((await screen.findByRole('group', { name: 'Item 2 controls' })).querySelector('img'))
    let dialog = await screen.findByRole('dialog', { name: 'Manage photo viewer' })
    expect(within(dialog).getByRole('img', { name: /^Photograph/ })).toHaveAttribute('src', items[1].url)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Favorite photo' }))
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Unfavorite photo' })).toHaveAttribute('aria-pressed', 'true'))
    expect(within(screen.getByRole('group', { name: 'Item 2 controls', hidden: true })).getByRole('button', { name: 'Unfavorite photo', hidden: true })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Set as album cover' }))
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Set as album cover' })).toHaveAttribute('aria-pressed', 'true'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete photo' }))
    expect(api.deleteImages).not.toHaveBeenCalled()
    await answerDialog('This is the album cover. Remove it?', 'Remove')
    await waitFor(() => expect(api.deleteImages).toHaveBeenCalledWith('admin-token', 'photo', [items[1].rawKey], { onPending: expect.any(Function) }))
    dialog = screen.getByRole('dialog', { name: 'Manage photo viewer' })
    await waitFor(() => expect(within(dialog).getByRole('img', { name: /^Photograph/ })).toHaveAttribute('src', items[2].url))
    expect(within(dialog).getByRole('status')).toHaveTextContent('Removed. Cover updated.')
    expect(within(dialog).getByText('2 / 2')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Item 3 controls' })).toBeNull()
  })

  it('toggles a persistent favorite heart and keeps the saved state after a failed update', async () => {
    const item = { id: 'photo-one', rawKey: 'albums/photo/raw.jpg', thumbnailUrl: 'https://cdn.test/thumb.jpg' }
    api.fetchAlbumMediaPage.mockResolvedValue({ album: albums[0], items: [item], nextCursor: null })
    let finishSave
    api.updateImageThumbnail.mockReturnValueOnce(new Promise(resolve => { finishSave = resolve }))
    mounted()
    await chooseAction('Summer', 'Add or remove photos')
    const heart = await screen.findByRole('button', { name: 'Favorite photo' })
    expect(within(screen.getByRole('group', { name: 'Item 1 controls' })).getAllByRole('button').map(button => button.getAttribute('title')))
      .toEqual(['Set as album cover', 'Favorite photo', 'Remove'])
    expect(heart).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(heart)
    expect(heart).toBeDisabled()
    await waitFor(() => expect(api.updateImageThumbnail).toHaveBeenCalledWith('admin-token', 'photo', item.rawKey, { isFavorite: true }))
    finishSave({ item: { ...item, isFavorite: true } })
    const favorite = await screen.findByRole('button', { name: 'Unfavorite photo' })
    expect(favorite).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(favorite).not.toBeDisabled())
    api.updateImageThumbnail.mockRejectedValueOnce(new Error('Save failed'))
    fireEvent.click(favorite)
    await screen.findByText('Save failed')
    expect(screen.getByRole('button', { name: 'Unfavorite photo' })).toHaveAttribute('aria-pressed', 'true')
    api.updateImageThumbnail.mockResolvedValueOnce({ item: { ...item, isFavorite: false } })
    fireEvent.click(favorite)
    expect(await screen.findByRole('button', { name: 'Favorite photo' })).toHaveAttribute('aria-pressed', 'false')
    expect(api.updateImageThumbnail).toHaveBeenLastCalledWith('admin-token', 'photo', item.rawKey, { isFavorite: false })
  })

  beforeEach(() => {
    vi.clearAllMocks()
    clearAdminAlbumSnapshots()
    api.currentAuthGeneration.mockReturnValue(0)
    auth.getIdToken.mockResolvedValue('admin-token')
    api.fetchDriveBackupStatus.mockResolvedValue({ items: [] })
    api.listUsersPage.mockResolvedValue({ users: [{ email: 'client@example.com', sub: '11111111-1111-4111-8111-111111111111' }, { email: 'other@example.com', sub: '22222222-2222-4222-8222-222222222222' }], nextCursor: null })
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: albums, nextCursor: null })
    api.fetchAllAlbums.mockResolvedValue(albums)
    api.readCachedAlbumsPage.mockReturnValue(null)
    api.updateAlbum.mockResolvedValue({})
    api.updateGalleryOrder.mockResolvedValue({})
    api.deleteAlbum.mockResolvedValue({})
    api.fetchAlbumMediaPage.mockResolvedValue({ album: null, items: [], nextCursor: null })
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } })
  })

  it('retries appending uploaded photos without transferring them again', async () => {
    media.processImage.mockResolvedValue({ thumbnail: new Blob(['t']), width: 400, height: 300, blurhash: 'hash' })
    api.requestUploadUrls.mockResolvedValue({ uploads: [
      { uploadUrl: 'https://upload.test/raw', key: 'albums/photo/original/new.jpg' },
      { uploadUrl: 'https://upload.test/thumb', key: 'albums/photo/thumbnail/new.jpg' },
    ] })
    api.uploadFileToS3.mockResolvedValue(undefined)
    api.addImagesToAlbum.mockRejectedValueOnce(new Error('Save timed out')).mockResolvedValue({ added: 0, items: [{ rawKey: 'albums/photo/original/new.jpg', thumbnailUrl: 'https://cdn.test/new.jpg' }], album: { ...albums[0], imageCount: 1 } })
    const { container } = mounted()
    await chooseAction('Summer', 'Add or remove photos')
    await screen.findByText('Add more photos')
    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [new File(['raw'], 'new.jpg', { type: 'image/jpeg' })] } })
    fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }))
    expect(await screen.findByText(/Save timed out/)).toBeInTheDocument()
    auth.getIdToken.mockResolvedValue('refreshed-token')
    fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }))
    expect(await screen.findByText('Added 1 photo.')).toBeInTheDocument()
    expect(await screen.findByRole('group', { name: 'Item 1 controls' })).toBeInTheDocument()
    expect(api.uploadFileToS3).toHaveBeenCalledTimes(2)
    expect(api.addImagesToAlbum.mock.calls[1][0]).toBe('refreshed-token')
    expect(api.addImagesToAlbum.mock.calls[1][2]).toEqual(api.addImagesToAlbum.mock.calls[0][2])
  })

  it('loads, type-filters, groups, and switches among public, link-only, and private scopes', async () => {
    mounted()
    expect(screen.getByRole('heading', { level: 1, name: 'Albums' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New album' })).toHaveAttribute('href', '/admin/upload')
    expect(within(screen.getByRole('group', { name: 'Type' })).getByRole('button', { name: 'Photo' })).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByText('Summer')).toBeInTheDocument()
    expect(screen.getByText('3 photo albums · Main gallery')).toBeInTheDocument()
    expect(screen.getByText('Loose Photos')).toBeInTheDocument()
    expect(screen.queryByText('Film')).toBeNull()
    expect(screen.getByText('Travel')).toBeInTheDocument()
    expect(screen.getByText('Uncategorized')).toBeInTheDocument()
    expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledWith(
      { type: 'photo', limit: 100, visibility: 'public' },
      'admin-token',
      expect.objectContaining({ signal: expect.any(AbortSignal), force: false }),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Link only' }))
    await waitFor(() => expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledWith(
      { type: 'photo', limit: 100, visibility: 'unlisted' },
      'admin-token',
      expect.objectContaining({ signal: expect.any(AbortSignal), force: false }),
    ))

    fireEvent.change(screen.getByPlaceholderText('Search clients…'), { target: { value: 'client@' } })
    fireEvent.click(await screen.findByRole('button', { name: 'client@example.com' }))
    expect(within(screen.getByRole('group', { name: 'Showing' })).getByRole('button', { name: 'client@example.com' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledWith(
      { type: 'photo', limit: 100, visibility: 'private', ownerSub: '11111111-1111-4111-8111-111111111111' },
      'admin-token',
      expect.objectContaining({ signal: expect.any(AbortSignal), force: false }),
    ))
    expect(screen.queryByText('Other Client')).toBeNull()

    fireEvent.change(screen.getByPlaceholderText('Search clients…'), { target: { value: 'missing' } })
    expect(screen.getByText('No clients found')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Main gallery' }))
    await waitFor(() => expect(api.fetchAlbumsFilteredPage).toHaveBeenLastCalledWith(
      { type: 'photo', limit: 100, visibility: 'public' },
      'admin-token',
      expect.objectContaining({ signal: expect.any(AbortSignal), force: false }),
    ))
  })

  it('persists main-gallery photo order within a category and hides controls elsewhere', async () => {
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: [
      { ...albums[0], albumId: 'z-album', title: 'Zulu', galleryOrder: 1 },
      { ...albums[0], albumId: 'a-album', title: 'Alpha', galleryOrder: 0 },
    ], nextCursor: null })
    mounted()
    await screen.findByText('Alpha')
    const titlesBefore = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
    expect(titlesBefore).toEqual(['Alpha', 'Zulu'])

    fireEvent.click(screen.getByRole('button', { name: 'Arrange' }))
    fireEvent.click(screen.getByRole('button', { name: 'Expand Travel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move Zulu earlier' }))
    await waitFor(() => expect(api.updateGalleryOrder).toHaveBeenCalledWith(
      'admin-token', { albumType: 'photo', albumIds: ['z-album', 'a-album'] },
    ))
    const titlesAfter = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
    expect(titlesAfter).toEqual(['Zulu', 'Alpha'])

    fireEvent.click(screen.getByRole('button', { name: 'Link only' }))
    await waitFor(() => expect(api.fetchAlbumsFilteredPage).toHaveBeenLastCalledWith(
      { type: 'photo', limit: 100, visibility: 'unlisted' }, 'admin-token', expect.any(Object),
    ))
    expect(screen.queryByRole('button', { name: /Move .* earlier/ })).toBeNull()
  })

  it('persists category order independently from album order', async () => {
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: [
      { ...albums[0], albumId: 'hike', title: 'Trail', category: 'Hikes', galleryCategoryOrder: 1 },
      { ...albums[0], albumId: 'astro', title: 'Stars', category: 'Astro', galleryCategoryOrder: 0 },
    ], nextCursor: null })
    mounted()
    await screen.findByText('Trail')
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent))
      .toEqual(['Astro', 'Hikes'])

    fireEvent.click(screen.getByRole('button', { name: 'Arrange' }))
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Expand Hikes' })).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(screen.getByRole('button', { name: 'Move Hikes category earlier' }))
    await waitFor(() => expect(api.updateGalleryOrder).toHaveBeenCalledWith(
      'admin-token', { albumType: 'photo', categoryNames: ['Hikes', 'Astro'] },
    ))
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent))
      .toEqual(['Hikes', 'Astro'])
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Expand Hikes' }))
    expect(screen.getByText('Trail')).toBeInTheDocument()
    expect(screen.queryByText('Stars')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Hikes' }))
    expect(screen.queryByText('Trail')).toBeNull()
  })

  it('supports independent video category and album ordering on the optimized list', async () => {
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: [
      { ...albums[3], albumId: 'film-b', title: 'Film B', category: 'Films', galleryOrder: 1, galleryCategoryOrder: 0 },
      { ...albums[3], albumId: 'film-a', title: 'Film A', category: 'Films', galleryOrder: 0, galleryCategoryOrder: 0 },
      { ...albums[3], albumId: 'sport', title: 'Sports Film', category: 'Sports', galleryCategoryOrder: 1 },
    ], nextCursor: null })
    mounted('/admin/albums?type=video')
    await screen.findByText('Film B')

    fireEvent.click(screen.getByRole('button', { name: 'Arrange' }))
    fireEvent.click(screen.getByRole('button', { name: 'Expand Films' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move Film B earlier' }))
    await waitFor(() => expect(api.updateGalleryOrder).toHaveBeenCalledWith(
      'admin-token',
      { albumType: 'video', albumIds: ['film-b', 'film-a', 'sport'] },
    ))

    fireEvent.click(screen.getByRole('button', { name: 'Move Sports category earlier' }))
    await waitFor(() => expect(api.updateGalleryOrder).toHaveBeenCalledWith(
      'admin-token',
      { albumType: 'video', categoryNames: ['Sports', 'Films'] },
    ))
    expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledWith(
      { type: 'video', limit: 100, visibility: 'public' },
      'admin-token',
      expect.any(Object),
    )
    expect(api.fetchAlbumMediaPage).not.toHaveBeenCalled()
  })

  it('cancels the closed media panel and ignores its late recovery result', async () => {
    let finish
    api.fetchAlbumMediaPage.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    mounted()
    await chooseAction('Summer', 'Add or remove photos')
    await waitFor(() => expect(api.fetchAlbumMediaPage).toHaveBeenCalledTimes(1))
    const options = api.fetchAlbumMediaPage.mock.calls[0][3]
    fireEvent.click(screen.getByRole('button', { name: 'Close album media' }))
    expect(options.signal.aborted).toBe(true)
    await act(async () => {
      options.onDeletionRecovered({ title: 'Late obsolete title' })
      finish({ items: [], nextCursor: null })
    })
    expect(screen.queryByText('Late obsolete title')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Close album media' })).not.toBeInTheDocument()
  })

  it('supports metadata editing, cancellation, and moving to Recently deleted with undo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mounted()
    await chooseAction('Summer', 'Edit details')
    expect(screen.getByDisplayValue('Summer')).toHaveFocus()
    fireEvent.change(screen.getByDisplayValue('Summer'), { target: { value: 'Summer Updated' } })
    fireEvent.change(screen.getByDisplayValue('A trip'), { target: { value: 'Updated description' } })
    fireEvent.change(screen.getByDisplayValue('Travel'), { target: { value: 'People' } })
    fireEvent.change(screen.getByDisplayValue('2026-06-01'), { target: { value: '2026-07-02' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateAlbum).toHaveBeenCalledWith('admin-token', 'photo', {
      title: 'Summer Updated', description: 'Updated description', category: 'People',
      createdAt: new Date('2026-07-02T12:00:00').toISOString(),
    }))
    expect(await screen.findByText('Album updated.')).toBeInTheDocument()
    // Focus returns to the row's actions button after saving.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actions for Summer Updated' })).toHaveFocus())

    await chooseAction('Summer Updated', 'Edit details')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('heading', { name: 'Edit details' })).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actions for Summer Updated' })).toHaveFocus())

    // No confirm dialog: it moves at once and the toast offers Undo.
    api.fetchAlbumsFilteredPage.mockClear()
    await chooseAction('Summer Updated', 'Move to Recently deleted')
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(api.updateAlbum).toHaveBeenLastCalledWith('admin-token', 'photo', { trash: true }))
    const toast = await screen.findByText('Moved to Recently deleted.')
    await waitFor(() => expect(screen.queryByRole('heading', { level: 3, name: 'Summer Updated' })).toBeNull())
    api.updateAlbum.mockResolvedValueOnce({ ...albums[0], title: 'Summer Updated' })
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: [{ ...albums[0], title: 'Summer Updated' }, ...albums.slice(1)], nextCursor: null })
    fireEvent.click(within(toast.closest('[role="status"]')).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(api.updateAlbum).toHaveBeenLastCalledWith('admin-token', 'photo', { restore: true }))
    expect(await screen.findByText('“Summer Updated” restored.')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 3, name: 'Summer Updated' })).toBeInTheDocument()
    // The list is checked again in the background (forced past the API cache).
    await waitFor(() => expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledWith(
      expect.objectContaining({ visibility: 'public' }), 'admin-token', expect.objectContaining({ force: true }),
    ))
    expect(api.deleteAlbum).not.toHaveBeenCalled()
  })

  it('saves only the details that were changed, so another tab’s edits stay', async () => {
    mounted()
    await chooseAction('Summer', 'Edit details')
    fireEvent.change(screen.getByDisplayValue('A trip'), { target: { value: 'Two trips' } })
    // The title was changed in another tab since this list loaded.
    api.updateAlbum.mockResolvedValueOnce({ ...albums[0], title: 'Renamed elsewhere', description: 'Two trips' })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateAlbum).toHaveBeenCalledWith('admin-token', 'photo', { description: 'Two trips' }))
    expect(await screen.findByRole('heading', { level: 3, name: 'Renamed elsewhere' })).toBeInTheDocument()

    await chooseAction('Renamed elsewhere', 'Edit details')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Edit details' })).toBeNull())
    expect(screen.getAllByText('Album updated.')).toHaveLength(2)
    expect(api.updateAlbum).toHaveBeenCalledTimes(1)
  })

  it('shows, moves, cancels, and publishes scheduled link-only albums', async () => {
    const later = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    later.setSeconds(0, 0)
    const scheduled = [
      { albumId: 'soon', title: 'Coming Soon', category: 'Travel', type: 'photo', visibility: 'unlisted', isShared: false, publishAt: later.toISOString(), createdAt: '2026-06-01T12:00:00.000Z' },
      { albumId: 'next', title: 'Up Next', category: 'Travel', type: 'photo', visibility: 'unlisted', isShared: false, publishAt: later.toISOString(), createdAt: '2026-05-01T12:00:00.000Z' },
    ]
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: scheduled, nextCursor: null })
    mounted()
    fireEvent.click(await screen.findByRole('button', { name: 'Link only' }))
    expect(await screen.findByText('Coming Soon')).toBeInTheDocument()
    expect(screen.getAllByText(/^Publishes /)).toHaveLength(2)

    // Scheduling from the menu opens the details with the time field focused.
    await chooseAction('Coming Soon', 'Change publish time…')
    const pad = (value) => String(value).padStart(2, '0')
    const local = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
    const field = screen.getByLabelText('Publish on (optional)')
    expect(field).toHaveFocus()
    expect(field).toHaveValue(local(later))
    expect(screen.getByText(/publishes to the main gallery/)).toBeInTheDocument()
    const moved = new Date(later.getTime() + 60 * 60 * 1000)
    fireEvent.change(field, { target: { value: local(moved) } })
    api.updateAlbum.mockResolvedValueOnce({ ...scheduled[0], publishAt: moved.toISOString() })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateAlbum).toHaveBeenLastCalledWith('admin-token', 'soon', expect.objectContaining({ publishAt: moved.toISOString() })))

    // A past time is refused before any request.
    await chooseAction('Coming Soon', 'Edit details')
    fireEvent.change(screen.getByLabelText('Publish on (optional)'), { target: { value: '2020-01-01T09:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Choose a time in the future.')).toBeInTheDocument()
    expect(api.updateAlbum).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    api.updateAlbum.mockResolvedValueOnce({ ...scheduled[0], publishAt: undefined })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateAlbum).toHaveBeenLastCalledWith('admin-token', 'soon', expect.objectContaining({ publishAt: null })))
    await waitFor(() => expect(screen.getAllByText(/^Publishes /)).toHaveLength(1))

    // Cancelling keeps the album link-only; publishing moves it out of this list.
    api.updateAlbum.mockResolvedValueOnce({ ...scheduled[1], publishAt: undefined })
    await chooseAction('Up Next', 'Cancel schedule')
    await waitFor(() => expect(api.updateAlbum).toHaveBeenLastCalledWith('admin-token', 'next', { publishAt: null }))
    expect(await screen.findByText('Schedule cancelled.')).toBeInTheDocument()
    expect(screen.queryByText(/^Publishes /)).toBeNull()
    expect(screen.getAllByText('Link only').length).toBeGreaterThan(1)
  })

  it('says an album is public when cancelling its schedule came too late', async () => {
    const scheduled = { albumId: 'soon', title: 'Coming Soon', category: 'Travel', type: 'photo', visibility: 'unlisted', isShared: false, publishAt: '2030-01-01T17:00:00Z', createdAt: '2026-06-01T12:00:00.000Z' }
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: [scheduled], nextCursor: null })
    api.updateAlbum.mockResolvedValueOnce({ ...scheduled, visibility: 'public', publishAt: undefined })
    mounted()
    fireEvent.click(await screen.findByRole('button', { name: 'Link only' }))
    await chooseAction('Coming Soon', 'Cancel schedule')
    await waitFor(() => expect(api.updateAlbum).toHaveBeenCalledWith('admin-token', 'soon', { publishAt: null }))
    expect(await screen.findByText('Album published.')).toBeInTheDocument()
    expect(screen.queryByText('Schedule cancelled.')).toBeNull()
    await waitFor(() => expect(screen.queryByText('Coming Soon')).toBeNull())
  })

  it('publishes a scheduled album right away', async () => {
    const scheduled = { albumId: 'soon', title: 'Coming Soon', category: 'Travel', type: 'photo', visibility: 'unlisted', isShared: false, publishAt: '2030-01-01T17:00:00Z', createdAt: '2026-06-01T12:00:00.000Z' }
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: [scheduled], nextCursor: null })
    api.updateAlbum.mockResolvedValueOnce({ ...scheduled, visibility: 'public', publishAt: undefined })
    mounted()
    fireEvent.click(await screen.findByRole('button', { name: 'Link only' }))
    await chooseAction('Coming Soon', 'Publish now')
    await waitFor(() => expect(api.updateAlbum).toHaveBeenCalledWith('admin-token', 'soon', { visibility: 'public' }))
    expect(await screen.findByText('Album published.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Coming Soon')).toBeNull())
  })

  it('keeps a schedule when changing it fails', async () => {
    const scheduled = { albumId: 'soon', title: 'Coming Soon', category: 'Travel', type: 'photo', visibility: 'unlisted', isShared: false, publishAt: '2030-01-01T17:00:00Z', createdAt: '2026-06-01T12:00:00.000Z' }
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: [scheduled], nextCursor: null })
    api.updateAlbum.mockRejectedValueOnce(new Error('Album changed while it was being updated'))
    mounted()
    fireEvent.click(await screen.findByRole('button', { name: 'Link only' }))
    await chooseAction('Coming Soon', 'Cancel schedule')
    expect(await screen.findByText('Album changed while it was being updated')).toBeInTheDocument()
    expect(screen.getByText(/^Publishes /)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Coming Soon' }))
    expect(screen.getByRole('menuitem', { name: 'Cancel schedule' })).toBeEnabled()
  })

  it('renders video albums and empty/error responses', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const first = mounted('/admin/albums?type=video')
    expect(await screen.findByText('Film')).toBeInTheDocument()
    expect(screen.getByText('1 video album · Main gallery')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New album' })).toHaveAttribute('href', '/admin/upload?type=video')
    expect(within(screen.getByRole('group', { name: 'Type' })).getByRole('button', { name: 'Video' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('Summer')).toBeNull()
    first.unmount()

    api.fetchAlbumsFilteredPage.mockResolvedValueOnce({ items: [], nextCursor: null })
    const empty = mounted()
    expect(await screen.findByText('No albums found.')).toBeInTheDocument()
    empty.unmount()

    api.listUsersPage.mockRejectedValueOnce(new Error('users failed'))
    api.fetchAlbumsFilteredPage.mockRejectedValueOnce(new Error('albums failed'))
    mounted()
    expect(await screen.findByText('Couldn’t load albums.')).toBeInTheDocument()
    expect(screen.getByText('albums failed')).toBeInTheDocument()
    await waitFor(() => expect(console.error).toHaveBeenCalled())
    api.fetchAlbumsFilteredPage.mockResolvedValueOnce({ items: albums, nextCursor: null })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Summer')).toBeInTheDocument()
  })

  it('uses administrator media keys for cover and removal mutations', async () => {
    const mediaItem = {
      id: 'opaque-media-id',
      rawKey: 'albums/photo/raw.jpg',
      thumbKey: 'albums/photo/thumb.jpg',
      thumbnailUrl: 'https://cdn.test/thumb.jpg',
      blurhash: 'hash',
    }
    api.fetchAlbumMediaPage.mockResolvedValue({ album: albums[0], items: [mediaItem], nextCursor: null })
    api.deleteImages.mockResolvedValue({ album: { ...albums[0], imageCount: 0, coverImageUrl: '' } })

    mounted()
    await chooseAction('Summer', 'Add or remove photos')
    fireEvent.click(await screen.findByTitle('Set as album cover'))
    await waitFor(() => expect(api.updateAlbum).toHaveBeenCalledWith('admin-token', 'photo', {
      coverImageUrl: mediaItem.rawKey,
      coverThumbKey: mediaItem.thumbKey,
      coverBlurhash: mediaItem.blurhash,
    }))

    // Cover updates are local, so the expanded panel remains open for removal.
    expect(screen.getByTitle('Remove')).toBeInTheDocument()
    expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledTimes(1)
    fireEvent.click(await screen.findByTitle('Remove'))
    const dialog = await screen.findByRole('dialog', { name: 'This is the album cover. Remove it?' })
    expect(dialog).toHaveTextContent('Another item becomes the cover.')
    // Portalled above the photo viewer so it stays usable while that viewer is open.
    expect(dialog.closest('.admin-albums-confirm-layer').parentElement).toBe(document.body)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(api.deleteImages).toHaveBeenCalledWith(
      'admin-token', 'photo', [mediaItem.rawKey], { onPending: expect.any(Function) },
    ))
  })

  it.each([
    ['photo', '/admin/albums', 'Add or remove photos', albums[0]],
    ['video', '/admin/albums?type=video', 'Add or remove videos', albums[3]],
  ])('removes a %s tile and confirms a durable pending deletion before cleanup finishes', async (_type, route, button, album) => {
    const items = ['one', 'two'].map((name) => ({
      rawKey: `albums/${album.albumId}/${name}.jpg`, thumbnailUrl: `https://cdn.test/${name}.jpg`,
    }))
    api.fetchAlbumMediaPage.mockResolvedValue({ album: { ...album, imageCount: 2 }, items, nextCursor: null })
    let finishCleanup
    api.deleteImages.mockImplementation((_token, _albumId, _keys, { onPending }) => {
      onPending()
      return new Promise((resolve) => { finishCleanup = resolve })
    })
    mounted(route)
    await chooseAction(album.title, button)
    fireEvent.click((await screen.findByRole('group', { name: 'Item 1 controls' })).querySelector('button[title="Remove"]'))
    await answerDialog('Remove this item?', 'Remove')

    await screen.findByText('Removed.')
    expect(screen.getByRole('group', { name: 'Item 1 controls' }).querySelector('img')).toHaveAttribute('src', items[1].thumbnailUrl)
    expect(screen.queryByRole('group', { name: 'Item 2 controls' })).toBeNull()
    await act(async () => finishCleanup({ album: { ...album, imageCount: 1 } }))
    expect(await screen.findByText('Item removed.')).toBeInTheDocument()
  })

  it('blocks media mutations when a management key is absent', async () => {
    api.fetchAlbumMediaPage.mockResolvedValue({
      album: albums[0],
      items: [{ id: 'opaque-media-id', thumbnailUrl: 'https://cdn.test/thumb.jpg' }],
      nextCursor: null,
    })

    mounted()
    await chooseAction('Summer', 'Add or remove photos')
    fireEvent.click(await screen.findByTitle('Remove'))
    expect(await screen.findByText(/Refresh the album and try again/i)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.deleteImages).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTitle('Set as album cover'))
    expect(api.updateAlbum).not.toHaveBeenCalled()
  })

  it('pages album media without reloading the catalog or replacing loaded items', async () => {
    api.fetchAlbumMediaPage
      .mockResolvedValueOnce({
        album: { ...albums[0], imageCount: 2 },
        items: [{ rawKey: 'albums/photo/one.jpg', thumbnailUrl: 'https://cdn.test/one.jpg' }],
        nextCursor: 'media-cursor',
      })
      .mockResolvedValueOnce({
        album: { ...albums[0], imageCount: 2 },
        items: [{ rawKey: 'albums/photo/two.jpg', thumbnailUrl: 'https://cdn.test/two.jpg' }],
        nextCursor: null,
      })

    mounted()
    await chooseAction('Summer', 'Add or remove photos')
    fireEvent.click(await screen.findByRole('button', { name: 'Load more photos' }))

    await waitFor(() => expect(api.fetchAlbumMediaPage).toHaveBeenLastCalledWith(
      'admin-token',
      'photo',
      { limit: 48, cursor: 'media-cursor' },
    ))
    expect(screen.getAllByTitle('Remove')).toHaveLength(2)
    expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledTimes(1)
  })

  it('can load more photos after switching albums during a slow load', async () => {
    let finish
    const page = (id) => ({ album: null, items: [{ rawKey: `albums/${id}/one.jpg`, thumbnailUrl: `https://cdn.test/${id}.jpg` }], nextCursor: 'more' })
    api.fetchAlbumMediaPage.mockImplementation((_token, id, { cursor }) => (
      cursor ? new Promise(resolve => { finish = resolve }) : Promise.resolve(page(id))
    ))
    mounted()
    fireEvent.click(await screen.findByRole('button', { name: 'Summer' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Load more photos' }))
    fireEvent.click(screen.getByRole('button', { name: 'Loose Photos' }))
    await waitFor(() => expect(finish).toBeTypeOf('function'))
    await act(async () => finish(page('photo')))
    expect(await screen.findByRole('button', { name: 'Load more photos' })).toBeEnabled()
  })

  it('closes an album whose photos cannot load, instead of showing another album’s', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    api.fetchAlbumMediaPage.mockResolvedValueOnce({ album: null, items: [{ rawKey: 'albums/photo/one.jpg', thumbnailUrl: 'https://cdn.test/one.jpg' }], nextCursor: null })
    mounted()
    fireEvent.click(await screen.findByRole('button', { name: 'Summer' }))
    expect(await screen.findByRole('group', { name: 'Item 1 controls' })).toBeInTheDocument()
    api.fetchAlbumMediaPage.mockRejectedValueOnce(new Error('Connection lost'))
    fireEvent.click(screen.getByRole('button', { name: 'Loose Photos' }))
    expect(screen.queryByRole('group', { name: 'Item 1 controls' })).toBeNull()
    expect(await screen.findByText('Connection lost')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Loose Photos' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('No items yet.')).toBeNull()
  })

  it('keeps the category order when an album moves to a later category', async () => {
    const album = (albumId, category, galleryCategoryOrder) => ({ ...albums[0], albumId, title: `Album ${albumId}`, category, galleryCategoryOrder, galleryOrder: galleryCategoryOrder })
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: [
      album('a1', 'Alps', 0), album('a2', 'Alps', 0), album('b1', 'Birds', 1), album('c1', 'City', 2),
    ], nextCursor: null })
    api.updateAlbum.mockResolvedValueOnce({ albumId: 'a1', category: 'City' })
    mounted()
    await chooseAction('Album a1', 'Edit details')
    fireEvent.change(screen.getByDisplayValue('Alps'), { target: { value: 'City' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Album updated.')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Alps', 'Birds', 'City'])
  })

  it('renews access once when a protected video is refused in the thumbnail editor', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    const client = { ...albums[3], visibility: 'unlisted' }
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: [client], nextCursor: null })
    api.fetchAlbumMediaPage.mockResolvedValue({ album: client, items: [{ id: 'one', rawKey: 'albums/video/one.mp4', url: 'https://cdn.test/one.mp4' }], nextCursor: null })
    const { container } = mounted('/admin/manage?type=video&scope=unlisted')
    await chooseAction('Film', 'Add or remove videos')
    fireEvent.click(await screen.findByTitle('Change thumbnail'))
    const video = container.querySelector('video')
    load.mockClear()
    const calls = api.fetchAlbumMediaPage.mock.calls.length
    await act(async () => { fireEvent.error(video) })
    expect(api.fetchAlbumMediaPage).toHaveBeenLastCalledWith('admin-token', 'video', { limit: 1 })
    expect(load).toHaveBeenCalledTimes(1)
    await act(async () => { fireEvent.error(video) })
    expect(api.fetchAlbumMediaPage).toHaveBeenCalledTimes(calls + 1)
    expect(load).toHaveBeenCalledTimes(1)
    load.mockRestore()
  })

  it('renews access when a protected photo stops opening in the viewer', async () => {
    const client = { ...albums[0], visibility: 'unlisted' }
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: [client], nextCursor: null })
    api.fetchAlbumMediaPage.mockResolvedValue({ album: client, items: [{ id: 'one', rawKey: 'albums/photo/one.jpg', url: 'https://cdn.test/one.jpg' }], nextCursor: null })
    mounted('/admin/albums?scope=unlisted')
    await chooseAction('Summer', 'Add or remove photos')
    fireEvent.click((await screen.findByRole('group', { name: 'Item 1 controls' })).querySelector('img'))
    const dialog = await screen.findByRole('dialog', { name: 'Manage photo viewer' })
    fireEvent.error(within(dialog).getByRole('img', { name: /^Photograph/ }))
    await waitFor(() => expect(api.fetchAlbumMediaPage).toHaveBeenLastCalledWith('admin-token', 'photo', { limit: 1 }))
  })

  it('filters by title and category, and switches type through the toolbar', async () => {
    mounted()
    await screen.findByText('Summer')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'loose' } })
    expect(screen.getByText('Loose Photos')).toBeInTheDocument()
    expect(screen.queryByText('Summer')).toBeNull()
    expect(screen.queryByRole('heading', { level: 2, name: 'Travel' })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'nothing here' } })
    expect(await screen.findByText('No match here.')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: '' } })

    selectChoice(screen.getByRole('combobox', { name: 'Category' }), 'Travel')
    expect(screen.getByText('Summer')).toBeInTheDocument()
    expect(screen.queryByText('Loose Photos')).toBeNull()

    fireEvent.click(within(screen.getByRole('group', { name: 'Type' })).getByRole('button', { name: 'Video' }))
    await waitFor(() => expect(api.fetchAlbumsFilteredPage).toHaveBeenLastCalledWith(
      { type: 'video', limit: 100, visibility: 'public' }, 'admin-token', expect.any(Object),
    ))
    expect(await screen.findByText('Film')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New album' })).toHaveAttribute('href', '/admin/upload?type=video')
  })

  it('opens the row actions menu with keyboard support and closes it on Escape or outside click', async () => {
    mounted()
    const trigger = await screen.findByRole('button', { name: 'Actions for Summer' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual(['Edit details', 'Add or remove photos', 'Move to Recently deleted'])
    expect(items[0]).toHaveFocus()
    fireEvent.keyDown(items[0], { key: 'ArrowUp' })
    expect(items[2]).toHaveFocus()
    fireEvent.keyDown(items[2], { key: 'Home' })
    expect(items[0]).toHaveFocus()
    fireEvent.keyDown(items[0], { key: 'ArrowDown' })
    expect(items[1]).toHaveFocus()
    fireEvent.keyDown(items[1], { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger).toHaveFocus()

    fireEvent.click(trigger)
    expect(screen.getByRole('menu')).toBeInTheDocument()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('shows Drive backup states and retries a failed backup from the row menu', async () => {
    api.fetchDriveBackupStatus.mockResolvedValue({ items: [
      { albumId: 'photo', status: 'failed', canRetry: true },
      { albumId: 'uncat', status: 'synced' },
    ] })
    api.retryDriveBackup.mockResolvedValue({})
    mounted()
    await screen.findByText('Failed')
    expect(screen.getByText('Synced')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Loose Photos' }))
    expect(screen.queryByRole('menuitem', { name: 'Retry backup' })).toBeNull()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    await chooseAction('Summer', 'Retry backup')
    await waitFor(() => expect(api.retryDriveBackup).toHaveBeenCalledWith('admin-token', 'photo'))
    expect(await screen.findByText('Drive backup queued.')).toBeInTheDocument()
  })

  it('copies a link-only album share link from the row menu', async () => {
    api.fetchAlbumsFilteredPage.mockResolvedValue({ items: [
      { albumId: 'shared', title: 'Shared Set', category: 'Travel', type: 'photo', visibility: 'unlisted', isShared: true, shareCode: 'abc123', createdAt: '2026-06-01T12:00:00.000Z' },
    ], nextCursor: null })
    mounted()
    fireEvent.click(await screen.findByRole('button', { name: 'Link only' }))
    expect(await screen.findByText('Shared Set')).toBeInTheDocument()
    await chooseAction('Shared Set', 'Copy share link')
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${window.location.origin}/sharedalbum/abc123`)
    expect(await screen.findByText('Link copied.')).toBeInTheDocument()

    navigator.clipboard.writeText.mockRejectedValueOnce(new Error('Denied'))
    await chooseAction('Shared Set', 'Copy share link')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Couldn’t copy. Select the link and copy it:')
    expect(within(alert).getByRole('textbox', { name: 'Share link' })).toHaveValue(`${window.location.origin}/sharedalbum/abc123`)
    expect(screen.queryAllByText('Link copied.')).toHaveLength(1)
  })

  it('explains that arranging saves as you go and leaves arrange mode with Done', async () => {
    mounted()
    await screen.findByText('Summer')
    fireEvent.click(screen.getByRole('button', { name: 'Arrange' }))
    expect(screen.getByRole('button', { name: 'Done' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Use the arrows to reorder. Changes save as you go.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Actions for Summer' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByText('Use the arrows to reorder. Changes save as you go.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Expand Travel' }))
    expect(screen.getByRole('button', { name: 'Actions for Summer' })).toBeInTheDocument()
  })
  it('shows the last catalog at once on a revisit, with no loading skeleton', async () => {
    const first = mounted()
    await screen.findByText('Summer')
    await waitFor(() => expect(screen.getByText('Summer').closest('[aria-busy]')).toHaveAttribute('aria-busy', 'false'))
    first.unmount()
    let finish
    api.fetchAlbumsFilteredPage.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    mounted()
    expect(screen.getByText('Summer')).toBeInTheDocument()
    expect(screen.queryByText('Loading albums')).toBeNull()
    await waitFor(() => expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledTimes(2))
    expect(api.fetchAlbumsFilteredPage).toHaveBeenLastCalledWith(expect.any(Object), 'admin-token', expect.objectContaining({ force: false }))
    await act(async () => finish({ items: [{ ...albums[0], title: 'Summer fresh' }], nextCursor: null }))
    expect(await screen.findByText('Summer fresh')).toBeInTheDocument()
    expect(screen.queryByText('Loose Photos')).toBeNull()
  })

  it('checks Drive backups once after every album page has loaded', async () => {
    api.fetchAlbumsFilteredPage
      .mockResolvedValueOnce({ items: [albums[0]], nextCursor: 'next' })
      .mockResolvedValueOnce({ items: [albums[1]], nextCursor: null })
    mounted()
    await screen.findByText('Loose Photos')
    await waitFor(() => expect(api.fetchDriveBackupStatus).toHaveBeenCalledTimes(1))
    expect(api.fetchDriveBackupStatus.mock.calls[0][1]).toEqual(['photo', 'uncat'])
  })

  it('reads type, scope, search, and album from the URL and keeps scope and search there', async () => {
    mounted('/admin/manage?type=photo&scope=unlisted&q=loose')
    await waitFor(() => expect(api.fetchAlbumsFilteredPage).toHaveBeenCalledWith(
      { type: 'photo', limit: 100, visibility: 'unlisted' }, 'admin-token', expect.any(Object),
    ))
    expect(within(screen.getByRole('group', { name: 'Showing' })).getByRole('button', { name: 'Link only' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('loose')
    expect(await screen.findByText('Loose Photos')).toBeInTheDocument()
    expect(screen.queryByText('Summer')).toBeNull()

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'sum' } })
    await waitFor(() => expect(currentSearch().get('q')).toBe('sum'))
    fireEvent.click(screen.getByRole('button', { name: 'Main gallery' }))
    await waitFor(() => expect(currentSearch().has('scope')).toBe(false))
    expect(currentSearch().get('q')).toBe('sum')
    fireEvent.change(screen.getByPlaceholderText('Search clients…'), { target: { value: 'client@' } })
    fireEvent.click(await screen.findByRole('button', { name: 'client@example.com' }))
    await waitFor(() => expect(currentSearch().get('scope')).toBe('client@example.com'))
  })

  it('scrolls to, highlights, and focuses a deep-linked album', async () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    mounted('/admin/manage?album=uncat')
    const row = (await screen.findByText('Loose Photos')).closest('li')
    await waitFor(() => expect(row).toHaveFocus())
    expect(row).toHaveClass('is-highlighted')
    expect(scrollIntoView).toHaveBeenCalled()
    delete Element.prototype.scrollIntoView
  })

  it('says where a deep-linked album lives when it is not in this list', async () => {
    api.fetchAlbumMediaPage.mockResolvedValue({ album: { albumId: 'clip', title: 'Clip', type: 'video', visibility: 'unlisted' }, items: [], nextCursor: null })
    mounted('/admin/manage?album=clip')
    const notice = await screen.findByText('“Clip” isn’t in Main gallery photo albums. It’s in Link only (video).')
    expect(api.fetchAlbumMediaPage).toHaveBeenCalledWith('admin-token', 'clip', { limit: 1 }, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    const link = within(notice.closest('.admin-notice') || document.body).getByRole('link', { name: 'Show it' })
    expect(link.getAttribute('href')).toContain('type=video&scope=unlisted&album=clip')
  })

  it('offers the other type and scopes when a search has no match here', async () => {
    mounted()
    await screen.findByText('Summer')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), { target: { value: 'film' } })
    expect(await screen.findByText('No match here.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try Link only' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try video albums' }))
    await waitFor(() => expect(api.fetchAlbumsFilteredPage).toHaveBeenLastCalledWith(
      { type: 'video', limit: 100, visibility: 'public' }, 'admin-token', expect.any(Object),
    ))
    expect(await screen.findByText('Film')).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('film')
    expect(currentSearch().get('q')).toBe('film')
  })

  it('focuses the search with "/" unless the user is typing or holding a modifier', async () => {
    mounted()
    await screen.findByText('Summer')
    const search = screen.getByRole('searchbox', { name: 'Search' })
    fireEvent.keyDown(document.body, { key: '/', ctrlKey: true })
    expect(search).not.toHaveFocus()
    fireEvent.keyDown(document.body, { key: '/' })
    expect(search).toHaveFocus()
    const clients = screen.getByPlaceholderText('Search clients…')
    clients.focus()
    fireEvent.keyDown(clients, { key: '/' })
    expect(clients).toHaveFocus()
  })

  it('cancels the editor with Escape and asks before discarding unsaved changes', async () => {
    mounted()
    await chooseAction('Summer', 'Edit details')
    fireEvent.keyDown(screen.getByDisplayValue('Summer'), { key: 'Escape' })
    expect(screen.queryByRole('heading', { name: 'Edit details' })).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actions for Summer' })).toHaveFocus())

    // Unchanged: opening another editor needs no question.
    await chooseAction('Summer', 'Edit details')
    await chooseAction('Loose Photos', 'Edit details')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByDisplayValue('Loose Photos')).toBeInTheDocument()

    fireEvent.change(screen.getByDisplayValue('Loose Photos'), { target: { value: 'Loose edit' } })
    await chooseAction('Summer', 'Edit details')
    await answerDialog('Discard changes?', 'Cancel')
    expect(screen.getByDisplayValue('Loose edit')).toBeInTheDocument()
    await chooseAction('Summer', 'Add or remove photos')
    await answerDialog('Discard changes?', 'Discard')
    await waitFor(() => expect(screen.queryByDisplayValue('Loose edit')).toBeNull())
    expect(await screen.findByText('Add more photos')).toBeInTheDocument()
    expect(api.updateAlbum).not.toHaveBeenCalled()
  })

  it('locks the thumbnail sliders while added videos upload', async () => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:film'), revokeObjectURL: vi.fn() })
    let fail
    media.processVideo.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject }))
    const { container } = mounted('/admin/albums?type=video')
    await chooseAction('Film', 'Add or remove videos')
    await screen.findByText('Add more videos')
    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [new File(['film'], 'clip.mp4', { type: 'video/mp4' })] } })
    const range = await screen.findByRole('slider')
    fireEvent.change(range, { target: { value: '4' } })
    expect(range).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }))
    await waitFor(() => expect(media.processVideo).toHaveBeenCalledWith(expect.any(File), 4, expect.anything()))
    expect(range).toBeDisabled()
    await act(async () => fail(new Error('Could not read the video')))
    await waitFor(() => expect(range).toBeEnabled())
  })

  it('guards leaving the page while photos are uploading', async () => {
    media.processImage.mockResolvedValue({ thumbnail: new Blob(['t']), width: 400, height: 300, blurhash: 'hash' })
    api.requestUploadUrls.mockResolvedValue({ uploads: [
      { uploadUrl: 'https://upload.test/raw', key: 'albums/photo/original/new.jpg' },
      { uploadUrl: 'https://upload.test/thumb', key: 'albums/photo/thumbnail/new.jpg' },
    ] })
    let finishUpload
    api.uploadFileToS3.mockImplementation(() => new Promise((resolve) => { finishUpload = resolve }))
    api.addImagesToAlbum.mockResolvedValue({ items: [], album: { ...albums[0], imageCount: 1 } })
    const { container } = mounted()
    await chooseAction('Summer', 'Add or remove photos')
    await screen.findByText('Add more photos')
    expect(pendingWorkMessage()).toBeNull()
    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [new File(['raw'], 'new.jpg', { type: 'image/jpeg' })] } })
    fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }))
    await waitFor(() => expect(pendingWorkMessage()).toBeTruthy())
    api.uploadFileToS3.mockResolvedValue(undefined)
    await act(async () => finishUpload?.())
    await waitFor(() => expect(pendingWorkMessage()).toBeNull())
  })
})
