import { describe, expect, it } from 'vitest'
import { createRoomClock } from './clock'

function seeded(seed) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 2 ** 32
    }
}

// Simulates ping exchanges between a client whose clock is `skew` ms off the
// room's, over a path with one-way latency ± uniform jitter.
function exchange(clock, { local, skew, latency, jitter, random }) {
    const up = latency + (random() * 2 - 1) * jitter
    const down = latency + (random() * 2 - 1) * jitter
    const sentAt = local.time
    const roomTime = sentAt + up + skew
    local.time += up + down
    clock.sample(sentAt, Math.round(roomTime), local.time)
}

describe('room clock estimate', () => {
    it('converges within a few ms of the true offset under symmetric jitter', () => {
        for (const skew of [-4321, 0, 2500, 86_400_000]) {
            const local = { time: 1_700_000_000_000 }
            const clock = createRoomClock({ now: () => local.time })
            const random = seeded(skew + 9)
            expect(clock.synced).toBe(false)
            for (let index = 0; index < 12; index += 1) {
                exchange(clock, { local, skew, latency: 150, jitter: 60, random })
                local.time += 2000
            }
            expect(clock.synced).toBe(true)
            expect(Math.abs(clock.offset - skew)).toBeLessThan(25)
            expect(Math.abs(clock.displayOffset - skew)).toBeLessThan(25 + 8)
            expect(clock.rtt).toBeGreaterThan(180)
            expect(Math.abs(clock.roomNow() - (local.time + skew))).toBeLessThan(35)
            expect(clock.toLocal(clock.toRoom(1000))).toBe(1000)
        }
    })

    it('eases small corrections, steps after a clock jump, and ignores impossible samples', () => {
        const local = { time: 10_000 }
        const clock = createRoomClock({ now: () => local.time })
        expect(clock.sample(10_000, 10_550, 10_100)).toBe(true)
        expect(clock.offset).toBe(500)
        expect(clock.displayOffset).toBe(500)
        clock.sample(12_000, 12_549, 12_090)
        expect(clock.offset).toBeGreaterThan(500)
        expect(clock.offset).toBeLessThan(504)
        // A sub-hysteresis change does not move the displayed offset.
        expect(clock.displayOffset).toBe(500)
        clock.sample(14_000, 19_050, 14_100)
        expect(clock.offset).toBe(5000)
        expect(clock.displayOffset).toBe(5000)
        expect(clock.sample(20_000, 1, 19_000)).toBe(false)
        expect(clock.sample(20_000, NaN, 20_100)).toBe(false)
        expect(clock.sample(20_000, 1, 90_000)).toBe(false)
        // A new connection keeps the estimate but takes its next sample directly.
        clock.reset()
        expect(clock.synced).toBe(true)
        clock.sample(30_000, 30_080, 30_100)
        expect(clock.offset).toBe(30)
        expect(createRoomClock().roomNow()).toBeGreaterThan(0)
    })

    it('slews outgoing stamps toward a changed estimate', () => {
        const local = { time: 0 }
        const clock = createRoomClock({ now: () => local.time })
        clock.sample(0, 1050, 100)
        expect(clock.stampNow()).toBe(1000)
        clock.sample(0, 1085, 90)
        // The faster exchange (offset 1040) outweighs the slower one (1000) by e^(10/20);
        // the estimate then eases 35% of the way toward that weighted target.
        const target = (1040 + 1000 * Math.exp(-10 / 20)) / (1 + Math.exp(-10 / 20))
        expect(clock.offset).toBeCloseTo(1000 + 0.35 * (target - 1000))
        local.time = 100
        // 100 ms later the stamp may have moved at most 5 ms toward the new estimate.
        expect(clock.stampNow()).toBe(100 + 1005)
        local.time = 1000
        expect(clock.stampNow()).toBe(Math.round(1000 + clock.offset))
        clock.sample(1000, 9000, 1100)
        expect(clock.stampNow()).toBe(1000 + clock.offset)
    })
})
