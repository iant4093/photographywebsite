import { MathUtils, Quaternion, Vector3 } from 'three'

const { damp, lerp, smoothstep } = MathUtils

// Down to the cat: on their haunches beside it, one hand going along its back
// from the shoulders to the tail and lifting to begin again. (museumStroking
// says whose hand it is.)
export function createMuseumAvatarStroke(scene, pose, bones, standScale, seed = 0) {
    const arms = ['Left', 'Right'].map(side => ({ arm: bones[side + 'Arm'], elbow: bones[side + 'ForeArm'], hand: bones[side + 'Hand'], fingers: bones[side + 'HandMiddle1'],
        near: bones[side + 'HandIndex1'], far: bones[side + 'HandPinky1'], sign: 1 }))
    const available = arms.every(limb => limb.arm && limb.elbow && limb.hand && limb.fingers && limb.near && limb.far)
    if (available) for (const limb of arms) limb.sign = Math.sign(pose.position(limb.arm).x) || 1
    const saved = [new Quaternion(), new Quaternion(), new Quaternion()]
    const goal = new Vector3()
    const along = new Vector3()
    const wrist = new Vector3()
    const elbow = new Vector3()
    const pole = new Vector3()
    const aim = new Vector3()
    const held = new Quaternion()
    const turn = new Quaternion()
    const roll = new Quaternion()
    const across = new Vector3()
    const level = new Vector3()
    const UP = new Vector3(0, 1, 0)
    // `crouch`: how far down they are; `side` the hand (0 left, 1 right).
    const state = { weight: 0, crouch: 0, side: 1 }
    let clock = seed * 4
    let raised = null
    // Where the cat was last, for the hand to come away from.
    const back = new Vector3()
    let heading = 0
    let sitting = 0

    return {
        state,
        clear() {
            if (!raised) return
            raised.arm.quaternion.copy(saved[0])
            raised.elbow.quaternion.copy(saved[1])
            raised.hand.quaternion.copy(saved[2])
            raised = null
        },
        // `cat` (its entry in the company) or null: before the body is posed.
        update(delta, cat) {
            if (!available) return
            clock += delta
            if (cat) {
                back.set(cat.art.x, cat.art.y, cat.art.z)
                heading = cat.yaw
                sitting = cat.art.sitting ?? 0
                if (state.weight < 0.02) {
                    scene.worldToLocal(goal.copy(back))
                    state.side = (goal.x > 0 ? 1 : -1) === arms[0].sign ? 0 : 1
                }
            }
            state.crouch = damp(state.crouch, cat ? 1 : 0, cat ? 4.2 : 3.6, delta)
            // The hand goes out once they are most of the way down.
            state.weight = damp(state.weight, cat ? smoothstep(state.crouch, 0.3, 0.8) : 0, cat ? 6 : 9, delta)
        },
        // Over the crouch.
        reach() {
            if (!available || state.weight < 0.004) return
            const limb = arms[state.side]
            raised = limb
            saved[0].copy(limb.arm.quaternion)
            saved[1].copy(limb.elbow.quaternion)
            saved[2].copy(limb.hand.quaternion)
            const beat = clock * 0.62 % 1
            // Slowly along it, then up and back over.
            const stroke = beat < 0.68 ? smoothstep(beat, 0, 0.68) : 1 - smoothstep(beat, 0.68, 1)
            const lift = beat < 0.68 ? 0 : Math.sin(Math.PI * (beat - 0.68) / 0.32)
            along.set(Math.sin(heading), 0, Math.cos(heading)).multiplyScalar(lerp(0.13, -0.16, stroke) * (1 - 0.55 * sitting))
            goal.copy(back).add(along)
            goal.y += 0.045 + 0.09 * lift - 0.07 * sitting * stroke
            scene.worldToLocal(goal)
            pose.position(limb.hand, wrist)
            // (The palm is on it, not the wrist.)
            pose.position(limb.arm, aim)
            pole.copy(goal).sub(aim).setY(0).normalize()
            goal.addScaledVector(pole, -0.085 / standScale)
            goal.lerp(wrist, 1 - state.weight)
            goal.y += 0.06 * Math.sin(Math.PI * state.weight) / standScale
            held.copy(limb.hand.quaternion)
            aim.copy(pole).multiplyScalar(0.9)
            aim.y = -0.34 + 0.25 * lift
            // The elbow comes and goes with the hand, not all at once.
            pole.set(limb.sign * 0.8, 0.1, -0.5).normalize()
            pose.position(limb.elbow, elbow).sub(pose.position(limb.arm, wrist)).normalize()
            pole.lerpVectors(elbow, pole, state.weight)
            pose.bendLimb(limb.arm, limb.elbow, limb.hand, goal, pole)
            held.copy(limb.hand.quaternion)
            pose.aimBone(limb.hand, limb.fingers, aim)
            // Palm to the fur: from the little finger to the first runs level, towards the other hand.
            aim.normalize()
            pose.position(limb.near, across).sub(pose.position(limb.far, wrist))
            across.addScaledVector(aim, -across.dot(aim)).normalize()
            level.crossVectors(UP, aim).multiplyScalar(-limb.sign).normalize()
            const angle = Math.atan2(wrist.crossVectors(across, level).dot(aim), across.dot(level))
            pose.setOrientation(limb.hand, pose.orientation(limb.hand, turn).premultiply(roll.setFromAxisAngle(aim, angle)))
            limb.hand.quaternion.slerp(held, 1 - state.weight)
        },
    }
}
