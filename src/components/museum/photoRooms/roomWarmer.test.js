import * as THREE from 'three'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoomWarmer, dearestFirst, loadOf, shapesToSend } from './roomWarmer'

const warm = vi.hoisted(() => ({ steps: 0, needed: 2 }))
vi.mock('../museumCompileSlices', () => ({ museumWarmDraw: () => {
    const step = (gl, { light }) => { warm.steps += 1; warm.light = light; step.fresh = step.drew = light ? 0 : 1; return !light && warm.steps >= warm.needed }
    step.cancel = () => {}
    return step
} }))

const MB = 1024 * 1024
function room(sizes) {
    const scene = new THREE.Scene()
    for (const megabytes of sizes) {
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(megabytes * MB / 4), 4))
        scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()))
    }
    return scene
}
function renderer() {
    const sent = []
    return { sent, autoClear: true, initTexture: vi.fn(), render: vi.fn(scene => { sent.push(Object.values(scene.children[0].geometry.attributes).reduce((sum, { array }) => sum + array.byteLength / MB, 0)) }) }
}
const steady = (waits = 1) => ({ behind: () => false, mark: vi.fn(), forget() {}, waits })

describe('getting a room ready', () => {
    beforeEach(() => { warm.steps = 0 })
    it('sends shapes by weight, never a room’s worth in a frame, and none twice', () => {
        const gl = renderer()
        const scene = room([0.5, 0.5, 0.5, 3, 0.25])
        const warmer = createRoomWarmer(gl, scene, null, { pace: steady() })
        let frames = 0
        while (!warmer.step()) if ((frames += 1) > 40) throw new Error('never done')
        // (One piece too big for a load goes alone.)
        expect(gl.sent).toEqual([1, 0.5, 3, 0.25])
        expect(shapesToSend(scene)).toHaveLength(0)
        const listeners = scene.children[0].geometry._listeners.dispose.length
        for (let visit = 0; visit < 3; visit += 1) {
            scene.children[0].geometry.dispose()
            expect(shapesToSend(scene)).toHaveLength(1)
            const again = createRoomWarmer(renderer(), scene, null, { pace: steady() })
            while (!again.step());
        }
        expect(scene.children[0].geometry._listeners.dispose).toHaveLength(listeners)
        expect(gl.autoClear).toBe(true)
    })
    it('waits for the graphics side: one owed in the passage, two where somebody is waiting', () => {
        const gl = renderer()
        const warmer = createRoomWarmer(gl, room([1]), null, { pace: { ...steady(), behind: line => line < 2 } })
        for (let frame = 0; frame < 10; frame += 1) expect(warmer.step()).toBe(false)
        expect(gl.render).not.toHaveBeenCalled()
        expect([1, 2, 3].map(() => warmer.step({ line: 2, hurried: true }))).toEqual([false, false, true])
    })
    it('takes bigger loads where they are taken in stride, smaller where they are not', () => {
        const quick = renderer()
        const slow = renderer()
        const run = (gl, waits) => { const warmer = createRoomWarmer(gl, room(Array(24).fill(0.5)), null, { pace: steady(waits) }); for (let frame = 0; frame < 60; frame += 1) if (warmer.step()) return }
        run(quick, 0)
        warm.steps = 0
        run(slow, 3)
        expect(quick.sent).toEqual([1, 2, 4, 5])
        expect(Math.max(...slow.sent.slice(1))).toBe(0.5)
    })
    it('makes no new shader in the middle of a flight, and says when there is nothing more to do now', () => {
        const pace = { ...steady(), owed: 0, behind: () => pace.owed > 0, mark: () => { pace.owed += 1 } }
        const warmer = createRoomWarmer(renderer(), room([]), null, { pace })
        const flying = { line: 1, light: true }
        // (The shadow map first.)
        expect([warmer.step(flying), warmer.making(), warmer.busy()]).toEqual([false, false, true])
        pace.owed = 0
        expect([warmer.step(flying), warm.light, warmer.making(), warmer.busy()]).toEqual([false, true, false, true])
        expect(warmer.step({ line: 1 })).toBe(true)
        expect([warm.light, warmer.making(), warmer.busy()]).toEqual([false, true, true])
        pace.owed = 0
        expect([warmer.making(), warmer.busy()]).toEqual([false, false])
    })
    it('draws the dearest shaders first, and leaves nothing out', () => {
        const scene = new THREE.Scene()
        const worked = Object.assign(new THREE.MeshStandardMaterial(), { onBeforeCompile() {} })
        const add = (name, material) => scene.add(Object.assign(new THREE.Mesh(undefined, material), { name }))
        add('sign', new THREE.MeshBasicMaterial())
        add('lit', new THREE.MeshStandardMaterial())
        add('glow', new THREE.ShaderMaterial({ fragmentShader: 'void main() {}' }))
        add('metal', worked)
        add('screens', new THREE.ShaderMaterial({ fragmentShader: ' '.repeat(16000) }))
        expect(dearestFirst(scene).map(object => object.name)).toEqual(['screens', 'metal', 'lit', 'glow', 'sign'])
    })
    it('makes one shader of its look-alikes before any is asked for, however late the room’s things came', () => {
        const scene = new THREE.Scene()
        const [painted, plain] = [new THREE.MeshStandardMaterial({ map: new THREE.Texture(), vertexColors: true }), new THREE.MeshStandardMaterial()]
        scene.add(new THREE.Mesh(new THREE.BoxGeometry(), painted), new THREE.Mesh(new THREE.BoxGeometry(), plain))
        createRoomWarmer(renderer(), scene, null, { pace: steady() })
        expect([Boolean(plain.map), plain.vertexColors]).toEqual([Boolean(painted.map), painted.vertexColors])
    })
    it('takes at least one, and stops at what does not fit', () => {
        const list = [5, 1, 1]
        expect(loadOf(list, 2, x => x)).toEqual({ load: [5], bytes: 5 })
        expect(loadOf(list, 2, x => x)).toEqual({ load: [1, 1], bytes: 2 })
    })
})
