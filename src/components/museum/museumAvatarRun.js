import { AnimationClip, Euler, MathUtils, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three'

const { lerp, smoothstep } = MathUtils
const TAU = Math.PI * 2

// A running gait for the avatars, whose models only carry a walk. It is
// built once per model as an ordinary clip: the rig is posed at many moments
// of two strides (feet on a stride path by IK, arms pumping with the elbows
// and wrists following through, the spine counter-turning in a wave from the
// pelvis up, the head held steady against the bounce) and each bone recorded,
// so a running visitor costs one more clip in the mixer and no per-frame
// solving. Its foot contacts fall at the same moments of the cycle as the
// walk's, so the two blend by speed without the feet fighting. Each model
// runs its own way (museumRunPersonality) and no two of its steps are quite
// alike; museumAvatarRunMotion adds the moment-to-moment dynamics on top.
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
        [0.38, -0.68, 0.33, 0.95],
        [0.53, -0.32, 0.55, 0.65],
        [0.7, 0.13, 0.47, 0.1],
        [0.86, 0.42, 0.16, -0.22],
    ],
    toeOff: 0.68,
    // The ankle sits this far behind and above the ball of the foot (m):
    // pushing off, the heel rises about the ball, which stays put.
    ball: [0.16, 0.11],
    // A foot lands a little on its outer edge and rolls flat (radians).
    landRoll: 0.05,
    // Hips lower and bounce (m), lowest at mid-stance and highest in flight,
    // drift over the standing foot (m) and drop on the swinging side (rad);
    // the torso leans from the hips and the chest turns against the pelvis.
    hipDrop: 0.05,
    bounce: 0.044,
    sway: 0.024,
    pelvisPitch: 0.13,
    pelvisRoll: 0.11,
    lean: [0.11, 0.1, 0.07],
    pelvisTwist: 0.23,
    chestTwist: 0.37,
    // The counter-turn travels up the spine: each bone's share lags the
    // pelvis by this much of a cycle, and the spine bends against the pelvis drop.
    spineLag: [0.02, 0.045, 0.075],
    sideBend: 0.6,
    // Head steadied against the body: share of the lean, turn and roll it
    // takes back (split with the neck), and a small nod lagging the bounce.
    headSteady: [0.8, 0.85, 0.75],
    neckShare: 0.4,
    headNod: 0.03,
    // Shoulder flexion (radians, + forward) about which the arms pump, and
    // how far each way (the forward swing a little higher than the back);
    // the arm trails its leg by `armLag` of a cycle.
    armMiddle: -0.09,
    armSwing: 0.86,
    armReach: 0.06,
    armLag: 0.025,
    // Elbow angle about a right angle (a touch open), closing as the arm comes
    // through and opening behind, a little after the shoulder turns.
    elbow: Math.PI / 2 - 0.12,
    elbowSwing: 0.2,
    elbowLag: 0.07,
    // How far the forearm crosses toward the body: in front, and hardly behind,
    // where the hand passes the hip pocket and not the navel.
    across: [0.15, 0.21],
    // How far out the elbow is carried, for a body as slim as an arm; each body
    // adds what it needs behind (museumRunRoom), with so much to spare (m).
    out: 0.14,
    spare: 0.016,
    // Collarbone drawn forward and lifted with the arm (radians).
    clavicle: [0.15, 0.06],
    // Relaxed wrists: a slight droop that trails the forearm's swing.
    wrist: [0.12, 0.26, 0.12],
    // Hands held as loose fists: each finger joint's curl from the idle's open
    // hand (radians), closing a little more as the arm drives back.
    curl: [0.62, 0.95, 0.45],
    curlPulse: 0.12,
    // Rounded shoulders at the bottom of each step, open again in flight (radians).
    breathe: 0.045,
    // Strides in the baked loop, and samples a stride.
    cycles: 2,
    samples: 32,
})

// The gallery's everyday pace (3.25 m/s) is past where a person can walk: the
// walk clip has to scuttle to keep up. This is the easy jog people break into
// there: a longer stride at a relaxed cadence, soft low knees, the body nearly
// upright and the arms loose and low.
export const MUSEUM_AVATAR_JOG = Object.freeze({
    ...MUSEUM_AVATAR_RUN,
    speed: 3.25,
    cadence: 1.36,
    stance: 0.35,
    land: 0.35,
    swing: [
        [0.46, -0.58, 0.25, 0.86],
        [0.59, -0.27, 0.36, 0.55],
        [0.75, 0.17, 0.25, 0.05],
        [0.89, 0.43, 0.09, -0.24],
    ],
    toeOff: 0.62,
    hipDrop: 0.045,
    bounce: 0.034,
    sway: 0.026,
    pelvisPitch: 0.085,
    pelvisRoll: 0.09,
    lean: [0.06, 0.05, 0.03],
    pelvisTwist: 0.17,
    chestTwist: 0.27,
    spineLag: [0.02, 0.045, 0.08],
    headNod: 0.035,
    armMiddle: -0.1,
    armSwing: 0.52,
    armReach: 0.12,
    armLag: 0.04,
    elbow: Math.PI / 2 + 0.06,
    elbowSwing: 0.34,
    elbowLag: 0.06,
    across: [0.14, 0.2],
    clavicle: [0.1, 0.035],
    wrist: [0.18, 0.3, 0.15],
    curl: [0.42, 0.62, 0.34],
    breathe: 0.03,
})

// Metres a full run cycle covers, and the gait's blend window by speed (m/s):
// a walk up to `from`, a run from `to`.
export const MUSEUM_RUN_CYCLE = MUSEUM_AVATAR_RUN.speed / MUSEUM_AVATAR_RUN.cadence
export const MUSEUM_RUN_BLEND = Object.freeze({ from: 3.7, to: 4.9 })
export const MUSEUM_JOG_CYCLE = MUSEUM_AVATAR_JOG.speed / MUSEUM_AVATAR_JOG.cadence
export const MUSEUM_JOG_BLEND = Object.freeze({ from: 1.9, to: 2.8 })

// How much of the run shows at a speed (before smoothing over time).
export function museumRunWeight(speed) {
    return smoothstep(speed, MUSEUM_RUN_BLEND.from, MUSEUM_RUN_BLEND.to)
}

// How far past a walk a speed is: 0 walking, 1 jogging (or running).
export function museumJogWeight(speed) {
    return smoothstep(speed, MUSEUM_JOG_BLEND.from, MUSEUM_JOG_BLEND.to)
}

// Cycles per second for a gait mixing a walk whose cycle covers `walkCycle`
// metres with a jog by `jog` (0..1) and that with a run by `run`, so a
// planted foot keeps pace with the floor: both the cadence and the stride grow with speed.
export function museumGaitRate(speed, walkCycle, run, slowest = 0, runCycle = MUSEUM_RUN_CYCLE, jog = 0, jogCycle = MUSEUM_JOG_CYCLE) {
    return Math.max(slowest, speed / lerp(lerp(walkCycle, jogCycle, jog), runCycle, run))
}

const SPRING_STEP = 1 / 120

// Spring with velocity: an underdamped one overshoots and settles.
export function createMuseumSpring(stiffness, ratio) {
    const damping = 2 * ratio * Math.sqrt(stiffness)
    const state = { value: 0, speed: 0 }
    return Object.assign(state, {
        step(target, delta) {
            let remaining = Math.min(delta, 0.25)
            while (remaining > 1e-5) {
                const h = Math.min(SPRING_STEP, remaining)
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

// The legs' signed pace (cycles a second, - backwards). It follows `pace` as it
// is, except when the direction changes: then the legs wind down and back up
// the other way over a sixth of a second rather than reversing in a frame.
export function createMuseumPace() {
    let value = 0
    let from = 0
    let turned = 1
    let backward = false
    return (pace, delta) => {
        if (pace < 0 !== backward) {
            backward = pace < 0
            turned = 0
            from = value
        }
        turned = Math.min(1, turned + delta * 6)
        value = lerp(from, pace, smoothstep(turned, 0, 1))
        return value
    }
}

// A small seeded generator (mulberry32).
export function museumRunRandom(seed) {
    let state = (seed >>> 0) || 0x9e3779b9
    return () => {
        state = (state + 0x6d2b79f5) | 0
        let t = Math.imul(state ^ (state >>> 15), 1 | state)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

// How one model runs, from its seed: a longer stride at a lower cadence or
// a shorter, quicker one, how high the knees come and the heels kick, how
// much it bounces and leans, how the arms are carried, and the small
// left-right differences every runner has. Arms only ever narrow, so the
// run keeps inside the walk's collision envelope.
export function museumRunPersonality(seed = 0) {
    const random = museumRunRandom(seed)
    const between = (low, high) => lerp(low, high, random())
    const side = amount => {
        const value = between(-amount, amount)
        return [1 + value, 1 - value]
    }
    return {
        stride: between(0.945, 1.055),
        kneeLift: between(0.8, 1.16),
        heelKick: between(0.72, 1.14),
        // (Nobody bolt upright, with arms that hardly move: that is not running.)
        bounce: between(0.8, 1.6),
        lean: between(0.85, 1.55),
        twist: between(0.85, 1.4),
        armSwing: between(0.84, 1.03),
        // Interior elbow angle offset (radians): - holds the hands higher.
        elbow: between(-0.16, 0.22),
        armWidth: between(0.75, 1),
        narrow: between(0.84, 0.92),
        armSide: side(0.06),
        elbowSide: [between(-0.05, 0.05), between(-0.05, 0.05)],
        liftSide: side(0.035),
        headTilt: between(-0.03, 0.03),
        headPitch: between(-0.03, 0.03),
        // Stride to stride: how much the arms, twist, bounce and knee lift
        // wander over the baked loop, and where each wave starts.
        variation: between(0.04, 0.08),
        waves: [random(), random(), random(), random()].map(value => value * TAU),
        stepLift: [[between(-1, 1), between(-1, 1)], [between(-1, 1), between(-1, 1)]],
    }
}

// The stride path for a personality: its cycle length and cadence at the
// baked speed, where the foot lands and the swing's knots.
export function museumRunGait({ stride = 1, kneeLift = 1, heelKick = 1 } = {}, config = MUSEUM_AVATAR_RUN) {
    const { stance, land, swing, speed, toeOff, ball } = config
    const usual = speed / config.cadence
    const cycle = usual * stride
    const cadence = speed / cycle
    const gait = { stance, speed, cadence, cycle, toeOff, ball,
        // A longer stride lands further ahead, keeping the stance centred under the hips.
        land: land + (cycle - usual) * stance / 2 }
    const step = 0.06
    const slope = -speed / cadence
    const lifts = [heelKick, (heelKick + kneeLift) / 2, kneeLift, kneeLift]
    gait.knots = [[stance - step, ...planted(gait, stance - step, [0, 0, 0])], [stance, ...planted(gait, stance, [0, 0, 0])],
        ...swing.map(([p, forward, height, pitch], index) => [p, forward * Math.min(1, stride), height * lifts[index], pitch]),
        [1, gait.land, 0, -0.05], [1 + step, gait.land + slope * step, 0, -0.05]]
    return gait
}

// Planted: carried back at the floor's speed, rolling up onto the ball of the foot at the end.
function planted(gait, p, out) {
    const { stance, land, toeOff, speed, cadence, ball: [back, up] } = gait
    const t = p / stance
    const pitch = t < 0.4 ? lerp(-0.05, 0, t / 0.4) : lerp(0, toeOff, smoothstep(t, 0.4, 1))
    const angle = Math.atan2(up, back) + Math.max(0, pitch)
    const length = Math.hypot(back, up)
    out[0] = land - speed * stance / cadence * t + back - length * Math.cos(angle)
    out[1] = length * Math.sin(angle) - up
    out[2] = pitch
    return out
}

const DEFAULT_GAIT = museumRunGait()

// Ankle path relative to its hip for a foot `psi` (0..1) after its own
// touchdown: [forward (m), height above the floor (m), toes-down pitch].
// `lift` raises (or lowers) this one swing, easing in and out of the floor.
export function museumRunFoot(psi, out = [0, 0, 0], gait = DEFAULT_GAIT, lift = 1) {
    const p = ((psi % 1) + 1) % 1
    if (p <= gait.stance) return planted(gait, p, out)
    // Swinging: a cubic Hermite through the knots, tangents from neighbours.
    const knots = gait.knots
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
    if (lift !== 1) out[1] *= 1 + (lift - 1) * Math.sin(Math.PI * (p - gait.stance) / (1 - gait.stance))
    return out
}

// The arm's pump for one side at phase `local` (radians after its own foot
// lands, already lagged): shoulder flexion, interior elbow angle, how far the
// forearm crosses in (share of its length) and the wrist's droop.
export function museumRunArm(local, { swing, elbow = 0, width = 1 } = {}, out = [0, 0, 0, 0], config = MUSEUM_AVATAR_RUN) {
    // -1 with the arm back (its own foot landing), +1 through in front.
    const s = -Math.cos(local)
    out[0] = config.armMiddle + (swing ?? config.armSwing) * s * (1 + config.armReach * s)
    out[1] = config.elbow + elbow + config.elbowSwing * Math.cos(local - TAU * config.elbowLag)
    out[2] = width * (config.across[0] + config.across[1] * s)
    out[3] = config.wrist[0] + config.wrist[1] * Math.sin(local - TAU * config.wrist[2])
    return out
}

// Behind, an arm goes out as well as back: share of the room its body needs, by
// how far through the swing it is (-1 back, +1 in front).
export function museumRunRoom(s) {
    return 0.12 + 0.88 * smoothstep(-s, -0.75, 0.45)
}

const built = new Map([[MUSEUM_AVATAR_RUN, new WeakMap()], [MUSEUM_AVATAR_JOG, new WeakMap()]])

function jointTurn(pose, bone) {
    if (!bone) return () => {}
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
// `contacts` (seconds into the walk), running as the model's `seed` has it.
// `character`'s own way of running, if it has one (MUSEUM_WALKERS), goes before
// the seed's. `floor` and `standScale` as in the avatar rig. Leaves the mixer as it found
// it. `config` is the gait: the run or the jog. Returns the clip, how many
// strides it holds and the metres one covers.
export function museumRunClip(model) {
    const making = makeMuseumRunClip(model)
    let step = making.next()
    while (!step.done) step = making.next()
    return step.value
}

// The same a slice at a time.
export function* makeMuseumRunClip({ scene, mixer, idle, walk, bones, pose, floor, standScale, contacts, seed = 0, character = null, config = MUSEUM_AVATAR_RUN, guard = null }) {
    const source = walk.getClip()
    const known = built.get(config)
    if (known.has(source)) return known.get(source)
    const traits = { ...museumRunPersonality(seed), ...character?.run }
    const gait = museumRunGait(traits, config)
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
    const legs = ['Left', 'Right'].map(side => ({ thigh: bones[side + 'UpLeg'], knee: bones[side + 'Leg'], foot: bones[side + 'Foot'] }))
    const flat = legs.map(leg => pose.orientation(leg.foot))
    const ankleHeight = legs.reduce((sum, leg) => sum + pose.position(leg.foot).y, 0) / 2 - floor
    // Feet land on lines under the hips as they stand, not as they sway.
    const footX = legs.map(leg => pose.position(leg.thigh).x * traits.narrow)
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
            lower: pose.position(hand).distanceTo(pose.position(forearm)),
            turnClavicle: jointTurn(pose, bones[side + 'Shoulder']), turnHand: jointTurn(pose, hand) }
    })
    // Fingers curl about the line across the knuckles, from the open hand they idle in.
    const digits = arms.map(({ sign }, which) => {
        const side = ['Left', 'Right'][which]
        const joints = ['Index', 'Middle', 'Ring', 'Pinky'].map(finger => [1, 2, 3].map(joint => bones[side + 'Hand' + finger + joint]))
        if (joints.flat().some(bone => !bone)) return []
        const across = pose.position(joints[0][0]).sub(pose.position(joints[3][0])).normalize()
        return joints.flatMap(digit => digit.map((bone, joint) => ({ bone, joint, sign, rest: bone.quaternion.clone(),
            axis: across.clone().applyQuaternion(pose.orientation(bone).invert()) })))
    })
    const turnPelvis = jointTurn(pose, hips)
    const turnSpine = [bones.Spine, bones.Spine1, bones.Spine2].map(bone => jointTurn(pose, bone))
    const turnNeck = jointTurn(pose, bones.Neck)
    const turnHead = jointTurn(pose, bones.Head)

    // The walk's tracks name every bone it moves; the run records the same.
    idle.setEffectiveWeight(0)
    walk.setEffectiveWeight(1)
    const tracked = source.tracks.filter(track => track.name.endsWith('.quaternion'))
        .map(track => ({ name: track.name, bone: scene.getObjectByName(track.name.slice(0, -'.quaternion'.length)), values: [] }))
        .filter(entry => entry.bone)
    const moved = new Set(tracked.map(entry => entry.bone))
    for (const { bone } of digits.flat()) if (!moved.has(bone)) tracked.push({ name: `${bone.name}.quaternion`, bone, values: [] })
    const hipsTrack = source.tracks.find(track => /Hips\.position$/.test(track.name))
    const hipsValues = []
    const times = []
    const foot = [0, 0, 0]
    const pump = [0, 0, 0, 0]
    const ankle = new Vector3()
    const shoulder = new Vector3()
    const target = new Vector3()
    const bend = new Vector3()
    const upper = new Vector3()
    const lower = new Vector3()
    const offset = new Vector3()
    const turn = new Quaternion()
    const roll = new Quaternion()
    const sole = new Quaternion()
    const side = new Vector3(1, 0, 0)
    const ahead = new Vector3(0, 0, 1)
    // The walk's own hips, centred: the run keeps its gentle side-to-side.
    const meanHips = new Vector3()
    if (hipsTrack) {
        const { values } = hipsTrack
        for (let index = 0; index < values.length; index += 3) meanHips.x += values[index] * 3 / values.length
        meanHips.y = restHips.y
        meanHips.z = restHips.z
    } else meanHips.copy(restHips)

    const leanTotal = (config.pelvisPitch + config.lean[0] + config.lean[1] + config.lean[2]) * traits.lean
    const twist = (config.chestTwist + config.pelvisTwist) * traits.twist
    const count = config.cycles * config.samples
    // `loop`: strides into the loop (0..cycles).
    function poseAt(loop) {
        // Phase within the stride (0..1).
        const phase = loop % 1
        walk.time = phase * walkDuration
        mixer.update(0)
        // Slow waves over the loop: no stride repeats the one before exactly.
        const wave = k => 1 + traits.variation * Math.sin(Math.PI * loop + traits.waves[k])
        const from = TAU * (phase - phases[0])
        const stride = Math.cos(from)
        // Pelvis: lower, bouncing on each step, tipped forward, turned with
        // the leading leg, dropping on the swinging side and drifting over the standing foot.
        const midStance = from - Math.PI * config.stance
        const bob = -Math.cos(2 * midStance)
        const over = Math.cos(midStance)
        offset.set(config.sway * over * metres / unit, (-config.hipDrop + config.bounce * traits.bounce * wave(2) * bob) * metres / unit, 0)
            .applyQuaternion(toParent)
        hips.position.set(lerp(meanHips.x, hips.position.x, 0.5), meanHips.y, meanHips.z).add(offset)
        const pelvisYaw = -config.pelvisTwist * traits.twist * stride
        const pelvisRoll = config.pelvisRoll * over
        turnPelvis(config.pelvisPitch * traits.lean, pelvisYaw, pelvisRoll)
        // The chest leans on and turns back against the pelvis in a wave up
        // the spine, bending away from the dropping hip.
        let spineYaw = 0
        let spineRoll = 0
        turnSpine.forEach((apply, bone) => {
            const yaw = twist * wave(1) * Math.cos(from - TAU * config.spineLag[bone]) / 3
            const bendBack = -config.sideBend * config.pelvisRoll * Math.cos(midStance - TAU * config.spineLag[bone]) / 3
            spineYaw += yaw
            spineRoll += bendBack
            apply(config.lean[bone] * traits.lean - config.breathe * bob / 3, yaw, bendBack)
        })
        // The head keeps its eyes level and forward, nodding a touch after each landing.
        const [steadyPitch, steadyYaw, steadyRoll] = config.headSteady
        const headPitch = -leanTotal * steadyPitch + config.breathe * bob + traits.headPitch + config.headNod * Math.cos(2 * midStance - 1.1)
        const headYaw = -(pelvisYaw + spineYaw) * steadyYaw
        const headRoll = -(pelvisRoll + spineRoll) * steadyRoll + traits.headTilt
        turnNeck(headPitch * config.neckShare, headYaw * config.neckShare, headRoll * config.neckShare)
        turnHead(headPitch * (1 - config.neckShare), headYaw * (1 - config.neckShare), headRoll * (1 - config.neckShare))
        legs.forEach((leg, which) => {
            const psi = loop - phases[which]
            const step = ((Math.floor(psi) % config.cycles) + config.cycles) % config.cycles
            const lift = traits.liftSide[which] * (1 + traits.variation * traits.stepLift[which][step])
            museumRunFoot(psi, foot, gait, lift)
            pose.position(leg.thigh, ankle)
            ankle.x = footX[which]
            ankle.y = floor + ankleHeight + foot[1] * metres
            ankle.z += foot[0] * metres
            bend.set(Math.sign(ankle.x) * 0.1, 0, 1)
            pose.bendLimb(leg.thigh, leg.knee, leg.foot, ankle, bend)
            // Toes down by the path's pitch; landing on the outer edge, rolling flat.
            const p = ((psi % 1) + 1) % 1
            const edge = p <= gait.stance ? -Math.sign(footX[which]) * config.landRoll * (1 - smoothstep(p / gait.stance, 0, 0.35)) : 0
            sole.copy(flat[which]).premultiply(turn.setFromAxisAngle(side, foot[2])).premultiply(roll.setFromAxisAngle(ahead, edge))
            pose.setOrientation(leg.foot, sole)
        })
        arms.forEach((limb, which) => {
            // Each arm swings against its own leg, a moment behind it: back as that foot lands.
            const local = TAU * (loop - phases[which] - config.armLag)
            museumRunArm(local, { swing: config.armSwing * traits.armSwing * traits.armSide[which] * wave(0),
                elbow: traits.elbow + traits.elbowSide[which], width: traits.armWidth }, pump, config)
            const [flex, elbow, across, wrist] = pump
            const s = -Math.cos(local)
            // The collarbone comes forward and up with the arm.
            limb.turnClavicle(0, -limb.sign * config.clavicle[0] * s, limb.sign * config.clavicle[1] * Math.max(0, s))
            // Out behind by the room this body takes, the shoulder turning with it.
            const room = limb.room * museumRunRoom(s)
            upper.set(limb.sign * (config.out * traits.armWidth + room), -Math.cos(flex), Math.sin(flex)).normalize()
            // The forearm at the elbow's angle, forward and a little across the body.
            lower.set(0, upper.z, -upper.y).applyAxisAngle(side, elbow - Math.PI / 2)
            lower.x = -limb.sign * (across - 0.75 * room)
            lower.normalize()
            pose.position(limb.arm, shoulder)
            target.copy(shoulder).addScaledVector(upper, limb.upper).addScaledVector(lower, limb.lower * 0.98)
            bend.copy(upper).sub(lower).setX(limb.sign * 0.4)
            pose.bendLimb(limb.arm, limb.forearm, limb.hand, target, bend)
            limb.turnHand(wrist, 0, -limb.sign * 0.5 * wrist)
            for (const { bone, joint, sign, rest, axis } of digits[which]) {
                bone.quaternion.copy(rest).multiply(turn.setFromAxisAngle(axis, -sign * config.curl[joint] * (1 - config.curlPulse * s)))
            }
        })
    }
    // How far out this body wants its arms behind: found on itself, a stride at a time.
    const depths = [0, 0]
    for (const limb of arms) limb.room = 0
    for (let pass = 0; guard?.available && pass < 3; pass += 1) {
        const deepest = [-Infinity, -Infinity]
        for (let index = 0; index < 10; index += 1) {
            if (index % 5 === 4) yield
            poseAt(index / 10)
            guard.depths(depths)
            depths.forEach((depth, which) => { deepest[which] = Math.max(deepest[which], depth) })
        }
        arms.forEach((limb, which) => {
            const reach = (limb.upper + 0.75 * limb.lower) * standScale
            limb.room = Math.min(0.62, Math.max(0, limb.room + 0.85 * (deepest[which] + config.spare) / reach))
        })
    }
    for (let index = 0; index <= count; index += 1) {
        if (index % 24 === 23) yield
        times.push(index / config.samples / gait.cadence)
        poseAt(index / config.samples)
        for (const entry of tracked) entry.values.push(...entry.bone.quaternion.toArray())
        hipsValues.push(hips.position.x, hips.position.y, hips.position.z)
    }

    digits.flat().forEach(({ bone, rest }) => bone.quaternion.copy(rest))
    walk.time = walkTime
    idle.setEffectiveWeight(weights[0])
    walk.setEffectiveWeight(weights[1])
    mixer.update(0)
    const tracks = tracked.map(entry => new QuaternionKeyframeTrack(entry.name, times, entry.values))
    if (hipsTrack) tracks.push(new VectorKeyframeTrack(hipsTrack.name, times, hipsValues))
    const result = { clip: new AnimationClip(config === MUSEUM_AVATAR_JOG ? 'Jog' : 'Run', config.cycles / gait.cadence, tracks), cycles: config.cycles, cycle: gait.cycle, traits, room: arms.map(limb => limb.room) }
    known.set(source, result)
    return result
}
