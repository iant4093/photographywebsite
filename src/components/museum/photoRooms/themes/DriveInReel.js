// Timing shared by the drive-in's things to use (DriveInProps.jsx) and the
// parts of the theme they animate: the projector's beam, lamp and screen.

export const seconds = () => performance.now() / 1000

// A point in a parent's frame (position, turn about y), in room coordinates.
export function inFrame({ position: [px, py, pz], rotationY }, [x, y, z]) {
    const cos = Math.cos(rotationY)
    const sin = Math.sin(rotationY)
    return [px + x * cos + z * sin, py + y, pz - x * sin + z * cos]
}

// Film flicker: a fresh random level every 24th of a second.
export const flutter = (t, seed = 0) => {
    const value = Math.sin((Math.floor(t * 24) + seed * 17.3) * 91.7) * 43758.5453
    return value - Math.floor(value)
}

// Changing the reel, by seconds since the visitor asked: the old reel runs
// out (white and fluttering), the lamp is doused while the new one is laced,
// then the countdown leader runs 5 to 2 and the picture fades back in.
export const REEL_SECONDS = 5.8
export const REEL_TICKS = [0.62, 1.2, 2.2, 3.2, 4.2]
const reel = { overlay: 0, flash: 0, count: -1, beam: 1, lamp: 1, spin: 1.4 }
export function reelAt(t) {
    const f = flutter(t)
    Object.assign(reel, { overlay: 0, flash: 0, count: -1, beam: 1, lamp: 1, spin: 1.4 })
    if (!(t >= 0 && t < REEL_SECONDS)) return reel
    if (t < 0.6) Object.assign(reel, { overlay: 1, flash: 0.72 + 0.28 * f, beam: 0.9 + 0.35 * f, lamp: 0.85 + 0.3 * f, spin: 11 })
    else if (t < 1.2) Object.assign(reel, { overlay: 1, beam: 0.04, lamp: 0.3, spin: 0 })
    else if (t < 5.2) Object.assign(reel, { overlay: 1, count: t - 1.2, beam: 0.85 + 0.2 * f, lamp: 0.95 + 0.1 * f })
    else Object.assign(reel, { overlay: Math.max(0, 1 - (t - 5.2) / 0.6) * (0.85 + 0.15 * f) })
    return reel
}

