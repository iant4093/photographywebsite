import { museumFree, museumStillMoment } from '../../../../utils/museumStill'

// Heavy scenery (hundreds of grass blades, merged trees, shaped rocks) takes
// tens of milliseconds to build: too long for the frame a visitor steps into a
// room on. A theme builds such pieces through `prebuilt`, once per key, and
// names them in `prebuildWhenIdle` so they are made in idle time as soon as
// the theme's code has loaded (it is fetched ahead, on the approach).
const built = new Map()

export function prebuilt(key, build) {
    if (!built.has(key)) built.set(key, build())
    return built.get(key)
}

// Each task runs in its own idle slot, and while the visitor stands still (or
// has not for a long time): the largest take several frames. Those of the room
// asked for last come first: that is the print they stopped at.
const PATIENCE_MS = 6000
const WAIT_MS = 120
let wanted = null
const queue = []
let running = false
// A room's code has just loaded (museumPhotoThemeLoader): what it asked for is its own.
export const claimPrebuilds = room => { for (const each of queue) each.room ??= room }
// Whether any of them are still to be made.
export const prebuildsLeft = room => queue.some(each => each.room === room)
// Somebody stands at a photograph that opens on to it: its pieces before all others.
export function preferPrebuilds(room) {
    wanted = room
    const own = queue.filter(each => each.room === room)
    if (own.length) queue.splice(0, queue.length, ...own, ...queue.filter(each => each.room !== room))
}
export function prebuildWhenIdle(tasks) {
    if (typeof window === 'undefined') return
    queue.unshift(...tasks.map(task => ({ task, room: null })))
    if (running) return
    running = true
    const idle = window.requestIdleCallback
        ? callback => window.requestIdleCallback(callback, { timeout: 4000 })
        : callback => window.setTimeout(callback, 300)
    const next = () => {
        if (!queue.length) {
            running = false
            return
        }
        // (While somebody stands at a photograph, or is on their way in, only what that
        // room is made of.)
        if (!museumFree() && queue[0].room !== wanted) {
            window.setTimeout(next, WAIT_MS)
            return
        }
        void museumStillMoment({ patience: PATIENCE_MS }).then(() => {
            try { queue.shift()?.task() } catch { /* built on demand instead */ }
            idle(next)
        })
    }
    idle(next)
}

// The room quality the page will ask for: touch devices get 'low'.
export function likelyRoomQuality() {
    if (typeof window === 'undefined') return 'high'
    return window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ? 'low' : 'high'
}
