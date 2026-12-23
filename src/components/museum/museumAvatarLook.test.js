import { BufferAttribute, BufferGeometry, Group, Mesh, MeshPhysicalMaterial, ShaderLib } from 'three'
import { expect, it } from 'vitest'
import { tuneMuseumAvatarMaterials } from './museumAvatarLook'

it('gives cropped scalps their nap while heads and bodies go on sharing one shader', () => {
    const scene = new Group()
    const [cropped, plain, body, hair] = ['m007_head', 'f001_head', 'm007_body', 'f001_opacity'].map(name => {
        const material = new MeshPhysicalMaterial({ name })
        scene.add(new Mesh(undefined, material))
        return material
    })
    tuneMuseumAvatarMaterials(scene)
    expect(cropped.userData.cropHair.value.x).toBeGreaterThan(0)
    expect(plain.userData.cropHair.value.x + body.userData.cropHair.value.x).toBe(0)
    expect(cropped.customProgramCacheKey()).toBe(plain.customProgramCacheKey())
    expect(cropped.customProgramCacheKey()).toBe(body.customProgramCacheKey())
    expect(hair.userData.cropHair).toBeUndefined()
    const shader = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader }
    cropped.onBeforeCompile(shader)
    // Every hook still finds its place in three's shader.
    expect(shader.uniforms.cropHair).toBe(cropped.userData.cropHair)
    expect(shader.fragmentShader.match(/cropMask/g).length).toBeGreaterThan(8)
    expect(shader.fragmentShader).toContain('reflectedLight.directDiffuse += bodySkin')
    // Skin all over a head; on a body, clothes with the bare arms told apart by colour.
    expect(shader.uniforms.bodyDetail.value.x).toBe(1)
    expect(body.userData.bodyDetail.value.y).toBe(1)
})

it('drops colours that are white all over, so that every body shares one shader, and keeps real ones', () => {
    const scene = new Group()
    const [white, painted] = [[1, 1, 1, 1], [1, .4, 1, 1]].map((colour, index) => {
        const geometry = new BufferGeometry()
        geometry.setAttribute('position', new BufferAttribute(new Float32Array(9), 3))
        geometry.setAttribute('color', new BufferAttribute(new Float32Array([...colour, ...colour, ...colour]), 4))
        const mesh = new Mesh(geometry, new MeshPhysicalMaterial({ name: `f00${index}_body`, vertexColors: true }))
        scene.add(mesh)
        return mesh
    })
    tuneMuseumAvatarMaterials(scene)
    expect(white.geometry.getAttribute('color')).toBeUndefined()
    expect(white.material.vertexColors).toBe(false)
    expect(painted.geometry.getAttribute('color')).toBeDefined()
    expect(painted.material.vertexColors).toBe(true)
})
