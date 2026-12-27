import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { SIGNS } from './driveInSigns'
import { ROOF_SIGNS } from './rooftopSigns'
import { signSheet } from './signSheet'

describe('a sheet of signs', () => {
    it('shows each sign its own place, the right way up', () => {
        const sheet = signSheet('test', 200, 100, { left: [0, 0, 100, 50, () => {}], low: [100, 50, 100, 50, () => {}] })
        const uv = sheet.plane('low', 2, 1).getAttribute('uv')
        const [u, v] = [0, 1].map(axis => Array.from({ length: uv.count }, (_, index) => uv.array[index * 2 + axis]))
        expect([Math.min(...u), Math.max(...u), Math.min(...v), Math.max(...v)]).toEqual([0.5, 1, 0, 0.5])
        expect(sheet.plane('low', 2, 1)).toBe(sheet.plane('low', 2, 1))
        expect(sheet.fit(new THREE.PlaneGeometry(1, 1), 'left').getAttribute('uv').getY(0)).toBe(1)
    })

    it('never puts one over another, nor past the edge', () => {
        for (const { places, size: [width, height] } of [SIGNS, ROOF_SIGNS]) {
            const all = Object.entries(places)
            all.forEach(([name, [x, y, wide, high]], index) => {
                expect(x + wide, name).toBeLessThanOrEqual(width)
                expect(y + high, name).toBeLessThanOrEqual(height)
                for (const [other, [ox, oy, owide, ohigh]] of all.slice(index + 1)) expect(x < ox + owide && ox < x + wide && y < oy + ohigh && oy < y + high, `${name} and ${other}`).toBe(false)
            })
        }
    })
})
