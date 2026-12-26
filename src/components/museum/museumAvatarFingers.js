import { MathUtils, Quaternion } from 'three'
import { museumRunRandom } from './museumAvatarRun'

const { damp, lerp, smoothstep } = MathUtils
const SIDES = ['Left', 'Right']
const DIGITS = ['Index', 'Middle', 'Ring', 'Pinky']
const JOINTS = [0.8, 1, 0.62]

// What the hands are doing, as how far each finger folds (radians at the
// middle joint, on top of a hand at rest), index to little finger, then the thumb.
// `apart` spreads them a little.
export const MUSEUM_GRIPS = Object.freeze({
    rest: { fingers: [0, 0, 0, 0], thumb: 0 },
    // One hand round the other, behind the back or in front.
    clasp: { fingers: [0.5, 0.62, 0.7, 0.72], thumb: 0.3 },
    // Knuckle to the chin, the forefinger along the cheek.
    chin: { fingers: [-0.18, 0.75, 0.95, 1.0], thumb: 0.1 },
    // Open, showing how big it was.
    talk: { fingers: [-0.3, -0.2, -0.12, -0.02], thumb: -0.2 },
    // Round the edge of a bench, or flat along a thigh.
    edge: { fingers: [0.55, 0.62, 0.66, 0.66], thumb: 0.05 },
    flat: { fingers: [-0.22, -0.2, -0.16, -0.08], thumb: -0.1 },
    // Around something: a watch strap, a collar.
    pinch: { fingers: [0.42, 0.55, 0.75, 0.85], thumb: 0.45 },
    // That one, there.
    point: { fingers: [-0.3, 0.95, 1.1, 1.15], thumb: 0.4 },
    // Against the velvet of a curtain.
    push: { fingers: [-0.32, -0.3, -0.24, -0.16], thumb: -0.25 },
})
// Which grips a posture takes: the leading hand, then the other.
const POSTURE_GRIPS = { behind: ['clasp', 'edge'], front: ['clasp', 'edge'], chin: ['chin', 'edge'], hair: ['talk', 'rest'],
    watch: ['pinch', 'rest'], collar: ['pinch', 'rest'], pocket: ['edge', 'edge'], talk: ['talk', 'talk'] }
// And each way of sitting on a bench (museumAvatarBench), left and right.
export const MUSEUM_BENCH_GRIPS = [['flat', 'edge'], ['clasp', 'edge'], ['clasp', 'rest'], ['edge', 'edge']]

export function museumPostureGrip(name, leading) {
    return POSTURE_GRIPS[name]?.[leading ? 0 : 1] ?? 'rest'
}

// Hands that are never quite still and never twice the same: every visitor
// carries each of theirs a little more open or closed, the fingers not in a row, and they
// drift, close, or roll a thumb over a fingertip while their owner looks at
// a picture. Made while the rig stands in its rest pose.
export function createMuseumAvatarFingers(pose, bones, seed = 0) {
    const random = museumRunRandom(Math.floor(seed * 0x100000000) ^ 0x6a09e667)
    const between = (low, high) => lerp(low, high, random())
    const hands = SIDES.flatMap(side => {
        const hand = bones[side + 'Hand']
        const digits = DIGITS.map(finger => [1, 2, 3].map(joint => bones[`${side}Hand${finger}${joint}`]))
        const thumb = [1, 2, 3].map(joint => bones[`${side}HandThumb${joint}`])
        if (!hand || [...digits.flat(), ...thumb].some(bone => !bone)) return []
        const sign = Math.sign(pose.position(bones[side + 'Arm']).x) || 1
        const across = pose.position(digits[0][0]).sub(pose.position(digits[3][0])).normalize()
        const along = pose.position(digits[1][0]).sub(pose.position(hand)).normalize()
        const own = between(-0.16, 0.42)
        const joint = (bone, axis, share, finger, turn) => ({ bone, share, finger, turn, axis: axis.clone().applyQuaternion(pose.orientation(bone).invert()), saved: new Quaternion() })
        return [{
            side, now: new Float32Array(5), base: Float32Array.from({ length: 5 }, (_, finger) => (finger === 4 ? between(-0.08, 0.16) : own + finger * 0.05 + between(-0.13, 0.13))),
            pace: Float32Array.from({ length: 5 }, () => between(0.17, 0.46)), start: Float32Array.from({ length: 5 }, () => random() * 40),
            fidget: 3 + 9 * random(), kind: 0,
            joints: [...digits.flatMap((digit, finger) => digit.map((bone, index) => joint(bone, across, JOINTS[index], finger, -sign))),
                ...thumb.map((bone, index) => joint(bone, along, [0.5, 0.8, 0.9][index], 4, sign))],
        }]
    })
    const turn = new Quaternion()
    let clock = seed * 60
    let weight = 0
    let applied = false

    return {
        clear() {
            if (!applied) return
            for (const { joints } of hands) for (const { bone, saved } of joints) bone.quaternion.copy(saved)
            applied = false
        },
        // `amount`: how much of the hands is theirs to move (not while an emote or
        // a wheel has them). `left`, `right`: a grip each. `walking` 0..1.
        update(delta, amount, left = 'rest', right = 'rest', walking = 0) {
            clock += delta
            weight = damp(weight, amount, amount < weight ? 16 : 6, delta)
            if (weight < 0.01 || !hands.length) return
            applied = true
            for (let index = 0; index < hands.length; index += 1) {
                const hand = hands[index]
                const name = hand.side === 'Left' ? left : right
                const grip = MUSEUM_GRIPS[name] ?? MUSEUM_GRIPS.rest
                const resting = name === 'rest' ? 1 : 0.3
                // Now and then: a loose fist, a stretch, or the thumb over the fingertips.
                if (clock > hand.fidget + 1.7) {
                    hand.fidget = clock + 3 + 11 * random()
                    hand.kind = Math.floor(random() * 3)
                }
                const into = clock - hand.fidget
                const busy = resting * (1 - walking) * smoothstep(into, 0, 0.45) * (1 - smoothstep(into, 1.05, 1.7))
                for (let finger = 0; finger < 5; finger += 1) {
                    const drift = 0.17 * Math.sin(clock * hand.pace[finger] * 2.4 + hand.start[finger]) + 0.07 * Math.sin(clock * hand.pace[finger] * 5.3 + finger)
                    const fidget = hand.kind === 0 ? 0.6 - 0.06 * finger : hand.kind === 1 ? -0.34
                        : finger === 4 ? 0.5 : 0.42 * Math.max(0, Math.cos(into * 6 - finger * 1.1))
                    const wanted = (finger === 4 ? grip.thumb : grip.fingers[finger]) + hand.base[finger] * (0.35 + 0.65 * resting) * (1 - 0.45 * walking)
                        + drift * resting * (1 - 0.6 * walking) + busy * fidget
                    hand.now[finger] = damp(hand.now[finger], wanted, 7, delta)
                }
                for (const { bone, axis, share, finger, turn: way, saved } of hand.joints) {
                    saved.copy(bone.quaternion)
                    bone.quaternion.multiply(turn.setFromAxisAngle(axis, way * hand.now[finger] * share * weight))
                }
            }
        },
    }
}
