import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { shareRepeatPrograms } from './museumRepeats'

const repeats = (material, count = 3) => new THREE.InstancedMesh(new THREE.BoxGeometry(), material, count)

describe('repeated pieces kept to few shaders', () => {
    it('gives all of them colours, white where they had none', () => {
        const scene = new THREE.Scene()
        const plain = repeats(new THREE.MeshStandardMaterial())
        const painted = repeats(new THREE.MeshPhysicalMaterial())
        painted.setColorAt(1, new THREE.Color('#ff0000'))
        const colours = painted.instanceColor
        scene.add(plain, painted)
        shareRepeatPrograms(scene)
        expect(plain.instanceColor.count).toBe(3)
        expect(plain.instanceColor.array.every(tone => tone === 1)).toBe(true)
        expect(painted.instanceColor).toBe(colours)
    })

    it('makes the plain ones alike without changing how they look', () => {
        const scene = new THREE.Scene()
        const relief = new THREE.Texture()
        const bare = new THREE.MeshStandardMaterial()
        const worked = new THREE.MeshStandardMaterial({ normalMap: relief, side: THREE.DoubleSide })
        scene.add(repeats(bare), repeats(worked))
        shareRepeatPrograms(scene)
        // Relief that is switched off, and the shadow a one-sided shape has.
        expect(bare.normalScale.toArray()).toEqual([0, 0])
        expect(bare.shadowSide).toBe(THREE.BackSide)
        expect(worked.normalMap).toBe(relief)
        expect(worked.normalScale.toArray()).toEqual([1, 1])
        expect(worked.shadowSide).toBeNull()
        for (const material of [bare, worked]) expect([material.side, Boolean(material.normalMap), Boolean(material.roughnessMap)]).toEqual([THREE.DoubleSide, true, true])
    })

    it('leaves alone what has a finish, lets light through or is worn by something else', () => {
        const scene = new THREE.Scene()
        const finished = new THREE.MeshStandardMaterial()
        finished.onBeforeCompile = () => {}
        const glass = new THREE.MeshStandardMaterial({ transparent: true })
        const shared = new THREE.MeshStandardMaterial()
        scene.add(repeats(finished), repeats(glass), repeats(shared), new THREE.Mesh(new THREE.BoxGeometry(), shared))
        shareRepeatPrograms(scene)
        for (const material of [finished, glass, shared]) expect([material.side, material.normalMap]).toEqual([THREE.FrontSide, null])
    })
})
