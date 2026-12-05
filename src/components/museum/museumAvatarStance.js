import { Quaternion, Vector3 } from 'three'

const SAMPLES = 24
// The male idle clip turns the right shoe 26 degrees out, which puts its tip
// a centimetre past the 0.35 m body collider; the female idle, at about 15, is barely touched.
const MOST_TOE_OUT = 14 * Math.PI / 180
const UP = new Vector3(0, 1, 0)
const corrections = new WeakMap()
const identity = new Quaternion()
const turn = new Quaternion()

// Toe-out of a foot in the rig's own frame (the source rig faces +Z).
function toeOut(scene, foot, toe, ankle, tip) {
    scene.worldToLocal(foot.getWorldPosition(ankle))
    scene.worldToLocal(toe.getWorldPosition(tip))
    return Math.atan2(Math.sign(ankle.x) * (tip.x - ankle.x), tip.z - ankle.z)
}

// Turns a standing foot in about the vertical through its ankle, so the heel
// stays put and the shoe tip comes in. Measured once per idle clip.
function measure(scene, mixer, idle, walk, feet) {
    const clip = idle.getClip()
    if (corrections.has(clip)) return corrections.get(clip)
    const walkWeight = walk.getEffectiveWeight()
    const idleWeight = idle.getEffectiveWeight()
    walk.setEffectiveWeight(0)
    idle.setEffectiveWeight(1)
    const ankle = new Vector3()
    const tip = new Vector3()
    const most = feet.map(() => -Infinity)
    for (let index = 0; index < SAMPLES; index++) {
        idle.time = clip.duration * index / SAMPLES
        mixer.update(0)
        scene.updateMatrixWorld(true)
        feet.forEach(([foot, toe], side) => { most[side] = Math.max(most[side], toeOut(scene, foot, toe, ankle, tip)) })
    }
    const result = feet.map(([foot], side) => {
        const excess = most[side] - MOST_TOE_OUT
        if (excess <= 0) return null
        // Express a turn about the rig's vertical in the foot's parent space.
        foot.getWorldPosition(ankle)
        const parent = foot.parent.getWorldQuaternion(new Quaternion())
        const sign = Math.sign(scene.worldToLocal(ankle).x)
        return parent.clone().invert().multiply(new Quaternion().setFromAxisAngle(UP, -sign * excess)).multiply(parent)
    })
    idle.time = 0
    walk.setEffectiveWeight(walkWeight)
    idle.setEffectiveWeight(idleWeight)
    corrections.set(clip, result)
    return result
}

export function createMuseumAvatarStance(scene, mixer, idle, walk, bones) {
    const feet = ['Left', 'Right'].map(side => [bones[side + 'Foot'], bones[side + 'ToeBase']])
    const turns = feet.flat().every(Boolean) ? measure(scene, mixer, idle, walk, feet) : []
    const saved = feet.map(() => new Quaternion())
    const applied = feet.map(() => false)
    return {
        // The mixer only rewrites a bone whose animated value changed, so a
        // held pose would keep the last turn: undo it before each update.
        clear() {
            applied.forEach((was, side) => {
                if (was) feet[side][0].quaternion.copy(saved[side])
                applied[side] = false
            })
        },
        // `weight` is how much of the pose is the idle stance; call after the mixer.
        apply(weight) {
            turns.forEach((correction, side) => {
                if (!correction || weight <= 0) return
                const foot = feet[side][0]
                saved[side].copy(foot.quaternion)
                applied[side] = true
                foot.quaternion.premultiply(turn.slerpQuaternions(identity, correction, weight))
            })
        },
    }
}
