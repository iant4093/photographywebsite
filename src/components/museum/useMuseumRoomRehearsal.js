import { startTransition, useEffect, useState } from 'react'
import { buildMuseumPhotoRoom, isMuseumPhotoRoom } from '../../utils/museumPhotoRooms'
import { museumStillMoment, museumTaken } from '../../utils/museumStill'
import { wantMuseumPhotoTheme } from './photoRooms/museumPhotoThemeLoader'
import { prebuildsLeft } from './photoRooms/themes/roomPrebuild'

// How long a visitor looks at a print before its room is built behind the wall.
export const MUSEUM_ROOM_REHEARSAL_DWELL_MS = 200

// The photo room kept built, hidden, beside the album wing (MuseumScene draws
// it inside a hidden <Activity>): the room of the print the visitor has been
// looking at, or the room they have just walked out of. React builds a hidden
// tree at idle priority, a few milliseconds at a time, so the theme's
// geometry, painted textures and materials are made while the visitor stands
// at the print, not in the frames of the passage. Stepping in then only
// reveals it. One room at a time; leaving the album lets it go.
export function useMuseumRoomRehearsal({ wing, trip, focused, override }) {
    const [room, setRoom] = useState(null)
    // Inside a photo room it is that room, so walking back out keeps it built.
    if (isMuseumPhotoRoom(wing) && room !== wing) setRoom(wing)
    // A room only belongs beside its own album.
    const album = isMuseumPhotoRoom(wing) ? wing.returnTo : wing
    if (room && !trip && room.returnTo !== album) setRoom(null)
    const print = focused?.isPrint && album && !isMuseumPhotoRoom(wing) && !trip ? focused : null
    const wanted = print && !(room?.returnTo === album && room.print.index === print.index)
    useEffect(() => {
        if (!wanted) return undefined
        let cancelled = false
        museumTaken('photograph', true)
        const timer = window.setTimeout(() => {
            const next = buildMuseumPhotoRoom(album, print, override)
            // Mount it once its code is here, so the hidden build never waits on the network.
            // On the way there already, if its large pieces are made (roomPrebuild) and
            // the rest is quickly put together; else once they have stopped.
            void Promise.resolve(wantMuseumPhotoTheme(next.theme)).then(() => museumStillMoment({ cancelled: () => cancelled, unless: () => !prebuildsLeft(next.theme) })).then(() => {
                if (!cancelled) startTransition(() => setRoom(next))
            }, () => {})
        }, MUSEUM_ROOM_REHEARSAL_DWELL_MS)
        return () => {
            cancelled = true
            museumTaken('photograph', false)
            window.clearTimeout(timer)
        }
    }, [wanted, album, print, override])
    return room
}

// The room to step into through `print`: the rehearsed one when it matches.
export function museumRehearsedRoom(rehearsal, wing, print, override, build = buildMuseumPhotoRoom) {
    const room = build(wing, print, override)
    return rehearsal?.returnTo === wing && rehearsal.print.index === print.index && rehearsal.theme === room.theme
        ? rehearsal : room
}
