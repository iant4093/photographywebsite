import usePhotoSections from '../hooks/usePhotoSections'
import AlbumPhotoSections from '../components/AlbumPhotoSections'
import usePhotoOriginalRefresh from '../hooks/usePhotoOriginalRefresh'
import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useAuth } from '../context/auth'
import { fetchAlbumsFiltered, fetchAlbum, requestAlbumMediaDownload, requestAlbumZip } from '../utils/api'
import { combineSignals } from '../utils/combineSignals'
import PrivateAlbumCatalog from '../components/PrivateAlbumCatalog'
import SkeletonGrid from '../components/SkeletonGrid'
import { saveVerticalScroll } from '../utils/scroll'
import {
    mediaFileName,
    mediaId,
    resolveMediaDownloadUrl,
    startBrowserDownload,
} from '../utils/mediaUrls'
import { useMediaExpiryRefresh } from '../utils/useMediaExpiryRefresh'
import { reuseOriginalPreviews } from '../utils/originalPreviewReuse'
import { pollZipJob } from '../utils/zipDownload'
import AlbumHeader from '../components/AlbumHeader'
import AlbumStats from '../components/AlbumStats'
import AlbumQrCode from '../components/AlbumQrCode'
import PhotoLightbox from '../components/PhotoLightbox'
import { albumPath } from '../utils/albumRoutes'
import { firstRowPhotoCount } from '../utils/photoGrid'

// User dashboard — shows only their private albums with download capability
function UserDashboard() {
    const { userEmail, getIdToken } = useAuth()
    const location = useLocation()
    const navigate = useNavigate()

    const [albums, setAlbums] = useState([])
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState('')
    const [mediaError, setMediaError] = useState('')

    // Selected album for viewing images
    const [selectedAlbum, setSelectedAlbum] = useState(null)
    const [images, setImages] = useState([])
    const [loadingImages, setLoadingImages] = useState(false)
    const [downloading, setDownloading] = useState(false)
    const [zipError, setZipError] = useState('')
    const [zipStatus, setZipStatus] = useState('')
    const zipControllerRef = useRef(null)
    const selectedImageScopeRef = useRef(null)

    // Each photo section owns its lightbox navigation.
    const { sections, activeImages, lightboxIndex, openPhoto, resetLightbox, goNext, goPrev, motionOrigin } = usePhotoSections(images)

    // Save scroll position before entering an album detail view
    const savedScrollY = useRef(0)
    useLayoutEffect(() => {
        if (selectedAlbum) window.scrollTo({ top: 0, behavior: 'instant' })
    }, [selectedAlbum])

    const loadAlbums = useCallback(async ({ signal, background = false } = {}) => {
        if (!userEmail) return []
        await Promise.resolve()
        if (!background) setLoading(true)
        try {
            const token = await getIdToken()
            const data = await fetchAlbumsFiltered(
                { visibility: 'private' },
                token,
                { signal, force: background }
            )
            if (signal?.aborted) return []
            const owner = userEmail.trim().toLowerCase()
            const ownedAlbums = data.filter(
                album => !album.ownerEmail
                    || String(album.ownerEmail).trim().toLowerCase() === owner,
            )
            setAlbums(ownedAlbums)
            setLoadError('')
            setMediaError('')
            return ownedAlbums
        } catch (error) {
            if (signal?.aborted) return []
            if (error?.name !== 'AbortError') {
                if (background) setMediaError('Album covers expired and could not be refreshed. Check your connection and try again.')
                else {
                    setAlbums([])
                    setLoadError('Your albums could not be loaded. Please try again.')
                }
            }
            throw error
        } finally {
            if (!background && !signal?.aborted) setLoading(false)
        }
    }, [getIdToken, userEmail])

    // Fetch user's albums on mount.
    useEffect(() => {
        if (!userEmail) return undefined
        const controller = new AbortController()
        Promise.resolve()
            .then(() => loadAlbums({ signal: controller.signal }))
            .catch(() => {})
        return () => controller.abort()
    }, [loadAlbums, userEmail])

    useEffect(() => () => zipControllerRef.current?.abort(), [])

    const refreshAlbumCovers = useCallback(
        (_reason, { signal } = {}) => loadAlbums({ signal, background: true }),
        [loadAlbums],
    )
    const requestCoverRefresh = useMediaExpiryRefresh(albums, refreshAlbumCovers)

    // Reset to albums list when navigating to this page (e.g. clicking Dashboard in nav)
    useEffect(() => {
        selectedImageScopeRef.current?.controller.abort()
        selectedImageScopeRef.current = null
        const frame = requestAnimationFrame(() => {
            setSelectedAlbum(null)
            setImages([])
            resetLightbox()
            setLoadingImages(false)
        })
        return () => {
            cancelAnimationFrame(frame)
            selectedImageScopeRef.current?.controller.abort()
            selectedImageScopeRef.current = null
        }
    }, [location.key, userEmail, resetLightbox])

    const loadSelectedImages = useCallback(async (album, { background = false, reuseOriginals = true, signal: refreshSignal } = {}) => {
        if (!album) return []
        const scope = selectedImageScopeRef.current
        if (!scope || scope.albumId !== album.albumId || scope.controller.signal.aborted) return []
        const { signal, dispose } = combineSignals(refreshSignal, scope.controller.signal)
        if (!background) setLoadingImages(true)
        try {
            const token = await getIdToken()
            if (signal.aborted) return []
            const data = await fetchAlbum(album.albumId, token, { signal, force: background })
            if (signal.aborted) return []
            const nextImages = data.images || []
            setImages(current => background && reuseOriginals
                ? reuseOriginalPreviews(current, nextImages, { albumId: album.albumId }) : nextImages)
            setMediaError('')
            return data.images || []
        } catch (err) {
            if (signal.aborted) return []
            if (err?.name !== 'AbortError') {
                console.error('Failed to load images:', err)
                setMediaError(background
                    ? 'Some photo links expired and could not be refreshed. Check your connection and try again.'
                    : 'The photos in this album could not be loaded. Please try again.')
            }
            throw err
        } finally {
            dispose()
            if (!background && !signal.aborted) setLoadingImages(false)
        }
    }, [getIdToken])

    const refreshSelectedMedia = useCallback(
        (reason, { signal } = {}) => selectedAlbum ? loadSelectedImages(selectedAlbum, { signal, background: true, reuseOriginals: reason !== 'media-error' }) : Promise.resolve(),
        [loadSelectedImages, selectedAlbum],
    )
    const requestSelectedRefresh = useMediaExpiryRefresh(images, refreshSelectedMedia)
    // One function for every draw, so a tap does not redraw the whole grid.
    const handleMediaError = useCallback(() => requestSelectedRefresh('media-error'), [requestSelectedRefresh])
    const eagerImageCount = firstRowPhotoCount()
    const { images: lightboxImages, refreshOriginal } = usePhotoOriginalRefresh(activeImages, { albumId: selectedAlbum?.albumId, getIdToken })

    // Open photo album to view images inline
    async function openAlbum(album, { randomPhoto = false, origin } = {}) {
        savedScrollY.current = window.scrollY
        selectedImageScopeRef.current?.controller.abort()
        selectedImageScopeRef.current = null

        if (album.type === 'video') {
            const isSingleVideo = album.imageCount === 1
            saveVerticalScroll(location.pathname)
            navigate(albumPath(album, { play: isSingleVideo }))
            return
        }

        selectedImageScopeRef.current = { albumId: album.albumId, controller: new AbortController() }
        setSelectedAlbum(album)
        setImages([])
        resetLightbox()
        setMediaError('')
        setZipError('')
        const loadedImages = await loadSelectedImages(album).catch(() => [])
        if (randomPhoto && loadedImages.length && selectedImageScopeRef.current?.albumId === album.albumId) {
            openPhoto(loadedImages[Math.floor(Math.random() * loadedImages.length)], origin)
        }
    }

    // Download all photos in the album as a ZIP file (Using Backend Generator)
    async function downloadAll() {
        if (!images.length || !selectedAlbum) return
        zipControllerRef.current?.abort()
        const controller = new AbortController()
        zipControllerRef.current = controller
        setDownloading(true)
        setZipError('')
        setZipStatus('starting')
        try {
            const token = await getIdToken()
            const url = await pollZipJob({
                jobKey: `album:${selectedAlbum.albumId}`,
                request: ({ signal }) => requestAlbumZip(selectedAlbum.albumId, token, { signal }),
                signal: controller.signal,
                onStatus: setZipStatus,
            })
            startBrowserDownload(url, `${selectedAlbum.title || 'album'}.zip`)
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

    const closeLightbox = resetLightbox

    const requestPrintSource = async image => requestAlbumMediaDownload(
        selectedAlbum.albumId, mediaId(image), await getIdToken(), { forPrint: true },
    )

    // Download current lightbox image
    const downloadImage = async (e) => {
        e.stopPropagation()
        const img = activeImages[lightboxIndex]
        if (!img) return

        try {
            const token = await getIdToken()
            const downloadUrl = await resolveMediaDownloadUrl(
                () => requestAlbumMediaDownload(
                    selectedAlbum.albumId,
                    mediaId(img),
                    token,
                ),
                img,
            )
            startBrowserDownload(downloadUrl, mediaFileName(img, 'photo.jpg'))
        } catch (err) {
            console.error('Download failed:', err)
            alert('The photo could not be downloaded. Please try again.')
        }
    }

    const photoAlbums = useMemo(() => albums.filter(a => a.type !== 'video'), [albums]);
    const videoAlbums = useMemo(() => albums.filter(a => a.type === 'video'), [albums]);

    const backToAlbums = () => {
        selectedImageScopeRef.current?.controller.abort()
        selectedImageScopeRef.current = null
        setSelectedAlbum(null)
        setImages([])
        resetLightbox()
        setLoadingImages(false)
        requestAnimationFrame(() => window.scrollTo({ top: savedScrollY.current, behavior: 'instant' }))
    }

    // Same frame as the home page catalog and the public album page, so a
    // client's gallery reads as part of the site rather than a separate app.
    return (
        <div
            aria-busy={loading || loadingImages}
            className="linen-user-dashboard flex-1 bg-cream animate-fade-in"
        >
            <div className="max-w-7xl mx-auto px-6 pt-[88px] md:pt-[104px] pb-16 md:pb-24">
                {selectedAlbum ? (
                    <div data-inline-album className="linen-album-page linen-gallery-page linen-gallery-page-embedded animate-fade-in pt-8 md:pt-12">
                        <button
                            data-inline-album-back
                            onClick={backToAlbums}
                            className="linen-gallery-back inline-flex items-center gap-2 text-sm font-medium text-warm-gray hover:text-amber transition-colors duration-200 mb-8 cursor-pointer"
                        >
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                            </svg>
                            Back to Albums
                        </button>

                        <AlbumHeader
                            className="mb-12 flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-warm-gray/10"
                            titleClassName="min-w-0"
                            title={
                                <h1 className="font-serif text-4xl md:text-5xl font-semibold text-charcoal mb-4 w-fit">{selectedAlbum.title}</h1>
                            }
                            details={<>
                                {selectedAlbum.description && (
                                    <p className="text-lg text-warm-gray max-w-2xl leading-relaxed whitespace-pre-wrap">{selectedAlbum.description}</p>
                                )}
                                {selectedAlbum.createdAt && !Number.isNaN(Date.parse(selectedAlbum.createdAt)) && (
                                    <p className="text-sm text-warm-gray/70 mt-4 uppercase tracking-wider font-medium">
                                        {new Date(selectedAlbum.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}
                                    </p>
                                )}
                                {!loadingImages && <AlbumStats images={images} />}
                            </>}
                            actions={
                                <div className="flex flex-col items-stretch gap-3 shrink-0 mb-1">
                                    <AlbumQrCode albumTitle={selectedAlbum.title} qrCodeUrl={selectedAlbum.qrCodeUrl} />
                                    <button
                                        onClick={downloadAll}
                                        disabled={downloading || !images.length}
                                        className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-medium transition-all duration-300 shadow-warm-sm border border-transparent disabled:opacity-70 disabled:cursor-not-allowed bg-amber text-white hover:bg-amber-dark hover:scale-105 active:scale-95 cursor-pointer"
                                    >
                                        {downloading ? (
                                            <>
                                                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                {zipStatus === 'rate_limited' ? 'Waiting…' : 'Preparing…'}
                                            </>
                                        ) : (
                                            <>
                                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                                </svg>
                                                Download All
                                            </>
                                        )}
                                    </button>
                                </div>
                            }
                        />

                        {(mediaError || zipError) && (
                            <div role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                                {mediaError || zipError}
                            </div>
                        )}

                        {loadingImages ? (
                            <div className="flex justify-center py-20">
                                <div className="w-10 h-10 border-3 border-amber border-t-transparent rounded-full animate-spin" />
                            </div>
                        ) : (
                            <div className="mb-12">
                                <AlbumPhotoSections sections={sections} albumTitle={selectedAlbum.title} onOpen={openPhoto} itemLabel="Photo"
                                    eagerImageCount={eagerImageCount} onMediaError={handleMediaError} prioritizeViewport />
                                {images.length === 0 && (
                                    <div className="text-center py-20 text-warm-gray"><p className="text-lg">No photos in this album yet.</p></div>
                                )}
                            </div>
                        )}
                    </div>
                ) : loading ? (
                    <div className="pt-10 md:pt-14" data-route-loading>
                        <SkeletonGrid count={6} type="photo" />
                    </div>
                ) : albums.length === 0 ? (
                    <div className="pt-10 md:pt-14">
                        <div className="linen-section-heading linen-section-heading-no-index mb-14">
                            <h1 className="col-start-2 max-[720px]:col-start-1 font-serif text-4xl md:text-5xl font-normal text-charcoal inline-block">Your Photos</h1>
                        </div>
                        <div className="text-center py-12 text-warm-gray">
                            <p className="text-lg">{loadError || 'No photos or videos available yet.'}</p>
                            {!loadError && <p className="text-sm mt-1 text-warm-gray/80">Check back soon!</p>}
                        </div>
                    </div>
                ) : (
                    <div className="pt-10 md:pt-14 flex flex-col gap-8">
                        {photoAlbums.length > 0 && (
                            <PrivateAlbumCatalog albums={photoAlbums} mediaType="photo" title="Your Photos" headingLevel={1}
                                onOpen={openAlbum} onMediaError={() => requestCoverRefresh('media-error')} />
                        )}
                        {videoAlbums.length > 0 && (
                            <PrivateAlbumCatalog albums={videoAlbums} mediaType="video" title="Your Videos" headingLevel={photoAlbums.length ? 2 : 1}
                                onOpen={openAlbum} onMediaError={() => requestCoverRefresh('media-error')} />
                        )}
                    </div>
                )}
            </div>

            {lightboxIndex !== null && activeImages[lightboxIndex] && (
                <PhotoLightbox
                    images={lightboxImages}
                    index={lightboxIndex}
                    motionOrigin={motionOrigin}
                    ariaLabel={`Photo viewer for ${selectedAlbum?.title || 'private album'}`}
                    onClose={closeLightbox}
                    onNext={goNext}
                    onPrevious={goPrev}
                    onDownload={downloadImage}
                    publicPrint={selectedAlbum?.visibility === 'public'}
                    requestPrintSource={selectedAlbum?.visibility === 'public' ? undefined : requestPrintSource}
                    canShare={false}
                    onBeforeRefresh={refreshOriginal}
                    onMediaError={handleMediaError}
                />
            )}
        </div>
    )
}

export default UserDashboard
