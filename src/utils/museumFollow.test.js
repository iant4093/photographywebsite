import { describe, expect, it } from 'vitest'
import { buildMuseumAlbumWing } from './museumAlbumWing'
import { museumFollowSpot } from './museumFollow'
import { buildMuseumLayout } from './museumLayout'
import { isMuseumVisitorPositionWalkable, MUSEUM_VISITOR_RADIUS } from './museumVisitorMotion'

const category = id => ({ id, name: id, albums: [{ albumId: `${id}-album` }] })
const hall = buildMuseumLayout([category('first'), category('second')])
const wing = buildMuseumAlbumWing({ albumId: 'first-album' }, [{}, {}, {}, {}, {}, {}, {}])

describe('following a join link', () => {
    it('finds a clear spot in front of the friend, facing them', () => {
        const friend = { x: hall.spawn[0], z: hall.spawn[2] - 2, yaw: 0 }
        const spot = museumFollowSpot(hall, friend, [{ ...friend, radius: MUSEUM_VISITOR_RADIUS }])
        expect(Math.hypot(spot.x - friend.x, spot.z - friend.z)).toBeCloseTo(1.3)
        // In front: yaw 0 looks down -z.
        expect(spot.z).toBeLessThan(friend.z)
        // …looking back at them (+z).
        expect(Math.abs(Math.abs(spot.yaw) - Math.PI)).toBeLessThan(0.01)
        expect(isMuseumVisitorPositionWalkable(hall, spot.x, spot.z)).toBe(true)
    })

    it('steps around walls and other visitors, inside an album wing too', () => {
        const [x, , z] = wing.spawn
        const friend = { x, z, yaw: Math.PI / 2 }
        const crowd = [friend, { x: x - 1.3, z }, { x: x - 1.12, z: z - 0.65 }]
        const spot = museumFollowSpot(wing, friend, crowd)
        expect(spot).not.toBeNull()
        expect(isMuseumVisitorPositionWalkable(wing, spot.x, spot.z)).toBe(true)
        for (const body of crowd) expect(Math.hypot(body.x - spot.x, body.z - spot.z)).toBeGreaterThan(0.7)
    })

    it('gives up when there is nowhere to stand or nothing to follow', () => {
        expect(museumFollowSpot(hall, { x: 4000, z: 4000, yaw: 0 })).toBeNull()
        expect(museumFollowSpot(hall, null)).toBeNull()
        expect(museumFollowSpot(null, { x: 0, z: 0 })).toBeNull()
        expect(museumFollowSpot(hall, { x: hall.spawn[0], z: hall.spawn[2] - 2 })).not.toBeNull()
    })
})
