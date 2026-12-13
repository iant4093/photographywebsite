import { describe, expect, it } from 'vitest'
import { buildMuseumAlbumWing } from './museumAlbumWing'
import { buildMuseumPhotoRoom, MUSEUM_PHOTO_THEMES } from './museumPhotoRooms'
import { MUSEUM_DECAL_SHAPES, floorEdge, floorShadow, museumAlbumWingDecals, museumGalleryDecals, museumPhotoRoomDecals, pictureWash, roomCorners, wallRuns } from './museumDecals'
import { MUSEUM_RUG } from './museumRugs'

const images = Array.from({ length: 9 }, (_, index) => ({ id: `image-${index}`, width: 1500, height: 1000 }))
const wing = buildMuseumAlbumWing({ albumId: 'album-1', title: 'Album' }, images)

describe('museum decals', () => {
    it('uses only the shapes the shader draws', () => {
        const decals = [
            ...Object.values(museumAlbumWingDecals(wing, wing.bays)).flat(),
            ...MUSEUM_PHOTO_THEMES.flatMap(theme => Object.values(museumPhotoRoomDecals(buildMuseumPhotoRoom(wing, wing.bays[1].prints[0], theme.id), theme)).flat()),
        ]
        expect(decals.length).toBeGreaterThan(50)
        for (const decal of decals) {
            expect(MUSEUM_DECAL_SHAPES).toHaveProperty(decal.shape)
            expect(decal.size.every(value => value > 0)).toBe(true)
            expect(decal.position.every(Number.isFinite)).toBe(true)
        }
    })

    it('lays a salon bench shadow on its rug, above the woven top it shades', () => {
        const bench = { position: [3, 0.4, -2], size: [1.6, 0.5, 0.5], rotationY: 0.3 }
        const layout = { rooms: [{ side: -1, centerX: 3, centerZ: -2, width: 8, depth: 8,
            bounds: { minX: -1, maxX: 7, minZ: -6, maxZ: 2 }, benches: [bench] }] }
        const { shadows, lights } = museumGalleryDecals(layout)
        const benchShadow = shadows.find(decal => decal.position[0] === 3 && decal.position[2] === -2 && decal.shape === 'box')
        expect(benchShadow.position[1]).toBeGreaterThan(MUSEUM_RUG.top)
        expect(benchShadow.position[1]).toBeLessThan(MUSEUM_RUG.top + 0.01)
        // Pools and corner shading stay just over the bare floor.
        expect(new Set([...lights, ...shadows].filter(decal => decal !== benchShadow && decal.normal[1] === 1)
            .map(decal => decal.position[1]))).toEqual(new Set([floorShadow(0, 0, 1, 1).position[1]]))
    })

    it('cuts doorways out of wall runs', () => {
        expect(wallRuns(0, 10, [{ from: 4, to: 6 }])).toEqual([[0, 4], [6, 10]])
        expect(wallRuns(0, 10, [{ from: -1, to: 0.2 }, { from: 9.9, to: 12 }])).toEqual([[0.2, 9.9]])
        // Slivers shorter than 30 cm are dropped.
        expect(wallRuns(0, 10, [{ from: 0.1, to: 10 }])).toEqual([])
    })

    it('keeps edge occlusion darkest at the wall', () => {
        // Floor plane local +Y runs along world -Z, spun by `spin`; v = 0 must face the wall.
        for (const inward of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const { spin, position } = floorEdge(0, 0, 4, inward, { width: 0.6 })
            const up = [-Math.sin(spin), -Math.cos(spin)]
            expect(up[0]).toBeCloseTo(inward[0])
            expect(up[1]).toBeCloseTo(inward[1])
            expect(position[0]).toBeCloseTo(inward[0] * 0.3)
            expect(position[2]).toBeCloseTo(inward[1] * 0.3)
        }
        const corners = roomCorners({ minX: -5, maxX: 5, minZ: -4, maxZ: 4 }, { ceilingY: 6, openings: [{ side: 'maxX', from: -1, to: 1 }] })
        // Floor, wall foot and ceiling band per run: three whole sides plus the doorway side in two runs.
        expect(corners).toHaveLength(15)
    })

    it('hangs a picture wash on the wall behind the frame', () => {
        const wash = pictureWash([2, 2.65, -11.44], [0, 0, 1], { wallDepth: 0.11, top: 1.55, height: 3 })
        expect(wash.position[2]).toBeCloseTo(-11.55)
        expect(wash.position[1] + wash.size[1] / 2).toBeCloseTo(4.2)
        expect(wash.normal).toEqual([0, 0, 1])
    })

    it('shades photo room props but not lava or water', () => {
        const theme = MUSEUM_PHOTO_THEMES.find(item => item.id === 'lair')
        const world = buildMuseumPhotoRoom(wing, wing.bays[1].prints[0], 'lair')
        const { shadows, lights } = museumPhotoRoomDecals(world, theme, '#ff0000')
        expect(shadows).toHaveLength(world.obstacles.filter(obstacle => obstacle.shade !== false).length)
        expect(world.obstacles.some(obstacle => obstacle.shade === false)).toBe(true)
        // The screen spills its photo's colour toward the visitor.
        const spill = lights.find(light => light.shape === 'wash')
        expect(spill.color).toBe('#ff0000')
        expect(spill.position[2]).toBeGreaterThan(world.screen.position[2])
        expect(floorShadow(1, 2, 3, 4).normal).toEqual([0, 1, 0])
    })
})
