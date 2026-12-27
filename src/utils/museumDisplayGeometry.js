import * as THREE from 'three'
import { MUSEUM_FINISH, museumFinishKind } from './museumGalleryFinish'
import { museumTouch } from './museumLayers'
import { createMuseumFigure } from './museumFigures'
import { placePoints, turnNormals } from './museumPlainGeometry'

const prototypes = new Map()

function contactPatch(round) {
    const positions = []
    const triangle = (a, b, c) => positions.push(a[0], 0, a[1], b[0], 0, b[1], c[0], 0, c[1])
    if (round) {
        for (let index = 0; index < 12; index += 1) {
            const a = index / 12 * Math.PI * 2
            const b = (index + 1) / 12 * Math.PI * 2
            triangle([0, 0], [Math.sin(a) * 0.5, Math.cos(a) * 0.5], [Math.sin(b) * 0.5, Math.cos(b) * 0.5])
        }
    } else {
        const outer = [[-0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0.5, -0.5]]
        const inner = outer.map(point => point.map(value => value * 0.64))
        triangle(inner[0], inner[1], inner[2])
        triangle(inner[0], inner[2], inner[3])
        for (let index = 0; index < 4; index += 1) {
            const next = (index + 1) % 4
            triangle(outer[index], outer[next], inner[index])
            triangle(inner[index], outer[next], inner[next])
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2))
    geometry.computeVertexNormals()
    return geometry
}

function chamferBox() {
    // A true bevel with 44 triangles, versus 108+ for a tessellated rounded box.
    // Broad flat faces and narrow bevels catch the existing gallery lighting.
    const positions = []
    const inset = 0.45
    const addFace = vertices => {
        const a = new THREE.Vector3(...vertices[0])
        const b = new THREE.Vector3(...vertices[1])
        const c = new THREE.Vector3(...vertices[2])
        const center = vertices.reduce((sum, point) => sum.add(new THREE.Vector3(...point)), new THREE.Vector3())
        if (new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).dot(center) < 0) vertices.reverse()
        for (let index = 1; index < vertices.length - 1; index += 1) positions.push(...vertices[0], ...vertices[index], ...vertices[index + 1])
    }
    for (let axis = 0; axis < 3; axis += 1) {
        for (const sign of [-1, 1]) {
            addFace([[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([u, v]) => {
                const point = [0, 0, 0]
                point[axis] = sign * 0.5
                point[(axis + 1) % 3] = u * inset
                point[(axis + 2) % 3] = v * inset
                return point
            }))
        }
    }
    for (let axis = 0; axis < 3; axis += 1) {
        const second = (axis + 1) % 3
        const third = (axis + 2) % 3
        for (const a of [-1, 1]) for (const b of [-1, 1]) {
            addFace([[0.5, inset, -inset], [0.5, inset, inset], [inset, 0.5, inset], [inset, 0.5, -inset]].map(([x, y, z]) => {
                const point = [0, 0, 0]
                point[axis] = a * x
                point[second] = b * y
                point[third] = z
                return point
            }))
        }
    }
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
        addFace([[x * 0.5, y * inset, z * inset], [x * inset, y * 0.5, z * inset], [x * inset, y * inset, z * 0.5]])
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2))
    geometry.computeVertexNormals()
    return geometry
}

// A thrown pot's profile: a smooth curve through its waypoints. Even steps
// between waypoints keep the lathe's v, so the rim stays where the shading expects it.
function thrown(waypoints, steps = 2) {
    const curve = new THREE.SplineCurve(waypoints.map(point => new THREE.Vector2(...point)))
    return curve.getPoints((waypoints.length - 1) * steps)
        .map(point => new THREE.Vector2(THREE.MathUtils.clamp(point.x, 0, 1), THREE.MathUtils.clamp(point.y, 0, 1)))
}

// Grids of points as triangles, `both` sides if they are thin sheets.
function sheets(list, both = true) {
    const positions = []
    const normals = []
    const [a, b, c, u, v] = Array.from({ length: 5 }, () => new THREE.Vector3())
    for (const { rows, columns, at } of list) {
        const grid = Array.from({ length: rows + 1 }, (_, row) => Array.from({ length: columns + 1 }, (_, column) => at(column / columns, row / rows)))
        // Smooth normals from each point's neighbours on its own sheet.
        const normalAt = (row, column) => {
            u.fromArray(grid[row][Math.min(columns, column + 1)]).sub(a.fromArray(grid[row][Math.max(0, column - 1)]))
            v.fromArray(grid[Math.min(rows, row + 1)][column]).sub(b.fromArray(grid[Math.max(0, row - 1)][column]))
            c.crossVectors(u, v)
            return c.lengthSq() > 1e-12 ? c.normalize().toArray() : [0, 1, 0]
        }
        const facing = grid.map((line, row) => line.map((_, column) => normalAt(row, column)))
        const corner = (row, column, sign) => {
            positions.push(...grid[row][column])
            normals.push(...facing[row][column].map(value => value * sign))
        }
        for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
            for (const sign of both ? [1, -1] : [1]) {
                const order = [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]]
                for (let index = 0; index < 6; index += 3) {
                    const face = order.slice(index, index + 3)
                    for (const [r, k] of sign > 0 ? face : [face[0], face[2], face[1]]) corner(row + r, column + k, sign)
                }
            }
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2))
    return geometry
}

// A full-blown garden rose, facing up, 1 across: rings of separate petals, each
// cupped along its length and rolled back at the lip, laid over the next round a
// spiral bud.
function bloom() {
    const petal = (turn, { foot, reach, lip, roll, spread, columns = 4, rows = 3 }) => ({
        rows, columns, at: (across, up) => {
            const s = across * 2 - 1
            const open = Math.max(0, up - 0.62) / 0.38
            // Narrow where it is held, full above the middle, rounded at the tip.
            const angle = turn + s * spread * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(0.62, 0.12 + up * 0.62)))
            const tip = 1 - 0.27 * s * s * up * up
            // One edge tucks under the petal beside it.
            const r = (foot + (reach - foot) * up ** 0.62) * tip + 0.022 * s * up + roll * 0.09 * open * open
            return [Math.sin(angle) * r, lip * up ** 1.05 * tip - roll * 0.15 * open * open + 0.03 * s * s * open, Math.cos(angle) * r]
        },
    })
    const ring = (count, start, options) => Array.from({ length: count }, (_, index) => petal(start + index / count * Math.PI * 2,
        { ...options, lip: options.lip * (1 + 0.09 * Math.sin(index * 2.7 + start)), reach: options.reach * (1 + 0.05 * Math.cos(index * 3.9)) }))
    const heart = { rows: 2, columns: 8, at: (across, up) => {
        // Two turns of a tight furled petal, closing toward the tip.
        const angle = across * Math.PI * 4
        const r = (0.045 + 0.11 * across) * (1.05 - 0.62 * up * up)
        return [Math.sin(angle) * r, 0.18 + 0.28 * up - 0.03 * across, Math.cos(angle) * r]
    } }
    return sheets([
        ...ring(5, 0, { foot: 0.07, reach: 0.45, lip: 0.22, roll: 1, spread: 0.8 }),
        ...ring(4, 0.63, { foot: 0.06, reach: 0.37, lip: 0.36, roll: 0.8, spread: 1.0, rows: 2 }),
        ...ring(3, 0.2, { foot: 0.05, reach: 0.26, lip: 0.45, roll: 0.5, spread: 1.25, rows: 2, columns: 3 }),
        heart,
    ])
}

// A spray of round leaves (eucalyptus) up a curving stem, 1 tall.
function sprig(plain = false) {
    const stem = t => [0.02 * Math.sin(t * 5), t, 0.16 * t * t]
    const list = [{ rows: 3, columns: 1, at: (across, up) => stem(up).map((value, axis) => value + (axis === 0 ? (across - 0.5) * 0.012 : 0)) }]
    for (let pair = 0; pair < 5; pair += plain ? 2 : 1) {
        const t = 0.24 + pair * 0.175
        const size = 0.19 - pair * 0.018
        const [x, y, z] = stem(Math.min(1, t))
        for (const side of [-1, 1]) {
            const turn = pair * 0.9 + (side > 0 ? 0 : Math.PI)
            list.push({ rows: plain ? 1 : 2, columns: 1, at: (across, up) => {
                const out = size * up * 1.25
                const half = size * 0.5 * Math.sin(Math.PI * (0.1 + 0.8 * up)) * (across - 0.5) * 2
                return [x + Math.cos(turn) * out - Math.sin(turn) * half, y + out * 0.5 - size * 0.3 * up * up, z + Math.sin(turn) * out + Math.cos(turn) * half]
            } })
        }
    }
    return sheets(list)
}

// A marble campana urn, 1 across and 1 tall: a gadrooned bowl, a fluted bell
// and a turned-out lip over a stepped foot.
function urn() {
    const outline = new THREE.SplineCurve([
        [0.3, 0], [0.3, 0.045], [0.22, 0.075], [0.115, 0.15], [0.1, 0.2], [0.15, 0.225], [0.3, 0.29], [0.375, 0.37], [0.36, 0.43], [0.335, 0.47],
        [0.33, 0.62], [0.355, 0.78], [0.42, 0.9], [0.49, 0.955], [0.5, 0.985], [0.46, 1], [0.38, 0.93], [0.3, 0.8], [0, 0.74],
    ].map(point => new THREE.Vector2(...point)))
    return sheets([{ rows: 26, columns: 36, at: (across, up) => {
        const { x, y } = outline.getPoint(1 - up)
        const angle = -across * Math.PI * 2
        const gadroon = Math.max(0, 1 - Math.abs(y - 0.32) / 0.12) * 0.075 * (Math.abs(Math.sin(angle * 9)) - 0.5) * (x > 0.12 ? 1 : 0)
        const flute = y > 0.52 && y < 0.82 && x > 0.32 ? 0.035 * (Math.abs(Math.sin(angle * 9)) - 0.6) : 0
        const r = Math.min(0.5, x * (1 + gadroon + flute))
        return [Math.sin(angle) * r, y - 0.5, Math.cos(angle) * r]
    } }], false)
}

function primitive(shape) {
    if (prototypes.has(shape)) return prototypes.get(shape)
    let geometry
    if (shape === 'chamfer') geometry = chamferBox()
    else if (shape === 'contact-rectangle' || shape === 'contact-circle') geometry = contactPatch(shape === 'contact-circle')
    else if (shape === 'page-block') geometry = new THREE.BoxGeometry(1, 1, 1, 1, 2, 1)
    else if (shape === 'cylinder') geometry = new THREE.CylinderGeometry(1, 1, 1, 10)
    else if (shape === 'reading-cylinder') geometry = new THREE.CylinderGeometry(1, 1, 1, 18)
    else if (shape === 'lens-ring') geometry = new THREE.TorusGeometry(1, 0.065, 4, 24)
    else if (shape === 'ring') geometry = new THREE.TorusGeometry(1, 0.18, 9, 30)
    else if (shape === 'hoop') geometry = new THREE.TorusGeometry(0.965, 0.035, 5, 36)
    else if (shape === 'bloom') geometry = bloom()
    else if (shape === 'sprig') geometry = sprig()
    else if (shape === 'urn') geometry = urn()
    else if (shape === 'vase') geometry = new THREE.LatheGeometry(thrown([
        [0, 0], [0.66, 0], [0.74, 0.04], [0.82, 0.16], [0.89, 0.30], [0.90, 0.40], [0.84, 0.55], [0.66, 0.70],
        [0.50, 0.78], [0.41, 0.86], [0.39, 0.95], [0.42, 1], [0.31, 1], [0.30, 0.82],
        [0.56, 0.66], [0.78, 0.37], [0.59, 0.12], [0, 0.12],
    ]), 18)
    else if (shape === 'bud-vase') geometry = new THREE.LatheGeometry(thrown([
        [0, 0], [0.57, 0], [0.86, 0.13], [1, 0.35], [0.84, 0.58],
        [0.30, 0.76], [0.29, 1], [0.20, 1], [0.20, 0.73],
        [0.74, 0.52], [0.85, 0.33], [0.50, 0.11], [0, 0.11],
    ]), 14)
    // A turned table leg, unit height: collar, vase-shaped column, ring and
    // tapered foot. Radius 0.5 at its widest, so `size` is its bounding box.
    else if (shape === 'turned-leg') geometry = new THREE.LatheGeometry([
        [0, 1], [0.5, 1], [0.5, 0.84], [0.36, 0.8], [0.3, 0.7], [0.4, 0.5], [0.27, 0.3],
        [0.34, 0.26], [0.25, 0.22], [0.22, 0.1], [0.3, 0.03], [0.26, 0], [0, 0],
    ].reverse().map(([radius, y]) => new THREE.Vector2(radius, y - 0.5)), 8)
    // Velvet laid in a glazed case: smooth in the middle, gathered in soft
    // folds toward its edges. A unit square, up to a unit high.
    else if (shape === 'drape') {
        const heightAt = (x, z) => {
            const edge = Math.min(1, Math.max(0, Math.max(Math.abs(x), Math.abs(z) * 0.92) * 2 - 0.5) / 0.5)
            return edge * (0.5 + 0.3 * Math.sin(x * 21 + z * 9) + 0.2 * Math.sin(x * 9 - z * 23 + 1))
        }
        geometry = sheets([{ rows: 9, columns: 20, at: (u, v) => [u - 0.5, heightAt(u - 0.5, 0.5 - v), 0.5 - v] }], false)
    }
    // A polished river stone: a flattened sphere, unit bounding box.
    else if (shape === 'pebble') geometry = new THREE.SphereGeometry(0.5, 12, 8)
    // An abstract bronze: a trefoil knot sized to a unit bounding box.
    else if (shape === 'knot') {
        geometry = new THREE.TorusKnotGeometry(0.31, 0.105, 72, 8, 2, 3)
        geometry.computeBoundingBox()
        const box = geometry.boundingBox
        const size = box.getSize(new THREE.Vector3())
        const center = box.getCenter(new THREE.Vector3())
        geometry.translate(-center.x, -center.y, -center.z).scale(1 / size.x, 1 / size.y, 1 / size.z)
    }
    // A solid half-round (a banker's lamp shade): flat face down, length
    // along z, unit bounding box.
    else if (shape === 'half-round') {
        const shape2d = new THREE.Shape()
        shape2d.moveTo(-0.5, 0)
        shape2d.absarc(0, 0, 0.5, Math.PI, 0, true)
        shape2d.lineTo(-0.5, 0)
        geometry = new THREE.ExtrudeGeometry(shape2d, { depth: 1, bevelEnabled: false, curveSegments: 12 })
        geometry.translate(0, -0.25, -0.5).scale(1, 2, 1)
        geometry.computeVertexNormals()
    }
    else if (shape.startsWith('figure:')) geometry = createMuseumFigure(shape.slice(7).replace('*', ''), shape.endsWith('*'))
    // The fluted drum of a round pedestal, unit wide and high.
    else if (shape === 'drum') {
        geometry = sheets([{ rows: 1, columns: 80, at: (across, up) => {
            const angle = -across * Math.PI * 2
            const r = 0.5 - 0.045 * Math.sqrt(Math.abs(Math.sin(angle * 10)))
            return [Math.sin(angle) * r, up - 0.5, Math.cos(angle) * r]
        } }], false)
    }
    // A turned moulding: torus, scotia, torus. Unit wide and high.
    else if (shape === 'turned-base') geometry = new THREE.LatheGeometry(thrown([[0, 0], [0.94, 0], [1, 0.16], [0.94, 0.34], [0.8, 0.42], [0.76, 0.58], [0.84, 0.7], [0.88, 0.82], [0.84, 0.94], [0, 1]], 2).map(({ x, y }) => new THREE.Vector2(x * 0.5, y - 0.5)), 28)
    // Plain versions, for across a room (createMuseumDisplayPartGeometry's `plain`).
    else if (shape === 'cylinder*' || shape === 'reading-cylinder*') geometry = new THREE.CylinderGeometry(1, 1, 1, 6)
    else if (shape === 'lens-ring*') geometry = new THREE.TorusGeometry(1, 0.08, 3, 9)
    else if (shape === 'hoop*') geometry = new THREE.TorusGeometry(0.965, 0.035, 3, 18)
    else if (shape === 'pebble*') geometry = new THREE.SphereGeometry(0.5, 6, 3)
    else if (shape === 'drum*') geometry = new THREE.CylinderGeometry(0.48, 0.48, 1, 12)
    else if (shape === 'turned-base*') geometry = new THREE.CylinderGeometry(0.42, 0.48, 1, 12)
    else if (shape === 'turned-leg*') geometry = new THREE.CylinderGeometry(0.34, 0.24, 1, 5)
    else if (shape === 'vase*') geometry = new THREE.LatheGeometry([[0, 0], [0.7, 0], [0.9, 0.35], [0.66, 0.7], [0.4, 0.95], [0.42, 1], [0.3, 0.8], [0, 0.6]].map(([radius, y]) => new THREE.Vector2(radius, y)), 10)
    else if (shape === 'bud-vase*') geometry = new THREE.LatheGeometry([[0, 0], [0.57, 0], [1, 0.35], [0.3, 0.76], [0.29, 1], [0, 0.9]].map(([radius, y]) => new THREE.Vector2(radius, y)), 8)
    else if (shape === 'urn*') geometry = new THREE.LatheGeometry([[0.3, 0], [0.11, 0.18], [0.36, 0.36], [0.33, 0.6], [0.5, 0.98], [0.3, 0.8]].map(([radius, y]) => new THREE.Vector2(radius, y - 0.5)), 12)
    else if (shape === 'bloom*') geometry = new THREE.LatheGeometry([[0.05, 0], [0.36, 0.1], [0.45, 0.24], [0.2, 0.3], [0, 0.42]].map(([radius, y]) => new THREE.Vector2(radius, y)), 7)
    else if (shape === 'sprig*') geometry = sprig(true)
    else if (shape === 'drape*') geometry = new THREE.PlaneGeometry(1, 1, 4, 3).rotateX(-Math.PI / 2).translate(0, 0.35, 0)
    else geometry = new THREE.BoxGeometry(1, 1, 1)
    if (geometry.index) {
        const source = geometry
        geometry = geometry.toNonIndexed()
        source.dispose()
    }
    prototypes.set(shape, geometry)
    return geometry
}

// Shapes with a plainer version of their own; a chamfer is simply a box from there.
const PLAIN = new Set(['cylinder', 'reading-cylinder', 'lens-ring', 'hoop', 'pebble', 'drum', 'turned-base', 'turned-leg', 'vase', 'bud-vase', 'urn', 'bloom', 'sprig', 'drape'])
const plainShape = shape => (PLAIN.has(shape) || shape?.startsWith('figure:') ? `${shape}*` : shape === 'chamfer' || shape === 'page-block' ? 'box' : shape)
// Too small to be seen from across a room.
export const museumPartIsSmall = part => !part.shape?.startsWith('contact') && Math.max(...part.size) < (museumTouch() ? 0.08 : 0.045)

// How much of the light reaches a corner of a part, by its shape or its place.
function partShade(part, positions, normals, uvs) {
    const [at, facing] = [index => positions[index], index => normals[index]]
    if (part.shape === 'contact-circle') return corner => 0.60 + Math.min(1, Math.hypot(at(corner), at(corner + 2)) * 2) * 0.40
    if (part.shape === 'contact-rectangle') {
        return corner => 0.60 + Math.min(1, Math.max(0, (Math.max(Math.abs(at(corner)), Math.abs(at(corner + 2))) - 0.32) / 0.18)) * 0.40
    }
    if (part.shape === 'vase' || part.shape === 'bud-vase') {
        // The lathe profile folds inward after the lip (profile row 7).
        // Bake the occluded cavity into existing vertices; bright light
        // cannot turn the hollow vessel into an apparently solid cylinder.
        return corner => (uvs[corner / 3 * 2 + 1] > 0.54 ? 0.40 + Math.min(1, at(corner + 1)) * 0.53 : 0.85 + Math.min(1, at(corner + 1) / 0.18) * 0.15)
    }
    // Deep between the petals, pale at their open edges.
    if (part.shape === 'bloom') return corner => 0.42 + 0.95 * Math.min(1, Math.hypot(at(corner), at(corner + 2)) * 1.35 * 0.55 + Math.max(0, at(corner + 1)) * 1.25)
    if (part.shape === 'drape') {
        // The lamp's pool in the middle, the folds' valleys in shadow.
        return corner => {
            const reach = Math.hypot(at(corner), at(corner + 2) * 0.8) * 2
            return (0.3 + 0.95 * Math.exp(-reach * reach * 1.5)) * (reach > 0.4 ? 0.6 + 0.55 * at(corner + 1) : 1)
        }
    }
    if (part.shape === 'sprig') return corner => 0.72 + 0.34 * Math.min(1, Math.hypot(at(corner), at(corner + 2)) * 6)
    if (part.shape === 'urn') {
        // Shadowed in the waist, under the bowl and inside the lip.
        return corner => {
            const radius = Math.hypot(at(corner), at(corner + 2))
            return facing(corner + 1) > 0.2 && radius < 0.44 && at(corner + 1) > 0.2 ? 0.55 : 0.72 + 0.28 * Math.min(1, radius / 0.34)
        }
    }
    if (part.fineShade === 'paper-edge') return corner => (Math.abs(facing(corner + 1)) < 0.5 ? 1 - 0.25 * Math.abs(at(corner + 1) * 2) ** 2 : 1)
    // A short darkened upper joint and underface ground the slim
    // furniture members without a separate shadow decal or mesh.
    if (part.fineShade === 'joint') return corner => (facing(corner + 1) < -0.5 ? 0.72 : 1 - 0.18 * Math.max(0, at(corner + 1) * 2))
    if (part.fineShade === 'underface') return corner => (facing(corner + 1) < -0.5 ? 0.65 : 1)
    if (part.fineShade === 'lens') return corner => 0.80 + Math.max(0, facing(corner + 2)) * 0.20
    return null
}

const PART = { matrix: new THREE.Matrix4(), place: new THREE.Vector3(), turn: new THREE.Quaternion(), euler: new THREE.Euler(), size: new THREE.Vector3(), color: new THREE.Color() }
// A part before it is turned and set down. The same few hundred stand all over the
// museum, a dozen times each: worked out once, and only moved from then on.
const cut = new Map()
const MOST_CUT = 3000
function cutPart(part, plain) {
    const key = `${plain}|${part.shape}|${part.color}|${part.size}|${part.fineShade}|${part.lit || 1}`
    if (!cut.has(key)) {
        if (cut.size >= MOST_CUT) cut.clear()
        cut.set(key, makePart(part, plain))
    }
    return cut.get(key)
}
function makePart(part, plain) {
    const source = primitive(plain ? plainShape(part.shape) : part.shape)
    const tone = source.getAttribute('tone')?.array
    const positions = source.getAttribute('position').array.slice()
    const normals = source.getAttribute('normal').array.slice()
    const uvs = source.getAttribute('uv').array.slice()
    const colors = new Float32Array(positions.length)
    const { r, g, b } = PART.color.set(part.color)
    const shadeAt = partShade(part, positions, normals, uvs)
    // Under a lamp of its own (a vitrine's), brighter than the room.
    const lit = part.lit || 1
    for (let corner = 0; corner < positions.length; corner += 3) {
        const shade = (shadeAt ? shadeAt(corner) : 1) * lit
        colors[corner] = r * shade * (tone ? tone[corner] : 1)
        colors[corner + 1] = g * shade * (tone ? tone[corner + 1] : 1)
        colors[corner + 2] = b * shade * (tone ? tone[corner + 2] : 1)
    }
    const [sx, sy, sz] = part.size
    if (!part.shape || part.shape === 'box' || part.shape === 'chamfer' || part.shape === 'page-block') {
        // Project in local metres before rotation. This preserves timber grain
        // scale on slender legs and broad tops, including the bevel faces.
        for (let corner = 0, to = 0; corner < positions.length; corner += 3, to += 2) {
            const x = Math.abs(normals[corner] / sx)
            const y = Math.abs(normals[corner + 1] / sy)
            const z = Math.abs(normals[corner + 2] / sz)
            uvs[to] = x > y && x > z ? positions[corner + 2] * sz : positions[corner] * sx
            uvs[to + 1] = y >= x && y > z ? positions[corner + 2] * sz : positions[corner + 1] * sy
        }
    }
    if (part.shape === 'turned-leg') {
        // Lathe UVs span 0..1 around and along the leg; rescale to metres so
        // the walnut grain keeps the casework's scale on the slender turning.
        for (let corner = 0, to = 0; corner < positions.length; corner += 3, to += 2) {
            uvs[to] *= Math.PI * sx
            uvs[to + 1] = positions[corner + 1] * sy
        }
    }
    return { positions, normals, uvs, colors }
}
function createPartGeometry(part, plain) {
    const own = cutPart(part, plain)
    const positions = own.positions.slice()
    const normals = own.normals.slice()
    const uvs = part.uvFrame ? own.uvs.slice() : own.uvs
    const { colors } = own
    const [sx, sy, sz] = part.size
    const matrix = PART.matrix.compose(PART.place.fromArray(part.position), PART.turn.setFromEuler(PART.euler.fromArray(part.rotation)), PART.size.set(sx, sy, sz))
    placePoints(positions, 0, positions.length, matrix.elements)
    turnNormals(normals, 0, normals.length, matrix)
    if (part.uvFrame) {
        // Opaque contact patches must sample the exact supporting wood grain.
        // Their outside vertices return to the support's unshaded tint, so the
        // patch edge disappears instead of revealing a separate rectangle.
        const { origin, yaw } = part.uvFrame
        const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)]
        for (let corner = 0, to = 0; corner < positions.length; corner += 3, to += 2) {
            const x = positions[corner] - origin[0]
            const z = positions[corner + 2] - origin[2]
            uvs[to] = x * cos - z * sin
            uvs[to + 1] = x * sin + z * cos
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geometry
}

// Reuse the existing single instanced plane. Its edge fades optically, while
// the inner few centimetres remain dark enough to seat the frame on the wall.
export function applyMuseumFrameContactShadow(shader) {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
        #include <common>
        varying vec2 vMuseumFrameShadowUv;
    `).replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vMuseumFrameShadowUv = uv;
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
        #include <common>
        varying vec2 vMuseumFrameShadowUv;
    `).replace('#include <color_fragment>', `
        #include <color_fragment>
        vec2 edgeDistance = min(vMuseumFrameShadowUv, 1.0 - vMuseumFrameShadowUv);
        float edge = min(edgeDistance.x * 3.54, edgeDistance.y * 2.64);
        float penumbra = smoothstep(0.0, 0.095, edge);
        float contact = smoothstep(0.055, 0.115, edge);
        diffuseColor.a *= penumbra * (0.50 + contact * 0.50);
    `)
}
// (The same sum is in the shader all unlit surfaces share.)
applyMuseumFrameContactShadow.oneFlat = 'frame shade'

export function createMuseumReadingPartGeometry(part) {
    return createMuseumDisplayPartGeometry({
        surface: 'ceramic', roughness: 0.85, metalness: 0,
        ...part, shape: part.shape === 'cylinder' ? 'reading-cylinder' : part.shape,
    })
}

// (One list for all of a size with the same number throughout: they are only read.)
const lists = new Map()
function filled(count, value) {
    const key = `${count}:${value}`
    if (!lists.has(key)) lists.set(key, new Float32Array(count).fill(value))
    return lists.get(key)
}
export function createMuseumDisplayPartGeometry(part, plain = false) {
    const geometry = createPartGeometry(part, plain)
    const defaults = {
        // Walnut's absolute roughness map provides the final response (~.53);
        // this coefficient only leaves a little room for its satin finish.
        wood: { roughness: 0.96, metalness: 0 },
        brass: { roughness: 0.34, metalness: 0.8 },
        ceramic: { roughness: 0.4, metalness: 0 },
    }[part.surface || 'wood']
    const count = geometry.getAttribute('position').count
    geometry.setAttribute('museumFinish', new THREE.BufferAttribute(filled(count, museumDisplayPartFinish(part)), 1))
    geometry.setAttribute('museumRoughness', new THREE.BufferAttribute(filled(count, part.roughness ?? defaults.roughness), 1))
    geometry.setAttribute('museumMetalness', new THREE.BufferAttribute(filled(count, part.metalness ?? defaults.metalness), 1))
    return geometry
}

const FINISH_TONE = {}
// The surface finish a display part is drawn with (MUSEUM_FINISH): its own
// `finish` if it names one, otherwise by surface. Wood takes the walnut maps;
// metals split by tone into blackened iron, grey nickel and brass; everything
// else on the "ceramic" batch is glazed unless it says it is paper, cloth,
// leather or stone.
export function museumDisplayPartFinish(part) {
    if (part.finish) return museumFinishKind(part.finish)
    const surface = part.surface || 'wood'
    if (surface === 'wood') return MUSEUM_FINISH.none
    if (surface === 'brass') {
        const hsl = new THREE.Color(part.color).getHSL(FINISH_TONE, THREE.SRGBColorSpace)
        if (hsl.l < 0.24) return MUSEUM_FINISH.iron
        return hsl.s < 0.2 ? MUSEUM_FINISH.nickel : MUSEUM_FINISH.brass
    }
    return MUSEUM_FINISH.glaze
}
