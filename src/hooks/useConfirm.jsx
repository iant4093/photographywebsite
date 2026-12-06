import { useCallback, useRef, useState } from 'react'
import { ConfirmDialog } from '../components/admin/AdminKit'

// Promise-based replacement for window.confirm:
//   const [confirm, confirmDialog] = useConfirm()   (import useConfirm from "../hooks/useConfirm")
//   if (!(await confirm({ title, message, confirmLabel, danger: true }))) return
//   ...render {confirmDialog} somewhere in the page.
export default function useConfirm() {
    const [request, setRequest] = useState(null)
    const resolver = useRef(null)
    const confirm = useCallback((options) => new Promise(resolve => {
        resolver.current?.(false)
        resolver.current = resolve
        setRequest(options)
    }), [])
    const settle = (answer) => {
        resolver.current?.(answer)
        resolver.current = null
        setRequest(null)
    }
    const dialog = request
        ? <ConfirmDialog {...request} onConfirm={() => settle(true)} onCancel={() => settle(false)} />
        : null
    return [confirm, dialog]
}
