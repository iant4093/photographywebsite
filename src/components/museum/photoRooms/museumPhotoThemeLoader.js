import { lazy } from 'react'
import { claimPrebuilds, preferPrebuilds } from './themes/roomPrebuild'

// Each photo-room theme is its own chunk: a visitor downloads only the room
// they step into (and starts that download while looking at the print).
const IMPORTS = {
    lair: () => import('./themes/LairTheme.jsx'),
    'drive-in': () => import('./themes/DriveInTheme.jsx'),
    starship: () => import('./themes/StarshipTheme.jsx'),
    forest: () => import('./themes/ForestTheme.jsx'),
    zen: () => import('./themes/ZenTheme.jsx'),
    rooftop: () => import('./themes/RooftopTheme.jsx'),
    aurora: () => import('./themes/AuroraTheme.jsx'),
    reef: () => import('./themes/ReefTheme.jsx'),
}

const loads = new Map()

// The room shell (lights, warm-up, exit portal, the theme kit) is fetched with
// the first theme, so the gallery itself does not carry it.
let roomLoad = null
function preloadMuseumPhotoRoom() {
    if (!roomLoad) {
        roomLoad = import('./MuseumPhotoRoom.jsx')
        roomLoad.catch(() => { roomLoad = null })
    }
    return roomLoad
}
export const MuseumPhotoRoom = lazy(preloadMuseumPhotoRoom)

export function preloadMuseumPhotoTheme(id) {
    const load = IMPORTS[id]
    if (!load) return null
    void preloadMuseumPhotoRoom().catch(() => {})
    if (!loads.has(id)) {
        const promise = load()
        promise.then(() => claimPrebuilds(id), () => {})
        // A failed download may be retried on the next visit.
        promise.catch(() => loads.delete(id))
        loads.set(id, promise)
    }
    return loads.get(id)
}
export const museumPhotoThemeKnown = id => loads.has(id)
// As above, for the photograph somebody stands at: before those got ready ahead.
export function wantMuseumPhotoTheme(id) {
    const load = preloadMuseumPhotoTheme(id)
    return load && load.then(module => {
        preferPrebuilds(id)
        return module
    })
}

// Photo rooms still compiling and uploading before their first view: the
// passage holds its last moment (up to a second) rather than stall on arrival.
export const museumPhotoRoomWarmup = { pending: 0 }

// One lazy component per theme, made once at module load.
export const MUSEUM_PHOTO_THEME_COMPONENTS = Object.freeze(Object.fromEntries(Object.keys(IMPORTS)
    .map(id => [id, lazy(() => preloadMuseumPhotoTheme(id))])))
