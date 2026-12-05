import { expect, it } from 'vitest'
import { MUSEUM_RENEGADE_SECONDS, museumRenegadeFrame } from './museumRenegadeMotion'

function channels({ arms, hip, pelvis, spine, head, feet }) {
    return [...arms.flatMap(({ hand, open }) => [...hand, open]), ...hip, ...pelvis, ...spine, ...head,
        ...feet.flatMap(({ outward, lift, heel }) => [outward, lift, heel])]
}

it('loops back into the first pose without a seam', () => {
    const before = channels(museumRenegadeFrame(MUSEUM_RENEGADE_SECONDS - .001))
    const start = channels(museumRenegadeFrame(0))
    before.forEach((value, index) => expect(value).toBeCloseTo(start[index], 1))
    expect(channels(museumRenegadeFrame(MUSEUM_RENEGADE_SECONDS * 3 + 1.2))).toEqual(channels(museumRenegadeFrame(1.2)))
})

// The arms thrown down from overhead peak near 8 m/s, about 0.38 arm lengths
// in 1/120 of a second. Anything faster would be a pop.
it('moves every channel without a jump between frames', () => {
    let previous = channels(museumRenegadeFrame(0))
    for (let seconds = 1 / 120; seconds < MUSEUM_RENEGADE_SECONDS; seconds += 1 / 120) {
        const next = channels(museumRenegadeFrame(seconds))
        next.forEach((value, index) => expect(Math.abs(value - previous[index])).toBeLessThan(.4))
        previous = next
    }
})

it('keeps each hand within an arm length of the shoulders', () => {
    for (let seconds = 0; seconds < MUSEUM_RENEGADE_SECONDS; seconds += .02) {
        for (const { hand } of museumRenegadeFrame(seconds).arms) expect(Math.hypot(...hand)).toBeLessThan(3.3)
    }
})

it('hits the signature shapes of the routine', () => {
    // Both palms open above the shoulders, then the dab with the left arm low.
    const [left, right] = museumRenegadeFrame(.72).arms
    expect(left.hand[1]).toBeGreaterThan(1.2)
    expect(right.hand[1]).toBeGreaterThan(1.2)
    expect(left.open).toBeGreaterThan(.8)
    const dab = museumRenegadeFrame(3.49).arms
    expect(dab[1].hand[0]).toBeGreaterThan(0)
    expect(dab[0].hand[1]).toBeLessThan(-1.5)
})
