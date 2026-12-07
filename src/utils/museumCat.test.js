import { describe, expect, it } from 'vitest'
import { buildMuseumLayout } from './museumLayout'
import { createMuseumWheelchairs } from './museumWheelchairs'
import { isMuseumPositionWalkable } from './museumLayout'
import { MUSEUM_CAT, museumCatAt, museumCatRoute, museumCatSchedule } from './museumCat'

const layoutOf = counts => buildMuseumLayout(counts.map((count, index) => ({ id: `room-${index}`, name: `Room ${index}`,
    albums: Array.from({ length: count }, (_, album) => ({ albumId: `${index}-${album}` })) })))

describe('the gallery cat', () => {
    for (const counts of [[2], [6, 6], [6, 6, 26, 70, 12, 9, 30, 15]]) {
        it(`walks only open floor and keeps clear of the parked chairs (${counts.length} rooms)`, () => {
            const layout = layoutOf(counts)
            const chairs = createMuseumWheelchairs(layout)
            const schedule = museumCatSchedule(museumCatRoute(layout))
            for (let t = 0; t < schedule.length; t += 0.25) {
                const cat = museumCatAt(schedule, t)
                expect(isMuseumPositionWalkable(layout, cat.x, cat.z, MUSEUM_CAT.radius), `t=${t} at ${cat.x},${cat.z}`).toBe(true)
                for (const chair of chairs) {
                    const clear = Math.abs(cat.x - chair.position[0]) - chair.size[0] / 2 > 0.15
                        || Math.abs(cat.z - chair.position[2]) - chair.size[2] / 2 > 0.15
                    expect(clear, `t=${t} near ${chair.id}`).toBe(true)
                }
            }
        })
    }

    it('moves continuously round its loop and back to the start', () => {
        const schedule = museumCatSchedule(museumCatRoute(layoutOf([6, 6])))
        let previous = museumCatAt(schedule, 0)
        for (let t = 0.1; t <= schedule.length + 0.05; t += 0.1) {
            const cat = museumCatAt(schedule, t)
            expect(Math.hypot(cat.x - previous.x, cat.z - previous.z)).toBeLessThanOrEqual(MUSEUM_CAT.speed * 0.1 + 1e-6)
            previous = cat
        }
        expect(museumCatAt(schedule, schedule.length + 3)).toEqual(museumCatAt(schedule, 3))
    })
})
