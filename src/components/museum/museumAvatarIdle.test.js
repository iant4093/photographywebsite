import { Bone, Group } from 'three'
import { describe, expect, it } from 'vitest'
import { createMuseumAvatarIdle } from './museumAvatarIdle'
import { createMuseumAvatarPose } from './museumAvatarPose'

function makeRig() {
    const portal = new Group()
    portal.position.set(2, 3, -8)
    portal.rotation.set(0.2, 1.1, 0.4)
    portal.scale.set(0.62, 0.88, 1.75)
    const model = new Group()
    portal.add(model)
    const bones = {}
    function add(name, parent, x, y, z) {
        const bone = new Bone()
        bone.position.set(x, y, z)
        parent.add(bone)
        bones[name] = bone
        return bone
    }
    const hips = add('Hips', model, 0, 0.97, 0)
    const waist = add('Spine', hips, 0, 0.11, 0)
    const ribs = add('Spine1', waist, 0, 0.12, 0)
    const chest = add('Spine2', ribs, 0, 0.12, 0)
    for (const [side, sign] of [['Left', 1], ['Right', -1]]) {
        const thigh = add(side + 'UpLeg', hips, 0.13 * sign, -0.04, 0)
        const knee = add(side + 'Leg', thigh, 0, -0.43, 0.08)
        add(side + 'Foot', knee, 0, -0.4, -0.07)
        const arm = add(side + 'Arm', chest, 0.22 * sign, 0.04, 0)
        const elbow = add(side + 'ForeArm', arm, 0.09 * sign, -0.25, 0.02)
        add(side + 'Hand', elbow, 0.015 * sign, -0.13, 0.2)
    }
    const pose = createMuseumAvatarPose(model)
    return { bones, pose, idle: createMuseumAvatarIdle(pose, bones, 0.37) }
}

describe('museum avatar idle animation', () => {
    it('shifts the standing pelvis while keeping both shoes planted in rig space', () => {
        const { bones, pose, idle } = makeRig()
        const left = pose.position(bones.LeftFoot)
        const right = pose.position(bones.RightFoot)
        const shifts = []
        for (let frame = 0; frame < 600; frame++) {
            idle.clear()
            idle.update(1 / 60, 1, false)
            shifts.push(bones.Hips.position.x)
            expect(pose.position(bones.LeftFoot).distanceTo(left)).toBeLessThan(0.002)
            expect(pose.position(bones.RightFoot).distanceTo(right)).toBeLessThan(0.002)
        }
        expect(Math.max(...shifts) - Math.min(...shifts)).toBeGreaterThan(0.05)
        idle.clear()
        expect(bones.Hips.position.x).toBe(0)
    })

    it('moves the seated torso with both wrists pinned and fades the detail out for movement', () => {
        const { bones, pose, idle } = makeRig()
        const left = pose.position(bones.LeftHand)
        const right = pose.position(bones.RightHand)
        const restChest = bones.Spine2.quaternion.clone()
        let chestMotion = 0
        for (let frame = 0; frame < 360; frame++) {
            idle.clear()
            idle.update(1 / 60, 1, true)
            chestMotion = Math.max(chestMotion, restChest.angleTo(bones.Spine2.quaternion))
            expect(pose.position(bones.LeftHand).distanceTo(left)).toBeLessThan(0.002)
            expect(pose.position(bones.RightHand).distanceTo(right)).toBeLessThan(0.002)
        }
        expect(chestMotion).toBeGreaterThan(0.02)
        for (let frame = 0; frame < 90; frame++) {
            idle.clear()
            idle.update(1 / 60, 0, true)
        }
        expect(restChest.angleTo(bones.Spine2.quaternion)).toBeLessThan(0.001)
        expect(Math.abs(idle.state.weight)).toBeLessThan(0.001)
    })
})
