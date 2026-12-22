import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { ARCH, PINNACLES, WRECK, WRECK_LENGTH } from './ReefDeep'
import { mantaPath, schoolPath, WHALE_ROUTE } from './ReefSwim'

// How far a point is from the nearest solid out in the blue, seen from above.
function clearance({ x, y, z }) {
    let near = Infinity
    for (const [px, pz, height, radius] of PINNACLES) if (y < height + 1) near = Math.min(near, Math.hypot(x - px, z - pz) - radius * 1.5)
    const along = new THREE.Vector2(Math.cos(WRECK.turn), -Math.sin(WRECK.turn))
    const away = new THREE.Vector2(x - WRECK.x, z - WRECK.z)
    const u = THREE.MathUtils.clamp(away.dot(along), -WRECK_LENGTH / 2, WRECK_LENGTH / 2)
    if (y < 7) near = Math.min(near, away.sub(along.multiplyScalar(u)).length() - 3)
    if (y < 9) near = Math.min(near, Math.hypot(x - ARCH.x, z - ARCH.z) - 7.5)
    return near
}

describe('the reef’s middle distance', () => {
    const point = new THREE.Vector3()
    it('stands clear of the whale, whichever side it passes', () => {
        for (const side of [-1, 1]) for (let t = 0.12; t <= 0.9; t += 0.02) {
            WHALE_ROUTE.getPoint(t, point)
            point.x *= side
            expect(clearance(point), `t ${t.toFixed(2)} side ${side} ${point.toArray().map(v => v.toFixed(1))}`).toBeGreaterThan(1.2)
        }
    })
    it('stands clear of the manta and the big swimmers’ rounds', () => {
        for (let u = 0; u < Math.PI * 2; u += 0.05) {
            mantaPath(u, point)
            expect(clearance(point), `manta ${point.toArray().map(v => v.toFixed(1))}`).toBeGreaterThan(1)
            schoolPath({ near: 1.52, sway: 0.16, height: 5.8, climb: 2, seed: 1.9 }, u, point)
            expect(clearance(point), `school ${point.toArray().map(v => v.toFixed(1))}`).toBeGreaterThan(0)
        }
    })
})
