import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { createMuseumHallSight } from './museumDoorSight'
import { buildMuseumCatalog, buildMuseumLayout, MUSEUM_DIMENSIONS, MUSEUM_PORTAL } from './museumLayout'

const albums = Array.from({ length: 30 }, (_, index) => ({
    albumId: `a${index}`, type: 'photo', visibility: 'public', title: `Album ${index}`, category: `Kind ${index % 3}`,
    coverImageUrl: `https://media.test/${index}.jpg`, createdAt: '2026-08-01',
}))
const layout = buildMuseumLayout(buildMuseumCatalog(albums))
const sees = createMuseumHallSight(layout.rooms)

const eye = (x, y, z, turn, tilt = 0) => {
    const camera = new THREE.PerspectiveCamera(70, 1.8, 0.05, 400)
    camera.rotation.set(tilt, turn, 0, 'YXZ')
    camera.position.set(x, y, z)
    camera.updateMatrixWorld(true)
    return camera
}

describe('what shows of the hall', () => {
    it('has rooms to look from', () => { expect(layout.rooms).toHaveLength(3) })

    it('is all of it, for whoever stands in the hall or a doorway', () => {
        for (const room of layout.rooms) for (let turn = 0; turn < 6.2; turn += 0.5) {
            expect(sees(eye(0, 1.9, room.centerZ, turn))).toBe(true)
            expect(sees(eye(room.innerX + room.side * 0.2, 1.9, room.centerZ, turn))).toBe(true)
        }
    })

    it('is nothing with the back to the door of a room', () => {
        for (const room of layout.rooms) {
            const outward = room.side > 0 ? -Math.PI / 2 : Math.PI / 2
            expect(sees(eye(room.innerX + room.side * 3, 1.9, room.centerZ, outward))).toBe(false)
            expect(sees(eye(room.innerX + room.side * 3, 1.9, room.centerZ, outward + Math.PI))).toBe(true)
        }
    })

    it('never misses a line of sight out through the doorway', () => {
        const ray = new THREE.Vector3()
        for (const room of layout.rooms) for (let step = 0; step < 400; step += 1) {
            const roll = salt => Math.abs(Math.sin(step * 12.9898 + salt * 78.233) * 43758.5453) % 1
            const far = 0.35 + roll(1) * (room.depth - 1)
            const camera = eye(room.innerX + room.side * far, 0.7 + roll(2) * 3, room.centerZ + (roll(3) - 0.5) * (room.width - 1), roll(4) * 6.283, (roll(5) - 0.5) * 1.6)
            if (sees(camera)) continue
            // Any point of the opening, in the camera's own picture: never inside it.
            for (let u = -1; u <= 1; u += 0.1) for (let v = 0; v <= 1; v += 0.1) {
                ray.set(room.innerX, v * (MUSEUM_PORTAL.springHeight + MUSEUM_PORTAL.rise), room.centerZ + u * MUSEUM_DIMENSIONS.doorwayWidth / 2)
                const depth = ray.clone().applyMatrix4(camera.matrixWorldInverse).z
                ray.project(camera)
                expect(depth < 0 && Math.abs(ray.x) < 1 && Math.abs(ray.y) < 1).toBe(false)
            }
        }
    })
})
