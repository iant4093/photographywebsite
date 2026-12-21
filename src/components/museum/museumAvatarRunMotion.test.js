import { Bone, Group } from 'three'
import { expect, it } from 'vitest'
import { createMuseumAvatarPose } from './museumAvatarPose'
import { createMuseumAvatarRunMotion, museumRunCarriage } from './museumAvatarRunMotion'

function rig() {
    const scene = new Group()
    const bones = {}
    const chain = (names, parent) => names.forEach(([name, x, y]) => {
        const bone = new Bone()
        bone.name = `mixamorig${name}`
        bone.position.set(x, y, 0)
        parent.add(bone)
        bones[name] = bone
        parent = bone
    })
    chain([['Hips', 0, 1], ['Spine', 0, .1], ['Spine1', 0, .12], ['Spine2', 0, .12], ['Neck', 0, .14], ['Head', 0, .1]], scene)
    chain([['LeftArm', .18, .1], ['LeftForeArm', 0, -.28], ['LeftHand', 0, -.25]], bones.Spine2)
    chain([['RightArm', -.18, .1], ['RightForeArm', 0, -.28], ['RightHand', 0, -.25]], bones.Spine2)
    scene.updateMatrixWorld(true)
    return { scene, bones }
}

function runFor(motion, seconds, input, each) {
    for (let frame = 0; frame < seconds * 60; frame += 1) {
        motion.clear()
        motion.update(1 / 60, typeof input === 'function' ? input(frame) : input)
        each?.(motion.state)
    }
}

it('leans and pumps harder pushing off, swings the arms on through a stop and settles, and banks into a turn', () => {
    const { scene, bones } = rig()
    const motion = createMuseumAvatarRunMotion(createMuseumAvatarPose(scene), bones, { seed: 0.3 })
    let push = { lean: 0, drive: 0 }
    runFor(motion, 0.5, frame => ({ speed: Math.min(5.3, frame / 60 * 20), gait: 1, run: 1, cycle: frame / 40 }), state => {
        push = { lean: Math.max(push.lean, state.lean), drive: Math.max(push.drive, state.drive) }
    })
    let stop = { brake: 0, after: 0, back: 0 }
    runFor(motion, 2, frame => ({ speed: Math.max(0, 5.3 - frame / 60 * 30), gait: frame < 20 ? 1 : 0, run: 0, cycle: 1 }), state => {
        stop = { brake: Math.max(stop.brake, state.brake), after: state.brake, back: Math.min(stop.back, state.lean) }
    })
    let bank = 0
    runFor(motion, 1, { speed: 5.3, gait: 1, run: 1, forwardSpeed: 5.3, yawRate: 1.2, cycle: 2 }, state => { bank = state.bank })
    expect(push.lean).toBeGreaterThan(0.05)
    expect(push.drive).toBeGreaterThan(0.3)
    expect(stop.brake).toBeGreaterThan(0.1)
    expect(stop.back).toBeLessThan(-0.01)
    expect(Math.abs(stop.after)).toBeLessThan(0.01)
    expect(bank).toBeLessThan(-0.05)
})

it('puts every bone back on clear, and does nothing while disabled', () => {
    const { scene, bones } = rig()
    const motion = createMuseumAvatarRunMotion(createMuseumAvatarPose(scene), bones, { seed: 0.7 })
    const rest = Object.values(bones).map(bone => bone.quaternion.clone())
    const moved = []
    runFor(motion, 0.3, frame => ({ speed: frame * 0.3, gait: 1, run: 1, cycle: frame / 30 }), () => {
        moved.push(Object.values(bones).some((bone, index) => bone.quaternion.angleTo(rest[index]) > 1e-3))
    })
    motion.clear()
    const restored = Object.values(bones).every((bone, index) => bone.quaternion.angleTo(rest[index]) < 1e-9)
    motion.reset()
    runFor(motion, 0.3, frame => ({ speed: frame * 0.3, gait: 1, run: 1, cycle: frame / 30, enabled: false }))
    const still = Object.values(bones).every((bone, index) => bone.quaternion.angleTo(rest[index]) < 1e-9)
    expect({ moved: moved.some(Boolean), restored, still }).toEqual({ moved: true, restored: true, still: true })
})

it('carries the arms its own way per visitor, never opening them outward', () => {
    const carriages = Array.from({ length: 50 }, (_, index) => museumRunCarriage(index / 50))
    expect(new Set(carriages.map(carriage => carriage.lean.toFixed(10))).size).toBe(50)
    expect(Math.min(...carriages.map(carriage => carriage.armIn))).toBeGreaterThanOrEqual(0)
    expect(museumRunCarriage(0.25)).toEqual(museumRunCarriage(0.25))
})
