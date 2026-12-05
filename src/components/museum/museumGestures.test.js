import { expect, it } from 'vitest'
import { MUSEUM_EMOTES } from '../../utils/museumEmotes'
import {
    MUSEUM_CLAP_CONTACTS, museumClapFrame, museumCurve, museumEmoteFace, museumFlipFrame, museumLaughPose,
    museumPointFrame, museumWaveFrame,
} from './museumGestures'

function values(frame) {
    return Object.values(frame).flatMap(value => typeof value === 'number' ? value
        : value && typeof value === 'object' ? values(value) : [])
}

it('passes through its keys without stopping at the ones in between', () => {
    const curve = museumCurve([[0, 0], [1, 1], [2, 3], [3, 2]])
    expect([0, 1, 2, 3].map(curve)).toEqual([0, 1, 3, 2])
    expect(curve(1.001) - curve(.999)).toBeGreaterThan(.002)
    expect(curve(-1)).toBe(0)
    expect(curve(9)).toBe(2)
})

const gestures = [
    ['wave', museumWaveFrame, 3.4], ['seated wave', seconds => museumWaveFrame(seconds, true), 3.4],
    ['laugh', museumLaughPose, 3.3], ['point', museumPointFrame, 2.4],
    ['backflip', seconds => museumFlipFrame(seconds / 1.93), 1.93],
]

it.each(gestures)('moves every %s channel without a jump', (_, frameAt, duration) => {
    const step = 1 / 120
    let previous = values(frameAt(0))
    for (let seconds = step; seconds <= duration; seconds += step) {
        const next = values(frameAt(seconds))
        expect(next).toHaveLength(previous.length)
        next.forEach((value, index) => expect(Math.abs(value - previous[index])).toBeLessThan(.16))
        previous = next
    }
})

it('closes the palms on each recorded clap and opens them between', () => {
    MUSEUM_CLAP_CONTACTS.forEach((hit, index) => {
        expect(museumClapFrame(hit).gap).toBeLessThan(.002)
        const next = MUSEUM_CLAP_CONTACTS[index + 1]
        if (next) expect(museumClapFrame((hit + next) / 2).gap).toBeGreaterThan(.1)
    })
})

it('keeps the seated hand out of the chair by raising it straight from the armrest', () => {
    const [, arm] = museumWaveFrame(.3, true).arms
    expect(arm.weight).toBeLessThan(1)
    expect(arm.fore[1]).toBeGreaterThan(.9)
})

it('returns the body and face to rest by the end of each one-shot emote', () => {
    for (const emote of MUSEUM_EMOTES.filter(({ duration }) => duration)) {
        expect(museumEmoteFace({ emote, seconds: emote.duration }).smile).toBeLessThan(.01)
    }
    for (const frame of [museumWaveFrame(3.4), museumLaughPose(3.3), museumPointFrame(2.4), museumClapFrame(3.2)]) {
        for (const channel of [...frame.hip, ...frame.spine, ...frame.head]) expect(Math.abs(channel)).toBeLessThan(.02)
    }
})
