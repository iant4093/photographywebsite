import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seeded } from '../kit'
import { bake, bakeInParts, limb } from './ReefGarden'

// What stands in the blue between the coral garden and the far ridges (see
// ReefTheme): a galleon broken on the sand, a sea arch and coral pinnacles.
// One vertex-coloured geometry in the room's own space, beyond the swimmers'
// rounds, drawn with the boulders' material.

const C = hex => new THREE.Color(hex)
const V = (x, y, z) => new THREE.Vector3(x, y, z)

// Smooth 3D patches, 0..1.
const patch = (p, scale, seed) => 0.5 + 0.25 * (Math.sin(p.x * scale + seed) + Math.sin(p.y * scale * 1.3 + seed * 2.1 + Math.sin(p.z * scale * 0.7))) * Math.cos(p.z * scale * 0.9 - seed)

const GROWTH = ['#ff5f8f', '#ff9a3c', '#c86ae0', '#ffd24a', '#4fd8b8'].map(C)

// `base` rock or timber, grown over with coral where it looks up at the light.
function overgrown(base, seed, amount = 1) {
    const out = new THREE.Color()
    return (p, n) => {
        out.copy(base).multiplyScalar(1.0 + 1.0 * patch(p, 1.9, seed))
        const up = THREE.MathUtils.smoothstep(n.y, 0.05, 0.75)
        out.lerp(C('#94b84c'), 0.75 * amount * up * THREE.MathUtils.smoothstep(patch(p, 1.1, seed + 3), 0.35, 0.65))
        const crust = patch(p, 2.7, seed + 8)
        out.lerp(GROWTH[Math.floor(patch(p, 0.8, seed + 5) * 4.99)], amount * (0.35 + 0.65 * up) * THREE.MathUtils.smoothstep(crust, 0.56, 0.7) * 0.95)
        return out
    }
}

// ------------------------------------------------------------------ wreck

export const WRECK_LENGTH = 16

// What is left of her ropes, end to end, in her own frame.
export const RIGGING = [[V(4.5, 10.8, 0.4), V(2.6, 4.0, 2.4)], [V(4.5, 10.8, 0.4), V(3.4, 4.0, 2.4)], [V(4.5, 10.8, 0.2), V(3.0, 4.0, -2.4)], [V(4.6, 12.2, 0.3), V(12.0, 7.3, 0.2)], [V(-5.2, 9.2, -0.2), V(4.4, 10.4, 0.2)], [V(5.5, 9.4, 3.0), V(5.8, 5.4, 3.3)], [V(3.1, 8.6, -2.8), V(3.0, 5.2, -3.0)]]

// The hull's skin at `t` (stern 0 to bow 1) and `k` (keel 0 to gunwale 1), port side positive.
function hullPoint(t, k, side, out = 0) {
    const wide = 2.5 * Math.min(1, (1 - t) * 2.8 + 0.02) ** 0.6 * (0.72 + 0.28 * Math.min(1, t * 4))
    const high = 3.3 + 1.3 * (2 * t - 1) ** 2 + (t < 0.24 ? 1.5 : 0)
    const turn = k * Math.PI / 2
    return V((t - 0.5) * WRECK_LENGTH + (t > 0.9 ? (t - 0.9) * 10 * k : 0), high * (1 - Math.cos(turn)), side * (wide * Math.sin(turn) ** 0.75 + out))
}

// A plank: its outer and inner faces.
function plank(corners, thick) {
    const [a, b, c, d] = corners
    const normal = b.clone().sub(a).cross(d.clone().sub(a)).normalize()
    const inner = [a, b, c, d].map(p => p.clone().addScaledVector(normal, -thick))
    const points = [a, b, c, a, c, d, inner[2], inner[1], inner[0], inner[3], inner[2], inner[0]]
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(p => p.toArray()), 3))
    geometry.computeVertexNormals()
    return geometry
}

function wreckParts() {
    const random = seeded(71)
    const parts = []
    const timber = [C('#7a6450'), C('#5c4c40'), C('#8c7458')]
    const frames = 20
    const strakes = 9
    for (const side of [-1, 1]) {
        for (let i = 0; i < frames; i += 1) for (let k = 0; k < strakes; k += 1) {
            const [t, up] = [(i + 0.5) / frames, (k + 0.5) / strakes]
            // Stove in amidships on the side turned to the dome, and planks sprung all along.
            const wound = side > 0 && Math.hypot((t - 0.52) / 0.2, (up - 0.85) / 0.6) < 0.85 + random() * 0.4
            if (wound || random() < 0.07 + 0.14 * up) continue
            const corners = [hullPoint(i / frames, k / strakes, side), hullPoint((i + 1) / frames, k / strakes, side),
                hullPoint((i + 1) / frames, (k + 0.93) / strakes, side), hullPoint(i / frames, (k + 0.93) / strakes, side)]
            for (const corner of corners) corner.z += side * (random() - 0.5) * 0.07
            parts.push([plank(side > 0 ? corners : corners.reverse(), 0.1), overgrown(timber[(i * 3 + k) % 3], k + i * 0.13, 0.9)])
        }
        // Ribs, bare where the planking has gone, some standing past the rail.
        for (let i = 1; i < frames; i += 1.5) {
            const tall = 1 + random() * 0.06
            for (let step = 0; step < 6; step += 1) parts.push([limb(hullPoint(i / frames, step / 6 * tall, side, -0.12), hullPoint(i / frames, (step + 1) / 6 * tall, side, -0.12), 0.11, 0.11, 5), overgrown(timber[1], i, 0.7)])
        }
        // The rail and two wales.
        for (const [k, r] of [[1, 0.13], [0.72, 0.1]]) for (let i = 0; i < frames; i += 1) {
            if (side > 0 && k === 1 && i > 7 && i < 13) continue
            parts.push([limb(hullPoint(i / frames, k, side, 0.05), hullPoint((i + 1) / frames, k, side, 0.05), r, r, 6), overgrown(timber[2], i * 0.7, 1.2)])
        }
    }
    // Deck beams and what is left of the decks.
    for (let i = 1; i < frames - 1; i += 1) {
        const [port, star] = [hullPoint(i / frames, 0.84, 1), hullPoint(i / frames, 0.84, -1)]
        if (i < 7 || i > 13) parts.push([limb(port, star, 0.08, 0.08, 4), timber[1]])
        if ((i < 6 || i > 13) && random() < 0.85) {
            const [p2, s2] = [hullPoint((i + 1) / frames, 0.85, 1), hullPoint((i + 1) / frames, 0.85, -1)]
            parts.push([plank([port, p2, s2, star].map(p => p.clone().setY(p.y + 0.1)), 0.1), overgrown(timber[2], i, 1.2)])
        }
    }
    // The stern's flat transom, with its row of cabin windows.
    const [port, star] = [hullPoint(0, 1, 1), hullPoint(0, 1, -1)]
    const [low, lowStar] = [hullPoint(0, 0.5, 1), hullPoint(0, 0.5, -1)]
    parts.push([plank([lowStar, low, port, star], 0.15), overgrown(timber[0], 4, 0.8)])
    // Masts: the foremast stands, raked, with its yard and top; the main has gone by the board and lies over the side.
    const mast = (from, to, r) => parts.push([limb(from, to, r, r * 0.6, 8), overgrown(timber[2], from.x, 0.8)])
    const step = x => V(x, 2.2, 0)
    mast(step(3.6), V(4.6, 12.5, 0.3), 0.26)
    mast(V(3.0, 8.6, -3.0), V(5.6, 9.5, 3.2), 0.12)
    mast(V(3.4, 6.2, -2.4), V(5.0, 5.4, 3.4), 0.1)
    parts.push([new THREE.CylinderGeometry(0.72, 0.5, 0.7, 10, 1, true).toNonIndexed().rotateZ(-0.1).translate(4.45, 10.9, 0.27), overgrown(timber[0], 2, 1)])
    mast(step(-0.6), V(-0.3, 5.0, 0.2), 0.3)
    mast(V(-0.4, 4.6, 0.6), V(-2.6, 0.7, 8.4), 0.24)
    mast(step(-5.6), V(-5.2, 9.4, -0.2), 0.2)
    mast(V(7.4, 4.6, 0), V(12.2, 7.4, 0.2), 0.2)
    // Rigging still hanging: shrouds, a stay, and ropes trailing off the yard.
    const rope = C('#4a4438')
    for (const [from, to] of RIGGING) {
        parts.push([limb(from, to, 0.035, 0.035, 3), rope])
    }
    // Coral heads and barrel sponges that have settled along the rail and decks.
    for (let index = 0; index < 34; index += 1) {
        const side = random() < 0.65 ? 1 : -1
        const at = hullPoint(0.04 + random() * 0.9, 0.62 + random() * 0.4, side, 0.1)
        const s = 0.2 + random() * 0.42
        const colour = GROWTH[index % GROWTH.length]
        const head = index % 3 ? new THREE.IcosahedronGeometry(s, 1).scale(1.2, 0.8, 1.2) : new THREE.CylinderGeometry(s * 0.7, s * 0.4, s * 2.2, 7, 1, true).translate(0, s * 0.8, 0)
        parts.push([head.translate(at.x, at.y, at.z), p => colour.clone().multiplyScalar(1.1 + 0.7 * patch(p, 6, index))])
    }
    return parts
}

// ------------------------------------------------------------------- rock

// Smooth 3D swells for shaping rock, -1..1.
const swells = (x, y, z, seed) => Math.sin(x * 1.1 + seed + 0.9 * Math.sin(z * 0.8)) * Math.cos(z * 1.3 - seed * 0.7 + 0.6 * Math.sin(y * 0.9)) * 0.6
    + Math.sin(x * 2.7 - y * 1.1 + seed * 2.3) * Math.cos(z * 2.4 + y * 1.6) * 0.28 + Math.sin(x * 5.3 + y * 4.1) * Math.sin(z * 5.9 - y * 3.3 + seed) * 0.12

// How a pinnacle stands: its middle line leans and wanders, and it narrows
// from a spread foot by way of a waist and a shoulder to a rounded crown.
function pinnacleShape(seed, height, radius) {
    const spine = up => [Math.sin(up * 2.3 + seed) * radius * 0.5 * up, Math.cos(up * 1.9 + seed * 1.7) * radius * 0.45 * up]
    const girth = up => radius * ((1 - up) ** 1.5 * 0.75 + 0.42 + 0.14 * Math.sin(up * 7.5 + seed)) * Math.sqrt(Math.max(0, 1 - up ** 5))
    // The skin, `turn` round it and `up` it.
    return (up, turn) => {
        const [sx, sz] = spine(up)
        const y = up * height
        const r = girth(up)
        const swell = 1 + 0.42 * swells(Math.cos(turn) * r * 0.8, y * 0.55, Math.sin(turn) * r * 0.8, seed)
        return V(sx + Math.cos(turn) * r * swell, y - 0.35 + 0.35 * swells(y * 0.4, turn, seed, 2) * up, sz + Math.sin(turn) * r * swell)
    }
}

// A sea fan: a flat net of branches, spread across the current.
function fanLimbs(seed, size) {
    const random = seeded(seed)
    const parts = []
    const grow = (from, angle, length, r, depth) => {
        const to = V(from.x + Math.sin(angle) * length, from.y + Math.cos(angle) * length, from.z + (random() - 0.5) * 0.05 * size)
        parts.push(limb(from, to, r, r * 0.7, 3))
        if (!depth) return
        for (const side of [-1, 1]) grow(to, angle + side * (0.28 + random() * 0.3), length * (0.72 + random() * 0.14), r * 0.72, depth - 1)
    }
    grow(V(0, -0.1, 0), (random() - 0.5) * 0.3, size * 0.32, size * 0.045, 3)
    return parts
}

// `seen`: how much grows on it (those behind the way in, or half hidden, get less).
function pinnacleParts(seed, height, radius, seen = 1) {
    const random = seeded(seed)
    const skin = pinnacleShape(seed, height, radius)
    const around = 20
    const rows = Math.round(height * 1.9)
    const shape = new THREE.PlaneGeometry(1, 1, around, rows)
    const position = shape.getAttribute('position')
    for (let row = 0; row <= rows; row += 1) for (let step = 0; step <= around; step += 1) {
        const p = skin(row / rows, -(step % around) / around * Math.PI * 2)
        position.setXYZ(row * (around + 1) + step, p.x, p.y, p.z)
    }
    // (The plane's rows run down; these run up, so its faces are turned.)
    const index = shape.index.array
    for (let k = 0; k < index.length; k += 3) [index[k + 1], index[k + 2]] = [index[k + 2], index[k + 1]]
    shape.computeVertexNormals()
    const parts = [[shape, overgrown(C('#8f958f'), seed, 1.3)]]
    const at = (up, turn, sink = 0) => {
        const p = skin(up, turn)
        const out = p.clone().sub(skin(up, turn + Math.PI)).setY(0).normalize()
        return [p.addScaledVector(out, -sink), out]
    }
    // Sea fans along its edges, standing out into the current and leaning up.
    const fans = Math.round((4 + height * 0.45) * seen)
    for (let k = 0; k < fans; k += 1) {
        const turn = k * 2.4 + random()
        const up = 0.3 + 0.68 * ((k + random() * 0.6) / fans)
        const [p, out] = at(up, turn, 0.12)
        const size = 0.8 + random() * 0.9
        const tilt = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), out.clone().multiplyScalar(0.85).add(V(0, 0.75 + up * 0.8, 0)).normalize())
        const matrix = new THREE.Matrix4().compose(p, tilt.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), random() * 3)), V(1, 1, 1))
        const colour = GROWTH[(k + seed) % 3].clone().multiplyScalar(1.35)
        for (const geometry of fanLimbs(seed * 31 + k, size)) parts.push([geometry.applyMatrix4(matrix), colour])
    }
    // Barrel and tube sponges in clumps, and soft corals swelling from every ledge.
    for (let k = 0; k < Math.round((7 + height) * seen); k += 1) {
        const [p, out] = at(0.12 + random() * 0.84, random() * Math.PI * 2, 0.05)
        const colour = GROWTH[(k * 2 + seed) % GROWTH.length]
        const s = 0.16 + random() * 0.3
        if (k % 3 === 0) {
            for (let tube = 0; tube < 3; tube += 1) {
                const h = s * (2.2 + random() * 2)
                parts.push([limb(p.clone().add(V((random() - 0.5) * s * 2, -0.05, (random() - 0.5) * s * 2)), p.clone().addScaledVector(out, h * 0.45).add(V((random() - 0.5) * s, h, (random() - 0.5) * s)), s * 0.32, s * 0.46, 7), q => colour.clone().multiplyScalar(0.9 + 0.8 * Math.min(1, Math.max(0, q.y - p.y) / h))])
            }
        } else parts.push([new THREE.IcosahedronGeometry(s, 1).scale(1.3, 0.75 + random() * 0.4, 1.3).translate(p.x, p.y, p.z), (q, n) => colour.clone().multiplyScalar((n.y > 0.1 ? 1.5 : 0.8) * (0.8 + 0.4 * patch(q, 7, k)))])
    }
    return parts
}

// A sea arch: one flank thicker than the other, its crown grown over.
function archParts() {
    const shape = new THREE.TorusGeometry(5, 1.5, 12, 34, Math.PI)
    const position = shape.getAttribute('position')
    const normal = shape.getAttribute('normal')
    for (let index = 0; index < position.count; index += 1) {
        const p = V(position.getX(index), position.getY(index), position.getZ(index))
        const turn = Math.atan2(p.y, p.x)
        const foot = Math.abs(Math.cos(turn)) ** 3
        const push = 0.35 * Math.sin(p.x * 1.3 + 2) * Math.sin(p.y * 1.7) + 0.24 * Math.sin(p.z * 2.6 + p.x * 2.1) + foot * (p.x < 0 ? 1.5 : 0.6)
        position.setXYZ(index, p.x + normal.getX(index) * push, (p.y + normal.getY(index) * push) * 1.18 - 0.6, p.z + normal.getZ(index) * push * 1.2)
    }
    shape.computeVertexNormals()
    const parts = [[shape, overgrown(C('#70706a'), 5, 1.3)]]
    const random = seeded(19)
    for (let index = 0; index < 16; index += 1) {
        const [turn, s] = [0.5 + random() * 2.1, 0.35 + random() * 0.7]
        const colour = GROWTH[index % GROWTH.length]
        parts.push([(index % 2 ? new THREE.IcosahedronGeometry(s, 1).scale(1.3, 0.7, 1.2) : new THREE.CylinderGeometry(s, s * 0.3, s * 0.35, 11))
            .translate(Math.cos(turn) * 6.5, Math.sin(turn) * 7.3 - 0.6, (random() - 0.5) * 2.4), (p, n) => colour.clone().multiplyScalar(n.y > 0.2 ? 1.5 : 0.85)])
    }
    return parts
}

// Where each stands: [x, z, turn]. All beyond 1.7 times the dome's reach, where nothing swims a round.
export const WRECK = { x: -19.3, z: -31.2, turn: 0.55, list: 0.24, sunk: -0.7 }
export const PINNACLES = [[14.5, -36, 9.5, 2.4, 3], [30, -14, 11.5, 2.9, 5], [-29.5, -9, 9, 2.6, 8], [-31, 5, 12, 3, 12], [-13, 15, 9, 2.3, 4], [6, 19, 7, 2.1, 7], [18, 17, 11.5, 2.8, 9], [31, -30, 13, 3.2, 14]]
export const ARCH = { x: 25, z: -30.5, turn: -0.75 }

// Seen again by the wreck's lights: a point in its own frame, in the room.
export function wreckMatrix() {
    return new THREE.Matrix4().makeTranslation(WRECK.x, WRECK.sunk, WRECK.z)
        .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(WRECK.list, WRECK.turn, 0.05, 'YXZ')))
}

// (In parts, for roomPrebuild.)
export function* wreckGeometry() {
    const parts = wreckParts()
    yield
    return (yield* bakeInParts(parts)).applyMatrix4(wreckMatrix())
}
export function* pinnacleGeometry(growth = 1) {
    const parts = []
    for (const [index, [x, z, height, radius, seed]] of PINNACLES.entries()) {
        const grown = pinnacleParts(seed, height, radius, (index < 3 ? 1 : 0.5) * growth)
        yield
        parts.push((yield* bakeInParts(grown)).translate(x, 0, z))
        yield
    }
    parts.push(bake(archParts()).rotateY(ARCH.turn).translate(ARCH.x, 0, ARCH.z))
    return mergeGeometries(parts, false)
}
