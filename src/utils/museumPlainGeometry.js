import * as THREE from 'three'

// Geometry made and joined in plain arithmetic. The page builds thousands of
// little boxes and turnings before the start screen; three's own helpers go
// through a vector object for every corner of every one of them, which takes
// five to ten times as long. The results are the same numbers.

const flat = attribute => attribute.array instanceof Float32Array && !attribute.isInterleavedBufferAttribute

// Several geometries as one, unindexed: each is [geometry, matrix] (the matrix
// may be left out). They must all have the attributes of the first; groups are
// dropped. Returns null, like three's merge, if they do not match.
export function joinGeometries(parts) {
    if (!parts.length) return null
    const names = Object.keys(parts[0][0].attributes)
    let total = 0
    for (const [geometry] of parts) {
        for (const name of names) if (!geometry.attributes[name] || !flat(geometry.attributes[name])) return null
        total += geometry.index ? geometry.index.count : geometry.attributes.position.count
    }
    const joined = new THREE.BufferGeometry()
    for (const name of names) {
        const size = parts[0][0].attributes[name].itemSize
        const out = new Float32Array(total * size)
        let at = 0
        for (const [geometry, matrix] of parts) {
            const from = geometry.attributes[name].array
            const index = geometry.index?.array
            const start = at
            if (!index) {
                out.set(from, at)
                at += from.length
            } else if (size === 3) {
                for (let step = 0; step < index.length; step += 1, at += 3) {
                    const corner = index[step] * 3
                    out[at] = from[corner]
                    out[at + 1] = from[corner + 1]
                    out[at + 2] = from[corner + 2]
                }
            } else {
                for (let step = 0; step < index.length; step += 1) for (let axis = 0; axis < size; axis += 1, at += 1) out[at] = from[index[step] * size + axis]
            }
            if (matrix && name === 'position') placePoints(out, start, at, matrix.elements)
            else if (matrix && name === 'normal') turnNormals(out, start, at, matrix)
        }
        joined.setAttribute(name, new THREE.BufferAttribute(out, size))
    }
    return joined
}

// The box and the ball round a geometry, as three works them out.
export function boundGeometry(geometry) {
    const at = geometry.attributes.position.array
    let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    for (let corner = 0; corner < at.length; corner += 3) {
        const x = at[corner]
        const y = at[corner + 1]
        const z = at[corner + 2]
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
        if (z < z0) z0 = z
        if (z > z1) z1 = z
    }
    const [cx, cy, cz] = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]
    let farthest = 0
    for (let corner = 0; corner < at.length; corner += 3) {
        const x = at[corner] - cx
        const y = at[corner + 1] - cy
        const z = at[corner + 2] - cz
        const away = x * x + y * y + z * z
        if (away > farthest) farthest = away
    }
    geometry.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1))
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.sqrt(farthest))
    return geometry
}

export function placePoints(array, start, end, m) {
    for (let at = start; at < end; at += 3) {
        const [x, y, z] = [array[at], array[at + 1], array[at + 2]]
        array[at] = m[0] * x + m[4] * y + m[8] * z + m[12]
        array[at + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]
        array[at + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]
    }
}
const NORMAL = new THREE.Matrix3()
export function turnNormals(array, start, end, matrix) {
    const n = NORMAL.getNormalMatrix(matrix).elements
    for (let at = start; at < end; at += 3) {
        const [a, b, c] = [array[at], array[at + 1], array[at + 2]]
        const x = n[0] * a + n[3] * b + n[6] * c
        const y = n[1] * a + n[4] * b + n[7] * c
        const z = n[2] * a + n[5] * b + n[8] * c
        const long = Math.sqrt(x * x + y * y + z * z) || 1
        array[at] = x / long
        array[at + 1] = y / long
        array[at + 2] = z / long
    }
}

// three's RoundedBoxGeometry. Where a corner lies on its rounding, and which
// way it faces, is the same for every size: that is worked out once for each
// number of `segments`, and a box of any size is then a few sums per corner.
const roundings = new Map()
// Per face: what the two texture directions run along, and which of them backwards.
const FACES = [[2, 1, false, true], [2, 1, true, true], [0, 2, true, false], [0, 2, true, true], [0, 1, true, true], [0, 1, false, true]]
function rounding(segments) {
    if (roundings.has(segments)) return roundings.get(segments)
    const lines = segments * 2 + 1
    const box = new THREE.BoxGeometry(1, 1, 1, lines, lines, lines).toNonIndexed()
    const at = box.getAttribute('position').array
    const count = at.length / 3
    const signs = new Float32Array(count * 3)
    const normals = new Float32Array(count * 3)
    // How far round its arc a corner is (0 at the edge of the face), and on which side.
    const arcs = new Float32Array(count * 2)
    const far = new Uint8Array(count * 2)
    const half = 0.5 / lines
    for (let corner = 0; corner < count; corner += 1) {
        const n = [0, 1, 2].map(axis => { const value = at[corner * 3 + axis]; signs[corner * 3 + axis] = Math.sign(value); return value - Math.sign(value) * half })
        const long = Math.hypot(...n) || 1
        for (let axis = 0; axis < 3; axis += 1) n[axis] /= long
        normals.set(n, corner * 3)
        const face = Math.floor(corner / (count / 6))
        const facing = face >> 1
        const way = face % 2 ? -1 : 1
        for (let direction = 0; direction < 2; direction += 1) {
            const axis = FACES[face][direction]
            const length = Math.hypot(n[axis], n[facing]) || 1
            const angle = Math.acos(Math.min(1, Math.max(-1, n[facing] * way / length)))
            arcs[corner * 2 + direction] = 1 - angle / (Math.PI / 4)
            far[corner * 2 + direction] = n[axis] / length > 0 ? 0 : 1
        }
    }
    box.dispose()
    const made = { count, signs, normals, arcs, far }
    roundings.set(segments, made)
    return made
}

export function createMuseumRoundedBox(width = 1, height = 1, depth = 1, segments = 2, radius = 0.1) {
    const round = Math.min(width / 2, height / 2, depth / 2, radius)
    const { count, signs, normals, arcs, far } = rounding(segments)
    const size = [width, height, depth]
    const positions = new Float32Array(count * 3)
    for (let axis = 0; axis < 3; axis += 1) {
        const reach = size[axis] / 2 - round
        for (let at = axis; at < positions.length; at += 3) positions[at] = reach * signs[at] + normals[at] * round
    }
    const uvs = new Float32Array(count * 2)
    const arc = Math.PI * round / 2
    for (let face = 0; face < 6; face += 1) {
        for (let direction = 0; direction < 2; direction += 1) {
            const middle = Math.max(size[FACES[face][direction]] - 2 * round, 0)
            const share = 0.5 * arc / (arc + middle)
            const long = middle / (arc + middle)
            const backwards = FACES[face][direction + 2]
            for (let corner = face * count / 6; corner < (face + 1) * count / 6; corner += 1) {
                const at = corner * 2 + direction
                const value = far[at] ? long + share + share * (1 - arcs[at]) : arcs[at] * share
                uvs[at] = backwards ? 1 - value : value
            }
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals.slice(), 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
    return geometry
}
