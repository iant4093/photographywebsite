import { isAlbumPositionWalkable, moveInAlbumWing } from './museumAlbumWing'
import { isMuseumPositionWalkable, moveMuseumPosition } from './museumLayout'

export const MUSEUM_WHEELCHAIR = Object.freeze({
    eyeHeight: 1.12,
    radius: 0.9,
    speed: 10,
    boostSpeed: 16,
    reverseSpeed: 5.5,
    steeringSpeed: 2.65,
    wheelRadius: 0.36,
    halfTrack: 0.51,
    interactionDistance: 1.85,
})

export const MUSEUM_WHEELCHAIR_ARMREST = Object.freeze({
    x: .39, y: .868, z: -.24, width: .115, height: .066, depth: .77,
})

export function createMuseumWheelchairs(layout) {
    const spots = layout.bays ? [
        [-2.05, layout.bays[0].back + 1.5, 0],
        [2.05, layout.bays.at(-1).front - 1.5, Math.PI],
    ] : [-0.95, 0.95].map(x => [x, layout.desk.position[2] - 2.7, 0])
    return spots.map(([x, z, yaw], index) => ({
        id: `wheelchair-${index + 1}`,
        kind: 'wheelchair',
        position: [x, 0, z],
        size: [1.12, 1.15, 1.45],
        rotationY: yaw,
        wheelAngle: 0,
        turnAngle: 0,
    }))
}

export function stepMuseumWheelchairDrive(chairYaw, aimYaw, speed, throttle, boosting, delta) {
    const angle = aimYaw - chairYaw
    // Mouse and drag input set the driving direction on this frame. The
    // wrapped difference is only needed to counter-rotate the rear wheels.
    const turn = Math.atan2(Math.sin(angle), Math.cos(angle))
    const limit = throttle < 0 ? MUSEUM_WHEELCHAIR.reverseSpeed
        : boosting ? MUSEUM_WHEELCHAIR.boostSpeed : MUSEUM_WHEELCHAIR.speed
    const targetSpeed = throttle * limit
    const response = speed * targetSpeed < 0 ? 22
        : Math.abs(targetSpeed) > Math.abs(speed) ? (throttle < 0 ? 9 : 6.5) : 13
    const nextSpeed = targetSpeed + (speed - targetSpeed) * Math.exp(-response * delta)
    const forwardX = -Math.sin(aimYaw)
    const forwardZ = -Math.cos(aimYaw)
    return { turn, speed: nextSpeed, forwardX, forwardZ,
        x: forwardX * nextSpeed * delta, z: forwardZ * nextSpeed * delta }
}

// 0..1 how hard the boost rockets fire: above the normal top speed only.
export function museumWheelchairThrust(speed) {
    const t = Math.min(1, Math.max(0, (Math.abs(speed) - MUSEUM_WHEELCHAIR.speed * 1.03) / (MUSEUM_WHEELCHAIR.speed * 0.27)))
    return t * t * (3 - 2 * t)
}

export function museumWheelTurnOffset(turnAngle) {
    return turnAngle * MUSEUM_WHEELCHAIR.halfTrack / MUSEUM_WHEELCHAIR.wheelRadius
}

export function museumWheelchairCollisionLayout(layout, chairs, riddenId = null) {
    return { ...layout, obstacles: [...(layout.obstacles || []), ...chairs.filter(chair => chair.id !== riddenId).map(chair => ({
        ...chair,
        // The legacy obstacle helper rotates world offsets into local axes
        // with the opposite sign from Three.js's rendered Y rotation.
        rotationY: -chair.rotationY,
    }))] }
}

export function focusedMuseumWheelchair(chairs, position, forward) {
    let nearest = null
    let distance = MUSEUM_WHEELCHAIR.interactionDistance
    for (const chair of chairs) {
        const dx = chair.position[0] - position.x
        const dz = chair.position[2] - position.z
        const length = Math.hypot(dx, dz)
        if (length < distance && (length < 0.6 || (dx * forward.x + dz * forward.z) / length > 0.35)) {
            nearest = chair
            distance = length
        }
    }
    return nearest
}

export function museumWheelchairPathClear(layout, chairs, chair, from, to, passableRoomIds) {
    const collision = museumWheelchairCollisionLayout(layout, chairs, chair.id)
    const delta = { x: to.x - from.x, z: to.z - from.z }
    // Album wings have no gates; their fifth argument is a step filter.
    const reached = layout.bays ? moveInAlbumWing(collision, from, delta, 0.35)
        : moveMuseumPosition(collision, from, delta, 0.35, passableRoomIds)
    return Math.hypot(reached.x - to.x, reached.z - to.z) < 0.01
}

export function museumWheelchairExitPosition(layout, chairs, chair, passableRoomIds = null) {
    const collisionLayout = museumWheelchairCollisionLayout(layout, chairs)
    const walkable = layout.bays ? isAlbumPositionWalkable : isMuseumPositionWalkable
    // Try either side, then behind and ahead. Never stand inside furniture or
    // leave the visitor trapped between a chair and a wall.
    for (const [x, z] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5], [1.5, 1.5], [-1.5, 1.5], [1.5, -1.5], [-1.5, -1.5]]) {
        const cosine = Math.cos(chair.rotationY)
        const sine = Math.sin(chair.rotationY)
        const position = {
            x: chair.position[0] + x * cosine + z * sine,
            z: chair.position[2] - x * sine + z * cosine,
        }
        if (walkable(collisionLayout, position.x, position.z, 0.35)
            && museumWheelchairPathClear(layout, chairs, chair,
                { x: chair.position[0], z: chair.position[2] }, position, passableRoomIds)) return position
    }
    return null
}
