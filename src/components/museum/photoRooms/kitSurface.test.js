import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { SURFACE_PRESETS, surfaceDetail } from './kit'

// A standard material's shader as three hands it to onBeforeCompile.
function standardShader() {
    const source = THREE.ShaderLib.physical
    return { uniforms: THREE.UniformsUtils.clone(source.uniforms), vertexShader: source.vertexShader, fragmentShader: source.fragmentShader }
}

describe('surfaceDetail', () => {
    it('gives every preset the same program, differing only in uniforms', () => {
        const materials = Object.keys(SURFACE_PRESETS).map(preset => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#808080' }), preset))
        const keys = new Set(materials.map(material => material.customProgramCacheKey()))
        expect([...keys]).toEqual(['kit-surface'])
        const scales = new Set(materials.map(material => material.userData.surface.surfaceA.value.x))
        expect(scales.size).toBeGreaterThan(3)
    })

    it('patches the colour, roughness, metalness and normal stages', () => {
        const material = surfaceDetail(new THREE.MeshStandardMaterial(), 'paintedMetal', { local: true, chips: 0.2 })
        const shader = standardShader()
        material.onBeforeCompile(shader)
        expect(shader.vertexShader).toContain('vSurfacePos = mix(')
        for (const stage of ['surfaceChipMask', 'roughnessFactor *= mix(surfaceD.y', 'metalnessFactor = mix(metalnessFactor, surfaceD.x', 'surfaceGrad']) {
            expect(shader.fragmentShader).toContain(stage)
        }
        expect(shader.uniforms.surfaceLocal.value).toBe(1)
        expect(shader.uniforms.surfaceA.value.w).toBe(0.2)
    })

    it('keeps an existing patch and its cache key, without doubling the noise functions', () => {
        const material = new THREE.MeshStandardMaterial()
        material.onBeforeCompile = shader => { shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nfloat kitHash(vec3 p) { return 0.0; }\n// sway') }
        material.customProgramCacheKey = () => 'reef-sway'
        surfaceDetail(material, 'stone')
        const shader = standardShader()
        material.onBeforeCompile(shader)
        expect(material.customProgramCacheKey()).toBe('reef-sway+kit-surface')
        expect(shader.fragmentShader).toContain('// sway')
        expect(shader.fragmentShader.split('float kitHash(vec3').length).toBe(2)
    })
})
