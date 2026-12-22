import { describe, expect, it } from 'vitest'
import { MUSEUM_PHOTO_THEMES } from '../../utils/museumPhotoRooms'
import { museumRoomIsCold, museumScarfShape } from './museumAvatarWinter'

const NECK = { x: 0, y: 1.45, z: 0 }
const HEAD = { x: 0, y: 1.55, z: 0.02 }

// A neck of 6 cm on a chest 12 cm deep.
function figure() {
    const points = []
    for (let turn = 0; turn < 48; turn += 1) {
        const angle = turn / 48 * Math.PI * 2
        for (let y = 1.4; y < 1.56; y += 0.02) points.push(Math.sin(angle) * 0.06, y, Math.cos(angle) * 0.06)
        for (let y = 0.95; y < 1.44; y += 0.02) for (const across of [0.4, 0.7, 1]) points.push(Math.sin(angle) * 0.19 * across, y, Math.cos(angle) * 0.12)
    }
    return points
}

describe('museum winter wear', () => {
    it('is for the rooms with snow in them, while there is snow', () => {
        const winter = new Date('2026-12-22T12:00:00')
        const summer = new Date('2026-07-02T12:00:00')
        const cold = date => MUSEUM_PHOTO_THEMES.map(theme => theme.id).filter(theme => museumRoomIsCold({ kind: 'photo', theme }, date))
        expect(cold(winter).sort()).toEqual(['aurora', 'drive-in', 'forest', 'rooftop', 'zen'])
        expect(cold(summer)).toEqual(['aurora'])
        expect(museumRoomIsCold({ rooms: [] }, winter)).toBe(false)
    })

    it('goes round the neck without touching it and hangs before the chest', () => {
        const { position, uv, index } = museumScarfShape(figure(), NECK, HEAD, 7)
        expect(uv.length / 2).toBe(position.length / 3)
        expect(Math.max(...index)).toBeLessThan(position.length / 3)
        expect(index.length / 3).toBeLessThan(1600)
        expect(position.every(Number.isFinite)).toBe(true)
        let lowest = Infinity
        for (let at = 0; at < position.length; at += 3) {
            const [x, y, z] = position.slice(at, at + 3)
            lowest = Math.min(lowest, y)
            if (y > 1.47) expect(Math.hypot(x, z)).toBeGreaterThan(0.045)
            if (y < 1.35) expect(z).toBeGreaterThan(0.115)
        }
        expect(lowest).toBeGreaterThan(1)
        expect(lowest).toBeLessThan(1.25)
    })

    it('is thrown on differently by different people', () => {
        const points = figure()
        expect(museumScarfShape(points, NECK, HEAD, 7).position).toEqual(museumScarfShape(points, NECK, HEAD, 7).position)
        expect(museumScarfShape(points, NECK, HEAD, 7).position).not.toEqual(museumScarfShape(points, NECK, HEAD, 8).position)
    })
})
