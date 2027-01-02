// Whether whoever walks through the gallery stands still. A step of getting
// something ready can hold up the picture for a tenth of a second: nobody sees
// that while nothing moves, and everybody does in the middle of a turn.
let moved = -Infinity
export const museumMoved = () => { moved = performance.now() }
// (Or the way into a photograph rests before it, museumPassagePace.)
let resting = false
export const museumRests = on => { resting = on }
export const museumStandsStill = (ms = 150) => resting || performance.now() - moved > ms

// Resolves in the next such moment; `patience`: or after so long without one;
// `unless`: or once there is no need to wait for it.
const LOOK_MS = 60
export function museumStillMoment({ ms, patience = Infinity, cancelled = () => false, unless = () => false } = {}) {
    const until = performance.now() + patience
    return new Promise(resolve => {
        const look = () => {
            if (cancelled() || unless() || museumStandsStill(ms) || performance.now() > until) resolve()
            else window.setTimeout(look, LOOK_MS)
        }
        look()
    })
}

// A photo room is being got ready, or is around them: nothing else then.
const taken = new Set()
export const museumTaken = (who, on) => { if (on) taken.add(who); else taken.delete(who) }
export const museumFree = () => !taken.size
