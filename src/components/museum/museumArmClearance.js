import { MathUtils, Quaternion, Vector3 } from 'three'

const { damp, lerp, smoothstep } = MathUtils

// Preserve the silhouettes of crossing gestures by making room in depth.
// The wrist and elbow are solved together, so the fix never stretches the skinned arm.
export function createMuseumArmClearance(pose, bones, limbs, strideScale, torsoWidth) {
    const torso = new Vector3()
    const up = new Vector3()
    const right = new Vector3()
    const forward = new Vector3()
    const head = new Vector3()
    const midPalm = new Vector3()
    const scratch = new Vector3()
    const local = new Vector3()
    const difference = new Vector3()
    const goal = new Vector3()
    const pole = new Vector3()
    const wristRotation = new Quaternion()
    const eyeSpan = pose.position(bones.LeftEye).distanceTo(pose.position(bones.RightEye))
    let torsoLength
    const arms = limbs.map(limb => ({
        ...limb,
        shoulder: new Vector3(), hinge: new Vector3(), wrist: new Vector3(),
        probes: [
            [.060, .12, false], [.069, .23, true], [.065, .38, true],
            [.060, .61, true], [.052, .81, true], [.047, 1, true],
            [.056, 1, true], [.036, 1, true], [.034, 1, true], [.030, 1, true],
        ].map(([size, wristWeight, checkBody]) => ({
            position: new Vector3(), size: size * strideScale, wristWeight, checkBody,
        })),
        wristPush: 0, elbowPush: 0, entry: new Vector3(), shift: new Vector3(),
    }))

    function placeFrame() {
        pose.position(arms[0].arm, right).sub(pose.position(arms[1].arm, scratch)).multiplyScalar(arms[0].sign).normalize()
        pose.position(bones.Hips, torso)
        pose.position(bones.Neck, up).sub(torso)
        up.addScaledVector(right, -up.dot(right))
        torsoLength = up.length()
        up.normalize()
        forward.crossVectors(right, up).normalize()
        pose.position(bones.LeftEye, head).lerp(pose.position(bones.RightEye, scratch), .5)
            .addScaledVector(forward, -eyeSpan * .55)
    }

    function loadArm(chain) {
        const { arm, elbow, hand, digits, shoulder, hinge, wrist, probes } = chain
        pose.position(arm, shoulder)
        pose.position(elbow, hinge)
        pose.position(hand, wrist)
        probes[0].position.lerpVectors(shoulder, hinge, .66)
        probes[1].position.copy(hinge)
        probes[2].position.lerpVectors(hinge, wrist, .26)
        probes[3].position.lerpVectors(hinge, wrist, .51)
        probes[4].position.lerpVectors(hinge, wrist, .75)
        probes[5].position.copy(wrist)
        pose.position(digits[1][0], midPalm)
        probes[6].position.lerpVectors(wrist, midPalm, .69)
        pose.position(digits[0][2], probes[7].position)
        pose.position(digits[1][2], probes[8].position)
        pose.position(digits[3][2], probes[9].position)
        chain.wristPush = 0
        chain.elbowPush = 0
    }

    function clearance(position, radius) {
        local.copy(position).sub(torso)
        const height = local.dot(up) / torsoLength
        const width = 1.20 * torsoWidth * (1 - .21 * smoothstep(height, .66, 1.03)) + radius
        const side = local.dot(right) / width
        const taper = smoothstep(height, -.21, -.04) * (1 - smoothstep(height, .88, 1.10))
        const depth = local.dot(forward)
        const span = Math.sqrt(Math.max(0, 1 - side * side))
        const front = (strideScale * .225 + radius) * span
        const chest = Math.max(0, front - depth) * taper * smoothstep(span, 0, .33)
            * smoothstep(depth, -strideScale * .315, -strideScale * .15)

        local.copy(position).sub(head)
        const headX = local.dot(right) / (eyeSpan * 1.61 + radius)
        const headY = local.dot(up) / (eyeSpan * 2.25 + radius)
        const headSpan = Math.sqrt(Math.max(0, 1 - headX * headX - headY * headY))
        const headDepth = local.dot(forward)
        const face = Math.max(0, (eyeSpan * 1.80 + radius) * headSpan - headDepth)
            * smoothstep(headSpan, 0, .38) * smoothstep(headDepth, -.17, -.07)
        return Math.max(chest, face)
    }

    function requireRoom(arm, probe, amount) {
        arm.wristPush = Math.max(arm.wristPush, amount * lerp(.50, 1, probe.wristWeight))
        arm.elbowPush = Math.max(arm.elbowPush, amount * (1 - probe.wristWeight))
    }

    function separateArms(left, rightArm) {
        for (const a of left.probes) {
            for (const b of rightArm.probes) {
                difference.copy(a.position).sub(b.position)
                const maxGap = a.size + b.size
                if (difference.lengthSq() >= maxGap * maxGap) continue
                const depth = difference.dot(forward)
                const lateral = difference.addScaledVector(forward, -depth).lengthSq()
                const needed = Math.sqrt(Math.max(0, maxGap * maxGap - lateral))
                // Move the closer arm forward. Bias ambiguous crossings
                // toward the left arm so they resolve in the same direction.
                const leftLeads = smoothstep(depth, -.045, -.005)
                requireRoom(left, a, leftLeads * (needed - depth))
                requireRoom(rightArm, b, (1 - leftLeads) * (needed + depth))
            }
        }
    }

    return function resolve(weight = 1, delta = 0) {
        // Ease the corrections in with the dance. Idle arms hang inside the
        // padded torso, and clearing them at once threw both hands forward.
        const strength = smoothstep(weight, 0, .85)
        placeFrame()
        if (weight < .05) arms.forEach(arm => arm.shift.set(0, 0, 0))
        for (const { hand, entry } of arms) pose.position(hand, entry)
        for (let pass = 0; pass < 5; pass++) {
            arms.forEach(loadArm)
            for (const arm of arms) {
                for (const probe of arm.probes) {
                    if (probe.checkBody) requireRoom(arm, probe, clearance(probe.position, probe.size))
                }
            }
            separateArms(...arms)
            if (arms.every(arm => Math.max(arm.wristPush, arm.elbowPush) < .002)) break
            for (const arm of arms) {
                if (Math.max(arm.wristPush, arm.elbowPush) < .002) continue
                const { hand, elbow, shoulder, hinge, wrist, wristPush, elbowPush, sign } = arm
                goal.copy(wrist).addScaledVector(forward, wristPush * 1.13 * strength)
                pole.copy(hinge).sub(shoulder).addScaledVector(forward, elbowPush * 4.9 * strength)
                    .addScaledVector(right, sign * .9 * elbowPush * strength)
                pose.orientation(hand, wristRotation)
                pose.bendLimb(arm.arm, elbow, hand, goal, pole)
                pose.setOrientation(hand, wristRotation)
            }
        }
        if (!delta) return
        // Let a correction build and fade instead of switching on at contact.
        for (const { arm, elbow, hand, entry, shift } of arms) {
            pose.position(hand, goal).sub(entry)
            local.set(goal.dot(right), goal.dot(up), goal.dot(forward))
            const before = scratch.copy(shift)
            shift.x = damp(shift.x, local.x, 26, delta)
            shift.y = damp(shift.y, local.y, 26, delta)
            shift.z = damp(shift.z, local.z, 26, delta)
            difference.copy(shift).sub(before).clampLength(0, 1.25 * delta)
            shift.copy(before).add(difference)
            goal.copy(entry).addScaledVector(right, shift.x).addScaledVector(up, shift.y).addScaledVector(forward, shift.z)
            pose.position(elbow, pole).sub(pose.position(arm, local))
            pose.orientation(hand, wristRotation)
            pose.bendLimb(arm, elbow, hand, goal, pole)
            pose.setOrientation(hand, wristRotation)
        }
    }
}
