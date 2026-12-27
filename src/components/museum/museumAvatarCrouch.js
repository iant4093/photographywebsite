import { MathUtils, Euler, Quaternion, Vector3 } from 'three'

// How far the body folds at a full crouch, in metres and radians. The hips
// drop and sit back, the pelvis and spine tip forward over the knees, and the
// head tips back up so the gaze stays level. The hands come to rest on the
// knees, which keeps them inside the body's collision circle. The eyes drop
// about as far as MUSEUM_CROUCH.eyeDrop lowers the first-person camera.
export const MUSEUM_AVATAR_CROUCH = Object.freeze({
    hipDrop: 0.37,
    hipBack: 0.16,
    // Beside a wall or another visitor the crouch tucks in (like the arms of
    // a standing visitor): not as low and with the pelvis more upright, which
    // keeps the knees and seat inside the body's collision circle.
    tightHipDrop: 0.24,
    tightHipBack: 0.16,
    tightPelvisPitch: 0.05,
    pelvisPitch: 0.16,
    spinePitch: [0.06, 0.05, 0.03],
    headPitch: -0.22,
    kneeForward: 0.35,
    // Where a wrist rests: this share of the thigh up from the knee, lifted
    // clear of the thigh's top (thigh plus wrist thickness) and a little
    // outward (m). Measured along the thigh, so the hand rides on top of it
    // through the whole stride instead of sinking in as the thigh tilts.
    handAlongThigh: 0.24,
    handClearance: 0.13,
    handOutward: 0.045,
    // Creeping along: the back rounded further, the hands held up before the
    // body (m from the hips), still swinging a little.
    creepSpine: 0.34,
    carry: [0.19, 0.12, 0.3],
    carried: 0.72,
})

function jointTurn(pose, bone) {
    const rest = pose.orientation(bone)
    const inverse = rest.clone().invert()
    const offset = new Quaternion()
    const euler = new Euler(0, 0, 0, 'YXZ')
    // Rotates the bone about the rig's own axes (pitch forward is positive).
    return (pitch, yaw = 0, roll = 0) => {
        offset.setFromEuler(euler.set(pitch, yaw, roll)).premultiply(inverse).multiply(rest)
        bone.quaternion.multiply(offset)
    }
}

// Folds a standing or walking avatar into a crouch after the clips and the
// lean have posed it. The feet stay exactly where the clip put them (planted
// or mid-stride) while the knees bend to reach them from the lowered hips.
export function createMuseumAvatarCrouch(pose, bones, standScale) {
    const config = MUSEUM_AVATAR_CROUCH
    const hips = bones.Hips
    const rootToHipsParent = pose.orientation(hips.parent).invert()
    // The hips move in their parent's units, which a rig may scale (Mixamo
    // armatures are often in centimetres): one parent unit is this many rig units.
    const rigUnit = (() => {
        const start = pose.position(hips, new Vector3())
        const saved = hips.position.clone()
        hips.position.y += 1
        const moved = pose.position(hips, new Vector3()).distanceTo(start)
        hips.position.copy(saved)
        return moved || 1
    })()
    const tipPelvis = jointTurn(pose, hips)
    const spine = [bones.Spine, bones.Spine1, bones.Spine2].map(bone => jointTurn(pose, bone))
    const tipHead = jointTurn(pose, bones.Head)
    const eyes = [bones.LeftEye, bones.RightEye]
    const eyeLine = () => (pose.position(eyes[0], point).y + pose.position(eyes[1], axis).y) / 2
    const legs = ['Left', 'Right'].map(side => ({
        thigh: bones[side + 'UpLeg'], knee: bones[side + 'Leg'], foot: bones[side + 'Foot'],
        ankle: new Vector3(), sole: new Quaternion(), plane: new Vector3(),
    }))
    const arms = ['Left', 'Right'].map((side, index) => {
        const arm = bones[side + 'Arm']
        const sign = Math.sign(pose.position(arm, new Vector3()).x) || 1
        return { arm, forearm: bones[side + 'ForeArm'], hand: bones[side + 'Hand'], fingers: bones[side + 'HandMiddle1'],
            thigh: legs[index].thigh, knee: legs[index].knee, sign, elbow: new Vector3(sign * 0.8, 0, -0.5), drape: new Vector3(sign * 0.05, -0.8, 0.55),
            rest: new Vector3(), held: new Quaternion() }
    })
    const touched = [hips, bones.Spine, bones.Spine1, bones.Spine2, bones.Head,
        ...legs.flatMap(({ thigh, knee, foot }) => [thigh, knee, foot]),
        ...arms.flatMap(({ arm, forearm, hand }) => [arm, forearm, hand])]
    const saved = touched.map(bone => [bone, new Quaternion()])
    const hipsPosition = new Vector3()
    const offset = new Vector3()
    const point = new Vector3()
    const axis = new Vector3()
    const lift = new Vector3()
    const state = { amount: 0 }
    let applied = false

    return {
        state,
        clear() {
            if (!applied) return
            hips.position.copy(hipsPosition)
            saved.forEach(([bone, rotation]) => bone.quaternion.copy(rotation))
            applied = false
        },
        // amount: 0 standing to 1 fully crouched; tight: 0..1 how hemmed in the
        // visitor is. Returns how far the eyes dropped (m).
        // hands: 0..1 how far the hands go to the knees (a landing barely does).
        // creep: 0..1 on the move; bow: the back folded further forward (radians), as over the knees to get one's breath.
        update(amount, tight = 0, hands = 1, creep = 0, bow = 0) {
            state.amount = amount
            if (!(amount > 0.002)) return 0
            const standingEyes = eyeLine()
            hipsPosition.copy(hips.position)
            saved.forEach(([bone, rotation]) => rotation.copy(bone.quaternion))
            for (const leg of legs) {
                pose.position(leg.foot, leg.ankle)
                pose.orientation(leg.foot, leg.sole)
                // Keep the clip's knee plane, pushed forward so the knees fold
                // out over the toes rather than sideways or back.
                pose.position(leg.thigh, point)
                axis.copy(leg.ankle).sub(point).normalize()
                pose.position(leg.knee, leg.plane).sub(point)
                leg.plane.addScaledVector(axis, -leg.plane.dot(axis))
                leg.plane.z += config.kneeForward
            }
            applied = true
            const scale = amount / standScale / rigUnit
            const drop = config.hipDrop + (config.tightHipDrop - config.hipDrop) * tight
            const back = config.hipBack + (config.tightHipBack - config.hipBack) * tight
            offset.set(0, -drop * scale, -back * scale).applyQuaternion(rootToHipsParent)
            hips.position.add(offset)
            tipPelvis((config.pelvisPitch + (config.tightPelvisPitch - config.pelvisPitch) * tight) * amount)
            const fold = config.creepSpine * creep * amount * (1 - 0.6 * tight) + bow
            spine.forEach((turn, index) => turn(config.spinePitch[index] * amount + fold / 3))
            tipHead(config.headPitch * amount - 0.75 * fold)
            for (const leg of legs) {
                pose.bendLimb(leg.thigh, leg.knee, leg.foot, leg.ankle, leg.plane)
                pose.setOrientation(leg.foot, leg.sole)
            }
            const reach = amount * hands
            for (const arm of arms) {
                // From wherever the clip swings the hand, onto the top of its thigh
                // just above the knee.
                pose.position(arm.hand, arm.rest)
                pose.position(arm.knee, point)
                pose.position(arm.thigh, axis).sub(point)
                const along = axis.length() * config.handAlongThigh
                axis.normalize()
                point.addScaledVector(axis, along)
                // Straight up off the thigh, whatever its tilt.
                lift.set(0, 1, 0).addScaledVector(axis, -axis.y).normalize()
                point.addScaledVector(lift, config.handClearance / standScale)
                point.x += arm.sign * config.handOutward / standScale
                arm.rest.lerp(point, reach)
                if (creep > 0.01) {
                    pose.position(hips, point)
                    point.x += arm.sign * config.carry[0] / standScale
                    point.y += config.carry[1] / standScale
                    point.z += config.carry[2] / standScale
                    arm.rest.lerp(point, creep * amount * config.carried * (1 - 0.5 * tight))
                }
                // The elbow turns out as the hand goes down, and not before: a last
                // trace of a crouch pulled at the arms of somebody long running again.
                pose.position(arm.forearm, lift).sub(pose.position(arm.arm, point)).normalize()
                lift.lerp(axis.copy(arm.elbow).normalize(), MathUtils.smoothstep(Math.max(reach, creep * amount), 0, 0.4))
                pose.bendLimb(arm.arm, arm.forearm, arm.hand, arm.rest, lift)
                arm.held.copy(arm.hand.quaternion)
                pose.aimBone(arm.hand, arm.fingers, arm.drape)
                arm.hand.quaternion.slerp(arm.held, 1 - reach)
            }
            return (standingEyes - eyeLine()) * standScale
        },
    }
}
