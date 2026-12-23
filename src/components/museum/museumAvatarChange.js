import { MathUtils, Quaternion, Vector3 } from 'three'
import { museumTorsoBones } from './museumAvatarPose'

const { lerp, smootherstep } = MathUtils

// Sitting down and getting up. The seated poses are set at once, and the body
// is put straight onto the seat, half a metre behind where it stood: it used to
// snap between two frames. This holds the pose, and the place, the visitor was
// last seen in and carries the body from there into the new one. An emote broken
// off half way goes the same way: up off the floor from the Worm, or only the hips
// and legs where the arms have their own way back (createMuseumEmoteBlend).
//
// Taking a seat (`seat: 'down'`) is a step back with each foot and then the
// hips going down behind them, the chest folding forward to balance; getting up
// ('up') the chest goes first, the hips come up over the shoes, and then the feet step out.
export const MUSEUM_POSE_CHANGE = Object.freeze({
    seconds: 0.5, dip: 0.035,
    // Shares of the change in which the body moves back or forward, up or down,
    // the limbs find their new pose, and each foot takes its step.
    down: { seconds: 1.2, dip: 0, bow: 0.6, back: [0, 0.6], height: [0.26, 0.92], limbs: [0.2, 0.95], fold: [0.12, 1], feet: [[0.02, 0.3], [0.24, 0.54]],
        // The hands feel for the seat before the weight goes on to it; then the body sinks in and rocks back a little.
        hands: [0.16, 0.42, 0.74, 1], settle: [0.74, 1] },
    up: { seconds: 1.15, dip: 0, bow: 0.7, back: [0.1, 0.95], height: [0.14, 0.7], limbs: [0.12, 0.85], fold: [0, 0.72], feet: [[0.42, 0.72], [0.66, 0.97]],
        // Hands to the knees (or the armrests), a push, and let go on the way up.
        hands: [0, 0.15, 0.4, 0.66], settle: null },
    // Where they go (m): beside the hips on a bench, on a wheelchair's armrests, and on the knees.
    edge: [0.25, -0.05, 0.03], armrest: [0.36, 0.235, 0.2], knee: [0.015, 0.105, -0.03],
    sink: 0.02, rock: 0.1,
    // How high each foot is picked up (m).
    lift: 0.07,
    // Further off than this (m) it was not a seat they stepped back onto.
    furthest: 1.3,
})
const LOWER_BODY = /^(Hips|(Left|Right)(UpLeg|Leg|Foot|ToeBase))$/
const SIDEWAYS = new Vector3(1, 0, 0)

export function createMuseumPoseChange(scene, bones, pose = null) {
    const hips = bones.Hips
    const joints = Object.entries(bones).map(([name, bone]) => ({ bone, lower: LOWER_BODY.test(name), from: new Quaternion(), own: new Quaternion() }))
    const hipsFrom = new Vector3()
    const hipsOwn = new Vector3()
    const torso = pose ? museumTorsoBones(bones) : []
    const feet = pose ? ['Left', 'Right'].map(side => ({ thigh: bones[side + 'UpLeg'], knee: bones[side + 'Leg'], foot: bones[side + 'Foot'],
        at: new Vector3(), sole: new Quaternion(), goal: new Vector3(), own: new Quaternion(), plane: new Vector3() })) : []
    const arms = pose ? ['Left', 'Right'].map(side => ({ arm: bones[side + 'Arm'], elbow: bones[side + 'ForeArm'], hand: bones[side + 'Hand'],
        fingers: bones[side + 'HandMiddle1'], knee: bones[side + 'Leg'], held: new Quaternion() })) : []
    const reaches = arms.length > 0 && arms.every(limb => limb.arm && limb.elbow && limb.hand && limb.fingers && limb.knee)
    const seatHip = new Vector3()
    const goal = new Vector3()
    const plane = new Vector3()
    const pole = new Vector3()
    const place = new Vector3()
    const point = new Vector3()
    const turn = new Quaternion()
    const held = new Quaternion()
    const worldTurn = new Quaternion()
    const state = { left: 0 }
    let seconds = MUSEUM_POSE_CHANGE.seconds
    let dip = MUSEUM_POSE_CHANGE.dip
    let lowerOnly = false
    let seat = null
    let chair = false
    let heightFrom = 0
    let heightOwn = 0
    let scaleFrom = 1
    let scaleOwn = 1
    let turnFrom = 0
    let turnOwn = 0
    let applied = false

    function tip(bone, angle) {
        pose.setOrientation(bone, pose.orientation(bone, held).premultiply(turn.setFromAxisAngle(SIDEWAYS, angle)))
    }

    return {
        state,
        // Before anything is undone for the frame: remember how the body looks
        // now, and (its matrices still being last frame's) where it was drawn.
        capture(options = {}) {
            ({ seconds, dip, lowerOnly = false } = { ...MUSEUM_POSE_CHANGE, ...MUSEUM_POSE_CHANGE[options.seat], ...options })
            for (const { bone, from } of joints) from.copy(bone.quaternion)
            hipsFrom.copy(hips.position)
            heightFrom = scene.position.y
            scaleFrom = scene.scale.x
            state.left = 1
            seat = null
            place.set(0, 0, 0)
            turnFrom = 0
            if (!pose || !options.seat || !scene.parent) return
            point.setFromMatrixPosition(scene.matrixWorld)
            scene.parent.updateWorldMatrix(true, false)
            place.copy(scene.parent.worldToLocal(point)).setY(0)
            if (place.length() > MUSEUM_POSE_CHANGE.furthest) return place.set(0, 0, 0)
            const [was, now] = [scene.matrixWorld.elements, scene.parent.matrixWorld.elements]
            const angle = Math.atan2(was[8], was[10]) - Math.atan2(now[8], now[10])
            turnFrom = Math.atan2(Math.sin(angle), Math.cos(angle))
            for (const { foot, at, sole } of feet) {
                at.setFromMatrixPosition(foot.matrixWorld)
                foot.matrixWorld.decompose(point, sole, held)
            }
            seat = MUSEUM_POSE_CHANGE[options.seat]
            chair = Boolean(options.chair)
            seatHip.setFromMatrixPosition(hips.matrixWorld)
        },
        cancel() {
            state.left = 0
        },
        clear() {
            if (!applied) return
            for (const { bone, own } of joints) bone.quaternion.copy(own)
            hips.position.copy(hipsOwn)
            scene.position.set(0, heightOwn, 0)
            scene.scale.setScalar(scaleOwn)
            scene.rotation.y = turnOwn
            applied = false
        },
        // Last of all, over the finished pose. `speed`: walking off already lets go of the shoes.
        update(delta, speed = 0) {
            if (state.left <= 0) return
            state.left = Math.max(0, state.left - delta * (speed > 0.6 ? 1.7 : 1) / seconds)
            applied = true
            const progress = 1 - state.left
            const limbs = seat ? 1 - smootherstep(progress, ...seat.limbs) : 1 - smootherstep(progress, 0, 0.88)
            const body = seat ? 1 - smootherstep(progress, ...seat.height) : 1 - smootherstep(progress, 0.06, 1)
            const back = seat ? 1 - smootherstep(progress, ...seat.back) : body
            if (seat) {
                // Where the new pose has the shoes, before anything moves.
                pose.refresh()
                if (seat.settle) seatHip.copy(hips.getWorldPosition(point))
                for (const { foot, goal, own } of feet) {
                    foot.updateWorldMatrix(true, false)
                    foot.matrixWorld.decompose(goal, own, hipsOwn)
                }
            }
            for (const { bone, from, own, lower } of joints) {
                own.copy(bone.quaternion)
                if (limbs > 0 && (lower || !lowerOnly)) bone.quaternion.slerp(from, limbs)
            }
            hipsOwn.copy(hips.position)
            hips.position.lerp(hipsFrom, body)
            heightOwn = scene.position.y
            scaleOwn = scene.scale.x
            turnOwn = scene.rotation.y
            scene.position.y = lerp(heightOwn, heightFrom, body) - dip * Math.sin(Math.PI * progress)
            if (!seat) return
            scene.scale.setScalar(lerp(scaleOwn, scaleFrom, body))
            scene.position.x = place.x * back
            scene.position.z = place.z * back
            scene.rotation.y = turnOwn + (turnFrom - turnOwn) * back
            // Folded over the feet while the hips are between the two, the eyes kept up.
            const settled = seat.settle ? Math.sin(Math.PI * smootherstep(progress, ...seat.settle)) : 0
            scene.position.y -= MUSEUM_POSE_CHANGE.sink * settled
            const bow = -MUSEUM_POSE_CHANGE.rock * settled + seat.bow * Math.sin(Math.PI * smootherstep(progress, ...seat.fold)) ** 1.3
            pose.refresh()
            for (const bone of torso) tip(bone, bow / torso.length)
            if (bones.Head) tip(bones.Head, -0.55 * bow)
            const loose = 1 - smootherstep(speed, 0.3, 0.9)
            feet.forEach((leg, index) => {
                const [start, end] = seat.feet[index]
                const moved = Math.max(smootherstep(progress, start, end), 1 - loose)
                const { goal, foot, knee, thigh, plane } = leg
                goal.lerpVectors(leg.at, goal, moved)
                goal.y += MUSEUM_POSE_CHANGE.lift * Math.sin(Math.PI * moved)
                scene.worldToLocal(goal)
                pose.position(knee, plane).sub(pose.position(thigh, point))
                plane.y *= 0.2
                plane.z += 0.3
                pose.bendLimb(thigh, knee, foot, goal, plane)
                // The sole as it stood, turning to how it will rest.
                held.copy(leg.sole).slerp(leg.own, moved)
                pose.setOrientation(foot, scene.getWorldQuaternion(worldTurn).invert().multiply(held))
            })
            if (!reaches) return
            const [start, there, leave, gone] = seat.hands
            const grip = smootherstep(progress, start, there) * (1 - smootherstep(progress, leave, gone)) * loose
            if (grip < 0.002) return
            const onKnees = !seat.settle && !chair
            const [out, up, ahead] = onKnees ? MUSEUM_POSE_CHANGE.knee : chair ? MUSEUM_POSE_CHANGE.armrest : MUSEUM_POSE_CHANGE.edge
            const size = 1 / (scene.scale.x || 1)
            for (const { arm, elbow, hand, fingers, knee, held: before } of arms) {
                const sign = Math.sign(pose.position(arm, point).x - pose.position(hips, pole).x) || 1
                if (onKnees) pose.position(knee, goal)
                else scene.worldToLocal(goal.copy(seatHip))
                goal.x += sign * out * size
                goal.y += up * size
                goal.z += ahead * size
                goal.lerp(pose.position(hand, plane), 1 - grip)
                pose.position(elbow, pole).sub(point).normalize()
                pole.lerp(plane.set(sign * 0.7, 0.15, -0.8), grip)
                pose.bendLimb(arm, elbow, hand, goal, pole)
                before.copy(hand.quaternion)
                pose.aimBone(hand, fingers, plane.set(sign * (onKnees ? -0.15 : 0.12), onKnees ? -0.5 : -0.35, 0.8))
                hand.quaternion.slerp(before, 1 - grip)
            }
        },
    }
}
