import { expect, it } from 'vitest'
import { ShaderLib } from 'three'
import { createMuseumStreetGlass, museumStreetSurprise } from './museumStreetView'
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

it('sends a bicycle, a snowball or carol singers by now and then, each only when it could be there', () => {
    const seen = conditions => {
        const kinds = new Set()
        let busy = 0
        for (let now = 1.7e9; now < 1.7e9 + 6 * 3600; now += 2) {
            const surprise = museumStreetSurprise(now, conditions)
            if (surprise) { kinds.add(surprise.kind); busy += 2 }
        }
        expect(busy / (6 * 3600)).toBeLessThan(0.2)
        return [...kinds].sort()
    }
    expect(seen({ snow: true, festive: true, rain: false })).toEqual(['bicycle', 'carols', 'snowball'])
    expect(seen({ snow: true, festive: false, rain: false })).toEqual(['bicycle', 'snowball'])
    expect(seen({ snow: false, festive: false, rain: false })).toEqual(['bicycle'])
})
