import { describe, expect, it } from 'vitest'
import {
    DRIVE_IN_ARRIVAL_BAY, DRIVE_IN_CARS, DRIVE_IN_MOVING, DRIVE_IN_SPEAKERS, driveInArrivalCurve, driveInBoxesOverlap, driveInObstacles, driveInScenery, fitSignLine,
} from './museumDriveInLot'

const asBox = obstacle => ({ x: obstacle.position[0], z: obstacle.position[2], width: obstacle.size[0], depth: obstacle.size[2], rotationY: obstacle.rotationY ?? 0 })

describe('drive-in lot', () => {
    it('parks every car in its own bay, clear of the speaker posts and everything else', () => {
        const solids = driveInObstacles().filter(obstacle => !obstacle.moving).map(asBox)
        const touching = []
        solids.forEach((a, i) => solids.forEach((b, j) => { if (j > i && driveInBoxesOverlap(a, b)) touching.push([i, j]) }))
        expect(touching).toEqual([])
        // A post between each pair of neighbouring bays, and the latecomer's bay free.
        expect(DRIVE_IN_SPEAKERS).toHaveLength(18)
        expect(DRIVE_IN_CARS.some(car => Math.hypot(car.x - DRIVE_IN_ARRIVAL_BAY.x, car.z - DRIVE_IN_ARRIVAL_BAY.z) < 1)).toBe(false)
    })

    it('drives the latecomer in without touching anything, and parks it in its bay', () => {
        const curve = driveInArrivalCurve()
        const length = curve.getLength()
        const solids = [...driveInObstacles().filter(obstacle => !obstacle.moving).map(asBox),
            ...driveInScenery().map(([x, z, width, depth, rotationY]) => ({ x, z, width, depth, rotationY }))]
        const point = curve.getPointAt(0)
        const ahead = point.clone()
        const hits = new Set()
        // Every 5 cm of the way, the car's footprint with 15 cm to spare.
        for (let step = 0; step <= Math.ceil(length / 0.05); step += 1) {
            const u = Math.min(1, step * 0.05 / length)
            curve.getPointAt(u, point)
            curve.getTangentAt(u, ahead)
            const car = { x: point.x, z: point.z, width: DRIVE_IN_MOVING.width, depth: DRIVE_IN_MOVING.length, rotationY: Math.atan2(-ahead.x, -ahead.z) }
            solids.forEach((solid, index) => { if (driveInBoxesOverlap(car, solid, 0.15)) hits.add(index) })
        }
        expect([...hits]).toEqual([])
        const end = curve.getPointAt(1)
        expect(Math.hypot(end.x - DRIVE_IN_ARRIVAL_BAY.x, end.z - DRIVE_IN_ARRIVAL_BAY.z)).toBeLessThan(0.01)
        // The check is a tight one: parked, the car is within half a metre of its bay's post.
        const parked = { x: end.x, z: end.z, width: DRIVE_IN_MOVING.width, depth: DRIVE_IN_MOVING.length, rotationY: DRIVE_IN_ARRIVAL_BAY.rotationY }
        expect(solids.some(solid => driveInBoxesOverlap(parked, solid, 0.5))).toBe(true)
    })

    it('fits a sign line by shrinking, then squeezing', () => {
        const measure = size => size * 10
        expect(fitSignLine(measure, 900, 96, 40)).toEqual({ size: 90, squeeze: 1 })
        expect(fitSignLine(measure, 300, 96, 40)).toEqual({ size: 40, squeeze: 0.75 })
        expect(fitSignLine(measure, 2000, 96, 40)).toEqual({ size: 96, squeeze: 1 })
    })
})
