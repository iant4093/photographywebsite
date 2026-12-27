import { expect, it } from 'vitest'
import { createMuseumPace, MUSEUM_AVATAR_JOG, MUSEUM_AVATAR_RUN, MUSEUM_JOG_CYCLE, museumJogWeight, MUSEUM_RUN_BLEND, MUSEUM_RUN_CYCLE, museumGaitRate, museumRunArm, museumRunFoot, museumRunGait, museumRunPersonality, museumRunRoom,
    museumRunWeight } from './museumAvatarRun'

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

it('gives each model its own stride, still carried back at the floor\'s speed, with every swing leaving and meeting the floor smoothly', () => {
    const seeds = [1, 77, 4242, 0xdeadbeef, 123456789]
    const gaits = seeds.map(seed => museumRunGait(museumRunPersonality(seed)))
    const cycles = gaits.map(gait => gait.cycle)
    // A planted ankle's travel before the heel rises, per second.
    const floorSpeeds = gaits.map(gait => {
        const [a, b] = [0.02, 0.09].map(p => museumRunFoot(p, [0, 0, 0], gait)[0])
        return (a - b) / (0.07 / gait.cadence)
    })
    const lifted = gaits.flatMap(gait => [0.9, 1.1].map(lift => Array.from({ length: 201 }, (_, index) => museumRunFoot(index / 200, [0, 0, 0], gait, lift))))
    const jumps = lifted.map(path => Math.max(...path.slice(1).map((point, index) => Math.hypot(point[0] - path[index][0], point[1] - path[index][1]))))
    expect(new Set(cycles.map(cycle => cycle.toFixed(4))).size).toBe(seeds.length)
    expect(Math.min(...cycles)).toBeGreaterThan(MUSEUM_RUN_CYCLE * 0.94)
    expect(Math.max(...cycles)).toBeLessThan(MUSEUM_RUN_CYCLE * 1.06)
    expect(Math.min(...floorSpeeds)).toBeCloseTo(speed, 5)
    expect(Math.max(...floorSpeeds)).toBeCloseTo(speed, 5)
    expect(Math.max(...jumps)).toBeLessThan(0.02)
    expect(Math.min(...lifted.flat().map(point => point[1]))).toBeGreaterThan(-0.01)
    expect(museumRunPersonality(77)).toEqual(museumRunPersonality(77))
    expect(museumGaitRate(speed, 2.6, 1, 0, gaits[1].cycle) * gaits[1].cycle).toBeCloseTo(speed)
})

it('pumps the arms higher in front than behind, the elbow closing as the arm comes through, the forearm crossing in front and beside the hip behind', () => {
    const samples = Array.from({ length: 64 }, (_, index) => museumRunArm(index / 64 * Math.PI * 2, {}, [0, 0, 0, 0]))
    const flex = samples.map(sample => sample[0])
    const forward = samples[32]
    const back = samples[0]
    const widths = Array.from({ length: 40 }, (_, seed) => museumRunPersonality(seed * 997 + 3).armWidth)
    expect(Math.max(...flex) - MUSEUM_AVATAR_RUN.armMiddle).toBeGreaterThan(MUSEUM_AVATAR_RUN.armMiddle - Math.min(...flex))
    expect(forward[1]).toBeLessThan(back[1])
    expect(forward[2]).toBeGreaterThan(0.3)
    expect(back[2]).toBeLessThan(0)
    expect(back[2]).toBeGreaterThan(-0.12)
    expect(museumRunRoom(-1)).toBeCloseTo(1)
    expect(museumRunRoom(1)).toBeLessThan(0.15)
    expect(Math.max(...widths)).toBeLessThanOrEqual(1)
})

it('jogs at the gallery\'s everyday pace: planted feet keep up with the floor, both feet leave it, and the gaits hand over in order', () => {
    const gait = museumRunGait({}, MUSEUM_AVATAR_JOG)
    const [a, b] = [0.03, 0.12].map(p => museumRunFoot(p, [0, 0, 0], gait)[0])
    const path = Array.from({ length: 401 }, (_, index) => museumRunFoot(index / 400, [0, 0, 0], gait))
    const jumps = path.slice(1).map((point, index) => Math.hypot(point[0] - path[index][0], point[1] - path[index][1]))
    expect((a - b) / (0.09 / gait.cadence)).toBeCloseTo(MUSEUM_AVATAR_JOG.speed, 5)
    expect(MUSEUM_AVATAR_JOG.stance).toBeLessThan(0.5)
    expect(Math.max(...jumps)).toBeLessThan(0.02)
    // Lower knees and heels than the sprint.
    expect(Math.max(...path.map(point => point[1]))).toBeLessThan(0.42)
    expect([1.35, 3.25, 5.3].map(museumJogWeight)).toEqual([0, 1, 1])
    expect(museumRunWeight(3.25)).toBe(0)
    const walkCycle = 1.45
    const speeds = Array.from({ length: 50 }, (_, index) => 0.6 + index * 0.1)
    const rates = speeds.map(value => museumGaitRate(value, walkCycle, museumRunWeight(value), 0, MUSEUM_RUN_CYCLE, museumJogWeight(value)))
    expect(speeds[27] / rates[27]).toBeCloseTo(MUSEUM_JOG_CYCLE)
    // The walk alone would need two and a quarter strides a second here.
    expect(Math.max(...rates)).toBeLessThan(1.85)
})

it('turns the legs round within a sixth of a second when the direction changes, and otherwise keeps the pace asked for', () => {
    const ease = createMuseumPace()
    const forward = Array.from({ length: 20 }, () => ease(1.4, 1 / 60))
    const back = Array.from({ length: 30 }, () => ease(-1.2, 1 / 60))
    const steps = back.map((value, index) => Math.abs(value - (index ? back[index - 1] : 1.4)))
    expect(forward.at(-1)).toBeCloseTo(1.4)
    expect(Math.max(...steps)).toBeLessThan(0.5)
    expect(back[11]).toBeCloseTo(-1.2)
    expect(ease(-2, 1 / 60)).toBeCloseTo(-2)
})
