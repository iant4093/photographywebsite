import { describe, expect, it } from 'vitest'
import { buildMuseumAlbumWing, isAlbumPositionWalkable } from './museumAlbumWing'
import { buildMuseumLayout, isMuseumPositionWalkable, MUSEUM_DIMENSIONS } from './museumLayout'
import { createMuseumThirdPersonRig, MUSEUM_THIRD_PERSON, museumThirdPersonArm, museumThirdPersonBlend, museumThirdPersonCamera, museumWorldWithoutBenches } from './museumThirdPerson'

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
        // Back against the reception desk, looking up from a crouch: the low
        // camera stops on this side of it. Standing, it looks on from above.
        const deskFront = hall.desk.position[2] + hall.desk.size[2] / 2
        const pivot = { x: 0, y: eye, z: deskFront + 0.6 }
        const view = museumThirdPersonCamera(hall, { ...pivot, y: 1.2 }, Math.PI, 0.3, MUSEUM_THIRD_PERSON.distance)
        expect(view.length).toBeLessThan(0.7)
        expect(museumThirdPersonCamera(hall, pivot, Math.PI, 0, MUSEUM_THIRD_PERSON.distance).length).toBeCloseTo(MUSEUM_THIRD_PERSON.distance)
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
        const blocked = museumThirdPersonCamera(hall, seat, 0, 0.5, 2.4)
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

describe('the steadied view behind the shoulder', () => {
    // As the controller has it: a new place every frame, then the rig goes over it.
    function filmed(world, frames, at) {
        const rig = createMuseumThirdPersonRig()
        const view = { active: true, progress: 1, passage: null, arm: MUSEUM_THIRD_PERSON.distance, euler: { x: 0, y: 0 },
            camera: { position: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }) } } } }
        const seen = []
        for (let frame = 0; frame < frames; frame += 1) {
            const { x, y = eye, z, yaw, pitch = 0 } = at(frame / 60)
            Object.assign(view.euler, { x: pitch, y: yaw })
            const target = museumThirdPersonCamera(world, { x, y, z }, yaw, pitch, MUSEUM_THIRD_PERSON.distance)
            view.arm = museumThirdPersonArm(view.arm, target.length, 1 / 60)
            const placed = museumThirdPersonCamera(world, { x, y, z }, yaw, pitch, view.arm)
            view.camera.position.set(placed.x, placed.y, placed.z)
            rig.update(view, { x, y, z }, 1 / 60)
            const { x: cx, y: cy, z: cz } = view.camera.position
            // Beside and behind the player, as they look: turning is no movement of its own.
            const [dx, dz] = [cx - x, cz - z]
            seen.push({ x: cx, y: cy, z: cz, right: dx * Math.cos(yaw) - dz * Math.sin(yaw), back: dx * Math.sin(yaw) + dz * Math.cos(yaw), shown: view.bodyShown })
        }
        const steps = seen.slice(1).map((now, index) => Math.hypot(now.right - seen[index].right, now.back - seen[index].back, now.y - seen[index].y))
        return { seen, biggest: Math.max(...steps) }
    }

    it('is the plain view on open floor', () => {
        const { seen, biggest } = filmed(hall, 60, () => ({ x: 0, z: -2, yaw: 0.4 }))
        expect(seen.at(-1).right).toBeCloseTo(MUSEUM_THIRD_PERSON.shoulder, 3)
        expect(seen.at(-1).back).toBeCloseTo(MUSEUM_THIRD_PERSON.distance, 3)
        expect(biggest).toBeLessThan(0.001)
    })

    it('stays behind a player who walks along a wall and looks a little away from it', () => {
        const edge = MUSEUM_DIMENSIONS.hallWalkHalfWidth - 0.351
        // At the wall on the right, looking from it: straight back is into the wall.
        const { seen, biggest } = filmed(hall, 150, t => ({ x: edge, z: 2 - 0.8 * t, yaw: 0.25 }))
        expect(Math.min(...seen.slice(30).map(one => one.back))).toBeGreaterThan(1.6)
        expect(seen.every(one => one.shown)).toBe(true)
        expect(biggest).toBeLessThan(0.1)
        // Where it used to be: in their head.
        expect(museumThirdPersonCamera(hall, { x: edge, y: eye, z: 2 }, 0.25, 0, MUSEUM_THIRD_PERSON.distance).length).toBeLessThan(0.05)
    })

    it('turns round beside a wall, and backs up to one, without a cut and never into it', () => {
        const edge = MUSEUM_DIMENSIONS.hallWalkHalfWidth - 0.351
        const round = filmed(hall, 240, t => ({ x: edge, z: 1, yaw: t * Math.PI / 2 }))
        expect(round.biggest).toBeLessThan(0.2)
        // Backwards up to whatever stands before the desk, as far as a body goes.
        let end = 1
        while (isMuseumPositionWalkable(hall, 0, end + 0.01, MUSEUM_THIRD_PERSON.radius)) end += 0.01
        const backing = filmed(hall, 150, t => ({ x: 0, z: Math.min(end, end - 4 + t * 2.4), yaw: 0 }))
        expect(backing.biggest).toBeLessThan(0.14)
        // (But for what it passes over.)
        const high = { ...hall, obstacles: hall.obstacles.filter(({ position, size }) => position[1] + size[1] > MUSEUM_THIRD_PERSON.passedOver) }
        for (const { x, z } of [...round.seen, ...backing.seen]) expect(isMuseumPositionWalkable(high, x, z, MUSEUM_THIRD_PERSON.touch - 0.003)).toBe(true)
    })

    it('glides when the player is put on or off a seat, and goes along at once to another place', () => {
        const { seen, biggest } = filmed(hall, 120, t => (t < 1 ? { x: 0, y: 1.2, z: 0, yaw: 0 } : { x: 0.7, y: eye, z: -1.3, yaw: 0 }))
        const world = seen.slice(1).map((now, index) => Math.hypot(now.x - seen[index].x, now.z - seen[index].z))
        expect(Math.max(...world)).toBeLessThan(0.1)
        expect(biggest).toBeGreaterThan(1)
        expect(seen.at(-1).x).toBeCloseTo(0.7 + MUSEUM_THIRD_PERSON.shoulder, 2)
        const far = filmed(hall, 90, t => (t < 1 ? { x: 0, z: 0, yaw: 0 } : { x: 0, z: -9, yaw: 0 })).seen
        expect(far[61].z).toBeCloseTo(-9 + MUSEUM_THIRD_PERSON.distance, 2)
    })

    it('stays up a little when the player crouches, so that it shows', () => {
        const { seen, biggest } = filmed(hall, 90, t => ({ x: 0, z: 0, yaw: 0, y: eye - 0.42 * Math.min(1, t * 3) }))
        expect(seen[0].y - seen.at(-1).y).toBeLessThan(0.26)
        expect(seen[0].y - seen.at(-1).y).toBeGreaterThan(0.1)
        expect(biggest).toBeLessThan(0.03)
    })

    it('leaves a passage and a pause alone', () => {
        const rig = createMuseumThirdPersonRig()
        const position = { x: 5, y: 2, z: 5, set(x, y, z) { Object.assign(this, { x, y, z }) } }
        const view = { active: true, progress: 1, passage: {}, euler: { x: 0, y: 0 }, camera: { position } }
        expect(rig.update(view, { x: 0, y: eye, z: 0 }, 1 / 60)).toBe(false)
        expect(position.x).toBe(5)
        view.passage = null
        museumThirdPersonCamera(hall, { x: 0, y: eye, z: 0 }, 0, 0, MUSEUM_THIRD_PERSON.distance)
        rig.update(view, { x: 0, y: eye, z: 0 }, 1 / 60)
        const { x, z } = position
        rig.update(view, { x: 0.1, y: eye, z: 0 }, 1 / 60)
        expect([position.x, position.z]).toEqual([x, z])
    })
})
