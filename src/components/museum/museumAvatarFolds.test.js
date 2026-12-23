import { Bone, BufferAttribute, BufferGeometry, Group, MeshPhysicalMaterial, Skeleton, SkinnedMesh } from 'three'
import { expect, it } from 'vitest'
import { laceMuseumClothes, stepMuseumLacing } from './museumAvatarFolds'

it('knows how far along its limb each point of the clothes lies, which way round, and what is a shoe', () => {
    const scene = new Group()
    const bones = {}
    const add = (name, parent, x, y) => {
        bones[name] = new Bone()
        bones[name].position.set(x, y, 0)
        parent.add(bones[name])
    }
    add('Hips', scene, 0, 1)
    add('LeftUpLeg', bones.Hips, 0.1, 0)
    add('LeftLeg', bones.LeftUpLeg, 0, -0.45)
    add('LeftFoot', bones.LeftLeg, 0, -0.45)
    scene.updateMatrixWorld(true)
    const skeleton = new Skeleton([bones.Hips, bones.LeftUpLeg, bones.LeftLeg, bones.LeftFoot])
    const geometry = new BufferGeometry()
    // The knee's front, its outer side, the toe cap, and the belly.
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([0.1, 0.55, 0.07, 0.17, 0.55, 0, 0.1, 0.08, 0.15, 0, 1.2, 0.15]), 3))
    geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array([2, 0, 0, 0, 2, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0]), 4))
    geometry.setAttribute('skinWeight', new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4))
    const mesh = new SkinnedMesh(geometry, new MeshPhysicalMaterial({ name: 'f001_body' }))
    scene.add(mesh)
    mesh.bind(skeleton)
    laceMuseumClothes(scene, bones)
    // Asked for, not done: that waits for its slice of a frame, and is only asked for once.
    expect(geometry.getAttribute('foldAt')).toBeUndefined()
    laceMuseumClothes(scene, bones)
    expect(stepMuseumLacing(1000)).toBe(true)
    const at = vertex => Array.from({ length: 4 }, (_, part) => geometry.getAttribute('foldAt').getComponent(vertex, part))
    expect(at(0)[0]).toBeCloseTo(0.45)
    expect(at(0)[1]).toBeCloseTo(1)
    expect(Math.abs(at(1)[2])).toBeCloseTo(1)
    // The kneecap is the outer side of the knee; a shoe is a shoe.
    expect([at(0)[3], at(2)[3]]).toEqual([1, 0])
    expect(at(3)[3]).toBeCloseTo(2)
    expect(at(3)[0]).toBeCloseTo(0.2)
})
