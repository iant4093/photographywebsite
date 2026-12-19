import { AnimationClip, Euler, MathUtils, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three'

const { lerp, smoothstep } = MathUtils

// A running gait for the avatars, whose models only carry a walk. It is
// built once per model as an ordinary clip: the rig is posed at a few dozen
// moments of the cycle (feet on a stride path by IK, arms pumping, torso
// leaning and counter-turning, hips bouncing) and each bone recorded, so a
// running visitor costs one more clip in the mixer and no per-frame solving.
// Its foot contacts fall at the same moments of the cycle as the walk's, so
// the two blend by speed without the feet fighting.
export const MUSEUM_AVATAR_RUN = Object.freeze({
    // The sprint it is built for (m/s) and its cadence (full cycles, two
    // steps, per second): one cycle covers speed / cadence metres.
    speed: 5.3,
    cadence: 1.55,
    // Share of a cycle each foot is on the floor; both are off between.
    stance: 0.26,
    // Where the ankle lands ahead of the hip (m); it leaves the floor the
    // stance's travel behind (speed * stance / cadence).
    land: 0.3,
    // The swing (phase after touchdown, ankle forward of the hip and height
    // above the floor, m, toes-down pitch): heel kicked up behind, knee
    // driven up in front, the leg reaching out and pawing back to land.
    swing: [
        [0.38, -0.66, 0.26, 0.8],
        [0.53, -0.3, 0.44, 0.5],
        [0.7, 0.12, 0.4, 0.05],
        [0.86, 0.42, 0.16, -0.22],
    ],
    toeOff: 0.55,
    // The ankle sits this far behind and above the ball of the foot (m):
    // pushing off, the heel rises about the ball, which stays put.
    ball: [0.16, 0.11],
    // Hips lower and bounce (m), lowest at mid-stance and highest in flight;
    // the torso leans from the hips and the chest turns against the pelvis.
    hipDrop: 0.05,
    bounce: 0.022,
    pelvisPitch: 0.07,
    lean: [0.07, 0.06, 0.05],
    pelvisTwist: 0.13,
    chestTwist: 0.17,
    // Shoulder flexion (radians, + forward) about which the arms pump, and
    // how far each way; elbows held at about a right angle.
    armMiddle: 0.12,
    armSwing: 0.68,
    elbow: Math.PI / 2,
})

// Metres a full run cycle covers, and the gait's blend window by speed (m/s):
// a walk up to `from`, a run from `to`.
export const MUSEUM_RUN_CYCLE = MUSEUM_AVATAR_RUN.speed / MUSEUM_AVATAR_RUN.cadence
export const MUSEUM_RUN_BLEND = Object.freeze({ from: 3.7, to: 4.9 })

// How much of the run shows at a speed (before smoothing over time).
export function museumRunWeight(speed) {
    return smoothstep(speed, MUSEUM_RUN_BLEND.from, MUSEUM_RUN_BLEND.to)
}

// Cycles per second for a gait mixing a walk whose cycle covers `walkCycle`
// metres with the run by `run` (0..1), so a planted foot keeps pace with the
// floor: both the cadence and the stride grow with speed.
export function museumGaitRate(speed, walkCycle, run, slowest = 0) {
    return Math.max(slowest, speed / lerp(walkCycle, MUSEUM_RUN_CYCLE, run))
}

// Planted: carried back at the floor's speed, rolling up onto the ball of the foot at the end.
function planted(p, out) {
    const { stance, land, toeOff, speed, cadence, ball: [back, up] } = MUSEUM_AVATAR_RUN
    const t = p / stance
    const pitch = t < 0.4 ? lerp(-0.05, 0, t / 0.4) : lerp(0, toeOff, smoothstep(t, 0.4, 1))
    const angle = Math.atan2(up, back) + Math.max(0, pitch)
    const length = Math.hypot(back, up)
    out[0] = land - speed * stance / cadence * t + back - length * Math.cos(angle)
    out[1] = length * Math.sin(angle) - up
    out[2] = pitch
    return out
}

const knots = (() => {
    const { stance, land, swing, speed, cadence } = MUSEUM_AVATAR_RUN
    // Ahead of and after the swing: points on the stance path, so the swing
    // leaves and meets the floor at the stance's own speed.
    const step = 0.06
    const slope = -speed / cadence
    return [[stance - step, ...planted(stance - step, [0, 0, 0])], [stance, ...planted(stance, [0, 0, 0])], ...swing,
        [1, land, 0, -0.05], [1 + step, land + slope * step, 0, -0.05]]
})()

// Ankle path relative to its hip for a foot `psi` (0..1) after its own
// touchdown: [forward (m), height above the floor (m), toes-down pitch].
export function museumRunFoot(psi, out = [0, 0, 0]) {
    const p = ((psi % 1) + 1) % 1
    if (p <= MUSEUM_AVATAR_RUN.stance) return planted(p, out)
    // Swinging: a cubic Hermite through the knots, tangents from neighbours.
    let i = 1
    while (knots[i + 1][0] < p) i += 1
    const [a, b] = [knots[i], knots[i + 1]]
    const h = b[0] - a[0]
    const t = (p - a[0]) / h
    const t2 = t * t
    const t3 = t2 * t
    const h00 = 2 * t3 - 3 * t2 + 1
    const h10 = t3 - 2 * t2 + t
    const h01 = -2 * t3 + 3 * t2
    const h11 = t3 - t2
    for (let k = 1; k <= 3; k += 1) {
        const ma = (b[k] - knots[i - 1][k]) / (b[0] - knots[i - 1][0])
        const mb = (knots[i + 2][k] - a[k]) / (knots[i + 2][0] - a[0])
        out[k - 1] = h00 * a[k] + h10 * h * ma + h01 * b[k] + h11 * h * mb
    }
    return out
}

const SAMPLES = 32
const built = new WeakMap()

function jointTurn(pose, bone) {
    const rest = pose.orientation(bone)
    const inverse = rest.clone().invert()
    const offset = new Quaternion()
    const euler = new Euler(0, 0, 0, 'YXZ')
    return (pitch, yaw = 0, roll = 0) => {
        offset.setFromEuler(euler.set(pitch, yaw, roll)).premultiply(inverse).multiply(rest)
        bone.quaternion.multiply(offset)
    }
}

// Builds (once per model) the run clip for a rig whose walk is `walk` (an
// action in `mixer`, with `idle`), its left and right foot contacts at
// `contacts` (seconds into the walk). `floor` and `standScale` as in the
// avatar rig. Leaves the mixer as it found it.
export function museumRunClip({ scene, mixer, idle, walk, bones, pose, floor, standScale, contacts }) {
    const source = walk.getClip()
    if (built.has(source)) return built.get(source)
    const config = MUSEUM_AVATAR_RUN
    const metres = 1 / standScale
    const walkDuration = source.duration
    const phases = contacts.map(time => time / walkDuration)
    const hips = bones.Hips
    const weights = [idle.getEffectiveWeight(), walk.getEffectiveWeight()]
    const walkTime = walk.time

    // Feet flat as they stand in the idle, and how high the ankles are then.
    idle.setEffectiveWeight(1)
    walk.setEffectiveWeight(0)
    mixer.update(0)
    pose.refresh()
    const legs = ['Left', 'Right'].map(side => ({ thigh: bones[side + 'UpLeg'], knee: bones[side + 'Leg'], foot: bones[side + 'Foot'] }))
    const flat = legs.map(leg => pose.orientation(leg.foot))
    const ankleHeight = legs.reduce((sum, leg) => sum + pose.position(leg.foot).y, 0) / 2 - floor
    const restHips = hips.position.clone()
    // Hips travel in their parent's units, which may be scaled (as in museumAvatarCrouch).
    const toParent = pose.orientation(hips.parent).invert()
    const lowered = pose.position(hips)
    hips.position.y += 1
    const unit = pose.position(hips).distanceTo(lowered) || 1
    hips.position.copy(restHips)
    const arms = ['Left', 'Right'].map(side => {
        const arm = bones[side + 'Arm']
        const forearm = bones[side + 'ForeArm']
        const hand = bones[side + 'Hand']
        const sign = Math.sign(pose.position(arm).x) || 1
        return { arm, forearm, hand, sign, upper: pose.position(forearm).distanceTo(pose.position(arm)),
            lower: pose.position(hand).distanceTo(pose.position(forearm)) }
    })
    const turnPelvis = jointTurn(pose, hips)
    const turnSpine = [bones.Spine, bones.Spine1, bones.Spine2].map(bone => jointTurn(pose, bone))
    const turnHead = jointTurn(pose, bones.Head)

    // The walk's tracks name every bone it moves; the run records the same.
    idle.setEffectiveWeight(0)
    walk.setEffectiveWeight(1)
    const tracked = source.tracks.filter(track => track.name.endsWith('.quaternion'))
        .map(track => ({ name: track.name, bone: scene.getObjectByName(track.name.slice(0, -'.quaternion'.length)), values: [] }))
        .filter(entry => entry.bone)
    const hipsTrack = source.tracks.find(track => /Hips\.position$/.test(track.name))
    const hipsValues = []
    const times = []
    const foot = [0, 0, 0]
    const ankle = new Vector3()
    const shoulder = new Vector3()
    const target = new Vector3()
    const bend = new Vector3()
    const upper = new Vector3()
    const lower = new Vector3()
    const offset = new Vector3()
    const turn = new Quaternion()
    const sole = new Quaternion()
    const side = new Vector3(1, 0, 0)
    // The walk's own hips, centred: the run keeps its gentle side-to-side.
    const meanHips = new Vector3()
    if (hipsTrack) {
        const { values } = hipsTrack
        for (let index = 0; index < values.length; index += 3) meanHips.x += values[index] * 3 / values.length
        meanHips.y = restHips.y
        meanHips.z = restHips.z
    } else meanHips.copy(restHips)

    for (let index = 0; index <= SAMPLES; index += 1) {
        const phase = index / SAMPLES
        times.push(phase / config.cadence)
        walk.time = phase * walkDuration
        mixer.update(0)
        // Pelvis: lower, bouncing on each step, tipped forward and turned with the leading leg.
        const stride = Math.cos(2 * Math.PI * (phase - phases[0]))
        const bob = -Math.cos(4 * Math.PI * (phase - phases[0] - config.stance / 2))
        offset.set(0, (-config.hipDrop + config.bounce * bob) * metres / unit, 0).applyQuaternion(toParent)
        hips.position.set(lerp(meanHips.x, hips.position.x, 0.5), meanHips.y, meanHips.z).add(offset)
        turnPelvis(config.pelvisPitch, -config.pelvisTwist * stride)
        // Chest leans on and turns back against the pelvis; the head stays level and forward.
        turnSpine.forEach((apply, bone) => apply(config.lean[bone], (config.chestTwist + config.pelvisTwist) * stride / 3))
        turnHead(-(config.pelvisPitch + config.lean[0] + config.lean[1] + config.lean[2]) * 0.8, -config.chestTwist * stride * 0.6)
        pose.refresh()
        legs.forEach((leg, which) => {
            museumRunFoot(phase - phases[which], foot)
            pose.position(leg.thigh, ankle)
            ankle.x *= 0.9
            ankle.y = floor + ankleHeight + foot[1] * metres
            ankle.z += foot[0] * metres
            bend.set(Math.sign(ankle.x) * 0.1, 0, 1)
            pose.bendLimb(leg.thigh, leg.knee, leg.foot, ankle, bend)
            pose.setOrientation(leg.foot, sole.copy(flat[which]).premultiply(turn.setFromAxisAngle(side, foot[2])))
        })
        arms.forEach((limb, which) => {
            // Each arm swings against its own leg: back as that foot lands.
            const swing = config.armMiddle - config.armSwing * Math.cos(2 * Math.PI * (phase - phases[which]))
            upper.set(limb.sign * 0.14, -Math.cos(swing), Math.sin(swing)).normalize()
            // The forearm a right angle on, forward and a little across the body.
            lower.set(0, upper.z, -upper.y).applyAxisAngle(side, config.elbow - Math.PI / 2)
            lower.x = -limb.sign * 0.22
            lower.normalize()
            pose.position(limb.arm, shoulder)
            target.copy(shoulder).addScaledVector(upper, limb.upper).addScaledVector(lower, limb.lower * 0.98)
            bend.copy(upper).sub(lower).setX(limb.sign * 0.4)
            pose.bendLimb(limb.arm, limb.forearm, limb.hand, target, bend)
        })
        for (const entry of tracked) entry.values.push(...entry.bone.quaternion.toArray())
        hipsValues.push(hips.position.x, hips.position.y, hips.position.z)
    }

    walk.time = walkTime
    idle.setEffectiveWeight(weights[0])
    walk.setEffectiveWeight(weights[1])
    mixer.update(0)
    const tracks = tracked.map(entry => new QuaternionKeyframeTrack(entry.name, times, entry.values))
    if (hipsTrack) tracks.push(new VectorKeyframeTrack(hipsTrack.name, times, hipsValues))
    const clip = new AnimationClip('Run', 1 / config.cadence, tracks)
    built.set(source, clip)
    return clip
}
