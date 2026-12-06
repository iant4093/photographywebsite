import { useEffect, useState } from 'react'
import AdminToasts from '../components/AdminToasts'
import { AdminPage, EmptyState, LoadError, Panel, PanelLoading } from '../components/admin/AdminKit'
import { useAuth } from '../context/auth'
import { useAdminToasts } from '../hooks/useAdminToasts'
import useConfirm from '../hooks/useConfirm'
import { fetchAlbumsFiltered } from '../utils/api'
import { deleteAlbum, updateAlbum } from '../utils/adminApi'

export const RETENTION_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

const THUMB_STYLE = { width: '4.75rem', height: '3.5rem', flex: 'none', overflow: 'hidden', background: 'var(--admin-rule)', border: '1px solid var(--admin-rule)' }

const formatDate = (time) => new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

function formerPlace(album) {
    const former = album.trashedFrom || {}
    if (former.visibility === 'public') return 'Main gallery'
    if (former.visibility === 'private') return former.ownerEmail ? `Client: ${former.ownerEmail}` : 'One client'
    return former.isShared ? 'Link only (shared)' : 'Link only'
}

function contents(album) {
    const count = Number(album.imageCount)
    const video = album.type === 'video'
    if (!Number.isFinite(count)) return video ? 'Video album' : 'Photo album'
    const noun = video ? 'video' : 'photo'
    return `${video ? 'Video' : 'Photo'} album · ${count} ${noun}${count === 1 ? '' : 's'}`
}

function purgeLabel(album, now) {
    const purgeAt = Date.parse(album.trashedAt) + RETENTION_DAYS * DAY_MS
    if (!Number.isFinite(purgeAt)) return ''
    const days = Math.ceil((purgeAt - now) / DAY_MS)
    if (days <= 0) return 'Deletes today'
    return `Deletes in ${days} day${days === 1 ? '' : 's'}`
}

// Admin: albums moved out of Manage Albums wait here, hidden from everyone,
// for 30 days before they are permanently deleted.
export default function RecentlyDeleted() {
    const { getIdToken } = useAuth()
    const { toasts, notify, dismiss } = useAdminToasts()
    const [albums, setAlbums] = useState([])
    const [state, setState] = useState('loading')
    const [attempt, setAttempt] = useState(0)
    const [busy, setBusy] = useState(() => new Set())
    const [now] = useState(() => Date.now())
    const [confirm, confirmDialog] = useConfirm()

    useEffect(() => {
        let active = true
        getIdToken()
            .then((token) => fetchAlbumsFiltered({ visibility: 'unlisted', trashed: '1', limit: 100 }, token, { force: true }))
            .then((items) => {
                if (!active) return
                setAlbums([...items].sort((a, b) => String(b.trashedAt).localeCompare(String(a.trashedAt))))
                setState('ready')
            }, (error) => {
                if (!active) return
                setState('error')
                notify(error?.message || 'Recently deleted albums could not be loaded.', 'error')
            })
        return () => { active = false }
    }, [attempt, getIdToken, notify])

    const retry = () => {
        setState('loading')
        setAttempt((value) => value + 1)
    }

    async function act(album, work, message) {
        setBusy((current) => new Set(current).add(album.albumId))
        try {
            await work(await getIdToken())
            setAlbums((current) => current.filter((item) => item.albumId !== album.albumId))
            notify(message)
        } catch (error) {
            notify(error?.message || 'That did not work. Try again.', 'error')
        } finally {
            setBusy((current) => {
                const next = new Set(current)
                next.delete(album.albumId)
                return next
            })
        }
    }

    const restore = (album) => act(
        album,
        (token) => updateAlbum(token, album.albumId, { restore: true }),
        `"${album.title}" restored (${formerPlace(album)}).`,
    )

    const deleteForever = async (album) => {
        const ok = await confirm({
            title: `Delete “${album.title}” forever?`,
            message: 'This can’t be undone. Drive backups are kept.',
            confirmLabel: 'Delete',
            danger: true,
        })
        if (!ok) return
        return act(album, (token) => deleteAlbum(token, album.albumId), `"${album.title}" permanently deleted.`)
    }

    return (
        <AdminPage title="Recently deleted" description={`Permanently deleted after ${RETENTION_DAYS} days.`}>
            <AdminToasts toasts={toasts} dismiss={dismiss} />
            {confirmDialog}
            <Panel flush aria-label="Recently deleted">
                {state === 'loading' && <PanelLoading label="Loading recently deleted albums…" block={false} />}
                {state === 'error' && <LoadError title="Recently deleted albums could not be loaded." onRetry={retry} />}
                {state === 'ready' && !albums.length && <EmptyState>Nothing here.</EmptyState>}
                {state === 'ready' && albums.length > 0 && (
                    <ul className="admin-list" aria-label="Recently deleted albums">
                        {albums.map((album) => {
                            const working = busy.has(album.albumId)
                            return (
                                <li key={album.albumId} style={{ flexWrap: 'wrap' }}>
                                    <span aria-hidden="true" style={THUMB_STYLE}>
                                        {album.coverThumbnailUrl && (
                                            <img src={album.coverThumbnailUrl} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                                        )}
                                    </span>
                                    <span className="admin-list-main" style={{ flex: '1 1 14rem' }}>
                                        <span>{album.title}</span>
                                        <small>{contents(album)} · was in {formerPlace(album)}</small>
                                        <small>Deleted {formatDate(album.trashedAt)} · {purgeLabel(album, now)}</small>
                                    </span>
                                    <span style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginLeft: 'auto' }}>
                                        <button type="button" className="admin-button" disabled={working} onClick={() => restore(album)}>
                                            {working ? 'Working…' : 'Restore'}
                                        </button>
                                        <button type="button" className="admin-button is-quiet is-danger-text" disabled={working} onClick={() => deleteForever(album)}>
                                            Delete forever
                                        </button>
                                    </span>
                                </li>
                            )
                        })}
                    </ul>
                )}
            </Panel>
        </AdminPage>
    )
}
