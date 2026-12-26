import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { MUSEUM_FINISH, applyMuseumFinish, museumFinish, museumFinishKind } from './museumGalleryFinish'
import { museumDisplayPartFinish } from './museumDisplayGeometry'
import { museumGalleryDisplayParts, museumReadingProps } from './museumDecor'

function compiled(material, renderer = null) {
    const shader = {
        uniforms: {},
        vertexShader: THREE.ShaderLib.physical.vertexShader,
        fragmentShader: THREE.ShaderLib.physical.fragmentShader,
    }
    material.onBeforeCompile(shader, renderer)
    return shader
}

describe('museum gallery finishes', () => {
    it('shares one stable prop object per finish and one program key across finishes', () => {
        expect(museumFinish('brass')).toBe(museumFinish('brass'))
        // The finish is a uniform: brass and stone compile to the same program.
        expect(museumFinish('brass').customProgramCacheKey()).toBe(museumFinish('stone').customProgramCacheKey())
        // Its own frame or the world's is a switch, not a second shader.
        expect(museumFinish('fur', { local: true }).customProgramCacheKey()).toBe(museumFinish('fur').customProgramCacheKey())
        expect(museumFinishKind('missing')).toBe(MUSEUM_FINISH.none)
        expect(() => museumFinish('leaf', { chain: () => {} })).toThrow()
    })

    it('patches every injection point and sets the finish uniform', () => {
        const material = applyMuseumFinish(new THREE.MeshPhysicalMaterial(), 'stone')
        const shader = compiled(material)
        expect(shader.uniforms.museumFinishKind.value).toBe(MUSEUM_FINISH.stone)
        expect(shader.vertexShader).toContain('vMfPos = (modelMatrix * mfWorld).xyz')
        expect(shader.fragmentShader).toContain('museumFinish(floor(vMfKind + 0.5)')
        expect(shader.fragmentShader).toContain('totalEmissiveRadiance *= mfTint')
    })

    it('chains an existing shader patch and reads the finish from an attribute', () => {
        let chained = 0
        const props = museumFinish('none', { attribute: true, chain: () => { chained += 1 }, chainKey: 'test-chain' })
        const shader = compiled({ onBeforeCompile: props.onBeforeCompile })
        expect(chained).toBe(1)
        expect(shader.vertexShader).toContain('attribute float museumFinish;')
        expect(shader.uniforms.museumFinishKind).toBeUndefined()
        expect(props.customProgramCacheKey()).toContain('test-chain')
    })

    it('classifies display parts by their surface and tone', () => {
        expect(museumDisplayPartFinish({ surface: 'wood', color: '#a18a72' })).toBe(MUSEUM_FINISH.none)
        expect(museumDisplayPartFinish({ surface: 'brass', color: '#a48754' })).toBe(MUSEUM_FINISH.brass)
        expect(museumDisplayPartFinish({ surface: 'brass', color: '#2f2a25' })).toBe(MUSEUM_FINISH.iron)
        expect(museumDisplayPartFinish({ surface: 'brass', color: '#c6c2b8' })).toBe(MUSEUM_FINISH.nickel)
        expect(museumDisplayPartFinish({ surface: 'ceramic', color: '#ded1b6' })).toBe(MUSEUM_FINISH.glaze)
        expect(museumDisplayPartFinish({ surface: 'ceramic', color: '#d2c3a6', finish: 'stone' })).toBe(MUSEUM_FINISH.stone)
    })

    it('gives the plinths stone, the books cloth and paper, and the guestbook leather', () => {
        const sculpture = museumGalleryDisplayParts({ id: 's', kind: 'sculpture', position: [0, 0, 0], rotationY: 0, variant: 0 })
        const finishes = new Set(sculpture.filter(part => part.surface === 'ceramic').map(part => part.finish))
        expect(finishes.has('stone')).toBe(true)
        const desk = { position: [0, 0.525, 6.4], surfaceY: 1.05, countertop: { size: [4.2, 0.08, 1.4] } }
        const reading = new Set(museumReadingProps({ desk, rooms: [] }).map(part => part.finish))
        for (const finish of ['cloth', 'paper', 'leather', 'brass', 'nickel']) expect(reading.has(finish)).toBe(true)
    })
})
