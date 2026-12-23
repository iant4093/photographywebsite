import { Euler, MathUtils, Quaternion } from 'three'
import { museumTorsoBones } from './museumAvatarPose'
import { createMuseumSpring as spring, MUSEUM_AVATAR_JOG, MUSEUM_AVATAR_RUN, museumRunRandom } from './museumAvatarRun'

const { clamp, damp, lerp, smoothstep } = MathUtils
const TAU = Math.PI * 2

// Live dynamics over the walk and run clips, for the player's own avatar and
// for other visitors (who replay from their networked position and speed):
// the body pushes off into a sprint and pumps its arms harder, leans with
// acceleration and settles back when it stops, the arms swinging on through
// and coming to rest, and the torso banks into turns. Each visitor carries
// the gait a little differently, and no two strides are quite the same. A
// few bone offsets a frame, no solving.
export const MUSEUM_AVATAR_RUN_MOTION = Object.freeze({
    // Torso lean (radians) per m/s² of change in speed, most forward and back.
    lean: 0.042,
    leanForward: 0.42,
    leanBack: 0.2,
    // Extra arm pump (share of the run's swing) while speeding up, at most.
    drive: 0.25,
    driveAt: 12,
    // Arms swung on forward (radians) per m/s² of braking, at most.
    brake: 0.026,
    brakeMost: 0.27,
    // Torso bank into a turn (radians per m/s · rad/s), at most.
    bank: 0.036,
    bankMost: 0.2,
    // Stride to stride: how far the arm swing and the chest turn wander, and
    // how the shoulders and head drift from side to side over a few strides.
    wander: [0.24, 0.1],
    drift: [0.035, 0.05],
    // How much of all that shows at a walk and at a jog (all of it at a run).
    walkShare: 0.6,
    jogShare: 0.85,
    // Coming to a stop the chest nods on over the feet and rocks back
    // (radians per m/s² of braking, at most), the last of the pace leaving it.
    settle: 0.017,
    settleMost: 0.2,
    // Turning on the spot, loose arms are left behind by the shoulders and
    // swing on past them after (radians per rad/s, at most), a little away from the sides.
    swirl: 0.1,
    swirlMost: 0.34,
    swirlOut: 0.3,
    // The walk's own arm swing (radians), for the extra on top.
    walkSwing: 0.4,
})

// Rotation about the rig's own axes, measured from the pose the rig was in
// when created (as in museumAvatarLocomotion).
function jointTurn(pose, bone) {
    if (!bone) return null
    const rest = pose.orientation(bone)
    const inverse = rest.clone().invert()
    const offset = new Quaternion()
    const euler = new Euler(0, 0, 0, 'YXZ')
    return (pitch, yaw, roll) => {
        offset.setFromEuler(euler.set(pitch, yaw, roll)).premultiply(inverse).multiply(rest)
        bone.quaternion.multiply(offset)
    }
}

// How one visitor carries the gait, from their seed: a touch more or less
// lean, the hands carried higher or lower, the arms a little in, the head
// a little up or down. Arms never open outward, so the collision envelope holds.
export function museumRunCarriage(seed = 0) {
    const random = museumRunRandom(Math.floor(seed * 0x100000000) ^ 0x5bd1e995)
    const between = (low, high) => lerp(low, high, random())
    return {
        lean: between(-0.045, 0.085),
        // One shoulder carried a little lower, and a slight tilt of the head.
        shoulders: between(-0.045, 0.045),
        tilt: between(-0.07, 0.07),
        elbow: between(-0.24, 0.26),
        armIn: between(0, 0.05),
        armSwing: between(-0.36, 0.3),
        // The two arms never quite match.
        uneven: between(-0.2, 0.2),
        // The chest turned harder against the hips, or hardly at all (radians).
        twist: between(-0.1, 0.14),
        head: between(-0.08, 0.07),
        noise: Math.floor(random() * 0x7fffffff),
    }
}

// A repeatable value in -1..1 for a step and channel.
function jitter(seed, step, channel) {
    let hash = Math.imul(seed ^ Math.imul(step, 0x27d4eb2d) ^ Math.imul(channel + 1, 0x165667b1), 0x85ebca6b)
    hash ^= hash >>> 13
    hash = Math.imul(hash, 0xc2b2ae35)
    hash ^= hash >>> 16
    return (hash >>> 0) / 2147483647.5 - 1
}

// `phases` are the walk's left and right foot contacts as shares of its cycle.
export function createMuseumAvatarRunMotion(pose, bones, { seed = 0, phases = [0, 0.5], held = null } = {}) {
    const config = MUSEUM_AVATAR_RUN_MOTION
    const carriage = museumRunCarriage(seed)
    const spine = museumTorsoBones(bones)
    const arms = ['Left', 'Right'].map(side => ({ arm: bones[side + 'Arm'], forearm: bones[side + 'ForeArm'] }))
    const touched = [...spine, bones.Neck, bones.Head, ...arms.flatMap(limb => [limb.arm, limb.forearm])].filter(Boolean)
    const saved = touched.map(bone => [bone, new Quaternion()])
    const turnSpine = spine.map(bone => jointTurn(pose, bone))
    const share = 1 / turnSpine.length
    const turnHead = jointTurn(pose, bones.Head)
    const turnNeck = jointTurn(pose, bones.Neck)
    const turnArms = arms.map(limb => ({ arm: jointTurn(pose, limb.arm), forearm: jointTurn(pose, limb.forearm),
        sign: Math.sign(limb.arm ? pose.position(limb.arm).x : 1) || 1 }))
    const lean = spring(130, 0.5)
    const brake = spring(55, 0.32)
    const bank = spring(70, 0.55)
    const drive = spring(90, 0.8)
    const settle = spring(48, 0.3)
    const swirl = spring(42, 0.24)
    const springs = [lean, brake, bank, drive, settle, swirl]
    const state = { swirl: 0, lean: 0, brake: 0, bank: 0, drive: 0, settle: 0, acceleration: 0 }
    let stepIndex = 0
    let stepBlend = 0
    let speed = null
    let acceleration = 0
    let active = 0
    let applied = false

    // Each step eases from its own small differences toward the next step's.
    function wander(channel) {
        return lerp(jitter(carriage.noise, stepIndex, channel), jitter(carriage.noise, stepIndex + 1, channel), stepBlend)
    }
    // The same, over four steps at a time.
    function drift(channel, stepCount) {
        const at = stepCount / 4 + channel * 0.37
        const index = Math.floor(at)
        return lerp(jitter(carriage.noise, index, channel), jitter(carriage.noise, index + 1, channel), smoothstep(at - index, 0, 1))
    }

    return {
        state,
        carriage,
        reset() {
            speed = null
            acceleration = 0
            active = 0
            for (const item of springs) item.reset()
        },
        clear() {
            if (!applied) return
            for (const [bone, rotation] of saved) bone.quaternion.copy(rotation)
            applied = false
        },
        // `gait` is how much of the body is walking or running, `run` how much
        // of that is the run (over the jog, over the walk), `cycle` the stride's running count (cycles,
        // fractional), `forwardSpeed` and `yawRate` from museumAvatarLocomotion.
        update(delta, { speed: target = 0, gait = 0, run = 0, jog = 0, cycle = 0, forwardSpeed = 0, yawRate = 0, enabled = true }) {
            if (!(delta > 0)) return
            const step = Math.min(delta, 0.25)
            if (speed == null) speed = target
            const before = speed
            // Networked speeds arrive in steps: smooth before differentiating.
            speed = damp(speed, target, target > speed + 0.5 ? 18 : 10, step)
            acceleration = damp(acceleration, clamp((speed - before) / step, -20, 20), 8, step)
            state.acceleration = acceleration
            active = damp(active, enabled ? 1 : 0, 12, step)
            const on = enabled ? 1 : 0
            const shown = lerp(lerp(config.walkShare, config.jogShare, jog), 1, run)
            // Into a sprint the weight goes first, before the legs have found their stride.
            const thrown = Math.max(gait, smoothstep(acceleration, 1.5, 5))
            state.lean = lean.step(on * thrown * clamp(acceleration * config.lean, -config.leanBack, config.leanForward), step)
            state.brake = brake.step(on * clamp(-acceleration * config.brake, 0, config.brakeMost), step)
            state.settle = settle.step(on * clamp(-acceleration * config.settle, 0, config.settleMost), step)
            state.drive = drive.step(on * gait * clamp(acceleration / config.driveAt, 0, 1), step)
            state.bank = bank.step(on * Math.max(run, 0.85 * jog) * clamp(-forwardSpeed * yawRate * config.bank, -config.bankMost, config.bankMost), step)
            state.swirl = swirl.step(on * (1 - 0.75 * gait) * clamp(yawRate * config.swirl, -config.swirlMost, config.swirlMost), step)
            const striding = active * gait * shown
            const weight = Math.abs(state.lean) + Math.abs(state.brake) + Math.abs(state.bank) + Math.abs(state.drive) + Math.abs(state.settle) + Math.abs(state.swirl) + striding
            if (weight * active < 1e-3) return

            for (const [bone, rotation] of saved) rotation.copy(bone.quaternion)
            applied = true
            const stepCount = cycle * 2
            stepIndex = Math.floor(stepCount)
            stepBlend = smoothstep(stepCount - stepIndex, 0, 1)
            const phase = ((cycle % 1) + 1) % 1
            // Torso: lean (shared up the spine), bank, and this stride's extra turn.
            const pitch = active * (state.lean + state.settle + striding * carriage.lean)
            const roll = active * state.bank + striding * (carriage.shoulders + config.drift[0] * drift(4, stepCount))
            const yaw = striding * (carriage.twist + config.wander[1] * wander(1)) * Math.cos(TAU * (phase - phases[0]))
            for (const apply of turnSpine) apply(pitch * share, yaw * share, roll * share)
            // The head takes most of it back, keeping the eyes steady, and
            // wanders a little of its own accord.
            const headPitch = -0.7 * pitch + striding * (carriage.head + config.drift[1] * 0.6 * drift(5, stepCount))
            const headYaw = -0.8 * yaw + striding * config.drift[1] * 2 * drift(6, stepCount)
            const headRoll = -0.6 * roll + striding * carriage.tilt
            turnNeck?.(headPitch * 0.4, headYaw * 0.4, headRoll * 0.4)
            turnHead?.(headPitch * 0.6, headYaw * 0.6, headRoll * 0.6)
            // Arms: pumped harder pushing off, carried as this visitor carries
            // them, and swung on forward by a stop, settling after it.
            const swing = lerp(lerp(config.walkSwing, MUSEUM_AVATAR_JOG.armSwing, jog), MUSEUM_AVATAR_RUN.armSwing, run)
            for (let which = 0; which < turnArms.length; which += 1) {
                const limb = turnArms[which]
                const s = -Math.cos(TAU * (phase - phases[which] - MUSEUM_AVATAR_RUN.armLag))
                const own = carriage.armSwing + (which ? carriage.uneven : -carriage.uneven) + config.wander[0] * wander(2 + which)
                // Mostly behind: a hand pumped higher in front would rise past the head.
                const extra = active * gait * (state.drive * config.drive + shown * own) * swing * s * (s > 0 ? 0.45 : 1)
                // Shoulder flexion is negative pitch about the rig's side axis.
                // A hand in a pocket stays there until its owner runs.
                const free = held?.[which] ? Math.max(run, jog) : 1
                // Turning to the left, the left arm is left in front and the right one behind.
                const trail = active * state.swirl * limb.sign * (which ? 0.85 : 1)
                limb.arm?.(-free * (extra + active * state.brake + trail), 0,
                    free * limb.sign * (active * Math.abs(state.swirl) * config.swirlOut - striding * carriage.armIn))
                // Elbows bend a little more as the arms swing on through a stop.
                limb.forearm?.(-free * (striding * carriage.elbow + active * (state.brake * 0.6 + 0.5 * Math.abs(state.swirl))), 0, 0)
            }
        },
    }
}
