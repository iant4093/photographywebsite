import * as THREE from 'three'
import { assemble, C, cylinder, rounded, unitCylinder } from './auroraStarshipParts'

// Geometry for the Observation Deck's furniture (StarshipTheme.jsx): crew
// consoles, chairs, cargo crates, lockers, extinguisher cabinets, the
// holotable's pedestal and the photo's emitter base; and the visiting
// shuttle's flight path (StarshipLife), which the asteroid field keeps clear of.

// ------------------------------------------------------------------ consoles

// A crew console's side profile in station space (z into the room, y up),
// extruded along the wall: a toe-kick, the front, a sloped desk and the
// raised screen housing behind it, its face leaning back 0.22 rad.
export const CONSOLE = { back: -0.86, face: [[-0.52, 1.0], [-0.7, 1.8]], tilt: 0.22, width: 4.0 }

// A point on the screen housing's face, `out` metres proud of it.
export function onFace(t, out) {
    const [[z0, y0], [z1, y1]] = CONSOLE.face
    return [z0 + (z1 - z0) * t + Math.cos(CONSOLE.tilt) * out, y0 + (y1 - y0) * t + Math.sin(CONSOLE.tilt) * out]
}

export function consoleBody() {
    const profile = [[CONSOLE.back, 0], [0.38, 0], [0.38, 0.09], [0.46, 0.11], [0.5, 0.7], [0.58, 0.76], [0.58, 0.8], [0.0, 0.93], [-0.45, 0.95],
        ...CONSOLE.face, [-0.73, 1.85], [CONSOLE.back + 0.02, 1.85], [CONSOLE.back, 1.82]]
    const shape = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)))
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: CONSOLE.width, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.015, bevelSegments: 2, curveSegments: 1 })
    geometry.translate(0, 0, -CONSOLE.width / 2).rotateY(-Math.PI / 2)
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getX(index) * 0.25, uv.getY(index) * 0.25)
    return geometry
}

// Bezels round the two screens, knobs, toggles and a trackball on the desk,
// the holo emitter along the housing's top, and a cable loom to the deck.
export function consoleFittings() {
    const faceAngle = 0.22
    const dark = '#1a1e24'
    const steel = '#5c6570'
    const parts = []
    const [bz, by] = onFace(0.5, 0.004)
    for (const x of [-1.0, 1.0]) parts.push([rounded(1.92, 0.74, 0.035, 0.012, 2), { p: [x, by, bz], r: [-faceAngle, 0, 0], c: dark }])
    // A row of knobs and toggle switches along the back of the desk.
    for (let index = 0; index < 14; index += 1) {
        const x = -1.75 + index * 0.27
        const t = 0.82
        const z = 0.58 + (0.0 - 0.58) * t
        const y = 0.8 + (0.93 - 0.8) * t
        if (index % 3 === 1) parts.push([rounded(0.025, 0.05, 0.02, 0.006, 1), { p: [x, y + 0.03, z], r: [-0.5, 0, 0], c: steel }])
        else parts.push([cylinder(0.022, 0.026, 0.025, 14), { p: [x, y + 0.012, z], r: [0.22, 0, 0], c: index % 3 ? dark : '#7a828c' }])
    }
    // Trackball in its housing.
    parts.push([cylinder(0.06, 0.065, 0.02, 18), { p: [0, 0.84, 0.42], r: [0.22, 0, 0], c: dark }])
    parts.push([new THREE.SphereGeometry(0.038, 14, 10), { p: [0, 0.86, 0.42], c: '#2b4f6a' }])
    // The holo emitter bar along the housing's top.
    parts.push([rounded(2.4, 0.05, 0.12, 0.015, 2), { p: [0, 1.885, -0.8], c: '#2a3038' }])
    // Cable loom from the console's back down into a deck trunk.
    parts.push([rounded(0.5, 0.06, 0.24, 0.02, 1), { p: [1.4, 0.03, CONSOLE.back - 0.1], c: '#2a2f36' }])
    return assemble(parts)
}

// ------------------------------------------------------------------ chairs

// A swivel crew chair facing -z: five-star base on casters, gas column,
// seat pan, arms, and a padded seat, reclined back and headrest.
export function chairGeometries() {
    const frame = []
    const dark = '#1b1f25'
    const metal = '#6a737e'
    for (let leg = 0; leg < 5; leg += 1) {
        const a = leg / 5 * Math.PI * 2 + Math.PI / 10
        const [cx, cz] = [Math.cos(a), Math.sin(a)]
        frame.push([rounded(0.05, 0.035, 0.28, 0.012, 1), { p: [cx * 0.17, 0.085, cz * 0.17], r: [0, -a + Math.PI / 2, 0], c: dark }])
        frame.push([cylinder(0.026, 0.026, 0.022, 12).rotateZ(Math.PI / 2), { p: [cx * 0.31, 0.026, cz * 0.31], r: [0, -a + Math.PI / 2, 0], c: '#111317' }])
        frame.push([rounded(0.035, 0.05, 0.03, 0.008, 1), { p: [cx * 0.31, 0.06, cz * 0.31], c: dark }])
    }
    frame.push([cylinder(0.05, 0.055, 0.07, 14), { p: [0, 0.1, 0], c: dark }])
    frame.push([cylinder(0.042, 0.042, 0.2, 14), { p: [0, 0.23, 0], c: '#2a2f36' }])
    frame.push([cylinder(0.026, 0.026, 0.2, 12), { p: [0, 0.39, 0], c: metal }])
    frame.push([rounded(0.42, 0.045, 0.4, 0.015, 1), { p: [0, 0.47, 0.01], c: dark }])
    // Spine from the seat to the back, and the arms.
    frame.push([rounded(0.08, 0.36, 0.04, 0.015, 1), { p: [0, 0.6, 0.27], r: [0.16, 0, 0], c: dark }])
    for (const side of [-1, 1]) {
        frame.push([rounded(0.04, 0.2, 0.05, 0.012, 1), { p: [side * 0.27, 0.58, 0.04], c: metal }])
        frame.push([rounded(0.075, 0.035, 0.3, 0.015, 2), { p: [side * 0.27, 0.69, 0.0], c: dark }])
    }
    const cushion = [
        [rounded(0.52, 0.09, 0.5, 0.04, 3), { p: [0, 0.535, 0.0], c: '#ffffff' }],
        [rounded(0.48, 0.6, 0.085, 0.04, 3), { p: [0, 0.97, 0.3], r: [0.16, 0, 0], c: '#ffffff' }],
        [rounded(0.3, 0.15, 0.08, 0.035, 3), { p: [0, 1.36, 0.36], r: [0.16, 0, 0], c: '#ffffff' }],
        // Contrast piping down the backrest.
        [rounded(0.05, 0.56, 0.012, 0.004, 1), { p: [0, 0.97, 0.252], r: [0.16, 0, 0], c: '#9ab0c8' }],
    ]
    return { frame: assemble(frame), cushion: assemble(cushion) }
}

// ------------------------------------------------------------------ cargo

// A unit cargo crate: a panelled body with edge rails, corner caps, side
// handles and two latches. Instance colours tint it.
export function crateGeometry() {
    const rail = '#6a6e74'
    const parts = [[rounded(0.94, 0.94, 0.94, 0.02, 1), { c: '#ffffff' }]]
    for (const a of [-0.47, 0.47]) for (const b of [-0.47, 0.47]) {
        parts.push([rounded(0.94, 0.06, 0.06, 0.012, 1), { p: [0, a, b], c: rail }])
        parts.push([rounded(0.06, 0.94, 0.06, 0.012, 1), { p: [a, 0, b], c: rail }])
        parts.push([rounded(0.06, 0.06, 0.94, 0.012, 1), { p: [a, b, 0], c: rail }])
    }
    for (const x of [-0.47, 0.47]) for (const y of [-0.47, 0.47]) for (const z of [-0.47, 0.47]) {
        parts.push([rounded(0.11, 0.11, 0.11, 0.025, 1), { p: [x, y, z], c: '#3a3d42' }])
    }
    for (const side of [-1, 1]) {
        parts.push([rounded(0.26, 0.035, 0.035, 0.012, 1), { p: [side * 0.5, 0.28, 0], r: [0, Math.PI / 2, 0], c: '#2a2c30' }])
        for (const dz of [-0.12, 0.12]) parts.push([rounded(0.04, 0.035, 0.04, 0.01, 1), { p: [side * 0.485, 0.28, dz], c: '#2a2c30' }])
    }
    for (const dx of [-0.25, 0.25]) parts.push([rounded(0.07, 0.1, 0.03, 0.01, 1), { p: [dx, 0.4, 0.48], c: '#c8a23a' }])
    return assemble(parts)
}

// Labels on the crate's front and both sides.
export function crateLabels() {
    // The label's art fills the top 323 of its texture's 512 rows.
    const plane = () => {
        const geometry = new THREE.PlaneGeometry(0.46, 0.29)
        const uv = geometry.getAttribute('uv')
        for (let index = 0; index < uv.count; index += 1) uv.setY(index, 1 - (1 - uv.getY(index)) * 323 / 512)
        return geometry
    }
    return assemble([
        [plane(), { p: [0, -0.05, 0.4725], c: '#ffffff' }],
        [plane().rotateY(Math.PI / 2), { p: [0.4725, -0.05, 0], c: '#ffffff' }],
        [plane().rotateY(-Math.PI / 2), { p: [-0.4725, -0.05, 0], c: '#ffffff' }],
    ])
}

// ------------------------------------------------------------------ the exit wall

// A crew locker, door toward -z: body, a door standing proud with louvres,
// handle, nameplate and hinges.
export function lockerGeometry() {
    const body = '#8f98a4'
    const parts = [[rounded(0.58, 2.2, 0.5, 0.02, 1), { c: body }],
        [rounded(0.5, 1.98, 0.025, 0.012, 1), { p: [0, 0.02, -0.255], c: '#a2abb6' }]]
    for (const y of [0.78, 0.84, 0.9, -0.82, -0.88]) parts.push([rounded(0.34, 0.018, 0.018, 0.004, 1), { p: [0, y, -0.27], r: [0.6, 0, 0], c: '#2a2f36' }])
    parts.push([rounded(0.03, 0.18, 0.035, 0.01, 1), { p: [0.19, 0.0, -0.285], c: '#2a2f36' }])
    parts.push([rounded(0.2, 0.06, 0.006, 0.002, 1), { p: [0, 0.55, -0.27], c: '#e6ebf0' }])
    for (const y of [-0.7, 0, 0.7]) parts.push([cylinder(0.012, 0.012, 0.09, 8), { p: [-0.25, y, -0.265], c: '#555d68' }])
    parts.push([rounded(0.6, 0.05, 0.52, 0.015, 1), { p: [0, 1.105, 0], c: '#5d6570' }])
    return assemble(parts)
}

// A wall cabinet for an extinguisher (door toward -x local, glazed), on
// standoff brackets; the extinguisher inside is part of it.
export function extinguisherCabinet() {
    const frame = assemble([
        // An open-fronted box (back, top, bottom and sides) with a door frame round the glass.
        [rounded(0.03, 0.6, 0.4, 0.01, 1), { p: [0.135, 0, 0], c: '#a8241c' }],
        ...[-0.285, 0.285].map(y => [rounded(0.3, 0.03, 0.4, 0.01, 1), { p: [0, y, 0], c: '#a8241c' }]),
        ...[-0.185, 0.185].map(z => [rounded(0.3, 0.6, 0.03, 0.01, 1), { p: [0, 0, z], c: '#a8241c' }]),
        ...[-0.27, 0.27].map(y => [rounded(0.025, 0.05, 0.4, 0.008, 1), { p: [-0.145, y, 0], c: '#7a1810' }]),
        ...[-0.18, 0.18].map(z => [rounded(0.025, 0.6, 0.04, 0.008, 1), { p: [-0.145, 0, z], c: '#7a1810' }]),
        [rounded(0.31, 0.04, 0.41, 0.01, 1), { p: [0, 0.32, 0], c: '#7a1810' }],
        [rounded(0.02, 0.06, 0.03, 0.006, 1), { p: [-0.16, 0, 0.15], c: '#d8dde2' }],
        ...[-0.15, 0.15].flatMap(z => [0.15, -0.15].map(y => [rounded(0.4, 0.05, 0.05, 0.01, 1), { p: [0.34, y, z], c: '#30343a' }])),
    ])
    const bottle = assemble([
        [new THREE.LatheGeometry([[0, 0], [0.075, 0], [0.08, 0.02], [0.08, 0.36], [0.06, 0.41], [0.025, 0.43], [0.02, 0.47], [0, 0.47]]
            .map(([r, y]) => new THREE.Vector2(r, y)), 16), { p: [-0.02, -0.26, 0], c: (p) => (p.y > 0.14 ? C('#1c1c1e') : C('#c42a1c')) }],
        [unitCylinder(0.012, 6), { from: [-0.02, 0.2, 0.02], to: [-0.1, -0.1, 0.07], c: '#151517' }],
    ])
    return { frame, bottle, glass: new THREE.PlaneGeometry(0.34, 0.5).rotateY(-Math.PI / 2).translate(-0.14, 0, 0) }
}

// ------------------------------------------------------------------ holotable and emitter base

// The holotable's hexagonal pedestal: plinth, lit kick recess, a tapering
// body and a lipped top, faceted (vertices along ±z, as the obstacles are).
export function holotablePedestal() {
    const profile = [[0, 0], [1.86, 0], [1.86, 0.1], [1.62, 0.12], [1.62, 0.2], [1.74, 0.24], [1.6, 0.72], [1.66, 0.76], [1.62, 0.81], [1.4, 0.81]]
    const geometry = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 6).toNonIndexed()
    geometry.computeVertexNormals()
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getX(index) * 2.6, uv.getY(index) * 0.8)
    return geometry
}

// The photo's emitter base: a console-like plinth the width of the screen.
export function emitterBase(width) {
    const profile = [[-0.15, 0], [0.62, 0], [0.62, 0.08], [0.69, 0.1], [0.75, 0.98], [0.72, 1.1], [-0.15, 1.1]]
    const shape = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)))
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.015, bevelSegments: 2, curveSegments: 1 })
    geometry.translate(0, 0, -width / 2).rotateY(-Math.PI / 2)
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getX(index) * 0.25, uv.getY(index) * 0.25)
    return geometry
}

// An emitter pylon `height` tall: foot, shaft, a vented collar and a cap.
export function pylonGeometry(height) {
    return assemble([
        [rounded(0.48, 0.1, 0.48, 0.025, 1), { p: [0, 0.05, 0], c: '#20252c' }],
        [rounded(0.36, height - 0.2, 0.36, 0.04, 2), { p: [0, height / 2, 0], c: '#3a424e' }],
        ...[0.3, 0.38, 0.46].map(t => [rounded(0.38, 0.025, 0.38, 0.01, 1), { p: [0, height * t, 0], c: '#20252c' }]),
        [rounded(0.42, 0.1, 0.42, 0.03, 2), { p: [0, height - 0.05, 0], c: '#20252c' }],
    ])
}

// ------------------------------------------------------------------ the shuttle's flight

export const SHUTTLE = { arrive: 13, leave: 29 }
export const SHUTTLE_FROM = new THREE.Vector3(26, 7, 48)
// Beside the side windows, above the crew stations' floating displays.
export const SHUTTLE_HOLD = new THREE.Vector3(17, 5.2, -7.2)
export const SHUTTLE_AWAY = new THREE.Vector3(48, 16, -175)

// Where the shuttle is `t` seconds into a visit of `seconds`, on `side` (±1).
export function shuttlePosition(t, seconds, side, target) {
    const from = SHUTTLE_FROM
    const hold = SHUTTLE_HOLD
    const away = SHUTTLE_AWAY
    if (t < SHUTTLE.arrive) {
        const u = 1 - (1 - t / SHUTTLE.arrive) ** 3
        return target.set(side * (from.x + (hold.x - from.x) * u), from.y + (hold.y - from.y) * u, from.z + (hold.z - from.z) * u)
    }
    if (t < SHUTTLE.leave) {
        const h = t - SHUTTLE.arrive
        return target.set(side * (hold.x + Math.sin(h * 0.37) * 0.15), hold.y + Math.sin(h * 0.6) * 0.12, hold.z)
    }
    const u = Math.min(1, (t - SHUTTLE.leave) / (seconds - SHUTTLE.leave))
    const eased = u * u * u
    return target.set(side * (hold.x + (away.x - hold.x) * eased + Math.sin(u * Math.PI) * 4), hold.y + (away.y - hold.y) * eased, hold.z + (away.z - hold.z) * eased)
}

// Samples of the shuttle's path as [z, distance from the ship's axis]: the
// asteroid field turns about that axis, so a rock clears the shuttle if its
// own distance differs by more than both their sizes wherever their z meet.
export function shuttleClearance(seconds = 42) {
    const point = new THREE.Vector3()
    const samples = []
    for (let step = 0; step <= 240; step += 1) {
        shuttlePosition(step / 240 * seconds, seconds, 1, point)
        samples.push([point.z, Math.hypot(point.x, point.y)])
    }
    return samples
}
