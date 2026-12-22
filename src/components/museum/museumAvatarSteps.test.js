import { Bone, Group, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createMuseumPoseChange } from './museumAvatarChange'
import { createMuseumAvatarPose, museumTorsoBones } from './museumAvatarPose'
import { createMuseumAvatarPostures, museumPostureHabits } from './museumAvatarPostures'
import { createMuseumAvatarSteps, museumHipLag } from './museumAvatarSteps'

// A standing figure whose thighs hang from the first spine bone, as in the visitors' rigs.
function rig() {
    const root = new Group()
    const scene = new Group()
    root.add(scene)
    const bones = {}
    const add = (name, parent, x, y, z) => {
        const bone = new Bone()
        bone.position.set(x, y, z)
        parent.add(bone)
        bones[name] = bone
        return bone
    }
    const hips = add('Hips', scene, 0, 0.95, 0)
    const spine = add('Spine', hips, 0, 0.06, 0)
    const chest = add('Spine2', add('Spine1', spine, 0, 0.14, 0), 0, 0.14, 0)
    add('Head', add('Neck', chest, 0, 0.16, 0), 0, 0.1, 0)
    for (const [side, sign] of [['Left', 1], ['Right', -1]]) {
        const foot = add(side + 'Foot', add(side + 'Leg', add(side + 'UpLeg', spine, 0.09 * sign, -0.08, 0), 0, -0.42, 0.04), 0, -0.41, -0.04)
        add(side + 'ToeBase', foot, 0, -0.08, 0.13)
        const hand = add(side + 'Hand', add(side + 'ForeArm', add(side + 'Arm', chest, 0.18 * sign, 0.1, 0), 0.02 * sign, -0.27, 0), 0, -0.25, 0.03)
        add(side + 'HandMiddle1', hand, 0, -0.09, 0)
    }
    root.updateMatrixWorld(true)
    return { root, scene, bones, pose: createMuseumAvatarPose(scene) }
}
const at = bone => bone.getWorldPosition(new Vector3())

describe('planted feet', () => {
    it('hold their place through a turn on the spot, one stepping at a time, and end under the body', () => {
        const { root, scene, bones, pose } = rig()
        const steps = createMuseumAvatarSteps(scene, pose, bones, 1)
        const rest = [at(bones.LeftFoot), at(bones.RightFoot)]
        let slid = 0
        let turned = 0
        const previous = []
        for (let frame = 0; frame < 240; frame += 1) {
            root.rotation.y = Math.min(2, frame / 60 * 2)
            steps.clear()
            steps.update(1 / 60, 1)
            root.updateMatrixWorld(true)
            const feet = [at(bones.LeftFoot), at(bones.RightFoot)]
            feet.forEach((foot, side) => {
                if (previous[side] && steps.state.stepping !== side && foot.y < rest[side].y + 0.002) slid = Math.max(slid, Math.hypot(foot.x - previous[side].x, foot.z - previous[side].z))
                previous[side] = foot
            })
            turned = Math.max(turned, steps.state.steps)
        }
        const goal = rest.map(foot => foot.clone().applyAxisAngle(new Vector3(0, 1, 0), 2))
        expect(turned).toBeGreaterThanOrEqual(4)
        expect(slid).toBeLessThan(0.02)
        expect(Math.max(...previous.map((foot, side) => foot.distanceTo(goal[side])))).toBeLessThan(0.05)
        steps.clear()
        root.rotation.y = 0
        root.updateMatrixWorld(true)
        expect(at(bones.LeftFoot).distanceTo(rest[0])).toBeLessThan(1e-6)
    })

    it('are let go of when the visitor walks off or is moved elsewhere', () => {
        const { root, scene, bones, pose } = rig()
        const steps = createMuseumAvatarSteps(scene, pose, bones, 1)
        const rest = at(bones.LeftFoot)
        steps.update(1 / 60, 1)
        steps.clear()
        root.position.x = 5
        steps.update(1 / 60, 1)
        root.updateMatrixWorld(true)
        expect(at(bones.LeftFoot).x - rest.x).toBeCloseTo(5, 3)
        steps.clear()
        root.position.x = 5.1
        steps.update(1 / 60, 0)
        root.updateMatrixWorld(true)
        expect(at(bones.LeftFoot).x - rest.x).toBeCloseTo(5.1, 6)
    })

    it('leave the hips behind a turn within reach, and let them come round once it is over', () => {
        let offset = 0
        for (let frame = 0; frame < 30; frame += 1) offset = museumHipLag(offset, 0.05, 0, 1 / 60)
        const during = offset
        for (let frame = 0; frame < 90; frame += 1) offset = museumHipLag(offset, 0, frame / 60, 1 / 60)
        expect(during).toBeLessThan(-0.3)
        expect(during).toBeGreaterThan(-0.73)
        expect(Math.abs(offset)).toBeLessThan(0.02)
    })
})

describe('torso', () => {
    it('starts above the bone that carries the legs, so a lean leaves them standing', () => {
        const { bones } = rig()
        expect(museumTorsoBones(bones)).toEqual([bones.Spine1, bones.Spine2])
        expect(museumTorsoBones({ Spine: bones.Spine, Spine1: bones.Spine1 })).toEqual([bones.Spine, bones.Spine1])
    })
})

describe('postures', () => {
    it('are taken up after a while standing, held inside the body\'s circle, without a jerk, and dropped to walk', () => {
        const { root, scene, bones, pose } = rig()
        const postures = createMuseumAvatarPostures(pose, bones, 1, 0.42)
        const names = new Set()
        let widest = 0
        let jerk = 0
        let last = null
        let speed = null
        for (let frame = 0; frame < 60 * 90; frame += 1) {
            postures.clear()
            postures.update(1 / 60, 1)
            root.updateMatrixWorld(true)
            if (postures.state.weight > 0.9) names.add(postures.state.name)
            const hand = at(bones.RightHand)
            widest = Math.max(widest, Math.hypot(hand.x, hand.z), Math.hypot(at(bones.LeftHand).x, at(bones.LeftHand).z))
            const moved = last ? hand.clone().sub(last) : null
            if (speed && moved) jerk = Math.max(jerk, moved.distanceTo(speed))
            speed = moved
            last = hand
        }
        expect(names.size).toBeGreaterThanOrEqual(2)
        expect(widest).toBeLessThan(0.36)
        expect(jerk).toBeLessThan(0.02)
        for (let frame = 0; frame < 40; frame += 1) {
            postures.clear()
            postures.update(1 / 60, 0)
        }
        expect(postures.state.weight).toBeLessThan(0.02)
        expect(scene.children).toHaveLength(1)
    })

    it('differ from one visitor to the next, and stay theirs', () => {
        const habits = [0.1, 0.35, 0.6, 0.85].map(seed => museumPostureHabits(seed).likes.map(like => like.toFixed(6)).join())
        expect(new Set(habits).size).toBe(4)
        expect(museumPostureHabits(0.35).likes).toEqual(museumPostureHabits(0.35).likes)
    })
})

describe('sitting down', () => {
    it('carries every joint from the last pose into the new one and hands the rig back untouched', () => {
        const { scene, bones } = rig()
        const change = createMuseumPoseChange(scene, bones)
        change.capture()
        change.clear()
        bones.LeftUpLeg.rotation.x = -1.4
        scene.position.y = -0.3
        const seated = bones.LeftUpLeg.quaternion.clone()
        const angles = []
        for (let frame = 0; frame < 40; frame += 1) {
            change.clear()
            expect(bones.LeftUpLeg.quaternion.angleTo(seated)).toBeLessThan(1e-6)
            expect(scene.position.y).toBeCloseTo(-0.3)
            change.update(1 / 60)
            angles.push(bones.LeftUpLeg.quaternion.angleTo(seated))
        }
        const steps = angles.slice(1).map((angle, index) => angles[index] - angle)
        expect(angles[0]).toBeGreaterThan(1.3)
        expect(Math.max(...steps)).toBeLessThan(0.12)
        expect(angles.at(-1)).toBeLessThan(1e-6)
    })
})
