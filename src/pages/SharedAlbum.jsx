import usePhotoSections from '../hooks/usePhotoSections'
import AlbumPhotoSections from '../components/AlbumPhotoSections'
import usePhotoOriginalRefresh from '../hooks/usePhotoOriginalRefresh'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router'
import { fetchSharedAlbum, requestSharedAlbumZip, requestSharedMediaDownload } from '../utils/api'
import ProgressiveImage from '../components/ProgressiveImage'
import VideoLightbox from '../components/VideoLightbox'
import SecurityCheck from '../components/SecurityCheck'
import {
    mediaFileName,
    mediaId,
    mediaPreviewSrcSet,
    mediaThumbnailUrl,
    resolveMediaDownloadUrl,
    startBrowserDownload,
} from '../utils/mediaUrls'
import { useMediaExpiryRefresh } from '../utils/useMediaExpiryRefresh'
import { reuseOriginalPreviews } from '../utils/originalPreviewReuse'
import { firstRowPhotoCount } from '../utils/photoGrid'
import { pollZipJob } from '../utils/zipDownload'
import AlbumQrCode from '../components/AlbumQrCode'
import AlbumHeader from '../components/AlbumHeader'
import AlbumShareButton from '../components/AlbumShareButton'
import AlbumStats from '../components/AlbumStats'
import ExploreMoreAlbums from '../components/ExploreMoreAlbums'
import { rememberLightboxTrigger } from '../utils/lightboxOrigin'
import PhotoLightbox from '../components/PhotoLightbox'
import { shareUrlForPathPhoto, shareUrlForPathVideo } from '../utils/share'
import { handlePointerTilt } from '../utils/pointerTilt'
import { SecurityCheckError } from '../utils/securityCheck'

export default function SharedAlbum({ theme = 'light' }) {
    const { code } = useParams()
    const navigate = useNavigate()
    const location = useLocation()
    const initialSharedMediaIdRef = useRef((() => {
        const params = new URLSearchParams(location.search)
        return params.get('photo') || params.get('video')
    })())

    const securityCheck = useRef(null)
    // Both remember their code, so a different link never shows them.
    const [opened, setOpened] = useState(null)
    const [failure, setFailure] = useState(null)
    const album = opened && opened.code === code ? opened.album : null
    const error = failure && failure.code === code ? failure : null
    const [openAttempt, setOpenAttempt] = useState(0)
    const [images, setImages] = useState([])
    const [downloading, setDownloading] = useState(false)
    const [inputCode, setInputCode] = useState('')
    const [mediaError, setMediaError] = useState('')
    const [zipError, setZipError] = useState('')
    const [zipStatus, setZipStatus] = useState('')
    const zipControllerRef = useRef(null)
    // Renewing links needs a new security token, so the check is put on the
    // page only for that moment.
    const [renewing, setRenewing] = useState(false)
    const renewalCheck = useRef(null)
    const renewalCheckReady = useRef(null)
    const attachRenewalCheck = useCallback(check => {
        renewalCheck.current = check
        if (check) renewalCheckReady.current?.(check)
    }, [])
    const mediaErrorReported = useRef(false)

    // Lightbox
    const { sections, activeImages, lightboxIndex, openPhoto, resetLightbox, goNext, goPrev, motionOrigin } = usePhotoSections(images, album?.type !== 'video')
    const sharedMediaId = (() => {
        const params = new URLSearchParams(location.search)
        return params.get('photo') || params.get('video')
    })()

    // Open the album for the code in the URL. Every request needs its own
    // purpose-bound security token, which the hidden check supplies.
    useEffect(() => {
        const check = securityCheck.current
        if (!code || !check) return undefined

        const controller = new AbortController()
        const { signal } = controller
        check.run(token => fetchSharedAlbum(code, token, { signal }), signal).then(data => {
            if (signal.aborted) return
            const nextImages = data.images || []
            setOpened({ code, album: data.album || data })
            setImages(nextImages)
            setMediaError('')
            mediaErrorReported.current = false
            if (initialSharedMediaIdRef.current) {
                const requestedIndex = nextImages.findIndex(image => mediaId(image) === initialSharedMediaIdRef.current)
                if (requestedIndex >= 0) openPhoto(nextImages[requestedIndex])
                // The link's photo opens once, not again after the visitor closed it.
                initialSharedMediaIdRef.current = null
            }
        }).catch(err => {
            if (signal.aborted || err?.name === 'AbortError') return
            setFailure({
                code,
                securityCheck: err instanceof SecurityCheckError,
                message: err.message || 'The gallery could not be loaded. Please check your connection or try again later.',
            })
        })
        return () => controller.abort()
    }, [code, openAttempt, openPhoto])

    useEffect(() => () => zipControllerRef.current?.abort(), [])

    const reopenAlbum = useCallback(() => {
        setOpened(null)
        setFailure(null)
        setImages([])
        resetLightbox()
        setOpenAttempt(attempt => attempt + 1)
    }, [resetLightbox])

    // Protected media links expire. Renew them behind the open album, so the
    // visitor keeps their place, the open photo and a playing video.
    const refreshMedia = useCallback(async (reason, { signal } = {}) => {
        try {
            const check = renewalCheck.current || await new Promise(resolve => {
                renewalCheckReady.current = resolve
                setRenewing(true)
            })
            const data = await check.run(token => fetchSharedAlbum(code, token, { signal }), signal)
            if (signal?.aborted) return
            const nextAlbum = data.album || data
            const nextImages = data.images || []
            setOpened({ code, album: nextAlbum })
            setImages(current => reason === 'media-error' ? nextImages
                : reuseOriginalPreviews(current, nextImages, { albumId: nextAlbum.albumId }))
            setMediaError('')
            if (reason !== 'media-error') mediaErrorReported.current = false
        } catch (err) {
            if (signal?.aborted || err?.name === 'AbortError') throw err
            if (err?.status === 404) {
                // Sharing was switched off, so the album must close.
                setOpened(null)
                setImages([])
                resetLightbox()
                setFailure({ code, securityCheck: false, message: err.message })
            } else {
                setMediaError('Some photo links expired and could not be refreshed. Check your connection and try again.')
            }
            // The refresh hook tries again after a failure.
            throw err
        } finally {
            setRenewing(false)
        }
    }, [code, resetLightbox])
    const requestMediaRefresh = useMediaExpiryRefresh(images, refreshMedia)
    // Many photos can fail together, and a missing file fails every time. Ask
    // once, and again only after the links were renewed on schedule.
    const handleMediaError = useCallback(() => {
        if (mediaErrorReported.current) return
        mediaErrorReported.current = true
        void requestMediaRefresh('media-error')
    }, [requestMediaRefresh])
    const { images: lightboxImages, refreshOriginal } = usePhotoOriginalRefresh(activeImages, { albumId: album?.albumId, shareCode: code })

    const handleManualSubmit = (e) => {
        e.preventDefault()
        let val = inputCode.trim()
        if (val) {
            setOpened(null)
            setFailure(null)
            // Handle full URL pastes naturally
            const parts = val.split('/').filter(Boolean)
            if (parts.length > 0) {
                val = parts[parts.length - 1]
            }
            navigate(`/sharedalbum/${val}`)
        }
    }

    // Lightbox navigation
    const closeLightbox = useCallback(() => {
        resetLightbox()
        initialSharedMediaIdRef.current = null
        if (!sharedMediaId) return
        const params = new URLSearchParams(location.search)
        params.delete('photo')
        params.delete('video')
        navigate({ pathname: location.pathname, search: params.toString() ? `?${params}` : '' }, {
            replace: true,
            preventScrollReset: true,
        })
    }, [location.pathname, location.search, navigate, sharedMediaId, resetLightbox])

    const eagerImageCount = firstRowPhotoCount()
    const requestPrintSource = image => requestSharedMediaDownload(code, mediaId(image), { forPrint: true })

    // Download a single image
    const downloadImage = async (e) => {
        e.stopPropagation()
        const img = activeImages[lightboxIndex]
        if (!img) return

        try {
            const downloadUrl = await resolveMediaDownloadUrl(
                () => requestSharedMediaDownload(code, mediaId(img)),
                img,
            )
            startBrowserDownload(downloadUrl, mediaFileName(img, 'photo.jpg'))
        } catch (err) {
            console.error('Download failed:', err)
            alert('The file could not be downloaded. Please try again.')
        }
    }

    // Download all photos or videos in the album as a ZIP file (Using Backend Generator)
    async function downloadAll() {
        if (!images.length || !album || !code) return
        zipControllerRef.current?.abort()
        const controller = new AbortController()
        zipControllerRef.current = controller
        setDownloading(true)
        setZipError('')
        setZipStatus('starting')
        try {
            const url = await pollZipJob({
                jobKey: `shared:${code}`,
                request: ({ signal }) => requestSharedAlbumZip(code, { signal }),
                signal: controller.signal,
                onStatus: setZipStatus,
            })
            startBrowserDownload(url, `${album.title || 'album'}.zip`)
        } catch (err) {
            if (err?.name !== 'AbortError') {
                console.error('ZIP Download failed:', err)
                setZipError(err?.message || 'The ZIP could not be generated. Please try again later.')
            }
        } finally {
            if (zipControllerRef.current === controller) {
                zipControllerRef.current = null
                setDownloading(false)
                setZipStatus('')
            }
        }
    }

    // State 1: The album could not be opened
    if (error) {
        return (
            <div
                className="animate-[fade-in_0.4s_ease-out] linen-shared-gate max-w-md mx-auto px-6 py-24 text-center pt-[112px]"
            >
                <svg className="w-16 h-16 mx-auto text-red-400 mb-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <h1 className="font-serif text-2xl font-semibold text-charcoal mb-3">
                    {error.securityCheck ? 'Gallery Not Opened Yet' : 'Link Invalid'}
                </h1>
                <p className="text-warm-gray mb-8">{error.message}</p>
                {error.securityCheck && (
                    <button
                        onClick={reopenAlbum}
                        className="shared-album-submit mr-3 inline-flex items-center gap-2 px-6 py-2.5 bg-charcoal border border-charcoal rounded-xl text-white font-medium hover:bg-charcoal-light transition-colors"
                    >
                        Try again
                    </button>
                )}
                <button
                    onClick={() => {
                        setFailure(null)
                        navigate('/sharedalbum')
                    }}
                    className="inline-flex items-center gap-2 px-6 py-2.5 bg-white border border-warm-border rounded-xl text-charcoal font-medium hover:bg-cream-dark transition-colors"
                >
                    Try another code
                </button>
            </div>
        )
    }

    // State 2: Enter a code, or wait for the album in the URL to open. Both keep
    // the same security check mounted, so a code typed here uses its token.
    if (!album) {
        return (
            <div
                className="animate-[fade-in_0.4s_ease-out] linen-shared-gate max-w-md mx-auto px-6 py-24 text-center pt-[112px]"
            >
                {code ? (
                    <div role="status" className="flex flex-col items-center py-12">
                        <div className="w-12 h-12 border-4 border-amber border-t-transparent rounded-full animate-spin" aria-hidden="true"></div>
                        <p className="mt-4 text-warm-gray font-medium">Opening gallery…</p>
                    </div>
                ) : (
                    <>
                        <svg className="w-16 h-16 mx-auto text-amber mb-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                        </svg>
                        <h1 className="font-serif text-3xl font-semibold text-charcoal mb-4">View Shared Album</h1>
                        <p className="text-warm-gray mb-8">Enter the unique access code provided to you.</p>

                        <form onSubmit={handleManualSubmit} className="flex flex-col gap-3">
                            <input
                                type="text"
                                placeholder="e.g. xY7bQk9P"
                                value={inputCode}
                                onChange={(e) => setInputCode(e.target.value)}
                                className="w-full px-6 py-4 rounded-xl border border-warm-border bg-charcoal/5 text-charcoal text-center text-xl tracking-widest uppercase focus:outline-none focus:ring-2 focus:ring-amber/40 focus:border-amber transition-all shadow-inner"
                            />
                            <button type="submit" disabled={!inputCode.trim()} className="shared-album-submit w-full py-4 rounded-xl bg-charcoal text-white font-medium hover:bg-charcoal-light transition-colors duration-300 shadow-warm disabled:opacity-50">
                                Access Gallery
                            </button>
                        </form>
                    </>
                )}
                <div className="mt-8">
                    <SecurityCheck ref={securityCheck} theme={theme} action="shared_album" />
                </div>
            </div>
        )
    }

    // State 3: Album Loaded — Render Grid
    return (
        <div
            className="linen-album-page linen-gallery-page max-w-7xl mx-auto px-6 py-12 pt-[100px]"
        >
            <div className="animate-fade-in">
                {/* Album header */}
                <AlbumHeader
                    className="mb-12 flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-warm-gray/10"
                    titleClassName="min-w-0"
                    title={
                        <h1 className="font-serif text-4xl md:text-5xl font-semibold text-charcoal mb-4">
                            {album.title}
                        </h1>
                    }
                    details={<>
                        {album.description && (
                            <p className="text-lg text-warm-gray max-w-2xl leading-relaxed whitespace-pre-wrap">
                                {album.description}
                            </p>
                        )}
                        <p className="text-sm text-warm-gray/70 mt-4 uppercase tracking-wider font-medium">
                            {new Date(album.createdAt).toLocaleDateString('en-US', {
                                year: 'numeric',
                                month: 'long',
                                day: 'numeric',
                            })}
                        </p>
                        {album.type !== 'video' && <AlbumStats images={images} />}
                    </>}
                    actions={
                        <div className="flex flex-col items-stretch gap-3 shrink-0 mb-1">
                            <AlbumShareButton albumTitle={album.title} />
                            <AlbumQrCode
                                albumTitle={album.title}
                                qrCodeUrl={album.qrCodeUrl}
                                onLoadError={handleMediaError}
                            />
                            {images.length > 0 && (
                                <button
                                    onClick={downloadAll}
                                    disabled={downloading}
                                    className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-medium transition-all duration-300 shadow-warm-sm border border-transparent disabled:opacity-70 disabled:cursor-not-allowed bg-amber text-white hover:bg-amber-dark cursor-pointer"
                                >
                                    {downloading ? (
                                        <>
                                            <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                            {zipStatus === 'rate_limited' ? 'Waiting...' : 'Preparing...'}
                                        </>
                                    ) : (
                                        <>
                                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                            </svg>
                                            Download All
                                        </>
                                    )}
                                </button>
                            )}
                        </div>
                    }
                />

                {(mediaError || zipError) && (
                    <div role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                        {mediaError || zipError}
                    </div>
                )}

                {/* Image grid */}
                {album.type !== 'video' ? (
                    <AlbumPhotoSections sections={sections} albumTitle={album.title} onOpen={openPhoto}
                        eagerImageCount={eagerImageCount} onMediaError={handleMediaError} prioritizeViewport />
                ) : (
                    <div data-lightbox-grid className="linen-media-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {images.map((img, index) => {
                            const thumbUrl = mediaThumbnailUrl(img)

                            return (
                                <button
                                    data-camera-cursor="photo"
                                    data-page-scroll-media
                                    type="button"
                                    key={mediaId(img) || index}
                                    className="linen-media-frame group cursor-pointer rounded-xl overflow-hidden shadow-warm-sm hover:shadow-warm-lg transition-all duration-500 aspect-video relative text-left"
                                    data-lightbox-item={mediaId(img)}
                                    onClick={event => {
                                        rememberLightboxTrigger(event.currentTarget, 'video', mediaId(img))
                                        openPhoto(img)
                                    }}
                                    onPointerMove={handlePointerTilt}
                                    onPointerLeave={handlePointerTilt}
                                    aria-label={`Open item ${index + 1} from ${album.title}${img.altText ? ` — ${img.altText}` : ''}`}
                                >
                                    <div
                                        className="w-full h-full relative"
                                    >
                                        <ProgressiveImage
                                            src={thumbUrl}
                                            srcSet={mediaPreviewSrcSet(img) || undefined}
                                            blurhash={img.blurhash}
                                            width={img.width}
                                            height={img.height}
                                            sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                                            alt={img.altText || `Item ${index + 1} from ${album.title}`}
                                            onError={handleMediaError}
                                            className="w-full h-full"
                                        />
                                    </div>
                                    {album.type === 'video' && (
                                        <div className="absolute inset-0 bg-black/20 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                                            <div className="w-16 h-16 rounded-full bg-white/30 backdrop-blur-sm flex items-center justify-center text-white shadow-lg group-hover:scale-110 transition-transform">
                                                <svg className="w-8 h-8 ml-1" fill="currentColor" viewBox="0 0 24 24">
                                                    <path d="M8 5v14l11-7z" />
                                                </svg>
                                            </div>
                                        </div>
                                    )}
                                </button>
                            )
                        })}
                    </div>
                )}

                {/* Empty state */}
                {images.length === 0 && (
                    <div className="text-center py-20 text-warm-gray">
                        <p className="text-lg">No photos in this album yet.</p>
                    </div>
                )}
            </div>

            {renewing && <SecurityCheck ref={attachRenewalCheck} theme={theme} action="shared_album" floating />}

            <ExploreMoreAlbums album={album} mediaType={album.type === 'video' ? 'video' : 'photo'} />

            {lightboxIndex !== null && activeImages[lightboxIndex] && album.type !== 'video' && (
                <PhotoLightbox
                    images={lightboxImages}
                    index={lightboxIndex}
                    motionOrigin={motionOrigin}
                    ariaLabel={`Photo viewer for ${album.title}`}
                    onClose={closeLightbox}
                    onNext={goNext}
                    onPrevious={goPrev}
                    onDownload={downloadImage}
                    requestPrintSource={requestPrintSource}
                    shareTitle={`${album.title} — Ian Truong Photography`}
                    shareUrl={image => shareUrlForPathPhoto(location.pathname, mediaId(image))}
                    onBeforeRefresh={refreshOriginal}
                    onMediaError={handleMediaError}
                />
            )}

            {lightboxIndex !== null && activeImages[lightboxIndex] && album.type === 'video' && (
                <VideoLightbox images={activeImages} index={lightboxIndex} title={album.title} showSingleCount
                    onClose={closeLightbox} onNext={goNext} onPrevious={goPrev} onDownload={downloadImage}
                    onMediaError={requestMediaRefresh} shareUrl={video => shareUrlForPathVideo(location.pathname, mediaId(video))} />
            )}
        </div>
    )
}
