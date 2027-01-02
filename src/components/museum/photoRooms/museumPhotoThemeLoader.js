import { readyOrLate } from './readyOrLate'
import { claimPrebuilds, prebuildsLeft, preferPrebuilds } from './themes/roomPrebuild'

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
const here = new Set()

// The room shell (lights, warm-up, exit portal, the theme kit) is fetched with
// the first theme, so the gallery itself does not carry it.
let roomLoad = null
function preloadMuseumPhotoRoom() {
    if (!roomLoad) {
        roomLoad = import('./MuseumPhotoRoom.jsx').then(module => module.default)
        roomLoad.catch(() => { roomLoad = null })
    }
    return roomLoad
}
export const MuseumPhotoRoom = readyOrLate(preloadMuseumPhotoRoom)

function loadTheme(id) {
    void MuseumPhotoRoom.ahead().catch(() => {})
    if (!loads.has(id)) {
        const promise = IMPORTS[id]().then(({ default: theme }) => {
            claimPrebuilds(id)
            // (What it fetches apart, for a season, comes with it.)
            return Promise.resolve(theme.ahead?.()).then(() => theme, () => theme)
        })
        void Promise.all([promise, preloadMuseumPhotoRoom()]).then(() => here.add(id), () => {})
        // A failed download may be retried on the next visit.
        promise.catch(() => loads.delete(id))
        loads.set(id, promise)
    }
    return loads.get(id)
}
// One component per theme, made once at module load.
export const MUSEUM_PHOTO_THEME_COMPONENTS = Object.freeze(Object.fromEntries(Object.keys(IMPORTS)
    .map(id => [id, readyOrLate(() => loadTheme(id))])))

export const museumPhotoThemeKnown = id => loads.has(id)
// Its code is here and its scenery made: only to be put together.
export const museumPhotoThemeMade = id => here.has(id) && !prebuildsLeft(id)
export const preloadMuseumPhotoTheme = id => MUSEUM_PHOTO_THEME_COMPONENTS[id]?.ahead() ?? null
// As above, for the photograph somebody stands at: before those got ready ahead.
// (The last they stood at: one whose code was slow to come is not it any more.)
let wanted = null
export function wantMuseumPhotoTheme(id) {
    wanted = id
    const load = preloadMuseumPhotoTheme(id)
    return load && Promise.all([load, MuseumPhotoRoom.ahead()]).then(() => { if (wanted === id) preferPrebuilds(id) })
}

// Photo rooms still compiling and uploading before their first view (`pending`), those
// put together beside their print, every piece of them (`built`: React says a hidden one
// is there long before), and those that are through with it all (`ready`). The
// passage waits for them rather than stall on arrival (museumPassagePace), and says
// when the picture stands still (`resting`): then they may take all the time there is.
export const museumPhotoRoomWarmup = { pending: 0, built: new WeakSet(), ready: new WeakSet(), resting: false }
