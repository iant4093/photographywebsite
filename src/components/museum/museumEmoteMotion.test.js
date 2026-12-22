import { Bone, Quaternion, Vector3 } from 'three'
import { expect, it } from 'vitest'
import danceMotion from './museumDanceMotion.json'
import { createMuseumEmoteBlend, museumCaptureRotation, museumEmoteCutShort, museumEmoteFrame, museumEmoteOnFloor } from './museumEmoteMotion'

it('carries continuous speed through interior keys and stays between the sampled poses', () => {
    const frames = [[0], [1], [3], [2]]
    const at = frame => museumEmoteFrame(frames, frame)(0)
    expect(at(1)).toBe(1)
    expect((at(1.0001) - at(1)) / .0001).toBeCloseTo((at(1) - at(.9999)) / .0001, 3)
    for (let i = 0; i < 100; i++) {
        const value = at(2 + i / 100)
        expect(value).toBeGreaterThanOrEqual(2)
        expect(value).toBeLessThanOrEqual(3)
    }
    expect(museumEmoteFrame(frames, -.125, true)(0)).toBeCloseTo(museumEmoteFrame(frames, 3.875, true)(0))
})

it.each(['griddy'])('carries the %s performance across the loop seam', id => {
    const { frames } = danceMotion[id]
    const end = frames.length
    const step = .001
    const before = museumEmoteFrame(frames, end - step, true)
    const start = museumEmoteFrame(frames, end, true)
    const after = museumEmoteFrame(frames, end + step, true)
    for (let channel = 0; channel < frames[0].length; channel++) {
        expect(start(channel)).toBe(frames[0][channel])
        expect(Math.abs(frames[0][channel] - frames.at(-1)[channel])).toBeLessThan(160)
        expect(Math.abs((after(channel) - 2 * start(channel) + before(channel)) / step)).toBeLessThan(.5)
    }
})

it('keeps a captured turn continuous through keys with opposite quaternion signs', () => {
    const axis = new Vector3(1, 0, 0)
    const keys = [.2, .9, 1.15, 1.9].map((angle, index) =>
        new Quaternion().setFromAxisAngle(axis, angle).toArray().map(value => index % 2 ? -value : value))
    const at = t => museumCaptureRotation(keys, t, new Quaternion(), new Quaternion())
    const key = at(1)
    expect(key.angleTo(new Quaternion().fromArray(keys[1]))).toBeCloseTo(0)
    expect(key.angleTo(at(1 - .001)) / .001).toBeCloseTo(key.angleTo(at(1 + .001)) / .001, 2)
    expect(at(1.5).length()).toBeCloseTo(1)
})

it('blends the outgoing arms in open space and clears them when clearance is lost', () => {
    const arm = new Bone()
    const controller = createMuseumEmoteBlend({ RightArm: arm })
    const action = { emote: { id: 'wave', radius: 1.1 }, seconds: 1 }
    arm.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 1)
    const raised = arm.quaternion.clone()
    controller.update(action, .14, true)

    arm.quaternion.identity()
    controller.update(null, .14, true)
    expect(controller.releasing).toBe(action.emote)
    expect(arm.quaternion.angleTo(raised)).toBeCloseTo(0)

    controller.clear()
    controller.update(null, .08, true)
    expect(arm.quaternion.angleTo(raised)).toBeCloseTo(.5)
    controller.clear()
    controller.update(null, .08, false)
    expect(controller.releasing).toBeNull()
    expect(arm.quaternion.w).toBe(1)
})

it('lets a moving hand follow through briefly when a gesture is interrupted', () => {
    const arm = new Bone()
    const axis = new Vector3(0, 0, 1)
    const controller = createMuseumEmoteBlend({ RightArm: arm })
    const emote = { id: 'wave', radius: 1.1 }
    arm.quaternion.setFromAxisAngle(axis, .76)
    controller.update({ emote, seconds: 1 }, .016, true)
    arm.quaternion.setFromAxisAngle(axis, .83)
    controller.update({ emote, seconds: 1.016 }, .016, true)

    const handAtRelease = arm.quaternion.clone()
    arm.quaternion.identity()
    controller.update(null, .025, true)
    controller.clear()
    controller.update(null, .03, true)
    expect(arm.quaternion.angleTo(new Quaternion())).toBeGreaterThan(handAtRelease.angleTo(new Quaternion()))
    controller.clear()
    controller.update(null, .26, false)
    expect(arm.quaternion.w).toBe(1)
})

it('knows an emote broken off half way from one that ran its course', () => {
    const worm = { id: 'worm', duration: 5.49 }
    const dance = { id: 'renegade' }
    expect(museumEmoteOnFloor(worm)).toBe(true)
    expect(museumEmoteOnFloor(dance)).toBe(false)
    expect(museumEmoteCutShort({ emote: worm, seconds: 2 }, null)).toBe(true)
    expect(museumEmoteCutShort({ emote: worm, seconds: 5.47 }, null)).toBe(false)
    expect(museumEmoteCutShort({ emote: worm, seconds: 2 }, { emote: worm, seconds: 2.02 })).toBe(false)
    expect(museumEmoteCutShort({ emote: dance, seconds: 40 }, null)).toBe(true)
    expect(museumEmoteCutShort({ emote: dance, seconds: 4 }, { emote: worm, seconds: 0 })).toBe(true)
})
