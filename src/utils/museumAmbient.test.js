import { describe, expect, it } from 'vitest'
import { advanceMuseumAmbient, MUSEUM_AMBIENT_CYCLE, MUSEUM_AMBIENT_MAX_STEP, MUSEUM_AMBIENT_UNIFORMS } from './museumAmbient'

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
