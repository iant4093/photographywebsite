import { describe, expect, it } from 'vitest'
import { createMuseumChandelierGeometry, MUSEUM_CHANDELIER, MUSEUM_CHANDELIER_GLOW, museumChandelierGlows, museumChandelierLightCenters, museumChandelierSway } from './museumChandeliers'
import { MUSEUM_DIMENSIONS, museumVaultHeightAt } from './museumLayout'

describe('museum chandeliers', () => {
    it('seats the canopy against the vault and keeps every other vertex below it', () => {
        const geometries = createMuseumChandelierGeometry()
        const ceilingY = museumVaultHeightAt(0)
        for (const geometry of Object.values(geometries)) {
            const positions = geometry.getAttribute('position')
            for (let index = 0; index < positions.count; index += 1) {
                const x = positions.getX(index)
                const y = positions.getY(index) + ceilingY
                expect(y).toBeLessThanOrEqual(museumVaultHeightAt(x) + 0.011)
                expect(y).toBeGreaterThanOrEqual(6.38)
                expect(Math.abs(x)).toBeLessThan(MUSEUM_DIMENSIONS.hallHalfWidth - 3)
            }
            geometry.dispose()
        }
        expect(ceilingY - MUSEUM_CHANDELIER.bottomDrop).toBeGreaterThan(6)
    })

    it('keeps the opaline bowls clear of one another with a bounded geometry cost', () => {
        const separation = 2 * MUSEUM_CHANDELIER.armRadius * Math.sin(Math.PI / MUSEUM_CHANDELIER.armCount)
        expect(separation - 2 * MUSEUM_CHANDELIER.shadeRadius).toBeGreaterThan(0.4)
        const geometries = createMuseumChandelierGeometry()
        const triangles = Object.values(geometries).reduce((count, geometry) => count + (geometry.index ?? geometry.attributes.position).count / 3, 0)
        expect(Object.keys(geometries)).toHaveLength(4)
        // Chain, turned stem, scrolls, drip pans and strands of crystal: a few thousand
        // triangles, built once and instanced for every fixture.
        expect(triangles).toBeLessThan(6200)
        Object.values(geometries).forEach(geometry => geometry.dispose())
    })

    it('locates baked light pools at the shade cluster rather than inside the roof', () => {
        expect(museumChandelierLightCenters([[0, 7], [0, -7]], 8.3)).toEqual([[0, 6.94, 7], [0, 6.94, -7]])
    })

    it('centers one broad halo on the cluster and a tight halo inside every bowl', () => {
        const ceilingY = museumVaultHeightAt(0)
        const glows = museumChandelierGlows([[0, 7], [0, -9.5]], ceilingY)
        expect(glows).toHaveLength(2 * (MUSEUM_CHANDELIER.armCount + 1))
        const [ring, ...bowls] = glows.slice(0, MUSEUM_CHANDELIER.armCount + 1)
        expect(ring.radius).toBe(MUSEUM_CHANDELIER_GLOW.ringRadius)
        expect(ring.position[0]).toBe(0)
        expect(ring.position[2]).toBe(7)
        for (const bowl of bowls) {
            expect(Math.hypot(bowl.position[0], bowl.position[2] - 7)).toBeCloseTo(MUSEUM_CHANDELIER.armRadius)
            // Inside the opal bowl, between its base and rim.
            expect(bowl.position[1]).toBeGreaterThan(ceilingY - MUSEUM_CHANDELIER.shadeDrop - 0.08)
            expect(bowl.position[1]).toBeLessThan(ceilingY - MUSEUM_CHANDELIER.shadeDrop + 0.19)
        }
        // The broad halo stays clear of the vault so it never shows a cut line.
        expect(ring.position[1] + ring.radius * 0.55).toBeLessThan(ceilingY)
    })

    it('swings gently by itself, wider when the air is stirred, and never in step with its neighbour', () => {
        const still = Array.from({ length: 200 }, (_, step) => [...museumChandelierSway(step * 0.1, 0, 0, [0, 0])])
        const stirred = Array.from({ length: 200 }, (_, step) => [...museumChandelierSway(step * 0.1, 0, 1, [0, 0])])
        const next = Array.from({ length: 200 }, (_, step) => [...museumChandelierSway(step * 0.1, 1, 0, [0, 0])])
        const widest = list => Math.max(...list.flat().map(Math.abs))
        expect(widest(still)).toBeLessThan(0.012)
        expect(widest(stirred)).toBeGreaterThan(widest(still) * 3)
        expect(widest(stirred)).toBeLessThan(0.06)
        expect(still.some(([x], step) => Math.sign(x) !== Math.sign(next[step][0]))).toBe(true)
    })
})
