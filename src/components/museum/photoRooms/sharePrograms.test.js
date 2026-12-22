import { expect, it } from 'vitest'
import * as THREE from 'three'
import { shareRoomPrograms } from './sharePrograms'

it('gives every plain lit material white colours, and leaves deliberate ones alone', () => {
    const scene = new THREE.Scene()
    const box = new THREE.BoxGeometry()
    const coloured = new THREE.BoxGeometry()
    coloured.setAttribute('color', new THREE.BufferAttribute(new Float32Array(coloured.attributes.position.count * 3), 3))
    const [plain, ignoring, glow] = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial(), new THREE.MeshBasicMaterial()]
    const many = new THREE.InstancedMesh(box, plain, 3)
    scene.add(new THREE.Mesh(box, plain), new THREE.Mesh(coloured, ignoring), new THREE.Mesh(box, glow), many)
    shareRoomPrograms(scene)
    expect([plain, ignoring, glow].map(material => material.vertexColors)).toEqual([true, false, false])
    expect(plain.defaultAttributeValues.color).toEqual([1, 1, 1])
    expect([...many.instanceColor.array]).toEqual(Array(9).fill(1))
})
