import { expect, it, vi } from 'vitest'
import { onMuseumKitRenderer, setMuseumKitRenderer } from './kitRenderer'

it('tells the kit of every renderer, whichever of the two is there first, and of its going', () => {
    const [early, late] = [vi.fn(), vi.fn()]
    onMuseumKitRenderer(early)
    expect(early).not.toHaveBeenCalled()
    setMuseumKitRenderer('first')
    onMuseumKitRenderer(late)
    setMuseumKitRenderer(null)
    setMuseumKitRenderer('second')
    for (const told of [early, late]) expect(told.mock.calls.flat()).toEqual(['first', null, 'second'])
})
