// The gallery cat's day: a loop through the lobby and down the hall aisle,
// stopping to sit, wash and nap. Where it is follows from the clock alone,
// so every visitor sees it in the same place without any messages.
//
// Two happenings come from the same clock: now and then, while it waits by
// the reception desk, the cat hops up and knocks the guestbook pen onto the
// floor (`gallery-cat-pen`, decided per loop of its day); and about once an
// hour it chases a moth (`gallery-cat-moth`, a museumHappenings slot), which
// stops its clock for the chase and lets it catch up after.

import { isMuseumPositionWalkable, MUSEUM_DIMENSIONS } from './museumLayout'
import { museumHappeningRandom } from './museumHappenings'

export const MUSEUM_CAT = Object.freeze({ speed: 0.5, radius: 0.28 })

// The rest by the desk, and the share of loops in which it knocks the pen off.
export const MUSEUM_CAT_DESK = Object.freeze({ id: 'gallery-cat-pen', seconds: 26, chance: 0.55 })
export const MUSEUM_CAT_MOTH = Object.freeze({ id: 'gallery-cat-moth', every: 3600, seconds: 24 })

// The hall's runner carpet (MuseumDressing.jsx) stands 4 cm proud of the
// floor, its full length, 3.1 m wide: the cat and the pen stand on it.
export const MUSEUM_RUNNER = Object.freeze({ halfWidth: 1.55, top: 0.0405 })
export function museumCatFloorY(x) {
    return MUSEUM_RUNNER.top * (1 - smooth(MUSEUM_RUNNER.halfWidth - 0.04, MUSEUM_RUNNER.halfWidth + 0.04, Math.abs(x)))
}

const clamp01 = value => Math.min(1, Math.max(0, value))
const smooth = (edge0, edge1, x) => {
    const t = clamp01((x - edge0) / (edge1 - edge0))
    return t * t * (3 - 2 * t)
}
const lerp = (a, b, t) => a + (b - a) * t
const turnTo = (from, to, t) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t

// Places on and by the desk, from its layout entry.
export function museumCatDeskPlaces(desk) {
    const [deskX, , deskZ] = desk.position
    const front = deskZ + desk.countertop.size[2] / 2
    return {
        top: desk.surfaceY,
        front,
        // Where it sits on the floor, in front of the counter left of the pen.
        spot: [deskX + 0.1, front + 0.69],
        // Where it lands on the counter, and where it stalks to (its middle),
        // along the clear strip in front of the open guestbook.
        land: [deskX + 0.02, front - 0.17],
        perch: [deskX + 0.3, front - 0.17],
        // The guestbook pen, lying across the front of the counter.
        pen: { x: deskX + 0.86, z: front - 0.135, yaw: Math.PI / 2 - 0.2 },
    }
}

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
    const { spot } = museumCatDeskPlaces(layout.desk)
    return [
        { at: [-2.3, deskZ + 4.1], rest: { pose: 'groom', seconds: 14 } },
        { at: [-aside, deskZ + 1.5] },
        { at: [-aside, deskZ - 2.2] },
        { at: [-1.7, along(0.06)] },
        { at: [-0.8, along(0.16)], rest: { pose: 'loaf', seconds: 32 } },
        { at: [1.3, along(0.3)] },
        { at: [2.4, along(0.36)], rest: { pose: 'roll', seconds: 12 } },
        { at: [0.6, along(0.52)] },
        { at: [-1.1, along(0.66)], rest: { pose: 'loaf', seconds: 26 } },
        { at: [1.2, along(0.86)] },
        // The far end: by the time it is here, someone has tidied the pen.
        { at: [0.2, along(1)], rest: { pose: 'sit', seconds: 10, tidy: true } },
        { at: [-1.5, along(0.7)] },
        { at: [1.5, along(0.4)] },
        { at: [2.2, along(0.12)], rest: { pose: 'groom', seconds: 12 } },
        { at: [aside, deskZ - 2.2] },
        { at: [aside, deskZ + 1.5] },
        // Waits by reception, where it sometimes hops up (museumCatDeskAt).
        { at: spot, rest: { pose: 'sit', seconds: MUSEUM_CAT_DESK.seconds, desk: true } },
        { at: [1.6, deskZ + 5.2], rest: { pose: 'sit', seconds: 16 } },
        { at: [-0.6, deskZ + 5.4] },
    ]
}

// Seconds of gathering pace after a rest, and of slowing into one; and how
// far short of a passing waypoint the cat starts to round the corner (m).
const PACE = 0.5
const CORNER = 0.45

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
            phases.push({
                kind: 'rest', start: time, seconds: point.rest.seconds, pose: point.rest.pose, at: point.at,
                heading: phases.at(-1)?.heading ?? heading, desk: Boolean(point.rest.desk), tidy: Boolean(point.rest.tidy),
            })
            time += point.rest.seconds
        }
        const length = Math.hypot(dx, dz)
        const [away, arrive] = [point.rest ? PACE : 0, next.rest ? PACE : 0]
        const seconds = length / speed + (away + arrive) / 2
        phases.push({ kind: 'walk', start: time, seconds, from: point.at, to: next.at, heading, length, away, arrive })
        time += seconds
    })
    // Corners the cat walks straight through are rounded off.
    const walks = phases.filter(phase => phase.kind === 'walk')
    walks.forEach((phase, index) => {
        const after = walks[(index + 1) % walks.length]
        if (phase.arrive) return
        phase.corner = Math.min(CORNER, phase.length / 2, after.length / 2)
        after.cornerBefore = phase.corner
        after.before = phase
        phase.after = after
    })
    const desk = phases.find(phase => phase.desk)
    const tidy = phases.find(phase => phase.tidy)
    return { phases, length: time, deskStart: desk?.start ?? null, tidyStart: tidy?.start ?? null }
}

// Metres along a leg `t` seconds in: up to speed, along, and slowing down.
function catPaced({ seconds, length, away, arrive }, t) {
    const speed = length / (seconds - (away + arrive) / 2)
    if (t < away) return speed * t * t / (2 * away)
    const left = seconds - t
    if (left < arrive) return length - speed * left * left / (2 * arrive)
    return speed * (t - away / 2)
}

// On a rounded corner between two legs, `u` 0..1 through it.
function catCorner(into, out, size, u) {
    const [cx, cz] = into.to
    const ix = Math.sin(into.heading) * size
    const iz = Math.cos(into.heading) * size
    const ox = Math.sin(out.heading) * size
    const oz = Math.cos(out.heading) * size
    const a = (1 - u) * (1 - u)
    const b = u * u
    return { x: cx - ix * a + ox * b, z: cz - iz * a + oz * b, heading: Math.atan2(ix * (1 - u) + ox * u, iz * (1 - u) + oz * u) }
}

// What it does through a rest: stands a moment, settles down, and gets up
// again before it leaves. After a nap (it curls right round for the middle of
// one) it bows into a long stretch, then humps its back. In one place it likes
// the floor so well that it flops over and rolls about on its back.
export function museumCatRestPose(pose, elapsed, seconds) {
    const left = seconds - elapsed
    if (pose === 'loaf') {
        if (elapsed < 0.5) return 'stand'
        if (elapsed < 1.4) return 'sit'
        if (left < 1.1) return 'stand'
        if (left < 2.9) return 'arch'
        if (left < 5.1) return 'bow'
        if (left < 5.8) return 'stand'
        if (left < 7.6 || elapsed < 5.5) return 'loaf'
        return 'sleep'
    }
    if (elapsed < 0.35 || left < 0.75) return 'stand'
    if (pose === 'roll') return elapsed < 1.5 || left < 1.8 ? 'sit' : elapsed < 2.5 || left < 2.9 ? 'loaf' : 'roll'
    if (pose === 'groom' && (elapsed < 1.9 || left < 2)) return 'sit'
    return pose
}

// Where the cat is `seconds` into its day: { x, z, heading, pose, moving,
// remaining, elapsed (into this phase), desk (waiting by reception) }.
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
    const elapsed = Math.min(phase.seconds, t - phase.start)
    const remaining = phase.seconds - elapsed
    if (phase.kind === 'rest') {
        return {
            x: phase.at[0], z: phase.at[1], heading: phase.heading, pose: phase.pose, moving: false,
            remaining, elapsed, seconds: phase.seconds, desk: phase.desk,
        }
    }
    const along = catPaced(phase, elapsed)
    const place = phase.corner && along > phase.length - phase.corner
        ? catCorner(phase, phase.after, phase.corner, (along - phase.length + phase.corner) / (2 * phase.corner))
        : phase.cornerBefore && along < phase.cornerBefore
            ? catCorner(phase.before, phase, phase.cornerBefore, 0.5 + along / (2 * phase.cornerBefore))
            : { x: phase.from[0] + Math.sin(phase.heading) * along, z: phase.from[1] + Math.cos(phase.heading) * along, heading: phase.heading }
    return { ...place, pose: 'walk', moving: true, remaining, elapsed, seconds: phase.seconds, desk: false }
}

// Whether the cat knocks the pen off on the loop of its day that `seconds`
// falls in (the same for every visitor).
export function museumCatKnocks(schedule, seconds, world = 'gallery') {
    const loop = Math.floor(seconds / schedule.length)
    return museumHappeningRandom({ id: MUSEUM_CAT_DESK.id, start: loop }, world) < MUSEUM_CAT_DESK.chance
}

// The knock, second by second from the start of the rest by the desk.
export const MUSEUM_CAT_KNOCK = Object.freeze({
    up: [2.0, 2.65], stalk: [3.2, 4.6], pats: [7.0, 8.2], swipe: 9.6, peer: [10.2, 13.0], down: [13.6, 14.25], groom: 20,
    // When the pen moves: two nudges, then off it goes.
    nudges: [7.45, 8.65], hit: 9.84,
})

// Its heading as it leaves the counter: on the slant, so its rump stays on the strip.
const DOWN_HEADING = 1.25

// The cat during its rest by the desk: { x, y, z, heading, pose, moving,
// air (0..1 in a hop), lean (extra body pitch), paw: { amount (raised), strike (down on the pen), sweep },
// look: [x, y, z] | null }. Without a knock it just sits, then washes.
export function museumCatDeskAt(desk, elapsed, knock) {
    const places = museumCatDeskPlaces(desk)
    const { top, spot, land, perch, pen } = places
    const k = MUSEUM_CAT_KNOCK
    const counter = [places.pen.x, top + 0.02, places.front - 0.1]
    const result = { x: spot[0], y: 0, z: spot[1], heading: Math.PI, pose: 'sit', moving: false, air: 0, lean: 0, paw: null, look: null }
    if (!knock) {
        result.pose = museumCatRestPose(elapsed < 14 ? 'sit' : 'groom', elapsed, MUSEUM_CAT_DESK.seconds)
        // Gazes up at the counter for a while first.
        if (elapsed < 12) result.look = counter
        return result
    }
    const penFloor = museumCatPenFall(places, 12)
    if (elapsed < k.up[0]) {
        // Eyes the counter, then gathers itself.
        result.pose = elapsed < 0.35 ? 'stand' : elapsed < 1.1 ? 'sit' : 'crouch'
        result.look = [land[0], top + 0.1, land[1]]
    } else if (elapsed < k.up[1]) {
        const u = (elapsed - k.up[0]) / (k.up[1] - k.up[0])
        result.x = lerp(spot[0], land[0], u)
        result.z = lerp(spot[1], land[1], u)
        // Rises early, so its paws clear the counter's front edge.
        result.y = top * Math.sin(Math.PI * u / 2) + 0.18 * Math.sin(Math.PI * u)
        result.heading = turnTo(Math.PI, Math.PI / 2, smooth(0.4, 1, u))
        result.pose = 'walk'
        result.air = Math.sin(Math.PI * u)
        result.lean = lerp(-0.55, 0.3, u)
    } else if (elapsed < k.stalk[1]) {
        // Lands, then creeps along the edge towards the pen.
        const u = smooth(k.stalk[0], k.stalk[1], elapsed)
        result.x = lerp(land[0], perch[0], u)
        result.z = lerp(land[1], perch[1], u)
        result.y = top
        result.heading = Math.PI / 2
        result.pose = elapsed < k.stalk[0] ? 'crouch' : 'stalk'
        result.moving = elapsed > k.stalk[0] && elapsed < k.stalk[1] - 0.2
        result.look = [pen.x, top, pen.z]
    } else if (elapsed < k.peer[0]) {
        // Pat, pat... swipe.
        Object.assign(result, { x: perch[0], z: perch[1], y: top, heading: Math.PI / 2, pose: 'crouch' })
        const penAt = museumCatPenFall(places, elapsed)
        result.look = [penAt.x, penAt.y, penAt.z]
        // Each pat: the paw rises high, hangs, then comes down on the pen.
        for (const start of k.pats) {
            const u = (elapsed - start) / 0.6
            if (u > 0 && u < 1) result.paw = { amount: Math.min(smooth(0, 0.35, u), 1 - smooth(0.84, 1, u)), strike: smooth(0.5, 0.74, u), sweep: 0.1 * smooth(0.74, 0.9, u) }
        }
        const u = (elapsed - k.swipe) / 0.5
        if (u > 0 && u < 1) result.paw = { amount: Math.min(smooth(0, 0.25, u), 1 - smooth(0.8, 1, u)), strike: smooth(0.2, 0.46, u), sweep: smooth(0.46, 0.75, u) }
    } else if (elapsed < k.down[0]) {
        // Peers over the edge after it.
        Object.assign(result, { x: perch[0], z: perch[1], y: top, heading: turnTo(Math.PI / 2, DOWN_HEADING, smooth(k.peer[1], k.down[0], elapsed)), pose: 'perch' })
        result.look = [penFloor.x, 0, penFloor.z]
    } else if (elapsed < k.down[1]) {
        const u = (elapsed - k.down[0]) / (k.down[1] - k.down[0])
        result.x = lerp(perch[0], spot[0], u)
        result.z = lerp(perch[1], spot[1], u)
        result.y = top * Math.cos(Math.PI * u / 2) + 0.12 * Math.sin(Math.PI * u)
        // Turned only half round on the narrow strip, it jumps down on the slant.
        result.heading = turnTo(DOWN_HEADING, Math.atan2(spot[0] - perch[0], spot[1] - perch[1]), smooth(0.2, 0.8, u))
        result.pose = 'walk'
        result.air = Math.sin(Math.PI * u)
        result.lean = lerp(0.45, -0.1, u)
    } else {
        // Sits and regards the pen, then washes as though nothing happened.
        result.heading = Math.atan2(penFloor.x - spot[0], penFloor.z - spot[1])
        // Takes the landing in its legs, then sits.
        result.pose = elapsed < k.down[1] + 0.35 ? 'crouch' : museumCatRestPose(elapsed < k.groom ? 'sit' : 'groom', elapsed, MUSEUM_CAT_DESK.seconds)
        if (elapsed < k.groom - 1) result.look = [penFloor.x, 0, penFloor.z]
    }
    return result
}

// The pen in a knock, `elapsed` seconds into the rest: { x, y, z, yaw,
// tilt (one end dipping), spin (rolled about its length), floor }.
export const MUSEUM_PEN = Object.freeze({ length: 0.3, radius: 0.011, nudge: 0.028, speed: 0.6 })
export function museumCatPenFall(places, elapsed) {
    const { pen, top, front } = places
    const k = MUSEUM_CAT_KNOCK
    const r = MUSEUM_PEN.radius
    const ground = museumCatFloorY(pen.x)
    const state = { x: pen.x, y: top + r, z: pen.z, yaw: pen.yaw, tilt: 0, spin: 0, floor: false }
    // Nudges: a little roll towards the edge each.
    let z = pen.z
    for (const at of k.nudges) z += MUSEUM_PEN.nudge * smooth(at, at + 0.25, elapsed)
    state.z = z
    state.spin = (z - pen.z) / r
    if (elapsed < k.hit) return state
    const speed = MUSEUM_PEN.speed
    const edge = front + r * 0.5
    const slide = (edge - z) / speed
    const t = elapsed - k.hit
    if (t < slide) {
        state.z = z + speed * t
        state.spin = (state.z - pen.z) / r
        return state
    }
    // Over the edge: drops to the floor with a tumble.
    const fall = Math.sqrt(2 * (top - ground) / 9.81)
    const f = t - slide
    const rolled = (edge - pen.z) / r
    if (f < fall) {
        state.z = edge + speed * f
        state.y = top + r - 4.905 * f * f
        state.spin = rolled + f * 14
        state.tilt = Math.sin(Math.PI * f / fall) * 0.45
        state.yaw = pen.yaw + 0.25 * f / fall
        return state
    }
    // A bounce, then it rolls to a stop.
    const landZ = edge + speed * fall
    const b = f - fall
    const bounce = 0.2
    state.floor = true
    state.yaw = pen.yaw + 0.25
    if (b < bounce) {
        state.z = landZ + 0.4 * b
        state.y = ground + r + 0.035 * Math.sin(Math.PI * b / bounce)
        state.spin = rolled + fall * 14 + b * 30
        state.tilt = -0.12 * Math.sin(Math.PI * b / bounce)
        return state
    }
    const roll = Math.min(b - bounce, 1.2)
    const along = 0.4 * roll - (0.4 / 1.2) * roll * roll / 2
    state.z = landZ + 0.4 * bounce + along
    state.y = ground + r
    state.spin = rolled + fall * 14 + bounce * 30 + along / r
    return state
}

// When the pen hits the floor, seconds into the rest by the desk.
export function museumCatPenLands(places) {
    const r = MUSEUM_PEN.radius
    const z = places.pen.z + MUSEUM_PEN.nudge * MUSEUM_CAT_KNOCK.nudges.length
    return MUSEUM_CAT_KNOCK.hit + (places.front + r * 0.5 - z) / MUSEUM_PEN.speed + Math.sqrt(2 * (places.top - museumCatFloorY(places.pen.x)) / 9.81)
}

// Where the pen is when the cat's clock reads `seconds`: on the counter, on
// its way down, or on the floor until the cat has gone to the far end of
// the hall (by then someone has put it back). `presence` 0..1 shrinks it
// away on the floor and back in on the counter around that moment.
export function museumCatPenAt(schedule, desk, seconds, world = 'gallery') {
    const places = museumCatDeskPlaces(desk)
    const resting = museumCatPenFall(places, 0)
    if (schedule.deskStart === null) return { ...resting, presence: 1 }
    const length = schedule.length
    const t = ((seconds % length) + length) % length
    const loopStart = seconds - t
    const sinceDesk = t - schedule.deskStart
    const tidy = schedule.tidyStart ?? 0
    const fade = 0.5
    if (sinceDesk >= 0 && museumCatKnocks(schedule, seconds, world)) {
        return { ...museumCatPenFall(places, sinceDesk), presence: 1 }
    }
    // Knocked off on the previous loop and not tidied yet.
    if (t < tidy && museumCatKnocks(schedule, loopStart - 1, world)) {
        return { ...museumCatPenFall(places, 60), presence: smooth(0, fade, tidy - t) }
    }
    const back = t >= tidy && museumCatKnocks(schedule, loopStart - 1, world)
    return { ...resting, presence: back ? smooth(0, fade, t - tidy) : 1 }
}

// ------------------------------------------------------------- the moth

// Open floor for the cat in the hall and lobby (not into the album rooms),
// clear of the parked wheelchairs.
export function museumCatClear(layout, chairs, x, z, radius = MUSEUM_CAT.radius) {
    if (Math.abs(x) > MUSEUM_DIMENSIONS.hallWalkHalfWidth - radius) return false
    if (!isMuseumPositionWalkable(layout, x, z, radius)) return false
    for (const chair of chairs ?? []) {
        const clear = Math.abs(x - chair.position[0]) - chair.size[0] / 2 > radius * 0.55
            || Math.abs(z - chair.position[2]) - chair.size[2] / 2 > radius * 0.55
        if (!clear) return false
    }
    return true
}

export const MUSEUM_CAT_MOTH_BATS = Object.freeze([5.4, 8.1, 10.6, 12.8])
const MOTH_BATS = MUSEUM_CAT_MOTH_BATS
const MOTH_LEAVES = 14.5

// The moth relative to where the chase began: u along the chase, v across,
// y up from the floor.
function mothLocal(t) {
    const flutter = (a, b, c) => a * Math.sin(b * t + c)
    let u
    let v
    let y
    if (t < 3.2) {
        const s = smooth(0, 3.2, t)
        u = lerp(1.1, 0.55, s)
        v = lerp(-0.7, 0, s)
        y = lerp(2.4, 0.75, s)
    } else if (t < MOTH_LEAVES) {
        const w = (t - 3.2) / (MOTH_LEAVES - 3.2)
        u = 0.55 + 0.95 * Math.sin(Math.PI * w)
        v = 0.5 * Math.sin(3 * Math.PI * w)
        let dip = 0
        for (const at of MOTH_BATS) dip += Math.exp(-(((t - at) / 0.35) ** 2))
        y = 0.75 + 0.12 * Math.sin(2.3 * t) - 0.36 * dip
    } else {
        const s = smooth(MOTH_LEAVES, MOTH_LEAVES + 4.5, t)
        u = 0.55 + 1.3 * s
        v = -0.5 * s
        y = 0.75 + 0.12 * Math.sin(2.3 * t) + 2.3 * s
    }
    return { u: u + flutter(0.05, 7.1, 0), v: v + flutter(0.05, 9.3, 1), y: y + flutter(0.04, 11.7, 2) }
}

// The cat's offset from where the chase began (u, v), as for the moth.
function catLocal(t) {
    if (t < 3.2) return { u: 0, v: 0 }
    const follow = time => {
        const moth = mothLocal(Math.max(3.2, time - 0.6))
        return { u: Math.max(0, moth.u - 0.42), v: moth.v }
    }
    if (t < MOTH_LEAVES) {
        const target = follow(t)
        const s = smooth(3.2, 4.4, t)
        return { u: target.u * s, v: target.v * s }
    }
    const stop = follow(MOTH_LEAVES)
    const s = smooth(19, 23, t)
    return { u: stop.u * (1 - s), v: stop.v * (1 - s) }
}

// A chase that starts with the cat at `anchor` ({ x, z, heading }): picks a
// direction (from `roll`) whose whole path is open floor, or null if none is.
export function museumCatMothChase(layout, chairs, anchor, roll = 0) {
    for (let index = 0; index < 8; index += 1) {
        const angle = roll * Math.PI * 2 + index * Math.PI / 4
        const chase = { x: anchor.x, z: anchor.z, heading: anchor.heading, ux: Math.sin(angle), uz: Math.cos(angle) }
        let open = true
        for (let t = 0; t <= MUSEUM_CAT_MOTH.seconds && open; t += 0.2) {
            const cat = museumCatMothAt(chase, t).cat
            open = museumCatClear(layout, chairs, cat.x, cat.z)
        }
        if (open) return chase
    }
    return null
}

// The chase `elapsed` seconds in: { cat: { x, y, z, heading, pose, moving,
// look, hunt }, moth: { x, y, z, opacity, heading } }.
export function museumCatMothAt(chase, elapsed) {
    const t = Math.min(Math.max(elapsed, 0), MUSEUM_CAT_MOTH.seconds)
    const place = ({ u, v }) => [chase.x + chase.ux * u + chase.uz * v, chase.z + chase.uz * u - chase.ux * v]
    const mothSpot = mothLocal(t)
    const [mx, mz] = place(mothSpot)
    const local = catLocal(t)
    const [cx, cz] = place(local)
    const ahead = catLocal(t + 0.15)
    const step = Math.hypot(ahead.u - local.u, ahead.v - local.v) / 0.15
    let pose = t < 2.4 ? 'sit' : t < 3.4 ? 'crouch' : step > 0.08 ? 'walk' : 'crouch'
    let y = 0
    for (const at of MOTH_BATS) {
        const u = (t - at + 0.3) / 0.8
        if (u > 0 && u < 1) {
            pose = 'bat'
            y = 0.07 * Math.sin(Math.PI * u)
        }
    }
    if (t >= MOTH_LEAVES + 0.6 && t < 19) pose = 'sit'
    if (t >= 23.2) pose = 'sit'
    let heading = Math.atan2(mx - cx, mz - cz)
    if (t >= 19 && t < 23.2 && step > 0.05) {
        const [ax, az] = place(ahead)
        heading = Math.atan2(ax - cx, az - cz)
    }
    if (t < 1.2) heading = turnTo(chase.heading, heading, smooth(0, 1.2, t))
    const opacity = smooth(0, 0.6, t) * (1 - smooth(MOTH_LEAVES + 3, MOTH_LEAVES + 4.4, t))
    return {
        cat: { x: cx, y, z: cz, heading, pose, moving: step > 0.08, look: t < 19 ? [mx, mothSpot.y, mz] : null, hunt: t > 1 && t < 19 },
        moth: { x: mx, y: mothSpot.y, z: mz, opacity },
    }
}
