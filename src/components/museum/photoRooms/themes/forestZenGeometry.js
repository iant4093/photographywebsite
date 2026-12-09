import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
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

// A board or beam with softened edges.
export const board = (width, height, depth, radius = 0.012, segments = 2) =>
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
    let size = max
    const room = width * (1 - margin * 2)
    for (; size > 8; size -= 1) {
        context.font = `${weight} ${size}px ${family}`
        if (context.measureText(text).width <= room && size <= height * (1 - margin * 2)) break
    }
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(text, x + width / 2, y + height / 2 + size * 0.06)
    return { size, width: context.measureText(text).width, room }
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
