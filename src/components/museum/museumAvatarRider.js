import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import { MUSEUM_WHEELCHAIR, museumWheelchairThrust } from '../../utils/museumWheelchairs'
import { museumTorsoBones } from './museumAvatarPose'
import { createMuseumSpring, museumRunRandom } from './museumAvatarRun'

const { clamp, damp, lerp, smoothstep, smootherstep } = MathUtils
const SIDES = ['Left', 'Right']

// How a rider drives the chair, in metres in the chair's frame (as the rig
// sees it: +z ahead) and radians from the top of the wheel, + ahead.
export const MUSEUM_RIDER = Object.freeze({
    // The rear wheel's centre and where a wrist rides over its push-rim.
    wheel: [0.51, MUSEUM_WHEELCHAIR.wheelRadius, -0.14],
    grip: 0.395,
    gripOut: 0.005,
    // A stroke catches the rim behind the top, pushes it past the front and
    // lets go; the hand swings back up and around.
    catch: -0.5,
    release: 0.92,
    recoverLift: 0.12,
    recoverOut: 0.05,
    // Seconds a stroke takes in all (slow, fast) and the shortest a push may be.
    period: [1.15, 0.74],
    quickest: 0.2,
    longest: 0.52,
    // Body thrown into each push (radians), and by speeding up, braking and turning.
    drive: 0.52,
    inertia: 0.034,
    inertiaMost: [0.15, 0.34],
    bank: 0.028,
    bankMost: 0.3,
    // Rockets lit: pressed into the seat, arms straight on the armrests' ends, shaken.
    braceReach: [0.022, 0.0, 0.13],
    braceLean: -0.2,
    shake: 0.011,
    fist: [0.62, 0.85, 0.5],
})

// Where a hand is in its stroke. `phase` runs 0..1, the push taking `push` of
// it. Writes the angle round the wheel, how far the hand is off the rim
// (0..1) and how hard it is gripping.
export function museumRimStroke(phase, push, reach, backward, out) {
    const config = MUSEUM_RIDER
    const middle = (config.catch + config.release) / 2
    const half = (config.release - config.catch) / 2 * reach
    const from = middle - half * (backward ? -1 : 1)
    const to = middle + half * (backward ? -1 : 1)
    const p = ((phase % 1) + 1) % 1
    if (p < push) {
        out.angle = lerp(from, to, p / push)
        out.off = 0
        out.grip = smoothstep(p, 0, push * 0.12) * (1 - 0.4 * smoothstep(p, push * 0.85, push))
        out.force = Math.sin(Math.PI * Math.min(1, p / push))
    } else {
        const t = (p - push) / (1 - push)
        // Follows through a little past the release before coming back.
        const over = 0.16 * (backward ? -1 : 1) * reach * Math.sin(Math.PI * Math.min(1, t / 0.3)) * (t < 0.3 ? 1 : 0)
        out.angle = lerp(to, from, smootherstep(t, 0.12, 0.96)) + over
        out.off = Math.sin(Math.PI * smoothstep(t, 0, 1))
        out.grip = 0.35
        out.force = 0
    }
    return out
}

// `seatScale` and `seatOffset` place the seated rig in the chair. `seated`
// restores the seated pose for measuring. Runs on top of the seated pose.
export function createMuseumAvatarRider(pose, bones, { seatScale, seatOffset, seated, seed = 0 }) {
    const config = MUSEUM_RIDER
    const random = museumRunRandom(Math.floor(seed * 0x100000000) ^ 0x2545f491)
    // Everyone drives a little differently.
    const own = { period: lerp(0.9, 1.12, random()), drive: lerp(0.8, 1.25, random()), lag: lerp(-0.035, 0.035, random()), out: 0.02 * random() }
    const before = seated.map(([bone]) => [bone, bone.quaternion.clone()])
    seated.forEach(([bone, rotation]) => bone.quaternion.copy(rotation))
    const arms = SIDES.map(side => {
        const hand = bones[side + 'Hand']
        const digits = ['Index', 'Middle', 'Ring', 'Pinky'].map(finger => [1, 2, 3].map(joint => bones[`${side}Hand${finger}${joint}`]))
        const sign = Math.sign(pose.position(bones[side + 'Arm']).x) || 1
        const complete = digits.flat().every(Boolean)
        const across = complete ? pose.position(digits[0][0]).sub(pose.position(digits[3][0])).normalize() : null
        return { arm: bones[side + 'Arm'], elbow: bones[side + 'ForeArm'], hand, fingers: bones[side + 'HandMiddle1'], sign,
            rest: pose.position(hand, new Vector3()),
            curls: complete ? digits.flatMap(digit => digit.map((bone, joint) => ({ bone, joint, saved: new Quaternion(),
                axis: across.clone().applyQuaternion(pose.orientation(bone).invert()) }))) : [],
            stroke: { angle: 0, off: 0, grip: 0, force: 0 }, phase: 0, speed: 0 }
    })
    const torso = museumTorsoBones(bones)
    const upright = [...torso, bones.Neck, bones.Head].filter(Boolean).map(bone => ({ bone, rest: pose.orientation(bone) }))
    before.forEach(([bone, rotation]) => bone.quaternion.copy(rotation))
    const saved = [...upright.map(({ bone }) => bone), ...arms.flatMap(({ arm, elbow, hand }) => [arm, elbow, hand])].map(bone => [bone, new Quaternion()])
    const inertia = createMuseumSpring(70, 0.42)
    const bank = createMuseumSpring(60, 0.5)
    const heave = createMuseumSpring(110, 0.55)
    const state = { push: 0, brace: 0, brake: 0, pitch: 0, roll: 0, phase: 0 }
    const goal = new Vector3()
    const rim = new Vector3()
    const aim = new Vector3()
    const pole = new Vector3()
    const shoulder = new Vector3()
    const offset = new Quaternion()
    const held = new Quaternion()
    const euler = new Euler(0, 0, 0, 'YXZ')
    let applied = false
    let clock = seed * 10

    // Turns a bone about the rig's axes as they were in the seated pose.
    function turn({ bone, rest }, pitch, yaw, roll) {
        offset.setFromEuler(euler.set(pitch, yaw, roll))
        held.copy(rest).invert()
        bone.quaternion.multiply(offset.premultiply(held).multiply(rest))
    }

    return {
        state,
        reset() {
            state.push = state.brace = state.brake = 0
            state.phase = 0
            inertia.reset()
            bank.reset()
            heave.reset()
        },
        clear() {
            if (!applied) return
            for (const [bone, rotation] of saved) bone.quaternion.copy(rotation)
            for (const { curls } of arms) for (const { bone, saved: open } of curls) bone.quaternion.copy(open)
            applied = false
        },
        // `forwardSpeed` (m/s), `yawRate` (rad/s) and `acceleration` (m/s²)
        // as the chair moves; `amount` fades it all out under an emote.
        update(delta, { forwardSpeed = 0, yawRate = 0, acceleration = 0, amount = 1 }) {
            const step = Math.min(delta, 0.1)
            clock += step
            const fast = Math.abs(forwardSpeed)
            // Each wheel turns at its own pace: that is what each hand works on.
            const pivot = clamp(yawRate, -4, 4) * MUSEUM_WHEELCHAIR.halfTrack
            for (const limb of arms) limb.speed = damp(limb.speed, forwardSpeed - limb.sign * -pivot * (fast < 4 ? 1 : 0.35), 9, step)
            const work = Math.max(Math.abs(arms[0].speed), Math.abs(arms[1].speed))
            const thrust = museumWheelchairThrust(forwardSpeed)
            const slowing = forwardSpeed * acceleration < 0 && fast > 0.6 ? smoothstep(Math.abs(acceleration), 2.5, 7) : 0
            state.brace = damp(state.brace, thrust, thrust > state.brace ? 7 : 4, step)
            state.brake = damp(state.brake, slowing, slowing > state.brake ? 16 : 6, step)
            state.push = damp(state.push, smoothstep(work, 0.18, 0.7) * (1 - thrust), 7, step)
            const period = lerp(...config.period, smoothstep(work, 0.8, 8)) * own.period
            const travel = work / MUSEUM_WHEELCHAIR.wheelRadius
            const contact = clamp((config.release - config.catch) / Math.max(travel, 0.1), config.quickest, config.longest)
            // A hand gripping to brake stays where it is on the rim.
            state.phase = (state.phase + step / period * (1 - state.brake)) % 1
            const share = clamp(contact / period, 0.16, 0.6)

            const pushing = state.push * (1 - state.brake) * amount
            let force = 0
            for (let index = 0; index < 2; index += 1) {
                const limb = arms[index]
                const reach = clamp(Math.abs(limb.speed) * contact / MUSEUM_WHEELCHAIR.wheelRadius / (config.release - config.catch), 0.3, 1)
                museumRimStroke(state.phase + (index ? own.lag : -own.lag), share, reach, limb.speed < 0, limb.stroke)
                if (state.brake > 0.01) {
                    limb.stroke.angle = lerp(limb.stroke.angle, 0.16, state.brake)
                    limb.stroke.off *= 1 - state.brake
                    limb.stroke.grip = lerp(limb.stroke.grip, 1, state.brake)
                }
                force += limb.stroke.force * Math.sign(limb.speed) * reach / 2
            }
            const [back, ahead] = config.inertiaMost
            const thrown = inertia.step(clamp(-acceleration * config.inertia, -back, ahead) * amount, step)
            const effort = heave.step(force * config.drive * own.drive * pushing, step)
            const shake = state.brace * config.shake * amount
            state.pitch = Math.max(-0.24, thrown + effort + 0.09 * pushing + config.braceLean * state.brace * amount)
                + shake * Math.sin(clock * 71)
            // Into the turn, over the inside wheel.
            state.roll = bank.step(clamp(-forwardSpeed * yawRate * config.bank, -config.bankMost, config.bankMost) * amount, step) + shake * 0.7 * Math.sin(clock * 53 + 1)
            const twist = clamp(yawRate * 0.05, -0.16, 0.16) * amount
            const showing = Math.abs(state.pitch) + Math.abs(state.roll) + Math.abs(twist) + state.push + state.brake + state.brace
            if (showing < 0.004 || amount < 0.01) return

            for (const [bone, rotation] of saved) rotation.copy(bone.quaternion)
            applied = true
            const spread = 1 / torso.length
            for (let index = 0; index < upright.length; index += 1) {
                if (index < torso.length) turn(upright[index], state.pitch * spread, twist * spread, state.roll * spread)
                // The head rides steadier than the shoulders, tucked a little under boost.
                else turn(upright[index], (-0.72 * state.pitch + 0.12 * state.brace) * 0.5, 0.3 * twist, -0.6 * state.roll * 0.5)
            }
            pose.refresh()
            const onRim = Math.max(state.push, state.brake) * (1 - state.brace) * amount
            for (const limb of arms) {
                const { stroke, sign } = limb
                const [wheelX, wheelY, wheelZ] = config.wheel
                // Rig units, on the seated rig's own scale and height.
                const radius = config.grip + config.recoverLift * stroke.off
                rim.set(sign * (wheelX + config.gripOut + own.out + config.recoverOut * stroke.off), wheelY + radius * Math.cos(stroke.angle), wheelZ + radius * Math.sin(stroke.angle))
                rim.y -= seatOffset
                rim.divideScalar(seatScale)
                goal.copy(limb.rest)
                const [x, y, z] = config.braceReach
                goal.x += sign * x * state.brace * amount / seatScale
                goal.y += y * state.brace * amount / seatScale
                goal.z += z * state.brace * amount / seatScale
                goal.lerp(rim, onRim)
                // Over the armrest on the way out to the wheel and back.
                goal.y += 0.09 * Math.sin(Math.PI * onRim) / seatScale
                pose.position(limb.arm, shoulder)
                pose.position(limb.elbow, pole).sub(shoulder).normalize()
                aim.set(sign * 0.9, 0.1 - 0.35 * stroke.off, -0.75).normalize()
                pole.lerp(aim, onRim)
                pose.bendLimb(limb.arm, limb.elbow, limb.hand, goal, pole)
                held.copy(limb.hand.quaternion)
                // Fingers over the rim, along the way it turns under them.
                aim.set(sign * 0.28, -0.62 - 0.3 * Math.sin(stroke.angle), 0.62 - 0.3 * stroke.off)
                pose.aimBone(limb.hand, limb.fingers, aim)
                limb.hand.quaternion.slerp(held, 1 - onRim)
                const fist = Math.max(onRim * stroke.grip, 0.9 * state.brace * amount)
                for (const { bone, joint, axis, saved: open } of limb.curls) {
                    open.copy(bone.quaternion)
                    bone.quaternion.multiply(offset.setFromAxisAngle(axis, -sign * config.fist[joint] * fist))
                }
            }
        },
    }
}
