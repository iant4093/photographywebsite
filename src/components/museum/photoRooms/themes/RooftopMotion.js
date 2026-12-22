import * as THREE from 'three'
import { seeded } from '../kit'

// The Neon Rooftop's timings and gaits, worked out apart from what they move:
// the units' fans, the expressway's traffic and the pigeons on the parapet.

const { clamp, lerp, smoothstep: ease } = THREE.MathUtils

// --------------------------------------------------------------- the units' fans

export const FAN_SPEED = 9
// The unit's thermostat: when it calls for cooling, each unit to its own clock.
const COOLING = [{ round: 62, run: 0.72, from: 0 }, { round: 47, run: 0.62, from: 21 }]
export const cooling = (index, t) => {
    const { round, run, from } = COOLING[index]
    return ((t + from) / round) % 1 < run
}
// ------------------------------------------------------------- the expressway

// The road runs along x behind the billboard: its line, height and half length.
export const ROAD = { z: -47, y: 1.1, half: 118, width: 11 }
// Towers and roof things this near the road are left out, so it runs clear.
export const inTheRoad = (z, depth, top) => Math.abs(z - ROAD.z) < depth / 2 + ROAD.width / 2 + 1 && top > ROAD.y - 6

const LANES = [[-4.3, 1], [-2.4, 1], [2.4, -1], [4.3, -1]]
// Cars spread along each lane at that lane's own pace, so none runs through another.
export function trafficRuns(count, seed = 21) {
    const random = seeded(seed)
    const round = ROAD.half * 2 + 30
    return LANES.flatMap(([z, way], lane) => {
        const speed = way * (lane === 0 || lane === 3 ? 10.5 : 15) * (0.94 + random() * 0.12)
        const cars = Math.round(count / LANES.length)
        return Array.from({ length: cars }, (_, index) => [z, speed, (index + 0.12 + random() * 0.62) / cars * round, round])
    })
}
// ---------------------------------------------------------------- the pigeons

// A spell of standing about, and how far along the cap they may wander.
const SPELL = 2.3
const ROAM = 0.36

// A repeatable coin toss for slot `at` of a perched bird's fidgeting.
export function coin(salt, at, start) {
    const value = Math.sin((Math.floor(at) + salt * 7.13 + (start % 1000) * 0.37) * 12.9898) * 43758.5453
    return value - Math.floor(value)
}

// How a bird on the cap is passing the time `t` seconds after landing:
// { along, stride (m walked so far this spell), walking, way, turn, peck }.
export function pigeonIdle(index, t, start, into = {}) {
    const slot = Math.floor(t / SPELL)
    const u = t / SPELL - slot
    const spot = number => (number <= 0 ? 0 : (coin(index, number, start) - 0.5) * 2 * ROAM)
    // It walks in some spells and stands in others; standing, it stays where the last walk ended.
    const walks = number => number > 0 && coin(index + 11, number, start) < 0.5
    let last = slot
    while (last > 0 && !walks(last)) last -= 1
    let before = last - 1
    while (before > 0 && !walks(before)) before -= 1
    const walking = last === slot && slot > 0
    const [from, to] = [spot(Math.max(0, before)), spot(last)]
    const go = walking ? ease(u, 0.1, 0.8) : 1
    into.along = lerp(from, to, go)
    into.way = to >= from ? 1 : -1
    into.stride = Math.abs(to - from) * go
    into.walking = walking && u > 0.08 && u < 0.82 && Math.abs(to - from) > 0.05
    // Standing: facing in or out over the drop, the head turning in quick steps.
    into.turn = (coin(index + 3, slot, start) - 0.5) * 2.2
    into.look = (coin(index + 5, t / 0.7, start) - 0.5) * 1.9
    into.peck = !walking && coin(index + 7, slot, start) > 0.45 ? Math.max(0, Math.sin(u * Math.PI * 6)) ** 3 * (u < 0.84 ? 1 : 0) : 0
    into.ruffle = !walking && coin(index + 9, slot, start) > 0.8 ? Math.sin(Math.PI * clamp((u - 0.3) / 0.4, 0, 1)) : 0
    return into
}

// The head's place ahead of the body: held still in the air for most of a step
// while the body walks under it, then thrown forward.
export function headThrust(stride, step = 0.075) {
    const u = (stride / step) % 1
    return (u < 0.68 ? 0.5 - u / 0.68 : -0.5 + (u - 0.68) / 0.32) * step
}
