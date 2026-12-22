import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { bodyGeometry } from './roomAmbience'

// Four-legged animals for the outdoor rooms (the glade's fox and doe, the
// tundra's arctic fox): bodies drawn over a spine as one smooth skin, legs of
// two bones whose feet are planted by the ground they cover, and their gaits.

// -------------------------------------------------------------- skins

const catmull = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)

// A skin over `rings` along a spine: [x, y, z, half-width, above, below] each,
// smoothed between, closed at both ends. The section lies across the spine.
// `paint(colour, x, y, z, t)` colours it.
export function skin(rings, paint, { steps = 5, radial = 14 } = {}) {
    const keys = [rings[0], ...rings, rings[rings.length - 1]]
    const sections = []
    for (let key = 1; key < keys.length - 2; key += 1) for (let step = 0; step < steps; step += 1) {
        sections.push(rings[0].map((_, axis) => catmull(keys[key - 1][axis], keys[key][axis], keys[key + 1][axis], keys[key + 2][axis], step / steps)))
    }
    sections.push([...rings[rings.length - 1]])
    const positions = []
    const indices = []
    const colours = []
    const colour = new THREE.Color()
    const along = new THREE.Vector3()
    const side = new THREE.Vector3()
    const up = new THREE.Vector3()
    const last = sections.length - 1
    sections.forEach(([x, y, z, wide, above, below], index) => {
        const next = sections[Math.min(last, index + 1)]
        const before = sections[Math.max(0, index - 1)]
        along.set(next[0] - before[0], next[1] - before[1], next[2] - before[2]).normalize()
        // Across the spine, kept level (a leg's or a neck's section faces forward).
        side.set(1, 0, 0).addScaledVector(along, -along.x).normalize()
        up.crossVectors(along, side)
        for (let corner = 0; corner < radial; corner += 1) {
            const angle = corner / radial * Math.PI * 2
            const s = Math.sin(angle)
            const reach = s * (s > 0 ? above : below)
            const across = Math.cos(angle) * Math.max(0.0005, wide)
            const px = x + side.x * across + up.x * reach
            const py = y + side.y * across + up.y * reach
            const pz = z + side.z * across + up.z * reach
            positions.push(px, py, pz)
            paint(colour.set('#ffffff'), px, py, pz, index / last)
            colours.push(colour.r, colour.g, colour.b)
        }
    })
    for (let index = 0; index < last; index += 1) for (let corner = 0; corner < radial; corner += 1) {
        const a = index * radial + corner
        const b = index * radial + (corner + 1) % radial
        indices.push(a, a + radial, b, b, a + radial, b + radial)
    }
    for (const [index, flip] of [[0, true], [last, false]]) {
        const centre = positions.length / 3
        positions.push(...sections[index].slice(0, 3))
        paint(colour.set('#ffffff'), ...sections[index].slice(0, 3), index / last)
        colours.push(colour.r, colour.g, colour.b)
        for (let corner = 0; corner < radial; corner += 1) {
            const a = index * radial + corner
            const b = index * radial + (corner + 1) % radial
            indices.push(...flip ? [a, b, centre] : [b, a, centre])
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    // Facing out, whichever way the spine was drawn.
    const middle = Math.floor(last / 2) * radial + Math.floor(radial / 4)
    const normal = geometry.getAttribute('normal')
    const at = geometry.getAttribute('position')
    const section = sections[Math.floor(last / 2)]
    if ((at.getX(middle) - section[0]) * normal.getX(middle) + (at.getY(middle) - section[1]) * normal.getY(middle) + (at.getZ(middle) - section[2]) * normal.getZ(middle) < 0) {
        geometry.setIndex(indices.map((_, index) => indices[index - index % 3 + [0, 2, 1][index % 3]]))
        geometry.computeVertexNormals()
    }
    return geometry
}

// A small solid placed on an animal: an eye, a nose, a hoof.
export function bead(position, scale, colour, rotation = [0, 0, 0]) {
    const geometry = new THREE.SphereGeometry(1, 10, 8).applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...position),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(...(Array.isArray(scale) ? scale : [scale, scale, scale]))))
    geometry.deleteAttribute('uv')
    const tone = new THREE.Color(colour)
    const colours = new Float32Array(geometry.getAttribute('position').count * 3)
    for (let index = 0; index < colours.length; index += 3) tone.toArray(colours, index)
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    return geometry
}

export function whole(parts) {
    const merged = mergeGeometries(parts.map(part => part.toNonIndexed()), false)
    parts.forEach(part => part.dispose())
    return merged
}

// Mirrored copies of a part on the animal's two sides.
const both = make => [-1, 1].map(make)

// Streaks and flecks in a coat, so it never reads as one flat colour.
const fleck = (x, y, z, k = 1) => 0.5 + 0.5 * Math.sin(x * 61 * k + z * 23 * k + 2 * Math.sin(y * 47 * k + z * 31 * k)) * Math.sin(y * 83 * k - z * 19 * k + x * 37 * k)
const smooth = THREE.MathUtils.smoothstep

// ---------------------------------------------------------------- fox

// Coats: the glade's red fox and the tundra's white one.
export const FOX_COATS = {
    red: { back: '#7d3c1c', flank: '#ad6030', belly: '#ece0cc', sock: '#1d1410', ear: '#1d1410', tip: '#f6efe4', eye: '#c98a1e' },
    arctic: { back: '#a9b7c9', flank: '#e6ebf2', belly: '#ffffff', sock: '#c3cdd9', ear: '#8f9db0', tip: '#ffffff', eye: '#3a2a1a' },
}

// A fox facing +z, feet at y = 0: { body, head, tail: [root, brush], upper: [front, hind], lower: [front, hind], frame }.
export function foxShapes(coat = 'red') {
    const c = Object.fromEntries(Object.entries(FOX_COATS[coat]).map(([key, value]) => [key, new THREE.Color(value)]))
    const thick = coat === 'arctic' ? 1.2 : 1
    const fur = (colour, x, y, z, low, high) => colour.copy(c.belly).lerp(c.flank, smooth(y, low, low + 0.05)).lerp(c.back, smooth(y, high - 0.05, high + 0.02) * 0.85)
        .multiplyScalar(0.86 + 0.24 * fleck(x, y, z))
    const body = skin([
        [0, 0.385, -0.275, 0.018, 0.02, 0.02], [0, 0.39, -0.25, 0.058 * thick, 0.058, 0.07], [0, 0.4, -0.16, 0.08 * thick, 0.07, 0.092], [0, 0.4, -0.05, 0.074 * thick, 0.066, 0.075],
        [0, 0.392, 0.07, 0.08 * thick, 0.068, 0.105], [0, 0.4, 0.17, 0.082 * thick, 0.072, 0.115], [0, 0.432, 0.245, 0.068 * thick, 0.062, 0.105], [0, 0.478, 0.305, 0.055 * thick, 0.05, 0.078], [0, 0.515, 0.34, 0.04, 0.034, 0.045],
    ], (colour, x, y, z) => {
        fur(colour, x, y, z, 0.325 + 0.09 * smooth(z, 0.2, 0.34), 0.45 + 0.07 * smooth(z, 0.2, 0.32))
        // The white bib down the throat and chest.
        if (z > 0.2) colour.lerp(c.belly, smooth(z - (y - 0.4) * 0.55, 0.265, 0.3) * smooth(0.06 - Math.abs(x), 0, 0.03))
    }, { radial: 18, steps: 5 })
    // The head's own frame: its pivot at the top of the neck.
    const face = (colour, x, y, z) => {
        colour.copy(c.flank).lerp(c.back, smooth(y, 0.03, 0.06) * 0.6).multiplyScalar(0.88 + 0.2 * fleck(x, y, z))
        // White cheeks, lips and chin under a rust mask.
        colour.lerp(c.belly, smooth(-y, 0.004 - Math.abs(x) * 0.2, 0.03 - Math.abs(x) * 0.2))
    }
    const head = whole([
        skin([[0, -0.012, -0.05, 0.03, 0.03, 0.036], [0, 0, -0.018, 0.06, 0.05, 0.05], [0, 0.004, 0.028, 0.07, 0.054, 0.052], [0, -0.004, 0.07, 0.054, 0.042, 0.04],
            [0, -0.018, 0.105, 0.031, 0.026, 0.026], [0, -0.024, 0.15, 0.022, 0.018, 0.02], [0, -0.026, 0.188, 0.013, 0.012, 0.012]], face, { radial: 18, steps: 4 }),
        bead([0, -0.018, 0.194], [0.012, 0.01, 0.01], '#100b09'),
        ...both(side => bead([side * 0.041, 0.017, 0.074], [0.0105, 0.012, 0.009], '#0d0806')),
        ...both(side => bead([side * 0.0425, 0.019, 0.0765], [0.0068, 0.0078, 0.0085], FOX_COATS[coat].eye)),
        ...both(side => bead([side * 0.0455, 0.0235, 0.0835], 0.0022, '#ffffff')),
        // Tall ears: rust backs going black, pale hair inside.
        ...both(side => skin([[side * 0.046, 0.036, -0.006, 0.034, 0.016, 0.012], [side * 0.052, 0.075, -0.01, 0.028, 0.013, 0.006], [side * 0.058, 0.108, -0.014, 0.015, 0.008, 0.004], [side * 0.061, 0.132, -0.017, 0.002, 0.002, 0.002]]
            .map(ring => coat === 'arctic' ? [ring[0] * 0.95, 0.036 + (ring[1] - 0.036) * 0.55, ...ring.slice(2)] : ring),
        (colour, x, y, z) => colour.copy(c.flank).lerp(c.ear, smooth(y, 0.075, 0.105)).lerp(c.belly, z > -0.004 && y < 0.1 ? 0.75 : 0), { radial: 10, steps: 3 })),
    ])
    // The brush in two lengths, so it can curl after itself.
    const brush = (z0, rings, white) => skin(rings, (colour, x, y, z, t) => colour.copy(c.flank).lerp(c.back, smooth(y, 0, 0.05) * 0.6).lerp(c.tip, white ? smooth(t, 0.5, 0.62) : 0)
        .multiplyScalar(0.84 + 0.26 * fleck(x, y, z + z0, 0.8)), { radial: 14, steps: 4 })
    return {
        body, head,
        tail: [
            brush(0, [[0, 0, 0.03, 0.02, 0.02, 0.02], [0, 0, -0.02, 0.028, 0.028, 0.028], [0, 0, -0.09, 0.05 * thick, 0.05, 0.05], [0, 0, -0.17, 0.069 * thick, 0.067, 0.067], [0, 0, -0.225, 0.062 * thick, 0.06, 0.06], [0, 0, -0.26, 0.02, 0.02, 0.02]], false),
            brush(-0.2, [[0, 0, 0.07, 0.02, 0.02, 0.02], [0, 0, 0.035, 0.062 * thick, 0.06, 0.06], [0, 0, -0.03, 0.074 * thick, 0.072, 0.072], [0, 0, -0.11, 0.07 * thick, 0.068, 0.068], [0, 0, -0.19, 0.045 * thick, 0.044, 0.044], [0, 0, -0.25, 0.012, 0.012, 0.012], [0, 0, -0.27, 0.001, 0.001, 0.001]], true),
        ],
        upper: [
            skin([[0, 0.05, 0.005, 0.03, 0.045, 0.05], [0, 0.005, 0, 0.036, 0.042, 0.05], [0, -0.06, 0, 0.027, 0.03, 0.03], [0, -0.13, 0, 0.0165, 0.018, 0.018], [0, -0.16, 0, 0.015, 0.015, 0.016]],
                (colour, x, y, z) => fur(colour, x, y + 0.42, z, 0.1, 0.6).lerp(c.sock, smooth(-y, 0.1, 0.16)), { radial: 10, steps: 3 }),
            skin([[0, 0.05, 0.02, 0.03, 0.06, 0.06], [0, 0.005, 0.012, 0.04, 0.066, 0.068], [0, -0.06, 0.012, 0.034, 0.05, 0.046], [0, -0.12, 0, 0.0185, 0.022, 0.022], [0, -0.165, 0, 0.014, 0.016, 0.016]],
                (colour, x, y, z) => fur(colour, x, y + 0.42, z, 0.1, 0.6).lerp(c.sock, smooth(-y, 0.12, 0.17)), { radial: 10, steps: 3 }),
        ],
        lower: [0, 1].map(hind => whole([
            skin([[0, 0.012, 0, 0.0145, 0.015, 0.0155], [0, -0.05, 0, 0.012, 0.0125, 0.013], [0, -0.13, 0, 0.0115, 0.012, 0.012], [0, -0.152, 0.003, 0.0135, 0.014, 0.014]],
                colour => colour.copy(c.sock), { radial: 8, steps: 2 }),
            bead([0, -0.158, 0.012], [0.0175, 0.011, 0.026], coat === 'arctic' ? '#dfe6ee' : '#17100c'),
        ]).scale(1, hind ? 1.03 : 1, 1)),
        frame: { hip: 0.318, bones: [[0.15, 0.169], [0.162, 0.174]], legs: [[-0.05, 0.17], [0.05, 0.17], [-0.052, -0.18], [0.052, -0.18]], head: [0, 0.53, 0.34], tail: [0, 0.4, -0.255], bend: 0.2 },
    }
}

// ---------------------------------------------------------------- doe

export function doeShapes() {
    const back = new THREE.Color('#5f4029')
    const flank = new THREE.Color('#8d6440')
    const pale = new THREE.Color('#ebdcc2')
    const dark = new THREE.Color('#3a2618')
    const coat = (colour, x, y, z) => {
        colour.copy(flank).lerp(back, smooth(y, 1.02, 1.17) * 0.9).lerp(pale, smooth(-y, -0.82, -0.75))
            .multiplyScalar(0.88 + 0.2 * fleck(x, y, z, 0.45))
        // A few rows of faded spots along the back, and the white rump.
        const spot = Math.sin(z * 31) * Math.sin(y * 42 + z * 6)
        colour.lerp(pale, smooth(spot, 0.7, 0.9) * smooth(y, 0.94, 1) * (1 - smooth(y, 1.12, 1.15)) * smooth(0.3 - Math.abs(z), 0, 0.1) * 0.65)
        colour.lerp(new THREE.Color('#fbf6ec'), smooth(-z, 0.47, 0.51) * smooth(0.11 - Math.abs(x), 0, 0.05))
    }
    // Legs keep the coat's brown all the way down, paler inside.
    const legCoat = (colour, x, y, z) => colour.copy(flank).lerp(back, 0.25).multiplyScalar(0.88 + 0.2 * fleck(x, y, z, 0.45))
    const body = skin([
        [0, 1.02, -0.545, 0.03, 0.04, 0.05], [0, 1.02, -0.5, 0.115, 0.11, 0.16], [0, 1.02, -0.36, 0.155, 0.145, 0.21], [0, 0.985, -0.16, 0.15, 0.15, 0.165], [0, 0.975, 0.05, 0.16, 0.15, 0.185],
        [0, 0.985, 0.24, 0.15, 0.155, 0.22], [0, 1.0, 0.38, 0.12, 0.14, 0.215], [0, 1.03, 0.48, 0.07, 0.1, 0.14], [0, 1.06, 0.53, 0.02, 0.03, 0.04],
    ], coat, { radial: 20, steps: 5 })
    const neckTone = (colour, x, y, z) => colour.copy(flank).lerp(back, smooth(-z + y * 0.62, 0, 0.12) * 0.7).lerp(pale, smooth(z - y * 0.72, 0.06, 0.1) * 0.8).multiplyScalar(0.88 + 0.2 * fleck(x, y, z, 0.5))
    // The neck, on a pivot at the shoulders (so it can lower to graze).
    const neck = skin([[0, -0.07, -0.02, 0.05, 0.05, 0.06], [0, -0.01, 0.01, 0.085, 0.1, 0.11], [0, 0.12, 0.1, 0.068, 0.098, 0.085], [0, 0.26, 0.17, 0.052, 0.07, 0.062], [0, 0.38, 0.215, 0.046, 0.056, 0.052], [0, 0.43, 0.23, 0.03, 0.03, 0.03]],
        neckTone, { radial: 14, steps: 4 })
    // The head, on its own pivot at the top of the neck.
    const head = whole([
        skin([[0, 0.01, -0.06, 0.03, 0.03, 0.04], [0, 0.02, -0.02, 0.062, 0.058, 0.064], [0, 0.012, 0.05, 0.066, 0.056, 0.07], [0, -0.008, 0.12, 0.05, 0.043, 0.055], [0, -0.028, 0.19, 0.036, 0.031, 0.036], [0, -0.038, 0.25, 0.033, 0.027, 0.028], [0, -0.042, 0.285, 0.018, 0.014, 0.014]],
            (colour, x, y, z) => {
                colour.copy(flank).lerp(back, smooth(y, 0.02, 0.06) * 0.7).multiplyScalar(0.9 + 0.16 * fleck(x, y, z, 0.7))
                colour.lerp(pale, smooth(-y, 0.03 + z * 0.1, 0.05 + z * 0.1) * 0.9)
                // A pale band behind the black nose.
                colour.lerp(pale, smooth(z, 0.215, 0.235) * (1 - smooth(z, 0.25, 0.262)) * 0.8)
            }, { radial: 16, steps: 4 }),
        bead([0, -0.034, 0.284], [0.022, 0.017, 0.014], '#120c0a'),
        ...both(side => bead([side * 0.056, 0.022, 0.07], [0.0125, 0.017, 0.018], '#0b0705')),
        ...both(side => bead([side * 0.0665, 0.029, 0.077], 0.0036, '#ffffff')),
        ...both(side => skin([[side * 0.045, 0.045, -0.02, 0.012, 0.014, 0.014], [side * 0.085, 0.075, -0.025, 0.034, 0.016, 0.01], [side * 0.135, 0.105, -0.03, 0.038, 0.014, 0.006], [side * 0.18, 0.125, -0.036, 0.022, 0.008, 0.004], [side * 0.2, 0.133, -0.04, 0.002, 0.002, 0.002]],
            (colour, x, y, z) => colour.copy(flank).lerp(pale, z > -0.026 ? 0.8 : 0).lerp(dark, smooth(Math.abs(x), 0.165, 0.195) * 0.7), { radial: 10, steps: 3 })),
    ])
    const tail = skin([[0, 0, 0.02, 0.02, 0.016, 0.016], [0, -0.03, -0.03, 0.034, 0.014, 0.022], [0, -0.1, -0.05, 0.036, 0.012, 0.022], [0, -0.17, -0.045, 0.012, 0.006, 0.01]],
        (colour, x, y, z, t) => colour.copy(z < -0.045 - t * 0.01 ? back : pale), { radial: 10, steps: 3 })
    return {
        body, neck, head, tail,
        upper: [
            skin([[0, 0.17, 0, 0.06, 0.09, 0.1], [0, 0.05, 0, 0.068, 0.085, 0.09], [0, -0.09, 0, 0.05, 0.055, 0.055], [0, -0.26, 0, 0.031, 0.034, 0.032], [0, -0.4, 0, 0.027, 0.03, 0.028], [0, -0.43, 0, 0.026, 0.028, 0.026]],
                legCoat, { radial: 12, steps: 3 }),
            skin([[0, 0.17, 0.02, 0.07, 0.12, 0.13], [0, 0.04, 0.02, 0.085, 0.125, 0.125], [0, -0.12, 0.03, 0.062, 0.085, 0.075], [0, -0.28, 0.01, 0.033, 0.04, 0.04], [0, -0.4, 0, 0.026, 0.031, 0.034], [0, -0.43, 0, 0.022, 0.026, 0.03]],
                legCoat, { radial: 12, steps: 3 }),
        ],
        lower: [0, 1].map(hind => whole([
            skin([[0, 0.025, 0, 0.024, 0.027, 0.027], [0, -0.05, 0, 0.02, 0.021, 0.021], [0, -0.22, 0, 0.0155, 0.017, 0.017], [0, -0.35, 0, 0.0195, 0.022, 0.021], [0, -0.385, 0.006, 0.018, 0.021, 0.02]],
                (colour, x, y, z) => colour.copy(flank).lerp(back, 0.4).multiplyScalar(0.9 + 0.16 * fleck(x, y, z, 0.6)), { radial: 9, steps: 3 }),
            skin([[0, -0.38, 0.006, 0.021, 0.022, 0.02], [0, -0.405, 0.014, 0.026, 0.03, 0.026], [0, -0.427, 0.02, 0.029, 0.036, 0.028], [0, -0.43, 0.02, 0.02, 0.02, 0.02]], colour => colour.copy(dark).multiplyScalar(0.55), { radial: 9, steps: 1 }),
        ]).scale(1, hind ? 1.058 : 1, 1)),
        frame: { hip: 0.838, bones: [[0.415, 0.43], [0.425, 0.455]], legs: [[-0.085, 0.33], [0.085, 0.33], [-0.09, -0.36], [0.09, -0.36]], neck: [0, 1.06, 0.4], head: [0, 0.4, 0.225], tail: [0, 1.1, -0.5], bend: 0.2 },
    }
}

// ---------------------------------------------------------------- wings

// A stretch of wing: overlapping feathers fanned back from a leading edge,
// “sweep” swinging the outer ones round to point along the wing.
const WING_PALE = new THREE.Color('#a9b3bd')
export function feathered(length, root, tip, near, far, count, sweep, pale = WING_PALE) {
    const parts = []
    const tone = new THREE.Color()
    const quill = (at, angle, reach, width, drop, colour) => {
        const blade = new THREE.PlaneGeometry(width, reach, 2, 4).rotateX(-Math.PI / 2).translate(0, 0, -reach / 2)
        const position = blade.getAttribute('position')
        for (let index = 0; index < position.count; index += 1) {
            const back = -position.getZ(index) / reach
            position.setX(index, position.getX(index) * (1 - 0.75 * Math.max(0, back - 0.75) / 0.25))
            position.setY(index, 0.02 * Math.sin(Math.PI * back) - 0.012 * Math.abs(position.getX(index)) / width - drop)
        }
        blade.rotateY(angle).translate(at, 0, 0.05)
        parts.push([blade, (out, x, y, z) => out.copy(colour).multiplyScalar(0.8 + 0.35 * (0.5 + 0.5 * Math.sin(x * 60 + z * 12)))])
    }
    for (let index = 0; index < count; index += 1) {
        const t = index / (count - 1)
        tone.copy(near).lerp(far, t * 0.8)
        quill(t * length, -sweep * t * 1.5, THREE.MathUtils.lerp(root, sweep ? root * 1.25 : tip * 1.05, t), length / count * 1.9, 0.004 * index, tone.clone().lerp(far, 0.45))
        // Coverts: a paler, shorter row over their roots.
        quill(t * length * 0.92, -sweep * t, root * 0.5, length / count * 1.9, -0.012 + 0.002 * index, tone.clone().lerp(pale, sweep ? 0.12 : 0.35))
    }
    // The leading edge, rounded.
    parts.push([new THREE.CylinderGeometry(0.02 - 0.008 * (sweep ? 1 : 0), 0.026 - 0.008 * (sweep ? 1 : 0), length, 7).rotateZ(-Math.PI / 2).translate(length / 2, 0, 0.055), `#${near.clone().lerp(pale, 0.25).getHexString()}`])
    return bodyGeometry(parts)
}

// ---------------------------------------------------------------- gaits

// Where each leg is in its stride (left front, right front, left hind, right
// hind), how much of the stride its foot is on the ground, and how high it lifts.
export const GAITS = {
    walk: { offsets: [0.25, 0.75, 0, 0.5], ground: 0.64, lift: 0.5 },
    trot: { offsets: [0, 0.5, 0.5, 0], ground: 0.46, lift: 0.9 },
}

// Where a foot is at `phase` (strides) of a gait: [ahead of the hip (in
// strides), height (0..1)]. Down, it moves back exactly as fast as the body
// moves on, so it never slides.
export function footAt(phase, { ground }, out) {
    const p = phase - Math.floor(phase)
    if (p < ground) {
        out[0] = ground / 2 - p
        out[1] = 0
        return out
    }
    const t = (p - ground) / (1 - ground)
    const swing = t * t * (3 - 2 * t)
    out[0] = -ground / 2 + ground * swing
    // Picked up quickly, set down softly.
    out[1] = Math.sin(Math.PI * Math.pow(t, 0.8))
    return out
}

// Bends a leg (upper and lower bone groups turning about x) so its foot is at
// (ahead, up) from the hip; `fold` +1 puts the joint forward (a wrist), -1 behind (a hock).
export function bendLeg(upper, lower, [thigh, shin], ahead, up, fold) {
    const reach = Math.min(thigh + shin - 1e-4, Math.max(Math.abs(thigh - shin) + 1e-3, Math.hypot(ahead, up)))
    const aim = Math.atan2(ahead, -up)
    const hip = Math.acos(THREE.MathUtils.clamp((thigh * thigh + reach * reach - shin * shin) / (2 * thigh * reach), -1, 1))
    const knee = Math.acos(THREE.MathUtils.clamp((thigh * thigh + shin * shin - reach * reach) / (2 * thigh * shin), -1, 1))
    // A turn about +x carries -y toward -z, so forward is a negative turn.
    upper.rotation.x = -(aim + fold * hip)
    lower.rotation.x = fold * (Math.PI - knee)
}

const foot = [0, 0]

// Poses the four legs for `strides` covered so far. `amount` (0..1) eases
// the gait in and out of a stand; `sink` lowers the body into its stride.
export function strideLegs(legs, frame, gait, strides, length, amount, sink = 0) {
    for (let index = 0; index < 4; index += 1) {
        const leg = legs[index]
        if (!leg?.upper || !leg.lower) continue
        footAt(strides + gait.offsets[index], gait, foot)
        const front = index < 2
        // Standing, the feet are square under the body (the hind ones a little back).
        const ahead = foot[0] * length * amount + (front ? 0.02 : -0.13) * frame.hip
        const up = -(frame.hip - sink) + foot[1] * gait.lift * frame.bend * frame.hip * amount
        bendLeg(leg.upper, leg.lower, frame.bones[front ? 0 : 1], ahead, up, front ? 1 : -1)
    }
}

// ------------------------------------------------------------- figures

// The animal as meshes to pose: { group, trunk (everything above the legs'
// swing), neck?, head, tail: [...], legs, frame }.
export function createAnimal(shapes, material) {
    const group = new THREE.Group()
    const trunk = new THREE.Group()
    group.add(trunk)
    const place = (parent, geometry, at = [0, 0, 0]) => {
        const holder = new THREE.Group()
        holder.position.set(...at)
        holder.add(new THREE.Mesh(geometry, material))
        parent.add(holder)
        return holder
    }
    const { frame } = shapes
    place(trunk, shapes.body)
    const neck = shapes.neck ? place(trunk, shapes.neck, frame.neck) : null
    const head = place(neck ?? trunk, shapes.head, frame.head)
    const tail = [shapes.tail].flat().reduce((links, geometry, index) => {
        links.push(place(links[index - 1] ?? trunk, geometry, index ? [0, 0, -0.2] : frame.tail))
        return links
    }, [])
    const legs = frame.legs.map(([x, z], index) => {
        const hind = index > 1 ? 1 : 0
        const upper = place(trunk, shapes.upper[hind], [x, frame.hip, z])
        return { upper, lower: place(upper, shapes.lower[hind], [0, -frame.bones[hind][0], 0]) }
    })
    return { group, trunk, neck, head, tail, legs, frame }
}

const ease = (from, to, rate) => from + (to - from) * Math.min(1, rate)

// A fox at time `t`, `strides` into its gait; `amount` 0 stands, `run` 0 walks
// and 1 trots, `look` turns its head (radians), `sniff` 0..1 puts its nose to the ground.
export function poseFox(fox, { t, dt, strides, amount, run = 1, look = 0, sniff = 0, stride = 0.6 }) {
    const { frame, trunk, head, tail, legs } = fox
    const gait = run > 0.5 ? GAITS.trot : GAITS.walk
    const beat = strides * Math.PI * 4
    const breath = Math.sin(t * 2.6) * 0.0025
    const sink = 0.008 + 0.012 * amount + 0.02 * sniff
    // It sinks as each pair lands and springs off again, rolling a little over the planted feet.
    trunk.position.y = -sink + breath + (0.011 * Math.sin(beat - 0.6)) * amount * (0.35 + 0.65 * run)
    trunk.rotation.z = 0.035 * Math.sin(strides * Math.PI * 2) * amount
    trunk.rotation.x = 0.1 * sniff + 0.02 * Math.sin(beat + 0.8) * amount
    // Feet are placed from the lowered body, so they still reach the ground.
    strideLegs(legs, frame, gait, strides, stride, amount, -trunk.position.y)
    // Head: carried level while it goes, low to a scent, quick glances when it stands.
    const glance = Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1) * 0.25 * (1 - amount) * (1 - sniff)
    head.rotation.y = ease(head.rotation.y, look + glance + 0.22 * Math.sin(t * 5.2) * sniff, dt * 6)
    head.rotation.x = ease(head.rotation.x, 0.08 * amount + 0.95 * sniff - 0.05 * Math.sin(beat) * amount - 0.07 * Math.abs(look), dt * 7)
    head.rotation.z = ease(head.rotation.z, -0.22 * look * (1 - amount), dt * 4)
    // The brush streams out behind on the trot and hangs when it stands, its end following late.
    const wag = amount * 0.16 * Math.sin(strides * Math.PI * 2 - 0.9) + (1 - amount) * 0.2 * Math.sin(t * 1.3)
    tail[0].rotation.set(ease(tail[0].rotation.x, -0.72 + 0.5 * amount * (0.5 + 0.5 * run) + 0.04 * Math.sin(beat - 1.4) * amount, dt * 5), wag, 0)
    tail[1].rotation.set(ease(tail[1].rotation.x, 0.32 - 0.24 * amount + 0.07 * Math.sin(beat - 2.6) * amount, dt * 5), wag * 1.3 + 0.12 * Math.sin(t * 1.3 - 0.8), 0)
}

// A doe: `graze` 0..1 lowers its neck, `look` turns its head to someone.
export function poseDoe(doe, { t, dt, strides, amount, run = 0, look = 0, graze = 0, alert = 0, stride = 1.05 }) {
    const { frame, trunk, neck, head, tail, legs } = doe
    const beat = strides * Math.PI * 4
    trunk.position.y = -0.012 - 0.014 * amount + 0.004 * Math.sin(t * 1.7) + (run > 0.5 ? 0.04 : 0.012) * Math.sin(beat) * amount
    trunk.rotation.z = 0.018 * Math.sin(strides * Math.PI * 2) * amount
    trunk.rotation.x = 0.05 * graze
    strideLegs(legs, frame, run > 0.5 ? GAITS.trot : GAITS.walk, strides, stride, amount, -trunk.position.y)
    // Tearing at the grass: small tugs, then a chew.
    const tug = graze * (Math.sin(t * 2.1) > 0.2 ? Math.sin(t * 9) * 0.035 : 0)
    // The head nods against the body's fall with every step.
    neck.rotation.x = ease(neck.rotation.x, 1.75 * graze - 0.16 * alert + 0.05 * Math.sin(beat - 0.5) * amount + 0.06 * amount + tug, dt * 3.2)
    neck.rotation.y = ease(neck.rotation.y, look * 0.55 + graze * 0.22 * Math.sin(t * 0.5), dt * 3)
    head.rotation.x = ease(head.rotation.x, -0.55 * graze + 0.12 * alert + 0.1 - 0.05 * Math.sin(beat - 0.5) * amount, dt * 4)
    head.rotation.y = ease(head.rotation.y, look * 0.55, dt * 4)
    // The tail flicks now and then, and lifts as a white flag when it is off.
    const flick = Math.max(0, Math.sin(t * 0.8)) ** 12 * Math.sin(t * 22)
    tail[0].rotation.set(ease(tail[0].rotation.x, run > 0.5 ? -1.9 * amount : -0.25 * alert, dt * 5), 0, 0.5 * flick)
}
