import { useCallback, useRef, useState } from 'react'

// notify(message, kind = 'success', { action: { label, onClick }, duration })
// An action toast (e.g. "Undo") stays longer so there is time to use it.
export function useAdminToasts() {
    const [toasts, setToasts] = useState([])
    const sequence = useRef(0)
    const notify = useCallback((message, kind = 'success', options = {}) => {
        if (!message) return
        const id = ++sequence.current
        const action = options?.action?.label && typeof options.action.onClick === 'function'
            ? { label: options.action.label, onClick: options.action.onClick }
            : null
        const duration = Number.isFinite(options?.duration) ? options.duration : undefined
        setToasts((current) => [...current.slice(-2), { id, message, kind, action, duration }])
    }, [])
    const dismiss = useCallback((id) => setToasts((current) => current.filter((item) => item.id !== id)), [])
    return { toasts, notify, dismiss }
}
