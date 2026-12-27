import { Box3, Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { MUSEUM_WHEELCHAIR_ARMREST } from '../../utils/museumWheelchairs'
import { createMuseumArmClearance } from './museumArmClearance'
import capturedMotion from './museumCapturedEmotes.json'
import danceMotion from './museumDanceMotion.json'
import { museumCaptureRotation, museumEmoteFrame } from './museumEmoteMotion'
import { museumClapFrame, museumDanceReady, museumEmoteManner, museumFlipFrame, museumLaughPose, museumMirrorFrame, museumPointFrame, museumWaveFrame } from './museumGestures'
import { griddyBody, griddyStep } from './museumGriddyMotion'
import { museumRenegadeFrame } from './museumRenegadeMotion'
import { museumWormFrame } from './museumWormMotion'

const TWIST_SPEED = 8.4
const ELBOW_SPEED = 7.4
const { lerp, smoothstep, smootherstep, euclideanModulo } = MathUtils
const FLIP_TIMING = [[.075], [.082], [.135], [.22], [.29], [.35], [.455], [.565], [.655], [.715], [.76], [.79], [.82]]
const CAPTURE_CHILDREN = {
    LeftShoulder: 'LeftArm', RightShoulder: 'RightArm',
    LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand', LeftHand: 'LeftHandMiddle1',
    RightArm: 'RightForeArm', RightForeArm: 'RightHand', RightHand: 'RightHandMiddle1',
    LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', LeftFoot: 'LeftToeBase',
    RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', RightFoot: 'RightToeBase',
}

export function createMuseumAvatarEmotes(scene, pose, bones, floor, standScale, seed = null) {
    const manner = museumEmoteManner(seed)
    const limbs = ['Left', 'Right'].map(side => ({
        arm: bones[side + 'Arm'], elbow: bones[side + 'ForeArm'], hand: bones[side + 'Hand'],
        clavicle: bones[side + 'Shoulder'],
        fingers: bones[side + 'HandMiddle1'], thigh: bones[side + 'UpLeg'], knee: bones[side + 'Leg'],
        foot: bones[side + 'Foot'], toe: bones[side + 'ToeBase'],
        digits: ['Index', 'Middle', 'Ring', 'Pinky'].map(finger => [1, 2, 3].map(joint => bones[side + 'Hand' + finger + joint])),
        thumb: [1, 2, 3].map(joint => bones[side + 'HandThumb' + joint]),
        sign: Math.sign(pose.position(bones[side + 'Arm']).x),
    }))
    const records = new Map(Object.values(bones).map(bone => [bone, new Quaternion()]))
    const restLocal = new Map(Object.values(bones).map(bone => [bone, bone.quaternion.clone()]))
    const rigRest = Object.fromEntries(Object.entries(bones).map(([name, bone]) => [name, pose.orientation(bone)]))
    const hip = bones.Hips
    const hipBasisInverse = pose.orientation(hip.parent).invert()
    const hipHeight = pose.position(hip).y * standScale
    const hipBase = new Vector3()
    const point = new Vector3()
    const target = new Vector3()
    const bend = new Vector3()
    const follow = new Vector3()
    const offset = new Quaternion()
    const desired = new Quaternion()
    const euler = new Euler(0, 0, 0, 'YXZ')
    const bounds = new Box3()
    const rigPosition = new Vector3()
    const pointArm = limbs[1]
    const pointReach = pose.position(pointArm.arm).distanceTo(pose.position(pointArm.elbow))
        + pose.position(pointArm.elbow).distanceTo(pose.position(pointArm.hand))
    const thumbSide = pose.position(pointArm.digits[0][0]).sub(pose.position(pointArm.digits[3][0])).normalize()
    const palmForward = pose.position(pointArm.fingers).sub(pose.position(pointArm.hand)).normalize()
    const palmAcross = new Vector3()
    const palmNormal = new Vector3()
    const palmMatrix = new Matrix4()
    const palmRotation = new Quaternion()
    const handFrameInverse = pose.orientation(pointArm.hand).invert()
        .multiply(getPalmFrame(palmForward, thumbSide)).invert()
    const fingerCurls = pointArm.digits.slice(1).flatMap(digit => digit.map((bone, index) => ({
        bone,
        rest: bone.quaternion.clone(),
        axis: thumbSide.clone().applyQuaternion(pose.orientation(bone).invert()),
        angle: [.55, .98, .38][index],
    })))
    const danceLimbs = limbs.map(limb => {
        const { elbow, hand, fingers, digits, thumb, foot, toe, knee, thigh } = limb
        const across = pose.position(digits[0][0]).sub(pose.position(digits[3][0]))
        const forward = pose.position(fingers).sub(pose.position(hand))
        const palmPad = new Vector3(0, limb.sign * .29 * across.length(), .62 * forward.length())
        across.normalize()
        forward.normalize()
        const normal = new Vector3().crossVectors(forward, across).normalize()
        const handToPalm = pose.orientation(hand).invert().multiply(getPalmFrame(forward, across)).invert()
        return {
            ...limb,
            handToPalm,
            palmPad: palmPad.applyQuaternion(handToPalm.clone().invert()),
            forearmAcross: across.clone().applyQuaternion(pose.orientation(elbow).invert()),
            curlAxes: digits.map(digit => digit.map(bone => across.clone().applyQuaternion(pose.orientation(bone).invert()))),
            spreadAxes: digits.map(([knuckle]) => normal.clone().applyQuaternion(pose.orientation(knuckle).invert())),
            thumbAxes: thumb.map(bone => forward.clone().applyQuaternion(pose.orientation(bone).invert())),
            footBasis: pose.orientation(foot),
            toeBasis: pose.orientation(toe),
            ankleY: pose.position(foot).y,
            sole: new Box3(),
            legLength: pose.position(thigh).distanceTo(pose.position(knee)) + pose.position(knee).distanceTo(pose.position(foot)),
        }
    })
    const strideScale = (danceLimbs[0].legLength + danceLimbs[1].legLength) * .5
    const stance = danceLimbs.map(limb => ({
        ...limb, ankle: new Vector3(), soleRotation: new Quaternion(), kneePlane: new Vector3(),
    }))
    const armrests = limbs.map(limb => ({
        ...limb, wrist: new Vector3(), rotation: new Quaternion(), elbowPlane: new Vector3(),
    }))
    const chestCenter = new Vector3()
    const shoulderCenter = new Vector3()
    const chestRight = new Vector3()
    const chestUp = new Vector3()
    const chestForward = new Vector3()
    const elbowPoint = new Vector3()
    const wristPoint = new Vector3()
    const clapCenter = new Vector3()
    const handRoll = new Quaternion()
    const fromIdle = new Quaternion()
    const aimDirection = new Vector3()
    const layer = new Map()
    let base = records
    const rollFrom = new Vector3()
    const rollTo = new Vector3()
    const rollCross = new Vector3()
    const handPositions = [new Vector3(), new Vector3()]
    const clapRotation = new Quaternion()
    const contactPoint = new Vector3()
    const contactLocal = new Vector3()
    const torsoWidth = .51 * pose.position(limbs[0].arm).distanceTo(pose.position(limbs[1].arm))
    const torsoHeight = .64 * pose.position(bones.Hips).distanceTo(pose.position(bones.Neck))
    const clearDanceArms = createMuseumArmClearance(pose, bones, danceLimbs, strideScale, torsoWidth)
    let frameDelta = 0
    const shoeMeshes = []
    scene.traverse(mesh => {
        if (!mesh.isSkinnedMesh) return
        const indices = []
        for (let index = 0; index < mesh.geometry.attributes.position.count; index++) {
            mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld)
            if (point.y < floor + .33) indices.push(index)
            if (point.y < floor + .025) {
                danceLimbs[point.x * danceLimbs[0].sign >= 0 ? 0 : 1].sole.expandByPoint(point)
            }
        }
        if (indices.length) shoeMeshes.push({ mesh, indices })
    })
    for (const limb of danceLimbs) {
        const { min, max } = limb.sole
        const ankle = pose.position(limb.foot)
        const toAnkle = limb.footBasis.clone().invert()
        limb.supportPoints = [min.x, max.x].flatMap(x => [min.z, max.z].map(z =>
            new Vector3(x, min.y, z).sub(ankle).applyQuaternion(toAnkle)))
    }
    let changed = false

    function getPalmFrame(forward, across) {
        palmAcross.copy(across).addScaledVector(forward, -forward.dot(across)).normalize()
        palmNormal.crossVectors(forward, palmAcross)
        return palmRotation.setFromRotationMatrix(palmMatrix.makeBasis(palmAcross, palmNormal, forward))
    }

    function spreadFingers({ digits, spreadAxes }, amount) {
        const fan = [.43, .105, -.19, -.51]
        for (let index = 0; index < digits.length; index++) {
            digits[index][0].quaternion.multiply(offset.setFromAxisAngle(spreadAxes[index], amount * fan[index]))
        }
    }

    function articulateThumb({ thumb, thumbAxes, sign }, amount) {
        const opposition = [.64, .40, .24]
        for (let index = 0; index < thumb.length; index++) {
            thumb[index].quaternion.multiply(offset.setFromAxisAngle(thumbAxes[index], sign * amount * opposition[index]))
        }
    }

    // Blend a limb's direction first, then its twist. Blending whole rotations
    // takes the elbow off its arc, and swinging only from the idle pose spins a
    // limb about its length as it passes the opposite direction.
    function aimBlended(bone, child, direction, weight) {
        // (Seated, a hand has stayed where it rests while the chest moved: from there.)
        bone.quaternion.copy(seatedArms && rested.get(bone) || base.get(bone))
        pose.position(child, aimDirection).sub(pose.position(bone, rollTo)).normalize()
            .lerp(direction, weight).normalize()
        pose.aimBone(bone, child, aimDirection)
        fromIdle.copy(bone.quaternion)
        bone.quaternion.copy(restLocal.get(bone))
        pose.aimBone(bone, child, aimDirection)
        bone.quaternion.slerp(fromIdle, 1 - weight)
    }

    // Turn a hand about its own length toward a thumb direction.
    function rollHand(hand, handToPalm, forward, across, amount) {
        pose.orientation(hand, desired)
        palmRotation.copy(desired).multiply(handRoll.copy(handToPalm).invert())
        rollFrom.set(1, 0, 0).applyQuaternion(palmRotation)
        rollFrom.addScaledVector(forward, -rollFrom.dot(forward)).normalize()
        rollTo.copy(across).addScaledVector(forward, -across.dot(forward)).normalize()
        const angle = Math.atan2(forward.dot(rollCross.crossVectors(rollFrom, rollTo)), rollFrom.dot(rollTo))
        const steady = angle * (1 - smoothstep(Math.abs(angle), 2.05, 3.0))
        pose.setOrientation(hand, desired.premultiply(handRoll.setFromAxisAngle(forward, steady * amount)))
    }

    // Start an arm's elbow from where it already is, then ease to a new plane.
    function easeElbow(arm, elbow, weight) {
        pose.position(elbow, rollFrom).sub(pose.position(arm, rollTo)).normalize()
        bend.normalize().lerp(rollFrom, 1 - weight)
    }

    function armAt(index, x, y, z, blend) {
        const { arm, elbow, hand, fingers, sign } = limbs[index]
        pose.position(arm, target).add(point.set(sign * x, y, z))
        target.lerp(pose.position(hand, point), 1 - blend)
        pose.bendLimb(arm, elbow, hand, target, bend.set(sign * (.32 + .34 * Math.abs(x)), -.86, -.27))
        follow.copy(pose.position(hand, point)).sub(pose.position(elbow, target)).normalize()
        follow.lerp(point.set(sign * .12, lerp(-.25, .88, smoothstep(y, -.14, .42)), .8).normalize(), .40)
        pose.aimBone(hand, fingers, follow)
        // Blend the wrist independently so a gesture can settle into idle.
        hand.quaternion.slerp(records.get(hand), 1 - blend)
    }

    function turnJoint(bone, basis, pitch, yaw, roll) {
        offset.copy(basis).invert().multiply(desired.setFromEuler(euler.set(pitch, yaw, roll))).multiply(basis)
        bone.quaternion.multiply(offset)
    }

    function saveStance() {
        for (const { thigh, knee, foot, ankle, soleRotation, kneePlane } of stance) {
            pose.position(foot, ankle)
            pose.orientation(foot, soleRotation)
            pose.position(knee, kneePlane).sub(pose.position(thigh, point))
        }
    }

    function restoreStance(left = 1, right = left, kneeForward = .15) {
        const weights = [left, right]
        stance.forEach(({ thigh, knee, foot, ankle, soleRotation, kneePlane }, index) => {
            const weight = weights[index]
            if (weight < .002) return
            bend.copy(kneePlane)
            bend.z += kneeForward
            pose.position(foot, target).lerp(ankle, weight)
            if (kneeForward > .5) {
                // A tucked shoe faces away from the floor. Carry it with the shin
                // until the leg is under the body, then settle it on the sole.
                foot.quaternion.slerp(restLocal.get(foot), smoothstep(weight, 0, .40))
                pose.bendLimb(thigh, knee, foot, target, bend)
                pose.orientation(foot, desired).slerp(soleRotation, smootherstep(weight, .30, 1))
            } else {
                pose.orientation(foot, desired).slerp(soleRotation, weight)
                pose.bendLimb(thigh, knee, foot, target, bend)
            }
            pose.setOrientation(foot, desired)
        })
    }

    const rested = new Map()
    let seatedArms = false
    function saveArmrest({ arm, elbow, hand, wrist, rotation, elbowPlane }) {
        pose.position(hand, wrist)
        pose.orientation(hand, rotation)
        pose.position(elbow, elbowPlane).sub(pose.position(arm, point))
    }

    function restoreArmrest({ arm, elbow, hand, wrist, rotation, elbowPlane }) {
        pose.bendLimb(arm, elbow, hand, wrist, elbowPlane)
        pose.setOrientation(hand, rotation)
    }

    function clearChairArm({ arm, elbow, hand, digits, thumb, sign }) {
        const pad = MUSEUM_WHEELCHAIR_ARMREST
        const scale = scene.scale.x
        const padTop = pad.y + pad.height / 2
        function clearanceAt(position, radius) {
            const x = Math.abs(sign * position.x * scale - pad.x) - pad.width / 2
            const z = Math.abs(position.z * scale + pad.z) - pad.depth / 2
            const near = 1 - smoothstep(Math.max(x, z), .010, .064)
            return (padTop + radius - (position.y * scale + scene.position.y)) * near
        }
        for (let pass = 0; pass < 2; pass++) {
            pose.position(elbow, elbowPoint)
            pose.position(hand, wristPoint)
            let raise = 0
            let elbowRaise = 0
            for (const fraction of [0, .24, .5, .76, 1]) {
                contactPoint.lerpVectors(elbowPoint, wristPoint, fraction)
                const clearance = clearanceAt(contactPoint, lerp(.058, .047, fraction))
                raise = Math.max(raise, clearance)
                if (fraction <= .5) elbowRaise = Math.max(elbowRaise, clearance * (1 - fraction))
            }
            for (const finger of [thumb, ...digits]) {
                for (const joint of finger.slice(1)) {
                    raise = Math.max(raise, clearanceAt(pose.position(joint, contactPoint), .016))
                }
            }
            if (raise < .006) break
            pose.orientation(hand, desired)
            target.copy(wristPoint)
            target.y += Math.min(.123, raise * 1.18) / scale
            bend.copy(elbowPoint).sub(pose.position(arm, point)).normalize()
            bend.y += 4.8 * elbowRaise
            bend.x += sign * 3.1 * elbowRaise
            pose.bendLimb(arm, elbow, hand, target, bend)
            pose.setOrientation(hand, desired)
        }
    }

    function getChestFrame() {
        pose.position(limbs[1].arm, chestRight).sub(pose.position(limbs[0].arm, contactPoint))
            .normalize().multiplyScalar(limbs[1].sign)
        pose.position(bones.Neck, chestUp).sub(pose.position(hip, contactPoint))
        chestUp.addScaledVector(chestRight, -chestUp.dot(chestRight)).normalize()
        chestForward.crossVectors(chestRight, chestUp).normalize()
        pose.position(bones.Spine1, chestCenter).addScaledVector(chestForward, strideScale * .024)
    }

    // Evaluate the forearm and palm along their lengths, because a clear
    // wrist alone still lets the sleeve or the fingertips pass through a shirt.
    function chestCorrection(position, padding) {
        contactLocal.copy(position).sub(chestCenter)
        const width = contactLocal.dot(chestRight) / (torsoWidth + padding)
        const height = contactLocal.dot(chestUp) / (torsoHeight + padding)
        const crossSection = 1 - width * width - height * height
        if (crossSection <= 0) return 0
        const front = Math.sqrt(crossSection) * (strideScale * .146 + padding)
        const depth = contactLocal.dot(chestForward)
        // Leave room for an arm that's already behind the body when it swings.
        return Math.max(0, front - depth) * smoothstep(depth, -.24 * strideScale, -.08 * strideScale)
    }

    function clearArmFromChest(limb, weight) {
        if (weight < .002) return
        const { arm, elbow, hand, fingers, sign } = limb
        pose.position(elbow, elbowPoint)
        pose.position(hand, wristPoint)
        const elbowClearance = chestCorrection(elbowPoint, .043)
        const forearmClearance = chestCorrection(contactPoint.lerpVectors(elbowPoint, wristPoint, .56), .043)
        const palmClearance = chestCorrection(pose.position(fingers, contactPoint), .042)
        const depth = Math.max(chestCorrection(wristPoint, .052), forearmClearance, palmClearance)
        if (Math.max(depth, elbowClearance) < .002) return
        pose.orientation(hand, desired)
        target.copy(wristPoint).addScaledVector(chestForward, weight * depth)
        bend.copy(elbowPoint).sub(pose.position(arm, point)).normalize()
        bend.addScaledVector(chestForward, weight * (3.8 * elbowClearance + 1.9 * forearmClearance))
        bend.addScaledVector(chestRight, weight * sign * 1.5 * elbowClearance)
        pose.bendLimb(arm, elbow, hand, target, bend)
        pose.setOrientation(hand, desired)
    }

    function playPoint(seconds, blend, riding) {
        const frame = museumPointFrame(seconds)
        const { arm, elbow, hand, digits, sign } = pointArm
        performBody(frame, blend, riding)
        getChestFrame()
        if (!riding) performArm(danceLimbs[0], frame.arms[0], blend)

        // Cock the elbow, then drive the hand straight ahead at shoulder height.
        const reach = MathUtils.clamp(frame.reach, 0, 1.1) * blend
        const cock = frame.cock * blend * (riding ? .45 : 1)
        const aim = smoothstep(frame.hand, .12, .80) * blend
        pose.position(arm, elbowPoint)
        pose.position(hand, wristPoint)
        if (riding) wristPoint.copy(armrests[1].wrist)
        target.copy(wristPoint).lerp(point.copy(elbowPoint).addScaledVector(chestRight, sign * strideScale * .10)
            .addScaledVector(chestUp, -.235 * strideScale).addScaledVector(chestForward, .065 * strideScale), cock)
        point.copy(elbowPoint).add(bend.set(sign * .055, -.030, pointReach * .905))
        target.lerp(point, reach)
        target.y += strideScale * (riding ? .13 : .015) * Math.sin(Math.PI * MathUtils.clamp(reach, 0, 1))
        bend.copy(chestRight).multiplyScalar(sign * (.62 + .25 * cock)).addScaledVector(chestUp, -.80)
            .addScaledVector(chestForward, -.55 * cock - .05)
        easeElbow(arm, elbow, smoothstep(reach + cock, 0, .5))
        pose.bendLimb(arm, elbow, hand, target, bend)

        follow.copy(pose.position(hand, point)).sub(pose.position(elbow, target)).normalize()
        follow.lerp(point.set(sign * .04, -.012, 1), aim * .95).normalize()
        offset.copy(getPalmFrame(follow, point.set(sign * -.30, .95, .05))).multiply(handFrameInverse)
        pose.orientation(hand, desired)
        if (riding) desired.slerp(armrests[1].rotation, 1 - smoothstep(reach + cock, .05, .55))
        pose.setOrientation(hand, desired.slerp(offset, Math.max(aim * .96, .5 * cock)))

        // The other fingers close before the index finishes extending.
        const fist = Math.max(aim, smoothstep(cock, .25, .9))
        const [knuckle, middle, tip] = digits[0]
        pose.aimBone(knuckle, middle, follow)
        pose.aimBone(middle, tip, follow)
        knuckle.quaternion.slerp(records.get(knuckle), 1 - aim)
        middle.quaternion.slerp(records.get(middle), 1 - aim)
        for (const finger of fingerCurls) {
            desired.copy(finger.rest).multiply(offset.setFromAxisAngle(finger.axis, finger.angle))
            finger.bone.quaternion.slerp(desired, fist)
        }
        articulateThumb(danceLimbs[1], fist * .58)
        clearArmFromChest(danceLimbs[1], Math.max(reach, cock) * blend)
    }

    // Lay a whole-body performance over the current idle pose. The pelvis
    // leads, the feet stay planted unless the performance steps, and the arms
    // are aimed from the moving chest.
    // Everyone puts more or less of themselves into it.
    const inOwnWay = ([pitch, yaw, roll], tip = 0) => [pitch * manner.size, yaw * manner.turn, roll * manner.turn + tip]
    function performBody({ hip: travel, clavicles, feet, ...frame }, blend, riding) {
        const pelvis = inOwnWay(frame.pelvis)
        const spine = inOwnWay(frame.spine)
        const head = inOwnWay(frame.head, manner.tip * blend)
        travel = [travel[0] * Math.min(1.1, manner.turn), travel[1] * manner.bounce, travel[2] * Math.min(1.1, manner.size)]
        if (riding) armrests.forEach(saveArmrest)
        else {
            saveStance()
            hip.position.add(point.set(...travel).multiplyScalar(strideScale * blend).applyQuaternion(hipBasisInverse))
            turnJoint(hip, rigRest.Hips, ...pelvis.map(angle => angle * blend))
        }
        const bodyWeight = blend * (riding ? .55 : 1)
        for (const [name, share] of [['Spine', .30], ['Spine1', .36], ['Spine2', .34]]) {
            turnJoint(bones[name], rigRest[name], ...spine.map(angle => angle * share * bodyWeight))
        }
        turnJoint(bones.Neck, rigRest.Neck, ...head.map(angle => angle * .42 * blend))
        turnJoint(bones.Head, rigRest.Head, ...head.map(angle => angle * .58 * blend))
        limbs.forEach(({ clavicle, sign }, index) => {
            const { up: raise, forward } = clavicles[index]
            turnJoint(clavicle, rigRest[index ? 'RightShoulder' : 'LeftShoulder'], 0, -sign * forward * blend, sign * raise * blend)
        })
        seatedArms = riding
        if (riding) {
            armrests.forEach(restoreArmrest)
            for (const { arm, elbow, hand } of armrests) for (const bone of [arm, elbow, hand]) rested.set(bone, (rested.get(bone) ?? new Quaternion()).copy(bone.quaternion))
            return
        }
        feet?.forEach((step, index) => {
            if (!step) return
            const { ankle, soleRotation } = stance[index]
            // Pitch about the ball of the foot so a raised heel stays in contact.
            const pitch = step.heel * blend
            ankle.z += step.forward * strideScale * blend
            ankle.x += limbs[index].sign * (step.outward ?? 0) * strideScale * blend
            ankle.y += strideScale * (step.lift * blend + .145 * Math.max(0, Math.sin(pitch)) + .06 * Math.max(0, -Math.sin(pitch)))
            soleRotation.premultiply(offset.setFromEuler(euler.set(pitch, 0, 0)))
        })
        restoreStance()
    }

    function chestDirection(sign, [outward, upward, forward], result) {
        return result.copy(chestRight).multiplyScalar(sign * outward).addScaledVector(chestUp, upward)
            .addScaledVector(chestForward, forward).normalize()
    }

    function performArm(limb, gesture, blend) {
        const weight = gesture.weight * blend
        if (weight < .002) return
        const { arm, elbow, hand, fingers, sign, handToPalm, digits, curlAxes } = limb
        aimBlended(arm, elbow, chestDirection(sign, gesture.upper, point), weight)
        aimBlended(elbow, hand, chestDirection(sign, gesture.fore, point), weight)
        chestDirection(sign, gesture.hand, follow)
        getPalmFrame(follow, chestDirection(sign, gesture.thumb, target))
        twistForearm(limb, .58 * weight)
        aimBlended(hand, fingers, chestDirection(sign, gesture.hand, follow), weight)
        rollHand(hand, handToPalm, follow.copy(aimDirection), chestDirection(sign, gesture.thumb, target), weight)
        digits.forEach((digit, finger) => digit.forEach((bone, joint) => {
            bone.quaternion.multiply(offset.setFromAxisAngle(curlAxes[finger][joint],
                -sign * gesture.curl[finger] * [.72, .95, .52][joint] * weight))
        }))
        spreadFingers(limb, gesture.spread * weight)
        articulateThumb(limb, gesture.thumbIn * weight)
    }

    function playWave(seconds, blend, riding) {
        // Nobody hears a wave: it may come a little early or late.
        const own = seconds + manner.late * Math.sin(Math.PI * MathUtils.clamp(seconds / 3.34, 0, 1))
        const left = manner.left && !riding
        const frame = left ? museumMirrorFrame(museumWaveFrame(own, riding)) : museumWaveFrame(own, riding)
        const lead = left ? 0 : 1
        performBody(frame, blend, riding)
        getChestFrame()
        if (!riding) performArm(danceLimbs[1 - lead], frame.arms[1 - lead], blend)
        performArm(danceLimbs[lead], frame.arms[lead], blend)
        if (!riding) clearArmFromChest(danceLimbs[lead], blend * frame.arms[lead].weight)
    }

    function playClap(seconds, blend, riding) {
        const frame = museumClapFrame(seconds)
        const { reach, gap, contact, rise } = frame
        performBody(frame, blend, riding)
        if (reach < .002) return
        getChestFrame()
        clapCenter.copy(chestCenter).addScaledVector(chestUp, strideScale * (rise + .015))
            .addScaledVector(chestForward, strideScale * (.335 - .03 * (1 - contact)))
        for (let index = 0; index < danceLimbs.length; index++) {
            const limb = danceLimbs[index]
            const { arm, elbow, hand, handToPalm, palmPad, sign, digits, curlAxes } = limb
            pose.position(hand, handPositions[index])
            pose.orientation(hand, desired)
            if (riding) desired.slerp(armrests[index].rotation, 1 - smootherstep(reach, .15, .82))
            // One palm drives down and across the other, like a real clap.
            const open = 1 - contact
            follow.copy(chestUp).multiplyScalar(.50 + .09 * sign).addScaledVector(chestForward, .86)
                .addScaledVector(chestRight, -sign * (.04 - .20 * open)).normalize()
            point.copy(chestUp).multiplyScalar(.72).addScaledVector(chestForward, -.70)
                .addScaledVector(chestRight, sign * .10 * open)
            clapRotation.copy(getPalmFrame(follow, point)).multiply(handToPalm)
            desired.slerp(clapRotation, smootherstep(reach, .05, .78))
            contactPoint.copy(palmPad).applyQuaternion(desired)
            target.copy(clapCenter).addScaledVector(chestRight, sign * (.004 + strideScale * gap * (index ? 1.06 : .86)))
                .addScaledVector(chestUp, strideScale * gap * (index ? .20 : -.10) + sign * .004)
                .addScaledVector(chestForward, strideScale * -.10 * gap)
                .sub(contactPoint)
            target.lerp(handPositions[index], 1 - reach)
            // Lift along an arc rather than a straight line from the hips.
            const arc = Math.sin(Math.PI * reach)
            target.addScaledVector(chestForward, strideScale * .075 * arc).addScaledVector(chestRight, sign * strideScale * .045 * arc)
            if (riding) {
                target.y += .120 * arc
                const padTop = MUSEUM_WHEELCHAIR_ARMREST.y + MUSEUM_WHEELCHAIR_ARMREST.height / 2
                target.y = Math.max(target.y, (padTop + .177 * reach - scene.position.y) / scene.scale.x)
            }
            pose.bendLimb(arm, elbow, hand, target, bend.set(sign * (.48 + .22 * open),
                riding ? -.79 + .38 * reach : -.80, riding ? -.20 + .34 * reach : -.16))
            pose.setOrientation(hand, desired)
            digits.forEach((digit, finger) => digit.forEach((bone, joint) => {
                bone.quaternion.multiply(offset.setFromAxisAngle(curlAxes[finger][joint],
                    -sign * reach * blend * open * (.09 + .035 * finger) * [.8, 1, .5][joint]))
            }))
            spreadFingers(limb, reach * (.05 + .17 * open))
            articulateThumb(limb, reach * (.05 + .12 * contact))
        }
    }

    function playRenegade(seconds, blend) {
        const frame = museumRenegadeFrame(seconds)
        const ready = museumDanceReady(seconds)
        const pulse = .5 + .5 * Math.cos(2 * Math.PI * seconds * 138 / 60)
        frame.hip = [frame.hip[0], frame.hip[1] - .10 * ready - .030 * pulse, frame.hip[2]]
        frame.spine = [frame.spine[0] + .16 * ready + .04 * pulse, frame.spine[1], frame.spine[2]]
        frame.head = [frame.head[0] - .12 * ready + manner.nod * (1.6 * pulse - .5), frame.head[1], frame.head[2]]
        performBody(frame, blend, false)
        getChestFrame()
        const unit = pointReach / 2.95
        pose.position(danceLimbs[0].arm, shoulderCenter).lerp(pose.position(danceLimbs[1].arm, point), .5)
        danceLimbs.forEach((limb, index) => {
            const { arm, elbow, hand, fingers, sign, handToPalm, digits, curlAxes } = limb
            const { hand: [x, y, z], trail, open, lateOpen } = frame.arms[index]
            target.copy(shoulderCenter).addScaledVector(chestRight, x * unit)
                .addScaledVector(chestUp, y * unit).addScaledVector(chestForward, z * unit)
            target.lerp(pose.position(hand, point), 1 - blend)
            // Elbows drop for low hands, lift for high ones, and lead a hand
            // that reaches across the body.
            const across = smoothstep(-sign * x, -.5, 1.1)
            bend.copy(chestRight).multiplyScalar(sign * (.86 + .25 * across))
                .addScaledVector(chestUp, lerp(-.72, .10, smoothstep(y, -.6, 2.3)) + .30 * across)
                .addScaledVector(chestForward, -.42 + .50 * across + .18 * smoothstep(y, .4, 2))
            easeElbow(arm, elbow, blend)
            pose.bendLimb(arm, elbow, hand, target, bend)

            // The wrist trails the hand and lifts when a palm shows.
            follow.copy(pose.position(hand, point)).sub(pose.position(elbow, contactPoint)).normalize()
            wristPoint.copy(chestRight).multiplyScalar(trail[0] - x).addScaledVector(chestUp, trail[1] - y)
                .addScaledVector(chestForward, trail[2] - z)
            follow.addScaledVector(wristPoint.clampLength(0, 1), .42)
            follow.lerp(point.copy(chestUp).multiplyScalar(.95).addScaledVector(chestForward, .22), .66 * open).normalize()
            hand.quaternion.copy(restLocal.get(hand))
            pose.aimBone(hand, fingers, follow)
            point.copy(chestRight).multiplyScalar(-sign * (.35 + .65 * open))
                .addScaledVector(chestUp, .85 * (1 - open)).addScaledVector(chestForward, .25 * (1 - open))
            contactPoint.copy(point)
            getPalmFrame(follow, target.copy(contactPoint))
            twistForearm(limb, .5 * blend)
            pose.aimBone(hand, fingers, follow)
            rollHand(hand, handToPalm, follow, contactPoint, .85)
            hand.quaternion.slerp(records.get(hand), 1 - blend)
            for (let finger = 0; finger < digits.length; finger++) {
                const curl = lerp(.62 + .09 * finger, .10 + .045 * finger, finger % 2 ? lateOpen : open) * blend
                digits[finger].forEach((bone, joint) => {
                    bone.quaternion.multiply(offset.setFromAxisAngle(curlAxes[finger][joint], -sign * curl * [.75, .95, .55][joint]))
                })
            }
            spreadFingers(limb, .34 * open * blend)
            articulateThumb(limb, lerp(.46, .06, open) * blend)
        })
        clearDanceArms(blend, frameDelta)
    }

    function playCapture(clip, phase, blend, lift) {
        const frame = MathUtils.clamp(phase, 0, 1) * (clip.hips.length - 1)
        const center = museumEmoteFrame(clip.hips, frame)
        point.set(center(0), center(1), center(2)).multiplyScalar(hipHeight / standScale)
        point.x *= .36
        point.z *= .24
        point.y += lift
        hip.position.add(point.multiplyScalar(blend).applyQuaternion(hipBasisInverse))
        for (const [name, samples] of Object.entries(clip.rotation)) {
            const bone = bones[name]
            museumCaptureRotation(samples, frame, offset, desired).multiply(rigRest[name])
            pose.setOrientation(bone, offset)
            bone.quaternion.slerp(records.get(bone), 1 - blend)
        }
        for (const [name, samples] of Object.entries(clip.direction)) {
            const direction = museumEmoteFrame(samples, frame)
            aimBlended(bones[name], bones[CAPTURE_CHILDREN[name]],
                point.set(direction(0), direction(1), direction(2)).normalize(), blend)
        }
    }

    function playLaugh(seconds, blend, riding) {
        const frame = museumLaughPose(seconds)
        performBody(frame, blend, riding)
        if (riding) return
        getChestFrame()
        performArm(danceLimbs[0], frame.arms[0], blend)

        // One hand holds the ribs while the other drops to the thigh.
        const { arm, elbow, hand, handToPalm, sign, digits, curlAxes } = danceLimbs[1]
        const brace = frame.held * blend
        const [outward, upward, forward] = frame.bellyHand
        target.copy(chestCenter).addScaledVector(chestRight, sign * outward * strideScale)
            .addScaledVector(chestUp, upward * strideScale)
            .addScaledVector(chestForward, strideScale * (.205 + forward))
        target.lerp(pose.position(hand, point), 1 - brace)
        target.addScaledVector(chestForward, strideScale * .09 * Math.sin(Math.PI * brace))
        bend.copy(chestRight).multiplyScalar(sign * .85).addScaledVector(chestUp, -.72).addScaledVector(chestForward, -.12)
        easeElbow(arm, elbow, smoothstep(brace, 0, .6))
        pose.bendLimb(arm, elbow, hand, target, bend)
        follow.copy(chestRight).multiplyScalar(-sign).addScaledVector(chestUp, .20)
            .addScaledVector(chestForward, .04).normalize()
        point.copy(chestUp).addScaledVector(chestForward, .30).addScaledVector(chestRight, sign * .2)
        offset.copy(getPalmFrame(follow, point)).multiply(handToPalm)
        pose.orientation(hand, desired).slerp(offset, brace)
        pose.setOrientation(hand, desired)
        digits.forEach((digit, finger) => digit.forEach((bone, joint) => {
            bone.quaternion.multiply(offset.setFromAxisAngle(curlAxes[finger][joint],
                -sign * (.20 + .05 * finger) * [.7, .8, .4][joint] * brace))
        }))
        spreadFingers(danceLimbs[1], .10 * brace)

        const slap = frame.slap * blend
        if (slap > .002) {
            const free = danceLimbs[0]
            const thighAlong = pose.position(free.knee, wristPoint).clone().sub(pose.position(free.thigh, elbowPoint))
            target.copy(elbowPoint).addScaledVector(thighAlong, .80)
                .add(point.set(free.sign * .035, .058, .105).multiplyScalar(strideScale))
            target.lerp(pose.position(free.hand, contactPoint), 1 - slap)
            target.z += strideScale * .06 * Math.sin(Math.PI * slap)
            pose.bendLimb(free.arm, free.elbow, free.hand, target, bend.set(free.sign * .75, -.1, -.65))
            follow.copy(thighAlong).normalize()
            follow.x -= free.sign * .25
            follow.normalize()
            offset.copy(getPalmFrame(follow, point.set(-free.sign, .1, .25))).multiply(free.handToPalm)
            pose.orientation(free.hand, desired).slerp(offset, slap * .9)
            pose.setOrientation(free.hand, desired)
        }
        clearArmFromChest(danceLimbs[1], blend * frame.held)
        clearArmFromChest(danceLimbs[0], blend * (1 - frame.slap))
        const wipe = frame.wipe * blend
        if (wipe > .002) wipeEye(danceLimbs[0], bones.LeftEye, wipe, frame.stroke)
    }

    // The side of the first finger drawn outward under the eye.
    function wipeEye({ arm, elbow, hand, handToPalm, sign, digits, curlAxes }, eye, weight, stroke) {
        pose.position(eye, wristPoint)
        pose.position(hand, elbowPoint)
        follow.set(-sign * .62, .74, .12).normalize()
        offset.copy(getPalmFrame(follow, point.set(sign * .3, .35, -.9))).multiply(handToPalm)
        pose.orientation(hand, desired).slerp(offset, weight)
        // The wrist sits a hand's length down and out from the finger.
        target.copy(wristPoint).add(point.set(sign * (.012 + .030 * stroke), -.026 - .008 * stroke, .034).multiplyScalar(1 / standScale))
            .addScaledVector(follow, -pointReach * .26)
        target.lerp(elbowPoint, 1 - weight)
        target.z += strideScale * .10 * Math.sin(Math.PI * weight)
        pose.bendLimb(arm, elbow, hand, target, bend.set(sign * .55, -.80, .10))
        pose.setOrientation(hand, desired)
        digits.forEach((digit, finger) => digit.forEach((bone, joint) => {
            bone.quaternion.multiply(offset.setFromAxisAngle(curlAxes[finger][joint], -sign * weight * (finger ? .62 + .1 * finger : .12) * [.8, 1, .5][joint]))
        }))
    }

    function playBackflip(progress, blend) {
        const phase = museumEmoteFrame(FLIP_TIMING, progress * (FLIP_TIMING.length - 1))(0)
        const flight = MathUtils.clamp((progress - .395) / .283, 0, 1)
        const lift = .78 * flight * (1 - flight)
        const frame = museumFlipFrame(progress)
        saveStance()
        // The capture ends folded over. Hand the catch to a knee-led landing
        // that brings the chest up over the feet.
        playCapture(capturedMotion.backflip, phase, blend * frame.capture, lift)
        hip.position.add(point.set(...frame.hip).multiplyScalar(strideScale * blend).applyQuaternion(hipBasisInverse))
        turnJoint(hip, rigRest.Hips, frame.pelvis * blend, 0, 0)
        for (const name of ['Spine', 'Spine1', 'Spine2']) turnJoint(bones[name], rigRest[name], frame.spine * blend / 3, 0, 0)
        turnJoint(bones.Neck, rigRest.Neck, frame.head * blend * .45, 0, 0)
        turnJoint(bones.Head, rigRest.Head, frame.head * blend * .55, 0, 0)

        // Keep contact through the crouch and catch, then let the original
        // capture carry both legs during the airborne tuck.
        const load = 1 - smootherstep(progress, .344, .417)
        const leftCatch = smootherstep(progress, .580, .690)
        const rightCatch = smootherstep(progress, .592, .702)
        restoreStance(Math.max(load, leftCatch), Math.max(load, rightCatch),
            lerp(.15, 1.4, smoothstep(progress, .04, .20) * (1 - smoothstep(progress, .86, .99))))
        const landed = smootherstep(progress, .62, .72)
        if (landed > 0) {
            getChestFrame()
            // Take the arms from the tuck, not from the idle pose under it.
            for (const { arm, elbow, hand } of danceLimbs) {
                for (const bone of [arm, elbow, hand]) layer.set(bone, (layer.get(bone) ?? new Quaternion()).copy(bone.quaternion))
            }
            base = layer
            danceLimbs.forEach((limb, index) => {
                const gesture = frame.arms[index]
                performArm(limb, { ...gesture, weight: gesture.weight * landed }, blend)
            })
            base = records
        }
        const tuck = smootherstep(progress, .435, .527) * (1 - smootherstep(progress, .586, .658))
        const push = smootherstep(progress, .341, .396) * (1 - smootherstep(progress, .415, .469))
        for (const limb of danceLimbs) {
            spreadFingers(limb, -.21 * blend * tuck)
            articulateThumb(limb, .60 * tuck * blend)
            turnJoint(limb.toe, limb.toeBasis, -.29 * push * blend + .105 * tuck * blend, 0, 0)
        }
    }

    function playWorm(seconds, blend) {
        const frame = museumWormFrame(seconds)
        frame.sway *= 1.5 * manner.turn * (manner.left ? -1 : 1)
        saveStance()
        armrests.forEach(saveArmrest)
        pose.position(hip, point)
        target.set(strideScale * (.032 * frame.sway + .059 * danceLimbs[0].sign * frame.rise),
            floor + strideScale * frame.hipY - point.y, strideScale * frame.hipZ)
        hip.position.add(target.multiplyScalar(blend).applyQuaternion(hipBasisInverse))

        applyDanceRotation('Hips', frame.pelvis, .034 * frame.sway, .041 * frame.sway, blend)
        applyDanceRotation('Spine', frame.waist, .028 * frame.sway, .03 * frame.sway, blend)
        applyDanceRotation('Spine1', frame.ribs, -.035 * frame.sway, .022 * frame.sway, blend)
        applyDanceRotation('Spine2', frame.chest, -.043 * frame.sway, -.045 * frame.sway, blend)
        applyDanceRotation('Neck', lerp(frame.chest, frame.head, .64), -.035, .021, blend)
        applyDanceRotation('Head', frame.head, -.065, .032, blend)

        const footWeight = blend * frame.feet
        for (let index = 0; index < danceLimbs.length; index++) {
            const limb = danceLimbs[index]
            const { sign, arm, elbow, hand, handToPalm, palmPad, thigh, knee, foot, footBasis, ankleY, supportPoints } = limb
            const step = index === 0 ? frame.handStep : .75 * frame.trailingStep
            const palmLift = index === 0 ? frame.leadLift : frame.trailingLift
            const palmReach = index === 0 ? frame.leadReach : frame.trailingReach
            const handWeight = blend * frame.hands * (1 - .24 * frame.rise * index)
            follow.set(sign * (.067 + .075 * step), -.035 + .28 * step + .79 * palmLift, 1).normalize()
            offset.copy(getPalmFrame(follow, point.set(-sign, 0, 0))).multiply(handToPalm)
            point.copy(palmPad).applyQuaternion(offset)
            target.set(sign * strideScale * .306,
                floor + strideScale * (frame.palmY - .028 + .038 * step + .61 * palmLift) - point.y,
                strideScale * (frame.palmZ - .027 * index + .048 * step + palmReach) - point.z)
                .lerp(armrests[index].wrist, 1 - handWeight)
            pose.bendLimb(arm, elbow, hand, target,
                bend.set(sign * (.67 + .17 * step - .19 * palmLift), -.19 + .17 * step + .39 * palmLift, -.65))
            pose.setOrientation(hand, desired.copy(armrests[index].rotation).slerp(offset, handWeight))
            spreadFingers(limb, handWeight * (.22 + .13 * palmLift))
            for (let finger = 0; finger < limb.digits.length; finger++) {
                const curl = palmLift * handWeight * (.13 + .09 * finger)
                limb.digits[finger].forEach((bone, joint) =>
                    bone.quaternion.multiply(offset.setFromAxisAngle(limb.curlAxes[finger][joint], -sign * curl * (joint + 1) / 3)))
            }

            const stepUnder = index === 0 ? frame.leadFoot : frame.trailingFoot
            target.set(sign * strideScale * (.116 + .05 * stepUnder),
                ankleY + strideScale * lerp(frame.ankleY + .033 * frame.sway * sign, .014, stepUnder),
                strideScale * lerp(frame.ankleZ + .02 * index, index === 0 ? .21 : -.03, stepUnder))
                .lerp(stance[index].ankle, 1 - footWeight)
            offset.setFromEuler(euler.set(lerp(frame.anklePitch, .08, stepUnder), sign * .10, 0)).multiply(footBasis)
            desired.copy(stance[index].soleRotation).slerp(offset, footWeight)
            const lowest = lowestShoePoint(supportPoints, desired, target.y)
            target.y += Math.max(0, floor - lowest)
            bend.set(sign * (.18 + .045 * frame.sway), -Math.sin(frame.pelvis), Math.cos(frame.pelvis))
            pose.bendLimb(thigh, knee, foot, target, bend)
            pose.setOrientation(foot, desired)
        }
    }

    function applyDanceDirection(bone, child, x, y, z, blend) {
        aimBlended(bone, child, point.set(x, y, z).normalize(), blend)
    }

    function applyDanceRotation(name, pitch, yaw, roll, blend) {
        const bone = bones[name]
        offset.setFromEuler(euler.set(pitch, yaw, roll)).multiply(rigRest[name])
        pose.setOrientation(bone, offset)
        bone.quaternion.slerp(records.get(bone), 1 - blend)
    }

    function twistForearm({ elbow, hand, forearmAcross }, amount) {
        pose.position(hand, point).sub(pose.position(elbow, bend)).normalize()
        pose.orientation(elbow, desired)
        bend.copy(forearmAcross).applyQuaternion(desired)
        bend.addScaledVector(point, -point.dot(bend)).normalize()
        palmAcross.copy(target).addScaledVector(point, -point.dot(target)).normalize()
        const angle = Math.atan2(point.dot(palmNormal.crossVectors(bend, palmAcross)), bend.dot(palmAcross))
        // A thumb-side landmark can flip at an occlusion. Fade the twist as it
        // approaches the ambiguous half turn to keep the elbow from snapping.
        const continuousAngle = MathUtils.clamp(angle, -1.27, 1.27)
            * (1 - smoothstep(Math.abs(angle), 1.92, Math.PI))
        pose.setOrientation(elbow, desired.premultiply(offset.setFromAxisAngle(point,
            continuousAngle * amount)))
    }

    function danceArm(limb, index, sample, wristSample, blend) {
        const section = 12 + 19 * index
        const { clavicle, arm, elbow, hand, fingers, digits, curlAxes, sign, handToPalm } = limb
        pose.position(arm, target).sub(pose.position(clavicle, point))
        target.y += sample(section + 17) * strideScale
        target.z += sample(section + 18) * strideScale
        aimBlended(clavicle, arm, target.normalize(), blend)

        applyDanceDirection(arm, elbow, sample(section), sample(section + 1), sample(section + 2), blend)
        applyDanceDirection(elbow, hand, sample(section + 3), sample(section + 4), sample(section + 5), blend)
        follow.set(wristSample(section + 6), wristSample(section + 7), wristSample(section + 8)).normalize()
        target.set(sample(section + 9), sample(section + 10), sample(section + 11))
        const palmWeight = sample(section + 12) * smoothstep(bend.crossVectors(follow, target).lengthSq(), .065, .21)
        aimBlended(hand, fingers, follow, blend)
        if (palmWeight > .002) rollHand(hand, handToPalm, follow.copy(aimDirection), target, .74 * palmWeight * blend)
        for (let finger = 0; finger < digits.length; finger++) {
            const followThrough = .10 + .16 * Math.abs(sample(section + 7) - wristSample(section + 7))
            const curl = lerp(followThrough,
                wristSample(section + 13 + finger), palmWeight) * blend
            for (let joint = 0; joint < digits[finger].length; joint++) {
                const bone = digits[finger][joint]
                bone.quaternion.multiply(offset.setFromAxisAngle(curlAxes[finger][joint], -sign * curl * [.47, .79, .52][joint]))
            }
        }
    }

    function danceLeg(limb, section, sample, blend) {
        const { thigh, knee, foot, toe, ankleY } = limb
        target.set(strideScale * sample(section), ankleY + strideScale * sample(section + 1),
            strideScale * sample(section + 2)).lerp(pose.position(foot, point), 1 - blend)
        bend.set(sample(section + 3), sample(section + 4), sample(section + 5) + .23)
        pose.bendLimb(thigh, knee, foot, target, bend)
        applyDanceDirection(foot, toe, sample(section + 6), MathUtils.clamp(sample(section + 7), -.75, .69),
            sample(section + 8), blend)
    }

    function lowestShoePoint(supportPoints, rotation, ankleHeight) {
        let lowest = Infinity
        for (const support of supportPoints) {
            lowest = Math.min(lowest, point.copy(support).applyQuaternion(rotation).y + ankleHeight)
        }
        return lowest
    }

    function griddyFoot(limb, step, velocity, rise, blend) {
        const { thigh, knee, foot, toe, sign, ankleY, footBasis, toeBasis } = limb
        const pitch = step.pitch * blend
        offset.setFromEuler(euler.set(-pitch, sign * .11 * blend, 0))
        // Change the ankle position around the sole contact so pulling the
        // toes up on a heel strike doesn't drag the heel above the floor.
        point.set(0, floor - ankleY, pitch > 0 ? -.069 : .131)
        follow.copy(point).applyQuaternion(offset).sub(point)
        pose.position(foot, target)
        target.x = lerp(target.x, sign * (.115 + step.lateral) + step.travelTime * velocity.x / standScale, blend)
        target.y = lerp(target.y, ankleY + step.lift + Math.max(0, rise) * .46, blend)
        target.z = lerp(target.z, step.forward + step.travelTime * velocity.z / standScale, blend)
        target.sub(follow)
        pose.bendLimb(thigh, knee, foot, target, bend.set(sign * .15, 0, 1))
        pose.setOrientation(foot, desired.copy(offset).multiply(footBasis))
        foot.quaternion.slerp(records.get(foot), 1 - blend)
        turnJoint(toe, toeBasis, -step.toeBend * blend, 0, 0)
    }

    // Swing the hands around the hips rather than through them.
    function clearHips({ arm, elbow, hand, fingers, sign }, weight) {
        pose.position(hip, elbowPoint)
        pose.position(hand, wristPoint)
        let outward = 0
        for (const joint of [hand, fingers]) {
            pose.position(joint, contactPoint).sub(elbowPoint)
            const level = smoothstep(contactPoint.y, -.46 * strideScale, -.30 * strideScale)
                * (1 - smoothstep(contactPoint.y, .18 * strideScale, .34 * strideScale))
            const beside = 1 - smoothstep(Math.abs(contactPoint.z), .16 * strideScale, .36 * strideScale)
            outward = Math.max(outward, (.315 * strideScale - sign * contactPoint.x) * level * beside)
        }
        if (outward < .0005) return
        pose.orientation(hand, desired)
        pose.position(elbow, bend).sub(pose.position(arm, point))
        bend.x += sign * outward * 1.6
        wristPoint.x += sign * outward * weight
        pose.bendLimb(arm, elbow, hand, wristPoint, bend)
        pose.setOrientation(hand, desired)
    }

    function griddyGlasses(limb, eye, weight) {
        const { arm, elbow, hand, handToPalm, sign, digits, curlAxes, thumb } = limb
        pose.position(eye, target).add(point.set(sign * .025, -.036, .132))
        target.lerp(pose.position(hand, point), 1 - weight)
        pose.bendLimb(arm, elbow, hand, target, bend.set(sign * .67, -.79, -.27))
        follow.set(sign * .14, .94, .28).normalize()
        point.set(-sign, .1, .1)
        offset.copy(getPalmFrame(follow, point)).multiply(handToPalm)
        pose.orientation(hand, desired).slerp(offset, weight)
        pose.setOrientation(hand, desired)

        // The index and thumb form the small ring as the hands rise past the cheeks.
        const indexFlex = [.86, 1.13, .45]
        for (let joint = 0; joint < digits[0].length; joint++) {
            digits[0][joint].quaternion.multiply(offset.setFromAxisAngle(curlAxes[0][joint],
                -sign * indexFlex[joint] * weight))
        }
        spreadFingers(limb, .24 * weight)
        pose.position(digits[0][2], target).add(point.set(sign * .014, .005, .004))
        target.lerp(pose.position(thumb[2], point), 1 - weight)
        pose.bendLimb(...thumb, target, bend.set(sign * .14, -.26, .91))
    }

    function playDance(id, beat, beatSeconds, blend, velocity) {
        const { beats, frames } = danceMotion[id]
        const frame = euclideanModulo(beat, beats) / beats * frames.length
        const sampleFrame = museumEmoteFrame(frames, frame, true)
        const wristFrame = museumEmoteFrame(frames, frame - .57, true)
        const sample = channel => .001 * sampleFrame(channel)
        const wristSample = channel => .001 * wristFrame(channel)
        const griddy = id === 'griddy' ? griddyBody(beat) : null
        const ready = museumDanceReady(beat * beatSeconds)
        // Down into each beat and nodding with it, each in their own measure.
        const pulse = .5 + .5 * Math.cos(2 * Math.PI * beat)

        // Samples hold pelvis translation, pelvis/chest/head rotations, then
        // nineteen channels per arm and nine per leg.
        const load = griddy?.load ?? 0
        const x = griddy ? .39 * sample(0) + .020 * load : sample(0)
        const y = (griddy ? griddy.rise * lerp(1, manner.bounce, .5) - .061 + .22 * sample(1) : sample(1)) - .034 * manner.bounce * pulse - .10 * ready
        const z = griddy ? .024 + .48 * sample(2) : sample(2)
        hip.position.add(point.set(x, y, z)
            .multiplyScalar(strideScale * blend).applyQuaternion(hipBasisInverse))
        applyDanceRotation('Hips', sample(3) + .10 * ready, sample(4) * manner.turn + .062 * load, sample(5) * manner.turn + .072 * load, blend)
        const [pitch, yaw, roll] = [sample(6) + .16 * ready + .05 * (manner.size - 1) + .035 * manner.bounce * pulse, sample(7) * manner.turn, sample(8) * manner.turn]
        for (const [name, weight] of [['Spine', .27], ['Spine1', .62], ['Spine2', 1]]) {
            applyDanceRotation(name, lerp(sample(3), pitch, weight), lerp(sample(4), yaw, weight),
                lerp(sample(5) + .066 * load, roll - .096 * load, weight), blend)
        }
        applyDanceRotation('Neck', lerp(pitch, sample(9), .45), lerp(yaw, sample(10), .45),
            lerp(roll, sample(11), .45), blend)
        const travelLook = griddy && velocity.lengthSq() > .02 ? MathUtils.clamp(velocity.x * .06, -.13, .13) : 0
        applyDanceRotation('Head', sample(9) - .023 * load + manner.nod * (1.6 * pulse - .5) - .12 * ready, sample(10) + travelLook, sample(11) + .018 * load + manner.tip, blend)
        danceLimbs.forEach((limb, index) => {
            danceArm(limb, index, sample, wristSample, blend)
            if (griddy) {
                clearHips(limb, blend)
                if (griddy.glasses > .002) {
                    griddyGlasses(limb, index ? bones.RightEye : bones.LeftEye, griddy.glasses * blend)
                }
                griddyFoot(limb, griddyStep(beat, index, beatSeconds), velocity, griddy.rise, blend)
            } else danceLeg(limb, 50 + 9 * index, sample, blend)
        })
    }

    // Captured landmarks say little about how far a forearm or shoe is turned
    // about its own length, so that turn can jump between two samples. Limit it
    // to the speed of a real joint without moving where the limb points.
    const twists = limbs.flatMap(({ arm, elbow, hand, fingers, thigh, knee, foot, toe }) => [
        [bones.Spine2, arm, elbow], [bones.Spine2, elbow, hand], [bones.Spine2, hand, fingers],
        [hip, thigh, knee], [hip, knee, foot], [hip, foot, toe],
    ]).map(([frame, bone, child]) => ({ frame, bone, axis: child.position.clone().normalize(),
        shown: new Quaternion(), full: new Quaternion() }))
    const elbows = limbs.map(({ arm, elbow, hand }) => ({ arm, elbow, hand, shown: new Vector3(),
        shoulderAt: new Vector3(), wristAt: new Vector3(), plane: new Vector3(), axis: new Vector3(), handTurn: new Quaternion() }))
    const twistStep = new Quaternion()
    const frameInverse = new Quaternion()
    let twisting = 0

    function readTwists() {
        for (const { frame, bone, shown } of twists) {
            shown.copy(pose.orientation(frame, frameInverse).invert()).multiply(pose.orientation(bone, twistStep))
        }
        for (const limb of elbows) {
            readElbow(limb)
            limb.shown.copy(limb.plane).applyQuaternion(pose.orientation(bones.Spine2, frameInverse).invert())
        }
    }

    function readElbow({ arm, elbow, hand, shoulderAt, wristAt, plane, axis }) {
        pose.position(arm, shoulderAt)
        pose.position(hand, wristAt)
        axis.copy(wristAt).sub(shoulderAt).normalize()
        pose.position(elbow, plane).sub(shoulderAt)
        plane.addScaledVector(axis, -plane.dot(axis))
    }

    // Swing an elbow around the line from shoulder to wrist no faster than a
    // person can, leaving the hand where the gesture put it.
    function limitElbows(delta) {
        let excess = 0
        for (const limb of elbows) {
            const { arm, elbow, hand, shown, wristAt, plane, axis, handTurn } = limb
            readElbow(limb)
            pose.orientation(bones.Spine2, frameInverse)
            rollFrom.copy(shown).applyQuaternion(frameInverse)
            rollFrom.addScaledVector(axis, -rollFrom.dot(axis))
            const bent = plane.length()
            if (rollFrom.lengthSq() > 1e-8 && bent > .004) {
                const angle = Math.atan2(axis.dot(rollCross.crossVectors(rollFrom, plane)), rollFrom.dot(plane))
                const turn = MathUtils.clamp(angle, -ELBOW_SPEED * delta, ELBOW_SPEED * delta)
                if (Math.abs(angle - turn) > .002) {
                    excess = Math.max(excess, Math.abs(angle - turn))
                    plane.copy(rollFrom).normalize().applyAxisAngle(axis, turn).multiplyScalar(bent)
                    pose.orientation(hand, handTurn)
                    pose.bendLimb(arm, elbow, hand, wristAt, rollTo.copy(plane))
                    pose.setOrientation(hand, handTurn)
                }
            }
            shown.copy(plane).applyQuaternion(frameInverse.invert())
        }
        return excess
    }

    function limitTwists(delta) {
        for (const { bone, full } of twists) pose.orientation(bone, full)
        const limit = TWIST_SPEED * delta
        let excess = 0
        for (const { frame, bone, axis, shown, full } of twists) {
            pose.orientation(frame, frameInverse).invert()
            twistStep.copy(shown).invert().multiply(frameInverse).multiply(full)
            const turn = 2 * Math.atan2(twistStep.x * axis.x + twistStep.y * axis.y + twistStep.z * axis.z, twistStep.w)
            const angle = Math.atan2(Math.sin(turn), Math.cos(turn))
            const trim = MathUtils.clamp(angle, -limit, limit) - angle
            excess = Math.max(excess, Math.abs(trim))
            full.multiply(twistStep.setFromAxisAngle(axis, trim))
            pose.setOrientation(bone, full)
            shown.copy(frameInverse).multiply(full)
        }
        return excess
    }

    function savePose() {
        hipBase.copy(hip.position)
        for (const [bone, quaternion] of records) quaternion.copy(bone.quaternion)
        changed = true
    }

    function groundContact(wholeBody) {
        scene.parent.updateWorldMatrix(true, false)
        scene.updateMatrixWorld(true)
        const ground = scene.parent.getWorldPosition(rigPosition).y
        if (wholeBody) {
            scene.position.y += Math.max(0, ground - bounds.setFromObject(scene, true).min.y)
            return
        }
        let lowest = ground
        for (const { mesh, indices } of shoeMeshes) {
            for (const index of indices) {
                mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld)
                lowest = Math.min(lowest, point.y)
            }
        }
        scene.position.y += MathUtils.clamp(ground - lowest, -.24, .42)
    }

    return {
        clear() {
            if (!changed) return
            hip.position.copy(hipBase)
            for (const [bone, quaternion] of records) bone.quaternion.copy(quaternion)
            changed = false
        },
        compact(amount) {
            if (amount < .01) return
            savePose()
            armAt(0, .018, -.62, .018, amount)
            armAt(1, .018, -.62, .018, amount)
        },
        settle(emote, riding, delta) {
            if (emote && riding) danceLimbs.forEach(clearChairArm)
            if (emote || twisting > 0) {
                if (!changed) savePose()
                const excess = Math.max(limitElbows(delta), limitTwists(delta))
                twisting = emote || excess > .004 ? 1 : 0
            }
            if (emote && !riding) groundContact(emote.id === 'backflip' || emote.id === 'worm')
        },
        resetTwists() {
            twisting = 0
        },
        clearDanceTransition(weight) {
            // Add clearance as the arms uncross, without changing either endpoint.
            clearDanceArms(1.95 * weight * (1 - weight))
        },
        update(action, riding, velocity, delta) {
            frameDelta = delta
            const { emote, seconds } = action ?? {}
            if (!emote) return
            const fadeIn = emote.bpm ? .32 : .23
            const fadeOut = emote.id === 'backflip' ? .20 : .34
            const blend = MathUtils.smootherstep(seconds, 0, fadeIn)
                * (emote.duration ? 1 - MathUtils.smootherstep(seconds, emote.duration - fadeOut, emote.duration) : 1)
            savePose()
            if (!twisting) readTwists()
            seatedArms = false
            if (blend < .001) return
            if (emote.id === 'point') playPoint(seconds, blend, riding)
            else if (emote.id === 'laugh') playLaugh(seconds, blend, riding)
            else if (emote.id === 'backflip') playBackflip(seconds / emote.duration, blend)
            else if (emote.id === 'worm') playWorm(seconds, blend)
            else if (emote.id === 'renegade') playRenegade(seconds, blend)
            else if (emote.bpm) playDance(emote.id, seconds * emote.bpm / 60, 60 / emote.bpm, blend, velocity)
            else if (emote.id === 'wave') playWave(seconds, blend, riding)
            else if (emote.id === 'clap') playClap(seconds, blend, riding)
        },
    }
}
