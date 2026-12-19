import { describe, expect, it } from 'vitest'
import { museumRehearsedRoom } from './useMuseumRoomRehearsal'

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
