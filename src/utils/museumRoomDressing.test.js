import { describe, expect, it } from 'vitest'
import { buildMuseumCatalog, buildMuseumLayout, MUSEUM_DIMENSIONS } from './museumLayout'
import { MUSEUM_TAPESTRY, museumHallWallDressing, museumRoomWallDressing } from './museumRoomDressing'

const albums = Array.from({ length: 9 }, (_, index) => ({ albumId: `a${index}`, title: `A${index}`, category: index < 5 ? 'One' : 'Two', type: 'photo', visibility: 'public', coverThumbnailUrl: 'x.jpg' }))
const layout = buildMuseumLayout(buildMuseumCatalog(albums))

describe('what hangs on the museum\'s walls', () => {
    it('hangs a tapestry only where a picture is missing opposite another', () => {
        for (const room of layout.rooms) {
            const { tapestries } = museumRoomWallDressing(room)
            expect(tapestries).toHaveLength(room.paintings.length % 2)
            for (const { position: [x, , z] } of tapestries) for (const { position } of room.paintings) {
                if (Math.sign(position[2] - room.centerZ) === Math.sign(z - room.centerZ)) expect(Math.abs(position[0] - x)).toBeGreaterThan(1.62 + MUSEUM_TAPESTRY.width / 2)
            }
        }
    })

    it('keeps the hall\'s hangings clear of the doorways and its garlands off the signs', () => {
        const { tapestries, arches, swags } = museumHallWallDressing(layout)
        expect(arches).toHaveLength(layout.rooms.length)
        for (const { position: [x, , z] } of tapestries) for (const room of layout.rooms) {
            if (Math.sign(x) === room.side) expect(Math.abs(z - room.centerZ)).toBeGreaterThan(MUSEUM_DIMENSIONS.doorwayWidth / 2 + 0.6 + MUSEUM_TAPESTRY.width / 2)
        }
        for (const { from, to } of swags) for (const room of layout.rooms) {
            if (Math.sign(from[0]) === room.side) expect(from[2] <= room.centerZ - 1.9 || to[2] >= room.centerZ + 1.9).toBe(true)
        }
    })
})
