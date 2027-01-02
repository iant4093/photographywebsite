import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PanelLoading } from '../AdminKit'
import SiteSelect from '../../SiteSelect'
import useMediaQuery from '../../../hooks/useMediaQuery'
import { mediaDisplayUrl, mediaPreviewSrcSet, mediaThumbnailUrl } from '../../../utils/mediaUrls'
import { fetchFavoriteAlbums, loadAlbumPhotos, mediaKey } from './favoritesData'

// A drag this far (px), or a quick flick, decides the photo.
export const SWIPE_THRESHOLD = 110
const FLICK_SPEED = 0.6
const URL_REFRESH_COOLDOWN_MS = 20_000
const WITH_FAVORITES = 'Albums with favorites'
const WITHOUT_FAVORITES = 'Albums without favorites'
const CARD_SIZES = '(max-width: 640px) 92vw, 560px'

// Each card takes its photo's shape (3:2 until the size is known).
const cardRatio = (photo) => (photo?.width > 0 && photo?.height > 0 ? Math.min(3, Math.max(0.33, photo.width / photo.height)) : 1.5)

function SwipePhoto({ photo, eager = false, onError }) {
    return (
        <img
            src={mediaThumbnailUrl(photo) || mediaDisplayUrl(photo)}
            srcSet={mediaPreviewSrcSet(photo) || undefined}
            sizes={CARD_SIZES}
            alt={photo.altText || photo.originalFilename || 'Photo'}
            width={photo.width || undefined}
            height={photo.height || undefined}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            draggable={false}
            onError={onError}
        />
    )
}

const Icon = {
    skip: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>,
    favorite: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.6 3.9 4.5 7.3 4.5c2 0 3.6 1.1 4.7 2.7 1.1-1.6 2.7-2.7 4.7-2.7 3.4 0 5.7 3.1 4.5 6.6-1.7 4.8-9.2 9.4-9.2 9.4Z" /></svg>,
    undo: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7 4 12l5 5M4.5 12H15a5 5 0 0 1 0 10h-2" /></svg>,
}

// Go through an album's photos one at a time and swipe right to favorite,
// left to skip. Skips are not saved, so the next visit shows every photo that
// is still not a favorite. The page owns the toasts and the write queue, which
// the All favorites tab shares.
//   active: this tab is showing (keys only work then)
//   staleAlbums: albums whose favorites changed in the other tab
export default function SwipeFavorites({
    active = true, getIdToken, notify, writeFavorite, saving = 0, staleAlbums, onStaleSeen, onChanged,
}) {
    const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
    const [albums, setAlbums] = useState([])
    const [albumsState, setAlbumsState] = useState('loading')
    const [deltas, setDeltas] = useState({})
    const [albumId, setAlbumId] = useState('')
    const [loadState, setLoadState] = useState('idle')
    const [deck, setDeck] = useState([])
    const [total, setTotal] = useState(0)
    const [history, setHistory] = useState([])
    const [favorited, setFavorited] = useState(0)
    const [drag, setDrag] = useState(null)
    const [flying, setFlying] = useState(null)
    const [announcement, setAnnouncement] = useState('')
    const dragRef = useRef(null)
    const request = useRef(0)
    const openAlbumId = useRef('')
    const sequence = useRef(0)
    const lastRefresh = useRef(0)
    const [redraw, setRedraw] = useState(0)

    const albumsRequest = useRef(0)
    const loadAlbums = useCallback(() => {
        const ticket = ++albumsRequest.current
        return fetchFavoriteAlbums(getIdToken, () => ticket === albumsRequest.current)
            .then((items) => {
                if (ticket !== albumsRequest.current) return
                setAlbums(items.filter((album) => album.type !== 'video'))
                setDeltas({})
                setAlbumsState('ready')
            }, (error) => {
                if (ticket !== albumsRequest.current) return
                // A quiet refresh that fails keeps the list it already has.
                setAlbumsState((current) => (current === 'ready' ? current : 'error'))
                notify(error?.message || 'Albums could not be loaded.', 'error')
            })
    }, [getIdToken, notify])
    useEffect(() => {
        loadAlbums()
        return () => { albumsRequest.current += 1 }
    }, [loadAlbums])
    const retryAlbums = () => {
        setAlbumsState('loading')
        loadAlbums()
    }

    const favoriteCount = useCallback(
        (album) => Math.max(0, (Number(album.favoriteCount) || 0) + (deltas[album.albumId] || 0)),
        [deltas],
    )
    const options = useMemo(() => {
        const option = (album, group) => {
            const count = favoriteCount(album)
            const photos = Number.isFinite(Number(album.imageCount)) ? Number(album.imageCount) : null
            const detail = count
                ? `${count}${photos !== null ? ` of ${photos}` : ''} favorited`
                : `${photos ?? 'No'} ${photos === 1 ? 'photo' : 'photos'}`
            return { value: album.albumId, label: `${album.title || 'Untitled album'} · ${detail}`, group }
        }
        return [
            ...albums.filter((album) => favoriteCount(album) > 0).map((album) => option(album, WITH_FAVORITES)),
            ...albums.filter((album) => favoriteCount(album) === 0).map((album) => option(album, WITHOUT_FAVORITES)),
        ]
    }, [albums, favoriteCount])

    const openAlbum = useCallback(async (id) => {
        const ticket = ++request.current
        openAlbumId.current = id
        setAlbumId(id)
        setDeck([])
        setHistory([])
        setFavorited(0)
        setFlying(null)
        setDrag(null)
        setLoadState('loading')
        try {
            const photos = await loadAlbumPhotos(await getIdToken(), id)
            if (ticket !== request.current) return
            const remaining = photos.filter((photo) => photo.isFavorite !== true)
            setDeck(remaining)
            setTotal(remaining.length)
            setLoadState('ready')
        } catch (error) {
            if (ticket !== request.current) return
            setLoadState('error')
            notify(error?.message || 'This album\'s photos could not be loaded.', 'error')
        }
    }, [getIdToken, notify])

    // Signed photo URLs of private albums expire; fetch fresh ones and keep
    // the order of the cards (and of the undo history) as it is.
    const refreshUrls = useCallback(async () => {
        if (!albumId || Date.now() - lastRefresh.current < URL_REFRESH_COOLDOWN_MS) return
        lastRefresh.current = Date.now()
        const ticket = request.current
        try {
            const fresh = new Map((await loadAlbumPhotos(await getIdToken(), albumId)).map((photo) => [mediaKey(photo), photo]))
            if (ticket !== request.current) return
            const update = (photo) => ({ ...photo, ...(fresh.get(mediaKey(photo)) || {}), isFavorite: photo.isFavorite })
            setDeck((current) => current.map(update))
            setHistory((current) => current.map((entry) => ({ ...entry, photo: update(entry.photo) })))
            // The address often stays the same, and then only a new image asks again.
            setRedraw((current) => current + 1)
        } catch {
            // The card keeps its placeholder; the next error retries.
        }
    }, [albumId, getIdToken])

    const adjust = useCallback(
        (id, delta) => setDeltas((current) => ({ ...current, [id]: (current[id] || 0) + delta })),
        [],
    )

    // Favorites removed in the other tab change the album counts, and belong
    // back in the open album's stack: refresh both when this tab shows again.
    useEffect(() => {
        if (!active || !staleAlbums?.size) return
        loadAlbums()
        if (openAlbumId.current && staleAlbums.has(openAlbumId.current)) openAlbum(openAlbumId.current)
        onStaleSeen?.()
    }, [active, loadAlbums, onStaleSeen, openAlbum, staleAlbums])

    const decide = useCallback((action, fromX = 0) => {
        const photo = deck[0]
        if (!photo) return
        const entry = { id: ++sequence.current, photo, action, albumId }
        setDeck((current) => current.slice(1))
        setHistory((current) => [...current, entry])
        setDrag(null)
        if (!reducedMotion) setFlying({ id: entry.id, photo, action, fromX })
        if (action === 'skip') {
            setAnnouncement('Skipped.')
            return
        }
        setAnnouncement('Added to favorites.')
        setFavorited((count) => count + 1)
        adjust(albumId, 1)
        writeFavorite(albumId, photo, true).then(() => onChanged?.(albumId), (error) => {
            notify(`That photo was not favorited: ${error?.message || 'please try again.'}`, 'error')
            adjust(entry.albumId, -1)
            // Put the card back only if that album is still open.
            if (openAlbumId.current === entry.albumId) {
                setFavorited((count) => Math.max(0, count - 1))
                setHistory((current) => current.filter((item) => item.id !== entry.id))
                setDeck((current) => [photo, ...current.filter((item) => mediaKey(item) !== mediaKey(photo))])
            }
        })
    }, [adjust, albumId, deck, notify, onChanged, reducedMotion, writeFavorite])

    const undo = useCallback(() => {
        const entry = history.at(-1)
        if (!entry) return
        setHistory((current) => current.slice(0, -1))
        setDeck((current) => [entry.photo, ...current])
        setFlying(null)
        if (entry.action === 'skip') {
            setAnnouncement('Undone.')
            return
        }
        setAnnouncement('Removed from favorites.')
        setFavorited((count) => Math.max(0, count - 1))
        adjust(entry.albumId, -1)
        writeFavorite(entry.albumId, entry.photo, false).then(() => onChanged?.(entry.albumId), (error) => {
            notify(`That photo is still a favorite: ${error?.message || 'please try again.'}`, 'error')
            adjust(entry.albumId, 1)
            if (openAlbumId.current === entry.albumId) {
                setFavorited((count) => count + 1)
                setDeck((current) => current.filter((item) => mediaKey(item) !== mediaKey(entry.photo)))
            }
        })
    }, [adjust, history, notify, onChanged, writeFavorite])

    // Attach with the paint, so a quick key press acts on the photo now on top.
    useLayoutEffect(() => {
        if (!active) return undefined
        const onKeyDown = (event) => {
            if (event.defaultPrevented || event.altKey) return
            if (event.target?.closest?.('input, textarea, select, [role="combobox"], [role="listbox"], [role="tab"], [role="dialog"]')) return
            const undoKey = (event.key === 'z' && (event.metaKey || event.ctrlKey)) || event.key === 'Backspace'
            if (undoKey) {
                event.preventDefault()
                undo()
            } else if (!event.metaKey && !event.ctrlKey && event.key === 'ArrowRight') {
                event.preventDefault()
                decide('favorite')
            } else if (!event.metaKey && !event.ctrlKey && event.key === 'ArrowLeft') {
                event.preventDefault()
                decide('skip')
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [active, decide, undo])

    const startDrag = (event) => {
        if (event.button !== 0 || !event.isPrimary) return
        dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp }
        event.currentTarget.setPointerCapture?.(event.pointerId)
    }
    const moveDrag = (event) => {
        const start = dragRef.current
        if (!start || start.id !== event.pointerId) return
        setDrag({ dx: event.clientX - start.x, dy: event.clientY - start.y })
    }
    const endDrag = (event) => {
        const start = dragRef.current
        if (!start || start.id !== event.pointerId) return
        dragRef.current = null
        const dx = event.clientX - start.x
        const speed = Math.abs(dx) / Math.max(1, event.timeStamp - start.time)
        if (Math.abs(dx) >= SWIPE_THRESHOLD || (Math.abs(dx) > 40 && speed > FLICK_SPEED)) decide(dx > 0 ? 'favorite' : 'skip', dx)
        else setDrag(null)
    }
    const cancelDrag = () => {
        dragRef.current = null
        setDrag(null)
    }

    const top = deck[0]
    const dx = drag?.dx || 0
    const lean = Math.max(-1, Math.min(1, dx / SWIPE_THRESHOLD))
    const reviewed = total - deck.length
    const selectedTitle = albums.find((album) => album.albumId === albumId)?.title

    return (
        <div className="favorite-swipe-tab">
            <div className="favorite-swipe-picker">
                <div className="favorite-swipe-field">
                    <span id="favorite-swipe-album" className="favorite-swipe-label">Album</span>
                    <SiteSelect
                        aria-labelledby="favorite-swipe-album"
                        options={options}
                        value={albumId}
                        disabled={albumsState !== 'ready'}
                        placeholder={albumsState === 'loading' ? 'Loading albums…' : 'Choose a photo album'}
                        onChange={(value) => openAlbum(String(value))}
                    />
                </div>
                {albumsState === 'error' && (
                    <button type="button" className="admin-button" onClick={retryAlbums}>Try again</button>
                )}
            </div>

            <p className="admin-sr-only" role="status" aria-live="polite">{announcement}</p>

            {loadState === 'loading' && (
                <div className="favorite-swipe-panel"><PanelLoading label="Loading photos…" /></div>
            )}
            {loadState === 'error' && (
                <div className="favorite-swipe-panel admin-error">
                    <p>The photos could not be loaded.</p>
                    <button type="button" className="admin-button is-small" onClick={() => openAlbum(albumId)}>Try again</button>
                </div>
            )}
            {loadState === 'ready' && (
                <section className="favorite-swipe" aria-label={`Photos to review${selectedTitle ? ` in ${selectedTitle}` : ''}`}>
                    <div className="favorite-swipe-progress">
                        <p>
                            {total === 0
                                ? 'Every photo in this album is already a favorite.'
                                : `${Math.min(reviewed + (top ? 1 : 0), total)} of ${total} · ${favorited} favorited${saving ? ' · saving…' : ''}`}
                        </p>
                        {total > 0 && (
                            <span className="favorite-swipe-meter" aria-hidden="true">
                                <span style={{ width: `${Math.round((reviewed / total) * 100)}%` }} />
                            </span>
                        )}
                    </div>
                    <div className="favorite-swipe-stack">
                        {deck.slice(1, 3).reverse().map((photo, index, behind) => (
                            <div key={mediaKey(photo)} className="favorite-swipe-card is-behind" data-depth={behind.length - index} style={{ '--ratio': cardRatio(photo) }} aria-hidden="true">
                                <SwipePhoto photo={photo} />
                            </div>
                        ))}
                        {top && (
                            <div
                                key={mediaKey(top)}
                                className={`favorite-swipe-card is-top${drag ? ' is-dragging' : ''}`}
                                style={{ '--drag-x': `${dx}px`, '--drag-y': `${(drag?.dy || 0) * 0.15}px`, '--lean': lean, '--ratio': cardRatio(top) }}
                                onPointerDown={startDrag}
                                onPointerMove={moveDrag}
                                onPointerUp={endDrag}
                                onPointerCancel={cancelDrag}
                                onLostPointerCapture={cancelDrag}
                            >
                                <SwipePhoto key={redraw} photo={top} eager onError={refreshUrls} />
                                <span className="favorite-swipe-stamp is-favorite" style={{ opacity: Math.max(0, lean) }} aria-hidden="true">Favorite</span>
                                <span className="favorite-swipe-stamp is-skip" style={{ opacity: Math.max(0, -lean) }} aria-hidden="true">Skip</span>
                            </div>
                        )}
                        {flying && (
                            <div
                                key={`flying-${flying.id}`}
                                className="favorite-swipe-card is-flying"
                                data-action={flying.action}
                                style={{ '--from-x': `${flying.fromX}px`, '--ratio': cardRatio(flying.photo) }}
                                aria-hidden="true"
                                onAnimationEnd={() => setFlying((current) => (current?.id === flying.id ? null : current))}
                            >
                                <SwipePhoto photo={flying.photo} />
                            </div>
                        )}
                        {!top && total > 0 && (
                            <div className="favorite-swipe-done">
                                <p className="favorite-swipe-done-title">All caught up</p>
                                <p>You favorited {favorited} of {total} {total === 1 ? 'photo' : 'photos'} here.</p>
                                <button type="button" className="admin-button" onClick={() => openAlbum(albumId)}>
                                    Review skipped photos again
                                </button>
                            </div>
                        )}
                    </div>
                    <div className="favorite-swipe-actions">
                        <button type="button" className="favorite-swipe-button is-skip" aria-label="Skip photo" disabled={!top} onClick={() => decide('skip')}>
                            {Icon.skip}
                        </button>
                        <button type="button" className="favorite-swipe-button is-undo" aria-label="Undo last swipe" disabled={!history.length} onClick={undo}>
                            {Icon.undo}
                        </button>
                        <button type="button" className="favorite-swipe-button is-favorite" aria-label="Favorite photo" disabled={!top} onClick={() => decide('favorite')}>
                            {Icon.favorite}
                        </button>
                    </div>
                    <p className="favorite-swipe-hint">Swipe or use ← skip, → favorite, ⌫ or ⌘Z undo.</p>
                </section>
            )}
        </div>
    )
}
