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
    // It passes over things no higher than this, and this far below it.
    passedOver: 1.7,
    overhead: 0.4,
    // The camera itself is smaller than a body: as near as this to a wall it
    // begins to give way, and nearer than `touch` it never comes.
    footprint: 0.22,
    touch: 0.1,
    // With a wall behind, it swings this far round (radians) along it before it
    // comes closer, and this much of the arm (m) it would give for a radian less.
    swing: 0.42,
    swingCost: 0.6,
    // How fast it gives way, and swings (per second).
    yield: 9,
    turn: 7,
    // Turning, it gives way to what it will meet this much later (s): a wall
    // sweeps in faster than anything can ease.
    ahead: 0.16,
    // A cut of the player's own place this far (m; standing up from a seat, off
    // a chair) is glided over in this long (s). Farther is another place.
    cut: [0.25, 3],
    glide: 0.6,
    // Share of a crouch the camera does not follow.
    staysUp: 0.55,
    // Hidden nearer than this, shown again farther than that.
    hideSelf: [0.62, 0.78],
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

// The same world with only the furniture the arm can run into: a hall holds
// hundreds of pieces, and the camera asks after dozens of places a frame. In the
// gallery, where every piece is as high as it says, one well below the camera
// (`low`, its height at the lowest) is no obstacle: a bench, the desk, a chair.
// Looked up again every metre, and now and then for a chair somebody has moved.
const REACHED = 4.5
const furnished = () => ({ world: null, x: 0, z: 0, low: 0, uses: 0, near: null })
const nearby = furnished()
function furnishedNear(world, { x, z }, low, nearby, { overhead, passedOver } = MUSEUM_THIRD_PERSON) {
    if (!world.obstacles) return world
    if (nearby.world !== world || Math.abs(x - nearby.x) + Math.abs(z - nearby.z) > 1 || Math.abs(low - nearby.low) > 0.1 || nearby.uses > 90) {
        const under = world.rooms ? Math.min(passedOver, low - overhead) : -Infinity
        Object.assign(nearby, { world, x, z, low, uses: 0 })
        nearby.near = { ...world, obstacles: world.obstacles.filter(({ position, size }) => position[1] + size[1] > under
            && Math.hypot(position[0] - x, position[2] - z) < REACHED + Math.hypot(size[0], size[2]) / 2) }
    }
    nearby.uses += 1
    return nearby.near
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
function reach(world, from, to, radius, passableRoomIds, step = MUSEUM_THIRD_PERSON.step) {
    const open = t => clear(world, from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t, radius, passableRoomIds)
    const length = Math.hypot(to.x - from.x, to.z - from.z)
    const steps = Math.max(1, Math.ceil(length / step))
    for (let index = 1; index <= steps; index += 1) {
        if (open(index / steps)) continue
        // To the millimetre, or the camera trembles a step at a time.
        let near = (index - 1) / steps
        let far = index / steps
        for (; (far - near) * length > 0.002;) {
            const middle = (near + far) / 2
            if (open(middle)) near = middle
            else far = middle
        }
        return near
    }
    return 1
}

// What the camera was last placed among, for the rig below, which goes over it.
const asked = { whole: null, world: null, passableRoomIds: null, minY: MUSEUM_THIRD_PERSON.minY }

// Where the camera may sit for a pivot (the player's eyes), look angles and
// arm length. `amount` (0..1) scales the whole arm for the transition.
// Returns the clamped position and the arm length that was allowed.
export function museumThirdPersonCamera(world, pivot, yaw, pitch, length, amount = 1, passableRoomIds = null, minY = MUSEUM_THIRD_PERSON.minY) {
    const config = MUSEUM_THIRD_PERSON
    const top = pivot.y + config.lift * amount
    asked.whole = world
    world = furnishedNear(world, pivot, Math.min(top, Math.max(minY, top - Math.sin(pitch) * length * amount)), nearby)
    Object.assign(asked, { world, passableRoomIds, minY })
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

// The view behind the shoulder, steadied. museumThirdPersonCamera says where the
// camera may be this frame and knows nothing of the last: against a wall its arm
// was gone at a touch, and the view cut into the player's own head and out again.
// The rig takes that place over, once a frame after the controller and before
// the frame is drawn: it swings along a wall, eases in and out, and glides where
// the player is put somewhere else. `view` is the third-person state, `pivot`
// the player's eyes. Returns whether it is still on its way.
export function createMuseumThirdPersonRig() {
    const config = MUSEUM_THIRD_PERSON
    const last = { x: NaN, y: 0, z: 0 }
    const eyes = { x: NaN, y: 0, z: 0 }
    const slip = { x: 0, y: 0, z: 0, left: 0 }
    const from = { x: 0, y: 0, z: 0 }
    const shoulder = { x: 0, z: 0 }
    const end = { x: 0, z: 0 }
    let started = false
    let side = 0
    let arm = 0
    let swing = 0
    let aim = 0
    let yawBefore = 0
    let turning = 0

    // Where it is to be, the camera keeps clear of what is `overhead` below it or
    // higher. On the way there only what is as high as it is itself stops it.
    const passing = furnished()
    const PASSING = { overhead: 0.1, passedOver: Infinity }

    // How far (m) the arm gets, swung by `angle`.
    const armAt = (yaw, angle, length, radius, world = asked.world) => {
        end.x = shoulder.x + Math.sin(yaw + angle) * length
        end.z = shoulder.z + Math.cos(yaw + angle) * length
        return reach(world, shoulder, end, radius, asked.passableRoomIds, 0.12) * length
    }

    return {
        reset() {
            started = false
            slip.left = 0
        },
        update(view, pivot, delta) {
            const { camera, euler } = view
            // From the eyes, or a passage places the view itself.
            if (!view.active || !camera || view.passage || !asked.world) {
                started = false
                return false
            }
            // The controller did not place it this frame (a pause): it stays.
            if (started && camera.position.x === last.x && camera.position.y === last.y && camera.position.z === last.z) return false
            const amount = museumThirdPersonBlend(view.progress)
            const { x: pitch, y: yaw } = euler
            const cut = started ? Math.hypot(pivot.x - eyes.x, pivot.y - eyes.y, pivot.z - eyes.z) : 0
            if (cut > config.cut[1]) started = false
            else if (cut > config.cut[0] && delta < 0.1) {
                const left = glideLeft(slip.left)
                slip.x = eyes.x + slip.x * left - pivot.x
                slip.y = eyes.y + slip.y * left - pivot.y
                slip.z = eyes.z + slip.z * left - pivot.z
                slip.left = 1
            }
            eyes.x = pivot.x
            eyes.y = pivot.y
            eyes.z = pivot.z
            if (!started) slip.left = 0
            const { world, passableRoomIds, minY } = asked
            slip.left = Math.max(0, slip.left - delta / config.glide)
            const left = glideLeft(slip.left)
            from.x = pivot.x + slip.x * left
            from.y = pivot.y + slip.y * left
            from.z = pivot.z + slip.z * left
            // It goes only half the way down with a crouch, or nobody could see one.
            const sunk = minY === config.minY ? Math.max(0, MUSEUM_DIMENSIONS.eyeHeight - 0.06 - from.y) * config.staysUp : 0
            const height = from.y + (config.lift + sunk) * amount
            const solid = furnishedNear(asked.whole, from, started ? Math.min(last.y, height) : height, passing, PASSING)
            if (left > 0 && !clear(solid, from.x, from.z, config.touch, passableRoomIds)) {
                const way = reach(solid, pivot, from, config.touch, passableRoomIds)
                from.x = pivot.x + (from.x - pivot.x) * way
                from.z = pivot.z + (from.z - pivot.z) * way
            }

            // Out over the shoulder.
            const rightX = Math.cos(yaw)
            const rightZ = -Math.sin(yaw)
            const sideways = (length, radius, within) => {
                end.x = from.x + rightX * length
                end.z = from.z + rightZ * length
                return length * reach(within, from, end, radius, passableRoomIds)
            }
            const wide = config.shoulder * amount
            // (A body's width from the wall, or none of the room is left to the arm.)
            const wanted = wide > 0.001 ? sideways(wide, config.radius, world) : 0
            side = started ? side + (wanted - side) * (1 - Math.exp(-(wanted < side ? config.yield : config.recover) * delta)) : wanted
            if (side > wanted) side = sideways(side, config.touch, solid)
            shoulder.x = from.x + rightX * side
            shoulder.z = from.z + rightZ * side

            // Back along the view; swung to whichever side leaves the arm longest.
            const turned = Math.atan2(Math.sin(yaw - yawBefore), Math.cos(yaw - yawBefore))
            yawBefore = yaw
            turning = started && delta > 0 ? turning + (turned / delta - turning) * (1 - Math.exp(-14 * delta)) : 0
            const soon = yaw + Math.max(-0.7, Math.min(0.7, turning * config.ahead))
            const flat = Math.cos(pitch)
            const full = config.distance * amount * flat
            let best = armAt(soon, 0, full, config.footprint)
            if (best > full - 0.01) aim = 0
            else {
                // It stays with the side it is on until another is clearly better:
                // swinging back, it would only run into the wall.
                const around = aim
                let most = -Infinity
                for (const angle of [around, around - 0.05, around + 0.05, around - 0.16, around + 0.16, -config.swing, config.swing, 0]) {
                    if (Math.abs(angle) > config.swing + 1e-6) continue
                    const length = armAt(soon, angle, full, config.footprint)
                    const worth = length - Math.abs(angle) * config.swingCost + (angle === around ? 0.02 : 0)
                    if (worth <= most) continue
                    most = worth
                    best = length
                    aim = angle
                }
            }
            // On the way round it may pass the corner of something: draw in before that.
            if (started && Math.abs(aim - swing) > 0.02) {
                for (const share of [0.35, 0.7]) best = Math.min(best, armAt(yaw, swing + (aim - swing) * share, full, config.footprint))
            }
            swing = started ? swing + (aim - swing) * (1 - Math.exp(-config.turn * delta)) : aim
            arm = started ? arm + (best - arm) * (1 - Math.exp(-(best < arm ? config.yield : config.recover) * delta)) : best
            arm = Math.min(arm, full)
            // Whatever the easing says, never into anything.
            const allowed = arm > 0.001 ? armAt(yaw, swing, arm, config.touch, solid) : 0
            arm = allowed
            started = true

            const share = flat > 0.05 ? allowed / flat : config.distance * amount
            last.x = shoulder.x + Math.sin(yaw + swing) * allowed
            last.y = Math.min(config.maxY, Math.max(minY, height - Math.sin(pitch) * share))
            last.z = shoulder.z + Math.cos(yaw + swing) * allowed
            camera.position.set(last.x, last.y, last.z)
            // (As stored: a camera keeps doubles, but a copy of one may not.)
            last.x = camera.position.x
            last.y = camera.position.y
            last.z = camera.position.z
            const away = Math.hypot(last.x - pivot.x, last.y - pivot.y, last.z - pivot.z)
            view.bodyShown = away > config.hideSelf[view.bodyShown ? 0 : 1]
            return slip.left > 0 || Math.abs(arm - best) > 0.004 || Math.abs(side - wanted) > 0.004 || Math.abs(swing - aim) > 0.004
        },
    }
}

// Eased out of 1..0: how much of a cut is still to be glided over.
function glideLeft(left) {
    return left * left * left * (left * (left * 6 - 15) + 10)
}
