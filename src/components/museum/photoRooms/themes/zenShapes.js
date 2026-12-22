import * as THREE from 'three'
import { bead, skin, whole } from './forestAnimals'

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

// Koi varieties as colour functions of (t from nose to tail, side -1..1, up -1..1).
const RED = new THREE.Color('#e0401a')
const WHITE = new THREE.Color('#fbf6ec')
const BLACK = new THREE.Color('#17141a')
const GOLD = new THREE.Color('#f4a52e')
// Soft-edged patches over the back, in different places for each fish.
const patch = (t, side, seed, k = 1) => Math.sin(t * 9 * k + seed * 1.7 + side * 0.8) + 0.7 * Math.sin(t * 17 * k - side * 2.1 + seed * 3.1) + 0.35 * Math.sin(side * 4 + t * 5 + seed)
const over = (value, edge) => THREE.MathUtils.smoothstep(value, edge, edge + 0.22)
const back = up => THREE.MathUtils.smoothstep(up, -0.35, 0.05)
export const KOI = [
    // Kohaku: white with red patches on the back.
    (colour, t, side, up, seed) => colour.copy(WHITE).lerp(RED, over(patch(t, side, seed), 0.25) * back(up)),
    // Ogon: all gold, paler belly.
    (colour, t, side, up) => colour.copy(GOLD).lerp(WHITE, 0.45 * (1 - back(up))),
    // Sanke: white, red patches and small black spots.
    (colour, t, side, up, seed) => colour.copy(WHITE).lerp(RED, over(patch(t, side, seed), 0.45) * back(up)).lerp(BLACK, over(patch(t, side, seed + 4, 2.6), 1.15) * back(up)),
    // Showa: black with red and white.
    (colour, t, side, up, seed) => colour.copy(BLACK).lerp(WHITE, over(patch(t, side, seed + 2), 0.35)).lerp(RED, over(patch(t, side, seed), 0.5) * back(up)),
    // Tancho: pure white but for one red cap.
    (colour, t, side, up) => colour.copy(WHITE).lerp(RED, (1 - THREE.MathUtils.smoothstep(Math.hypot((t - 0.17) * 7, side * 1.1), 0.35, 0.5)) * back(up)),
    // Hi utsuri: orange over black.
    (colour, t, side, up, seed) => colour.copy(GOLD).lerp(RED, 0.4).lerp(BLACK, over(patch(t, side, seed, 1.4), 0.6) * back(up)),
]

// A koi facing -z, its nose at z = -0.3, about 0.7 m long: a full-shouldered
// body tapering to the wrist of a broad forked tail, with sail-like fins. It
// swims by bending in its shader (koiMaterial).
export function koiGeometry(variety, seed = 1) {
    const paint = KOI[variety % KOI.length]
    const body = skin([
        [0, -0.006, -0.3, 0.012, 0.01, 0.01], [0, 0, -0.27, 0.036, 0.03, 0.028], [0, 0.004, -0.2, 0.06, 0.054, 0.05], [0, 0.006, -0.1, 0.07, 0.072, 0.064], [0, 0.005, 0.02, 0.062, 0.068, 0.06],
        [0, 0.003, 0.14, 0.041, 0.048, 0.042], [0, 0.002, 0.23, 0.02, 0.03, 0.028], [0, 0.002, 0.28, 0.01, 0.028, 0.027],
    ], (colour, x, y, z) => paint(colour, (z + 0.3) / 0.7, x / 0.07, y / 0.06, seed), { radial: 14, steps: 4 })
    const parts = [body]
    // A fin: a fan of rays from its root, paler and thinner to its edge. `at` maps (along, out) to the fish's space.
    const fin = (rays, at) => {
        const positions = []
        const colours = []
        const colour = new THREE.Color()
        const vertex = (ray, k) => {
            const point = at(rays[ray], k)
            positions.push(...point)
            paint(colour, (point[2] + 0.3) / 0.7, 0, 0.5, seed)
            colour.lerp(WHITE, 0.35 + 0.35 * k).multiplyScalar(ray % 2 ? 0.9 : 1.05)
            colours.push(colour.r, colour.g, colour.b)
        }
        for (let ray = 0; ray < rays.length - 1; ray += 1) for (const [from, to] of [[0, 0.5], [0.5, 1]]) {
            vertex(ray, from); vertex(ray, to); vertex(ray + 1, from)
            vertex(ray + 1, from); vertex(ray, to); vertex(ray + 1, to)
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
        geometry.computeVertexNormals()
        return geometry
    }
    // Forked tail (upright), dorsal, and pectoral and pelvic fins spread to the sides. Rays: [angle or place, length].
    parts.push(fin([[-0.75, 0.17], [-0.6, 0.175], [-0.4, 0.15], [-0.18, 0.115], [0, 0.1], [0.18, 0.115], [0.4, 0.15], [0.6, 0.175], [0.75, 0.17]],
        ([angle, reach], k) => [0, 0.002 + angle * 0.03 * (1 - k) + Math.sin(angle) * reach * k, 0.275 + Math.cos(angle) * reach * k]))
    parts.push(fin([[0, 0.02], [0.12, 0.062], [0.3, 0.066], [0.55, 0.045], [0.8, 0.03], [1, 0.02]],
        ([place, reach], k) => [0, 0.062 - 0.03 * place ** 2 + reach * k, -0.13 + place * 0.24 + reach * k * 0.6]))
    for (const side of [-1, 1]) {
        parts.push(fin([[0.35, 0.1], [0.6, 0.12], [0.9, 0.115], [1.2, 0.09], [1.5, 0.06]],
            ([angle, reach], k) => [side * (0.045 + Math.cos(angle) * reach * k), -0.034 - 0.022 * k, -0.17 + 0.03 * angle * (1 - k) + Math.sin(angle) * reach * k]))
        parts.push(fin([[0.6, 0.05], [0.9, 0.06], [1.2, 0.055], [1.5, 0.04]],
            ([angle, reach], k) => [side * (0.034 + Math.cos(angle) * reach * k), -0.042 - 0.012 * k, 0.05 + 0.02 * angle * (1 - k) + Math.sin(angle) * reach * k]))
        parts.push(bead([side * 0.041, 0.012, -0.255], 0.0072, '#0c0a0c'))
    }
    return whole(parts)
}

// Koi skin, bending as it swims: `swim` is (where in its beat, how hard, how
// far its body curves into a turn). A wave runs down the body, small at the
// head and widest at the tail.
export function koiMaterial(parameters = {}) {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, side: THREE.DoubleSide, ...parameters })
    material.userData.swim = { value: new THREE.Vector3() }
    material.userData.movesOnly = true
    material.onBeforeCompile = shader => {
        shader.uniforms.swim = material.userData.swim
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 swim;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
float koiAlong = clamp((position.z + 0.3) / 0.74, 0.0, 1.0);
transformed.x += (0.012 + 0.085 * koiAlong * koiAlong) * swim.y * sin(swim.x - koiAlong * 4.0) + swim.z * (koiAlong - 0.3) * (koiAlong - 0.3) * 0.32;
// The side fins row a little with the beat.
transformed.y += sin(swim.x * 0.5) * 0.12 * max(0.0, abs(position.x) - 0.06) * (0.4 + swim.y);`)
    }
    material.customProgramCacheKey = () => 'zen-koi'
    return material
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

