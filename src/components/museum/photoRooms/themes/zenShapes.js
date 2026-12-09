import * as THREE from 'three'

// Shapes shared by the Moon Garden's theme, props and happenings: the pond
// sunk into the sand (its water level and the shape of its bed), and koi.

// The pond's water sits a little below the sand, its edge hidden by the
// rim stones; the bed shelves down to `POND_DEPTH` in the middle.
export const WATER_Y = -0.06
export const POND_DEPTH = 0.42

// The bed's height at (x, z) for a pond centred at (cx, cz) with half-sizes (rx, rz).
export function pondBedY(x, z, cx, cz, rx, rz) {
    const r2 = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2
    return -POND_DEPTH * Math.max(0, 1 - r2) ** 0.6 - 0.004
}

// The bed: an elliptical dish from the sand's edge down to the middle.
export function pondBedGeometry(rx, rz, rings = 12, segments = 48) {
    const positions = []
    const indices = []
    for (let ring = 0; ring <= rings; ring += 1) {
        const r = ring / rings
        for (let segment = 0; segment <= segments; segment += 1) {
            const a = segment / segments * Math.PI * 2
            const x = Math.cos(a) * r * rx
            const z = Math.sin(a) * r * rz
            positions.push(x, pondBedY(x, z, 0, 0, rx, rz), z)
        }
    }
    for (let ring = 0; ring < rings; ring += 1) for (let segment = 0; segment < segments; segment += 1) {
        const a = ring * (segments + 1) + segment
        const b = a + segments + 1
        indices.push(a, a + 1, b, a + 1, b + 1, b)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(positions.flatMap((value, index) => index % 3 === 1 ? [] : [value / 2]), 2))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    if (geometry.getAttribute('normal').getY(positions.length / 6 | 0) < 0) {
        geometry.setIndex(indices.map((value, index) => indices[index - (index % 3) + [0, 2, 1][index % 3]]))
        geometry.computeVertexNormals()
    }
    return geometry
}

// The raked sand: a rectangle with an elliptical hole for the pond.
export function sandGeometry(width, length, centre, hole) {
    const shape = new THREE.Shape()
    shape.moveTo(-width / 2, -length / 2); shape.lineTo(width / 2, -length / 2); shape.lineTo(width / 2, length / 2); shape.lineTo(-width / 2, length / 2); shape.closePath()
    const gap = new THREE.Path()
    // Shape y runs toward -z once the plane is laid flat.
    gap.absellipse(hole.x - centre[0], -(hole.z - centre[1]), hole.rx, hole.rz, 0, Math.PI * 2, true)
    shape.holes.push(gap)
    const geometry = new THREE.ShapeGeometry(shape, 48)
    const position = geometry.getAttribute('position')
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < uv.count; index += 1) uv.setXY(index, position.getX(index) / width + 0.5, position.getY(index) / length + 0.5)
    geometry.rotateX(-Math.PI / 2)
    return geometry
}

// Koi varieties as colour functions of (x along the body from nose, y, z, side).
const RED = new THREE.Color('#e2421c')
const WHITE = new THREE.Color('#f6f0e6')
const BLACK = new THREE.Color('#151214')
const GOLD = new THREE.Color('#f2a43a')
const patch = (x, z, seed) => Math.sin(x * 23 + seed) * Math.sin(z * 31 + seed * 2.3) + Math.sin(x * 11 + seed * 0.7) * 0.6
export const KOI = [
    // Kohaku: white with big red patches on the back.
    (colour, along, y, side, seed) => colour.copy(y > -0.005 && patch(along, side, seed) > -0.1 ? RED : WHITE),
    // Ogon: all gold, paler belly.
    (colour, along, y) => colour.copy(GOLD).lerp(WHITE, THREE.MathUtils.smoothstep(-y, 0.0, 0.05) * 0.5),
    // Sanke: white, red patches and small black spots.
    (colour, along, y, side, seed) => colour.copy(y > -0.005 && patch(along, side, seed) > 0.2 ? RED : WHITE).lerp(BLACK, Math.sin(along * 61 + seed) * Math.sin(side * 77) > 0.75 && y > 0 ? 1 : 0),
    // Showa: black with red and white.
    (colour, along, y, side, seed) => colour.copy(patch(along, side, seed) > 0.3 ? RED : patch(along + 0.3, side, seed + 1) > 0 ? BLACK : WHITE),
    // Chagoi-orange with a white head.
    (colour, along) => colour.copy(along < 0.12 ? WHITE : GOLD).lerp(RED, 0.25),
]

// A koi facing -z, its nose at z = -0.3, about 0.6 m long: a lathed body,
// pectoral and dorsal fins merged with it, and a separate forked tail
// (pivoting at its root, at z = 0.27) that the caller swings.
export function koiGeometry(variety, seed = 1) {
    const profile = []
    for (let index = 0; index <= 16; index += 1) {
        const t = index / 16
        const r = 0.075 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(t, 0.75) * 0.96 + 0.02)), 0.8) * (1 - 0.35 * t) + 0.004
        profile.push(new THREE.Vector2(r, t * 0.58))
    }
    const basis = (a, b, c) => new THREE.Matrix4().makeBasis(new THREE.Vector3(...a), new THREE.Vector3(...b), new THREE.Vector3(...c))
    const body = new THREE.LatheGeometry(profile, 16).rotateX(Math.PI / 2).translate(0, 0, -0.3).scale(0.82, 0.9, 1)
    const fin = (w, l) => {
        const shape = new THREE.Shape()
        shape.moveTo(0, 0); shape.quadraticCurveTo(w, l * 0.3, w * 0.7, l); shape.quadraticCurveTo(w * 0.2, l * 0.6, 0, 0)
        return new THREE.ShapeGeometry(shape, 6)
    }
    const parts = [body]
    // Pectoral fins out to the sides, swept back and down; a dorsal fin on top.
    for (const side of [-1, 1]) {
        parts.push(fin(0.08, 0.09).applyMatrix4(basis([side, 0, 0], [0, 0, 1], [0, -side, 0])).rotateZ(side * -0.3).translate(side * 0.05, -0.035, -0.17))
    }
    parts.push(fin(0.045, 0.2).applyMatrix4(basis([0, 1, 0], [0, 0, 1], [1, 0, 0])).translate(0, 0.055, -0.1))
    const tailShape = new THREE.Shape()
    tailShape.moveTo(0, 0); tailShape.quadraticCurveTo(0.07, 0.06, 0.1, 0.17); tailShape.quadraticCurveTo(0.03, 0.12, 0, 0.11)
    tailShape.quadraticCurveTo(-0.03, 0.12, -0.1, 0.17); tailShape.quadraticCurveTo(-0.07, 0.06, 0, 0)
    // The tail stands upright: shape x is up, shape y runs back along +z.
    const tail = new THREE.ShapeGeometry(tailShape, 6).applyMatrix4(basis([0, 1, 0], [0, 0, 1], [1, 0, 0]))
    const merged = mergeFlat(parts)
    const paint = (geometry, offset) => {
        const position = geometry.getAttribute('position')
        const colours = new Float32Array(position.count * 3)
        const colour = new THREE.Color()
        for (let index = 0; index < position.count; index += 1) {
            const along = (position.getZ(index) + 0.32 + offset) / 0.62
            KOI[variety % KOI.length](colour, along, position.getY(index), position.getX(index), seed)
            colours.set([colour.r, colour.g, colour.b], index * 3)
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    }
    paint(merged, 0)
    paint(tail, 0.27)
    return { body: merged, tail }
}

function mergeFlat(list) {
    const positions = []
    const normals = []
    for (const geometry of list) {
        const flat = geometry.index ? geometry.toNonIndexed() : geometry
        flat.computeVertexNormals()
        positions.push(...flat.getAttribute('position').array)
        normals.push(...flat.getAttribute('normal').array)
        if (flat !== geometry) flat.dispose()
        geometry.dispose()
    }
    const result = new THREE.BufferGeometry()
    result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    result.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    return result
}

// The basin stone, hollowed: a rough outer wall, a rounded lip and a bowl.
export function basinStone(random) {
    const profile = [[0, 0.27], [0.12, 0.285], [0.22, 0.32], [0.28, 0.38], [0.3, 0.44], [0.33, 0.47], [0.39, 0.485], [0.44, 0.475], [0.47, 0.44],
        [0.48, 0.3], [0.5, 0.12], [0.52, 0.0], [0.5, -0.06]].map(([r, y]) => new THREE.Vector2(r, y))
    // Lathe goes outward-in for an inside surface first: reverse for outward normals.
    const geometry = new THREE.LatheGeometry(profile.reverse(), 22)
    const position = geometry.getAttribute('position')
    const phase = random() * 6
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index)
        const y = position.getY(index)
        const z = position.getZ(index)
        const r = Math.hypot(x, z)
        if (r < 0.31) continue
        const a = Math.atan2(z, x)
        const k = 1 + 0.05 * Math.sin(a * 3 + phase) + 0.03 * Math.sin(a * 7 + y * 9) + 0.02 * Math.sin(y * 23 + a * 2)
        position.setXYZ(index, x * k, y, z * k)
    }
    geometry.computeVertexNormals()
    return geometry
}

