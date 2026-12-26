import * as THREE from 'three'

// The gallery's repeated pieces (instanced: lamps, frames, benches, plants) kept
// to few shaders. Whether each piece has a colour of its own, is seen from both
// sides or has relief, makes a shader of its own, and a first visit pays for
// every one, at the first door of all places. Here all of them have colours,
// white where they had none, and the plain ones among them (no finish) relief
// that is switched off and both sides: they look as before, and are one shader.
// Run before anything of `root` is compiled, beside shareRoomPrograms.
const dot = (...pixel) => {
    const texture = new THREE.DataTexture(new Uint8Array(pixel), 1, 1)
    texture.needsUpdate = true
    return texture
}
const FLAT = dot(128, 128, 255, 255)
// Even gloss, for those that have a finish and no picture of their own for it.
export const MUSEUM_EVEN_GLOSS = dot(255, 255, 255, 255)

const isPlain = material => material.type === 'MeshStandardMaterial' && material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile
    && !material.transparent && !(material.alphaTest > 0) && !material.aoMap && !material.emissiveMap && !material.bumpMap && !material.metalnessMap

export function shareRepeatPrograms(root) {
    const repeats = []
    const single = new Set()
    root.traverse(object => {
        if (!object.isMesh) return
        const materials = [object.material].flat().filter(Boolean)
        if (!object.isInstancedMesh) materials.forEach(material => single.add(material))
        else if (materials.every(material => material.isMeshStandardMaterial)) repeats.push([object, materials])
    })
    for (const [object, materials] of repeats) {
        object.instanceColor ??= new THREE.InstancedBufferAttribute(new Float32Array(object.instanceMatrix.count * 3).fill(1), 3)
        for (const material of materials) {
            // (Worn by something else as well: left as it is.)
            if (single.has(material) || !isPlain(material) || (material.side === THREE.DoubleSide && material.normalMap && material.roughnessMap)) continue
            if (!material.normalMap) {
                material.normalMap = FLAT
                material.normalScale.set(0, 0)
            }
            material.roughnessMap ??= MUSEUM_EVEN_GLOSS
            // Its shadow stays the one of its far side, as three casts it for a one-sided shape.
            if (material.side === THREE.FrontSide) material.shadowSide ??= THREE.BackSide
            material.side = THREE.DoubleSide
            material.needsUpdate = true
        }
    }
}
