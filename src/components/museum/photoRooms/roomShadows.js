import * as THREE from 'three'

// Shadows for photo rooms: the sun or moon of a room casts one shadow map,
// drawn once. The scenery stands still, so the map is only sampled after
// that: a frame costs no extra draws. Things that move (animals, cars, the
// water) are found by watching what changes in the first seconds and left
// out, or their shadows would stay behind; they keep their soft contact decals.
const MAP_SIZE = 2048
const DISTANCE = 60
// Metres around the walkable room whose scenery still throws shadows into it.
const MARGIN = 7
// Seconds after a room is shown at which movers are looked for.
const CHECKS = [1.2, 5]
const CASTERS_PER_STEP = 30

// The room's sun, aimed at the middle of the floor. Made while rendering: a
// room rehearsed out of sight runs no effects, and a shadow decides its shaders.
export function createRoomSun(theme, shadows) {
    const { light, width, length } = theme
    const sun = new THREE.DirectionalLight(light.sun, light.sunIntensity)
    const centre = new THREE.Vector3(0, 0, -length / 2)
    const direction = new THREE.Vector3(...light.sunPosition).normalize()
    sun.position.copy(centre).addScaledVector(direction, DISTANCE)
    sun.target.position.copy(centre)
    sun.target.updateMatrixWorld()
    sun.castShadow = Boolean(shadows)
    if (!shadows) return sun
    const { shadow } = sun
    shadow.mapSize.set(MAP_SIZE, MAP_SIZE)
    shadow.bias = -0.0004
    shadow.normalBias = 0.035
    shadow.radius = light.shadowSoftness ?? 2.2
    shadow.intensity = light.shadowIntensity ?? 1
    shadow.autoUpdate = false
    // Fit the light's view round the floor and a margin, seen from its angle.
    const view = new THREE.Matrix4().lookAt(sun.position, centre, sun.up).setPosition(sun.position).invert()
    const box = new THREE.Box3()
    const corner = new THREE.Vector3()
    for (const x of [-width / 2 - MARGIN, width / 2 + MARGIN]) for (const z of [MARGIN, -length - MARGIN]) for (const y of [0, 3]) {
        box.expandByPoint(corner.set(x, y, z).applyMatrix4(view))
    }
    const { camera } = shadow
    camera.left = box.min.x
    camera.right = box.max.x
    camera.bottom = box.min.y
    camera.top = box.max.y
    camera.near = 1
    camera.far = -box.min.z + 6
    camera.updateProjectionMatrix()
    return sun
}

const box = new THREE.Box3()
const size = new THREE.Vector3()
const lit = material => material.isMeshStandardMaterial || material.isMeshLambertMaterial || material.isMeshPhongMaterial
const solid = material => material.visible !== false && !material.isShaderMaterial && material.depthWrite !== false
    && (!material.transparent || material.alphaTest > 0) && material.side !== THREE.BackSide

// What casts and what receives. Skies, water, glows and glass do neither;
// floors and anything lying flat on them only receive.
export function markRoomShadows(scene, excluded = new Set()) {
    const casters = []
    scene.traverse(object => {
        if (!object.isMesh) return
        const materials = [object.material].flat().filter(Boolean)
        object.receiveShadow = materials.some(lit)
        object.castShadow = false
        if (excluded.has(object) || object.userData.noShadow || !materials.some(solid)) return
        if (!object.isInstancedMesh && !object.isBatchedMesh) {
            if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
            box.copy(object.geometry.boundingBox).applyMatrix4(object.matrixWorld)
            box.getSize(size)
            if (box.max.y < 0.1 || Math.max(size.x, size.z) > 70) return
        }
        object.castShadow = true
        casters.push(object)
    })
    return casters
}

const poseOf = object => ({ matrix: object.matrixWorld.clone(), version: object.instanceMatrix?.version ?? object._matricesTexture?.version ?? 0 })
const moved = (object, pose) => (object.instanceMatrix?.version ?? object._matricesTexture?.version ?? 0) !== pose.version
    || pose.matrix.elements.some((value, index) => Math.abs(value - object.matrixWorld.elements[index]) > 1e-3)

// Runs a room's shadow map: `warm(gl, scene)` draws it a few casters a call
// while the room is still hidden (each kind of caster has its own small depth
// program to build) and returns true when done; `update(scene, delta)`, once
// the room is shown, redraws it for what its effects added and again without
// whatever turns out to move.
export function createRoomShadows(sun) {
    const excluded = new Set()
    let pending = null
    let time = -1
    let poses = null
    let checks = 0
    const redraw = scene => {
        const casters = markRoomShadows(scene, excluded)
        sun.shadow.needsUpdate = true
        return casters
    }
    // Looking away from everything: only the shadow map is drawn.
    const blind = new THREE.PerspectiveCamera(10, 1, 0.1, 1)
    blind.position.set(0, -900, 0)
    blind.updateMatrixWorld()
    return {
        warm(gl, scene) {
            if (!pending) {
                pending = markRoomShadows(scene)
                pending.forEach(object => { object.castShadow = false })
            }
            pending.splice(0, CASTERS_PER_STEP).forEach(object => { object.castShadow = true })
            sun.shadow.needsUpdate = true
            const visible = scene.visible
            scene.visible = true
            try {
                gl.render(scene, blind)
            } finally {
                scene.visible = visible
            }
            return pending.length === 0
        },
        update(scene, delta) {
            if (time < 0) {
                time = 0
                checks = 0
                poses = new Map(redraw(scene).map(object => [object, poseOf(object)]))
                return
            }
            if (checks >= CHECKS.length) return
            time += delta
            if (time < CHECKS[checks]) return
            checks += 1
            const movers = [...poses].filter(([object, pose]) => moved(object, pose)).map(([object]) => object)
            movers.forEach(object => excluded.add(object))
            poses = new Map(redraw(scene).map(object => [object, poses.get(object) ?? poseOf(object)]))
        },
        hide() { time = -1 },
    }
}
