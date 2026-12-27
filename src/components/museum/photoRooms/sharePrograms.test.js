import { expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { shareRoomPrograms } from './sharePrograms'

it('gives every plain lit material white colours, and keeps colours a material ignored unseen', () => {
    const scene = new THREE.Scene()
    const box = new THREE.BoxGeometry()
    const coloured = new THREE.BoxGeometry()
    coloured.setAttribute('color', new THREE.BufferAttribute(new Float32Array(coloured.attributes.position.count * 3), 3))
    const [plain, ignoring, glow] = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial(), new THREE.MeshBasicMaterial()]
    const many = new THREE.InstancedMesh(box, plain, 3)
    const shrine = new THREE.Mesh(coloured, ignoring)
    scene.add(new THREE.Mesh(box, plain), shrine, new THREE.Mesh(box, glow), many)
    shareRoomPrograms(scene)
    // (What takes no light as well: it shares a shader too, museumOneFlat.)
    expect([plain, ignoring, glow].map(material => material.vertexColors)).toEqual([true, true, true])
    // The same buffers, less the colours.
    expect(shrine.geometry.attributes.color).toBeUndefined()
    expect(shrine.geometry.attributes.position).toBe(coloured.attributes.position)
    // The same white dot for every material without a picture.
    expect(plain.map.image.data).toEqual(new Uint8Array([255, 255, 255, 255]))
    expect(ignoring.map).toBe(plain.map)
    // Relief switched off, so a dot can stand in for it.
    expect([plain.normalScale.x, plain.normalScale.y, Boolean(plain.normalMap), Boolean(glow.normalMap)]).toEqual([0, 0, true, false])
    expect(plain.defaultAttributeValues.color).toEqual([1, 1, 1])
    // Repeats without colours of their own stay so: pieces added later count on that kind.
    expect(many.instanceColor).toBeNull()
})

it('leaves a photo room its own shaders in Firefox, which builds each with the page waiting', () => {
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh; rv:140.0) Gecko/20100101 Firefox/140.0')
    const materials = ['hall', 'room'].map(place => {
        const scene = new THREE.Scene()
        const material = new THREE.MeshStandardMaterial()
        scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material))
        shareRoomPrograms(scene, place)
        return material
    })
    agent.mockRestore()
    expect(materials.map(material => material.isRawShaderMaterial === true)).toEqual([true, false])
})
