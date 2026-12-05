import { act, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import MuseumEmoteWheel from './MuseumEmoteWheel'

const key = (type, code, keyName = code) => act(() => {
    window.dispatchEvent(new KeyboardEvent(type, { code, key: keyName, bubbles: true }))
})
const move = (clientX, clientY) => act(() => {
    window.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY, bubbles: true }))
})

describe('museum emote wheel', () => {
    it('keeps a number-key choice when the opening wheel makes the browser report a still cursor', () => {
        const onSelect = vi.fn()
        const inputRef = { current: {} }
        render(<MuseumEmoteWheel enabled inputRef={inputRef} touchMode={false} preview={false} onSelect={onSelect} />)
        key('keydown', 'KeyB', 'b')
        expect(inputRef.current.emoteWheelOpen).toBe(true)
        key('keydown', 'Digit8', '8')
        // The wheel appears under a parked cursor: the browser reports it over
        // an option and sends a mousemove, though nothing moved.
        const option = document.querySelectorAll('.museum-emote-option')[4]
        act(() => { option.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })) })
        act(() => { option.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false })) })
        move(0, 0)
        move(2, 1)
        key('keyup', 'KeyB', 'b')
        expect(onSelect).toHaveBeenCalledWith('renegade')
        expect(inputRef.current.emoteWheelOpen).toBe(false)
    })

    it('still lets a real mouse movement pick a sector', () => {
        const onSelect = vi.fn()
        render(<MuseumEmoteWheel enabled inputRef={{ current: {} }} touchMode={false} preview={false} onSelect={onSelect} />)
        key('keydown', 'KeyB', 'b')
        key('keydown', 'Digit8', '8')
        move(window.innerWidth / 2, window.innerHeight / 2)
        // Straight up from the centre: the first sector.
        move(window.innerWidth / 2, window.innerHeight / 2 - 120)
        key('keyup', 'KeyB', 'b')
        expect(onSelect).toHaveBeenCalledTimes(1)
        expect(onSelect.mock.calls[0][0]).not.toBe('renegade')
    })
})
