import { expect, it } from 'vitest'
import { createMuseumCeilingFieldGeometry } from './museumCeilingPainting'

it('fills each field edge to edge, facing the floor, whatever its size', () => {
    for (const [width, depth] of [[3.1, 1.4], [0.6, 5], [0.9, 0.9]]) {
        const geometry = createMuseumCeilingFieldGeometry([{ x: 2, y: 5, z: -3, width, depth }])
        geometry.computeBoundingBox()
        const { min, max } = geometry.boundingBox
        expect([min.x, max.x, min.z, max.z]).toEqual([2 - width / 2, 2 + width / 2, -3 - depth / 2, -3 + depth / 2].map(value => expect.closeTo(value, 4)))
        const [position, index] = [geometry.getAttribute('position'), geometry.index]
        // First triangle turns clockwise seen from above: it is drawn from below.
        const [a, b, c] = [0, 1, 2].map(corner => [position.getX(index.getX(corner)), position.getZ(index.getX(corner))])
        expect((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).toBeGreaterThan(0)
        expect(geometry.getAttribute('normal').getY(0)).toBe(-1)
    }
})
