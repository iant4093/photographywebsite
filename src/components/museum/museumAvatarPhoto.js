import { BoxGeometry, Bone, BufferAttribute, Color, CylinderGeometry, DataTexture, ExtrudeGeometry, Group, MathUtils, NearestFilter,
    PlaneGeometry, Quaternion, Shape, Skeleton, SkinnedMesh, SRGBColorSpace, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { plainMuseumCloth } from './museumAvatarLook'

const { damp, lerp, smoothstep, smootherstep } = MathUtils

// Somebody standing before a picture takes one of it (museumAvatarViewing says
// when): the phone comes up in both hands, wanders until the picture sits
// right, the shutter goes, and it comes down to be looked at before it is put away.
export const MUSEUM_PHOTO = Object.freeze({
    raised: [0.3, 1.35],
    shutter: 4,
    looked: [4.4, 5.05],
    away: [6.35, 7.2],
    // The wrists (m from the head joint; x to their own side): framing, and looking at the result.
    frame: [0.082, -0.045, 0.37],
    look: [0.075, -0.33, 0.27],
    // How brightly the screen lights whoever holds it, and how far this side of the glass from (m).
    glow: 0.42,
    glowAt: 0.12,
})

// The case, its glass and lenses, each a colour out of a strip, all one piece on
// one bone: it wears the clothes' own shader, so that the room lights it. The
// last is the screen, which gives its own light.
const PALETTE = [[64, 67, 78], [14, 14, 18], [168, 172, 182], [88, 92, 104], [10, 11, 14]]
const SHINING = [...PALETTE.slice(0, 4).map(colour => colour.map(value => Math.round(value * 0.4))), [150, 170, 198]]
let shell = null
function shellShape() {
    if (shell) return shell
    const plate = (width, height, depth, corner, z, colour) => {
        const [x, y] = [width / 2, height / 2]
        const outline = new Shape()
        outline.moveTo(corner - x, -y).lineTo(x - corner, -y).quadraticCurveTo(x, -y, x, corner - y)
            .lineTo(x, y - corner).quadraticCurveTo(x, y, x - corner, y).lineTo(corner - x, y).quadraticCurveTo(-x, y, -x, y - corner)
            .lineTo(-x, corner - y).quadraticCurveTo(-x, -y, corner - x, -y)
        return [new ExtrudeGeometry(outline, { depth, bevelEnabled: false, curveSegments: 3 }).translate(0, 0, z), colour]
    }
    const lens = (x, y, radius, z, colour) => [new CylinderGeometry(radius, radius, 0.003, 12).rotateX(Math.PI / 2).translate(x, y, z).toNonIndexed(), colour]
    const parts = [plate(0.152, 0.074, 0.0085, 0.011, -0.00425, 0), plate(0.034, 0.034, 0.002, 0.008, 0.00425, 3),
        lens(0.061, 0.026, 0.0066, 0.0064, 2), lens(0.061, 0.026, 0.005, 0.0072, 1), lens(0.061, 0.01, 0.0066, 0.0064, 2), lens(0.061, 0.01, 0.005, 0.0072, 1),
        [new BoxGeometry(0.004, 0.004, 0.001).translate(0.046, 0.019, 0.0066).toNonIndexed(), 2],
        [new PlaneGeometry(0.144, 0.066).rotateY(Math.PI).translate(0, 0, -0.0046).toNonIndexed(), 4]]
    parts[1][0].translate(0.054, 0.018, 0)
    for (const [geometry, colour] of parts) {
        const { count } = geometry.attributes.position
        geometry.setAttribute('uv', new BufferAttribute(Float32Array.from({ length: count * 2 }, (_, slot) => (slot % 2 ? 0.5 : (colour + 0.5) / PALETTE.length)), 2))
        geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(count * 4), 4))
        geometry.setAttribute('skinWeight', new BufferAttribute(Float32Array.from({ length: count * 4 }, (_, slot) => (slot % 4 ? 0 : 1)), 4))
    }
    shell = mergeGeometries(parts.map(([geometry]) => geometry))
    return shell
}
function strip(colours, coloured) {
    const texture = new DataTexture(new Uint8Array(colours.flatMap(colour => [...colour, 255])), colours.length, 1)
    texture.magFilter = texture.minFilter = NearestFilter
    if (coloured) texture.colorSpace = SRGBColorSpace
    texture.needsUpdate = true
    return texture
}
let shellMaterial = null
function shellFinish(body) {
    if (shellMaterial) return shellMaterial
    shellMaterial = body.clone()
    const map = strip(PALETTE, true)
    const plain = strip([[255, 255, 255]])
    Object.assign(shellMaterial, { name: 'phone', map, emissiveMap: strip(SHINING, true), normalMap: strip([[128, 128, 255]]), roughnessMap: plain, metalnessMap: plain,
        roughness: 0.3, metalness: 0, emissive: new Color('#ffffff'), emissiveIntensity: 1, color: new Color('#ffffff'), sheenColor: new Color('#000000') })
    plainMuseumCloth(shellMaterial)
    return shellMaterial
}

export function createMuseumAvatarPhoto(scene, pose, bones, standScale) {
    const config = MUSEUM_PHOTO
    const arms = ['Left', 'Right'].map(side => ({ arm: bones[side + 'Arm'], elbow: bones[side + 'ForeArm'], hand: bones[side + 'Hand'], fingers: bones[side + 'HandMiddle1'], sign: 1 }))
    const available = Boolean(bones.Head) && arms.every(limb => limb.arm && limb.elbow && limb.hand && limb.fingers)
    if (available) for (const limb of arms) limb.sign = Math.sign(pose.position(limb.arm).x) || 1
    const saved = available ? [bones.Head, ...arms.flatMap(limb => [limb.arm, limb.elbow, limb.hand])].map(bone => [bone, new Quaternion()]) : []
    const goal = new Vector3()
    const wrist = new Vector3()
    const pole = new Vector3()
    const aim = new Vector3()
    const middle = new Vector3()
    const eye = new Vector3()
    const held = new Quaternion()
    const turn = new Quaternion()
    const axis = new Vector3(1, 0, 0)
    const state = { weight: 0 }
    // Where a screen lights each part of whoever holds it (museumAvatarLook).
    const parts = new Set()
    let body = null
    scene.traverse(mesh => {
        if (mesh.material?.userData?.screenGlow) parts.add(mesh.material.userData.screenGlow.value)
        if (!body && mesh.isSkinnedMesh && /_body$/.test(mesh.material?.name)) body = mesh.material
    })
    let shining = false
    const glow = (at, strength) => {
        shining = strength > 0
        for (const light of parts) light.set(at?.x ?? 0, at?.y ?? 0, at?.z ?? 0, strength)
    }
    let phone = null
    let lit = true
    let applied = false

    return {
        state,
        clear() {
            if (!applied) return
            for (const [bone, rotation] of saved) bone.quaternion.copy(rotation)
            applied = false
        },
        // `seconds` into it, or null for hands down.
        update(delta, seconds) {
            if (!available) return
            const on = seconds === null ? 0 : smootherstep(seconds, ...config.raised) * (1 - smootherstep(seconds, ...config.away))
            // (Walking off in the middle of it, the hands drop at once.)
            state.weight = seconds === null ? damp(state.weight, 0, 9, delta) : damp(state.weight, on, 18, delta)
            const { weight } = state
            if (phone) phone.visible = weight > 0.32
            if (shining && weight <= 0.32) glow(null, 0)
            if (weight < 0.004) return
            const time = seconds ?? config.away[1]
            const down = smoothstep(time, ...config.looked)
            // Finding the frame: less and less, and quite still for the shutter.
            const search = (1 - down) * (1 - smoothstep(time, 2.9, 3.6)) * smoothstep(time, 1.1, 1.7)
            const swayX = 0.035 * search * Math.sin(time * 2.6)
            const swayY = 0.022 * search * Math.sin(time * 3.7 + 1)
            for (const [bone, rotation] of saved) rotation.copy(bone.quaternion)
            applied = true
            const { Head: head } = bones
            const nod = (0.3 * down - 0.05 * (1 - down) + 0.1 * search * Math.sin(time * 2.6 + 0.6)) * weight
            pose.setOrientation(head, pose.orientation(head, held).premultiply(turn.setFromAxisAngle(axis, nod)))
            pose.position(head, middle)
            eye.copy(middle)
            eye.y += 0.09 / standScale
            eye.z += 0.09 / standScale
            for (const { arm, elbow, hand, fingers, sign } of arms) {
                goal.set(sign * lerp(config.frame[0], config.look[0], down) + swayX, lerp(config.frame[1], config.look[1], down) + swayY,
                    lerp(config.frame[2], config.look[2], down) + 0.03 * search * Math.sin(time * 1.9)).divideScalar(standScale).add(middle)
                pose.position(hand, wrist)
                goal.lerp(wrist, 1 - weight)
                goal.z += 0.09 * Math.sin(Math.PI * weight) / standScale
                pose.position(elbow, pole).sub(pose.position(arm, aim)).normalize()
                pole.lerp(aim.set(sign * 0.75, -0.8, 0).normalize(), weight)
                pose.bendLimb(arm, elbow, hand, goal, pole)
                held.copy(hand.quaternion)
                pose.aimBone(hand, fingers, aim.set(-sign * 0.28, lerp(0.86, 0.5, down), lerp(0.42, 0.8, down)))
                hand.quaternion.slerp(held, 1 - weight)
            }
            if (weight <= 0.32 || !body) return
            if (!phone) {
                phone = new Group()
                phone.name = 'phone'
                const bone = new Bone()
                const casing = new SkinnedMesh(shellShape(), shellFinish(body))
                casing.frustumCulled = false
                casing.add(bone)
                casing.bind(new Skeleton([bone]))
                // (One finish for every phone: each says for itself whether its screen is on.)
                casing.onBeforeRender = (...[, , , , finish]) => { finish.emissiveIntensity = lit ? 1 : 0.03 }
                phone.add(casing)
                phone.scale.setScalar(1 / standScale)
                phone.traverse(part => { part.raycast = () => {} })
                scene.add(phone)
            }
            // Between the two hands' fingers, its screen to the eyes.
            phone.position.copy(pose.position(arms[0].fingers, goal)).add(pose.position(arms[1].fingers, wrist)).multiplyScalar(0.5)
            phone.position.y += lerp(0.03, 0.015, down) / standScale
            phone.position.z += 0.012 / standScale
            aim.copy(phone.position).sub(eye)
            phone.rotation.set(-Math.atan2(aim.y, Math.hypot(aim.x, aim.z)), Math.atan2(aim.x, aim.z), 0.05 * search * Math.sin(time * 2.1), 'YXZ')
            // The shutter: the screen goes black for a blink.
            lit = Math.abs(time - config.shutter) > 0.07
            // Its light on the face, which only a dark room lets anybody see.
            aim.normalize().multiplyScalar(-config.glowAt / standScale).add(phone.position)
            glow(scene.localToWorld(aim), lit ? config.glow * smoothstep(weight, 0.4, 0.9) : 0)
        },
        dispose() {
            if (shining) glow(null, 0)
            phone?.removeFromParent()
            phone?.traverse(part => part.skeleton?.dispose())
        },
    }
}
