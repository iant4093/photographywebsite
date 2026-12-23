import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE } from '../kit'
import { assemble, cylinder, rounded, unitCylinder } from './auroraStarshipParts'

// The Observation Deck's structure (StarshipTheme.jsx): I-beam ribs with
// bolted flanges and web stiffeners, and the machinery fixed to the solid
// wall bays (pipe runs with clamps and a valve, vented units, a strapped
// tank with a gauge, junction boxes, conduit and a small indicator panel).
// One vertex-coloured geometry, drawn with one dark metal material.

// An I-section a unit long along y, centred (assemble stretches a part from
// its middle): flanges at ±0.17 (depth), 0.38 wide.
function iBeam() {
    const [d, f, w, t] = [0.17, 0.035, 0.19, 0.03]
    const outline = [[-d, -w], [-d + f, -w], [-d + f, -t], [d - f, -t], [d - f, -w], [d, -w], [d, w], [d - f, w], [d - f, t], [-d + f, t], [-d + f, w], [-d, w]]
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)))
    return new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false, curveSegments: 1 }).rotateX(-Math.PI / 2).translate(0, -0.5, 0)
}

// Ribs: `segments` are [a, b, z] with a and b cross-section points [x, y].
export function ribGeometry(segments) {
    const beam = iBeam()
    // A hex bolt head a unit tall: its sides and top (its foot is in the flange).
    const hex = Array.from({ length: 6 }, (_, k) => new THREE.Vector2(0.016 * Math.sin(k * Math.PI / 3), -0.016 * Math.cos(k * Math.PI / 3)))
    const bolt = mergeGeometries([new THREE.CylinderGeometry(0.016, 0.016, 1, 6, 1, true).toNonIndexed(),
        new THREE.ShapeGeometry(new THREE.Shape(hex)).rotateX(-Math.PI / 2).translate(0, 0.5, 0).toNonIndexed()])
    const plate = new THREE.BoxGeometry(0.27, 1, 0.3)
    const parts = []
    for (const [a, b, z] of segments) {
        // The ceiling beams a shade lighter, their bolts brighter: they are lit from below.
        const overhead = a[1] === b[1]
        parts.push([beam, { from: [a[0], a[1], z], to: [b[0], b[1], z], c: overhead ? '#46505c' : '#3a424d' }])
        const length = Math.hypot(b[0] - a[0], b[1] - a[1])
        const [dx, dy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length]
        // The flange facing the room's middle.
        let [nx, ny] = [-dy, dx]
        const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        if (nx * (0 - mx) + ny * (3 - my) < 0) [nx, ny] = [-nx, -ny]
        const bolts = Math.floor((length - 0.2) / 0.42)
        for (let k = 0; k <= bolts; k += 1) {
            const s = 0.1 + k * (length - 0.2) / Math.max(1, bolts)
            const [px, py] = [a[0] + dx * s + nx * 0.168, a[1] + dy * s + ny * 0.168]
            for (const side of [-0.14, 0.14]) parts.push([bolt, { from: [px, py, z + side], to: [px + nx * 0.018, py + ny * 0.018, z + side], c: overhead ? '#a3adb8' : '#7d8792' }])
        }
        for (let s = 0.45; s < length - 0.3; s += 0.9) {
            const [px, py] = [a[0] + dx * s, a[1] + dy * s]
            parts.push([plate, { from: [px - dx * 0.008, py - dy * 0.008, z], to: [px + dx * 0.008, py + dy * 0.008, z], c: '#30363f' }])
        }
    }
    // Where two beams of a rib meet, a bolted knee plate over the joint; where
    // one stands on the deck, a base shoe; so no beam ends in a bare cut.
    // (Ends within 0.2 m are one joint: the ceiling beam stops just short of the side ribs' heads.)
    const ends = []
    for (const [a, b, z] of segments) {
        const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
        for (const [point, away] of [[a, angle], [b, angle + Math.PI]]) {
            let end = ends.find(item => item.z === z && Math.hypot(item.point[0] - point[0], item.point[1] - point[1]) < 0.2)
            if (!end) ends.push(end = { point: [0, 0], z, angles: [], points: [] })
            end.points.push(point)
            end.angles.push(away)
            end.point = [0, 1].map(axis => end.points.reduce((sum, item) => sum + item[axis], 0) / end.points.length)
        }
    }
    const knee = new THREE.BoxGeometry(0.4, 0.46, 0.44)
    const shoe = new THREE.BoxGeometry(0.42, 0.1, 0.5)
    for (const { point: [x, y], z, angles } of ends) {
        if (y === 0) {
            parts.push([shoe, { p: [x, 0.05, z], c: '#2a3038' }])
            for (const side of [-0.18, 0.18]) parts.push([bolt, { from: [x - Math.sign(x) * 0.15, 0.1, z + side], to: [x - Math.sign(x) * 0.15, 0.118, z + side], c: '#7d8792' }])
        } else if (angles.length > 1) {
            // Square to the bisector of the two beams.
            const [p, q] = angles
            const bisector = Math.atan2(Math.sin(p) + Math.sin(q), Math.cos(p) + Math.cos(q))
            parts.push([knee, { p: [x, y, z], r: [0, 0, bisector], c: '#30363f' }])
            const [nx, ny] = [Math.cos(bisector), Math.sin(bisector)]
            for (const side of [-0.15, 0.15]) {
                for (const along of [-0.12, 0.12]) {
                    const [px, py] = [x + nx * 0.2 - ny * along, y + ny * 0.2 + nx * along]
                    parts.push([bolt, { from: [px, py, z + side], to: [px + nx * 0.018, py + ny * 0.018, z + side], c: '#7d8792' }])
                }
            }
        }
    }
    const geometry = assemble(parts)
    beam.dispose(); bolt.dispose(); plate.dispose(); knee.dispose(); shoe.dispose()
    return geometry
}

// Cable trays slung under the ceiling beams along the deck at `xs`, from z0
// to z1: a lipped channel carrying a bundle of cables, hung on threaded rods
// from each beam (`hangers`, along z), with a cable dropping off at the far end.
export function cableTrayGeometry(xs, y, z0, z1, hangers, top) {
    const parts = []
    const rod = unitCylinder(0.008, 5)
    const run = (geometry, x, dy, c) => parts.push([geometry, { from: [x, y + dy, z0], to: [x, y + dy, z1], c }])
    for (const x of xs) {
        run(new THREE.BoxGeometry(0.32, 1, 0.012), x, 0, '#56606c')
        for (const side of [-1, 1]) run(new THREE.BoxGeometry(0.012, 1, 0.07), x + side * 0.154, 0.035, '#606a76')
        // The bundle: power, data and a couple of coloured signal runs.
        ;[[-0.1, 0.024, '#1b1d21'], [-0.045, 0.02, '#2a2e34'], [0.008, 0.016, '#c4662a'], [0.05, 0.018, '#1b1d21'], [0.095, 0.014, '#2f6f96'], [-0.07, 0.012, '#8a9099']]
            .forEach(([dx, r, c], k) => run(unitCylinder(r, 6), x + dx, 0.008 + r + (k > 4 ? 0.03 : 0), c))
        for (const z of hangers) {
            for (const side of [-1, 1]) parts.push([rod, { from: [x + side * 0.17, y - 0.03, z], to: [x + side * 0.17, top, z], c: '#7d8792' }])
            parts.push([new THREE.BoxGeometry(0.4, 0.025, 0.04), { p: [x, y - 0.02, z], c: '#2c333b' }])
        }
    }
    return assemble(parts)
}

// The machinery of one wall bay in its own frame: u along the bay (±1.0
// clear of the ribs), v up the wall from its foot, w out of the wall.
function bayParts(seed, height) {
    let s = seed
    const random = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    const flip = seed % 2 ? -1 : 1
    const U = u => u * flip
    const [dark, mid, paint, steel, cap] = ['#1f242b', '#333a44', ['#3b4656', '#46392e', '#2f4a48'][seed % 3], '#6d7681', '#14171b']
    const parts = []
    // A run of three pipes with clamp saddles, ending in wall flanges.
    for (const [v, r] of [[0.48, 0.05], [0.63, 0.04], [0.76, 0.032]]) {
        parts.push([unitCylinder(r, 12), { from: [-0.98, v, r + 0.03], to: [0.98, v, r + 0.03], c: ['#58606b', '#5a4a3a', '#4a5866'][Math.round(r * 100) % 3] }])
        for (const u of [-0.98, 0.98]) parts.push([cylinder(r + 0.02, r + 0.02, 0.03, 12).rotateZ(Math.PI / 2), { p: [u, v, r + 0.03], c: dark }])
        for (const u of [-0.55, 0.05, 0.6]) parts.push([new THREE.TorusGeometry(r + 0.008, 0.008, 5, 12).rotateY(Math.PI / 2), { p: [u, v, r + 0.03], c: steel }])
    }
    for (const u of [-0.55, 0.05, 0.6]) parts.push([rounded(0.05, 0.4, 0.04, 0.01, 1), { p: [u, 0.62, 0.02], c: dark }])
    // A hand wheel on the top pipe.
    const wheel = U(-0.3)
    parts.push([cylinder(0.022, 0.022, 0.09, 8).rotateX(Math.PI / 2), { p: [wheel, 0.76, 0.14], c: steel }])
    parts.push([new THREE.TorusGeometry(0.07, 0.01, 6, 18), { p: [wheel, 0.76, 0.19], c: '#9b2a20' }])
    for (const a of [0, 1.05, 2.1]) parts.push([rounded(0.13, 0.012, 0.012, 0.004, 1), { p: [wheel, 0.76, 0.19], r: [0, 0, a], c: '#9b2a20' }])
    // A vented unit: a cabinet with louvres, corner screws and a status lamp.
    const [ux, uv] = [U(-0.42), 1.25 + random() * 0.3]
    parts.push([rounded(0.86, 0.95, 0.18, 0.03, 2), { p: [ux, uv, 0.09], c: paint }])
    parts.push([rounded(0.7, 0.5, 0.02, 0.01, 1), { p: [ux, uv - 0.12, 0.185], c: mid }])
    for (let k = 0; k < 8; k += 1) parts.push([rounded(0.64, 0.022, 0.03, 0.006, 1), { p: [ux, uv - 0.33 + k * 0.06, 0.2], r: [0.5, 0, 0], c: cap }])
    for (const [a, b] of [[-0.38, -0.42], [0.38, -0.42], [-0.38, 0.42], [0.38, 0.42]]) parts.push([cylinder(0.014, 0.014, 0.01, 8).rotateX(Math.PI / 2), { p: [ux + a, uv + b, 0.183], c: steel }])
    parts.push([rounded(0.05, 0.03, 0.02, 0.006, 1), { p: [ux + 0.3, uv + 0.3, 0.19], c: '#5dff9a' }])
    parts.push([rounded(0.28, 0.07, 0.012, 0.004, 1), { p: [ux - 0.15, uv + 0.3, 0.186], c: '#c9b03a' }])
    // A strapped pressure tank standing up the wall, with its gauge.
    const tx = U(0.5)
    const tv = 1.05 + random() * 0.2
    parts.push([new THREE.CapsuleGeometry(0.17, 0.95, 6, 16), { p: [tx, tv + 0.65, 0.2], c: ['#7c8794', '#8a6a3a', '#4f6a7a'][seed % 3] }])
    for (const v of [tv + 0.3, tv + 1.0]) {
        parts.push([new THREE.TorusGeometry(0.175, 0.012, 5, 18).rotateX(Math.PI / 2), { p: [tx, v, 0.2], c: dark }])
        parts.push([rounded(0.42, 0.05, 0.03, 0.01, 1), { p: [tx, v, 0.02], c: dark }])
    }
    parts.push([cylinder(0.05, 0.05, 0.03, 16).rotateX(Math.PI / 2), { p: [tx, tv + 0.65, 0.38], c: steel }])
    parts.push([cylinder(0.042, 0.042, 0.01, 16).rotateX(Math.PI / 2), { p: [tx, tv + 0.65, 0.395], c: '#e8ecef' }])
    parts.push([rounded(0.006, 0.035, 0.004, 0.002, 1), { p: [tx + 0.01, tv + 0.66, 0.402], r: [0, 0, -0.6], c: '#b02a20' }])
    parts.push([unitCylinder(0.02, 8), { from: [tx, tv + 1.42, 0.2], to: [tx, 2.7, 0.2], c: steel }])
    // A junction box fed by conduit, and an indicator panel.
    const jx = U(0.48)
    parts.push([rounded(0.36, 0.3, 0.12, 0.02, 2), { p: [jx, 2.85, 0.06], c: mid }])
    parts.push([rounded(0.3, 0.24, 0.012, 0.006, 1), { p: [jx, 2.85, 0.124], c: dark }])
    parts.push([unitCylinder(0.025, 8), { from: [jx + 0.1, 3.0, 0.06], to: [jx + 0.1, 3.55, 0.06], c: '#4a525c' }])
    const px = U(-0.45)
    parts.push([rounded(0.5, 0.34, 0.05, 0.015, 2), { p: [px, 2.7, 0.025], c: '#272d35' }])
    for (let k = 0; k < 5; k += 1) parts.push([rounded(0.05, 0.035, 0.02, 0.008, 1), { p: [px - 0.18 + k * 0.09, 2.78, 0.055], c: ['#57dcff', '#ffb347', '#57dcff', '#5dff9a', '#ff5a4a'][k] }])
    for (let k = 0; k < 3; k += 1) parts.push([cylinder(0.02, 0.02, 0.025, 10).rotateX(Math.PI / 2), { p: [px - 0.12 + k * 0.12, 2.64, 0.06], c: steel }])
    // Conduit up the bay's edge, clipped at intervals.
    const cx = U(0.93)
    parts.push([unitCylinder(0.03, 8), { from: [cx, 0.25, 0.045], to: [cx, height - 0.25, 0.045], c: '#3c434c' }])
    for (let v = 0.5; v < height - 0.3; v += 0.55) parts.push([rounded(0.09, 0.03, 0.05, 0.008, 1), { p: [cx, v, 0.03], c: steel }])
    return parts
}

// The machinery of the solid wall bays: `bays` are [side, zCentre].
export function greebleGeometry(bays, lower, top) {
    const height = Math.hypot(top[0] - lower[0], top[1] - lower[1])
    const geometries = bays.map(([side, z], index) => {
        const up = new THREE.Vector3(side * (top[0] - lower[0]), top[1] - lower[1], 0).normalize()
        // Into the room, and a little down (the wall leans in).
        const out = new THREE.Vector3(-side * up.y, -Math.abs(up.x), 0)
        const matrix = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), up, out).setPosition(side * lower[0], lower[1], z)
        if (matrix.determinant() < 0) matrix.makeBasis(new THREE.Vector3(0, 0, -1), up, out).setPosition(side * lower[0], lower[1], z)
        return assemble(bayParts(11 + index * 7, height)).applyMatrix4(matrix)
    })
    return mergeGeometries(geometries, false)
}

// ------------------------------------------------------------- bulkhead

// The bulkhead behind the entrance (its face at z `z`, the room toward -z):
// a heavy frame round the door and, over the lockers on each side, the
// drive's core: three glass columns of plasma (coreGeometry) between
// flanged collars in a ribbed recess, fed by pipes along the top.
export const CORE = { xs: [2.95, 3.75, 4.55], low: 2.95, high: 5.75, radius: 0.24, out: 0.32 }

export function bulkheadGeometry(z) {
    const parts = []
    const box = (w, h, d, r = 0.03) => rounded(w, h, d, r, 1)
    // `out` is how far a part's middle stands off the wall.
    const put = (geometry, x, y, out, c, r) => parts.push([geometry, { p: [x, y, z - out], c, r }])
    const [pale, mid, dark, black, orange, steel] = ['#98a3b1', '#4c5663', '#262c35', '#12151a', '#b8541c', '#7d8792']
    const { xs, low, high, radius, out } = CORE
    for (const side of [-1, 1]) {
        // The door's frame: a post in two depths, a bolted shoe.
        put(box(0.5, 3.3, 0.3), side * 2.2, 1.65, 0.15, mid)
        put(box(0.26, 3.0, 0.12), side * 2.2, 1.7, 0.34, pale)
        put(box(0.6, 0.34, 0.4), side * 2.2, 0.17, 0.2, dark)
        for (let k = 0; k < 5; k += 1) put(cylinder(0.035, 0.035, 0.03, 6).rotateX(Math.PI / 2), side * 2.2, 0.62 + k * 0.62, 0.41, steel)
        // The recess's back plate, its louvres seen between the columns, and its side posts.
        put(box(2.75, 3.9, 0.06), side * 3.75, 4.35, 0.03, black)
        for (let k = 0; k < 17; k += 1) put(new THREE.BoxGeometry(2.6, 0.035, 0.07), side * 3.75, low - 0.05 + k * 0.18, 0.08, dark, [0.6, 0, 0])
        for (const x of [2.42, 5.08]) {
            put(box(0.2, 3.5, 0.42), side * x, 4.35, 0.21, mid)
            for (let k = 0; k < 6; k += 1) put(cylinder(0.025, 0.025, 0.025, 6).rotateX(Math.PI / 2), side * x, 2.9 + k * 0.56, 0.43, steel)
        }
        // Collars top and bottom, each column gripped by flanges, and a waist band braced to the posts.
        for (const [y, up] of [[low - 0.2, 1], [high + 0.2, -1]]) {
            put(box(2.85, 0.42, 0.62), side * 3.75, y, 0.31, pale)
            put(box(2.6, 0.1, 0.04), side * 3.75, y, 0.63, orange)
            for (const x of xs) {
                put(cylinder(radius + 0.12, radius + 0.15, 0.16, 20), side * x, y + up * 0.28, out, mid)
                put(cylinder(radius + 0.06, radius + 0.06, 0.12, 20), side * x, y + up * 0.4, out, steel)
            }
        }
        put(box(2.6, 0.14, 0.1), side * 3.75, 4.35, 0.12, mid)
        for (const x of xs) for (const y of [3.85, 4.85]) put(new THREE.TorusGeometry(radius + 0.03, 0.028, 6, 24).rotateX(Math.PI / 2), side * x, y, out, steel)
        for (const y of [3.85, 4.85]) put(box(2.6, 0.05, 0.05), side * 3.75, y, 0.1, steel)
        // Feed pipes from the top collar over to the ribs, and down past the lockers.
        for (const [dy, r, c] of [[0.02, 0.07, '#8a5a3a'], [-0.18, 0.05, '#56626f']]) {
            parts.push([unitCylinder(r, 10), { from: [side * 5.15, high + 0.2 + dy, z - 0.2], to: [side * 5.75, high + 0.2 + dy, z - 0.2], c }])
        }
        parts.push([unitCylinder(0.06, 10), { from: [side * 5.35, 0.1, z - 0.1], to: [side * 5.35, 4.6, z - 0.1], c: '#8a5a3a' }])
        parts.push([unitCylinder(0.04, 10), { from: [side * 5.55, 0.1, z - 0.08], to: [side * 5.55, 4.4, z - 0.08], c: '#56626f' }])
        for (let y = 0.5; y < 4.4; y += 0.65) put(box(0.42, 0.06, 0.1, 0.015), side * 5.45, y, 0.09, steel)
        // The livery: an orange band with a pale pinstripe, over the lockers and out to the ribs.
        put(new THREE.BoxGeometry(5.2, 0.2, 0.03), side * 5.05, 2.4, 0.03, orange)
        put(new THREE.BoxGeometry(5.2, 0.045, 0.03), side * 5.05, 2.245, 0.03, '#d8dde4')
    }
    // The lintel, a lamp housing under it and the sign's bracket over it.
    put(box(4.95, 0.5, 0.36), 0, 3.6, 0.18, mid)
    for (const x of [-2.2, 2.2]) put(box(0.4, 0.36, 0.1), x, 3.6, 0.38, pale)
    put(box(3.6, 0.24, 0.12), 0, 3.6, 0.36, orange)
    for (let k = -5; k <= 5; k += 1) put(new THREE.BoxGeometry(0.11, 0.17, 0.01), k * 0.32, 3.6, 0.425, black, [0, 0, 0.45])
    for (const x of [-1.6, 1.6]) put(box(0.12, 1.0, 0.1), x, 4.3, 0.05, mid)
    // Over the sign, a ribbed air intake up to the ceiling.
    put(box(3.9, 1.1, 0.12), 0, 5.85, 0.06, dark)
    for (let k = 0; k < 6; k += 1) put(box(3.6, 0.06, 0.16, 0.02), 0, 5.42 + k * 0.17, 0.14, mid, [0.5, 0, 0])
    return assemble(parts)
}

// The plasma in the core's columns, one geometry for all six.
export function coreGeometry(z) {
    const { xs, low, high, radius, out } = CORE
    return mergeGeometries([-1, 1].flatMap(side => xs.map(x => new THREE.CylinderGeometry(radius, radius, high - low, 20, 1, true).translate(side * x, (low + high) / 2, z - out))))
}

// Plasma climbing the glass: twisted ropes of light round a white-hot heart,
// with a knot of charge riding up each column in its own time.
export const coreMaterial = () => new THREE.ShaderMaterial({
    uniforms: { flow: { value: 0 }, power: { value: 1 }, colour: { value: new THREE.Color('#1c9dff') } },
    vertexShader: `varying vec2 vUv; varying vec3 vAt; varying vec3 vNormalView; varying vec3 vView;
void main(){ vUv = uv; vAt = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz); vNormalView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float flow; uniform float power; uniform vec3 colour; varying vec2 vUv; varying vec3 vAt; varying vec3 vNormalView; varying vec3 vView;
${GLSL_NOISE}
void main(){
    float column = floor(vAt.x * 1.25 + 20.0);
    float facing = abs(dot(vNormalView, vView));
    float climb = vAt.y * 1.6 - flow * (0.9 + 0.25 * kitHash(vec3(column, 1.0, 2.0)));
    float turn = vUv.x * 6.2832;
    float rope = pow(0.5 + 0.5 * sin(turn * 2.0 + climb * 2.4 + 2.0 * kitNoise(vec3(climb, column, 0.0))), 4.0) + 0.7 * pow(0.5 + 0.5 * sin(turn * 3.0 - climb * 1.7), 7.0);
    float cloud = kitNoise(vec3(vUv.x * 5.0, climb * 1.3, column));
    float heart = pow(facing, 3.0);
    float knot = exp(-pow((fract((vUv.y - flow * 0.11) * 0.8 + column * 0.37) - 0.5) * 14.0, 2.0));
    float glass = pow(1.0 - facing, 3.0);
    float ends = smoothstep(0.0, 0.07, vUv.y) * smoothstep(1.0, 0.93, vUv.y);
    vec3 light = colour * (0.05 + 0.8 * rope * facing + 0.4 * cloud * cloud * heart) + vec3(0.75, 0.95, 1.0) * (rope * rope * heart * 0.3 + knot * heart * (0.5 + cloud)) + vec3(0.35, 0.5, 0.6) * glass * 0.5;
    gl_FragColor = vec4(light * power + vec3(0.6, 0.9, 1.0) * (1.0 - ends) * 0.5 * power, 1.0);
    #include <colorspace_fragment>
}`, fog: false, toneMapped: false,
})

// ------------------------------------------------------------- nacelles

// The ship's own drive nacelles, riding out beyond the side windows on their
// pylons, bow at the -z end: a plated spindle with hoops, fins and lit ports.
// `glow` is what burns in them: the intake's cap, a grille down the inner
// flank and the nozzle.
export const NACELLE = { x: 29, y: 3.5, bow: -25, stern: 0, radius: 1.95 }

export function nacelleGeometry() {
    const { x, y, bow, stern, radius } = NACELLE
    const length = stern - bow
    // Along the spindle from the bow (0) to the stern (1): how thick it is there.
    const profile = [[0, 0.72], [0.03, 0.9], [0.08, 1], [0.34, 1], [0.36, 0.94], [0.4, 0.94], [0.42, 1.02], [0.7, 1], [0.86, 0.84], [0.9, 0.86], [0.92, 0.74], [1, 0.62]]
    const parts = []
    const lights = []
    for (const side of [-1, 1]) {
        const at = (geometry, c, r) => parts.push([geometry, { p: [side * x, y, 0], c, r }])
        // (Rings close enough that a plate's edge is an edge, and its wear at the scale of the rest of the ship's.)
        const fine = Array.from({ length: 52 }, (_, k) => {
            const t = k / 51
            const at = Math.max(1, profile.findIndex(([end]) => end >= t))
            const [[t0, r0], [t1, r1]] = [profile[at - 1], profile[at]]
            return [t, r0 + (r1 - r0) * (t - t0) / (t1 - t0)]
        })
        const body = new THREE.LatheGeometry(fine.map(([t, r]) => new THREE.Vector2(r * radius, stern - t * length)).reverse(), 28).rotateX(Math.PI / 2)
        // Plates in two greys with an orange livery band, darker toward the seams.
        const [pale, grey, dark, orange] = ['#8f9aa8', '#5d6875', '#2b323b', '#b8541c'].map(hex => new THREE.Color(hex))
        const wear = body.getAttribute('uv')
        for (let k = 0; k < wear.count; k += 1) wear.setXY(k, wear.getX(k) * 5, wear.getY(k) * 11)
        at(body.toNonIndexed(), point => {
            const t = (point.z - bow) / length
            const turn = Math.atan2(point.y - y, point.x - side * x)
            if (t > 0.42 && t < 0.47) return orange
            const plate = Math.sin(Math.floor(t * 12.75) * 12.9 + Math.floor(turn * 2.2) * 78.2)
            return plate > 0.35 ? pale : plate > -0.5 ? grey : dark
        })
        for (const t of [0.09, 0.2, 0.345, 0.55, 0.69, 0.88]) at(new THREE.TorusGeometry(radius * 1.02, 0.07, 6, 28).translate(0, 0, bow + t * length), '#3a424d')
        // A dorsal fin and a ventral one, swept back.
        for (const up of [1, -1]) parts.push([rounded(0.16, 1.5, 4.6, 0.06, 1), { p: [side * x, y + up * (radius + 0.4), stern - 4.2], r: [up * 0.16, 0, 0], c: '#4c5663' }])
        // The pylon, low between the hull and the spindle.
        parts.push([rounded(x - 8.2, 0.6, 5, 0.12, 1), { p: [side * (x + 7.8) / 2, y - 3.1, -12], r: [0, 0, side * 0.08], c: '#3a424d' }])
        parts.push([rounded(0.8, 1.9, 5, 0.2, 1), { p: [side * x, y - 1.6, -12], c: '#2b323b' }])
        lights.push(new THREE.SphereGeometry(radius * 0.74, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).translate(side * x, y, bow + 0.05))
        lights.push(new THREE.CircleGeometry(radius * 0.6, 24).translate(side * x, y, stern + 0.02))
        // The grille: slots of light along the flank that faces the windows.
        for (let k = 0; k < 11; k += 1) lights.push(new THREE.BoxGeometry(0.06, 0.62, 0.3).translate(side * (x - radius * 0.985), y, bow + (0.49 + k * 0.0185) * length))
        for (let k = 0; k < 7; k += 1) lights.push(new THREE.BoxGeometry(0.05, 0.12, 0.2).translate(side * (x - radius * 0.97), y + 0.35, bow + (0.12 + k * 0.03) * length))
    }
    return { hull: assemble(parts), glow: mergeGeometries(lights.map(light => light.toNonIndexed()), false) }
}

// The livery over the calm plating: one broad orange band the length of the
// cove with a pale pinstripe under it, a teal one along the lower wall, and a
// darker field between the ceiling's beams either side of the lights. Each
// stands a finger proud of the plates and breaks at nothing, so the eye runs down the deck.
export function hullLivery(lower, top, cove, back, front) {
    const parts = []
    const length = back - front
    const stripe = (side, a, b, from, to, c) => {
        // Between two cross-section points, from `from` to `to` of the way up.
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
        const wide = Math.hypot(dx, dy)
        const at = (from + to) / 2
        parts.push([new THREE.BoxGeometry(0.03, wide * (to - from), length), { p: [side * (a[0] + dx * at - 0.012), a[1] + dy * at - 0.012, (back + front) / 2], r: [0, 0, -side * Math.atan2(dx, dy)], c }])
    }
    for (const side of [-1, 1]) {
        stripe(side, top, cove, 0.3, 0.52, '#a8481a')
        stripe(side, top, cove, 0.24, 0.265, '#c3cad3')
        stripe(side, [lower[0], 0], lower, 0.7, 0.92, '#17505f')
        parts.push([new THREE.BoxGeometry(1.1, 0.03, length), { p: [side * 4.55, cove[1] - 0.012, (back + front) / 2], c: '#1b2027' }])
        // Down the middle, either side of the amber line, an air duct in lengths:
        // collars at the joints, a louvred grille to every other one, a painted arrow the way the air goes.
        const [x, y] = [side * 0.56, cove[1] - 0.09]
        parts.push([new THREE.BoxGeometry(0.62, 0.16, length), { p: [x, y, (back + front) / 2], c: '#39424e' }])
        parts.push([new THREE.BoxGeometry(0.1, 0.09, length), { p: [side * 1.0, y + 0.04, (back + front) / 2], c: '#7a4a2c' }])
        for (let k = 0, z = back - 0.7; z > front + 0.4; k += 1, z -= 0.86) {
            parts.push([new THREE.BoxGeometry(0.7, 0.2, 0.07), { p: [x, y - 0.005, z], c: '#66717e' }])
            parts.push([new THREE.BoxGeometry(0.14, 0.13, 0.05), { p: [side * 1.0, y + 0.03, z - 0.3], c: '#59636f' }])
            if (k % 2) continue
            parts.push([new THREE.BoxGeometry(0.46, 0.012, 0.54), { p: [x, y - 0.083, z - 0.43], c: '#12161b' }])
            for (let slat = 0; slat < 6; slat += 1) parts.push([new THREE.BoxGeometry(0.44, 0.012, 0.05), { p: [x, y - 0.094, z - 0.2 - slat * 0.092], r: [0.7, 0, 0], c: '#8b96a3' }])
        }
    }
    return assemble(parts)
}

// --------------------------------------------------------- the station

// A trading post hanging off to starboard, a hundred metres out: a turning
// wheel on spokes round a long hub, vanes of solar cells, docking arms.
// Built about its hub, the axle along z. `lights` are its ports and beacons.
export function stationGeometry() {
    const parts = [
        [new THREE.TorusGeometry(12, 1.15, 10, 56), { c: point => (Math.sin(Math.atan2(point.y, point.x) * 14) > 0.2 ? '#8b95a2' : '#626d7a') }],
        [new THREE.TorusGeometry(12, 1.35, 4, 56).scale(1, 1, 0.3), { c: '#3a424d' }],
        [cylinder(2.1, 2.1, 9, 18).rotateX(Math.PI / 2), { c: '#77818e' }], [cylinder(1.3, 2.4, 2.4, 18).rotateX(Math.PI / 2), { p: [0, 0, 5.7], c: '#b8541c' }],
        [cylinder(0.5, 0.5, 9, 8).rotateX(Math.PI / 2), { p: [0, 0, -8], c: '#4c5663' }],
        ...[0, 1, 2, 3].map(k => [new THREE.BoxGeometry(11, 0.7, 0.9), { p: [Math.cos(k * Math.PI / 2) * 6.4, Math.sin(k * Math.PI / 2) * 6.4, 0], r: [0, 0, k * Math.PI / 2], c: '#525d69' }]),
        ...[-1, 1].flatMap(side => [[new THREE.BoxGeometry(9, 3.6, 0.1), { p: [side * 6, 0, -11], c: '#20406e' }], [new THREE.BoxGeometry(12, 0.2, 0.2), { p: [side * 5.5, 0, -11], c: '#7d8792' }]]),
    ].map(([geometry, options]) => [geometry, { ...options, c: typeof options.c === 'function' ? (point => new THREE.Color(options.c(point))) : options.c }])
    const lights = []
    for (let k = 0; k < 46; k += 1) {
        if (k % 7 === 3) continue
        const a = k / 46 * Math.PI * 2
        for (const z of [-1.16, 1.16]) lights.push(new THREE.BoxGeometry(0.8, 0.34, 0.06).rotateZ(a + Math.PI / 2).translate(Math.cos(a) * 12, Math.sin(a) * 12, z))
    }
    for (let k = 0; k < 5; k += 1) for (const a of [0.6, 2.2, 3.8, 5.4]) lights.push(new THREE.BoxGeometry(0.3, 0.3, 0.7).translate(Math.cos(a) * 2.1, Math.sin(a) * 2.1, -3 + k * 1.5))
    return { hull: assemble(parts), lights: mergeGeometries(lights, false) }
}
