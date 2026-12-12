import { useLayoutEffect, useRef } from 'react'

// The roof's own neon, the billboard's lamps and the HVAC fans run off one
// breaker by the hut door. Flipping it puts the signs out one after another;
// a few seconds later the power comes back and each tube stutters back on.
// The city's own lights are on other circuits and stay lit.

export const seconds = () => performance.now() / 1000

// Seconds since the flip: when the first sign dies, the gap between signs,
// when the power returns, and how long a tube stutters before it holds.
export const POWER = { cut: 0.15, step: 0.22, restore: 3.4, restep: 0.3, strike: 0.6 }
export const POWER_SECONDS = POWER.restore + 6 * POWER.restep + POWER.strike + 0.2

// A repeatable coin toss per sign, `rate` times a second.
const chance = (seed, t, rate) => {
    const value = Math.sin((Math.floor(t * rate) + seed * 13.7) * 78.233) * 43758.5453
    return value - Math.floor(value)
}

// How lit sign number `order` is, `t` seconds after the flip (1 when the
// breaker has never been touched).
export function neonLevel(order, t) {
    const off = POWER.cut + order * POWER.step
    const on = POWER.restore + order * POWER.restep
    if (!(t >= off)) return 1
    if (t < off + 0.2) return chance(order, t, 14) < 0.5 ? 1 : 0.12
    if (t < on) return 0
    const warm = (t - on) / POWER.strike
    if (warm >= 1) return 1
    return chance(order + 7, t, 22) < 0.2 + 0.8 * warm ? 1 : 0.08
}

// Whether the mains are live (the fans and the hum) `t` seconds after the flip.
export const mainsLive = t => !(t >= POWER.cut && t < POWER.restore)

export function createPowerGrid() {
    return { flipped: -Infinity, channels: new Set(), settled: false, live: true }
}

// Puts something on the grid: `apply(level)` is called with 0..1 while the
// breaker is cycling (and once with 1 after), in `order` down the line.
export function usePowered(grid, order, apply) {
    const latest = useRef(apply)
    useLayoutEffect(() => { latest.current = apply })
    useLayoutEffect(() => {
        if (!grid) return undefined
        const channel = { order, apply: level => latest.current(level) }
        grid.channels.add(channel)
        return () => { grid.channels.delete(channel) }
    }, [grid, order])
}

// The breaker's order down the line: the hut's sign and door lamp, the LIVE
// sign, the lounge's string lights, then the billboard's tubes top, sides
// and bottom, and last its lamps.
export const NEON = { hut: 0, live: 1, lounge: 2, top: 3, sides: 4, bottom: 5, lamps: 6 }
