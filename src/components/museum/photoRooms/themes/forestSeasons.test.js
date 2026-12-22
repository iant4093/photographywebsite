import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { CROWNS, crownFor, dye, fallenClumps, snowLaden } from './forestSeasons'

describe('the outdoor rooms through the year', () => {
    it('gives every tree of a season its colours, all of them used, and leaves summer as painted', () => {
        expect(crownFor(3, 'summer')).toBeNull()
        for (const season of Object.keys(CROWNS)) {
            const worn = new Set(Array.from({ length: 60 }, (_, index) => crownFor(index, season)))
            expect(worn.size).toBe(CROWNS[season].length)
        }
    })

    it('keeps how bright a clump of leaves was when it is dyed', () => {
        const [lit, shaded] = [2, 0.5].map(k => dye(new THREE.Color(k, k, k), ['#ff8000', '#ff8000'], 0))
        expect(lit.r / shaded.r).toBeCloseTo(4)
        expect(lit.r).toBeGreaterThan(lit.g)
        // Blossom and snow light up even in shade.
        const [glowing] = [dye(new THREE.Color(0.1, 0.1, 0.1), ['#ffffff', '#ffffff', 0.9], 0)]
        expect(glowing.r).toBeGreaterThan(0.9)
    })

    it('lays snow on top of a crown and leaves the leaf showing underneath, without touching the original', () => {
        const ball = new THREE.SphereGeometry(1, 12, 8)
        ball.setAttribute('color', new THREE.BufferAttribute(new Float32Array(ball.getAttribute('position').count * 3).fill(1), 3))
        const laden = snowLaden(ball).getAttribute('color')
        const last = laden.count - 1
        expect(laden.getX(0)).toBeGreaterThan(0.9)
        expect(laden.getX(last)).toBeLessThan(0.4)
        expect(ball.getAttribute('color').getX(last)).toBe(1)
    })

    it('lays fallen clumps flat where they are put', () => {
        const clumps = fallenClumps([{ x: 4, z: -7, size: 1, colour: '#ff0000' }, { x: 5, z: -7, size: 1, colour: '#00ff00' }])
        clumps.computeBoundingBox()
        expect(clumps.boundingBox.min.y).toBeCloseTo(0.018)
        expect(clumps.boundingBox.max.y).toBeCloseTo(0.018)
        expect(clumps.boundingBox.max.x).toBeCloseTo(5.5)
        expect(clumps.getAttribute('color').getX(0)).toBe(1)
    })
})
