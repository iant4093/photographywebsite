import { Suspense, lazy, useState, useEffect, useRef, useMemo, useCallback, useDeferredValue } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router'
import useNavigationState from '../hooks/useNavigationState'
import { useUploadProgress } from '../hooks/useUploadProgress'
import { useAuth } from '../context/auth'
import AdminToasts from '../components/AdminToasts'
import { AdminPage, EmptyState, LoadError, Notice, PanelLoading } from '../components/admin/AdminKit'
import AlbumsToolbar from '../components/admin/albums/AlbumsToolbar'
import AlbumRow from '../components/admin/albums/AlbumRow'
import AlbumEditor from '../components/admin/albums/AlbumEditor'
import AlbumMediaManager from '../components/admin/albums/AlbumMediaManager'
import {
    ADMIN_MEDIA_PAGE_SIZE,
    albumCatalogParams,
    filterAlbumGroups,
    isCurrentAlbumCover,
    managementMediaKey,
    photoSelectionKey,
    shareLink,
} from '../components/admin/albums/albumHelpers'
import '../components/admin/albums/albums.css'
import { useAdminToasts } from '../hooks/useAdminToasts'
import useAdminAlbumCatalog from '../hooks/useAdminAlbumCatalog'
import useDriveBackupStatus from '../hooks/useDriveBackupStatus'
import useConfirm from '../hooks/useConfirm'
import { useLeaveGuard } from '../hooks/useLeaveGuard'
import { processImage, processVideo, extractFrameFromVideoElement } from '../utils/mediaUtils'
import { fetchAlbumMediaPage } from '../utils/api'
import {
    listUsersPage,
    updateAlbum,
    updateGalleryOrder,
    deleteImages,
    requestUploadUrl,
    uploadFileToS3,
    addImagesToAlbum,
    updateImageThumbnail,
} from '../utils/adminApi'
import { createMediaUploadSession, UPLOAD_RETRY_HINT } from '../utils/mediaUpload'
import { sortGalleryAlbums, sortGalleryCategories } from '../utils/galleryOrder'
import { localDateTimeValue, publishAtIso, publishScheduleError } from '../utils/publishSchedule'

// The photo viewer (and its share/readiness helpers) loads only when a photo opens.
const PhotoLightbox = lazy(() => import('../components/PhotoLightbox'))

const HIGHLIGHT_MS = 2500

function scopeName(scope) {
    return scope === 'public' ? 'Main gallery' : scope === 'unlisted' ? 'Link only' : scope
}

// Where an album is listed on this page: its type and scope (or null if unknown).
function albumPlace(album) {
    if (!album) return null
    const type = album.type === 'video' ? 'video' : 'photo'
    if (album.visibility === 'public' || album.visibility === 'unlisted') return { type, scope: album.visibility }
    return album.ownerEmail ? { type, scope: album.ownerEmail } : null
}

function placeSearch({ type, scope, album, q }) {
    const params = new URLSearchParams()
    params.set('type', type)
    if (scope && scope !== 'public') params.set('scope', scope)
    if (album) params.set('album', album)
    if (q) params.set('q', q)
    return `?${params}`
}

function isTypingTarget(target) {
    if (!(target instanceof Element)) return false
    return Boolean(target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'))
        || target.isContentEditable
}

// Albums admin page — full CRUD for main gallery, link-only, and per-client albums.
// URL: ?type=photo|video&scope=public|unlisted|<client email>&q=<title>&album=<id>
function ManageAlbums() {
    const [searchParams, setSearchParams] = useSearchParams()
    const location = useLocation()
    const navigationType = useNavigationType()
    const typeFilter = searchParams.get('type') === 'video' ? 'video' : 'photo'
    // Scope: 'public' for main gallery, 'unlisted' for link-only, or a client email
    const scope = searchParams.get('scope') || 'public'
    const deepLinkAlbumId = searchParams.get('album') || ''
    const urlQuery = searchParams.get('q') || ''

    const { getIdToken } = useAuth()

    const updateParams = useCallback((changes, options) => {
        setSearchParams((current) => {
            const next = new URLSearchParams(current)
            for (const [name, value] of Object.entries(changes)) {
                if (value == null || value === '' || (name === 'scope' && value === 'public')) next.delete(name)
                else next.set(name, value)
            }
            return next
        }, options)
    }, [setSearchParams])
    const setScope = useCallback((value) => updateParams({ scope: value, album: null }), [updateParams])
    const setType = useCallback((value) => updateParams({ type: value, album: null }), [updateParams])

    const [users, setUsers] = useState([])
    const [usersChecked, setUsersChecked] = useState(false)
    const [userSearch, setUserSearch] = useState('')
    const [viewMode, setViewMode] = useNavigationState('viewMode', 'manage')

    // Editing state
    const [editingAlbum, setEditingAlbum] = useState(null)
    const [editTitle, setEditTitle] = useState('')
    const [editDesc, setEditDesc] = useState('')
    const [editDate, setEditDate] = useState('')
    const [editCategory, setEditCategory] = useState('')
    const [editPublish, setEditPublish] = useState('')
    const [editFocusPublish, setEditFocusPublish] = useState(false)
    const [editOriginal, setEditOriginal] = useState(null)
    const [confirm, confirmDialog] = useConfirm()

    // Title search: the field updates at once; the URL follows with replace
    // (no history entry per keystroke). Back/forward restores the URL's search.
    const [titleSearch, setTitleSearchState] = useState(urlQuery)
    const [syncedLocation, setSyncedLocation] = useState(location.key)
    if (syncedLocation !== location.key) {
        setSyncedLocation(location.key)
        if (navigationType === 'POP' && urlQuery !== titleSearch) setTitleSearchState(urlQuery)
    }
    const setTitleSearch = useCallback((value) => {
        setTitleSearchState(value)
        updateParams({ q: value.trim() ? value : null }, { replace: true })
    }, [updateParams])
    const deferredSearch = useDeferredValue(titleSearch)
    const searchRef = useRef(null)

    // Album detail view (images) — tracks which albumId is expanded
    const [expandedAlbumId, setExpandedAlbumId] = useState(null)
    const [albumImages, setAlbumImages] = useState([])
    const [lightboxImageKey, setLightboxImageKey] = useState(null)
    const [lightboxNotice, setLightboxNotice] = useState(null)
    const [deletingImageKey, setDeletingImageKey] = useState(null)
    const [savingFavorites, setSavingFavorites] = useState(() => new Set())
    const favoriteRequests = useRef(new Set())
    const [loadingImages, setLoadingImages] = useState(false)
    const [loadingMoreMedia, setLoadingMoreMedia] = useState(false)
    const [mediaNextCursor, setMediaNextCursor] = useState(null)
    const [addingFiles, setAddingFiles] = useState([])
    const [addingVideoFiles, setAddingVideoFiles] = useState([]) // [{ file, time }]
    const [uploadingMore, setUploadingMore] = useState(false)
    // Leaving the page cancels the upload, so ask first.
    useLeaveGuard(uploadingMore)
    const uploadSession = useRef(null)
    useEffect(() => () => uploadSession.current?.cancel(), [])
    const { progress: uploadProgress, startUpload } = useUploadProgress()
    const addFilesRef = useRef(null)

    // Per-video thumbnail editing state
    const [editingThumbKey, setEditingThumbKey] = useState(null) // rawKey of video being edited
    const [editingThumbTime, setEditingThumbTime] = useState(0)
    const [updatingThumb, setUpdatingThumb] = useState(false)
    const scrubberVideoRef = useRef(null)  // ref to the scrubber's <video> element

    const { toasts, notify, dismiss } = useAdminToasts()
    const setActionSuccess = useCallback((message) => notify(message), [notify])
    const setActionError = useCallback((message) => notify(message, 'error'), [notify])
    const [categoryFilter, setCategoryFilter] = useNavigationState('categoryFilter', '')
    const [collapsedCategories, setCollapsedCategories] = useNavigationState('collapsedCategories', () => new Set())
    const mediaRequest = useRef(0)
    const mediaController = useRef(null)
    useEffect(() => () => mediaController.current?.abort(), [])
    const [savingOrder, setSavingOrder] = useState(false)
    const [savingAlbumIds, setSavingAlbumIds] = useState(() => new Set())
    const albumCardRefs = useRef(new Map())
    const registerRow = useCallback((albumId, node) => {
        if (node) albumCardRefs.current.set(albumId, node)
        else albumCardRefs.current.delete(albumId)
    }, [])
    const [highlightId, setHighlightId] = useState(null)
    const [revealId, setRevealId] = useState(null)
    const [deepLinkNotice, setDeepLinkNotice] = useState(null)

    useEffect(() => {
        if (!lightboxNotice) return undefined
        const timer = window.setTimeout(() => setLightboxNotice(null), 4000)
        return () => window.clearTimeout(timer)
    }, [lightboxNotice])

    // Load a small initial directory page. Search requests below query Cognito
    // directly so this page does not need to download every account up front.
    useEffect(() => {
        const controller = new AbortController()
        async function load() {
            try {
                const token = await getIdToken()
                const page = await listUsersPage(token, { limit: 30 }, { signal: controller.signal })
                setUsers(page.users)
            } catch (err) {
                if (err?.name !== 'AbortError') console.error('Failed to load users:', err)
            } finally {
                if (!controller.signal.aborted) setUsersChecked(true)
            }
        }
        load()
        return () => controller.abort()
    }, [getIdToken])

    const selectedOwnerSub = scope === 'public' || scope === 'unlisted'
        ? ''
        : users.find((user) => user.email === scope)?.sub || ''
    const catalogParams = useMemo(
        () => albumCatalogParams(
            scope,
            typeFilter,
            selectedOwnerSub ? [{ email: scope, sub: selectedOwnerSub }] : [],
        ),
        [scope, typeFilter, selectedOwnerSub],
    )

    const {
        albums, setAlbums, patch: patchCatalogAlbum, remove: removeCatalogAlbum, restore: restoreCatalogAlbum,
        loading, loadingMore, refreshing, catalogError, retry: retryCatalog,
    } = useAdminAlbumCatalog(catalogParams, getIdToken, scope === 'public' || scope === 'unlisted' ? '' : scope,
    // A client's albums are found by account. Wait for the account list, so they are not loaded twice.
    scope === 'public' || scope === 'unlisted' || Boolean(selectedOwnerSub) || usersChecked)
    const catalogKey = `${scope}:${typeFilter}`
    const catalogKeyRef = useRef(catalogKey)
    useEffect(() => { catalogKeyRef.current = catalogKey }, [catalogKey])

    // Check Drive backups once the whole catalog is known, not per page.
    const backupIds = useMemo(
        () => (loading || loadingMore ? null : albums.map((album) => album.albumId)),
        [albums, loading, loadingMore],
    )
    const { statuses: backupStatuses, refresh: refreshBackupStatus, retry: retryBackup } = useDriveBackupStatus(backupIds, getIdToken, notify)

    useEffect(() => {
        const term = userSearch.trim()
        if (!term) return undefined
        const controller = new AbortController()
        const timeout = window.setTimeout(async () => {
            try {
                const token = await getIdToken()
                const page = await listUsersPage(
                    token,
                    { limit: 30, search: term },
                    { signal: controller.signal },
                )
                setUsers((current) => {
                    const selected = current.find((user) => user.email === scope)
                    const next = selected && !page.users.some((user) => user.email === selected.email)
                        ? [selected, ...page.users]
                        : page.users
                    return next
                })
            } catch (err) {
                if (err?.name !== 'AbortError') console.error('Failed to search users:', err)
            }
        }, 250)
        return () => {
            window.clearTimeout(timeout)
            controller.abort()
        }
    }, [getIdToken, scope, userSearch])

    const setAlbumSaving = useCallback((albumId, saving) => {
        setSavingAlbumIds((current) => {
            const next = new Set(current)
            if (saving) next.add(albumId)
            else next.delete(albumId)
            return next
        })
    }, [])

    const patchAlbum = useCallback((albumId, patch) => {
        const oldTop = albumCardRefs.current.get(albumId)?.getBoundingClientRect().top
        patchCatalogAlbum(albumId, { ...patch, albumId })
        if (Number.isFinite(oldTop) && !Object.hasOwn(patch, 'category')) {
            window.requestAnimationFrame(() => {
                const newTop = albumCardRefs.current.get(albumId)?.getBoundingClientRect().top
                if (Number.isFinite(newTop) && newTop !== oldTop) window.scrollBy(0, newTop - oldTop)
            })
        }
    }, [patchCatalogAlbum])

    const canReorderGallery = scope === 'public' && viewMode === 'arrange' && !loadingMore && !refreshing && !catalogError

    async function moveAlbum(album, direction) {
        if (!canReorderGallery || savingOrder) return
        const category = album.category || 'Uncategorized'
        const categoryAlbums = sortGalleryAlbums(
            albums.filter((item) => (item.category || 'Uncategorized') === category),
        )
        const currentIndex = categoryAlbums.findIndex((item) => item.albumId === album.albumId)
        const targetIndex = currentIndex + direction
        if (currentIndex < 0 || targetIndex < 0 || targetIndex >= categoryAlbums.length) return

        const reorderedCategory = [...categoryAlbums]
        const movingAlbum = reorderedCategory[currentIndex]
        reorderedCategory[currentIndex] = reorderedCategory[targetIndex]
        reorderedCategory[targetIndex] = movingAlbum
        const orderedIds = sortedCategories.flatMap((name) => (
            name === category ? reorderedCategory : groupedAlbums[name]
        )).map((item) => item.albumId)
        const positions = new Map(orderedIds.map((albumId, index) => [albumId, index]))
        const previousAlbums = albums

        setActionError('')
        setSavingOrder(true)
        setAlbums((current) => current.map((item) => ({
            ...item,
            galleryOrder: positions.get(item.albumId),
        })))
        try {
            const token = await getIdToken()
            await updateGalleryOrder(token, { albumType: typeFilter, albumIds: orderedIds })
            setActionSuccess('Order saved.')

        } catch (error) {
            setAlbums(previousAlbums)
            setActionError(error.message)
        } finally {
            setSavingOrder(false)
        }
    }

    async function moveCategory(category, direction) {
        if (!canReorderGallery || savingOrder) return
        const currentIndex = sortedCategories.indexOf(category)
        const targetIndex = currentIndex + direction
        if (currentIndex < 0 || targetIndex < 0 || targetIndex >= sortedCategories.length) return

        const reorderedCategories = [...sortedCategories]
        const movingCategory = reorderedCategories[currentIndex]
        reorderedCategories[currentIndex] = reorderedCategories[targetIndex]
        reorderedCategories[targetIndex] = movingCategory
        const positions = new Map(reorderedCategories.map((name, index) => [name, index]))
        const previousAlbums = albums

        setActionError('')
        setSavingOrder(true)
        setAlbums((current) => current.map((item) => ({
            ...item,
            galleryCategoryOrder: positions.get(item.category || 'Uncategorized'),
        })))
        try {
            const token = await getIdToken()
            await updateGalleryOrder(token, {
                albumType: typeFilter,
                categoryNames: reorderedCategories,
            })
            setActionSuccess('Order saved.')

        } catch (error) {
            setAlbums(previousAlbums)
            setActionError(error.message)
        } finally {
            setSavingOrder(false)
        }
    }

    const previousCatalogScope = useRef(`${scope}:${typeFilter}`)
    useEffect(() => {
        const key = `${scope}:${typeFilter}`
        if (previousCatalogScope.current === key) return
        previousCatalogScope.current = key
        mediaRequest.current += 1
        mediaController.current?.abort()
        const timer = window.setTimeout(() => {
            setExpandedAlbumId(null)
            setAlbumImages([])
            setLightboxImageKey(null)
            setMediaNextCursor(null)
            setEditingAlbum(null)
            setEditOriginal(null)
            setViewMode('manage')
            setCategoryFilter('')
            setCollapsedCategories(new Set())
        }, 0)
        return () => { window.clearTimeout(timer); mediaRequest.current += 1 }
    }, [scope, typeFilter, setCategoryFilter, setCollapsedCategories, setViewMode])

    function enterArrangeMode() {
        if (loadingMore || refreshing || catalogError) return
        mediaRequest.current += 1
        mediaController.current?.abort()
        setExpandedAlbumId(null)
        setAlbumImages([])
        setLightboxImageKey(null)
        setMediaNextCursor(null)
        setCategoryFilter('')
        setCollapsedCategories(new Set(sortedCategories))
        setViewMode('arrange')
    }

    async function toggleAlbumImages(album) {
        const request = ++mediaRequest.current
        mediaController.current?.abort()
        if (expandedAlbumId === album.albumId) {
            // Collapse
            setExpandedAlbumId(null)
            setAlbumImages([])
            setLightboxImageKey(null)
            setMediaNextCursor(null)
            setAddingFiles([])
            setAddingVideoFiles([])
            return
        }
        setExpandedAlbumId(album.albumId)
        setAlbumImages([])
        setLightboxImageKey(null)
        const controller = new AbortController()
        mediaController.current = controller
        setAddingFiles([])
        setAddingVideoFiles([])
        setMediaNextCursor(null)
        setLoadingImages(true)
        try {
            const token = await getIdToken()
            const page = await fetchAlbumMediaPage(
                token,
                album.albumId,
                { limit: ADMIN_MEDIA_PAGE_SIZE },
                {
                    signal: controller.signal,
                    onDeletionRecovered: updated => {
                        if (request === mediaRequest.current && updated) patchAlbum(album.albumId, updated)
                    },
                },
            )
            if (request !== mediaRequest.current) return
            setAlbumImages(page.items)
            setMediaNextCursor(page.nextCursor)
            if (page.album) patchAlbum(album.albumId, page.album)
        } catch (err) {
            if (request !== mediaRequest.current) return
            console.error('Failed to load album images:', err)
            setExpandedAlbumId(null)
            setActionError(err.message)
        } finally {
            if (request === mediaRequest.current) setLoadingImages(false)
        }
    }

    async function loadMoreMedia() {
        if (!expandedAlbumId || !mediaNextCursor || loadingMoreMedia) return
        const request = mediaRequest.current
        setLoadingMoreMedia(true)
        setActionError('')
        try {
            const token = await getIdToken()
            const page = await fetchAlbumMediaPage(
                token,
                expandedAlbumId,
                { limit: ADMIN_MEDIA_PAGE_SIZE, cursor: mediaNextCursor },
            )
            if (request !== mediaRequest.current) return
            setAlbumImages((current) => {
                const keys = new Set(current.map(managementMediaKey).filter(Boolean))
                return [...current, ...page.items.filter((item) => !keys.has(managementMediaKey(item)))]
            })
            setMediaNextCursor(page.nextCursor)
            if (page.album) patchAlbum(expandedAlbumId, page.album)
        } catch (err) {
            setActionError(err.message)
        } finally {
            setLoadingMoreMedia(false)
        }
    }

    const handleVideoFileChange = (e) => {
        const files = Array.from(e.target.files)
        setAddingVideoFiles(files.map(file => ({ file, time: 0 })))
    }

    const handleVideoTimeChange = (index, newTime) => {
        setAddingVideoFiles(prev => {
            const copy = [...prev]
            copy[index].time = newTime
            return copy
        })
    }

    // Start editing album metadata
    function startEdit(album, focusPublish = false) {
        const original = {
            albumId: album.albumId,
            title: album.title,
            description: album.description || '',
            category: album.category || '',
            // Parse ISO date to YYYY-MM-DD for the date input
            date: album.createdAt ? album.createdAt.split('T')[0] : '',
            publish: album.publishAt ? localDateTimeValue(new Date(album.publishAt)) : '',
        }
        setEditingAlbum(album.albumId)
        setEditOriginal(original)
        setEditFocusPublish(focusPublish)
        setEditTitle(original.title)
        setEditDesc(original.description)
        setEditCategory(original.category)
        setEditDate(original.date)
        setEditPublish(original.publish)
    }

    const editDirty = Boolean(editingAlbum && editOriginal && (
        editTitle !== editOriginal.title
        || editDesc !== editOriginal.description
        || editCategory !== editOriginal.category
        || editDate !== editOriginal.date
        || editPublish !== editOriginal.publish
    ))

    // Put focus back on the row's "⋯" button (the row may have re-rendered or moved).
    function focusRowMenu(albumId) {
        window.requestAnimationFrame(() => {
            albumCardRefs.current.get(albumId)?.querySelector('.admin-albums-menu-trigger')?.focus()
        })
    }

    function closeEditor(albumId) {
        setEditingAlbum(null)
        setEditOriginal(null)
        if (albumId) focusRowMenu(albumId)
    }

    // Opening another editor or action asks first, but only if something changed.
    async function confirmDiscardEdits() {
        if (!editDirty) return true
        const discard = await confirm({
            title: 'Discard changes?',
            message: `Your edits to “${editOriginal.title}” aren’t saved.`,
            confirmLabel: 'Discard',
            danger: true,
        })
        if (discard) {
            setEditingAlbum(null)
            setEditOriginal(null)
        }
        return discard
    }

    // A link-only album's publish time: set, moved, or cleared (null).
    function publishTimeChange(album) {
        if (album?.visibility !== 'unlisted') return {}
        const current = album.publishAt ? localDateTimeValue(new Date(album.publishAt)) : ''
        if (editPublish === current) return {}
        if (!editPublish) return { publishAt: null }
        const problem = publishScheduleError(editPublish)
        if (problem) throw new Error(problem)
        return { publishAt: publishAtIso(editPublish) }
    }

    async function changeSchedule(album, updates, message) {
        setActionError('')
        setAlbumSaving(album.albumId, true)
        try {
            const token = await getIdToken()
            const updated = await updateAlbum(token, album.albumId, updates)
            if (updated?.visibility && updated.visibility !== album.visibility && scope === album.visibility) {
                removeCatalogAlbum(album.albumId)
            } else {
                patchAlbum(album.albumId, { ...updates, ...(updated || {}), publishAt: updated?.publishAt ?? null })
            }
            // A cancel can come after the publish time; the answer knows.
            setActionSuccess(updated?.visibility === 'public' ? 'Album published.' : message)
        } catch (err) {
            setActionError(err.message)
        } finally {
            setAlbumSaving(album.albumId, false)
        }
    }

    // Save album edits
    async function saveEdit(albumId) {
        setActionError('')
        setAlbumSaving(albumId, true)
        try {
            // Only what changed here: this list may hold values that were
            // edited in another tab since.
            const updates = {}
            if (editTitle !== editOriginal.title) updates.title = editTitle
            if (editDesc !== editOriginal.description) updates.description = editDesc
            if (editCategory !== editOriginal.category) updates.category = editCategory
            if (editDate && editDate !== editOriginal.date) updates.createdAt = new Date(editDate + 'T12:00:00').toISOString()
            Object.assign(updates, publishTimeChange(albums.find((album) => album.albumId === albumId)))
            if (!Object.keys(updates).length) {
                closeEditor(albumId)
                setActionSuccess('Album updated.')
                return
            }
            const token = await getIdToken()
            const updated = await updateAlbum(token, albumId, updates)
            patchAlbum(albumId, {
                ...updates,
                ...(updated || {}),
                ...(Object.hasOwn(updates, 'publishAt') ? { publishAt: updated?.publishAt ?? null } : {}),
            })
            if ((updated?.category ?? editCategory) !== editOriginal.category) {
                // The answer has no category order, and the one from the old
                // category would move the whole new category.
                setAlbums((current) => {
                    const category = current.find((album) => album.albumId === albumId)?.category
                    const neighbor = current.find((album) => album.albumId !== albumId && album.category === category)
                    return current.map((album) => (album.albumId === albumId
                        ? { ...album, galleryCategoryOrder: neighbor?.galleryCategoryOrder } : album))
                })
            }
            closeEditor(albumId)
            setActionSuccess('Album updated.')
            refreshBackupStatus()

        } catch (err) {
            setActionError(err.message)
        } finally {
            setAlbumSaving(albumId, false)
        }
    }

    // Move an album to Recently deleted right away; the toast offers Undo.
    async function handleDelete(album) {
        const albumId = album.albumId
        setActionError('')
        setAlbumSaving(albumId, true)
        try {
            const token = await getIdToken()
            await updateAlbum(token, albumId, { trash: true })
            removeCatalogAlbum(albumId)
            notify('Moved to Recently deleted.', 'success', {
                action: { label: 'Undo', onClick: () => undoDelete(album, catalogKey) },
            })
            if (editingAlbum === albumId) {
                setEditingAlbum(null)
                setEditOriginal(null)
            }
            if (expandedAlbumId === albumId) {
                mediaRequest.current += 1
                mediaController.current?.abort()
                setExpandedAlbumId(null)
                setAlbumImages([])
                setLightboxImageKey(null)
                setMediaNextCursor(null)
            }

        } catch (err) {
            setActionError(err.message)
        } finally {
            setAlbumSaving(albumId, false)
        }
    }

    // Same restore call Recently deleted uses, then refresh this list.
    async function undoDelete(album, fromCatalog) {
        try {
            const token = await getIdToken()
            const restored = await updateAlbum(token, album.albumId, { restore: true })
            if (catalogKeyRef.current === fromCatalog) {
                restoreCatalogAlbum({ ...album, ...(restored || {}) })
                retryCatalog()
            }
            setActionSuccess(`“${album.title}” restored.`)
        } catch (err) {
            setActionError(err.message || 'Couldn’t restore it. Try Recently deleted.')
        }
    }

    async function copyShareLink(link) {
        try {
            if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
            await navigator.clipboard.writeText(link)
            setActionSuccess('Link copied.')
        } catch {
            notify(
                <span className="admin-albums-copy-fallback">
                    Couldn’t copy. Select the link and copy it:
                    <input
                        readOnly
                        className="admin-input"
                        value={link}
                        aria-label="Share link"
                        onFocus={(event) => event.currentTarget.select()}
                    />
                </span>,
                'error',
            )
        }
    }



    // Remove specific image
    async function handleRemoveImage(img, fromLightbox = false) {
        if (deletingImageKey) return
        const key = managementMediaKey(img)
        if (!key) {
            const message = 'Refresh the album and try again.'
            setActionError(message)
            if (fromLightbox) setLightboxNotice({ message, kind: 'error' })
            return
        }
        const expandedAlbum = albums.find((album) => album.albumId === expandedAlbumId)
        const deletingCover = isCurrentAlbumCover(expandedAlbum, img)
        const albumId = expandedAlbumId
        const requestScope = mediaRequest.current
        const confirmed = await confirm(deletingCover
            ? { title: 'This is the album cover. Remove it?', message: 'Another item becomes the cover.', confirmLabel: 'Remove', danger: true }
            : { title: 'Remove this item?', confirmLabel: 'Remove', danger: true })
        // The album panel may have closed or changed while the dialog was open.
        if (!confirmed || requestScope !== mediaRequest.current) return
        let removalShown = false
        let cleanupPending = false
        const showRemoved = (albumPatch, pending = false) => {
            if (removalShown || requestScope !== mediaRequest.current) return
            removalShown = true
            if (fromLightbox) {
                const index = albumImages.findIndex((item) => managementMediaKey(item) === key)
                const remaining = albumImages.filter((item) => managementMediaKey(item) !== key)
                const nextIndex = Math.min(Math.max(index, 0), remaining.length - 1)
                setLightboxImageKey((current) => {
                    if (current !== key) return current
                    return remaining.length ? photoSelectionKey(remaining[nextIndex], nextIndex) : null
                })
                setLightboxNotice({ message: pending ? 'Photo removed.'
                    : deletingCover ? 'Removed. Cover updated.' : 'Photo deleted.', kind: 'success' })
            }
            setAlbumImages((current) => current.filter((item) => managementMediaKey(item) !== key))
            patchAlbum(albumId, albumPatch || {
                imageCount: Math.max(0, Number(expandedAlbum?.imageCount || albumImages.length) - 1),
            })
        }
        setActionError('')
        setDeletingImageKey(key)
        try {
            const token = await getIdToken()
            const result = await deleteImages(token, albumId, [key], {
                onPending: () => {
                    cleanupPending = true
                    showRemoved(null, true)
                    setDeletingImageKey((current) => current === key ? null : current)
                    setActionSuccess('Removed.')
                },
            })
            showRemoved(result?.album)
            if (cleanupPending && result?.album && requestScope === mediaRequest.current) patchAlbum(albumId, result.album)
            refreshBackupStatus()
            setActionSuccess(deletingCover ? 'Removed. Cover updated.' : 'Item removed.')

        } catch (err) {
            const message = cleanupPending
                ? 'Removed. Refresh to confirm.'
                : err.message || 'Item could not be removed.'
            setActionError(message)
            if (fromLightbox) setLightboxNotice({ message, kind: 'error' })
        } finally {
            setDeletingImageKey((current) => current === key ? null : current)
        }
    }

    async function handleToggleFavorite(img, fromLightbox = false) {
        const rawKey = managementMediaKey(img)
        const albumId = expandedAlbumId
        const requestScope = mediaRequest.current
        if (!rawKey) {
            const message = 'Refresh the album and try again.'
            setActionError(message)
            if (fromLightbox) setLightboxNotice({ message, kind: 'error' })
            return
        }
        if (favoriteRequests.current.has(rawKey)) return
        favoriteRequests.current.add(rawKey)
        setSavingFavorites(new Set(favoriteRequests.current))
        try {
            const token = await getIdToken()
            const isFavorite = img.isFavorite !== true
            const result = await updateImageThumbnail(token, albumId, rawKey, { isFavorite })
            if (mediaRequest.current === requestScope) {
                setAlbumImages(current => current.map(item => managementMediaKey(item) === rawKey
                    ? { ...item, ...result.item, isFavorite } : item))
            }
            setActionSuccess(isFavorite ? 'Featured.' : 'Unfeatured.')
            if (fromLightbox) setLightboxNotice({ message: isFavorite ? 'Featured.' : 'Unfeatured.', kind: 'success' })
        } catch (err) {
            setActionError(err.message || "Couldn't save. Try again.")
            if (fromLightbox) setLightboxNotice({ message: err.message || "Couldn't save.", kind: 'error' })
        } finally {
            favoriteRequests.current.delete(rawKey)
            setSavingFavorites(new Set(favoriteRequests.current))
        }
    }

    // Set an image as the album cover
    async function handleSetCover(img, fromLightbox = false) {
        const imgKey = managementMediaKey(img)
        if (!imgKey) {
            const message = 'Refresh the album and try again.'
            setActionError(message)
            if (fromLightbox) setLightboxNotice({ message, kind: 'error' })
            return
        }
        setActionError('')
        try {
            const token = await getIdToken()
            const updates = {
                coverImageUrl: imgKey,
                coverThumbKey: img.thumbKey || '',
                coverBlurhash: img.blurhash || ''
            };

            setAlbumSaving(expandedAlbumId, true)
            const updated = await updateAlbum(token, expandedAlbumId, updates)
            patchAlbum(expandedAlbumId, { ...updates, ...(updated || {}) })
            setActionSuccess('Cover updated.')
            if (fromLightbox) setLightboxNotice({ message: 'Cover updated.', kind: 'success' })

        } catch (err) {
            setActionError(err.message)
            if (fromLightbox) setLightboxNotice({ message: err.message || 'Cover could not be updated.', kind: 'error' })
        } finally {
            setAlbumSaving(expandedAlbumId, false)
        }
    }



    // Change the thumbnail of an already-uploaded video using the scrubber's video element
    async function handleChangeVideoThumbnail(img) {
        const rawKey = managementMediaKey(img)

        if (!rawKey) {
            setActionError('Refresh the album and try again.')
            return
        }

        if (!scrubberVideoRef.current) {
            setActionError('Video is still loading.')
            return
        }

        setUpdatingThumb(true)
        setActionError('')
        try {
            // 1. Extract frame from the already-loaded scrubber video element
            const { thumbnail, blurhash } = await extractFrameFromVideoElement(scrubberVideoRef.current)

            // A content-derived suffix also avoids stale legacy CloudFront cache entries.
            const baseName = rawKey.split('/').slice(0, -1).join('/')
            const fileName = rawKey.split('/').pop()
            const contentSuffix = (blurhash || String(thumbnail.size)).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)
            const thumbKey = `${baseName}/thumb_${fileName}_${contentSuffix}.jpg`

            // 2. Upload the new thumbnail to S3 with the unique key
            const token = await getIdToken()
            const thumbUpload = await requestUploadUrl(
                token, expandedAlbumId, thumbKey, 'image/jpeg', thumbnail.size, 'thumbnail'
            )
            await uploadFileToS3(thumbUpload.uploadUrl, thumbnail, thumbUpload.requiredHeaders)
            const persistedThumbKey = thumbUpload.key || thumbKey

            // 3. Persist the new thumbKey + blurhash to DynamoDB
            const result = await updateImageThumbnail(token, expandedAlbumId, rawKey, {
                thumbKey: persistedThumbKey,
                blurhash,
            })

            // 4. Patch the visible item without collapsing or reloading the panel.
            const updatedItem = result.item || { ...img, thumbKey: persistedThumbKey, blurhash }
            setAlbumImages((current) => current.map((item) => (
                managementMediaKey(item) === rawKey ? updatedItem : item
            )))
            const expandedAlbum = albums.find((album) => album.albumId === expandedAlbumId)
            if (isCurrentAlbumCover(expandedAlbum, img)) {
                patchAlbum(expandedAlbumId, {
                    coverThumbKey: persistedThumbKey,
                    coverThumbnailUrl: updatedItem.thumbnailUrl || '',
                    coverBlurhash: blurhash,
                })
            }

            setEditingThumbKey(null)
            setActionSuccess('Thumbnail updated.')

        } catch (err) {
            setActionError(err.message)
        } finally {
            setUpdatingThumb(false)
        }
    }

    // Add more images/videos to an existing album
    async function handleAddImages() {
        const isVideo = typeFilter === 'video'
        if (isVideo && !addingVideoFiles.length) return
        if (!isVideo && !addingFiles.length) return
        if (!expandedAlbumId) return

        setUploadingMore(true)
        const transfer = startUpload(isVideo ? addingVideoFiles.map(({ file }) => file) : addingFiles)
        setActionError('')
        const expandedAlbum = albums.find((a) => a.albumId === expandedAlbumId)
        try {
            const entries = isVideo ? addingVideoFiles : addingFiles.map(file => ({ file }))
            if (!uploadSession.current?.matches(entries, expandedAlbumId)) {
                uploadSession.current = createMediaUploadSession({
                    albumId: expandedAlbumId, entries, video: isVideo,
                    s3Prefix: expandedAlbum?.s3Prefix || `albums/${expandedAlbumId}/`,
                })
            }
            const session = uploadSession.current
            const finalItems = await session.run({
                getIdToken, transfer,
                prepare: isVideo ? (file, time, _index, options) => processVideo(file, time, options)
                    : (file, _time, _index, options) => processImage(file, options),
            })
            transfer.finalize()
            const result = await addImagesToAlbum(await getIdToken(), expandedAlbumId, finalItems)
            uploadSession.current = null

            setAddingFiles([])
            setAddingVideoFiles([])
            if (addFilesRef.current) addFilesRef.current.value = ''
            const added = isVideo ? addingVideoFiles.length : addingFiles.length
            setActionSuccess(`Added ${added} ${isVideo ? 'video' : 'photo'}${added === 1 ? '' : 's'}.`)
            refreshBackupStatus()
            // If every prior media page is loaded, append the freshly signed
            // records. Otherwise keep the current page stable and update count.
            if (!mediaNextCursor && Array.isArray(result.items)) {
                setAlbumImages((current) => {
                    const items = new Map(current.map(item => [managementMediaKey(item), item]))
                    result.items.forEach(item => items.set(managementMediaKey(item), item))
                    return [...items.values()]
                })
            }
            patchAlbum(expandedAlbumId, result.album || {
                imageCount: Number(expandedAlbum?.imageCount || albumImages.length) + finalItems.length,
            })

        } catch (err) {
            setActionError(`${err.message || 'Upload failed.'} ${UPLOAD_RETRY_HINT}`)
        } finally {
            transfer.stop()
            setUploadingMore(false)
        }
    }

    // Filter users by search
    const filteredUsers = useMemo(() => {
        return users.filter((u) =>
            u.email.toLowerCase().includes(userSearch.toLowerCase())
        )
    }, [users, userSearch]);

    // Derived list of existing categories for autocomplete
    const existingCategories = useMemo(() => {
        return [...new Set(albums.map(a => a.category).filter(Boolean))]
    }, [albums]);

    // Group albums by category
    const albumGroups = useMemo(() => {
        const grouped = albums.reduce((acc, album) => {
            const cat = album.category || 'Uncategorized';
            if (!acc[cat]) acc[cat] = [];
            acc[cat].push(album);
            return acc;
        }, {});

        for (const category of Object.keys(grouped)) {
            grouped[category] = sortGalleryAlbums(grouped[category])
        }

        const sorted = sortGalleryCategories(Object.keys(grouped), grouped)

        return { groupedAlbums: grouped, sortedCategories: sorted };
    }, [albums]);
    const { groupedAlbums, sortedCategories } = albumGroups

    const lightboxIndex = lightboxImageKey === null ? -1 : albumImages.findIndex((image, index) => photoSelectionKey(image, index) === lightboxImageKey)
    const lightboxImage = lightboxIndex >= 0 ? albumImages[lightboxIndex] : null
    const lightboxAlbum = albums.find((album) => album.albumId === expandedAlbumId)
    // Protected photos stop opening after a while. Asking for the album again,
    // even one item, renews access, and the viewer then retries the photo.
    async function renewMediaAccess() {
        if (!lightboxAlbum || lightboxAlbum.visibility === 'public') return
        try {
            await fetchAlbumMediaPage(await getIdToken(), lightboxAlbum.albumId, { limit: 1 })
        } catch { /* The viewer offers another try. */ }
    }
    const showPhotoLightbox = typeFilter === 'photo' && expandedAlbumId && lightboxImage
    const navigateLightbox = (direction) => {
        if (!albumImages.length || lightboxIndex < 0 || deletingImageKey || confirmDialog) return
        const nextIndex = (lightboxIndex + direction + albumImages.length) % albumImages.length
        setLightboxImageKey(photoSelectionKey(albumImages[nextIndex], nextIndex))
        setLightboxNotice(null)
    }
    const arranging = viewMode === 'arrange'
    const isVideo = typeFilter === 'video'
    const partialCounts = loadingMore || Boolean(catalogError)
    // Filtering follows a deferred copy of the search so typing stays responsive.
    const query = arranging ? '' : deferredSearch.trim().toLowerCase()
    const typedQuery = arranging ? '' : titleSearch.trim()
    const { matchesByCategory, visibleCategories } = useMemo(
        () => filterAlbumGroups(albumGroups, query, categoryFilter),
        [albumGroups, query, categoryFilter],
    )
    const categoryCounts = Object.fromEntries(sortedCategories.map((name) => [name, groupedAlbums[name].length]))
    const scopeLabel = scopeName(scope)
    const countLabel = loading && albums.length === 0
        ? 'Loading…'
        : `${albums.length}${partialCounts ? '+' : ''} ${typeFilter} album${albums.length === 1 ? '' : 's'}`

    function closeMedia() {
        mediaRequest.current += 1
        mediaController.current?.abort()
        setExpandedAlbumId(null)
        setAlbumImages([])
        setLightboxImageKey(null)
        setMediaNextCursor(null)
    }

    function toggleCategory(cat) {
        setCollapsedCategories((current) => {
            const next = new Set(current)
            if (next.has(cat)) next.delete(cat)
            else next.add(cat)
            return next
        })
    }

    function handleRowAction(action, album) {
        if (action === 'copy-link') return copyShareLink(shareLink(album))
        if (action === 'retry-backup') return retryBackup(album.albumId)
        // Unsaved edits ask first; otherwise the action runs right away.
        if (editDirty) {
            return confirmDiscardEdits().then((discard) => (discard ? runRowAction(action, album) : undefined))
        }
        return runRowAction(action, album)
    }

    function runRowAction(action, album) {
        if (action === 'edit') return startEdit(album)
        if (action === 'schedule') return startEdit(album, true)
        if (action === 'media') return toggleAlbumImages(album)
        if (action === 'publish-now') return changeSchedule(album, { visibility: 'public' }, 'Album published.')
        if (action === 'cancel-schedule') return changeSchedule(album, { publishAt: null }, 'Schedule cancelled.')
        if (action === 'trash') return handleDelete(album)
        return undefined
    }

    // Rows are memoized; hand them stable callbacks that call the latest handlers.
    const latest = useRef({})
    useEffect(() => {
        latest.current = { handleRowAction, moveAlbum }
    })
    const onRowAction = useCallback((action, album) => latest.current.handleRowAction?.(action, album), [])
    const onMoveAlbum = useCallback((album, direction) => latest.current.moveAlbum?.(album, direction), [])

    // "/" focuses the title search unless the user is typing or a dialog is open.
    useEffect(() => {
        const onKeyDown = (event) => {
            if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return
            if (isTypingTarget(event.target) || isTypingTarget(document.activeElement)) return
            if (document.querySelector('[role="dialog"], [role="alertdialog"], dialog[open]')) return
            const field = searchRef.current
            if (!field) return
            event.preventDefault()
            field.focus()
            field.select()
        }
        document.addEventListener('keydown', onKeyDown)
        return () => document.removeEventListener('keydown', onKeyDown)
    }, [])

    // Deep link (?album=<id>): once the list can answer, show that row, scroll
    // it into view, mark it briefly, and focus it. If it lives elsewhere, say
    // where with a link to that list.
    const handledDeepLink = useRef('')
    const deepLinkKey = deepLinkAlbumId ? `${catalogKey}:${deepLinkAlbumId}` : ''
    const deepLinkAlbum = deepLinkAlbumId ? albums.find((album) => album.albumId === deepLinkAlbumId) : null
    const deepLinkReady = Boolean(deepLinkKey) && !loading && (Boolean(deepLinkAlbum) || (!loadingMore && !refreshing))
    useEffect(() => {
        if (!deepLinkReady || handledDeepLink.current === deepLinkKey) return undefined
        handledDeepLink.current = deepLinkKey
        const controller = new AbortController()
        if (deepLinkAlbum) {
            const frame = window.requestAnimationFrame(() => {
                const cat = deepLinkAlbum.category || 'Uncategorized'
                const title = String(deepLinkAlbum.title || '').toLowerCase()
                setDeepLinkNotice(null)
                setViewMode('manage')
                setCategoryFilter((current) => (current && current !== cat ? '' : current))
                setCollapsedCategories((current) => {
                    if (!current.has(cat)) return current
                    const next = new Set(current)
                    next.delete(cat)
                    return next
                })
                if (titleSearch.trim() && !title.includes(titleSearch.trim().toLowerCase())) setTitleSearch('')
                setHighlightId(deepLinkAlbumId)
                setRevealId(deepLinkAlbumId)
            })
            return () => window.cancelAnimationFrame(frame)
        }
        const here = { type: typeFilter, scope }
        ;(async () => {
            let notice
            try {
                const token = await getIdToken()
                const page = await fetchAlbumMediaPage(token, deepLinkAlbumId, { limit: 1 }, { signal: controller.signal })
                const album = page?.album
                const place = albumPlace(album)
                const title = album?.title ? `“${album.title}”` : 'That album'
                if (!album) {
                    notice = { message: 'That album wasn’t found. It may have been deleted.' }
                } else if (album.trashedAt) {
                    notice = { message: `${title} is in Recently deleted.`, to: '/admin/recently-deleted', label: 'Open Recently deleted' }
                } else if (place && (place.type !== here.type || place.scope !== here.scope)) {
                    notice = {
                        message: `${title} isn’t in ${scopeName(here.scope)} ${here.type} albums. It’s in ${scopeName(place.scope)} (${place.type}).`,
                        to: { search: placeSearch({ ...place, album: deepLinkAlbumId }) },
                        label: 'Show it',
                    }
                } else {
                    notice = { message: `${title} isn’t in this list.` }
                }
            } catch (error) {
                if (controller.signal.aborted) return
                notice = { message: error?.status === 404 ? 'That album wasn’t found. It may have been deleted.' : 'That album isn’t in this list.' }
            }
            if (!controller.signal.aborted) setDeepLinkNotice({ key: deepLinkKey, ...notice })
        })()
        return () => {
            controller.abort()
            if (handledDeepLink.current === deepLinkKey) handledDeepLink.current = ''
        }
        // Runs once per deep link when the list is ready; later edits don't re-run it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [deepLinkReady, deepLinkKey])

    // Scroll to and focus a revealed row once it is rendered.
    useEffect(() => {
        if (!revealId) return undefined
        const node = albumCardRefs.current.get(revealId)
        if (!node) return undefined
        const frame = window.requestAnimationFrame(() => {
            const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
            node.scrollIntoView?.({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
            node.focus({ preventScroll: true })
            setRevealId(null)
        })
        return () => window.cancelAnimationFrame(frame)
    })

    useEffect(() => {
        if (!highlightId) return undefined
        const timer = window.setTimeout(() => setHighlightId(null), HIGHLIGHT_MS)
        return () => window.clearTimeout(timer)
    }, [highlightId])

    const otherType = isVideo ? 'photo' : 'video'
    const otherScopes = scope === 'public' ? ['unlisted'] : scope === 'unlisted' ? ['public'] : ['public', 'unlisted']
    const noMatch = (
        <div className="admin-albums-nomatch">
            <p>No match here.</p>
            <div className="admin-albums-nomatch-actions">
                <button type="button" className="admin-button is-small" onClick={() => updateParams({ type: otherType, album: null, q: typedQuery })}>
                    Try {otherType} albums
                </button>
                {otherScopes.map((value) => (
                    <button key={value} type="button" className="admin-button is-small" onClick={() => updateParams({ scope: value, album: null, q: typedQuery })}>
                        Try {scopeName(value)}
                    </button>
                ))}
            </div>
        </div>
    )
    const visibleNotice = deepLinkNotice?.key === deepLinkKey ? deepLinkNotice : null

    return (
        <AdminPage
            title="Albums"
            description={`${countLabel} · ${scopeLabel}`}
            className="admin-albums"
            actions={<Link to={isVideo ? '/admin/upload?type=video' : '/admin/upload'} className="admin-button is-primary">New album</Link>}
        >
            <AdminToasts toasts={toasts} dismiss={dismiss} />
            {confirmDialog && createPortal(<div className="admin-albums-confirm-layer">{confirmDialog}</div>, document.body)}

            {showPhotoLightbox && (
                <Suspense fallback={null}>
                    <PhotoLightbox
                        images={albumImages}
                        index={lightboxIndex}
                        ariaLabel="Manage photo viewer"
                        onMediaError={renewMediaAccess}
                        onClose={() => { setLightboxImageKey(null); setLightboxNotice(null) }}
                        onNext={() => navigateLightbox(1)}
                        onPrevious={() => navigateLightbox(-1)}
                        adminControls={{
                            isCover: isCurrentAlbumCover(lightboxAlbum, lightboxImage),
                            savingCover: savingAlbumIds.has(expandedAlbumId),
                            savingFavorite: savingFavorites.has(managementMediaKey(lightboxImage)),
                            deleting: Boolean(deletingImageKey),
                            notice: lightboxNotice,
                            onSetCover: (image) => handleSetCover(image, true),
                            onToggleFavorite: (image) => handleToggleFavorite(image, true),
                            onDelete: (image) => handleRemoveImage(image, true),
                        }}
                    />
                </Suspense>
            )}

            <AlbumsToolbar
                type={typeFilter}
                onTypeChange={setType}
                scope={scope}
                onScopeChange={setScope}
                userSearch={userSearch}
                onUserSearch={setUserSearch}
                users={filteredUsers}
                search={titleSearch}
                onSearch={setTitleSearch}
                searchRef={searchRef}
                categories={sortedCategories}
                categoryCounts={categoryCounts}
                partialCounts={partialCounts}
                categoryFilter={categoryFilter}
                onCategoryFilter={setCategoryFilter}
                arranging={arranging}
                canArrange={scope === 'public'}
                arrangeDisabled={!arranging && (loadingMore || loading || refreshing || Boolean(catalogError))}
                arrangeLabel={arranging ? 'Done' : loadingMore ? 'Loading all albums…' : 'Arrange'}
                onToggleArrange={() => (arranging ? setViewMode('manage') : enterArrangeMode())}
            />

            {visibleNotice && (
                <Notice
                    tone="warn"
                    action={visibleNotice.to ? <Link to={visibleNotice.to} className="admin-button is-small">{visibleNotice.label}</Link> : undefined}
                >
                    {visibleNotice.message}
                </Notice>
            )}
            {canReorderGallery && !loading && albums.length > 0 && (
                <p role="status" className="admin-albums-note">Use the arrows to reorder. Changes save as you go.</p>
            )}
            {loadingMore && !loading && <p role="status" className="admin-albums-note">Loading remaining albums…</p>}
            {catalogError && albums.length > 0 && (
                <Notice tone="bad" action={<button type="button" className="admin-button is-small" onClick={retryCatalog}>Retry album loading</button>}>
                    {catalogError}
                </Notice>
            )}

            <div aria-busy={loading || loadingMore || refreshing} className="admin-albums-groups">
                {loading && albums.length === 0 ? (
                    <PanelLoading label="Loading albums" />
                ) : catalogError && albums.length === 0 ? (
                    <LoadError title="Couldn’t load albums." message={catalogError} onRetry={retryCatalog} />
                ) : albums.length === 0 && !typedQuery ? (
                    <EmptyState>No albums found.</EmptyState>
                ) : visibleCategories.length === 0 ? (
                    <EmptyState>{query || typedQuery ? noMatch : 'No albums found.'}</EmptyState>
                ) : visibleCategories.map((cat) => {
                    const collapsed = collapsedCategories.has(cat)
                    const matching = matchesByCategory[cat]
                    const rows = collapsed ? [] : matching
                    const total = groupedAlbums[cat].length
                    const categoryIndex = sortedCategories.indexOf(cat)
                    return (
                        <section key={cat} className="admin-albums-group">
                            <div className="admin-albums-group-header">
                                <h2>{cat}</h2>
                                <span className="admin-albums-count">
                                    {query ? `${matching.length} of ${total}` : `${total}${partialCounts ? '+' : ''}`} album{total === 1 && !partialCounts ? '' : 's'}
                                </span>
                                <span className="admin-albums-group-actions">
                                    {canReorderGallery && (
                                        <span className="admin-albums-arrows is-row">
                                            <button type="button" onClick={() => moveCategory(cat, -1)} disabled={categoryIndex === 0 || savingOrder}
                                                aria-label={`Move ${cat} category earlier`} title="Move category earlier">↑</button>
                                            <button type="button" onClick={() => moveCategory(cat, 1)} disabled={categoryIndex === sortedCategories.length - 1 || savingOrder}
                                                aria-label={`Move ${cat} category later`} title="Move category later">↓</button>
                                        </span>
                                    )}
                                    <button type="button" className="admin-button is-quiet is-small" aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${cat}`}
                                        aria-expanded={!collapsed} onClick={() => toggleCategory(cat)}>
                                        {collapsed ? 'Show albums' : 'Hide albums'}
                                    </button>
                                </span>
                            </div>
                            {rows.length > 0 && (
                                <ul className="admin-albums-list">
                                    {rows.map((album, albumIndex) => {
                                        const editing = editingAlbum === album.albumId
                                        const expanded = expandedAlbumId === album.albumId
                                        return (
                                            <AlbumRow
                                                key={album.albumId}
                                                album={album}
                                                type={typeFilter}
                                                scope={scope}
                                                arranging={arranging}
                                                showArrows={canReorderGallery}
                                                canMoveUp={albumIndex > 0}
                                                canMoveDown={albumIndex < groupedAlbums[cat].length - 1}
                                                movingDisabled={savingOrder}
                                                onMove={onMoveAlbum}
                                                backup={backupStatuses[album.albumId]}
                                                saving={savingAlbumIds.has(album.albumId)}
                                                expanded={expanded}
                                                highlighted={highlightId === album.albumId}
                                                onAction={onRowAction}
                                                registerRow={registerRow}
                                            >
                                                {editing || expanded ? (
                                                    <>
                                                        {editing && (
                                                            <AlbumEditor
                                                                album={album}
                                                                values={{ title: editTitle, description: editDesc, category: editCategory, date: editDate, publish: editPublish }}
                                                                onChange={(patch) => {
                                                                    if ('title' in patch) setEditTitle(patch.title)
                                                                    if ('description' in patch) setEditDesc(patch.description)
                                                                    if ('category' in patch) setEditCategory(patch.category)
                                                                    if ('date' in patch) setEditDate(patch.date)
                                                                    if ('publish' in patch) setEditPublish(patch.publish)
                                                                }}
                                                                categories={existingCategories}
                                                                saving={savingAlbumIds.has(album.albumId)}
                                                                focusPublish={editFocusPublish}
                                                                onSave={() => saveEdit(album.albumId)}
                                                                onCancel={() => closeEditor(album.albumId)}
                                                            />
                                                        )}
                                                        {expanded && (
                                                            <AlbumMediaManager
                                                                album={album}
                                                                type={typeFilter}
                                                                items={albumImages}
                                                                loading={loadingImages}
                                                                nextCursor={mediaNextCursor}
                                                                loadingMore={loadingMoreMedia}
                                                                onLoadMore={loadMoreMedia}
                                                                onClose={closeMedia}
                                                                addFilesRef={addFilesRef}
                                                                addCount={isVideo ? addingVideoFiles.length : addingFiles.length}
                                                                uploading={uploadingMore}
                                                                uploadProgress={uploadProgress}
                                                                onPhotoFiles={(e) => setAddingFiles(Array.from(e.target.files))}
                                                                onVideoFiles={handleVideoFileChange}
                                                                addingVideoFiles={addingVideoFiles}
                                                                onVideoTimeChange={handleVideoTimeChange}
                                                                onAdd={handleAddImages}
                                                                savingFavorites={savingFavorites}
                                                                onOpenPhoto={setLightboxImageKey}
                                                                onSetCover={(img) => handleSetCover(img)}
                                                                onToggleFavorite={(img) => handleToggleFavorite(img)}
                                                                onRemove={(img) => handleRemoveImage(img)}
                                                                editingThumbKey={editingThumbKey}
                                                                setEditingThumbKey={setEditingThumbKey}
                                                                editingThumbTime={editingThumbTime}
                                                                setEditingThumbTime={setEditingThumbTime}
                                                                onScrubberVideo={(el) => { scrubberVideoRef.current = el }}
                                                                onScrubberRefused={renewMediaAccess}
                                                                updatingThumb={updatingThumb}
                                                                onSaveThumb={handleChangeVideoThumbnail}
                                                            />
                                                        )}
                                                    </>
                                                ) : null}
                                            </AlbumRow>
                                        )
                                    })}
                                </ul>
                            )}
                        </section>
                    )
                })}
            </div>
        </AdminPage>
    )
}

export default ManageAlbums
