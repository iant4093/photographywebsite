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
const SHADOW_LAYER = 2

// The room's sun, aimed at the middle of the floor. Made while rendering: a
// room rehearsed out of sight runs no effects, and a shadow decides its shaders.
// It lets go of its shadow map as it is taken out of the room, which a room only
// put out of sight after a visit does not do: an effect would be cleaned up then
// as well, and whoever stepped back in saw the shadows come a few frames late.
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
    sun.addEventListener('removed', () => {
        shadow.map?.dispose()
        shadow.map = null
    })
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

// A shadow has no colour. Instance colours, and maps that cut no holes, would
// only split the depth program into more kinds: they are put aside for the draw.
const putAside = new Map()
function beforeShadow(renderer, object, camera, shadowCamera, geometry, depth) {
    putAside.set(object, [object.instanceColor, object._colorsTexture])
    if (object.isInstancedMesh) object.instanceColor = null
    if (object.isBatchedMesh) object._colorsTexture = null
    if (!(depth.alphaTest > 0)) depth.map = depth.alphaMap = null
}
function afterShadow(renderer, object) {
    const [instanceColor, colorsTexture] = putAside.get(object) ?? []
    putAside.delete(object)
    if (object.isInstancedMesh) object.instanceColor = instanceColor
    if (object.isBatchedMesh) object._colorsTexture = colorsTexture
}

// What casts and what receives. Skies, water, glows and glass do neither;
// floors and anything lying flat on them only receive.
export function markRoomShadows(scene, excluded = new Set()) {
    const casters = []
    scene.traverse(object => {
        if (!object.isMesh || object.userData.standIn) return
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
        // One side for all: fewer kinds of depth program, and thin cards cast from both faces.
        materials.forEach(material => { material.shadowSide = THREE.DoubleSide })
        object.onBeforeShadow = beforeShadow
        object.onAfterShadow = afterShadow
        object.castShadow = true
        casters.push(object)
    })
    return casters
}

const poseOf = object => ({ matrix: object.matrixWorld.clone(), version: object.instanceMatrix?.version ?? object._matricesTexture?.version ?? 0 })
const moved = (object, pose) => (object.instanceMatrix?.version ?? object._matricesTexture?.version ?? 0) !== pose.version
    || pose.matrix.elements.some((value, index) => Math.abs(value - object.matrixWorld.elements[index]) > 1e-3)

// Which small depth program a caster is drawn with.
const kindOf = object => {
    const [material] = [object.material].flat()
    const cut = material.alphaTest > 0
    return [object.isInstancedMesh ? 'instanced' : object.isBatchedMesh ? 'batched' : 'mesh', cut && Boolean(material.map), cut && Boolean(material.alphaMap), cut].join('|')
}

// Runs a room's shadow map. `warm(gl, scene)` draws it a few casters a call
// while the room is still hidden and returns true when done, and null where there is
// nothing to do but wait for its shaders; `hurried`, somebody waits for it and
// nothing moves: then it takes all it can at once. `update(gl,
// scene, delta)`, once the room is shown, carries on where that got to, adds what the
// room's effects made, and drops whatever turns out to move. Never more than
// one new kind of caster at a time: each has its own program to build.
export function createRoomShadows(sun) {
    const excluded = new Set()
    const ready = new Set()
    const drawn = new Set()
    // Each kind's depth program, compiled ahead in the background.
    const kinds = new Map()
    const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })
    const request = (gl, scene, object) => {
        const own = object.material
        const [{ map, alphaMap, alphaTest }] = [own].flat()
        const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, map, alphaMap, alphaTest })
        const visible = scene.visible
        const previous = gl.getRenderTarget()
        beforeShadow(gl, object, null, null, null, depth)
        // As three draws them, or the program goes unused: into a target,
        // without fog, lit by the room (its light count is in the key).
        const { fog } = scene
        scene.fog = null
        scene.visible = true
        object.material = depth
        gl.setRenderTarget(target)
        try {
            // Through a camera that sees every layer: `blind` misses the lights.
            gl.compile(object, asking, scene)
        } finally {
            afterShadow(gl, object)
            object.material = own
            gl.setRenderTarget(previous)
            scene.visible = visible
            scene.fog = fog
        }
        kinds.set(kindOf(object), depth)
    }
    const linked = (gl, kind) => gl.properties.get(kinds.get(kind)).currentProgram?.isReady?.() ?? true
    let poses = null
    let time = -1
    let checks = 0
    // Casters let in so far, and the next few.
    let added = 0
    const advance = (gl, scene, hurried = false) => {
        const waiting = markRoomShadows(scene, excluded).filter(object => {
            object.castShadow = ready.has(object)
            return !object.castShadow
        })
        let fresh = false
        let count = 0
        for (const object of waiting) {
            if (count >= CASTERS_PER_STEP && !hurried) break
            const kind = kindOf(object)
            if (!kinds.has(kind)) request(gl, scene, object)
            if (!linked(gl, kind)) continue
            // One kind drawn for the first time a call.
            if (!drawn.has(kind)) {
                if (fresh && !hurried) continue
                fresh = true
                drawn.add(kind)
            }
            ready.add(object)
            object.castShadow = true
            count += 1
        }
        if (count || !waiting.length) sun.shadow.needsUpdate = true
        added = count
        return waiting.length <= count
    }
    // Looking away from everything, at a layer only the lights and the casters
    // are on for that draw: nothing but the shadow map is drawn (objects never
    // culled would otherwise all have their first draw here, in one frame).
    const blind = new THREE.PerspectiveCamera(10, 1, 0.1, 1)
    blind.position.set(0, -900, 0)
    blind.layers.set(SHADOW_LAYER)
    blind.updateMatrixWorld()
    const asking = new THREE.PerspectiveCamera()
    asking.layers.enableAll()
    let warmed = false
    let settled = false
    // three draws shadows before it counts a frame's lights, so the first draw
    // of a scene (and the first frame a room is on) still has the last count,
    // and would build every depth program twice. Let one plain draw go first.
    let primed = false
    let frames = 0
    return {
        // Asks for every kind of depth program the room will need so far.
        prepare(gl, scene) {
            for (const object of markRoomShadows(scene, excluded)) if (!kinds.has(kindOf(object))) request(gl, scene, object)
        },
        warm(gl, scene, { hurried = false } = {}) {
            if (warmed) return true
            if (primed) {
                warmed = advance(gl, scene, hurried)
                if (!warmed && !added) return null
            }
            primed = true
            const visible = scene.visible
            const shown = [...ready]
            scene.traverse(object => { if (object.isLight) shown.push(object) })
            shown.forEach(object => object.layers.enable(SHADOW_LAYER))
            scene.visible = true
            // What is never culled `blind` would draw in full, a new shader for
            // each kind, all in this frame: for this once it is, like the rest.
            // (Where its bounds are not known yet it may miss this map; it is
            // in the next, drawn as the room is shown.)
            const uncut = shown.filter(object => object.isMesh && !object.frustumCulled).map(object => [object, object.boundingSphere])
            for (const [object] of uncut) object.frustumCulled = true
            try {
                gl.render(scene, blind)
            } finally {
                for (const [object, bounds] of uncut) {
                    object.frustumCulled = false
                    if (object.isInstancedMesh) object.boundingSphere = bounds
                }
                scene.visible = visible
                shown.forEach(object => object.layers.disable(SHADOW_LAYER))
            }
            return warmed
        },
        update(gl, scene, delta) {
            if (time < 0) {
                time = 0
                checks = 0
                settled = false
                frames = 0
                poses = new Map()
                scene.traverse(object => { if (object.isMesh) poses.set(object, poseOf(object)) })
            }
            frames += 1
            if (!settled && frames > 2) settled = advance(gl, scene)
            if (checks >= CHECKS.length) return
            time += delta
            if (time < CHECKS[checks]) return
            checks += 1
            poses.forEach((pose, object) => { if (moved(object, pose)) excluded.add(object) })
            scene.traverse(object => { if (object.isMesh && !poses.has(object)) poses.set(object, poseOf(object)) })
            settled = false
        },
        hide() { time = -1 },
    }
}
