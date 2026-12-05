// Loaded into a page on the Vite dev server by
// scripts/render-museum-avatar-thumbnails.mjs. Renders a head-and-shoulders
// portrait of each gallery avatar so the entry panel can show who you will
// be without downloading every model.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { MUSEUM_AVATARS } from '../src/utils/museumAvatars'

export async function renderMuseumAvatarThumbnails(size = 160, quality = 0.86) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(1)
    renderer.setSize(size, size)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    renderer.setClearColor(0x000000, 0)
    const environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture
    const loader = new GLTFLoader()
    const thumbnails = {}
    for (const avatar of MUSEUM_AVATARS) {
        const gltf = await loader.loadAsync(`/assets/museum/avatars/${avatar.id}.glb?v=3`)
        const scene = new THREE.Scene()
        scene.environment = environment
        scene.environmentIntensity = 0.55
        scene.add(new THREE.HemisphereLight('#fff4e4', '#3a2a1f', 0.9))
        const key = new THREE.DirectionalLight('#ffe8cc', 2.1)
        key.position.set(0.8, 2.4, 2.2)
        scene.add(key)
        const model = gltf.scene
        model.traverse(object => {
            if (!object.isSkinnedMesh) return
            object.frustumCulled = false
            const material = object.material
            if (!material.transparent) return
            // Solid hair core first, soft edges blended over it, as in the gallery.
            const core = material.clone()
            core.transparent = false
            core.alphaTest = 0.62
            core.depthWrite = true
            const solid = new THREE.SkinnedMesh(object.geometry, core)
            solid.bind(object.skeleton, object.bindMatrix)
            solid.frustumCulled = false
            object.parent.add(solid)
            object.renderOrder = 1
        })
        scene.add(model)
        const mixer = new THREE.AnimationMixer(model)
        const idle = gltf.animations.find(clip => clip.name === 'Idle')
        if (idle) mixer.clipAction(idle).play()
        mixer.update(0.4)
        model.updateMatrixWorld(true)
        let head = null
        model.traverse(object => {
            if (object.isBone && /(^|:)Head$/.test(object.name.replace(/^mixamorig/, ''))) head = object
        })
        const target = head.getWorldPosition(new THREE.Vector3())
        const height = target.y
        // The rig faces +Z. Frame from just below the chin to above the hair.
        const camera = new THREE.PerspectiveCamera(24, 1, 0.01, 20)
        const reach = height * 0.27
        // The Head bone sits at the base of the skull; aim a little above it.
        camera.position.set(target.x + reach * 0.2, target.y + reach * 0.16, target.z + reach * 2.35)
        camera.lookAt(target.x, target.y + reach * 0.06, target.z)
        renderer.render(scene, camera)
        thumbnails[avatar.id] = renderer.domElement.toDataURL('image/webp', quality)
        mixer.stopAllAction()
    }
    renderer.dispose()
    return thumbnails
}
