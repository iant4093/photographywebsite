import { museumFree, museumStandsStill } from '../../../../utils/museumStill'

// Heavy scenery (hundreds of grass blades, merged trees, shaped rocks) takes
// tens of milliseconds to build: too long for the frame a visitor steps into a
// room on. A theme builds such pieces through `prebuilt`, once per key, and
// names them in `prebuildWhenIdle` so they are made in idle time as soon as
// the theme's code has loaded (it is fetched ahead, on the approach).
// Small ones are made while somebody walks too, in what time a frame leaves over;
// so are the largest, in parts, by a generator that stops (`yield`) every
// millisecond or so. Asked for before it is whole, the rest of one is made there
// and then.
const built = new Map()
const begun = new Map()

// All the parts at once.
export function allOf(parts) {
    let step
    do step = parts.next()
    while (!step.done)
    return step.value
}
export function prebuilt(key, build) {
    if (!built.has(key)) {
        const made = begun.get(key) ?? build()
        begun.delete(key)
        built.set(key, typeof made?.next === 'function' ? allOf(made) : made)
    }
    return built.get(key)
}
// The same for a `build` in parts, as a function that gives the piece. The queue
// below can also ask it for one part `more`, which says whether that was the last.
export const piece = (key, build) => Object.assign(() => prebuilt(key, build), { more() {
    if (built.has(key)) return true
    const parts = begun.get(key) ?? build()
    begun.delete(key)
    const { done, value } = parts.next()
    if (done) built.set(key, value)
    else begun.set(key, parts)
    return done
} })

// Each task runs in its own idle slot. Those of the room asked for last come first:
// that is the print they stopped at.
const PATIENCE_MS = 6000
const WAIT_MS = 120
const LOOK_MS = 60
const STEP_MS = 5
// What a frame has to have left over, for the next while somebody walks.
const PART_MS = 2
let wanted = null
const queue = []
let running = false
// A room's code has just loaded (museumPhotoThemeLoader): what it asked for is its own.
export const claimPrebuilds = room => { for (const each of queue) each.room ??= room }
// Whether any of its pieces (or of anybody's) are still to be made.
export const prebuildsLeft = room => queue.some(each => !each.aside && (!room || each.room === room))
// Somebody stands at a photograph that opens on to it: its pieces before all others.
export function preferPrebuilds(room) {
    wanted = room
    const own = queue.filter(each => each.room === room)
    if (own.length) queue.splice(0, queue.length, ...own, ...queue.filter(each => each.room !== room))
}
// (While somebody stands at a photograph, or is on their way in, only what that
// room is made of.)
const maySee = each => museumFree() || each.room === wanted
// Whose is being made.
let at = null
function go(each) {
    at = each.room
    try {
        if (!each.task.more) each.task()
        else if (!each.task.more()) return
    } catch { /* built on demand instead */ } finally { at = null }
    queue.splice(queue.indexOf(each), 1)
}
// Something a piece can be used without: done when nothing moves, in turn. A room is
// put together before (useMuseumRoomOnTheWay), and has it before it is shown.
// Two rooms may wear the same picture: then it is asked for by each, and whichever is
// stepped into first does it. (`task` has to put up with being called again.)
export function whenStill(task) {
    const room = at ?? wanted
    if (queue.some(each => each.task === task && each.room === room)) return
    queue.push({ task, room, aside: true })
    run()
}
// One of those of a room somebody is waiting for, now; whether there are any more.
export function finishAside(room) {
    const own = queue.filter(each => each.aside && each.room === room)
    if (own.length) go(own[0])
    return own.length > 1
}
export function prebuildWhenIdle(tasks) {
    if (typeof window === 'undefined') return
    queue.unshift(...tasks.map(task => ({ task, room: null })))
    run()
}
// A task too long for a frame, and not in parts: not while somebody walks.
export const long = task => Object.assign(() => task(), { long: true })
function run() {
    if (running) return
    running = true
    const idle = window.requestIdleCallback
        ? callback => window.requestIdleCallback(callback, { timeout: 4000 })
        : callback => window.setTimeout(callback, 300)
    let patience = performance.now() + PATIENCE_MS
    const next = slot => {
        if (!queue.length) {
            running = false
            return
        }
        if (!queue.some(maySee)) {
            window.setTimeout(next, WAIT_MS)
            return
        }
        const started = performance.now()
        const only = each => Boolean(each.aside || each.task.long)
        if (museumStandsStill() || started > patience) {
            patience = started + PATIENCE_MS
            // Most take less than a millisecond: as many as make one step. (First what
            // can only be done now.)
            let each
            do if ((each = queue.find(other => only(other) && maySee(other)) ?? queue.find(maySee))) go(each)
            while (each && performance.now() - started < STEP_MS)
            idle(next)
            return
        }
        let each = null
        while ((slot?.timeRemaining?.() ?? 0) > PART_MS && (each = queue.find(other => !only(other) && maySee(other)))) go(each)
        if (each) idle(next)
        else window.setTimeout(() => idle(next), LOOK_MS)
    }
    idle(next)
}

// The room quality the page will ask for: touch devices get 'low'.
export function likelyRoomQuality() {
    if (typeof window === 'undefined') return 'high'
    return window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ? 'low' : 'high'
}
