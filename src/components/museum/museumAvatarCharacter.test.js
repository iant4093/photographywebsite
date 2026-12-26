import { AnimationClip, Bone, BufferGeometry, Float32BufferAttribute, Group, MeshPhysicalMaterial, Quaternion, Skeleton,
    SkinnedMesh, Uint16BufferAttribute, Vector3, VectorKeyframeTrack } from 'three'
import { describe, expect, it } from 'vitest'
import { museumInPlaceClip } from './museumAvatarClips'
import { createMuseumAvatarLocomotion } from './museumAvatarLocomotion'
import { createMuseumAvatarPose } from './museumAvatarPose'
import { createMuseumHairMotion } from './museumHairMotion'

function rig() {
    const root = new Group()
    const scene = new Group()
    root.add(scene)
    const bones = {}
    let parent = scene
    for (const [name, y] of [['Hips', 1], ['Spine', .1], ['Spine1', .12], ['Spine2', .12], ['Neck', .14], ['Head', .1]]) {
        const bone = new Bone()
        bone.name = `mixamorig${name}`
        bone.position.y = y
        parent.add(bone)
        bones[name] = bone
        parent = bone
    }
    scene.updateMatrixWorld(true)
    return { root, scene, bones }
}

function hairMesh(bones) {
    // Three strands: on the crown, at the ear, and a ponytail tip.
    const positions = [0, 1.66, 0, .09, 1.52, 0, 0, 1.30, -.12]
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4))
    const mesh = new SkinnedMesh(geometry, new MeshPhysicalMaterial({ name: 'f000_opacity', transparent: true }))
    mesh.name = 'Hair'
    mesh.bind(new Skeleton([bones.Head]))
    return mesh
}

describe('in-place walk', () => {
    it('removes the forward travel but keeps the bob and reports the stride speed', () => {
        const track = new VectorKeyframeTrack('mixamorigHips.position', [0, .6, 1.2], [0, .9, -1.2, .02, .88, -.6, 0, .9, 0])
        const { clip, stride } = museumInPlaceClip(new AnimationClip('Walk', 1.2, [track]))
        const values = clip.tracks[0].values
        expect(stride).toBeCloseTo(1, 5)
        expect(values[2]).toBeCloseTo(values[8])
        expect(values[4]).toBeCloseTo(.88)
        expect(Math.abs(values[5] - values[2])).toBeLessThan(.01)
    })
})

describe('locomotion', () => {
    it('leans into a start, toward the inside of a turn, and back to upright at rest', () => {
        const { root, scene, bones } = rig()
        const locomotion = createMuseumAvatarLocomotion(scene, createMuseumAvatarPose(scene), bones)
        const forward = new Vector3()
        let maxLean = 0
        let z = 0
        for (let frame = 0; frame < 40; frame++) {
            z += 2 / 60 * Math.min(1, frame / 12)
            root.position.set(0, 0, z)
            locomotion.clear()
            locomotion.update(1 / 60)
            maxLean = Math.max(maxLean, locomotion.state.lean)
        }
        expect(maxLean).toBeGreaterThan(.03)
        let yaw = 0
        for (let frame = 0; frame < 30; frame++) {
            yaw += 1.4 / 60
            forward.set(Math.sin(yaw), 0, Math.cos(yaw))
            root.rotation.y = yaw
            root.position.addScaledVector(forward, 2 / 60)
            locomotion.clear()
            locomotion.update(1 / 60)
        }
        expect(locomotion.state.yawRate).toBeGreaterThan(1)
        expect(locomotion.state.tilt).toBeLessThan(-.02)
        for (let frame = 0; frame < 180; frame++) {
            locomotion.clear()
            locomotion.update(1 / 60)
        }
        expect(Math.abs(locomotion.state.lean) + Math.abs(locomotion.state.tilt)).toBeLessThan(.005)
        expect([...Object.values(bones)].every(bone => Number.isFinite(bone.quaternion.w))).toBe(true)
    })

    it('turns the hips toward a sidestep, walks backwards when backing up, and keeps the gaze ahead', () => {
        const { root, scene, bones } = rig()
        const locomotion = createMuseumAvatarLocomotion(scene, createMuseumAvatarPose(scene), bones)
        const walk = (dx, dz, frames = 90) => {
            for (let frame = 0; frame < frames; frame++) {
                root.position.x += dx / 60
                root.position.z += dz / 60
                locomotion.clear()
                locomotion.update(1 / 60)
            }
            return { ...locomotion.state }
        }
        // Facing +Z and moving along +X: a pure sidestep turns the hips most of the way.
        const side = walk(1.4, 0)
        expect(side.stride).toBeGreaterThan(1.2)
        expect(side.backward).toBe(false)
        expect(side.gazeYaw).toBeLessThan(-.3)
        const back = walk(0, -1.4)
        expect(back.backward).toBe(true)
        expect(Math.abs(back.stride)).toBeLessThan(.05)
        const diagonal = walk(1, -1)
        expect(diagonal.backward).toBe(true)
        expect(diagonal.stride).toBeCloseTo(-Math.PI / 4, 1)
        const ahead = walk(0, 1.4)
        expect(ahead.backward).toBe(false)
        expect(Math.abs(ahead.stride)).toBeLessThan(.05)
        const still = walk(0, 0, 120)
        expect(Math.abs(still.stride)).toBeLessThan(.01)
    })

    it('turns its gaze toward a nearby visitor when standing still', () => {
        const { scene, bones } = rig()
        const locomotion = createMuseumAvatarLocomotion(scene, createMuseumAvatarPose(scene), bones)
        const company = { x: 1.5, y: 1.6, z: 2, weight: 1, eager: false }
        const seen = []
        for (let frame = 0; frame < 240; frame++) {
            locomotion.update(1 / 60, { company })
            seen.push(locomotion.state.gazeYaw)
        }
        // The head has most of it, the shoulders the rest.
        expect(Math.max(...seen)).toBeGreaterThan(.4)
        expect(seen.at(-1)).toBeLessThan(Math.max(...seen))
        expect(Math.max(...seen)).toBeLessThan(Math.atan2(1.5, 2) + .05)
        company.weight = 0
        for (let frame = 0; frame < 240; frame++) locomotion.update(1 / 60, { company })
        expect(Math.abs(locomotion.state.gazeYaw)).toBeLessThan(.02)
    })
})

describe('hair', () => {
    it('pins the scalp, frees the ends and stays bounded through a flip and a dropped frame', () => {
        const { scene, bones } = rig()
        const mesh = hairMesh(bones)
        scene.add(mesh)
        scene.updateMatrixWorld(true)
        const hair = createMuseumHairMotion(scene, bones)
        const weights = mesh.geometry.getAttribute('hairSway').array
        expect(weights[0]).toBeLessThan(.05)
        expect(weights[2]).toBeGreaterThan(.6)
        expect(scene.children.some(child => child.name === 'Hair-core')).toBe(true)

        hair.update(1 / 60)
        const axis = new Vector3(1, 0, 0)
        let largest = 0
        for (let frame = 0; frame < 120; frame++) {
            bones.Hips.quaternion.setFromAxisAngle(axis, -Math.PI * 2 * Math.min(1, frame / 60))
            hair.update(frame === 70 ? 3 : 1 / 60)
            largest = Math.max(largest, hair.state.swing)
            expect(Number.isFinite(hair.state.swing) && Number.isFinite(hair.state.trail)).toBe(true)
        }
        expect(largest).toBeGreaterThan(.1)
        expect(largest).toBeLessThanOrEqual(.74 + 1e-6)
        expect(hair.state.trail).toBeLessThanOrEqual(.17 + 1e-6)
        bones.Hips.quaternion.copy(new Quaternion())
        bones.Hips.position.x += 4
        hair.update(1 / 60)
        expect(hair.state.trail).toBeLessThan(.01)
    })

    it('is left behind by somebody setting off, wherever in the museum they are, and catches up', () => {
        const { root, scene, bones } = rig()
        scene.add(hairMesh(bones))
        root.position.set(6, 0, -30)
        root.updateMatrixWorld(true)
        const hair = createMuseumHairMotion(scene, bones)
        hair.update(1 / 60)
        let most = 0
        for (let frame = 0; frame < 30; frame++) {
            root.position.z -= 5 / 60
            hair.update(1 / 60)
            most = Math.max(most, hair.state.trail)
        }
        expect(most).toBeGreaterThan(.02)
        for (let frame = 0; frame < 240; frame++) hair.update(1 / 60)
        expect(hair.state.trail).toBeLessThan(.002)
    })
})
