import { MathUtils, Quaternion, Vector3 } from 'three'
import { createMuseumJointTurn } from './museumAvatarLocomotion'
import { museumTorsoBones } from './museumAvatarPose'

const { damp, lerp, smootherstep } = MathUtils

// What somebody standing before a picture does about it: takes one of it
// (museumAvatarPhoto), stooping steps up to look into it, steps back with the head on one
// side, or shows whoever is beside them something in it. When, and which, is
// worked out from the shared clock and who they are, so everybody in the room
// sees the same.
export const MUSEUM_VIEWING = Object.freeze({
    // How often each visitor may (ms), and how long they must have stood there first (s).
    every: 24000,
    patience: 3,
    // How many of those times it is each of these, and how long it takes (s).
    // (Alone, there is nobody to show: they tilt the head instead, for as long.)
    acts: { photo: [0.3, 7.4], lean: [0.2, 6.4], tilt: [0.16, 6], point: [0.2, 6] },
    // How far back (m) for a better view, and how often before a photo.
    back: 0.3,
    backs: 0.6,
    // Who is beside them (m).
    beside: 1.9,
})
const ACTS = Object.keys(MUSEUM_VIEWING.acts)

function chance(seed, turn) {
    let hash = Math.imul(seed ^ Math.imul(turn | 0, 0x27d4eb2d), 0x85ebca6b)
    hash ^= hash >>> 13
    hash = Math.imul(hash, 0xc2b2ae35)
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296
}

// What `seed` has in mind at `wall` (ms): `act` or null, `seconds` into it, a
// draw of its own (0..1) and which turn of theirs it is.
export function museumViewingMoment(seed, wall, out = {}) {
    const { every, acts } = MUSEUM_VIEWING
    const clock = wall + seed % every
    out.turn = Math.floor(clock / every)
    out.act = null
    out.seconds = 0
    let pick = chance(seed, out.turn)
    for (const name of ACTS) {
        const [share, length] = acts[name]
        if (pick >= share) {
            pick -= share
            continue
        }
        const start = (every / 1000 - length) * chance(seed ^ 0x5bd1e995, out.turn)
        const seconds = clock / 1000 - out.turn * every / 1000 - start
        if (seconds >= 0 && seconds < length) {
            out.act = name
            out.seconds = seconds
            out.draw = chance(seed ^ 0x2545f491, out.turn)
        }
        break
    }
    return out
}

// One visitor's: they only begin what they had stood there long enough for
// when it began, never from the middle, and go through with what they began.
export function createMuseumViewing() {
    const moment = {}
    const state = { act: null, seconds: 0, draw: 0 }
    let turn = null
    let act = null
    return {
        state,
        // `stood`: seconds before this picture (0 for not before one); `beside`: whether there is anybody to show.
        update(seed, wall, stood, beside) {
            museumViewingMoment(seed, wall, moment)
            if (moment.turn !== turn) {
                turn = moment.turn
                act = null
            }
            if (!moment.act || stood - moment.seconds <= MUSEUM_VIEWING.patience) {
                state.act = null
                return state
            }
            act ??= moment.act === 'point' && !beside ? 'tilt' : moment.act
            state.act = act
            state.seconds = moment.seconds
            state.draw = moment.draw
            return state
        },
    }
}

const during = (time, from, full, until, gone) => smootherstep(time, from, full) * (1 - smootherstep(time, until, gone))

// Shows `friend` the picture: a look at them, a look at it, and back to see
// what they make of it. Writes on what the visitor makes of who is about.
export function showMuseumFriend(company, friend, seconds) {
    const at = seconds < 1 || (seconds > 2.9 && seconds < 4.3)
    company.kind = 'friend'
    company.weight = at ? 1 : 0
    company.eager = true
    company.x = friend.x
    company.y = friend.y
    company.z = friend.z
    company.smile = Math.max(company.smile, 0.55)
    company.brow = Math.max(company.brow, 0.8 * during(seconds, 0.3, 0.7, 1.4, 2.2))
    // (Nobody speaks to the player.)
    company.talk = friend.kind === 'visitor' ? during(seconds, 0.7, 0.9, 3.6, 3.9) : 0
}

// The body's part in it. `state.back` (m) is how far the feet stand back of
// where the visitor is: never beyond what is clear round them.
export function createMuseumAvatarViewing(scene, pose, bones, standScale, seed = 0) {
    const turns = museumTorsoBones(bones).map(bone => createMuseumJointTurn(pose, bone))
    const spine = museumTorsoBones(bones).map(bone => [bone, new Quaternion()])
    const arms = ['Left', 'Right'].map(side => ({ arm: bones[side + 'Arm'], elbow: bones[side + 'ForeArm'], hand: bones[side + 'Hand'],
        fingers: bones[side + 'HandMiddle1'], sign: Math.sign(pose.position(bones[side + 'Arm']).x) || 1, saved: [new Quaternion(), new Quaternion(), new Quaternion()] }))
    const length = pose.position(arms[0].arm).distanceTo(pose.position(arms[0].elbow)) + pose.position(arms[0].elbow).distanceTo(pose.position(arms[0].hand))
    // `want` is the posture that goes with it; `pitch` and `roll` are the head's; `side` the hand that shows (0 left, 1 right).
    const state = { back: 0, stoop: 0, pitch: 0, roll: 0, want: null, showing: 0, side: 1 }
    const goal = new Vector3()
    const wrist = new Vector3()
    const pole = new Vector3()
    const aim = new Vector3()
    const held = new Quaternion()
    const way = seed * 5 % 1 < 0.5 ? 1 : -1
    let bent = false
    let raised = null

    return {
        state,
        clear() {
            if (raised) {
                raised.arm.quaternion.copy(raised.saved[0])
                raised.elbow.quaternion.copy(raised.saved[1])
                raised.hand.quaternion.copy(raised.saved[2])
                raised = null
            }
            if (!bent) return
            for (const [bone, rotation] of spine) bone.quaternion.copy(rotation)
            bent = false
        },
        // `friend`: whoever is beside them (world x, z), to keep the pointing arm out of their face.
        update(delta, act, seconds = 0, draw = 0, friend = null) {
            let back = 0
            let stoop = 0
            let roll = 0
            let pitch = 0
            let showing = 0
            state.want = null
            if (act === 'photo') {
                if (draw < MUSEUM_VIEWING.backs) back = MUSEUM_VIEWING.back * during(seconds, 0, 0.7, 6.4, 7.2)
                // A bend to get it level.
                roll = way * 0.07 * during(seconds, 1.6, 2.2, 3.9, 4.4)
            } else if (act === 'lean') {
                state.want = 'behind'
                // The seat goes back as the head goes in, over feet that stay where they are.
                stoop = during(seconds, 0.35, 1.7, 4.7, 6)
                back = 0.085 * stoop
                stoop *= 0.44 + 0.05 * Math.sin(seconds * 1.9)
                roll = way * 0.09 * Math.sin(seconds * 1.3) * during(seconds, 1.5, 2.2, 4.2, 4.8)
            } else if (act === 'tilt') {
                state.want = draw < 0.5 ? 'chin' : 'behind'
                back = MUSEUM_VIEWING.back * 0.9 * during(seconds, 0, 0.8, 5.2, 6)
                // First on one side; then would it be better on the other?
                roll = way * (0.25 * during(seconds, 1, 1.7, 2.9, 3.6) - 0.2 * during(seconds, 3.1, 3.8, 4.7, 5.3))
                stoop = -0.05 * during(seconds, 1, 1.8, 4.6, 5.4)
                pitch = -0.05 * during(seconds, 1, 1.8, 4.6, 5.4)
            } else if (act === 'point') {
                showing = during(seconds, 0.75, 1.45, 4.1, 4.9)
                stoop = 0.07 * showing
            }
            // (Walking off in the middle of it, all of it goes at once.)
            const ease = act ? 11 : 7
            state.back = damp(state.back, back, ease, delta)
            state.stoop = damp(state.stoop, stoop, ease, delta)
            state.roll = damp(state.roll, roll, ease, delta)
            state.pitch = damp(state.pitch, pitch - 0.8 * Math.max(0, state.stoop), 14, delta)
            state.showing = damp(state.showing, showing, act ? 16 : 9, delta)
            if (friend && state.showing < 0.02) {
                goal.set(friend.x, 0, friend.z)
                state.side = (scene.worldToLocal(goal).x > 0 ? 1 : -1) === arms[0].sign ? 1 : 0
            }
            if (Math.abs(state.stoop) < 0.0005) return
            for (const [bone, rotation] of spine) rotation.copy(bone.quaternion)
            bent = true
            for (const turn of turns) turn(state.stoop / turns.length, 0, 0)
        },
        // The arm that shows, once the rest of the pose has settled. `art`: where (world).
        point(art, seconds) {
            if (state.showing < 0.004) return
            const limb = arms[state.side]
            raised = limb
            limb.saved[0].copy(limb.arm.quaternion)
            limb.saved[1].copy(limb.elbow.quaternion)
            limb.saved[2].copy(limb.hand.quaternion)
            pose.refresh()
            pose.position(limb.arm, aim)
            if (art) scene.worldToLocal(goal.set(art.x, art.y, art.z)).sub(aim)
            else goal.set(0, 0, 1)
            // Not quite straight, never across the body, and the finger moves over what it means.
            goal.x = limb.sign * Math.max(limb.sign * goal.x, -0.12 * goal.z)
            goal.normalize()
            goal.x += 0.05 * Math.sin(seconds * 3.1)
            goal.y += 0.045 * Math.sin(seconds * 4.3 + 0.5)
            held.copy(limb.hand.quaternion)
            pole.copy(goal)
            goal.multiplyScalar(length * (0.9 + 0.05 * Math.sin(seconds * 4.3))).add(aim)
            pose.position(limb.hand, wrist)
            goal.lerp(wrist, 1 - state.showing)
            goal.z += 0.1 * Math.sin(Math.PI * state.showing) / standScale
            goal.x += limb.sign * 0.04 * Math.sin(Math.PI * state.showing) / standScale
            // (The way it points outlives the arm being solved.)
            wrist.copy(pole)
            pole.set(limb.sign * 0.55, -0.85, lerp(-0.4, 0, state.showing))
            pose.bendLimb(limb.arm, limb.elbow, limb.hand, goal, pole)
            held.copy(limb.hand.quaternion)
            pose.aimBone(limb.hand, limb.fingers, wrist)
            limb.hand.quaternion.slerp(held, 1 - state.showing)
        },
    }
}
