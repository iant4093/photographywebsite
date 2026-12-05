import { Vector3 } from 'three'

// Sitting on a gallery bench, at the avatar's full standing scale (a
// wheelchair shrinks riders to fit its frame; a bench does not need to). The
// hips rest just above the cushion, the shins drop to the floor in front and
// the hands lie on the thighs. Offsets are metres from the hip joint.
export const MUSEUM_AVATAR_BENCH = Object.freeze({
    hipAboveSeat: 0.1,
    ankle: [0.15, 0.09, 0.47],
    wrist: [0.17, 0.07, 0.27],
    knee: [0.05, 0, 1],
    elbow: [0.6, -0.3, -0.7],
})

const SIDES = ['Left', 'Right']

// Poses the rig once, from its rest pose, and restores it. `savedBones` are
// [bone, restQuaternion] pairs for every bone.
export function createMuseumAvatarBenchPose(pose, bones, standScale, savedBones, seatY = 0.6636) {
    const config = MUSEUM_AVATAR_BENCH
    const hip = pose.position(bones.Hips, new Vector3())
    const eyes = pose.position(bones.LeftEye, new Vector3()).lerp(pose.position(bones.RightEye, new Vector3()), 0.5)
    // Rig-space point at an offset (metres) from the hips; x mirrors per side.
    const fromHip = (sign, [x, y, z]) => new Vector3(hip.x + sign * x / standScale, hip.y + y / standScale, hip.z + z / standScale)
    // Below the hips by the cushion-to-floor height, plus the ankle's own height.
    const ankleDrop = -(seatY + config.hipAboveSeat) + config.ankle[1]
    for (const side of SIDES) {
        const { [side + 'Arm']: arm, [side + 'ForeArm']: forearm, [side + 'Hand']: hand,
            [side + 'HandMiddle1']: fingers, [side + 'UpLeg']: thigh, [side + 'Leg']: knee,
            [side + 'Foot']: foot, [side + 'ToeBase']: toe } = bones
        const sign = Math.sign(pose.position(arm, new Vector3()).x) || 1
        pose.bendLimb(thigh, knee, foot, fromHip(sign, [config.ankle[0], ankleDrop, config.ankle[2]]),
            new Vector3(sign * config.knee[0], config.knee[1], config.knee[2]))
        pose.aimBone(foot, toe, new Vector3(0, -0.24, 1))
        pose.bendLimb(arm, forearm, hand, fromHip(sign, config.wrist), new Vector3(sign * config.elbow[0], config.elbow[1], config.elbow[2]))
        pose.aimBone(hand, fingers, new Vector3(sign * 0.05, -0.45, 1))
    }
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
