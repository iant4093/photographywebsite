import { BufferAttribute, Line3, MathUtils, Matrix3, Matrix4, Quaternion, Vector3 } from 'three'
import { museumMorphs } from './museumAvatarLook'
import { wearOneShader } from './museumOneShader'

const { clamp, smoothstep } = MathUtils
const WEIGHTS = new WeakMap()
const STEP = 1 / 120
const MAX_TRAIL = .045
const MAX_SWING = .22
const LEGS = ['Left', 'Right'].flatMap(side => [[side + 'UpLeg', side + 'Leg'], [side + 'Leg', side + 'Foot']])
const NO_CLOTH = { update() {}, reset() {}, dispose() {}, state: { trail: 0, swing: 0 } }

// Outfits with cloth that hangs free of the legs, by Rocketbox outfit
// material. `top` and `hem` are metres below the hip joint in the source rig
// where the swing starts and is full; `clear` is how far from the nearest leg
// bone cloth must stand to count as loose (tights and leggings hug the bone at
// 4-9 cm). The other outfits are trousers, shorts or hip-length jackets.
const GARMENTS = {
    // Olivia's knee-length pencil skirt: stiff and close, so a small swing.
    f018_body: { top: .12, hem: .53, clear: [.066, .1], swing: .55, frequency: 2.3 },
    // Mei's tunic flares over her hips.
    f003_body: { top: 0, hem: .16, clear: [.09, .125], swing: .7, frequency: 1.8 },
}

function segmentDistance(point, segments, line, closest) {
    return Math.min(...segments.map(([from, to]) => line.set(from, to).closestPointToPoint(point, true, closest).distanceTo(point)))
}

// How far each outfit vertex may swing: nothing above the hips or on the legs,
// most at the hem of loose cloth, and never further than its gap to the
// still body underneath (leggings over the hips sit a centimetre inside).
function clothWeights(mesh, garment, hip, segments) {
    if (WEIGHTS.has(mesh.geometry)) return WEIGHTS.get(mesh.geometry)
    const count = mesh.geometry.attributes.position.count
    const weights = new Float32Array(count)
    const points = Array.from({ length: count }, () => new Vector3())
    const line = new Line3()
    const closest = new Vector3()
    for (let index = 0; index < count; index++) {
        const point = mesh.getVertexPosition(index, points[index]).applyMatrix4(mesh.matrixWorld)
        const depth = hip.y - point.y
        if (depth < garment.top || depth > garment.hem + .03) continue
        const loose = smoothstep(segmentDistance(point, segments, line, closest), ...garment.clear)
        weights[index] = smoothstep(depth, garment.top, garment.hem) ** 1.5 * loose
    }
    // Only the outer layer swings: leggings over the hips sit as far from the
    // leg bones as a tunic does, but with the tunic just outside them.
    const outward = new Vector3()
    const between = new Vector3()
    const band = points.filter(point => Math.abs(hip.y - point.y - (garment.top + garment.hem) / 2) < (garment.hem - garment.top) / 2 + .05)
    weights.forEach((weight, index) => {
        if (!weight) return
        const point = points[index]
        outward.set(point.x - hip.x, 0, point.z - hip.z).normalize()
        const covered = band.some(other => {
            const along = between.subVectors(other, point).dot(outward)
            return along > .006 && between.addScaledVector(outward, -along).length() < .06
        })
        if (covered) weights[index] = 0
    })
    // The furthest a hem vertex travels: the trail plus the twist about 20 cm out.
    const reach = (MAX_TRAIL + MAX_SWING * .2) * garment.swing
    const still = points.filter((point, index) => !weights[index] && hip.y - point.y > garment.top - .08
        && hip.y - point.y < garment.hem + .15)
    weights.forEach((weight, index) => {
        if (!weight) return
        const gap = Math.min(...still.map(point => point.distanceTo(points[index])))
        weights[index] = Math.min(weight, gap / reach)
    })
    limitSlope(mesh.geometry, points, weights, .45 / reach)
    WEIGHTS.set(mesh.geometry, weights)
    return weights
}

// Neighbouring vertices whose swing differs by more than about half the edge
// between them fold a triangle over. Cap how fast the weight may rise along
// every edge (and across the seams that split a vertex), lowering the higher end.
function limitSlope(geometry, points, weights, slope) {
    const edges = []
    const index = geometry.index
    const corners = index ? index.count : points.length
    for (let corner = 0; corner < corners; corner += 3) {
        const [a, b, c] = [0, 1, 2].map(offset => index ? index.getX(corner + offset) : corner + offset)
        edges.push([a, b], [b, c], [c, a])
    }
    const seams = new Map()
    points.forEach((point, vertex) => {
        const key = `${Math.round(point.x * 2e3)},${Math.round(point.y * 2e3)},${Math.round(point.z * 2e3)}`
        const first = seams.get(key)
        if (first == null) seams.set(key, vertex)
        else edges.push([first, vertex])
    })
    for (let pass = 0, changed = true; changed && pass < 12; pass++) {
        changed = false
        for (const [a, b] of edges) {
            const most = slope * points[a].distanceTo(points[b])
            if (weights[a] > weights[b] + most) [weights[a], changed] = [weights[b] + most, true]
            else if (weights[b] > weights[a] + most) [weights[b], changed] = [weights[a] + most, true]
        }
    }
}

function sway(material, uniforms) {
    const compile = material.onBeforeCompile
    material.onBeforeCompile = (shader, renderer) => {
        compile?.call(material, shader, renderer)
        Object.assign(shader.uniforms, uniforms)
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
attribute float clothSway;
uniform vec3 clothTrail;
uniform vec3 clothSwing;
uniform vec3 clothPivot;
uniform vec3 clothLegs[8];
uniform vec3 clothAxis[2];
vec3 clothOnSegment(vec3 point, vec3 from, vec3 to) {
    vec3 along = to - from;
    return from + along * clamp(dot(point - from, along) / max(dot(along, along), 1e-6), 0.0, 1.0);
}
vec3 clothNearestLeg(vec3 point) {
    vec3 nearest = clothLegs[0];
    float best = 1e9;
    for (int i = 0; i < 8; i += 2) {
        vec3 onLeg = clothOnSegment(point, clothLegs[i], clothLegs[i + 1]);
        float away = dot(point - onLeg, point - onLeg);
        if (away < best) {
            best = away;
            nearest = onLeg;
        }
    }
    return nearest;
}`)
            .replace('#include <skinning_vertex>', `#include <skinning_vertex>
if (clothSway > 0.0) {
    vec3 moved = clothSway * (clothTrail + cross(clothSwing, transformed - clothPivot));
    // Cloth may swing away from the body or along it, never into it: not
    // toward the nearest leg, nor toward the hips' centre line.
    vec3 fromLeg = normalize(transformed - clothNearestLeg(transformed));
    vec3 fromHips = normalize(transformed - clothOnSegment(transformed, clothAxis[0], clothAxis[1]));
    for (int pass = 0; pass < 2; pass++) {
        moved -= fromHips * min(dot(moved, fromHips), 0.0);
        moved -= fromLeg * min(dot(moved, fromLeg), 0.0);
    }
    transformed += moved;
}`)
    }
}

// The hem trails the hips as a damped spring: it lags a start, a stop, the
// bob and sway of each step, and twists behind a turn. Only the source outfits
// listed above have loose cloth; everyone else gets a no-op.
export function createMuseumClothMotion(scene, bones, { seed = 0 } = {}) {
    let mesh = null
    let garment = null
    scene.traverse(object => {
        if (!mesh && object.isSkinnedMesh && GARMENTS[object.material?.name]) {
            mesh = object
            garment = GARMENTS[object.material.name]
        }
    })
    const hips = bones.Hips
    const legBones = LEGS.map(pair => pair.map(name => bones[name]))
    if (!mesh || !hips || legBones.flat().some(bone => !bone)) return NO_CLOTH

    scene.updateMatrixWorld(true)
    const restHip = hips.getWorldPosition(new Vector3())
    const restSegments = legBones.map(pair => pair.map(bone => bone.getWorldPosition(new Vector3())))
    if (!mesh.geometry.getAttribute('clothSway')) {
        mesh.geometry.setAttribute('clothSway', new BufferAttribute(clothWeights(mesh, garment, restHip, restSegments), 1))
    }
    const uniforms = { clothTrail: { value: new Vector3() }, clothSwing: { value: new Vector3() }, clothPivot: { value: new Vector3() },
        clothLegs: { value: Array.from({ length: 8 }, () => new Vector3()) }, clothAxis: { value: [new Vector3(), new Vector3()] } }
    // The skin shares this material; only the outfit gets the swing.
    const worn = mesh.material
    mesh.material = worn.clone()
    // (A copy forgets how the cloth itself was finished: museumAvatarLook.)
    mesh.material.onBeforeCompile = worn.onBeforeCompile
    // (Copied, the light of their phone would be a dead number, and lighting it an error.)
    mesh.material.userData.screenGlow = worn.userData.screenGlow
    sway(mesh.material, uniforms)
    wearOneShader(mesh.material, 'museum-cloth-sway', museumMorphs(mesh.geometry))
    // Lets development checks read the live swing.
    mesh.material.userData.clothSway = uniforms

    const stiffness = (2 * Math.PI * garment.frequency * (.95 + .1 * seed)) ** 2
    const damping = 2 * .34 * Math.sqrt(stiffness)
    const pivot = new Vector3()
    const previous = new Vector3()
    const velocity = new Vector3()
    const lag = new Vector3()
    const lagVelocity = new Vector3()
    const trail = new Vector3()
    const swing = new Vector3()
    const target = new Vector3()
    const offset = new Vector3()
    const forward = new Vector3()
    const turn = new Quaternion()
    const toLocal = new Matrix4()
    const toLocalDirection = new Matrix3()
    const state = { trail: 0, swing: 0 }
    let facing = 0
    let yaw = 0
    let lagYaw = 0
    let yawSpeed = 0
    let turnSpeed = 0
    let settled = false
    let resting = false

    function measure() {
        hips.updateWorldMatrix(true, false)
        hips.getWorldPosition(pivot)
        // Facing of the hips, from the source rig's +Z.
        forward.set(0, 0, 1).applyQuaternion(hips.getWorldQuaternion(turn))
        return Math.atan2(forward.x, forward.z)
    }

    function reset() {
        facing = measure()
        yaw = 0
        lagYaw = 0
        yawSpeed = 0
        turnSpeed = 0
        velocity.set(0, 0, 0)
        previous.copy(pivot)
        lag.copy(pivot)
        lagVelocity.set(0, 0, 0)
        settled = true
    }

    function upload(amount) {
        mesh.updateWorldMatrix(true, false)
        toLocal.copy(mesh.matrixWorld).invert()
        toLocalDirection.setFromMatrix4(toLocal)
        uniforms.clothPivot.value.copy(pivot).applyMatrix4(toLocal)
        uniforms.clothTrail.value.copy(trail).multiplyScalar(amount).applyMatrix3(toLocalDirection)
        uniforms.clothSwing.value.copy(swing).multiplyScalar(amount).applyMatrix3(toLocalDirection)
            .multiplyScalar(mesh.matrixWorld.getMaxScaleOnAxis())
        // The hips' centre line runs from the hip joint down between the knees.
        const [axisTop, axisBottom] = uniforms.clothAxis.value
        axisTop.copy(pivot).applyMatrix4(toLocal)
        axisBottom.copy(legBones[0][1].getWorldPosition(forward)).add(legBones[2][1].getWorldPosition(target)).multiplyScalar(.5)
            .applyMatrix4(toLocal)
        legBones.forEach(([from, to], index) => {
            uniforms.clothLegs.value[index * 2].copy(from.getWorldPosition(forward)).applyMatrix4(toLocal)
            uniforms.clothLegs.value[index * 2 + 1].copy(to.getWorldPosition(forward)).applyMatrix4(toLocal)
        })
    }

    return {
        state,
        reset,
        // `amount` fades the swing out for a crouch, an emote or a seat.
        update(delta, amount = 1) {
            if (amount <= 0) {
                // Settle once at rest, then skip the work until it moves again.
                if (!resting) {
                    trail.set(0, 0, 0)
                    swing.set(0, 0, 0)
                    measure()
                    upload(0)
                    resting = true
                }
                settled = false
                state.trail = state.swing = 0
                return
            }
            resting = false
            const now = measure()
            if (!settled || delta > .25 || previous.distanceToSquared(pivot) > .25) reset()
            const step = Math.min(delta, .1)
            // Smooth the body's pace and turn: a remote visitor's position
            // arrives with small network snaps that would otherwise kick the hem.
            const blend = 1 - Math.exp(-14 * step)
            const pace = offset.copy(pivot).sub(previous).divideScalar(Math.max(step, 1e-4))
            velocity.lerp(pace, blend)
            turnSpeed += (Math.atan2(Math.sin(now - facing), Math.cos(now - facing)) / Math.max(step, 1e-4) - turnSpeed) * blend
            facing = now
            // Follow the smoothed path from where the body was.
            previous.copy(pivot).addScaledVector(velocity, -step)
            target.copy(previous)
            let remaining = step
            while (remaining > 1e-5) {
                const h = Math.min(STEP, remaining)
                remaining -= h
                target.addScaledVector(velocity, h)
                yaw += turnSpeed * h
                // Damping acts on the motion relative to the body, so a steady
                // walk settles and only changes of pace and direction swing it.
                offset.copy(lagVelocity).sub(velocity)
                lagVelocity.addScaledVector(lag.sub(target), -stiffness * h).addScaledVector(offset, -damping * h)
                lag.add(target)
                lag.addScaledVector(lagVelocity, h)
                yawSpeed += (-stiffness * (lagYaw - yaw) - damping * (yawSpeed - turnSpeed)) * h
                lagYaw += yawSpeed * h
            }
            previous.copy(pivot)
            // Air drag holds the hem back a little on a steady walk too.
            trail.copy(lag).sub(pivot).addScaledVector(velocity, -.012).setY(0)
                .clampLength(0, MAX_TRAIL).multiplyScalar(garment.swing)
            swing.set(0, clamp(lagYaw - yaw, -MAX_SWING, MAX_SWING) * garment.swing, 0)
            state.trail = trail.length() * amount
            state.swing = Math.abs(swing.y) * amount
            upload(amount)
        },
        dispose() {
            mesh.material.dispose()
        },
    }
}
