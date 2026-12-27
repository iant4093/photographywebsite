import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// A few copies of a light shape as one plain mesh, their places worked into it:
// drawn as copies they would need a shader of their own of every material.
const FEW = 20000

export const placeOf = ({ position, rotation = [0, 0, 0], scale = 1 }) => new THREE.Matrix4().compose(new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), Array.isArray(scale) ? new THREE.Vector3(...scale) : new THREE.Vector3(scale, scale, scale))

// `matrices`: where each stands; `colours`: one each, which `material` then
// takes from the shape (its others go on as white). Colours of the shape's own
// that it always left out are left out here too.
export function placed(geometry, matrices, { colours = null, material = null } = {}) {
    const shown = !material || (material.vertexColors && !material.userData.colourOfCopies)
    if (colours && !shown) {
        material.userData.colourOfCopies = true
        material.vertexColors = true
        material.defaultAttributeValues = { color: [1, 1, 1] }
    }
    const vertices = geometry.getAttribute('position').count
    const result = new THREE.BufferGeometry()
    const turn = new THREE.Matrix3()
    const point = new THREE.Vector3()
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
        if (name === 'color' && !shown) continue
        const { array, itemSize, normalized } = attribute
        const moves = name === 'position' || name === 'normal'
        const all = new (moves ? Float32Array : array.constructor)(array.length * matrices.length)
        matrices.forEach((matrix, copy) => {
            const first = copy * array.length
            if (!moves) { all.set(array, first); return }
            turn.getNormalMatrix(matrix)
            for (let at = 0; at < vertices; at += 1) {
                point.fromBufferAttribute(attribute, at)
                if (name === 'position') point.applyMatrix4(matrix)
                else point.applyMatrix3(turn).normalize()
                point.toArray(all, first + at * 3)
            }
        })
        result.setAttribute(name, new THREE.BufferAttribute(all, itemSize, moves ? false : normalized))
    }
    if (colours) {
        const before = shown ? geometry.getAttribute('color') : null
        const all = new Float32Array(vertices * matrices.length * 3)
        colours.forEach((colour, copy) => {
            for (let at = 0; at < vertices; at += 1) {
                const to = (copy * vertices + at) * 3
                all[to] = colour.r * (before ? before.getX(at) : 1)
                all[to + 1] = colour.g * (before ? before.getY(at) : 1)
                all[to + 2] = colour.b * (before ? before.getZ(at) : 1)
            }
        })
        result.setAttribute('color', new THREE.BufferAttribute(all, 3))
    }
    if (geometry.index) {
        const { array } = geometry.index
        const index = new Uint32Array(array.length * matrices.length)
        matrices.forEach((_, copy) => { for (let at = 0; at < array.length; at += 1) index[copy * array.length + at] = array[at] + copy * vertices })
        result.setIndex(new THREE.BufferAttribute(index, 1))
    }
    return result
}

const plain = material => material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile || /^kit-(surface|rock)/.test(material.customProgramCacheKey())
export const few = (geometry, material, count) => Boolean(material.isMaterial) && !(material.alphaTest > 0) && !material.isShaderMaterial && plain(material)
    && count * (geometry.index?.count ?? geometry.getAttribute('position').count) / 3 <= FEW

// Pieces of several shapes, `{ geometry, matrix }` or `{ geometry, position, rotation, scale }` each and none with a colour, as one.
const trianglesOf = ({ geometry }) => (geometry.index?.count ?? geometry.getAttribute('position').count) / 3
export const fewPieces = (material, items) => !(material.alphaTest > 0) && !material.transparent && !material.vertexColors && plain(material) && !items.some(item => item.color)
    && items.reduce((sum, item) => sum + trianglesOf(item), 0) <= FEW
export function onePiece(items) {
    const shapes = new Map()
    for (const item of items) shapes.set(item.geometry, [...shapes.get(item.geometry) ?? [], item.matrix ?? placeOf(item)])
    const parts = [...shapes].map(([geometry, matrices]) => {
        const part = placed(geometry, matrices)
        for (const name of Object.keys(part.attributes)) if (!['position', 'normal', 'uv'].includes(name)) part.deleteAttribute(name)
        if (!part.getAttribute('uv')) part.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(part.getAttribute('position').count * 2), 2))
        return part.index ? part.toNonIndexed() : part
    })
    return parts.length > 1 ? mergeGeometries(parts) : parts[0]
}
