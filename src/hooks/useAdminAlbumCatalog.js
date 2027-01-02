import { useCallback, useEffect, useRef, useState } from 'react'
import { currentAuthGeneration, fetchAlbumsFilteredPage } from '../utils/api'

// The last complete catalog per scope, kept in this JavaScript process only
// (never storage) and dropped when the signed-in session changes. A revisit
// renders it at once and revalidates in the background, with no skeleton.
const snapshots = new Map()
const SNAPSHOT_MAX_AGE_MS = 30 * 60_000
const SNAPSHOT_LIMIT = 24

export function clearAdminAlbumSnapshots() {
    snapshots.clear()
}

function snapshotKey(params, ownerEmail) {
    return JSON.stringify([params, String(ownerEmail || '').toLowerCase()])
}

function readSnapshot(key) {
    const snapshot = snapshots.get(key)
    if (!snapshot) return null
    if (snapshot.generation !== currentAuthGeneration() || Date.now() - snapshot.savedAt > SNAPSHOT_MAX_AGE_MS) {
        snapshots.delete(key)
        return null
    }
    return snapshot
}

function writeSnapshot(key, albums, savedAt) {
    snapshots.delete(key)
    snapshots.set(key, { albums, savedAt, generation: currentAuthGeneration() })
    while (snapshots.size > SNAPSHOT_LIMIT) snapshots.delete(snapshots.keys().next().value)
}

function initialView(key) {
    const snapshot = readSnapshot(key)
    return { key, albums: snapshot?.albums || [], complete: Boolean(snapshot), savedAt: snapshot?.savedAt || 0 }
}

// Album summaries are cheap; complete the catalog independently of media paging.
// Returns `loading` (nothing to show yet), `loadingMore` (rows shown are only
// part of the catalog), and `refreshing` (a complete earlier catalog is shown
// while it is checked again).
export default function useAdminAlbumCatalog(params, getIdToken, ownerEmail = '', enabled = true) {
    const key = snapshotKey(params, ownerEmail)
    const [view, setView] = useState(() => initialView(key))
    const [loading, setLoading] = useState(() => !view.complete)
    const [loadingMore, setLoadingMore] = useState(false)
    const [refreshing, setRefreshing] = useState(false)
    const [catalogError, setCatalogError] = useState('')
    const [revision, setRevision] = useState(0)
    const mutations = useRef(new Map())
    const currentScope = useRef('')
    const shown = useRef(view)

    // A new scope shows its own snapshot (or nothing) in the same render.
    let current = view
    if (view.key !== key) {
        current = initialView(key)
        setView(current)
        setLoading(!current.complete)
        setLoadingMore(false)
        setRefreshing(false)
        setCatalogError('')
    }
    const albums = current.albums

    const setAlbums = useCallback((next) => {
        setView((state) => ({ ...state, albums: typeof next === 'function' ? next(state.albums) : next }))
    }, [])
    const retry = useCallback(() => setRevision((value) => value + 1), [])
    const patch = useCallback((id, updates) => {
        mutations.current.set(id, { ...(mutations.current.get(id) || {}), ...updates })
        setAlbums((list) => list.map((album) => album.albumId === id ? { ...album, ...updates } : album))
    }, [setAlbums])
    const remove = useCallback((id) => {
        mutations.current.set(id, null)
        setAlbums((list) => list.filter((album) => album.albumId !== id))
    }, [setAlbums])
    // Undo a local removal (e.g. a restored album) and show it again.
    const restore = useCallback((album) => {
        if (!album?.albumId) return
        mutations.current.delete(album.albumId)
        setAlbums((list) => list.some((item) => item.albumId === album.albumId) ? list : [...list, album])
    }, [setAlbums])

    useEffect(() => {
        shown.current = view
        if (view.complete && view.key === key) writeSnapshot(key, view.albums, view.savedAt || Date.now())
    }, [view, key])

    useEffect(() => {
        if (!enabled) return undefined
        const [params, ownerEmail] = JSON.parse(key)
        const controller = new AbortController()
        const changed = currentScope.current !== key
        currentScope.current = key
        if (changed) mutations.current = new Map()
        const changes = mutations.current
        const merge = (items) => items.filter((album) => changes.get(album.albumId) !== null).map((album) => ({ ...album, ...changes.get(album.albumId) }))
        const accepts = (album) => (params.type === 'video' ? album.type === 'video' : album.type !== 'video')
            && (!ownerEmail || String(album.ownerEmail || '').toLowerCase() === ownerEmail.toLowerCase())
        async function load() {
            const loaded = new Map()
            const seen = new Set()
            let cursor = null
            // Rows already on screen stay until the fresh catalog is complete,
            // so a background check never blanks or shrinks the list.
            const previous = shown.current.key === key ? shown.current : { albums: [], complete: false }
            const warm = previous.complete
            try {
                const token = await getIdToken()
                if (controller.signal.aborted) return
                setCatalogError('')
                if (warm) setRefreshing(true)
                else setLoadingMore(true)
                do {
                    let page
                    // A mutation clears shared API requests. Resume this page
                    // without losing successful local edits or deletions.
                    for (let attempt = 0; attempt < 3; attempt += 1) {
                        try {
                            page = await fetchAlbumsFilteredPage(
                                { ...params, ...(cursor ? { cursor } : {}) }, token,
                                // The API keeps its own short-lived cache; only an
                                // explicit retry bypasses it.
                                { signal: controller.signal, force: revision > 0 || attempt > 0 },
                            )
                            break
                        } catch (error) {
                            if (controller.signal.aborted || error?.name !== 'AbortError' || attempt === 2) throw error
                        }
                    }
                    if (controller.signal.aborted) return
                    for (const album of page.items.filter(accepts)) loaded.set(album.albumId, album)
                    cursor = page.nextCursor
                    if (!cursor || !previous.albums.length) {
                        const fresh = merge([...loaded.values()])
                        setView((state) => state.key !== key ? state : {
                            key, albums: fresh, complete: !cursor, savedAt: cursor ? state.savedAt : Date.now(),
                        })
                        setLoading(false)
                    } else if (!warm) {
                        const pending = previous.albums.filter((album) => !loaded.has(album.albumId))
                        setView((state) => state.key !== key ? state : {
                            ...state, albums: merge([...loaded.values(), ...pending]),
                        })
                    }
                    if (cursor && seen.has(cursor)) throw new Error('Album loading could not finish. Please retry.')
                    if (cursor) seen.add(cursor)
                } while (cursor)
            } catch (error) {
                if (!controller.signal.aborted) setCatalogError(error?.name === 'AbortError' ? 'Album loading was interrupted. Please retry.' : error.message)
            } finally {
                if (!controller.signal.aborted) { setLoading(false); setLoadingMore(false); setRefreshing(false) }
            }
        }
        load()
        return () => controller.abort()
    }, [key, getIdToken, revision, enabled])
    return { albums, setAlbums, patch, remove, restore, loading, loadingMore, refreshing, catalogError, retry }
}
