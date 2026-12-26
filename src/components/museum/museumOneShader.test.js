import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { wearOneShader } from './museumOneShader'

// What three hands a material as it puts its shader together in a room with these lights.
function built(material, { points = 0, shadows = 0, enabled = true } = {}) {
    const shader = { isRawShaderMaterial: material.isRawShaderMaterial, numPointLights: points, numSpotLights: 1, numDirLights: 1, numDirLightShadows: shadows,
        uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.physical.uniforms),
        vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader }
    material.onBeforeCompile(shader, { shadowMap: { enabled } })
    return shader
}

describe('one shader for every room', () => {
    it('is put together the same whatever the lights, and keeps what the material had to add', () => {
        const material = new THREE.MeshStandardMaterial()
        material.onBeforeCompile = shader => { shader.fragmentShader = `// its own\n${shader.fragmentShader}` }
        wearOneShader(material, 'test')
        const [hall, room] = [built(material), built(material, { points: 4, shadows: 1 })]
        for (const name of ['numPointLights', 'numSpotLights', 'numDirLights', 'numDirLightShadows', 'shadowMapEnabled', 'isRawShaderMaterial']) expect(hall[name]).toBe(room[name])
        expect(hall.fragmentShader).toBe(room.fragmentShader)
        expect(hall.fragmentShader.startsWith('// its own')).toBe(true)
        expect(hall.isRawShaderMaterial).toBe(false)
        // Phones have no shadows anywhere.
        expect(built(material, { enabled: false }).numDirLightShadows).toBe(0)
    })

    it('passes over the lights that are out, in three\'s own words', () => {
        const { fragmentShader } = built(wearOneShader(new THREE.MeshStandardMaterial(), 'test'))
        for (const kind of ['point', 'spot']) expect(fragmentShader).toMatch(new RegExp(`if \\( ${kind}Light\\.color != vec3\\( 0\\.0 \\) \\) \\{`))
        expect(fragmentShader).toContain('directionalLightShadow.shadowIntensity > 0.0')
        const count = text => [text.split('{').length, text.split('}').length]
        const [open, close] = count(fragmentShader)
        const [wasOpen, wasClose] = count(THREE.ShaderChunk.lights_fragment_begin)
        expect(open - close).toBe(wasOpen - wasClose)
    })

    it('fills the places of missing lights, and lets a room\'s own shadow map be', () => {
        const { uniforms } = built(wearOneShader(new THREE.MeshStandardMaterial(), 'test'))
        const lamp = { position: new THREE.Vector3(), color: new THREE.Color('red'), distance: 3, decay: 2 }
        uniforms.pointLights.value = [lamp]
        expect(uniforms.pointLights.value).toHaveLength(4)
        expect(uniforms.pointLights.value[0]).toBe(lamp)
        expect(uniforms.pointLights.value[3].color.getHex()).toBe(0)
        uniforms.pointLights.value = []
        expect(uniforms.pointLights.value[0].color.getHex()).toBe(0)
        expect(uniforms.directionalLightShadows.value[0].shadowIntensity).toBe(0)
        expect(uniforms.directionalShadowMap.needsUpdate).toBe(true)
        expect(uniforms.directionalShadowMap.value[0].isDepthTexture).toBe(true)
        uniforms.directionalLightShadows.value = [{ shadowIntensity: 1 }]
        expect(uniforms.directionalShadowMap.needsUpdate).toBe(false)
    })

    it('tells apart what does make another shader', () => {
        const names = [{}, { alphaTest: 0.5 }, { transparent: true }, { side: THREE.DoubleSide }, { map: new THREE.Texture() }, { vertexColors: true }]
            .map(options => wearOneShader(new THREE.MeshStandardMaterial(options), 'test').customProgramCacheKey())
        expect(new Set(names).size).toBe(names.length)
        expect(wearOneShader(new THREE.MeshStandardMaterial({ color: 'red' }), 'test').customProgramCacheKey()).toBe(names[0])
        expect(wearOneShader(new THREE.MeshStandardMaterial(), 'test', 'm7').customProgramCacheKey()).not.toBe(names[0])
    })
})
