import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { MUSEUM_DUSK, museumDuskReach, museumIsBehind, museumStretch } from './museumHallReach'
import { followMuseumView } from './museumEyes'
import { layeredIndex, museumCoarse } from './museumLayers'

const eye = (x, z, towards) => {
    const camera = new THREE.PerspectiveCamera(75, 1.6, 0.1, 400)
    camera.position.set(x, 1.7, z)
    camera.lookAt(x + towards[0], 1.7 + (towards[2] ?? 0), z + towards[1])
    camera.updateMatrixWorld(true)
    return camera
}

describe('how far the hall is drawn', () => {
    it('never leaves out anything short of the end of the dusk, whichever way one looks', () => {
        for (const [x, z] of [[0, 10], [3, -60], [-20, -23]]) {
            for (let turn = 0; turn < 24; turn += 1) {
                for (const up of [0, 0.4]) {
                    const angle = turn / 24 * Math.PI * 2
                    const camera = eye(x, z, [Math.sin(angle), Math.cos(angle), up])
                    const { along, reach } = museumDuskReach(camera)
                    const ahead = camera.getWorldDirection(new THREE.Vector3())
                    for (const px of [-4.8, 0, 4.8]) for (const py of [0, 8.3]) for (let pz = 14; pz > -260; pz -= 3) {
                        const depth = new THREE.Vector3(px, py, pz).sub(camera.position).dot(ahead)
                        if (Math.abs(pz - along) > reach) expect(Math.abs(depth)).toBeGreaterThan(MUSEUM_DUSK)
                    }
                }
            }
        }
        // Straight down the hall it is close to the dusk itself.
        expect(museumDuskReach(eye(0, 10, [0, -1])).reach).toBeLessThan(MUSEUM_DUSK + 3)
    })

    it('knows what is wholly behind the eye', () => {
        const doors = new THREE.Box3(new THREE.Vector3(-4, 0.5, 13.5), new THREE.Vector3(4, 4.8, 13.8))
        expect(museumIsBehind(eye(0, 11, [0, -1]), doors)).toBe(true)
        expect(museumIsBehind(eye(0, 11, [0, 1]), doors)).toBe(false)
        // Turned half away, one end of it is still before you.
        expect(museumIsBehind(eye(0, 13, [1, -0.05]), doors)).toBe(false)
    })

    it('goes by both cameras when a second one follows behind', () => {
        const view = { current: { active: true, camera: eye(0, 5, [1, 0]) } }
        const letGo = followMuseumView(view)
        expect(museumDuskReach(eye(0, 10, [0, -1])).reach).toBe(Infinity)
        view.current.active = false
        expect(museumDuskReach(eye(0, 10, [0, -1])).reach).toBeLessThan(MUSEUM_DUSK + 3)
        letGo()
    })

    it('draws the stretch of a long floor within reach as one run of its index', () => {
        const floor = new THREE.PlaneGeometry(10, 240, 1, 24).rotateX(-Math.PI / 2)
        const show = museumStretch(floor, 2)
        const drawn = () => {
            const [index, at] = [floor.getIndex(), floor.getAttribute('position')]
            const places = []
            for (let step = floor.drawRange.start; step < floor.drawRange.start + floor.drawRange.count; step += 1) places.push(at.getZ(index.getX(step)))
            return [Math.min(...places), Math.max(...places)]
        }
        show(100, 50)
        expect(drawn()[0]).toBeLessThanOrEqual(50)
        expect(drawn()[0]).toBeGreaterThan(25)
        expect(drawn()[1]).toBe(120)
        show(0, 200)
        expect(drawn()).toEqual([-120, 120])
        expect(floor.drawRange.count).toBe(24 * 6)
    })

    it('takes the coarsest version far off, and nothing at all beyond the dusk', () => {
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 18), 3))
        const show = layeredIndex(geometry, [{ x: 0, z: 0, near: [0, 9], far: [9, 6], speck: [15, 3] }], 10)
        // (Things are taken out at leisure, at most twice a second.)
        let now = 0
        const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000))
        const counts = z => { show({ x: 0, z }, false, { hides: span => Math.abs(span.z - z) > 120 }); return geometry.drawRange.count }
        expect([5, 20, 60, 200, 60, 5].map(counts)).toEqual([9, 6, 3, 0, 3, 9])
        clock.mockRestore()
    })

    it('makes a coarse copy with fewer triangles in the same place', () => {
        const ball = new THREE.SphereGeometry(0.2, 32, 24)
        const coarse = museumCoarse(ball, 0.07)
        expect(coarse.getAttribute('position').count).toBeLessThan(ball.index.count / 3)
        coarse.computeBoundingBox()
        expect(coarse.boundingBox.max.y).toBeCloseTo(0.2, 1)
        expect(coarse.getAttribute('normal').count).toBe(coarse.getAttribute('position').count)
    })
})
