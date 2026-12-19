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

// Compile a scene's shaders a handful of programs at a time, a frame apart.
// All at once, a themed room's (or an album wing's) twenty-odd new programs
// keep the GPU busy for a tenth of a second or more, and the passage's frames
// wait on it. Each slice compiles stand-ins that share the real objects'
// geometry and material, lit by `root` (three keys programs by material,
// object kind and lights). What `view` shows goes first: if the passage ends
// before the rest is ready, only the unseen part is left. Gathering the
// stand-ins (which bounds every geometry) is sliced as well.
export async function compileInSlices(gl, root, camera, view = camera, { programsPerSlice = museumProgramsPerSlice(gl), cancelled = () => false } = {}) {
    const seen = new Set()
    const proxies = []
    const later = []
    root.updateMatrixWorld(true)
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4()
        .multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse))
    const objects = []
    root.traverse(object => {
        if ((object.isMesh || object.isPoints || object.isLine || object.isSprite) && !object.isSkinnedMesh && !object.isBatchedMesh) objects.push(object)
    })
    let sliceStart = now()
    for (const object of objects) {
        if (now() - sliceStart > SLICE_MS) {
            await nextFrame()
            if (cancelled()) return
            sliceStart = now()
        }
        for (const material of [object.material].flat()) {
            if (!material) continue
            const key = `${material.uuid}:${object.type}:${object.geometry?.uuid}:${Boolean(object.instanceColor)}`
            if (seen.has(key)) continue
            seen.add(key)
            let proxy = null
            if (object.isInstancedMesh) {
                proxy = new THREE.InstancedMesh(object.geometry, material, 1)
                proxy.instanceColor = object.instanceColor
            } else if (object.isMesh) proxy = new THREE.Mesh(object.geometry, material)
            else if (object.isPoints) proxy = new THREE.Points(object.geometry, material)
            else if (object.isLineSegments) proxy = new THREE.LineSegments(object.geometry, material)
            else if (object.isLine) proxy = new THREE.Line(object.geometry, material)
            else if (object.isSprite) proxy = new THREE.Sprite(material)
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
        slice.add(proxy)
        gl.compile(slice, camera, root)
        slice.remove(proxy)
        const programs = gl.info.programs?.length ?? 0
        if (programs - compiledAt >= programsPerSlice || now() - sliceStart > SLICE_MS) {
            compiledAt = programs
            await nextFrame()
            if (cancelled()) return
            sliceStart = now()
        }
    }
}

// Every texture a scene's materials use (maps and shader uniforms), except
// render targets, which already live on the GPU.
export function museumSceneTextures(root) {
    const found = new Set()
    const add = value => { if (value?.isTexture && !value.isRenderTargetTexture && value.image) found.add(value) }
    root.traverse(object => {
        for (const material of [object.material].flat()) {
            if (!material) continue
            for (const value of Object.values(material)) add(value)
            for (const uniform of Object.values(material.uniforms ?? {})) add(uniform?.value)
        }
    })
    return [...found]
}

const WARM_LAYER = 0
const WARM_LAYERS = 31
const scissor = new THREE.Vector4()

// Draw a scene into a single pixel, a slice of its objects at a time, from
// `camera` turned to each of `yaws`. The first draw of each object uploads
// its buffers and prepares its pipeline (macOS drivers finish compiling a
// program only then: on Firefox that wait is on the main thread); a whole
// wing or room at once was hundreds of buffer uploads and a third of a
// second of driver work in one frame of the passage. Lights are in every
// slice, so the programs match the real draw. Returns a step function: call
// it once per frame until it returns true. A step draws one slice, or, where
// programs link synchronously, as many as fit in a few milliseconds.
export function museumWarmDraw(root, camera, { slices = 6, yaws = [camera.rotation.y], gl = null } = {}) {
    const synchronous = gl && !gl.extensions?.has?.('KHR_parallel_shader_compile')
    const count = Math.min(WARM_LAYERS, synchronous ? WARM_LAYERS : slices)
    let next = 0
    const drawables = []
    root.traverse(object => {
        if (object.isLight) for (let slice = 0; slice < count; slice += 1) object.layers.enable(WARM_LAYER + 1 + slice)
        else if (object.isMesh || object.isPoints || object.isSprite || object.isLine) drawables.push(object)
    })
    drawables.forEach((object, index) => object.layers.enable(WARM_LAYER + 1 + index % count))
    const finish = () => root.traverse(object => {
        for (let index = 0; index < count; index += 1) object.layers.disable(WARM_LAYER + 1 + index)
    })
    const step = renderer => {
        if (next >= count) return true
        renderer.getScissor(scissor)
        const scissorTest = renderer.getScissorTest()
        const layers = camera.layers.mask
        const started = now()
        try {
            renderer.setScissorTest(true)
            renderer.setScissor(0, 0, 1, 1)
            do {
                camera.layers.set(WARM_LAYER + 1 + next)
                for (const yaw of yaws) {
                    camera.rotation.y = yaw
                    camera.updateMatrixWorld()
                    renderer.render(root, camera)
                }
                next += 1
            } while (synchronous && next < count && now() - started < SLICE_MS)
        } finally {
            camera.layers.mask = layers
            renderer.setScissor(scissor)
            renderer.setScissorTest(scissorTest)
        }
        if (next < count) return false
        finish()
        return true
    }
    // Abandoned part way (the visitor arrived first): leave no layers behind.
    step.cancel = () => {
        if (next < count) finish()
        next = count
    }
    return step
}
