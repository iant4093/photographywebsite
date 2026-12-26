import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { museumFirstView, museumPartOfScene } from './museumFirstView'

const PANEL = { left: -0.4, right: 0.4, top: 0.5, bottom: -0.5 }
function stage() {
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 200)
    const put = (name, x, y, z, parent = scene) => {
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5), new THREE.MeshBasicMaterial())
        mesh.name = name
        mesh.position.set(x, y, z)
        parent.add(mesh)
        return mesh
    }
    return { scene, camera, put }
}
const names = list => list.map(object => object.name)

describe('what the first view needs', () => {
    it('tells what is seen from what the panel covers, what is behind and what is hidden', () => {
        const { scene, camera, put } = stage()
        put('middle', 0, 0, -20)
        put('edge', 3.6, 0, -10)
        put('side', 6, 0, -10)
        put('back', 0, 0, 20)
        const closed = new THREE.Group()
        closed.visible = false
        scene.add(closed)
        put('inside', 0, 0, -20, closed)
        // Too near to be sure of: seen.
        put('near', 0, 0, -0.4)
        const view = museumFirstView(scene, camera, PANEL)
        expect(names(view.covered)).toEqual(['middle'])
        expect(names(view.shown).sort()).toEqual(['edge', 'near', 'side'])
        expect(names(view.behind)).toEqual(['back'])
        expect(names(view.hidden)).toEqual(['inside'])
        // One that is never culled places itself later: seen, wherever it is now.
        scene.getObjectByName('middle').frustumCulled = false
        expect(names(museumFirstView(scene, camera, PANEL).shown)).toContain('middle')
        // Without a panel nothing is covered.
        expect(museumFirstView(scene, camera).covered).toEqual([])
    })

    it('takes many copies as covered only if every one is', () => {
        const { scene, camera } = stage()
        const copies = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5), new THREE.MeshBasicMaterial(), 2)
        copies.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, -30))
        copies.setMatrixAt(1, new THREE.Matrix4().makeTranslation(1, 0, -30))
        scene.add(copies)
        expect(museumFirstView(scene, camera, PANEL).covered).toEqual([copies])
        copies.setMatrixAt(1, new THREE.Matrix4().makeTranslation(12, 0, -30))
        copies.boundingSphere = null
        expect(museumFirstView(scene, camera, PANEL).shown).toEqual([copies])
    })

    it('goes through part of a scene under the lights of the whole', () => {
        const { scene, put } = stage()
        const [first] = [put('first', 0, 0, 0), put('second', 0, 0, 0)]
        scene.add(new THREE.PointLight())
        scene.fog = new THREE.Fog('#000000')
        const part = museumPartOfScene(scene, [first])
        const [met, lights] = [[], []]
        part.traverse(object => met.push(object))
        part.traverseVisible(object => { if (object.isLight) lights.push(object) })
        expect(met).toEqual([first])
        expect(lights).toHaveLength(1)
        expect(part.isScene && part.fog === scene.fog).toBe(true)
    })
})
