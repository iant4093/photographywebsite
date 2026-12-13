import { describe, expect, it } from 'vitest'
import { STAND_WINDOWS, standKitchen } from './DriveInInteriors'

// The snack bar's kitchen, in the stand's frame: the back counter runs to
// x 2.69, the bottle cooler stands beyond it in the corner, and the soda
// fountain (its face at z 0.8) sits on the counter behind the drinks window.
const kitchen = () => standKitchen(STAND_WINDOWS).room.userData.parts
const overlap = (a, b, slack) => ['x', 'y', 'z'].every(axis => Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis]) > slack)

describe('drive-in snack bar kitchen', () => {
    it('keeps everything else out of the bottle cooler', () => {
        const cooler = { min: { x: 2.71, y: 0.3, z: 0.41 }, max: { x: 3.33, y: 2.0, z: 0.98 } }
        const own = part => part.min.x >= 2.7 && part.max.x <= 3.34 && part.min.z >= 0.4 && part.max.z <= 1.0 && part.max.y <= 2.01
        const intruders = kitchen().filter(part => !own(part) && overlap(part, cooler, 0.015))
            .map(part => [part.min, part.max].map(({ x, y, z }) => [x, y, z].map(value => +value.toFixed(3))))
        expect(intruders).toEqual([])
    })

    it('lays the soda fountain\'s labels on its face without two of them sharing a plane', () => {
        const face = kitchen().filter(part => part.min.x > 1.38 && part.max.x < 2.12 && part.max.z > 0.79 && part.max.z < 0.83 && part.min.y > 1.5)
        const fighting = []
        face.forEach((a, i) => face.forEach((b, j) => {
            if (j > i && Math.abs(a.max.z - b.max.z) < 0.002 && overlap({ min: { ...a.min, z: 0 }, max: { ...a.max, z: 1 } }, { min: { ...b.min, z: 0 }, max: { ...b.max, z: 1 } }, 0.001)) fighting.push([i, j])
        }))
        expect(face.length).toBeGreaterThan(4)
        expect(fighting).toEqual([])
    })
})
