import { Euler, MathUtils, Quaternion } from 'three'
import { MUSEUM_AVATAR_RUN, museumRunRandom } from './museumAvatarRun'

const { clamp, damp, lerp, smoothstep } = MathUtils
const TAU = Math.PI * 2
const STEP = 1 / 120

// Live dynamics over the walk and run clips, for the player's own avatar and
// for other visitors (who replay from their networked position and speed):
// the body pushes off into a sprint and pumps its arms harder, leans with
// acceleration and settles back when it stops, the arms swinging on through
// and coming to rest, and the torso banks into turns. Each visitor carries
// the gait a little differently, and no two strides are quite the same. A
// few bone offsets a frame, no solving.
export const MUSEUM_AVATAR_RUN_MOTION = Object.freeze({
    // Torso lean (radians) per m/s² of change in speed, most forward and back.
    lean: 0.012,
    leanForward: 0.1,
    leanBack: 0.06,
    // Extra arm pump (share of the run's swing) while speeding up, at most.
    drive: 0.25,
    driveAt: 12,
    // Arms swung on forward (radians) per m/s² of braking, at most.
    brake: 0.022,
    brakeMost: 0.2,
    // Torso bank into a turn (radians per m/s · rad/s), at most.
    bank: 0.02,
    bankMost: 0.09,
    // Stride to stride: how far the arm swing and the chest turn wander.
    wander: [0.12, 0.05],
})

// Spring with velocity: an underdamped one overshoots and settles.
function spring(stiffness, ratio) {
    const damping = 2 * ratio * Math.sqrt(stiffness)
    const state = { value: 0, speed: 0 }
    return Object.assign(state, {
        step(target, delta) {
            let remaining = Math.min(delta, 0.25)
            while (remaining > 1e-5) {
                const h = Math.min(STEP, remaining)
                remaining -= h
                state.speed += (stiffness * (target - state.value) - damping * state.speed) * h
                state.value += state.speed * h
            }
            return state.value
        },
        reset() {
            state.value = 0
            state.speed = 0
        },
    })
}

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
        lean: between(-0.015, 0.035),
        elbow: between(-0.06, 0.06),
        armIn: between(0, 0.05),
        armSwing: between(-0.08, 0.1),
        head: between(-0.03, 0.03),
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
export function createMuseumAvatarRunMotion(pose, bones, { seed = 0, phases = [0, 0.5] } = {}) {
    const config = MUSEUM_AVATAR_RUN_MOTION
    const carriage = museumRunCarriage(seed)
    const spine = [bones.Spine, bones.Spine1, bones.Spine2]
    const arms = ['Left', 'Right'].map(side => ({ arm: bones[side + 'Arm'], forearm: bones[side + 'ForeArm'] }))
    const touched = [...spine, bones.Neck, bones.Head, ...arms.flatMap(limb => [limb.arm, limb.forearm])].filter(Boolean)
    const saved = touched.map(bone => [bone, new Quaternion()])
    const turnSpine = spine.map(bone => jointTurn(pose, bone))
    const turnHead = jointTurn(pose, bones.Head)
    const turnNeck = jointTurn(pose, bones.Neck)
    const turnArms = arms.map(limb => ({ arm: jointTurn(pose, limb.arm), forearm: jointTurn(pose, limb.forearm),
        sign: Math.sign(limb.arm ? pose.position(limb.arm).x : 1) || 1 }))
    const lean = spring(60, 0.45)
    const brake = spring(55, 0.32)
    const bank = spring(70, 0.55)
    const drive = spring(90, 0.8)
    const state = { lean: 0, brake: 0, bank: 0, drive: 0, acceleration: 0 }
    let speed = null
    let acceleration = 0
    let active = 0
    let applied = false

    return {
        state,
        carriage,
        reset() {
            speed = null
            acceleration = 0
            active = 0
            ;[lean, brake, bank, drive].forEach(item => item.reset())
        },
        clear() {
            if (!applied) return
            saved.forEach(([bone, rotation]) => bone.quaternion.copy(rotation))
            applied = false
        },
        // `gait` is how much of the body is walking or running, `run` how much
        // of that is the run, `cycle` the stride's running count (cycles,
        // fractional), `forwardSpeed` and `yawRate` from museumAvatarLocomotion.
        update(delta, { speed: target = 0, gait = 0, run = 0, cycle = 0, forwardSpeed = 0, yawRate = 0, enabled = true }) {
            if (!(delta > 0)) return
            const step = Math.min(delta, 0.25)
            if (speed == null) speed = target
            const before = speed
            // Networked speeds arrive in steps: smooth before differentiating.
            speed = damp(speed, target, 10, step)
            acceleration = damp(acceleration, clamp((speed - before) / step, -20, 20), 8, step)
            state.acceleration = acceleration
            active = damp(active, enabled ? 1 : 0, 12, step)
            const on = enabled ? 1 : 0
            state.lean = lean.step(on * gait * clamp(acceleration * config.lean, -config.leanBack, config.leanForward), step)
            state.brake = brake.step(on * clamp(-acceleration * config.brake, 0, config.brakeMost), step)
            state.drive = drive.step(on * gait * clamp(acceleration / config.driveAt, 0, 1), step)
            state.bank = bank.step(on * run * clamp(-forwardSpeed * yawRate * config.bank, -config.bankMost, config.bankMost), step)
            const running = active * gait * run
            const weight = Math.abs(state.lean) + Math.abs(state.brake) + Math.abs(state.bank) + Math.abs(state.drive) + running
            if (weight * active < 1e-3) return

            saved.forEach(([bone, rotation]) => rotation.copy(bone.quaternion))
            applied = true
            // Stride to stride: each step eases toward its own small differences.
            const stepCount = cycle * 2
            const index = Math.floor(stepCount)
            const blend = smoothstep(stepCount - index, 0, 1)
            const wander = channel => lerp(jitter(carriage.noise, index, channel), jitter(carriage.noise, index + 1, channel), blend)
            const phase = ((cycle % 1) + 1) % 1
            // Torso: lean (shared up the spine), bank, and this stride's extra turn.
            const pitch = active * (state.lean + running * carriage.lean)
            const roll = active * state.bank
            const yaw = running * config.wander[1] * wander(1) * Math.cos(TAU * (phase - phases[0]))
            turnSpine.forEach(apply => apply?.(pitch / 3, yaw / 3, roll / 3))
            // The head takes most of it back, keeping the eyes steady.
            const headPitch = -0.7 * pitch + running * carriage.head
            turnNeck?.(headPitch * 0.4, -0.8 * yaw * 0.4, -0.6 * roll * 0.4)
            turnHead?.(headPitch * 0.6, -0.8 * yaw * 0.6, -0.6 * roll * 0.6)
            // Arms: pumped harder pushing off, carried as this visitor carries
            // them, and swung on forward by a stop, settling after it.
            const swing = MUSEUM_AVATAR_RUN.armSwing
            turnArms.forEach((limb, which) => {
                const s = -Math.cos(TAU * (phase - phases[which] - MUSEUM_AVATAR_RUN.armLag))
                // Mostly behind: a hand pumped higher in front would rise past the head.
                const extra = active * gait * (state.drive * config.drive + run * (carriage.armSwing + config.wander[0] * wander(2 + which)))
                    * swing * s * (s > 0 ? 0.45 : 1)
                // Shoulder flexion is negative pitch about the rig's side axis.
                limb.arm?.(-(extra + active * state.brake), 0, -limb.sign * running * carriage.armIn)
                // Elbows bend a little more as the arms swing on through a stop.
                limb.forearm?.(-(running * carriage.elbow + active * state.brake * 0.6), 0, 0)
            })
        },
    }
}
