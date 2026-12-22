import { MathUtils } from 'three'
import { MUSEUM_WHEELCHAIR, museumWheelchairThrust } from '../../utils/museumWheelchairs'

const { clamp, damp, lerp, smoothstep, smootherstep } = MathUtils

// How someone in the chair works its wheels, shared by the riders everyone
// sees (museumAvatarRider) and the player's own hands in first person
// (MuseumWheelchairs). Angles are radians from the top of the wheel, + ahead.
export const MUSEUM_RIDER_STROKE = Object.freeze({
    // A stroke catches the rim behind the top, pushes it past the front and
    // lets go; the hand swings back up and around.
    catch: -0.5,
    release: 0.92,
    // Seconds a stroke takes in all (slow, fast) and the shortest and longest a push may be.
    period: [1.15, 0.74],
    quickest: 0.2,
    longest: 0.52,
})

// Whether the player's own avatar is being drawn (third person): the chair's
// first-person legs and hands stand in for it and must then stay away.
export const museumRiderView = { selfShown: false }

// Where a hand is in its stroke. `phase` runs 0..1, the push taking `push` of
// it. Writes the angle round the wheel, how far the hand is off the rim
// (0..1) and how hard it is gripping and pushing.
export function museumRimStroke(phase, push, reach, backward, out) {
    const config = MUSEUM_RIDER_STROKE
    const middle = (config.catch + config.release) / 2
    const half = (config.release - config.catch) / 2 * reach
    const from = middle - half * (backward ? -1 : 1)
    const to = middle + half * (backward ? -1 : 1)
    const p = ((phase % 1) + 1) % 1
    if (p < push) {
        out.angle = lerp(from, to, p / push)
        out.off = 0
        out.grip = smoothstep(p, 0, push * 0.12) * (1 - 0.4 * smoothstep(p, push * 0.85, push))
        out.force = Math.sin(Math.PI * Math.min(1, p / push))
    } else {
        const t = (p - push) / (1 - push)
        // Follows through a little past the release before coming back.
        const over = t < 0.3 ? 0.16 * (backward ? -1 : 1) * reach * Math.sin(Math.PI * t / 0.3) : 0
        out.angle = lerp(to, from, smootherstep(t, 0.12, 0.96)) + over
        out.off = Math.sin(Math.PI * smoothstep(t, 0, 1))
        out.grip = 0.35
        out.force = 0
    }
    return out
}

// Follows the chair's motion and works out what the hands do: `push` on the
// rims, `brake` holding them, or `brace` on the armrests with the rockets
// lit. `sides` are left (-1) and right (+1) as the rider sits. `own` makes
// one rider a little different from the next.
export function createMuseumRiderDrive({ period: ownPeriod = 1, lag = 0 } = {}) {
    const config = MUSEUM_RIDER_STROKE
    const span = config.release - config.catch
    const state = { push: 0, brace: 0, brake: 0, rim: 0, phase: 0, force: 0,
        sides: [-1, 1].map(side => ({ side, speed: 0, stroke: { angle: 0, off: 0, grip: 0, force: 0 } })) }
    return Object.assign(state, {
        reset() {
            state.push = state.brace = state.brake = state.rim = state.phase = state.force = 0
            for (const hand of state.sides) hand.speed = 0
        },
        // `forwardSpeed` m/s, `yawRate` rad/s (+ turning left), `acceleration` m/s².
        update(step, forwardSpeed, yawRate, acceleration) {
            const fast = Math.abs(forwardSpeed)
            // Each wheel turns at its own pace, and that is what its hand works on.
            const pivot = clamp(yawRate, -4, 4) * MUSEUM_WHEELCHAIR.halfTrack * (fast < 4 ? 1 : 0.35)
            for (const hand of state.sides) hand.speed = damp(hand.speed, forwardSpeed + hand.side * pivot, 9, step)
            const work = Math.max(Math.abs(state.sides[0].speed), Math.abs(state.sides[1].speed))
            const thrust = museumWheelchairThrust(forwardSpeed)
            const slowing = forwardSpeed * acceleration < 0 && fast > 0.6 ? smoothstep(Math.abs(acceleration), 2.5, 7) : 0
            state.brace = damp(state.brace, thrust, thrust > state.brace ? 7 : 4, step)
            state.brake = damp(state.brake, slowing, slowing > state.brake ? 16 : 6, step)
            state.push = damp(state.push, smoothstep(work, 0.18, 0.7) * (1 - thrust), 7, step)
            // How far the hands are over from the armrests to the rims: eased
            // twice, so they set off and arrive without a jerk.
            state.rim = damp(state.rim, Math.max(state.push, state.brake) * (1 - state.brace), 10, step)
            const period = lerp(config.period[0], config.period[1], smoothstep(work, 0.8, 8)) * ownPeriod
            const contact = clamp(span / Math.max(work / MUSEUM_WHEELCHAIR.wheelRadius, 0.1), config.quickest, config.longest)
            // A hand gripping to brake stays where it is on the rim.
            state.phase = (state.phase + step / period * (1 - state.brake)) % 1
            const share = clamp(contact / period, 0.16, 0.6)
            state.force = 0
            for (const hand of state.sides) {
                const { stroke } = hand
                const reach = clamp(Math.abs(hand.speed) * contact / MUSEUM_WHEELCHAIR.wheelRadius / span, 0.3, 1)
                museumRimStroke(state.phase + hand.side * lag, share, reach, hand.speed < 0, stroke)
                if (state.brake > 0.01) {
                    stroke.angle = lerp(stroke.angle, 0.16, state.brake)
                    stroke.off *= 1 - state.brake
                    stroke.grip = lerp(stroke.grip, 1, state.brake)
                }
                state.force += stroke.force * Math.sign(hand.speed) * reach / 2
            }
        },
    })
}
