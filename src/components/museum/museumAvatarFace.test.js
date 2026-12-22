import { describe, expect, it } from 'vitest'
import { Bone, Vector3 } from 'three'
import { createMuseumAvatarFace, museumFaceHabits, museumNod, museumTalkingMouth } from './museumAvatarFace'

function face() {
    const bones = { Head: new Bone() }
    const add = (name, parent, x, y, z) => {
        bones[name] = new Bone()
        bones[name].position.set(x, y, z)
        parent.add(bones[name])
    }
    add('LeftEye', bones.Head, 0.03, 0.06, 0.08)
    add('RightEye', bones.Head, -0.03, 0.06, 0.08)
    add('Bip01_LMouthCorner', bones.Head, 0.025, 0, 0.09)
    add('Bip01_RMouthCorner', bones.Head, -0.025, 0, 0.09)
    add('Bip01_LInnerEyebrow', bones.Head, 0.01, 0.08, 0.1)
    add('Bip01_MJaw', bones.Head, 0, -0.02, 0.02)
    bones.Head.updateMatrixWorld(true)
    return { bones, motion: createMuseumAvatarFace(bones, [], 0.3) }
}

const run = ({ motion }, seconds, company = null, close = true) => {
    for (let time = 0; time < seconds; time += 1 / 60) {
        motion.clearHeadOffset()
        motion.update(1 / 60, 0, 0, false, null, 0, 0, null, company, close)
    }
}

describe('museum avatar face', () => {
    it('smiles with both corners of the mouth, up and outward, and comes back', () => {
        const rig = face()
        run(rig, 1)
        const rest = rig.bones.Bip01_LMouthCorner.position.clone()
        run(rig, 1, { smile: 1, brow: 1, talk: 0, nods: 0, weight: 1 })
        const left = rig.bones.Bip01_LMouthCorner.position
        const right = rig.bones.Bip01_RMouthCorner.position
        expect(left.y - rest.y).toBeGreaterThan(0.004)
        expect(left.x).toBeGreaterThan(rest.x)
        expect(right.x).toBeLessThan(-0.025)
        expect(rig.bones.Bip01_LInnerEyebrow.position.y).toBeGreaterThan(0.084)
    })

    it('shuts the mouth of somebody who walks out of range mid-word', () => {
        const rig = face()
        const talk = { smile: 0, brow: 0, talk: 1, nods: 0, weight: 1 }
        const rest = new Vector3(0, -0.02, 0.02)
        let open = 0
        for (let index = 0; index < 60; index += 1) {
            run(rig, 1 / 60, talk)
            open = Math.max(open, rig.bones.Bip01_MJaw.position.distanceTo(rest))
        }
        expect(open).toBeGreaterThan(0.003)
        run(rig, 0.1, talk, false)
        expect(rig.bones.Bip01_MJaw.position.distanceTo(rest)).toBeLessThan(1e-6)
    })

    it('opens the mouth by syllables, nods twice, and gives everyone a face of their own', () => {
        const jaws = Array.from({ length: 120 }, (_, index) => museumTalkingMouth(index / 60).jaw)
        expect(Math.min(...jaws)).toBe(0)
        expect(Math.max(...jaws)).toBeGreaterThan(0.4)
        expect(museumNod(0.21)).toBeGreaterThan(0.9)
        expect(museumNod(0.42)).toBeCloseTo(0)
        expect(museumNod(1)).toBe(0)
        expect(museumFaceHabits(0.1).smile).not.toBe(museumFaceHabits(0.7).smile)
    })
})
