import * as THREE from 'three'

const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
const now = () => performance.now()
// Main-thread time a slice may take before it waits for the next frame.
const SLICE_MS = 6

// Firefox links shader programs synchronously (no KHR_parallel_shader_compile)
// and a cold link there takes tens of milliseconds: one program per frame.
// Elsewhere a link only starts in the GPU process, but a burst of them still
// holds up its frames, so a few at a time.
export function museumProgramsPerSlice(gl) {
    return gl.extensions?.has?.('KHR_parallel_shader_compile') ? 3 : 1
}

// A scene kept hidden (a room rehearsed in a hidden <Activity>) has
// `visible` off, and three then skips its lights and everything in it.
function whileShown(root, run) {
    const visible = root.visible
    root.visible = true
    try {
        return run()
    } finally {
        root.visible = visible
    }
}

// The shader each object of a scene is to be drawn with there, noted as it is
// asked for (compileInSlices), for its first draw (museumWarmDraw). A material
// only knows the last it was given: worn by plain and by repeated things, or
// in two places lit differently, that is often another.
const asked = new WeakMap()
const wearing = (object, material) => `${material.uuid}:${object.type}:${Boolean(object.isInstancedMesh)}:${object.geometry?.uuid}:${Boolean(object.instanceColor)}`

// One that takes no light (a mark on the floor, a glow) and is drawn already,
// in the hall or the album, is drawn here by the shader it has: three asks for
// another only where the thing itself differs. Asked for one anyway, it wears
// that at once, still linking, in the very frame the visitor is looking at,
// and the page stands still until it is done.
function dressed(gl, object, material, fog) {
    const own = gl.properties?.get(material)
    return Boolean(own?.currentProgram) && own.needsLights === false && own.__version === material.version
        && Boolean(own.instancing) === Boolean(object.isInstancedMesh) && Boolean(own.instancingColor) === Boolean(object.instanceColor)
        && (!material.fog || own.fog === fog)
}

// Compile a scene's shaders a handful of programs at a time, a frame apart.
// All at once, a themed room's (or an album wing's) twenty-odd new programs
// keep the GPU busy for a tenth of a second or more, and the passage's frames
// wait on it. Each slice compiles stand-ins that share the real objects'
// geometry and material, lit by `root` (three keys programs by material,
// object kind and lights). What `view` shows goes first: if the passage ends
// before the rest is ready, only the unseen part is left. Gathering the
// stand-ins (which bounds every geometry) is sliced as well.
// `pace` ({ mark, behind }, a createGraphicsPace), where given: the next slice
// also waits for the graphics side to be done with the last, for as long as
// `behind` says so (it has a limit of its own). `hurried()`: nothing moves and
// somebody waits for it all, so it is asked for at once: the driver links as many
// beside one another as it has hands.
const HURRIED_MS = 30
export async function compileInSlices(gl, root, camera, view = camera, { programsPerSlice = museumProgramsPerSlice(gl), cancelled = () => false, pace = null, hurried = () => false } = {}) {
    const seen = new Set()
    const keys = new Map()
    const noted = asked.get(root) ?? new Map()
    asked.set(root, noted)
    noted.all = false
    const proxies = []
    const later = []
    root.updateMatrixWorld(true)
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4()
        .multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse))
    const objects = []
    root.traverse(object => {
        if ((object.isMesh || object.isPoints || object.isLine || object.isSprite)
            && (!object.isSkinnedMesh || object.userData.standIn)) objects.push(object)
    })
    let sliceStart = now()
    for (const object of objects) {
        if (now() - sliceStart > (hurried() ? HURRIED_MS : SLICE_MS)) {
            await nextFrame()
            if (cancelled()) return
            sliceStart = now()
        }
        for (const material of [object.material].flat()) {
            if (!material) continue
            const key = wearing(object, material)
            if (seen.has(key) || dressed(gl, object, material, root.fog)) continue
            seen.add(key)
            let proxy = null
            // A batch stands in for itself: it cannot share its matrices with a copy.
            // So do the copies of the visitors (museumVisitorStandIns).
            if (object.isBatchedMesh || object.userData.standIn) proxy = object
            else if (object.isInstancedMesh) {
                proxy = new THREE.InstancedMesh(object.geometry, material, 1)
                proxy.instanceColor = object.instanceColor
            } else if (object.isMesh) proxy = new THREE.Mesh(object.geometry, material)
            else if (object.isPoints) proxy = new THREE.Points(object.geometry, material)
            else if (object.isLineSegments) proxy = new THREE.LineSegments(object.geometry, material)
            else if (object.isLine) proxy = new THREE.Line(object.geometry, material)
            else if (object.isSprite) proxy = new THREE.Sprite(material)
            if (proxy) keys.set(proxy, [...keys.get(proxy) ?? [], [key, material]])
            if (proxy) (!object.frustumCulled || frustum.intersectsObject(object) ? proxies : later).push(proxy)
        }
    }
    proxies.push(...later)
    // One stand-in at a time (already-compiled ones cost nothing), and a
    // frame's pause after every few new programs or a slice's worth of time.
    const slice = new THREE.Scene()
    let compiledAt = gl.info.programs?.length ?? 0
    sliceStart = now()
    for (const proxy of proxies) {
        if (!proxy.parent) slice.add(proxy)
        whileShown(root, () => gl.compile(proxy.parent === slice ? slice : proxy, camera, root))
        slice.remove(proxy)
        for (const [key, material] of keys.get(proxy)) noted.set(key, gl.properties?.get(material).currentProgram ?? null)
        const programs = gl.info.programs?.length ?? 0
        if (hurried() ? now() - sliceStart > HURRIED_MS : programs - compiledAt >= programsPerSlice || now() - sliceStart > SLICE_MS) {
            compiledAt = programs
            pace?.mark()
            do {
                await nextFrame()
                if (cancelled()) return
            } while (pace?.behind())
            sliceStart = now()
        }
    }
    noted.all = true
}

// Before its first draw with a shader three asks the graphics side what numbers it
// takes, and the page stands still until that is through with whatever it is at.
// Asked as soon as it has linked, while nothing else is going on, that is nothing:
// `meet()`, once a frame, asks about one of those a scene was given (compileInSlices),
// and says whether there are any left.
export function museumMeetPrograms(root) {
    const met = new Set()
    return () => {
        const programs = [...asked.get(root)?.values() ?? []].filter(program => program && !met.has(program))
        const next = programs.find(program => program.isReady?.() ?? true)
        if (next) {
            met.add(next)
            next.getUniforms?.()
        }
        return programs.length > (next ? 1 : 0)
    }
}

// three frees a program with the last material that wears it. An album wing is
// got ready for every painting somebody stops at and let go of at the next, and
// took its shaders with it: the same dozen were built again at each, for a
// whole visit. Finished ones are kept (this holds a share in each), up to a
// number no visit but a very long one comes to.
export function createMuseumProgramKeeper({ limit = 700 } = {}) {
    const held = new WeakSet()
    let last = null
    let count = 0
    // Call it after each frame: with nothing new it only looks at the last one.
    return gl => {
        const programs = gl.info?.programs
        if (!programs?.length || (programs.length === count && programs.at(-1) === last)) return
        for (const program of programs) {
            if (held.has(program) || programs.length > limit) continue
            held.add(program)
            program.usedTimes += 1
        }
        count = programs.length
        last = programs.at(-1)
    }
}

// Every texture a scene's materials use (maps and shader uniforms), except
// render targets, which already live on the GPU. `shown` leaves out what is
// hidden now (a closed room's come with the room).
export function museumSceneTextures(root, { shown = false } = {}) {
    const found = new Set()
    root[shown ? 'traverseVisible' : 'traverse'](object => addTexturesOf(object, found))
    return [...found]
}

function addTexturesOf(object, found) {
    const add = value => { if (value?.isTexture && !value.isRenderTargetTexture && value.image) found.add(value) }
    for (const material of [object.material].flat()) {
        if (!material) continue
        for (const value of Object.values(material)) add(value)
        for (const uniform of Object.values(material.uniforms ?? {})) add(uniform?.value)
    }
    return found
}

// Sends the textures of what `root` shows to the GPU a few milliseconds' worth
// at a time. Done while its programs link in the background, the first frame
// finds them there; left to that frame, it took over a second for the gallery's.
export async function uploadMuseumTextures(gl, root, { cancelled = () => false, slice = 12 } = {}) {
    let started = now()
    for (const texture of museumSceneTextures(root, { shown: true })) {
        if (now() - started > slice) {
            await new Promise(resolve => setTimeout(resolve, 0))
            started = now()
        }
        if (cancelled()) return
        gl.initTexture(texture)
    }
}

// Programs already drawn with once, by any warm-up: the driver has them, so a
// second room that shares them goes through in a few frames. And how: it finishes
// one anew for every way it is mixed with what is behind it, and for whatever else
// the corners of a shape carry, which takes as long again. Sparks, lamps and
// snowflakes by the same program were six in one step, and a third of a second.
const built = new WeakMap()
const isBuilt = (program, way) => Boolean(built.get(program)?.has(way))
const noteBuilt = (program, way) => { if (built.has(program)) built.get(program).add(way); else built.set(program, new Set([way])) }
const carried = new WeakMap()
function corners({ attributes }) {
    if (!carried.has(attributes)) carried.set(attributes, Object.entries(attributes).map(([name, { itemSize, normalized, array }]) => `${name}${itemSize}${normalized ? 'n' : ''}${array?.constructor.name}`).sort().join())
    return carried.get(attributes)
}
function wayOf({ isPoints, isLine, geometry }, material) {
    const { blending, transparent, premultipliedAlpha, blendEquation, blendSrc, blendDst, blendSrcAlpha, blendDstAlpha, colorWrite, alphaToCoverage } = material
    const solid = blending === THREE.NoBlending || (blending === THREE.NormalBlending && !transparent)
    const mixed = solid ? 'solid' : blending === THREE.CustomBlending ? [blendEquation, blendSrc, blendDst, blendSrcAlpha, blendDstAlpha].join() : `${blending}${premultipliedAlpha ? 'p' : ''}`
    // (What is lit is mostly work for each pixel, and that is not done again for other corners.)
    const shape = material.isShaderMaterial && geometry ? corners(geometry) : ''
    return `${isPoints ? 'points' : isLine ? 'line' : ''} ${mixed}${colorWrite ? '' : ' unseen'}${alphaToCoverage ? ' covered' : ''} ${shape}`
}
// Pixels of new textures one step may send: a room's painted ceiling, carpets and
// boards in the same frame kept the GPU from the screen for a fifth of a second.
const TEXELS_PER_STEP = 1024 * 1024
const museumTexels = ({ image }) => (image?.width ?? 0) * (image?.height ?? 0)
const WARM_LAYER = 1
// Draws from here on land in a single pixel. three counts a scissor in the page's
// pixels and rounds down: a machine drawing at less than the screen's own sharpness
// got none at all, and a draw of nothing gets nothing ready.
export const museumIntoOnePixel = renderer => {
    const side = Math.ceil(1 / (renderer.getPixelRatio?.() || 1))
    renderer.setScissorTest(true)
    renderer.setScissor(0, 0, side, side)
}
const scissor = new THREE.Vector4()

// Draw every object of a scene once into a single pixel, a few new shader
// programs (or new ways to draw with one) per call. The first draw of a program is when macOS drivers finish
// building it (and the first draw of an object uploads its buffers): tens of
// milliseconds each on a first visit, so a whole room in a handful of slices
// froze the passage for a second. An object waits its turn until its program
// has linked, so no draw blocks on a compile still running in the background.
// Lights are in every draw, so the programs match the real one. Returns a
// step function: call it once per frame until it returns true. Where programs
// link synchronously a step takes as many as fit in a few milliseconds. Called
// with `light`, it leaves what would hold up the picture for another time.
// `settled` says whether every program has been requested yet; `objects` draws
// only those of the scene's; a step's `except` leaves some for a later one.
// How many steps in a row may find nothing that is ready: a shader that never
// links must not keep the rest waiting for good.
const PATIENCE = 300
export function museumWarmDraw(root, camera, { programsPerStep = 1, objectsPerStep = 40, gl = null, settled = () => true, objects = null } = {}) {
    const synchronous = Boolean(gl?.extensions) && !gl.extensions.has?.('KHR_parallel_shader_compile')
    let waiting = []
    const lights = []
    root.traverse(object => {
        if (object.isLight) lights.push(object)
        else if (!objects && (object.isMesh || object.isPoints || object.isSprite || object.isLine)) waiting.push(object)
    })
    if (objects) waiting.push(...objects)
    const drawn = new Set()
    let finished = false
    let idle = 0
    const finish = () => { finished = true }
    // (Not noted while the scene is still being asked for: not asked for yet.)
    const programOf = (renderer, object, material) => {
        const noted = asked.get(root)
        return noted?.get(wearing(object, material)) ?? (noted && !noted.all ? null : renderer.properties?.get(material).currentProgram) ?? null
    }
    const programsOf = (renderer, object) => [object.material].flat().filter(Boolean).map(material => ({ program: programOf(renderer, object, material), material, way: wayOf(object, material) }))
    const texturesOf = new Map()
    // The textures an object would send to the GPU with its first draw.
    const unsent = (renderer, object) => {
        if (!renderer.properties) return []
        if (!texturesOf.has(object)) texturesOf.set(object, [...addTexturesOf(object, new Set())])
        const left = texturesOf.get(object).filter(texture => texture.version > 0 && renderer.properties.get(texture).__version !== texture.version)
        texturesOf.set(object, left)
        return left
    }
    // The next objects to draw: up to the step's share of programs not drawn before, and of new pictures.
    // `light`: only what is drawn with programs there already.
    const take = (renderer, light, except) => {
        const batch = []
        const rest = []
        let fresh = 0
        let texels = 0
        const sending = new Set()
        for (const object of waiting) {
            if (batch.length >= objectsPerStep || except?.(object)) {
                rest.push(object)
                continue
            }
            const programs = programsOf(renderer, object)
            const ready = programs.every(({ program }) => (program ? program.isReady?.() ?? true : settled()))
            const added = programs.filter(({ program, material, way }) => (program ? !isBuilt(program, way) : !drawn.has(material))).length
            if (!ready || (added && (light || (fresh + added > programsPerStep && fresh)))) {
                rest.push(object)
                continue
            }
            const pictures = unsent(renderer, object).filter(texture => !sending.has(texture))
            const size = pictures.reduce((sum, texture) => sum + museumTexels(texture), 0)
            if (size && texels && texels + size > TEXELS_PER_STEP) {
                rest.push(object)
                continue
            }
            texels += size
            pictures.forEach(texture => sending.add(texture))
            programs.forEach(({ program, material, way }) => {
                if (program) noteBuilt(program, way)
                else drawn.add(material)
            })
            fresh += added
            batch.push(object)
        }
        waiting = rest
        step.fresh = fresh
        step.drew = batch.length
        step.sent = texels > TEXELS_PER_STEP / 4
        return batch
    }
    const step = (renderer, { light = false, except = null } = {}) => {
        if (finished) return true
        const started = now()
        const layers = camera.layers.mask
        renderer.getScissor(scissor)
        const scissorTest = renderer.getScissorTest()
        let drew = 0
        try {
            museumIntoOnePixel(renderer)
            camera.layers.set(WARM_LAYER)
            // For this step only: a room and an album wing are often got ready in
            // turns, and the first to be done put out the other's lights with its
            // own, leaving the rest to be built for a world without any.
            lights.forEach(light => light.layers.enable(WARM_LAYER))
            do {
                const batch = take(renderer, light, except)
                if (!batch.length) break
                drew += batch.length
                const culled = batch.map(object => object.frustumCulled)
                batch.forEach(object => {
                    object.layers.enable(WARM_LAYER)
                    object.frustumCulled = false
                })
                try {
                    whileShown(root, () => renderer.render(root, camera))
                } finally {
                    batch.forEach((object, index) => {
                        object.layers.disable(WARM_LAYER)
                        object.frustumCulled = culled[index]
                    })
                }
            } while (synchronous && waiting.length && now() - started < SLICE_MS)
        } finally {
            lights.forEach(light => light.layers.disable(WARM_LAYER))
            camera.layers.mask = layers
            renderer.setScissor(scissor)
            renderer.setScissorTest(scissorTest)
        }
        if (light || except) return false
        idle = drew ? 0 : idle + 1
        if ((waiting.length || !settled()) && idle < PATIENCE) return false
        finish()
        return true
    }
    // How many programs the last step was the first to draw with.
    step.fresh = 0
    // Whether it sent a large picture.
    step.sent = false
    // How many objects it drew: none means the rest are still linking.
    step.drew = 0
    // Abandoned part way (the visitor arrived first): leave no layers behind.
    step.cancel = finish
    return step
}
