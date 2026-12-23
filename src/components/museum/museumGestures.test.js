import { expect, it } from 'vitest'
import { MUSEUM_EMOTES } from '../../utils/museumEmotes'
import {
    MUSEUM_CLAP_CONTACTS, museumClapFrame, museumCurve, museumDanceReady, museumEmoteManner, museumMirrorFrame, museumEmoteFace, museumFlipFrame, museumLaughPose,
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

it('gives everyone a manner of their own and leaves the plain gesture alone without one', () => {
    expect(museumEmoteManner()).toMatchObject({ size: 1, turn: 1, bounce: 1, tip: 0, late: 0, left: false })
    const manners = Array.from({ length: 30 }, (_, index) => museumEmoteManner(index / 30))
    expect(manners.some(manner => manner.left) && manners.some(manner => !manner.left)).toBe(true)
    expect(Math.max(...manners.map(manner => manner.size)) - Math.min(...manners.map(manner => manner.size))).toBeGreaterThan(.3)
    expect(museumEmoteManner(.4)).toEqual(museumEmoteManner(.4))
})

it('waves just as well with the other hand', () => {
    const frame = museumWaveFrame(1.2)
    const other = museumMirrorFrame(frame)
    expect(other.arms[0]).toBe(frame.arms[1])
    expect(other.hip[0]).toBe(-frame.hip[0])
    expect(museumMirrorFrame(other).spine).toEqual(frame.spine)
})

it('gathers itself before a dance and is done with it by the second beat', () => {
    expect(museumDanceReady(0)).toBe(0)
    expect(museumDanceReady(.22)).toBeGreaterThan(.95)
    expect(museumDanceReady(.6)).toBe(0)
})
