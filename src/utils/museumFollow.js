import { isMuseumVisitorPositionWalkable, MUSEUM_VISITOR_RADIUS } from './museumVisitorMotion'

// Distances from the friend to try, nearest first, and bearings around them
// (in front of them first, so the two can see each other on arrival).
const RINGS = [1.3, 1.8, 2.4, 3.2]
const BEARINGS = 12

// A clear, walkable spot beside a followed visitor in `world` (with parked
// chairs as obstacles), facing them, or null when there is none nearby.
// `others`: [{ x, z, radius }] bodies to keep clear of, the friend included.
export function museumFollowSpot(world, target, others = []) {
    if (!world || !target || !Number.isFinite(target.x) || !Number.isFinite(target.z)) return null
    const facing = Number.isFinite(target.yaw) ? target.yaw : 0
    for (const distance of RINGS) {
        for (let step = 0; step < BEARINGS; step += 1) {
            // 0, +1, -1, +2, -2 … steps away from straight ahead of the friend.
            const turn = (step % 2 ? 1 : -1) * Math.ceil(step / 2) * (2 * Math.PI / BEARINGS)
            // Visitors look down -z at yaw 0, so "in front" is -sin/-cos of yaw.
            const angle = facing + turn
            const x = target.x - Math.sin(angle) * distance
            const z = target.z - Math.cos(angle) * distance
            if (!isMuseumVisitorPositionWalkable(world, x, z, MUSEUM_VISITOR_RADIUS + 0.05)) continue
            if (others.some(body => Math.hypot(body.x - x, body.z - z) < MUSEUM_VISITOR_RADIUS + (body.radius ?? MUSEUM_VISITOR_RADIUS) + 0.1)) continue
            // Face the friend: yaw whose forward (-sin, -cos) points at them.
            return { x, z, yaw: Math.atan2(x - target.x, z - target.z) }
        }
    }
    return null
}
