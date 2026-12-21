import { describe, expect, it } from 'vitest'
import { buildMuseumLayout } from './museumLayout'
import * as THREE from 'three'
import { MUSEUM_HALL_CARPET, MUSEUM_RUG, MUSEUM_ROOM_RUNNER, createMuseumRoomRunnerGeometry, layMuseumRunnerCarpet, museumRoomRunnerSegments, museumRugSize } from './museumRugs'

function layoutFor(counts) {
    return buildMuseumLayout(counts.map((count, index) => ({
        id: `room-${index}`, name: `Room ${index}`,
        albums: Array.from({ length: count }, (_, albumIndex) => ({ albumId: `${index}-${albumIndex}` })),
    })))
}

describe('segmented gallery runners', () => {
    it('stops the runner short of every salon rug, fringe included, and keeps the rest of the walk carpeted', () => {
        for (const room of layoutFor([1, 6, 26, 70]).rooms) {
            const length = room.depth - 1
            const segments = museumRoomRunnerSegments(room, room.centerX, length)
            expect(segments.length).toBeGreaterThan(0)
            for (const bench of room.benches) {
                const tip = museumRugSize(bench)[1] / 2 + MUSEUM_RUG.bindingReach + MUSEUM_RUG.fringeLength
                for (const [from, to] of segments) {
                    expect(to <= bench.position[0] - tip || from >= bench.position[0] + tip).toBe(true)
                }
            }
            const covered = segments.reduce((total, [from, to]) => total + to - from, 0)
            const rugs = room.benches.reduce((total, bench) => total + museumRugSize(bench)[1] + 2 * (MUSEUM_RUG.bindingReach + MUSEUM_RUG.fringeLength + MUSEUM_ROOM_RUNNER.rugClearance), 0)
            expect(covered).toBeGreaterThan(length - rugs - 0.61 * (room.benches.length + 1))
            const { fabric, edges } = createMuseumRoomRunnerGeometry(room, room.centerX, length)
            fabric.computeBoundingBox()
            expect(fabric.boundingBox.max.y).toBeCloseTo(MUSEUM_ROOM_RUNNER.centerY + MUSEUM_ROOM_RUNNER.height / 2, 5)
            fabric.dispose()
            edges.dispose()
        }
    })

    it('lays the hall’s carpet across a runner edge to edge, repeating along it', () => {
        const texture = layMuseumRunnerCarpet(new THREE.Texture(), 7)
        const half = MUSEUM_ROOM_RUNNER.width / 2
        const at = (x, z) => new THREE.Vector2(x, z).applyMatrix3(texture.matrix)
        expect(at(0, 7 - half).x).toBeCloseTo(0)
        expect(at(0, 7 + half).x).toBeCloseTo(1)
        expect(at(MUSEUM_HALL_CARPET.tileLength, 7).y - at(0, 7).y).toBeCloseTo(1)
        // Its own matrix, not one three.js would rebuild from offset and repeat.
        expect(texture.matrixAutoUpdate).toBe(false)
    })
})
