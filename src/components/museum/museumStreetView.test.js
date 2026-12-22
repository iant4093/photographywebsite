import { expect, it } from 'vitest'
import { ShaderLib } from 'three'
import { createMuseumStreetGlass } from './museumStreetView'
import { MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'

it('puts the street into the door glass, under the same sky as the skylights', () => {
    const { glass } = createMuseumStreetGlass()
    const shader = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader }
    glass.onBeforeCompile(shader)
    expect(shader.vertexShader).toContain('vStreet = (modelMatrix')
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance = streetView(')
    expect(shader.fragmentShader).not.toMatch(/undefined|NaN/)
    expect(shader.uniforms.skyWeather).toBe(MUSEUM_SKY_UNIFORMS.skyWeather)
    glass.dispose()
})
