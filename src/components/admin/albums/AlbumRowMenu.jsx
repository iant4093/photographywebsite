import { useEffect, useId, useRef, useState } from 'react'

// "⋯" row actions: a real menu button. Arrow keys move, Escape/Tab/outside
// click close, and focus returns to the trigger before an action runs.
export default function AlbumRowMenu({ label, items }) {
    const [open, setOpen] = useState(false)
    const wrapRef = useRef(null)
    const triggerRef = useRef(null)
    const menuRef = useRef(null)
    const menuId = useId()

    const menuItems = () => [...(menuRef.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') || [])]

    useEffect(() => {
        if (!open) return undefined
        menuItems()[0]?.focus()
        const outside = (event) => {
            if (!wrapRef.current?.contains(event.target)) setOpen(false)
        }
        document.addEventListener('pointerdown', outside)
        return () => document.removeEventListener('pointerdown', outside)
    }, [open])

    function close(restoreFocus = true) {
        setOpen(false)
        if (restoreFocus) triggerRef.current?.focus()
    }

    function onMenuKeyDown(event) {
        const list = menuItems()
        const index = list.indexOf(document.activeElement)
        if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            close()
        } else if (event.key === 'Tab') {
            close(false)
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const step = event.key === 'ArrowDown' ? 1 : -1
            list[(index + step + list.length) % list.length]?.focus()
        } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault()
            ;(event.key === 'Home' ? list[0] : list.at(-1))?.focus()
        }
    }

    function onTriggerKeyDown(event) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
        }
    }

    const visible = items.filter(Boolean)
    return (
        <div ref={wrapRef} className="admin-albums-menu-wrap">
            <button
                ref={triggerRef}
                type="button"
                className="admin-albums-menu-trigger"
                aria-label={label}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                onClick={() => setOpen((value) => !value)}
                onKeyDown={onTriggerKeyDown}
            >
                <span aria-hidden="true">⋯</span>
            </button>
            {open && (
                <div ref={menuRef} id={menuId} role="menu" aria-label={label} className="admin-albums-menu" onKeyDown={onMenuKeyDown}>
                    {visible.map((item) => (
                        <div key={item.label} role="none" className={item.separated ? 'is-separated' : undefined}>
                            <button
                                type="button"
                                role="menuitem"
                                tabIndex={-1}
                                disabled={item.disabled}
                                className={item.danger ? 'is-danger' : undefined}
                                onClick={() => { close(); item.onSelect() }}
                            >
                                {item.label}
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}
