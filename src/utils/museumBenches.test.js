import { describe, expect, it } from 'vitest'
import { buildMuseumAlbumWing, isAlbumPositionWalkable } from './museumAlbumWing'
import { buildMuseumLayout, isMuseumPositionWalkable } from './museumLayout'
import {
    focusedMuseumBenchSeat, isMuseumBenchSeatId, MUSEUM_BENCH, museumBenchSeat, museumBenchSeats,
    museumBenchSitterCentre, museumBenchStandPosition,
} from './museumBenches'

const category = (id, albumId = `${id}-album`) => ({ id, name: id, albums: [{ albumId }] })
const hall = buildMuseumLayout([category('first'), category('second')])
const wing = buildMuseumAlbumWing({ albumId: 'first-album' }, Array.from({ length: 7 }, () => ({})))

describe('museum bench seats', () => {
    it('seats visitors along both long sides of every gallery bench, facing out, on the cushion', () => {
        const seats = museumBenchSeats(hall)
        const bench = hall.rooms[0].benches[0]
        const own = seats.filter(seat => seat.benchId === bench.id)
        // 3.2 m benches: three seats a side.
        expect(own).toHaveLength(6)
        expect(new Set(own.map(seat => seat.id)).size).toBe(6)
        expect(own.every(seat => isMuseumBenchSeatId(seat.id))).toBe(true)
        for (const seat of own) {
            expect(seat.seatY).toBeCloseTo(0.42 + 0.42 * MUSEUM_BENCH.topRatio)
            // The forward direction the yaw describes is the seat's facing.
            expect(-Math.sin(seat.yaw)).toBeCloseTo(seat.facing.x)
            expect(-Math.cos(seat.yaw)).toBeCloseTo(seat.facing.z)
            // On the cushion, and the stand-up spot is open floor in front.
            expect(isMuseumPositionWalkable(hall, seat.x, seat.z, 0.05)).toBe(false)
            expect(isMuseumPositionWalkable(hall, seat.front.x, seat.front.z, 0.35)).toBe(true)
        }
        expect(museumBenchSeats(hall)).toBe(seats)
        expect(museumBenchSeat(hall, own[2].id)).toBe(own[2])
        expect(museumBenchSeat(hall, 'nope:l0')).toBeNull()
        expect(museumBenchSeat(hall, null)).toBeNull()
        expect(museumBenchSeats(null)).toEqual([])
    })

    it('seats album-bay benches two a side, leaving out any side backed too close to a wall', () => {
        const seats = museumBenchSeats(wing)
        const benches = wing.bays.flatMap(bay => bay.benches)
        expect(seats.length).toBeGreaterThan(0)
        expect(seats.length).toBeLessThanOrEqual(benches.length * 4)
        for (const seat of seats) expect(isAlbumPositionWalkable(wing, seat.front.x, seat.front.z, 0.35)).toBe(true)
        expect(seats[0].id).toMatch(/^bay-\d+-bench-\d+:[lr]\d$/)
        // A bench pushed against a wall offers only its open side.
        const narrow = { ...wing, bays: [{ ...wing.bays[1], width: 5.4 }] }
        const open = museumBenchSeats(narrow)
        expect(open.length).toBe(wing.bays[1].benches.length * 2)
        for (const seat of open) expect(Math.sign(seat.facing.x)).toBe(-Math.sign(seat.x))
    })

    it('focuses the nearest free seat in front of the viewer, approached from the front', () => {
        const seat = museumBenchSeats(hall)[1]
        const at = { x: seat.front.x, z: seat.front.z }
        const toward = { x: -seat.facing.x, z: -seat.facing.z }
        expect(focusedMuseumBenchSeat(hall, at, toward)?.id).toBe(seat.id)
        expect(focusedMuseumBenchSeat(hall, at, toward, new Set([seat.id]))?.id).not.toBe(seat.id)
        // Looking away at a distance, or from behind the bench, finds nothing here.
        expect(focusedMuseumBenchSeat(hall, at, seat.facing)).toBeNull()
        const behind = { x: seat.x - seat.facing.x * 1.2, z: seat.z - seat.facing.z * 1.2 }
        expect(focusedMuseumBenchSeat(hall, behind, seat.facing)?.id).not.toBe(seat.id)
    })

    it('stands up in front, steps aside when someone is there, and centres the legs collider', () => {
        const seat = museumBenchSeats(hall)[0]
        expect(museumBenchStandPosition(seat, () => true)).toEqual(seat.front)
        const blocker = seat.front
        const aside = museumBenchStandPosition(seat, (x, z) => Math.hypot(x - blocker.x, z - blocker.z) > 0.3)
        expect(Math.hypot(aside.x - blocker.x, aside.z - blocker.z)).toBeGreaterThan(0.3)
        expect(museumBenchStandPosition(seat, () => false)).toBeNull()
        const centre = museumBenchSitterCentre(seat)
        expect(Math.hypot(centre.x - seat.x, centre.z - seat.z)).toBeCloseTo(MUSEUM_BENCH.legReach)
    })
})
