import { expect, it } from 'vitest'
import { MUSEUM_WORM_DURATION } from '../../utils/museumEmotes'
import { museumWormFrame } from './museumWormMotion'

it('keeps the floor contacts continuous between the descent, repeats, and recovery', () => {
    for (const time of [1, 2.02, 3.04, 4.06]) {
        const before = museumWormFrame(time - .00001)
        const after = museumWormFrame(time + .00001)
        for (const channel of Object.keys(before)) {
            expect(after[channel]).toBeCloseTo(before[channel], 3)
        }
    }
})

it('extends the legs and lifts the chest after every kick, then returns to the standing pose', () => {
    for (const start of [1, 2.02, 3.04]) {
        const kick = museumWormFrame(start + .27)
        const push = museumWormFrame(start + .59)
        expect(kick.ankleY - push.ankleY).toBeGreaterThan(.35)
        expect(push.ankleZ).toBeLessThan(kick.ankleZ)
        expect(kick.chest - push.chest).toBeGreaterThan(.45)
    }
    expect(museumWormFrame(MUSEUM_WORM_DURATION)).toEqual(museumWormFrame(0))
})

it('alternates hand releases during the roll and steps one foot under the body first', () => {
    const release = museumWormFrame(1.64)
    expect(release.handStep).toBeGreaterThan(release.trailingStep)
    const catchFrame = museumWormFrame(1.89)
    expect(catchFrame.trailingStep).toBeGreaterThan(catchFrame.handStep)
    const pushUp = museumWormFrame(4.72)
    expect(pushUp.leadFoot).toBeGreaterThan(.9)
    expect(pushUp.trailingFoot).toBeLessThan(.35)
})

it('releases both wrists after the kick and settles the palms again for the next push', () => {
    const loaded = museumWormFrame(1.32)
    const airborne = museumWormFrame(1.69)
    const caught = museumWormFrame(2.01)
    expect(loaded.leadLift).toBe(0)
    expect(airborne.leadLift).toBeGreaterThan(.85)
    expect(airborne.trailingLift).toBeGreaterThan(.7)
    expect(caught.leadLift).toBeLessThan(.02)
    expect(caught.trailingLift).toBeLessThan(.03)
})
