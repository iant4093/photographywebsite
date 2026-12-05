import { MUSEUM_AVATARS } from './museumAvatars'
import { isMuseumVisitorPositionWalkable } from './museumVisitorMotion'

export const MUSEUM_DEMO_CROWD_MAX = 24
const DANCES = ['renegade', 'griddy']

// Development crowd for performance checks (?museum-demo-visitors=N). Rows
// run down the hall from the lobby so a crowd spans near, middle and far
// detail levels; every third visitor dances and the rest pace a short line.
export function museumDemoCrowdCount(value) {
    if (value == null || !/^\d+$/.test(value) || !Number(value)) return null
    return Math.min(MUSEUM_DEMO_CROWD_MAX, Number(value))
}

export function createMuseumDemoCrowd(world, space, count, now = Date.now()) {
    if (!count) return []
    const [, , spawnZ] = world.spawn
    const wing = Boolean(world.bays)
    const rows = wing ? [-1.6, -3.4, -5.6, -8, -11, -14.5, -18] : [-3.2, -5.4, -8.2, -12, -17, -23, -30, -38]
    const columns = wing ? [-0.9, 0.9, 0] : [-2.7, 2.6, -0.9, 0.95, -3.6, 3.5]
    const crowd = []
    for (const offset of rows) {
        for (const x of columns) {
            if (crowd.length >= count) return crowd
            const z = spawnZ + offset
            const index = crowd.length
            const dancing = index % 3 === 2
            // Walk across the hall, alternating direction, unless that leaves
            // the floor; a dancer only needs room for its footprint.
            const reach = index % 2 ? -1.5 : 1.5
            const end = [x + reach, z - 0.35]
            const fits = isMuseumVisitorPositionWalkable(world, x, z, dancing ? 1.25 : undefined)
                && (dancing || isMuseumVisitorPositionWalkable(world, end[0], end[1]))
                && crowd.every(other => Math.hypot(other.pose.x - x, other.pose.z - z) > 1.3)
            if (!fits) continue
            const pose = { space, x, z, yaw: index % 2 ? 2.4 : -2.4, height: 0, speed: 0 }
            if (dancing) pose.emote = { id: DANCES[(index / 3 | 0) % DANCES.length], startedAt: now - index * 370 }
            crowd.push({
                id: `crowd-${index + 1}`,
                avatar: MUSEUM_AVATARS[index % MUSEUM_AVATARS.length],
                path: dancing ? null : [[x, z], end],
                waypoint: 1,
                wait: 0.2 + (index % 4) * 0.45,
                pose,
            })
        }
    }
    return crowd
}
