import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import './admin/admin.css'

const TOAST_DURATION_MS = 4000
const ACTION_TOAST_DURATION_MS = 8000

// Errors stay until dismissed unless a duration is given. Hover or focus
// pauses the timer so an action (e.g. "Undo") never vanishes under the pointer.
function toastDuration(toast) {
    if (Number.isFinite(toast.duration)) return toast.duration
    if (toast.kind === 'error') return null
    return toast.action ? ACTION_TOAST_DURATION_MS : TOAST_DURATION_MS
}

function Toast({ toast, dismiss }) {
    const [paused, setPaused] = useState(false)
    const duration = toastDuration(toast)
    useEffect(() => {
        if (paused || duration == null) return undefined
        const timer = window.setTimeout(() => dismiss(toast.id), duration)
        return () => window.clearTimeout(timer)
    }, [dismiss, duration, paused, toast.id])
    return (
        <div
            role={toast.kind === 'error' ? 'alert' : 'status'}
            aria-atomic="true"
            onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
            onFocus={() => setPaused(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false) }}
            className={`admin-toast${toast.kind === 'error' ? ' is-error' : ''}`}
        >
            <span className="flex-1">{toast.message}</span>
            {toast.action && (
                <button
                    type="button"
                    className="admin-toast-action"
                    onClick={() => {
                        dismiss(toast.id)
                        toast.action.onClick()
                    }}
                >
                    {toast.action.label}
                </button>
            )}
            <button type="button" onClick={() => dismiss(toast.id)} aria-label="Dismiss notification">×</button>
        </div>
    )
}

export default function AdminToasts({ toasts, dismiss }) {
    return createPortal(
        <div aria-label="Notifications" className="pointer-events-none fixed inset-x-4 z-[200] flex flex-col gap-2 sm:left-auto sm:right-6 sm:w-96" style={{ bottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>
            {toasts.map((toast) => <Toast key={toast.id} toast={toast} dismiss={dismiss} />)}
        </div>, document.body,
    )
}
