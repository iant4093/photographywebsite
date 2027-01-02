import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { loadMuseumModel } from './museumArmDepth'
import { createMuseumArmActor } from './museumArmScenes'
import { museumVisitorScraps } from './museumVisitorScraps'

// What three tells two of these shaders apart by.
const shaderOf = ({ material, geometry, isSkinnedMesh }) => `${material.type} ${material.customProgramCacheKey()} ${isSkinnedMesh} ${geometry.morphAttributes.position?.length ?? 0}/${geometry.morphAttributes.normal?.length ?? 0}`
// And what the driver tells them apart by: how their corners are laid out.
const ATTRIBUTES = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight', 'foldAt', 'clothSway', 'hairSway', 'hairGrain']
const layoutOf = ({ geometry }, { laced = false } = {}) => ATTRIBUTES.map(name => {
    const attribute = geometry.getAttribute(name)
    if (!attribute) return laced && name === 'foldAt' ? 'Float32Array4/4' : '-'
    return `${(attribute.data ?? attribute).array.constructor.name}${attribute.itemSize}/${attribute.data?.stride ?? attribute.itemSize}${attribute.normalized ? 'n' : ''}`
}).join(' ')
const known = () => new Map(museumVisitorScraps().filter(object => object.isMesh).map(mesh => [shaderOf(mesh), mesh]))

it.each(['aisha', 'andre', 'arjun', 'emma', 'ethan', 'kenji', 'luca', 'mei', 'olivia', 'priya'])('has every shader %s wears', async id => {
    const { rig } = createMuseumArmActor(await loadMuseumModel(readFileSync(`public/assets/museum/avatars/${id}.glb`)), id)
    const ahead = known()
    const worn = []
    rig.scene.traverse(object => { if (object.isMesh) worn.push(object) })
    expect(worn.length).toBeGreaterThan(2)
    for (const mesh of worn) expect([...ahead.keys()], `${id}: ${mesh.name}`).toContain(shaderOf(mesh))
})

it.each(['emma', 'kenji', 'mei', 'olivia', 'priya'])('has the corners laid out as %s has them, before and after the clothes get their folds', async id => {
    const { rig } = createMuseumArmActor(await loadMuseumModel(readFileSync(`public/assets/museum/avatars/${id}.glb`)), id)
    const ahead = new Set(museumVisitorScraps().filter(object => object.isMesh).map(mesh => shaderOf(mesh) + layoutOf(mesh)))
    rig.scene.traverse(object => {
        if (!object.isMesh) return
        expect(ahead, `${id}: ${object.name}`).toContain(shaderOf(object) + layoutOf(object))
        if (/_body$/.test(object.material.name)) expect(ahead, `${id}: ${object.name}, laced`).toContain(shaderOf(object) + layoutOf(object, { laced: true }))
    })
})

it('has none that nobody wears', () => {
    expect([...known().keys()].map(key => key.split(' ')[1].split('|').slice(0, 2).join(' ')).sort()).toEqual(['museum-avatar-crop m0', 'museum-avatar-crop m7', 'museum-cloth-sway m0', 'museum-hair-sway m7'])
})
