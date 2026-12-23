import { MathUtils, Quaternion, Vector3 } from 'three'
import { museumLaughFrame } from '../../utils/museumEmotes'
import { museumRunRandom } from './museumAvatarRun'
import { museumEmoteFace } from './museumGestures'

const { clamp, damp, lerp, smoothstep } = MathUtils

export const MUSEUM_FACE_MORPHS = ['eyeBlinkLeft', 'eyeBlinkRight', 'mouthSmileLeft', 'mouthSmileRight', 'cheekSquintLeft', 'cheekSquintRight', 'jawOpen']

// The models carry small bones under the skin of the face, for the brows,
// lids, cheeks and lips. Each expression pushes a few of them (metres: out to
// the side, up, forward), which reads far better than the smile shapes alone.
export const MUSEUM_FACE_SHAPES = Object.freeze({
    // Corners up and out, cheeks and lower lids after them, the lips just parting.
    smile: { MouthCorner: [0.0036, 0.0066, -0.001], Caninus: [0.001, 0.0022, 0], Cheek: [0.0012, 0.0042, 0.0012], EyeBlinkBottom: [0, 0.0013, 0], Masseter: [0.001, 0.0015, 0] },
    // Brows up: hello, or fancy that. (The outer ones carry the lids: a little goes a long way.)
    brow: { InnerEyebrow: [0, 0.0066, 0], MMiddleEyebrow: [0, 0.0058, 0], OuterEyebrow: [0, 0.0026, 0], EyeBlinkTop: [0, 0.0012, 0] },
    // Brows down and in: peering at something, thinking.
    frown: { InnerEyebrow: [-0.0018, -0.0026, 0], MMiddleEyebrow: [0, -0.0024, 0], EyeBlinkBottom: [0, 0.0014, 0] },
    // Lips apart over the teeth.
    part: { MUpperLip: [0, 0.0028, 0], Upperlip: [0, 0.002, 0], MBottomLip: [0, -0.0036, 0], MouthBottom: [0, -0.0026, 0] },
    // Rounded, for the "oo" in a word.
    round: { MouthCorner: [-0.0046, 0, 0.0022], MUpperLip: [0, 0.0008, 0.002], MBottomLip: [0, -0.0014, 0.002] },
    // Pressed together, one way of thinking it over.
    press: { MUpperLip: [0, -0.0016, -0.0008], MBottomLip: [0, 0.002, -0.0004], MouthCorner: [0.002, -0.0004, 0] },
    jaw: { MJaw: [0, -0.0085, -0.002] },
})
const SHAPES = Object.keys(MUSEUM_FACE_SHAPES)
// Gestures made at somebody: the face goes on looking at them.
const SOCIAL = new Set(['wave', 'clap'])

// How a face sits when nothing is going on, and how much it shows, from the
// visitor's seed. The scans were taken stern; nobody strolls a gallery scowling.
export function museumFaceHabits(seed = 0) {
    const random = museumRunRandom(Math.floor(seed * 0x100000000) ^ 0x71374491)
    const between = (low, high) => lerp(low, high, random())
    return {
        smile: between(0.16, 0.42),
        brow: between(0.1, 0.34),
        // One corner of the mouth and one brow lead.
        crooked: between(-0.16, 0.16),
        arch: between(-0.3, 0.3),
        shows: between(0.8, 1.2),
        thinks: random() < 0.5 ? 'press' : 'frown',
        blinks: between(0.75, 1.35),
        random,
    }
}

// The mouth of someone talking: open on each syllable, closed between words,
// written to `out` as { jaw, part, round }. `seconds` runs on through a remark.
export function museumTalkingMouth(seconds, phase = 0, out = {}) {
    const word = smoothstep(Math.sin(seconds * 4.1 + phase) + 0.62 * Math.sin(seconds * 6.7 + phase * 2.3), -0.75, -0.2)
    const syllable = Math.max(0, Math.sin(seconds * 27 + 2.1 * Math.sin(seconds * 5.3 + phase)))
    const vowel = 0.5 + 0.5 * Math.sin(seconds * 8.9 + phase * 3.1)
    out.jaw = word * syllable * (0.34 + 0.5 * vowel)
    out.part = word * (0.3 + 0.55 * syllable)
    out.round = word * smoothstep(0.5 + 0.5 * Math.sin(seconds * 11.3 + phase * 1.7), 0.62, 0.95)
    return out
}

// Two dips and it is over.
export function museumNod(seconds) {
    if (seconds < 0 || seconds > 0.95) return 0
    return Math.sin(Math.PI * smoothstep(seconds, 0, 0.42)) + 0.55 * Math.sin(Math.PI * smoothstep(seconds, 0.42, 0.95))
}

function faceBones(head, bones) {
    // Rig directions (x to the rig's left, y up, z ahead) into each bone's own parent.
    const joints = new Map()
    const scale = new Vector3()
    const place = (name, side) => {
        const bone = bones[`Bip01_${side}${name}`]
        if (!bone) return null
        if (!joints.has(bone)) {
            const toParent = bone.parent.getWorldQuaternion(new Quaternion()).invert()
            joints.set(bone, { bone, rest: bone.position.clone(), moves: [], toParent, size: bone.parent.getWorldScale(scale).x || 1 })
        }
        return joints.get(bone)
    }
    const across = bones.LeftEye ? Math.sign(bones.LeftEye.getWorldPosition(new Vector3()).x - head.getWorldPosition(scale).x) || 1 : 1
    for (const [shape, moves] of Object.entries(MUSEUM_FACE_SHAPES)) {
        for (const [name, [out, up, ahead]] of Object.entries(moves)) {
            for (const [side, sign] of name.startsWith('M') && bones[`Bip01_${name}`] ? [['', 0]] : [['L', 1], ['R', -1]]) {
                const joint = place(name, side)
                if (!joint) continue
                joint.moves.push({ shape: SHAPES.indexOf(shape), side: sign,
                    by: new Vector3(sign * across * out, up, ahead).applyQuaternion(joint.toParent).divideScalar(joint.size) })
            }
        }
    }
    return [...joints.values()]
}

// Eyes, lids, brows, mouth and the small turns of the head. Made while the
// rig stands in its rest pose, facing +z.
export function createMuseumAvatarFace(bones, meshes, seed = 0) {
    const head = bones.Head
    const inverse = head.getWorldQuaternion(new Quaternion()).invert()
    const eyes = [bones.LeftEye, bones.RightEye].filter(Boolean).map(bone => {
        const toEye = bone.getWorldQuaternion(new Quaternion()).invert()
        return { bone, yawAxis: new Vector3(0, 1, 0).applyQuaternion(toEye), pitchAxis: new Vector3(1, 0, 0).applyQuaternion(toEye),
            applied: new Quaternion(), turn: new Quaternion() }
    })
    const habits = museumFaceHabits(seed)
    const { random } = habits
    const joints = faceBones(head, bones)
    const levels = new Float32Array(SHAPES.length)
    const [SMILE, BROW, FROWN, PART, ROUND, PRESS, JAW] = SHAPES.map((_, index) => index)
    const mouth = {}
    const yawAxis = new Vector3(0, 1, 0).applyQuaternion(inverse)
    const pitchAxis = new Vector3(1, 0, 0).applyQuaternion(inverse)
    const rollAxis = new Vector3(0, 0, 1).applyQuaternion(inverse)
    const rollOffset = new Quaternion()
    const yawOffset = new Quaternion()
    const pitchOffset = new Quaternion()
    const appliedOffset = new Quaternion()
    const inverseOffset = new Quaternion()
    const channels = meshes.map(mesh => ({
        weights: mesh.morphTargetInfluences,
        indices: MUSEUM_FACE_MORPHS.map(name => mesh.morphTargetDictionary[name]),
    }))
    const phase = seed * Math.PI * 2
    let time = 0
    let nextBlink = 0.85 + 2.15 * seed
    let blinkAgain = false
    let nextGlance = 0.55 + 1.8 * seed
    let glanceYaw = 0
    let glancePitch = 0
    let yaw = 0
    let pitch = 0
    let roll = 0
    let tilt = 0
    let nextTilt = 2 + 3 * seed
    let eyeYaw = 0
    let eyePitch = 0
    let dartYaw = 0
    let dartPitch = 0
    let nextDart = 1 + seed
    let lastLook = 0
    let smile = .18
    let squint = 0
    let jaw = 0
    let warm = 0
    let talking = 0
    let nods = null
    let nodAt = -10
    // A passing thought: which shape, and when it comes and goes.
    let thought = BROW
    let thoughtSize = 0
    let thoughtAt = 3 + 5 * seed
    let thoughtEnds = thoughtAt
    let wasClose = true

    return {
        blink: 0,
        closed: 0,
        clearHeadOffset() {
            head.quaternion.multiply(inverseOffset.copy(appliedOffset).conjugate())
            for (const eye of eyes) eye.bone.quaternion.multiply(eye.turn.copy(eye.applied).conjugate())
        },
        // `company` is what the visitor makes of who is about (museumAvatarCompany),
        // or null; `close` whether anyone is near enough to see the small bones move.
        update(delta, motion, reach, reducedMotion, emote, gazeYaw = 0, gazePitch = 0, posture = null, company = null, close = true) {
            time += delta
            const calm = reducedMotion || (emote && !SOCIAL.has(emote.emote.id)) ? 0 : 1
            const lookYaw = calm * gazeYaw
            const lookPitch = calm * gazePitch
            // Eyes blink on a big change of view, and now and then twice running.
            if (time > nextBlink + 0.19) {
                blinkAgain = !blinkAgain && random() < 0.18
                nextBlink = time + (blinkAgain ? 0.05 : (1.3 + 3.6 * random()) * habits.blinks)
            } else if (Math.abs(lookYaw - lastLook) > .5 && nextBlink - time > .35) nextBlink = time + .02
            lastLook = damp(lastLook, lookYaw, 5, delta)
            const blinkAge = time - nextBlink
            this.blink = smoothstep(blinkAge, 0, 0.066) * (1 - smoothstep(blinkAge, 0.087, 0.19))
            const laugh = emote?.emote.id === 'laugh' ? museumLaughFrame(emote.seconds) : null
            const laughTail = laugh ? museumLaughFrame(emote.seconds - .075).release : 0
            const expression = museumEmoteFace(emote)
            const restingSmile = (0.17 + 0.075 * Math.sin(time * 0.49 + phase)) * (1 - 0.45 * motion) * (1 - 0.55 * reach)
            // These smile shapes move a mouth corner about four millimetres, so an
            // expression has to drive them well past one to read across a room.
            const pleased = emote ? 0 : company?.smile ?? 0
            smile = damp(smile, restingSmile + 3.5 * expression.smile + 1.1 * pleased
                + 2.3 * (laugh?.settle ?? 0) + .45 * (laugh?.release ?? 0), 15, delta)
            squint = damp(squint, expression.squint + .16 * pleased + .22 * (laugh?.settle ?? 0) + .42 * (laugh?.release ?? 0), 22, delta)
            jaw = damp(jaw, expression.jaw
                + (laugh ? .12 * laugh.inhale + .20 * laugh.settle + .60 * laugh.release : 0), 24, delta)
            const laughingBlink = smoothstep(laugh?.release ?? 0, .35, .84) * .52
            const followingBlink = smoothstep(laughTail, .31, .84) * .47
            this.closed = Math.max(this.blink, Math.min(laughingBlink, followingBlink))
            for (const { weights, indices } of channels) {
                weights[indices[0]] = Math.max(this.blink, laughingBlink)
                weights[indices[1]] = Math.max(this.blink, followingBlink)
                weights[indices[2]] = smile * .88 + .071 * laughTail
                weights[indices[3]] = smile
                weights[indices[4]] = Math.min(.95, smile * .30 + squint)
                weights[indices[5]] = Math.min(.95, smile * .27 + .74 * squint + .09 * laughTail)
                weights[indices[6]] = jaw
            }

            // One last look at a face going out of range, so it is not left with its mouth open.
            if (close || wasClose) {
                wasClose = close
                // A thought crosses the face now and then: brows up, brows
                // together, lips pressed, half a smile.
                if (time > thoughtEnds) {
                    const kind = random()
                    thought = kind < .35 ? BROW : kind < .6 ? SHAPES.indexOf(habits.thinks) : SMILE
                    thoughtSize = .4 + .45 * random()
                    thoughtAt = time + 1.6 + 5 * random()
                    thoughtEnds = thoughtAt + .8 + 1.6 * random()
                }
                const quiet = (emote || reducedMotion ? 0 : 1) * (1 - .7 * motion)
                const passing = quiet * thoughtSize * smoothstep(time, thoughtAt, thoughtAt + .3) * (1 - smoothstep(time, thoughtEnds - .45, thoughtEnds))
                talking = close ? damp(talking, emote ? 0 : company?.talk ?? 0, 14, delta) : 0
                warm = damp(warm, Math.max(1.05 * expression.smile * 1.4, pleased, laugh ? .9 * laugh.settle + 1.1 * laugh.release : 0), 7, delta)
                const mind = company?.brow ?? 0
                const lift = habits.brow + habits.shows * mind * quiet + (emote ? .8 * expression.smile + (laugh ? .7 * laugh.inhale : 0) : 0)
                    + talking * (.25 + .4 * Math.max(0, Math.sin(time * 3.3 + phase)) * Math.max(0, Math.sin(time * 1.27 + phase)))
                const ease = 1 - Math.exp(-13 * delta)
                museumTalkingMouth(time, phase, mouth)
                levels[SMILE] = habits.smile + habits.shows * warm * (1 - .45 * talking) + (thought === SMILE ? passing : 0)
                levels[BROW] += (lift + (thought === BROW ? passing : 0) - levels[BROW]) * ease
                levels[FROWN] += ((thought === FROWN ? passing : 0) + (emote?.emote.id === 'backflip' ? expression.squint * 2 : 0) - levels[FROWN]) * ease
                levels[PRESS] += ((thought === PRESS ? passing * (1 - talking) : 0) - levels[PRESS]) * ease
                // A real grin shows the teeth.
                levels[PART] = .75 * smoothstep(warm, .55, 1.1) * (1 - talking) + talking * mouth.part
                levels[ROUND] = talking * mouth.round
                levels[JAW] = talking * mouth.jaw + (company?.laugh ? company.laugh * quiet * (.42 + .2 * Math.sin(company.laughing * 27)) : 0)
                for (const joint of joints) {
                    joint.bone.position.copy(joint.rest)
                    for (const move of joint.moves) {
                        const lead = move.shape === SMILE ? habits.crooked : move.shape === BROW ? habits.arch : 0
                        const amount = levels[move.shape] * (1 + move.side * lead)
                        if (amount > .001) joint.bone.position.addScaledVector(move.by, amount)
                    }
                }
            }

            if (time >= nextGlance) {
                glanceYaw = 0.3 * (random() * 2 - 1)
                glancePitch = 0.09 * (random() * 2 - 1)
                nextGlance = time + 1.4 + 2.6 * random()
            }
            if (time >= nextTilt) {
                tilt = .13 * (random() * 2 - 1)
                nextTilt = time + 2.2 + 4 * random()
            }
            if (company && company.nods !== nods) {
                if (nods !== null) nodAt = time + .25 * random()
                nods = company.nods
            }
            const attended = company?.weight ?? 0
            const attention = reducedMotion || emote ? 0 : (1 - 0.78 * motion) * (1 - reach) * (1 - .75 * attended)
            const still = reducedMotion || emote ? 0 : (1 - motion) * (1 - reach)
            // The eyes get there first and the head follows part of the way.
            const follow = company?.eager ? 6.5 : 3.8
            yaw = damp(yaw, glanceYaw * attention + clamp(lookYaw * .7, -.95, .95), follow, delta)
            pitch = damp(pitch, glancePitch * attention + lookPitch * .55, follow, delta)
            roll = damp(roll, still * tilt * (.5 + .7 * attended), 2.6, delta)
            if (time >= nextDart) {
                dartYaw = .16 * (random() - .5)
                dartPitch = .08 * (random() - .5)
                nextDart = time + .35 + 1.5 * random()
            }
            // Turning to someone, the eyes jump there and the head swings after.
            eyeYaw = damp(eyeYaw, calm * clamp(lookYaw + glanceYaw * attention - yaw + dartYaw, -.46, .46), 26, delta)
            eyePitch = damp(eyePitch, calm * clamp(lookPitch + glancePitch * attention - pitch + dartPitch, -.25, .25), 26, delta)
            for (const eye of eyes) {
                eye.applied.setFromAxisAngle(eye.yawAxis, eyeYaw).multiply(eye.turn.setFromAxisAngle(eye.pitchAxis, eyePitch))
                eye.bone.quaternion.multiply(eye.applied)
            }
            // Nods, and the small beats that go with talking.
            const beat = reducedMotion ? 0 : .17 * museumNod(time - nodAt) + talking * (.045 * Math.sin(time * 5.1 + phase) + .03 * Math.sin(time * 8.3))
            yawOffset.setFromAxisAngle(yawAxis, yaw + talking * .05 * Math.sin(time * 2.7 + phase))
            pitchOffset.setFromAxisAngle(pitchAxis, pitch + beat)
            appliedOffset.copy(yawOffset).multiply(pitchOffset).multiply(rollOffset.setFromAxisAngle(rollAxis, roll + (posture?.weight ? posture.roll : 0)))
            if (posture?.weight) appliedOffset.multiply(rollOffset.setFromAxisAngle(pitchAxis, posture.pitch))
            head.quaternion.multiply(appliedOffset)
        },
    }
}
