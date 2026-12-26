import { CustomBlending, OneFactor, ZeroFactor, BufferAttribute, MathUtils, Matrix3, Matrix4, Quaternion, SkinnedMesh, Vector3, Vector4 } from 'three'
import { museumMorphs } from './museumAvatarLook'
import { wearOneShader } from './museumOneShader'

const { clamp, smoothstep } = MathUtils
const WEIGHTS = new WeakMap()
const STEP = 1 / 120
const MAX_SWING = .74
const MAX_TRAIL = .17
const FLUTTER = .009
const DOWN = new Vector3(0, -1, 0)

// How far each hair vertex may move: nothing at the scalp, most at the ends of
// long hair and ponytails. Lashes and brows share the hair mesh and stay put.
function hairWeights(mesh, head, skull) {
    if (WEIGHTS.has(mesh.geometry)) return WEIGHTS.get(mesh.geometry)
    const { geometry, skeleton } = mesh
    const { skinIndex, skinWeight } = geometry.attributes
    const count = geometry.attributes.position.count
    const weights = new Float32Array(count)
    const point = new Vector3()
    const headIndex = skeleton.bones.indexOf(head)
    const pinned = new Set(skeleton.bones.map((bone, index) => /Eye|Brow|Lid|Blink/.test(bone.name) ? index : -1).filter(index => index >= 0))
    let longest = 0
    for (let index = 0; index < count; index++) {
        let onHead = 0
        let onFace = 0
        for (let slot = 0; slot < 4; slot++) {
            const bone = skinIndex.getComponent(index, slot)
            const weight = skinWeight.getComponent(index, slot)
            if (bone === headIndex) onHead += weight
            if (pinned.has(bone)) onFace += weight
        }
        mesh.getVertexPosition(index, point).applyMatrix4(mesh.matrixWorld)
        const below = smoothstep(skull.y - point.y, .02, .30)
        const out = smoothstep(point.distanceTo(skull), .105, .19)
        const behind = smoothstep(skull.z - point.z, .04, .14)
        let weight = Math.max(below, .4 * out * (.55 + .45 * behind))
        // Hair resting on the back already follows the spine.
        weight *= .35 + .65 * onHead
        weight *= 1 - smoothstep(onFace, .02, .2)
        weights[index] = weight ** 1.25
        longest = Math.max(longest, weights[index])
    }
    const result = { weights, longest }
    WEIGHTS.set(mesh.geometry, result)
    return result
}

// Which way the strands run in the texture differs from card to card: along,
// across or aslant. For every vertex, how far across the strands of its card it is
// and how far along them (in texture widths), found from where the card leads away from
// the crown. Shading that breaks the light into strands follows it; laid over
// the texture's own axes it drew bars across half the cards. The third number is how
// far across the card itself (m): some cards wear a sliver of the texture stretched
// wide, and shaded by the texture alone they were smooth planks. `place` takes the
// geometry's points to where they are, in metres.
export function museumHairGrain(geometry, crown, place = new Matrix4()) {
    const { position, uv } = geometry.attributes
    if (!uv) return new Float32Array(position.count * 3)
    const index = geometry.index
    const count = index ? index.count : position.count
    const at = slot => (index ? index.getX(slot) : slot)
    const card = Int32Array.from({ length: position.count }, (_, vertex) => vertex)
    const root = vertex => {
        while (card[vertex] !== vertex) vertex = card[vertex] = card[card[vertex]]
        return vertex
    }
    for (let slot = 0; slot < count; slot += 3) {
        card[root(at(slot + 1))] = root(at(slot))
        card[root(at(slot + 2))] = root(at(slot))
    }
    const point = new Vector3()
    const away = Float32Array.from({ length: position.count }, (_, vertex) => point.fromBufferAttribute(position, vertex).applyMatrix4(place).distanceTo(crown))
    const facing = new Float32Array(position.count * 3)
    const middle = new Float32Array(position.count * 4)
    const corners = [new Vector3(), new Vector3(), new Vector3()]
    const alongU = new Float32Array(position.count)
    const alongV = new Float32Array(position.count)
    for (let slot = 0; slot < count; slot += 3) {
        const [a, b, c] = [at(slot), at(slot + 1), at(slot + 2)]
        const [p, q, r] = corners.map((corner, index) => corner.fromBufferAttribute(position, [a, b, c][index]).applyMatrix4(place))
        const of = root(a)
        for (const corner of corners) {
            middle[of * 4] += corner.x
            middle[of * 4 + 1] += corner.y
            middle[of * 4 + 2] += corner.z
            middle[of * 4 + 3] += 1
        }
        q.sub(p)
        r.sub(p)
        q.cross(r)
        // (Both faces of a card may be there: whichever way they are wound, they face one way.)
        const same = facing[of * 3] * q.x + facing[of * 3 + 1] * q.y + facing[of * 3 + 2] * q.z < 0 ? -1 : 1
        facing[of * 3] += same * q.x
        facing[of * 3 + 1] += same * q.y
        facing[of * 3 + 2] += same * q.z
        const [u1, v1, u2, v2] = [uv.getX(b) - uv.getX(a), uv.getY(b) - uv.getY(a), uv.getX(c) - uv.getX(a), uv.getY(c) - uv.getY(a)]
        const area = u1 * v2 - u2 * v1
        if (Math.abs(area) < 1e-12) continue
        // The slope of that distance over the texture, weighed by the triangle's size there.
        const sign = Math.sign(area)
        const card0 = root(a)
        alongU[card0] += sign * ((away[b] - away[a]) * v2 - (away[c] - away[a]) * v1)
        alongV[card0] += sign * ((away[c] - away[a]) * u1 - (away[b] - away[a]) * u2)
    }
    const grain = new Float32Array(position.count * 3)
    const across = new Vector3()
    const normal = new Vector3()
    for (let vertex = 0; vertex < position.count; vertex += 1) {
        const of = root(vertex)
        const length = Math.hypot(alongU[of], alongV[of])
        const [u, v] = length > 1e-9 ? [alongU[of] / length, alongV[of] / length] : [0, 1]
        grain[vertex * 3] = uv.getX(vertex) * v - uv.getY(vertex) * u
        grain[vertex * 3 + 1] = uv.getX(vertex) * u + uv.getY(vertex) * v
        // Across the card: square to the way it leads from the crown, in its own plane.
        normal.fromArray(facing, of * 3).normalize()
        across.fromArray(middle, of * 4).divideScalar(middle[of * 4 + 3] || 1).sub(crown).cross(normal).normalize()
        grain[vertex * 3 + 2] = point.fromBufferAttribute(position, vertex).applyMatrix4(place).dot(across)
    }
    return grain
}

function sway(material, uniforms) {
    material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms)
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
attribute float hairSway;
attribute vec3 hairGrain;
varying vec3 vHairGrain;
uniform vec3 hairTrail;
uniform vec3 hairSwing;
uniform vec3 hairPivot;
uniform vec3 hairFlutter;
uniform vec3 hairUp;
uniform vec4 hairClear[4];
varying vec3 vHairOut;
varying float vHairDepth;`)
            .replace('#include <skinning_vertex>', `#include <skinning_vertex>
{
    vec3 fromPivot = transformed - hairPivot;
    vec3 moved = hairSway * (hairTrail + cross(hairSwing, fromPivot));
    // (A slow change of phase across the head: neighbouring cards keep together.)
    // Strands do not move as one sheet: each lock flutters on its own phase,
    // most at the ends, more while the hair is in motion.
    float phase = dot(position * hairFlutter.z, vec3(2.6, 0.9, 2.1)) * 6.2831;
    float tip = hairSway * hairSway;
    moved += tip * hairFlutter.x * vec3(sin(hairFlutter.y * 5.1 + phase), .35 * sin(hairFlutter.y * 3.7 + phase * 1.7),
        cos(hairFlutter.y * 4.3 + phase * 1.3));
    vec3 outward = normalize(fromPivot);
    // Never push hair into the head or back.
    moved -= outward * min(dot(moved, outward), 0.0) * .9;
    // Nor into the face, the shoulders or the chest: no nearer to any of them
    // than it hung to begin with, or than their own size.
    vec3 hung = transformed;
    transformed += moved;
    for (int i = 0; i < 4; i++) {
        vec3 off = transformed - hairClear[i].xyz;
        float near = length(off);
        float least = min(hairClear[i].w, length(hung - hairClear[i].xyz));
        if (near < least) transformed += off / max(near, 1e-5) * (least - near) * 0.8;
    }
    vHairGrain = hairGrain;
    // The way out of the head of hair here, round the skull and level below
    // it, and how far out (m): what the cards are lit by.
    vec3 outOfHair = transformed - hairPivot;
    vHairDepth = length(outOfHair) * hairFlutter.z;
    float above = dot(outOfHair, hairUp);
    outOfHair -= hairUp * min(above, 0.0) * 0.82;
    vHairOut = normalMatrix * outOfHair;
}`)
        // Each card is a flat strip: lit as one, it mirrors a lamp as a grey
        // sheet. Bend its normal round the head, so light runs over the whole
        // head of hair, and break that light into strands.
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
varying vec3 vHairGrain;
varying vec3 vHairOut;
varying float vHairDepth;
float hairNoise(float x) {
    float cell = floor(x);
    vec2 h = fract(sin(vec2(cell, cell + 1.0) * 127.1) * 43758.5453);
    float t = fract(x);
    return mix(h.x, h.y, t * t * (3.0 - 2.0 * t));
}`)
            // The haze round the cards' edges is the texture's padding showing through, not hair.
            .replace('#include <map_fragment>', `#include <map_fragment>
diffuseColor.a = smoothstep(0.1, 0.66, diffuseColor.a);`)
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float hairWave = vHairGrain.y * 9.0;
float hairStrand = 0.55 * hairNoise(vHairGrain.x * 170.0 + 0.7 * sin(hairWave)) + 0.45 * hairNoise(vHairGrain.x * 410.0 - 0.5 * sin(hairWave * 1.7));
float hairWide = vHairGrain.z + 0.0012 * sin(hairWave * 2.3);
hairStrand = 0.5 * hairStrand + 0.5 * (0.55 * hairNoise(hairWide * 640.0) + 0.45 * hairNoise(hairWide * 1500.0));
// Darker where locks part and down between them.
float hairShade = mix(0.62, 1.16, smoothstep(0.15, 0.85, hairStrand)) * mix(0.66, 1.0, smoothstep(0.082, 0.122, vHairDepth));
// And in locks a few to a card: swung apart, a card was one smooth plank.
float hairLock = hairNoise(hairWide * 170.0 + 0.9 * sin(hairWave * 0.6)) * 0.6 + hairNoise(vHairGrain.x * 23.0 + 4.0) * 0.4;
hairShade *= mix(0.5, 1.22, smoothstep(0.2, 0.8, hairLock));
diffuseColor.rgb *= hairShade;
roughnessFactor = mix(0.62, 0.36, hairStrand);`)
            .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
normal = normalize(mix(normal, normalize(vHairOut), 0.84));
// Cards are cut from the texture every which way, so take the strands'
// direction from the head as well: down from the crown. The highlight then
// stretches across them all alike, one band round the head.
vec3 downHair = (viewMatrix * vec4(0.0, -1.0, 0.0, 0.0)).xyz;
downHair = normalize(downHair - normal * dot(downHair, normal) + vec3(1e-4));
tbn[0] = downHair;
tbn[1] = cross(normal, downHair);
tbn[2] = normal;`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance *= hairShade;`)
            // The shine sits on the strands that stand proud, not over the whole card like a sheet of foil.
            .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
material.specularColor *= mix(0.12, 1.15, smoothstep(0.35, 0.8, hairStrand));
// Seen edge on it went silver, as glass does.
material.specularF90 *= 0.25;
#ifdef USE_SHEEN
    material.sheenColor *= hairShade * 0.45;
#endif`)
    }
}

// Takes a mesh's points to where they stand in the pose it was bound in.
function inPlace({ skeleton, bindMatrix }) {
    return new Matrix4().multiplyMatrices(skeleton.bones[0].matrixWorld, skeleton.boneInverses[0]).multiply(bindMatrix)
}

// Hair trails the head as a damped spring for position and turn, and droops
// toward the floor when the head tips over, so a flip or a roll throws it.
export function createMuseumHairMotion(scene, bones, { seed = 0 } = {}) {
    const head = bones.Head
    const meshes = []
    scene.traverse(object => {
        if (object.isSkinnedMesh && object.material?.transparent && /hair|opacity/i.test(`${object.name} ${object.material.name}`)) meshes.push(object)
    })
    if (!head || !meshes.length) return { meshes: [], soften() {}, update() {}, reset() {}, dispose() {}, state: { swing: 0, trail: 0 } }

    scene.updateMatrixWorld(true)
    const headRest = head.getWorldQuaternion(new Quaternion())
    const headPosition = head.getWorldPosition(new Vector3())
    const skullRest = headPosition.clone().add(new Vector3(0, .085, .005))
    const skullLocal = skullRest.clone().sub(headPosition).applyQuaternion(headRest.clone().invert())
    const restDown = DOWN.clone().applyQuaternion(headRest.clone().invert())
    const crown = skullRest.clone().add(new Vector3(0, .1, -.02))
    let longest = 0
    const uniforms = { hairTrail: { value: new Vector3() }, hairSwing: { value: new Vector3() }, hairPivot: { value: new Vector3() },
        hairFlutter: { value: new Vector3() }, hairUp: { value: new Vector3(0, 1, 0) },
        hairClear: { value: Array.from({ length: 4 }, () => new Vector4()) } }
    const materials = []
    for (const mesh of meshes) {
        const result = hairWeights(mesh, head, skullRest)
        longest = Math.max(longest, result.longest)
        if (!mesh.geometry.getAttribute('hairSway')) mesh.geometry.setAttribute('hairSway', new BufferAttribute(result.weights, 1))
        if (!mesh.geometry.getAttribute('hairGrain')) mesh.geometry.setAttribute('hairGrain', new BufferAttribute(museumHairGrain(mesh.geometry, crown, inPlace(mesh)), 3))
        mesh.material = mesh.material.clone()
        // One pass for both sides (lit from the way out of the hair, they
        // hardly differ), and one shader for the solid core and the soft edges:
        // each more is another pause the first time somebody is seen in a room.
        mesh.material.forceSinglePass = true
        mesh.material.alphaTest = .004
        sway(mesh.material, uniforms)
        wearOneShader(mesh.material, 'museum-hair-sway', museumMorphs(mesh.geometry))
        materials.push(mesh.material)
        // Draw the solid core of the cards first with depth, then the soft
        // edges blended on top, so near strands hide the ones behind them.
        const core = mesh.material.clone()
        core.transparent = false
        core.alphaTest = .62
        core.depthWrite = true
        // (Written as it is: only so that three gives it the edges' shader.)
        core.blending = CustomBlending
        core.blendSrc = OneFactor
        core.blendDst = ZeroFactor
        sway(core, uniforms)
        wearOneShader(core, 'museum-hair-sway', museumMorphs(mesh.geometry))
        const solid = new SkinnedMesh(mesh.geometry, core)
        solid.name = `${mesh.name}-core`
        solid.bind(mesh.skeleton, mesh.bindMatrix)
        solid.frustumCulled = false
        solid.position.copy(mesh.position)
        solid.quaternion.copy(mesh.quaternion)
        solid.scale.copy(mesh.scale)
        mesh.parent.add(solid)
        mesh.renderOrder = 1
        materials.push(core)
    }
    // Long hair swings slower and further than a crop.
    const long = smoothstep(longest, .25, .8)
    const frequency = MathUtils.lerp(4.2, 1.62, long) * (.94 + .12 * seed)
    const stiffness = (2 * Math.PI * frequency) ** 2
    const damping = 2 * MathUtils.lerp(.55, .22, long) * Math.sqrt(stiffness)

    // The face (ahead of and below the middle of the skull), the shoulders and the chest, as balls (m).
    const faceLocal = new Vector3(0, .045, .07).applyQuaternion(headRest.clone().invert())
    const clear = [[head, .098, faceLocal], [bones.LeftArm, .085], [bones.RightArm, .085], [bones.Neck ?? bones.Spine2, .1]].filter(([bone]) => bone)
    const skull = new Vector3()
    const lag = new Vector3()
    const lagVelocity = new Vector3()
    const turnQuaternion = new Quaternion()
    const target = new Quaternion()
    const lagged = new Quaternion()
    const spin = new Vector3()
    const error = new Vector3()
    const droop = new Vector3()
    const downNow = new Vector3()
    const step = new Quaternion()
    const inverse = new Quaternion()
    const swing = new Vector3()
    const trail = new Vector3()
    const spin0 = new Vector3()
    const drop = new Vector3()
    const toLocal = new Matrix4()
    const toLocalDirection = new Matrix3()
    const state = { swing: 0, trail: 0 }
    let settled = false
    let clock = seed * 10
    let flutter = 0

    function rotationVector(quaternion, result) {
        const w = clamp(quaternion.w, -1, 1)
        const sign = w < 0 ? -1 : 1
        const angle = 2 * Math.acos(Math.abs(w))
        const sine = Math.sqrt(Math.max(0, 1 - w * w))
        return sine < 1e-6 ? result.set(0, 0, 0) : result.set(quaternion.x, quaternion.y, quaternion.z).multiplyScalar(sign * angle / sine)
    }

    function measure() {
        head.updateWorldMatrix(true, false)
        head.matrixWorld.decompose(skull, turnQuaternion, error)
        skull.add(drop.copy(skullLocal).applyQuaternion(turnQuaternion).multiplyScalar(error.x))
        // Gravity pulls the hanging direction toward the floor.
        downNow.copy(restDown).applyQuaternion(turnQuaternion)
        droop.crossVectors(downNow, DOWN)
        const tipped = Math.min(.9, Math.asin(Math.min(1, droop.length())) * (downNow.dot(DOWN) < 0 ? 1.6 : 1))
        if (droop.lengthSq() > 1e-8) droop.normalize().multiplyScalar(.62 * tipped)
        target.setFromAxisAngle(droop.lengthSq() > 1e-8 ? error.copy(droop).normalize() : error.set(0, 1, 0), droop.length())
            .multiply(turnQuaternion)
    }

    function reset() {
        measure()
        lag.copy(skull)
        lagVelocity.set(0, 0, 0)
        lagged.copy(target)
        spin.set(0, 0, 0)
        settled = true
    }

    return {
        meshes,
        state,
        reset,
        update(delta, { still = false } = {}) {
            measure()
            if (!settled || delta > .25 || lag.distanceToSquared(skull) > .36) reset()
            let remaining = Math.min(delta, .1)
            clock += remaining
            while (remaining > 1e-5) {
                const h = Math.min(STEP, remaining)
                remaining -= h
                error.copy(lag).sub(skull)
                lagVelocity.addScaledVector(error, -stiffness * h).addScaledVector(lagVelocity, -damping * h)
                lag.addScaledVector(lagVelocity, h)
                rotationVector(step.copy(target).multiply(inverse.copy(lagged).invert()), error)
                spin.addScaledVector(error, stiffness * h).addScaledVector(spin, -damping * h)
                const angle = spin.length() * h
                if (angle > 1e-7) lagged.premultiply(step.setFromAxisAngle(error.copy(spin).normalize(), angle))
                lagged.normalize()
            }
            trail.copy(lag).sub(skull).clampLength(0, MAX_TRAIL)
            rotationVector(step.copy(lagged).multiply(inverse.copy(turnQuaternion).invert()), swing)
            // A faint drift keeps long hair from looking glued in place.
            if (still) swing.y += .018 * long * Math.sin(clock * 1.3) + .01 * long * Math.sin(clock * 2.9)
            swing.clampLength(0, MAX_SWING)
            state.swing = swing.length()
            state.trail = trail.length()
            // Flutter rises with how hard the hair is swinging or trailing.
            const energy = clamp(state.swing / .22 + state.trail / .05, 0, 1)
            flutter = MathUtils.damp(flutter, (still ? .25 : .45) + .55 * energy, 6, Math.min(delta, .1))
            for (const mesh of meshes) {
                mesh.updateWorldMatrix(true, false)
                toLocal.copy(mesh.matrixWorld).invert()
                toLocalDirection.setFromMatrix4(toLocal)
                const scale = mesh.matrixWorld.getMaxScaleOnAxis()
                uniforms.hairUp.value.set(0, 1, 0).applyMatrix3(toLocalDirection).normalize()
                uniforms.hairPivot.value.copy(skull).applyMatrix4(toLocal)
                clear.forEach(([bone, radius, offset], index) => {
                    bone.updateWorldMatrix(true, false)
                    bone.matrixWorld.decompose(downNow, inverse, error)
                    if (offset) downNow.add(spin0.copy(offset).applyQuaternion(inverse).multiplyScalar(error.x))
                    downNow.applyMatrix4(toLocal)
                    uniforms.hairClear.value[index].set(downNow.x, downNow.y, downNow.z, radius * error.x * scale)
                })
                uniforms.hairTrail.value.copy(trail).applyMatrix3(toLocalDirection)
                uniforms.hairSwing.value.copy(swing).applyMatrix3(toLocalDirection).multiplyScalar(scale)
                // Up to FLUTTER metres at the very ends, in the mesh's own units.
                uniforms.hairFlutter.value.set(FLUTTER * long * flutter / scale, clock, scale)
            }
        },
        // The soft edges round the solid core of the hair: a second draw of all of
        // it, for less than a pixel from across a room.
        soften(shown) {
            for (const mesh of meshes) mesh.visible = shown
        },
        dispose() {
            materials.forEach(material => material.dispose())
        },
    }
}
