import { describe, expect, it } from 'vitest'
import { buildMuseumAlbumWing } from './museumAlbumWing'
import { buildMuseumPhotoRoom, MUSEUM_PHOTO_THEMES, museumEnterablePrints, museumPhotoThemeFor } from './museumPhotoRooms'
import { isMuseumVisitorPositionWalkable, moveMuseumVisitor, museumEmoteFits, museumVisitorSpace, MUSEUM_VISITOR_RADIUS } from './museumVisitorMotion'
import { museumEmote } from './museumEmotes'
import { museumAlbumIdOfSpace } from './museumRoomStatus'

const images = Array.from({ length: 14 }, (_, index) => ({ id: `photo-${index}`, width: index % 3 ? 1600 : 1000, height: 1000 }))
const wing = buildMuseumAlbumWing({ albumId: 'album-7', title: 'Seven' }, images)

// Cells reachable on foot from the spawn, on a 0.25 m grid.
function reachable(room) {
    const step = 0.25
    const key = (x, z) => `${Math.round(x / step)},${Math.round(z / step)}`
    const seen = new Set([key(room.spawn[0], room.spawn[2])])
    const queue = [[room.spawn[0], room.spawn[2]]]
    while (queue.length) {
        const [x, z] = queue.pop()
        for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
            const next = moveMuseumVisitor(room, { x, z }, { x: dx, z: dz })
            if (Math.hypot(next.x - x - dx, next.z - z - dz) > 1e-6) continue
            const id = key(next.x, next.z)
            if (seen.has(id)) continue
            seen.add(id)
            queue.push([next.x, next.z])
        }
    }
    return [...seen].map(id => id.split(',').map(value => Number(value) * step))
}

describe('photo rooms', () => {
    it('offers eight distinct themes', () => {
        expect(MUSEUM_PHOTO_THEMES.length).toBeGreaterThanOrEqual(8)
        expect(new Set(MUSEUM_PHOTO_THEMES.map(theme => theme.id)).size).toBe(MUSEUM_PHOTO_THEMES.length)
    })

    it('lets every print be stepped into and gives each photo a fixed theme', () => {
        const prints = museumEnterablePrints(wing)
        expect(prints).toHaveLength(14)
        for (const print of prints) {
            expect(print).toMatchObject({ isPrint: true, id: `print-${print.index}` })
            expect(Math.hypot(...print.normal)).toBeCloseTo(1)
            // The facing points into the bay, away from the wall it hangs on.
            expect(Math.sign(print.normal[0])).toBe(-Math.sign(print.position[0]))
            expect(museumPhotoThemeFor('album-7', print)).toBe(museumPhotoThemeFor('album-7', { ...print }))
        }
        const themes = new Set(prints.map(print => museumPhotoThemeFor('album-7', print).id))
        expect(themes.size).toBeGreaterThanOrEqual(4)
        expect(museumPhotoThemeFor('album-7', prints[0], 'reef').id).toBe('reef')
    })

    it('puts everyone in the same photo in one multiplayer space, separate from the album', () => {
        const [print] = museumEnterablePrints(wing)
        const room = buildMuseumPhotoRoom(wing, print)
        const again = buildMuseumPhotoRoom(wing, print)
        expect(museumVisitorSpace(room)).toBe(museumVisitorSpace(again))
        expect(museumVisitorSpace(room)).not.toBe(museumVisitorSpace(wing))
        expect(museumVisitorSpace(room)).not.toBe(museumVisitorSpace(buildMuseumPhotoRoom(wing, museumEnterablePrints(wing)[1])))
        expect(museumAlbumIdOfSpace(museumVisitorSpace(room))).toBe('album-7')
        expect(museumEnterablePrints(room)).toEqual([])
        expect(room.returnTo).toBe(wing)
    })

    for (const theme of MUSEUM_PHOTO_THEMES) {
        it(`${theme.id}: spawns clear, reaches the photo and the way out, and fits the photo on its screen`, () => {
            const print = museumEnterablePrints(wing)[0]
            const room = buildMuseumPhotoRoom(wing, print, theme.id)
            const [x, , z] = room.spawn
            expect(isMuseumVisitorPositionWalkable(room, x, z)).toBe(true)
            // Room for the whole crowd to arrive: the spawn's neighbourhood is open.
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, -1], [0.7, -0.7], [-0.7, -0.7]]) {
                expect(isMuseumVisitorPositionWalkable(room, x + dx, z + dz), `${dx},${dz}`).toBe(true)
            }
            const cells = reachable(room)
            const [sx, , sz] = room.screen.position
            const nearest = Math.min(...cells.map(([cx, cz]) => Math.hypot(cx - sx, cz - sz)))
            expect(nearest).toBeLessThan(5)
            // Wide open: most of the floor can be walked.
            expect(cells.length * 0.0625).toBeGreaterThan(theme.width * theme.length * 0.35)
            // The exit portal is just behind the spawn, inside the room.
            const [ex, , ez] = room.portals[0].position
            expect(Math.hypot(ex - x, ez - z)).toBeLessThan(3)
            expect(ez).toBeLessThan(0)
            // Photo fits its screen without cropping, at the print's aspect.
            expect(room.screen.width).toBeLessThanOrEqual(theme.screen.width + 1e-9)
            expect(room.screen.height).toBeLessThanOrEqual(theme.screen.height + 1e-9)
            expect(room.screen.width / room.screen.height).toBeCloseTo(print.image.width / print.image.height)
            // Obstacles stay inside the room.
            for (const obstacle of theme.obstacles) {
                expect(Math.abs(obstacle.position[0])).toBeLessThanOrEqual(theme.width / 2)
                expect(obstacle.position[2]).toBeLessThanOrEqual(0)
                expect(obstacle.position[2]).toBeGreaterThanOrEqual(-theme.length)
            }
            // A dance fits at the spawn.
            expect(museumEmoteFits(room, { x, z }, museumEmote('renegade'))).toBe(true)
            expect(MUSEUM_VISITOR_RADIUS).toBeGreaterThan(0)
        })
    }
})
