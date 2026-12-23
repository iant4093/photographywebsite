import { describe, expect, it } from 'vitest'
import { museumCurtainPush } from './museumAvatarCompany'
import { museumCurtainAhead, museumGroundHeight } from './museumAvatarDoorway'

const world = { rooms: [{ side: -1, centerZ: -7 }, { side: 1, centerZ: -7 }] }

describe('museum doorways', () => {
    it('knows the carpet and the sills stand proud of the floor, and that nothing else does', () => {
        expect(museumGroundHeight(world, 0, -6)).toBeCloseTo(0.0405)
        expect(museumGroundHeight(world, 3, -6)).toBe(0)
        expect(museumGroundHeight(world, -4.7, -7)).toBeCloseTo(0.0675)
        expect(museumGroundHeight(world, 4.7, -5.2)).toBeCloseTo(0.0675)
        // Beside the doorway, inside the room, and in a world without a hall.
        expect(museumGroundHeight(world, -4.7, -12)).toBe(0)
        expect(museumGroundHeight(world, -6, -7)).toBe(0)
        expect(museumGroundHeight({ ...world, bays: [] }, 0, -6)).toBe(0)
    })

    it('puts a hand up only to a curtain that hangs closed, coming from either side', () => {
        expect(museumCurtainAhead(world, -4, -7, -1.4, 5000)).toBe(Infinity)
        museumCurtainPush(-5.05, -7, 2.3, 5000)
        expect(museumCurtainAhead(world, -4, -7, -1.4, 5000)).toBeCloseTo(1.05)
        expect(museumCurtainAhead(world, -5.3, -7, -1.4, 5000)).toBeCloseTo(-0.25)
        expect(museumCurtainAhead(world, -5.8, -7, 1.4, 5000)).toBeCloseTo(0.75)
        // Standing still, walking past, or once it has been drawn back.
        expect(museumCurtainAhead(world, -4.5, -7, 0, 5000)).toBe(Infinity)
        expect(museumCurtainAhead(world, -4.5, -12, -1.4, 5000)).toBe(Infinity)
        expect(museumCurtainAhead(world, -4, -7, -1.4, 6000)).toBe(Infinity)
        // The player's own way through always opens; they still brush it by.
        expect(museumCurtainAhead(world, 4.4, -7, 1.4, 6000, true)).toBeCloseTo(0.65)
    })
})
