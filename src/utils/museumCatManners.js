// How the gallery cat is with people. Nothing about it is sent: whom it visits
// comes out of the shared clock (which stop of its round it is at) and of where
// everybody stands, so every page sees it go up to the same person. `people`
// are { seed, x, z, yaw, speed, emote }.
export const CAT_MANNERS = Object.freeze({
    // How many of its stops, and of its walks, it goes up to somebody from,
    // and from how far off (m) they may be standing.
    stops: 0.7,
    walks: 0.4,
    sees: 3.6,
    // It sits down to look at them from here first (m, and for how long, s),
    // then comes up and round their legs, and settles beside them.
    polite: 1.5,
    looks: 4.2,
    rubs: 5.5,
    close: 0.62,
    round: 0.5,
    seconds: 21,
    // Somebody this quick (m/s), coming at it, within this far (m), and it is off;
    // it stops and looks back from here.
    quick: 2.4,
    shy: 1.9,
    safe: 2.9,
    // The noisy ones it only looks at.
    hears: 5.5,
})

function chance(a, b) {
    let hash = Math.imul((a | 0) ^ Math.imul(b | 0, 0x27d4eb2d), 0x85ebca6b)
    hash ^= hash >>> 13
    hash = Math.imul(hash, 0xc2b2ae35)
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296
}

// Whom it goes up to from (x, z) at stop `slot` of its round, or null.
export function catGuest(people, x, z, slot, moving = false) {
    if (chance(slot, 0x51ed27) >= (moving ? CAT_MANNERS.walks : CAT_MANNERS.stops)) return null
    let guest = null
    let most = -1
    for (const one of people) {
        if (one.speed > 0.3 || Math.hypot(one.x - x, one.z - z) > CAT_MANNERS.sees) continue
        // Not the nearest: two pages may not agree on that to the centimetre.
        const liked = chance(one.seed, slot)
        if (liked <= most) continue
        most = liked
        guest = one
    }
    return guest
}

// Somebody tearing towards it at (x, z), or null.
export function catChased(people, x, z) {
    for (const one of people) {
        if (one.speed < CAT_MANNERS.quick) continue
        const dx = x - one.x
        const dz = z - one.z
        const distance = Math.hypot(dx, dz)
        if (distance > CAT_MANNERS.shy) continue
        // (A body faces -z at yaw 0.)
        if (distance < 0.6 || (-Math.sin(one.yaw) * dx - Math.cos(one.yaw) * dz) / distance > 0.35) return one
    }
    return null
}

// Whom it looks at: its guest or the one it fled, else somebody making a show
// of themselves, else whoever is nearest.
export function catWatches(people, x, z, minding = null) {
    if (minding) return minding
    let best = null
    let nearest = Infinity
    for (const one of people) {
        const distance = Math.hypot(one.x - x, one.z - z)
        const worth = one.emote && distance < CAT_MANNERS.hears ? distance - 100 : distance
        if (worth >= nearest) continue
        nearest = worth
        best = one
    }
    return best
}

// Where it wants to be `seconds` into a visit to somebody at (gx, gz), having
// come from the direction `from` (radians, as atan2(x, z) from them).
export function catVisitSpot(gx, gz, from, seconds, out = {}) {
    const { looks, rubs, polite, round, close } = CAT_MANNERS
    const rubbing = Math.min(1, Math.max(0, (seconds - looks - 1) / rubs))
    const reach = seconds < looks ? polite : rubbing < 1 ? round : close
    // Once round behind them and out on the other side.
    const angle = from + rubbing * 3.9
    out.x = gx + Math.sin(angle) * reach
    out.z = gz + Math.cos(angle) * reach
    out.speed = seconds < looks ? 0.75 : 0.62
    out.rubbing = seconds > looks + 0.6 && rubbing < 1
    return out
}

// How it makes up for a visit: at most this much quicker on its feet (a trot),
// this much where it is busy (by the desk). Later than `patient` (s) it goes up
// to nobody else. `up`: the seconds a rest cannot do without, once it has sat
// down, lain down, or only just arrived.
export const CAT_LATE = Object.freeze({ trot: 1, busy: 0.25, patient: 6, up: Object.freeze({ sitting: 2.1, lying: 5.8, arrived: 0.9 }) })

// How far behind its round the cat is (s), a frame later. `where` is what it
// would be doing there (museumCatAt), `away` that it is minding somebody instead.
export function catLateness(late, where, delta, away) {
    const { up } = CAT_LATE
    // (By the desk it may be after the pen, which takes as long as it takes.)
    const busy = where?.busy ?? where?.desk
    const resting = where && !where.moving && !busy
    // At a stop of its round it would only have sat there: that much is free.
    const spare = !resting ? 0 : Math.max(0, where.remaining - (where.elapsed < 1.4 ? up.arrived : where.pose === 'loaf' || where.pose === 'roll' ? up.lying : up.sitting))
    if (away) return spare > delta ? late : late + delta
    if (!(late > 0)) return 0
    // Behind time, it does without the rest of a rest, and then trots.
    const left = late - Math.min(late, spare)
    const hurry = busy ? CAT_LATE.busy : CAT_LATE.trot * Math.min(1, 0.2 + left / 2.5)
    return Math.max(0, left - delta * hurry)
}
