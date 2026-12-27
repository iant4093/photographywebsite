import { afterEach, describe, expect, it, vi } from 'vitest'
import { developmentMuseumFixtureAlbums } from './museumFixtureAlbums'
import { createMuseumHallDamask, createMuseumHallPlaster, museumHallStretches } from './museumHallWalls'
import { buildMuseumCatalog, buildMuseumLayout, MUSEUM_DIMENSIONS } from './museumLayout'

afterEach(() => vi.restoreAllMocks())

describe.each(['one', 'names', 'archive', 'many'])('the walls of a hall (%s)', (variant) => {
    const layout = buildMuseumLayout(buildMuseumCatalog(developmentMuseumFixtureAlbums(variant)))
    const stretches = museumHallStretches(layout)

    it('run from the front doors to the far end without a gap, an arch to every room', () => {
        for (const side of [-1, 1]) {
            const run = stretches.filter(stretch => stretch.side === side).sort((a, b) => b.z - a.z)
            expect(run[0].z + run[0].length / 2).toBeCloseTo(MUSEUM_DIMENSIONS.lobbyFrontZ)
            for (let index = 1; index < run.length; index += 1) expect(run[index].z + run[index].length / 2).toBeCloseTo(run[index - 1].z - run[index - 1].length / 2)
            expect(run.at(-1).z - run.at(-1).length / 2).toBeCloseTo(layout.hallBackZ)
        }
        expect(stretches.filter(stretch => stretch.arch).map(({ side, z }) => `${side}:${z}`).sort()).toEqual(layout.rooms.map(room => `${room.side}:${room.centerZ}`).sort())
    })

    it('are one piece of damask on the hall side of one piece of plaster', () => {
        const { geometry, show } = createMuseumHallDamask({ stretches, sconces: [{ side: 1, z: -14 }], tile: 2.6, reach: 30, end: { width: 9, height: 6, z: layout.hallBackZ + 0.1, fixtures: [], tint: [1, 1, 1] } })
        const at = geometry.getAttribute('position')
        const facing = geometry.getAttribute('normal')
        for (const { array } of Object.values(geometry.attributes)) expect(array.every(Number.isFinite)).toBe(true)
        show({ x: 0, z: 10 })
        const near = geometry.drawRange.count
        expect(near).toBeGreaterThan(0)
        for (let step = 0; step < near; step += 97) {
            const corner = geometry.index.getX(step)
            // Papered panels look into the hall (the arch's own edges look every way).
            if (Math.abs(facing.getX(corner)) > 0.99 && Math.abs(at.getX(corner)) < MUSEUM_DIMENSIONS.hallHalfWidth) expect(Math.sign(facing.getX(corner))).toBe(-Math.sign(at.getX(corner)))
        }
        // Nothing of it is drawn where none of it can be seen, and it is plainer from afar.
        show({ x: 0, z: 1000 })
        expect(geometry.drawRange.count).toBeLessThan(near)
        // (What is out of sight is put away twice a second.)
        vi.spyOn(performance, 'now').mockReturnValue(1e6)
        show({ x: 0, z: 10 }, true, { hides: () => true })
        expect(geometry.drawRange.count).toBe(0)
        const plaster = createMuseumHallPlaster(stretches, layout.hallBackZ)
        expect(plaster.boundingBox.max.z).toBeCloseTo(MUSEUM_DIMENSIONS.lobbyFrontZ)
    })
})
