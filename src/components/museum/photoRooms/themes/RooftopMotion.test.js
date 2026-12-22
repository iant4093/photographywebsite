import { describe, expect, it } from 'vitest'
import { ROAD, cooling, headThrust, inTheRoad, pigeonIdle, trafficRuns } from './RooftopMotion'

describe('rooftop life', () => {
    it('keeps the cars in a lane from running through one another', () => {
        const runs = trafficRuns(52)
        const lanes = Map.groupBy(runs, ([z]) => z)
        expect(lanes.size).toBe(4)
        for (const cars of lanes.values()) {
            expect(new Set(cars.map(([, speed]) => speed)).size).toBe(1)
            const round = cars[0][3]
            const places = cars.map(([, , at]) => at).sort((a, b) => a - b)
            places.forEach((at, index) => {
                const next = places[(index + 1) % places.length] + (index === places.length - 1 ? round : 0)
                expect(next - at).toBeGreaterThan(4.6)
            })
        }
        expect(inTheRoad(ROAD.z, 10, 20)).toBe(true)
        expect(inTheRoad(ROAD.z, 10, -20)).toBe(false)
        expect(inTheRoad(ROAD.z + 30, 10, 20)).toBe(false)
    })

    it('rests each unit now and then, not both to one clock', () => {
        const states = [0, 1].map(unit => Array.from({ length: 600 }, (_, second) => cooling(unit, second)))
        for (const unit of states) { expect(unit).toContain(true); expect(unit).toContain(false) }
        expect(states[0].some((on, second) => on !== states[1][second])).toBe(true)
    })

    it('walks a pigeon along the cap without a jump, the same for every visitor', () => {
        for (let bird = 0; bird < 5; bird += 1) {
            let before = pigeonIdle(bird, 0, 1000).along
            for (let t = 0; t < 40; t += 0.02) {
                const { along } = pigeonIdle(bird, t, 1000)
                expect(Math.abs(along - before)).toBeLessThan(0.02)
                expect(Math.abs(along)).toBeLessThan(0.4)
                before = along
            }
            expect(pigeonIdle(bird, 17.3, 1000)).toEqual(pigeonIdle(bird, 17.3, 1000))
        }
        // The head holds its place in the air for most of a step.
        const still = Array.from({ length: 20 }, (_, index) => 0.001 + index * 0.002).map(stride => stride + headThrust(stride))
        expect(Math.max(...still) - Math.min(...still)).toBeLessThan(0.025)
    })
})
