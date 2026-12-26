import * as THREE from 'three'
import { bothSides, trimFamilies, withNormals } from './shaderFamily'

// A room's materials brought down to few shaders. three builds one for every
// mix of settings, and each holds up a first visit, so what is only a setting
// is said another way that looks the same: two-sided shapes have their backs in
// the shape, plain colours are tone mapped here, and what is unlit takes a white
// dot for a picture and white for a colour. Run as soon as a theme is built
// (SettleShaders.jsx), before sharePrograms.js, which does its own part for lit ones.

let dot = null
function whiteDot() {
    if (dot) return dot
    dot = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    dot.colorSpace = THREE.SRGBColorSpace
    dot.needsUpdate = true
    return dot
}
const WHITE = Object.freeze({ color: [1, 1, 1] })
// Two-sided shapes heavier than this, all their copies together, keep their two-sided shader.
const LIGHT = 24000

const plain = material => material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile
const own = material => plain(material) || /^kit-surface$/.test(material.customProgramCacheKey())
const trianglesOf = geometry => (geometry.index?.count ?? geometry.getAttribute('position')?.count ?? 0) / 3

// The same shape with something changed, made once and told apart by `how`. It
// shares the shape's own numbers with it (and their copies on the GPU).
const variants = new WeakMap()
function variant(geometry, how, change) {
    if (!variants.has(geometry)) variants.set(geometry, new Map())
    const made = variants.get(geometry)
    if (!made.has(how)) {
        const view = new THREE.BufferGeometry()
        for (const [name, attribute] of Object.entries(geometry.attributes)) view.setAttribute(name, attribute)
        view.setIndex(geometry.index)
        geometry.groups.forEach(({ start, count, materialIndex }) => view.addGroup(start, count, materialIndex))
        view.boundingBox = geometry.boundingBox
        view.boundingSphere = geometry.boundingSphere
        made.set(how, change(view) ?? view)
    }
    return made.get(how)
}
const turned = geometry => {
    const index = geometry.index ? [...geometry.index.array] : Array.from({ length: geometry.getAttribute('position').count }, (_, at) => at)
    for (let at = 0; at < index.length; at += 3) [index[at + 1], index[at + 2]] = [index[at + 2], index[at + 1]]
    return geometry.setIndex(index)
}
// For what is lit: its back has points of its own, facing the other way.
export function litBothSides(geometry) {
    const count = geometry.getAttribute('position').count
    const index = geometry.index ? [...geometry.index.array] : Array.from({ length: count }, (_, at) => at)
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
        const { array, itemSize, normalized } = attribute
        const twice = new array.constructor(array.length * 2)
        twice.set(array)
        twice.set(array, array.length)
        if (name === 'normal') for (let at = array.length; at < twice.length; at += 1) twice[at] = -twice[at]
        geometry.setAttribute(name, new THREE.BufferAttribute(twice, itemSize, normalized))
    }
    const back = []
    for (let at = 0; at < index.length; at += 3) back.push(index[at] + count, index[at + 2] + count, index[at + 1] + count)
    return geometry.setIndex([...back, ...index])
}

// three's own ACES curve, for a colour nothing lights: what the shader would have made of it.
export function toned(color, exposure) {
    const [r, g, b] = [color.r, color.g, color.b].map(value => value * exposure / 0.6)
    const curve = value => (value * (value + 0.0245786) - 0.000090537) / (value * (0.983729 * value + 0.432951) + 0.238081)
    const x = curve(0.59719 * r + 0.35458 * g + 0.04823 * b)
    const y = curve(0.076 * r + 0.90834 * g + 0.01566 * b)
    const z = curve(0.0284 * r + 0.13383 * g + 0.83777 * b)
    const held = value => Math.min(1, Math.max(0, value))
    return color.setRGB(held(1.60475 * x - 0.53108 * y - 0.07367 * z), held(-0.10208 * x + 1.10813 * y - 0.00605 * z), held(-0.00327 * x - 0.07276 * y + 1.07602 * z))
}
function tonedShape(geometry, tint, exposure) {
    const colours = geometry.getAttribute('color')
    const colour = new THREE.Color()
    const array = new Float32Array(colours.count * 3)
    for (let at = 0; at < colours.count; at += 1) toned(colour.setRGB(colours.getX(at), colours.getY(at), colours.getZ(at)).multiply(tint), exposure).toArray(array, at * 3)
    return geometry.setAttribute('color', new THREE.BufferAttribute(array, 3))
}

// Where a shader of a room's own is worn by copies and by single things too, the
// single ones are drawn as one copy each: one shader for both. (three goes by
// the flag; what most things wear is left alone, there are too many of them.)
function pairUp(root) {
    const wearers = new Map()
    const copies = []
    root.traverse(object => {
        const { material } = object
        if (!object.isMesh || object.isSkinnedMesh || object.isBatchedMesh || !material?.isMeshStandardMaterial || own(material)) return
        const key = material.customProgramCacheKey()
        if (!wearers.has(key)) wearers.set(key, [])
        wearers.get(key).push(object)
    })
    for (const objects of wearers.values()) {
        if (!objects.some(object => object.isInstancedMesh)) continue
        for (const object of objects) if (!object.isInstancedMesh) copies.push(asCopy(object))
    }
    return copies
}
export function asCopy(mesh) {
    // (Everything a crowd of copies can be asked, it can be too.)
    Object.setPrototypeOf(mesh, THREE.InstancedMesh.prototype)
    return Object.assign(mesh, { isInstancedMesh: true, count: 1, morphTexture: null, boundingBox: null, boundingSphere: null,
        instanceMatrix: new THREE.InstancedBufferAttribute(new Float32Array(new THREE.Matrix4().elements), 16),
        instanceColor: new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3) })
}

export function fewerShaders(root, { exposure = 0 } = {}) {
    const made = new Set()
    const wearers = new Map()
    root.traverse(object => {
        // Copies all have a colour of their own, white for those that had none.
        if (object.isInstancedMesh && !object.instanceColor && [object.material].flat().every(material => material?.isMeshStandardMaterial || material?.isMeshBasicMaterial)) {
            object.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(object.instanceMatrix.count * 3).fill(1), 3)
        }
        if (!(object.isMesh || object.isLine) || object.isSkinnedMesh || object.isBatchedMesh || Array.isArray(object.material) || !object.geometry?.getAttribute?.('position')) return
        const { material } = object
        if ((!material?.isMeshBasicMaterial && !material?.isLineBasicMaterial && !material?.isMeshStandardMaterial) || material.alphaTest > 0) return
        if (!wearers.has(material)) wearers.set(material, [])
        wearers.get(material).push(object)
    })
    const change = (object, how, to) => { object.geometry = variant(object.geometry, how, to); made.add(object.geometry) }
    for (const [material, objects] of wearers) {
        const lit = material.isMeshStandardMaterial
        if (!own(material) || (!lit && !plain(material))) continue
        // Kept with a material that outlives the room: its shapes may be new.
        const side = material.userData.side ?? material.side
        const heavy = lit && objects.some(object => trianglesOf(object.geometry) * (object.isInstancedMesh ? object.count : 1) > LIGHT
            || Object.keys(object.geometry.morphAttributes).length || Object.values(object.geometry.attributes).some(attribute => attribute.isInterleavedBufferAttribute))
        if (side !== THREE.FrontSide && !heavy && (!lit || side === THREE.DoubleSide)) {
            material.userData.side = side
            material.side = THREE.FrontSide
            for (const object of objects) change(object, `side${side}${lit}`, geometry => (side === THREE.BackSide ? turned(geometry) : lit ? litBothSides(geometry) : bothSides(geometry)))
        }
        if (lit) {
            // Facets in the shape itself.
            if (plain(material) && (material.flatShading || material.userData.facets)) {
                material.userData.facets = true
                material.flatShading = false
                for (const object of objects) change(object, 'facets', geometry => { const facets = geometry.index ? geometry.toNonIndexed() : geometry.clone(); facets.computeVertexNormals(); return facets })
            }
            continue
        }
        const coloured = material.vertexColors && !material.userData.whitened
        const { tint = material.color.clone() } = material.userData
        if (material.userData.tint || (material.toneMapped && !material.map && exposure)) {
            if (coloured) {
                material.userData.tint = tint
                material.color.set('#ffffff')
                for (const object of objects) change(object, `toned${tint.getHexString()}`, geometry => tonedShape(geometry, tint, exposure))
            } else toned(material.color, exposure)
            material.toneMapped = false
        }
        for (const object of objects) if (!object.geometry.getAttribute('normal')) change(object, 'normals', withNormals)
        material.map ??= whiteDot()
        // One picture and no colours is the plate over every room's way out: shared with it. (Copies are never that.)
        if (!coloured && !material.transparent && !material.userData.whitened && !objects.some(object => object.isInstancedMesh)) continue
        if (!coloured) {
            for (const object of objects) if (object.geometry.getAttribute('color')) change(object, 'uncoloured', geometry => { geometry.deleteAttribute('color') })
            material.vertexColors = true
            material.defaultAttributeValues = WHITE
            material.userData.whitened = true
        }
        // Solid ones blend with nothing, which three tells from see-through ones no more.
        if (!material.transparent && material.blending === THREE.NormalBlending) material.blending = THREE.NoBlending
    }
    const copies = pairUp(root)
    const untrim = trimFamilies(root)
    return () => {
        untrim()
        made.forEach(geometry => geometry.dispose())
        copies.forEach(mesh => mesh.dispose())
    }
}
