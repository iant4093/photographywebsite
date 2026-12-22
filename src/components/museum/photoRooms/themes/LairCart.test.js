import { describe, expect, it } from 'vitest'
import { CART, cartAlong, swingLoad } from './LairCart'

describe('the lair’s gondola', () => {
    it('crosses the whole cave with a stop half way, never jumping', () => {
        expect(cartAlong(0)).toBe(0)
        expect(cartAlong(12.8)).toBeCloseTo(0.5, 3)
        expect(cartAlong(24)).toBeCloseTo(1, 6)
        for (let t = 0; t < 24; t += 1 / 60) expect(Math.abs(cartAlong(t + 1 / 60) - cartAlong(t))).toBeLessThan(0.003)
    })
    it('has its load swing on after the brake, then hang still', () => {
        const load = { angle: 0, speed: 0 }
        const dt = 1 / 60
        let [after, late] = [0, 0]
        for (let t = 0; t < 40; t += dt) {
            swingLoad(load, 26 * (cartAlong(t + dt) - 2 * cartAlong(t) + cartAlong(t - dt)) / dt / dt, dt)
            if (t > CART.stop + 0.3 && t < CART.stop + 2) after = Math.max(after, Math.abs(load.angle))
            if (t > 38) late = Math.max(late, Math.abs(load.angle))
        }
        expect(after).toBeGreaterThan(0.15)
        expect(after).toBeLessThan(0.5)
        expect(late).toBeLessThan(0.05)
    })
})
