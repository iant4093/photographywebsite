export const MUSEUM_VISITOR_PASSAGE_MS = 1080
export const MUSEUM_VISITOR_ARRIVAL_MS = 950

const mix = (from, to, amount) => from + (to - from) * amount
const smooth = (from, to, value) => {
    const t = Math.max(0, Math.min(1, (value - from) / (to - from)))
    return t * t * (3 - 2 * t)
}

export function firstMuseumPainting(layout) {
    const paintings = layout.rooms[0]?.paintings
    return paintings?.find(painting => painting.album.imageCount > 8) ?? paintings?.[0]
}

export function findMuseumPassagePainting(world, id) {
    // An album wing's exits, then the prints that open onto photo rooms.
    if (world.bays) return world.portals.find(painting => painting.id === id)
        ?? world.bays.flatMap(bay => bay.prints ?? []).find(painting => painting.id === id) ?? null
    for (const room of world.rooms) {
        const found = room.paintings.find(painting => painting.id === id)
        if (found) return found
    }
    return null
}

export function museumVisitorPassageFrame(pose, painting, progress) {
    const p = Math.max(0, Math.min(1, progress))
    const travel = p * p * (0.6 + 0.4 * p)
    const stretch = smooth(0.12, 0.72, p)
    const size = 1 - 0.96 * smooth(0.49, 1, p)
    const [px, py, pz] = painting.position
    const [nx, , nz] = painting.normal
    const clearance = 0.14 + 0.20 * size
    const aim = Math.atan2(pose.x - px, pose.z - pz)
    const angle = aim - pose.yaw
    const facing = pose.yaw + Math.atan2(Math.sin(angle), Math.cos(angle)) * smooth(0, 0.27, p)
    return {
        x: mix(pose.x, px + nx * clearance, travel),
        y: mix(pose.height, py - 0.95 * size, travel) + 0.26 * Math.sin(p * Math.PI),
        z: mix(pose.z, pz + nz * clearance, travel),
        yaw: facing,
        pitch: 0.24 * stretch * (1 - p),
        roll: 0.42 * Math.sin(p * Math.PI * 1.5) * stretch,
        width: size * (1 - 0.44 * stretch),
        height: size * (1 - 0.26 * stretch),
        length: size * (1 + 2.35 * stretch),
        ripple: 0.22 + (0.77 * smooth(0.05, 0.92, p)),
        glow: 0.63 * smooth(0.12, 0.62, p) * (1 - smooth(0.88, 1, p)),
    }
}

export function museumVisitorArrivalFrame(pose, painting, progress) {
    const p = Math.max(0, Math.min(1, progress))
    const travel = 1 - (1 - p) ** 2.4
    const solid = smooth(0.04, 0.76, p)
    const stretch = smooth(0, 0.24, p) * (1 - smooth(0.38, 0.84, p))
    const [px, py, pz] = painting.position
    const [nx, , nz] = painting.normal
    const outward = Math.atan2(-nx, -nz)
    const angle = pose.yaw - outward
    return {
        x: mix(px + nx * 0.15, pose.x, travel),
        y: mix(py - 0.1, pose.height, smooth(0.05, 0.88, p)),
        z: mix(pz + nz * 0.15, pose.z, travel),
        yaw: outward + Math.atan2(Math.sin(angle), Math.cos(angle)) * smooth(0.52, 1, p),
        pitch: -0.32 * stretch,
        roll: 0.22 * stretch,
        width: mix(0.045, 1, solid),
        height: mix(0.055, 1, solid),
        length: mix(0.13, 1, solid) + 1.45 * stretch,
        ripple: mix(0.19, 1.15, smooth(0, 0.74, p)),
        glow: 0.74 * smooth(0, 0.14, p) * (1 - smooth(0.48, 0.93, p)),
    }
}
