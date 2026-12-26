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
    // How many remarks are funny, and how long the laugh lasts (s).
    funny: 0.27,
    laugh: 1.7,
    // How far round (radians) two people may be turned from each other and still be together.
    together: 1.95,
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

// Everybody but the cat who is in `world` just now, into `out`.
export function museumPeople(world, now, out = []) {
    out.length = 0
    for (const other of everyone.values()) if (other.kind !== 'cat' && other.world === world && now - other.at < 600) out.push(other)
    return out
}

// What everybody else knows the player by: so that what goes by who somebody
// is (whom the cat takes to) comes out the same on this page as on theirs.
export function nameMuseumPlayer(id) {
    const player = everyone.get('player')
    if (player && id && player.name !== id) {
        player.name = id
        player.seed = museumAvatarSeed(id)
    }
}

// The cat, when it is being stroked and `id` at (x, z) is the one nearest to
// it: theirs is the hand. `art` is its back.
export function museumStroking(id, world, x, z, now) {
    const cat = everyone.get('museum-cat')
    if (!cat?.art || cat.world !== world || now - cat.at > 300) return null
    const mine = Math.hypot(cat.x - x, cat.z - z)
    if (mine > 1.25) return null
    for (const other of everyone.values()) {
        if (other !== cat && other.id !== id && other.world === world && now - other.at < 600 && Math.hypot(cat.x - other.x, cat.z - other.z) < mine - 0.02) return null
    }
    return cat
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
    out.turn = turn
    out.length = length
    out.into = clock / MUSEUM_COMPANY.turn - turn
    return out
}

// The same among any number standing together (`others`, entries with a seed):
// `out.who` is the one talking, null for the visitor themselves, undefined in a
// pause. `out.laugh` 0..1 is how hard the visitor laughs at it, `out.laughing`
// for how long (s): one of them properly, the rest smile along.
export function museumTalk(own, others, wall, out = {}) {
    let key = own
    for (const other of others) key ^= other.seed
    key >>>= 0
    if (others.length === 1) {
        museumRemark(own, others[0].seed, wall, out)
        out.who = out.speaker ? out.speaker > 0 ? null : others[0] : undefined
    } else {
        const clock = wall + key % MUSEUM_COMPANY.turn
        out.turn = Math.floor(clock / MUSEUM_COMPANY.turn)
        out.into = clock / MUSEUM_COMPANY.turn - out.turn
        out.length = 0.42 + 0.38 * chance(key ^ 0x5f356495, out.turn)
        out.progress = clamp(out.into / out.length, 0, 1)
        out.who = undefined
        // Everybody draws for it, and the highest has the floor.
        if (chance(key, out.turn) >= MUSEUM_COMPANY.silent * 0.6) {
            let most = chance(own ^ key, out.turn)
            out.who = null
            for (const other of others) {
                const draw = chance(other.seed ^ key, out.turn)
                if (draw <= most) continue
                most = draw
                out.who = other
            }
        }
    }
    out.laugh = out.laughing = 0
    if (out.who === undefined || chance(key ^ 0x3ad8025f, out.turn) >= MUSEUM_COMPANY.funny) return out
    const from = out.length * MUSEUM_COMPANY.turn / 1000 - 0.35
    const until = Math.min(from + MUSEUM_COMPANY.laugh, MUSEUM_COMPANY.turn / 1000)
    const now = out.into * MUSEUM_COMPANY.turn / 1000
    if (now <= from || now >= until) return out
    let loudest = out.who !== null
    if (loudest) {
        const mine = chance(own ^ 0x7ed55d16, out.turn)
        for (const other of others) if (other !== out.who && chance(other.seed ^ 0x7ed55d16, out.turn) > mine) loudest = false
    }
    out.laughing = now - from
    out.laugh = smoothstep(now, from, from + 0.16) * (1 - smoothstep(now, until - 0.6, until)) * (loudest ? 1 : 0.35)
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
        // Standing with others (0..1), where the middle of them is, and the laugh.
        together: 0, midX: 0, midZ: 0, laugh: 0, laughing: 0,
    }
    // Whoever they are standing and talking with.
    const circle = []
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

    // Still, near, and neither with a back to the other: both of them find the same.
    function beside(other, now) {
        if (me.strolling || other.id === id || other.kind !== 'visitor' || other.world !== me.world || other.speed > 0.3 || now - other.at > 600) return false
        const distance = Math.hypot(other.x - me.x, other.z - me.z)
        return distance > 0.25 && distance < MUSEUM_COMPANY.friend
            && Math.abs(museumBearing(me, other)) < MUSEUM_COMPANY.together && Math.abs(museumBearing(other, me)) < MUSEUM_COMPANY.together
    }

    function look(now) {
        let best = null
        let most = 0
        circle.length = 0
        for (const other of everyone.values()) {
            if (circle.length < 5 && beside(other, now)) circle.push(other)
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

    function converse(wall) {
        state.together = 1
        state.midX = state.midZ = 0
        for (const other of circle) {
            state.midX += other.x / circle.length
            state.midZ += other.z / circle.length
        }
        museumTalk(own, circle, wall, remark)
        state.laugh = remark.laugh
        state.laughing = remark.laughing
        const saying = remark.who !== undefined && remark.progress > 0.02 && remark.progress < 1
        if (!saying) remarkTurn = 0
        else if (remark.who === null) {
            state.talk = smoothstep(remark.progress, 0.02, 0.1) * (1 - smoothstep(remark.progress, 0.88, 1))
            remarkTurn = 0
            // Said to one and then another of them.
            if (circle.length > 1) attend(circle[Math.floor(remark.progress * 2.7 + own % 7) % circle.length])
        } else {
            attend(remark.who)
            state.smile = Math.max(state.smile, 0.5)
            // Yes, quite: half way through and at the end.
            const beat = remark.progress > 0.9 ? 2 : remark.progress > 0.45 ? 1 : 0
            if (beat > remarkTurn) state.nods += 1
            remarkTurn = beat
        }
        if (state.laugh) {
            state.smile = Math.max(state.smile, 0.4 + 0.75 * state.laugh)
            state.brow = Math.max(state.brow, 0.3 * state.laugh)
        }
    }

    function attend(other) {
        state.kind = 'friend'
        state.x = other.x
        state.y = other.y
        state.z = other.z
        state.weight = 1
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
                state.weight = state.smile = state.brow = state.talk = state.together = state.laugh = 0
                state.kind = null
                circle.length = 0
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
            state.together = state.laugh = 0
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
            }
            // Visitors who stand together have the odd quiet word. Nobody speaks
            // for the player, or at them; a dance or a runner comes first.
            if (circle.length && !strolling && (state.kind === 'friend' || state.kind === 'glance' || state.kind === 'cat')) converse(wall)
            return state
        },
    }
}
