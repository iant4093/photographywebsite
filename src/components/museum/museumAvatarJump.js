import { MathUtils, Quaternion, Vector3 } from 'three'
import { MUSEUM_JUMP } from '../../utils/museumMovement'

const TAKEOFF_SPEED = Math.sqrt(2 * MUSEUM_JUMP.gravity * MUSEUM_JUMP.height)

// How a jump reads in the legs. Off the floor the knees draw up toward the
// apex and reach back down for the floor; on landing the knees give and the
// hips sink, harder the faster the fall, then spring back.
export const MUSEUM_AVATAR_JUMP = Object.freeze({
    // How far each foot lifts (m) and comes forward at the apex: left, right.
    tuckLift: [0.2, 0.27],
    tuckForward: [0.05, 0.1],
    // Share of the tuck still held as the feet leave and reach the floor.
    tuckAtFloor: 0.3,
    tuckIn: 0.09,
    // Landing: crouch amount at a full-height fall, how long it takes to
    // reach it and to recover (s), and how much the hands join in.
    landingDepth: 0.5,
    landingPeak: 0.07,
    landingRecover: 0.42,
    landingHands: 0.35,
})

// Leg pose for a visitor in the air plus the landing crouch. `height` is the
// body's height above the floor. update() tracks the jump and returns
// a crouch amount for the crouch rig, which keeps the feet planted, and
// tuck() poses the legs afterwards.
export function createMuseumAvatarJump(pose, bones, standScale) {
    const config = MUSEUM_AVATAR_JUMP
    const legs = ['Left', 'Right'].map(side => ({
        thigh: bones[side + 'UpLeg'], knee: bones[side + 'Leg'], foot: bones[side + 'Foot'],
        ankle: new Vector3(), hip: new Vector3(), plane: new Vector3(), sole: new Quaternion(),
        saved: [new Quaternion(), new Quaternion(), new Quaternion()],
    }))
    const state = { tuck: 0, landing: 0, airborne: false }
    let lastHeight = 0
    let fallSpeed = 0
    let airTime = 0
    let sinceLanding = Infinity
    let impact = 0
    let applied = false

    return {
        state,
        clear() {
            if (!applied) return
            for (const leg of legs) [leg.thigh, leg.knee, leg.foot].forEach((bone, index) => bone.quaternion.copy(leg.saved[index]))
            applied = false
        },
        reset() {
            lastHeight = 0
            fallSpeed = 0
            airTime = 0
            sinceLanding = Infinity
            state.tuck = 0
            state.landing = 0
            state.airborne = false
        },
        // Returns the landing crouch amount (0..landingDepth) and how far the hands join in.
        update(delta, { height = 0, airborne = false, enabled = true }) {
            const dt = Math.max(delta, 1e-4)
            const velocity = (height - lastHeight) / dt
            lastHeight = height
            if (!enabled) {
                this.reset()
                return { landing: 0, hands: 0 }
            }
            if (airborne) {
                if (!state.airborne) airTime = 0
                airTime += delta
                fallSpeed = MathUtils.damp(fallSpeed, Math.max(0, -velocity), 18, delta)
                sinceLanding = Infinity
            } else if (state.airborne) {
                // Touched down: the faster the fall, the deeper the knees give.
                sinceLanding = 0
                impact = MathUtils.clamp(fallSpeed / TAKEOFF_SPEED, 0.35, 1)
                fallSpeed = 0
            } else sinceLanding += delta
            state.airborne = airborne

            // In the air: tuck most at the apex, least as the feet leave or meet the floor.
            const nearApex = airborne ? 1 - MathUtils.clamp(Math.abs(velocity) / TAKEOFF_SPEED, 0, 1) : 0
            const target = airborne ? MathUtils.lerp(config.tuckAtFloor, 1, nearApex) * MathUtils.smoothstep(airTime, 0, config.tuckIn) : 0
            state.tuck = MathUtils.damp(state.tuck, target, airborne ? 16 : 28, delta)

            // Landing: down fast, back up slower.
            const down = MathUtils.smoothstep(sinceLanding, 0, config.landingPeak)
            const up = 1 - MathUtils.smootherstep(sinceLanding, config.landingPeak, config.landingRecover)
            state.landing = Number.isFinite(sinceLanding) ? config.landingDepth * impact * down * up : 0
            return { landing: state.landing, hands: config.landingHands }
        },
        // Draws the feet up for the tuck. Runs after the crouch rig, which
        // plants the feet where the clips put them.
        tuck() {
            if (state.tuck > 0.002) {
                pose.refresh()
                applied = true
                legs.forEach((leg, index) => {
                    leg.saved[0].copy(leg.thigh.quaternion)
                    leg.saved[1].copy(leg.knee.quaternion)
                    leg.saved[2].copy(leg.foot.quaternion)
                    pose.position(leg.thigh, leg.hip)
                    pose.position(leg.foot, leg.ankle)
                    pose.orientation(leg.foot, leg.sole)
                    leg.ankle.y += config.tuckLift[index] * state.tuck / standScale
                    leg.ankle.z += config.tuckForward[index] * state.tuck / standScale
                    // Knees fold forward, a little outward.
                    leg.plane.set(Math.sign(leg.hip.x) * 0.15, 0, 1)
                    pose.bendLimb(leg.thigh, leg.knee, leg.foot, leg.ankle, leg.plane)
                    pose.setOrientation(leg.foot, leg.sole)
                })
            }
        },
    }
}
