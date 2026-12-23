import { museumCurtainPush } from '../../museumAvatarCompany'

// Small things that need two (PairPlaces.jsx): each room has a pair of places,
// and something happens while somebody stands on both. Nothing is sent: every
// page already knows where the visitors it draws are standing, so both of the
// pair see it, each worked out on their own page.

const PLACE = 0.75
const found = {}

// Whether another visitor (not the player, and not the cat, who only ever
// half counts) stands at (x, z). The company keeps its register to itself;
// what it will say is who is at a given spot, asked as its curtains ask.
export const otherAt = (x, z, now = performance.now()) => museumCurtainPush(x, z, PLACE, now, found).open > 0.6

const at = (point, x, z) => Math.hypot(point.x - x, point.z - z) < PLACE

// `pair`: { charge 0..1, alone: which place the player has to themselves (-1 none), done }.
export const createPair = () => ({ charge: 0, alone: -1, done: false, since: -1000 })

// One step: fills while both places are taken, and ebbs more slowly when one
// steps off. Returns true on the frame it fills (again only after `rest` seconds).
export function stepPair(pair, places, player, dt, seconds, taken = otherAt, rest = 18) {
    const mine = places.findIndex(([x, z]) => at(player, x, z))
    const both = mine >= 0 && taken(...places[1 - mine])
    pair.alone = mine >= 0 && !both ? mine : -1
    pair.charge = Math.min(1, Math.max(0, pair.charge + (both ? dt / 1.8 : -dt / 2.6)))
    if (pair.charge === 0) pair.done = false
    if (pair.charge < 1 || pair.done || seconds - pair.since < rest) return false
    pair.done = true
    pair.since = seconds
    return true
}
