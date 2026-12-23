import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { COIN_SECONDS, COINS, FEED_SECONDS, slideCoin, stepTankFish, TANK, tankFish } from './ReefTouch'

describe('feeding the aquarium', () => {
    it('brings every fish up to the surface and lets it sink back, never through the glass', () => {
        const shoal = tankFish(5)
        const top = shoal.map(() => 0)
        const dt = 1 / 60
        for (let t = 0; t < 30; t += dt) shoal.forEach((fish, index) => {
            const { at } = stepTankFish(fish, t, dt, t - 5)
            expect(Math.abs(at.x)).toBeLessThanOrEqual(TANK.x)
            expect(Math.abs(at.z)).toBeLessThanOrEqual(TANK.z)
            if (t > 5 && t < 5 + FEED_SECONDS) top[index] = Math.max(top[index], at.y)
            if (t > 25) { expect(at.y).toBeLessThan(1.14); expect(fish.move.length()).toBeLessThan(0.5) }
        })
        for (const y of top) expect(y).toBeGreaterThan(1.15)
    })
})

describe('the chest’s coins', () => {
    it('slide, fall and settle flat on the sand without ever jumping', () => {
        const [at, was, euler] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Euler()]
        for (let index = 0; index < COINS; index += 1) {
            let out = false
            for (let age = 0; age < COIN_SECONDS - 3; age += 1 / 60) {
                was.copy(at)
                if (!slideCoin(index, age, at, euler)) continue
                if (out) expect(at.distanceTo(was)).toBeLessThan(0.075)
                out = true
                expect(at.y).toBeGreaterThan(0)
            }
            expect(at.y).toBeLessThan(0.01)
            expect(Math.abs(euler.x) + Math.abs(euler.z)).toBeLessThan(0.01)
            expect(slideCoin(index, COIN_SECONDS + 1, at, euler)).toBe(0)
        }
    })
})
