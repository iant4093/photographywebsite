import { MathUtils, Quaternion, Vector3 } from 'three'
import { MUSEUM_RUNNER } from '../../utils/museumCat'
import { MUSEUM_DIMENSIONS, MUSEUM_PORTAL_CURTAIN } from '../../utils/museumLayout'
import { museumCurtainHangs } from './museumAvatarCompany'
import { museumTorsoBones } from './museumAvatarPose'

const { clamp, damp, lerp, smoothstep } = MathUtils

// ------------------------------------------------------------ the floor

// The raised sill in each room's doorway, across x from the hall wall's middle
// (as the page builds it): how far it reaches either way, half its width, its top.
const SILL = Object.freeze({
    middle: MUSEUM_DIMENSIONS.hallHalfWidth + (MUSEUM_DIMENSIONS.roomShellInset - MUSEUM_DIMENSIONS.hallWallThickness) / 2,
    half: (MUSEUM_DIMENSIONS.roomShellInset + MUSEUM_DIMENSIONS.hallWallThickness + 0.18) / 2,
    across: (MUSEUM_DIMENSIONS.doorwayWidth - 0.18) / 2,
    top: 0.0675,
})

// How high the gallery's floor stands (m): the hall's runner carpet and the
// sills are proud of it, and shoes were sinking into both. Elsewhere it is flat.
export function museumGroundHeight(world, x, z) {
    if (!world?.rooms || world.bays) return 0
    const away = Math.abs(x)
    if (away < MUSEUM_RUNNER.halfWidth) return MUSEUM_RUNNER.top
    if (Math.abs(away - SILL.middle) > SILL.half) return 0
    for (const room of world.rooms) if (room.side === Math.sign(x) && Math.abs(z - room.centerZ) < SILL.across) return SILL.top
    return 0
}

// ---------------------------------------------------------- the curtain

const GATE_X = MUSEUM_DIMENSIONS.hallHalfWidth + MUSEUM_PORTAL_CURTAIN.depth

// How far (m, less than 0 once through) somebody at (x, z) going `vx` across the
// hall has to a curtain that hangs closed there, or Infinity. The player's own
// curtains draw back for them: they (`self`) only brush the velvet by.
export function museumCurtainAhead(world, x, z, vx, now, self = false) {
    if (!world?.rooms || world.bays || Math.abs(vx) < 0.3) return Infinity
    const side = Math.sign(x)
    const ahead = (side * GATE_X - x) * Math.sign(vx)
    if (ahead > 1.4 || ahead < -0.8) return Infinity
    for (const room of world.rooms) {
        if (room.side !== side || Math.abs(z - room.centerZ) > MUSEUM_DIMENSIONS.doorwayWidth / 2) continue
        return self || museumCurtainHangs(side * GATE_X, room.centerZ, now) ? ahead : Infinity
    }
    return Infinity
}

// Metres from the shoulders' middle (x to the hand's own side, y up, z ahead):
// up before the face as the velvet comes, then out and back past the shoulder with it.
const MEET = [0.05, 0.03, 0.47]
const SWEEP = [0.56, -0.03, 0.25]

// A hand goes up to push the curtain aside, the head ducking after it, and
// falls back once its owner is through. Over everything else the arm was doing.
export function createMuseumCurtainHand(pose, bones, standScale, seed = 0) {
    const side = seed * 5 % 1 < 0.62 ? 'Right' : 'Left'
    const [arm, elbow, hand, fingers] = [bones[side + 'Arm'], bones[side + 'ForeArm'], bones[side + 'Hand'], bones[side + 'HandMiddle1']]
    const other = bones[(side === 'Right' ? 'Left' : 'Right') + 'Arm']
    const available = Boolean(arm && elbow && hand && fingers && other && bones.Head)
    const sign = available ? Math.sign(pose.position(arm).x) || 1 : 1
    const bent = [...museumTorsoBones(bones), bones.Head].filter(Boolean)
    const saved = [...bent, arm, elbow, hand].filter(Boolean).map(bone => [bone, new Quaternion()])
    const goal = new Vector3()
    const wrist = new Vector3()
    const pole = new Vector3()
    const aim = new Vector3()
    const axis = new Vector3(1, 0, 0)
    const turn = new Quaternion()
    const held = new Quaternion()
    // `side`: which hand it is (0 left, 1 right).
    const state = { weight: 0, side: side === 'Left' ? 0 : 1 }
    let sweep = 0
    let applied = false
    const tip = (bone, angle) => pose.setOrientation(bone, pose.orientation(bone, held).premultiply(turn.setFromAxisAngle(axis, angle)))

    return {
        state,
        clear() {
            if (!applied) return
            for (const [bone, rotation] of saved) bone.quaternion.copy(rotation)
            applied = false
        },
        // `ahead`: metres to the curtain (museumCurtainAhead). `most`: how fully it is done.
        update(delta, ahead, most = 1) {
            if (!available) return
            const wanted = ahead === Infinity ? 0 : most * (1 - smoothstep(ahead, 0.62, 1.15)) * smoothstep(ahead, -0.42, -0.08)
            state.weight = damp(state.weight, wanted, wanted > state.weight ? 15 : 9, delta)
            if (wanted > 0.02) sweep = damp(sweep, 1 - smoothstep(ahead, -0.05, 0.5), 16, delta)
            else if (state.weight < 0.02) sweep = 0
            const { weight } = state
            if (weight < 0.004) return
            for (const [bone, rotation] of saved) rotation.copy(bone.quaternion)
            applied = true
            for (const bone of bent) tip(bone, bone === bones.Head ? 0.24 * weight : 0.13 * weight / (bent.length - 1))
            pose.position(arm, goal).lerp(pose.position(other, wrist), 0.5)
            goal.x += sign * lerp(MEET[0], SWEEP[0], sweep) / standScale
            goal.y += lerp(MEET[1], SWEEP[1], sweep) / standScale
            goal.z += (lerp(MEET[2], SWEEP[2], sweep) + 0.05 * Math.sin(Math.PI * clamp(sweep, 0, 1))) / standScale
            // (From behind a back it comes round the side.)
            // (Swung back beside the hip as one runs, it has a clear way as it is.)
            const behind = clamp((pose.position(arm, aim).z - pose.position(hand, wrist).z) * standScale / 0.15, 0, 1)
                * (1 - smoothstep(sign * wrist.x * standScale, 0.07, 0.17))
            goal.lerp(wrist, 1 - weight)
            goal.x += sign * 0.34 * behind * Math.sin(Math.PI * weight) / standScale
            // On its way up it comes round the front, not through the chest.
            goal.z += 0.1 * Math.sin(Math.PI * weight) / standScale
            pose.position(elbow, pole).sub(pose.position(arm, aim)).normalize()
            pole.lerp(aim.set(sign * 0.85, -0.55, -0.2).normalize(), weight)
            pose.bendLimb(arm, elbow, hand, goal, pole)
            held.copy(hand.quaternion)
            pose.aimBone(hand, fingers, aim.set(sign * lerp(-0.35, 0.3, sweep), 0.85, lerp(0.35, 0.05, sweep)))
            hand.quaternion.slerp(held, 1 - weight)
        },
    }
}
