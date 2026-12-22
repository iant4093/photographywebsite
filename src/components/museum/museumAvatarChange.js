import { MathUtils, Quaternion, Vector3 } from 'three'

const { lerp, smootherstep } = MathUtils

// Sitting down and getting up. The seated poses are set at once, so the body
// used to snap between two frames. This holds the pose the visitor was last
// seen in and carries every joint from there into the new one, the hips
// settling a little after the rest, dipping as knees and back take the weight.
// An emote broken off half way goes the same way: up off the floor from the
// Worm, or only the hips and legs where the arms have their own way back
// (createMuseumEmoteBlend).
export const MUSEUM_POSE_CHANGE = Object.freeze({ seconds: 0.5, dip: 0.035 })
const LOWER_BODY = /^(Hips|(Left|Right)(UpLeg|Leg|Foot|ToeBase))$/

export function createMuseumPoseChange(scene, bones) {
    const hips = bones.Hips
    const joints = Object.entries(bones).map(([name, bone]) => ({ bone, lower: LOWER_BODY.test(name), from: new Quaternion(), own: new Quaternion() }))
    const hipsFrom = new Vector3()
    const hipsOwn = new Vector3()
    const state = { left: 0 }
    let seconds = MUSEUM_POSE_CHANGE.seconds
    let dip = MUSEUM_POSE_CHANGE.dip
    let lowerOnly = false
    let heightFrom = 0
    let heightOwn = 0
    let applied = false

    return {
        state,
        // Before anything is undone for the frame: remember how the body looks now.
        capture(options = {}) {
            ({ seconds, dip, lowerOnly = false } = { ...MUSEUM_POSE_CHANGE, ...options })
            for (const { bone, from } of joints) from.copy(bone.quaternion)
            hipsFrom.copy(hips.position)
            heightFrom = scene.position.y
            state.left = 1
        },
        cancel() {
            state.left = 0
        },
        clear() {
            if (!applied) return
            for (const { bone, own } of joints) bone.quaternion.copy(own)
            hips.position.copy(hipsOwn)
            scene.position.y = heightOwn
            applied = false
        },
        // Last of all, over the finished pose.
        update(delta) {
            if (state.left <= 0) return
            state.left = Math.max(0, state.left - delta / seconds)
            applied = true
            const progress = 1 - state.left
            const limbs = 1 - smootherstep(progress, 0, 0.88)
            const body = 1 - smootherstep(progress, 0.06, 1)
            for (const { bone, from, own, lower } of joints) {
                own.copy(bone.quaternion)
                if (limbs > 0 && (lower || !lowerOnly)) bone.quaternion.slerp(from, limbs)
            }
            hipsOwn.copy(hips.position)
            hips.position.lerp(hipsFrom, body)
            heightOwn = scene.position.y
            scene.position.y = lerp(heightOwn, heightFrom, body) - dip * Math.sin(Math.PI * progress)
        },
    }
}
