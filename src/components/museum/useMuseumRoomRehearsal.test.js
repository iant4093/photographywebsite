import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { museumRehearsedRoom, useMuseumRoomOnTheWay } from './useMuseumRoomRehearsal'

const made = vi.hoisted(() => new Set())
vi.mock('./photoRooms/museumPhotoThemeLoader', () => ({ museumPhotoThemeMade: id => made.has(id), wantMuseumPhotoTheme: () => null }))

describe('museumRehearsedRoom', () => {
    const wing = { id: 'wing' }
    const build = (album, print, override) => ({ returnTo: album, print, theme: override ?? 'lair' })

    it('steps into the room already built for that print', () => {
        const rehearsal = build(wing, { index: 3 })
        expect(museumRehearsedRoom(rehearsal, wing, { index: 3 }, null, build)).toBe(rehearsal)
    })

    it('builds a fresh room for another print, album or theme', () => {
        const rehearsal = build(wing, { index: 3 })
        const rooms = [
            museumRehearsedRoom(rehearsal, wing, { index: 4 }, null, build),
            museumRehearsedRoom(rehearsal, { id: 'other' }, { index: 3 }, null, build),
            museumRehearsedRoom(rehearsal, wing, { index: 3 }, 'reef', build),
            museumRehearsedRoom(null, wing, { index: 3 }, null, build),
        ]
        expect(rooms.map(room => room === rehearsal)).toEqual([false, false, false, false])
    })
})

describe('useMuseumRoomOnTheWay', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { made.clear(); vi.useRealTimers() })
    const look = room => renderHook(({ room }) => useMuseumRoomOnTheWay(room), { initialProps: { room } })

    it('gives the room at once where its scenery is made, and as soon as it is where not', async () => {
        const [lair, zen] = [{ theme: 'lair' }, { theme: 'zen' }]
        made.add('lair')
        expect(look(lair).result.current).toBe(lair)
        const waiting = look(zen)
        expect(waiting.result.current).toBe(null)
        await act(() => vi.advanceTimersByTimeAsync(300))
        expect(waiting.result.current).toBe(null)
        made.add('zen')
        await act(() => vi.advanceTimersByTimeAsync(50))
        expect(waiting.result.current).toBe(zen)
        // (Whatever else is wanted for that kind meanwhile.)
        made.clear()
        waiting.rerender({ room: zen })
        expect(waiting.result.current).toBe(zen)
    })

    it('lets go of it once they have arrived, and does not take another for it', async () => {
        const [reef, other] = [{ theme: 'reef' }, { theme: 'aurora' }]
        made.add('reef')
        const way = look(reef)
        await act(() => vi.advanceTimersByTimeAsync(50))
        way.rerender({ room: null })
        expect(way.result.current).toBe(null)
        way.rerender({ room: other })
        expect(way.result.current).toBe(null)
    })
})
