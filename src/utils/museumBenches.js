import { isAlbumPositionWalkable } from './museumAlbumWing'
import { isMuseumPositionWalkable } from './museumLayout'

// Sitting on the upholstered benches. A bench is a backless ottoman with its
// long axis along local z; visitors sit along both long sides, facing out.
export const MUSEUM_BENCH = Object.freeze({
    // Hips sit this far in from the long edge; seats are this far apart.
    seatInset: 0.2,
    slotSpacing: 0.85,
    // The cushion's crown: 58 % of the collider height above its centre
    // (museumBenchForm), which is where a sitter's thighs rest.
    topRatio: 0.58,
    // Eye height above the cushion for a seated visitor (the rig measures
    // its own; the camera uses this).
    eyeAboveSeat: 1.0,
    interactionDistance: 1.6,
    // Where a visitor stands up to: clear of the knees and feet.
    standOff: 0.78,
    // Other visitors collide with a sitter's legs, not the cushion they share
    // with the bench: the collider sits this far forward of the hips.
    legReach: 0.25,
})

const SEAT_ID = /^[A-Za-z0-9_-]{1,80}:[lr]\d{1,2}$/

export function isMuseumBenchSeatId(value) {
    return typeof value === 'string' && SEAT_ID.test(value)
}

function worldBenches(world) {
    if (world.bays) return world.bays.flatMap((bay, bayIndex) => bay.benches.map((bench, index) => ({ ...bench, id: bench.id ?? `bay-${bayIndex}-bench-${index}` })))
    return world.rooms.flatMap(room => room.benches)
}

const cache = new WeakMap()

// Every seat in a museum layout or album wing:
// { id, benchId, x, z, yaw, seatY, front: { x, z } }. yaw follows the camera
// convention (looking down -z at 0). Seats whose stand-up spot is blocked
// (a bench backed against a wall) are left out.
export function museumBenchSeats(world) {
    if (!world) return []
    if (cache.has(world)) return cache.get(world)
    const walkable = world.bays ? isAlbumPositionWalkable : isMuseumPositionWalkable
    const seats = []
    for (const bench of worldBenches(world)) {
        const [width, height, depth] = bench.size
        const rotation = bench.rotationY || 0
        const cos = Math.cos(rotation)
        const sin = Math.sin(rotation)
        const place = (localX, localZ) => ({
            x: bench.position[0] + localX * cos + localZ * sin,
            z: bench.position[2] - localX * sin + localZ * cos,
        })
        const count = Math.max(1, Math.floor((depth - 0.15) / MUSEUM_BENCH.slotSpacing))
        for (const side of [-1, 1]) {
            const facingX = side * cos
            const facingZ = -side * sin
            for (let slot = 0; slot < count; slot += 1) {
                const along = (slot - (count - 1) / 2) * MUSEUM_BENCH.slotSpacing
                const seat = place(side * (width / 2 - MUSEUM_BENCH.seatInset), along)
                const front = place(side * (width / 2 - MUSEUM_BENCH.seatInset + MUSEUM_BENCH.standOff), along)
                if (!walkable(world, front.x, front.z, 0.35)) continue
                seats.push({ id: `${bench.id}:${side < 0 ? 'l' : 'r'}${slot}`, benchId: bench.id, x: seat.x, z: seat.z,
                    yaw: Math.atan2(-facingX, -facingZ), facing: { x: facingX, z: facingZ },
                    seatY: bench.position[1] + height * MUSEUM_BENCH.topRatio, front })
            }
        }
    }
    cache.set(world, seats)
    return seats
}

export function museumBenchSeat(world, id) {
    return id ? museumBenchSeats(world).find(seat => seat.id === id) ?? null : null
}

// The collider centre for someone sitting: over the knees.
export function museumBenchSitterCentre(seat) {
    return { x: seat.x + seat.facing.x * MUSEUM_BENCH.legReach, z: seat.z + seat.facing.z * MUSEUM_BENCH.legReach }
}

// The nearest free seat in front of the viewer within reach. `taken` holds the
// seat ids other visitors are sitting on.
export function focusedMuseumBenchSeat(world, position, forward, taken = new Set()) {
    let nearest = null
    let distance = MUSEUM_BENCH.interactionDistance
    for (const seat of museumBenchSeats(world)) {
        if (taken.has(seat.id)) continue
        const dx = seat.x - position.x
        const dz = seat.z - position.z
        const length = Math.hypot(dx, dz)
        // Approach from the front: sitting down backwards over the bench reads wrong.
        const fromFront = (position.x - seat.x) * seat.facing.x + (position.z - seat.z) * seat.facing.z > 0
        if (length < distance && fromFront && (length < 0.6 || (dx * forward.x + dz * forward.z) / length > 0.35)) {
            nearest = seat
            distance = length
        }
    }
    return nearest
}

// Where to stand up: in front of the seat, else a little to either side.
// `clear(x, z)` also checks other visitors and parked chairs.
export function museumBenchStandPosition(seat, clear) {
    const sideX = -seat.facing.z
    const sideZ = seat.facing.x
    for (const [out, across] of [[0, 0], [0.15, 0], [0, 0.45], [0, -0.45], [0.3, 0.6], [0.3, -0.6]]) {
        const x = seat.front.x + seat.facing.x * out + sideX * across
        const z = seat.front.z + seat.facing.z * out + sideZ * across
        if (clear(x, z)) return { x, z }
    }
    return null
}
