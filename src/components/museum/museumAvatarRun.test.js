import { expect, it } from 'vitest'
import { MUSEUM_AVATAR_RUN, MUSEUM_RUN_BLEND, MUSEUM_RUN_CYCLE, museumGaitRate, museumRunFoot, museumRunWeight } from './museumAvatarRun'

const { stance, speed, cadence, ball } = MUSEUM_AVATAR_RUN

it('carries a planted foot back at the floor\'s speed, the ball of the foot staying put as the heel rises', () => {
    // Where the ball of the foot is: ankle plus its offset, turned by the foot's pitch.
    const ballAt = psi => {
        const [z, y, pitch] = museumRunFoot(psi)
        const angle = Math.atan2(ball[1], ball[0]) + Math.max(0, pitch)
        const length = Math.hypot(...ball)
        return { z: z + length * Math.cos(angle), y: y - length * Math.sin(angle) + ball[1] }
    }
    const steps = Array.from({ length: 21 }, (_, index) => index / 20 * stance)
    const balls = steps.map(ballAt)
    const velocities = balls.slice(1).map((point, index) => (point.z - balls[index].z) / (steps[index + 1] - steps[index]) * cadence)
    expect(Math.min(...velocities)).toBeCloseTo(-speed, 5)
    expect(Math.max(...velocities)).toBeCloseTo(-speed, 5)
    expect(Math.max(...balls.map(point => Math.abs(point.y)))).toBeLessThan(1e-9)
})

it('swings the foot round smoothly, high behind and ahead, both feet off the floor between steps', () => {
    const path = Array.from({ length: 401 }, (_, index) => museumRunFoot(index / 400, [0, 0, 0]))
    const jumps = path.slice(1).map((point, index) => Math.hypot(point[0] - path[index][0], point[1] - path[index][1]))
    const swing = path.filter((_, index) => index / 400 > stance)
    const high = Math.max(...swing.map(point => point[1]))
    // A foot is off the floor except during its stance, and the other foot's
    // stance starts half a cycle later: no moment has both feet down.
    const bothDown = path.filter((_, index) => index / 400 <= stance && ((index / 400 + 0.5) % 1) <= stance)
    expect({ continuous: Math.max(...jumps) < 0.02, loops: Math.hypot(path[0][0] - path[400][0], path[0][1] - path[400][1]) < 1e-9, bothDown: bothDown.length })
        .toEqual({ continuous: true, loops: true, bothDown: 0 })
    expect(high).toBeGreaterThan(0.35)
    expect(Math.min(...swing.map(point => point[1]))).toBeGreaterThan(-0.01)
})

it('blends from a walk to a run by speed, with the stride and cadence both growing', () => {
    const walkCycle = 2.6
    const speeds = [2, 3.25, 4.3, 5.3, 6]
    const weights = speeds.map(museumRunWeight)
    const rates = speeds.map((value, index) => museumGaitRate(value, walkCycle, weights[index]))
    const strides = speeds.map((value, index) => value / rates[index])
    expect(weights[0]).toBe(0)
    expect(weights[1]).toBe(0)
    expect(weights[3]).toBe(1)
    expect(museumRunWeight((MUSEUM_RUN_BLEND.from + MUSEUM_RUN_BLEND.to) / 2)).toBeCloseTo(0.5)
    expect(rates.every((rate, index) => !index || rate >= rates[index - 1])).toBe(true)
    expect(strides.every((stride, index) => !index || stride >= strides[index - 1] - 1e-9)).toBe(true)
    expect(strides[3]).toBeCloseTo(MUSEUM_RUN_CYCLE)
    expect(museumGaitRate(0.1, walkCycle, 0, 0.3)).toBe(0.3)
})
