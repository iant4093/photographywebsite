import { AnimationClip, MathUtils, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three'
import { museumRunRandom } from './museumAvatarRun'
import { MUSEUM_POSTURES } from './museumAvatarPostures'

const { lerp } = MathUtils
const TAU = Math.PI * 2
const SIDES = ['Left', 'Right']

// The models' walk is a careful, narrow capture: the torso rides along like a
// board and the open hands barely leave the hips. It is baked once per model
// into a looser one over the very same footsteps: the pelvis rolls and turns
// with the stride, the ribcage turns back against it a moment later, the
// weight sinks into each step, the arms swing through with the elbow and
// wrist trailing, and the head stays level over it all.
export const MUSEUM_AVATAR_WALK = Object.freeze({
    samples: 32,
    // Pelvis: over the standing foot (m), sinking into the step (m), turned
    // with the leading leg and dropped on the swinging side (radians).
    sway: 0.02,
    bob: 0.013,
    pelvisTwist: 0.1,
    pelvisRoll: 0.06,
    // Chest: turned back past the pelvis, each spine bone a little later.
    chestTwist: 0.24,
    spineLag: [0.02, 0.05, 0.09],
    sideBend: 0.85,
    // Arms: extra swing each way, carried a little further back (radians), a
    // moment behind the opposite leg; the elbow folds as the arm comes
    // through and opens behind; the wrist drags.
    armSwing: 0.2,
    armForward: -0.05,
    armLag: 0.05,
    elbow: 0.07,
    elbowSwing: 0.13,
    elbowLag: 0.11,
    wristSwing: 0.2,
    wristLag: 0.2,
    // How the shoulders ride with the arms.
    clavicle: 0.05,
    // The fingers close a little as the hand comes through and fall open
    // behind, each finger a moment after the last (a share of the relaxed fold, always and by turns).
    fingers: [0.22, 0.42],
    fingerLag: [0.05, 0.025],
    // The palms roll in as the arm swings ahead (radians).
    wristRoll: 0.22,
})

// How a hand hangs when nobody is minding it: each finger folds a little more
// than the last, the middle joint most (radians from the open bind pose).
export const MUSEUM_RELAXED_HAND = Object.freeze({
    joints: [0.24, 0.42, 0.26],
    fingers: [0.62, 0.86, 1.06, 1.24],
    thumb: [0.2, 0.18, 0.16],
})

// Ten people, ten walks: what each of the models is like. `hips`, `chest`,
// `bob`, `sway` and `arms` (left, right) multiply the walk above; `posture`,
// `head` (radians, + forward and down), `swagger` (the shoulders rolling over
// the standing foot) and `elbow` add to it. `pocket` keeps a hand there and
// `behind` both of them clasped at the back. `stride`, `width` (m) and
// `toeOut` (radians) are how the feet are set down (museumAvatarSteps).
export const MUSEUM_WALKERS = Object.freeze({
    // Late for a meeting: brisk, upright, quick short steps.
    aisha: { hips: 1.25, chest: 1.1, bob: 0.7, sway: 1.1, arms: [1.15, 1.3], elbow: 0.34, posture: -0.03, head: -0.03, swagger: 0, stride: 0.88, width: -0.014, toeOut: -0.02 },
    // In no hurry at all: a hand in his pocket, rolling along.
    andre: { hips: 0.8, chest: 1.3, bob: 1.9, sway: 1.7, arms: [0.5, 1.35], elbow: -0.04, posture: -0.075, head: -0.05, swagger: 0.1, pocket: 'Left', stride: 1.07, width: 0.02, toeOut: 0.1 },
    // Straight as a rule, arms like a pendulum.
    arjun: { hips: 0.55, chest: 0.7, bob: 0.6, sway: 0.6, arms: [1.25, 1.25], elbow: -0.07, posture: -0.05, head: -0.02, swagger: 0, stride: 1.06, width: 0, toeOut: 0,
        // But he can run: long, loose and well forward, the shoulders going with it.
        run: { lean: 1.38, twist: 1.42, armSwing: 1.03, bounce: 1.35, elbow: 0.1, heelKick: 1.12 } },
    // Springy, arms swinging.
    emma: { hips: 1.2, chest: 1.35, bob: 2.3, sway: 1, arms: [1.75, 1.6], elbow: 0.1, posture: 0, head: -0.05, swagger: 0.02, stride: 1.02, width: -0.006, toeOut: 0 },
    // Slouching, toes out, looking at the floor.
    ethan: { hips: 0.65, chest: 0.6, bob: 1.3, sway: 1.4, arms: [0.55, 0.5], elbow: 0.02, posture: 0.17, head: 0.1, swagger: 0.045, pocket: 'Right', stride: 0.9, width: 0.024, toeOut: 0.18 },
    // The connoisseur: hands behind his back, a measured pace.
    kenji: { hips: 0.55, chest: 0.4, bob: 0.7, sway: 1, arms: [0.3, 0.3], elbow: 0, posture: 0.06, head: 0.04, swagger: 0.02, behind: true, stride: 0.86, width: 0.008, toeOut: 0.12,
        // Late for once, and all of him in it: elbows high, fists up, bounding.
        run: { lean: 1.3, twist: 1.36, armSwing: 1.03, bounce: 1.55, elbow: -0.16, kneeLift: 1.15 } },
    // Long legs, leaning into it.
    luca: { hips: 0.9, chest: 1, bob: 1.2, sway: 0.8, arms: [1.35, 1.1], elbow: 0.06, posture: 0.11, head: 0.02, swagger: 0.03, stride: 1.14, width: 0.004, toeOut: 0.04 },
    // Small neat steps, one foot before the other, hands held close.
    mei: { hips: 1.5, chest: 0.9, bob: 0.8, sway: 1.2, arms: [0.6, 0.7], elbow: 0.42, posture: -0.02, head: -0.01, swagger: 0, stride: 0.84, width: -0.026, toeOut: -0.05 },
    // As if there were a catwalk under the carpet.
    olivia: { hips: 2, chest: 1.2, bob: 0.9, sway: 2, arms: [1, 1.15], elbow: 0, posture: -0.08, head: -0.06, swagger: 0.03, stride: 1.05, width: -0.03, toeOut: 0 },
    // Ambling, arms loose, looking about.
    priya: { hips: 1.35, chest: 0.8, bob: 1.5, sway: 1.6, arms: [0.95, 0.75], elbow: 0.05, posture: 0.04, head: -0.02, swagger: 0.06, stride: 0.94, width: 0.016, toeOut: 0.08 },
})
const PLAIN_WALKER = Object.freeze({ hips: 1, chest: 1, bob: 1, sway: 1, arms: [1, 1], elbow: 0, posture: 0, head: 0, swagger: 0 })
// A wrist over a trouser pocket, from the hip joint on that side (m).
const POCKET = { wrist: [0.088, 0.045, 0.045], fingers: [-0.12, -1, 0.2], elbow: [0.75, 0, -0.75] }

// How one model walks, from its seed.
export function museumWalkPersonality(seed = 0) {
    const random = museumRunRandom(seed ^ 0x3c6ef372)
    const between = (low, high) => lerp(low, high, random())
    return {
        hips: between(0.7, 1.35),
        chest: between(0.75, 1.25),
        bob: between(0.7, 1.4),
        arms: [between(0.7, 1.25), between(0.7, 1.25)],
        elbow: between(-0.06, 0.12),
        posture: between(-0.03, 0.035),
        hands: between(0.8, 1.2),
    }
}

// Rest-pose turns that fold each finger and thumb of both hands, as
// [bone, offset] to multiply onto whatever holds the hand open.
export function museumRelaxedFingers(pose, bones, amount = 1) {
    const { joints, fingers, thumb } = MUSEUM_RELAXED_HAND
    return SIDES.flatMap(side => {
        const digits = ['Index', 'Middle', 'Ring', 'Pinky'].map(finger => [1, 2, 3].map(joint => bones[`${side}Hand${finger}${joint}`]))
        const thumbs = [1, 2, 3].map(joint => bones[`${side}HandThumb${joint}`])
        const hand = bones[side + 'Hand']
        if (!hand || [...digits.flat(), ...thumbs].some(bone => !bone)) return []
        const sign = Math.sign(pose.position(bones[side + 'Arm']).x) || 1
        const across = pose.position(digits[0][0]).sub(pose.position(digits[3][0])).normalize()
        const along = pose.position(digits[1][0]).sub(pose.position(hand)).normalize()
        const about = (bone, axis, angle) => [bone, new Quaternion()
            .setFromAxisAngle(axis.clone().applyQuaternion(pose.orientation(bone).invert()), angle)]
        return [
            ...digits.flatMap((digit, finger) => digit.map((bone, joint) => about(bone, across, -sign * joints[joint] * fingers[finger] * amount))),
            ...thumbs.map((bone, joint) => about(bone, along, sign * thumb[joint] * amount)),
        ]
    })
}

const relaxed = new WeakMap()

// The same clip with its hands at rest. Call while the rig is in its bind pose.
export function museumRelaxedClip(clip, { scene, pose, bones, seed = 0 }) {
    if (relaxed.has(clip)) return relaxed.get(clip)
    const folds = new Map(museumRelaxedFingers(pose, bones, museumWalkPersonality(seed).hands).map(([bone, offset]) => [`${bone.name}.quaternion`, { bone, offset }]))
    const value = new Quaternion()
    const tracks = clip.tracks.map(track => {
        const fold = folds.get(track.name)
        if (!fold) return track
        folds.delete(track.name)
        const copy = track.clone()
        for (let index = 0; index < copy.values.length; index += 4) value.fromArray(copy.values, index).multiply(fold.offset).toArray(copy.values, index)
        return copy
    })
    for (const [name, { bone, offset }] of folds) {
        if (scene.getObjectByName(bone.name)) tracks.push(new QuaternionKeyframeTrack(name, [0], value.copy(bone.quaternion).multiply(offset).toArray()))
    }
    const result = new AnimationClip(clip.name, clip.duration, tracks, clip.blendMode)
    relaxed.set(clip, result)
    return result
}

const straightened = new WeakMap()

// The captures stand with both knees bent. The same idle with the hips brought
// up until the leg that has least to spare is all but straight, the feet where
// they were: baked once per clip, so that it holds at any distance.
export function museumTallIdle({ mixer, idle, bones, pose, tall = 0.985, most = 0.09, standScale = 1 }) {
    const source = idle.getClip()
    if (straightened.has(source)) return straightened.get(source)
    const hips = bones.Hips
    const legs = SIDES.map(side => ({ thigh: bones[side + 'UpLeg'], knee: bones[side + 'Leg'], foot: bones[side + 'Foot'],
        ankle: new Vector3(), sole: new Quaternion(), plane: new Vector3(), hip: new Vector3() }))
    const hipsName = source.tracks.find(track => /Hips\.position$/.test(track.name))?.name
    if (!hipsName || legs.some(leg => !leg.thigh || !leg.knee || !leg.foot)) return source
    const time = idle.time
    const count = Math.max(12, Math.min(60, Math.ceil(source.duration * 8)))
    const point = new Vector3()
    const pose1 = index => {
        idle.time = index / count * source.duration * 0.9999
        mixer.update(0)
        for (const leg of legs) {
            pose.position(leg.foot, leg.ankle)
            pose.orientation(leg.foot, leg.sole)
            pose.position(leg.thigh, leg.hip)
            pose.position(leg.knee, leg.plane).sub(leg.hip)
            leg.plane.z += 0.12
        }
    }
    let room = most / standScale
    for (let index = 0; index <= count; index += 1) {
        pose1(index)
        for (const leg of legs) {
            const length = tall * (pose.position(leg.knee, point).distanceTo(leg.hip) + point.distanceTo(leg.ankle))
            const across = Math.hypot(leg.ankle.x - leg.hip.x, leg.ankle.z - leg.hip.z)
            room = Math.min(room, leg.ankle.y + Math.sqrt(Math.max(0, length * length - across * across)) - leg.hip.y)
        }
    }
    let result = source
    if (room > 0.002) {
        const start = pose.position(hips)
        hips.position.y += 1
        const unit = pose.position(hips).distanceTo(start) || 1
        hips.position.y -= 1
        const lift = new Vector3(0, room / unit, 0).applyQuaternion(pose.orientation(hips.parent).invert())
        const bent = legs.flatMap(leg => [leg.thigh, leg.knee, leg.foot]).map(bone => ({ bone, name: `${bone.name}.quaternion`, values: [] }))
        const times = []
        const hipsValues = []
        for (let index = 0; index <= count; index += 1) {
            pose1(index)
            hips.position.add(lift)
            for (const leg of legs) {
                pose.bendLimb(leg.thigh, leg.knee, leg.foot, leg.ankle, leg.plane)
                pose.setOrientation(leg.foot, leg.sole)
            }
            times.push(index / count * source.duration)
            hipsValues.push(...hips.position.toArray())
            for (const { bone, values } of bent) values.push(...bone.quaternion.toArray())
        }
        const names = new Set([hipsName, ...bent.map(entry => entry.name)])
        result = new AnimationClip(source.name, source.duration, [...source.tracks.filter(track => !names.has(track.name)),
            new VectorKeyframeTrack(hipsName, times, hipsValues), ...bent.map(entry => new QuaternionKeyframeTrack(entry.name, times, entry.values))], source.blendMode)
    }
    idle.time = time
    straightened.set(source, result)
    return result
}

const loosened = new WeakMap()

// Bakes the looser walk over `walk` (an action in `mixer`, beside `idle`),
// whose left and right feet land at `contacts` (seconds). Same length, same
// footfalls. Leaves the mixer as it found it.
export function museumLooseWalk({ scene, mixer, idle, walk, bones, pose, standScale, contacts, seed = 0, character = PLAIN_WALKER }) {
    const source = walk.getClip()
    if (loosened.has(source)) return loosened.get(source)
    const config = MUSEUM_AVATAR_WALK
    const traits = museumWalkPersonality(seed)
    const { duration } = source
    const phases = contacts.map(time => time / duration)
    const weights = [idle.getEffectiveWeight(), walk.getEffectiveWeight(), walk.time]
    idle.setEffectiveWeight(0)
    walk.setEffectiveWeight(1)
    const hips = bones.Hips
    const spine = [bones.Spine, bones.Spine1, bones.Spine2]
    const legs = SIDES.map(side => ({ thigh: bones[side + 'UpLeg'], knee: bones[side + 'Leg'], foot: bones[side + 'Foot'],
        ankle: new Vector3(), sole: new Quaternion(), plane: new Vector3() }))
    const tracked = source.tracks.filter(track => track.name.endsWith('.quaternion'))
        .map(track => ({ name: track.name, bone: scene.getObjectByName(track.name.slice(0, -'.quaternion'.length)), values: [] }))
        .filter(entry => entry.bone)
    const hipsName = source.tracks.find(track => /Hips\.position$/.test(track.name))?.name
    const hipsValues = []
    const times = []
    const axisX = new Vector3(1, 0, 0)
    const axisY = new Vector3(0, 1, 0)
    const axisZ = new Vector3(0, 0, 1)
    const held = new Quaternion()
    const turn = new Quaternion()
    const head = new Quaternion()
    const offset = new Vector3()
    const point = new Vector3()
    const reach = new Vector3()
    const pole = new Vector3()
    const start = pose.position(hips)
    hips.position.y += 1
    const unit = pose.position(hips).distanceTo(start) || 1
    hips.position.y -= 1
    const toParent = pose.orientation(hips.parent).invert()
    // Turns a bone about one of the rig's own axes, whatever pose it is in.
    const folds = museumRelaxedFingers(pose, bones)
    const rotate = (bone, axis, angle) => {
        if (bone && angle) pose.setOrientation(bone, pose.orientation(bone, held).premultiply(turn.setFromAxisAngle(axis, angle)))
    }
    for (let index = 0; index <= config.samples; index += 1) {
        const phase = index / config.samples
        times.push(phase * duration)
        // The last sample is the first again, so the loop closes exactly.
        walk.time = (index % config.samples) / config.samples * duration
        mixer.update(0)
        for (const leg of legs) {
            pose.position(leg.foot, leg.ankle)
            pose.orientation(leg.foot, leg.sole)
            pose.position(leg.knee, leg.plane).sub(pose.position(leg.thigh, point))
            leg.plane.z += 0.12
        }
        pose.orientation(bones.Head, head)
        const from = TAU * (phase - phases[0])
        // The body is over the left foot about a quarter of a cycle after it lands.
        const over = Math.cos(from - TAU * 0.27)
        const sink = Math.cos(2 * (from - TAU * 0.06))
        offset.set(Math.sign(legs[0].ankle.x || 1) * config.sway * traits.hips * character.sway * over, -config.bob * traits.bob * character.bob * (sink + 0.8), 0)
            .divideScalar(standScale * unit).applyQuaternion(toParent)
        hips.position.add(offset)
        const pelvisYaw = -config.pelvisTwist * traits.hips * character.hips * Math.cos(from)
        const pelvisRoll = config.pelvisRoll * traits.hips * character.hips * over
        rotate(hips, axisY, pelvisYaw)
        rotate(hips, axisZ, pelvisRoll)
        spine.forEach((bone, order) => {
            rotate(bone, axisY, -pelvisYaw / 3 + config.chestTwist * traits.chest * character.chest * Math.cos(from - TAU * config.spineLag[order]) / 3)
            rotate(bone, axisZ, (-config.sideBend * config.pelvisRoll * traits.hips * character.hips - character.swagger) * Math.cos(from - TAU * (0.27 + config.spineLag[order])) / 3)
            rotate(bone, axisX, (traits.posture + character.posture) / 3)
        })
        for (const leg of legs) {
            pose.bendLimb(leg.thigh, leg.knee, leg.foot, leg.ankle, leg.plane)
            pose.setOrientation(leg.foot, leg.sole)
        }
        SIDES.forEach((side, which) => {
            const local = TAU * (phase - phases[which] - config.armLag)
            const swing = -Math.cos(local)
            const own = traits.arms[which] * character.arms[which]
            const sign = Math.sign(pose.position(bones[side + 'Arm'], point).x) || 1
            rotate(bones[side + 'Shoulder'], axisY, -sign * config.clavicle * swing)
            rotate(bones[side + 'Arm'], axisX, -(config.armForward + config.armSwing * own * swing))
            // Loose arms brush past the hips rather than hanging out from them.
            const fold = config.elbow + traits.elbow + character.elbow + config.elbowSwing * own * -Math.cos(local - TAU * config.elbowLag)
            rotate(bones[side + 'ForeArm'], axisX, -Math.max(0, fold))
            rotate(bones[side + 'Hand'], axisX, config.wristSwing * Math.cos(local - TAU * config.wristLag))
            rotate(bones[side + 'ForeArm'], axisY, -sign * config.wristRoll * Math.max(0, swing))
        })
        // A hand in a pocket, or both clasped behind: put there, whatever the rest is doing.
        SIDES.forEach((side, which) => {
            const held = character.behind ? MUSEUM_POSTURES.behind.arms[which] : character.pocket === side ? POCKET : null
            if (!held) return
            const hand = bones[side + 'Hand']
            const sign = Math.sign(pose.position(bones[side + 'Arm'], point).x) || 1
            pose.position(held === POCKET ? bones[side + 'UpLeg'] : hips, reach)
            reach.x += sign * held.wrist[0] / standScale
            reach.y += held.wrist[1] / standScale
            reach.z += held.wrist[2] / standScale
            pose.bendLimb(bones[side + 'Arm'], bones[side + 'ForeArm'], hand, reach, pole.set(sign * held.elbow[0], held.elbow[1], held.elbow[2]))
            pose.aimBone(hand, bones[side + 'HandMiddle1'], pole.set(sign * held.fingers[0], held.fingers[1], held.fingers[2]))
        })
        folds.forEach(([bone, fold], order) => {
            // Four fingers of three joints, then the thumb, for each hand.
            const digit = Math.floor(order / 3)
            const local = TAU * (phase - phases[digit < 5 ? 0 : 1] - config.armLag)
            const curl = config.fingers[0] - config.fingers[1] * Math.cos(local - TAU * (config.fingerLag[0] + config.fingerLag[1] * (digit % 5)))
            turn.identity().slerp(fold, Math.abs(curl))
            bone.quaternion.multiply(curl < 0 ? turn.conjugate() : turn)
        })
        // The eyes stay where the capture had them.
        pose.setOrientation(bones.Head, head)
        rotate(bones.Head, axisX, character.head + 0.012 * character.bob * Math.cos(2 * (from - TAU * 0.12)))
        rotate(bones.Head, axisZ, -0.35 * character.swagger * Math.cos(from - TAU * 0.4))
        for (const entry of tracked) entry.values.push(...entry.bone.quaternion.toArray())
        hipsValues.push(...hips.position.toArray())
    }
    idle.setEffectiveWeight(weights[0])
    walk.setEffectiveWeight(weights[1])
    walk.time = weights[2]
    mixer.update(0)
    const names = new Set(tracked.map(entry => entry.name))
    const tracks = [
        ...source.tracks.filter(track => !names.has(track.name) && track.name !== hipsName),
        ...tracked.map(entry => new QuaternionKeyframeTrack(entry.name, times, entry.values)),
    ]
    if (hipsName) tracks.push(new VectorKeyframeTrack(hipsName, times, hipsValues))
    const result = new AnimationClip(source.name, duration, tracks, source.blendMode)
    loosened.set(source, result)
    return result
}
