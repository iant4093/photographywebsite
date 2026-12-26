import { describe, expect, it } from 'vitest'
import { MOMENT_EVERY, momentAt } from './roomMoments'

describe('what happens by itself', () => {
    it('shows any visitor something within thirty seconds, whenever they come', () => {
        for (let arrive = 0; arrive < 4000; arrive += 7.3) {
            let seen = false
            for (let t = 0; t < 30 && !seen; t += 0.25) seen = Boolean(momentAt('photo:any', 4, arrive + t))
            expect(seen, `arriving at ${arrive}`).toBe(true)
        }
    })
    it('never the same twice in a row, every kind in its turn, and the same for everyone', () => {
        for (const key of ['photo:a', 'photo:b']) for (const count of [3, 4]) {
            const kinds = []
            for (let slot = 0; slot < 240; slot += 1) kinds.push(momentAt(key, count, slot * MOMENT_EVERY + 7).kind)
            for (let index = 1; index < kinds.length; index += 1) expect(kinds[index]).not.toBe(kinds[index - 1])
            for (let round = 0; round < 240; round += count) expect(new Set(kinds.slice(round, round + count)).size).toBe(count)
            expect(momentAt(key, count, 5000.5 + 0)?.kind).toBe(momentAt(key, count, 5000.5)?.kind)
        }
    })
})
