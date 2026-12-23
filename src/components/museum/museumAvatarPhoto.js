import { BoxGeometry, Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three'

const { damp, lerp, smoothstep, smootherstep } = MathUtils

// Somebody standing before a picture takes one of it: the phone comes up in
// both hands, wanders until the picture sits right, the shutter goes, and it comes
// down to be looked at before it is put away. When is worked out from the
// shared clock and who they are, so everybody in the room sees the same.
export const MUSEUM_PHOTO = Object.freeze({
    // How often each visitor may (ms), how many of those times they do, how long it takes (s).
    every: 26000,
    chance: 0.42,
    seconds: 7,
    // How long they must have been standing there first (s).
    patience: 3,
    raised: [0.1, 1.15],
    shutter: 3.7,
    looked: [4.15, 4.8],
    away: [6.1, 6.95],
    // The wrists (m from the head joint; x to their own side): framing, and looking at the result.
    frame: [0.082, -0.045, 0.37],
    look: [0.075, -0.33, 0.27],
})

function chance(seed, turn) {
    let hash = Math.imul(seed ^ Math.imul(turn | 0, 0x27d4eb2d), 0x85ebca6b)
    hash ^= hash >>> 13
    hash = Math.imul(hash, 0xc2b2ae35)
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296
}

// Seconds into taking a picture at `wall` (ms), or null. `seed` is the visitor's own.
export function museumPhotoMoment(seed, wall) {
    const clock = wall + seed % MUSEUM_PHOTO.every
    const turn = Math.floor(clock / MUSEUM_PHOTO.every)
    if (chance(seed, turn) >= MUSEUM_PHOTO.chance) return null
    const start = (MUSEUM_PHOTO.every / 1000 - MUSEUM_PHOTO.seconds) * chance(seed ^ 0x5bd1e995, turn)
    const seconds = clock / 1000 - turn * MUSEUM_PHOTO.every / 1000 - start
    return seconds >= 0 && seconds < MUSEUM_PHOTO.seconds ? seconds : null
}

// Whether somebody who has stood there `stood` seconds is taking that picture:
// only if they had waited long enough when it began, never from the middle of it.
export function museumPhotoStarted(seconds, stood) {
    return seconds !== null && stood - seconds > MUSEUM_PHOTO.patience
}

// Set just as the glint in an eye is (museumAvatarLook), so that they share its shader.
const paint = color => new MeshBasicMaterial({ color, transparent: true, opacity: 1, toneMapped: false })
const CASE = new BoxGeometry(0.152, 0.074, 0.0085)
const SCREEN = new PlaneGeometry(0.142, 0.066).rotateY(Math.PI).translate(0, 0, -0.0046)
const LENS = new BoxGeometry(0.026, 0.026, 0.003).translate(0.055, 0.018, 0.0055)
const CASE_PAINT = paint('#1b1c20')
const SCREEN_PAINT = paint('#8f9fb4')
const LENS_PAINT = paint('#3a3d45')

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
    let phone = null
    let screen = null
    let applied = false

    return {
        state,
        clear() {
            if (!applied) return
            for (const [bone, rotation] of saved) bone.quaternion.copy(rotation)
            applied = false
        },
        // `seconds` into it (museumPhotoMoment), or null for hands down.
        update(delta, seconds) {
            if (!available) return
            const on = seconds === null ? 0 : smootherstep(seconds, ...config.raised) * (1 - smootherstep(seconds, ...config.away))
            // (Walking off in the middle of it, the hands drop at once.)
            state.weight = seconds === null ? damp(state.weight, 0, 9, delta) : damp(state.weight, on, 18, delta)
            const { weight } = state
            if (phone) phone.visible = weight > 0.32
            if (weight < 0.004) return
            const time = seconds ?? config.away[1]
            const down = smoothstep(time, ...config.looked)
            // Finding the frame: less and less, and quite still for the shutter.
            const search = (1 - down) * (1 - smoothstep(time, 2.6, 3.3)) * smoothstep(time, 0.9, 1.4)
            const swayX = 0.035 * search * Math.sin(time * 2.6)
            const swayY = 0.022 * search * Math.sin(time * 3.7 + 1)
            for (const [bone, rotation] of saved) rotation.copy(bone.quaternion)
            applied = true
            pose.refresh()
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
            if (weight <= 0.32) return
            if (!phone) {
                phone = new Group()
                phone.name = 'phone'
                screen = new Mesh(SCREEN, SCREEN_PAINT)
                phone.add(new Mesh(CASE, CASE_PAINT), screen, new Mesh(LENS, LENS_PAINT))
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
            screen.visible = Math.abs(time - config.shutter) > 0.07
        },
        dispose() {
            phone?.removeFromParent()
        },
    }
}
