import { render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import MuseumLoading from './MuseumLoading'

afterEach(() => { vi.restoreAllMocks() })

it('looks the same wherever it is shown from, and fills on from where the last one was', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(20000)
    const line = container => container.querySelector('.museum-loading-progress i').style.animationDelay
    const page = render(<MuseumLoading />)
    expect(page.getByRole('status').textContent).toContain('Opening the gallery')
    expect(line(page.container)).toMatch(/^-?0ms$/)
    const html = page.container.innerHTML
    page.unmount()
    clock.mockReturnValue(20700)
    const gallery = render(<MuseumLoading />)
    expect(line(gallery.container)).toBe('-700ms')
    expect(gallery.container.innerHTML.replace('-700ms', '0ms')).toBe(html.replace('-0ms', '0ms'))
    // Gone once the hall is there; the next visit begins anew.
    gallery.rerender(<MuseumLoading leaving />)
    expect(gallery.container.firstChild.className).toContain('museum-loading--leaving')
    gallery.unmount()
    clock.mockReturnValue(21000)
    expect(line(render(<MuseumLoading />).container)).toMatch(/^-?0ms$/)
})
