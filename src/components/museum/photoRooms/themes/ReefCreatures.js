import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, seeded } from '../kit'

// The reef's animals (see ReefSwimmers): their bodies, built nose along +z,
// and the one material that swims them all. Every vertex carries `flex`: how
// far it moves sideways (x) and up (y) at full stroke, and how late in the
// beat (z), so a wave runs down a fish's body, out along a ray's wings or
// from a turtle's shoulder to its flipper tip. Each animal's `swim` (phase,
// sideways stroke, upward stroke, bend into a turn) is set as it goes.

const C = hex => new THREE.Color(hex)
const { lerp, smoothstep, clamp } = THREE.MathUtils

// (`tide`: how brightly the glowing plankton light up whatever swims through them.)
const uniforms = { time: { value: 0 }, light: { value: 1 }, tide: { value: 0 } }
export const swimmerLight = uniforms

let material = null
export function swimmerMaterial() {
    if (material) return material
    material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.08, side: THREE.DoubleSide })
    material.onBeforeCompile = shader => {
        shader.uniforms.swimTime = uniforms.time
        shader.uniforms.swimLight = uniforms.light
        shader.uniforms.swimTide = uniforms.tide
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec3 flex; attribute vec4 swim; varying vec3 vSwim;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
float swimWave = sin(swim.x - flex.z);
transformed.x += flex.x * swim.y * swimWave + swim.w * position.z * abs(position.z);
transformed.y += flex.y * swim.z * swimWave;
// A limb swung up or down reaches less far out.
transformed.x *= 1.0 - 0.1 * abs(flex.y * swim.z * swimWave);`)
            .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSwim = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nuniform float swimTime; uniform float swimLight; uniform float swimTide; varying vec3 vSwim;\n${GLSL_NOISE}`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
// The light the surface nets together slides over every back; the sea lights the rest.
vec3 swimFace = inverseTransformDirection(normal, viewMatrix);
vec2 swimAt = vSwim.xz * 1.5 + vSwim.y * 0.4 + 0.5 * vec2(kitNoise(vec3(vSwim.xz * 1.1, swimTime * 0.4)), kitNoise(vec3(vSwim.xz * 1.1 + 6.0, swimTime * 0.4)));
float swimNet = pow(1.0 - abs(kitNoise(vec3(swimAt * 1.6, swimTime * 0.55)) * 2.0 - 1.0), 6.0);
totalEmissiveRadiance += diffuseColor.rgb * (vec3(0.1, 0.15, 0.17) + vec3(0.05, 0.12, 0.13) * (0.5 + 0.5 * swimFace.y)) * (0.45 + 0.55 * swimLight);
totalEmissiveRadiance += (diffuseColor.rgb * 0.8 + 0.12) * vec3(0.5, 0.95, 1.0) * swimNet * max(swimFace.y, 0.0) * swimLight * 0.5;
float swimEdge = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);
totalEmissiveRadiance += vec3(0.05, 0.75, 0.8) * swimTide * (swimEdge * 0.9 + 1.6 * step(0.8, kitNoise(vSwim * 17.0 + swimTime * 0.8)));`)
    }
    material.customProgramCacheKey = () => 'reef-swimmer-2'
    return material
}

// ------------------------------------------------------------ building blocks

// A skin over a grid of points: `at(u, v)` gives { p: [x, y, z], c: Color, f: [side, up, lag] }.
// Smooth, wrapped round v when `closed`.
function skin(rows, columns, at, closed = false) {
    const position = []
    const color = []
    const flex = []
    const index = []
    for (let row = 0; row <= rows; row += 1) for (let column = 0; column <= columns; column += 1) {
        const { p, c, f = [0, 0, 0] } = at(row / rows, column / columns)
        position.push(...p)
        color.push(c.r, c.g, c.b)
        flex.push(...f)
        if (row < rows && column < columns) {
            const i = row * (columns + 1) + column
            index.push(i, i + 1, i + columns + 1, i + 1, i + columns + 2, i + columns + 1)
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
    geometry.setAttribute('flex', new THREE.Float32BufferAttribute(flex, 3))
    geometry.setIndex(index)
    geometry.computeVertexNormals()
    if (closed) {
        // One normal across the join.
        const normal = geometry.getAttribute('normal')
        for (let row = 0; row <= rows; row += 1) {
            const a = row * (columns + 1)
            const b = a + columns
            const n = new THREE.Vector3(normal.getX(a) + normal.getX(b), normal.getY(a) + normal.getY(b), normal.getZ(a) + normal.getZ(b)).normalize()
            normal.setXYZ(a, n.x, n.y, n.z)
            normal.setXYZ(b, n.x, n.y, n.z)
        }
    }
    return geometry
}

// A ready-made shape given one colour (or `(x, y, z) => Color`) and flex.
function part(geometry, colour, flexAt = () => [0, 0, 0]) {
    const position = geometry.getAttribute('position')
    const colours = []
    const flex = []
    for (let index = 0; index < position.count; index += 1) {
        const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
        const c = typeof colour === 'function' ? colour(x, y, z) : colour
        colours.push(c.r, c.g, c.b)
        flex.push(...flexAt(x, y, z))
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    geometry.setAttribute('flex', new THREE.Float32BufferAttribute(flex, 3))
    geometry.deleteAttribute('uv')
    return geometry
}
const join = parts => {
    const merged = mergeGeometries(parts, false)
    parts.forEach(item => item.dispose())
    return merged
}
const ball = (r, [x, y, z], [sx, sy, sz] = [1, 1, 1], detail = [10, 7]) => new THREE.SphereGeometry(r, ...detail).scale(sx, sy, sz).translate(x, y, z)

// -------------------------------------------------------------------- fish

// Half the length of the body from nose to tail root is 0.25 m; a species
// sets its depth, girth, fins and paint. The wave grows from the gills back.
const fishFlex = z => [0.012 + 0.085 * smoothstep(-z, -0.12, 0.34) ** 1.6, 0, (0.25 - z) * 8]
// `far`: one of a school out beyond the glass, never nearer than a few metres:
// the same fish, in two thirds of the triangles.
function fishGeometry({ depth, girth, tail = 0.13, fork = 0.6, dorsal = 0.07, trail = 0, paint, fin, far = false }) {
    // t from nose (0) to tail root (1).
    const height = t => depth * (Math.sin(Math.PI * Math.min(1, t * 0.94 + 0.03) ** 0.72) ** 0.85 * (1 - 0.12 * t) + 0.14 * t)
    const at = t => 0.25 - 0.5 * t
    const girthAt = t => girth * Math.sin(Math.PI * Math.min(1, t * 0.95 + 0.05) ** 0.6) ** 0.8 + 0.004
    const body = skin(far ? 10 : 13, far ? 6 : 8, (t, v) => {
        const a = v * Math.PI * 2
        const h = height(t)
        const w = girthAt(t)
        const y = Math.cos(a) * h * (Math.cos(a) < 0 ? 0.92 : 1)
        const z = at(t)
        return { p: [Math.sin(a) * w, y, z], c: paint(t, y / depth), f: fishFlex(z) }
    }, true)
    const flat = (rows, columns, shape, colour) => skin(rows, columns, (u, v) => {
        const [y, z] = shape(u, v)
        return { p: [0, y, z], c: colour(u, v), f: fishFlex(z) }
    })
    const tint = (shade, k) => shade.clone().multiplyScalar(k)
    const parts = [body,
        // The tail, forked, its rays showing.
        flat(far ? 1 : 2, 6, (u, v) => {
            const s = v * 2 - 1
            const reach = tail * (0.45 + (1 - 0.45) * Math.abs(s) ** (0.6 + fork))
            return [s * lerp(0.022, tail * 0.92, u ** 0.8), -0.24 - reach * u]
        }, (u, v) => tint(fin, 0.7 + 0.35 * Math.abs(Math.sin(v * 25)) + 0.1 * u)),
        // Dorsal and anal fins swept back along the body.
        flat(1, 7, (u, v) => {
            const t = 0.24 + 0.6 * v
            return [height(t) * 0.94 + u * (dorsal * Math.sin(Math.PI * (0.12 + 0.8 * v)) ** 0.6), at(t) - u * 0.05]
        }, (u, v) => tint(fin, 0.65 + 0.35 * Math.abs(Math.sin(v * 30)) + 0.15 * u)),
        flat(1, 4, (u, v) => {
            const t = 0.56 + 0.3 * v
            return [-height(t) * 0.9 - u * dorsal * 0.75 * Math.sin(Math.PI * (0.2 + 0.7 * v)), at(t) - u * 0.05]
        }, (u, v) => tint(fin, 0.65 + 0.35 * Math.abs(Math.sin(v * 20))))]
    // A streamer from the front of the back fin, trailing up and over the tail.
    if (trail) parts.push(skin(8, 1, (u, v) => {
        const z = at(0.36) - trail * 1.5 * u ** 1.6 - (v - 0.5) * 0.05 * (1 - u) ** 0.8
        return { p: [0, height(0.36) + trail * Math.sin(u * 2.1), z], c: tint(fin, 1), f: [0.03 + 0.12 * u, 0, (0.25 - z) * 8] }
    }))
    const eye = girthAt(0.13) * 0.93
    for (const side of [-1, 1]) {
        // Paired fins that scull, out of step with the tail.
        parts.push(skin(1, 2, (u, v) => ({ p: [side * (girth * 0.86 + u * 0.05), -depth * 0.22 - u * 0.028 + (v - 0.5) * 0.012, 0.085 - u * 0.07 - (v - 0.5) * 0.05 * (0.3 + u)], c: tint(fin, 1.05), f: [0.02, u * 0.05, 2.2 + side * 0.6] })))
        parts.push(part(ball(0.0135 + depth * 0.03, [side * (eye - 0.004), height(0.13) * 0.26, 0.185], [0.6, 1, 1], far ? [5, 3] : [6, 4]), C('#f4f0dc')))
        parts.push(part(ball(0.0095 + depth * 0.02, [side * (eye + 0.0025), height(0.13) * 0.26, 0.187], [0.6, 1, 1], far ? [4, 2] : [5, 3]), C('#050608')))
    }
    return join(parts.map(item => item.toNonIndexed()))
}

const mix = (a, b, t) => C(a).lerp(C(b), clamp(t, 0, 1))
const band = (t, at, wide) => smoothstep(-Math.abs(t - at), -wide, -wide * 0.7)
export const FISH = {
    // Anthias: flame orange, violet along the belly.
    anthias: far => fishGeometry({ far, depth: 0.082, girth: 0.036, tail: 0.15, fork: 1.4, dorsal: 0.05, trail: 0.03, fin: C('#ff8a3a'),
        paint: (t, y) => mix('#ff6a24', '#ffb04a', smoothstep(t, 0.1, 0.9)).lerp(C('#e05ab8'), smoothstep(-y, 0.15, 0.8) * 0.75) }),
    // Blue tang: deep blue with a black palette mark and a yellow tail.
    tang: far => fishGeometry({ far, depth: 0.115, girth: 0.034, tail: 0.11, fork: 0.35, dorsal: 0.045, fin: C('#ffd21e'),
        paint: (t, y) => {
            const mark = Math.max(band(y, 0.52, 0.2) * smoothstep(t, 0.28, 0.36) * smoothstep(-t, -0.95, -0.86), band(y, 0.0, 0.18) * smoothstep(t, 0.55, 0.65) * smoothstep(-t, -0.95, -0.86))
            return mix('#1450e8', '#2f8cff', smoothstep(-y, -0.4, 0.7)).lerp(C('#060a1c'), mark).lerp(C('#ffd21e'), smoothstep(t, 0.93, 0.98))
        } }),
    // Moorish idol: tall, banded black, white and yellow, a long trailing fin.
    idol: far => fishGeometry({ far, depth: 0.165, girth: 0.034, tail: 0.075, fork: 0.1, dorsal: 0.05, trail: 0.3, fin: C('#f4efdc'),
        paint: t => mix('#f6efd4', '#ffc400', smoothstep(t, 0.42, 0.6)).lerp(C('#0b0b10'), Math.max(band(t, 0.27, 0.12), band(t, 0.8, 0.085), band(t, 1.0, 0.03))).lerp(C('#ff8a2a'), band(t, 0.02, 0.05)) }),
    // Fusilier: a slim steel-blue torpedo with a yellow line.
    fusilier: far => fishGeometry({ far, depth: 0.062, girth: 0.036, tail: 0.13, fork: 1.2, dorsal: 0.03, fin: C('#7fb8d8'),
        paint: (t, y) => mix('#dff2f8', '#2f86c8', smoothstep(y, -0.15, 0.55)).lerp(C('#ffd23a'), band(y, 0.3, 0.17) * 0.95) }),
}
export const FAR_FISH = Object.fromEntries(Object.entries(FISH).map(([kind, build]) => [kind, () => build(true)]))

// --------------------------------------------------------------- manta ray

// 5 m from tip to tip: a thick diamond of a body drawn out into wings,
// near black above with pale shoulders, white and spotted beneath, horns
// either side of a wide mouth, a whip of a tail.
export function mantaGeometry() {
    const span = 2.55
    const spots = Array.from({ length: 11 }, (_, index) => [Math.sin(index * 2.4) * 0.55, Math.cos(index * 3.1) * 0.55 - 0.2, 0.05 + 0.05 * Math.abs(Math.sin(index * 5))])
    const wing = (side, face) => skin(18, 9, (s, c) => {
        const x = s * span
        const lead = 0.86 - 0.1 * Math.exp(-s * 14) - 0.95 * s ** 1.25
        const trail = -0.82 + 0.62 * s ** 0.75 * (1 - s) - 0.05 * s - 0.2 * s ** 3
        const z = lerp(lead, trail, c)
        const thick = (0.3 * Math.exp(-((s / 0.2) ** 2)) + 0.12 * (1 - s) ** 1.5 + 0.012) * Math.sin(Math.PI * (c * 0.94 + 0.03)) ** 0.7
        const pale = smoothstep(-Math.hypot(x - 0.62, z - 0.42) * (1 + 0.3 * Math.sin(z * 9)), -0.46, -0.24) * 0.8
        let colour
        if (face > 0) colour = mix('#0e1820', '#26404e', smoothstep(s, 0.05, 0.9)).lerp(C('#c8dce2'), pale)
        else {
            colour = mix('#f3f7f6', '#76909a', smoothstep(s, 0.55, 1)).lerp(C('#30424c'), smoothstep(c, 0.86, 1) * smoothstep(s, 0.25, 0.6))
            for (const [sx, sz, r] of spots) if (Math.hypot(side * x - sx, z - sz) < r) colour.set('#1a2830')
            // Gill slits.
            if (s > 0.06 && s < 0.16 && c > 0.22 && c < 0.6 && Math.sin(c * 85) > 0.35) colour.multiplyScalar(0.35)
        }
        return { p: [side * x, face * thick * (face > 0 ? 1 : 0.62), z], c: colour, f: [0, 1.15 * s ** 1.75, 1.35 * s + c * 0.5] }
    })
    const parts = [1, -1].flatMap(side => [wing(side, 1), wing(side, -1),
        // The horns, rolled forward either side of the mouth.
        skin(6, 5, (u, v) => ({ p: [side * (0.34 + 0.05 * Math.sin(u * 3) + 0.045 * Math.cos(v * Math.PI * 2) * (1 - u * 0.6)), -0.03 - 0.12 * u + 0.09 * Math.sin(v * Math.PI * 2) * (1 - u * 0.5), 0.78 + 0.42 * u],
            c: mix('#13202a', '#dfe8ea', smoothstep(-Math.sin(v * Math.PI * 2), 0, 0.6)), f: [0.02 * u, 0.03 * u, 1] })),
        part(ball(0.05, [side * 0.47, 0.02, 0.66], [1, 1, 1], [8, 6]), C('#05080a'))])
    parts.push(skin(10, 5, (u, v) => ({ p: [0.028 * (1 - u * 0.85) * Math.cos(v * Math.PI * 2), 0.03 + 0.028 * (1 - u * 0.85) * Math.sin(v * Math.PI * 2), -0.72 - 1.9 * u], c: C('#121d25'), f: [0.22 * u * u, 0.26 * u * u, 1.2 + u * 2.4] })))
    parts.push(part(new THREE.ConeGeometry(0.09, 0.16, 4).scale(0.25, 1, 1).translate(0, 0.12, -0.72), C('#121d25')))
    return join(parts.map(item => item.toNonIndexed()))
}

// ------------------------------------------------------------- sea turtle

export function turtleGeometry() {
    const random = seeded(12)
    // The great shield's plates: five down the spine, four either side, a rim of small ones.
    const plates = [...[0.72, 0.4, 0.04, -0.33, -0.68].map(z => [0, z]), ...[-1, 1].flatMap(side => [[0.5, 0.5], [0.58, 0.14], [0.55, -0.24], [0.42, -0.58]].map(([x, z]) => [side * x, z]))]
    const tones = plates.map(() => 0.8 + random() * 0.5)
    const outline = (a, r) => [Math.sin(a) * r * 0.62 * (1 + 0.05 * Math.cos(a)), Math.cos(a) * r * (Math.cos(a) > 0 ? 0.72 : 0.84)]
    const shell = skin(24, 72, (u, v) => {
        const r = u ** 0.85
        const [x, z] = outline(v * Math.PI * 2, r)
        const at = plates.map(([px, pz], index) => [Math.hypot((x / 0.62 - px) * 0.95, z / 0.78 - pz), index]).sort((p, q) => p[0] - q[0])
        const edge = at[1][0] - at[0][0]
        const rim = r > 0.88
        const seam = rim ? smoothstep(Math.abs(Math.sin(v * Math.PI * 24)), 0.12, 0.4) * smoothstep(r, 0.88, 0.91) : smoothstep(edge, 0.012, 0.05)
        // Each plate rayed amber on brown.
        const [px, pz] = plates[at[0][1]]
        const ray = 0.5 + 0.5 * Math.sin(Math.atan2(x / 0.62 - px, z / 0.78 - pz) * 9 + at[0][1] * 2)
        const colour = mix('#2c1a0a', rim ? '#a8803c' : '#c07a2a', (0.25 + 0.75 * ray) * smoothstep(at[0][0], 0.0, 0.22) * tones[at[0][1]]).multiplyScalar(0.3 + 0.85 * seam)
        return { p: [x, 0.215 * (1 - r ** 2.4) ** 0.75 + 0.02 * seam * (1 - r * 0.8) - 0.012 - (rim ? 0.02 : 0), z], c: colour }
    }, true)
    const under = skin(6, 24, (u, v) => {
        const [x, z] = outline(v * Math.PI * 2, u * 0.97)
        return { p: [x, -0.03 - 0.13 * (1 - u ** 3), z], c: mix('#e6d6a0', '#a88c58', smoothstep(Math.abs(Math.sin(z * 11)), 0.25, 0)) }
    }, true)
    // Skin: cream netting between dark scales.
    const scales = (x, y, z) => {
        const n = Math.sin(x * 47 + Math.sin(z * 23) * 2) * Math.sin(z * 41 + Math.sin(y * 31 + x * 19) * 2)
        return mix('#d8c890', '#46502c', smoothstep(n, -0.55, -0.1))
    }
    const parts = [shell, under,
        // Neck and head: a blunt beak, heavy brows.
        skin(16, 24, (u, v) => {
            const a = v * Math.PI * 2
            const r = 0.1 + 0.035 * smoothstep(u, 0.35, 0.6) - 0.115 * smoothstep(u, 0.72, 1) ** 1.5
            const z = 0.62 + 0.5 * u
            const [x, y] = [Math.sin(a) * r * 0.95, Math.cos(a) * r * (Math.cos(a) > 0 ? 0.95 : 0.8) + 0.02 + 0.045 * u]
            return { p: [x, y, z], c: scales(x * 1.6, y, z * 1.4).lerp(C('#6b5a34'), smoothstep(u, 0.86, 0.96)), f: [0.03 * u, 0.02 * u, 0.4] }
        }, true),
        ...[-1, 1].flatMap(side => [part(ball(0.026, [side * 0.098, 0.085, 0.99], [0.7, 1, 1], [8, 6]), C('#07090a')), part(ball(0.034, [side * 0.094, 0.1, 0.985], [0.7, 0.7, 1.1], [8, 5]), C('#5a5a34'))])]
    // A flipper from its shoulder: a tapering, swept blade, thicker along the
    // front edge, which leads the stroke while the back edge trails.
    const flipper = (side, [x0, z0], length, chord, sweep, up, lag) => skin(18, 12, (u, v) => {
        const a = v * Math.PI * 2
        const wide = chord * (0.55 + 0.75 * Math.sin(Math.PI * (0.12 + 0.62 * u))) * (1 - 0.72 * u ** 3)
        const front = Math.cos(a)
        const x = side * (x0 + u * length)
        const z = z0 - sweep * u ** 1.5 * length + front * wide
        const y = -0.03 + Math.sin(a) * (0.035 * (1 - u * 0.75)) * (0.7 + 0.3 * front)
        return { p: [x, y, z], c: scales(x * 1.3, 0, z * 1.3).lerp(C('#e8dca8'), smoothstep(-front, 0.75, 1) * 0.6), f: [0, up * u ** 1.35, lag + 0.55 * u + (1 - front) * 0.32 * u] }
    }, true)
    for (const side of [-1, 1]) parts.push(flipper(side, [0.38, 0.42], 0.98, 0.13, 0.62, 0.62, 0), flipper(side, [0.3, -0.52], 0.4, 0.12, 0.9, 0.16, 2.3))
    parts.push(part(new THREE.ConeGeometry(0.05, 0.16, 6).rotateX(-Math.PI / 2).translate(0, -0.04, -0.7), C('#8a8250')))
    return join(parts.map(item => item.toNonIndexed()))
}

// ------------------------------------------------------------- reef shark

// 2.2 m, grey over white, black at the fins' tips.
export function sharkGeometry() {
    const at = t => 1.1 - 1.95 * t
    const radius = t => 0.2 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.04) ** 0.72) ** 0.9 * (1 - 0.35 * t) + 0.022
    const flexAt = z => [0.02 + 0.34 * smoothstep(-z, -0.7, 1.15) ** 1.7, 0, (1.1 - z) * 1.9]
    const grey = C('#44596a')
    const body = skin(20, 14, (t, v) => {
        const a = v * Math.PI * 2
        const r = radius(t)
        const y = Math.cos(a) * r * (Math.cos(a) > 0 ? 1 : 0.8)
        const z = at(t)
        const colour = mix('#e9f0f0', '#3a4e5e', smoothstep(Math.cos(a) + 0.1 * Math.sin(t * 9), -0.12, 0.12))
        if (t > 0.86) colour.lerp(grey, smoothstep(t, 0.86, 0.94))
        if (t > 0.27 && t < 0.37 && Math.abs(Math.cos(a)) < 0.55 && Math.sin(t * 330) > 0.4) colour.multiplyScalar(0.45)
        if (t < 0.13 && t > 0.05 && Math.cos(a) < -0.55 && Math.cos(a) > -0.75) colour.set('#4a3038')
        return { p: [Math.sin(a) * r * 0.86, y, z], c: colour, f: flexAt(z) }
    }, true)
    const fin = (rows, shape) => skin(rows, 5, (u, v) => {
        const p = shape(u, v)
        return { p, c: grey.clone().lerp(C('#0c1216'), smoothstep(u, 0.72, 0.86)), f: flexAt(p[2]) }
    })
    const parts = [body,
        fin(6, (u, v) => [0, 0.17 + 0.33 * u, 0.22 - 0.27 * u - v * 0.36 * (1 - u * 0.82) - 0.05 * u * (1 - v)]),
        fin(4, (u, v) => [0, 0.075 + 0.09 * u, -0.52 - 0.09 * u - v * 0.13 * (1 - u * 0.7)]),
        fin(8, (u, v) => [0, 0.56 * u, -0.74 - 0.12 * u - 0.32 * u * u - v * (0.13 + 0.12 * Math.sin(Math.PI * (0.25 + 0.6 * u))) * (1 - u * 0.75)]),
        fin(6, (u, v) => [0, -0.29 * u, -0.74 - 0.1 * u - 0.12 * u * u - v * (0.13 + 0.05 * Math.sin(Math.PI * u)) * (1 - u * 0.75)])]
    for (const side of [-1, 1]) {
        parts.push(fin(7, (u, v) => [side * (0.14 + 0.52 * u), -0.07 - 0.13 * u, 0.42 - 0.34 * u - v * 0.28 * (1 - u * 0.75)]))
        parts.push(fin(4, (u, v) => [side * (0.07 + 0.16 * u), -0.1 - 0.04 * u, -0.3 - 0.1 * u - v * 0.13 * (1 - u * 0.6)]))
        parts.push(part(ball(0.019, [side * 0.118, 0.035, 0.85], [0.6, 1, 1], [8, 6]), C('#040506')))
    }
    return join(parts.map(item => item.toNonIndexed()))
}

// -------------------------------------------------------------- the whale

// A humpback 14 m long: long knobbled flippers, a grooved white throat, a
// small fin far back and broad flukes, its whole after-body in the stroke.
export function whaleGeometry() {
    const at = t => 7.2 - 13.4 * t
    const radius = t => 1.95 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.05) ** 0.72) ** 0.85 * (1 - 0.62 * t ** 1.6) + 0.1
    const flexAt = z => [0, 1.5 * smoothstep(-z, -1.5, 6.6) ** 1.6 + 0.1 * smoothstep(z, 2, 7), (7.2 - z) * 0.13]
    const body = skin(30, 26, (t, v) => {
        const a = v * Math.PI * 2
        const r = radius(t)
        const [c, s] = [Math.cos(a), Math.sin(a)]
        const throat = smoothstep(-c, 0.1, 0.5) * smoothstep(-t, -0.52, -0.42)
        const groove = throat * (0.5 + 0.5 * Math.sin(a * 34))
        const colour = mix('#1a2a36', '#3c5666', smoothstep(c, 0.2, 1) * 0.6).lerp(C('#d6e0e0'), throat * 0.9).multiplyScalar(1 - 0.55 * groove)
        // Barnacle scars and knobs over the head.
        const scar = Math.sin(t * 90 + s * 13) * Math.sin(a * 11 + t * 40)
        colour.lerp(C('#b8c4c2'), smoothstep(scar, 0.8, 0.95) * 0.65)
        const knob = t < 0.2 && c > 0.1 ? 0.09 * smoothstep(Math.sin(t * 95) * Math.sin(a * 9), 0.55, 0.95) : 0
        const z = at(t)
        return { p: [s * (r - 0.03 * groove + knob) * 0.98, c * (r - 0.03 * groove + knob) * (c < 0 ? 0.8 + 0.12 * throat : 0.74), z], c: colour, f: flexAt(z) }
    }, true)
    const sheet = (rows, columns, shape, colour) => skin(rows, columns, (u, v) => { const p = shape(u, v); return { p, c: colour(u, v), f: flexAt(p[2]) } })
    const parts = [body, sheet(3, 6, (u, v) => [0, 1.05 + 0.42 * u - 0.05 * v, -2.7 - 0.6 * u - v * 0.95 * (1 - u * 0.75)], () => C('#1c2c38'))]
    for (const side of [-1, 1]) {
        parts.push(skin(10, 5, (u, v) => ({ p: [side * u * 2.7, 0.05 + 0.06 * Math.sin(u * 3), -6.05 - 0.95 * u ** 1.5 - 0.12 * Math.sin(u * 26) * v * u - v * (0.95 * (1 - u) ** 0.7 + 0.04) + 0.3 * (1 - u)],
            c: mix('#1a2a36', '#33495a', u), f: [0, 1.5 + 0.35 * u, 1.75 + 0.35 * u + 0.25 * v] })))
        parts.push(skin(12, 7, (u, v) => {
            const a = v * Math.PI * 2
            const wide = 0.56 * (1 - 0.7 * u ** 1.6) * (1 + 0.08 * Math.sin(u * 30))
            return { p: [side * (1.45 + 3.5 * u), -0.75 - 0.6 * u + Math.sin(a) * 0.1 * (1 - 0.6 * u), 3.1 - 1.5 * u ** 1.3 + Math.cos(a) * wide],
                c: mix('#22333f', '#dce6e4', smoothstep(-Math.sin(a), -0.1, 0.4) * 0.85), f: [0, 0.75 * u ** 1.3, 0.9 + 0.7 * u] }
        }, true))
        parts.push(part(ball(0.085, [side * 1.62, -0.35, 4.3], [0.5, 1, 1], [8, 6]), C('#050709')))
    }
    return join(parts.map(item => item.toNonIndexed()))
}

// --------------------------------------------------------------- crabs

// Broad shell 24 cm across, eight jointed legs that step in turn, two claws
// held up in front, eyes on stalks. (It walks along its own x.)
export function crabGeometry() {
    const shellTone = (x, y, z) => mix('#8e2c14', '#e0743a', smoothstep(y, 0.05, 0.13)).lerp(C('#f2d0a0'), smoothstep(Math.sin(x * 70) * Math.sin(z * 80), 0.6, 0.85) * 0.6).lerp(C('#f0dcc0'), smoothstep(-y, -0.055, -0.03))
    const parts = [part(ball(1, [0, 0.085, 0], [0.12, 0.05, 0.085], [16, 9]), shellTone)]
    const tube = (points, r0, r1, colour, flex) => {
        const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, 'catmullrom', 0.1)
        const up = new THREE.Vector3()
        const across = new THREE.Vector3()
        return skin(6, 5, (u, v) => {
            const p = curve.getPoint(u)
            const along = curve.getTangent(u)
            across.set(0, 0, 1).cross(along).normalize()
            up.crossVectors(along, across)
            const r = lerp(r0, r1, u)
            const a = v * Math.PI * 2
            return { p: [p.x + (across.x * Math.cos(a) + up.x * Math.sin(a)) * r, p.y + (across.y * Math.cos(a) + up.y * Math.sin(a)) * r, p.z + (across.z * Math.cos(a) + up.z * Math.sin(a)) * r], c: colour(u), f: flex(u) }
        })
    }
    for (const side of [-1, 1]) {
        for (let leg = 0; leg < 4; leg += 1) {
            const z = 0.045 - leg * 0.036
            const fan = (1.4 - leg) * 0.05
            // Neighbouring legs step opposite, the two sides out of turn.
            const lag = (leg % 2) * Math.PI + (side > 0 ? 0 : 1.4)
            parts.push(tube([[side * 0.085, 0.07, z], [side * 0.165, 0.125, z + fan * 0.6], [side * 0.225, 0.06, z + fan], [side * 0.25, 0, z + fan * 1.2]], 0.014, 0.004,
                u => mix('#c2562a', '#f0c89a', Math.abs(Math.sin(u * 9))), u => [0.02 * u, 0.035 * u, lag]))
        }
        parts.push(tube([[side * 0.08, 0.075, 0.055], [side * 0.15, 0.09, 0.09], [side * 0.13, 0.11, 0.15]], 0.017, 0.014, () => C('#c2562a'), u => [0, 0.012 * u, 0.6]))
        const claw = u => mix('#d8602c', '#2a1410', smoothstep(u, 0.7, 1))
        parts.push(part(ball(1, [side * 0.118, 0.12, 0.175], [0.03, 0.028, 0.045], [10, 7]), C('#dd6a34'), () => [0, 0.014, 0.6]))
        for (const jaw of [-1, 1]) parts.push(tube([[side * 0.118 + jaw * 0.012, 0.122, 0.2], [side * 0.118 + jaw * 0.026, 0.126, 0.235], [side * 0.118 + jaw * 0.004, 0.126, 0.262]], 0.012, 0.003, claw, u => [jaw * 0.008 * u, 0.014, 0.6]))
        parts.push(tube([[side * 0.03, 0.11, 0.07], [side * 0.034, 0.14, 0.082], [side * 0.036, 0.152, 0.085]], 0.005, 0.005, () => C('#c2562a'), () => [0, 0, 0]))
        parts.push(part(ball(0.011, [side * 0.036, 0.158, 0.086], [1, 1, 1], [8, 6]), C('#080808')))
    }
    return join(parts.map(item => item.toNonIndexed()))
}
