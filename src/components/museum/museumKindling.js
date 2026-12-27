import * as THREE from 'three'
import { museumEarlyEffects, shareOneEffect } from './museumOneEffect'
import { shareOneFlat } from './museumOneFlat'
import { shareOneLit } from './museumOneLit'
import { asMuseumPage, wearOneShader } from './museumOneShader'
import { createCatFurMaterial } from './museumCatFur'
import { streetGlassShader } from './museumStreetView'
import { MUSEUM_REFLECTIONS_SIZE } from './museumReflections'
import { treeMaterial } from './photoRooms/themes/treeCards'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'
import { museumMayBuild } from '../../utils/museumAhead'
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

// A scene to build shaders in: `put` a scrap of a material in it.
function bench() {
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
    // `asked`: only its first, longer half, that is built beside everything else.
    // The other holds up whatever is drawn meanwhile.
    const put = (material, { repeated = false, points = false, asked = false } = {}) => {
        const mesh = repeated ? new THREE.InstancedMesh(shape, material, 1) : points ? new THREE.Points(shape, material) : new THREE.Mesh(shape, material)
        if (repeated) mesh.setMatrixAt(0, new THREE.Matrix4())
        mesh.frustumCulled = false
        mesh.userData.asked = asked
        scene.add(mesh)
    }
    return { scene, put }
}

// The floor, the walls and the ceiling: all a shader knows of them is which they are.
const surfaceOf = surface => Object.assign(new THREE.MeshStandardMaterial(), { onBeforeCompile: Object.assign(() => {}, { oneSurface: { surface } }), customProgramCacheKey: () => `scrap-${surface}` })

function firstScraps() {
    const { scene, put } = bench()
    put(applyMuseumFinish(new THREE.MeshStandardMaterial(), 'brass'))
    for (const surface of ['parquet', 'plaster', 'wallcovering']) put(surfaceOf(surface))
    put(new THREE.MeshStandardMaterial())
    put(new THREE.MeshBasicMaterial())
    put(applyMuseumFinish(new THREE.MeshStandardMaterial(), 'brass'), { repeated: true })
    put(treeMaterial(dot(), {}, { wind: false }))
    put(applyMuseumFinish(new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false }), 'glass'))
    for (const { material, as } of museumEarlyEffects) put(material, { repeated: as === 'repeated', points: as === 'points' })
    // What is behind whoever comes in, or walks up to them: a wheelchair, the
    // street in the doors' glass and the cat's coat.
    const relief = dot()
    put(wearOneShader(new THREE.MeshStandardMaterial({ map: dot(), bumpMap: relief, roughnessMap: relief, metalnessMap: relief, vertexColors: true }), 'museum-chair'), { asked: true })
    put(streetGlassShader(new THREE.MeshStandardMaterial()), { asked: true })
    put(createCatFurMaterial({ vertexColors: true, length: 0.02 }), { asked: true })
    return scene
}

const canKindle = gl => Boolean(gl.extensions?.has?.('KHR_parallel_shader_compile'))
// A look every few milliseconds, between the page's own work, whether the next
// is linked, and then one drawn, into a single pixel. `done` once all are.
const LOOK_MS = 6
const PATIENCE_MS = 8000
// `may`: whether this is a moment for it.
function kindle(gl, scene, done = () => {}, { may = museumMayBuild, place = 'hall' } = {}) {
    const camera = new THREE.PerspectiveCamera()
    camera.position.z = 3
    shareOneLit(scene, place)
    shareOneFlat(scene)
    shareOneEffect(scene)
    asMuseumPage(gl, scene, () => gl.compile(scene, camera))
    const things = scene.children.filter(({ isMesh, isPoints }) => isMesh || isPoints)
    const waiting = things.filter(({ userData }) => !userData.asked)
    let until = performance.now() + PATIENCE_MS
    // Any question to the graphics side waits for all it has been given: the page
    // would stand still for as long as a shader takes. So none till it is through.
    const context = gl.getContext()
    let busy = null
    const through = () => {
        if (!busy) return true
        if (context.getSyncParameter(busy, context.SYNC_STATUS) !== context.SIGNALED) return false
        context.deleteSync(busy)
        busy = null
        return true
    }
    const scissor = new THREE.Vector4()
    const look = () => {
        if (!waiting.length || gl.getContext().isContextLost()) return done()
        if (!may()) {
            until = performance.now() + PATIENCE_MS
            return window.setTimeout(look, LOOK_MS * 10)
        }
        if (performance.now() > until) return done()
        if (!through()) return window.setTimeout(look, LOOK_MS)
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
            busy = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0)
            context.flush()
        }
        return window.setTimeout(look, LOOK_MS)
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
let spare = null
let finest = null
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
            spare = gl
            // (Asked while nothing is under way. Later on the page would stand still for the answer.)
            finest = gl.capabilities.getMaxAnisotropy()
            return kindle(gl, firstScraps(), resolve)
        } catch { return resolve() }
    })
    return ahead
}

// While somebody reads the start screen: what every photo room is made of. The
// next room they look at, or step into, then only has its own specialities left.
let roomsAsked = false
export async function kindleMuseumRooms(may) {
    if (roomsAsked || !spare) return
    roomsAsked = true
    await ahead
    const { commonSurfaces } = await import('./photoRooms/commonSurfaces')
    const { scene, put } = bench()
    commonSurfaces().forEach(material => put(material))
    await new Promise(resolve => kindle(spare, scene, resolve, { may, place: 'room' }))
}

export async function kindleMuseumShaders(gl) {
    if (kept?.gl === gl) return
    if (finest !== null) gl.capabilities.getMaxAnisotropy = () => finest
    if (!canKindle(gl)) return
    // Held on to: a shader nobody wears is thrown away.
    kept = { gl }
    // (Not before the spare one has them: the driver would build each twice.)
    await ahead
    const scene = kept.scene = firstScraps()
    shareOneLit(scene)
    shareOneFlat(scene)
    shareOneEffect(scene)
    // Only asked for: drawing with one the driver knows takes no time.
    if (!gl.getContext().isContextLost()) asMuseumPage(gl, scene, () => gl.compile(scene, new THREE.PerspectiveCamera()))
}
