import { MathUtils } from 'three'
import { museumLaughFrame } from '../../utils/museumEmotes'
import { museumRunRandom } from './museumAvatarRun'

const { lerp, smoothstep, smootherstep } = MathUtils

// A spline through [seconds, value] keys. Its speed carries through each key,
// so a joint can overshoot a pose and settle instead of stopping at it.
export function museumCurve(keys) {
    const slopes = keys.map((key, index) => {
        if (index === 0 || index === keys.length - 1) return 0
        const [before, after] = [keys[index - 1], keys[index + 1]]
        const incoming = (key[1] - before[1]) / (key[0] - before[0])
        const outgoing = (after[1] - key[1]) / (after[0] - key[0])
        const first = key[0] - before[0]
        return (incoming * (after[0] - key[0]) + outgoing * first) / (after[0] - before[0])
    })
    return seconds => {
        if (seconds <= keys[0][0]) return keys[0][1]
        const last = keys.length - 1
        if (seconds >= keys[last][0]) return keys[last][1]
        let index = 0
        while (keys[index + 1][0] < seconds) index++
        const [start, from] = keys[index]
        const [end, to] = keys[index + 1]
        const span = end - start
        const t = (seconds - start) / span
        const t2 = t * t
        const t3 = t2 * t
        return (2 * t3 - 3 * t2 + 1) * from + (t3 - 2 * t2 + t) * span * slopes[index]
            + (3 * t2 - 2 * t3) * to + (t3 - t2) * span * slopes[index + 1]
    }
}

function between(seconds, riseStart, riseEnd, fallStart, fallEnd) {
    return smootherstep(seconds, riseStart, riseEnd) * (1 - smootherstep(seconds, fallStart, fallEnd))
}

function mix(a, b, amount) {
    return a.map((value, index) => lerp(value, b[index], amount))
}

// Distances are in leg lengths and rotations in radians. Positive pitch folds
// forward, positive yaw turns to the avatar's left, positive roll tips right.
// Arm directions are [outward, up, forward] from the chest.

const WAVE_LIFT = museumCurve([[0, 0], [.16, -.05], [.60, 1.09], [.82, .97], [1.10, 1], [2.36, 1.01], [2.54, 1.04],
    [2.98, .02], [3.14, -.035], [3.34, 0]])
// Three big sweeps, then smaller and quicker ones as the greeting runs out.
const WAVE_SWING = museumCurve([[.42, 0], [.65, .72], [.92, -.84], [1.20, .92], [1.47, -.80], [1.72, .66], [1.94, -.50],
    [2.14, .38], [2.33, -.26], [2.52, .12], [2.72, 0]])
// Sinks and gathers first, springs up into the wave, and drops out of it past
// upright before coming to rest.
const WAVE_BODY = museumCurve([[0, 0], [.21, -.62], [.56, 1.20], [.84, .90], [1.45, 1.05], [2.30, .92], [2.84, -.05],
    [3.05, -.13], [3.34, 0]])
const WAVE_NOD = museumCurve([[.06, 0], [.22, .6], [.47, -1], [.78, -.25], [1.2, -.42], [1.7, -.2], [2.3, -.34], [2.8, .1], [3.2, 0]])

export function museumWaveFrame(seconds, seated = false) {
    const lift = WAVE_LIFT(seconds)
    const forearm = WAVE_LIFT(seconds - .055)
    const wrist = WAVE_LIFT(seconds - .11)
    const swing = WAVE_SWING(seconds)
    const elbow = WAVE_SWING(seconds - .035)
    const hand = WAVE_SWING(seconds - .095)
    const fingers = WAVE_SWING(seconds - .15)
    const body = WAVE_BODY(seconds)
    const chest = WAVE_BODY(seconds - .07)
    const sway = WAVE_SWING(seconds + .05)
    const arc = seated ? 0 : Math.sin(Math.PI * MathUtils.clamp(forearm, 0, 1))
    const trailing = WAVE_BODY(seconds - .13)
    return {
        hip: [.086 * Math.max(0, body) + .040 * sway, (body < 0 ? .115 : .012) * body - .030 * Math.abs(sway), .030 * body],
        pelvis: [.018 * body - .10 * Math.min(0, body), -.050 * body, -.080 * body - .060 * sway],
        spine: [-.075 * chest - .16 * Math.min(0, chest), .150 * chest - .055 * sway, -.115 * chest + .135 * sway],
        head: [.16 * WAVE_NOD(seconds), -.09 * chest + .040 * hand, .150 * trailing - .105 * hand],
        clavicles: [{ up: .02 * body, forward: 0 }, { up: .17 * lift + .025 * swing, forward: .05 * lift }],
        arms: [{
            weight: .62 * between(seconds, .06, .44, 2.45, 3.12),
            upper: [.27 + .05 * trailing - .03 * hand, -.95, .04 + .10 * trailing + .03 * sway],
            fore: [.15 + .03 * hand, -.91, .32 + .05 * WAVE_BODY(seconds - .2)],
            hand: [.04, -.96, .20 - .10 * hand], thumb: [-.35, .12, .92],
            curl: [.16, .21, .27, .33], spread: .05, thumbIn: .12,
        }, {
            // From a chair the hand rises straight off the armrest, so it never
            // passes through the side panel on the way up or down.
            weight: seated ? smootherstep(lift, .02, .92) : between(seconds, .02, .22, 3.02, 3.36),
            upper: mix([.17, -.98, .03], [.78 + .06 * swing, -.42 + .035 * Math.abs(swing), .43], seated ? 1 : lift),
            fore: mix([.10, -.96, .22], [.12 + .60 * elbow, .95, .30 - .05 * Math.abs(elbow)], seated ? 1 : forearm)
                .map((value, axis) => value + [.40, 0, .78][axis] * arc),
            hand: mix([.06, -.97, .18], [.12 + .95 * hand, .95, .20 + .10 * Math.abs(hand)], seated ? 1 : wrist)
                .map((value, axis) => value + [.28, 0, .62][axis] * arc),
            thumb: mix([-.30, .05, .95], [-.96, .22 * hand, -.14 - .12 * hand], MathUtils.clamp(wrist, 0, 1)),
            curl: [.05, .10, .15, .21].map((rest, index) => rest + (.15 + .025 * index) * Math.abs(WAVE_SWING(seconds - .13 - .022 * index))
                + .26 * (1 - MathUtils.clamp(wrist, 0, 1))),
            spread: .34 * MathUtils.clamp(wrist, 0, 1) + .10 * Math.abs(fingers), thumbIn: .14 + .12 * Math.abs(fingers),
        }],
        // Up on the toes on the waving side, the heel working with the swing.
        feet: [{ forward: 0, lift: 0, heel: .22 * between(seconds, .30, .52, .60, .95) },
            { forward: 0, lift: 0, heel: (.42 + .16 * sway) * between(seconds, .30, .56, 2.35, 2.86) }],
    }
}

// Head back on the breath, thrown forward by the big one, half way up, doubled
// over again by the next, then up with a hand to the eye.
const LAUGH_BEND = museumCurve([[0, 0], [.16, .14], [.46, -1.0], [.64, -.86], [.78, -.20], [.98, .96], [1.18, 1.12], [1.38, .74],
    [1.55, .62], [1.74, .98], [1.92, .86], [2.18, .34], [2.42, .02], [2.70, -.24], [2.98, .03], [3.26, 0]])
const LAUGH_TURN = museumCurve([[0, 0], [.5, .35], [.95, -.8], [1.4, -.55], [1.75, .35], [2.02, -.42], [2.24, .55], [2.47, -.50], [2.70, .34],
    [2.95, -.08], [3.2, 0]])

export function museumLaughPose(seconds) {
    const bend = LAUGH_BEND(seconds)
    const chest = LAUGH_BEND(seconds - .065)
    const neck = LAUGH_BEND(seconds - .13)
    const fold = Math.max(0, bend)
    const { inhale } = museumLaughFrame(seconds)
    const belly = museumLaughFrame(seconds - .02).release
    const ribs = museumLaughFrame(seconds - .055).release
    const shoulders = museumLaughFrame(seconds - .085).release
    const skull = museumLaughFrame(seconds - .12).release
    const turn = LAUGH_TURN(seconds)
    // A last breath lifts the shoulders, then lets the whole frame drop.
    const sigh = between(seconds, 2.28, 2.62, 2.66, 3.06)
    const held = between(seconds, .58, .98, 2.0, 2.62)
    const slap = between(seconds, .78, 1.03, 1.68, 2.04)
    // A finger under the eye as it dies down.
    const wipe = between(seconds, 2.02, 2.38, 2.74, 3.08)
    return {
        hip: [.045 * turn - .018 * slap, -.165 * fold - .036 * belly - .020 * Math.max(0, -bend), -.150 * fold + .075 * Math.max(0, -bend)],
        pelvis: [.33 * fold - .08 * Math.max(0, -bend) + .040 * belly, .08 * turn, .055 * turn],
        spine: [(chest > 0 ? .66 : .42) * chest + .155 * ribs - .08 * inhale, .15 * LAUGH_TURN(seconds - .06), .10 * turn],
        head: [(neck > 0 ? -.18 : .60) * neck + .17 * skull - .07 * inhale + .16 * wipe, .28 * LAUGH_TURN(seconds - .14) - .12 * wipe, -.12 * turn - .16 * wipe],
        clavicles: [{ up: .20 * shoulders + .14 * inhale + .12 * sigh - .05 * fold, forward: .10 * fold },
            { up: .17 * ribs + .15 * inhale + .13 * sigh - .04 * fold, forward: .13 * fold }],
        held, slap, wipe, stroke: smoothstep(seconds, 2.36, 2.72),
        bellyHand: [.048 + .02 * shoulders, -.205 + .028 * belly, .030 + .018 * inhale + .012 * ribs],
        arms: [{
            weight: between(seconds, .10, .42, 2.42, 3.1),
            upper: [.30 + .16 * inhale + .05 * shoulders, -.93, .12 * fold - .12 * Math.max(0, -bend)],
            fore: [.10 + .14 * inhale, -.84, .42 + .20 * fold - .05 * skull],
            hand: [-.05, -.90, .42 - .16 * skull], thumb: [-.32, .30, .90],
            curl: [.22, .28, .34, .42].map(value => value + .22 * skull), spread: .10, thumbIn: .22 + .18 * shoulders,
        }, null],
        // One foot comes up off the floor with the big one and is put down again.
        feet: [{ forward: 0, lift: 0, heel: .34 * between(seconds, .30, .46, .60, .80) },
            { forward: .05 * between(seconds, .86, 1.02, 1.9, 2.2), lift: .10 * between(seconds, .84, .97, .98, 1.10),
                heel: .30 * between(seconds, .30, .46, .60, .80) }],
    }
}

const POINT_TURN = museumCurve([[0, 0], [.10, -.35], [.31, -1.25], [.54, 1.30], [.70, .86], [.88, .80], [1.06, .20], [1.22, 1.46],
    [1.36, .90], [1.50, 1.16], [1.72, .90], [2.06, -.06], [2.17, -.05], [2.29, 0]])
const POINT_COCK = museumCurve([[.02, 0], [.30, 1], [.40, .86], [.56, 0]])
const POINT_REACH = museumCurve([[.28, 0], [.40, .40], [.52, 1.055], [.64, .955], [.80, 1], [.94, .94], [1.08, .70], [1.22, 1.08], [1.34, .95],
    [1.47, 1.03], [1.70, .97], [1.80, .93], [2.12, .08], [2.27, 0]])
const POINT_HEAD = museumCurve([[0, 0], [.14, .4], [.34, .65], [.58, -.75], [.78, .1], [1.06, -.35], [1.22, .85], [1.44, .1], [1.9, .2], [2.3, 0]])

// Between the two jabs a look round at whoever it is for: that one, there!
const POINT_GLANCE = museumCurve([[.72, 0], [.92, 1], [1.06, .95], [1.22, -.08], [1.34, 0]])

export function museumPointFrame(seconds) {
    const glance = POINT_GLANCE(seconds)
    const hips = POINT_TURN(seconds + .025)
    const chest = POINT_TURN(seconds - .025)
    const trailing = POINT_TURN(seconds - .10)
    const step = between(seconds, .30, .47, 1.78, 2.05)
    return {
        cock: POINT_COCK(seconds),
        reach: POINT_REACH(seconds),
        hand: POINT_REACH(seconds - .035),
        hip: [-.045 * Math.max(0, hips) + .035 * Math.min(0, hips), -.068 * Math.abs(hips), (hips > 0 ? .100 : .09) * hips],
        pelvis: [.055 * hips, .25 * hips, .045 * hips],
        spine: [.130 * chest + .02 * Math.max(0, -chest), .40 * chest, .060 * chest],
        head: [.13 * POINT_HEAD(seconds) - .08 * Math.max(0, trailing), -.54 * trailing + 1.05 * glance, -.070 * trailing + .03 * POINT_HEAD(seconds - .08) + .12 * glance],
        clavicles: [{ up: .015, forward: -.06 * chest }, { up: .05 * Math.max(0, chest), forward: .15 * chest }],
        arms: [{
            weight: .85 * between(seconds, .08, .38, 1.74, 2.3),
            upper: [.34 + .06 * trailing, -.88, -.06 - .46 * trailing],
            fore: [.10, -.70, .44 + .30 * POINT_TURN(seconds - .16)],
            hand: [-.04, -.90, .40], thumb: [-.40, .20, .89],
            curl: [.46, .56, .64, .70], spread: 0, thumbIn: .42,
        }, null],
        feet: [{ forward: 0, lift: 0, heel: .52 * step + .25 * between(seconds, 1.08, 1.2, 1.24, 1.42) }, {
            forward: .27 * step,
            lift: .120 * (between(seconds, .28, .36, .38, .50) + between(seconds, 1.76, 1.88, 1.92, 2.07)),
            heel: -.22 * between(seconds, .36, .44, .46, .56),
        }],
    }
}

// The five palm contacts in the recorded claps.
export const MUSEUM_CLAP_CONTACTS = [.704, 1.188, 1.608, 1.989, 2.345]
const CLAP_OPEN = [.24, .30, .27, .24, .21]

function clapGap(seconds) {
    let next = 0
    while (next < MUSEUM_CLAP_CONTACTS.length && MUSEUM_CLAP_CONTACTS[next] < seconds) next++
    const start = next ? MUSEUM_CLAP_CONTACTS[next - 1] : .28
    const end = next < MUSEUM_CLAP_CONTACTS.length ? MUSEUM_CLAP_CONTACTS[next] : 2.86
    const t = MathUtils.clamp((seconds - start) / (end - start), 0, 1)
    if (next === MUSEUM_CLAP_CONTACTS.length) return .26 * smootherstep(t, 0, 1)
    if (!next) return .30 * (1 - smoothstep(t, .48, 1) ** 1.5)
    // Open on the rebound, hang, then drive the palms together.
    return CLAP_OPEN[next] * Math.sin(Math.PI * t ** .84) ** 1.3
}

function clapPulse(seconds) {
    return MUSEUM_CLAP_CONTACTS.reduce((sum, hit) => sum
        + smoothstep(seconds, hit - .13, hit) * (1 - smoothstep(seconds, hit, hit + .22)), 0)
}

const CLAP_SWAY = museumCurve([[.2, 0], [.704, .9], [1.188, -1], [1.608, 1], [1.989, -.9], [2.345, .75], [2.86, 0]])

export function museumClapFrame(seconds) {
    const reach = between(seconds, .10, .60, 2.45, 3.06)
    const sway = CLAP_SWAY(seconds) * reach
    const pulse = clapPulse(seconds) * reach
    const chest = clapPulse(seconds - .045) * reach
    const skull = clapPulse(seconds - .095) * reach
    const prepare = between(seconds, .02, .22, .28, .55)
    return {
        reach,
        gap: clapGap(seconds),
        contact: Math.max(0, 1 - clapGap(seconds) / .07),
        // The hands work their way up to the chin as it warms up.
        rise: .115 + .215 * smoothstep(seconds, .8, 2.3) - .055 * pulse,
        hip: [.115 * sway, -.018 * reach - .125 * pulse - .10 * prepare, -.01 * reach - .05 * pulse],
        pelvis: [.13 * pulse + .08 * prepare, .16 * sway, -.13 * sway],
        spine: [-.20 * reach + .32 * chest + .24 * prepare, .22 * CLAP_SWAY(seconds - .07) * reach, .125 * CLAP_SWAY(seconds - .05) * reach],
        head: [-.16 * reach + .30 * skull + .10 * prepare, .08 * CLAP_SWAY(seconds - .16) * reach, -.17 * CLAP_SWAY(seconds - .12) * reach],
        clavicles: [{ up: .12 * reach + .07 * chest, forward: .10 * reach + .08 * pulse },
            { up: .12 * reach + .07 * pulse, forward: .10 * reach + .09 * pulse }],
        feet: [-1, 1].map(side => ({ forward: 0, lift: 0, heel: .46 * Math.max(0, side * sway) + .30 * clapPulse(seconds + .10) * reach })),
    }
}

const LANDING = museumCurve([[.615, 0], [.672, .30], [.728, 1], [.772, .84], [.845, .25], [.905, -.10], [.955, .02], [1, 0]])
// Stuck it: chest out, arms flung up and wide, and held for a beat.
const LANDING_PRIDE = museumCurve([[.765, 0], [.78, .02], [.838, 1.10], [.862, .97], [.885, .98], [.94, .52], [1, 0]])
const LANDING_ARMS = museumCurve([[.60, 0], [.70, .55], [.765, 1], [.83, .72], [.92, .10], [1, 0]])

export function museumFlipFrame(progress) {
    const load = between(progress, .04, .19, .26, .39)
    const landing = LANDING(progress)
    const chest = LANDING(progress - .022)
    const skull = LANDING(progress - .045)
    const swing = LANDING_ARMS(progress)
    const upright = smootherstep(progress, .612, .745)
    const pride = LANDING_PRIDE(progress)
    const arm = {
        weight: Math.max(MathUtils.clamp(swing * 1.15, 0, 1) * (1 - smootherstep(progress, .90, .99)), MathUtils.clamp(pride * 1.4, 0, 1)),
        upper: mix([.42 - .10 * chest, -.52 - .25 * (1 - swing), .34 + .42 * swing], [.80, .46, .10], pride),
        fore: mix([.22, -.30 + .30 * swing, .88], [.46, .88, .12], pride),
        hand: mix([.10, -.22 + .28 * LANDING_ARMS(progress - .02), .95], [.62, .78, .05], pride),
        thumb: mix([-.75, .65, .10], [-.6, .3, -.7], pride),
        curl: [.20, .26, .33, .40].map(fold => fold * (1 - .6 * pride)), spread: .16 + .2 * pride, thumbIn: .12,
    }
    return {
        load,
        capture: 1 - upright,
        hip: [0, -.085 * load - .255 * landing, -.03 * load - .105 * landing],
        pelvis: .38 * landing * upright,
        spine: .34 * chest * upright - .20 * pride,
        head: -.42 * skull * upright - .10 * pride,
        arms: [arm, { ...arm, upper: arm.upper.map((value, axis) => value + [.05, .07, -.06][axis]) }],
    }
}

// Faces carry as much of a gesture as the arms do.
export function museumEmoteFace(action) {
    if (!action) return { smile: 0, jaw: 0, squint: 0 }
    const { emote: { id }, seconds } = action
    if (id === 'wave') {
        const greet = between(seconds, .16, .46, 2.5, 3.2)
        return { smile: .66 * greet, jaw: .24 * between(seconds, .40, .54, .60, .86), squint: .30 * greet }
    }
    if (id === 'clap') {
        const joy = between(seconds, .25, .75, 2.5, 3.1)
        return { smile: (.56 + .07 * clapPulse(seconds)) * joy, jaw: .10 * joy, squint: .26 * joy }
    }
    if (id === 'point') {
        const call = between(seconds, .30, .48, 1.7, 2.2)
        return { smile: .36 * call, jaw: .24 * between(seconds, .42, .52, .58, .74) + .19 * between(seconds, 1.1, 1.19, 1.25, 1.4), squint: .16 * call }
    }
    if (id === 'backflip') {
        const effort = between(seconds, .25, .6, .8, 1.15)
        const proud = between(seconds, 1.40, 1.58, 1.82, 1.93)
        return { smile: .58 * proud, jaw: .08 * effort, squint: .40 * effort }
    }
    if (id === 'worm') return { smile: .30 * between(seconds, .5, 1, 4.6, 5.3), jaw: .10 * between(seconds, .8, 1.1, 4, 4.4), squint: .18 }
    if (id === 'griddy' || id === 'renegade') {
        const groove = smoothstep(seconds, .1, .8)
        return { smile: (.36 + .10 * Math.sin(seconds * 1.15)) * groove, jaw: .05 * groove, squint: .14 * groove }
    }
    return { smile: 0, jaw: 0, squint: 0 }
}

// How one visitor goes about it: big or contained, left-handed, bouncing on
// the knees, nodding along, tipping the head, a beat early or late. The moments that
// are heard or shared (a clap, a laugh, the beat of a dance) stay where they are.
export function museumEmoteManner(seed = null) {
    if (seed === null) return { size: 1, turn: 1, bounce: 1, nod: 0, tip: 0, late: 0, left: false }
    const random = museumRunRandom(Math.floor(seed * 0x100000000) ^ 0x428a2f98)
    const between = (low, high) => lerp(low, high, random())
    return { size: between(0.72, 1.2), turn: between(0.65, 1.4), bounce: between(0.6, 1.45), nod: between(0.02, 0.13), tip: between(-0.13, 0.13),
        late: between(-0.17, 0.17), left: random() < 0.4 }
}

const flip = ([x, y, z]) => [-x, y, z]
const turned = ([pitch, yaw, roll]) => [pitch, -yaw, -roll]
// The same gesture with the other hand.
export function museumMirrorFrame(frame) {
    return { ...frame, hip: flip(frame.hip), pelvis: turned(frame.pelvis), spine: turned(frame.spine), head: turned(frame.head),
        clavicles: [frame.clavicles[1], frame.clavicles[0]], arms: [frame.arms[1], frame.arms[0]], feet: [frame.feet[1], frame.feet[0]] }
}

// The dip and gathering before the first beat of a dance, 0..1.
export function museumDanceReady(seconds) {
    return between(seconds, 0, .20, .24, .56)
}
