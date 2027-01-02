import { useCallback, useRef, useState } from 'react'
import { fetchAlbumMediaPage, fetchAlbumsFiltered } from '../../../utils/api'
import { updateImageThumbnail } from '../../../utils/adminApi'

const FAVORITE_ALBUMS_QUERY = { visibility: 'all', type: 'photo', favorites: '1', limit: 100 }

// Each finished save cancels a list that is still loading, because it may be out
// of date. Ask again until the saves are through.
const LIST_ATTEMPTS = 10
export async function fetchFavoriteAlbums(getIdToken, isCurrent) {
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await fetchAlbumsFiltered({ ...FAVORITE_ALBUMS_QUERY }, await getIdToken())
        } catch (error) {
            if (error?.name !== 'AbortError' || attempt === LIST_ATTEMPTS || !isCurrent()) throw error
        }
    }
}

export const mediaKey = (item) => item?.rawKey || item?.key || ''

// Every photo in an album (the media endpoint has no favorites filter), in
// album order, without duplicates.
export async function loadAlbumPhotos(token, albumId) {
    const items = []
    const seen = new Set()
    let cursor = null
    do {
        const page = await fetchAlbumMediaPage(token, albumId, { limit: 100, cursor })
        items.push(...(page.items || []))
        cursor = page.nextCursor || null
        if (cursor && seen.has(cursor)) break
        if (cursor) seen.add(cursor)
    } while (cursor)
    const unique = new Map()
    for (const item of items) {
        const key = mediaKey(item)
        if (key && !unique.has(key)) unique.set(key, item)
    }
    return [...unique.values()]
}

// Where Albums lists this album (same rules as ManageAlbums), or '' if unknown.
export function albumManageUrl(album) {
    if (!album?.albumId) return ''
    const params = new URLSearchParams({ type: 'photo' })
    if (album.visibility === 'unlisted') params.set('scope', 'unlisted')
    else if (album.visibility !== 'public') {
        if (!album.ownerEmail) return ''
        params.set('scope', album.ownerEmail)
    }
    params.set('album', album.albumId)
    return `/admin/manage?${params}`
}

// Favorite writes go one at a time, across both tabs: an album accepts one
// change at once.
export function useFavoriteWriter(getIdToken) {
    const writes = useRef(Promise.resolve())
    const [saving, setSaving] = useState(0)
    const write = useCallback((albumId, photo, isFavorite) => {
        setSaving((count) => count + 1)
        const run = writes.current.then(async () => {
            await updateImageThumbnail(await getIdToken(), albumId, mediaKey(photo), { isFavorite })
        })
        writes.current = run.catch(() => {})
        return run.finally(() => setSaving((count) => count - 1))
    }, [getIdToken])
    return { write, saving }
}
