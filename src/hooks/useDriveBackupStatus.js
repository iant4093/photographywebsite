import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchDriveBackupStatus, retryDriveBackup } from '../utils/adminApi'

// A backup still running after this many checks is looked at again when the
// tab is opened again, not forever.
const MAX_ROUNDS = 20
const isRunning = (item) => ['queued', 'syncing'].includes(item?.status)

// Keyed on the sorted, de-duplicated id set: reordering or patching albums
// never re-polls. Pass null (or []) until the catalog is complete so the whole
// set is checked once, not again for every page that arrives.
export default function useDriveBackupStatus(albumIds, getIdToken, notify) {
    const [statuses, setStatuses] = useState({})
    const [revision, setRevision] = useState(0)
    const previous = useRef({})
    const polledRevision = useRef(-1)
    const idsKey = JSON.stringify([...new Set(Array.isArray(albumIds) ? albumIds.filter(Boolean) : [])].sort())
    const refresh = useCallback(() => setRevision((value) => value + 1), [])
    useEffect(() => {
        const ids = JSON.parse(idsKey)
        // Removing albums needs no new request when every remaining status is
        // known and settled; an explicit refresh always checks again.
        const known = polledRevision.current === revision && ids.every((id) => (
            previous.current[id] && !isRunning(previous.current[id])
        ))
        const controller = new AbortController()
        let timer
        let attempts = 0
        let rounds = 0
        let complete = false
        let polling = false
        async function poll() {
            if (document.hidden || polling || controller.signal.aborted || !ids.length) return
            polling = true
            window.clearTimeout(timer)
            try {
                const token = await getIdToken()
                // After one full check, only backups still running can change.
                const asked = complete ? ids.filter((id) => isRunning(previous.current[id])) : ids
                const items = []
                for (let offset = 0; offset < asked.length; offset += 100) {
                    if (controller.signal.aborted) return
                    const result = await fetchDriveBackupStatus(token, asked.slice(offset, offset + 100), { signal: controller.signal })
                    items.push(...result.items)
                }
                if (controller.signal.aborted) return
                const checked = Object.fromEntries(items.map((item) => [item.albumId, item]))
                const next = complete ? { ...previous.current, ...checked } : checked
                for (const item of items) {
                    if (isRunning(previous.current[item.albumId])) {
                        if (item.status === 'synced') notify('Google Drive backup updated.')
                        if (item.status === 'failed') notify('Your gallery is saved. A Drive backup needs attention; use Retry backup on the album.', 'error')
                    }
                }
                previous.current = next
                complete = true
                polledRevision.current = revision
                setStatuses(next)
                if (items.some(isRunning) && ++rounds < MAX_ROUNDS) {
                    timer = window.setTimeout(poll, Math.min(30000, 3000 * 2 ** Math.min(attempts++, 3)))
                }
            } catch {
                if (!controller.signal.aborted) {
                    setStatuses(Object.fromEntries(ids.map((id) => [id, { status: 'unavailable' }])))
                    if (attempts++ < 3) timer = window.setTimeout(poll, 15000)
                }
            } finally {
                polling = false
            }
        }
        const visibility = () => { if (!document.hidden) { window.clearTimeout(timer); rounds = 0; if (!polling) complete = false; poll() } }
        if (ids.length && !known) poll()
        document.addEventListener('visibilitychange', visibility)
        return () => { controller.abort(); window.clearTimeout(timer); document.removeEventListener('visibilitychange', visibility) }
    }, [idsKey, revision, getIdToken, notify])
    const retry = useCallback(async (albumId) => {
        try {
            const token = await getIdToken()
            await retryDriveBackup(token, albumId)
            notify('Drive backup queued.')
            refresh()
        } catch (error) { notify(error.message, 'error') }
    }, [getIdToken, notify, refresh])
    return { statuses, refresh, retry }
}
