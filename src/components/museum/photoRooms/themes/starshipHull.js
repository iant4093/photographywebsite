import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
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
