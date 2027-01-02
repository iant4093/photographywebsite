import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { MUSEUM_PHOTO_THEMES } from '../../../utils/museumPhotoRooms'
import { createRoomShadows, createRoomSun, markRoomShadows } from './roomShadows'

const mesh = (name, position, material = new THREE.MeshStandardMaterial(), size = [1, 1, 1]) => {
    const object = Object.assign(new THREE.Mesh(new THREE.BoxGeometry(...size), material), { name })
    object.position.set(...position)
    return object
}
const renderer = () => ({
    drawn: 0,
    getRenderTarget: () => null,
    setRenderTarget() {},
    compile() {},
    properties: { get: () => ({ currentProgram: { isReady: () => true } }) },
    render() { this.drawn += 1 },
})

describe('photo room shadows', () => {
    it('fits every casting room\'s floor inside its sun\'s view', () => {
        const corner = new THREE.Vector3()
        const outside = MUSEUM_PHOTO_THEMES.filter(theme => theme.light.shadows !== false).flatMap(theme => {
            const { shadow, position, target } = createRoomSun(theme, true)
            const { camera } = shadow
            camera.position.copy(position)
            camera.lookAt(target.position)
            camera.updateMatrixWorld()
            return [-1, 1].flatMap(side => [0, -theme.length].map(z => corner.set(side * theme.width / 2, 0, z).project(camera).toArray()))
                .filter(point => Math.max(...point.map(Math.abs)) > 1).map(() => theme.id)
        })
        expect(outside).toEqual([])
        expect(createRoomSun(MUSEUM_PHOTO_THEMES[0], false).castShadow).toBe(false)
    })

    it('lets solid things cast, and only receive on floors, glass, glows and skies', () => {
        const scene = new THREE.Scene()
        scene.add(mesh('crate', [0, 0.5, 0]), mesh('floor', [0, -0.05, 0], undefined, [20, 0.1, 20]),
            mesh('glass', [2, 1, 0], new THREE.MeshStandardMaterial({ transparent: true })), mesh('sky', [0, 5, 0], new THREE.ShaderMaterial()))
        scene.updateMatrixWorld(true)
        expect(markRoomShadows(scene).map(object => object.name)).toEqual(['crate'])
        expect(scene.children.map(object => object.receiveShadow)).toEqual([true, true, true, false])
    })

    it('keeps its map while the room is only out of sight, and lets go of it with the room', () => {
        const sun = createRoomSun(MUSEUM_PHOTO_THEMES.find(theme => theme.id === 'zen'), true)
        const shadows = createRoomShadows(sun)
        const scene = new THREE.Scene()
        scene.add(sun, mesh('rock', [0, 0.5, 0]))
        scene.updateMatrixWorld(true)
        const map = { dispose: vi.fn() }
        const gl = { ...renderer(), render() { if (sun.shadow.needsUpdate) sun.shadow.map ??= map } }
        while (shadows.warm(gl, scene) !== true);
        scene.visible = false
        shadows.hide()
        scene.visible = true
        shadows.update(gl, scene, 0.016)
        expect([sun.shadow.map, map.dispose.mock.calls.length]).toEqual([map, 0])
        scene.remove(sun)
        expect([sun.shadow.map, map.dispose.mock.calls.length]).toEqual([null, 1])
    })

    it('draws the map once, then again without whatever moved', () => {
        const sun = createRoomSun(MUSEUM_PHOTO_THEMES.find(theme => theme.id === 'zen'), true)
        const shadows = createRoomShadows(sun)
        const scene = new THREE.Scene()
        const [rock, fox] = [mesh('rock', [0, 0.5, 0]), mesh('fox', [3, 0.5, 0])]
        scene.add(rock, fox)
        scene.updateMatrixWorld(true)
        const gl = renderer()
        const run = (seconds, step = 0.1) => {
            let draws = 0
            for (let time = 0; time < seconds; time += step) {
                sun.shadow.needsUpdate = false
                shadows.update(gl, scene, step)
                draws += sun.shadow.needsUpdate ? 1 : 0
            }
            return draws
        }
        expect(run(1)).toBe(1)
        expect([rock.castShadow, fox.castShadow]).toEqual([true, true])
        fox.position.x = 5
        scene.updateMatrixWorld(true)
        run(1)
        expect([rock.castShadow, fox.castShadow]).toEqual([true, false])
        run(6)
        expect(run(5)).toBe(0)
    })
    it('says when it only waits for its shaders, and in a hurry takes every kind that is there', () => {
        const scene = new THREE.Scene()
        const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 2)
        scene.add(mesh('rock', [0, 0.5, 0]), mesh('tree', [1, 0.5, 0], new THREE.MeshStandardMaterial({ alphaTest: 0.5, map: new THREE.Texture() })), crowd)
        scene.updateMatrixWorld(true)
        const warm = hurried => {
            const shadows = createRoomShadows(createRoomSun(MUSEUM_PHOTO_THEMES.find(theme => theme.id === 'zen'), true))
            const gl = renderer()
            let linked = false
            gl.properties = { get: () => ({ currentProgram: { isReady: () => linked } }) }
            const said = [shadows.warm(gl, scene, { hurried }), shadows.warm(gl, scene, { hurried })]
            linked = true
            while (said.at(-1) !== true) said.push(shadows.warm(gl, scene, { hurried }))
            return [said, gl.drawn]
        }
        expect(warm(true)).toEqual([[false, null, true], 2])
        expect(warm(false)).toEqual([[false, null, false, false, true], 4])
    })
    it('draws nothing but the map while the room is hidden, not even what is never culled, and leaves that as it was', () => {
        const shadows = createRoomShadows(createRoomSun(MUSEUM_PHOTO_THEMES.find(theme => theme.id === 'zen'), true))
        const scene = new THREE.Scene()
        const chairs = Object.assign(new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 2), { frustumCulled: false })
        scene.add(mesh('rock', [0, 0.5, 0]), chairs)
        scene.updateMatrixWorld(true)
        const culled = []
        const gl = { ...renderer(), render(room, camera) { culled.push(room.children.filter(object => object.layers.test(camera.layers)).map(object => object.frustumCulled)); if (chairs.frustumCulled) chairs.boundingSphere = new THREE.Sphere() } }
        for (let step = 0; step < 6 && !shadows.warm(gl, scene); step += 1);
        expect(culled.flat().length).toBeGreaterThan(1)
        expect(culled.flat().every(Boolean)).toBe(true)
        expect([chairs.frustumCulled, chairs.boundingSphere]).toEqual([false, null])
    })
})
