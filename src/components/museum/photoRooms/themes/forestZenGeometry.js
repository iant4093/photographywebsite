import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

// Geometry helpers for Firefly Glade and the Moon Garden: merged, vertex-
// coloured parts (each remembering where it sits and what it belongs to, so
// a merged mesh can still be checked piece by piece), rounded boards,
// tapering tubes and text that is fitted to the board it is painted on.

const scratch = { color: new THREE.Color(), point: new THREE.Vector3(), normal: new THREE.Vector3() }

// What the parts built next belong to (an asset's name).
let currentLabel = 'part'
export function asset(label) {
    currentLabel = label
}

// A piece of a merged mesh: placed by `matrix`, then coloured per vertex in
// world space (`shade(color, point, normal)`), non-indexed.
export function part(geometry, matrix, color = '#ffffff', shade = null) {
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox
    const result = geometry.index ? geometry.toNonIndexed() : geometry.clone()
    geometry.dispose()
    if (matrix) result.applyMatrix4(matrix)
    const position = result.getAttribute('position')
    const normal = result.getAttribute('normal')
    const colors = new Float32Array(position.count * 3)
    const base = new THREE.Color(color)
    for (let index = 0; index < position.count; index += 1) {
        scratch.color.copy(base)
        if (shade) shade(scratch.color, scratch.point.fromBufferAttribute(position, index), scratch.normal.fromBufferAttribute(normal, index))
        colors[index * 3] = scratch.color.r
        colors[index * 3 + 1] = scratch.color.g
        colors[index * 3 + 2] = scratch.color.b
    }
    result.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    for (const name of Object.keys(result.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) result.deleteAttribute(name)
    if (!result.getAttribute('uv')) result.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(position.count * 2), 2))
    result.userData.part = { label: currentLabel, min: min.toArray(), max: max.toArray(), matrix: matrix ? matrix.elements.slice() : new THREE.Matrix4().elements }
    return result
}

export function merge(parts) {
    const geometry = mergeGeometries(parts, false)
    // Where each part's vertices sit in the merged mesh (for checks).
    let start = 0
    geometry.userData.parts = parts.map(item => {
        const count = item.getAttribute('position').count
        const entry = item.userData.part && { ...item.userData.part, start, count }
        start += count
        return entry
    }).filter(Boolean)
    parts.forEach(item => item.dispose())
    return geometry
}

export const compose = (position, rotation = [0, 0, 0], scale = 1) => new THREE.Matrix4().compose(new THREE.Vector3(...position),
    rotation instanceof THREE.Quaternion ? rotation : new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...(Array.isArray(scale) ? scale : [scale, scale, scale])))

// Static pieces that share a material, merged into one mesh: each is
// [geometry, position, rotation?, scale?, parent matrix?].
export const bake = pieces => merge(pieces.map(([geometry, position, rotation, scale, parent]) =>
    part(geometry, parent ? parent.clone().multiply(compose(position, rotation, scale)) : compose(position, rotation, scale))))

// A board or beam with softened edges (a two-step bevel: on a radius of a
// centimetre or two, more steps change nothing you can see).
export const board = (width, height, depth, radius = 0.012, segments = radius > 0.025 ? 2 : 1) =>
    new RoundedBoxGeometry(width, height, depth, segments, Math.min(radius, width / 2.01, height / 2.01, depth / 2.01))

// A tube along `curve` whose radius follows `radius(t)` (t 0..1 along it),
// capped at the far end. Uses the curve's Frenet frames.
export function taperedTube(curve, segments, radius, radial = 8, { cap = true, wobble = null } = {}) {
    const frames = curve.computeFrenetFrames(segments, false)
    const positions = []
    const normals = []
    const uvs = []
    const indices = []
    const point = new THREE.Vector3()
    const normal = new THREE.Vector3()
    for (let i = 0; i <= segments; i += 1) {
        const t = i / segments
        curve.getPointAt(t, point)
        const r = radius(t)
        for (let j = 0; j <= radial; j += 1) {
            const a = j / radial * Math.PI * 2
            const sin = Math.sin(a)
            const cos = -Math.cos(a)
            normal.set(0, 0, 0).addScaledVector(frames.normals[i], cos).addScaledVector(frames.binormals[i], sin).normalize()
            const k = wobble ? wobble(t, a) : 1
            positions.push(point.x + normal.x * r * k, point.y + normal.y * r * k, point.z + normal.z * r * k)
            normals.push(normal.x, normal.y, normal.z)
            uvs.push(j / radial, t * curve.getLength())
        }
    }
    for (let i = 0; i < segments; i += 1) for (let j = 0; j < radial; j += 1) {
        const a = i * (radial + 1) + j
        const b = a + radial + 1
        indices.push(a, b, a + 1, b, b + 1, a + 1)
    }
    if (cap) {
        const centre = positions.length / 3
        curve.getPointAt(1, point)
        const tangent = frames.tangents[segments]
        positions.push(point.x, point.y, point.z)
        normals.push(tangent.x, tangent.y, tangent.z)
        uvs.push(0.5, 0.5)
        for (let j = 0; j < radial; j += 1) indices.push(segments * (radial + 1) + j, segments * (radial + 1) + j + 1, centre)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setIndex(indices)
    return geometry
}

// Draws `text` centred in the box (x, y, width, height), shrinking the font
// until it fits with a margin. Returns the size used and the width it took.
export function fitText(context, text, { x, y, width, height, weight = 600, family = 'Georgia, serif', max = 60, margin = 0.08 }) {
    const room = width * (1 - margin * 2)
    const measure = size => {
        context.font = `${weight} ${size}px ${family}`
        return context.measureText(text).width
    }
    // The largest whole size that fits: width grows with size, so guess from
    // one measure and step from there (a font change costs a parse).
    const top = Math.min(max, Math.floor(height * (1 - margin * 2)))
    let size = top > 8 ? Math.min(top, Math.floor(top * room / measure(top))) : 8
    while (size > 8 && measure(size) > room) size -= 1
    while (size >= 8 && size < top && measure(size + 1) <= room) size += 1
    measure(Math.max(size, 9))
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(text, x + width / 2, y + height / 2 + size * 0.06)
    return { size, width: context.measureText(text).width, room }
}

// A stone on the ground without the faces under it: once scaled by `scale`,
// faces pointing down more steeply than `limit` are only ever seen from
// behind from a visitor's eye height (and culled), so they are dropped.
export function underside(geometry, scale = [1.3, 0.7, 1], limit = -0.85) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry
    const position = flat.getAttribute('position')
    const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3())
    const size = new THREE.Vector3(...scale)
    const keep = []
    for (let face = 0; face < position.count; face += 3) {
        a.fromBufferAttribute(position, face).multiply(size)
        b.fromBufferAttribute(position, face + 1).multiply(size).sub(a)
        c.fromBufferAttribute(position, face + 2).multiply(size).sub(a)
        if (b.cross(c).normalize().y >= limit) keep.push(face, face + 1, face + 2)
    }
    const result = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(flat.attributes)) {
        const { itemSize, array } = attribute
        const out = new Float32Array(keep.length * itemSize)
        keep.forEach((vertex, index) => out.set(array.subarray(vertex * itemSize, vertex * itemSize + itemSize), index * itemSize))
        result.setAttribute(name, new THREE.BufferAttribute(out, itemSize))
    }
    if (flat !== geometry) flat.dispose()
    geometry.dispose()
    return result
}

// Points inside an obstacle's footprint (grown by `pad`), for keeping
// ground cover out from under furniture, logs and rocks.
export function inFootprint(obstacle, x, z, pad = 0) {
    const [ox, , oz] = obstacle.position
    const [w, , d] = obstacle.size
    const r = obstacle.rotationY ?? 0
    const dx = x - ox
    const dz = z - oz
    const u = dx * Math.cos(r) - dz * Math.sin(r)
    const v = dx * Math.sin(r) + dz * Math.cos(r)
    return Math.abs(u) < w / 2 + pad && Math.abs(v) < d / 2 + pad
}

// A shaped rock (kit's rockGeometry is flat-shaded, which reads as low-poly
// plastic up close): welded, roughened along its normals by a few octaves of
// ridged noise (strata, chips), then smooth-shaded.
// `shape(point, normal)` (optional) moves each welded point further.
export function craggy(geometry, seed = 1, amount = 0.06, shape = null) {
    geometry.deleteAttribute('normal')
    geometry.deleteAttribute('uv')
    const welded = mergeVertices(geometry, 1e-4)
    geometry.dispose()
    welded.computeVertexNormals()
    const position = welded.getAttribute('position')
    const normal = welded.getAttribute('normal')
    const p = new THREE.Vector3()
    for (let index = 0; index < position.count; index += 1) {
        p.fromBufferAttribute(position, index)
        const strata = Math.abs(Math.sin(p.y * 4 + Math.sin(p.x * 2.1 + seed) * 1.4)) * 0.15
        const chips = Math.sin(p.x * 4.3 + seed) * Math.sin(p.y * 3.9 + seed * 1.7) * Math.sin(p.z * 4.6 - seed) + 0.5 * Math.sin(p.x * 9.7 - p.z * 3.1 + seed) * Math.sin(p.y * 8.3 + p.z * 6.7)
        const push = (strata + chips) * amount
        position.setXYZ(index, p.x + normal.getX(index) * push, p.y + normal.getY(index) * push, p.z + normal.getZ(index) * push)
        if (shape) shape(p.fromBufferAttribute(position, index), scratch.normal.fromBufferAttribute(normal, index), position, index)
    }
    welded.computeVertexNormals()
    // Planar UVs, each triangle projected along its own main axis (a
    // per-vertex choice smears the texture into bands across the switch).
    const flat = welded.toNonIndexed()
    welded.dispose()
    const at = flat.getAttribute('position')
    const uv = new Float32Array(at.count * 2)
    const [a, b, c, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
    for (let face = 0; face < at.count; face += 3) {
        a.fromBufferAttribute(at, face); b.fromBufferAttribute(at, face + 1); c.fromBufferAttribute(at, face + 2)
        n.crossVectors(b.sub(a), c.sub(a))
        const axis = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)]
        const facing = axis.indexOf(Math.max(...axis))
        for (let corner = face; corner < face + 3; corner += 1) {
            uv[corner * 2] = facing === 0 ? at.getZ(corner) : at.getX(corner)
            uv[corner * 2 + 1] = facing === 1 ? at.getZ(corner) : at.getY(corner)
        }
    }
    flat.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    return flat
}

// Foliage stirring in a breeze (instanced cards): tips move, roots stay.
// `speed` [x, z] in radians a second; one program per room (`key`), the
// amount a uniform.
export function swaying(material, amount, key, [sx, sz]) {
    material.onBeforeCompile = shader => {
        shader.uniforms.time = { value: 0 }
        shader.uniforms.swayAmount = { value: amount }
        material.userData.shader = shader
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float time;\nuniform float swayAmount;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
vec3 swayRoot = instanceMatrix[3].xyz;
float swayPhase = swayRoot.x * 0.37 + swayRoot.z * 0.29;
float swayLift = max(position.y, 0.0) + 0.5;
transformed.x += sin(time * ${sx.toFixed(2)} + swayPhase) * swayAmount * swayLift;
transformed.z += cos(time * ${sz.toFixed(2)} + swayPhase * 1.3) * swayAmount * 0.7 * swayLift;
#endif`)
    }
    material.customProgramCacheKey = () => key
    return material
}

// Keeps the time of those materials' shaders (once compiled) running.
const setShaderTime = (material, time) => {
    const uniform = material.userData.shader?.uniforms.time
    if (uniform) uniform.value = time
}
export function useShaderTime(materials) {
    useFrame(({ clock }) => materials.forEach(material => setShaderTime(material, clock.elapsedTime)))
}

export const pick = (random, list) => list[Math.floor(random() * list.length)]
