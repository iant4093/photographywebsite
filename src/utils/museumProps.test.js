import { describe, expect, it } from 'vitest'
import { focusedMuseumProp, museumPropsIn, receiveMuseumProp, registerMuseumProp, relayMuseumProp, rememberedMuseumPropState, setMuseumPropRelay } from './museumProps'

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

    it('tells the relay about this visitor\'s use and hands other visitors\' use to the right prop', () => {
        const garden = {}
        const other = {}
        const sent = []
        const received = []
        const stop = setMuseumPropRelay((scope, id, state) => sent.push({ scope, id, state }))
        const lantern = registerMuseumProp({ id: 'prop:lantern', scope: garden, position: [0, 1, 0], label: 'Blow out', use: () => {},
            receive: event => received.push(event) })
        relayMuseumProp(garden, 'prop:lantern', 0)
        relayMuseumProp(garden, 'prop:bell', 'not a state')
        expect(sent).toEqual([{ scope: garden, id: 'prop:lantern', state: 0 }, { scope: garden, id: 'prop:bell', state: undefined }])
        expect(rememberedMuseumPropState(garden, 'prop:lantern')).toBe(0)

        receiveMuseumProp(garden, 'prop:lantern', { state: 1 })
        receiveMuseumProp(other, 'prop:lantern', { state: 0, restore: true })
        expect(received).toEqual([{ remote: true, state: 1, restore: false }])
        // News for a prop whose room has not mounted yet waits for it.
        expect(rememberedMuseumPropState(other, 'prop:lantern')).toBe(0)
        expect(rememberedMuseumPropState(garden, 'prop:lantern')).toBe(1)

        stop()
        relayMuseumProp(garden, 'prop:lantern', 0)
        expect(sent).toHaveLength(2)
        lantern()
    })
})

