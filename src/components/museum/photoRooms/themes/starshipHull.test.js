import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { NACELLE } from './starshipHull'
import { SHUTTLE, shuttlePosition } from './starshipParts'

describe('the ship’s nacelles', () => {
    it('are never touched by the visiting shuttle, wing tips and all', () => {
        const seconds = 42
        const at = new THREE.Vector3()
        const point = new THREE.Vector3()
        const turn = new THREE.Euler()
        for (let t = 0; t <= seconds; t += 0.05) {
            shuttlePosition(t, seconds, 1, at)
            // The bank it leaves on, and its size (see StarshipLife's Shuttle).
            const u = Math.min(1, Math.max(0, t - SHUTTLE.leave) / (seconds - SHUTTLE.leave))
            turn.set(0, Math.PI, -0.35 * Math.sin(Math.min(1, u * 2) * Math.PI / 2))
            for (const [x, y] of [[-3.7, -0.12], [-1.75, -0.7], [0, -0.75], [1.75, -0.7], [3.7, -0.12]]) for (const z of [-3.2, 0, 3.3]) {
                point.set(x, y, z).multiplyScalar(1.35).applyEuler(turn).add(at)
                if (point.z > NACELLE.stern + 0.5 || point.z < NACELLE.bow - 2) continue
                expect(Math.hypot(point.x - NACELLE.x, point.y - NACELLE.y), `at ${t.toFixed(1)} s`).toBeGreaterThan(NACELLE.radius + 0.5)
            }
        }
    })
})
