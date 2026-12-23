import { expect, it } from 'vitest'
import { MUSEUM_AVATARS } from '../../utils/museumAvatars'
import { museumFootingStyle } from './museumAvatarSteps'
import { MUSEUM_WALKERS } from './museumAvatarWalk'

it('gives every avatar a walk of its own', () => {
    expect(Object.keys(MUSEUM_WALKERS).sort()).toEqual(MUSEUM_AVATARS.map(avatar => avatar.id).sort())
    const walks = Object.values(MUSEUM_WALKERS)
    expect(new Set(walks.map(walk => JSON.stringify(walk))).size).toBe(walks.length)
    for (const walk of walks) {
        expect([null, undefined, 'Left', 'Right']).toContain(walk.pocket)
        // With the visitor's own habit on top the feet still reach the floor, and never cross.
        for (const seed of [0, 0.25, 0.5, 0.99]) {
            const style = museumFootingStyle(seed)
            expect(style.stride * walk.stride).toBeGreaterThan(0.7)
            expect(style.stride * walk.stride).toBeLessThan(1.27)
            expect(style.width + walk.width).toBeGreaterThan(-0.055)
        }
    }
})
