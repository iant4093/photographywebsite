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

it('lets go of its pictures too when asked, but never of one that is shown elsewhere or could not be sent again', () => {
    const picture = () => Object.assign(new THREE.Texture({ width: 4, height: 4 }), { dispose: vi.fn() })
    const [own, glow, shared, sent] = [picture(), picture(), picture(), picture()]
    sent.userData.pixelsGone = true
    const showing = map => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map }))
    const effect = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial({ uniforms: { glow: { value: glow } } }))
    const gallery = new THREE.Scene().add(showing(shared))
    const stage = () => new THREE.Scene().add(showing(own), showing(shared), showing(sent), effect)
    letGoOfStage(stage(), gallery)
    expect(own.dispose).not.toHaveBeenCalled()
    letGoOfStage(stage(), gallery, { pictures: true })
    expect([own, glow, shared, sent].map(({ dispose }) => dispose.mock.calls.length)).toEqual([1, 1, 0, 0])
})
