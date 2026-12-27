import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { shareOneLit } from './museumOneLit'
import { setMuseumCeilingLamps } from './museumOneShader'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'

const shape = new THREE.BoxGeometry()
const key = object => object.material.customProgramCacheKey()
const built = object => {
    const { uniforms, vertexShader, fragmentShader } = THREE.ShaderLib.physical
    const shader = { uniforms: THREE.UniformsUtils.clone(uniforms), vertexShader, fragmentShader, instancing: Boolean(object.isInstancedMesh) }
    object.material.onBeforeCompile(shader, { shadowMap: { enabled: true } })
    return shader
}
const put = (scene, material, object = new THREE.Mesh(shape, material)) => {
    scene.add(object)
    return object
}

describe('one lit shader', () => {
    it('gives surfaces that differ in pictures, coats and sides the same shader', () => {
        const scene = new THREE.Scene()
        const texture = new THREE.Texture()
        const things = [
            put(scene, applyMuseumFinish(new THREE.MeshStandardMaterial({ map: texture }), 'brass')),
            put(scene, applyMuseumFinish(new THREE.MeshPhysicalMaterial({ clearcoat: 0.6, side: THREE.DoubleSide }), 'wood')),
            put(scene, applyMuseumFinish(new THREE.MeshPhysicalMaterial({ sheen: 0.8, emissiveMap: texture, normalMap: texture }), 'cloth')),
        ]
        shareOneLit(scene)
        expect(new Set(things.map(key)).size).toBe(1)
        expect(new Set(things.map(thing => built(thing).fragmentShader)).size).toBe(1)
        // A picture there is none of is a white dot; one that comes later is used.
        const { uniforms } = built(things[0])
        expect(uniforms.map.value).toBe(texture)
        expect(uniforms.emissiveMap.value.image.data).toEqual(new Uint8Array([255, 255, 255, 255]))
        expect([uniforms.normalScale.value.x, uniforms.museumPictures.value.y]).toEqual([0, 0])
        things[0].material.emissiveMap = texture
        expect([uniforms.emissiveMap.value, uniforms.museumPictures.value.y]).toEqual([texture, 1])
    })

    it('keeps a thing and a row of them apart, and the hall and a photo room', () => {
        const scene = new THREE.Scene()
        const material = applyMuseumFinish(new THREE.MeshStandardMaterial(), 'brass')
        const one = put(scene, material)
        const row = put(scene, material, new THREE.InstancedMesh(shape, material, 3))
        shareOneLit(scene)
        expect(key(one)).not.toBe(key(row))
        // The second lives off the first: a colour changed on one is changed on both.
        const [twin] = [one, row].map(object => object.material).filter(each => each !== material)
        material.color.set('#123456')
        expect(twin.color.getHexString()).toBe('123456')
        const room = new THREE.Scene()
        const inRoom = put(room, material)
        shareOneLit(room, 'room')
        expect([one, row].map(object => object.material)).toContain(material)
        expect([one, row].map(object => object.material)).not.toContain(inRoom.material)
        expect(key(inRoom)).toContain('one-lit|room42|')
        expect([built(one).numPointLights, built(inRoom).numPointLights]).toEqual([0, 4])
        // Sharing again changes nothing.
        const before = [one, row, inRoom].map(object => object.material)
        shareOneLit(scene)
        shareOneLit(room, 'room')
        expect([one, row, inRoom].map(object => object.material)).toEqual(before)
    })

    it('leaves alone what it cannot be, and colours that are left out on purpose', () => {
        const scene = new THREE.Scene()
        const coloured = shape.clone().setAttribute('color', new THREE.BufferAttribute(new Float32Array(shape.attributes.position.count * 3), 3))
        const glass = put(scene, new THREE.MeshPhysicalMaterial({ transmission: 0.5 }))
        const ignoring = put(scene, new THREE.MeshStandardMaterial(), new THREE.Mesh(coloured, new THREE.MeshStandardMaterial()))
        shareOneLit(scene)
        for (const { material } of [glass, ignoring]) expect([material.vertexColors, material.isRawShaderMaterial ?? false]).toEqual([false, false])
    })

    it('has places for no more lamps than there are on a phone', () => {
        setMuseumCeilingLamps(1)
        const [scene, room] = [new THREE.Scene(), new THREE.Scene()]
        const [inHall, inRoom] = [put(scene, new THREE.MeshStandardMaterial()), put(room, new THREE.MeshStandardMaterial())]
        shareOneLit(scene)
        shareOneLit(room, 'room')
        const lamps = [inHall, inRoom].map(built).map(({ numPointLights, numSpotLights, uniforms }) => [numPointLights, numSpotLights, uniforms.pointLights.value.length])
        setMuseumCeilingLamps(2)
        expect(lamps).toEqual([[0, 1, 0], [2, 1, 2]])
    })
})
