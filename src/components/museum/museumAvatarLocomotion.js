import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { museumTorsoBones } from './museumAvatarPose'
import { createMuseumSpring as spring } from './museumAvatarRun'
import { museumHipLag } from './museumAvatarSteps'

const { clamp, damp } = MathUtils

// Turns a joint about the rig's own axes (pitch, yaw, roll) from wherever it is. Made in the rest pose.
export function createMuseumJointTurn(pose, bone) {
    const rest = pose.orientation(bone)
    const inverse = rest.clone().invert()
    const offset = new Quaternion()
    const euler = new Euler(0, 0, 0, 'YXZ')
    return (pitch, yaw, roll) => {
        offset.setFromEuler(euler.set(pitch, yaw, roll)).premultiply(inverse).multiply(rest)
        bone.quaternion.multiply(offset)
    }
}

// Reads how the visitor is moving across the floor and leans the body into
// it: forward when setting off, back as it stops, into the turn, with the head
// and eyes leading the new direction. Standing, they look at the picture before
// them or at whoever has their attention (museumAvatarCompany), and the chest
// comes round after the eyes.
export function createMuseumAvatarLocomotion(scene, pose, bones, seed = 0) {
    const spine = museumTorsoBones(bones)
    const turns = spine.map(bone => createMuseumJointTurn(pose, bone))
    const turnHead = createMuseumJointTurn(pose, bones.Head)
    const saved = [...spine, bones.Head].map(bone => [bone, new Quaternion()])
    const position = new Vector3()
    const previous = new Vector3()
    const forward = new Vector3()
    const lastForward = new Vector3()
    const velocity = new Vector3()
    const toLocal = new Matrix4()
    const target = new Vector3()
    const pitch = spring(105, .42)
    const roll = spring(95, .45)
    const right = new Vector3()
    const state = { speed: 0, forwardSpeed: 0, acceleration: 0, yawRate: 0, lean: 0, tilt: 0, gazeYaw: 0, gazePitch: 0, interest: 0,
        stride: 0, slide: 0, backward: false, vx: 0, vz: 0, beside: 0, facing: 0 }
    let started = false
    let applied = false
    let lastForwardSpeed = 0
    let clock = seed * 7
    // Where the attention was last, so it can be let go of gently.
    const attended = new Vector3()
    let chest = 0
    let backing = 0
    let going = 0
    let sliding = 0
    let toward = 0
    const over = seed < .5 ? 1 : -1
    // A picture in front holds the eyes, which travel over it point by point.
    let absorbed = 0
    let nextPoint = 0
    let pointX = 0
    let pointY = 0
    // Seconds since the view last turned, standing.
    let steady = 1

    function reset() {
        started = true
        previous.copy(position)
        lastForward.copy(forward)
        velocity.set(0, 0, 0)
        lastForwardSpeed = 0
        state.acceleration = 0
        state.yawRate = 0
        pitch.reset()
        roll.reset()
    }

    return {
        state,
        reset() {
            started = false
        },
        clear() {
            if (!applied) return
            saved.forEach(([bone, base]) => bone.quaternion.copy(base))
            applied = false
        },
        // `slides`: whether the feet can step sideways under hips that face ahead
        // (museumAvatarSteps); without them the hips turn the way the body goes.
        update(delta, { slides = false, riding = false, emoteWeight = 0, portal = false, company = null, art = null, eyeHeight = 1.6 } = {}) {
            const parent = scene.parent
            parent.updateWorldMatrix(true, false)
            position.setFromMatrixPosition(parent.matrixWorld)
            forward.set(0, 0, 1).transformDirection(parent.matrixWorld).setY(0).normalize()
            if (!started || delta <= 0 || delta > .25 || portal || position.distanceToSquared(previous) > 1) reset()
            const step = Math.max(delta, 1e-4)
            velocity.x = damp(velocity.x, (position.x - previous.x) / step, 12, delta)
            velocity.z = damp(velocity.z, (position.z - previous.z) / step, 12, delta)
            state.vx = velocity.x
            state.vz = velocity.z
            const forwardSpeed = velocity.x * forward.x + velocity.z * forward.z
            state.acceleration = damp(state.acceleration, clamp((forwardSpeed - lastForwardSpeed) / step, -12, 12), 9, delta)
            const turn = (lastForward.z * forward.x - lastForward.x * forward.z) / step
            state.yawRate = damp(state.yawRate, clamp(turn, -6, 6), 10, delta)
            state.speed = Math.hypot(velocity.x, velocity.z)
            state.forwardSpeed = forwardSpeed
            // The walk clip only strides straight ahead. A visitor who strafes or
            // backs up turns the hips toward the travel direction (or plays the
            // walk backwards) so the feet step along a wall instead of into it.
            right.set(forward.z, 0, -forward.x)
            const sideSpeed = velocity.x * right.x + velocity.z * right.z
            const walking = !riding && !portal && emoteWeight < .5 && state.speed > .3
            if (!walking) state.backward = false
            else if (forwardSpeed < -.12 * state.speed) state.backward = true
            else if (forwardSpeed > .12 * state.speed) state.backward = false
            const travel = state.backward ? Math.atan2(-sideSpeed, -forwardSpeed) : Math.atan2(sideSpeed, forwardSpeed)
            const across = walking && slides ? MathUtils.smoothstep(Math.abs(travel), .55, 1.15) * (1 - MathUtils.smoothstep(state.speed, 3.6, 4.6)) : 0
            going = damp(going, walking ? clamp(travel, -1.57, 1.57) : 0, 12, delta)
            if (walking || riding || portal || emoteWeight > .5) state.stride = damp(state.stride, walking ? clamp(travel, -1.5, 1.5) * (1 - .82 * across) : 0, 9, delta)
            else {
                // Turning on the spot, the eyes and shoulders go first and the hips hang back with the feet.
                steady = Math.abs(turn) > .25 ? 0 : steady + delta
                state.stride = museumHipLag(state.stride, turn * step, steady, delta)
            }
            sliding = damp(sliding, across, 9, delta)
            state.slide = sliding * (going - state.stride)
            lastForwardSpeed = forwardSpeed
            previous.copy(position)
            lastForward.copy(forward)

            const free = (1 - emoteWeight) * (portal ? 0 : 1)
            const seat = riding ? .45 : 1
            state.lean = pitch.step(free * seat * (clamp(state.acceleration * .03, -.09, .09)
                + clamp(forwardSpeed * .022, -.02, .045)), delta)
            state.tilt = roll.step(free * clamp(-forwardSpeed * state.yawRate * .055, -.13, .13) * (riding ? .7 : 1), delta)

            // Gaze: lead a turn, otherwise sometimes find the nearest visitor.
            clock += delta
            let gazeYaw = clamp(state.yawRate * .24, -.55, .55) * free
            let gazePitch = 0
            absorbed = damp(absorbed, art && free > .5 && state.speed < .35 ? 1 : 0, 2.6, delta)
            if (absorbed > .01 && art) {
                if (clock > nextPoint) {
                    pointX = .42 * Math.sin(clock * 5.7 + seed * 29)
                    pointY = .24 * Math.sin(clock * 3.9 + seed * 17) + .04
                    nextPoint = clock + 1.1 + 2.4 * ((Math.sin(clock * 2.9 + seed * 13) + 1) / 2)
                }
                toLocal.copy(parent.matrixWorld).invert()
                target.set(art.x, art.y, art.z).applyMatrix4(toLocal)
                const distance = Math.max(.4, Math.hypot(target.x, target.z))
                const share = absorbed * (1 - state.interest)
                gazeYaw += share * clamp(Math.atan2(target.x, target.z) + pointX / distance, -1.1, 1.1)
                gazePitch += share * clamp(-Math.atan2(target.y + pointY - eyeHeight, distance), -.45, .35)
            }
            const interested = company && free > .3 && state.speed < 2.6 ? company.weight : 0
            if (interested) attended.set(company.x, company.y, company.z)
            // A friend at one's side, -1..1 (+ to the rig's left).
            let beside = 0
            state.interest = damp(state.interest, interested, company?.eager ? 7 : 4.2, delta)
            if (state.interest > .005) {
                toLocal.copy(parent.matrixWorld).invert()
                target.copy(attended).applyMatrix4(toLocal)
                const distance = Math.max(.4, Math.hypot(target.x, target.z))
                if (company?.kind === 'friend' && !riding) beside = clamp(target.x / Math.max(.6, distance) * 1.25, -1, 1) * (1 - MathUtils.smoothstep(distance, 1.5, 2.4))
                gazeYaw += state.interest * clamp(Math.atan2(target.x, target.z), -1.9, 1.9)
                gazePitch += state.interest * clamp(-Math.atan2(target.y - eyeHeight, distance), -.45, .6)
            }
            // (It outlasts a look away: nobody leans off again at every glance.)
            state.beside = damp(state.beside, beside, Math.abs(beside) > Math.abs(state.beside) ? 1.6 : .35, delta)
            // People who stand together open out towards each other, feet and all,
            // though less before a picture; the one listening leans in.
            let facing = 0
            let inward = 0
            if (company?.together && free > .3 && !riding && state.speed < .35) {
                toLocal.copy(parent.matrixWorld).invert()
                target.set(company.midX, 0, company.midZ).applyMatrix4(toLocal)
                const round = Math.atan2(target.x, target.z)
                facing = Math.sign(round) * clamp(Math.abs(round) - .2, 0, art ? .34 : .75)
                inward = company.talk ? .05 * Math.sin(clock * 2.3) + .03 : company.kind === 'friend' && company.weight ? .115 : .03
                // A laugh throws them back, then folds them up, shaking.
                if (company.laugh > .01) inward += company.laugh * (.36 * MathUtils.smoothstep(company.laughing, .4, .85) - .24 * (1 - MathUtils.smoothstep(company.laughing, .3, .7))
                    + .05 * Math.sin(company.laughing * 27))
            }
            state.facing = damp(state.facing, facing, state.speed > .35 ? 9 : 2.4, delta)
            toward = damp(toward, inward, company?.laugh > .01 ? 22 : 2.6, delta)
            gazeYaw -= state.facing
            // Past a glance the shoulders come round too, a moment later.
            chest = damp(chest, state.speed < .35 ? clamp(gazeYaw - Math.sign(gazeYaw) * Math.min(Math.abs(gazeYaw), .3), -1, 1) * .5 * free * (riding ? .6 : 1) : 0, 3, delta)
            // Backing away, a look over the shoulder first, and again every few steps.
            backing = state.backward && state.speed > .4 ? backing + delta : 0
            if (backing && !company?.weight) {
                const look = backing % 3.4
                gazeYaw += over * 1.35 * free * MathUtils.smoothstep(look, .05, .35) * (1 - MathUtils.smoothstep(look, .95, 1.4))
            }
            // The head keeps facing the way the visitor looks, not the way the hips turned.
            state.gazeYaw = clamp(gazeYaw - .3 * state.stride - chest, -1.6, 1.6)
            state.gazePitch = gazePitch

            if (Math.abs(state.lean) + Math.abs(state.tilt) + Math.abs(state.stride) + Math.abs(chest) + Math.abs(toward) < .0005) return
            saved.forEach(([bone, base]) => base.copy(bone.quaternion))
            const share = 1 / turns.length
            // The spine unwinds most of the hip turn so the chest stays square to the view.
            for (const apply of turns) apply((state.lean + toward) * share, (chest - .55 * state.stride) * share, state.tilt * share)
            // Keep the eyes level while the body leans.
            turnHead(-.45 * state.lean - .3 * toward, -.15 * state.stride, -.5 * state.tilt)
            applied = true
        },
    }
}
