import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { describe, expect, it } from 'vitest'
import { createMuseumRoundedBox, joinGeometries } from './museumPlainGeometry'

const farthest = (a, b) => a.reduce((worst, value, index) => Math.max(worst, Math.abs(value - b[index])), 0)

describe('geometry in plain arithmetic', () => {
    it('rounds a box exactly as three does, at every size', () => {
        for (const [w, h, d, segments, radius] of [[1, 1, 1, 2, 0.045], [1, 1, 1, 1, 0.045], [12, 0.028, 2.5, 2, 0.012], [0.3, 2, 0.06, 4, 0.2], [0.2, 0.02, 0.24, 3, 0.008]]) {
            const theirs = new RoundedBoxGeometry(w, h, d, segments, radius)
            const ours = createMuseumRoundedBox(w, h, d, segments, radius)
            for (const name of ['position', 'normal', 'uv']) {
                expect(ours.attributes[name].count).toBe(theirs.attributes[name].count)
                expect(farthest(ours.attributes[name].array, theirs.attributes[name].array)).toBeLessThan(2e-4)
            }
        }
    })

    it('joins indexed and unindexed pieces where three would have put them', () => {
        const matrix = new THREE.Matrix4().compose(new THREE.Vector3(1, 2, -3), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 1.1, -0.3)), new THREE.Vector3(2, 0.5, 1.5))
        const pieces = [new THREE.SphereGeometry(1, 8, 6), new THREE.BoxGeometry().toNonIndexed()]
        const theirs = mergeGeometries(pieces.map(piece => (piece.index ? piece.toNonIndexed() : piece.clone()).applyMatrix4(matrix)))
        const ours = joinGeometries(pieces.map(piece => [piece, matrix]))
        for (const name of ['position', 'normal', 'uv']) expect(farthest(ours.attributes[name].array, theirs.attributes[name].array)).toBeLessThan(1e-5)
        const bare = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3))
        expect(joinGeometries([[pieces[0]], [bare]])).toBeNull()
    })
})
