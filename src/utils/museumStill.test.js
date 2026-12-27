import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { museumMoved, museumStandsStill, museumStillMoment } from './museumStill'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it('waits for whoever walks to stand still, but not for ever', async () => {
    vi.advanceTimersByTime(1000)
    museumMoved()
    expect(museumStandsStill()).toBe(false)
    const reached = []
    void museumStillMoment().then(() => reached.push('still'))
    void museumStillMoment({ patience: 300 }).then(() => reached.push('patience'))
    for (let i = 0; i < 10; i += 1) {
        museumMoved()
        await vi.advanceTimersByTimeAsync(50)
    }
    expect(reached).toEqual(['patience'])
    await vi.advanceTimersByTimeAsync(300)
    expect(reached).toEqual(['patience', 'still'])
})
