import { createElement, lazy, useState } from 'react'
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

// What is here already is used as it is. A lazy component, even one long loaded,
// has React show a placeholder first and then hold the real thing back until 300 ms
// after it: twice, for the room and for its theme, before anything could be got ready.
const here = new Map()
function readyOrLate(id, load) {
    const Late = lazy(load)
    return function MuseumRoomPart(props) {
        const [Part] = useState(() => here.get(id) ?? Late)
        return createElement(Part, props)
    }
}
const keep = (id, load) => load.then(module => {
    here.set(id, module.default)
    return module
})

// The room shell (lights, warm-up, exit portal, the theme kit) is fetched with
// the first theme, so the gallery itself does not carry it.
let roomLoad = null
function preloadMuseumPhotoRoom() {
    if (!roomLoad) {
        roomLoad = keep('the room itself', import('./MuseumPhotoRoom.jsx'))
        roomLoad.catch(() => { roomLoad = null })
    }
    return roomLoad
}
export const MuseumPhotoRoom = readyOrLate('the room itself', preloadMuseumPhotoRoom)

export function preloadMuseumPhotoTheme(id) {
    const load = IMPORTS[id]
    if (!load) return null
    void preloadMuseumPhotoRoom().catch(() => {})
    if (!loads.has(id)) {
        const promise = keep(id, load())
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
    return load && Promise.all([load, preloadMuseumPhotoRoom()]).then(([module]) => {
        preferPrebuilds(id)
        return module
    })
}

// Photo rooms still compiling and uploading before their first view: the
// passage holds its last moment (up to a second) rather than stall on arrival.
export const museumPhotoRoomWarmup = { pending: 0 }

// One lazy component per theme, made once at module load.
export const MUSEUM_PHOTO_THEME_COMPONENTS = Object.freeze(Object.fromEntries(Object.keys(IMPORTS)
    .map(id => [id, readyOrLate(id, () => preloadMuseumPhotoTheme(id))])))
