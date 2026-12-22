import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { DRIVE_IN_MOVING } from '../../../../utils/museumDriveInLot'
import { CAR_STYLES, carPiece } from './DriveInCarShapes'
import { HEAVE, ROLL, createCarRig } from './DriveInCarRig'
import { castPeople } from './DriveInPeople'

const bounds = pieces => Object.values(pieces).reduce((box, geometry) => box.union(new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position'))), new THREE.Box3())

describe('drive-in cars', () => {
    it.each(CAR_STYLES)('keeps the %s inside the footprint it is solid by, standing on its wheels', style => {
        const box = bounds(carPiece(style))
        // (Mirrors reach a hand's width past the doors, bumpers one past the ends.)
        expect(box.max.x).toBeLessThan(DRIVE_IN_MOVING.width / 2 + 0.05)
        expect(-box.min.x).toBeLessThan(DRIVE_IN_MOVING.width / 2 + 0.05)
        expect(Math.max(box.max.z, -box.min.z)).toBeLessThan(DRIVE_IN_MOVING.length / 2 + 0.12)
        expect(box.min.y).toBeGreaterThan(0.15)
        for (const geometry of Object.values(carPiece(style))) expect(geometry.getAttribute('position').array.every(Number.isFinite)).toBe(true)
    })

    it('rocks a shoved car, lets it settle, and then leaves it alone', () => {
        const rig = createCarRig()
        expect(rig.step(0.016)).toBe(false)
        rig.push(ROLL, 0.1)
        let most = 0
        let frames = 0
        while (rig.step(0.016) && frames < 2000) { most = Math.max(most, Math.abs(rig.at[ROLL])); frames += 1 }
        expect(most).toBeGreaterThan(0.005)
        expect(most).toBeLessThan(0.03)
        expect(frames * 0.016).toBeLessThan(12)
        expect(rig.at[ROLL]).toBe(0)
        expect(rig.at[HEAVE]).toBe(0)
    })

    it('stays steady over a long frame', () => {
        const rig = createCarRig()
        rig.push(ROLL, 0.1)
        for (let frame = 0; frame < 60; frame += 1) rig.step(0.1)
        expect(Math.abs(rig.at[ROLL])).toBeLessThan(0.01)
    })

    it('turns both sides\' wheels the way the car rolls', () => {
        const rig = createCarRig()
        const placed = []
        const mesh = { setMatrixAt: (id, matrix) => { placed[id] = matrix.clone() } }
        rig.parts.wheels.push({ mesh, id: 0, side: 1, front: true }, { mesh, id: 1, side: -1, front: true })
        rig.poseWheels(0.1)
        for (const matrix of placed) {
            const tread = new THREE.Vector3(0, 0.385, 0).applyMatrix4(matrix)
            expect(tread.z - matrix.elements[14]).toBeLessThan(-0.05)
        }
    })

    it('puts somebody in every car, and never the same evening twice over', () => {
        const cars = Array.from({ length: 10 }, () => ({}))
        const folk = castPeople(cars, { chairs: [[0, 0, 0]], table: [0, 0, 0], stand: new THREE.Matrix4(), booth: new THREE.Matrix4() })
        for (let index = 0; index < 10; index += 1) expect(folk.some(one => one.car === index)).toBe(true)
        expect(new Set(folk.map(one => one.seed)).size).toBe(folk.length)
    })
})
