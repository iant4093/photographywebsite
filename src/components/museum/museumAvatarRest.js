import { Matrix4, Object3D } from 'three'

// What a visitor's body asks of the page every frame whatever it is doing,
// brought down to what is needed.

const nothing = () => {}
const back = new Matrix4()
const joined = new Matrix4()

// Three keeps every bone's turn twice, and works the second (angles) out again
// each time the first is written: hundreds of times a frame, for angles nobody reads.
// And there is nothing to draw among them: eighty a visitor need not be looked through for it.
export function quietMuseumBones(scene) {
    scene.traverse(object => {
        if (!object.isBone) return
        object.quaternion._onChange(nothing)
        if (!object.parent?.isBone) object.visible = false
    })
}

// Head, hair, clothes and hands come each with a skeleton of its own: the same
// bones, only measured in each part's own units. They go on to one, so that
// it is worked out and sent to the graphics card once a frame rather than four
// times; the units go into how each part is bound to it.
export function shareMuseumSkeleton(scene) {
    let shared = null
    const spare = []
    scene.traverse(mesh => {
        if (!mesh.isSkinnedMesh) return
        const { skeleton } = mesh
        if (!shared) shared = skeleton
        if (skeleton === shared || skeleton.bones.length !== shared.bones.length || skeleton.bones.some((bone, index) => bone !== shared.bones[index])) return
        back.copy(shared.boneInverses[0]).invert().multiply(skeleton.boneInverses[0])
        for (let index = 0; index < skeleton.bones.length; index += 1) {
            joined.multiplyMatrices(shared.boneInverses[index], back)
            const own = skeleton.boneInverses[index].elements
            const most = Math.max(1e-6, ...own.map(Math.abs))
            if (joined.elements.some((value, cell) => Math.abs(value - own[cell]) > 1e-3 * most)) return
        }
        mesh.bind(shared, back.multiply(mesh.bindMatrix).clone())
        spare.push(skeleton)
    })
    for (const skeleton of spare) skeleton.dispose()
    return spare.length
}

// Lets `object` and all that hangs from it be left as they are for a frame:
// nobody sees them, or they were last posed a moment ago and will be again in
// another. (Three walks the whole of it every frame otherwise, shown or not.)
export function restMuseumObject(object) {
    const skeletons = new Set()
    object.traverse(mesh => { if (mesh.isSkinnedMesh) skeletons.add(mesh.skeleton) })
    const state = { resting: false }
    let moved = true
    const { prototype } = Object3D
    object.updateMatrixWorld = function (force) {
        if (state.resting) return
        moved = true
        for (const skeleton of skeletons) skeleton.stale = true
        prototype.updateMatrixWorld.call(this, force)
    }
    for (const skeleton of skeletons) {
        const update = skeleton.update
        skeleton.stale = true
        skeleton.update = function () {
            if (!this.stale) return
            this.stale = false
            update.call(this)
        }
    }
    return {
        get moved() { return moved },
        rest(resting) {
            state.resting = resting
        },
    }
}
