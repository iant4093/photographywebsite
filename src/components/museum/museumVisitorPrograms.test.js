import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { museumMaterialTwin, museumVisitorStandIns, prepareMuseumVisitor } from './museumVisitorPrograms'
import { shareRoomPrograms } from './photoRooms/sharePrograms'

function visitor(material = new THREE.MeshPhysicalMaterial({ roughness: .4 })) {
    const model = new THREE.Group()
    model.name = 'visitor-model'
    const bone = new THREE.Bone()
    const body = new THREE.SkinnedMesh(new THREE.BoxGeometry(), material)
    body.add(bone)
    body.bind(new THREE.Skeleton([bone]))
    const shoes = new THREE.Mesh(new THREE.BoxGeometry(), material)
    model.add(body, shoes)
    return { model, body, shoes, material }
}

function renderer({ linkedAfter = 0 } = {}) {
    let frames = 0
    const program = { isReady: () => frames >= linkedAfter }
    return {
        compile: vi.fn(),
        render: vi.fn(),
        properties: { get: () => ({ currentProgram: program }) },
        extensions: { has: () => true },
        getScissor: target => target,
        getScissorTest: () => false,
        setScissor() {},
        setScissorTest() {},
        frame() { frames += 1 },
    }
}

describe('museumMaterialTwin', () => {
    it('follows the original and can be let go of on its own', () => {
        const material = new THREE.MeshPhysicalMaterial({ roughness: .4 })
        const gone = vi.fn()
        material.addEventListener('dispose', gone)
        const twin = museumMaterialTwin(material)
        material.roughness = .7
        expect(twin.roughness).toBe(.7)
        expect(twin.uuid).not.toBe(material.uuid)
        const twinGone = vi.fn()
        twin.addEventListener('dispose', twinGone)
        twin.dispose()
        expect(twinGone).toHaveBeenCalledOnce()
        expect(gone).not.toHaveBeenCalled()
    })
})

describe('museumVisitorStandIns', () => {
    it('copies everyone present, seen or not, where no camera looks', () => {
        const scene = new THREE.Scene()
        const { model, body, shoes, material } = visitor()
        model.visible = false
        scene.add(model, new THREE.Mesh())
        const { group } = museumVisitorStandIns(scene)
        expect(group.children.map(copy => copy.geometry)).toEqual([body.geometry, shoes.geometry])
        expect(group.children[0].isSkinnedMesh).toBe(true)
        expect(group.children[0].skeleton).toBe(body.skeleton)
        expect(group.children[0].material).toBe(group.children[1].material)
        expect(group.children[0].material).not.toBe(material)
        expect(group.children.some(copy => copy.layers.test(new THREE.PerspectiveCamera().layers))).toBe(false)
    })

    it('never has a body measured vertex by vertex', () => {
        const scene = new THREE.Scene()
        const { model, body } = visitor()
        scene.add(model)
        const [copy] = museumVisitorStandIns(scene).group.children
        expect(copy.boundingSphere).toBe(body.geometry.boundingSphere)
        expect(copy.boundingSphere.radius).toBeGreaterThan(0)
    })

    it('is nothing in an empty museum', () => {
        expect(museumVisitorStandIns(new THREE.Scene())).toBeNull()
    })

    it("leaves the visitors' own shapes and materials alone", () => {
        const scene = new THREE.Scene()
        const { model, shoes, material } = visitor()
        scene.add(model)
        const room = new THREE.Scene()
        const standIns = museumVisitorStandIns(scene)
        room.add(standIns.group)
        const { geometry } = shoes
        const freed = vi.fn()
        geometry.addEventListener('dispose', freed)
        material.addEventListener('dispose', freed)
        shareRoomPrograms(room)
        expect(standIns.group.children[1].geometry).toBe(geometry)
        expect(material.map).toBeNull()
        standIns.dispose()
        expect(room.children).toHaveLength(0)
        expect(freed).not.toHaveBeenCalled()
    })
})

describe('prepareMuseumVisitor', () => {
    it('waits for the programs, draws them once, and leaves the scene as it was', () => {
        const scene = new THREE.Scene()
        const gl = renderer({ linkedAfter: 3 })
        const joining = prepareMuseumVisitor(gl, scene, new THREE.PerspectiveCamera(), visitor().model)
        let frames = 0
        while (!joining.step()) { gl.frame(); frames += 1 }
        expect(frames).toBeGreaterThanOrEqual(3)
        expect(gl.compile).toHaveBeenCalledOnce()
        expect(gl.render).toHaveBeenCalled()
        expect(scene.children).toHaveLength(0)
        expect(joining.step()).toBe(true)
        joining.dispose()
    })

    it('never keeps a visitor waiting for good', () => {
        const joining = prepareMuseumVisitor(renderer({ linkedAfter: Infinity }), new THREE.Scene(), new THREE.PerspectiveCamera(), visitor().model, { patience: 5 })
        const steps = Array.from({ length: 6 }, () => joining.step())
        expect(steps).toEqual([false, false, false, false, false, true])
    })
})
