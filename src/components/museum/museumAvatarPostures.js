import { MathUtils, Quaternion, Vector3 } from 'three'
import { museumRunRandom } from './museumAvatarRun'

const { clamp, damp, lerp, smootherstep } = MathUtils

// What people do with their arms while they look at pictures. A visitor who
// has stood still for a few seconds may clasp their hands behind the back or
// in front, rest a hand on the chin with the other arm across, or run a hand
// through the hair, hold it a while and let it go. Each has favourites and
// keeps their own time, so a room of visitors is never one crowd of
// hanging arms. Everything stays within the standing body's own circle.
//
// Wrists and fingertips are metres (x toward the arm's own side), from the
// named joint; `path` is how far the hand swings out on the way (x, y, z),
// `elbow` where the elbow points.
export const MUSEUM_POSTURES = Object.freeze({
    behind: { hold: [6, 15], move: 0.95, head: [0, 0], chest: -0.035, arms: [
        { from: 'Hips', wrist: [0.035, 0.05, -0.205], fingers: [-0.8, -0.55, 0.05], elbow: [0.75, -0.1, -0.75], path: [0.11, 0.02, -0.03] },
        { from: 'Hips', wrist: [0.045, 0.085, -0.175], fingers: [-0.75, -0.6, 0], elbow: [0.75, -0.1, -0.75], path: [0.11, 0.02, -0.03] }] },
    front: { hold: [5, 12], move: 0.8, head: [0.03, 0], chest: 0, arms: [
        { from: 'Hips', wrist: [0.07, 0.0, 0.185], fingers: [-0.62, -0.75, 0.05], elbow: [0.9, -0.2, -0.5], path: [0.06, 0.02, 0.05] },
        { from: 'Hips', wrist: [0.06, -0.015, 0.215], fingers: [-0.68, -0.72, -0.05], elbow: [0.9, -0.2, -0.5], path: [0.06, 0.02, 0.07] }] },
    chin: { hold: [5, 11], move: 0.95, head: [0.02, 0.07], chest: 0.02, arms: [
        { from: 'Head', wrist: [0.055, -0.152, 0.15], fingers: [-0.42, 0.88, -0.12], elbow: [0.25, -1, 0.25], path: [0.05, 0, 0.12] },
        { from: 'Hips', wrist: [-0.1, 0.245, 0.215], fingers: [-0.95, 0.12, 0.1], elbow: [0.7, -0.75, -0.1], path: [0.03, 0, 0.1] }] },
    hair: { hold: [0.5, 1.1], move: 0.7, head: [0.05, -0.09], chest: 0, arms: [
        { from: 'Head', wrist: [0.135, 0.035, -0.015], fingers: [-0.45, 0.5, -0.75], elbow: [0.75, 0.1, 0.55], path: [0.06, 0, 0.16] },
        null] },
    // A look at the watch.
    watch: { hold: [1.1, 2], move: 0.65, head: [0.34, 0.03], chest: 0.04, arms: [
        { from: 'Hips', wrist: [0.02, 0.3, 0.25], fingers: [-0.95, -0.12, 0.2], elbow: [0.7, -0.7, -0.2], path: [0.05, 0, 0.08] },
        null] },
    // Fingers to the collar, setting it straight.
    collar: { hold: [0.7, 1.5], move: 0.7, head: [-0.08, -0.05], chest: -0.03, arms: [
        { from: 'Head', wrist: [0.075, -0.2, 0.15], fingers: [-0.6, 0.7, -0.35], elbow: [0.4, -1, 0.1], path: [0.05, 0, 0.1] },
        null] },
    // Hands in the trouser pockets.
    pocket: { hold: [7, 18], move: 0.75, head: [0.02, 0.02], chest: 0.03, arms: [
        { from: 'Hips', wrist: [0.172, 0.0, 0.05], fingers: [-0.12, -1, 0.2], elbow: [0.75, 0, -0.75], path: [0.05, 0.05, 0.03] },
        { from: 'Hips', wrist: [0.172, 0.005, 0.045], fingers: [-0.12, -1, 0.2], elbow: [0.75, 0, -0.75], path: [0.05, 0.05, 0.03] }] },
    // Saying something: a hand up in front, open, beating time to the words; the other lifts a little with it.
    talk: { hold: [60, 60], move: 0.45, head: [0, 0], chest: 0.02, arms: [
        { from: 'Hips', wrist: [0.12, 0.27, 0.27], fingers: [-0.2, 0.42, 0.9], elbow: [0.5, -1, -0.35], path: [0.05, 0, 0.05], beat: 1 },
        { from: 'Hips', wrist: [0.13, 0.1, 0.17], fingers: [-0.4, -0.1, 0.9], elbow: [0.6, -0.8, -0.5], path: [0.03, 0, 0.03], beat: 0.45 }] },
})
// `talk` is taken up when there is something to say, not from a whim.
const NAMES = Object.keys(MUSEUM_POSTURES).filter(name => name !== 'talk')
const SIDES = ['Left', 'Right']
// Done now and then rather than stood in.
const QUICK = new Set(['hair', 'watch', 'collar'])

// Which postures a visitor likes, how long they go between them, and which
// arm leads, from their seed (0..1).
export function museumPostureHabits(seed = 0) {
    const random = museumRunRandom(Math.floor(seed * 0x100000000) ^ 0x1f83d9ab)
    const likes = NAMES.map(name => (QUICK.has(name) ? 0.2 + random() * 0.4 : 0.3 + random()))
    return { random, likes, lead: random() < 0.35 ? 0 : 1, patience: lerp(0.75, 1.5, random()), hands: lerp(0.7, 1, random()) }
}

export function createMuseumAvatarPostures(pose, bones, standScale, seed = 0, { pockets = false } = {}) {
    const habits = museumPostureHabits(seed)
    habits.likes[NAMES.indexOf('pocket')] *= pockets ? 2.2 : 0
    const { random } = habits
    const arms = SIDES.map(side => ({ arm: bones[side + 'Arm'], elbow: bones[side + 'ForeArm'], hand: bones[side + 'Hand'],
        fingers: bones[side + 'HandMiddle1'], sign: bones[side + 'Arm'] ? Math.sign(pose.position(bones[side + 'Arm']).x) || 1 : 1 }))
    const available = arms.every(({ arm, elbow, hand, fingers }) => arm && elbow && hand && fingers) && Boolean(bones.Head && bones.Hips)
    const saved = arms.flatMap(({ arm, elbow, hand }) => [arm, elbow, hand]).map(bone => [bone, new Quaternion()])
    const wrist = new Vector3()
    const goal = new Vector3()
    const pole = new Vector3()
    const aim = new Vector3()
    const shoulder = new Vector3()
    const held = new Quaternion()
    // `pitch` and `roll` for the head, `chest` for the spine: the rig adds them to its own.
    // `leads` is the arm it leads with (0 left, 1 right).
    const state = { name: null, leads: 0, weight: 0, pitch: 0, roll: 0, chest: 0 }
    let current = null
    let progress = 0
    let leaving = false
    let clock = 0
    let next = 1 + 3 * random() * habits.patience
    let until = 0
    let applied = false
    let strength = 0
    let letting = 0
    let lead = habits.lead
    let words = 0
    let gestures = null
    // Where each posture takes the arms, for those too far off to be solved every time.
    const found = new Map()

    function choose() {
        let total = 0
        for (const [index, like] of habits.likes.entries()) if (NAMES[index] !== state.name) total += like
        let pick = random() * total
        for (const [index, like] of habits.likes.entries()) {
            if (NAMES[index] === state.name) continue
            pick -= like
            if (pick <= 0) return NAMES[index]
        }
        return NAMES[0]
    }

    return {
        state,
        clear() {
            if (!applied) return
            for (const [bone, rotation] of saved) bone.quaternion.copy(rotation)
            applied = false
        },
        // `amount`: how free the visitor is to stand about (0 while walking,
        // emoting, seated or hemmed in).
        // `talk` (0..1): in the middle of saying something. `distant`: too far off to
        // work the arms out afresh each time; they go to where they were found to go
        // the first time, which is a few turns of a bone. `want`: the one that goes with
        // what they are doing, by name, for as long as they are.
        update(delta, amount, talk = 0, distant = false, want = null) {
            if (!available) return
            words += delta
            if (amount < 0.5) {
                // On the move again: drop the arms at once and start waiting afresh.
                clock = 0
                next = Math.max(next, 1 + 2.4 * random() * habits.patience)
                if (current && !leaving) leaving = true
            } else clock += delta
            // (A hand on its way up is not snatched back: it stops, and then falls.)
            letting = amount < strength - 0.01 ? letting + delta : 0
            strength = damp(strength, amount, amount < strength ? 1 + 10 * smootherstep(letting, 0, 0.2) : 5, delta)
            if (want && current && state.name !== want) leaving = true
            if (!current && amount >= 0.5 && (want || clock > next)) {
                state.name = want ?? choose()
                current = MUSEUM_POSTURES[state.name]
                leaving = false
                progress = 0
                lead = random() < 0.2 ? 1 - habits.lead : habits.lead
                until = clock + current.move + lerp(...current.hold, random())
            }
            // Some things are said with the hands, some without.
            if (talk < 0.3) gestures = null
            else gestures ??= random() < habits.hands
            const speaks = talk >= 0.3 && gestures
            if (speaks && amount >= 0.5) {
                if (!current) {
                    state.name = 'talk'
                    current = MUSEUM_POSTURES.talk
                    progress = 0
                    leaving = false
                    until = Infinity
                } else if (state.name !== 'talk') leaving = true
            } else if (state.name === 'talk' && current && !speaks) leaving = true
            if (!current) {
                state.weight = state.pitch = state.roll = state.chest = 0
                return
            }
            if (!leaving && clock > until) leaving = true
            // (With something to say, whatever the hands were at is dropped sooner.)
            progress = clamp(progress + (leaving ? speaks ? -2.2 : -1.15 : 1) * delta / current.move, 0, 1)
            if (leaving && (progress <= 0 || strength < 0.01)) {
                current = null
                clock = 0
                next = (1 + 3.4 * random()) * habits.patience
                state.weight = state.pitch = state.roll = state.chest = 0
                return
            }
            const weight = smootherstep(progress, 0, 1) * strength
            state.weight = weight
            state.leads = lead
            state.pitch = current.head[0] * weight
            state.roll = current.head[1] * weight * arms[lead].sign
            state.chest = current.chest * weight
            if (weight < 0.002) return

            const key = distant ? `${state.name}${lead}` : null
            const known = key && found.get(key)
            if (known) {
                for (const [bone, rotation] of saved) rotation.copy(bone.quaternion)
                applied = true
                // Something said still beats time.
                const beat = state.name === 'talk' ? 0.78 + 0.16 * Math.sin(words * 6.1) + 0.14 * Math.sin(words * 1.7) : 1
                saved.forEach(([bone], index) => { if (known[index]) bone.quaternion.slerp(known[index], weight * beat) })
                return
            }
            for (const [bone, rotation] of saved) rotation.copy(bone.quaternion)
            applied = true
            for (let index = 0; index < 2; index += 1) {
                const reach = current.arms[index]
                if (!reach) continue
                const limb = arms[index === 0 ? lead : 1 - lead]
                // A beat apart, so the two hands do not move as one.
                const w = key ? 1 : index ? smootherstep(weight, 0.12, 1) : smootherstep(weight, 0, 0.92)
                if (w < 0.0005) continue
                // Out and round on this hand's own way there, from nothing.
                const arc = Math.sin(Math.PI * w)
                pose.position(limb.hand, wrist)
                pose.position(bones[reach.from], goal)
                goal.x += limb.sign * reach.wrist[0] / standScale
                goal.y += reach.wrist[1] / standScale
                goal.z += reach.wrist[2] / standScale
                if (reach.beat) {
                    // Never quite the same beat twice.
                    const beat = Math.sin(words * 6.1 + index) * (0.6 + 0.4 * Math.sin(words * 1.7))
                    goal.y += reach.beat * 0.055 * beat / standScale
                    goal.x += limb.sign * reach.beat * 0.05 * Math.sin(words * 3.3 + 1.3 * index) / standScale
                    goal.z += reach.beat * 0.03 * Math.sin(words * 2.3) / standScale
                }
                goal.lerp(wrist, 1 - w)
                goal.x += limb.sign * reach.path[0] * arc / standScale
                goal.y += reach.path[1] * arc / standScale
                goal.z += reach.path[2] * arc / standScale
                pose.position(limb.arm, shoulder)
                pose.position(limb.elbow, pole).sub(shoulder).normalize()
                aim.set(limb.sign * reach.elbow[0], reach.elbow[1], reach.elbow[2]).normalize()
                pole.lerp(aim, w)
                pose.bendLimb(limb.arm, limb.elbow, limb.hand, goal, pole)
                held.copy(limb.hand.quaternion)
                pose.aimBone(limb.hand, limb.fingers, aim.set(limb.sign * reach.fingers[0],
                    reach.fingers[1] + (reach.beat ? 0.35 * reach.beat * Math.sin(words * 6.1 + index - 0.7) : 0), reach.fingers[2]))
                limb.hand.quaternion.slerp(held, 1 - w)
            }
            if (!key) return
            found.set(key, saved.map(([bone], slot) => (current.arms[Math.floor(slot / 3) === lead ? 0 : 1] ? bone.quaternion.clone() : null)))
            saved.forEach(([bone, rotation]) => bone.quaternion.slerpQuaternions(rotation, held.copy(bone.quaternion), weight))
        },
    }
}
