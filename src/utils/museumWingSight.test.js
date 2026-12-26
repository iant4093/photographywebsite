import { describe, expect, it } from 'vitest'
import { ALBUM_DOOR_HALF_WIDTH, buildMuseumAlbumWing } from './museumAlbumWing'
import { createMuseumWingSight } from './museumWingSight'

const photos = count => Array.from({ length: count }, (_, index) => ({ id: `p-${index}`, width: 1500, height: 1000 }))
const eye = (x, z, y = 1.7) => ({ position: { x, y, z } })

describe('what can be seen of an album from one of its rooms', () => {
    const wing = buildMuseumAlbumWing({ albumId: 'long', title: 'Long' }, photos(60))
    const { bays } = wing
    // Whether a straight line from the eye to a point passes under every arch between.
    const clear = ({ position: { x, y, z } }, [px, py, pz]) => bays.every((bay, index) => {
        if (!index || (bay.front - z) * (bay.front - pz) >= 0) return true
        const t = (bay.front - z) / (pz - z)
        const [across, up] = [Math.abs(x + (px - x) * t), y + (py - y) * t]
        return across <= ALBUM_DOOR_HALF_WIDTH && (up <= 2.95 || Math.hypot(across, up - 2.95) <= ALBUM_DOOR_HALF_WIDTH)
    })

    it('never leaves out a thing that some line of sight reaches', () => {
        const sight = createMuseumWingSight(wing)
        for (const home of [0, 1, 4, bays.length - 1]) for (const along of [0.1, 0.5, 0.95]) for (const x of [-3, -0.8, 0, 2.4]) {
            const here = eye(x, bays[home].front - bays[home].length * along)
            if (Math.abs(x) > bays[home].width / 2) continue
            sight.lookFrom([here])
            bays.forEach((bay, index) => {
                for (const px of [-bay.width / 2 + 0.05, -1.8, 0, 1.2, bay.width / 2 - 0.05]) for (const py of [0, 2.4, 5]) for (const t of [0.05, 0.5, 0.95]) {
                    const at = [px, py, bay.front - bay.length * t]
                    if (clear(here, at)) expect(sight.sees(index, px, px, py, at[2], at[2]), `${home} ${along} ${x} -> ${index} ${at}`).toBe(true)
                }
            })
        }
    })

    it('leaves out the walls of far rooms, but not their floors', () => {
        const sight = createMuseumWingSight(wing)
        const here = eye(0, bays[1].front - 1)
        sight.lookFrom([here])
        const far = bays[6]
        const wall = side => [side * far.width / 2 - 0.2, side * far.width / 2 + 0.2, 0, far.front, far.back]
        expect(sight.sees(6, ...wall(1))).toBe(false)
        expect(sight.sees(6, ...wall(-1))).toBe(false)
        expect(sight.reaches(6)).toBe(true)
        // Someone else's camera at that wall sees it; a camera outside sees everything.
        sight.lookFrom([here, eye(2, far.front - 3)])
        expect(sight.sees(6, ...wall(1))).toBe(true)
        sight.lookFrom([eye(0, 40)])
        expect(sight.sees(6, ...wall(1))).toBe(true)
    })
})
