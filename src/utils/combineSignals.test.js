import { expect, it } from 'vitest'
import { combineSignals } from './combineSignals'

it('stops when any signal stops, and lets go of them afterwards', () => {
    const first = new AbortController()
    const second = new AbortController()
    const combined = combineSignals(first.signal, undefined, second.signal)
    expect(combined.signal.aborted).toBe(false)
    second.abort()
    expect(combined.signal.aborted).toBe(true)
    expect(combineSignals(second.signal).signal.aborted).toBe(true)

    const released = combineSignals(first.signal)
    released.dispose()
    first.abort()
    expect(released.signal.aborted).toBe(false)
})
