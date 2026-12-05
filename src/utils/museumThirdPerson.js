import { isAlbumPositionWalkable } from './museumAlbumWing'
import { isMuseumPositionWalkable, MUSEUM_DIMENSIONS } from './museumLayout'

// Over-the-shoulder third-person view. The camera stays inside the space the
// first-person camera already provably clears (the collision sweep's body and
// camera checks): spots a visitor's body could stand, between knee height and
// the top of a jump. Arches, lintels, sconces and ceilings are all above or
// outside that space, so the view never clips into them.
export const MUSEUM_THIRD_PERSON = Object.freeze({
    distance: 2.45,
    shoulder: 0.42,
    lift: 0.3,
    // Same footprint as a visitor's body: walls, furniture and parked chairs
    // keep the camera exactly as far away as they keep the player.
    radius: 0.35,
    minY: 0.6,
    maxY: MUSEUM_DIMENSIONS.eyeHeight + 0.48,
    step: 0.06,
    // Seconds to swing between the eyes and the shoulder.
    transition: 0.42,
    // How fast the arm eases back out after something pulled it in (per second).
    recover: 5,
    // Closer than this the camera would sit inside the player's own head.
    hideSelfWithin: 0.7,
    // Seated, the camera may pass over the bench's low cushion (and the books
    // on it) but never down to it; riding, it stays above the chair's back.
    benchMinY: 1.3,
    chairMinY: 1.25,
})

const benchless = new WeakMap()

// The same world without its benches: what a seated visitor's camera may
// cross, high above the cushion it is sitting on.
export function museumWorldWithoutBenches(world) {
    if (!benchless.has(world)) {
        if (world.bays) benchless.set(world, { ...world, bays: world.bays.map(bay => ({ ...bay, benches: [] })) })
        else {
            // The layout's prebuilt obstacle list holds the same bench objects.
            const benches = new Set(world.rooms.flatMap(room => room.benches))
            benchless.set(world, { ...world, rooms: world.rooms.map(room => ({ ...room, benches: [] })),
                ...(world.obstacles ? { obstacles: world.obstacles.filter(obstacle => !benches.has(obstacle)) } : {}) })
        }
    }
    return benchless.get(world)
}

function clear(world, x, z, radius, passableRoomIds) {
    const walkable = world.bays ? isAlbumPositionWalkable : isMuseumPositionWalkable
    if (!walkable(world, x, z, radius)) return false
    if (world.bays || !passableRoomIds) return true
    // A closed curtain hides a room that is not ready: never look past it.
    return !world.rooms.some(room => !passableRoomIds.has(room.id)
        && Math.abs(z - room.centerZ) <= room.width / 2
        && (x - room.innerX) * room.side > MUSEUM_DIMENSIONS.portalGateDepth - radius)
}

// How far along the arm from `from` toward `to` stays clear (0..1).
function reach(world, from, to, radius, passableRoomIds) {
    const length = Math.hypot(to.x - from.x, to.z - from.z)
    const steps = Math.max(1, Math.ceil(length / MUSEUM_THIRD_PERSON.step))
    for (let index = 1; index <= steps; index += 1) {
        const t = index / steps
        if (!clear(world, from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t, radius, passableRoomIds)) {
            return (index - 1) / steps
        }
    }
    return 1
}

// Where the camera may sit for a pivot (the player's eyes), look angles and
// arm length. `amount` (0..1) scales the whole arm for the transition.
// Returns the clamped position and the arm length that was allowed.
export function museumThirdPersonCamera(world, pivot, yaw, pitch, length, amount = 1, passableRoomIds = null, minY = MUSEUM_THIRD_PERSON.minY) {
    const config = MUSEUM_THIRD_PERSON
    const rightX = Math.cos(yaw)
    const rightZ = -Math.sin(yaw)
    // First the shoulder offset, then back along the view.
    const sideReach = reach(world, pivot, { x: pivot.x + rightX * config.shoulder * amount, z: pivot.z + rightZ * config.shoulder * amount },
        config.radius, passableRoomIds)
    const shoulder = {
        x: pivot.x + rightX * config.shoulder * amount * sideReach,
        y: pivot.y + config.lift * amount,
        z: pivot.z + rightZ * config.shoulder * amount * sideReach,
    }
    const cosPitch = Math.cos(pitch)
    const back = { x: Math.sin(yaw) * cosPitch, y: -Math.sin(pitch), z: Math.cos(yaw) * cosPitch }
    const arm = length * amount
    const wanted = { x: shoulder.x + back.x * arm, z: shoulder.z + back.z * arm }
    const along = reach(world, shoulder, wanted, config.radius, passableRoomIds)
    const allowed = arm * along
    return {
        x: shoulder.x + back.x * allowed,
        y: Math.min(config.maxY, Math.max(minY, shoulder.y + back.y * allowed)),
        z: shoulder.z + back.z * allowed,
        length: amount > 0 ? allowed / amount : length,
    }
}

// Pulls in at once when something is in the way; eases back out.
export function museumThirdPersonArm(current, allowed, delta) {
    if (allowed <= current) return allowed
    return current + (allowed - current) * (1 - Math.exp(-MUSEUM_THIRD_PERSON.recover * delta))
}

// Eased 0..1 progress of the swing between first and third person.
export function museumThirdPersonBlend(progress) {
    const t = Math.min(1, Math.max(0, progress))
    return t * t * (3 - 2 * t)
}
