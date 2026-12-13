import { buildMuseumAlbumWing, isAlbumPositionWalkable, moveInAlbumWing } from './museumAlbumWing'
import { describe, expect, it } from 'vitest'
import { buildMuseumCatalog, buildMuseumLayout, isMuseumPositionWalkable, moveMuseumPosition } from './museumLayout'
import { createMuseumWheelchairs, focusedMuseumWheelchair, MUSEUM_WHEELCHAIR, museumWheelchairCollisionLayout, museumWheelchairExitPosition, museumWheelchairPathClear, museumWheelchairsAsLeft, museumWheelTurnOffset, stepMuseumWheelchairDrive } from './museumWheelchairs'

function gallery() {
    return buildMuseumLayout(buildMuseumCatalog([
        { albumId: 'a', category: 'Photos', title: 'Photos', type: 'photo', visibility: 'public', coverImageUrl: '/test.jpg' },
    ]))
}

describe('museum wheelchairs', () => {
    it('builds a world again with its chairs where they were left', () => {
        const layout = gallery()
        const first = museumWheelchairsAsLeft(layout, 'museum:left')
        expect(first).toEqual(createMuseumWheelchairs(layout))
        Object.assign(first[1], { position: [4, 0, -12], rotationY: 1.2, wheelAngle: -30, turnAngle: 0.4 })
        // A staged copy shows the same, without taking over what is remembered.
        const staged = museumWheelchairsAsLeft(layout, 'museum:left', false)
        expect(staged[1]).toMatchObject({ position: [4, 0, -12], rotationY: 1.2, wheelAngle: -30, turnAngle: 0.4 })
        staged[1].position[0] = 9
        const again = museumWheelchairsAsLeft(layout, 'museum:left')
        expect(again[0]).toEqual(first[0])
        expect(again[1]).toMatchObject({ position: [4, 0, -12], rotationY: 1.2 })
        expect(again[1].position).not.toBe(first[1].position)
        // Another world keeps its own chairs where they were built.
        expect(museumWheelchairsAsLeft(layout, 'museum:other')).toEqual(createMuseumWheelchairs(layout))
        for (let index = 0; index < 30; index += 1) museumWheelchairsAsLeft(layout, `album:${index}:1`)
        expect(museumWheelchairsAsLeft(layout, 'museum:left')).toEqual(createMuseumWheelchairs(layout))
    })

    it('follows a new riding heading immediately and steers without moving at rest', () => {
        const pivot = stepMuseumWheelchairDrive(0, Math.PI / 2, 0, 0, false, 0.05)
        expect(pivot.turn).toBeCloseTo(Math.PI / 2)
        expect(Math.hypot(pivot.x, pivot.z)).toBe(0)
        expect(museumWheelTurnOffset(pivot.turn)).toBeGreaterThan(0)
        const drive = stepMuseumWheelchairDrive(0, Math.PI / 2, 0, 1, false, 0.05)
        expect(drive.x).toBeLessThan(0)
        expect(drive.z).toBeCloseTo(0)
        expect(drive.speed).toBeLessThan(MUSEUM_WHEELCHAIR.speed)
        const reverse = stepMuseumWheelchairDrive(0, 0, 0, -1, true, 0.05)
        expect(reverse.z).toBeGreaterThan(0)
        expect(Math.abs(reverse.speed)).toBeLessThan(Math.abs(drive.speed))
        const wrapped = stepMuseumWheelchairDrive(Math.PI - 0.04, -Math.PI + 0.04, 0, 0, false, 0.05)
        expect(wrapped.turn).toBeCloseTo(0.08)
    })

    it('reaches a faster cruise and boost but switches to reverse quickly', () => {
        let cruise = 0
        let boost = 0
        for (let frame = 0; frame < 60; frame += 1) {
            cruise = stepMuseumWheelchairDrive(0, 0, cruise, 1, false, 1 / 60).speed
            boost = stepMuseumWheelchairDrive(0, 0, boost, 1, true, 1 / 60).speed
        }
        expect(cruise).toBeGreaterThan(9)
        expect(boost).toBeGreaterThan(15)
        const braking = stepMuseumWheelchairDrive(0, 0, boost, -1, false, 0.05)
        const backing = stepMuseumWheelchairDrive(0, 0, braking.speed, -1, false, 0.05)
        expect(backing.z).toBeGreaterThan(0)
    })

    it('parks the two center chairs behind reception with clearance for their full collision footprint', () => {
        const layout = gallery()
        const chairs = createMuseumWheelchairs(layout)
        expect(chairs).toHaveLength(2)
        expect(chairs.map(chair => chair.position[0])).toEqual([-0.95, 0.95])
        expect(new Set(chairs.map(chair => chair.id)).size).toBe(2)
        for (const chair of chairs) {
            expect(chair.position[2]).toBeLessThan(layout.desk.position[2] - layout.desk.size[2])
            expect(isMuseumPositionWalkable(museumWheelchairCollisionLayout(layout, chairs, chair.id),
                chair.position[0], chair.position[2], MUSEUM_WHEELCHAIR.radius)).toBe(true)
            const exit = museumWheelchairExitPosition(layout, chairs, chair)
            expect(exit).not.toBeNull()
            expect(isMuseumPositionWalkable(museumWheelchairCollisionLayout(layout, chairs), exit.x, exit.z)).toBe(true)
        }
    })

    it('parks a rideable chair beside each album arch and keeps turbo movement inside it', () => {
        const wing = buildMuseumAlbumWing({ albumId: 'alpine' }, Array(12).fill({}))
        const chairs = createMuseumWheelchairs(wing)
        expect(chairs[0].position[0]).toBeLessThan(0)
        expect(chairs[1].position[0]).toBeGreaterThan(0)
        for (const chair of chairs) {
            const free = museumWheelchairCollisionLayout(wing, chairs, chair.id)
            const [x, , z] = chair.position
            expect(isAlbumPositionWalkable(free, x, z, MUSEUM_WHEELCHAIR.radius)).toBe(true)
            expect(isAlbumPositionWalkable(museumWheelchairCollisionLayout(wing, chairs), x, z)).toBe(false)
            expect(museumWheelchairExitPosition(wing, chairs, chair)).not.toBeNull()
            // The controller always passes its (gate) set, also in a wing.
            const passable = new Set()
            expect(museumWheelchairPathClear(wing, chairs, chair, { x, z: z + (chair === chairs[0] ? 1.4 : -1.4) }, { x, z }, passable)).toBe(true)
            expect(museumWheelchairExitPosition(wing, chairs, chair, passable)).not.toBeNull()
            const travel = chair === chairs[0] ? -8 : 8
            expect(Math.abs(moveInAlbumWing(free, { x, z }, { x: 0, z: travel }, 0.9).z - z)).toBeLessThan(1.5)
        }
    })

    it('targets only nearby chairs in front of the visitor', () => {
        const chairs = createMuseumWheelchairs(gallery())
        const position = { x: chairs[0].position[0], z: chairs[0].position[2] + 1.5 }
        expect(focusedMuseumWheelchair(chairs, position, { x: 0, z: -1 })).toBe(chairs[0])
        expect(focusedMuseumWheelchair(chairs, position, { x: 0, z: 1 })).toBeNull()
        expect(focusedMuseumWheelchair(chairs, { x: 0, z: 11 }, { x: 0, z: -1 })).toBeNull()
    })

    it('collides with parked chairs and excludes the occupied chair', () => {
        const layout = gallery(), chairs = createMuseumWheelchairs(layout), chair = chairs[0]
        expect(isMuseumPositionWalkable(museumWheelchairCollisionLayout(layout, chairs), chair.position[0], chair.position[2])).toBe(false)
        expect(isMuseumPositionWalkable(museumWheelchairCollisionLayout(layout, chairs, chair.id), chair.position[0], chair.position[2], MUSEUM_WHEELCHAIR.radius)).toBe(true)
    })

    it('keeps parked collision aligned with an arbitrarily rotated chair', () => {
        const layout = gallery(), chairs = createMuseumWheelchairs(layout), chair = chairs[0]
        chair.rotationY = Math.PI / 4
        const world = (x, z) => ({
            x: chair.position[0] + x * Math.cos(chair.rotationY) + z * Math.sin(chair.rotationY),
            z: chair.position[2] - x * Math.sin(chair.rotationY) + z * Math.cos(chair.rotationY),
        })
        const collision = museumWheelchairCollisionLayout(layout, chairs)
        const inside = world(0.3, 0.65), outside = world(0.65, 0.3)
        expect(isMuseumPositionWalkable(collision, inside.x, inside.z, 0)).toBe(false)
        expect(isMuseumPositionWalkable(collision, outside.x, outside.z, 0)).toBe(true)
    })

    it('cannot tunnel through reception, thin furniture, walls or a closed room gate at turbo speed', () => {
        const layout = gallery()
        const stopped = moveMuseumPosition(layout, { x: 0, z: 3.7 }, { x: 0, z: 8 }, MUSEUM_WHEELCHAIR.radius)
        expect(stopped.z).toBeLessThan(layout.desk.position[2] - layout.desk.size[2] / 2 - MUSEUM_WHEELCHAIR.radius)
        const thin = { ...layout, obstacles: [{ position: [0, 0, 2], size: [8, 1, 0.05] }] }
        expect(moveMuseumPosition(thin, { x: 0, z: 0 }, { x: 0, z: 4 }, MUSEUM_WHEELCHAIR.radius).z).toBeLessThan(1.1)
        expect(moveMuseumPosition(layout, { x: 3.5, z: 8 }, { x: 20, z: 0 }, MUSEUM_WHEELCHAIR.radius).x).toBeLessThanOrEqual(3.9)
        const room = layout.rooms[0]
        const start = { x: 0, z: room.centerZ }
        const delta = { x: room.innerX + room.side * 3, z: 0 }
        const blocked = moveMuseumPosition(layout, start, delta, MUSEUM_WHEELCHAIR.radius, new Set())
        expect((blocked.x - room.innerX) * room.side).toBeLessThan(0)
        const open = moveMuseumPosition(layout, start, delta, MUSEUM_WHEELCHAIR.radius, new Set([room.id]))
        expect((open.x - room.innerX) * room.side).toBeGreaterThan(1)
    })

    it('rejects boarding across furniture and exits across a wall or into a blocked area', () => {
        const layout = gallery(), chairs = createMuseumWheelchairs(layout), chair = chairs[0]
        const barrier = { position: [chair.position[0], 0, chair.position[2] + 0.8], size: [1.5, 1, 0.05] }
        expect(museumWheelchairPathClear({ ...layout, obstacles: [...layout.obstacles, barrier] }, chairs, chair,
            { x: chair.position[0], z: chair.position[2] + 1.5 }, { x: chair.position[0], z: chair.position[2] })).toBe(false)
        const sealed = { ...layout, obstacles: [{ position: [0, 0, 3.7], size: [20, 1, 20] }] }
        expect(museumWheelchairExitPosition(sealed, chairs, chair)).toBeNull()
    })
})
