import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { EmptyState, LoadError, PanelLoading } from '../AdminKit'
import SiteSelect from '../../SiteSelect'
import { fetchAlbumMediaPage } from '../../../utils/api'
import { mediaPreviewSrcSet, mediaThumbnailUrl } from '../../../utils/mediaUrls'
import { albumManageUrl, fetchFavoriteAlbums, loadAlbumPhotos, mediaKey } from './favoritesData'

const PhotoLightbox = lazy(() => import('../../PhotoLightbox'))

// Albums whose photos load at once; the rest wait their turn.
const PARALLEL_ALBUMS = 3
const TILE_SIZES = '(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 220px'
const SKELETON_TILES = 4

const plural = (count, word) => `${count} ${count === 1 ? word : `${word}s`}`
const albumTitle = (album) => album?.title || 'Untitled album'
const removalKey = (albumId, photo) => `${albumId}|${mediaKey(photo)}`

function scopeLabel(album) {
    if (album.visibility === 'public') return 'Main gallery'
    if (album.visibility === 'unlisted') return 'Link only'
    return album.ownerEmail ? `Client · ${album.ownerEmail}` : 'Client album'
}

const RemoveIcon = (
    <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.6 3.9 4.5 7.3 4.5c2 0 3.6 1.1 4.7 2.7 1.1-1.6 2.7-2.7 4.7-2.7 3.4 0 5.7 3.1 4.5 6.6-1.7 4.8-9.2 9.4-9.2 9.4Z" />
        <path d="M3 3l18 18" />
    </svg>
)

// Every favorited photo, grouped by album. The media endpoint has no
// favorites filter, so each album's photos are paged through and filtered
// here, a few albums at a time, and each album shows as soon as it loads.
//   active: this tab is showing
//   staleAlbums: albums whose favorites changed in the Swipe tab
export default function AllFavorites({
    active = true, getIdToken, notify, writeFavorite, staleAlbums, onStaleSeen, onChanged, onStartSwiping,
}) {
    const [albums, setAlbums] = useState([])
    const [albumsState, setAlbumsState] = useState('loading')
    const [sections, setSections] = useState({})
    const [filter, setFilter] = useState('')
    const [viewer, setViewer] = useState(null)
    const sectionsRef = useRef(sections)
    const request = useRef(0)
    const removed = useRef(new Set())
    const removing = useRef(new Map())
    const started = useRef(false)
    const container = useRef(null)
    const focusTarget = useRef('')

    useEffect(() => { sectionsRef.current = sections }, [sections])

    const updateSection = useCallback((albumId, update) => {
        setSections((current) => {
            const section = current[albumId]
            if (!section) return current
            return { ...current, [albumId]: update(section) }
        })
    }, [])

    const loadSection = useCallback(async (albumId, ticket) => {
        try {
            const photos = (await loadAlbumPhotos(await getIdToken(), albumId))
                .filter((photo) => photo.isFavorite === true && !removed.current.has(removalKey(albumId, photo)))
            if (ticket !== request.current) return
            const order = new Map(photos.map((photo, index) => [mediaKey(photo), index]))
            setSections((current) => ({ ...current, [albumId]: { status: 'ready', photos, order } }))
        } catch (error) {
            if (ticket !== request.current) return
            // A quiet reload that fails keeps the photos already shown.
            setSections((current) => ({
                ...current,
                [albumId]: current[albumId]?.status === 'ready'
                    ? current[albumId]
                    : { status: 'error', photos: [], message: error?.message || '' },
            }))
        }
    }, [getIdToken])

    // Loads the album list, then the photos of every album that is new, not
    // loaded yet, changed elsewhere (`stale`) or whose count no longer matches.
    const load = useCallback(async (stale = new Set()) => {
        const ticket = ++request.current
        let list
        try {
            const items = await fetchFavoriteAlbums(getIdToken, () => ticket === request.current)
            if (ticket !== request.current) return
            list = items.filter((album) => album.type !== 'video' && Number(album.favoriteCount) > 0)
        } catch (error) {
            if (ticket !== request.current) return
            setAlbumsState((current) => (current === 'ready' ? current : 'error'))
            notify(error?.message || 'Albums could not be loaded.', 'error')
            return
        }
        const known = sectionsRef.current
        const pending = list.filter((album) => {
            const section = known[album.albumId]
            return section?.status !== 'ready' || stale.has(album.albumId) || section.photos.length !== Number(album.favoriteCount)
        })
        setAlbums(list)
        setSections((current) => Object.fromEntries(list.map((album) => [
            album.albumId,
            current[album.albumId]?.status === 'ready' ? current[album.albumId] : { status: 'loading', photos: [] },
        ])))
        setAlbumsState('ready')
        let next = 0
        const worker = async () => {
            while (next < pending.length && ticket === request.current) {
                const album = pending[next]
                next += 1
                await loadSection(album.albumId, ticket)
            }
        }
        await Promise.all(Array.from({ length: Math.min(PARALLEL_ALBUMS, pending.length) }, worker))
    }, [getIdToken, loadSection, notify])

    // First showing loads everything; later showings reload what the Swipe
    // tab changed.
    useEffect(() => {
        if (!active) return
        if (!started.current) {
            started.current = true
            load()
            onStaleSeen?.()
        } else if (staleAlbums?.size) {
            // A photo taken out here may have been picked again in Swipe, unless
            // its removal is still waiting to be saved.
            for (const tag of [...removed.current]) {
                if (!removing.current.has(tag) && staleAlbums.has(tag.slice(0, tag.indexOf('|')))) removed.current.delete(tag)
            }
            load(new Set(staleAlbums))
            onStaleSeen?.()
        }
    }, [active, load, onStaleSeen, staleAlbums])

    const retryAlbums = () => {
        setAlbumsState('loading')
        load()
    }
    const retrySection = (albumId) => {
        updateSection(albumId, () => ({ status: 'loading', photos: [] }))
        loadSection(albumId, request.current)
    }

    const takeOut = useCallback((albumId, photo) => {
        const key = mediaKey(photo)
        updateSection(albumId, (section) => ({ ...section, photos: section.photos.filter((item) => mediaKey(item) !== key) }))
    }, [updateSection])
    const putBack = useCallback((albumId, photo) => {
        const key = mediaKey(photo)
        updateSection(albumId, (section) => {
            if (section.photos.some((item) => mediaKey(item) === key)) return section
            const rank = (item) => section.order?.get(mediaKey(item)) ?? Number.MAX_SAFE_INTEGER
            return { ...section, photos: [...section.photos, photo].sort((a, b) => rank(a) - rank(b)) }
        })
    }, [updateSection])

    const restore = useCallback((album, photo) => {
        const tag = removalKey(album.albumId, photo)
        if (!removed.current.has(tag)) return
        removed.current.delete(tag)
        putBack(album.albumId, photo)
        writeFavorite(album.albumId, photo, true).then(() => {
            onChanged?.(album.albumId)
            notify('Back in favorites.')
        }, (error) => {
            removed.current.add(tag)
            takeOut(album.albumId, photo)
            notify(`That photo was not added back: ${error?.message || 'please try again.'}`, 'error')
        })
    }, [notify, onChanged, putBack, takeOut, writeFavorite])

    const remove = useCallback((album, photo, photos) => {
        const tag = removalKey(album.albumId, photo)
        if (removed.current.has(tag)) return
        removed.current.add(tag)
        // Keep keyboard focus nearby: the next tile, else the previous one,
        // else the album heading.
        const index = photos.findIndex((item) => mediaKey(item) === mediaKey(photo))
        const neighbor = photos[index + 1] || photos[index - 1]
        focusTarget.current = neighbor ? `remove:${removalKey(album.albumId, neighbor)}` : `album:${album.albumId}`
        takeOut(album.albumId, photo)
        notify('Removed from favorites.', 'success', { action: { label: 'Undo', onClick: () => restore(album, photo) } })
        const save = writeFavorite(album.albumId, photo, false)
        removing.current.set(tag, save)
        save.finally(() => {
            if (removing.current.get(tag) === save) removing.current.delete(tag)
        }).then(() => onChanged?.(album.albumId), (error) => {
            removed.current.delete(tag)
            putBack(album.albumId, photo)
            notify(`That photo is still a favorite: ${error?.message || 'please try again.'}`, 'error')
        })
    }, [notify, onChanged, putBack, restore, takeOut, writeFavorite])

    useEffect(() => {
        if (!focusTarget.current) return
        const wanted = focusTarget.current
        focusTarget.current = ''
        const target = [...(container.current?.querySelectorAll('[data-focus]') || [])]
            .find((element) => element.dataset.focus === wanted)
        target?.focus()
    }, [sections])

    const countFor = useCallback((album) => {
        const section = sections[album.albumId]
        return section?.status === 'ready' ? section.photos.length : Number(album.favoriteCount) || 0
    }, [sections])
    const total = albums.reduce((sum, album) => sum + countFor(album), 0)
    const albumsWithFavorites = albums.filter((album) => countFor(album) > 0).length
    const anyLoading = albums.some((album) => sections[album.albumId]?.status === 'loading')
    const shown = filter && albums.some((album) => album.albumId === filter)
        ? albums.filter((album) => album.albumId === filter)
        : albums
    const filterOptions = useMemo(() => [
        { value: '', label: 'All albums' },
        ...albums.map((album) => ({ value: album.albumId, label: `${albumTitle(album)} · ${countFor(album)}` })),
    ], [albums, countFor])

    const viewerAlbum = viewer && albums.find((album) => album.albumId === viewer.albumId)
    const viewerPhotos = (viewer && sections[viewer.albumId]?.photos) || []
    const viewerIndex = viewer ? viewerPhotos.findIndex((photo) => mediaKey(photo) === viewer.key) : -1
    // Protected photos stop opening after a while. Asking for the album again,
    // even one item, renews access, and the viewer then retries the photo.
    const renewMediaAccess = async () => {
        if (!viewerAlbum || viewerAlbum.visibility === 'public') return
        try {
            await fetchAlbumMediaPage(await getIdToken(), viewerAlbum.albumId, { limit: 1 })
        } catch { /* The viewer offers another try. */ }
    }
    const stepViewer = (step) => {
        if (!viewerPhotos.length) return
        const next = viewerPhotos[(viewerIndex + step + viewerPhotos.length) % viewerPhotos.length]
        setViewer((current) => ({ ...current, key: mediaKey(next) }))
    }

    if (albumsState === 'loading') return <PanelLoading label="Loading favorites…" />
    if (albumsState === 'error') {
        return <LoadError title="Favorites could not be loaded." onRetry={retryAlbums} />
    }
    if (!anyLoading && total === 0) {
        return (
            <EmptyState action={<button type="button" className="admin-button is-primary" onClick={onStartSwiping}>Start swiping</button>}>
                No favorites yet.
            </EmptyState>
        )
    }

    return (
        <div className="favorites-all" ref={container}>
            <div className="favorites-toolbar">
                <p className="favorites-total">
                    {plural(total, 'favorite')} in {plural(albumsWithFavorites, 'album')}
                </p>
                {albums.length > 1 && (
                    <div className="favorites-filter">
                        <span id="favorites-filter-label" className="favorite-swipe-label">Album</span>
                        <SiteSelect
                            aria-labelledby="favorites-filter-label"
                            options={filterOptions}
                            value={shown.length === 1 && filter ? filter : ''}
                            onChange={(value) => setFilter(String(value))}
                        />
                    </div>
                )}
            </div>
            <p className="admin-sr-only" role="status">{anyLoading ? 'Loading favorites…' : ''}</p>

            {shown.map((album) => {
                const section = sections[album.albumId] || { status: 'loading', photos: [] }
                const title = albumTitle(album)
                const count = countFor(album)
                const link = albumManageUrl(album)
                const headingId = `favorites-album-${album.albumId}`
                return (
                    <section key={album.albumId} className="favorites-album" aria-labelledby={headingId}>
                        <header className="favorites-album-header">
                            <div>
                                <h2 id={headingId} tabIndex={-1} data-focus={`album:${album.albumId}`}>{title}</h2>
                                <p>{plural(count, 'favorite')} · {scopeLabel(album)}</p>
                            </div>
                            {link && <Link className="admin-link" to={link}>Open in Albums</Link>}
                        </header>

                        {section.status === 'loading' && (
                            <ul className="favorites-grid is-skeleton" aria-hidden="true">
                                {Array.from({ length: Math.min(SKELETON_TILES, count || SKELETON_TILES) }, (_, index) => <li key={index} />)}
                            </ul>
                        )}
                        {section.status === 'error' && (
                            <div className="admin-error favorites-album-error" role="alert">
                                <p>The photos in {title} could not be loaded.{section.message ? ` ${section.message}` : ''}</p>
                                <button type="button" className="admin-button is-small" onClick={() => retrySection(album.albumId)}>Try again</button>
                            </div>
                        )}
                        {section.status === 'ready' && section.photos.length === 0 && (
                            <p className="favorites-album-empty">No favorites left in this album.</p>
                        )}
                        {section.status === 'ready' && section.photos.length > 0 && (
                            <ul className="favorites-grid">
                                {section.photos.map((photo, index) => {
                                    const position = `photo ${index + 1} of ${section.photos.length} in ${title}`
                                    const tag = removalKey(album.albumId, photo)
                                    return (
                                        <li key={mediaKey(photo)} className="favorites-tile">
                                            <button
                                                type="button"
                                                className="favorites-open"
                                                aria-label={`View ${position}`}
                                                onClick={() => setViewer({ albumId: album.albumId, key: mediaKey(photo) })}
                                            >
                                                <img
                                                    src={mediaThumbnailUrl(photo)}
                                                    srcSet={mediaPreviewSrcSet(photo) || undefined}
                                                    sizes={TILE_SIZES}
                                                    alt=""
                                                    loading="lazy"
                                                    decoding="async"
                                                />
                                            </button>
                                            <button
                                                type="button"
                                                className="favorites-remove"
                                                title="Remove from favorites"
                                                aria-label={`Remove from favorites: ${position}`}
                                                data-focus={`remove:${tag}`}
                                                onClick={() => remove(album, photo, section.photos)}
                                            >
                                                {RemoveIcon}
                                            </button>
                                        </li>
                                    )
                                })}
                            </ul>
                        )}
                    </section>
                )
            })}

            {viewerIndex >= 0 && (
                <Suspense fallback={null}>
                    <PhotoLightbox
                        images={viewerPhotos}
                        index={viewerIndex}
                        ariaLabel={`Favorites in ${albumTitle(viewerAlbum)}`}
                        canShare={false}
                        onMediaError={renewMediaAccess}
                        onClose={() => setViewer(null)}
                        onNext={() => stepViewer(1)}
                        onPrevious={() => stepViewer(-1)}
                    />
                </Suspense>
            )}
        </div>
    )
}
