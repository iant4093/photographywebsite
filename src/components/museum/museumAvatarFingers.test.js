import { Bone, Group } from 'three'
import { expect, it } from 'vitest'
import { createMuseumAvatarFingers, MUSEUM_BENCH_GRIPS, MUSEUM_GRIPS, museumPostureGrip } from './museumAvatarFingers'
import { MUSEUM_AVATAR_BENCH } from './museumAvatarBench'
import { createMuseumAvatarPose } from './museumAvatarPose'
import { MUSEUM_POSTURES } from './museumAvatarPostures'

function arms() {
    const scene = new Group()
    const bones = {}
    const add = (name, parent, x, y, z) => {
        bones[name] = new Bone()
        bones[name].position.set(x, y, z)
        parent.add(bones[name])
    }
    for (const [side, sign] of [['Left', 1], ['Right', -1]]) {
        add(side + 'Arm', scene, 0.18 * sign, 1.4, 0)
        add(side + 'Hand', bones[side + 'Arm'], 0, -0.5, 0)
        for (const [index, finger] of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'].entries()) for (const joint of [1, 2, 3]) {
            add(`${side}Hand${finger}${joint}`, joint === 1 ? bones[side + 'Hand'] : bones[`${side}Hand${finger}${joint - 1}`], 0, joint === 1 ? -0.09 : -0.03, joint === 1 ? 0.03 - 0.02 * index : 0)
        }
    }
    scene.updateMatrixWorld(true)
    return { bones, pose: createMuseumAvatarPose(scene) }
}
const fold = bone => 2 * Math.acos(Math.min(1, Math.abs(bone.quaternion.w)))

it('moves every hand in its own way, grips when there is something to grip, and hands the fingers back', () => {
    const run = (seed, left, seconds = 2) => {
        const { bones, pose } = arms()
        const fingers = createMuseumAvatarFingers(pose, bones, seed)
        for (let time = 0; time < seconds; time += 1 / 60) {
            fingers.clear()
            fingers.update(1 / 60, 1, left, 'rest')
        }
        const shape = ['Left', 'Right'].map(side => ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'].map(finger => fold(bones[`${side}Hand${finger}2`])))
        fingers.clear()
        expect(fold(bones.LeftHandMiddle2)).toBeLessThan(1e-6)
        return shape
    }
    const [mine, yours] = [run(0.21, 'rest'), run(0.68, 'rest')]
    // Any one finger may happen to match; the whole hand does not.
    const apart = (one, other) => Math.max(...one.map((angle, finger) => Math.abs(angle - other[finger])))
    expect(apart(mine[0], yours[0])).toBeGreaterThan(0.05)
    expect(apart(mine[0], mine[1])).toBeGreaterThan(0.05)
    expect(run(0.21, 'clasp')[0][1]).toBeGreaterThan(0.35)
})

it('has a grip for every posture and every way of sitting', () => {
    for (const name of Object.keys(MUSEUM_POSTURES)) for (const leading of [true, false]) expect(MUSEUM_GRIPS[museumPostureGrip(name, leading)]).toBeDefined()
    expect(MUSEUM_BENCH_GRIPS).toHaveLength(MUSEUM_AVATAR_BENCH.sittings.length)
    expect(MUSEUM_BENCH_GRIPS.flat().every(name => MUSEUM_GRIPS[name])).toBe(true)
})
