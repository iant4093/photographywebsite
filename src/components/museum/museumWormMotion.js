import { MathUtils } from 'three'
import { MUSEUM_WORM_DURATION } from '../../utils/museumEmotes'
import { museumEmoteFrame } from './museumEmoteMotion'

// Pelvis height and travel, four spine angles, head angle, then palm
// height/reach and ankle height/reach/pitch. Distances are in leg lengths.
const LOWER = [
    [1.01, 0, 0, 0, 0, .02, 0, .93, .08, 0, .03, 0],
    [.88, -.08, .15, .25, .34, .35, .16, .69, .24, 0, .03, 0],
    [.65, -.19, .40, .59, .76, .82, .37, .33, .40, .01, -.12, .17],
    [.41, -.33, .82, 1.00, 1.13, 1.29, .74, .039, .55, .06, -.41, 1.07],
    [.26, -.38, 1.30, 1.42, 1.52, 1.49, 1.08, .036, .55, .12, -.95, 1.94],
    [.20, -.38, 1.52, 1.56, 1.55, 1.51, 1.18, .036, .55, .12, -1.12, 2.34],
]

const ROLL = [
    [.20, 0, 1.52, 1.56, 1.55, 1.51, 1.18, .036, 0, .12, -.74, 2.34],
    [.27, -.012, 1.80, 1.74, 1.60, 1.40, .96, .036, 0, .44, -.62, 2.14],
    [.43, -.018, 2.08, 1.91, 1.60, 1.32, .84, .036, 0, .78, -.60, 2.30],
    [.46, .012, 1.98, 1.70, 1.36, 1.02, .70, .036, 0, .56, -.88, 2.48],
    [.23, .050, 1.42, 1.06, .62, .36, .30, .038, .020, .043, -1.00, 2.59],
    [.165, .085, 1.46, 1.08, .74, .46, .36, .178, .148, .009, -1.00, 2.73],
    [.245, .040, 1.36, 1.50, 1.68, 1.66, 1.16, .082, .19, .031, -.80, 2.45],
    [.20, 0, 1.52, 1.56, 1.55, 1.51, 1.18, .036, .20, .12, -.74, 2.34],
]

const STAND = [
    [.20, .22, 1.52, 1.56, 1.55, 1.51, 1.18, .036, 1.15, .12, -.52, 2.34],
    [.27, .20, 1.24, 1.10, .96, .88, .73, .036, 1.15, .02, -.54, 1.95],
    [.40, .22, .86, .83, .77, .65, .50, .045, 1.15, .025, -.29, 1.25],
    [.56, .22, .53, .59, .61, .48, .34, .11, 1.02, .02, -.16, .54],
    [.75, .115, .29, .37, .39, .29, .13, .49, .63, .011, .018, .20],
    [.98, 0, .08, .10, .13, .10, .08, .85, .18, 0, .03, 0],
    [1.01, 0, 0, 0, 0, .02, 0, .93, .08, 0, .03, 0],
]

const LOWER_SECONDS = 1
const ROLL_SECONDS = 1.02
const ROLL_COUNT = 3
const STAND_SECONDS = MUSEUM_WORM_DURATION - LOWER_SECONDS - ROLL_SECONDS * ROLL_COUNT
// Arm release traced from two consecutive side-on pushes in the Howcast
// demonstration. Wrist height is measured relative to its palm plant.
const ARM_RELEASE = [[0, 0], [0, 0], [0, 0], [0, 0], [.12, .052], [.77, .243],
    [1, .168], [.55, .262], [.065, .138], [0, .0]]

export function museumWormFrame(seconds) {
    const elapsed = MathUtils.clamp(seconds, 0, MUSEUM_WORM_DURATION)
    const afterLower = elapsed - LOWER_SECONDS
    const afterRoll = afterLower - ROLL_SECONDS * ROLL_COUNT
    let frame
    let rolling = false
    let roll = 0
    let phase = 0
    if (afterLower < 0) frame = museumEmoteFrame(LOWER, elapsed / LOWER_SECONDS * (LOWER.length - 1))
    else if (afterRoll >= 0) frame = museumEmoteFrame(STAND, afterRoll / STAND_SECONDS * (STAND.length - 1))
    else {
        rolling = true
        roll = Math.floor(afterLower / ROLL_SECONDS)
        phase = afterLower / ROLL_SECONDS - roll
        // Let the kick gather speed and ease into the next catch while the
        // traveling pulse is at a different phase in the hips and chest.
        const eased = phase - .038 * Math.sin(2 * Math.PI * phase)
        frame = museumEmoteFrame(ROLL, eased * (ROLL.length - 1))
    }
    const shift = roll * .20
    const advance = rolling ? shift + MathUtils.smoothstep(phase, 0, 1) * .20 : 0
    const pulse = Math.sin(Math.PI * phase) ** 2
    const rollWeight = [.91, 1, .85][roll]
    const rise = MathUtils.smoothstep(afterRoll, .16, .65) * (1 - MathUtils.smoothstep(afterRoll, .86, 1.33))
    const leadArm = museumEmoteFrame(ARM_RELEASE, phase * (ARM_RELEASE.length - 1))
    const followPhase = phase - .032 * Math.sin(Math.PI * phase)
    const followArm = museumEmoteFrame(ARM_RELEASE, followPhase * (ARM_RELEASE.length - 1))
    const throwWeight = [1, .99, .66][roll] * (rolling ? 1 : 0)
    return {
        hipY: frame(0) - (1 - rollWeight) * pulse * .17,
        hipZ: frame(1) + (rolling ? -.38 + advance : 0),
        pelvis: frame(2),
        waist: frame(3),
        ribs: frame(4),
        chest: frame(5) - .14 * throwWeight * leadArm(0),
        head: frame(6) - .12 * throwWeight * leadArm(0),
        palmY: frame(7),
        palmZ: frame(8) + (rolling ? .55 + shift : 0),
        ankleY: frame(9) - (1 - rollWeight) * pulse * .28,
        ankleZ: frame(10) + (rolling ? -.38 + advance : 0),
        anklePitch: frame(11),
        sway: Math.sin(2 * Math.PI * phase) * pulse - .65 * rise,
        handStep: MathUtils.smoothstep(phase, .55, .70) * (1 - MathUtils.smoothstep(phase, .79, .97)),
        trailingStep: MathUtils.smoothstep(phase, .61, .77) * (1 - MathUtils.smoothstep(phase, .86, 1)),
        leadReach: throwWeight * leadArm(1),
        trailingReach: throwWeight * followArm(1),
        leadLift: throwWeight * leadArm(0),
        trailingLift: throwWeight * followArm(0),
        leadFoot: MathUtils.smootherstep(afterRoll, .28, .65) * (1 - MathUtils.smootherstep(afterRoll, .93, 1.36)),
        trailingFoot: MathUtils.smootherstep(afterRoll, .52, .93) * (1 - MathUtils.smootherstep(afterRoll, 1.01, 1.39)),
        rise,
        hands: MathUtils.smootherstep(elapsed, .13, .64) * (1 - MathUtils.smootherstep(afterRoll, .67, 1.28)),
        feet: MathUtils.smootherstep(elapsed, .11, .40) * (1 - MathUtils.smootherstep(afterRoll, .86, 1.35)),
    }
}
