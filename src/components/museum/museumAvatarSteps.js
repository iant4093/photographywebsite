import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'

const { clamp, damp, lerp, smoothstep, smootherstep } = MathUtils

// Feet that stay where they were put. A visitor who stops, turns on the spot
// or shuffles used to skate: the idle pose simply turned and slid under them.
// Here each shoe keeps its place on the floor until the body has moved too far
// for it, then lifts and steps there, one foot at a time, with the weight
// going over the other leg.
export const MUSEUM_AVATAR_STEPS = Object.freeze({
    // How far (m) and how much turned (radians) a planted foot may be from
    // where the pose wants it: while moving, and once things have settled.
    slack: [0.13, 0.5],
    settledSlack: [0.03, 0.12],
    settleAfter: 0.3,
    // A step takes this long (s), quicker when the body is getting away.
    duration: 0.36,
    quickest: 0.19,
    // Lift of the ankle (m), the heel peeling off first and the toes up to land (radians).
    lift: 0.055,
    heelOff: 0.5,
    toeUp: 0.16,
    // The hips go over the standing foot (m) and dip into the step.
    shift: 0.034,
    dip: 0.012,
    // Beyond this a foot is let go of altogether (a teleport, a shove).
    lost: 0.75,
})

const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle))

// `standScale` turns rig units into metres. The rig faces its own +Z.
export function createMuseumAvatarSteps(scene, pose, bones, standScale) {
    const config = MUSEUM_AVATAR_STEPS
    const hips = bones.Hips
    const feet = ['Left', 'Right'].map(side => ({
        thigh: bones[side + 'UpLeg'], knee: bones[side + 'Leg'], foot: bones[side + 'Foot'], toe: bones[side + 'ToeBase'],
        sign: 1, wanted: new Vector3(), heading: 0, height: 0, sole: new Quaternion(), plane: new Vector3(),
        placed: new Vector3(), facing: 0, from: new Vector3(), fromFacing: 0, fromHeight: 0, step: 1, duration: config.duration,
        away: 0, turned: 0,
    }))
    const available = Boolean(hips) && feet.every(foot => foot.thigh && foot.knee && foot.foot && foot.toe)
    const saved = feet.flatMap(({ thigh, knee, foot }) => [thigh, knee, foot]).map(bone => [bone, new Quaternion()])
    const hipsPosition = new Vector3()
    const toHipsParent = available ? pose.orientation(hips.parent).invert() : null
    const start = available ? pose.position(hips) : null
    let unit = 1
    if (available) {
        feet.forEach(foot => { foot.sign = Math.sign(pose.position(foot.thigh).x) || 1 })
        const { y } = hips.position
        hips.position.y = y + 1
        unit = pose.position(hips).distanceTo(start) || 1
        hips.position.y = y
        pose.position(hips)
    }
    const point = new Vector3()
    const goal = new Vector3()
    const offset = new Vector3()
    const inverse = new Matrix4()
    const turn = new Quaternion()
    const up = new Vector3(0, 1, 0)
    const side = new Vector3(1, 0, 0)
    const state = { stepping: -1, steps: 0, weight: 0, slip: 0 }
    let held = false
    let applied = false
    let still = 0
    let last = 1

    // Where the pose has this foot, on the gallery's floor.
    function read(foot) {
        pose.position(foot.foot, point)
        foot.height = point.y
        foot.wanted.copy(point).applyMatrix4(scene.matrixWorld)
        pose.position(foot.toe, goal).sub(point)
        goal.transformDirection(scene.matrixWorld)
        foot.heading = Math.atan2(goal.x, goal.z)
    }

    function measure(foot) {
        foot.away = Math.hypot(foot.wanted.x - foot.placed.x, foot.wanted.z - foot.placed.z)
        foot.turned = wrap(foot.heading - foot.facing)
    }

    function lift(foot, index, hurry) {
        foot.from.copy(foot.placed)
        foot.fromFacing = foot.facing
        foot.fromHeight = 0
        foot.step = 0
        foot.duration = lerp(config.duration, config.quickest, hurry)
        state.stepping = index
        state.steps += 1
    }

    return {
        state,
        reset() {
            held = false
            state.stepping = -1
        },
        clear() {
            if (!applied) return
            hips.position.copy(hipsPosition)
            for (const [bone, rotation] of saved) bone.quaternion.copy(rotation)
            applied = false
        },
        // `amount` is how much of the body is standing (1) rather than striding
        // or in the air. Runs once the rig is posed and turned for this frame.
        update(delta, amount) {
            state.weight = amount
            if (!available || amount < 0.02 || !(delta > 0)) {
                held = false
                state.stepping = -1
                return
            }
            scene.updateWorldMatrix(true, false)
            pose.refresh()
            const left = feet[0]
            const right = feet[1]
            read(left)
            read(right)
            if (!held || Math.max(left.wanted.distanceToSquared(left.placed), right.wanted.distanceToSquared(right.placed)) > config.lost * config.lost) {
                // Take hold of the feet where they are now. One that was
                // swinging when the visitor stopped finishes its step.
                held = true
                still = 0
                state.stepping = -1
                const floor = Math.min(left.height, right.height)
                feet.forEach((foot, index) => {
                    foot.placed.copy(foot.wanted)
                    foot.facing = foot.heading
                    foot.step = 1
                    if ((foot.height - floor) * standScale > 0.035 && state.stepping < 0) {
                        lift(foot, index, 0.6)
                        foot.fromHeight = (foot.height - floor) * standScale
                    }
                })
            }
            measure(left)
            measure(right)
            const moved = Math.max(left.away, right.away)
            const turned = Math.max(Math.abs(left.turned), Math.abs(right.turned))
            still += delta
            if (state.stepping >= 0) {
                const foot = feet[state.stepping]
                foot.step = Math.min(1, foot.step + delta / foot.duration)
                // Lands where the pose wants it by then, not where that was.
                const t = smootherstep(foot.step, 0, 1)
                foot.placed.lerpVectors(foot.from, foot.wanted, t)
                foot.facing = foot.fromFacing + wrap(foot.heading - foot.fromFacing) * t
                if (foot.step >= 1) {
                    last = state.stepping
                    state.stepping = -1
                    still = 0
                }
            } else {
                const settled = still > config.settleAfter
                const loose = settled ? config.settledSlack : config.slack
                const slack = loose[0]
                const twist = loose[1]
                const a = Math.max(left.away / slack, Math.abs(left.turned) / twist)
                const b = Math.max(right.away / slack, Math.abs(right.turned) / twist)
                if (Math.max(a, b) > 1) {
                    // Alternate when both want to go; the inside foot opens a turn.
                    const next = a > 1 && b > 1 && Math.abs(a - b) < 0.6 ? 1 - last : a > b ? 0 : 1
                    const hurry = settled ? 0 : clamp(Math.max(moved / 0.35, turned / 1.3) - 0.25, 0, 1)
                    lift(feet[next], next, hurry)
                }
            }
            state.slip = Math.max(left.away, right.away)
            if (state.stepping < 0 && state.slip < 0.0015 && turned < 0.01) return

            applied = true
            hipsPosition.copy(hips.position)
            for (const [bone, rotation] of saved) rotation.copy(bone.quaternion)
            inverse.copy(scene.matrixWorld).invert()
            for (const foot of feet) {
                pose.orientation(foot.foot, foot.sole)
                pose.position(foot.knee, foot.plane).sub(pose.position(foot.thigh, point))
                foot.plane.z += 0.16
            }
            const moving = state.stepping >= 0 ? feet[state.stepping] : null
            const arc = moving ? Math.sin(Math.PI * moving.step) : 0
            if (moving) {
                offset.set(-moving.sign * config.shift * arc, -config.dip * arc, 0).multiplyScalar(amount / standScale / unit)
                hips.position.add(offset.applyQuaternion(toHipsParent))
            }
            for (const foot of feet) {
                goal.copy(foot.placed)
                goal.y = foot.wanted.y
                goal.applyMatrix4(inverse)
                let pitch = 0
                if (foot === moving) {
                    const s = foot.step
                    const reach = clamp(Math.hypot(foot.wanted.x - foot.from.x, foot.wanted.z - foot.from.z) / 0.25 + Math.abs(wrap(foot.heading - foot.fromFacing)) * 0.8, 0.35, 1.3)
                    goal.y += (config.lift * reach * arc + foot.fromHeight * (1 - smoothstep(s, 0, 0.8))) / standScale
                    pitch = config.heelOff * reach * smoothstep(s, 0, 0.2) * (1 - smoothstep(s, 0.25, 0.65))
                        - config.toeUp * reach * smoothstep(s, 0.5, 0.75) * (1 - smoothstep(s, 0.8, 1))
                }
                pose.position(foot.foot, point)
                goal.lerp(point, 1 - amount)
                pose.bendLimb(foot.thigh, foot.knee, foot.foot, goal, foot.plane)
                turn.setFromAxisAngle(up, wrap(foot.facing - foot.heading) * amount)
                foot.sole.premultiply(turn)
                if (pitch) {
                    // Peel about the shoe's own side-to-side line.
                    offset.copy(side).applyQuaternion(turn)
                    foot.sole.premultiply(turn.setFromAxisAngle(offset, pitch * amount))
                }
                pose.setOrientation(foot.foot, foot.sole)
            }
        },
    }
}

// The hips of someone turning on the spot hang back until the feet follow:
// given the hip offset from the view, this frame's turn and how long the view
// has been still, returns the new offset (radians).
export function museumHipLag(offset, turned, still, delta, most = 0.72) {
    const lagged = clamp(offset - turned, -most, most)
    // Follow at once near the limit, and all the way once the turn is over.
    const pull = Math.max(smoothstep(Math.abs(lagged), 0.3, most) * 5, smoothstep(still, 0.12, 0.5) * 7)
    return damp(lagged, 0, pull, delta)
}
