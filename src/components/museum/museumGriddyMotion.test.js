import { expect, it } from 'vitest'
import { museumEmote } from '../../utils/museumEmotes'
import { griddyStep } from './museumGriddyMotion'

const beatSeconds = 60 / museumEmote('griddy').bpm

it('plants the leading heel before the trailing shoe and keeps the lead recovery low', () => {
    const heelStrike = griddyStep(.69, 0, beatSeconds)
    const trailing = griddyStep(.69, 1, beatSeconds)
    expect(heelStrike.lift).toBe(0)
    expect(heelStrike.pitch).toBeGreaterThan(.20)
    expect(trailing.lift).toBeGreaterThan(0)
    expect(heelStrike.forward).toBeGreaterThan(trailing.forward)
    expect(griddyStep(.41, 0, beatSeconds).lift).toBeLessThan(.12)
    expect(griddyStep(.41, 1, beatSeconds).lift).toBeGreaterThan(.10)
})

it('cancels constant room motion during sole contact and loops without a jump', () => {
    const first = griddyStep(.01, 0, beatSeconds)
    const last = griddyStep(.10, 0, beatSeconds)
    const speed = 1.7
    const roomTravel = speed * (.10 - .01) * beatSeconds
    expect(roomTravel + speed * (last.travelTime - first.travelTime)).toBeCloseTo(0)
    const beforeStrike = griddyStep(.664 - .0001, 0, beatSeconds)
    const strike = griddyStep(.664, 0, beatSeconds)
    expect(beforeStrike.travelTime).toBeCloseTo(strike.travelTime, 3)
    expect(beforeStrike.pitch).toBeCloseTo(strike.pitch, 3)
})
