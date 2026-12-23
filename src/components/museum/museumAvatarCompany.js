import { MathUtils } from 'three'
import { museumAvatarSeed } from '../../utils/museumAvatars'

const { clamp, smoothstep } = MathUtils

// Who is about, and what a visitor makes of them. Everyone drawn (and the
// player) says where they are each frame; a few times a second each visitor
// looks round and picks something to attend to: a friend beside them, somebody
// walking up, a wave, a dance, someone tearing past, the cat. The rig turns
// that into glances, smiles, raised brows, nods and the odd quiet remark.
// Nothing here is sent: every page works it out from where people stand, and
// whose turn it is to say something comes from the shared clock.
export const MUSEUM_COMPANY = Object.freeze({
    scan: 0.2,
    // How far off (m) a dance, a runner, somebody arriving, a friend and the cat are noticed.
    show: 7.5,
    runner: 5,
    arrive: 3,
    friend: 2.5,
    glance: 5,
    cat: 2.4,
    // How far round (radians from straight ahead) the head will go for them.
    reach: 1.9,
    // The same on the move: only what is well ahead, and nearly there.
    strolling: 1.05,
    // The same person is greeted again only after this long (s).
    greetAgain: 40,
    greeting: 2,
    // One turn of a conversation (ms); some pass in silence.
    turn: 4200,
    silent: 0.3,
})

const everyone = new Map()

// `yaw` faces -z at 0, as a camera does. `kind` is 'visitor', 'player' or 'cat'.
export function reportMuseumCompany(id, world, kind, x, y, z, yaw, speed, emote, now, art = null) {
    let entry = everyone.get(id)
    if (!entry) everyone.set(id, entry = { id, seed: museumAvatarSeed(id) })
    entry.world = world
    entry.kind = kind
    entry.x = x
    entry.y = y
    entry.z = z
    entry.yaw = yaw
    entry.speed = speed
    // Since when, so that others can look at who it is before what they show.
    if (entry.emote !== emote) entry.since = now
    entry.emote = emote
    entry.art = art
    entry.at = now
}

export function leaveMuseumCompany(id) {
    everyone.delete(id)
}

// Whether another visitor (not the player, not the cat) stands within `reach`
// metres of (x, z) right now, for things in a room that need two.
export function museumCompanyNear(x, z, reach, now) {
    for (const other of everyone.values()) {
        if (other.kind === 'visitor' && now - other.at <= 300 && Math.hypot(other.x - x, other.z - z) <= reach) return true
    }
    return false
}

// Whoever stands with somebody at (x, z), near enough to be shown something, or null.
export function museumCompanion(id, world, x, z, reach, now) {
    let nearest = null
    let least = reach
    for (const other of everyone.values()) {
        if (other.id === id || other.kind === 'cat' || other.world !== world || other.speed > 0.3 || now - other.at > 600) continue
        const distance = Math.hypot(other.x - x, other.z - z)
        if (distance < 0.4 || distance >= least) continue
        nearest = other
        least = distance
    }
    return nearest
}

// Curtains that hang closed on this page, by where they are: they ask, every
// frame that they do, whether somebody is coming through.
const closed = new Map()
export function museumCurtainHangs(x, z, now) {
    return now - (closed.get(x + z * 1000) ?? -Infinity) < 300
}

// How far a closed curtain hanging across x at `x`, `half` wide either side of
// `z`, is held open by somebody (or the cat) walking through it: `open` 0..1,
// with the slit `at` metres along the world's z from its middle.
export function museumCurtainPush(x, z, half, now, out = {}) {
    closed.set(x + z * 1000, now)
    out.open = 0
    for (const other of everyone.values()) {
        // The player's own way through is a gate that opens.
        if (other.kind === 'player' || now - other.at > 300) continue
        const along = other.z - z
        const away = Math.abs(other.x - x)
        // The cat only needs the hem lifted.
        const open = Math.abs(along) > half ? 0 : (1 - smoothstep(away, 0.4, 1.15)) * (other.kind === 'cat' ? 0.45 : 1)
        if (open <= out.open) continue
        out.open = open
        out.at = along
    }
    return out
}

const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle))
// Which way `b` lies from `a`, from straight ahead of `a`.
export function museumBearing(a, b) {
    return wrap(Math.atan2(-(b.x - a.x), -(b.z - a.z)) - a.yaw)
}

function chance(seed, turn) {
    let hash = Math.imul(seed ^ Math.imul(turn | 0, 0x27d4eb2d), 0x85ebca6b)
    hash ^= hash >>> 13
    hash = Math.imul(hash, 0xc2b2ae35)
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296
}

// Whose turn it is between two people, the same on every page: 1 the first,
// -1 the second, 0 a pause; and how far into the remark they are (0..1).
export function museumRemark(first, second, wall, out = {}) {
    const pair = (first ^ second) >>> 0
    const clock = wall + pair % MUSEUM_COMPANY.turn
    const turn = Math.floor(clock / MUSEUM_COMPANY.turn)
    const draw = chance(pair, turn)
    const low = draw < MUSEUM_COMPANY.silent ? 0 : draw < (1 + MUSEUM_COMPANY.silent) / 2 ? 1 : -1
    // The lower number is always "one": both pages must agree on who that is.
    out.speaker = low * (first < second ? 1 : -1)
    // Some remarks are longer than others, with a breath before the next.
    const length = 0.42 + 0.38 * chance(pair ^ 0x5f356495, turn)
    out.progress = clamp((clock / MUSEUM_COMPANY.turn - turn) / length, 0, 1)
    return out
}

export function createMuseumCompany(id, seed = 0) {
    const state = {
        // Where to look, and how much of the attention it has (0 or 1: the rig eases it).
        x: 0, y: 0, z: 0, weight: 0, kind: null, eager: false,
        // What the face makes of it.
        smile: 0, brow: 0, talk: 0,
        // Counts up each time the head should nod.
        nods: 0,
    }
    const me = { x: 0, z: 0, yaw: 0, strolling: false }
    const greeted = new Map()
    const remark = {}
    const own = museumAvatarSeed(id)
    let clock = seed * 5
    let nextScan = 0
    let focus = null
    let waved = false
    let rest = 1 + seed * 2
    let resting = true
    let greetUntil = 0
    let remarkTurn = 0
    let step = 0

    const vary = () => chance(own, step += 1)

    function score(other, now) {
        if (other.id === id || other.world !== me.world || now - other.at > 600) return 0
        const distance = Math.hypot(other.x - me.x, other.z - me.z)
        if (distance < 0.25 || distance > MUSEUM_COMPANY.show) return 0
        const bearing = Math.abs(museumBearing(me, other))
        if (bearing > (me.strolling ? MUSEUM_COMPANY.strolling : MUSEUM_COMPANY.reach)) return 0
        const ahead = 1 - 0.25 * bearing
        if (other.kind === 'cat') return distance < MUSEUM_COMPANY.cat ? 0.9 * ahead : 0
        // Shown something quietly, only a friend looks.
        if (other.emote === 'show') { if (distance < MUSEUM_COMPANY.friend) return 3 * ahead }
        else if (other.emote) return (3.4 - 0.2 * distance) * ahead
        if (other.speed > 2.8) return distance < MUSEUM_COMPANY.runner ? 2.6 * ahead : 0
        if (distance < MUSEUM_COMPANY.arrive && other.speed > 0.4) return 1.8 * ahead
        if (distance < MUSEUM_COMPANY.friend) return (1.7 - 0.2 * distance) * (0.5 + 0.5 * Math.cos(museumBearing(other, me) / 2)) * ahead
        return !me.strolling && distance < MUSEUM_COMPANY.glance ? 0.5 * ahead : 0
    }

    function look(now) {
        let best = null
        let most = 0
        for (const other of everyone.values()) {
            const worth = score(other, now) * (other === focus ? 1.25 : 1)
            if (worth <= most) continue
            best = other
            most = worth
        }
        const event = most > 1.75
        if (best !== focus) {
            focus = best
            // Something happening is looked at there and then.
            if (event || (best && most > 1)) {
                resting = false
                rest = clock + 2.4 + 2.6 * vary()
            }
        }
        if (!focus) return
        const { kind, speed } = focus
        const distance = Math.hypot(focus.x - me.x, focus.z - me.z)
        const emote = focus.emote === 'show' && distance >= MUSEUM_COMPANY.friend ? null : focus.emote
        state.kind = emote ? 'show' : kind === 'cat' ? 'cat' : speed > 2.8 ? 'runner' : distance < MUSEUM_COMPANY.friend ? 'friend' : 'glance'
        if (kind !== 'cat' && distance < MUSEUM_COMPANY.arrive && speed < 2.8 && clock - (greeted.get(focus.id) ?? -Infinity) > MUSEUM_COMPANY.greetAgain) {
            greeted.set(focus.id, clock)
            greetUntil = clock + MUSEUM_COMPANY.greeting
            resting = false
            rest = clock + 2.6 + 2 * vary()
            state.nods += 1
        }
        if (emote === 'wave' && !waved) state.nods += 1
        waved = emote === 'wave'
        if (clock > rest) {
            // Nobody stares: eyes go elsewhere for a moment, longer from a
            // stranger across the room than from the friend one is standing with.
            resting = !resting
            const close = state.kind !== 'glance'
            rest = clock + (resting ? (close ? 0.7 + 1.3 * vary() : 3 + 4 * vary()) : (close ? 2.6 + 3.4 * vary() : 1.6 + 2 * vary()))
        }
    }

    return {
        state,
        // `idle`: free to look about, standing, sitting or (`strolling`) at a walk. Returns the state.
        update(delta, { world, x, z, yaw, idle, strolling = false, wall, now }) {
            clock += delta
            me.world = world
            me.x = x
            me.z = z
            me.yaw = yaw
            me.strolling = strolling
            if (!idle) {
                focus = null
                resting = true
                state.weight = state.smile = state.brow = state.talk = 0
                state.kind = null
                return state
            }
            if (clock >= nextScan) {
                nextScan = clock + MUSEUM_COMPANY.scan
                look(now)
            }
            state.weight = focus && !resting ? 1 : 0
            state.talk = 0
            state.smile = 0
            state.brow = 0
            state.eager = false
            if (!focus) {
                state.kind = null
                return state
            }
            state.x = focus.x
            state.y = focus.y
            state.z = focus.z
            // Somebody points: a glance at them, then at the picture they mean, both of them.
            const shown = (focus.emote === 'point' || focus.emote === 'show') && state.kind === 'show' && now - focus.since > 520
            if (shown) {
                const { art } = focus
                state.x = art?.x ?? focus.x - 2.6 * Math.sin(focus.yaw)
                state.y = art?.y ?? focus.y
                state.z = art?.z ?? focus.z - 2.6 * Math.cos(focus.yaw)
            }
            const greeting = greetUntil > clock ? 1 - smoothstep(clock, greetUntil - 0.8, greetUntil) : 0
            state.smile = greeting
            // Up and down again in half a second: hello, across any language.
            const flash = clock - (greetUntil - MUSEUM_COMPANY.greeting)
            state.brow = greeting ? smoothstep(flash, 0.1, 0.3) * (1 - smoothstep(flash, 0.55, 1)) : 0
            if (state.kind === 'show') {
                state.eager = true
                state.smile = Math.max(state.smile, focus.emote === 'laugh' ? 1 : shown ? 0.4 : 0.85)
                state.brow = Math.max(state.brow, focus.emote === 'wave' || focus.emote === 'laugh' ? 0.35 : 0.75)
            } else if (state.kind === 'runner') {
                state.eager = true
                state.brow = 0.9
            } else if (state.kind === 'cat') state.smile = Math.max(state.smile, 0.75)
            else if (state.kind === 'friend') {
                const facing = Math.abs(museumBearing(focus, me)) < 1.35
                state.smile = Math.max(state.smile, facing ? 0.38 : 0.15)
                // Two visitors side by side have the odd quiet word. Nobody
                // speaks for the player, or at them.
                if (facing && !strolling && focus.kind === 'visitor' && focus.speed < 0.3) {
                    museumRemark(own, focus.seed, wall, remark)
                    const saying = remark.speaker && remark.progress > 0.02 && remark.progress < 1
                    if (saying && remark.speaker > 0) {
                        state.talk = smoothstep(remark.progress, 0.02, 0.1) * (1 - smoothstep(remark.progress, 0.88, 1))
                        remarkTurn = 0
                    } else if (saying) {
                        state.smile = Math.max(state.smile, 0.5)
                        // Yes, quite: half way through and at the end.
                        const beat = remark.progress > 0.9 ? 2 : remark.progress > 0.45 ? 1 : 0
                        if (beat > remarkTurn) state.nods += 1
                        remarkTurn = beat
                    } else remarkTurn = 0
                }
            }
            return state
        },
    }
}
