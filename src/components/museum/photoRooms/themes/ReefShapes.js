import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { lathe, mergeParts, rod } from './LairReefShapes'

// Shapes for the Reef Dome's furniture and finds (see ReefTheme): the
// treasure chest, the diving helmet and its crate, the benches, the aquarium
// cabinet, the anchor and its chain, the periscope's tripod, the bell jar,
// scallop shells and the vents' chimneys. Each returns merged geometry.


// ------------------------------------------------------------------ chest

// The chest, 1.0 × 0.54 × 0.6, its lid hinged along the back edge (local
// origin at the hinge). Wood: the body's planks, the lid's hollow barrel
// (seen from inside when open) and its end boards. Brass: straps over body
// and lid, corner brackets, ring handles, the hasp and a padlock.
export const CHEST = { width: 1.0, height: 0.54, depth: 0.6 }

export function chestParts() {
    const { width: w, height: h, depth: d } = CHEST
    const r = d / 2
    const body = mergeParts([[new RoundedBoxGeometry(w, h, d, 2, 0.015), [0, h / 2, 0]]])
    const metal = []
    for (const x of [-0.38, 0.38]) {
        // A strap down the front, under and up the back.
        metal.push([new THREE.BoxGeometry(0.06, h, 0.012), [x, h / 2, d / 2 + 0.004]], [new THREE.BoxGeometry(0.06, h, 0.012), [x, h / 2, -d / 2 - 0.004]],
            [new THREE.BoxGeometry(0.06, 0.012, d + 0.02), [x, 0.004, 0]])
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        // Corner brackets: two plates folded round each upright edge, studded.
        metal.push([new THREE.BoxGeometry(0.1, h * 0.96, 0.01), [sx * (w / 2 - 0.045), h / 2, sz * (d / 2 + 0.005)]])
        metal.push([new THREE.BoxGeometry(0.01, h * 0.96, 0.1), [sx * (w / 2 + 0.005), h / 2, sz * (d / 2 - 0.045)]])
        for (const y of [0.08, h / 2, h - 0.08]) metal.push([new THREE.SphereGeometry(0.012, 6, 4), [sx * (w / 2 - 0.045), y, sz * (d / 2 + 0.011)]])
    }
    for (const sx of [-1, 1]) {
        // Drop handles on the ends.
        metal.push([new THREE.BoxGeometry(0.014, 0.05, 0.12), [sx * (w / 2 + 0.012), h * 0.62, 0]])
        metal.push([new THREE.TorusGeometry(0.07, 0.012, 6, 16, Math.PI), [sx * (w / 2 + 0.02), h * 0.62, 0], [0, Math.PI / 2, Math.PI]])
    }
    // The lock plate and a padlock hanging from its staple.
    metal.push([new RoundedBoxGeometry(0.14, 0.16, 0.014, 2, 0.004), [0, h - 0.1, d / 2 + 0.007]])
    metal.push([new THREE.TorusGeometry(0.03, 0.007, 6, 12, Math.PI), [0, h - 0.16, d / 2 + 0.03], [0, 0, 0]])
    metal.push([new RoundedBoxGeometry(0.07, 0.08, 0.03, 2, 0.008), [0, h - 0.2, d / 2 + 0.03]])
    const lidWood = mergeParts([
        [new THREE.CylinderGeometry(r, r, w, 18, 1, true, 0, Math.PI), [0, 0, r], [0, 0, Math.PI / 2]],
        ...[-1, 1].map(side => [new THREE.CircleGeometry(r, 18, 0, Math.PI), [side * w / 2, 0, r], [0, side * Math.PI / 2, 0]]),
    ])
    const lidMetal = mergeParts([
        ...[-0.38, 0.38].map(x => [new THREE.CylinderGeometry(r + 0.008, r + 0.008, 0.06, 18, 1, true, 0, Math.PI), [x, 0, r], [0, 0, Math.PI / 2]]),
        // Rims round the lid's front and back edges, and the hasp.
        [new THREE.BoxGeometry(w + 0.01, 0.02, 0.025), [0, 0.01, d - 0.0125]],
        [new THREE.BoxGeometry(w + 0.01, 0.02, 0.025), [0, 0.01, 0.0125]],
        [new RoundedBoxGeometry(0.08, 0.14, 0.012, 2, 0.004), [0, -0.05, d + 0.022]],
    ])
    return { body, metal: mergeParts(metal), lidWood, lidMetal }
}

// Heaped over the coins (chest-local): gold plate and a crown, pearls run
// over the brim and down the front, cut rubies and emeralds.
export function hoardParts() {
    const gold = [
        // The crown, tipped back on the heap: a band, its points and their beads.
        ...(() => {
            const parts = [[new THREE.CylinderGeometry(0.115, 0.105, 0.05, 24, 1, true)], [new THREE.TorusGeometry(0.108, 0.008, 6, 24), [0, -0.024, 0], [Math.PI / 2, 0, 0]]]
            for (let point = 0; point < 8; point += 1) {
                const a = point / 8 * Math.PI * 2
                parts.push([new THREE.ConeGeometry(0.032, 0.085, 4), [Math.sin(a) * 0.115, 0.06, Math.cos(a) * 0.115], [0.12 * Math.cos(a), a, -0.12 * Math.sin(a)]])
                parts.push([new THREE.SphereGeometry(0.013, 6, 5), [Math.sin(a) * 0.12, 0.11, Math.cos(a) * 0.12]])
            }
            return [[mergeParts(parts), [0.2, 0.665, -0.02], [0.35, 0.3, -0.22]]]
        })(),
        // A goblet leaning on it, and a dish standing against the back.
        [lathe([[0.001, 0], [0.055, 0], [0.05, 0.012], [0.014, 0.03], [0.012, 0.08], [0.022, 0.09], [0.05, 0.115], [0.062, 0.16], [0.06, 0.2], [0.054, 0.2], [0.05, 0.13], [0.001, 0.115]], 18), [-0.12, 0.6, 0.06], [0.3, 0, 0.35]],
        [lathe([[0.001, 0], [0.09, 0.004], [0.14, 0.02], [0.145, 0.028], [0.09, 0.014], [0.001, 0.01]], 26), [-0.26, 0.68, -0.13], [1.15, 0.25, 0]],
    ]
    const bead = () => new THREE.SphereGeometry(0.0155, 7, 5)
    const pearls = []
    const string = (points, count) => {
        const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)))
        for (let index = 0; index < count; index += 1) pearls.push([bead(), curve.getPointAt(index / (count - 1)).toArray()])
    }
    string([[-0.3, 0.615, 0.06], [-0.24, 0.63, 0.2], [-0.2, 0.575, 0.325], [-0.17, 0.42, 0.332], [-0.08, 0.34, 0.334], [0.02, 0.43, 0.332], [0.05, 0.575, 0.325], [0.1, 0.62, 0.17]], 40)
    const cut = (r, at, turn) => [new THREE.OctahedronGeometry(r, 0).scale(1, 0.75, 1), at, turn]
    return {
        gold: mergeParts(gold), pearls: mergeParts(pearls),
        rubies: mergeParts([cut(0.032, [0.02, 0.635, 0.12], [0.3, 0.4, 0]), cut(0.024, [0.33, 0.6, 0.16], [0.1, 1, 0.4]), cut(0.026, [-0.35, 0.6, -0.02], [0, 0.2, 0.3]), cut(0.022, [0.2, 0.655, 0.105], [0, 0, 0])]),
        emeralds: mergeParts([cut(0.03, [0.14, 0.62, 0.2], [0.2, 0.9, 0.1]), cut(0.024, [-0.06, 0.625, 0.2], [0.4, 0.1, 0]), cut(0.026, [0.38, 0.59, 0.02], [0, 0.5, 0.2])]),
    }
}

// ----------------------------------------------------------------- helmet

// A brass diving helmet on its crate: the corselet (breastplate) flaring
// over the shoulders with wing nuts round its rim, the bonnet above, a
// barred face port, side and top ports, air fittings at the back. Local
// origin on the corselet's base, the face toward +z.
export function helmetParts() {
    const brass = [
        [lathe([[0.001, 0], [0.42, 0], [0.45, 0.02], [0.44, 0.05], [0.36, 0.12], [0.29, 0.18], [0.27, 0.22], [0.001, 0.22]], 32)],
        // The neck ring between corselet and bonnet.
        [new THREE.TorusGeometry(0.27, 0.03, 8, 32), [0, 0.22, 0], [Math.PI / 2, 0, 0]],
        // The bonnet: a sphere drawn in a little at the neck.
        [lathe(Array.from({ length: 17 }, (_, index) => {
            const a = -1.1 + index / 16 * (Math.PI / 2 + 1.1)
            return [Math.max(0.001, Math.cos(a) * 0.3), 0.5 + Math.sin(a) * 0.3]
        }), 32)],
    ]
    for (let index = 0; index < 12; index += 1) {
        const angle = index / 12 * Math.PI * 2
        const x = Math.cos(angle) * 0.4
        const z = Math.sin(angle) * 0.4
        // A stud through the rim and its wing nut, the wings along the rim.
        brass.push([new THREE.CylinderGeometry(0.016, 0.016, 0.04, 6), [x, 0.1, z]])
        brass.push([new THREE.CylinderGeometry(0.022, 0.022, 0.014, 6), [x, 0.11, z]])
        brass.push([new THREE.BoxGeometry(0.06, 0.02, 0.008), [x, 0.12, z], [0, -angle + Math.PI / 2, 0]])
    }
    // Ports: a heavy ring each, the face port barred.
    const port = (radius, at, yaw, pitch = 0) => {
        brass.push([new THREE.TorusGeometry(radius, 0.028, 8, 24), at, [pitch, yaw, 0, 'YXZ']])
        brass.push([new THREE.CylinderGeometry(radius + 0.01, radius + 0.01, 0.05, 24, 1, true), at, [pitch + Math.PI / 2, yaw, 0, 'YXZ']])
    }
    port(0.12, [0, 0.47, 0.3], 0)
    for (const side of [-1, 1]) port(0.08, [side * 0.29, 0.5, 0.06], side * Math.PI / 2)
    port(0.07, [0, 0.768, 0.134], 0, -1.107)
    for (const dx of [-0.05, 0, 0.05]) brass.push([new THREE.CylinderGeometry(0.008, 0.008, 0.24, 6), [dx, 0.47, 0.335]])
    // Air inlet elbow and exhaust valve at the back.
    brass.push([rod([[0.06, 0.6, -0.25], [0.08, 0.66, -0.36], [0.12, 0.66, -0.46]], 0.035, 12, 10)])
    brass.push([new THREE.CylinderGeometry(0.05, 0.05, 0.05, 12), [0.12, 0.66, -0.47], [Math.PI / 2, 0, 0]])
    brass.push([new THREE.CylinderGeometry(0.03, 0.04, 0.1, 10), [-0.14, 0.52, -0.25], [-0.9, 0, 0]])
    // Thick domed glass in the ports, clear of the bonnet's own curve behind them.
    const pane = (radius, bulge) => lathe([[radius, 0], [radius * 0.72, bulge * 0.5], [radius * 0.38, bulge * 0.86], [0.001, bulge]], 24)
    const glass = [
        [pane(0.12, 0.022), [0, 0.47, 0.286], [Math.PI / 2, 0, 0]],
        ...[-1, 1].map(side => [pane(0.08, 0.02), [side * 0.28, 0.5, 0.06], [0, 0, side * -Math.PI / 2]]),
        [pane(0.07, 0.02), [0, 0.759, 0.13], [Math.PI / 2 - 1.107, 0, 0]],
    ]
    return { brass: mergeParts(brass), glass: mergeParts(glass) }
}

// The helmet's air hose (crate-local, the crate 0.8 m): from the elbow at the
// back, over the edge and down, then a coil hung against the crate's back.
export function hoseGeometry() {
    const points = [[0.12, 1.46, -0.44], [0.13, 1.4, -0.49], [0.16, 1.05, -0.47], [0.24, 0.6, -0.45]]
    for (let step = 0; step <= 36; step += 1) {
        const a = step / 36 * Math.PI * 2 * 3
        points.push([Math.cos(a) * (0.24 - step * 0.0012), 0.42 + Math.sin(a) * 0.24, -0.44 - (step % 12) * 0.001])
    }
    return rod(points, 0.026, 120, 6)
}

// A slatted packing crate: boards on each face and darker battens round
// every edge. `s` the side; local origin at its base.
export function crateParts(s = 0.9) {
    const boards = [[new RoundedBoxGeometry(s - 0.04, s - 0.04, s - 0.04, 1, 0.01), [0, s / 2, 0]]]
    const battens = []
    for (const y of [0.04, s - 0.04]) {
        for (const sz of [-1, 1]) battens.push([new THREE.BoxGeometry(s, 0.08, 0.03), [0, y, sz * (s / 2 - 0.01)]])
        for (const sx of [-1, 1]) battens.push([new THREE.BoxGeometry(0.03, 0.08, s), [sx * (s / 2 - 0.01), y, 0]])
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) battens.push([new THREE.BoxGeometry(0.08, s, 0.08), [sx * (s / 2 - 0.035), s / 2, sz * (s / 2 - 0.035)]])
    return { boards: mergeParts(boards), battens: mergeParts(battens) }
}

// ----------------------------------------------------------------- bench

// A slatted bench, `length` long and 0.45 m to the seat, on two cast brass
// ends: splayed legs, a seat rail and a scrolled armrest.
export function benchParts(length) {
    const slats = [-0.16, 0, 0.16].map(z => [new RoundedBoxGeometry(length, 0.045, 0.13, 2, 0.012), [0, 0.455, z]])
    slats.push([new RoundedBoxGeometry(length - 0.5, 0.04, 0.06, 2, 0.01), [0, 0.38, -0.12]])
    const frame = []
    for (const side of [-1, 1]) {
        const x = side * (length / 2 - 0.15)
        const at = points => points.map(([z, y]) => [x, y, z])
        frame.push([rod(at([[-0.26, 0.015], [-0.22, 0.2], [-0.2, 0.43]]), 0.024, 12, 8)])
        frame.push([rod(at([[0.26, 0.015], [0.22, 0.2], [0.2, 0.43]]), 0.024, 12, 8)])
        frame.push([rod(at([[-0.22, 0.43], [0.22, 0.43]]), 0.022, 4, 8)])
        frame.push([rod(at([[-0.21, 0.43], [-0.22, 0.6], [-0.05, 0.64], [0.16, 0.62], [0.23, 0.56], [0.19, 0.5], [0.13, 0.53]]), 0.02, 30, 8)])
        frame.push([rod(at([[-0.2, 0.2], [0, 0.26], [0.2, 0.2]]), 0.016, 10, 6)])
        for (const z of [-0.27, 0.27]) frame.push([new THREE.CylinderGeometry(0.04, 0.045, 0.02, 10), [x, 0.01, z]])
    }
    // A low back of turned spindles under a rolled rail, a scallop at its middle.
    const back = 0.27
    slats.push([new RoundedBoxGeometry(length - 0.12, 0.07, 0.045, 2, 0.015), [0, 0.86, back + 0.035], [-0.12, 0, 0]])
    slats.push([new RoundedBoxGeometry(length - 0.3, 0.045, 0.035, 1, 0.01), [0, 0.55, back - 0.005], [-0.12, 0, 0]])
    for (const side of [-1, 1]) frame.push([rod([[side * (length / 2 - 0.15), 0.43, 0.2], [side * (length / 2 - 0.15), 0.62, back], [side * (length / 2 - 0.15), 0.88, back + 0.04]], 0.022, 8, 8)])
    for (let index = 0; index < 13; index += 1) {
        const x = (index / 12 - 0.5) * (length - 0.42)
        if (Math.abs(x) > 0.24) frame.push([new THREE.CylinderGeometry(0.011, 0.014, 0.28, 6), [x, 0.705, back + 0.015], [0.12, 0, 0]])
    }
    // The scallop: ribs fanned from a hinge.
    for (let rib = 0; rib < 9; rib += 1) {
        const a = (rib / 8 - 0.5) * 2.3
        const reach = 0.2 - 0.035 * Math.abs(a)
        frame.push([new THREE.SphereGeometry(1, 6, 5).scale(0.026, reach / 2 + 0.02, 0.02), [Math.sin(a) * reach * 0.62, 0.6 + Math.cos(a) * reach * 0.62, back + 0.012], [0.12, 0, -a]])
    }
    frame.push([new THREE.SphereGeometry(0.035, 8, 6), [0, 0.59, back + 0.01]])
    // A stretcher between the ends.
    frame.push([new THREE.CylinderGeometry(0.018, 0.018, length - 0.3, 8), [0, 0.22, 0], [0, 0, Math.PI / 2]])
    return { slats: mergeParts(slats), frame: mergeParts(frame) }
}

// --------------------------------------------------------------- aquarium

// The aquarium's cabinet: a plinth, two panelled doors with brass pulls, and
// a moulded top. 1.3 × 0.7 × 0.6, local origin on the floor.
export function cabinetParts() {
    const wood = [[new RoundedBoxGeometry(1.26, 0.62, 0.56, 2, 0.015), [0, 0.39, 0]], [new RoundedBoxGeometry(1.3, 0.08, 0.6, 2, 0.02), [0, 0.04, 0]]]
    for (const side of [-1, 1]) wood.push([new RoundedBoxGeometry(0.56, 0.48, 0.025, 2, 0.008), [side * 0.3, 0.4, 0.285]])
    const metal = []
    for (const side of [-1, 1]) metal.push([new THREE.SphereGeometry(0.018, 10, 8), [side * 0.07, 0.45, 0.31]])
    return { wood: mergeParts(wood), metal: mergeParts(metal) }
}

// --------------------------------------------------------------- anchor

// An old admiralty anchor lying on its side: shank, a curved crown with
// spade flukes, the stock through the head and the ring. Along +x from the
// crown (x -0.7) to the ring (x 0.75); local origin on the sand.
export function anchorParts() {
    const parts = [
        [new THREE.CylinderGeometry(0.05, 0.065, 1.45, 10), [0, 0.06, 0], [0, 0, Math.PI / 2]],
        // The crown: an arc lying flat on the sand.
        [new THREE.TorusGeometry(0.42, 0.055, 8, 20, Math.PI), [-0.28, 0.06, 0], [Math.PI / 2, 0, Math.PI / 2]],
        [new THREE.SphereGeometry(0.075, 10, 8), [-0.7, 0.06, 0]],
        // The stock: a bar across the shank by the ring, balls at its ends, propped on one.
        [new THREE.CylinderGeometry(0.035, 0.035, 1.1, 8), [0.6, 0.12, 0], [Math.PI / 2 - 0.12, 0, 0]],
        ...[-1, 1].map(side => [new THREE.SphereGeometry(0.05, 10, 8), [0.6, 0.12 + side * 0.55 * Math.sin(0.12), side * 0.55 * Math.cos(0.12)]]),
        [new THREE.TorusGeometry(0.1, 0.022, 8, 18), [0.82, 0.07, 0], [Math.PI / 2, 0, 0]],
    ]
    // Flukes: spade blades at the arms' tips, turned back toward the shank.
    const fluke = new THREE.Shape()
    fluke.moveTo(0, -0.02); fluke.quadraticCurveTo(0.13, 0.02, 0.15, 0.17); fluke.lineTo(0, 0.24); fluke.lineTo(-0.15, 0.17); fluke.quadraticCurveTo(-0.13, 0.02, 0, -0.02)
    for (const side of [-1, 1]) {
        const blade = new THREE.ExtrudeGeometry(fluke, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 })
        parts.push([blade, [-0.28, 0.05, side * 0.42], [-Math.PI / 2, 0, -Math.PI / 2]])
    }
    return mergeParts(parts)
}

// --------------------------------------------------------------- scenery

// A scallop shell: a ribbed fan, gently domed, with two little ears at the hinge.
export function scallopGeometry() {
    const shape = new THREE.Shape()
    shape.moveTo(0, 0)
    for (let index = 0; index <= 16; index += 1) {
        const a = -1.05 + index / 16 * 2.1
        const r = 0.07 * (1 + 0.06 * Math.cos(index * Math.PI))
        shape.lineTo(Math.sin(a) * r, Math.cos(a) * r)
    }
    shape.closePath()
    const geometry = new THREE.ShapeGeometry(shape, 1)
    const ears = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-0.025, -0.005), new THREE.Vector2(0.025, -0.005), new THREE.Vector2(0.02, 0.012), new THREE.Vector2(-0.02, 0.012)]))
    const merged = mergeParts([[geometry], [ears]]).rotateX(-Math.PI / 2)
    // Dome it: lift each point by its distance from the rim.
    const position = merged.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const r = Math.hypot(position.getX(index), position.getZ(index))
        position.setY(index, 0.004 + 0.018 * Math.max(0, 1 - (r / 0.075) ** 2))
    }
    merged.computeVertexNormals()
    return merged
}

// A hydrothermal chimney: a lumpy, tapering stack with a flared, cracked lip.
export function chimneyGeometry(seed = 1) {
    let state = seed * 9301 + 49297
    const random = () => (state = (state * 16807) % 2147483647) / 2147483647
    const profile = [[0.001, -0.1], [0.75, -0.1], [0.7, 0.08], [0.55, 0.2], [0.42, 0.42], [0.36, 0.7], [0.3, 0.95], [0.27, 1.15], [0.3, 1.25], [0.2, 1.28], [0.14, 1.1], [0.1, 0.9]]
    const geometry = lathe(profile, 14)
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index)
        const z = position.getZ(index)
        const bump = 1 + (random() - 0.5) * 0.22
        position.setX(index, x * bump)
        position.setZ(index, z * bump)
    }
    geometry.computeVertexNormals()
    return geometry
}

// A bell jar: a glass cylinder closed in a dome, with a knob. Local origin on its base.
export function bellJarGeometry(radius = 0.24, height = 0.42) {
    const dome = Array.from({ length: 9 }, (_, index) => {
        const a = index / 8 * Math.PI / 2
        return [Math.max(0.001, Math.cos(a) * radius), height - radius * 0.6 + Math.sin(a) * radius * 0.6]
    })
    return lathe([[radius + 0.004, 0], [radius, 0.01], ...dome], 28)
}

// The periscope's tripod: three legs from a collar to rubber-shod feet.
export function tripodGeometry(height = 1.1, spread = 0.42) {
    const parts = [[new THREE.CylinderGeometry(0.05, 0.05, 0.08, 12), [0, height, 0]]]
    for (let index = 0; index < 3; index += 1) {
        const angle = index / 3 * Math.PI * 2
        const foot = [Math.cos(angle) * spread, 0.015, Math.sin(angle) * spread]
        parts.push([rod([[0, height, 0], foot], 0.016, 2, 6)])
        parts.push([new THREE.SphereGeometry(0.03, 8, 6), foot])
    }
    return mergeParts(parts)
}
