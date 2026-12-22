import * as THREE from 'three'

// A material with painted (vertex or instance) colours and one without need
// two shader programs, and a first visit pays a slow frame for each. Here
// every lit material of a room takes colours, white where a shape has none:
// it looks the same, and the pairs become one. One without a picture gets a
// single white dot for the same reason. Run before anything compiles.
const WHITE = Object.freeze({ color: [1, 1, 1] })
let dot = null
function whiteDot() {
    if (dot) return dot
    dot = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    dot.colorSpace = THREE.SRGBColorSpace
    dot.needsUpdate = true
    return dot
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

export function shareRoomPrograms(scene) {
    // Lit materials that take no colours yet, and who wears them.
    const plain = new Map()
    scene.traverse(object => {
        if (!object.isMesh || object.isSkinnedMesh) return
        const materials = [object.material].flat()
        for (const material of materials) {
            if (!material?.isMeshStandardMaterial) continue
            material.map ??= whiteDot()
            if (!material.vertexColors) plain.set(material, [...plain.get(material) ?? [], object])
        }
        if (object.isInstancedMesh && !object.instanceColor && materials.every(material => material?.isMeshStandardMaterial)) {
            object.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(object.instanceMatrix.count * 3).fill(1), 3)
        }
    })
    for (const [material, wearers] of plain) {
        // Colours the material leaves out on purpose must stay unseen; a batch
        // or a shape with several materials cannot drop them.
        const painted = wearers.filter(object => object.geometry?.attributes.color)
        if (painted.some(object => object.isBatchedMesh || Array.isArray(object.material))) continue
        painted.forEach(object => { object.geometry = withoutColour(object.geometry) })
        material.vertexColors = true
        material.defaultAttributeValues = WHITE
        material.needsUpdate = true
    }
}
