import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { GAITS, bendLeg, doeShapes, footAt, foxShapes } from './forestAnimals'

describe('forest animals', () => {
    it('never slides a planted foot: it moves back exactly as the body moves on', () => {
        for (const gait of Object.values(GAITS)) {
            const [a, b] = [footAt(0.05, gait, [0, 0]), footAt(0.15, gait, [0, 0])]
            expect(a[1]).toBe(0)
            expect(b[1]).toBe(0)
            expect(a[0] - b[0]).toBeCloseTo(0.1)
            // It comes round to where it set out, off the ground in between.
            expect(footAt(0.9999, gait, [0, 0])[0]).toBeCloseTo(footAt(0, gait, [0, 0])[0], 2)
            expect(footAt(gait.ground + (1 - gait.ground) / 2, gait, [0, 0])[1]).toBeGreaterThan(0.8)
        }
    })

    it('bends a leg so its foot reaches the place asked for', () => {
        const upper = new THREE.Group()
        const lower = new THREE.Group()
        upper.add(lower)
        lower.position.y = -0.4
        const toe = new THREE.Object3D()
        toe.position.y = -0.45
        lower.add(toe)
        for (const fold of [1, -1]) for (const [ahead, up] of [[0.2, -0.75], [-0.25, -0.7], [0, -0.6]]) {
            bendLeg(upper, lower, [0.4, 0.45], ahead, up, fold)
            upper.updateMatrixWorld(true)
            const at = toe.getWorldPosition(new THREE.Vector3())
            expect(at.z).toBeCloseTo(ahead, 3)
            expect(at.y).toBeCloseTo(up, 3)
        }
    })

    it('builds each animal standing within its legs, with finite skins', () => {
        for (const shapes of [foxShapes('red'), foxShapes('arctic'), doeShapes()]) {
            for (const bones of shapes.frame.bones) expect(bones[0] + bones[1]).toBeGreaterThan(shapes.frame.hip * 0.99)
            for (const geometry of [shapes.body, shapes.head, ...shapes.upper, ...shapes.lower]) {
                expect(geometry.getAttribute('position').array.every(Number.isFinite)).toBe(true)
                expect(geometry.getAttribute('normal').array.every(Number.isFinite)).toBe(true)
            }
        }
    })
})
