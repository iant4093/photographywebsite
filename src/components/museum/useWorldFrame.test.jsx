import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MuseumWorld, useInnerWorld, useWorldFrame } from './useWorldFrame'

const fiber = vi.hoisted(() => ({ frame: null }))
vi.mock('@react-three/fiber', () => ({ useFrame: callback => { fiber.frame = callback } }))

const seen = vi.fn()
function Thing() {
    useWorldFrame(seen)
    return null
}
function Room({ open }) {
    return <MuseumWorld value={useInnerWorld(open)}><Thing /></MuseumWorld>
}

describe('useWorldFrame', () => {
    beforeEach(() => { seen.mockClear() })

    it('rests while its world is left, and goes on in the very next frame', () => {
        const world = { left: false }
        render(<MuseumWorld value={world}><Thing /></MuseumWorld>)
        fiber.frame('state', 0.016)
        expect(seen).toHaveBeenCalledExactlyOnceWith('state', 0.016)
        world.left = true
        fiber.frame('state', 0.016)
        expect(seen).toHaveBeenCalledTimes(1)
        world.left = false
        fiber.frame('state', 0.016)
        expect(seen).toHaveBeenCalledTimes(2)
    })

    it('rests in a room that is closed, and in an open one of a world that is left', () => {
        const world = { left: false }
        const house = open => <MuseumWorld value={world}><Room open={open} /></MuseumWorld>
        const { rerender } = render(house(false))
        fiber.frame()
        expect(seen).not.toHaveBeenCalled()
        rerender(house(true))
        fiber.frame()
        expect(seen).toHaveBeenCalledTimes(1)
        world.left = true
        fiber.frame()
        expect(seen).toHaveBeenCalledTimes(1)
    })

    it('always runs outside of any world', () => {
        render(<Thing />)
        fiber.frame('state', 0.016)
        expect(seen).toHaveBeenCalledTimes(1)
    })
})
