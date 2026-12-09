import { describe, expect, it } from 'vitest'
import { buildMuseumLayout } from './museumLayout'
import { MUSEUM_RUG, MUSEUM_ROOM_RUNNER, createMuseumRoomRunnerGeometry, museumRoomRunnerSegments, museumRugSize } from './museumRugs'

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
})
