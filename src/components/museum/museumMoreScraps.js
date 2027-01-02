import * as THREE from 'three'
import { createCatFurMaterial } from './museumCatFur'
import { wearOneShader } from './museumOneShader'
import { streetGlassShader } from './museumStreetView'
import { treeMaterial } from './photoRooms/themes/treeCards'

// What the first shaders are built from (museumKindling) that comes in files of
// its own: the garlands' leaves, a wheelchair, the street in the doors' glass, the
// cat's coat. `asked`: behind whoever comes in, and the gallery's own to draw.
const dot = () => {
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.needsUpdate = true
    return texture
}
export function putMoreScraps(put) {
    const relief = dot()
    put(treeMaterial(dot(), {}, { wind: false }))
    put(wearOneShader(new THREE.MeshStandardMaterial({ map: dot(), bumpMap: relief, roughnessMap: relief, metalnessMap: relief, vertexColors: true }), 'museum-chair'), { asked: true })
    put(streetGlassShader(new THREE.MeshStandardMaterial()), { asked: true })
}
export function putUnseenScraps(put) {
    put(createCatFurMaterial({ vertexColors: true, length: 0.02 }))
}
