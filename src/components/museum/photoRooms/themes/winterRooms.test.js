import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { awayFrom, mergeSnow, outsideBox, snowField, snowGeometry, snowOver } from './snowDrifts'
import { STRIDE, rutted, stepsOf, trackHeight, trackedSnow, walked } from './winterTracks'
import { dressedTree, festiveGeometry, snowman } from './winterFestive'

describe('lying snow', () => {
    it('leaves bare ground out, and thins to nothing at its edge', () => {
        const field = snowField({ low: [0, 0], high: [4, 4], step: 0.5, depth: x => Math.max(0, x - 2) * 0.1 })
        const colour = field.getAttribute('color')
        const position = field.getAttribute('position')
        // What is too deep to see through is a sheet of its own, on the same points.
        const { deep } = field.userData
        expect(deep.getAttribute('position')).toBe(position)
        expect((field.index.count + deep.index.count) / 6).toBe(32)
        for (const at of [...field.index.array, ...deep.index.array]) expect(position.getX(at)).toBeGreaterThanOrEqual(2)
        for (const at of deep.index.array) expect(colour.getW(at)).toBe(1)
        expect(colour.getW(4)).toBe(0)
        expect(colour.getW(8)).toBeCloseTo(1, 2)
    })

    it('measures ways and turned boxes', () => {
        expect(awayFrom(0, 3, [[-5, 0], [5, 0]])).toBeCloseTo(3)
        expect(awayFrom(8, 4, [[-5, 0], [5, 0]])).toBeCloseTo(5)
        expect(outsideBox(0, 0.9, { position: [0, 0, 0], size: [2, 1, 1], rotationY: Math.PI / 2 })).toBe(0)
        expect(outsideBox(1, 0, { position: [0, 0, 0], size: [2, 1, 1], rotationY: Math.PI / 2 })).toBeCloseTo(0.5)
    })

    it('settles on what faces up, in one untorn sheet', () => {
        const box = new THREE.BoxGeometry(2, 1, 2)
        const cap = snowOver(box, { steep: [0.1, 0.3] })
        expect(cap.index.count).toBeGreaterThan(0)
        const position = cap.getAttribute('position')
        for (const at of cap.index.array) expect(position.getY(at)).toBeGreaterThan(-0.51)
        const merged = mergeSnow([cap, snowGeometry([{ position: [0, 0, 0], scale: [1, 0.1, 1] }]), ...snowman({ position: [0, 0, 0] })])
        expect(merged.getAttribute('color').itemSize).toBe(4)
        expect(Object.keys(merged.attributes).sort()).toEqual(['color', 'normal', 'position'])
    })
})

describe('tracks', () => {
    it('presses in where the foot is and nowhere near the rim', () => {
        for (const kind of ['boot', 'paw', 'bird', 'tread', 'runner', 'hoof']) expect(trackHeight(kind, 0.95, 0.95)).toBeGreaterThan(-0.12)
        expect(trackHeight('boot', 0, -0.52)).toBeLessThan(-0.5)
    })

    it('points a walk the way it goes, on snow only', () => {
        const prints = walked('boot', [[0, 0], [0, -5], [0, -10]])
        for (const { turn, mirror } of prints) expect(Math.abs(turn + mirror * 0.12)).toBeLessThan(0.2)
        const lying = trackedSnow(prints, (x, z) => z < -5 ? 0.1 : null)
        const count = lying.getAttribute('position').count / 4
        expect(count).toBeGreaterThan(4)
        expect(count).toBeLessThan(prints.length)
    })

    it('keeps the ruts of a bend unbroken', () => {
        const ruts = rutted('tread', [[0, 0], [3, -3], [0, -6]], { gauge: 1.5 })
        const [first, second] = ruts.slice(4, 6)
        expect(Math.hypot(first.x - second.x, first.z - second.z)).toBeLessThanOrEqual(0.5 * first.long * 1.05)
    })

    it('lands left and right in turn, and not after a jump', () => {
        const step = stepsOf()
        const landed = []
        const land = (x, z, turn, side) => landed.push(side)
        for (let z = 0; z > -4; z -= 0.1) step('me', 0, z, land)
        expect(landed.length).toBe(Math.floor(3.9 / Math.ceil(STRIDE * 10) * 10))
        landed.forEach((side, index) => { if (index) expect(side).toBe(-landed[index - 1]) })
        const before = landed.length
        step('me', 0, 30, land)
        expect(landed.length).toBe(before)
    })
})

it('dresses a tree within its own boughs, with a star over it', () => {
    const items = dressedTree({ at: [1, 0, 2], height: 5 })
    for (const { position: [x, y, z], kind } of items) {
        expect(Math.hypot(x - 1, z - 2)).toBeLessThan(2.2)
        expect(y).toBeLessThan(kind === 'star' ? 5.2 : 5)
    }
    expect(festiveGeometry(items).getAttribute('position').count).toBe(items.length)
})

it('leaves a pair of tyre marks behind a wheelchair', () => {
    const step = stepsOf()
    const marks = []
    for (let z = 0; z > -1.05; z -= 0.17) step('chair', 0, z, (x, _, turn, side, long) => marks.push([x, side, long]), true)
    expect(marks).toHaveLength(6)
    marks.forEach(([x, side, long]) => { expect(x).toBeCloseTo(side * 0.29); expect(long).toBeGreaterThanOrEqual(1) })
})
