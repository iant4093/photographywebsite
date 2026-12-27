import * as THREE from 'three'
import { shareOneEffect } from '../museumOneEffect'
import { shareOneFlat } from '../museumOneFlat'
import { shareOneLit } from '../museumOneLit'

// A material with painted (vertex or instance) colours and one without need
// two shader programs, and a first visit pays a slow frame for each. Here
// every lit material of a room takes colours, white where a shape has none:
// it looks the same, and the pairs become one. One without a picture gets a
// single white dot for the same reason, and one without bumps the same dot as
// its (switched off) relief and its gloss. (Repeated pieces keep to whether they
// have colours of their own: that only changes the cheap half of a program,
// and pieces added once the room is shown rely on both kinds being there.)
// Run before anything compiles.
const WHITE = Object.freeze({ color: [1, 1, 1] })
let dot = null
function whiteDot() {
    if (dot) return dot
    dot = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    dot.colorSpace = THREE.SRGBColorSpace
    dot.needsUpdate = true
    return dot
}
const flat = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
flat.needsUpdate = true
// Only surfaces shaded by three's own code: worked ones (kit.jsx) carry their
// relief in theirs. `userData.movesOnly` marks a patch that only moves vertices.
const ownShading = material => material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile || material.userData.movesOnly
function flatRelief(material) {
    if (material.bumpMap || material.alphaTest > 0 || !ownShading(material)) return
    if (!material.normalMap) {
        if (material.roughnessMap) return
        material.normalMap = flat
        material.normalScale.set(0, 0)
    }
    material.roughnessMap ??= flat
}
// The same shape (and the same GPU buffers) without colours nothing uses.
const bare = new WeakMap()
function withoutColour(geometry) {
    if (bare.has(geometry)) return bare.get(geometry)
    const view = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(geometry.attributes)) if (name !== 'color') view.setAttribute(name, attribute)
    view.setIndex(geometry.index)
    view.morphAttributes = geometry.morphAttributes
    view.morphTargetsRelative = geometry.morphTargetsRelative
    geometry.groups.forEach(({ start, count, materialIndex }) => view.addGroup(start, count, materialIndex))
    view.setDrawRange(geometry.drawRange.start, geometry.drawRange.count)
    view.boundingBox = geometry.boundingBox
    view.boundingSphere = geometry.boundingSphere
    view.userData = geometry.userData
    bare.set(geometry, view)
    return view
}

const oneAtATime = () => typeof navigator !== 'undefined' && /firefox\//i.test(navigator.userAgent ?? '')
// `place`: 'hall' (and albums) or 'room'.
export function shareRoomPrograms(scene, place = 'hall') {
    // Lit materials that take no colours yet, and who wears them.
    const plain = new Map()
    scene.traverse(object => {
        if (!object.isMesh || object.isSkinnedMesh || object.userData.standIn) return
        // Cut-out leaves can't hide what is behind them until each pixel is looked
        // up: after the solid things, those behind a wall or a car cost nothing.
        const cutOut = [object.material].flat().every(material => material?.alphaTest > 0 && !material.transparent)
        if (cutOut && object.renderOrder === 0) object.renderOrder = 1
        for (const material of [object.material].flat()) {
            if (!material?.isMeshStandardMaterial) continue
            material.map ??= whiteDot()
            flatRelief(material)
            if (!material.vertexColors) plain.set(material, [...plain.get(material) ?? [], object])
        }
    })
    const ignoresColour = new Set(plain.keys())
    for (const [material, wearers] of plain) {
        // Colours the material leaves out on purpose must stay unseen; a batch
        // cannot drop them, nor a shape whose other material shows them.
        const painted = wearers.filter(object => object.geometry?.attributes.color)
        if (painted.some(object => object.isBatchedMesh || ![object.material].flat().every(other => ignoresColour.has(other)))) continue
        painted.forEach(object => { object.geometry = withoutColour(object.geometry) })
        material.vertexColors = true
        material.defaultAttributeValues = WHITE
        material.needsUpdate = true
    }
    // (Firefox builds a shader with the page waiting for it, one at a time: a room is
    // got ready beside a print with less to wait for in small ones of its own.)
    if (place === 'room' && oneAtATime()) return
    shareOneLit(scene, place)
    shareOneFlat(scene)
    shareOneEffect(scene)
}
