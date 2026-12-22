// The gallery cat's skeleton: poses blended by springs, a spine that bends
// (the lathed body is laid along it ring by ring), jointed legs solved from
// where each paw is, and paws that stay planted on the floor until they step.
// Everything is in the cat's own frame (+z ahead, floor at y 0, before its
// 1.15 scale) and writes into objects made once: nothing is allocated per frame.

export const CAT_BONES = Object.freeze({ upper: 0.11, fore: 0.118, thigh: 0.094, shin: 0.102, foot: 0.07, pad: 0.015 })
export const CAT_SCALE = 1.15
// Along the body from the hips: where the shoulders, neck end and tail root sit.
export const CAT_SPINE = Object.freeze({ shoulder: 0.25, neck: 0.445, tail: -0.118 })

// hy, hz, hx: the hips. pelvis, chest, neck, head: how far each is tipped
// (negative raises its front end). curl: the back bent round to its left.
// sh: shoulder joints above the breastbone. fx/fz, bx/bz: where the front and
// back paws stand. foot: how far the hind feet lie back (1.5 flat on the
// hock). roll: over onto its side and back (radians). tuck: paws folded under. tail: raised; wrap: laid round its feet.
const STAND = {
    hy: 0.25, hz: -0.15, hx: 0, pelvis: 0.05, chest: -0.05, neck: -0.92, head: 0.04, curl: 0, sh: -0.02, fx: 0.036, fz: 0.108, bx: 0.046, bz: -0.158,
    foot: 0.5, tuck: 0, tail: 0.85, wrap: 0, eyes: 1, flat: 0, groom: 0, reach: 0, knead: 0, ears: 0, roll: 0,
}
const SIT = { ...STAND, hy: 0.128, hz: -0.1, pelvis: -0.98, chest: -0.36, neck: -1.12, head: -0.02, sh: -0.03, fx: 0.03, fz: 0.082, bx: 0.078, bz: 0.012, foot: 1.45, tail: 0, wrap: 1 }
const LOAF = { ...STAND, hy: 0.09, hz: -0.13, pelvis: 0, chest: -0.06, neck: -0.85, head: 0.05, sh: 0.03, fz: 0.1, bx: 0.07, bz: -0.03, foot: 1.5, tuck: 1, tail: 0, wrap: 1, eyes: 0.4, flat: 1 }
export const CAT_POSES = Object.freeze({
    walk: STAND,
    stand: { ...STAND, neck: -1.05, head: -0.02, tail: 0.55 },
    sit: SIT,
    groom: { ...SIT, neck: -0.72, head: 0.3, eyes: 0.35, groom: 1 },
    loaf: LOAF,
    // Flopped over on its back, paws in the air.
    roll: { ...LOAF, hy: 0.088, neck: -0.5, head: 0.45, curl: 0.45, tuck: 1, eyes: 0.8, wrap: 0, tail: -0.25, ears: 0.2, roll: 2.2 },
    // Curled round with its chin on its hind paws.
    sleep: { ...LOAF, hy: 0.084, hz: -0.09, hx: -0.1, curl: 2.35, chest: 0.02, neck: 0.02, head: 0.25, eyes: 0 },
    // Front paws walked out, rump in the air; then the back humped high.
    bow: { ...STAND, hy: 0.262, pelvis: 0.85, chest: 0.2, neck: -0.85, head: -0.2, fz: 0.27, foot: 0.3, tail: 1.2, eyes: 0.1, ears: -0.4 },
    arch: { ...STAND, hy: 0.25, pelvis: -0.95, chest: 0.85, neck: 0.1, head: 0.45, fz: 0.03, bz: -0.1, foot: 0.3, tail: 1.25, eyes: 0.15, ears: -0.3 },
    petted: { ...STAND, hy: 0.258, pelvis: -0.68, chest: 0.52, neck: -1.0, head: -0.02, fz: 0.085, bz: -0.14, foot: 0.3, tail: 1.35, eyes: 0.1, knead: 0.55, ears: -0.45 },
    pettedSit: { ...SIT, neck: -1.35, head: -0.42, wrap: 0.7, tail: 0.25, eyes: 0.08, ears: -0.45 },
    pettedLoaf: { ...LOAF, neck: -1.1, head: -0.25, tuck: 0, fz: 0.19, eyes: 0.08, knead: 1, wrap: 0.7, ears: -0.45 },
    // Gathered to spring, or to pounce: low at the front, haunches loaded.
    crouch: { ...STAND, hy: 0.15, pelvis: 0.14, chest: -0.08, neck: -0.45, head: 0.1, sh: 0.02, fz: 0.135, bx: 0.06, bz: -0.1, foot: 1.05, tail: 0.2, ears: 0.6 },
    stalk: { ...STAND, hy: 0.172, pelvis: 0.05, chest: -0.05, neck: -0.32, head: 0.12, sh: 0.022, foot: 0.85, tail: 0.3, ears: 0.6 },
    // Peering down over the counter's edge.
    perch: { ...STAND, hy: 0.165, pelvis: 0.2, chest: 0.18, neck: 0.05, head: 0.5, sh: 0.015, fz: 0.13, bx: 0.06, bz: -0.11, foot: 0.95, tail: 0.3, ears: 0.6 },
    // Up on its hind legs, both paws batting.
    bat: { ...STAND, hy: 0.2, hz: -0.12, pelvis: -1.2, chest: -0.98, neck: -1.1, head: -0.35, bx: 0.062, bz: -0.09, foot: 0.95, tail: 0.6, reach: 1, ears: 0.4 },
})
export const CAT_POSE_KEYS = Object.freeze(Object.keys(STAND))
// How briskly each part follows: the hips lead, the head is quick, the tail trails.
const RATE = { neck: 8.5, head: 9, eyes: 9, ears: 12, tail: 3.4, wrap: 3.2, chest: 6.2, curl: 3.6, groom: 5, tuck: 6, fz: 7, roll: 3 }

export function createCatPose(name = 'walk') {
    return { value: { ...CAT_POSES[name] }, speed: Object.fromEntries(CAT_POSE_KEYS.map(key => [key, 0])) }
}

// Critically damped springs: parts start and stop softly and never overshoot.
export function stepCatPose(pose, name, delta, hurry = 1) {
    const target = CAT_POSES[name]
    for (const key of CAT_POSE_KEYS) {
        const rate = (RATE[key] ?? 7) * hurry
        const from = pose.value[key] - target[key]
        const push = (pose.speed[key] + rate * from) * delta
        const fade = Math.exp(-rate * delta)
        pose.value[key] = target[key] + (from + push) * fade
        pose.speed[key] = (pose.speed[key] - rate * push) * fade
    }
    return pose.value
}

const smooth = (edge0, edge1, x) => {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3 - 2 * t)
}

// ---------------------------------------------------------------- the spine

export const catFrame = () => ({ x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 })

// `rings`: ascending distances along the body from the hips. Lays the spine:
// for each ring its centre, pitch, yaw and roll.
export function createCatSpine(rings) {
    const n = rings.length
    return { rings: Float32Array.from(rings), x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), pitch: new Float32Array(n), yaw: new Float32Array(n), roll: new Float32Array(n),
        hip: rings.reduce((best, ring, index) => (Math.abs(ring) < Math.abs(rings[best]) ? index : best), 0) }
}

// `turn`: the neck's extra yaw toward what it watches; `twist`: hips rolled
// against shoulders; `sway`: hips swung sideways as it walks.
export function layCatSpine(spine, { hy, hz, hx, pelvis, chest, neck, curl }, turn = 0, twist = 0, sway = 0) {
    const { rings, x, y, z, pitch, yaw, roll, hip } = spine
    for (let i = 0; i < rings.length; i += 1) {
        const at = rings[i]
        const back = smooth(-0.02, 0.27, at)
        const throat = smooth(0.25, 0.36, at)
        // The rump rounds under rather than tipping into the floor.
        const rump = 0.15 + 0.85 * smooth(-0.13, 0.02, at)
        pitch[i] = pelvis * rump + (chest - pelvis) * back + (neck - chest) * throat
        yaw[i] = curl * smooth(-0.1, 0.3, at) + sway * (back * 2 - 1) + (curl * 0.42 + turn) * throat
        roll[i] = twist * (1 - 2 * back) * (1 - throat)
    }
    x[hip] = hx
    y[hip] = hy
    z[hip] = hz
    for (const way of [1, -1]) {
        for (let i = hip + way; i >= 0 && i < rings.length; i += way) {
            const from = i - way
            const p = (pitch[i] + pitch[from]) / 2
            const w = (yaw[i] + yaw[from]) / 2
            const length = rings[i] - rings[from]
            x[i] = x[from] + length * Math.cos(p) * Math.sin(w)
            y[i] = y[from] - length * Math.sin(p)
            z[i] = z[from] + length * Math.cos(p) * Math.cos(w)
        }
    }
}

// The spine's place and lean at `at` along it.
export function catSpineAt(spine, at, out) {
    const { rings } = spine
    let i = 0
    while (i < rings.length - 2 && rings[i + 1] < at) i += 1
    const t = Math.min(1, Math.max(0, (at - rings[i]) / Math.max(1e-6, rings[i + 1] - rings[i])))
    for (const key of ['x', 'y', 'z', 'pitch', 'yaw', 'roll']) out[key] = spine[key][i] + (spine[key][i + 1] - spine[key][i]) * t
    return out
}

// A point `side`ways and `up` off the spine at `frame`, into `out` ({x,y,z}).
export function catPointAt(frame, side, up, out) {
    const [cp, sp, cw, sw] = [Math.cos(frame.pitch), Math.sin(frame.pitch), Math.cos(frame.yaw), Math.sin(frame.yaw)]
    out.x = frame.x + side * cw + up * sp * sw
    out.y = frame.y + up * cp
    out.z = frame.z - side * sw + up * sp * cw
    return out
}

// ----------------------------------------------------------------- the legs

const clampCos = value => Math.min(1, Math.max(-1, value))

// Two bones reaching from a joint to a point `down` below and `ahead` of it,
// the middle joint bent toward `bend` (1 forward, as a knee; -1 back, as an
// elbow). Angles from hanging straight down, forward positive.
export function solveCatLimb(first, second, down, ahead, bend, out) {
    const reach = Math.min(first + second - 1e-4, Math.max(Math.abs(first - second) + 1e-3, Math.hypot(down, ahead)))
    const toward = Math.atan2(ahead, down)
    out.a = toward + bend * Math.acos(clampCos((first * first + reach * reach - second * second) / (2 * first * reach)))
    out.b = toward - bend * Math.acos(clampCos((second * second + reach * reach - first * first) / (2 * second * reach)))
    return out
}

// A hind leg from the hip to its toes `down` below and `ahead`, the foot
// leaning back by `foot` (0 upright, 1.5 flat on the hock).
export function solveCatHindLeg(down, ahead, foot, out) {
    const { thigh, shin, foot: length } = CAT_BONES
    solveCatLimb(thigh, shin, down - length * Math.cos(foot), ahead - length * Math.sin(foot), 1, out)
    out.c = foot
    return out
}

// ----------------------------------------------------------------- the paws

// 0, 1: front (right, left); 2, 3: hind. A walk is four beats, each hind paw
// followed by the front one on its side; faster, the diagonals pair to a trot.
const WALK_BEAT = [0.77, 0.27, 0.5, 0]
const TROT_BEAT = [1.0, 0.5, 0.5, 0]
const STEP_SECONDS = 0.2
const fract = value => value - Math.floor(value)

export function createCatFeet() {
    return { phase: 0, moving: false, ready: false, trot: 0, paws: Array.from({ length: 4 }, () => ({ x: 0, y: 0, z: 0, fromX: 0, fromZ: 0, swing: -1, start: 0, beat: 0 })) }
}

const HOME = { x: 0, z: 0 }
function homeOf(index, pose, body) {
    const side = index % 2 ? 1 : -1
    const lx = side * (index < 2 ? pose.fx : pose.bx) * CAT_SCALE
    const lz = (index < 2 ? pose.fz : pose.bz) * CAT_SCALE
    HOME.x = body.x + lx * Math.cos(body.heading) + lz * Math.sin(body.heading)
    HOME.z = body.z - lx * Math.sin(body.heading) + lz * Math.cos(body.heading)
    return HOME
}

// Puts every paw straight down where it belongs.
export function plantCatFeet(feet, pose, body) {
    feet.paws.forEach((paw, index) => {
        const home = homeOf(index, pose, body)
        paw.x = home.x
        paw.z = home.z
        paw.y = 0
        paw.swing = -1
    })
    feet.ready = true
}

// `body`: { x, z, heading, vx, vz, spin (radians a second) } in the room.
// Paws on the floor do not move at all; one at a time (or in diagonal pairs)
// they lift, swing ahead to where the cat is going, and come down.
export function stepCatFeet(feet, pose, body, delta) {
    if (!feet.ready) plantCatFeet(feet, pose, body)
    const speed = Math.hypot(body.vx, body.vz) + Math.abs(body.spin) * 0.12
    feet.moving = speed > (feet.moving ? 0.07 : 0.12)
    feet.trot = smooth(0.8, 1.25, speed)
    const stride = 0.3 + 0.17 * Math.min(2, speed)
    const seconds = stride / Math.max(speed, 0.1)
    const duty = 0.64 - 0.15 * feet.trot
    if (feet.moving) feet.phase = fract(feet.phase + delta / seconds)
    let busy = 0
    let worst = -1
    let most = 0.032
    for (let index = 0; index < 4; index += 1) {
        const paw = feet.paws[index]
        const home = homeOf(index, pose, body)
        const beat = fract(feet.phase + WALK_BEAT[index] + (TROT_BEAT[index] - WALK_BEAT[index]) * feet.trot)
        paw.beat = beat
        const away = Math.hypot(home.x - paw.x, home.z - paw.z)
        // Left far behind (a jump, a jolt): put down afresh.
        if (away > 0.6) {
            paw.x = home.x
            paw.z = home.z
            paw.swing = -1
        }
        const through = (beat - duty) / (1 - duty)
        if (paw.swing < 0 && feet.moving && beat >= duty && through < 0.6) {
            paw.swing = 0
            paw.start = through
            paw.fromX = paw.x
            paw.fromZ = paw.z
        }
        if (paw.swing >= 0) {
            busy += 1
            const lead = feet.moving ? (beat >= duty ? 1 - through : 0) * (1 - duty) * seconds + duty * seconds * 0.5 : 0
            const toX = home.x + (body.vx + body.spin * (home.z - body.z)) * lead
            const toZ = home.z + (body.vz - body.spin * (home.x - body.x)) * lead
            const walked = beat >= duty ? (through - paw.start) / Math.max(0.05, 1 - paw.start) : 1
            paw.swing = Math.min(1, feet.moving ? Math.max(paw.swing, walked) : paw.swing + delta / STEP_SECONDS)
            const eased = paw.swing * paw.swing * (3 - 2 * paw.swing)
            paw.x = paw.fromX + (toX - paw.fromX) * eased
            paw.z = paw.fromZ + (toZ - paw.fromZ) * eased
            paw.y = Math.sin(Math.PI * paw.swing ** 0.8) * Math.min(0.055, 0.012 + 0.6 * Math.hypot(toX - paw.fromX, toZ - paw.fromZ) * 0.35)
            if (paw.swing >= 1) {
                paw.swing = -1
                paw.y = 0
            }
        } else {
            paw.y = 0
            if (away > most) {
                most = away
                worst = index
            }
        }
    }
    // Standing, but not where the paw belongs: shuffle it over, one at a time.
    if (!feet.moving && !busy && worst >= 0) {
        const paw = feet.paws[worst]
        paw.swing = 0
        paw.fromX = paw.x
        paw.fromZ = paw.z
    }
    return feet
}
