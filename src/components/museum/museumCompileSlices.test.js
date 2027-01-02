import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { compileInSlices, createMuseumProgramKeeper, museumIntoOnePixel, museumMeetPrograms, museumProgramsPerSlice, museumWarmDraw, uploadMuseumTextures } from './museumCompileSlices'

function renderer(parallel) {
    const drawn = []
    const shown = []
    return {
        drawn,
        shown,
        extensions: { has: name => parallel && name === 'KHR_parallel_shader_compile' },
        getScissor: target => target,
        getScissorTest: () => false,
        setScissor() {},
        setScissorTest() {},
        render(scene, camera) {
            const visible = []
            scene.traverse(object => { if (object.isMesh && object.layers.test(camera.layers)) visible.push(object.name) })
            drawn.push(visible)
            shown.push(scene.visible)
        },
    }
}

describe('museumIntoOnePixel', () => {
    // (As three counts: in the page's pixels, rounded down.)
    it.each([2, 1.52, 1, 0.99, 0.8, 0.68, 0.45])('leaves a pixel to draw into at a ratio of %s', ratio => {
        const box = vi.fn()
        museumIntoOnePixel({ getPixelRatio: () => ratio, setScissor: box, setScissorTest() {} })
        const [x, y, width, height] = box.mock.calls[0]
        expect([x, y]).toEqual([0, 0])
        expect(Math.floor(width * ratio)).toBeGreaterThanOrEqual(1)
        expect(Math.floor(height * ratio)).toBeLessThanOrEqual(2)
    })
})

describe('museumWarmDraw', () => {
    // Seven meshes over three programs, in a scene kept hidden like a rehearsed room.
    const room = () => {
        const scene = new THREE.Scene()
        scene.visible = false
        scene.add(new THREE.AmbientLight())
        const materials = ['a', 'b', 'c'].map(name => Object.assign(new THREE.MeshBasicMaterial(), { name }))
        for (let index = 0; index < 7; index += 1) scene.add(Object.assign(new THREE.Mesh(undefined, materials[index % 3]), { name: `m${index}` }))
        const camera = new THREE.PerspectiveCamera()
        const gl = renderer(true)
        const programs = new Map(materials.map(material => [material, { ready: true, isReady() { return this.ready } }]))
        gl.properties = { get: material => ({ currentProgram: programs.get(material) }) }
        return { scene, camera, gl, program: index => programs.get(materials[index]) }
    }

    it('draws every object once, one new program per frame, and leaves the scene as it was', () => {
        const { scene, camera, gl } = room()
        const step = museumWarmDraw(scene, camera, { gl })
        expect([step(gl), step(gl), step(gl)]).toEqual([false, false, true])
        expect(gl.drawn).toEqual([['m0', 'm3', 'm6'], ['m1', 'm4'], ['m2', 'm5']])
        expect(gl.shown).toEqual([true, true, true])
        expect(scene.visible).toBe(false)
        expect(scene.children.every(object => object.layers.mask === 1 && object.frustumCulled) && camera.layers.mask === 1).toBe(true)
    })

    it('takes one way of drawing with a program a step: each is finished on its own', () => {
        const { scene, camera, gl } = room()
        const own = gl.properties.get(scene.children[1].material)
        const glow = Object.assign(new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending }), { name: 'glow' })
        const haze = new THREE.MeshBasicMaterial({ transparent: true })
        gl.properties = { get: () => own }
        const objects = [scene.children[1], ...[glow, haze, glow].map((material, index) => Object.assign(new THREE.Mesh(undefined, material), { name: `way${index}` }))]
        scene.add(...objects)
        const step = museumWarmDraw(scene, camera, { gl, objects })
        expect([step(gl), step(gl), step(gl)]).toEqual([false, false, true])
        expect(gl.drawn).toEqual([['m0'], ['way0', 'way2'], ['way1']])
    })

    it('leaves what it is told to for a later step, and is not done before that', () => {
        const { scene, camera, gl } = room()
        const step = museumWarmDraw(scene, camera, { gl })
        const except = object => object.name !== 'm1'
        expect([step(gl, { except }), step(gl, { except })]).toEqual([false, false])
        expect(gl.drawn).toEqual([['m1']])
        expect([step(gl), step(gl)]).toEqual([false, true])
        expect(gl.drawn.slice(1)).toEqual([['m0', 'm3', 'm4', 'm6'], ['m2', 'm5']])
    })

    it('draws only with programs that are there already while asked to go lightly', () => {
        const { scene, camera, gl } = room()
        const step = museumWarmDraw(scene, camera, { gl })
        expect(step(gl)).toBe(false)
        scene.add(Object.assign(new THREE.Mesh(undefined, scene.children[1].material), { name: 'late' }))
        for (let frame = 0; frame < 400; frame += 1) expect(step(gl, { light: true })).toBe(false)
        expect(gl.drawn).toEqual([['m0', 'm3', 'm6']])
        // (Nor has all that waiting used up its patience.)
        expect([step(gl), step(gl)]).toEqual([false, true])
        expect(gl.drawn.slice(1)).toEqual([['m1', 'm4'], ['m2', 'm5']])
    })

    it('leaves an object until its program has linked, and waits for programs still to come', () => {
        const { scene, camera, gl, program } = room()
        program(0).ready = false
        let compiled = false
        const step = museumWarmDraw(scene, camera, { gl, settled: () => compiled })
        expect([step(gl), step(gl), step(gl)]).toEqual([false, false, false])
        expect(gl.drawn.flat()).toEqual(['m1', 'm4', 'm2', 'm5'])
        program(0).ready = true
        compiled = true
        expect(step(gl)).toBe(true)
        expect(gl.drawn.at(-1)).toEqual(['m0', 'm3', 'm6'])
    })

    it('says when nothing was ready, so that nobody in a hurry asks again in the same frame', () => {
        const { scene, camera, gl, program } = room()
        for (const each of [0, 1, 2]) program(each).ready = false
        const step = museumWarmDraw(scene, camera, { gl })
        expect([step(gl), step.drew]).toEqual([false, 0])
        program(1).ready = true
        expect([step(gl), step.drew]).toEqual([false, 2])
        // It gives up after so many tries: all in one frame, that was before anything had linked.
        let tries = 0
        while (!step(gl)) tries += 1
        expect(tries).toBeGreaterThan(200)
        expect(gl.drawn.flat()).toEqual(['m1', 'm4'])
    })

    it('keeps its lights while another warm-up beside it finishes first', () => {
        const [first, second] = [room(), room()]
        // One scene inside the other, as an album wing is inside the gallery.
        first.scene.add(second.scene)
        const inner = second.scene.children.find(object => object.isLight)
        const lit = []
        const { render } = second.gl
        second.gl.render = (scene, camera) => { lit.push(inner.layers.test(camera.layers)); render(scene, camera) }
        const outer = museumWarmDraw(first.scene, first.camera, { gl: first.gl, objects: [first.scene.children.find(object => object.isMesh)] })
        const step = museumWarmDraw(second.scene, second.camera, { gl: second.gl })
        step(second.gl)
        while (!outer(first.gl));
        while (!step(second.gl));
        expect(lit).toEqual([true, true, true])
        expect(inner.layers.mask).toBe(1)
    })

    it('sends one large picture a frame, however few programs they need', () => {
        const { scene, camera, gl } = room()
        const big = () => Object.assign(new THREE.Texture({ width: 1024, height: 900 }), { needsUpdate: true })
        const material = new THREE.MeshBasicMaterial()
        const painted = Array.from({ length: 3 }, () => Object.assign(material.clone(), { map: big() }))
        const sent = new Map()
        const { get } = gl.properties
        const program = { isReady: () => true }
        gl.properties.get = value => value.isTexture ? sent.get(value) ?? {} : painted.includes(value) ? { currentProgram: program } : get(value)
        const boards = painted.map((each, index) => Object.assign(new THREE.Mesh(undefined, each), { name: `board${index}` }))
        const step = museumWarmDraw(scene, camera, { gl, objects: boards })
        scene.add(...boards)
        const frames = []
        for (let done = false; !done;) {
            done = step(gl)
            frames.push([step.fresh, step.sent])
            gl.drawn.at(-1).forEach(name => { const { map } = painted[Number(name.at(-1))]; sent.set(map, { __version: map.version }) })
        }
        expect(gl.drawn).toEqual([['board0'], ['board1'], ['board2']])
        // Only the first was a new program.
        expect(frames).toEqual([[1, true], [0, true], [0, true]])
    })

    it('links one program per slice without parallel compile', () => {
        expect([museumProgramsPerSlice(renderer(true)), museumProgramsPerSlice(renderer(false))]).toEqual([3, 1])
    })
})

describe('a material that wears two shaders', () => {
    // One worn by a plain thing and by repeated ones, and in the album too: it only remembers the last.
    const setting = async () => {
        vi.stubGlobal('requestAnimationFrame', resolve => queueMicrotask(resolve))
        const [scene, material] = [new THREE.Scene(), new THREE.MeshBasicMaterial()]
        const [plain, many] = [Object.assign(new THREE.Mesh(undefined, material), { name: 'plain' }), Object.assign(new THREE.InstancedMesh(undefined, material, 2), { name: 'many' })]
        many.geometry = plain.geometry
        scene.add(plain, many)
        const gl = renderer(true)
        const programs = { plain: { ready: true, isReady() { return this.ready } }, many: { ready: false, isReady() { return this.ready } } }
        const worn = { currentProgram: { isReady: () => true } }
        gl.properties = { get: () => worn }
        gl.info = { programs: [] }
        gl.compile = proxy => { worn.currentProgram = proxy.children[0].isInstancedMesh ? programs.many : programs.plain; gl.info.programs.push(worn.currentProgram) }
        return { scene, gl, programs, worn, done: () => vi.unstubAllGlobals() }
    }
    it('has each drawn by its own, one a step, and none before it has linked', async () => {
        const { scene, gl, programs, worn, done } = await setting()
        await compileInSlices(gl, scene, new THREE.PerspectiveCamera())
        // (The album's is put on again before the room is drawn.)
        worn.currentProgram = { isReady: () => true }
        const step = museumWarmDraw(scene, new THREE.PerspectiveCamera(), { gl })
        expect([step(gl), step(gl)]).toEqual([false, false])
        expect(gl.drawn.flat()).toEqual(['plain'])
        programs.many.ready = true
        expect(step(gl)).toBe(true)
        expect(gl.drawn.flat()).toEqual(['plain', 'many'])
        done()
    })
    it('waits for one that has not been asked for yet, whatever the material wore last', async () => {
        const { scene, gl, done } = await setting()
        const asking = compileInSlices(gl, scene, new THREE.PerspectiveCamera())
        const early = museumWarmDraw(scene, new THREE.PerspectiveCamera(), { gl, settled: () => false })
        await asking
        expect(early(gl)).toBe(false)
        expect(gl.drawn.flat()).toEqual(['plain'])
        done()
    })
    it('is not waited for for good: one that never links, or whose material is changed under it', async () => {
        const { scene, gl, worn, done } = await setting()
        await compileInSlices(gl, scene, new THREE.PerspectiveCamera())
        const step = museumWarmDraw(scene, new THREE.PerspectiveCamera(), { gl })
        let steps = 1
        while (!step(gl) && steps < 1000) steps += 1
        expect(steps).toBeGreaterThan(200)
        expect(steps).toBeLessThan(400)
        scene.children[1].material = new THREE.MeshBasicMaterial()
        worn.currentProgram = { isReady: () => false }
        const changed = museumWarmDraw(scene, new THREE.PerspectiveCamera(), { gl })
        for (steps = 1; !changed(gl) && steps < 1000; steps += 1);
        expect(steps).toBeLessThan(400)
        done()
    })
})

describe('museumMeetPrograms', () => {
    it('asks about each shader once it has linked, one at a time, and says when there are no more', async () => {
        vi.stubGlobal('requestAnimationFrame', resolve => queueMicrotask(resolve))
        const scene = new THREE.Scene()
        const materials = ['a', 'b'].map(name => new THREE.MeshBasicMaterial({ name }))
        materials.forEach(material => scene.add(new THREE.Mesh(undefined, material)))
        const programs = new Map(materials.map(material => [material, { ready: false, isReady() { return this.ready }, getUniforms: vi.fn() }]))
        const gl = { extensions: { has: () => true }, info: { programs: [] }, properties: { get: material => ({ currentProgram: programs.get(material) }) }, compile() {} }
        const meet = museumMeetPrograms(scene)
        expect(meet()).toBe(false)
        await compileInSlices(gl, scene, new THREE.PerspectiveCamera())
        vi.unstubAllGlobals()
        const [a, b] = [...programs.values()]
        const asked = () => [a, b].map(({ getUniforms }) => getUniforms.mock.calls.length)
        expect([meet(), asked()]).toEqual([true, [0, 0]])
        b.ready = true
        expect([meet(), asked()]).toEqual([true, [0, 1]])
        expect([meet(), asked()]).toEqual([true, [0, 1]])
        a.ready = true
        expect([meet(), asked()]).toEqual([false, [1, 1]])
    })
})

describe('a material in use elsewhere', () => {
    it('is asked for no other shader where it takes no light, and is where it does, or where the thing differs', async () => {
        vi.stubGlobal('requestAnimationFrame', resolve => queueMicrotask(resolve))
        const fog = new THREE.Fog()
        const scene = Object.assign(new THREE.Scene(), { fog })
        const names = ['mark', 'lit', 'repeated', 'changed', 'new']
        const materials = Object.fromEntries(names.map(name => [name, new THREE.MeshBasicMaterial({ name })]))
        const own = new Map(names.map(name => [materials[name], { currentProgram: {}, needsLights: false, __version: 0, instancing: false, fog }]))
        own.get(materials.lit).needsLights = true
        own.get(materials.changed).__version = -1
        own.set(materials.new, {})
        for (const name of names) scene.add(name === 'repeated' ? new THREE.InstancedMesh(undefined, materials[name], 1) : new THREE.Mesh(undefined, materials[name]))
        const compiled = []
        const gl = { extensions: { has: () => true }, info: { programs: [] }, properties: { get: material => own.get(material) }, compile: stage => compiled.push(stage.children[0].material.name) }
        await compileInSlices(gl, scene, new THREE.PerspectiveCamera())
        vi.unstubAllGlobals()
        expect(compiled.sort()).toEqual(['changed', 'lit', 'new', 'repeated'])
    })
})

describe('compileInSlices', () => {
    const run = async (pace, more = {}) => {
        vi.stubGlobal('requestAnimationFrame', resolve => { frames += 1; queueMicrotask(resolve) })
        let frames = 0
        const scene = new THREE.Scene()
        for (let index = 0; index < 3; index += 1) scene.add(new THREE.Mesh(undefined, new THREE.MeshBasicMaterial()))
        const gl = { extensions: { has: () => true }, info: { programs: [] }, compile: () => gl.info.programs.push({}) }
        await compileInSlices(gl, scene, new THREE.PerspectiveCamera(), undefined, { programsPerSlice: 1, ...(pace ? { pace } : {}), ...more })
        vi.unstubAllGlobals()
        return { frames, compiled: gl.info.programs.length }
    }
    it('asks for all at once where somebody waits', async () => {
        expect(await run({ mark() {}, behind: () => true }, { hurried: () => true })).toEqual({ frames: 0, compiled: 3 })
    })
    it('takes a frame a slice where nobody sets a pace', async () => {
        expect(await run(null)).toEqual({ frames: 3, compiled: 3 })
    })
    it('waits after each for as long as the pace says it is behind, and no longer', async () => {
        const waits = [2, 0, 1]
        let left = 0
        const pace = { mark: vi.fn(() => { left = waits.shift() }), behind: () => left-- > 0 }
        expect(await run(pace)).toEqual({ frames: 6, compiled: 3 })
        expect(pace.mark).toHaveBeenCalledTimes(3)
    })
})

describe('uploadMuseumTextures', () => {
    const picture = () => new THREE.DataTexture(new Uint8Array(4), 1, 1)
    const wearing = map => new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ map }))

    it('sends each picture in sight once, and leaves a closed room for later', async () => {
        const [shown, shut] = [picture(), picture()]
        const scene = new THREE.Scene()
        const closed = new THREE.Group()
        closed.visible = false
        closed.add(wearing(shut))
        scene.add(wearing(shown), wearing(shown), closed)
        const sent = []
        await uploadMuseumTextures({ initTexture: texture => sent.push(texture) }, scene)
        expect(sent).toEqual([shown])
    })

    it('stops as soon as it is no longer wanted', async () => {
        const scene = new THREE.Scene()
        scene.add(wearing(picture()), wearing(picture()), wearing(picture()))
        const sent = []
        await uploadMuseumTextures({ initTexture: texture => sent.push(texture) }, scene, { cancelled: () => sent.length === 1 })
        expect(sent).toHaveLength(1)
    })
})

describe('createMuseumProgramKeeper', () => {
    it('holds every finished program once, and stops at its limit', () => {
        const program = () => ({ usedTimes: 1 })
        const gl = { info: { programs: [program(), program()] } }
        const keep = createMuseumProgramKeeper({ limit: 3 })
        keep(gl)
        keep(gl)
        expect(gl.info.programs.map(({ usedTimes }) => usedTimes)).toEqual([2, 2])
        gl.info.programs.push(program())
        keep(gl)
        gl.info.programs.push(program())
        keep(gl)
        expect(gl.info.programs.map(({ usedTimes }) => usedTimes)).toEqual([2, 2, 2, 1])
    })
})
