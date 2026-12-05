import { describe, expect, it } from 'vitest'
import { buildMuseumAlbumWing, isAlbumPositionWalkable } from './museumAlbumWing'
import { buildMuseumLayout, isMuseumPositionWalkable, MUSEUM_DIMENSIONS } from './museumLayout'
import { MUSEUM_THIRD_PERSON, museumThirdPersonArm, museumThirdPersonBlend, museumThirdPersonCamera, museumWorldWithoutBenches } from './museumThirdPerson'

const category = (id, albumId = `${id}-album`) => ({ id, name: id, albums: [{ albumId }] })
const hall = buildMuseumLayout([category('first'), category('second')])
const wing = buildMuseumAlbumWing({ albumId: 'first-album' }, Array.from({ length: 7 }, () => ({})))
const eye = MUSEUM_DIMENSIONS.eyeHeight

describe('third-person camera', () => {
    it('sits behind the right shoulder in open floor, at the full arm length', () => {
        const pivot = { x: 0, y: eye, z: 0 }
        // Looking down -z: behind is +z, the right shoulder is +x.
        const view = museumThirdPersonCamera(hall, pivot, 0, 0, MUSEUM_THIRD_PERSON.distance)
        expect(view.length).toBeCloseTo(MUSEUM_THIRD_PERSON.distance)
        expect(view.x).toBeCloseTo(MUSEUM_THIRD_PERSON.shoulder)
        expect(view.z).toBeCloseTo(MUSEUM_THIRD_PERSON.distance)
        expect(view.y).toBeCloseTo(eye + MUSEUM_THIRD_PERSON.lift)
        // Halfway through the swing, everything is halfway.
        const half = museumThirdPersonCamera(hall, pivot, 0, 0, MUSEUM_THIRD_PERSON.distance, 0.5)
        expect(half.z).toBeCloseTo(MUSEUM_THIRD_PERSON.distance / 2)
        expect(museumThirdPersonCamera(hall, pivot, 0, 0, 2, 0).length).toBe(2)
    })

    it('pulls in before a wall instead of passing through it, and stays in clear space', () => {
        // Back against the reception desk: the camera stops on this side of it.
        const deskFront = hall.desk.position[2] + hall.desk.size[2] / 2
        const pivot = { x: 0, y: eye, z: deskFront + 0.6 }
        const view = museumThirdPersonCamera(hall, pivot, Math.PI, 0, MUSEUM_THIRD_PERSON.distance)
        expect(view.length).toBeLessThan(0.7)
        expect(isMuseumPositionWalkable(hall, view.x, view.z, MUSEUM_THIRD_PERSON.radius - 1e-3)).toBe(true)
        // Facing into an album bay's side wall from beside it.
        // Walk out from the bay's axis to the last spot a visitor can stand.
        const z = (wing.bays[1].front + wing.bays[1].back) / 2
        let x = 0
        while (isAlbumPositionWalkable(wing, x - 0.05, z, MUSEUM_THIRD_PERSON.radius)) x -= 0.05
        const pivot2 = { x: x + 0.1, y: eye, z }
        expect(isAlbumPositionWalkable(wing, pivot2.x, pivot2.z, MUSEUM_THIRD_PERSON.radius)).toBe(true)
        // Facing +x: behind is -x, the near side wall.
        const inside = museumThirdPersonCamera(wing, pivot2, -Math.PI / 2, 0, 3)
        expect(isAlbumPositionWalkable(wing, inside.x, inside.z, MUSEUM_THIRD_PERSON.radius - 1e-3)).toBe(true)
        expect(inside.length).toBeLessThan(0.6)
    })

    it('keeps between knee height and the top of a jump when looking far up or down', () => {
        const pivot = { x: 0, y: eye, z: 0 }
        expect(museumThirdPersonCamera(hall, pivot, 0, -1.4, 3).y).toBe(MUSEUM_THIRD_PERSON.maxY)
        expect(museumThirdPersonCamera(hall, { x: 0, y: 1.12, z: 0 }, 0, 1.4, 3).y).toBe(MUSEUM_THIRD_PERSON.minY)
    })

    it('never looks past a closed curtain into a room that is not ready', () => {
        const room = hall.rooms[0]
        const pivot = { x: room.innerX - room.side * 0.6, y: eye, z: room.centerZ }
        // Facing back into the hall puts the arm through the doorway into the room.
        const yaw = room.side * Math.PI / 2
        const open = museumThirdPersonCamera(hall, pivot, yaw, 0, 2.4, 1, new Set([room.id]))
        const closed = museumThirdPersonCamera(hall, pivot, yaw, 0, 2.4, 1, new Set())
        expect(closed.length).toBeLessThan(open.length)
    })

    it('lets a seated visitor’s camera pass high over the bench, and keeps a rider’s above the chair back', () => {
        const bench = hall.rooms[0].benches[0]
        const [width, , depth] = bench.size
        // On the cushion, looking away from the bench's long side.
        const seat = { x: bench.position[0], y: eye - 0.3, z: bench.position[2] + (depth > width ? 0 : 0) }
        const blocked = museumThirdPersonCamera(hall, seat, 0, 0, 2.4)
        const over = museumThirdPersonCamera(museumWorldWithoutBenches(hall), seat, 0, 0.5, 2.4, 1, null, MUSEUM_THIRD_PERSON.benchMinY)
        expect(blocked.length).toBe(0)
        expect(over.length).toBeGreaterThan(1.5)
        expect(over.y).toBeGreaterThanOrEqual(MUSEUM_THIRD_PERSON.benchMinY)
        expect(museumWorldWithoutBenches(hall)).toBe(museumWorldWithoutBenches(hall))
        expect(museumWorldWithoutBenches(wing).bays.every(bay => bay.benches.length === 0)).toBe(true)
        const riding = museumThirdPersonCamera(hall, { x: 0, y: 1.12, z: 0 }, 0, 1.4, 3, 1, null, MUSEUM_THIRD_PERSON.chairMinY)
        expect(riding.y).toBe(MUSEUM_THIRD_PERSON.chairMinY)
    })

    it('snaps in at once when blocked and eases back out', () => {
        expect(museumThirdPersonArm(2.4, 0.5, 1 / 60)).toBe(0.5)
        const out = museumThirdPersonArm(0.5, 2.4, 1 / 60)
        expect(out).toBeGreaterThan(0.5)
        expect(out).toBeLessThan(0.8)
        let arm = 0.5
        for (let frame = 0; frame < 120; frame += 1) arm = museumThirdPersonArm(arm, 2.4, 1 / 60)
        expect(arm).toBeCloseTo(2.4, 1)
        expect(museumThirdPersonBlend(-1)).toBe(0)
        expect(museumThirdPersonBlend(0.5)).toBe(0.5)
        expect(museumThirdPersonBlend(2)).toBe(1)
    })
})
