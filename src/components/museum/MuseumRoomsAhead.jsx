import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { museumPhotoThemeFor } from '../../utils/museumPhotoRooms'
import { museumSparing } from '../../utils/museumAhead'
import { museumFree, museumStandsStill } from '../../utils/museumStill'
import { museumPhotoThemeKnown, preloadMuseumPhotoTheme } from './photoRooms/museumPhotoThemeLoader'
import { prebuildsLeft } from './photoRooms/themes/roomPrebuild'

// In an album, the kinds of room its photographs open on to: their code, and with
// it their scenery (roomPrebuild), a piece at a time whenever the visitor stands
// still. Left until somebody stops at a photograph, and steps in a moment later,
// it was all built in the middle of the flight. The nearest first, one at a time.
const LOOK_MS = 200
const STILL_MS = 250
const ARRIVED_MS = 500
// (Metres: further along there may be others by the time they get there, and each takes up room.)
const NEAR = 9
const override = () => (import.meta.env.DEV ? new URLSearchParams(window.location.search).get('museum-photo-theme') : null)
export default function MuseumRoomsAhead({ wing }) {
    const camera = useThree(state => state.camera)
    useEffect(() => {
        if (museumSparing() || (navigator.deviceMemory ?? 8) <= 4) return undefined
        const doors = wing.bays.flatMap(bay => bay.prints).map(print => ({ at: print.position, room: museumPhotoThemeFor(wing.album.albumId, print, override()).id }))
        const far = ({ at }) => Math.hypot(at[0] - camera.position.x, at[2] - camera.position.z)
        let loading = false
        const look = () => {
            // (The next only once the last is made: the nearest is wanted first.)
            if (loading || prebuildsLeft() || !museumFree() || !museumStandsStill(STILL_MS)) return
            const [next] = doors.filter(door => far(door) < NEAR && !museumPhotoThemeKnown(door.room)).sort((a, z) => far(a) - far(z))
            if (!next) return
            loading = true
            void Promise.resolve(preloadMuseumPhotoTheme(next.room)).catch(() => {}).then(() => { loading = false })
        }
        // (Whoever has just arrived is looking round.)
        let timer = window.setTimeout(() => { timer = window.setInterval(look, LOOK_MS) }, ARRIVED_MS)
        return () => window.clearInterval(timer)
    }, [camera, wing])
    return null
}
