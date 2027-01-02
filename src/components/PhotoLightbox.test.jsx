import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PhotoLightbox from './PhotoLightbox'
import userEvent from '@testing-library/user-event'

vi.mock('../utils/mediaUrls', () => ({
  cdnDomain: 'media.test',
  cdnBase: 'https://media.test',
  mediaBeforeDisplayUrl: image => image?.before?.status === 'ready' ? image.before.url || '' : '',
  mediaBeforeSrcSet: image => (image?.before?.srcSet || []).map(({ url, width }) => `${url} ${width}w`).join(', '),
  mediaDisplayUrl: image => image.url,
  mediaId: image => image.id,
  mediaPreviewSrcSet: () => '',
}))

const landscape = {
  id: 'landscape',
  url: 'https://media.test/landscape.jpg',
  downloadUrl: 'https://media.test/albums/test/original/landscape.jpg',
  thumbnailUrl: 'https://media.test/landscape-thumb.jpg',
  width: 1920,
  height: 1280,
  before: { status: 'pending' },
  exif: {
    model: 'Canon EOS R7',
    lens: 'Sigma 18-50mm F2.8',
    focalLength: '18mm',
    focalRatio: 'f/4',
    shutterSpeed: '1/250s',
    iso: 'ISO 100',
  },
}
const portrait = { ...landscape, id: 'portrait', width: 1280, height: 1920 }
const comparisonPhoto = {
  ...landscape,
  before: {
    status: 'ready',
    url: 'https://media.test/original.jpg?signature=one',
    srcSet: [
      { width: 640, url: 'https://media.test/original-640.jpg?signature=one' },
      { width: 1920, url: 'https://media.test/original-1920.jpg?signature=one' },
    ],
    width: 6000,
    height: 4000,
  },
}

describe('PhotoLightbox', () => {
  it.each([
    '.linen-lightbox-content',
    '.linen-lightbox-media-stage',
    '.linen-lightbox-media',
    '.linen-lightbox-footer',
    '.linen-lightbox-nav',
    '.linen-lightbox-actions',
    '.linen-lightbox-action-buttons',
  ])('closes when clicking blank space in %s', (selector) => {
    const onClose = vi.fn()
    render(<PhotoLightbox images={[landscape, portrait]} index={0} ariaLabel="Viewer" onClose={onClose} />)
    fireEvent.click(document.querySelector(selector))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('keeps the viewer open when clicking a photo or a control icon', () => {
    const onClose = vi.fn()
    const onDownload = vi.fn()
    const onNext = vi.fn()
    render(<PhotoLightbox images={[landscape, portrait]} index={0} ariaLabel="Viewer" onClose={onClose} onDownload={onDownload} onNext={onNext} />)
    const photo = screen.getByAltText(/^Photograph \d/)
    fireEvent.load(photo)
    fireEvent.click(photo)
    expect(screen.getByRole('button', { name: 'Zoom out of photo' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Download photo' }).querySelector('path'))
    fireEvent.click(screen.getByRole('button', { name: 'Next photo' }).querySelector('path'))
    expect(onDownload).toHaveBeenCalledOnce()
    expect(onNext).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('anchors zoom at the clicked detail and resets it when navigating or changing comparison', () => {
    const onClose = vi.fn()
    const props = { images: [comparisonPhoto, portrait], ariaLabel: 'Viewer', onClose }
    const { rerender } = render(<PhotoLightbox {...props} index={0} />)
    const edited = screen.getByAltText(/^Photograph \d/)
    const editedSurface = edited.parentElement
    fireEvent.load(edited)
    const frame = screen.getByRole('button', { name: 'Zoom in on photo' })
    vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 50, width: 800, height: 600 })
    const frameStyle = frame.getAttribute('style')
    const footer = document.querySelector('.linen-lightbox-footer')
    fireEvent.click(frame, { detail: 1, clientX: 700, clientY: 200 })
    expect(editedSurface).toHaveStyle({ transform: 'translate(-112.5%, -37.5%) scale(2.5)' })
    expect(frame).toHaveAttribute('data-camera-cursor', 'native')
    expect(frame).toHaveAttribute('aria-pressed', 'true')
    expect(frame.getAttribute('style')).toBe(frameStyle)
    expect(document.querySelector('.linen-lightbox-footer')).toBe(footer)
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(frame)
    expect(editedSurface).toHaveStyle({ transform: 'translate(0%, 0%) scale(1)' })
    expect(frame).toHaveAttribute('data-camera-cursor', 'zoom-in')

    fireEvent.click(frame, { detail: 1, clientX: 100, clientY: 650 })
    expect(editedSurface).toHaveStyle({ transform: 'translate(0%, -150%) scale(2.5)' })
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    const original = screen.getByAltText(/^Before editing — /)
    const originalSurface = original.parentElement
    fireEvent.load(original)
    expect(editedSurface).toHaveStyle({ transform: 'translate(0%, 0%) scale(1)' })
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in on photo' }))
    expect(original).toHaveAttribute('srcset')
    expect(original).toHaveAttribute('src', comparisonPhoto.before.url)
    expect(originalSurface).toHaveStyle({ transform: 'translate(-75%, -75%) scale(2.5)' })
    fireEvent.click(screen.getByRole('button', { name: 'Show edited photo' }))
    expect(originalSurface).toHaveStyle({ transform: 'translate(0%, 0%) scale(1)' })
    expect(editedSurface).toHaveStyle({ transform: 'translate(0%, 0%) scale(1)' })
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in on photo' }))
    rerender(<PhotoLightbox {...props} index={1} />)
    fireEvent.load(screen.getByAltText(/^Photograph \d/))
    expect(screen.getByAltText(/^Photograph \d/).parentElement).toHaveStyle({ transform: 'translate(0%, 0%) scale(1)' })
    expect(screen.getByRole('button', { name: 'Zoom in on photo' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('supports keyboard zoom at the center only after the photo is ready', async () => {
    const user = userEvent.setup()
    render(<PhotoLightbox images={[landscape]} index={0} ariaLabel="Viewer" onClose={vi.fn()} />)
    const frame = screen.getByRole('button', { name: 'Zoom in on photo' })
    expect(frame).toBeDisabled()
    const photo = screen.getByAltText(/^Photograph \d/)
    fireEvent.load(photo)
    frame.focus()
    await user.keyboard('{Enter}')
    expect(photo.parentElement).toHaveStyle({ transform: 'translate(-75%, -75%) scale(2.5)' })
    await user.keyboard(' ')
    expect(photo.parentElement).toHaveStyle({ transform: 'translate(0%, 0%) scale(1)' })
    expect(frame).toHaveFocus()
  })

  it('pans a focused zoomed photo with arrow keys and resumes navigation after zooming out', async () => {
    const onNext = vi.fn()
    const user = userEvent.setup()
    render(<PhotoLightbox images={[landscape, portrait]} index={0} ariaLabel="Viewer" onClose={vi.fn()} onNext={onNext} />)
    const photo = screen.getByAltText(/^Photograph \d/)
    fireEvent.load(photo)
    screen.getByRole('button', { name: 'Zoom in on photo' }).focus()
    await user.keyboard('{Enter}{ArrowRight}{ArrowDown}')
    expect(photo.parentElement).toHaveStyle({ transform: 'translate(-90%, -90%) scale(2.5)' })
    expect(onNext).not.toHaveBeenCalled()
    await user.keyboard('{Enter}{ArrowRight}')
    expect(onNext).toHaveBeenCalledOnce()
  })

  it('names the manual lens when a camera photo carries no lens tag', () => {
    const manual = { ...landscape, exif: { model: 'Canon EOS R7', shutterSpeed: '1/250s', iso: 'ISO 100' } }
    const { rerender } = render(<PhotoLightbox images={[manual]} index={0} ariaLabel="Photo viewer" onClose={vi.fn()} />)
    expect(document.querySelector('.linen-lightbox-metadata')).toHaveTextContent('Sirui Nightwalker 75mm T1.2')

    const scan = { ...landscape, exif: { shutterSpeed: '1/250s' } }
    rerender(<PhotoLightbox images={[scan]} index={0} ariaLabel="Photo viewer" onClose={vi.fn()} />)
    expect(document.querySelector('.linen-lightbox-metadata')).not.toHaveTextContent('Sirui')
  })

  it('shows the complete safe camera settings and uses one intrinsic media frame', () => {
    const { rerender } = render(
      <PhotoLightbox images={[landscape, portrait]} index={0} ariaLabel="Photo viewer" onClose={vi.fn()} />,
    )
    expect(screen.getByRole('dialog', { name: 'Photo viewer' })).toHaveTextContent('Canon EOS R7')
    expect(document.querySelector('.linen-lightbox-content')).toHaveClass('has-photo-metadata')
    expect(document.querySelector('.linen-lightbox-metadata')).toHaveTextContent('Canon EOS R7')
    const navigation = screen.getByRole('navigation', { name: 'Photo navigation' })
    expect(navigation.children[0]).toHaveAccessibleName('Previous photo')
    expect(navigation.children[1]).toHaveClass('linen-lightbox-metadata')
    expect(navigation.children[2]).toHaveAccessibleName('Next photo')
    expect(screen.getByRole('dialog')).toHaveTextContent('Sigma 18-50mm F2.8')
    expect(screen.getByRole('dialog')).toHaveTextContent('18mm')
    expect(screen.getByRole('dialog')).toHaveTextContent('f/4')
    expect(screen.getByRole('dialog')).toHaveTextContent('1/250s')
    expect(screen.getByRole('dialog')).toHaveTextContent('ISO 100')
    expect(document.querySelector('.linen-lightbox-media')).toHaveStyle({
      gridTemplate: 'minmax(0, 1fr) / minmax(0, 1fr)',
    })
    const landscapePreview = screen.getByAltText(/^Photograph \d/)
    expect(landscapePreview).not.toHaveClass('is-loaded')
    fireEvent.load(landscapePreview)
    expect(landscapePreview).toHaveClass('is-loaded')

    rerender(<PhotoLightbox images={[landscape, portrait]} index={1} ariaLabel="Photo viewer" onClose={vi.fn()} />)
    const fullImage = screen.getByAltText(/^Photograph \d/)
    const outgoingImage = document.querySelector('.linen-lightbox-photo-outgoing')
    expect(outgoingImage).toBeInTheDocument()
    expect(outgoingImage).toHaveAttribute('src', landscape.url)
    expect(fullImage).not.toHaveClass('is-loaded')
    fireEvent.load(fullImage)
    expect(fullImage).toHaveClass('is-loaded')
    expect(fullImage).toHaveAttribute('width', '1280')
    expect(fullImage).toHaveAttribute('height', '1920')
    expect(fullImage).toHaveStyle({
      width: 'auto',
      height: 'auto',
      maxWidth: '100%',
      maxHeight: '100%',
    })
    expect(document.querySelectorAll('.linen-lightbox-media')).toHaveLength(1)
    expect(screen.getByRole('navigation', { name: 'Photo navigation' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close photo viewer' })).toHaveClass('linen-lightbox-close')
    expect(screen.getByRole('dialog')).toHaveClass('bg-charcoal/90')
  })

  it('shows pending and empty states without requiring an active photograph', () => {
    const onRetry = vi.fn()
    const { rerender } = render(
      <PhotoLightbox
        images={[]}
        index={0}
        ariaLabel="Random viewer"
        onClose={vi.fn()}
        loading
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Finding random photos')
    expect(screen.queryByRole('navigation')).toBeNull()

    rerender(
      <PhotoLightbox
        images={[]}
        index={0}
        ariaLabel="Random viewer"
        onClose={vi.fn()}
        emptyMessage="No photographs are available."
        onRetry={onRetry}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('No photographs are available.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('holds the previous photo until the next photo decodes, then starts the fade', () => {
    vi.useFakeTimers()
    const props = { images: [landscape, portrait], ariaLabel: 'Viewer', onClose: vi.fn() }
    const { rerender, unmount } = render(<PhotoLightbox {...props} index={0} />)
    try {
      fireEvent.load(screen.getByAltText(/^Photograph \d/))
      rerender(<PhotoLightbox {...props} index={1} />)
      act(() => vi.advanceTimersByTime(500))
      const outgoing = document.querySelector('.linen-lightbox-photo-frame.is-outgoing')
      expect(outgoing).toBeInTheDocument()
      expect(outgoing).not.toHaveClass('is-fading')
      fireEvent.load(screen.getByAltText(/^Photograph \d/))
      expect(outgoing).toHaveClass('is-fading')
      act(() => vi.advanceTimersByTime(200))
      expect(outgoing).toBeInTheDocument()
      act(() => vi.advanceTimersByTime(200))
      expect(outgoing).not.toBeInTheDocument()
    } finally {
      unmount()
      vi.useRealTimers()
    }
  })

  it('retires the previous photo if the next photo takes too long to load', () => {
    vi.useFakeTimers()
    const props = { images: [landscape, portrait], ariaLabel: 'Viewer', onClose: vi.fn() }
    const { rerender, unmount } = render(<PhotoLightbox {...props} index={0} />)
    try {
      fireEvent.load(screen.getByAltText(/^Photograph \d/))
      rerender(<PhotoLightbox {...props} index={1} />)
      act(() => vi.advanceTimersByTime(700))
      expect(document.querySelector('.linen-lightbox-photo-frame.is-outgoing')).toHaveClass('is-fading')
      act(() => vi.advanceTimersByTime(400))
      expect(document.querySelector('.linen-lightbox-photo-outgoing')).toBeNull()
      expect(document.querySelector('.linen-lightbox-placeholder')).toBeNull()
      expect(screen.getByAltText(/^Photograph \d/)).not.toHaveClass('is-loaded')
      fireEvent.load(screen.getByAltText(/^Photograph \d/))
      expect(screen.getByAltText(/^Photograph \d/)).toHaveClass('is-loaded')
    } finally {
      unmount()
      vi.useRealTimers()
    }
  })

  it('keeps the full fade when navigating quickly between cached photos', () => {
    vi.useFakeTimers()
    const props = { images: [landscape, portrait], ariaLabel: 'Viewer', onClose: vi.fn(), onNext: vi.fn() }
    const { rerender, unmount } = render(<PhotoLightbox {...props} index={0} />)
    try {
      fireEvent.load(screen.getByAltText(/^Photograph \d/))
      fireEvent.click(screen.getByRole('button', { name: 'Next photo' }))
      rerender(<PhotoLightbox {...props} index={1} />)
      fireEvent.load(screen.getByAltText(/^Photograph \d/))
      expect(screen.getByRole('dialog')).not.toHaveClass('linen-photo-rapid', 'linen-photo-cached')
      act(() => vi.advanceTimersByTime(180))
      expect(document.querySelector('.linen-lightbox-photo-outgoing')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Next photo' }))
      rerender(<PhotoLightbox {...props} index={0} />)
      const cachedPhoto = screen.getByAltText(/^Photograph \d/)
      const measure = vi.spyOn(cachedPhoto, 'getBoundingClientRect')
      fireEvent.load(cachedPhoto)
      expect(measure).toHaveBeenCalled()
      expect(screen.getByRole('dialog')).not.toHaveClass('linen-photo-rapid', 'linen-photo-cached')
      act(() => vi.advanceTimersByTime(180))
      expect(document.querySelector('.linen-lightbox-photo-outgoing')).toBeInTheDocument()
      act(() => vi.advanceTimersByTime(240))
      expect(document.querySelector('.linen-lightbox-photo-outgoing')).toBeNull()
    } finally {
      unmount()
      vi.useRealTimers()
    }
  })

  it('keeps up with rapid navigation instead of resurrecting the first photo behind each selection', () => {
    vi.useFakeTimers()
    const photos = Array.from({ length: 5 }, (_, index) => ({ ...landscape, id: `photo-${index}`, url: `https://media.test/${index}.jpg` }))
    const props = { images: photos, ariaLabel: 'Viewer', onClose: vi.fn() }
    const { rerender, unmount } = render(<PhotoLightbox {...props} index={0} />)
    try {
      fireEvent.load(screen.getByAltText(/^Photograph \d/))
      let previous = 0
      for (const index of [1, 2, 3, 4, 0, 4, 3, 2, 1]) {
        rerender(<PhotoLightbox {...props} index={index} />)
        const outgoing = document.querySelectorAll('.linen-lightbox-photo-outgoing')
        expect(outgoing).toHaveLength(1)
        expect(outgoing[0]).toHaveAttribute('src', photos[previous].url)
        fireEvent.load(screen.getByAltText(/^Photograph \d/))
        act(() => vi.advanceTimersByTime(40))
        expect(screen.getByAltText(/^Photograph \d/)).toHaveAttribute('src', photos[index].url)
        expect(document.querySelector('.linen-lightbox-counter')).toHaveTextContent(`${index + 1} / 5`)
        previous = index
      }
      act(() => vi.advanceTimersByTime(400))
      expect(document.querySelector('.linen-lightbox-photo-outgoing')).toBeNull()
    } finally {
      unmount()
      vi.useRealTimers()
    }
  })

  it('keeps the displayed frame when skipping an unloaded photo and ignores its late decode', async () => {
    const photos = [landscape, portrait, { ...landscape, id: 'third' }]
    const props = { images: photos, ariaLabel: 'Viewer', onClose: vi.fn() }
    const { rerender } = render(<PhotoLightbox {...props} index={0} />)
    fireEvent.load(screen.getByAltText(/^Photograph \d/))
    rerender(<PhotoLightbox {...props} index={1} />)
    const slowPhoto = screen.getByAltText(/^Photograph \d/)
    let finishDecode
    slowPhoto.decode = () => new Promise(resolve => { finishDecode = resolve })
    fireEvent.load(slowPhoto)
    const outgoing = document.querySelector('.linen-lightbox-photo-outgoing')
    expect(outgoing).toHaveAttribute('src', landscape.url)
    rerender(<PhotoLightbox {...props} index={2} />)
    expect(document.querySelector('.linen-lightbox-photo-outgoing')).toBe(outgoing)
    rerender(<PhotoLightbox {...props} index={1} />)
    const returnedPhoto = screen.getByAltText(/^Photograph \d/)
    expect(returnedPhoto).not.toBe(slowPhoto)
    await act(async () => { finishDecode() })
    expect(returnedPhoto).not.toHaveClass('is-loaded')
    expect(document.querySelector('.linen-lightbox-photo-outgoing')).toBe(outgoing)
    fireEvent.load(returnedPhoto)
    expect(returnedPhoto).toHaveClass('is-loaded')
  })

  it('supports a single metadata-free photo and reports media errors', () => {
    const onMediaError = vi.fn()
    const image = { ...landscape, exif: undefined }
    render(
      <PhotoLightbox
        images={[image]}
        index={0}
        ariaLabel="Single viewer"
        onClose={vi.fn()}
        onMediaError={onMediaError}
      />,
    )

    expect(screen.queryByRole('navigation')).toBeNull()
    expect(document.querySelector('.linen-lightbox-content')).not.toHaveClass('has-photo-metadata')
    expect(document.querySelector('.linen-lightbox-metadata')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Download photo' })).toBeNull()
    screen.getByAltText(/^Photograph \d/).dispatchEvent(new Event('error'))
    expect(onMediaError).toHaveBeenCalledOnce()
  })

  it('asks for a failed photo twice more, then says so and lets the visitor try again', () => {
    vi.useFakeTimers()
    try {
      const onMediaError = vi.fn()
      const photo = () => screen.getByAltText(/^Photograph \d/)
      render(<PhotoLightbox images={[landscape, portrait]} index={0} ariaLabel="Viewer" onClose={vi.fn()} onMediaError={onMediaError} />)
      const first = photo()
      fireEvent.error(first)
      act(() => vi.advanceTimersByTime(1500))
      const second = photo()
      expect(second).not.toBe(first)
      fireEvent.error(second)
      act(() => vi.advanceTimersByTime(4000))
      const third = photo()
      expect(third).not.toBe(second)
      expect(screen.queryByRole('alert')).toBeNull()
      fireEvent.error(third)
      expect(screen.getByRole('alert')).toHaveTextContent('Photo could not be loaded.')
      expect(onMediaError).toHaveBeenCalledOnce()
      expect(photo()).toHaveAttribute('src', landscape.url)
      act(() => vi.advanceTimersByTime(60_000))
      expect(photo()).toBe(third)

      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      expect(screen.queryByRole('alert')).toBeNull()
      expect(photo()).not.toBe(third)
      fireEvent.load(photo())
      expect(photo()).toHaveClass('is-loaded')
      act(() => vi.advanceTimersByTime(60_000))
      expect(photo()).toHaveClass('is-loaded')
    } finally { vi.useRealTimers() }
  })

  it('asks again when the connection returns and starts clean on another photo', () => {
    vi.useFakeTimers()
    try {
      const props = { images: [landscape, portrait], ariaLabel: 'Viewer', onClose: vi.fn() }
      const photo = () => screen.getByAltText(/^Photograph \d/)
      const fail = () => {
        for (const delay of [1500, 4000, 0]) {
          fireEvent.error(photo())
          act(() => vi.advanceTimersByTime(delay))
        }
      }
      const { rerender } = render(<PhotoLightbox {...props} index={0} />)
      fail()
      expect(screen.getByRole('alert')).toBeInTheDocument()
      act(() => window.dispatchEvent(new Event('online')))
      expect(screen.queryByRole('alert')).toBeNull()

      fireEvent.error(photo())
      rerender(<PhotoLightbox {...props} index={1} />)
      const next = photo()
      act(() => vi.advanceTimersByTime(10_000))
      expect(photo()).toBe(next)
      expect(screen.queryByRole('alert')).toBeNull()
    } finally { vi.useRealTimers() }
  })

  it('offers an external print link only in a public viewer', () => {
    const { rerender } = render(
      <PhotoLightbox
        images={[landscape]}
        index={0}
        ariaLabel="Printable viewer"
        onClose={vi.fn()}
        publicPrint
      />,
    )

    const order = screen.getByRole('link', { name: 'Order a print of this photo' })
    expect(order).toHaveAttribute('target', '_blank')
    expect(order).toHaveAttribute('rel', 'noopener noreferrer')
    expect(new URL(order.href).searchParams.get('import')).toBe(landscape.downloadUrl)

    rerender(
      <PhotoLightbox images={[landscape]} index={0} ariaLabel="Viewer" onClose={vi.fn()} />,
    )
    expect(screen.queryByRole('link', { name: 'Order a print of this photo' })).toBeNull()
  })

  it('presents photo downloads as a labeled action button', () => {
    const onDownload = vi.fn()
    render(
      <PhotoLightbox
        images={[landscape]}
        index={0}
        ariaLabel="Downloadable viewer"
        onClose={vi.fn()}
        onDownload={onDownload}
      />,
    )

    const download = screen.getByRole('button', { name: 'Download photo' })
    expect(download).toHaveTextContent('Download')
    expect(download).toHaveClass('linen-lightbox-download')
    fireEvent.click(download)
    expect(onDownload).toHaveBeenCalledWith(expect.any(Object), landscape, 0)
  })

  it('offers native page sharing before the download action', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    render(
      <PhotoLightbox
        images={[landscape]}
        index={0}
        ariaLabel="Shareable viewer"
        shareTitle="Landscape Album"
        onClose={vi.fn()}
        onDownload={vi.fn()}
      />,
    )

    const actions = document.querySelector('.linen-lightbox-actions')
    const shareButton = screen.getByRole('button', { name: 'Share photo' })
    const downloadButton = screen.getByRole('button', { name: 'Download photo' })
    expect(actions.compareDocumentPosition(shareButton) & Node.DOCUMENT_POSITION_CONTAINED_BY).toBeTruthy()
    expect(shareButton.compareDocumentPosition(downloadButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(shareButton)
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: 'Landscape Album' }))
    delete navigator.share
  })

  it('shares the exact active photograph URL supplied by its gallery', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    render(
      <PhotoLightbox
        images={[landscape, portrait]}
        index={1}
        ariaLabel="Shareable viewer"
        onClose={vi.fn()}
        shareUrl={(image, index) => `https://example.test/album/a1?photo=${image.id}&index=${index}`}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Share photo' }))
    expect(share).toHaveBeenCalledWith(expect.objectContaining({
      url: 'https://example.test/album/a1?photo=portrait&index=1',
    }))
    delete navigator.share
  })

  it('does not expose sharing for a private viewer', () => {
    render(
      <PhotoLightbox
        images={[landscape]}
        index={0}
        ariaLabel="Private viewer"
        onClose={vi.fn()}
        onDownload={vi.fn()}
        canShare={false}
      />,
    )

    expect(screen.queryByRole('button', { name: 'Share photo' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Download photo' })).toBeInTheDocument()
  })

  it('offers comparison immediately before share and loads the complete original only on request', () => {
    render(<PhotoLightbox images={[comparisonPhoto]} index={0} ariaLabel="Viewer" onClose={vi.fn()} />)
    const edited = screen.getByAltText(/^Photograph \d/)
    fireEvent.load(edited)
    const toggle = screen.getByRole('button', { name: 'Show original photo' })
    expect(toggle.nextElementSibling).toBe(screen.getByRole('button', { name: 'Share photo' }))
    expect(screen.queryByAltText(/^Before editing — /)).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('After — Edited')

    fireEvent.click(toggle)
    const original = screen.getByAltText(/^Before editing — /)
    expect(original).toHaveAttribute('src', comparisonPhoto.before.url)
    expect(original).toHaveAttribute('srcset', 'https://media.test/original-640.jpg?signature=one 640w, https://media.test/original-1920.jpg?signature=one 1920w')
    expect(original).toHaveAttribute('width', '6000')
    expect(original).toHaveAttribute('height', '4000')
    expect(original).toHaveClass('object-contain')
    expect(original).toHaveStyle({ width: 'auto', height: 'auto', maxWidth: '100%', maxHeight: '100%', visibility: 'hidden' })
    expect(screen.getByRole('status')).toHaveTextContent('Loading original…')
    expect(edited).toBeVisible()

    fireEvent.load(original)
    expect(original).toBeVisible()
    expect(edited).not.toBeVisible()
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('Before — Camera JPG')

    fireEvent.click(screen.getByRole('button', { name: 'Show edited photo' }))
    expect(edited).toBeVisible()
    expect(screen.getByAltText(/^Before editing — /)).toBe(original)
    expect(original).not.toBeVisible()
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)
    expect(screen.getByAltText(/^Before editing — /)).toBe(original)
    expect(original).toBeVisible()
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
  })

  it('removes a retained original if its signed source changes while showing the edit', () => {
    const props = { index: 0, ariaLabel: 'Viewer', onClose: vi.fn() }
    const { rerender } = render(<PhotoLightbox {...props} images={[comparisonPhoto]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    const original = screen.getByAltText(/^Before editing — /)
    fireEvent.load(original)
    fireEvent.click(screen.getByRole('button', { name: 'Show edited photo' }))
    expect(original.isConnected).toBe(true)
    rerender(<PhotoLightbox {...props} images={[{ ...comparisonPhoto, before: { ...comparisonPhoto.before, url: 'https://media.test/refreshed.jpg', srcSet: [] } }]} />)
    expect(screen.queryByAltText(/^Before editing — /)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    expect(screen.getByAltText(/^Before editing — /)).not.toBe(original)
    expect(screen.getByRole('status')).toHaveTextContent('Loading original…')
  })

  it('keeps the edit visible until the original is decoded and reuses it on later toggles', async () => {
    render(<PhotoLightbox images={[comparisonPhoto]} index={0} ariaLabel="Viewer" onClose={vi.fn()} />)
    const edited = screen.getByAltText(/^Photograph \d/)
    fireEvent.load(edited)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    const original = screen.getByAltText(/^Before editing — /)
    let finishDecode
    original.decode = vi.fn(() => new Promise(resolve => { finishDecode = resolve }))
    fireEvent.load(original)
    expect(original.decode).toHaveBeenCalledOnce()
    expect(edited).toBeVisible()
    expect(original).not.toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Loading original…')
    await act(async () => { finishDecode() })
    expect(original).toBeVisible()
    expect(edited).toHaveClass('is-comparison-hidden')

    fireEvent.click(screen.getByRole('button', { name: 'Show edited photo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    expect(original.decode).toHaveBeenCalledOnce()
    expect(screen.getByAltText(/^Before editing — /)).toBe(original)
  })

  it('does not reveal a late decoded original after cancellation or a source replacement', async () => {
    const props = { index: 0, ariaLabel: 'Viewer', onClose: vi.fn() }
    const { rerender } = render(<PhotoLightbox {...props} images={[comparisonPhoto]} />)
    fireEvent.load(screen.getByAltText(/^Photograph \d/))
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    const original = screen.getByAltText(/^Before editing — /)
    let finishDecode
    original.decode = () => new Promise(resolve => { finishDecode = resolve })
    fireEvent.load(original)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel loading original' }))
    await act(async () => { finishDecode() })
    expect(screen.queryByAltText(/^Before editing — /)).toBeNull()
    expect(screen.getByRole('button', { name: 'Show original photo' })).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    const oldSource = screen.getByAltText(/^Before editing — /)
    oldSource.decode = () => new Promise(resolve => { finishDecode = resolve })
    fireEvent.load(oldSource)
    rerender(<PhotoLightbox {...props} images={[{ ...comparisonPhoto, before: { ...comparisonPhoto.before, url: 'https://media.test/fresh-original.jpg' } }]} />)
    const freshSource = screen.getByAltText(/^Before editing — /)
    await act(async () => { finishDecode() })
    expect(freshSource).not.toBeVisible()
    expect(screen.getByAltText(/^Photograph \d/)).toBeVisible()
  })

  it.each(['reject', 'throw'])('keeps the edit available when original decoding fails with %s', async (failure) => {
    const onBeforeRefresh = vi.fn().mockResolvedValue(undefined)
    render(<PhotoLightbox images={[comparisonPhoto]} index={0} ariaLabel="Viewer" onClose={vi.fn()} onBeforeRefresh={onBeforeRefresh} />)
    fireEvent.load(screen.getByAltText(/^Photograph \d/))
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    const original = screen.getByAltText(/^Before editing — /)
    original.decode = () => {
      if (failure === 'throw') throw new Error('Decode failed')
      return Promise.reject(new Error('Decode failed'))
    }
    await act(async () => { fireEvent.load(original) })
    expect(screen.getByAltText(/^Photograph \d/)).toBeVisible()
    expect(screen.queryByAltText(/^Before editing — /)).toBeNull()
    expect(screen.getByRole('button', { name: 'Retry original' })).toBeInTheDocument()
    expect(onBeforeRefresh).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }), comparisonPhoto, { reason: 'media-error' })
  })

  it('holds the original on screen when returning to an edit that is still decoding', async () => {
    render(<PhotoLightbox images={[comparisonPhoto]} index={0} ariaLabel="Viewer" onClose={vi.fn()} />)
    const edited = screen.getByAltText(/^Photograph \d/)
    let finishDecode
    edited.decode = () => new Promise(resolve => { finishDecode = resolve })
    fireEvent.load(edited)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    const original = screen.getByAltText(/^Before editing — /)
    fireEvent.load(original)
    fireEvent.click(screen.getByRole('button', { name: 'Show edited photo' }))
    expect(original).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Loading edited photo…')
    expect(screen.getByRole('button', { name: 'Cancel loading edited photo' })).toHaveAttribute('aria-pressed', 'true')
    await act(async () => { finishDecode() })
    expect(edited).toBeVisible()
    expect(original).not.toBeVisible()
    expect(screen.getByRole('button', { name: 'Show original photo' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('ignores a stale edit decode when a refreshed URL reuses the current image element', async () => {
    const props = { index: 0, ariaLabel: 'Viewer', onClose: vi.fn() }
    const { rerender } = render(<PhotoLightbox {...props} images={[comparisonPhoto]} />)
    const edited = screen.getByAltText(/^Photograph \d/)
    let finishDecode
    edited.decode = () => new Promise(resolve => { finishDecode = resolve })
    fireEvent.load(edited)
    rerender(<PhotoLightbox {...props} images={[{ ...comparisonPhoto, url: 'https://media.test/fresh-edit.jpg' }]} />)
    expect(screen.getByAltText(/^Photograph \d/)).toBe(edited)
    await act(async () => { finishDecode() })
    expect(edited).not.toHaveClass('is-loaded')
    fireEvent.load(edited)
    await act(async () => { finishDecode() })
    expect(edited).toHaveClass('is-loaded')
  })

  it('resets comparison on navigation, return, and reopen and ignores detached original events', () => {
    const onMediaError = vi.fn()
    const props = { images: [comparisonPhoto, portrait], ariaLabel: 'Viewer', onClose: vi.fn(), onMediaError }
    const { rerender, unmount } = render(<PhotoLightbox {...props} index={0} />)
    fireEvent.load(screen.getByAltText(/^Photograph \d/))
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    const original = screen.getByAltText(/^Before editing — /)
    fireEvent.load(original)

    rerender(<PhotoLightbox {...props} index={1} />)
    expect(screen.queryByAltText(/^Before editing — /)).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('After — Edited')
    fireEvent.load(original)
    fireEvent.error(original)
    expect(onMediaError).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Show original photo' })).toHaveAttribute('aria-pressed', 'false')
    rerender(<PhotoLightbox {...props} index={0} />)
    expect(screen.queryByAltText(/^Before editing — /)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    fireEvent.load(screen.getByAltText(/^Before editing — /))
    unmount()

    render(<PhotoLightbox {...props} index={0} />)
    expect(screen.queryByAltText(/^Before editing — /)).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('After — Edited')
  })

  it('keeps the edit on original failure, refreshes once, and supports an explicit retry', async () => {
    const onMediaError = vi.fn().mockResolvedValue(undefined)
    render(<PhotoLightbox images={[comparisonPhoto]} index={0} ariaLabel="Viewer" onClose={vi.fn()} onMediaError={onMediaError} />)
    const edited = screen.getByAltText(/^Photograph \d/)
    fireEvent.load(edited)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    const original = screen.getByAltText(/^Before editing — /)
    fireEvent.error(original)
    fireEvent.error(original)
    expect(onMediaError).toHaveBeenCalledOnce()
    expect(edited).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Original could not be loaded.')
    expect(screen.queryByAltText(/^Before editing — /)).toBeNull()

    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'Retry original' }))
    expect(onMediaError).toHaveBeenCalledTimes(2)
    const retry = screen.getByAltText(/^Before editing — /)
    expect(retry).not.toBe(original)
    fireEvent.error(retry)
    expect(onMediaError).toHaveBeenCalledTimes(2)
    expect(edited).toBeVisible()
  })

  it('recovers an expired URL when the parent refreshes its before descriptor', () => {
    const props = { index: 0, ariaLabel: 'Viewer', onClose: vi.fn(), onMediaError: vi.fn() }
    const { rerender } = render(<PhotoLightbox {...props} images={[comparisonPhoto]} />)
    fireEvent.load(screen.getByAltText(/^Photograph \d/))
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    const expired = screen.getByAltText(/^Before editing — /)
    fireEvent.error(expired)
    const refreshed = { ...comparisonPhoto, before: { ...comparisonPhoto.before, url: 'https://media.test/original.jpg?signature=two', srcSet: [] } }
    rerender(<PhotoLightbox {...props} images={[refreshed]} />)
    const original = screen.getByAltText(/^Before editing — /)
    expect(original).toHaveAttribute('src', refreshed.before.url)
    expect(screen.getByRole('status')).toHaveTextContent('Loading original…')
    fireEvent.load(expired)
    expect(original).not.toBeVisible()
    fireEvent.load(original)
    expect(original).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Before — Camera JPG')
  })

  it('resolves an open comparison again when a gallery refresh replaces it with an unresolved hint', async () => {
    const onBeforeRefresh = vi.fn().mockResolvedValue(undefined)
    const props = { index: 0, ariaLabel: 'Viewer', onClose: vi.fn(), onBeforeRefresh }
    const { rerender } = render(<PhotoLightbox {...props} images={[comparisonPhoto]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    fireEvent.load(screen.getByAltText(/^Before editing — /))

    const refreshedPhoto = { ...comparisonPhoto, before: { status: 'unresolved' } }
    rerender(<PhotoLightbox {...props} images={[refreshedPhoto]} />)
    expect(onBeforeRefresh).toHaveBeenCalledExactlyOnceWith(undefined, refreshedPhoto, { reason: 'original-status' })
    expect(screen.getByRole('status')).toHaveTextContent('Loading original…')
    await act(async () => {})

    rerender(<PhotoLightbox {...props} images={[{ ...refreshedPhoto }]} />)
    expect(onBeforeRefresh).toHaveBeenCalledOnce()
    rerender(<PhotoLightbox {...props} images={[comparisonPhoto]} />)
    fireEvent.load(screen.getByAltText(/^Before editing — /))
    expect(screen.getByAltText(/^Before editing — /)).toBeVisible()
  })

  it('does not duplicate the first unresolved request or repeatedly retry an unresolved response', async () => {
    const onBeforeRefresh = vi.fn().mockResolvedValue(undefined)
    const photo = { ...landscape, before: { status: 'unresolved' } }
    const props = { index: 0, ariaLabel: 'Viewer', onClose: vi.fn(), onBeforeRefresh }
    const { rerender } = render(<PhotoLightbox {...props} images={[photo]} />)
    expect(onBeforeRefresh).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    await act(async () => {})
    expect(onBeforeRefresh).toHaveBeenCalledOnce()
    rerender(<PhotoLightbox {...props} images={[{ ...photo }]} />)
    await act(async () => {})
    expect(onBeforeRefresh).toHaveBeenCalledOnce()
  })

  it('starts an unresolved lookup on hover or focus and lets the click share it', async () => {
    let finish
    const onBeforeRefresh = vi.fn(() => new Promise(resolve => { finish = resolve }))
    const photo = { ...landscape, before: { status: 'unresolved' } }
    const props = { index: 0, ariaLabel: 'Viewer', onClose: vi.fn(), onBeforeRefresh }
    const first = render(<PhotoLightbox {...props} images={[photo]} />)
    const toggle = screen.getByRole('button', { name: 'Show original photo' })
    fireEvent.pointerEnter(toggle)
    fireEvent.focus(toggle)
    expect(onBeforeRefresh).toHaveBeenCalledOnce()
    expect(onBeforeRefresh).toHaveBeenCalledWith(expect.objectContaining({ type: 'pointerenter' }), photo, { reason: 'original-status' })
    fireEvent.click(toggle)
    expect(onBeforeRefresh).toHaveBeenCalledOnce()
    expect(screen.getByRole('status')).toHaveTextContent('Loading original…')
    await act(async () => finish())
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Cancel loading original' }))
    expect(onBeforeRefresh).toHaveBeenCalledOnce()
    first.unmount()

    // Ready and pending originals are not looked up on intent.
    onBeforeRefresh.mockClear()
    const { rerender } = render(<PhotoLightbox {...props} images={[comparisonPhoto]} />)
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Show original photo' }))
    rerender(<PhotoLightbox {...props} images={[{ ...landscape, before: { status: 'pending' } }]} />)
    fireEvent.focus(screen.getByRole('button', { name: 'Show original photo' }))
    expect(onBeforeRefresh).not.toHaveBeenCalled()
  })

  it.each([false, true])('waits for an obsolete status request before resolving refreshed gallery data (cancelled: %s)', async (cancelled) => {
    let finish
    const onBeforeRefresh = vi.fn()
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockResolvedValue(undefined)
    const props = { index: 0, ariaLabel: 'Viewer', onClose: vi.fn(), onBeforeRefresh }
    const { rerender } = render(<PhotoLightbox {...props} images={[landscape]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    const refreshedPhoto = { ...landscape, before: { status: 'unresolved' } }
    rerender(<PhotoLightbox {...props} images={[refreshedPhoto]} />)
    expect(onBeforeRefresh).toHaveBeenCalledOnce()
    if (cancelled) fireEvent.click(screen.getByRole('button', { name: 'Cancel loading original' }))

    await act(async () => { finish() })
    expect(onBeforeRefresh).toHaveBeenCalledTimes(cancelled ? 1 : 2)
    if (!cancelled) {
      expect(onBeforeRefresh).toHaveBeenLastCalledWith(undefined, refreshedPhoto, { reason: 'original-status' })
    }
  })

  it('checks pending matches on request and shows the required message for a missing original', () => {
    const onMediaError = vi.fn()
    const props = { index: 0, ariaLabel: 'Viewer', onClose: vi.fn(), onBeforeRefresh: onMediaError }
    const { rerender } = render(<PhotoLightbox {...props} images={[landscape]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    expect(screen.getByRole('status')).toHaveTextContent('Preparing original…')
    expect(onMediaError).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
    rerender(<PhotoLightbox {...props} images={[comparisonPhoto]} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading original…')
    expect(screen.getByAltText(/^Before editing — /)).toBeInTheDocument()

    rerender(<PhotoLightbox {...props} images={[{ ...landscape, before: { status: 'unavailable' } }]} />)
    expect(screen.getByRole('status')).toHaveTextContent('Unable to locate original')
    expect(document.querySelector('.linen-lightbox-before-tooltip')).toHaveTextContent('Unable to locate original')
    expect(screen.queryByAltText(/^Before editing — /)).toBeNull()
    expect(screen.getByRole('button', { name: 'Unable to locate original' })).toHaveAttribute('title', 'Unable to locate original')
  })

  it('keeps downloads and print orders tied to the edited photo with explicit labels in before mode', () => {
    const onDownload = vi.fn()
    render(<PhotoLightbox images={[comparisonPhoto]} index={0} ariaLabel="Viewer" onClose={vi.fn()} onDownload={onDownload} publicPrint />)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    fireEvent.load(screen.getByAltText(/^Before editing — /))
    fireEvent.click(screen.getByRole('button', { name: 'Download edited photo' }))
    const order = screen.getByRole('link', { name: 'Order a print of the edited photo' })
    expect(onDownload).toHaveBeenCalledWith(expect.any(Object), comparisonPhoto, 0)
    expect(new URL(order.href).searchParams.get('import')).toBe(comparisonPhoto.downloadUrl)
  })

  it('uses the original-specific refresh callback while routing edited image errors separately', () => {
    const onBeforeRefresh = vi.fn().mockResolvedValue(undefined)
    const onMediaError = vi.fn()
    render(<PhotoLightbox images={[landscape]} index={0} ariaLabel="Viewer" onClose={vi.fn()} onBeforeRefresh={onBeforeRefresh} onMediaError={onMediaError} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    expect(onBeforeRefresh).toHaveBeenCalledWith(expect.any(Object), landscape, { reason: 'original-status' })
    expect(onMediaError).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Cancel loading original' })).toHaveAttribute('aria-busy', 'true')
    fireEvent.error(screen.getByAltText(/^Photograph \d/))
    expect(onMediaError).toHaveBeenCalledOnce()
  })

  it('does not expose original comparison for legacy demo image strings', () => {
    render(<PhotoLightbox images={['https://media.test/demo.jpg']} index={0} ariaLabel="Viewer" onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Show original photo' })).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('marks original load errors and retry clicks as media errors so signed URLs are refreshed', async () => {
    const onBeforeRefresh = vi.fn().mockResolvedValue(undefined)
    render(<PhotoLightbox images={[comparisonPhoto]} index={0} ariaLabel="Viewer" onClose={vi.fn()} onBeforeRefresh={onBeforeRefresh} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    fireEvent.error(screen.getByAltText(/^Before editing — /))
    expect(onBeforeRefresh).toHaveBeenLastCalledWith(expect.any(Object), comparisonPhoto, { reason: 'media-error' })
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'Retry original' }))
    expect(onBeforeRefresh).toHaveBeenCalledTimes(2)
    expect(onBeforeRefresh).toHaveBeenLastCalledWith(expect.any(Object), comparisonPhoto, { reason: 'media-error' })
  })

  it('does not expose original comparison when the API omits its descriptor', () => {
    const onMediaError = vi.fn()
    render(<PhotoLightbox images={[{ ...landscape, before: undefined }]} index={0} ariaLabel="Viewer" onClose={vi.fn()} onMediaError={onMediaError} />)
    expect(screen.queryByRole('button', { name: 'Show original photo' })).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    expect(onMediaError).not.toHaveBeenCalled()
  })

  it('hides a requested comparison and status when refreshed data omits the descriptor', () => {
    const props = { index: 0, ariaLabel: 'Viewer', onClose: vi.fn() }
    const { rerender } = render(<PhotoLightbox {...props} images={[landscape]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    expect(screen.getByRole('status')).toHaveTextContent('Preparing original…')
    rerender(<PhotoLightbox {...props} images={[{ ...landscape, before: undefined }]} />)
    expect(screen.queryByRole('button', { name: 'Show edited photo' })).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByAltText(/^Photograph \d/)).toBeInTheDocument()
  })

  it.each(['pending', 'failed'])('does not send a %s original status to the protected-media error handler', (status) => {
    const onMediaError = vi.fn()
    render(<PhotoLightbox images={[{ ...landscape, before: { status } }]} index={0} ariaLabel="Viewer" onClose={vi.fn()} onMediaError={onMediaError} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    expect(onMediaError).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Retry original' })).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent(status === 'pending' ? 'Preparing original…' : 'Original could not be loaded.')
    if (status === 'failed') {
      fireEvent.click(screen.getByRole('button', { name: 'Show edited photo' }))
      expect(onMediaError).not.toHaveBeenCalled()
      expect(screen.getByRole('button', { name: 'Show original photo' })).toBeInTheDocument()
      expect(document.querySelector('.linen-lightbox-before-tooltip')).toBeNull()
    }
  })

  it('uses one comparison button for failure retry and keeps action text and highlighting stable', async () => {
    const onBeforeRefresh = vi.fn().mockResolvedValue(undefined)
    const props = { index: 0, ariaLabel: 'Viewer', onClose: vi.fn(), onBeforeRefresh, onDownload: vi.fn(), publicPrint: true }
    const { rerender } = render(<PhotoLightbox {...props} images={[comparisonPhoto]} />)
    const toggle = screen.getByRole('button', { name: 'Show original photo' })
    const actionButtons = document.querySelector('.linen-lightbox-action-buttons')
    const actionCount = actionButtons.querySelectorAll('button').length
    const afterWord = toggle.querySelector('[data-label="After"] > span')
    const beforeWord = toggle.querySelector('[data-label="Before"] > span')
    expect(afterWord).toHaveClass('is-active')
    expect(beforeWord).not.toHaveClass('is-active')
    expect(screen.getByRole('status')).toHaveClass('linen-lightbox-before-status')
    expect(document.querySelector('.linen-lightbox-before-retry')).toBeNull()

    fireEvent.click(toggle)
    expect(toggle).toHaveTextContent('Before/After')
    expect(afterWord).toHaveClass('is-active')
    fireEvent.load(screen.getByAltText(/^Before editing — /))
    expect(beforeWord).toHaveClass('is-active')
    expect(afterWord).not.toHaveClass('is-active')
    expect(screen.getByRole('button', { name: 'Download edited photo' })).toHaveTextContent(/^Download$/)
    expect(screen.getByRole('link', { name: 'Order a print of the edited photo' })).toHaveTextContent(/^Order a Print$/)

    rerender(<PhotoLightbox {...props} images={[{ ...comparisonPhoto, before: { status: 'failed' } }]} />)
    expect(screen.getByRole('button', { name: 'Retry original' })).toBe(toggle)
    expect(actionButtons.querySelectorAll('button')).toHaveLength(actionCount)
    fireEvent.click(toggle)
    expect(onBeforeRefresh).toHaveBeenCalledOnce()
    await act(async () => {})
  })

  it('honors original-refresh cooldowns and stops a permanently pending comparison', async () => {
    vi.useFakeTimers()
    try {
      const onBeforeRefresh = vi.fn().mockResolvedValue(undefined)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce({ retryAfterMs: 300_000 })
      const { unmount } = render(<PhotoLightbox images={[landscape]} index={0} ariaLabel="Viewer" onClose={vi.fn()} onBeforeRefresh={onBeforeRefresh} />)
      fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
      expect(onBeforeRefresh).toHaveBeenCalledTimes(2)
      await act(async () => { await vi.advanceTimersByTimeAsync(299_999) })
      expect(onBeforeRefresh).toHaveBeenCalledTimes(2)
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(onBeforeRefresh).toHaveBeenCalledTimes(3)
      await act(async () => { await vi.advanceTimersByTimeAsync(20 * 60_000) })
      const calls = onBeforeRefresh.mock.calls.length
      await act(async () => { await vi.advanceTimersByTimeAsync(60 * 60_000) })
      expect(onBeforeRefresh).toHaveBeenCalledTimes(calls)
      unmount()
    } finally { vi.useRealTimers() }
  })

  it('polls a selected pending original at a bounded rate and stops once its descriptor is ready', async () => {
    vi.useFakeTimers()
    try {
      const onBeforeRefresh = vi.fn().mockResolvedValue(undefined)
      const props = { index: 0, ariaLabel: 'Viewer', onClose: vi.fn(), onBeforeRefresh }
      const { rerender, unmount } = render(<PhotoLightbox {...props} images={[landscape]} />)
      fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
      expect(onBeforeRefresh).toHaveBeenCalledOnce()
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
      expect(onBeforeRefresh).toHaveBeenCalledTimes(4)
      await act(async () => { await vi.advanceTimersByTimeAsync(59_999) })
      expect(onBeforeRefresh).toHaveBeenCalledTimes(4)
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(onBeforeRefresh).toHaveBeenCalledTimes(5)
      rerender(<PhotoLightbox {...props} images={[comparisonPhoto]} />)
      fireEvent.load(screen.getByAltText(/^Before editing — /))
      await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
      expect(onBeforeRefresh).toHaveBeenCalledTimes(5)
      expect(screen.getByRole('button', { name: 'Show edited photo' })).toHaveAttribute('aria-pressed', 'true')
      unmount()
    } finally { vi.useRealTimers() }
  })

  it('does not overlap a slow initial refresh and cancels scheduled checks on navigation and unmount', async () => {
    vi.useFakeTimers()
    try {
      let finish
      const onBeforeRefresh = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue(undefined)
      const props = { images: [landscape, portrait], ariaLabel: 'Viewer', onClose: vi.fn(), onBeforeRefresh }
      const { rerender, unmount } = render(<PhotoLightbox {...props} index={0} />)
      fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
      expect(onBeforeRefresh).toHaveBeenCalledOnce()
      rerender(<PhotoLightbox {...props} index={1} />)
      await act(async () => { finish(); await vi.advanceTimersByTimeAsync(120_000) })
      expect(onBeforeRefresh).toHaveBeenCalledOnce()
      expect(screen.getByRole('button', { name: 'Show original photo' })).toHaveAttribute('aria-pressed', 'false')
      fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
      expect(onBeforeRefresh).toHaveBeenCalledTimes(2)
      unmount()
      await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
      expect(onBeforeRefresh).toHaveBeenCalledTimes(2)
    } finally { vi.useRealTimers() }
  })

  it.each(['selected', 'replaced', 'left', 'unmounted'])('serializes another image retry and discards obsolete queued reads when %s', async (selection) => {
    let finish
    const onBeforeRefresh = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue(undefined)
    const failed = { ...portrait, before: { status: 'failed' } }
    const next = { ...failed, id: 'next' }
    const props = { images: [landscape, failed, next], ariaLabel: 'Viewer', onClose: vi.fn(), onBeforeRefresh }
    const { rerender, unmount } = render(<PhotoLightbox {...props} index={0} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    rerender(<PhotoLightbox {...props} index={1} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Retry original' }))
    expect(onBeforeRefresh).toHaveBeenCalledOnce()

    if (selection === 'replaced') {
      rerender(<PhotoLightbox {...props} index={2} />)
      fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
    } else if (selection === 'left') {
      rerender(<PhotoLightbox {...props} index={0} />)
      rerender(<PhotoLightbox {...props} index={1} />)
    } else if (selection === 'unmounted') unmount()

    await act(async () => { finish() })
    if (selection === 'selected' || selection === 'replaced') {
      expect(onBeforeRefresh).toHaveBeenCalledTimes(2)
      expect(onBeforeRefresh.mock.calls[1][1]).toBe(selection === 'selected' ? failed : next)
      expect(onBeforeRefresh.mock.calls[1][2]).toEqual({ reason: selection === 'selected' ? 'media-error' : 'original-status' })
    } else expect(onBeforeRefresh).toHaveBeenCalledOnce()
    if (selection !== 'unmounted') unmount()
  })

  it('pauses pending checks while hidden and cancels them when the same comparison button is toggled off', async () => {
    vi.useFakeTimers()
    const visibility = vi.spyOn(document, 'visibilityState', 'get')
    try {
      visibility.mockReturnValue('visible')
      const onBeforeRefresh = vi.fn().mockResolvedValue(undefined)
      const { unmount } = render(<PhotoLightbox images={[landscape]} index={0} ariaLabel="Viewer" onClose={vi.fn()} onBeforeRefresh={onBeforeRefresh} />)
      fireEvent.click(screen.getByRole('button', { name: 'Show original photo' }))
      visibility.mockReturnValue('hidden')
      fireEvent(document, new Event('visibilitychange'))
      await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
      expect(onBeforeRefresh).toHaveBeenCalledOnce()
      visibility.mockReturnValue('visible')
      fireEvent(document, new Event('visibilitychange'))
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
      expect(onBeforeRefresh).toHaveBeenCalledTimes(2)
      fireEvent.click(screen.getByRole('button', { name: 'Cancel loading original' }))
      await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
      expect(onBeforeRefresh).toHaveBeenCalledTimes(2)
      unmount()
    } finally { visibility.mockRestore(); vi.useRealTimers() }
  })
})
