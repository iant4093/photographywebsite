// Whether whoever walks through the gallery stands still. A step of getting
// something ready can hold up the picture for a tenth of a second: nobody sees
// that while nothing moves, and everybody does in the middle of a turn.
let moved = -Infinity
export const museumMoved = () => { moved = performance.now() }
export const museumStandsStill = (ms = 150) => performance.now() - moved > ms

// Resolves in the next such moment; `patience`: or after so long without one.
const LOOK_MS = 60
export function museumStillMoment({ ms, patience = Infinity, cancelled = () => false } = {}) {
    const until = performance.now() + patience
    return new Promise(resolve => {
        const look = () => {
            if (cancelled() || museumStandsStill(ms) || performance.now() > until) resolve()
            else window.setTimeout(look, LOOK_MS)
        }
        look()
    })
}
