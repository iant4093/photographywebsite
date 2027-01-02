import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  fetchSharedAlbum: vi.fn(),
  requestSharedOriginalComparison: vi.fn(),
  fetchAlbumsPage: vi.fn(),
  prefetchPublicAlbum: vi.fn(),
  requestSharedAlbumZip: vi.fn(),
  requestSharedMediaDownload: vi.fn(),
}))
const urls = vi.hoisted(() => ({ resolveMediaDownloadUrl: vi.fn(), startBrowserDownload: vi.fn() }))
const zip = vi.hoisted(() => ({ pollZipJob: vi.fn() }))
const refresh = vi.hoisted(() => ({ callback: null, request: vi.fn() }))

vi.mock('../utils/api', () => api)
vi.mock('../utils/mediaUrls', async (importOriginal) => ({
  ...(await importOriginal()),
  resolveMediaDownloadUrl: urls.resolveMediaDownloadUrl,
  startBrowserDownload: urls.startBrowserDownload,
}))
vi.mock('../utils/zipDownload', () => zip)
vi.mock('../utils/useMediaExpiryRefresh', () => ({
  useMediaExpiryRefresh: (_images, callback) => {
    refresh.callback = callback
    return refresh.request
  },
}))
vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: ({ onSuccess, onExpire, onError, options, scriptOptions }) => <div data-action={options.action}>
    <button onClick={() => onSuccess('verified-token')}>Solve security check</button>
    <button onClick={onExpire}>Expire security check</button>
    <button onClick={onError}>Fail security check</button>
    <button onClick={() => scriptOptions.onError()}>Block security check</button>
  </div>,
}))
vi.mock('../components/ProgressiveImage', () => ({ default: ({ alt, src, srcSet, onError }) => <img alt={alt} src={src} srcSet={srcSet} onError={onError} /> }))
vi.mock('../components/VideoPlayer', () => ({ default: ({ videoInfo, onMediaError }) => <button onClick={onMediaError}>Video {videoInfo.id}</button> }))

import SharedAlbum from './SharedAlbum'
import { clearCatalogSnapshots } from '../utils/catalogState'

function renderShared(path = '/sharedalbum') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/sharedalbum" element={<SharedAlbum />} />
        <Route path="/sharedalbum/:code" element={<SharedAlbum />} />
      </Routes>
    </MemoryRouter>,
  )
}

const photoData = {
  album: { title: 'Shared Photos', description: 'Private gallery', type: 'photo', createdAt: '2026-02-01', qrCodeUrl: 'https://x.test/shared-qr.svg' },
  images: [
    { id: 'p1', url: 'https://x.test/p1-full', thumbnailUrl: 'https://x.test/p1-thumb', width: 2400, height: 1800, exif: { model: 'Camera', lens: 'Lens', focalLength: '35mm', focalRatio: 'f/4', shutterSpeed: '1/250', iso: 'ISO 200' }, previewSrcSet: [{ width: 640, url: 'https://x.test/640' }, { width: 960, url: 'https://x.test/960' }, { width: 1440, url: 'https://x.test/1440' }, { width: 1920, url: 'https://x.test/1920' }] },
    { id: 'p2', url: 'https://x.test/p2-full', thumbnailUrl: 'https://x.test/p2-thumb' },
  ],
}

describe('SharedAlbum access and gallery', () => {
  afterEach(() => clearCatalogSnapshots())

  it('authorizes a print on click with the current share code and selected photo', async () => {
    const popup = { document: document.implementation.createHTMLDocument(), close: vi.fn() }
    const open = vi.spyOn(window, 'open').mockReturnValue(popup)
    const follow = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const printSourceUrl = 'https://media.s3.us-west-2.amazonaws.com/albums/test/original/photo.jpg?X-Amz-Signature=example'
    try {
      api.fetchSharedAlbum.mockResolvedValue({
        ...photoData,
        images: [{ ...photoData.images[0], url: 'https://media.test/albums/test/original/photo.jpg', freshDownloadRequired: true }],
      })
      api.requestSharedMediaDownload.mockResolvedValue({ printSourceUrl })
      renderShared('/sharedalbum/share-code-123?photo=p1')
      fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
      const order = await screen.findByRole('button', { name: 'Order a print of this photo' })
      expect(api.requestSharedMediaDownload).not.toHaveBeenCalled()
      fireEvent.click(order)
      await waitFor(() => expect(follow).toHaveBeenCalledOnce())
      expect(api.requestSharedMediaDownload).toHaveBeenCalledWith('share-code-123', 'p1', { forPrint: true })
      const link = new URL(popup.document.querySelector('a').href)
      expect(link.searchParams.get('import')).toBe(printSourceUrl)
      expect(link.href).not.toContain('share-code-123')
    } finally {
      open.mockRestore()
      follow.mockRestore()
    }
  })

  it('opens shared favorites in their own deck and downloads the correct non-favorite', async () => {
    api.fetchSharedAlbum.mockResolvedValue({ ...photoData, images: [
      { ...photoData.images[0], isFavorite: true }, photoData.images[1],
      { ...photoData.images[0], id: 'p3', isFavorite: true },
    ] })
    renderShared('/sharedalbum/code-1?photo=p3')
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
    expect(await screen.findByText('2 / 2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next photo' }))
    expect(screen.getByText('1 / 2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close photo viewer' }))
    expect(within(screen.getByRole('region', { name: 'Featured photos' })).getAllByRole('button')).toHaveLength(2)
    fireEvent.click(within(screen.getByRole('region', { name: 'All photos' })).getByRole('button'))
    expect(screen.getByText('1 / 1')).toBeInTheDocument()
    fireEvent.click(screen.getByTitle('Download Photo'))
    await waitFor(() => expect(api.requestSharedMediaDownload).toHaveBeenCalledWith('code-1', 'p2'))
  })

  beforeEach(() => {
    vi.clearAllMocks()
    clearCatalogSnapshots()
    window.sessionStorage.clear()
    refresh.callback = null
    api.fetchAlbumsPage.mockReset().mockResolvedValue({ items: [], nextCursor: null })
    api.prefetchPublicAlbum.mockReset().mockResolvedValue({ images: [] })
    api.fetchSharedAlbum.mockResolvedValue(photoData)
    urls.resolveMediaDownloadUrl.mockImplementation((request) => request().then((value) => value.downloadUrl))
    api.requestSharedMediaDownload.mockResolvedValue({ downloadUrl: 'https://x.test/file' })
    zip.pollZipJob.mockResolvedValue('https://x.test/archive')
  })

  it.each(['photo', 'video'])('shows public %s recommendations only after the shared gallery loads', async (mediaType) => {
    api.fetchSharedAlbum.mockResolvedValue({
      ...photoData,
      album: { ...photoData.album, albumId: 'shared-current', type: mediaType, category: 'Travel' },
    })
    api.fetchAlbumsPage.mockResolvedValue({
      items: [
        { albumId: 'public-other', title: 'Public Travel', category: 'Travel', type: mediaType, visibility: 'public', imageCount: 2 },
        { albumId: 'private-other', title: 'Private Travel', category: 'Travel', type: mediaType, visibility: 'private' },
      ],
      nextCursor: null,
    })
    renderShared('/sharedalbum/code-1')
    expect(screen.queryByRole('heading', { name: /Explore more/i })).toBeNull()
    expect(api.fetchAlbumsPage).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Album statistics')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))

    const relatedLink = await screen.findByRole('link', { name: /Public Travel/ })
    if (mediaType === 'photo') {
      const stats = within(screen.getByLabelText('Album statistics'))
      expect(stats.getByText('2')).toBeInTheDocument()
      expect(stats.getByText('Camera')).toBeInTheDocument()
      expect(stats.getByText('Lens (1)')).toBeInTheDocument()
    } else {
      expect(screen.queryByLabelText('Album statistics')).toBeNull()
    }
    expect(relatedLink).toHaveAttribute('href', `/${mediaType === 'video' ? 'video' : 'album'}/public-other`)
    expect(screen.queryByText('Private Travel')).toBeNull()
    expect(api.fetchAlbumsPage).toHaveBeenCalledWith(
      expect.objectContaining({ visibility: 'public', type: mediaType }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
  })

  it('requires verification, accepts a full pasted URL, and fetches with a purpose-bound token', async () => {
    renderShared()
    const submit = screen.getByRole('button', { name: 'Access Gallery' })
    expect(submit).toHaveClass('shared-album-submit')
    expect(submit).toBeDisabled()
    expect(screen.queryByText(/quick check/)).toBeNull()
    fireEvent.change(screen.getByPlaceholderText(/xY7bQk9P/), { target: { value: ' https://site.test/sharedalbum/my-code/ ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Expire security check' }))
    fireEvent.click(screen.getByRole('button', { name: 'Fail security check' }))
    // The code can be submitted before the hidden check has finished.
    expect(screen.getByRole('button', { name: 'Access Gallery' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Access Gallery' }))
    expect(await screen.findByText('Opening gallery…')).toBeInTheDocument()
    expect(api.fetchSharedAlbum).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
    expect(await screen.findByRole('heading', { name: 'Shared Photos' })).toBeInTheDocument()
    expect(api.fetchSharedAlbum).toHaveBeenCalledWith('my-code', 'verified-token', expect.objectContaining({ signal: expect.any(AbortSignal) }))
  })

  it('loads a bookmarked share, navigates the photo lightbox, refreshes, and downloads', async () => {
    renderShared('/sharedalbum/code-1')
    expect(screen.getByRole('status')).toHaveTextContent('Opening gallery…')
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
    await screen.findByRole('heading', { name: 'Shared Photos' })
    const first = screen.getByRole('img', { name: 'Item 1 from Shared Photos' })
    expect(first).toHaveAttribute('srcset')
    fireEvent.error(first)
    expect(refresh.request).toHaveBeenCalledWith('media-error')
    fireEvent.click(first)
    expect(screen.getByRole('img', { name: /^Photograph \d/ })).toHaveAttribute('src', 'https://x.test/p1-full')
    expect(screen.getByRole('img', { name: /^Photograph \d/ })).toHaveClass('linen-lightbox-photo')
    expect(within(screen.getByRole('dialog')).getByText('Camera')).toBeInTheDocument()
    const overlay = screen.getByRole('img', { name: /^Photograph \d/ }).closest('.fixed')
    fireEvent.click(overlay.querySelector('button.absolute.right-4'))
    expect(screen.getByText('2 / 2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('img', { name: /^Photograph \d/ }).closest('.fixed').querySelector('button.absolute.left-4'))
    expect(screen.getByText('1 / 2')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(screen.getByText('2 / 2')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    fireEvent.click(screen.getByTitle('Download Photo'))
    await waitFor(() => expect(api.requestSharedMediaDownload).toHaveBeenCalledWith('code-1', 'p1'))
    expect(urls.startBrowserDownload).toHaveBeenCalledWith('https://x.test/file', 'p1')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('img', { name: /^Photograph \d/ })).toBeNull()
    fireEvent.click(screen.getByRole('img', { name: 'Item 1 from Shared Photos' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close photo viewer' }))
    expect(screen.queryByRole('img', { name: /^Photograph \d/ })).toBeNull()
    fireEvent.click(screen.getByRole('img', { name: 'Item 1 from Shared Photos' }))
    fireEvent.mouseDown(screen.getByRole('dialog', { name: 'Photo viewer for Shared Photos' }))
    expect(screen.queryByRole('img', { name: /^Photograph \d/ })).toBeNull()
  })

  it('opens a shared exact-photo link after verification and returns to the protected album', async () => {
    renderShared('/sharedalbum/code-1?photo=p2')
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
    expect(await screen.findByRole('dialog', { name: 'Photo viewer for Shared Photos' })).toBeInTheDocument()
    expect(screen.getByText('2 / 2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close photo viewer' }))
    expect(screen.queryByRole('dialog', { name: 'Photo viewer for Shared Photos' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Shared Photos' })).toBeInTheDocument()
  })

  async function openShared(path = '/sharedalbum/code-1') {
    const view = renderShared(path)
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
    // An open photo hides the page behind it from assistive technology.
    await screen.findByRole('heading', { name: 'Shared Photos', hidden: true })
    return view
  }

  it('renews expired links behind the open album, keeping the open photo and the page', async () => {
    await openShared('/sharedalbum/code-1?photo=p2')
    expect(screen.getByText('2 / 2')).toBeInTheDocument()
    // The check is only on the page while links are being renewed.
    expect(screen.queryByText('Solve security check')).toBeNull()
    let renewed
    act(() => { renewed = refresh.callback('expiry', { signal: new AbortController().signal }) })
    const check = await screen.findByText('Solve security check')
    expect(screen.queryByText('Opening gallery…')).toBeNull()
    expect(screen.getByText('2 / 2')).toBeInTheDocument()
    api.fetchSharedAlbum.mockResolvedValueOnce({
      ...photoData, images: photoData.images.map(image => ({ ...image, url: `${image.url}?fresh` })),
    })
    await act(async () => { fireEvent.click(check); await renewed })
    expect(api.fetchSharedAlbum).toHaveBeenCalledTimes(2)
    expect(api.fetchSharedAlbum).toHaveBeenLastCalledWith('code-1', 'verified-token', expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(screen.getByAltText(/^Photograph \d/)).toHaveAttribute('src', 'https://x.test/p2-full?fresh')
    expect(screen.queryByText('Solve security check')).toBeNull()

    // A photo from the link stays closed once the visitor closed it.
    fireEvent.click(screen.getByRole('button', { name: 'Close photo viewer' }))
    act(() => { renewed = refresh.callback('expiry', { signal: new AbortController().signal }) })
    await act(async () => { fireEvent.click(await screen.findByText('Solve security check')); await renewed })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the album when links cannot be renewed, and can try again', async () => {
    await openShared()
    for (const outcome of [new Error('offline'), photoData]) {
      if (outcome instanceof Error) api.fetchSharedAlbum.mockRejectedValueOnce(outcome)
      let attempt
      act(() => { attempt = refresh.callback('expiry', { signal: new AbortController().signal }).catch(error => error) })
      await act(async () => { fireEvent.click(await screen.findByText('Solve security check')); await attempt })
      expect(await attempt).toBe(outcome instanceof Error ? outcome : undefined)
      expect(screen.getByRole('heading', { name: 'Shared Photos' })).toBeInTheDocument()
      if (outcome instanceof Error) expect(screen.getByRole('alert')).toHaveTextContent('could not be refreshed')
      else expect(screen.queryByRole('alert')).toBeNull()
    }
  })

  it('closes the album when sharing was switched off', async () => {
    await openShared()
    api.fetchSharedAlbum.mockRejectedValueOnce(Object.assign(new Error('Shared album not found'), { status: 404 }))
    let attempt
    act(() => { attempt = refresh.callback('expiry', { signal: new AbortController().signal }).catch(() => {}) })
    await act(async () => { fireEvent.click(await screen.findByText('Solve security check')); await attempt })
    expect(screen.getByRole('heading', { name: 'Link Invalid' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Shared Photos' })).toBeNull()
  })

  it('stops asking for new links only once they have come', async () => {
    await openShared()
    const fail = () => { for (const photo of screen.getAllByRole('img', { name: /^Item/ })) fireEvent.error(photo) }
    const renew = async (reason) => {
      let attempt
      act(() => { attempt = refresh.callback(reason, { signal: new AbortController().signal }).catch(() => {}) })
      await act(async () => { fireEvent.click(await screen.findByText('Solve security check')); await attempt })
    }
    fail()
    expect(refresh.request).toHaveBeenCalledWith('media-error')
    // A failed renewal on a weak signal must not be the last one.
    api.fetchSharedAlbum.mockRejectedValueOnce(new Error('offline'))
    await renew('media-error')
    refresh.request.mockClear()
    fail()
    expect(refresh.request).toHaveBeenCalled()
    // With new links in hand, a photo that still fails is missing.
    await renew('media-error')
    refresh.request.mockClear()
    fail()
    expect(refresh.request).not.toHaveBeenCalled()
    // Links that could not be renewed on schedule make every photo fail.
    api.fetchSharedAlbum.mockRejectedValueOnce(new Error('offline'))
    await renew('expiry')
    fail()
    expect(refresh.request).toHaveBeenCalled()
    await renew('media-error')
    await renew('expiry')
    refresh.request.mockClear()
    fail()
    expect(refresh.request).toHaveBeenCalled()
  })

  it('checks one original with the share grant while retaining verification and selection', async () => {
    api.requestSharedOriginalComparison.mockResolvedValueOnce({ before: { status: 'pending' } })
    api.fetchSharedAlbum.mockResolvedValueOnce({
      ...photoData,
      images: photoData.images.map(image => ({ ...image, before: { status: 'unresolved' } })),
    })
    renderShared('/sharedalbum/code-1?photo=p2')
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
    await screen.findByRole('dialog', { name: 'Photo viewer for Shared Photos' })
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    await waitFor(() => expect(api.requestSharedOriginalComparison).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Preparing original…'))
    expect(api.requestSharedOriginalComparison).toHaveBeenCalledWith('code-1', 'p2', { signal: expect.any(AbortSignal) })
    expect(screen.getByText('2 / 2')).toBeInTheDocument()
    expect(screen.getByAltText(/^Photograph \d/)).toHaveAttribute('src', 'https://x.test/p2-full')
    expect(screen.queryByText('Opening gallery…')).toBeNull()
    expect(refresh.request).not.toHaveBeenCalled()
    expect(api.fetchSharedAlbum).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Previous photo' }))
    expect(screen.getByText('1 / 2')).toBeInTheDocument()
  })

  it('downloads a ZIP with rate-limit state and reports worker errors', async () => {
    let finish
    zip.pollZipJob.mockImplementation(({ onStatus }) => {
      onStatus('rate_limited')
      return new Promise((resolve) => { finish = resolve })
    })
    renderShared('/sharedalbum/code-1')
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Download All' }))
    expect(await screen.findByRole('button', { name: 'Waiting...' })).toBeDisabled()
    await act(async () => finish('https://x.test/shared.zip'))
    expect(urls.startBrowserDownload).toHaveBeenCalledWith('https://x.test/shared.zip', 'Shared Photos.zip')

    vi.spyOn(console, 'error').mockImplementation(() => {})
    zip.pollZipJob.mockRejectedValueOnce(new Error('ZIP failed'))
    fireEvent.click(screen.getByRole('button', { name: 'Download All' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('ZIP failed')
  })

  it('shows the protected QR action above the ZIP action', async () => {
    renderShared('/sharedalbum/code-1')
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
    const qr = await screen.findByRole('button', { name: 'Show QR code for Shared Photos' })
    const download = screen.getByRole('button', { name: 'Download All' })
    expect(qr.compareDocumentPosition(download) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(qr)
    expect(screen.getByRole('img', { name: 'QR code linking to Shared Photos' })).toHaveAttribute('src', 'https://x.test/shared-qr.svg')
  })

  it('handles security-widget and album errors and returns to code entry', async () => {
    renderShared('/sharedalbum/bad')
    fireEvent.click(screen.getByRole('button', { name: 'Block security check' }))
    expect(await screen.findByRole('heading', { name: 'Gallery Not Opened Yet' })).toBeInTheDocument()
    expect(screen.getByText(/security check couldn’t load/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText('Opening gallery…')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Block security check' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Try another code' }))
    expect(screen.getByRole('heading', { name: 'View Shared Album' })).toBeInTheDocument()

    api.fetchSharedAlbum.mockRejectedValueOnce(new Error('Invalid share code'))
    fireEvent.change(screen.getByPlaceholderText(/xY7bQk9P/), { target: { value: 'bad' } })
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
    fireEvent.click(screen.getByRole('button', { name: 'Access Gallery' }))
    expect(await screen.findByRole('heading', { name: 'Link Invalid' })).toBeInTheDocument()
    expect(screen.getByText('Invalid share code')).toBeInTheDocument()
  })

  it('shares exact videos from link-only albums, closes them accessibly, and shows empty albums', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    api.fetchSharedAlbum.mockResolvedValueOnce({
      album: { title: 'Shared Video', type: 'video', createdAt: '2026-01-01' },
      images: [
        { id: 'v1', thumbnailUrl: 'thumb-1', url: 'video-1' },
        { id: 'v2', thumbnailUrl: 'thumb-2', url: 'video-2' },
      ],
    })
    const first = renderShared('/sharedalbum/video?video=v2')
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
    expect(await screen.findByText('Video v2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Share video' }))
    await waitFor(() => expect(share).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Shared Video — Ian Truong Photography',
      url: 'http://localhost:3000/sharedalbum/video?video=v2',
    })))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByText('Video v2')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Download All' }))
    await waitFor(() => expect(urls.startBrowserDownload).toHaveBeenCalledWith('https://x.test/archive', 'Shared Video.zip'))
    expect(zip.pollZipJob).toHaveBeenCalledWith(expect.objectContaining({ jobKey: 'shared:video' }))
    first.unmount()
    delete navigator.share

    api.fetchSharedAlbum.mockResolvedValueOnce({ album: { title: 'Empty', type: 'photo', createdAt: '2026-01-01' }, images: [] })
    renderShared('/sharedalbum/empty')
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
    expect(await screen.findByText('No photos in this album yet.')).toBeInTheDocument()
  })

  it('alerts on an individual download failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(window, 'alert').mockImplementation(() => {})
    urls.resolveMediaDownloadUrl.mockRejectedValueOnce(new Error('download'))
    renderShared('/sharedalbum/code-1')
    fireEvent.click(screen.getByRole('button', { name: 'Solve security check' }))
    fireEvent.click(await screen.findByRole('img', { name: 'Item 1 from Shared Photos' }))
    fireEvent.click(screen.getByTitle('Download Photo'))
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith(expect.stringContaining('file could not be downloaded')))
  })
})
