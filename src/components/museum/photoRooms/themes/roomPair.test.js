import { describe, expect, it } from 'vitest'
import { leaveMuseumCompany, reportMuseumCompany } from '../../museumAvatarCompany'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { createPair, otherAt, stepPair } from './roomPair'
import { PAIRS } from './PairPlaces'

const places = [[-2, -8], [2, -8]]
const run = (pair, player, taken, seconds, from = 0) => {
    let fired = 0
    for (let t = 0; t < seconds; t += 1 / 60) if (stepPair(pair, places, player, 1 / 60, from + t, taken)) fired += 1
    return fired
}

describe('things that need two', () => {
    it('knows a visitor at a place from the player and the cat', () => {
        const now = performance.now()
        reportMuseumCompany('a', {}, 'visitor', 2.1, 1.6, -8.1, 0, 0, null, now)
        expect(otherAt(2, -8, now)).toBe(true)
        expect(otherAt(-2, -8, now)).toBe(false)
        leaveMuseumCompany('a')
        for (const kind of ['player', 'cat']) reportMuseumCompany(kind, {}, kind, 2, 1.6, -8, 0, 0, null, now)
        expect(otherAt(2, -8, now)).toBe(false)
        for (const kind of ['player', 'cat']) leaveMuseumCompany(kind)
    })
    it('fills once for two, never for one, and ebbs when one leaves', () => {
        const pair = createPair()
        expect(run(pair, { x: -2, z: -8 }, () => false, 5)).toBe(0)
        expect(pair).toMatchObject({ charge: 0, alone: 0 })
        expect(run(pair, { x: -2, z: -8 }, () => true, 5, 10)).toBe(1)
        expect(pair).toMatchObject({ charge: 1, alone: -1 })
        run(pair, { x: 0, z: -3 }, () => true, 5, 20)
        expect(pair.charge).toBe(0)
    })
    it('has places that can be stood on in every room', () => {
        for (const [id, both] of Object.entries(PAIRS)) for (const [x, z] of both) {
            for (const { position: [ox, , oz], size: [w, , d], rotationY = 0 } of museumPhotoTheme(id).obstacles) {
                const [c, s] = [Math.cos(rotationY), Math.sin(rotationY)]
                const [lx, lz] = [(x - ox) * c - (z - oz) * s, (x - ox) * s + (z - oz) * c]
                expect(Math.abs(lx) > w / 2 + 0.3 || Math.abs(lz) > d / 2 + 0.3, `${id} ${x},${z} in ${ox},${oz}`).toBe(true)
            }
        }
    })
})
