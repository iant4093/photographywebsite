import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import VideoLightbox from './VideoLightbox'

const images = [
    { id: 'one', url: 'https://media.test/one.mp4' },
    { id: 'two', url: 'https://media.test/two.mp4' },
]

beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
})

it('opens with the keyboard on Play, so Space pauses instead of closing', () => {
    const onClose = vi.fn(), onNext = vi.fn()
    render(<VideoLightbox images={images} index={0} title="Films" onClose={onClose} onNext={onNext} onPrevious={vi.fn()} />)
    const play = screen.getByRole('button', { name: 'Play video' })
    expect(play).toHaveFocus()
    // A browser turns Space on a focused button into a click on it.
    fireEvent.click(play)
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(play, { key: 'ArrowRight' })
    expect(onNext).toHaveBeenCalledOnce()
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Video position' }), { key: 'ArrowRight' })
    expect(onNext).toHaveBeenCalledOnce()
})
