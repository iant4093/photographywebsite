// The gallery cat's day: a loop through the lobby and down the hall aisle,
// stopping to sit, wash and nap. Where it is follows from the clock alone,
// so every visitor sees it in the same place without any messages.

export const MUSEUM_CAT = Object.freeze({ speed: 0.5, radius: 0.28 })

// Waypoints on the floor plan ([x, z]); `rest` is what the cat does on
// arriving there and for how long (seconds).
export function museumCatRoute(layout) {
    const deskZ = layout.desk.position[2]
    const deskHalf = layout.desk.countertop.size[0] / 2
    // Round the desk on whichever side has no parked wheelchairs (they
    // stand behind it near the aisle), with room to spare from its corners.
    const aside = deskHalf + 0.7
    const far = Math.max(layout.hallBackZ + 7, -60)
    const span = deskZ - 4 - far
    const along = fraction => deskZ - 4 - span * fraction
    return [
        { at: [-2.3, deskZ + 4.1], rest: { pose: 'groom', seconds: 14 } },
        { at: [-aside, deskZ + 1.5] },
        { at: [-aside, deskZ - 2.2] },
        { at: [-1.7, along(0.06)] },
        { at: [-0.8, along(0.16)], rest: { pose: 'loaf', seconds: 32 } },
        { at: [1.3, along(0.3)] },
        { at: [2.4, along(0.36)], rest: { pose: 'sit', seconds: 12 } },
        { at: [0.6, along(0.52)] },
        { at: [-1.1, along(0.66)], rest: { pose: 'loaf', seconds: 26 } },
        { at: [1.2, along(0.86)] },
        { at: [0.2, along(1)], rest: { pose: 'sit', seconds: 10 } },
        { at: [-1.5, along(0.7)] },
        { at: [1.5, along(0.4)] },
        { at: [2.2, along(0.12)], rest: { pose: 'groom', seconds: 12 } },
        { at: [aside, deskZ - 2.2] },
        { at: [aside, deskZ + 1.5] },
        { at: [1.6, deskZ + 5.2], rest: { pose: 'sit', seconds: 16 } },
        { at: [-0.6, deskZ + 5.4] },
    ]
}

// Phases of one loop: rest at a waypoint (if it has one), then walk on.
export function museumCatSchedule(route, speed = MUSEUM_CAT.speed) {
    const phases = []
    let time = 0
    route.forEach((point, index) => {
        const next = route[(index + 1) % route.length]
        const dx = next.at[0] - point.at[0]
        const dz = next.at[1] - point.at[1]
        const heading = Math.atan2(dx, dz)
        if (point.rest) {
            phases.push({ kind: 'rest', start: time, seconds: point.rest.seconds, pose: point.rest.pose, at: point.at, heading: phases.at(-1)?.heading ?? heading })
            time += point.rest.seconds
        }
        const seconds = Math.hypot(dx, dz) / speed
        phases.push({ kind: 'walk', start: time, seconds, from: point.at, to: next.at, heading })
        time += seconds
    })
    return { phases, length: time }
}

// Where the cat is `seconds` into its day: { x, z, heading, pose, moving }.
export function museumCatAt(schedule, seconds) {
    const t = ((seconds % schedule.length) + schedule.length) % schedule.length
    let low = 0
    let high = schedule.phases.length - 1
    while (low < high) {
        const middle = (low + high + 1) >> 1
        if (schedule.phases[middle].start <= t) low = middle
        else high = middle - 1
    }
    const phase = schedule.phases[low]
    const progress = Math.min(1, (t - phase.start) / Math.max(phase.seconds, 1e-6))
    if (phase.kind === 'rest') {
        return { x: phase.at[0], z: phase.at[1], heading: phase.heading, pose: phase.pose, moving: false, remaining: phase.seconds * (1 - progress) }
    }
    return {
        x: phase.from[0] + (phase.to[0] - phase.from[0]) * progress,
        z: phase.from[1] + (phase.to[1] - phase.from[1]) * progress,
        heading: phase.heading,
        pose: 'walk',
        moving: true,
        remaining: phase.seconds * (1 - progress),
    }
}
