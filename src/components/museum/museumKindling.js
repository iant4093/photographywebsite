import * as THREE from 'three'
import { museumWarmDraw } from './museumCompileSlices'
import { shareOneFlat } from './museumOneFlat'
import { shareOneLit } from './museumOneLit'
import { asMuseumPage } from './museumOneShader'
import { MUSEUM_REFLECTIONS_SIZE } from './museumReflections'
import { treeMaterial } from './photoRooms/themes/treeCards'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'

// The page takes a second to put the gallery together, and the graphics side had
// nothing to do for it: then it built its shaders, and the page waited. Now that
// nearly everything wears the same few, they can be asked for as soon as there
// is a canvas, on scraps that wear what the gallery will, and are there when it is.
let kept = null
const dot = () => {
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.needsUpdate = true
    return texture
}

function scraps() {
    const scene = new THREE.Scene()
    scene.fog = new THREE.Fog('#151310', 30, 120)
    // As large as the real reflections, which is all a shader knows of them.
    const height = MUSEUM_REFLECTIONS_SIZE[1]
    const mirrored = new THREE.DataTexture(new Uint8Array(height * 4), 1, height)
    mirrored.mapping = THREE.CubeUVReflectionMapping
    mirrored.needsUpdate = true
    scene.environment = mirrored
    const shape = new THREE.PlaneGeometry(1, 1)
    const put = (material, repeated) => {
        const mesh = repeated ? new THREE.InstancedMesh(shape, material, 1) : new THREE.Mesh(shape, material)
        if (repeated) mesh.setMatrixAt(0, new THREE.Matrix4())
        mesh.frustumCulled = false
        scene.add(mesh)
    }
    put(applyMuseumFinish(new THREE.MeshStandardMaterial(), 'brass'))
    put(new THREE.MeshBasicMaterial())
    put(applyMuseumFinish(new THREE.MeshStandardMaterial(), 'brass'), true)
    put(treeMaterial(dot(), {}, { wind: false }))
    // See-through ones last: fewer are in the first view.
    put(applyMuseumFinish(new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false }), 'glass'))
    return scene
}

// `run` of the page's own work comes in between: a look every few milliseconds
// whether the next is linked, and then one drawn, into a single pixel.
const LOOK_MS = 6
export function kindleMuseumShaders(gl, { later = (run, ms) => window.setTimeout(run, ms) } = {}) {
    if (kept?.gl === gl || !gl.extensions?.has?.('KHR_parallel_shader_compile')) return () => {}
    const scene = scraps()
    // Held on to: a shader nobody wears is thrown away.
    kept = { gl, scene }
    const camera = new THREE.PerspectiveCamera()
    camera.position.z = 3
    shareOneLit(scene)
    shareOneFlat(scene)
    let stopped = false
    asMuseumPage(gl, scene, () => gl.compile(scene, camera))
    const draw = museumWarmDraw(scene, camera, { gl })
    const look = () => {
        if (stopped || gl.getContext().isContextLost()) return
        if (!asMuseumPage(gl, scene, () => draw(gl))) later(look, LOOK_MS)
    }
    later(look, LOOK_MS)
    return () => {
        stopped = true
        draw.cancel()
    }
}
