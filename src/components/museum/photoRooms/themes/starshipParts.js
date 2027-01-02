import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { assemble, assembleInParts, C, cylinder, rounded, rounded as roundedBox, unitCylinder } from './auroraStarshipParts'
import { bothSides } from './roomPaint'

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
export function* consoleFittings() {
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
    // The front, from the deck up: a kick rail worn by boots; two access doors,
    // each in its frame with a pull, a lock and louvres; between them a riser of
    // three conduits into a gland; and a knee pad under the desk's edge.
    parts.push([unitCylinder(0.028, 10), { from: [-1.9, 0.2, 0.53], to: [1.9, 0.2, 0.53], c: '#aab4bf' }])
    for (const x of [-1.8, -0.6, 0.6, 1.8]) parts.push([rounded(0.05, 0.07, 0.1, 0.01, 1), { p: [x, 0.2, 0.49], c: dark }])
    for (const x of [-1.15, 1.15]) {
        const lean = -0.068
        const front = y => 0.474 + (y - 0.11) * 0.068
        parts.push([rounded(1.24, 0.4, 0.02, 0.01, 1), { p: [x, 0.47, front(0.47)], r: [lean, 0, 0], c: dark }])
        parts.push([rounded(1.16, 0.33, 0.03, 0.014, 2), { p: [x, 0.47, front(0.47) + 0.008], r: [lean, 0, 0], c: '#8792a0' }])
        parts.push([rounded(0.28, 0.022, 0.03, 0.01, 2), { p: [x, 0.585, front(0.585) + 0.04], c: '#c9d1da' }])
        for (const dx of [-0.13, 0.13]) parts.push([rounded(0.018, 0.018, 0.04, 0.005, 1), { p: [x + dx, 0.585, front(0.585) + 0.022], c: steel }])
        parts.push([cylinder(0.02, 0.02, 0.016, 12).rotateX(Math.PI / 2), { p: [x + 0.46, 0.585, front(0.585) + 0.026], c: '#d9a23a' }])
        for (let slat = 0; slat < 4; slat += 1) parts.push([rounded(0.62, 0.016, 0.024, 0.005, 1), { p: [x - 0.18, 0.375 + slat * 0.04, front(0.4) + 0.026], r: [0.5, 0, 0], c: '#20252c' }])
        for (const [dx, dy] of [[-0.54, 0.13], [0.54, 0.13], [-0.54, -0.13], [0.54, -0.13]]) parts.push([cylinder(0.011, 0.011, 0.01, 6).rotateX(Math.PI / 2), { p: [x + dx, 0.47 + dy, front(0.47 + dy) + 0.025], c: '#d3dae1' }])
        parts.push([rounded(0.18, 0.05, 0.006, 0.002, 1), { p: [x + 0.36, 0.4, front(0.4) + 0.026], r: [lean, 0, 0], c: '#c46a24' }])
    }
    for (const [dx, c] of [[-0.09, '#a8602c'], [0, '#59636f'], [0.09, '#2f6f96']]) parts.push([unitCylinder(0.024, 8), { from: [dx, 0.1, 0.505], to: [dx, 0.6, 0.54], c }])
    parts.push([rounded(0.32, 0.09, 0.07, 0.015, 2), { p: [0, 0.62, 0.525], c: dark }], [rounded(0.3, 0.05, 0.05, 0.012, 1), { p: [0, 0.35, 0.52], c: dark }])
    parts.push([rounded(3.9, 0.05, 0.05, 0.024, 3), { p: [0, 0.735, 0.565], c: '#20262e' }])
    // The holo emitter bar along the housing's top.
    parts.push([rounded(2.4, 0.05, 0.12, 0.015, 2), { p: [0, 1.885, -0.8], c: '#2a3038' }])
    // Cable loom from the console's back down into a deck trunk.
    parts.push([rounded(0.5, 0.06, 0.24, 0.02, 1), { p: [1.4, 0.03, CONSOLE.back - 0.1], c: '#2a2f36' }])
    return yield* assembleInParts(parts)
}

// ------------------------------------------------------------------ chairs

// Bend a part so its sides come forward (toward -z) by `k` x².
const cup = (geometry, k) => {
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) position.setZ(index, position.getZ(index) - k * position.getX(index) ** 2)
    geometry.computeVertexNormals()
    return geometry
}

// A swivel crew chair facing -z: five-star base on casters with a polished
// hub, gas column, a moulded shell holding a contoured seat and a cupped
// back, a winged headrest on twin posts, and padded arms, the right one
// carrying a small control pad.
// `far`: one bevel step fewer on every rounded part, for chairs seen from
// more than a few metres away (the same shape to within a pixel).
export function* chairGeometries(far = false) {
    const rounded = (w, h, d, r, segments) => roundedBox(w, h, d, r, far ? Math.max(1, segments - 1) : segments)
    const frame = []
    const dark = '#1b1f25'
    const shell = '#5b6675'
    const metal = '#8a939e'
    for (let leg = 0; leg < 5; leg += 1) {
        const a = leg / 5 * Math.PI * 2 + Math.PI / 10
        const [cx, cz] = [Math.cos(a), Math.sin(a)]
        frame.push([rounded(0.3, 0.04, 0.055, 0.015, 2), { p: [cx * 0.17, 0.085, cz * 0.17], r: [0, -a, -0.12], c: dark }])
        frame.push([cylinder(0.026, 0.026, 0.022, 12).rotateZ(Math.PI / 2), { p: [cx * 0.31, 0.026, cz * 0.31], r: [0, -a + Math.PI / 2, 0], c: '#111317' }])
        frame.push([rounded(0.035, 0.05, 0.03, 0.008, 1), { p: [cx * 0.31, 0.06, cz * 0.31], c: dark }])
    }
    frame.push([cylinder(0.05, 0.06, 0.07, 16), { p: [0, 0.1, 0], c: metal }])
    frame.push([cylinder(0.042, 0.042, 0.2, 14), { p: [0, 0.23, 0], c: '#2a2f36' }])
    frame.push([cylinder(0.026, 0.026, 0.14, 12), { p: [0, 0.36, 0], c: metal }])
    // The mechanism plate, its tilt knob and height lever.
    frame.push([rounded(0.26, 0.05, 0.24, 0.015, 1), { p: [0, 0.445, 0.02], c: dark }])
    frame.push([cylinder(0.03, 0.03, 0.03, 12).rotateZ(Math.PI / 2), { p: [0.15, 0.43, 0.02], c: '#3a414a' }])
    frame.push([rounded(0.12, 0.014, 0.025, 0.006, 1), { p: [-0.18, 0.44, -0.04], r: [0, 0.3, 0.1], c: '#3a414a' }])
    // The moulded shell: a seat pan, and a back that wraps the cushion.
    frame.push([cup(rounded(0.52, 0.04, 0.5, 0.02, 2), 0.25), { p: [0, 0.48, 0.0], c: shell }])
    frame.push([cup(rounded(0.5, 0.64, 0.05, 0.03, 3), 0.8), { p: [0, 0.98, 0.36], r: [0.16, 0, 0], c: shell }])
    // On the back: a recessed panel with vent slots, a crew stripe, a grab handle.
    frame.push([cup(rounded(0.34, 0.36, 0.02, 0.015, 2), 0.8), { p: [0, 0.94, 0.388], r: [0.16, 0, 0], c: '#2a3039' }])
    for (let k = 0; k < 5; k += 1) frame.push([rounded(0.22, 0.012, 0.012, 0.004, 1), { p: [0, 0.83 + k * 0.045, 0.386 + k * 0.0073], r: [0.16, 0, 0], c: '#14171b' }])
    frame.push([cup(rounded(0.46, 0.03, 0.012, 0.006, 1), 0.8), { p: [0, 1.17, 0.425], r: [0.16, 0, 0], c: '#c46a24' }])
    frame.push([new THREE.TorusGeometry(0.07, 0.012, 6, 14, Math.PI), { p: [0, 1.27, 0.435], r: [0.16, 0, 0], c: dark }])
    frame.push([rounded(0.1, 0.16, 0.06, 0.02, 1), { p: [0, 0.6, 0.3], r: [0.16, 0, 0], c: dark }])
    // Headrest posts.
    for (const x of [-0.09, 0.09]) frame.push([unitCylinder(0.011, 8), { from: [x, 1.28, 0.38], to: [x, 1.38, 0.4], c: metal }])
    for (const side of [-1, 1]) {
        frame.push([rounded(0.04, 0.22, 0.05, 0.012, 1), { p: [side * 0.27, 0.6, 0.06], r: [0.1, 0, 0], c: metal }])
        frame.push([rounded(0.085, 0.035, 0.32, 0.015, 2), { p: [side * 0.27, 0.71, 0.0], c: dark }])
    }
    // The control pad on the right arm: a dark plate and lit keys.
    frame.push([rounded(0.075, 0.012, 0.11, 0.004, 1), { p: [0.27, 0.733, -0.09], c: '#0e1116' }])
    for (const [dx, dz, c] of [[-0.018, -0.12, '#57dcff'], [0.018, -0.12, '#57dcff'], [-0.018, -0.075, '#ffb347'], [0.018, -0.075, '#5dff9a']]) {
        frame.push([rounded(0.022, 0.008, 0.022, 0.003, 1), { p: [0.27 + dx, 0.741, dz], c }])
    }
    frame.push([new THREE.SphereGeometry(0.016, 10, 8), { p: [0.27, 0.74, -0.035], c: '#3a414a' }])
    const pad = '#ffffff'
    const side = '#7f8ea2'
    const cushion = [
        [cup(rounded(0.48, 0.08, 0.46, 0.035, 3), 0.25), { p: [0, 0.535, -0.005], c: pad }],
        [cup(rounded(0.44, 0.58, 0.08, 0.035, 3), 0.5), { p: [0, 0.98, 0.31], r: [0.16, 0, 0], c: pad }],
        [cup(rounded(0.32, 0.15, 0.08, 0.035, 3), 0.9), { p: [0, 1.44, 0.38], r: [0.16, 0, 0], c: pad }],
        // A lumbar roll and the seat's front roll.
        [cup(rounded(0.36, 0.1, 0.05, 0.025, 3), 0.5), { p: [0, 0.74, 0.25], r: [0.16, 0, 0], c: side }],
        [cylinder(0.035, 0.035, 0.44, 12).rotateZ(Math.PI / 2), { p: [0, 0.56, -0.215], c: side }],
        // Side bolsters on the seat and back, and the stitched seams.
        ...[-1, 1].flatMap(sign => [
            [rounded(0.085, 0.07, 0.44, 0.03, 3), { p: [sign * 0.205, 0.58, 0.0], r: [0, 0, sign * -0.15], c: side }],
            [rounded(0.08, 0.54, 0.1, 0.035, 3), { p: [sign * 0.205, 0.98, 0.27], r: [0.16, sign * 0.35, sign * 0.04], c: side }],
            [rounded(0.07, 0.13, 0.08, 0.03, 3), { p: [sign * 0.15, 1.44, 0.35], r: [0.16, sign * 0.5, 0], c: side }],
        ]),
        [rounded(0.3, 0.01, 0.012, 0.004, 1), { p: [0, 1.08, 0.255], r: [0.16, 0, 0], c: '#5a6676' }],
        [rounded(0.3, 0.01, 0.012, 0.004, 1), { p: [0, 0.9, 0.225], r: [0.16, 0, 0], c: '#5a6676' }],
        [rounded(0.012, 0.012, 0.38, 0.004, 1), { p: [0, 0.578, -0.01], c: '#5a6676' }],
        [rounded(0.09, 0.03, 0.26, 0.012, 2), { p: [-0.27, 0.74, 0.03], c: side }],
        [rounded(0.09, 0.03, 0.15, 0.012, 2), { p: [0.27, 0.74, 0.085], c: side }],
    ]
    return { frame: yield* assembleInParts(frame), cushion: yield* assembleInParts(cushion) }
}

// ------------------------------------------------------------------ cargo

// A unit cargo crate: a panelled body with edge rails, corner caps, side
// handles and two latches. Instance colours tint it.
export function* crateGeometry() {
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
    return yield* assembleInParts(parts)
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

// A crew locker, door toward -z: body on a dark kick plinth under a lipped
// top, a door standing proud with a pressed panel, louvres top and bottom,
// a recessed latch, a nameplate holder, hinges and a padlock hasp. White in
// the vertex colours lets the painted-steel texture and instance tint show.
export function* lockerGeometry() {
    const [paint, door, dark, steel] = ['#d8dee6', '#e8edf3', '#2a2f36', '#9aa3ad']
    const parts = [[rounded(0.58, 2.04, 0.5, 0.02, 1), { p: [0, 0.04, 0], c: paint }],
        [rounded(0.56, 0.08, 0.46, 0.01, 1), { p: [0, -1.06, 0.01], c: dark }],
        [rounded(0.6, 0.05, 0.52, 0.015, 1), { p: [0, 1.085, 0], c: '#9ca4ae' }],
        [rounded(0.5, 1.92, 0.025, 0.012, 2), { p: [0, 0.06, -0.255], c: door }],
        [rounded(0.36, 0.86, 0.012, 0.012, 2), { p: [0, -0.3, -0.27], c: door }]]
    for (let k = 0; k < 6; k += 1) parts.push([rounded(0.3, 0.016, 0.02, 0.005, 1), { p: [0, 0.74 + k * 0.045, -0.27], r: [0.6, 0, 0], c: dark }])
    for (let k = 0; k < 3; k += 1) parts.push([rounded(0.3, 0.016, 0.02, 0.005, 1), { p: [0, -0.78 - k * 0.045, -0.27], r: [0.6, 0, 0], c: dark }])
    // The latch: a dark recessed cup and a steel lever, a hasp beside it.
    parts.push([rounded(0.06, 0.2, 0.012, 0.01, 1), { p: [0.19, 0.06, -0.27], c: dark }])
    parts.push([rounded(0.026, 0.15, 0.025, 0.008, 1), { p: [0.19, 0.06, -0.285], c: steel }])
    parts.push([rounded(0.04, 0.03, 0.02, 0.006, 1), { p: [0.19, -0.07, -0.28], c: steel }])
    // Nameplate holder (its label is drawn separately) and three hinges.
    parts.push([rounded(0.24, 0.08, 0.008, 0.003, 1), { p: [0, 0.55, -0.272], c: steel }])
    for (const y of [-0.7, 0.06, 0.82]) parts.push([cylinder(0.012, 0.012, 0.1, 8), { p: [-0.255, y, -0.27], c: steel }])
    return yield* assembleInParts(parts)
}

// A bench before the lockers, a unit long, its seat 0.45 up: two steel
// trestles and a padded top (the flight helmet on it is helmetGeometry).
export function* benchGeometry(length = 1.6) {
    const steel = '#5a636e'
    const parts = [[rounded(length, 0.07, 0.36, 0.03, 2), { p: [0, 0.415, 0], c: '#30363f' }],
        [rounded(length - 0.04, 0.02, 0.32, 0.008, 1), { p: [0, 0.372, 0], c: steel }]]
    for (const x of [-1, 1].map(side => side * (length / 2 - 0.18))) {
        for (const z of [-0.13, 0.13]) parts.push([rounded(0.04, 0.37, 0.04, 0.01, 1), { p: [x, 0.185, z], c: steel }])
        parts.push([rounded(0.05, 0.04, 0.34, 0.012, 1), { p: [x, 0.02, 0], c: '#2a2f36' }])
        parts.push([rounded(0.03, 0.03, 0.26, 0.008, 1), { p: [x, 0.16, 0], c: steel }])
    }
    return yield* assembleInParts(parts)
}

// A flight helmet sitting on its neck ring, facing -z: the shell (painted by
// a texture on its sphere UVs, see StarshipTheme), ear cups, visor pivots, a dark sun-visor
// housing, and a comm lead. `visor` is the gold visor, drawn apart.
export function helmetGeometry() {
    const shell = new THREE.SphereGeometry(0.15, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.72).scale(1, 1, 1.08)
    const opening = new THREE.SphereGeometry(0.158, 28, 12, -Math.PI / 2 - 0.95, 1.9, Math.PI * 0.27, Math.PI * 0.33).scale(1, 1, 1.08)
    const housing = new THREE.SphereGeometry(0.159, 28, 3, -Math.PI / 2 - 0.98, 1.96, Math.PI * 0.23, Math.PI * 0.05).scale(1, 1, 1.08)
    const body = assemble([
        [housing, { c: '#2a2e35' }],
        [new THREE.TorusGeometry(0.12, 0.022, 10, 28).rotateX(Math.PI / 2), { p: [0, -0.125, 0], c: '#30343a' }],
        ...[-1, 1].map(side => [cylinder(0.024, 0.024, 0.012, 16).rotateZ(Math.PI / 2), { p: [side * 0.152, 0.01, 0.0], c: '#5a6270' }]),
        ...[-1, 1].map(side => [cylinder(0.04, 0.042, 0.02, 18).rotateZ(Math.PI / 2), { p: [side * 0.145, -0.04, 0.02], c: '#d8dade' }]),
        [unitCylinder(0.006, 5), { from: [0.13, -0.08, 0.05], to: [0.22, -0.15, 0.1], c: '#15161a' }],
    ])
    return { shell, body, visor: opening }
}

// A hydroponic planter by the door: a turned steel pot with a lipped rim,
// soil dressed with pebbles, and three plants: a clump of sword leaves,
// broad paddle leaves on arching stalks, and a trailing vine spilling over
// the rim; a grow lamp on a gooseneck hangs over it (`lamp` is its face).
export function* planterGeometry(seed = 3) {
    let s = seed
    const random = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    const profile = [[0, 0.03], [0.2, 0.03], [0.23, 0.05], [0.27, 0.45], [0.29, 0.47], [0.3, 0.5], [0.285, 0.52], [0.265, 0.5], [0.262, 0.48], [0, 0.48]]
    const turned = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 32)
    const pot = [
        [turned, { c: p => (p.y > 0.475 && Math.hypot(p.x, p.z) < 0.258 ? C('#2b2118') : p.y > 0.44 || p.y < 0.07 ? C('#363d46') : C('#5d6671')) }],
        [cylinder(0.2, 0.2, 0.03, 24), { p: [0, 0.015, 0], c: '#1d2127' }],
        [rounded(0.2, 0.06, 0.01, 0.004, 1), { p: [0, 0.3, -0.255], r: [0.1, 0, 0], c: '#c9d2dc' }],
        // The lamp's gooseneck, clamped to the rim, and its head.
        [rounded(0.06, 0.08, 0.05, 0.01, 1), { p: [0.16, 0.5, 0.22], c: '#22262c' }],
        [new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.16, 0.5, 0.22], [0.17, 1.1, 0.24], [0.14, 1.5, 0.2], [0.06, 1.62, 0.08], [0, 1.62, 0]].map(p => new THREE.Vector3(...p))), 24, 0.012, 6), { c: '#2a2f36' }],
        [rounded(0.4, 0.035, 0.14, 0.012, 2), { p: [0, 1.62, 0], c: '#1d2127' }],
    ]
    for (let k = 0; k < 14; k += 1) {
        const [a, r] = [random() * Math.PI * 2, 0.06 + random() * 0.18]
        pot.push([new THREE.SphereGeometry(0.014 + random() * 0.012, 7, 5), { p: [Math.cos(a) * r, 0.483, Math.sin(a) * r], s: [1, 0.55, 1], c: ['#8a8c8e', '#6e6a64', '#a5a29c'][k % 3] }])
    }
    const leaves = []
    // Sword leaves, tapering, cupped and bending over as they rise.
    for (let index = 0; index < 16; index += 1) {
        const yaw = random() * Math.PI * 2
        const lean = 0.1 + random() * 0.45
        const height = 0.6 + random() * 0.55
        const blade = new THREE.PlaneGeometry(0.08, height, 2, 8).translate(0, height / 2, 0)
        const position = blade.getAttribute('position')
        for (let k = 0; k < position.count; k += 1) {
            const t = Math.max(0, position.getY(k) / height)
            position.setX(k, position.getX(k) * (1 - t ** 1.6) * (0.8 + random() * 0.05))
            position.setZ(k, -Math.abs(position.getX(k)) * 0.5 + (lean * t + 0.35 * t * t * lean) * height * 0.6)
            position.setY(k, position.getY(k) * (1 - 0.18 * t * lean))
        }
        blade.computeVertexNormals()
        // Darker at the foot, with a paler stripe down the middle (gold on some).
        const [dark, light, stripe] = [C('#1f4a26'), C('#3f7a34'), C(random() < 0.3 ? '#b8c45a' : '#6f9c4a')]
        const colours = []
        for (let k = 0; k < position.count; k += 1) {
            const middle = k % 3 === 1 ? 0.55 : 0
            const colour = dark.clone().lerp(light, Math.min(1, position.getY(k) / 0.7)).lerp(stripe, middle * Math.min(1, position.getY(k) / 0.25))
            colours.push(colour.r, colour.g, colour.b)
        }
        blade.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
        leaves.push([blade, { p: [(random() - 0.5) * 0.12, 0.48, (random() - 0.5) * 0.12 + 0.04], r: [0, yaw, 0], c: 'own' }])
    }
    // A leaf `length` long along +y from its stalk, folded along the midrib
    // and curling down at the tip.
    const leaf = (length, width, curl) => {
        const geometry = new THREE.PlaneGeometry(1, 1, 8, 12).translate(0, 0.5, 0)
        const position = geometry.getAttribute('position')
        // Coloured in the leaf's own terms: a pale midrib, paired side veins
        // running out to a darker edge, and a little yellowing at the tip.
        const colours = []
        const [blade, edge, vein] = [C(random() < 0.35 ? '#2f6a33' : '#245c2c'), C('#173f1e'), C('#7fb055')]
        for (let k = 0; k < position.count; k += 1) {
            const [u, t] = [position.getX(k) * 2, position.getY(k)]
            const w = Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.8 * width / 2
            position.setXYZ(k, u * w, t * length * Math.cos(curl * t * t), Math.abs(u) * w * 0.35 - Math.sin(curl * t * t) * length * t * 0.5)
            const side = Math.max(0, Math.sin((t * 6 - Math.abs(u) * 1.2) * Math.PI)) ** 6 * (1 - Math.abs(u)) * 0.45
            const colour = blade.clone().lerp(edge, Math.abs(u) ** 2 * 0.7).lerp(vein, Math.max(Math.abs(u) < 0.2 ? 0.7 * (1 - t * 0.5) : 0, side))
                .lerp(C('#8a9a3a'), Math.max(0, t - 0.75) * 0.6)
            colours.push(colour.r, colour.g, colour.b)
        }
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
        geometry.computeVertexNormals()
        return geometry
    }
    for (let index = 0; index < 9; index += 1) {
        const yaw = index / 9 * Math.PI * 2 + random() * 0.5
        const reach = 0.16 + random() * 0.12
        const rise = 0.35 + random() * 0.35
        const [dx, dz] = [Math.sin(yaw), Math.cos(yaw)]
        const end = [dx * reach, 0.48 + rise, dz * reach]
        leaves.push([new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[dx * 0.03, 0.48, dz * 0.03], [dx * reach * 0.4, 0.48 + rise * 0.75, dz * reach * 0.4], end].map(p => new THREE.Vector3(...p))), 8, 0.005, 4),
            { c: '#4f7a3a' }])
        const geometry = leaf(0.26 + random() * 0.08, 0.13 + random() * 0.04, 1.1)
        geometry.rotateX(0.9 + random() * 0.4).rotateY(yaw)
        leaves.push([geometry, { p: end, c: 'own' }])
    }
    // A trailing vine: heart-shaped leaves along stems spilling down the side.
    for (let strand = 0; strand < 4; strand += 1) {
        const a = Math.PI * (0.65 + strand * 0.22)
        const [cx, cz] = [Math.sin(a), Math.cos(a)]
        const drop = 0.25 + random() * 0.18
        const curve = new THREE.CatmullRomCurve3([[cx * 0.2, 0.49, cz * 0.2], [cx * 0.31, 0.53, cz * 0.31], [cx * 0.33, 0.45, cz * 0.33], [cx * 0.32, 0.5 - drop, cz * 0.32]].map(p => new THREE.Vector3(...p)))
        leaves.push([new THREE.TubeGeometry(curve, 16, 0.003, 4), { c: '#4a6a32' }])
        for (let k = 1; k < 13; k += 1) {
            const point = curve.getPointAt(k / 13)
            const size = 0.022 + random() * 0.01
            const blade = new THREE.CircleGeometry(size, 6).scale(0.7, 1, 1).translate(0, -size * 0.8, 0).rotateZ((k % 2 ? 1 : -1) * 0.7).rotateX(-0.5).rotateY(a + (k % 2 ? 0.4 : -0.4))
            leaves.push([blade, { p: [point.x + cx * 0.01, point.y, point.z + cz * 0.01], c: k % 3 ? '#2f6230' : '#4a8238' }])
        }
    }
    return { pot: yield* assembleInParts(pot), leaves: bothSides(yield* assembleInParts(leaves)), lamp: new THREE.PlaneGeometry(0.34, 0.09).rotateX(Math.PI / 2).translate(0, 1.6, 0) }
}

// A rolling tool chest: a safety-orange cabinet of drawers on casters with a
// lidded top, chrome pulls, a side bar; a mug, a spanner and a datapad on
// top. `screen` is the datapad's display.
export function* toolChestGeometry() {
    const [paint, dark, chrome] = ['#c2561e', '#22262c', '#b8c0c8']
    const parts = [[rounded(0.46, 0.78, 0.62, 0.02, 2), { p: [0, 0.5, 0], c: paint }],
        [rounded(0.48, 0.05, 0.64, 0.015, 1), { p: [0, 0.915, 0], c: dark }]]
    const drawers = [[0.8, 0.1], [0.68, 0.1], [0.55, 0.12], [0.39, 0.16], [0.2, 0.18]]
    for (const [y, h] of drawers) {
        parts.push([rounded(0.012, h - 0.015, 0.58, 0.004, 1), { p: [-0.232, y, 0], c: '#a94a18' }])
        parts.push([rounded(0.02, 0.018, 0.4, 0.006, 1), { p: [-0.245, y + h * 0.28, 0], c: chrome }])
    }
    for (const [x, z] of [[-0.18, -0.26], [-0.18, 0.26], [0.18, -0.26], [0.18, 0.26]]) {
        parts.push([cylinder(0.035, 0.035, 0.03, 12).rotateX(Math.PI / 2), { p: [x, 0.04, z], c: '#15171a' }])
        parts.push([rounded(0.05, 0.05, 0.05, 0.01, 1), { p: [x, 0.09, z], c: dark }])
    }
    parts.push([unitCylinder(0.012, 8), { from: [-0.1, 0.75, -0.36], to: [0.1, 0.75, -0.36], c: chrome }])
    for (const x of [-0.1, 0.1]) parts.push([unitCylinder(0.01, 6), { from: [x, 0.75, -0.31], to: [x, 0.75, -0.365], c: chrome }])
    // The mug, the spanner and the datapad's case.
    parts.push([new THREE.LatheGeometry([[0, 0], [0.04, 0], [0.043, 0.1], [0.039, 0.1], [0.037, 0.006], [0, 0.006]].map(([r, y]) => new THREE.Vector2(r, y)), 16),
        { p: [0.08, 0.94, -0.17], c: '#d9dde2' }])
    parts.push([new THREE.TorusGeometry(0.028, 0.007, 5, 10, Math.PI), { p: [0.123, 0.99, -0.17], r: [0, 0, -Math.PI / 2], c: '#d9dde2' }])
    parts.push([rounded(0.035, 0.012, 0.26, 0.005, 1), { p: [-0.05, 0.946, 0.12], r: [0, 0.4, 0], c: chrome }])
    parts.push([rounded(0.2, 0.014, 0.28, 0.012, 2), { p: [0.02, 0.947, -0.02], r: [0, -0.2, 0], c: dark }])
    const screen = new THREE.PlaneGeometry(0.17, 0.24).rotateX(-Math.PI / 2).rotateY(-0.2).translate(0.02, 0.955, -0.02)
    return { body: yield* assembleInParts(parts), screen }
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

// What is bolted to the pedestal (its sides are flat hexagon faces, leaning
// in a little): a cap over each corner; on the faces by turns a cooling
// grille, a pair of inspection doors, and a bank of coupled power lines; a
// foot rail all round. `lamps` are its tell-tales.
export function* holotableFittings() {
    const parts = []
    const lamps = []
    const [dark, mid, pale, steel] = ['#161a20', '#39424e', '#76818e', '#9aa4b0']
    const tilt = Math.atan2(0.14, 0.48)
    // The middle of a face lies cos 30 degrees nearer than its corners.
    const face = y => (1.74 - (y - 0.24) * 0.14 / 0.48) * Math.cos(Math.PI / 6)
    for (let side = 0; side < 6; side += 1) {
        const turn = side * Math.PI / 3 + Math.PI / 6
        const [sx, sz] = [Math.sin(turn), Math.cos(turn)]
        const at = (along, y, out) => [sx * (face(y) + out) + sz * along, y, sz * (face(y) + out) - sx * along]
        const put = (geometry, along, y, out, c, more = 0) => parts.push([geometry.rotateX(-tilt + more).rotateY(turn), { p: at(along, y, out), c }])
        const corner = turn + Math.PI / 6
        for (const [y0, y1] of [[0.24, 0.72]]) parts.push([rounded(0.1, 1, 0.1, 0.02, 1), { from: [Math.sin(corner) * 1.72, y0, Math.cos(corner) * 1.72], to: [Math.sin(corner) * 1.585, y1, Math.cos(corner) * 1.585], c: mid }])
        put(rounded(1.36, 0.4, 0.02, 0.012, 1), 0, 0.48, 0.004, dark)
        if (side % 3 === 0) {
            for (let slat = 0; slat < 8; slat += 1) put(rounded(1.22, 0.022, 0.035, 0.006, 1), 0, 0.325 + slat * 0.044, 0.022, pale, 0.7)
            for (const x of [-0.31, 0.31]) put(rounded(0.03, 0.37, 0.05, 0.008, 1), x, 0.48, 0.024, mid)
        } else if (side % 3 === 1) {
            for (const x of [-0.34, 0.34]) {
                put(rounded(0.61, 0.33, 0.03, 0.02, 2), x, 0.48, 0.014, pale)
                put(rounded(0.2, 0.024, 0.03, 0.01, 1), x, 0.59, 0.045, '#20262e')
                put(rounded(0.24, 0.07, 0.006, 0.002, 1), x, 0.4, 0.031, '#a8571f')
                for (const dx of [-0.26, 0.26]) for (const dy of [-0.13, 0.13]) put(cylinder(0.012, 0.012, 0.012, 6).rotateX(Math.PI / 2), x + dx, 0.48 + dy, 0.032, steel)
            }
        } else {
            for (let line = 0; line < 4; line += 1) {
                const y = 0.35 + line * 0.087
                const c = ['#8a4f28', '#4a5562', '#2b6488', '#4a5562'][line]
                parts.push([unitCylinder(0.03, 8), { from: at(-0.6, y, 0.034), to: at(0.6, y, 0.034), c }])
                for (const x of [-0.42, 0.02, 0.46]) parts.push([unitCylinder(0.041, 8), { from: at(x - 0.035, y, 0.034), to: at(x + 0.035, y, 0.034), c: steel }])
            }
        }
        // The rail to rest a boot on, on two brackets a side.
        parts.push([unitCylinder(0.024, 8), { from: [Math.sin(turn - Math.PI / 6) * 1.94, 0.17, Math.cos(turn - Math.PI / 6) * 1.94].map((v, k) => (k === 1 ? v : v * 0.985)), to: [Math.sin(corner) * 1.91, 0.17, Math.cos(corner) * 1.91], c: steel }])
        for (const x of [-0.5, 0.5]) lamps.push(new THREE.BoxGeometry(0.05, 0.014, 0.014).rotateY(turn).translate(...at(x, 0.695, 0.016)))
    }
    return { fittings: yield* assembleInParts(parts), lamps: mergeGeometries(lamps) }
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

// The stage's face: painted access panels with vents, pulls and a stripe of
// the ship's orange, framed between dark uprights (local to the photo's base).
export function stagePanels(width, bays = 6) {
    const parts = []
    const wide = width / bays
    // The face leans out a little toward its top.
    const lean = 0.068
    for (let bay = 0; bay < bays; bay += 1) {
        const x = (bay - (bays - 1) / 2) * wide
        const pale = bay % 3 === 1
        parts.push([rounded(wide - 0.12, 0.58, 0.05, 0.02, 1), { p: [x, 0.56, 0.735], r: [lean, 0, 0], c: pale ? '#b9c3cf' : '#66717f' }])
        parts.push([new THREE.BoxGeometry(wide - 0.12, 0.05, 0.012), { p: [x, 0.77, 0.777], r: [lean, 0, 0], c: '#e07a28' }])
        for (let row = 0; row < 4; row += 1) parts.push([new THREE.BoxGeometry(wide * 0.42, 0.022, 0.014), { p: [x - wide * 0.17, 0.4 + row * 0.055, 0.752 + row * 0.004], r: [lean, 0, 0], c: '#0e1116' }])
        parts.push([new THREE.BoxGeometry(wide * 0.2, 0.03, 0.035), { p: [x + wide * 0.26, 0.62, 0.785], c: '#20252c' }])
        for (const dx of [-1, 1]) for (const y of [0.32, 0.8]) parts.push([new THREE.CylinderGeometry(0.014, 0.014, 0.012, 6).rotateX(Math.PI / 2), { p: [x + dx * (wide / 2 - 0.11), y, 0.745 + (y - 0.32) * 0.068], c: '#d4dae2' }])
        parts.push([new THREE.BoxGeometry(0.05, 0.72, 0.06), { p: [x - wide / 2, 0.56, 0.735], r: [lean, 0, 0], c: '#262c34' }])
    }
    parts.push([new THREE.BoxGeometry(0.05, 0.72, 0.06), { p: [width / 2, 0.56, 0.735], r: [lean, 0, 0], c: '#262c34' }])
    return assemble(parts)
}

// Paint on the deck plates (all flat, just clear of them): a hexagon of
// warning ticks round the holotable, dark mats with orange borders before the
// crew stations, chevrons leading in, and a striped line before the stage.
export function deckPaint() {
    const parts = []
    const flat = (w, d) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2)
    const [white, orange, dark] = ['#c9d2dc', '#e08a2a', '#14171c']
    const y = 0.006
    const table = -9.4
    // Six sides, their corners in line with the table's.
    for (let side = 0; side < 6; side += 1) {
        const turn = side * Math.PI / 3 + Math.PI / 6
        const [sx, sz] = [Math.sin(turn), Math.cos(turn)]
        const at = (out, along) => [sx * out + sz * along, y, table + sz * out - sx * along]
        parts.push([flat(2.42, 0.06), { p: at(2.1, 0), r: [0, turn, 0], c: orange }])
        for (let tick = 0; tick < 9; tick += 1) parts.push([flat(0.12, 0.2), { p: at(2.24, (tick - 4) * 0.27), r: [0, turn, 0], c: tick % 2 ? white : orange }])
    }
    for (const side of [-1, 1]) for (const z of [-6.5, -13.2]) {
        parts.push([flat(1.3, 4.5), { p: [side * 4.85, y - 0.001, z], c: dark }])
        for (const dx of [-1, 1]) parts.push([flat(0.06, 4.62), { p: [side * 4.85 + dx * 0.68, y, z], c: orange }])
        for (const dz of [-1, 1]) parts.push([flat(1.42, 0.06), { p: [side * 4.85, y, z + dz * 2.28], c: orange }])
        for (let bar = 0; bar < 14; bar += 1) parts.push([flat(1.1, 0.05), { p: [side * 4.85, y, z - 2.0 + bar * 0.31], c: '#2c323a' }])
    }
    // Chevrons on the way in, pointing to the photo.
    for (const z of [-1.7, -2.5, -3.3]) for (const side of [-1, 1]) parts.push([flat(0.95, 0.2), { p: [side * 0.38, y, z + 0.22], r: [0, side * -0.55, 0], c: white }])
    // The line before the stage.
    parts.push([flat(9.6, 0.3), { p: [0, y - 0.001, -15.95], c: dark }])
    for (let bar = 0; bar < 27; bar += 1) parts.push([flat(0.15, 0.36), { p: [(bar - 13) * 0.35, y, -15.95], r: [0, 0.6, 0], c: orange }])
    // (Drawn in the ribs' finish, which is a good deal lighter than its colours; the mats' rubber never chips.)
    const paint = assemble(parts)
    const colours = paint.getAttribute('color')
    for (let index = 0; index < colours.array.length; index += 1) colours.array[index] *= 0.46
    return paint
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
