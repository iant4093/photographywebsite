import { useCallback, useState } from 'react'

// Overview "Needs attention" items the admin has dismissed, kept in this
// browser. Each key carries the item's version (an alarm's last state change,
// a schedule time…), so the same problem coming back shows up again.
export const ADMIN_DISMISSED_STORAGE_KEY = 'ian-photography-admin-dismissed'
const STORAGE_KEY = ADMIN_DISMISSED_STORAGE_KEY
const KEEP_MS = 60 * 86_400_000

export function clearDismissedAttention() {
    try { window.localStorage.removeItem(STORAGE_KEY) } catch { /* private mode: nothing to clear */ }
}

function read() {
    try {
        const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}')
        const cutoff = Date.now() - KEEP_MS
        return Object.fromEntries(Object.entries(stored).filter(([, at]) => Number(at) > cutoff))
    } catch {
        return {}
    }
}

function write(value) {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value)) } catch { /* private mode: in-memory only */ }
}

export function useDismissedAttention() {
    const [dismissed, setDismissed] = useState(read)
    const dismiss = useCallback((key) => setDismissed((current) => {
        const next = { ...current, [key]: Date.now() }
        write(next)
        return next
    }), [])
    const restore = useCallback((keys) => setDismissed((current) => {
        const next = { ...current }
        for (const key of keys) delete next[key]
        write(next)
        return next
    }), [])
    const isDismissed = useCallback((key) => Boolean(dismissed[key]), [dismissed])
    return { isDismissed, dismiss, restore }
}
