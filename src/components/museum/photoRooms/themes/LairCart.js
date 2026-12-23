// How the cargo gondola moves (LairLife): a heavy trolley hauled by a motor,
// not eased along. It jolts off, gathers way, runs at a steady crawl and is
// caught by its brake; the load below, on its hangers, swings by itself.

// One haul from `start` to `end` (seconds): how far along (0..1) at `t`, with
// ramps of `gather` and `brake` seconds at either end.
export function haul(t, start, end, gather, brake) {
    const run = end - start
    const speed = 1 / (run - (gather + brake) / 2)
    const s = Math.min(run, Math.max(0, t - start))
    if (s < gather) return speed * s * s / (2 * gather)
    if (s <= run - brake) return speed * (s - gather / 2)
    const left = run - s
    return 1 - speed * left * left / (2 * brake)
}

export const CART = { away: 1, stop: 9.6, again: 13.4, gone: 22.6 }

// Where the trolley is, 0 to 1 across the cave: a stop half way, a hand's
// breadth of rock back on the brake, and a jerk as the cable takes up.
export function cartAlong(t) {
    const stopped = t - CART.stop
    const settle = stopped > 0 && t < CART.again ? 0.006 * Math.exp(-stopped * 3.2) * Math.sin(stopped * 11) : 0
    return 0.5 * haul(t, CART.away, CART.stop, 1.1, 0.42) + 0.5 * haul(t, CART.again, CART.gone, 0.8, 0.6) + settle
}

// The load's swing: one step of a pendulum hung under a trolley with that
// acceleration (m/s²), in place. `load`: { angle, speed }. Heavy, so slow to die.
export function swingLoad(load, acceleration, dt) {
    load.speed += (-5.2 * Math.sin(load.angle) - 0.42 * load.speed - 0.62 * acceleration * Math.cos(load.angle)) * dt
    load.angle = Math.min(0.5, Math.max(-0.5, load.angle + load.speed * dt))
}
