import { describe, expect, it } from 'vitest'
import { createMuseumFigure, loadMuseumFigures } from './museumFigures'
import { MUSEUM_FIGURES, shapeMuseumFigure } from './museumSculptures'

describe('the figures on the plinths', () => {
    it('come from plain numbers a worker can send, complete and lit from outside', () => {
        for (const name of Object.keys(MUSEUM_FIGURES)) {
            const { positions, normals, tones } = shapeMuseumFigure(name, true)
            expect(positions.length).toBeGreaterThan(300)
            expect([normals.length, tones.length]).toEqual([positions.length, positions.length])
            expect(positions.length % 9).toBe(0)
            for (let index = 0; index < normals.length; index += 300) expect(Math.hypot(normals[index], normals[index + 1], normals[index + 2])).toBeCloseTo(1)
        }
    })

    it('are made by the page where there are no workers', async () => {
        await loadMuseumFigures()
        const geometry = createMuseumFigure(Object.keys(MUSEUM_FIGURES)[0], true)
        for (const name of ['position', 'normal', 'uv', 'tone']) expect(geometry.getAttribute(name).count).toBe(geometry.getAttribute('position').count)
    })
})
