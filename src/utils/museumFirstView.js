import * as THREE from 'three'

// What the camera sees of a scene, and what else there is: `covered` (in view, but
// wholly under the start screen's panel), `behind` (it may turn round to that) and
// `hidden` for now (closed rooms, a wheelchair's flames).
export function museumFirstView(scene, camera, panel = null) {
    camera.updateMatrixWorld()
    scene.updateMatrixWorld()
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const under = panel && museumUnderPanel(camera, panel)
    const view = { shown: [], covered: [], behind: [], hidden: [] }
    const visit = (object, visible) => {
        const seen = visible && object.visible
        if (object.isMesh || object.isPoints || object.isLine || object.isSprite) {
            // (What is never culled finds its place in the first frame: where it is now says nothing.)
            const where = !seen ? 'hidden' : !object.frustumCulled ? 'shown' : !frustum.intersectsObject(object) ? 'behind' : under?.(object) ? 'covered' : 'shown'
            view[where].push(object)
        }
        for (const child of object.children) visit(child, seen)
    }
    visit(scene, true)
    return view
}

// Whether something's bounds are wholly under a panel (in the camera's own terms)
// from here; of many copies, each. Told from its bounding sphere: when in doubt, not.
function museumUnderPanel(camera, { left, right, top, bottom }) {
    const seen = new THREE.Matrix4()
    const copy = new THREE.Matrix4()
    const centre = new THREE.Vector3()
    const [across, up] = [camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]]
    const covers = (sphere, matrix) => {
        centre.copy(sphere.center).applyMatrix4(matrix)
        const r = sphere.radius * matrix.getMaxScaleOnAxis()
        const near = -centre.z - r
        const far = -centre.z + r
        if (!(near > camera.near)) return false
        const least = (at, scale) => (at - r) * scale / (at - r < 0 ? near : far)
        const most = (at, scale) => (at + r) * scale / (at + r > 0 ? near : far)
        return least(centre.x, across) > left && most(centre.x, across) < right && least(centre.y, up) > bottom && most(centre.y, up) < top
    }
    return object => {
        seen.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld)
        if (!object.isInstancedMesh) {
            const sphere = object.boundingSphere ?? object.geometry.boundingSphere
            return Boolean(sphere) && covers(sphere, seen)
        }
        const { geometry } = object
        if (!geometry.boundingSphere) geometry.computeBoundingSphere()
        for (let index = 0; index < object.count; index += 1) {
            object.getMatrixAt(index, copy)
            if (!covers(geometry.boundingSphere, copy.premultiply(seen))) return false
        }
        return object.count > 0
    }
}

// The scene with only `objects` to go through, lit, fogged and mirrored as the
// whole of it is: which is what decides their shaders.
export const museumPartOfScene = (scene, objects) => Object.create(scene, {
    traverse: { value: visit => objects.forEach(visit) },
    updateMatrixWorld: { value: () => {} },
})
