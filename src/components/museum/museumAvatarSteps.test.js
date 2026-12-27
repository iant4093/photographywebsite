import { Bone, Group, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createMuseumPoseChange } from './museumAvatarChange'
import { createMuseumAvatarPose, museumTorsoBones } from './museumAvatarPose'
import { createMuseumAvatarPostures, museumPostureHabits } from './museumAvatarPostures'
import { createMuseumAvatarSteps, museumFootingStyle, museumHipLag } from './museumAvatarSteps'

// A standing figure whose thighs hang from the first spine bone, as in the visitors' rigs.
function rig() {
    const root = new Group()
    const scene = new Group()
    root.add(scene)
    const bones = {}
    const add = (name, parent, x, y, z) => {
        const bone = new Bone()
        bone.position.set(x, y, z)
        parent.add(bone)
        bones[name] = bone
        return bone
    }
    const hips = add('Hips', scene, 0, 0.95, 0)
    const spine = add('Spine', hips, 0, 0.06, 0)
    const chest = add('Spine2', add('Spine1', spine, 0, 0.14, 0), 0, 0.14, 0)
    add('Head', add('Neck', chest, 0, 0.16, 0), 0, 0.1, 0)
    for (const [side, sign] of [['Left', 1], ['Right', -1]]) {
        const foot = add(side + 'Foot', add(side + 'Leg', add(side + 'UpLeg', spine, 0.09 * sign, -0.08, 0), 0, -0.42, 0.04), 0, -0.41, -0.04)
        add(side + 'ToeBase', foot, 0, -0.08, 0.13)
        const hand = add(side + 'Hand', add(side + 'ForeArm', add(side + 'Arm', chest, 0.18 * sign, 0.1, 0), 0.02 * sign, -0.27, 0), 0, -0.25, 0.03)
        add(side + 'HandMiddle1', hand, 0, -0.09, 0)
    }
    root.updateMatrixWorld(true)
    return { root, scene, bones, pose: createMuseumAvatarPose(scene) }
}
const at = bone => bone.getWorldPosition(new Vector3())

describe('planted feet', () => {
    it('hold their place through a turn on the spot, one stepping at a time, and end under the body', () => {
        const { root, scene, bones, pose } = rig()
        const steps = createMuseumAvatarSteps(scene, pose, bones, 1)
        const rest = [at(bones.LeftFoot), at(bones.RightFoot)]
        let slid = 0
        let turned = 0
        const previous = []
        for (let frame = 0; frame < 240; frame += 1) {
            root.rotation.y = Math.min(2, frame / 60 * 2)
            steps.clear()
            steps.update(1 / 60, 1)
            root.updateMatrixWorld(true)
            const feet = [at(bones.LeftFoot), at(bones.RightFoot)]
            feet.forEach((foot, side) => {
                if (previous[side] && steps.state.stepping !== side && foot.y < rest[side].y + 0.002) slid = Math.max(slid, Math.hypot(foot.x - previous[side].x, foot.z - previous[side].z))
                previous[side] = foot
            })
            turned = Math.max(turned, steps.state.steps)
        }
        const goal = rest.map(foot => foot.clone().applyAxisAngle(new Vector3(0, 1, 0), 2))
        expect(turned).toBeGreaterThanOrEqual(4)
        expect(slid).toBeLessThan(0.02)
        expect(Math.max(...previous.map((foot, side) => foot.distanceTo(goal[side])))).toBeLessThan(0.05)
        steps.clear()
        root.rotation.y = 0
        root.updateMatrixWorld(true)
        expect(at(bones.LeftFoot).distanceTo(rest[0])).toBeLessThan(1e-6)
    })

    it('are let go of when the visitor walks off or is moved elsewhere', () => {
        const { root, scene, bones, pose } = rig()
        const steps = createMuseumAvatarSteps(scene, pose, bones, 1)
        const rest = at(bones.LeftFoot)
        steps.update(1 / 60, 1)
        steps.clear()
        root.position.x = 5
        steps.update(1 / 60, 1)
        root.updateMatrixWorld(true)
        expect(at(bones.LeftFoot).x - rest.x).toBeCloseTo(5, 3)
        steps.clear()
        root.position.x = 5.1
        steps.update(1 / 60, 0)
        root.updateMatrixWorld(true)
        expect(at(bones.LeftFoot).x - rest.x).toBeCloseTo(5.1, 6)
    })

    // Legs swung by hand: each foot is down for half of a stride, carried back under the body.
    function strider(rigged, stride) {
        const { bones, pose } = rigged
        const rest = ['Left', 'Right'].map(side => [side + 'UpLeg', side + 'Leg', side + 'Foot'].map(name => [bones[name], bones[name].quaternion.clone()]))
        const plane = new Vector3(0, 0, 1)
        const ankles = ['Left', 'Right'].map(side => pose.position(bones[side + 'Foot']))
        return cycle => {
            rest.flat().forEach(([bone, rotation]) => bone.quaternion.copy(rotation))
            ankles.forEach((ankle, index) => {
                const side = ['Left', 'Right'][index]
                const p = ((cycle + index / 2) % 1 + 1) % 1
                const down = p < .5
                const goal = ankle.clone()
                goal.y += down ? .02 : .02 + .16 * Math.sin((p - .5) * 2 * Math.PI)
                goal.z += down ? stride * (.25 - p) : stride * (-.25 + (p - .5))
                if (down) goal.y -= .02
                pose.bendLimb(bones[side + 'UpLeg'], bones[side + 'Leg'], bones[side + 'Foot'], goal, plane)
            })
        }
    }

    it('do not creep along under a flattened sole, stepping sideways while the clip rolls onto the toes', () => {
        const rigged = rig()
        const { root, scene, bones, pose } = rigged
        const steps = createMuseumAvatarSteps(scene, pose, bones, 1)
        const pace = strider(rigged, 1)
        const rest = ['Left', 'Right'].map(side => pose.orientation(bones[side + 'Foot']))
        const floor = at(bones.LeftToeBase).y
        const previous = []
        let crept = 0
        let stood = 0
        for (let frame = 0; frame < 240; frame += 1) {
            root.position.x += 1.4 / 60
            const cycle = frame / 60 * 1.4
            steps.clear()
            pace(cycle)
            // The heel comes up over the second half of each stance.
            ;['Left', 'Right'].forEach((side, index) => {
                const p = (cycle + index / 2) % 1
                const peel = p > .25 && p < .5 ? (p - .25) * 2.4 : 0
                pose.setOrientation(bones[side + 'Foot'], new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), peel).multiply(rest[index]))
            })
            steps.update(1 / 60, 1, { standing: 0, vx: 1.4, cycle, slide: Math.PI / 2 })
            root.updateMatrixWorld(true)
            ;[at(bones.LeftToeBase), at(bones.RightToeBase)].forEach((ball, index) => {
                const last = previous[index]
                if (frame > 60 && last && ball.y < floor + .012 && last.y < floor + .012) {
                    stood += 1
                    crept = Math.max(crept, Math.hypot(ball.x - last.x, ball.z - last.z) * 60)
                }
                previous[index] = ball
            })
        }
        expect(stood).toBeGreaterThan(40)
        expect(crept).toBeLessThan(.06)
    })

    it('stay where they land round a bend, and through a stop with one step in front', () => {
        const rigged = rig()
        const { root, scene, bones, pose } = rigged
        const steps = createMuseumAvatarSteps(scene, pose, bones, 1)
        const pace = strider(rigged, 1)
        let speed = 1.5
        let cycle = 0
        let slid = 0
        let held = 0
        let deepest = 0
        const previous = []
        const before = []
        for (let frame = 0; frame < 300; frame += 1) {
            const stopping = frame > 150
            if (stopping) speed *= Math.exp(-11 / 60)
            const standing = stopping ? Math.min(1, (frame - 150) / 20) : 0
            root.rotation.y += stopping ? 0 : 1.4 / 60
            root.position.x += Math.sin(root.rotation.y) * speed / 60
            root.position.z += Math.cos(root.rotation.y) * speed / 60
            cycle += speed / 60
            steps.clear()
            pace(standing < 1 ? cycle : 0)
            if (standing >= 1) for (const side of ['Left', 'Right']) for (const part of ['UpLeg', 'Leg', 'Foot']) bones[side + part].quaternion.identity()
            root.updateMatrixWorld(true)
            steps.update(1 / 60, 1, { standing, braking: stopping && speed > .1, vx: Math.sin(root.rotation.y) * speed, vz: Math.cos(root.rotation.y) * speed })
            root.updateMatrixWorld(true)
            deepest = Math.max(deepest, steps.state.drop)
            ;['Left', 'Right'].forEach((side, index) => {
                const foot = at(bones[side + 'Foot'])
                const low = foot.y < .125
                if (low && before[index] && frame > 20) {
                    slid = Math.max(slid, Math.hypot(foot.x - previous[index].x, foot.z - previous[index].z))
                    held += 1
                }
                before[index] = low
                previous[index] = foot
            })
        }
        expect(held).toBeGreaterThan(200)
        expect(slid).toBeLessThan(.012)
        expect(deepest).toBeGreaterThan(.01)
        expect(steps.state.slip).toBeLessThan(.05)
    })

    it('are picked up, not dragged, when somebody darts to the side', () => {
        const rigged = rig()
        const { root, scene, bones, pose } = rigged
        const steps = createMuseumAvatarSteps(scene, pose, bones, 1)
        const rest = ['Left', 'Right'].map(side => [side + 'UpLeg', side + 'Leg', side + 'Foot'].map(name => bones[name].quaternion.clone()))
        const ankles = ['Left', 'Right'].map(side => pose.position(bones[side + 'Foot']))
        const plane = new Vector3(0, 0, 1)
        const previous = []
        const before = []
        let dragged = 0
        let worst = 0
        let cycle = 0
        for (let frame = 0; frame < 110; frame += 1) {
            const since = Math.max(0, frame - 20) / 60
            const speed = 1.6 * Math.min(1, since / 0.18)
            const striding = Math.min(1, since / 0.25)
            root.position.x += speed / 60
            cycle += speed / 60 / 1.1
            steps.clear()
            ;['Left', 'Right'].forEach((side, index) => ['UpLeg', 'Leg', 'Foot'].forEach((part, bone) => bones[side + part].quaternion.copy(rest[index][bone])))
            // A sideways stride, coming in as the standing pose goes out.
            ankles.forEach((ankle, index) => {
                const side = ['Left', 'Right'][index]
                const p = (cycle + index / 2) % 1
                const down = p < .5
                const goal = ankle.clone()
                goal.y += (down ? 0 : .12 * Math.sin((p - .5) * 2 * Math.PI)) * striding
                goal.x += (down ? .55 * (.25 - p) * 2 : .55 * (-.25 + (p - .5)) * 2) * .5 * striding
                pose.bendLimb(bones[side + 'UpLeg'], bones[side + 'Leg'], bones[side + 'Foot'], goal, plane)
            })
            root.updateMatrixWorld(true)
            steps.update(1 / 60, 1, { standing: 1 - striding, vx: speed, vz: 0, cycle })
            root.updateMatrixWorld(true)
            ;['Left', 'Right'].forEach((side, index) => {
                // The ball of the foot: the ankle rolls on over it.
                const foot = at(bones[side + 'ToeBase'])
                const low = foot.y < .032
                if (low && before[index]) {
                    const moved = Math.hypot(foot.x - previous[index].x, foot.z - previous[index].z)
                    dragged += moved
                    worst = Math.max(worst, moved)
                }
                before[index] = low
                previous[index] = foot
            })
        }
        expect(dragged).toBeLessThan(.1)
        expect(worst).toBeLessThan(.02)
    })

    it('point where they point however far the heel is kicked up behind', () => {
        const { root, scene, bones, pose } = rig()
        const steps = createMuseumAvatarSteps(scene, pose, bones, 1)
        const flat = bones.LeftFoot.quaternion.clone()
        const across = new Vector3()
        let turned = 0
        let before = null
        for (let frame = 0; frame < 60; frame += 1) {
            root.position.z += 0.05
            steps.clear()
            // Swinging behind: the toe goes down past the vertical and comes back.
            const pitch = 1.9 * Math.sin(Math.PI * frame / 60)
            bones.LeftLeg.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), pitch)
            bones.LeftFoot.quaternion.copy(flat)
            root.updateMatrixWorld(true)
            steps.update(1 / 60, 1, { standing: 0, vz: 3, cycle: frame / 60 })
            root.updateMatrixWorld(true)
            across.set(1, 0, 0).transformDirection(bones.LeftFoot.matrixWorld)
            if (before) turned = Math.max(turned, across.angleTo(before))
            before = across.clone()
        }
        expect(turned).toBeLessThan(0.15)
    })

    it('hold the hips up steadily over straight legs through small shifts of weight', () => {
        const { root, scene, bones, pose } = rig()
        const steps = createMuseumAvatarSteps(scene, pose, bones, 1)
        const { x, y } = bones.Hips.position
        let before = null
        let jolt = 0
        for (let frame = 0; frame < 300; frame += 1) {
            steps.clear()
            // A clip that stands on slightly bent knees, and now and then sways a little.
            bones.Hips.position.set(x + (frame % 50 < 4 ? 0.004 : 0), y - 0.03, 0)
            steps.update(1 / 60, 1)
            root.updateMatrixWorld(true)
            const height = at(bones.Hips).y
            if (before !== null && frame > 100) jolt = Math.max(jolt, Math.abs(height - before))
            before = height
        }
        expect(jolt).toBeLessThan(0.002)
    })

    it('do not skim the floor on their way to where they step', () => {
        const { root, scene, bones, pose } = rig()
        const steps = createMuseumAvatarSteps(scene, pose, bones, 1)
        const floor = at(bones.LeftToeBase).y
        const before = []
        let skimmed = 0
        for (let frame = 0; frame < 120; frame += 1) {
            root.rotation.y = Math.min(1.6, frame / 60 * 2.4)
            steps.clear()
            steps.update(1 / 60, 1)
            root.updateMatrixWorld(true)
            for (const [index, side] of ['Left', 'Right'].entries()) {
                const toe = at(bones[side + 'ToeBase'])
                if (before[index] && toe.y < floor + 0.01 && before[index].y < floor + 0.01) skimmed += Math.hypot(toe.x - before[index].x, toe.z - before[index].z)
                before[index] = toe
            }
        }
        expect(steps.state.steps).toBeGreaterThan(2)
        expect(skimmed).toBeLessThan(0.06)
    })

    it('are set down differently by two visitors in the same model', () => {
        const styles = [.13, .47, .82].map(museumFootingStyle)
        expect(new Set(styles.map(style => style.stride.toFixed(4))).size).toBe(3)
        expect(museumFootingStyle(.47)).toEqual(styles[1])
    })

    it('leave the hips behind a turn within reach, and let them come round once it is over', () => {
        let offset = 0
        for (let frame = 0; frame < 30; frame += 1) offset = museumHipLag(offset, 0.05, 0, 1 / 60)
        const during = offset
        for (let frame = 0; frame < 90; frame += 1) offset = museumHipLag(offset, 0, frame / 60, 1 / 60)
        expect(during).toBeLessThan(-0.3)
        expect(during).toBeGreaterThan(-0.73)
        expect(Math.abs(offset)).toBeLessThan(0.02)
    })
})

describe('torso', () => {
    it('starts above the bone that carries the legs, so a lean leaves them standing', () => {
        const { bones } = rig()
        expect(museumTorsoBones(bones)).toEqual([bones.Spine1, bones.Spine2])
        expect(museumTorsoBones({ Spine: bones.Spine, Spine1: bones.Spine1 })).toEqual([bones.Spine, bones.Spine1])
    })
})

describe('postures', () => {
    it('are taken up after a while standing, held inside the body\'s circle, without a jerk, and dropped to walk', () => {
        const { root, scene, bones, pose } = rig()
        const postures = createMuseumAvatarPostures(pose, bones, 1, 0.42)
        const names = new Set()
        let widest = 0
        let jerk = 0
        let last = null
        let speed = null
        for (let frame = 0; frame < 60 * 90; frame += 1) {
            postures.clear()
            postures.update(1 / 60, 1)
            root.updateMatrixWorld(true)
            if (postures.state.weight > 0.9) names.add(postures.state.name)
            const hand = at(bones.RightHand)
            widest = Math.max(widest, Math.hypot(hand.x, hand.z), Math.hypot(at(bones.LeftHand).x, at(bones.LeftHand).z))
            const moved = last ? hand.clone().sub(last) : null
            if (speed && moved) jerk = Math.max(jerk, moved.distanceTo(speed))
            speed = moved
            last = hand
        }
        expect(names.size).toBeGreaterThanOrEqual(2)
        expect(widest).toBeLessThan(0.36)
        expect(jerk).toBeLessThan(0.02)
        for (let frame = 0; frame < 40; frame += 1) {
            postures.clear()
            postures.update(1 / 60, 0)
        }
        expect(postures.state.weight).toBeLessThan(0.02)
        expect(scene.children).toHaveLength(1)
    })

    it('differ from one visitor to the next, and stay theirs', () => {
        const habits = [0.1, 0.35, 0.6, 0.85].map(seed => museumPostureHabits(seed).likes.map(like => like.toFixed(6)).join())
        expect(new Set(habits).size).toBe(4)
        expect(museumPostureHabits(0.35).likes).toEqual(museumPostureHabits(0.35).likes)
    })
})

describe('sitting down', () => {
    it('carries every joint from the last pose into the new one and hands the rig back untouched', () => {
        const { scene, bones } = rig()
        const change = createMuseumPoseChange(scene, bones)
        change.capture()
        change.clear()
        bones.LeftUpLeg.rotation.x = -1.4
        scene.position.y = -0.3
        const seated = bones.LeftUpLeg.quaternion.clone()
        const angles = []
        for (let frame = 0; frame < 40; frame += 1) {
            change.clear()
            expect(bones.LeftUpLeg.quaternion.angleTo(seated)).toBeLessThan(1e-6)
            expect(scene.position.y).toBeCloseTo(-0.3)
            change.update(1 / 60)
            angles.push(bones.LeftUpLeg.quaternion.angleTo(seated))
        }
        const steps = angles.slice(1).map((angle, index) => angles[index] - angle)
        expect(angles[0]).toBeGreaterThan(1.3)
        expect(Math.max(...steps)).toBeLessThan(0.12)
        expect(angles.at(-1)).toBeLessThan(1e-6)
    })

    it('steps back onto a seat without a jump, the shoes on the floor until they are picked up', () => {
        const { root, scene, bones, pose } = rig()
        const change = createMuseumPoseChange(scene, bones, pose)
        const was = bones.Hips.getWorldPosition(new Vector3())
        const shoe = bones.RightFoot.getWorldPosition(new Vector3())
        // The seat is behind them: the body is put there at once.
        root.position.z = -0.58
        change.capture({ seat: 'down' })
        const at = new Vector3()
        let last = was.clone()
        let most = 0
        for (let frame = 0; frame < 90; frame += 1) {
            change.clear()
            change.update(1 / 60)
            root.updateMatrixWorld(true)
            bones.Hips.getWorldPosition(at)
            most = Math.max(most, at.distanceTo(last))
            last = at.clone()
            if (frame === 8) expect(bones.RightFoot.getWorldPosition(new Vector3()).distanceTo(shoe)).toBeLessThan(0.02)
        }
        expect(most).toBeLessThan(0.04)
        expect(at.z).toBeCloseTo(was.z - 0.58, 3)
        expect(scene.position.x).toBeCloseTo(0)
        expect(change.state.left).toBe(0)
    })
})
