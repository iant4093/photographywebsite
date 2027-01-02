import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { layeredIndex } from './museumLayers'

// Two things 40 m apart, each with a full version of six corners and a plain one of three.
function layered(reach = 10) {
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(18 * 3), 3))
    const show = layeredIndex(geometry, [
        { x: 0, z: 0, near: [0, 6], far: [6, 3] },
        { x: 0, z: 40, near: [9, 6], far: [15, 3] },
    ], reach)
    const drawn = () => [...geometry.index.array.slice(0, geometry.drawRange.count)]
    return { geometry, show, drawn }
}

describe('layeredIndex', () => {
    it('draws in full what is within reach and the rest plainly', () => {
        const { show, drawn } = layered()
        expect(drawn()).toEqual([6, 7, 8, 15, 16, 17])
        show({ x: 0, z: 9.9 })
        expect(drawn()).toEqual([0, 1, 2, 3, 4, 5, 15, 16, 17])
        // Somewhat further before it is plain again than it took to be full.
        show({ x: 0, z: 11.9 })
        expect(drawn()).toHaveLength(9)
        show({ x: 0, z: 12.1 })
        expect(drawn()).toHaveLength(6)
    })

    it('sends the card what is drawn, and only when that changed', () => {
        const { geometry, show } = layered()
        const { index } = geometry
        show({ x: 0, z: 5 })
        const { version } = index
        expect(index.updateRanges).toEqual([{ start: 0, count: 9 }])
        show({ x: 0, z: 6 })
        expect(index.version).toBe(version)
    })
})
