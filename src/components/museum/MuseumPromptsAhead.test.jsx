import { act, render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import MuseumPromptsAhead from './MuseumPromptsAhead'

it('paints one of each prompt out of sight and out of reach, once a visit', () => {
    vi.useFakeTimers()
    const { container, unmount } = render(<MuseumPromptsAhead />)
    expect(container.children.length).toBe(3)
    for (const each of container.children) {
        expect(each.getAttribute('aria-hidden')).toBe('true')
        // (The wheel has buttons.)
        expect(each.hasAttribute('inert') || !each.querySelector('button, a, input')).toBe(true)
    }
    act(() => { vi.advanceTimersByTime(2000) })
    expect(container.children.length).toBe(0)
    unmount()
    expect(render(<MuseumPromptsAhead />).container.children.length).toBe(0)
    vi.useRealTimers()
})
