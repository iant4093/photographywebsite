import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import usePhotoRetry from './usePhotoRetry'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('keeps the smaller sizes until the last try, which asks only for the main file', () => {
    const sizes = '/private-media/a-640.webp 640w, https://cdn.test/a-960.webp 960w'
    const { result } = renderHook(() => usePhotoRetry('a'))
    const fail = (delay) => {
        act(() => result.current.report())
        act(() => vi.advanceTimersByTime(delay))
    }
    expect(result.current.srcSetFor('')).toBeUndefined()
    expect(result.current.srcSetFor(sizes)).toBe(sizes)
    fail(1500)
    expect(result.current.srcSetFor(sizes)).toBe('/private-media/a-640.webp?r=1 640w, https://cdn.test/a-960.webp 960w')
    fail(4000)
    expect(result.current.srcSetFor(sizes)).toBeUndefined()
    act(() => result.current.tryAgain())
    expect(result.current.srcSetFor(sizes)).toContain('a-640.webp?r=3 640w')
})
