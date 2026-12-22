import * as THREE from 'three'

// A material with painted (vertex or instance) colours and one without need
// two shader programs, and a first visit pays a slow frame for each. Here
// every lit material of a room takes colours, white where a shape has none:
// it looks the same, and the pairs become one. Run before anything compiles.
const WHITE = Object.freeze({ color: [1, 1, 1] })
export function shareRoomPrograms(scene) {
    const painted = new Set()
    const plain = new Set()
    scene.traverse(object => {
        if (!object.isMesh || object.isSkinnedMesh) return
        for (const material of [object.material].flat()) {
            if (!material?.isMeshStandardMaterial || material.vertexColors) continue
            // A shape whose own colours the material leaves out on purpose keeps it as it is.
            if (object.geometry?.attributes.color) painted.add(material)
            else plain.add(material)
        }
        if (object.isInstancedMesh && !object.instanceColor && [object.material].flat().every(material => material?.isMeshStandardMaterial)) {
            object.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(object.instanceMatrix.count * 3).fill(1), 3)
        }
    })
    for (const material of plain) {
        if (painted.has(material)) continue
        material.vertexColors = true
        material.defaultAttributeValues = WHITE
        material.needsUpdate = true
    }
}
