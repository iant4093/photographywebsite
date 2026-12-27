import * as THREE from 'three'
import { expect, it, vi } from 'vitest'
import { letGoOfStage } from './museumStageShapes'

it('lets go of what only the stage showed, once each, and of nothing the gallery still shows', () => {
    const [own, shared] = [new THREE.BoxGeometry(), new THREE.BoxGeometry()]
    const gone = { own: vi.fn(), shared: vi.fn(), row: vi.fn() }
    own.addEventListener('dispose', gone.own)
    shared.addEventListener('dispose', gone.shared)
    const gallery = new THREE.Scene().add(new THREE.Mesh(shared))
    const row = new THREE.InstancedMesh(own, new THREE.MeshBasicMaterial(), 2)
    row.addEventListener('dispose', gone.row)
    const stage = new THREE.Scene().add(new THREE.Group().add(new THREE.Mesh(own), new THREE.Mesh(shared), row))
    expect(letGoOfStage(stage, gallery)).toBe(1)
    expect([gone.own, gone.shared, gone.row].map(({ mock }) => mock.calls.length)).toEqual([1, 0, 1])
})
