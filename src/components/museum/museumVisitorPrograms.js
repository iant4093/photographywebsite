import * as THREE from 'three'
import { museumWarmDraw } from './museumCompileSlices'

// A visitor's skin, hair and clothes need a shader program of their own under
// each room's lights. Left to the first draw, stepping into a room with
// someone in it built seven or eight at once: close to a second of standstill.

// The same material to the renderer, with programs of its own: the real one
// stays as it is under the lights the visitor is standing in.
export function museumMaterialTwin(material) {
    const twin = Object.create(material)
    twin.uuid = THREE.MathUtils.generateUUID()
    // Its own listeners, or letting go of it would let go of the original.
    twin._listeners = undefined
    return twin
}

// To put draws in order, three asks a skinned body for its bounds, and works
// them out by posing every vertex: a tenth of a second or more each, all in
// the frame they are first drawn. Bodies here are never culled, so the shape's
// own bounds do.
export function restMuseumBounds(mesh) {
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere()
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    mesh.boundingSphere = mesh.geometry.boundingSphere
    mesh.boundingBox = mesh.geometry.boundingBox
}

function visitorModels(scene) {
    const models = []
    scene.traverse(object => { if (object.name === 'visitor-model') models.push(object) })
    return models
}

// Unseen copies of everyone in `scene` for a room's warm-up to compile and
// draw (MuseumRoomWarmup), whether or not they are in sight now: they may walk
// in first. Null with nobody there. They stay in the room, unseen, so that the
// passage finishes what the look at the print did not, and so that the
// programs stay built; dispose() lets go of both.
export function museumVisitorStandIns(scene, models = visitorModels(scene)) {
    const group = new THREE.Group()
    group.name = 'museum-visitor-stand-ins'
    const twins = new Map()
    const seen = new Set()
    for (const model of models) {
        model.traverse(mesh => {
            if (!mesh.isMesh || Array.isArray(mesh.material)) return
            const key = `${mesh.geometry.uuid}:${mesh.material.uuid}`
            if (seen.has(key)) return
            seen.add(key)
            if (!twins.has(mesh.material)) twins.set(mesh.material, museumMaterialTwin(mesh.material))
            const material = twins.get(mesh.material)
            let copy
            if (mesh.isSkinnedMesh) {
                copy = new THREE.SkinnedMesh(mesh.geometry, material)
                copy.bind(mesh.skeleton, mesh.bindMatrix)
                restMuseumBounds(copy)
            } else copy = new THREE.Mesh(mesh.geometry, material)
            copy.receiveShadow = mesh.receiveShadow
            copy.frustumCulled = false
            // On no layer: no camera sees it but the warm-up's, for its one draw.
            copy.layers.mask = 0
            copy.userData.standIn = true
            group.add(copy)
        })
    }
    if (!group.children.length) return null
    return { group, dispose() {
        group.removeFromParent()
        twins.forEach(twin => twin.dispose())
    } }
}

// A visitor who has just joined, made ready under the lights of `scene` as it
// is now: their programs link in the background, then one is drawn a frame.
// Call `step` every frame until it returns true, and only then show them;
// `dispose` when they leave. A lost context never finishes linking, so nobody
// waits longer than `patience` frames.
export function prepareMuseumVisitor(gl, scene, camera, model, { patience = 240 } = {}) {
    const standIns = museumVisitorStandIns(scene, [model])
    if (!standIns) return { step: () => true, dispose() {} }
    let draw = null
    let ready = false
    let frames = 0
    const done = () => {
        draw?.cancel()
        standIns.group.removeFromParent()
        ready = true
        return true
    }
    scene.add(standIns.group)
    return {
        step() {
            if (ready) return true
            frames += 1
            if (frames > patience) return done()
            if (!draw) {
                gl.compile(standIns.group, camera, scene)
                draw = museumWarmDraw(scene, camera, { gl, objects: standIns.group.children })
                return false
            }
            return draw(gl) ? done() : false
        },
        dispose() {
            done()
            standIns.dispose()
        },
    }
}
