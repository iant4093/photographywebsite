import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import { museumTorsoBones } from './museumAvatarPose'
import { museumRunRandom } from './museumAvatarRun'
import { MUSEUM_JUMP, MUSEUM_JUMP_AIR_TIME } from '../../utils/museumMovement'

const { clamp, damp, lerp, smoothstep, smootherstep } = MathUtils
const APEX = MUSEUM_JUMP_AIR_TIME / 2

// How a jump reads in the body. The wind-up bends the knees and swings the
// arms back; at take-off the legs push (feet still on the floor) while the
// arms swing up; in the air the knees draw up to the apex and reach back down
// for the floor, the arms easing out for balance; on landing the knees give
// and the arms come forward, then everything hands back to the walk or idle
// clip. A running jump keeps the stride: the clip holds still in the air
// with the leading knee driven up and the trailing heel kicked back.
export const MUSEUM_AVATAR_JUMP = Object.freeze({
    // Crouch amount at the bottom of the wind-up (see museumAvatarCrouch).
    windupDepth: 0.42,
    // Seconds after take-off for the legs to straighten and the arms to finish swinging up.
    extension: 0.09,
    armSwing: 0.13,
    // Standing jump, at the apex: how far each foot lifts and comes forward (m), left then right.
    tuckLift: [0.24, 0.33],
    tuckForward: [-0.05, 0.05],
    // Running jump, mid-air: where each ankle is below and ahead of its hip
    // (m). The leading knee drives up and forward, the trailing leg stays
    // back from the push with its heel raised.
    lead: [0.5, 0.4],
    trail: [0.52, -0.56],
    // Toes point down (radians) as the feet push off, less at the apex, nearly flat to land.
    toePush: 0.7,
    toeApex: 0.28,
    toeLand: 0.12,
    // Arms, as shoulder flexion from hanging (radians, + forward), and how far
    // they open sideways: back in the wind-up, up through take-off, forward at
    // the apex, out for balance on the way down, forward and low to land.
    armBack: -0.62,
    armUp: 1.45,
    armApex: 0.55,
    armFall: 0.32,
    armLand: 0.38,
    armOut: 0.1,
    armOutFall: 0.5,
    // The back (radians, + forward): folded over the wind-up, thrown long at
    // take-off, rounded over the tuck, folded again as the legs give. The
    // head stays out of most of it, and looks down for the floor.
    spineWindup: 0.24,
    spineReach: -0.16,
    spineTuck: 0.16,
    spineLand: 0.3,
    spineRun: 0.7,
    headKeep: 0.75,
    headLook: 0.16,
    // A running leap turns the chest toward the leading leg's far arm.
    spineTwist: 0.24,
    // Running: the arm on the leading leg's side stays back, the other drives forward.
    runArm: [-1.2, 0.6],
    elbow: 0.45,
    // Landing: crouch amount, how long it takes to reach it and to recover (s).
    landingDepth: 0.48,
    runningLandingDepth: 0.26,
    landingPeak: 0.075,
    landingRecover: 0.42,
    runningRecover: 0.3,
})

// Poses a visitor's jump. update() tracks the jump and returns a crouch
// amount for the crouch rig (which keeps the feet planted); pose() then sets
// the legs, feet and arms over the clip and crouch, and clear() undoes it.
// `standScale` turns the rig's units into metres.
// `seed` (0..1) is who is jumping: arms thrown high or hardly, knees tucked or
// trailing, landing light or heavy.
export function createMuseumAvatarJump(pose, bones, standScale, seed = null) {
    const random = museumRunRandom(Math.floor((seed ?? 0) * 0x100000000) ^ 0x510e527f)
    const vary = (low, high) => (seed == null ? 1 : lerp(low, high, random()))
    const own = { arms: vary(0.75, 1.3), out: vary(0.6, 1.6), tuck: vary(0.6, 1.25), land: vary(0.95, 1.5), recover: vary(1, 1.4) }
    const base = MUSEUM_AVATAR_JUMP
    const config = { ...base, armUp: base.armUp * own.arms, armBack: base.armBack * own.arms, armOutFall: base.armOutFall * own.out,
        tuckLift: base.tuckLift.map(lift => lift * own.tuck), landingDepth: base.landingDepth * own.land, landingRecover: base.landingRecover * own.recover,
        spineLand: base.spineLand * own.land }
    const legs = ['Left', 'Right'].map(side => ({
        thigh: bones[side + 'UpLeg'], knee: bones[side + 'Leg'], foot: bones[side + 'Foot'],
        ankle: new Vector3(), hip: new Vector3(), plane: new Vector3(), sole: new Quaternion(),
    }))
    const arms = ['Left', 'Right'].map(side => {
        const arm = bones[side + 'Arm']
        const forearm = bones[side + 'ForeArm']
        const hand = bones[side + 'Hand']
        const sign = Math.sign(pose.position(arm, new Vector3()).x) || 1
        const length = pose.position(forearm, new Vector3()).distanceTo(pose.position(arm, new Vector3()))
            + pose.position(hand, new Vector3()).distanceTo(pose.position(forearm, new Vector3()))
        return { arm, forearm, hand, sign, length, shoulder: new Vector3(), target: new Vector3(), pole: new Vector3() }
    })
    const back = [...museumTorsoBones(bones), bones.Head].filter(Boolean).map(bone => ({ bone, rest: pose.orientation(bone) }))
    const euler = new Euler(0, 0, 0, 'YXZ')
    const inverse = new Quaternion()
    const touched = [...back.map(({ bone }) => bone), ...legs.flatMap(leg => [leg.thigh, leg.knee, leg.foot]), ...arms.flatMap(arm => [arm.arm, arm.forearm, arm.hand])]
    const saved = touched.map(bone => [bone, new Quaternion()])
    const turn = new Quaternion()
    const axis = new Vector3(1, 0, 0)
    const direction = new Vector3()
    const state = { windup: 0, air: null, landing: null, weight: 0, crouch: 0, run: 0, lead: 1 }
    let applied = false
    let impact = 1
    let landingDepth = config.landingDepth
    let recover = config.landingRecover

    // Arm angles for the current moment: flexion, sideways opening, and how much of it shows.
    const arm = { flex: 0, out: 0, weight: 0 }
    let shown = 0
    function armPose() {
        const { windup, air, landing } = state
        if (air != null) {
            const up = smoothstep(air, 0, config.armSwing)
            const settle = smoothstep(air, config.armSwing, APEX)
            const fall = smoothstep(air, APEX, MUSEUM_JUMP_AIR_TIME)
            arm.flex = lerp(lerp(lerp(config.armBack, config.armUp, up), config.armApex, settle), config.armFall, fall)
            arm.out = lerp(config.armOut, config.armOutFall, fall)
            arm.weight = 1
        } else if (landing != null) {
            const absorb = smoothstep(landing, 0, config.landingPeak)
            arm.flex = lerp(config.armFall, config.armLand, absorb)
            arm.out = lerp(config.armOutFall, config.armOut, smoothstep(landing, 0, recover))
            arm.weight = 1 - smootherstep(landing, config.landingPeak, recover)
        } else {
            arm.flex = config.armBack * smoothstep(windup, 0, 1)
            arm.out = config.armOut
            arm.weight = smoothstep(windup, 0, 0.6)
        }
    }

    // Bends the back and head about the rig's own axes.
    function bendBack(pitch, head, yaw) {
        const last = back.length - 1
        for (let index = 0; index <= last; index += 1) {
            const { bone, rest } = back[index]
            if (index === last) turn.setFromEuler(euler.set(head, -yaw, 0))
            else turn.setFromEuler(euler.set(pitch / last, yaw / last, 0))
            bone.quaternion.multiply(turn.premultiply(inverse.copy(rest).invert()).multiply(rest))
        }
    }

    return {
        state,
        clear() {
            if (!applied) return
            saved.forEach(([bone, rotation]) => bone.quaternion.copy(rotation))
            applied = false
        },
        reset() {
            state.windup = 0
            state.air = null
            state.landing = null
            state.weight = 0
            state.crouch = 0
            shown = 0
        },
        // `windup` 0..1 before take-off, `airborne` once off the floor, and
        // `speed` along the floor. Returns the crouch amount for the crouch rig.
        update(delta, { airborne = false, windup = 0, speed = 0, enabled = true }) {
            if (!enabled) {
                this.reset()
                return 0
            }
            if (airborne) {
                if (state.air == null) {
                    state.air = 0
                    state.landing = null
                } else state.air += delta
            } else if (state.air != null) {
                // Touched down. A jump cut short (a reset) lands softer.
                impact = clamp(state.air / MUSEUM_JUMP_AIR_TIME, 0.35, 1)
                state.air = null
                state.landing = 0
            } else if (state.landing != null) {
                state.landing += delta
                if (state.landing > Math.max(config.landingRecover, config.runningRecover)) state.landing = null
            }
            state.windup = airborne ? 0 : windup
            // Running is judged before leaving the floor and held through the jump.
            if (state.air == null) {
                state.run = smoothstep(speed, 0.9, 2.6)
                landingDepth = lerp(config.landingDepth, config.runningLandingDepth, state.run)
                recover = lerp(config.landingRecover, config.runningRecover, state.run)
            }
            if (state.air != null) {
                // The legs straighten as the body leaves the floor.
                state.crouch = config.windupDepth * (1 - smoothstep(state.air, 0, config.extension))
            } else if (state.landing != null) {
                const down = smoothstep(state.landing, 0, config.landingPeak)
                const up = 1 - smootherstep(state.landing, config.landingPeak, recover)
                state.crouch = landingDepth * impact * down * up
            } else state.crouch = config.windupDepth * smoothstep(state.windup, 0, 1)
            armPose()
            // The arms leave a full running swing within a few frames, not in one.
            shown = damp(shown, arm.weight, arm.weight > shown ? 26 : 40, delta)
            if (shown < 0.002) shown = 0
            state.weight = shown
            return state.crouch
        },
        // Runs after the crouch rig. `height` is the body's height above the floor (m).
        // `swing` 0..1: how much of the arms' own part is played.
        pose(height = 0, tight = 0, swing = 1) {
            if (!(state.weight > 0.002)) return
            pose.refresh()
            applied = true
            saved.forEach(([bone, rotation]) => rotation.copy(bone.quaternion))
            const air = state.air
            const calm = lerp(1, config.spineRun, state.run)
            if (air != null) {
                const reach = smoothstep(air, 0, 0.1) * (1 - smoothstep(air, 0.12, APEX))
                const round = smoothstep(air, 0.1, APEX) * (1 - 0.5 * smoothstep(air, APEX, MUSEUM_JUMP_AIR_TIME))
                const pitch = calm * (config.spineWindup * (1 - smoothstep(air, 0, 0.1)) + config.spineReach * reach + config.spineTuck * round)
                const twist = state.run * config.spineTwist * smoothstep(air, 0.02, 0.18) * (1 - smoothstep(air, APEX, MUSEUM_JUMP_AIR_TIME))
                bendBack(pitch, -config.headKeep * pitch + config.headLook * smoothstep(air, APEX, MUSEUM_JUMP_AIR_TIME), state.lead ? twist : -twist)
            } else {
                const fold = state.landing != null
                    ? config.spineLand * impact * smoothstep(state.landing, 0, config.landingPeak * 1.5) * (1 - smootherstep(state.landing, config.landingPeak * 1.4, recover * 1.15))
                    : config.spineWindup * smoothstep(state.windup, 0, 1)
                bendBack(calm * fold, -config.headKeep * calm * fold, 0)
            }
            if (air != null) {
                if (air === 0) {
                    // The foot further forward leads; the one behind pushed off.
                    state.lead = pose.position(legs[0].foot, direction).z > pose.position(legs[1].foot, legs[1].ankle).z ? 0 : 1
                }
                const run = state.run
                // Pushing off: the feet stay on the floor until the legs are straight.
                const push = 1 - smoothstep(air, 0, config.extension)
                // Knees draw up toward the apex and reach back down for the floor.
                const tuck = smoothstep(air, 0.03, APEX * 0.8) * (1 - smoothstep(air, APEX * 1.1, MUSEUM_JUMP_AIR_TIME - 0.015))
                // A running stride opens just after take-off and closes onto the
                // (held) walk clip's stride for the landing.
                const split = run * smoothstep(air, 0.02, 0.16) * (1 - smoothstep(air, APEX * 1.15, MUSEUM_JUMP_AIR_TIME - 0.01))
                const toe = air < APEX
                    ? lerp(lerp(0, config.toePush, smoothstep(air, 0, config.extension)), config.toeApex, smoothstep(air, config.extension, APEX))
                    : lerp(config.toeApex, config.toeLand, smoothstep(air, APEX, MUSEUM_JUMP_AIR_TIME))
                legs.forEach((leg, index) => {
                    const leading = index === state.lead
                    pose.position(leg.foot, leg.ankle)
                    pose.orientation(leg.foot, leg.sole)
                    // Knees fold forward, a little outward.
                    pose.position(leg.thigh, leg.plane)
                    leg.plane.set(Math.sign(leg.plane.x) * 0.15, 0, 1)
                    // A running jump pushes off the trailing foot only.
                    const pinned = push * (leading ? 1 - run : 1)
                    leg.ankle.y += (config.tuckLift[index] * tuck * (1 - run) - height * pinned) / standScale
                    leg.ankle.z += config.tuckForward[index] * tuck * (1 - run) / standScale
                    if (split > 0) {
                        const [below, ahead] = leading ? config.lead : config.trail
                        pose.position(leg.thigh, leg.hip)
                        leg.hip.y -= below / standScale
                        leg.hip.z += ahead / standScale
                        leg.ankle.lerp(leg.hip, split)
                    }
                    pose.bendLimb(leg.thigh, leg.knee, leg.foot, leg.ankle, leg.plane)
                    // Toes point down about the hips' side-to-side axis.
                    turn.setFromAxisAngle(axis, toe * (leading ? 1 - 0.5 * run : 1))
                    pose.setOrientation(leg.foot, leg.sole.premultiply(turn))
                })
            }
            if (swing <= 0) return
            // Arms: from wherever the clip holds the hand, toward the jump's swing.
            const flex = arm.flex
            const out = arm.out * (1 - 0.7 * tight)
            arms.forEach((limb, index) => {
                const own = air != null || state.landing != null
                    ? flex + state.run * config.runArm[index === state.lead ? 0 : 1] * (air != null ? smoothstep(air, 0, config.armSwing) : 1 - smoothstep(state.landing, 0, recover))
                    : flex
                pose.position(limb.arm, limb.shoulder)
                pose.position(limb.hand, limb.target)
                direction.set(limb.sign * Math.sin(out), -Math.cos(own) * Math.cos(out), Math.sin(own) * Math.cos(out))
                // A slight bend at the elbow, more as the arm rises.
                const reach = limb.length * (1 - config.elbow * (0.25 + 0.2 * Math.max(0, Math.sin(own))))
                direction.multiplyScalar(reach).add(limb.shoulder)
                limb.target.lerp(direction, state.weight)
                limb.pole.set(limb.sign * 0.45, -0.35, -1)
                pose.bendLimb(limb.arm, limb.forearm, limb.hand, limb.target, limb.pole)
            })
        },
    }
}
