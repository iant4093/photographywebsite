import { lazy } from 'react'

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

export function preloadMuseumPhotoTheme(id) {
    const load = IMPORTS[id]
    if (!load) return null
    if (!loads.has(id)) {
        const promise = load()
        // A failed download may be retried on the next visit.
        promise.catch(() => loads.delete(id))
        loads.set(id, promise)
    }
    return loads.get(id)
}

// One lazy component per theme, made once at module load.
export const MUSEUM_PHOTO_THEME_COMPONENTS = Object.freeze(Object.fromEntries(Object.keys(IMPORTS)
    .map(id => [id, lazy(() => preloadMuseumPhotoTheme(id))])))
