import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { CAT_FUR_SHELLS, createCatFurMaterial, growCatFur, showCatFur } from './museumCatFur'

describe('the cat’s fur', () => {
    it('hooks into the standard shader where it means to', () => {
        const material = createCatFurMaterial({ length: 0.01 })
        const { vertexShader, fragmentShader } = THREE.ShaderLib.standard
        const shader = { uniforms: {}, vertexShader, fragmentShader }
        material.onBeforeCompile(shader)
        expect(shader.uniforms.furLength.value).toBe(0.01)
        expect(shader.vertexShader).toContain('vFurRoot = position')
        expect(shader.fragmentShader).toContain('furHair < ')
        // One program for every length of hair.
        expect(material.customProgramCacheKey()).toBe(createCatFurMaterial({ length: 0.02 }).customProgramCacheKey())
    })

    it('stays hidden until the cat is near, and never catches a ray', () => {
        const cat = new THREE.Group()
        const body = new THREE.Mesh()
        const fur = new THREE.InstancedMesh(new THREE.SphereGeometry(), new THREE.MeshBasicMaterial(), CAT_FUR_SHELLS)
        growCatFur(fur)
        growCatFur(null)
        cat.add(body, fur)
        expect(fur.visible).toBe(false)
        showCatFur(cat, true)
        expect(fur.visible).toBe(true)
        showCatFur(cat, false)
        expect([body.visible, fur.visible]).toEqual([true, false])
        const hits = []
        fur.raycast(new THREE.Raycaster(), hits)
        expect(hits).toEqual([])
    })
})
