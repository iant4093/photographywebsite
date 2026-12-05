import { describe, expect, it } from 'vitest'
import { advanceMuseumAmbient, applyMuseumLeafSway, MUSEUM_AMBIENT_CYCLE, MUSEUM_AMBIENT_MAX_STEP, MUSEUM_AMBIENT_UNIFORMS } from './museumAmbient'

const clock = (time = 0) => ({ museumAmbientTime: { value: time }, museumAmbientMotion: { value: 1 } })

describe('museum ambient clock', () => {
    it('advances by the frame delta, capped so a stalled frame cannot jump the motion', () => {
        const uniforms = clock()
        expect(advanceMuseumAmbient(0.016, false, uniforms)).toBeCloseTo(0.016)
        expect(advanceMuseumAmbient(2, false, uniforms)).toBeCloseTo(0.016 + MUSEUM_AMBIENT_MAX_STEP)
        expect(uniforms.museumAmbientMotion.value).toBe(1)
    })

    it('holds still under reduced motion and ignores invalid deltas', () => {
        const uniforms = clock(12)
        expect(advanceMuseumAmbient(0.016, true, uniforms)).toBe(12)
        expect(uniforms.museumAmbientMotion.value).toBe(0)
        expect(advanceMuseumAmbient(Number.NaN, false, uniforms)).toBe(12)
        expect(advanceMuseumAmbient(-1, false, uniforms)).toBe(12)
        expect(uniforms.museumAmbientMotion.value).toBe(1)
    })

    it('wraps long sessions to keep shader time precise', () => {
        const uniforms = clock(MUSEUM_AMBIENT_CYCLE - 0.01)
        expect(advanceMuseumAmbient(0.03, false, uniforms)).toBeCloseTo(0.02)
    })
})

describe('plant leaf sway', () => {
    it('bends leaf tips from the shared clock after the standard vertex setup', () => {
        const shader = { uniforms: {}, vertexShader: 'void main() {\n#include <begin_vertex>\n#include <project_vertex>\n}' }
        // Three passes the renderer as a second argument; it must be ignored.
        applyMuseumLeafSway(shader, { museumAmbientTime: undefined })
        expect(shader.uniforms.museumAmbientTime).toBe(MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime)
        expect(shader.vertexShader.startsWith('uniform float museumAmbientTime;')).toBe(true)
        const body = shader.vertexShader
        expect(body.indexOf('#include <begin_vertex>')).toBeLessThan(body.indexOf('transformed.y +='))
        expect(body.indexOf('transformed.y +=')).toBeLessThan(body.indexOf('#include <project_vertex>'))
        // Weighted by the squared distance along the blade: roots never move.
        expect(body).toContain('transformed.z * transformed.z')
        expect(body).toContain('#ifdef USE_INSTANCING')
    })
})
