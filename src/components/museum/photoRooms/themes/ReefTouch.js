import * as THREE from 'three'

// How things move once touched in the Reef Dome (ReefTheme): the aquarium's
// fish at feeding time and the coins that slide out of the chest. Pure
// steps and poses, tested on their own.

// ------------------------------------------------------------- the tank

export const TANK = { x: 0.5, z: 0.17, low: 0.86, high: 1.2 }
export const FEED_SECONDS = 8

const roll = (index, salt) => { const v = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453; return v - Math.floor(v) }

export function tankFish(count) {
    return Array.from({ length: count }, (_, index) => ({ index, at: new THREE.Vector3((index - 2) * 0.2, 0.98, 0), move: new THREE.Vector3(0.1, 0, 0), beat: index * 2, turn: 0 }))
}

const goal = new THREE.Vector3()
// One step of one fish. `age` is how long ago the flakes went in: it cruises;
// then, one after another as they notice, they bolt for the surface, snatch at
// a flake, peel off down with it and come round for the next; full, they sink
// back to their rounds. Everything by thrust, so they overshoot and lean.
export function stepTankFish(fish, t, dt, age) {
    const { index, at, move } = fish
    const noticed = 0.35 + 0.22 * index
    const feeding = age > noticed && age < FEED_SECONDS - 1.2 - 0.3 * index
    let [push, drag] = [2.6, 1.9]
    if (feeding) {
        const each = 0.95 + 0.1 * index
        const turn = (age - noticed) / each
        const bite = Math.floor(turn)
        const f = turn - bite
        const [x, z] = [(roll(index + bite * 7, 1) - 0.5) * 0.8, (roll(index + bite * 7, 2) - 0.5) * 0.24]
        // Up to the flake; then away and down with it.
        if (f < 0.55) goal.set(x, 1.195, z)
        else goal.set(x + (roll(index + bite, 3) < 0.5 ? -0.28 : 0.28), 1.02, -z)
        push = 46
        drag = 6.2
    } else goal.set(Math.sin(t * 0.42 + index * 1.3) * 0.44, 0.99 + 0.1 * Math.sin(t * 0.6 + index * 1.9), Math.cos(t * 0.33 + index * 2.1) * 0.14)
    const heading = Math.atan2(move.x, move.z)
    goal.sub(at)
    move.addScaledVector(goal, push * dt).multiplyScalar(Math.exp(-drag * dt))
    at.addScaledVector(move, dt)
    // The glass, the sand and the surface.
    for (const [axis, low, high] of [['x', -TANK.x, TANK.x], ['y', TANK.low, TANK.high], ['z', -TANK.z, TANK.z]]) {
        if (at[axis] < low) { at[axis] = low; move[axis] = Math.abs(move[axis]) * 0.4 } else if (at[axis] > high) { at[axis] = high; move[axis] = -Math.abs(move[axis]) * 0.4 }
    }
    const change = Math.atan2(move.x, move.z) - heading
    const bend = Math.atan2(Math.sin(change), Math.cos(change)) / Math.max(dt, 0.001)
    fish.turn += (THREE.MathUtils.clamp(bend, -4, 4) - fish.turn) * (1 - Math.exp(-dt * 9))
    fish.beat += dt * (6 + 34 * move.length())
    return fish
}

// ------------------------------------------------------------- the coins

export const COINS = 9
export const COIN_SECONDS = 20

// Coin `index`, `age` seconds after the lid is thrown back, in the chest's own
// frame: slides off the heap, tips over the front edge, drops, bounces, rolls
// on its rim in a tightening curl, and rings flat. Later the sand takes it.
// Writes `position` and `euler`, and returns its size (0 when it is not out).
export function slideCoin(index, age, position, euler) {
    const t = age - 0.45 - index * 0.14 - 0.12 * roll(index, 1)
    if (t < 0 || age > COIN_SECONDS) return 0
    const x0 = (roll(index, 2) - 0.5) * 0.66
    const drift = (roll(index, 3) - 0.5) * 0.5
    const reach = 0.16 + 0.34 * roll(index, 4)
    const way = roll(index, 5) * 6.28
    const slide = 0.42
    const [lip, edge] = [0.33, 0.575]
    if (t < slide) {
        const s = (t / slide) ** 2
        position.set(x0 + drift * 0.2 * s, 0.6 - 0.025 * s, 0.16 + (lip - 0.16) * s)
        euler.set(0.2 + 0.5 * s, way, 0)
        return 1
    }
    const fall = Math.sqrt(2 * (edge - 0.03) / 4.2)
    const u = t - slide
    if (u < fall) {
        position.set(x0 + drift * (0.2 + 0.4 * u / fall), edge - 2.1 * u * u, lip + reach * 0.5 * u / fall)
        euler.set(0.7 + u * 9, way, u * 5)
        return 1
    }
    const v = u - fall
    const hop = 0.34
    const bounce = v < hop ? 0.34 * v * (1 - v / hop) : 0
    const spin = 1.9
    const p = Math.min(1, v / spin)
    // Up on its rim, falling over by degrees and quicker as it goes.
    const lean = 1.25 * (1 - p) ** 0.7
    const curl = way + 7 * p + 16 * p ** 4
    position.set(x0 + drift * (0.6 + 0.4 * p) + 0.05 * Math.sin(curl) * (1 - p), 0.007 + 0.05 * Math.sin(lean) + bounce, lip + reach * (0.5 + 0.5 * p) + 0.05 * Math.cos(curl) * (1 - p))
    euler.set(lean * Math.cos(curl), 0, lean * Math.sin(curl))
    const sink = THREE.MathUtils.smoothstep(age, COIN_SECONDS - 3, COIN_SECONDS)
    position.y -= 0.03 * sink
    return 1 - 0.4 * sink
}
