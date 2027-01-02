import { requestMuseumAlbums } from './museumAlbums'
import { MUSEUM_MATERIAL_TEXTURES } from './museumMaterialAssets'
import { supportsImmersiveGallery } from './museumSupport'
import { loadGalleryCode, loadGalleryRoute } from './routePreload'

// The 3D gallery got ready on the page before it: its code, and the shaders
// that take the graphics side longest, while somebody is still reading Explore.
// They are remembered by the browser and its driver, so the gallery that opens
// finds them there.
const ahead = { arrived: false, touched: 0, pressed: 0, code: null, pictures: false }
const INPUT = ['pointermove', 'pointerdown', 'wheel', 'scroll', 'touchmove', 'keydown']
const touch = event => {
    ahead.touched = performance.now()
    if (event?.type !== 'pointermove') ahead.pressed = ahead.touched
}
const listen = on => INPUT.forEach(name => window[on ? 'addEventListener' : 'removeEventListener'](name, touch, { passive: true, capture: true }))

// The gallery itself is here: what it opens with waits for no quiet moment.
export function museumArrived() {
    if (ahead.arrived) return
    ahead.arrived = true
    listen(true)
}
export const museumHasArrived = () => ahead.arrived
export const museumQuietFor = ms => performance.now() - ahead.touched > ms && !document.hidden
// (A pointer on its way to a button moves nothing on the page.)
export const museumUntouchedFor = ms => performance.now() - ahead.pressed > ms && !document.hidden

// Building a shader holds up whatever else is drawn for a tenth of a second or
// two: not while the page is being scrolled, or a card leans after the pointer.
const QUIET_MS = 350
export const museumMayBuild = () => ahead.arrived || museumQuietFor(QUIET_MS)

export const museumSparing = () => Boolean(navigator.connection?.saveData) || ['slow-2g', '2g', '3g'].includes(navigator.connection?.effectiveType)

// `sure`: they are about to open it (the pointer is on its card): the pictures of
// the hall as well, and the list of albums.
export function prepareImmersiveGallery({ sure = false } = {}) {
    if (ahead.arrived || museumSparing() || !supportsImmersiveGallery()) return
    if (!ahead.code) {
        listen(true)
        touch()
        ahead.code = loadGalleryCode()
        void loadGalleryRoute().catch(() => {})
    }
    if (!sure) return
    requestMuseumAlbums()
    if (ahead.pictures) return
    ahead.pictures = true
    for (const url of Object.values(MUSEUM_MATERIAL_TEXTURES)) {
        const picture = new Image()
        picture.crossOrigin = 'anonymous'
        picture.fetchPriority = 'low'
        picture.src = url
    }
}

// Once the page has settled, on computers that have the time for it.
const SETTLED_MS = 1500
export function prepareImmersiveGalleryWhenIdle() {
    if (window.matchMedia?.('(pointer: coarse)').matches || (navigator.deviceMemory ?? 8) <= 4) return () => {}
    let idle = 0
    const timer = window.setTimeout(() => {
        const prepare = () => prepareImmersiveGallery()
        if (window.requestIdleCallback) idle = window.requestIdleCallback(prepare, { timeout: 4000 })
        else prepare()
    }, SETTLED_MS)
    return () => {
        window.clearTimeout(timer)
        if (idle) window.cancelIdleCallback?.(idle)
    }
}

// Opened straight from a link, before there is a page to show it on.
export function openMuseumAtOnce() {
    prepareImmersiveGallery({ sure: true })
    museumArrived()
}
