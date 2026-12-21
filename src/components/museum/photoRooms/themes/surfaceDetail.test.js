import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { SURFACES, detailed, surfaceDetail, surfaceUniforms } from './surfaceDetail'

const compile = material => {
    const source = THREE.ShaderLib[material.isMeshPhysicalMaterial ? 'physical' : 'standard']
    const shader = { uniforms: {}, vertexShader: source.vertexShader, fragmentShader: source.fragmentShader }
    material.onBeforeCompile(shader)
    return shader
}

describe('surface detail', () => {
    // jsdom has no 2D canvas: the texture is left unpainted.
    beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null) })

    it('gives every kind a full set of numbers', () => {
        const problems = Object.entries(SURFACES).filter(([, preset]) => !(preset.tile > 0)
            || [preset.albedo, preset.rough, preset.bump, preset.stainMix].some(list => list.length !== 3 || list.some(value => !Number.isFinite(value)))
            || preset.band.length !== 2 || !(preset.band[0] < preset.band[1]) || preset.stain.length !== 2)
        expect(problems.map(([kind]) => kind)).toEqual([])
    })

    it('injects the detail into a standard and a physical material', () => {
        const standard = compile(detailed('galvanised', { color: '#8b9097', metalness: 0.85, roughness: 0.3 }))
        const physical = compile(surfaceDetail(new THREE.MeshPhysicalMaterial({ clearcoat: 1 }), 'paint'))
        for (const shader of [standard, physical]) {
            expect(shader.vertexShader).toContain('vDetailPos = detailPlaced.xyz')
            expect(shader.fragmentShader).toContain('detailSample(vDetailPos')
            expect(shader.fragmentShader).toContain('roughnessFactor = clamp(roughnessFactor + dot(detailCentred')
            expect(shader.fragmentShader).toContain('metalnessFactor *= 1.0 - detailStained')
            expect(shader.fragmentShader).toContain('normal = normalize(abs(detailDet) * normal - detailGrad)')
            expect(shader.uniforms.detailAlbedo.value).toBeInstanceOf(THREE.Vector4)
        }
    })

    it('adds only the colour detail to an unlit material', () => {
        const source = THREE.ShaderLib.basic
        const shader = { uniforms: {}, vertexShader: source.vertexShader, fragmentShader: source.fragmentShader }
        surfaceDetail(new THREE.MeshBasicMaterial({ vertexColors: true }), 'paint').onBeforeCompile(shader)
        expect(shader.fragmentShader).toContain('detailSample(vDetailPos')
        expect(shader.fragmentShader).not.toContain('roughnessFactor = clamp')
        expect(shader.fragmentShader).not.toContain('detailGrad')
        expect(shader.vertexShader).toContain('vec3 detailNormal = normal;')
    })

    it('shares one program key between kinds and keeps their numbers apart', () => {
        const steel = detailed('steel', { color: '#cccccc' })
        const rust = detailed('rust', { color: '#cccccc' })
        expect(steel.customProgramCacheKey()).toBe(rust.customProgramCacheKey())
        expect(steel.userData.surfaceDetail.uniforms.detailStain.value.w).not.toBe(rust.userData.surfaceDetail.uniforms.detailStain.value.w)
    })

    it('takes overrides and refuses unknown kinds', () => {
        expect(surfaceUniforms('concrete', { tile: 3 }).detailAlbedo.value.w).toBe(3)
        expect(() => surfaceUniforms('marble')).toThrow(/Unknown surface kind/)
    })
})
