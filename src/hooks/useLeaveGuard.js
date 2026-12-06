import { useEffect } from 'react'

// Pages flag work that leaving would cancel (an upload in progress). The admin
// sidebar asks before navigating away, and the browser asks before the tab is
// closed or reloaded.
const active = new Set()

export function pendingWorkMessage() {
    for (const entry of active) return entry.message
    return null
}

export function useLeaveGuard(busy, message = 'An upload is still running. Leaving cancels it.') {
    useEffect(() => {
        if (!busy) return undefined
        const entry = { message }
        active.add(entry)
        const warn = (event) => {
            event.preventDefault()
            event.returnValue = ''
        }
        window.addEventListener('beforeunload', warn)
        return () => {
            active.delete(entry)
            window.removeEventListener('beforeunload', warn)
        }
    }, [busy, message])
}
