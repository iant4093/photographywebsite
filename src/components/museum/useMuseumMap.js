import { useEffect, useState } from 'react'
import './MuseumMap.css'

const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false" i])'

// M toggles the map while walking; Esc closes it. The map does not pause the
// walk, so pointer lock is left alone: with the pointer locked the browser
// spends Esc on releasing it, which pauses the gallery as always (and that
// closes the map). Without a lock (drag look) Esc is caught here first so
// closing the map does not also pause.
export function useMuseumMap(enabled) {
    const [open, setOpen] = useState(false)
    // Pausing, the paused menu or a renderer restart closes it.
    if (open && !enabled) setOpen(false)

    useEffect(() => {
        if (!enabled) return undefined
        const onKeyDown = (event) => {
            if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
            if (event.code === 'KeyM' && !event.repeat && !event.target?.closest?.(TYPING)) {
                event.preventDefault()
                setOpen(value => !value)
            } else if (event.key === 'Escape' && open) {
                event.preventDefault()
                event.stopImmediatePropagation()
                setOpen(false)
            }
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
    }, [enabled, open])

    return [open && enabled, setOpen]
}
