import { Euler, MathUtils, Quaternion, Vector3 } from 'three'

function jointOffset(pose, bone) {
    const rest = pose.orientation(bone)
    const inverse = rest.clone().invert()
    const offset = new Quaternion()
    const euler = new Euler(0, 0, 0, 'YXZ')
    return (pitch, yaw, roll) => {
        offset.setFromEuler(euler.set(pitch, yaw, roll)).premultiply(inverse).multiply(rest)
        bone.quaternion.multiply(offset)
    }
}

function limbContact(pose, start, joint, end, fallbackBend) {
    const target = new Vector3()
    const endRotation = new Quaternion()
    const startPosition = new Vector3()
    const bend = new Vector3()
    const axis = new Vector3()
    return {
        bones: [start, joint, end],
        save() {
            pose.position(end, target)
            pose.orientation(end, endRotation)
            pose.position(start, startPosition)
            axis.copy(target).sub(startPosition).normalize()
            pose.position(joint, bend).sub(startPosition)
            // Preserve the original knee or elbow plane. The fallback keeps
            // an almost straight limb bending in its natural direction.
            bend.addScaledVector(axis, -bend.dot(axis))
            if (bend.lengthSq() < 0.000025) bend.copy(fallbackBend)
        },
        restore() {
            pose.bendLimb(start, joint, end, target, bend)
            pose.setOrientation(end, endRotation)
            return pose.position(end, startPosition).distanceTo(target)
        },
    }
}

export function createMuseumAvatarIdle(pose, bones, seed) {
    const hips = bones.Hips
    const spine = [bones.Spine, bones.Spine1, bones.Spine2]
    const [rotateWaist, rotateRibs, rotateChest] = spine.map(bone => jointOffset(pose, bone))
    const upper = [bones.Head, bones.LeftShoulder, bones.RightShoulder].filter(Boolean)
    const [rotateHead, rotateLeft, rotateRight] = [bones.Head, bones.LeftShoulder, bones.RightShoulder].map(bone => (bone ? jointOffset(pose, bone) : null))
    const hipsPosition = new Vector3()
    const pelvisOffset = new Vector3()
    const rootToHipsParent = pose.orientation(hips.parent).invert()
    const feet = ['Left', 'Right'].map(side =>
        limbContact(pose, bones[side + 'UpLeg'], bones[side + 'Leg'], bones[side + 'Foot'], new Vector3(0, 0, 1)))
    const hands = ['Left', 'Right'].map(side =>
        limbContact(pose, bones[side + 'Arm'], bones[side + 'ForeArm'], bones[side + 'Hand'], new Vector3(0, -1, -0.2)))
    const savedSpine = [...spine, ...upper].map(bone => [bone, new Quaternion()])
    const savedFeet = feet.flatMap(contact => contact.bones).map(bone => [bone, new Quaternion()])
    const savedHands = hands.flatMap(contact => contact.bones).map(bone => [bone, new Quaternion()])
    const state = { weight: 0, breath: 0, contactDrift: 0, effort: 0 }
    let savedLimbs = null
    let clock = seed * 2.4
    let shiftStarted = 0
    let shiftDuration = 1.15
    let nextShift = 1.5 + seed * 2.1
    let lastWeight = 0
    let nextWeight = seed > 0.5 ? 0.76 : -0.76
    let strength = 0
    // Out of breath: fills up over a few seconds' running, and takes longer to go.
    let effort = 0
    let breathing = seed * 2.4

    return {
        state,
        clear() {
            if (!savedLimbs) return
            hips.position.copy(hipsPosition)
            savedSpine.forEach(([bone, base]) => bone.quaternion.copy(base))
            savedLimbs.forEach(([bone, base]) => bone.quaternion.copy(base))
            savedLimbs = null
        },
        // `beside`: a friend at one side (-1..1), who is leant towards.
        // `speed` m/s: whoever has just been running stands and catches their breath.
        update(delta, amount, riding, speed = 0, beside = 0) {
            clock += delta
            const running = riding ? 0 : MathUtils.smoothstep(speed, 2.4, 4.6)
            effort = MathUtils.damp(effort, running, running > effort ? 0.5 : 0.2, delta)
            state.effort = effort
            breathing += delta * (1 + 2.1 * effort)
            if (clock >= nextShift) {
                lastWeight = nextWeight
                const variety = 0.5 + Math.sin(clock * 3.17 + seed * 23) * 0.5
                nextWeight = -Math.sign(lastWeight) * (0.52 + variety * 0.48)
                // In company the weight mostly rests on the friend's side.
                if (Math.abs(beside) > 0.25 && Math.sign(nextWeight) !== Math.sign(beside) && variety < 0.8) nextWeight = Math.sign(beside) * (0.75 + 0.25 * variety)
                shiftStarted = clock
                shiftDuration = 0.92 + variety * 0.52
                nextShift = clock + shiftDuration + 1.35 + variety * 2.3
            }
            strength = MathUtils.damp(strength, amount, 7, delta)
            const shift = MathUtils.smoothstep(clock - shiftStarted, 0, shiftDuration)
            const breathPhase = MathUtils.euclideanModulo(breathing, 3.7 + seed * 0.65)
            const breath = MathUtils.smoothstep(breathPhase, 0, 1.25) * (1 - MathUtils.smoothstep(breathPhase, 1.38, 3.6))
            const weight = MathUtils.lerp(lastWeight, nextWeight, shift)
            state.weight = weight * strength
            state.breath = breath * strength
            state.contactDrift = 0
            if (strength < 0.004) return

            pose.refresh()
            const contacts = riding ? hands : feet
            savedLimbs = riding ? savedHands : savedFeet
            hipsPosition.copy(hips.position)
            savedSpine.forEach(([bone, base]) => base.copy(bone.quaternion))
            savedLimbs.forEach(([bone, base]) => base.copy(bone.quaternion))
            contacts.forEach(contact => contact.save())
            const sway = state.weight
            const inhale = state.breath * (1 + 4.6 * effort)
            const near = riding ? 0 : beside * strength
            if (!riding) {
                // Onto one leg, that hip pushed out and up, the other knee going soft.
                pelvisOffset.set(0.062 * sway, -0.026 * Math.abs(sway) - 0.008 * strength, 0.009 * inhale - 0.012 * Math.abs(sway))
                hips.position.add(pelvisOffset.applyQuaternion(rootToHipsParent))
            }
            // The hips tilt with the weight and the ribs and shoulders tilt back over them.
            rotateWaist(0.008 * inhale, sway * (riding ? 0.042 : 0.06), sway * (riding ? -0.042 : 0.07))
            // Winded, the back stoops a little and heaves.
            rotateRibs(-0.024 * inhale + 0.09 * effort * strength, (riding ? 0.032 : -0.02) * sway + 0.05 * near, (riding ? 0.022 : -0.075) * sway - 0.13 * near)
            rotateChest(-0.03 * inhale, (riding ? -0.016 : -0.03) * sway, (riding ? -0.021 : -0.055) * sway)
            // The head stays over the chest and the shoulders rise with each breath.
            rotateHead?.(0.03 * inhale - 0.05 * effort * strength, 0, (riding ? 0.01 : 0.035) * sway - 0.07 * near)
            rotateLeft?.(0, 0, 0.04 * inhale)
            rotateRight?.(0, 0, -0.04 * inhale)
            for (const contact of contacts) state.contactDrift = Math.max(state.contactDrift, contact.restore())
        },
    }
}
