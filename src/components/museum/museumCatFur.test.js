import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { CAT_DETAIL, CAT_FUR_SHELLS, CAT_FUR_SHORT_SHELLS, catDetailAt, createCatFurMaterial, growCatFur, showCatDetail } from './museumCatFur'

describe('the cat’s fur', () => {
    it('hooks into the standard shader where it means to', () => {
        const material = createCatFurMaterial({ length: 0.01 })
        const { vertexShader, fragmentShader } = THREE.ShaderLib.standard
        const shader = { uniforms: {}, vertexShader, fragmentShader }
        material.onBeforeCompile(shader)
        expect(shader.uniforms.furLength.value).toBe(0.01)
        expect(shader.vertexShader).toContain('vFurRoot = furRoot')
        expect(shader.fragmentShader).toContain('furHair < ')
        // One program for every length of hair.
        expect(material.customProgramCacheKey()).toBe(createCatFurMaterial({ length: 0.02 }).customProgramCacheKey())
    })

    it('grows as the cat comes near, as deep with fewer copies, and never catches a ray', () => {
        const cat = new THREE.Group()
        const shapes = [new THREE.SphereGeometry(), new THREE.BoxGeometry()]
        const body = new THREE.Mesh(shapes[0])
        const pupil = new THREE.Mesh()
        body.userData = { shapes }
        pupil.userData = { shapes: [pupil.geometry, undefined], tiny: true }
        const [coat, sock] = [CAT_FUR_SHELLS, CAT_FUR_SHORT_SHELLS].map(shells => {
            const fur = new THREE.InstancedMesh(new THREE.SphereGeometry(), createCatFurMaterial({ length: 0.01, shells }), shells)
            growCatFur(fur)
            return fur
        })
        growCatFur(null)
        cat.add(body, pupil, coat, sock)
        expect(coat.visible).toBe(false)
        CAT_DETAIL.forEach(({ long, short, plain = false }, index) => {
            showCatDetail(cat, index)
            expect([coat.visible, body.geometry === shapes[1], pupil.visible]).toEqual([long > 0, plain, !plain])
            if (!long) return
            // The outermost copy is at the tips of the hairs.
            expect([coat.count, coat.material.userData.shells.value, sock.count]).toEqual([long, long, short])
        })
        showCatDetail(cat, 0)
        expect([coat.count, body.geometry]).toEqual([CAT_FUR_SHELLS, shapes[0]])
        const hits = []
        coat.raycast(new THREE.Raycaster(), hits)
        expect(hits).toEqual([])
    })

    it('does not flicker between two levels at the edge of one', () => {
        const [{ within }] = CAT_DETAIL
        expect(catDetailAt(within - 0.05, null, 1)).toBe(0)
        expect(catDetailAt(within + 0.05, 0, 1)).toBe(1)
        expect(catDetailAt(within - 0.05, 1, 1)).toBe(1)
        expect(catDetailAt(within - 0.4, 1, 1)).toBe(0)
        expect(catDetailAt(1000, null, 1)).toBe(CAT_DETAIL.length - 1)
    })
})
