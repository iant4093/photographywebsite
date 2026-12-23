import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import { MUSEUM_WHEELCHAIR } from '../../utils/museumWheelchairs'
import { museumTorsoBones } from './museumAvatarPose'
import { createMuseumSpring, museumRunRandom } from './museumAvatarRun'
import { createMuseumRiderDrive } from './museumRiderDrive'

const { clamp, lerp, smoothstep } = MathUtils
const SIDES = ['Left', 'Right']

// How a rider drives the chair, in metres in the chair's frame (as the rig
// sees it: +z ahead) and radians from the top of the wheel, + ahead.
export const MUSEUM_RIDER = Object.freeze({
    // The rear wheel's centre and where a wrist rides over its push-rim.
    wheel: [0.51, MUSEUM_WHEELCHAIR.wheelRadius, -0.14],
    grip: 0.395,
    gripOut: 0.005,
    // How far off the rim the hand swings back (m).
    recoverLift: 0.12,
    recoverOut: 0.05,
    // Body thrown into each push (radians), and by speeding up, braking and turning.
    drive: 0.78,
    // How far the back stays down between pushes, and swings up behind each (radians).
    lean: 0.15,
    recover: 0.13,
    inertia: 0.034,
    inertiaMost: [0.15, 0.34],
    bank: 0.046,
    bankMost: 0.38,
    // The shoulders and head turned to where the chair is going (radians per rad/s, most).
    look: 0.16,
    lookMost: 0.42,
    // Coasting, the body gives with the floor and shifts about in the seat (radians).
    ride: [0.02, 0.034],
    // Rockets lit: pressed into the seat, arms straight on the armrests' ends, shaken.
    braceReach: [0.022, 0.0, 0.13],
    braceLean: -0.2,
    shake: 0.02,
    // The kick as they light: thrown back, head after it, then hauled forward against it,
    // tossed about by the floor going by (radians).
    kick: 0.62,
    haul: 0.36,
    toss: [0.085, 0.12],
    fist: [0.62, 0.85, 0.5],
})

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
            work: null }
    })
    const torso = museumTorsoBones(bones)
    const upright = [...torso, bones.Neck, bones.Head].filter(Boolean).map(bone => ({ bone, rest: pose.orientation(bone) }))
    before.forEach(([bone, rotation]) => bone.quaternion.copy(rotation))
    const saved = [...upright.map(({ bone }) => bone), ...arms.flatMap(({ arm, elbow, hand }) => [arm, elbow, hand])].map(bone => [bone, new Quaternion()])
    const inertia = createMuseumSpring(70, 0.42)
    const bank = createMuseumSpring(60, 0.5)
    const heave = createMuseumSpring(110, 0.55)
    const kicked = createMuseumSpring(150, 0.34)
    let lit = false
    let since = 0
    const turned = createMuseumSpring(46, 0.6)
    const drive = createMuseumRiderDrive({ period: own.period, lag: own.lag })
    // The rig faces +z, so its left arm (+x) works the left wheel.
    for (const limb of arms) limb.work = drive.sides[limb.sign > 0 ? 0 : 1]
    const state = { pitch: 0, roll: 0, drive }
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
            drive.reset()
            inertia.reset()
            bank.reset()
            heave.reset()
            kicked.reset()
            lit = false
            turned.reset()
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
            drive.update(step, forwardSpeed, yawRate, acceleration)
            const pushing = drive.push * (1 - drive.brake) * amount
            const [back, ahead] = config.inertiaMost
            const thrown = inertia.step(clamp(-acceleration * config.inertia, -back, ahead) * amount, step)
            const effort = heave.step(drive.force * config.drive * own.drive * pushing, step)
            const shake = drive.brace * config.shake * amount
            // Lighting up is a blow in the back; it rings on for a second or two.
            if (drive.brace > 0.3 && !lit) {
                lit = true
                since = 0
            } else if (drive.brace < 0.1) lit = false
            const thrownBack = kicked.step(lit ? -config.kick * Math.exp(-3.2 * since) : 0, step) * amount
            since = lit ? since + step : 0
            const roused = drive.brace * smoothstep(since, 0.5, 1.4) * amount
            const tossed = roused * config.toss[0] * (Math.sin(clock * 6.1) + 0.7 * Math.sin(clock * 9.7 + 1))
            const thrownSide = roused * config.toss[1] * (Math.sin(clock * 3.7 + 0.4) + 0.5 * Math.sin(clock * 7.3))
            const rolling = Math.min(1, Math.abs(forwardSpeed) / 2.4) * amount * (1 - drive.brace)
            const swayPitch = rolling * config.ride[0] * (Math.sin(clock * 4.7) + 0.6 * Math.sin(clock * 7.9 + 1.3))
            const swayRoll = (0.35 * amount + 0.65 * rolling) * config.ride[1] * (Math.sin(clock * 1.13) + 0.5 * Math.sin(clock * 2.61 + 0.7))
            state.pitch = Math.max(-0.5, thrown + effort + (config.lean - config.recover * (1 - Math.min(1, drive.force * 2))) * pushing + swayPitch + config.braceLean * drive.brace * amount * (1 - roused) + thrownBack + config.haul * roused + tossed)
                + shake * Math.sin(clock * 71)
            // Into the turn, over the inside wheel.
            state.roll = bank.step(clamp(-forwardSpeed * yawRate * config.bank, -config.bankMost, config.bankMost) * amount, step) + swayRoll + thrownSide + shake * 0.7 * Math.sin(clock * 53 + 1)
            const twist = turned.step(clamp(yawRate * config.look, -config.lookMost, config.lookMost) * amount, step)
            const showing = Math.abs(state.pitch) + Math.abs(state.roll) + Math.abs(twist) + drive.push + drive.brake + drive.brace
            if (showing < 0.004 || amount < 0.01) return

            for (const [bone, rotation] of saved) rotation.copy(bone.quaternion)
            applied = true
            const spread = 1 / torso.length
            for (let index = 0; index < upright.length; index += 1) {
                if (index < torso.length) turn(upright[index], state.pitch * spread, twist * spread, state.roll * spread)
                // The head rides steadier than the shoulders, tucked a little under boost.
                else turn(upright[index], (-0.72 * state.pitch + 0.12 * drive.brace + 0.9 * thrownBack) * 0.5, 0.45 * twist, -0.6 * state.roll * 0.5)
            }
            pose.refresh()
            const onRim = drive.rim * amount
            for (const limb of arms) {
                const { sign } = limb
                const { stroke } = limb.work
                const [wheelX, wheelY, wheelZ] = config.wheel
                // Rig units, on the seated rig's own scale and height.
                const radius = config.grip + config.recoverLift * stroke.off
                rim.set(sign * (wheelX + config.gripOut + own.out + config.recoverOut * stroke.off), wheelY + radius * Math.cos(stroke.angle), wheelZ + radius * Math.sin(stroke.angle))
                rim.y -= seatOffset
                rim.divideScalar(seatScale)
                goal.copy(limb.rest)
                const [x, y, z] = config.braceReach
                goal.x += sign * x * drive.brace * amount / seatScale
                goal.y += y * drive.brace * amount / seatScale
                goal.z += z * drive.brace * amount / seatScale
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
                const fist = Math.max(onRim * stroke.grip, 0.9 * drive.brace * amount)
                for (const { bone, joint, axis, saved: open } of limb.curls) {
                    open.copy(bone.quaternion)
                    bone.quaternion.multiply(offset.setFromAxisAngle(axis, -sign * config.fist[joint] * fist))
                }
            }
        },
    }
}
