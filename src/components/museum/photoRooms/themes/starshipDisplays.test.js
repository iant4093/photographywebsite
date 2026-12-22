import { describe, expect, it } from 'vitest'
import { asteroidGeometry, passingTraffic, shipModel } from './starshipDisplays'

describe('what passes the starship', () => {
    it('models each rock whole, within the reach the shuttle steers clear of', () => {
        for (const [seed, detail] of [[13, 6], [21, 3]]) {
            const position = asteroidGeometry(seed, detail).getAttribute('position')
            for (let index = 0; index < position.count; index += 1) {
                const r = Math.hypot(position.getX(index), position.getY(index), position.getZ(index))
                expect(r).toBeGreaterThan(0.2)
                expect(r).toBeLessThan(1.9)
            }
        }
    })
    it('keeps the drifting dust outside the hull', () => {
        const { geometry } = passingTraffic(200, 2)
        const way = geometry.getAttribute('way')
        for (let index = 0; index < 200; index += 1) expect(Math.hypot(way.getX(index), way.getY(index) - 3)).toBeGreaterThan(10)
        expect(geometry.getAttribute('position').count).toBe(way.count)
    })
    it('fits the ship model on the holotable', () => {
        const model = shipModel()
        model.computeBoundingSphere()
        expect(model.boundingSphere.radius * 1.25).toBeLessThan(0.95)
    })
})
