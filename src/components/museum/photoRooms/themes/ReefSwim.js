import * as THREE from 'three'

// How the reef's fish swim (see ReefSwimmers): each school follows a leader
// round the dome's glass, every fish steering for its own place behind it,
// so a turn runs back through the school. A shark, or nothing at all, sends a
// shiver through them: they burst apart and draw together again. All state
// lives in flat arrays made once; a step allocates nothing.

// The dome's glass: half its width, height and length, and its middle.
export const GLASS = { rx: 12.5, ry: 9.6, rz: 14.5, z: -12 }
const { clamp, lerp } = THREE.MathUtils

// Where a school's leader is, `u` radians round the dome.
export function schoolPath(school, u, out) {
    const near = school.near + school.sway * (0.6 * Math.sin(u * 2 + school.seed) + 0.4 * Math.sin(u * 5 + school.seed * 2.3))
    return out.set(Math.cos(u) * GLASS.rx * near, school.height + school.climb * (0.65 * Math.sin(u * 3 + school.seed * 1.7) + 0.35 * Math.sin(u * 7 + school.seed)), GLASS.z + Math.sin(u) * GLASS.rz * near)
}

// `plan`: { count, near (1 is the glass), sway, height, climb, speed (m/s,
// negative the other way), spread: [across, up, along], size, seed }.
export function createSchool(plan, random) {
    const { count } = plan
    const school = { ...plan, u: plan.seed * 1.9, alarm: -10, alarmAt: new THREE.Vector3(), next: 5 + random() * 12,
        place: new Float32Array(count * 3), at: new Float32Array(count * 3), move: new Float32Array(count * 3), face: new Float32Array(count * 3),
        phase: new Float32Array(count), own: new Float32Array(count), size: new Float32Array(count), turn: new Float32Array(count), effort: new Float32Array(count) }
    const start = new THREE.Vector3()
    for (let i = 0; i < count; i += 1) {
        // Thickest at the heart of the school.
        const [a, b, r] = [random() * Math.PI * 2, Math.acos(2 * random() - 1), Math.cbrt(random())]
        school.place[i * 3] = Math.sin(b) * Math.cos(a) * r * plan.spread[0]
        school.place[i * 3 + 1] = Math.cos(b) * r * plan.spread[1]
        school.place[i * 3 + 2] = Math.sin(b) * Math.sin(a) * r * plan.spread[2]
        school.own[i] = random()
        school.phase[i] = random() * 6.28
        school.size[i] = plan.size * (0.8 + random() * 0.4)
        schoolPath(school, school.u, start)
        school.at[i * 3] = start.x + school.place[i * 3]
        school.at[i * 3 + 1] = start.y + school.place[i * 3 + 1]
        school.at[i * 3 + 2] = start.z + school.place[i * 3 + 2]
        school.face[i * 3 + 2] = 1
    }
    return school
}

const lead = new THREE.Vector3()
const ahead = new THREE.Vector3()

// One step. `threats`: [{ x, y, z, reach }]; `calm` keeps them from bolting (reduced motion).
export function stepSchool(school, t, dt, threats, calm = false) {
    const { count, at, move, face, place, own, phase, turn, effort } = school
    schoolPath(school, school.u, lead)
    schoolPath(school, school.u + 0.01, ahead)
    const metres = lead.distanceTo(ahead) / 0.01
    // The leader idles and hurries by turns.
    const pace = school.speed * (0.8 + 0.35 * Math.sin(t * 0.23 + school.seed * 4))
    school.u += pace / metres * dt
    if (!calm && t > school.next) {
        school.alarm = t
        school.next = t + 16 + 22 * ((t * 7.13 + school.seed * 3.7) % 1)
        // Startled from one side, so it spreads through them from there.
        school.alarmAt.copy(lead)
        school.alarmAt.x += Math.sin(t * 3.1) * school.spread[0]
        school.alarmAt.z += Math.cos(t * 2.3) * school.spread[2]
    }
    const since = t - school.alarm
    const roll = t * 0.11 + school.seed
    const rc = Math.cos(roll)
    const rs = Math.sin(roll)
    const cruise = Math.abs(school.speed)
    for (let i = 0; i < count; i += 1) {
        const x = i * 3
        const y = x + 1
        const z = x + 2
        // Its place in the school, which turns slowly inside out; those behind come later along the leader's track.
        const back = place[z] / metres * Math.sign(school.speed)
        schoolPath(school, school.u + back, lead)
        const wander = t * (0.5 + 0.5 * own[i]) + own[i] * 40
        const breathe = 1 + 0.22 * Math.sin(t * 0.31 + school.seed * 2)
        const gx = lead.x + (place[x] * rc - place[y] * rs) * breathe + 0.22 * Math.sin(wander)
        const gy = lead.y + (place[x] * rs * 0.5 + place[y] * rc) * breathe + 0.16 * Math.sin(wander * 1.3 + 2)
        const gz = lead.z + place[x] * rs * 0.4 + 0.22 * Math.cos(wander * 0.9)
        schoolPath(school, school.u + back + Math.sign(school.speed) * 0.02, ahead)
        const k = Math.abs(pace) / Math.max(0.001, ahead.distanceTo(lead))
        let ax = (ahead.x - lead.x) * k + (gx - at[x]) * 0.9 - move[x]
        let ay = (ahead.y - lead.y) * k + (gy - at[y]) * 0.9 - move[y]
        let az = (ahead.z - lead.z) * k + (gz - at[z]) * 0.9 - move[z]
        // No more thrust than a fish has.
        const pull = Math.hypot(ax, ay, az)
        const most = 2.2 + cruise
        const hold = pull > most ? most / pull : 1
        ax *= hold; ay *= hold; az *= hold
        let fright = 0
        if (since < 2.4) {
            const dx = at[x] - school.alarmAt.x
            const dy = at[y] - school.alarmAt.y
            const dz = at[z] - school.alarmAt.z
            const d = Math.hypot(dx, dy, dz) + 0.05
            // The shock crosses the school at 7 m/s; each bolts as it arrives.
            const felt = since - d / 7
            if (felt > 0) fright = Math.exp(-felt * 5.5) * 26 / d
            ax += dx * fright; ay += dy * fright * 0.6; az += dz * fright
        }
        for (let which = 0; which < threats.length; which += 1) {
            const threat = threats[which]
            if (!threat.reach) continue
            const dx = at[x] - threat.x
            const dy = at[y] - threat.y
            const dz = at[z] - threat.z
            const d = Math.hypot(dx, dy, dz) + 0.05
            if (d < threat.reach) {
                const f = (1 - d / threat.reach) * 22 / d
                fright = Math.max(fright, f)
                ax += dx * f; ay += dy * f; az += dz * f
            }
        }
        // Somebody standing quite still is worth a look: the bolder third drift in, and hang there.
        for (let which = 0; which < threats.length; which += 1) {
            const { lure = 0, x: vx, y: vy, z: vz } = threats[which]
            // (Nearly all of them, when there is something going on.)
            if (!lure || own[i] > (lure > 1 ? 0.85 : 0.36)) continue
            const dx = vx - at[x]
            const dy = vy - at[y]
            const dz = vz - at[z]
            const d = Math.hypot(dx, dy, dz) + 0.05
            if (d > 11 || d < 1.5) continue
            const f = lure * 3.4 * Math.min(1, (d - 1.5) / 3) * (1 - d / 11) / d
            ax += dx * f - move[x] * lure * 0.5; ay += dy * f; az += dz * f - move[z] * lure * 0.5
        }
        // Never through the glass, the sand or each other's surface.
        const ex = at[x] / GLASS.rx
        const ey = Math.max(0, at[y]) / GLASS.ry
        const ez = (at[z] - GLASS.z) / GLASS.rz
        const shell = Math.hypot(ex, ey, ez)
        if (shell < 1.16) {
            const f = (1.16 - shell) * 90
            ax += ex * f; ay += ey * f * 0.5; az += ez * f
        }
        if (at[y] < 0.9) ay += (0.9 - at[y]) * 12
        move[x] += ax * dt; move[y] += ay * dt; move[z] += az * dt
        const speed = Math.hypot(move[x], move[y], move[z]) + 1e-4
        const fastest = cruise * 1.5 + 3.4
        const brake = speed > fastest ? fastest / speed : 1
        move[x] *= brake; move[y] *= brake; move[z] *= brake
        at[x] += move[x] * dt; at[y] += move[y] * dt; at[z] += move[z] * dt
        if (at[y] < 0.45) { at[y] = 0.45; move[y] = Math.max(0, move[y]) }
        // Out again at once if a shove carried it in.
        const again = Math.hypot(at[x] / GLASS.rx, Math.max(0, at[y]) / GLASS.ry, (at[z] - GLASS.z) / GLASS.rz)
        if (again < 1.07) {
            const f = 1.07 / Math.max(again, 0.2)
            at[x] *= f; at[y] *= f; at[z] = GLASS.z + (at[z] - GLASS.z) * f
        }
        // It turns its nose after the way it moves, quicker in a fright.
        const ease = 1 - Math.exp(-dt * (4.5 + fright))
        const fx = face[x]
        const fz = face[z]
        face[x] = lerp(face[x], move[x] / speed, ease)
        face[y] = lerp(face[y], clamp(move[y] / speed, -0.55, 0.55), ease)
        face[z] = lerp(face[z], move[z] / speed, ease)
        const yaw = (fz * face[x] - fx * face[z]) / Math.max(dt, 0.001)
        turn[i] = lerp(turn[i], clamp(yaw, -3, 3), 1 - Math.exp(-dt * 7))
        effort[i] = lerp(effort[i], clamp((speed - cruise) / 2.4 + fright * 0.2, -0.5, 1), 1 - Math.exp(-dt * 6))
        // Beats quicken with speed; now and then it stops beating and glides.
        const glide = 0.55 + 0.45 * Math.sin(t * (0.6 + own[i] * 0.5) + own[i] * 30)
        phase[i] = (phase[i] + dt * (4.5 + 5.5 * speed) * lerp(0.45 + 0.55 * glide, 1, clamp(effort[i] * 2, 0, 1)) / Math.sqrt(school.size[i])) % (Math.PI * 200)
    }
}

// The pose of a lone swimmer from where it is and will be: `matrix` set, banked into its turn.
const [forward, later, right, up] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
export function pose(matrix, position, face, roll, size) {
    forward.copy(face).normalize()
    right.set(forward.z, 0, -forward.x).normalize()
    up.crossVectors(forward, right)
    const c = Math.cos(roll)
    const s = Math.sin(roll)
    later.copy(right).multiplyScalar(c).addScaledVector(up, s)
    up.multiplyScalar(c).addScaledVector(right, -s)
    matrix.makeBasis(later.multiplyScalar(size), up.multiplyScalar(size), forward.multiplyScalar(size)).setPosition(position)
    return matrix
}

// The manta's round: a figure of eight whose waist crosses over the crown of
// the dome, dropping to the visitors' height out to either side.
export function mantaPath(u, out) {
    const [s, c] = [Math.sin(u), Math.cos(u)]
    return out.set(s * 20.5, 7.2 + 6.0 * c * c * c * c + 0.6 * Math.sin(u * 3), GLASS.z + Math.sin(u * 2) * 15)
}

// A point that has strayed too near the glass (`near` 1 is the glass itself),
// moved straight out from the dome's middle at its own height.
export function clearOfGlass(point, near = 1.24) {
    const up = Math.min(near, Math.max(0, point.y) / GLASS.ry)
    const out = Math.hypot(point.x / GLASS.rx, (point.z - GLASS.z) / GLASS.rz)
    const least = Math.sqrt(near * near - up * up)
    if (out >= least) return point
    const k = least / Math.max(out, 0.01)
    return point.set(point.x * k, point.y, GLASS.z + (point.z - GLASS.z) * k)
}

// The whale's way by (mirrored for the other side): out of the haze ahead,
// over the photo, round the shoulder of the dome and down one side, close
// along the glass, its eye going by the visitors.
export const WHALE_ROUTE = new THREE.CatmullRomCurve3([[40, 13, -46], [22, 13.5, -36], [2, 13.2, -31], [-15.5, 10.6, -26], [-20.5, 7.4, -13], [-20.5, 7.0, 0], [-27, 9.5, 16], [-42, 13, 32]]
    .map(point => new THREE.Vector3(...point)), false, 'centripetal')

// Each crab's own beat of sand: [x, z, the way it runs, how far]. All clear of the furniture.
export const CRABS = [[-3.0, -7.4, 0.5, 0.9], [4.3, -15.2, 2.2, 0.9], [-7.4, -13.2, 1.2, 1.1], [8.0, -16.4, 0.2, 0.8], [-3.2, -16.2, 0.9, 0.8], [7.6, -5.8, 1.9, 0.8]]
