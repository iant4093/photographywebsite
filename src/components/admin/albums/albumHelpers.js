// Pure helpers shared by the Albums admin page and its parts.

export const ADMIN_ALBUM_PAGE_SIZE = 100
export const ADMIN_MEDIA_PAGE_SIZE = 48

function urlPathMatchesKey(value, key) {
    if (!value || !key) return false
    if (value === key) return true
    try {
        const path = decodeURIComponent(new URL(value, window.location.origin).pathname).replace(/^\/+/, '')
        return path === key || path.endsWith(`/${key}`)
    } catch {
        return false
    }
}

export function isCurrentAlbumCover(album, image) {
    if (!album || !image) return false
    const rawKey = image.rawKey || image.key || ''
    const thumbKey = image.thumbKey || ''
    return urlPathMatchesKey(album.coverImageUrl, rawKey)
        || urlPathMatchesKey(album.coverThumbnailUrl, thumbKey)
        || album.coverThumbKey === thumbKey
}

export function managementMediaKey(image) {
    const value = image?.rawKey || image?.key
    return typeof value === 'string' && value.trim() ? value : ''
}

export function photoSelectionKey(image, index) {
    return managementMediaKey(image) || image?.id || `photo-${index}`
}

export function albumCatalogParams(scope, typeFilter, users) {
    const params = { type: typeFilter, limit: ADMIN_ALBUM_PAGE_SIZE }
    if (scope === 'public' || scope === 'unlisted') {
        return { ...params, visibility: scope }
    }
    const selectedUser = users.find((user) => user.email === scope)
    return selectedUser?.sub
        ? { ...params, visibility: 'private', ownerSub: selectedUser.sub }
        : { ...params, visibility: 'private', ownerEmail: scope }
}

// Drive backup states → a short label and a dot tone. Never color alone: the
// label always says the state.
const DRIVE_STATES = {
    synced: ['Synced', 'ok'],
    not_synced: ['Pending', 'warn'],
    queued: ['Queued', 'warn'],
    syncing: ['Syncing…', 'info'],
    failed: ['Failed', 'bad'],
    gallery_only: ['Gallery only', 'info'],
    unavailable: ['Unavailable', 'warn'],
}

export function driveBackupState(status) {
    const [label, tone] = DRIVE_STATES[status?.status] || ['Checking…', 'info']
    const canRetry = Boolean(status?.canRetry) && ['failed', 'not_synced', 'queued'].includes(status?.status)
    return { label, tone, canRetry }
}

export function isScheduled(album) {
    return album?.visibility === 'unlisted' && Boolean(album.publishAt)
}

function shortDate(value, options) {
    const date = new Date(value)
    return !value || Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-US', options)
}

export function visibilityLabel(album, scope) {
    if (isScheduled(album)) {
        const when = shortDate(album.publishAt, { month: 'short', day: 'numeric' })
        return when ? `Publishes ${when}` : 'Scheduled'
    }
    const visibility = album?.visibility || (scope === 'public' || scope === 'unlisted' ? scope : 'private')
    if (visibility === 'public') return 'Public'
    if (visibility === 'unlisted') return 'Link only'
    return 'Private'
}

export function albumMeta(album, type) {
    const parts = []
    const count = Number(album?.imageCount)
    if (album?.imageCount != null && Number.isFinite(count)) {
        const noun = type === 'video' ? 'video' : 'photo'
        parts.push(`${count} ${noun}${count === 1 ? '' : 's'}`)
    }
    const date = shortDate(album?.createdAt, { month: 'short', day: 'numeric', year: 'numeric' })
    if (date) parts.push(date)
    return parts.join(' · ')
}

export function shareLink(album) {
    return album?.shareCode ? `${window.location.origin}/sharedalbum/${album.shareCode}` : ''
}

// Title matches per category, computed once per (groups, query, category).
export function filterAlbumGroups({ groupedAlbums, sortedCategories }, query, categoryFilter) {
    const matchesByCategory = {}
    for (const cat of sortedCategories) {
        matchesByCategory[cat] = query
            ? groupedAlbums[cat].filter((album) => String(album.title || '').toLowerCase().includes(query))
            : groupedAlbums[cat]
    }
    const visibleCategories = sortedCategories.filter((cat) => (
        (!sortedCategories.includes(categoryFilter) || cat === categoryFilter) && matchesByCategory[cat].length > 0
    ))
    return { matchesByCategory, visibleCategories }
}
