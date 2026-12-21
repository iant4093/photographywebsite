import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { museumProgramsPerSlice, museumWarmDraw } from './museumCompileSlices'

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

    it('links one program per slice without parallel compile', () => {
        expect([museumProgramsPerSlice(renderer(true)), museumProgramsPerSlice(renderer(false))]).toEqual([3, 1])
    })
})
