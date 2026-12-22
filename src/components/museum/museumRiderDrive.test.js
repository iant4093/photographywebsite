import { describe, expect, it } from 'vitest'
import { createMuseumRiderDrive, MUSEUM_RIDER_STROKE, museumRimStroke } from './museumRiderDrive'

const drive = (speed, yaw = 0, acceleration = 0, seconds = 2, each) => {
    const rider = createMuseumRiderDrive()
    for (let frame = 0; frame < seconds * 60; frame += 1) {
        rider.update(1 / 60, speed, yaw, acceleration)
        each?.(rider, frame)
    }
    return rider
}

describe('pushing the rims', () => {
    it('drives the hand ahead round the wheel, then lifts it back, joining up without a jump', () => {
        for (const backward of [false, true]) {
            const path = Array.from({ length: 401 }, (_, index) => museumRimStroke(index / 400, 0.35, 1, backward, {}))
            const jumps = path.slice(1).map((point, index) => Math.hypot(point.angle - path[index].angle, point.off - path[index].off))
            const [start, end] = [path[0], path[139]].map(point => point.angle)
            expect(Math.sign(end - start)).toBe(backward ? -1 : 1)
            expect(path.slice(0, 139).every(point => point.off === 0)).toBe(true)
            expect(Math.max(...path.map(point => point.off))).toBeGreaterThan(0.95)
            expect(Math.max(...jumps)).toBeLessThan(0.03)
            expect(path[400].angle).toBeCloseTo(path[0].angle, 1)
            expect(Math.min(...path.map(point => point.angle))).toBeGreaterThan(MUSEUM_RIDER_STROKE.catch - 0.2)
        }
    })

    it('works the wheels against each other to turn on the spot, and pulls both back in reverse', () => {
        // Turning left: the left wheel rolls back, the right one ahead.
        const spin = drive(0, 1.8)
        expect(spin.sides.map(hand => Math.sign(hand.speed))).toEqual([-1, 1])
        expect(spin.push).toBeGreaterThan(0.9)
        expect(drive(-3).sides.every(hand => hand.speed < 0)).toBe(true)
    })

    it('rests on the armrests when still, holds the rims to brake and lets go of them for the rockets', () => {
        expect(drive(0).rim).toBeLessThan(0.01)
        expect(drive(4, 0, -9, 0.6).brake).toBeGreaterThan(0.9)
        const boosted = drive(16)
        expect(boosted.brace).toBeGreaterThan(0.95)
        expect(boosted.rim).toBeLessThan(0.05)
    })

    it('moves the hands over to the rims smoothly', () => {
        const rims = []
        drive(3, 0, 0, 1.5, rider => rims.push(rider.rim))
        const speeds = rims.slice(1).map((value, index) => value - rims[index])
        const jerks = speeds.slice(1).map((value, index) => Math.abs(value - speeds[index]))
        expect(rims.at(-1)).toBeGreaterThan(0.95)
        expect(Math.max(...jerks)).toBeLessThan(0.02)
    })
})
