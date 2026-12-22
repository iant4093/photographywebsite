import { Quaternion, Vector3 } from 'three'
import { museumTorsoBones } from './museumAvatarPose'

// Sitting on a gallery bench, at the avatar's full standing scale (a
// wheelchair shrinks riders to fit its frame; a bench does not need to). The
// hips rest just above the cushion, the thighs slope over its edge and the
// feet are drawn in under the knees, as on any seat a little too high. Offsets
// are metres from the hip joint, ankles measured up from the floor.
export const MUSEUM_AVATAR_BENCH = Object.freeze({
    hipAboveSeat: 0.095,
    // Ways to sit; each visitor has one. `lean` tips the back (radians), and
    // `head` gives some of it back. Two entries are left and right.
    sittings: [
        // Upright, a hand on each thigh, one foot a little ahead.
        { lean: 0.06, head: 0, ankle: [[0.13, 0.13, 0.33], [0.12, 0.1, 0.42]], wrist: [[0.15, 0.02, 0.235], [0.14, 0.03, 0.2]],
            fingers: [[-0.12, -0.42, 1], [-0.25, -0.36, 1]], elbow: [0.6, -0.3, -0.7] },
        // Elbows on the knees, hands together, taking a long look.
        { lean: 0.52, head: -0.42, ankle: [[0.16, 0.12, 0.37], [0.16, 0.13, 0.31]], wrist: [[0.055, -0.03, 0.43], [0.035, -0.06, 0.45]],
            fingers: [[-0.55, -0.75, 0.3], [-0.6, -0.7, 0.25]], elbow: [1, -0.5, 0.1] },
        // Hands in the lap, ankles crossed.
        { lean: 0.03, head: 0.04, ankle: [[-0.02, 0.1, 0.43], [0.03, 0.12, 0.36]], wrist: [[0.065, 0.045, 0.2], [0.05, 0.03, 0.235]],
            fingers: [[-0.85, -0.35, 0.3], [-0.85, -0.4, 0.25]], elbow: [0.8, -0.5, -0.5] },
        // Leaning back on both hands, legs out.
        { lean: -0.2, head: 0.14, ankle: [[0.13, 0.12, 0.4], [0.1, 0.1, 0.46]], wrist: [[0.27, -0.01, -0.15], [0.26, -0.01, -0.17]],
            fingers: [[0.5, -0.5, -0.5], [0.55, -0.5, -0.4]], elbow: [0.5, 0.1, -1] },
    ],
    knee: [0.08, 0.1, 1],
})

const SIDES = ['Left', 'Right']
const SIDEWAYS = new Vector3(1, 0, 0)

// Poses the rig once, from its rest pose, and restores it. `savedBones` are
// [bone, restQuaternion] pairs for every bone; `seed` (0..1) picks the sitting.
export function createMuseumAvatarBenchPose(pose, bones, standScale, savedBones, seatY = 0.6636, seed = 0) {
    const config = MUSEUM_AVATAR_BENCH
    const sitting = config.sittings[Math.min(config.sittings.length - 1, Math.floor(seed * config.sittings.length))]
    const hip = pose.position(bones.Hips, new Vector3())
    const eyes = pose.position(bones.LeftEye, new Vector3()).lerp(pose.position(bones.RightEye, new Vector3()), 0.5)
    // Rig-space point at an offset (metres) from the hips; x mirrors per side.
    const fromHip = (sign, x, y, z) => new Vector3(hip.x + sign * x / standScale, hip.y + y / standScale, hip.z + z / standScale)
    const toFloor = -(seatY + config.hipAboveSeat)
    const tip = (bone, angle) => pose.setOrientation(bone, pose.orientation(bone).premultiply(new Quaternion().setFromAxisAngle(SIDEWAYS, angle)))
    const torso = museumTorsoBones(bones)
    torso.forEach(bone => tip(bone, sitting.lean / torso.length))
    for (const bone of [bones.Neck, bones.Head]) if (bone) tip(bone, sitting.head / 2)
    SIDES.forEach((side, which) => {
        const { [side + 'Arm']: arm, [side + 'ForeArm']: forearm, [side + 'Hand']: hand,
            [side + 'HandMiddle1']: fingers, [side + 'UpLeg']: thigh, [side + 'Leg']: knee,
            [side + 'Foot']: foot, [side + 'ToeBase']: toe } = bones
        const sign = Math.sign(pose.position(arm, new Vector3()).x) || 1
        const [ankleX, ankleY, ankleZ] = sitting.ankle[which]
        pose.bendLimb(thigh, knee, foot, fromHip(sign, ankleX, toFloor + ankleY, ankleZ),
            new Vector3(sign * config.knee[0], config.knee[1], config.knee[2]))
        // The higher the ankle, the more the foot stands on its ball.
        pose.aimBone(foot, toe, new Vector3(sign * 0.12, -(ankleY - 0.012) / 0.14 * 0.42, 1))
        pose.bendLimb(arm, forearm, hand, fromHip(sign, ...sitting.wrist[which]), new Vector3(sign * sitting.elbow[0], sitting.elbow[1], sitting.elbow[2]))
        const [across, down, ahead] = sitting.fingers[which]
        pose.aimBone(hand, fingers, new Vector3(sign * across, down, ahead))
    })
    const quaternions = savedBones.map(([bone]) => [bone, bone.quaternion.clone()])
    savedBones.forEach(([bone, rotation]) => bone.quaternion.copy(rotation))
    // scene.position.y that puts the hip joint just above a cushion at seatY.
    const offset = seat => seat + config.hipAboveSeat - hip.y * standScale
    return {
        quaternions,
        offset,
        eyeHeight: seat => eyes.y * standScale + offset(seat),
    }
}
