import { useCallback, useEffect, useRef, useState } from 'react'
import { MUSEUM_EMOTES, museumEmoteSector } from '../../utils/museumEmotes'
import { MUSEUM_EMOTE_SYMBOLS } from './museumEmoteSymbols'


export default function MuseumEmoteWheel({ enabled, inputRef, touchMode, preview, onSelect }) {
    const [open, setOpen] = useState(false)
    const [selection, setSelection] = useState(-1)
    const wheel = useRef({ open: false, selection: -1, x: 0, y: 0 })
    const touchHold = useRef(null)

    const select = useCallback(index => {
        wheel.current.selection = index
        setSelection(index)
    }, [])

    const show = useCallback(() => {
        if (wheel.current.open) return
        wheel.current = { open: true, selection: -1, x: 0, y: 0, pointer: null, moved: false }
        inputRef.current.emoteWheelOpen = true
        inputRef.current.lookX = 0
        inputRef.current.lookY = 0
        setSelection(-1)
        setOpen(true)
    }, [inputRef])

    const close = useCallback((index = -1) => {
        wheel.current.open = false
        inputRef.current.emoteWheelOpen = false
        setOpen(false)
        if (index >= 0) onSelect(MUSEUM_EMOTES[index].id)
    }, [inputRef, onSelect])

    useEffect(() => {
        if (!enabled) return
        function keyDown(event) {
            const control = event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"], [role="combobox"]')
            if (event.code === 'KeyB' && !control) {
                event.preventDefault()
                if (!event.repeat) show()
            } else if (wheel.current.open && event.code === 'Escape') {
                event.preventDefault()
                event.stopImmediatePropagation()
                close()
            } else if (wheel.current.open && /^[1-8]$/.test(event.key)) {
                event.preventDefault()
                select(Number(event.key) - 1)
            }
        }
        function keyUp(event) {
            if (event.code !== 'KeyB' || !wheel.current.open) return
            event.preventDefault()
            close(wheel.current.selection)
        }
        function mouseMove(event) {
            const current = wheel.current
            if (!current.open || event.sourceCapabilities?.firesTouchEvents) return
            // The wheel appearing under a still cursor makes the browser send a
            // mousemove (and pointerover on an option). Only a real movement may
            // override a number-key choice.
            if (document.pointerLockElement && !event.movementX && !event.movementY) return
            if (!document.pointerLockElement) {
                current.pointer ??= { x: event.clientX, y: event.clientY }
                if (Math.hypot(event.clientX - current.pointer.x, event.clientY - current.pointer.y) < 6) return
            }
            current.moved = true
            if (document.pointerLockElement) {
                current.x += event.movementX
                current.y += event.movementY
                const distance = Math.hypot(current.x, current.y)
                if (distance > 140) {
                    current.x *= 140 / distance
                    current.y *= 140 / distance
                }
            } else {
                current.x = event.clientX - window.innerWidth / 2
                current.y = event.clientY - window.innerHeight / 2
            }
            const index = museumEmoteSector(current.x, current.y)
            if (index !== current.selection) select(index)
        }
        function clickLocked(event) {
            if (wheel.current.open && document.pointerLockElement && event.button === 0) {
                event.preventDefault()
                close(wheel.current.selection)
            }
        }
        function cancel() { close() }
        window.addEventListener('keydown', keyDown, true)
        window.addEventListener('keyup', keyUp, true)
        window.addEventListener('mousemove', mouseMove)
        window.addEventListener('pointerdown', clickLocked, true)
        window.addEventListener('blur', cancel)
        return () => {
            window.removeEventListener('keydown', keyDown, true)
            window.removeEventListener('keyup', keyUp, true)
            window.removeEventListener('mousemove', mouseMove)
            window.removeEventListener('pointerdown', clickLocked, true)
            window.removeEventListener('blur', cancel)
            window.clearTimeout(touchHold.current)
            if (wheel.current.open) close()
        }
    }, [close, enabled, select, show])

    if (!enabled) return null
    return <>
        {(touchMode || preview) && (
            <button className="museum-emote-trigger" type="button" aria-expanded={open}
                onPointerDown={event => {
                    if (event.pointerType === 'touch') touchHold.current = window.setTimeout(show, 260)
                }}
                onPointerUp={() => window.clearTimeout(touchHold.current)}
                onPointerCancel={() => window.clearTimeout(touchHold.current)}
                onContextMenu={event => event.preventDefault()}
                onClick={show}>Emotes</button>
        )}
        {open && (
            <div className="museum-emote-overlay" role="dialog" aria-label="Emote wheel" onPointerDown={event => {
                if (event.target === event.currentTarget) close()
            }}>
                <div className="museum-emote-wheel">
                    <div className="museum-emote-center">
                        <strong>{MUSEUM_EMOTES[selection]?.label ?? 'Emotes'}</strong>
                        <span>{touchMode ? 'Tap an emote' : 'Release B to play'}</span>
                        <button type="button" onClick={() => close()}>Cancel</button>
                    </div>
                    {MUSEUM_EMOTES.map((emote, index) => {
                        const angle = index * Math.PI / 4
                        return <button type="button" key={emote.id} data-selected={selection === index}
                            className="museum-emote-option"
                            style={{ '--wheel-x': Math.sin(angle), '--wheel-y': -Math.cos(angle) }}
                            onFocus={() => select(index)}
                            onPointerEnter={() => { if (wheel.current.moved) select(index) }}
                            onClick={() => close(index)}>
                            <i aria-hidden="true">{MUSEUM_EMOTE_SYMBOLS[index]}</i>
                            <span>{emote.label}</span>
                        </button>
                    })}
                </div>
            </div>
        )}
    </>
}
