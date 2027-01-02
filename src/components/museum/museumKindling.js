import * as THREE from 'three'
import { museumEarlyEffects, shareOneEffect } from './museumOneEffect'
import { shareOneFlat } from './museumOneFlat'
import { shareOneLit } from './museumOneLit'
import { asMuseumPage, setMuseumCeilingLamps } from './museumOneShader'
import { MUSEUM_REFLECTIONS_SIZE } from './museumReflections'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'
import { museumHasArrived, museumMayBuild, museumUntouchedFor } from '../../utils/museumAhead'
import { museumFree, museumStandsStill } from '../../utils/museumStill'
import { isFirefoxBrowser, museumCeilingLamps, museumSpareCanvas, supportsImmersiveGallery, usesTouchControls } from '../../utils/museumSupport'
// (It changes what three writes: a shader built from other words is of no use to the gallery.)
import '../../utils/museumLightLoop'

// The page takes a second to put the gallery together, and the graphics side had
// nothing to do for it: then it built its shaders, and the page waited. Now that
// nearly everything wears the same few, they can be asked for as soon as there
// is a canvas, on scraps that wear what the gallery will, and are there when it is.
let kept = null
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
    // The other holds up whatever is drawn meanwhile: only on the page before the gallery.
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
    // (The one with everything: lacquered wood, velvet.)
    put(applyMuseumFinish(new THREE.MeshPhysicalMaterial({ clearcoat: 0.5 }), 'brass'))
    put(new THREE.MeshStandardMaterial())
    put(new THREE.MeshBasicMaterial())
    put(applyMuseumFinish(new THREE.MeshStandardMaterial(), 'brass'), { repeated: true })
    put(applyMuseumFinish(new THREE.MeshPhysicalMaterial({ clearcoat: 0.5, transparent: true, depthWrite: false }), 'glass'), { repeated: true })
    return scene
}
// (In files of their own, asked for together with the gallery's.)
const more = import('./museumMoreScraps')
more.catch(() => {})
// The gallery's small lights name themselves as its own code is read (earlyEffect).
let effectsThere = null
const effects = new Promise(resolve => { effectsThere = resolve })
export const kindleMuseumEffects = () => effectsThere()
async function moreScraps() {
    const [{ putMoreScraps }] = await Promise.all([more, effects])
    const { scene, put } = bench()
    putMoreScraps(put)
    putEffects(put, false)
    return scene
}
const putEffects = (put, unseen) => museumEarlyEffects.filter(each => each.unseen === unseen)
    .forEach(({ material, as }) => put(material, { repeated: as === 'repeated', points: as === 'points' }))
// What nobody sees from the entrance, whichever way they turn.
async function unseenScraps() {
    const [{ putUnseenScraps }] = await Promise.all([more, effects])
    const { scene, put } = bench()
    putUnseenScraps(put)
    putEffects(put, true)
    return scene
}

const canKindle = gl => Boolean(gl.extensions?.has?.('KHR_parallel_shader_compile'))
// Builds what `scenes` (each there already, or on its way) wear. A look every few
// milliseconds, between the page's own work, whether the next is linked, and then
// one drawn, into a single pixel. Resolves once all are. `may`: whether this is a
// moment for it. `line`: how many may wait at the graphics side at a time.
const LOOK_MS = 6
const PATIENCE_MS = 8000
function kindle(gl, scenes, { may = museumMayBuild, place = 'hall', line = () => 1 } = {}) {
    const camera = new THREE.PerspectiveCamera()
    camera.position.z = 3
    const waiting = []
    const later = []
    const programOf = ({ object }) => gl.properties.get(object.material).currentProgram
    let coming = scenes.length
    let until = performance.now() + PATIENCE_MS
    for (const each of scenes) void Promise.resolve(each).then(scene => {
        shareAll(scene, place)
        asMuseumPage(gl, scene, () => gl.compile(scene, camera))
        for (const object of scene.children) if (object.isMesh || object.isPoints) {
            object.visible = false
            const queue = object.userData.asked ? later : waiting
            queue.push({ scene, object })
        }
        until = performance.now() + PATIENCE_MS
    }).catch(() => {}).finally(() => { coming -= 1 })
    // Any question to the graphics side waits for all it has been given: the page
    // would stand still for as long as a shader takes. So none till it is through,
    // and then what there is to ask about all that are linked by now.
    const context = gl.getContext()
    const busy = []
    const through = () => {
        while (busy.length && context.getSyncParameter(busy[0], context.SYNC_STATUS) === context.SIGNALED) context.deleteSync(busy.shift())
        return !busy.length
    }
    const known = new Set()
    const askAbout = () => {
        for (const each of waiting) {
            const program = programOf(each)
            if (known.has(program) || !program?.isReady()) continue
            program.getUniforms()
            program.getAttributes()
            known.add(program)
        }
    }
    const scissor = new THREE.Vector4()
    const drawInOnePixel = ({ scene, object }) => {
        object.visible = true
        gl.getScissor(scissor)
        const scissorTest = gl.getScissorTest()
        gl.setScissorTest(true)
        gl.setScissor(0, 0, 1, 1)
        try {
            asMuseumPage(gl, scene, () => gl.render(scene, camera))
        } finally {
            gl.setScissor(scissor)
            gl.setScissorTest(scissorTest)
            object.visible = false
        }
        busy.push(context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0))
        context.flush()
    }
    return new Promise(resolve => {
        const look = () => {
            if (!waiting.length && !coming && later.length && !museumHasArrived()) waiting.push(later.shift())
            if ((!waiting.length && !coming) || context.isContextLost()) return resolve()
            if (!waiting.length || !may()) {
                until = performance.now() + PATIENCE_MS
                return window.setTimeout(look, waiting.length ? LOOK_MS * 10 : LOOK_MS * 3)
            }
            if (performance.now() > until) return resolve()
            if (through()) askAbout()
            while (busy.length < line()) {
                const next = waiting.findIndex(each => known.has(programOf(each)))
                if (next < 0) break
                drawInOnePixel(waiting.splice(next, 1)[0])
            }
            return window.setTimeout(look, LOOK_MS)
        }
        window.setTimeout(look, LOOK_MS)
    })
}
function shareAll(scene, place) {
    shareOneLit(scene, place)
    shareOneFlat(scene)
    shareOneEffect(scene)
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
export function kindleMuseumAhead() {
    if (ahead || !supportsImmersiveGallery()) return ahead
    const touch = usesTouchControls()
    try {
        const canvas = museumSpareCanvas()
        const gl = new THREE.WebGLRenderer({ canvas, context: canvas.getContext('webgl2'), antialias: !isFirefoxBrowser() })
        if (!canKindle(gl)) return ahead = Promise.resolve()
        spare = gl
        // (Asked while nothing is under way. Later on the page would stand still for the answer.)
        finest = gl.capabilities.getMaxAnisotropy()
        gl.debug.checkShaderErrors = false
        // (As MuseumScene and its canvas have it, or none of these would be of any use to them.)
        setMuseumCeilingLamps(museumCeilingLamps(touch))
        gl.shadowMap.enabled = !touch
        gl.shadowMap.type = THREE.PCFShadowMap
        setMuseumRenderer(gl, touch)
        // (In the gallery itself the graphics side shall never be without work.)
        ahead = kindle(gl, [firstScraps(), moreScraps()], { line: () => (museumHasArrived() ? 2 : 1) })
            .then(() => (museumHasArrived() ? undefined : kindleUnseen()))
    } catch { ahead = Promise.resolve() }
    return ahead
}

let unseen = null
const kindleUnseen = options => unseen ??= kindle(spare, [unseenScraps()], options)

// While somebody reads the start screen: what every photo room is made of. The next
// room they look at, or step into, then only has its own specialities left. And
// what visitors wear.
// Whoever sets off before that is given them where they stand still for a while,
// far apart: each holds the picture up for a moment, which beside a print it
// would do all the same.
// (Not when they have just arrived somewhere: they are about to look round.)
const STANDS_MS = 1500
const APART_MS = 1300
const ARRIVED_MS = 2500
async function visitors() {
    const { museumVisitorScraps } = await import('./museumVisitorScraps')
    const { scene } = bench()
    scene.add(...museumVisitorScraps())
    scene.updateMatrixWorld(true)
    return scene
}
let roomsAsked = false
export async function kindleMuseumRooms(setOff) {
    if (roomsAsked || !spare) return
    roomsAsked = true
    await ahead
    const { commonSurfaces } = await import('./photoRooms/commonSurfaces')
    const { scene, put } = bench()
    commonSurfaces().forEach(material => put(material))
    let last = -Infinity
    const may = () => {
        if (!setOff()) return museumUntouchedFor(300)
        const now = performance.now()
        if (!museumFree()) last = now + ARRIVED_MS - APART_MS
        if (now - last < APART_MS || !museumStandsStill(STANDS_MS) || document.hidden) return false
        last = now
        return true
    }
    // (First what is behind the first door.)
    await kindleUnseen({ may })
    await kindle(spare, [scene], { may, place: 'room' })
    // (Whoever runs straight to a photograph needs those first, and often meets nobody.)
    await kindle(spare, [visitors()], { may })
}

export async function kindleMuseumShaders(gl) {
    if (kept?.gl === gl) return
    if (finest !== null) gl.capabilities.getMaxAnisotropy = () => finest
    if (!canKindle(gl)) return
    // Held on to: a shader nobody wears is thrown away.
    kept = { gl }
    // (Not before the spare one has them: the driver would build each twice.)
    await ahead
    kept.scenes = [firstScraps(), await moreScraps()]
    for (const scene of kept.scenes) {
        shareAll(scene, 'hall')
        // Only asked for: drawing with one the driver knows takes no time.
        if (!gl.getContext().isContextLost()) asMuseumPage(gl, scene, () => gl.compile(scene, new THREE.PerspectiveCamera()))
    }
}
