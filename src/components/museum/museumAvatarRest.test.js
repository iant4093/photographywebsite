import { Bone, BufferGeometry, Float32BufferAttribute, Group, Matrix4, MeshBasicMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { createMuseumAvatarPose } from './museumAvatarPose'
import { quietMuseumBones, restMuseumObject, shareMuseumSkeleton } from './museumAvatarRest'

// Two parts on the same two bones, the second measured in units of its own.
function body() {
    const scene = new Group()
    const [low, high] = [new Bone(), new Bone()]
    high.position.y = 1
    low.add(high)
    scene.add(low)
    scene.updateMatrixWorld(true)
    const units = new Matrix4().makeScale(0.01, 0.01, 0.01).setPosition(0.2, 0, 0)
    const inverses = [low, high].map(bone => bone.matrixWorld.clone().invert())
    const parts = [inverses, inverses.map(inverse => inverse.clone().multiply(units))].map((boneInverses, index) => {
        const geometry = new BufferGeometry()
        const point = new Vector3(0.1, 1.5, 0)
        if (index) point.applyMatrix4(units.clone().invert())
        geometry.setAttribute('position', new Float32BufferAttribute(point.toArray(), 3))
        geometry.setAttribute('skinIndex', new Uint16BufferAttribute([1, 0, 0, 0], 4))
        geometry.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0], 4))
        const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial())
        mesh.bind(new Skeleton([low, high], boneInverses), new Matrix4())
        scene.add(mesh)
        return mesh
    })
    return { scene, low, high, parts }
}
const drawn = mesh => mesh.getVertexPosition(0, new Vector3()).applyMatrix4(mesh.matrixWorld)

describe('a body at rest', () => {
    it('puts parts with units of their own on one skeleton, drawn just where they were', () => {
        const { scene, low, high, parts } = body()
        expect(shareMuseumSkeleton(scene)).toBe(1)
        expect(parts[1].skeleton).toBe(parts[0].skeleton)
        low.rotation.z = 0.4
        high.rotation.x = -0.7
        scene.updateMatrixWorld(true)
        expect(drawn(parts[0]).distanceTo(drawn(parts[1]))).toBeLessThan(1e-5)
    })

    it('walks nothing and works out no skeleton while it rests, and all of it afterwards', () => {
        const { scene, low, parts } = body()
        const rest = restMuseumObject(scene)
        const { skeleton } = parts[0]
        scene.updateMatrixWorld()
        skeleton.update()
        const before = skeleton.boneMatrices.slice()
        low.position.x = 3
        rest.rest(true)
        scene.updateMatrixWorld(true)
        skeleton.update()
        expect([...skeleton.boneMatrices]).toEqual([...before])
        rest.rest(false)
        scene.updateMatrixWorld()
        skeleton.update()
        expect(skeleton.boneMatrices[12]).toBeCloseTo(before[12] + 3)
    })

    it('knows where a joint is after anything above it moves, without asking for its angles', () => {
        const { scene, low, high } = body()
        quietMuseumBones(scene)
        const angles = vi.spyOn(high.rotation, 'setFromQuaternion')
        const pose = createMuseumAvatarPose(scene)
        expect(pose.position(high).y).toBeCloseTo(1)
        low.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2)
        high.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2)
        expect(pose.position(high).x).toBeCloseTo(-1)
        expect(Math.abs(pose.orientation(high).z)).toBeCloseTo(1)
        // Where the whole visitor stands is nothing to a pose.
        scene.position.set(5, 0, 5)
        expect(pose.position(high).x).toBeCloseTo(-1)
        expect(angles).not.toHaveBeenCalled()
    })
})
