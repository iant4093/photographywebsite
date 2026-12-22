import { describe, expect, it } from 'vitest'
import {
    CAT_BONES, CAT_POSES, CAT_SPINE, catFrame, catPointAt, catSpineAt, createCatFeet, createCatPose, createCatSpine, layCatSpine, solveCatHindLeg, stepCatFeet, stepCatPose,
} from './museumCatRig'

const spine = createCatSpine(Array.from({ length: 31 }, (_, index) => -0.135 + index * 0.02))
const { upper, fore, thigh, shin, foot, pad } = CAT_BONES

describe('the cat\'s skeleton', () => {
    it('can reach the floor with every paw in every standing and sitting pose', () => {
        const point = { x: 0, y: 0, z: 0 }
        for (const [name, pose] of Object.entries(CAT_POSES)) {
            layCatSpine(spine, pose)
            for (let i = 0; i < spine.rings.length; i += 1) expect(spine.y[i], `${name} body in the floor`).toBeGreaterThan(0.04)
            if (pose.tuck > 0.5) continue
            if (name !== 'bat') {
                catPointAt(catSpineAt(spine, CAT_SPINE.shoulder, catFrame()), 0.045, pose.sh, point)
                expect(Math.hypot(point.y - pad, pose.fz - point.z), `${name} front`).toBeLessThan((upper + fore) * 1.1)
            }
            catPointAt(catSpineAt(spine, 0, catFrame()), 0.05, 0, point)
            const out = {}
            solveCatHindLeg(point.y - pad, pose.bz - point.z, pose.foot, out)
            const toes = thigh * Math.cos(out.a) + shin * Math.cos(out.b) + foot * Math.cos(out.c)
            expect(toes, `${name} hind`).toBeCloseTo(point.y - pad, 2)
            // Knees forward of the line from hip to hock.
            expect(out.a).toBeGreaterThan(out.b)
        }
    })

    it('blends between poses without a jolt', () => {
        const pose = createCatPose('walk')
        let previous = pose.value.hy
        let fastest = 0
        for (let step = 0; step < 120; step += 1) {
            stepCatPose(pose, 'sit', 1 / 60)
            fastest = Math.max(fastest, Math.abs(pose.value.hy - previous))
            if (step === 0) expect(Math.abs(pose.value.hy - previous)).toBeLessThan(0.002)
            previous = pose.value.hy
        }
        expect(fastest).toBeLessThan(0.01)
        expect(previous).toBeCloseTo(CAT_POSES.sit.hy, 2)
    })
})

describe('the cat\'s paws', () => {
    const walk = (speed, seconds, turn = 0) => {
        const feet = createCatFeet()
        const body = { x: 0, z: 0, heading: 0, vx: 0, vz: speed, spin: turn }
        const seen = []
        for (let t = 0; t < seconds; t += 1 / 60) {
            body.heading += turn / 60
            body.x += body.vx / 60
            body.z += body.vz / 60
            stepCatFeet(feet, CAT_POSES.walk, body, 1 / 60)
            seen.push(feet.paws.map(paw => ({ x: paw.x, y: paw.y, z: paw.z, down: paw.swing < 0, ahead: paw.z - body.z })))
        }
        return seen
    }

    it('never slide while they are down, and at least two are always down at a walk', () => {
        const seen = walk(0.5, 6)
        for (let step = 1; step < seen.length; step += 1) {
            expect(seen[step].filter(paw => paw.down).length).toBeGreaterThanOrEqual(2)
            seen[step].forEach((paw, index) => {
                const before = seen[step - 1][index]
                if (paw.down && before.down) expect(Math.hypot(paw.x - before.x, paw.z - before.z)).toBeLessThan(1e-9)
            })
        }
        // Every paw has stepped, and none is left behind or thrown far ahead.
        for (let index = 0; index < 4; index += 1) {
            expect(seen.at(-1)[index].z).toBeGreaterThan(2.4)
            expect(Math.max(...seen.slice(60).map(paws => Math.abs(paws[index].ahead)))).toBeLessThan(0.36)
        }
    })

    it('step round when it turns on the spot, then stand still', () => {
        const seen = walk(0, 2, 1.5)
        expect(new Set(seen.map(paws => paws[0].x.toFixed(3))).size).toBeGreaterThan(5)
        const still = walk(0, 1)
        expect(still.at(-1)).toEqual(still[2])
    })
})
