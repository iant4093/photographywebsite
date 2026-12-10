// Admin-only endpoints. Kept out of api.js so the public entry chunk does not
// ship them; only lazily loaded admin routes import this module.
import {
    ApiError,
    apiFetch,
    authHeaders,
    clearApiCache,
    currentAuthGeneration,
    fetchAlbum,
    wait,
} from './api'
import {
    invalidateCatalogSnapshots,
    recordPublicCatalogDeletion,
    recordPublicCatalogUpsert,
} from './catalogState'
import { clearExploreClientState } from './exploreState'

function invalidateAlbumCatalog({ album, deletedAlbumId } = {}) {
    clearApiCache()
    clearExploreClientState()
    if (album?.albumId) {
        recordPublicCatalogUpsert(album)
    } else if (deletedAlbumId) {
        recordPublicCatalogDeletion(deletedAlbumId)
    } else {
        invalidateCatalogSnapshots()
    }
}

export function requestUploadUrl(token, albumId, filename, contentType, size, kind, options = {}) {
    return apiFetch('/upload-url', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ albumId, filename, contentType, size, kind }),
        signal: options.signal,
    })
}

export function requestUploadUrls(token, albumId, files, options = {}) {
    return apiFetch('/upload-url', {
        method: 'POST',
        headers: authHeaders(token),
        // multipart: big videos come back as a part upload instead of one URL.
        body: JSON.stringify({ albumId, files, ...(options.multipart ? { multipart: true } : {}) }),
        signal: options.signal,
    })
}

// Both calls are safe to repeat: signing has no side effects, and completing
// an already finished upload only confirms the stored file's size.
export function signUploadParts(token, albumId, { key, uploadId, size }, partNumbers, options = {}) {
    return apiFetch('/upload-url', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ action: 'signParts', albumId, key, uploadId, size, partNumbers }),
        signal: options.signal,
    }, { retries: 1 })
}

export function completeMultipartUpload(token, albumId, { key, uploadId, size }, options = {}) {
    return apiFetch('/upload-url', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ action: 'completeMultipart', albumId, key, uploadId, size }),
        signal: options.signal,
    }, { retries: 1, timeoutMs: 60_000 })
}

export function requestHeroUploadUrl(token, file, options = {}) {
    return apiFetch('/admin/hero/upload-url', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({
            filename: file.name,
            contentType: file.type,
            size: file.size,
        }),
        signal: options.signal,
    })
}

export function completeHeroUpload(token, etag, options = {}) {
    return apiFetch('/admin/hero/complete', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ etag }),
        signal: options.signal,
    })
}

export async function uploadFileToS3(...args) {
    return (await import('./uploadTransport')).uploadFileToS3(...args)
}

export async function uploadMultipartToS3(...args) {
    return (await import('./uploadTransport')).uploadMultipartToS3(...args)
}

async function albumMutation(path, options, config) {
    const session = currentAuthGeneration()
    const { completeAlbumMutation } = await import('./albumMutation')
    return completeAlbumMutation(() => {
        if (session !== currentAuthGeneration()) throw new DOMException('Session changed', 'AbortError')
        return apiFetch(path, options, config)
    }, options.signal, { missingAfterPending: config?.missingAfterPending, onPending: config?.onPending })
}

export async function createAlbum(token, albumData, options = {}) {
    const album = await albumMutation('/albums', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify(albumData),
        signal: options.signal,
    }, { timeoutMs: 60_000 })
    invalidateAlbumCatalog({ album })
    return album
}

// A visibility change retags every S3 object before the PUT responds, so it can
// outlast the 30 s API Gateway/CloudFront limit while the Lambda (60 s) still
// commits. Polling for the committed state turns that into a success instead of
// a timeout followed by a conflicting retry. 10 x 3 s covers the Lambda's
// remaining budget after the 30 s edge cut-off.
export const UPDATE_RECONCILE_ATTEMPTS = 10
export const UPDATE_RECONCILE_INTERVAL_MS = 3000
const UPDATE_REQUEST_TIMEOUT_MS = 30_000
const RECONCILABLE_UPDATE_STATUSES = new Set([502, 503, 504])
// Caller-controlled fields that can prove a commit. shareCode is server-generated,
// and a field the album detail does not echo (e.g. coverThumbKey) is skipped.
const RECONCILED_ALBUM_FIELDS = [
    'visibility', 'title', 'description', 'category', 'isShared', 'coverImageUrl', 'coverThumbKey', 'createdAt',
]

function coverMatches(actual, expected) {
    if (actual === expected) return true
    if (!expected) return false
    // The request sends an object key; the response serializes it as a CDN or
    // presigned URL whose path ends with that (URL-encoded) key.
    try {
        return decodeURIComponent(new URL(actual).pathname).endsWith(`/${expected}`)
    } catch {
        return false
    }
}

function albumFieldMatches(field, actual, expected) {
    if (typeof expected !== 'string' || typeof actual !== 'string') return actual === expected
    if (field === 'coverImageUrl') return coverMatches(actual, expected.trim())
    // The backend strips submitted strings and stores an empty category as the default.
    const normalized = expected.trim()
    return actual === (field === 'category' && !normalized ? 'Uncategorized' : normalized)
}

export function albumReflectsUpdate(album, data) {
    if (!album || typeof album !== 'object' || !data || typeof data !== 'object') return false
    const comparable = RECONCILED_ALBUM_FIELDS.filter(field => (
        Object.hasOwn(data, field) && Object.hasOwn(album, field)
    ))
    // With nothing observable to compare, a timeout cannot be proven committed.
    return comparable.length > 0
        && comparable.every(field => albumFieldMatches(field, album[field], data[field]))
}

function isReconcilableUpdateError(error) {
    return error instanceof ApiError
        && (error.code === 'TIMEOUT' || RECONCILABLE_UPDATE_STATUSES.has(error.status))
}

async function reconcileAlbumUpdate(token, albumId, data, signal, session, originalError) {
    for (let attempt = 0; attempt < UPDATE_RECONCILE_ATTEMPTS; attempt += 1) {
        await wait(UPDATE_RECONCILE_INTERVAL_MS, signal)
        if (session !== currentAuthGeneration()) throw new DOMException('Session changed', 'AbortError')
        let detail
        try {
            detail = await fetchAlbum(albumId, token, { force: true, signal })
        } catch (error) {
            if (error?.name === 'AbortError') throw error
            // A slow or failing read says nothing about the write; keep polling.
            continue
        }
        const album = detail?.album && typeof detail.album === 'object' ? detail.album : detail
        if (albumReflectsUpdate(album, data)) return album
    }
    throw originalError
}

export async function updateAlbum(token, albumId, data, options = {}) {
    const session = currentAuthGeneration()
    let album
    try {
        album = await albumMutation(`/albums/${encodeURIComponent(albumId)}`, {
            method: 'PUT',
            headers: authHeaders(token),
            body: JSON.stringify(data),
            signal: options.signal,
        }, { timeoutMs: UPDATE_REQUEST_TIMEOUT_MS, retries: 0 })
    } catch (error) {
        if (!isReconcilableUpdateError(error)) throw error
        album = await reconcileAlbumUpdate(token, albumId, data, options.signal, session, error)
    }
    invalidateAlbumCatalog({ album })
    return album
}

export async function updateGalleryOrder(token, ordering, options = {}) {
    const result = await apiFetch('/admin/gallery-order', {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify(ordering),
        signal: options.signal,
    })
    clearApiCache()
    clearExploreClientState()
    invalidateCatalogSnapshots()
    return result
}

export async function addImagesToAlbum(token, albumId, images, options = {}) {
    const result = await albumMutation(`/albums/${encodeURIComponent(albumId)}/images`, {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ images }),
        signal: options.signal,
    }, { timeoutMs: 60_000 })
    invalidateAlbumCatalog()
    return result
}

export async function deleteAlbum(token, albumId, options = {}) {
    const result = await albumMutation(`/albums/${encodeURIComponent(albumId)}`, {
        method: 'DELETE',
        headers: authHeaders(token),
        signal: options.signal,
    }, { timeoutMs: 60_000, missingAfterPending: true })
    invalidateAlbumCatalog({ deletedAlbumId: albumId })
    return result
}

export async function deleteImages(token, albumId, keys, options = {}) {
    const result = await albumMutation(`/albums/${encodeURIComponent(albumId)}/delete-images`, {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ keys }),
        signal: options.signal,
    }, { timeoutMs: 60_000, missingAfterPending: true, onPending: options.onPending })
    invalidateAlbumCatalog()
    return result
}

export async function updateImageThumbnail(token, albumId, rawKey, data, options = {}) {
    const result = await albumMutation(`/albums/${encodeURIComponent(albumId)}/images`, {
        method: 'PATCH',
        headers: authHeaders(token),
        body: JSON.stringify({ rawKey, ...data }),
        signal: options.signal,
    })
    invalidateAlbumCatalog()
    return result
}

async function adminUserAction(name, args) {
    const actions = await import('./adminUsers')
    return actions[name]({ apiFetch, authHeaders, albumMutation, ApiError }, ...args)
}

export function createUser(...args) { return adminUserAction('createUser', args) }
export function listUsersPage(...args) { return adminUserAction('listUsersPage', args) }
export function listUsers(...args) { return adminUserAction('listUsers', args) }
export function deleteUser(...args) { return adminUserAction('deleteUser', args) }
export function editUser(...args) { return adminUserAction('editUser', args) }

export function fetchCostReport(token, options = {}) {
    return apiFetch('/admin/costs', {
        headers: authHeaders(token),
        signal: options.signal,
    }, { timeoutMs: 30_000, retries: 0 })
}

export function fetchAnalyticsReport(token, range = 30, options = {}) {
    return apiFetch(`/admin/analytics?range=${encodeURIComponent(range)}`, {
        headers: authHeaders(token),
        signal: options.signal,
    }, { timeoutMs: 30_000, retries: 0 })
}

export function fetchGoogleDriveUsage(token, options = {}) {
    return apiFetch('/admin/drive-usage', {
        headers: authHeaders(token),
        signal: options.signal,
    }, { timeoutMs: 60_000, retries: 0 })
}

export function fetchRawPhotoFolder(token, folderId = '', options = {}) {
    const query = folderId ? `?folder=${encodeURIComponent(folderId)}` : ''
    return apiFetch(`/admin/raw-photos${query}`, {
        headers: authHeaders(token),
        signal: options.signal,
    }, { timeoutMs: 30_000, retries: 0 })
}

export function fetchGitHubAnalytics(token, options = {}) {
    const query = options.repo ? `?repo=${encodeURIComponent(options.repo)}` : ''
    return apiFetch(`/admin/github-analytics${query}`, {
        headers: authHeaders(token),
        signal: options.signal,
    }, { timeoutMs: 30_000, retries: 0 })
}

export function fetchSiteHealth(token, options = {}) {
    return apiFetch('/admin/site-health', {
        headers: authHeaders(token),
        signal: options.signal,
    }, { timeoutMs: 20_000, retries: 0 })
}

export function fetchAuditLog(token, days = 7, options = {}) {
    return apiFetch(`/admin/audit-log?days=${encodeURIComponent(days)}`, {
        headers: authHeaders(token),
        signal: options.signal,
    }, { timeoutMs: 20_000, retries: 0 })
}

// Backup metadata stays on a separate admin-only endpoint.
export function fetchDriveBackupStatus(token, albumIds, options = {}) {
    return apiFetch('/admin/drive-backups', {
        method: 'POST', headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ albumIds }), signal: options.signal,
    })
}

export function retryDriveBackup(token, albumId) {
    return apiFetch('/admin/drive-backups', {
        method: 'POST', headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ albumIds: [albumId], action: 'retry' }),
    })
}
