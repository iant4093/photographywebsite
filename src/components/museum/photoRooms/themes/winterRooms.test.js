import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { awayFrom, mergeSnow, outsideBox, snowField, snowGeometry, snowOver } from './snowDrifts'
import { STRIDE, rutted, stepsOf, trackHeight, trackedSnow, walked } from './winterTracks'
import { forestWinter } from './forestDrifts'
import { dressedTree, festiveGeometry, snowman } from './winterFestive'

describe('lying snow', () => {
    const triangles = geometry => {
        const [position, index] = [geometry.getAttribute('position'), geometry.index.array]
        return Array.from({ length: index.length / 3 }, (_, face) => new THREE.Triangle(...[0, 1, 2].map(corner => new THREE.Vector3().fromBufferAttribute(position, index[face * 3 + corner]))))
    }

    it('leaves bare ground out, thins to nothing at its edge and faces up', () => {
        const field = snowField({ low: [0, 0], high: [4, 4], fine: 16, depth: x => Math.max(0, x - 2) * 0.1 })
        const faces = [field, field.userData.deep].flatMap(triangles)
        const area = faces.reduce((sum, face) => sum + face.getArea(), 0)
        expect(area).toBeGreaterThan(7.9)
        expect(area).toBeLessThan(8.6)
        for (const face of faces) expect(face.getNormal(new THREE.Vector3()).y).toBeGreaterThan(0)
        const [colour, position] = ['color', 'position'].map(name => field.getAttribute(name))
        for (let at = 0; at < colour.count; at += 1) if (position.getX(at) <= 2) expect(colour.getW(at)).toBe(0)
    })

    it('spends few triangles on level snow, and leaves no gaps', () => {
        const level = snowField({ low: [0, 0], high: [8, 8], fine: 32, depth: () => 0.2 }).userData.deep
        expect(triangles(level).length).toBe(2)
        const rough = snowField({ low: [0, 0], high: [8, 8], fine: 32, close: 0.01, depth: (x, z) => 0.3 + 0.1 * Math.sin(x * 2) * Math.cos(z) }).userData.deep
        const count = triangles(rough).length
        expect(count).toBeLessThan(2048)
        // Every edge inside the square belongs to exactly two triangles.
        const edges = new Map()
        for (let at = 0; at < rough.index.count; at += 3) for (let corner = 0; corner < 3; corner += 1) {
            const pair = [rough.index.array[at + corner], rough.index.array[at + (corner + 1) % 3]].sort((a, b) => a - b).join()
            edges.set(pair, (edges.get(pair) ?? 0) + 1)
        }
        const position = rough.getAttribute('position')
        for (const [pair, times] of edges) {
            const [a, b] = pair.split(',').map(Number)
            const rim = ['getX', 'getZ'].some(axis => [0, 8].some(side => position[axis](a) === side && position[axis](b) === side))
            expect(times).toBe(rim ? 1 : 2)
        }
    })

    it('lays a carpet as thick as it is told', () => {
        const carpet = snowField({ low: [0, 0], high: [4, 4], fine: 16, cover: x => x > 2 ? 0.5 : 0, depth: () => 0.02 })
        expect(carpet.getAttribute('uv').count).toBe(carpet.getAttribute('position').count)
        expect(Math.max(...Array.from({ length: carpet.getAttribute('color').count }, (_, at) => carpet.getAttribute('color').getW(at)))).toBeCloseTo(0.5, 1)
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

it('lays the shrine\'s snow to its photograph, whatever its shape', () => {
    const shakes = ({ position: [, y], width, height }) => new THREE.BoxGeometry(width + 2.5, 0.1, 1).translate(0, y + height / 2 + 1.5, 0)
    const top = screen => {
        const lying = forestWinter('test', 'low', () => ({ trunks: [], shakes }), { position: [0, 3.1, -31.2], ...screen }).framed()
        lying.computeBoundingBox()
        return lying.boundingBox
    }
    const [tall, wide] = [top({ width: 3, height: 4.9 }), top({ width: 7.4, height: 2.3 })]
    expect(tall.max.x).toBeLessThan(wide.max.x)
    expect(tall.max.y).toBeGreaterThan(wide.max.y)
    expect(wide.max.x).toBeCloseTo((7.4 + 2.5) / 2, 1)
})
