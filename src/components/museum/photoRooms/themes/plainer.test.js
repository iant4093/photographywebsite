import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { levelAt, levelsOf, plainer } from './plainer'

const triangles = geometry => geometry.index.count / 3

describe('plainer shapes', () => {
    it('keeps the outline in a fraction of the triangles, every one facing out', () => {
        const ball = new THREE.SphereGeometry(0.5, 48, 32)
        const plain = plainer(ball, 0.12)
        expect(triangles(plain)).toBeLessThan(triangles(ball) * 0.35)
        plain.computeBoundingBox()
        expect(plain.boundingBox.max.x).toBeGreaterThan(0.46)
        const [place, normal, corner] = [plain.getAttribute('position'), plain.getAttribute('normal'), new THREE.Vector3()]
        const [a, b, c, out] = Array.from({ length: 4 }, () => new THREE.Vector3())
        let wrong = 0
        for (let at = 0; at < plain.index.count; at += 3) {
            for (const [point, offset] of [[a, 0], [b, 1], [c, 2]]) point.fromBufferAttribute(place, plain.index.getX(at + offset))
            out.subVectors(b, a).cross(corner.subVectors(c, a))
            if (out.dot(a) < -1e-6) wrong += 1
        }
        expect(wrong).toBe(0)
        expect(normal.count).toBe(place.count)
    })

    it('leaves a box a box, and its corners sharp', () => {
        const box = plainer(new THREE.BoxGeometry(1, 1, 1), 0.05)
        expect(triangles(box)).toBe(12)
        expect(box.getAttribute('position').count).toBe(24)
    })

    it('carries what else its points have, and is worked out once', () => {
        const shape = new THREE.BoxGeometry(1, 1, 1)
        shape.setAttribute('finish', new THREE.BufferAttribute(new Float32Array(96).map((_, index) => index % 4), 4))
        const levels = levelsOf(shape, [0.05, 0.1])
        expect(levels).toHaveLength(3)
        expect(levelsOf(shape, [0.05, 0.1])).toBe(levels)
        expect([...levels[1].getAttribute('finish').array.slice(0, 4)]).toEqual([0, 1, 2, 3])
    })

    it('changes back only when well inside', () => {
        expect(levelAt(5, [7, 15], 0)).toBe(0)
        expect(levelAt(7.1, [7, 15], 0)).toBe(1)
        expect(levelAt(6.8, [7, 15], 1)).toBe(1)
        expect(levelAt(6, [7, 15], 1)).toBe(0)
        expect(levelAt(30, [7, 15], 0)).toBe(2)
    })
})
