import * as THREE from 'three'
import { shareOneFlat } from './museumOneFlat'
import { shareOneLit } from './museumOneLit'
import { asMuseumPage } from './museumOneShader'
import { MUSEUM_REFLECTIONS_SIZE } from './museumReflections'
import { treeMaterial } from './photoRooms/themes/treeCards'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'
import { museumSpareCanvas } from '../../utils/museumSupport'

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
    // (There is a sky and a sun everywhere.)
    scene.add(new THREE.HemisphereLight(), new THREE.DirectionalLight())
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

const canKindle = gl => Boolean(gl.extensions?.has?.('KHR_parallel_shader_compile'))
// A look every few milliseconds, between the page's own work, whether the next
// is linked, and then one drawn, into a single pixel. `done` once all are.
const LOOK_MS = 6
const PATIENCE_MS = 8000
function kindle(gl, scene, done = () => {}) {
    const camera = new THREE.PerspectiveCamera()
    camera.position.z = 3
    shareOneLit(scene)
    shareOneFlat(scene)
    asMuseumPage(gl, scene, () => gl.compile(scene, camera))
    const things = scene.children.filter(({ isMesh }) => isMesh)
    const waiting = [...things]
    const until = performance.now() + PATIENCE_MS
    const scissor = new THREE.Vector4()
    const look = () => {
        if (!waiting.length || gl.getContext().isContextLost() || performance.now() > until) return done()
        const next = waiting.findIndex(({ material }) => gl.properties.get(material).currentProgram?.isReady())
        if (next >= 0) {
            const [object] = waiting.splice(next, 1)
            things.forEach(other => { other.visible = other === object })
            gl.getScissor(scissor)
            const scissorTest = gl.getScissorTest()
            gl.setScissorTest(true)
            gl.setScissor(0, 0, 1, 1)
            try {
                asMuseumPage(gl, scene, () => gl.render(scene, camera))
            } finally {
                gl.setScissor(scissor)
                gl.setScissorTest(scissorTest)
            }
        }
        window.setTimeout(look, LOOK_MS)
    }
    window.setTimeout(look, LOOK_MS)
}

// What the gallery sets its renderer to: a shader is written for it.
export function setMuseumRenderer(gl, touch) {
    gl.outputColorSpace = THREE.SRGBColorSpace
    gl.toneMapping = THREE.ACESFilmicToneMapping
    // Preserve practical-light highlights while lifting the room's broad
    // dark surfaces with low-cost ambient bounce.
    gl.toneMappingExposure = touch ? 1.3 : 1.25
}

// Before there is a gallery, or a canvas for it: on the spare one the page asked
// whether it can draw at all. The graphics driver knows a shader it has built
// from its text, whoever asks again: the gallery's own then take a twentieth of
// the time. (Where it does not, nothing is lost but idle work.)
let ahead = null
export function kindleMuseumAhead({ antialias = true, touch = false } = {}) {
    const canvas = museumSpareCanvas()
    if (ahead || !canvas || touch) return ahead
    ahead = new Promise(resolve => {
        try {
            const gl = new THREE.WebGLRenderer({ canvas, context: canvas.getContext('webgl2'), antialias })
            if (!canKindle(gl)) return resolve()
            gl.debug.checkShaderErrors = false
            gl.shadowMap.enabled = true
            gl.shadowMap.type = THREE.PCFShadowMap
            setMuseumRenderer(gl, touch)
            return kindle(gl, scraps(), resolve)
        } catch { return resolve() }
    })
    return ahead
}

export function kindleMuseumShaders(gl) {
    if (kept?.gl === gl || !canKindle(gl)) return
    // Held on to: a shader nobody wears is thrown away.
    kept = { gl, scene: scraps() }
    kindle(gl, kept.scene)
}
