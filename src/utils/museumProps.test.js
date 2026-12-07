import { describe, expect, it } from 'vitest'
import { focusedMuseumProp, museumPropsIn, registerMuseumProp } from './museumProps'

const at = (x, y, z) => ({ x, y, z })

describe('usable props', () => {
    it('offers the prop in front of the visitor, within reach, in the walked world only', () => {
        const gallery = {}
        const wing = {}
        let rung = 0
        const bell = registerMuseumProp({ id: 'prop:bell', scope: gallery, position: [0, 1.1, -1.5], radius: 0.2, label: 'Ring the bell', use: () => { rung += 1 } })
        const lamp = registerMuseumProp({ id: 'prop:lamp', scope: wing, position: [0, 1.1, -1.5], radius: 0.2, label: 'Light the lamp', use: () => {} })
        const ahead = at(0, -0.3, -1)
        const length = Math.hypot(ahead.x, ahead.y, ahead.z)
        const direction = at(ahead.x / length, ahead.y / length, ahead.z / length)

        const focused = focusedMuseumProp(gallery, at(0, 1.6, 0), direction)
        expect(focused).toMatchObject({ kind: 'prop', id: 'prop:bell', label: 'Ring the bell' })
        focused.use()
        expect(rung).toBe(1)
        expect(focusedMuseumProp(wing, at(0, 1.6, 0), direction).id).toBe('prop:lamp')
        // Looking away, or too far off, offers nothing.
        expect(focusedMuseumProp(gallery, at(0, 1.6, 0), at(1, 0, 0))).toBeNull()
        expect(focusedMuseumProp(gallery, at(0, 1.6, 6), at(0, 0, -1))).toBeNull()

        bell()
        lamp()
        expect(museumPropsIn(gallery)).toEqual([])
        expect(focusedMuseumProp(gallery, at(0, 1.6, 0), direction)).toBeNull()
    })
})
