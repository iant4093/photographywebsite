import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ getIdToken: vi.fn() }))
vi.mock('../context/auth', () => ({ useAuth: () => auth }))

import { clearApiCache } from '../utils/api'
import { clearAdminReportCache, useAdminReport } from './useAdminReport'

const START = Date.parse('2026-12-05T18:00:00Z')

function deferred() {
    let resolve
    let reject
    const promise = new Promise((yes, no) => { resolve = yes; reject = no })
    return { promise, resolve, reject }
}

describe('useAdminReport cache', () => {
    let now
    beforeEach(() => {
        clearAdminReportCache()
        now = START
        vi.spyOn(Date, 'now').mockImplementation(() => now)
        auth.getIdToken.mockResolvedValue('token')
    })
    afterEach(() => vi.restoreAllMocks())

    it('loads once and shares a fresh copy with later screens using the same key', async () => {
        const load = vi.fn().mockResolvedValue({ total: 1 })
        const first = renderHook(() => useAdminReport(load, '', { cacheKey: 'costs' }))
        expect(first.result.current).toMatchObject({ data: null, loading: true, refreshing: false })
        await waitFor(() => expect(first.result.current.data).toEqual({ total: 1 }))
        expect(load).toHaveBeenCalledWith('token', { signal: expect.any(AbortSignal) })
        first.unmount()

        const other = vi.fn()
        const second = renderHook(() => useAdminReport(other, '', { cacheKey: 'costs' }))
        expect(second.result.current).toMatchObject({ data: { total: 1 }, loading: false })
        expect(other).not.toHaveBeenCalled()
    })

    it('shows an old copy at once and reloads it quietly after a minute', async () => {
        const load = vi.fn().mockResolvedValue('first')
        const first = renderHook(() => useAdminReport(load, '', { cacheKey: 'health' }))
        await waitFor(() => expect(first.result.current.data).toBe('first'))
        first.unmount()

        now += 61_000
        const next = deferred()
        load.mockReturnValueOnce(next.promise)
        const second = renderHook(() => useAdminReport(load, '', { cacheKey: 'health' }))
        expect(second.result.current).toMatchObject({ data: 'first', loading: true, refreshing: false })
        await act(async () => next.resolve('second'))
        expect(second.result.current).toMatchObject({ data: 'second', loading: false })
    })

    it('always reloads on refresh, marks it refreshing, and keeps data when it fails', async () => {
        const load = vi.fn().mockResolvedValue('first')
        const view = renderHook(() => useAdminReport(load, '', { cacheKey: 'audit:7' }))
        await waitFor(() => expect(view.result.current.loading).toBe(false))

        const next = deferred()
        load.mockReturnValueOnce(next.promise)
        act(() => view.result.current.refresh())
        await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
        expect(view.result.current).toMatchObject({ data: 'first', loading: true, refreshing: true })
        await act(async () => next.reject(new Error('Down')))
        expect(view.result.current).toMatchObject({ data: 'first', error: 'Down', stale: true, refreshing: false })
    })

    it('marks a new key without a saved copy as refreshing over the old data', async () => {
        const load = vi.fn((token, options, days) => Promise.resolve(`days-${days}`))
        const view = renderHook(({ days }) => useAdminReport((token, options) => load(token, options, days), days, { cacheKey: `audit:${days}` }), { initialProps: { days: 7 } })
        await waitFor(() => expect(view.result.current.data).toBe('days-7'))
        const next = deferred()
        load.mockReturnValueOnce(next.promise)
        view.rerender({ days: 30 })
        expect(view.result.current).toMatchObject({ data: 'days-7', refreshing: true })
        await act(async () => next.resolve('days-30'))
        expect(view.result.current).toMatchObject({ data: 'days-30', refreshing: false })

        view.rerender({ days: 7 })
        expect(view.result.current).toMatchObject({ data: 'days-7', loading: false })
        expect(load).toHaveBeenCalledTimes(2)
    })

    it('forgets everything when the session changes and rechecks albums after edits', async () => {
        const costs = vi.fn().mockResolvedValue('costs')
        const albums = vi.fn().mockResolvedValue(['album'])
        const a = renderHook(() => useAdminReport(costs, '', { cacheKey: 'costs' }))
        const b = renderHook(() => useAdminReport(albums, '', { cacheKey: 'albums:public:5' }))
        await waitFor(() => expect(b.result.current.data).toEqual(['album']))
        await waitFor(() => expect(a.result.current.data).toBe('costs'))
        a.unmount()
        b.unmount()

        clearApiCache()
        expect(renderHook(() => useAdminReport(costs, '', { cacheKey: 'costs' })).result.current.loading).toBe(false)
        const edited = renderHook(() => useAdminReport(albums, '', { cacheKey: 'albums:public:5' }))
        expect(edited.result.current).toMatchObject({ data: ['album'], loading: true, refreshing: false })
        await waitFor(() => expect(albums).toHaveBeenCalledTimes(2))

        clearApiCache({ sessionChanged: true })
        expect(renderHook(() => useAdminReport(costs, '', { cacheKey: 'costs' })).result.current.data).toBeNull()
    })
})
