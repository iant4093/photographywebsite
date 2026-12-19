import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { museumProgramsPerSlice, museumWarmDraw } from './museumCompileSlices'

function renderer(parallel) {
    const drawn = []
    return {
        drawn,
        extensions: { has: name => parallel && name === 'KHR_parallel_shader_compile' },
        getScissor: target => target,
        getScissorTest: () => false,
        setScissor() {},
        setScissorTest() {},
        render(scene, camera) {
            const visible = []
            scene.traverse(object => { if (object.isMesh && object.layers.test(camera.layers)) visible.push(object.name) })
            drawn.push(visible)
        },
    }
}

describe('museumWarmDraw', () => {
    it('draws every object once, a slice per frame, and leaves no layers behind', () => {
        const scene = new THREE.Scene()
        scene.add(new THREE.AmbientLight())
        for (let index = 0; index < 7; index += 1) scene.add(Object.assign(new THREE.Mesh(), { name: `m${index}` }))
        const camera = new THREE.PerspectiveCamera()
        const gl = renderer(true)
        const step = museumWarmDraw(scene, camera, { slices: 3, gl })
        const results = [step(gl), step(gl), step(gl)]
        expect(results).toEqual([false, false, true])
        expect(gl.drawn.flat().sort()).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6'])
        expect(scene.children.every(object => object.layers.mask === 1) && camera.layers.mask === 1).toBe(true)
    })

    it('links one program per slice without parallel compile', () => {
        expect([museumProgramsPerSlice(renderer(true)), museumProgramsPerSlice(renderer(false))]).toEqual([3, 1])
    })
})
