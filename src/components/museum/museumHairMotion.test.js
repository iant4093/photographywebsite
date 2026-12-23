import { BufferAttribute, BufferGeometry, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { museumHairGrain } from './museumHairMotion'

// Two hanging cards, one with its strands running along u in the texture, one along v.
function cards() {
    const geometry = new BufferGeometry()
    const position = []
    const uv = []
    for (const lying of [true, false]) {
        for (const [x, y] of [[0, 0], [0.02, 0], [0, -0.3], [0.02, -0.3]]) {
            position.push(x, y, 0)
            const [across, along] = [x * 5, -y * 3]
            uv.push(...(lying ? [along, across] : [across, along]))
        }
    }
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
    geometry.setIndex([0, 2, 1, 1, 2, 3, 4, 6, 5, 5, 6, 7])
    return geometry
}

it('finds the way the strands run on each card, however it lies in the texture', () => {
    const grain = museumHairGrain(cards(), new Vector3(0.01, 0.1, 0))
    for (const card of [0, 4]) {
        // Down the card only the second number changes; across it only the first.
        expect(grain[(card + 2) * 3]).toBeCloseTo(grain[card * 3], 1)
        expect(grain[(card + 2) * 3 + 1] - grain[card * 3 + 1]).toBeCloseTo(0.9, 1)
        expect(Math.abs(grain[(card + 1) * 3] - grain[card * 3])).toBeCloseTo(0.1, 2)
        // Two centimetres wide, however much of the texture it wears.
        expect(Math.abs(grain[(card + 1) * 3 + 2] - grain[card * 3 + 2])).toBeCloseTo(0.02, 3)
        expect(grain[(card + 2) * 3 + 2]).toBeCloseTo(grain[card * 3 + 2], 2)
    }
})
