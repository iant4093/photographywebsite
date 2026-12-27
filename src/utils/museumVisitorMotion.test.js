import { describe, expect, it } from 'vitest'
import { buildMuseumAlbumWing } from './museumAlbumWing'
import { buildMuseumLayout, MUSEUM_DIMENSIONS } from './museumLayout'
import { museumBenchSeats } from './museumBenches'
import { MUSEUM_WHEELCHAIR } from './museumWheelchairs'
import {
    addMuseumVisitorSample,
    advanceMuseumVisitorDisplay,
    createMuseumVisitorTimeline,
    MUSEUM_VISITOR_INTERPOLATION,
    isMuseumVisitorPositionWalkable,
    isMuseumWheelchairPositionWalkable,
    moveMuseumVisitor,
    museumArtInView,
    museumVisitorLayout,
    museumVisitorSpace,
    museumVisitorPoseAt,
    museumVisitorSeparation,
    rollMuseumWheelchair,
    updateMuseumVisitorVisibility,
} from './museumVisitorMotion'

const category = (id, albumId = `${id}-album`) => ({ id, name: id, albums: [{ albumId }] })
const hall = buildMuseumLayout([category('first'), category('second')])
const wing = buildMuseumAlbumWing({ albumId: 'first-album' }, [{}, {}])
const hallSpace = museumVisitorSpace(hall)
const initial = { x: 0, z: 11.25, yaw: 0, speed: 0, height: 0, space: hallSpace }

describe('museum visitor movement and rendering', () => {
    it('resolves high-speed movement against the reception desk and main walls', () => {
        const blocked = moveMuseumVisitor(hall, initial, { x: 0, z: -35 })
        expect(blocked.z).toBeGreaterThan(hall.desk.position[2] + hall.desk.size[2] / 2)
        const side = moveMuseumVisitor(hall, blocked, { x: 35, z: 0 })
        expect(side.x).toBeLessThan(MUSEUM_DIMENSIONS.hallHalfWidth)
        expect(isMuseumVisitorPositionWalkable(hall, side.x, side.z)).toBe(true)
    })

    it('respects the category gate and album arch using the same solver in both spaces', () => {
        const room = hall.rooms[0]
        const approach = { x: room.innerX - room.side, z: room.centerZ }
        const delta = { x: room.side * 2.8, z: 0 }
        const closed = moveMuseumVisitor(hall, approach, delta, undefined, new Set())
        const open = moveMuseumVisitor(hall, approach, delta, undefined, new Set([room.id]))
        expect((closed.x - room.innerX) * room.side).toBeLessThan(0)
        expect((open.x - room.innerX) * room.side).toBeGreaterThan(1.5)

        const bayEdge = wing.bays[0].back
        const besideArch = moveMuseumVisitor(wing, { x: 2, z: bayEdge + 2 }, { x: 0, z: -8 })
        expect(besideArch.z).toBeGreaterThan(bayEdge)
        const throughArch = moveMuseumVisitor(wing, { x: 0, z: bayEdge + 2 }, { x: 0, z: -8 })
        expect(throughArch.z).toBeLessThan(bayEdge)
        const back = moveMuseumVisitor(wing, throughArch, { x: 0, z: -100 })
        expect(isMuseumVisitorPositionWalkable(wing, back.x, back.z)).toBe(true)
    })

    it('slides round a turned planter at walking speed without shuddering back and forth', () => {
        const layout = buildMuseumLayout([6, 6, 26, 70].map((count, index) => ({ id: `room-${index}`, name: `Room ${index}`,
            albums: Array.from({ length: count }, (_, album) => ({ albumId: `${index}-${album}` })) })))
        const plant = layout.obstacles.find(obstacle => obstacle.id === 'hall-plant-0')
        expect(Math.abs(plant.rotationY)).toBeGreaterThan(0.1)
        const [forwardX, forwardZ] = [Math.sin(-0.4), Math.cos(-0.4)]
        const reach = plant.size[0] / 2 + 1.6
        let position = { x: plant.position[0] - forwardX * reach, z: plant.position[2] - forwardZ * reach }
        const path = [position]
        const step = { x: forwardX * 4 / 60, z: forwardZ * 4 / 60 }
        for (let frame = 0; frame < 120; frame += 1) {
            const next = moveMuseumVisitor(layout, position, step)
            expect(Math.hypot(next.x - position.x, next.z - position.z)).toBeLessThanOrEqual(4 / 60 + 1e-9)
            path.push(position = next)
        }
        // Past the planter, not held against it.
        expect(Math.hypot(position.x - path[0].x, position.z - path[0].z)).toBeGreaterThan(reach + 1)
        let reversals = 0
        for (let index = 2; index < path.length; index += 1) {
            const a = [path[index - 1].x - path[index - 2].x, path[index - 1].z - path[index - 2].z]
            const b = [path[index].x - path[index - 1].x, path[index].z - path[index - 1].z]
            if (Math.hypot(...a) > 1e-4 && Math.hypot(...b) > 1e-4 && a[0] * b[0] + a[1] * b[1] < 0) reversals += 1
        }
        expect(reversals).toBe(0)
    })

    it('funnels a wheelchair through an arch it meets off-centre, but never along a flat wall or a closed curtain', () => {
        const long = buildMuseumAlbumWing({ albumId: 'long' }, Array.from({ length: 14 }, (_, index) => ({ id: `p${index}`, width: 1500, height: 1000 })))
        const arch = long.bays[1].back
        for (const offset of [0.8, 1.3, 1.9]) {
            let chair = { x: offset, z: arch + 3 }
            for (let frame = 0; frame < 120; frame += 1) chair = rollMuseumWheelchair(long, chair, { x: 0, z: -10 / 60 })
            expect(chair.z, `offset ${offset}`).toBeLessThan(arch - 3)
            expect(isMuseumWheelchairPositionWalkable(long, chair.x, chair.z)).toBe(true)
        }
        // Pushing into the side wall stays put.
        let walker = { x: long.bays[1].width / 2 - 0.6, z: arch + 4 }
        for (let frame = 0; frame < 60; frame += 1) walker = moveMuseumVisitor(long, walker, { x: 3.25 / 60, z: 0 })
        expect(walker.z).toBeCloseTo(arch + 4)
        // A closed category curtain does not push a visitor sideways.
        const room = hall.rooms[0]
        let held = { x: room.innerX - room.side * 0.6, z: room.centerZ + 0.4 }
        for (let frame = 0; frame < 60; frame += 1) held = moveMuseumVisitor(hall, held, { x: room.side * 3.25 / 60, z: 0 }, undefined, new Set())
        expect(held.z).toBeCloseTo(room.centerZ + 0.4)
        expect((held.x - room.innerX) * room.side).toBeLessThan(0.2)
    })

    it('stops sustained movement at a visitor in either space and lets players go around', () => {
        const visitor = { x: 0, z: 10 }
        const stopped = moveMuseumVisitor(hall, initial, { x: 0, z: -8 }, undefined, null, [visitor])
        expect(stopped.z).toBeGreaterThanOrEqual(10.7)
        expect(stopped.z).toBeLessThan(10.83)
        const around = moveMuseumVisitor(hall, stopped, { x: 1.5, z: -1.6 }, undefined, null, [visitor])
        expect(around.x).toBeGreaterThan(1.15)
        expect(around.z).toBeLessThan(10)

        const albumVisitor = { x: 0, z: -3 }
        const albumStop = moveMuseumVisitor(wing, { x: -1.2, z: -3 }, { x: 6, z: 0 }, undefined, null, [albumVisitor])
        expect(albumStop.x).toBeLessThanOrEqual(-0.7)
        expect(albumStop.x).toBeGreaterThan(-0.83)
    })

    it('lets visitors step out of a shared spawn without moving deeper into each other', () => {
        const overlap = { x: 0.22, z: initial.z }
        const toward = moveMuseumVisitor(hall, initial, { x: 1.3, z: 0 }, undefined, null, [overlap])
        expect(toward.x).toBe(0)
        const away = moveMuseumVisitor(hall, initial, { x: -1.3, z: 0 }, undefined, null, [overlap])
        expect(away.x).toBeCloseTo(-1.3)
        const sharedSpawn = moveMuseumVisitor(hall, initial, { x: 0.95, z: 0 }, undefined, null, [initial])
        expect(sharedSpawn.x).toBeCloseTo(0.95)
    })

    it('glides to valid poses at a capped speed, takes the short turn across ±π, and holds in front of thin geometry', () => {
        const display = { ...initial, yaw: Math.PI - 0.04 }
        advanceMuseumVisitorDisplay(display, { ...initial, x: 0.4, yaw: -Math.PI + 0.04, height: 0.3 }, hall, hallSpace, 0.02)
        expect(display.x).toBeGreaterThan(0)
        expect(display.x).toBeLessThan(0.4)
        expect(display.height).toBeGreaterThan(0)
        expect(Math.abs(display.yaw - Math.PI)).toBeLessThan(0.04)

        const world = { ...hall, obstacles: [{ position: [0, 0, 10], size: [2, 1, 0.05] }] }
        const target = { ...initial, x: 0, z: 9.3 }
        for (let frame = 0; frame < 30; frame += 1) {
            advanceMuseumVisitorDisplay(display, target, world, hallSpace, 0.05)
            expect(display.z).toBeGreaterThan(10.35)
            expect(isMuseumVisitorPositionWalkable(world, display.x, display.z)).toBe(true)
        }
    })

    it('holds a shown visitor through an out-of-bounds pose, hides a newcomer and starts a portal destination at its own coordinates', () => {
        // Someone already shown is never blinked out by a pose that cuts a
        // corner or lands inside a prop: they hold, or slide along it.
        const shown = { ...initial, space: hallSpace, visible: true }
        advanceMuseumVisitorDisplay(shown, { ...initial, x: 1000 }, hall, hallSpace, 0.02)
        expect(shown).toMatchObject({ space: hallSpace, visible: true, x: initial.x, z: initial.z })

        const display = { space: null, visible: false }
        advanceMuseumVisitorDisplay(display, { ...initial, x: 1000 }, hall, hallSpace, 0.02)
        expect(display.space).toBeNull()
        expect(display.visible).toBe(false)

        const wingSpace = museumVisitorSpace(wing)
        const arrival = { ...initial, space: wingSpace, x: wing.spawn[0], z: wing.spawn[2] }
        advanceMuseumVisitorDisplay(display, arrival, hall, hallSpace, 0.02)
        expect(display.visible).toBe(false)
        advanceMuseumVisitorDisplay(display, arrival, wing, wingSpace, 0.02)
        expect(display).toMatchObject(arrival)
        expect(museumVisitorSpace(buildMuseumLayout([category('second'), category('first')]))).not.toBe(hallSpace)
        expect(museumVisitorSpace(buildMuseumLayout([category('first', 'replacement'), category('second')]))).not.toBe(hallSpace)
    })

    it('keeps a smoothing avatar out of the first-person visitor and walks it round to the visitor’s side', () => {
        const display = { ...initial, z: 10.1 }
        // The visitor really stands just behind the viewer, inside their reach.
        const target = { ...initial, z: 11.6 }
        const viewer = { x: initial.x, z: initial.z, radius: 0.35 }
        for (let frame = 0; frame < 30; frame += 1) {
            advanceMuseumVisitorDisplay(display, target, hall, hallSpace, 0.05, viewer)
            expect(Math.hypot(display.x - viewer.x, display.z - viewer.z)).toBeGreaterThanOrEqual(0.7 - 1e-9)
        }
        // Round to the visitor's bearing, then held at arm's length until there is room.
        expect(display.z).toBeGreaterThan(viewer.z + 0.65)
        expect(Math.abs(display.x)).toBeLessThan(0.05)
        for (let frame = 0; frame < 30; frame += 1) {
            advanceMuseumVisitorDisplay(display, target, hall, hallSpace, 0.05, { ...viewer, x: 1 })
        }
        expect(display.z).toBeCloseTo(target.z)
    })

    it('starts someone who arrives on top of the viewer at arm’s length on their side', () => {
        const viewer = { x: 0, z: 9, radius: 0.35 }
        const display = { space: null }
        advanceMuseumVisitorDisplay(display, { ...initial, x: 0.2, z: 9 }, hall, hallSpace, 0.02, viewer)
        expect(display.x).toBeCloseTo(0.7)
        expect(display.z).toBeCloseTo(9)
        // A shared spawn: behind the visitor's facing.
        const shared = { space: null }
        advanceMuseumVisitorDisplay(shared, { ...initial, x: 0, z: 9 }, hall, hallSpace, 0.02, viewer)
        expect(shared.z).toBeCloseTo(9.7)
        // A chair that cannot fit on its side (the desk) starts on the other.
        const rider = { space: null }
        advanceMuseumVisitorDisplay(rider, { ...initial, x: 0, z: 8.5, wheelchair: { id: 'wheelchair-1', wheelAngle: 0 } },
            hall, hallSpace, 0.02, viewer)
        expect(rider.z).toBeCloseTo(9 + MUSEUM_WHEELCHAIR.radius + 0.35)
    })

    it('slides a late image around the viewer instead of leaving a ghost in front of them', () => {
        // Two riders met head-on and crossed: the image is still in front, the rider 2.5 m behind.
        const viewer = { x: 0, z: -6, radius: MUSEUM_WHEELCHAIR.radius }
        const seat = { id: 'wheelchair-1', wheelAngle: 0, turnAngle: 0 }
        const display = { ...initial, x: 0, z: -7.8, wheelchair: { ...seat } }
        const target = { ...initial, x: 0, z: -3.5, wheelchair: seat }
        let fastest = 0
        // A stopped image closes the last stretch gently, so allow 1.5 s.
        for (let frame = 0; frame < 90; frame += 1) {
            const before = { x: display.x, z: display.z }
            advanceMuseumVisitorDisplay(display, target, hall, hallSpace, 1 / 60, viewer)
            fastest = Math.max(fastest, Math.hypot(display.x - before.x, display.z - before.z) * 60)
            expect(Math.hypot(display.x - viewer.x, display.z - viewer.z)).toBeGreaterThanOrEqual(1.8 - 1e-9)
            expect(isMuseumWheelchairPositionWalkable(hall, display.x, display.z)).toBe(true)
        }
        expect(display.z).toBeCloseTo(target.z)
        expect(fastest).toBeLessThanOrEqual(MUSEUM_WHEELCHAIR.boostSpeed * 1.35 + 1e-6)
    })

    it('eases two overlapping players apart from each other’s late reports to one resting spot', () => {
        expect(museumVisitorSeparation({ x: 0, z: 0 }, 0.35, [{ x: 0.5, z: 0, latest: null }], 0.1)).toEqual({ x: 0, z: 0 })
        expect(museumVisitorSeparation({ x: 0, z: 0 }, 0.35, [{ x: 0.5, z: 0, latest: { x: 0.8, z: 0, radius: 0.35 } }], 0.1))
            .toEqual({ x: 0, z: 0 })
        // Away from the reported body at the overlap per second, at most 1 m/s.
        const push = museumVisitorSeparation({ x: 0, z: 0 }, 0.35, [{ x: 0.7, z: 0, latest: { x: 0.3, z: 0, radius: 0.35 } }], 0.1)
        expect(push.x).toBeCloseTo(-0.04)
        expect(push.z).toBeCloseTo(0)
        const rider = museumVisitorSeparation({ x: 0, z: 0 }, 0.9, [{ x: 0, z: 1.8, latest: { x: 0, z: 0.2, radius: 0.9 } }], 0.1)
        expect(rider.z).toBeCloseTo(-0.1)
        // Exactly on top of each other (a shared spawn): the two pages go opposite ways.
        const spawn = { x: 0, z: 0, latest: { x: 0, z: 0, radius: 0.35 } }
        expect(museumVisitorSeparation({ x: 0, z: 0 }, 0.35, [{ ...spawn, order: 1 }], 0.1).x).toBeCloseTo(0.07)
        expect(museumVisitorSeparation({ x: 0, z: 0 }, 0.35, [{ ...spawn, order: -1 }], 0.1).x).toBeCloseTo(-0.07)

        // Both pages run the rule against each other's position 300 ms late.
        for (const lag of [0.3, 0.5]) {
            const a = [{ x: 0, z: 0 }]
            const b = [{ x: 0.15, z: 0 }]
            const late = (track, frames) => track[Math.max(0, track.length - 1 - frames)]
            for (let frame = 0; frame < 180; frame += 1) {
                const seenB = late(b, Math.round(lag * 60))
                const seenA = late(a, Math.round(lag * 60))
                const pushA = museumVisitorSeparation(a.at(-1), 0.35, [{ ...seenB, latest: { ...seenB, radius: 0.35 } }], 1 / 60)
                const pushB = museumVisitorSeparation(b.at(-1), 0.35, [{ ...seenA, latest: { ...seenA, radius: 0.35 } }], 1 / 60)
                a.push({ x: a.at(-1).x + pushA.x, z: 0 })
                b.push({ x: b.at(-1).x + pushB.x, z: 0 })
            }
            const gap = b.at(-1).x - a.at(-1).x
            expect(gap).toBeGreaterThanOrEqual(0.69)
            expect(gap).toBeLessThan(0.8)
            // Symmetric: neither player is shoved further than the other.
            expect(Math.abs(a.at(-1).x + b.at(-1).x - 0.15)).toBeLessThan(0.01)
        }
    })

    it('snaps into and out of the seat but interpolates a fast ride and its unwrapped wheel rotation', () => {
        const display = { ...initial }
        const mount = { ...initial, wheelchair: { id: 'wheelchair-1', wheelAngle: 0 } }
        advanceMuseumVisitorDisplay(display, mount, hall, hallSpace, 0.016)
        expect(display.wheelchair).toEqual(mount.wheelchair)
        const rolling = { ...mount, z: 8.7, yaw: -0.24, speed: 7,
            wheelchair: { ...mount.wheelchair, wheelAngle: -8, turnAngle: -0.24 } }
        const timeline = createMuseumVisitorTimeline()
        addMuseumVisitorSample(timeline, 100, mount, 100)
        addMuseumVisitorSample(timeline, 250, rolling, 250)
        timeline.target = timeline.delay = 100
        timeline.renderedAt = 275
        const halfway = museumVisitorPoseAt({ pose: rolling, timeline }, 275)
        expect(halfway).toMatchObject({ z: (mount.z + rolling.z) / 2, wheelchair: { wheelAngle: -4, turnAngle: -0.12 } })
        expect(halfway.yaw).toBeCloseTo(-0.12)
        advanceMuseumVisitorDisplay(display, rolling, hall, hallSpace, 0.05)
        expect(display.z).toBeGreaterThan(rolling.z)
        expect(display.z).toBeLessThan(mount.z)
        expect(display.yaw).toBeLessThan(0)
        expect(display.wheelchair.wheelAngle).toBeLessThan(0)
        expect(rolling.wheelchair.wheelAngle).toBe(-8)

        advanceMuseumVisitorDisplay(display, { ...initial, x: 1.5, z: rolling.z }, hall, hallSpace, 0.016)
        expect(display).toMatchObject({ x: 1.5, z: rolling.z, wheelchair: null })
    })

    it('slides along the reception desk and can reverse away after contact', () => {
        const start = { x: 0, z: 8.2 }
        const contact = rollMuseumWheelchair(hall, start, { x: 0.3, z: -0.6 })
        expect(contact.x).toBeCloseTo(0.3)
        expect(contact.z).toBeGreaterThanOrEqual(7.95)
        const along = rollMuseumWheelchair(hall, contact, { x: 0.7, z: -0.6 })
        expect(along.x).toBeCloseTo(1)
        expect(along.z).toBeGreaterThanOrEqual(7.95)
        const reverse = rollMuseumWheelchair(hall, along, { x: 0, z: 0.5 })
        expect(reverse.z).toBeCloseTo(along.z + 0.5)
        const straight = rollMuseumWheelchair(hall, start, { x: 0, z: -16 })
        expect(straight.z).toBeGreaterThanOrEqual(7.95)
    })

    it('allows a wheelchair to round a furniture corner outside its circular footprint', () => {
        const world = { ...hall, obstacles: [{ position: [0, 0, 9], size: [2, 1, 1] }] }
        const z = 10.16
        expect(isMuseumVisitorPositionWalkable(world, 1.66, z, 0.9)).toBe(false)
        expect(isMuseumWheelchairPositionWalkable(world, 1.66, z)).toBe(true)
        const corner = rollMuseumWheelchair(world, { x: 2.05, z }, { x: -0.39, z: 0 })
        expect(corner.x).toBeCloseTo(1.66)
        expect(isMuseumWheelchairPositionWalkable(world, 1.5, z)).toBe(false)
    })

    it('hides nearby avatars before the camera enters them and uses a wider reappearance threshold', () => {
        const display = { ...initial }
        updateMuseumVisitorVisibility(display, { x: 0.4, z: initial.z })
        expect(display.visible).toBe(false)
        updateMuseumVisitorVisibility(display, { x: 0.49, z: initial.z })
        expect(display.visible).toBe(false)
        updateMuseumVisitorVisibility(display, { x: 0.7, z: initial.z })
        expect(display.visible).toBe(true)
    })

    it('fingerprints the built layout so different walls never share a room', () => {
        const layout = museumVisitorLayout(hall)
        expect(layout).toMatch(/^[0-9a-z]{2,24}$/)
        expect(museumVisitorLayout(buildMuseumLayout([category('first'), category('second')]))).toBe(layout)
        expect(museumVisitorLayout(buildMuseumLayout([category('second'), category('first')]))).not.toBe(layout)
        const moved = { ...hall, obstacles: hall.obstacles.map((obstacle, index) => index ? obstacle
            : { ...obstacle, position: [obstacle.position[0] + 0.01, 0, obstacle.position[2]] }) }
        expect(museumVisitorLayout(moved)).not.toBe(layout)
        // Unrelated metadata (cover URLs, titles) does not change the fingerprint.
        expect(museumVisitorLayout({ ...hall, title: 'x', rooms: hall.rooms.map(room => ({ ...room, name: 'renamed' })) })).toBe(layout)
        expect(museumVisitorLayout(wing)).not.toBe(museumVisitorLayout(buildMuseumAlbumWing({ albumId: 'first-album' }, [{}, {}, {}])))
        expect(museumVisitorLayout({ ...wing, count: NaN })).toMatch(/^[0-9a-z]+$/)
    })
})

function seeded(seed) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 2 ** 32
    }
}

// A walker on a smooth curve, sampled at 10 Hz and delivered over a path
// with one-way latency ± uniform jitter and random loss (so also reordered).
function simulateRemoteWalk({ latency, jitter, loss, seconds = 20, sendEvery = 100, clockGap = 123456.7, seed = 4, history = 0 }) {
    const random = seeded(seed)
    const truth = t => ({ x: 3 * Math.sin(t / 1600), z: 10 + 2 * Math.sin(t / 900),
        yaw: Math.sin(t / 2000), height: 0, speed: 3, space: 'museum', layout: 'a' })
    const deliveries = []
    for (let t = 0; t <= seconds * 1000; t += sendEvery) {
        if (random() < loss) continue
        const earlier = Array.from({ length: history }, (_, index) => t - (history - index) * sendEvery).filter(at => at >= 0)
        deliveries.push({ t, at: t + latency + (random() * 2 - 1) * jitter, pose: truth(t), earlier: earlier.map(at => [at, truth(at)]) })
    }
    deliveries.sort((a, b) => a.at - b.at)
    const visitor = { pose: null, timeline: createMuseumVisitorTimeline() }
    let next = 0
    let previous = null
    let worstJump = 0
    let worstError = 0
    let totalError = 0
    let frames = 0
    let reordered = 0
    let newest = -Infinity
    for (let now = 1000; now <= seconds * 1000; now += 1000 / 60) {
        while (next < deliveries.length && deliveries[next].at <= now) {
            const { t, pose, earlier } = deliveries[next]
            for (const [at, recovered] of earlier) {
                addMuseumVisitorSample(visitor.timeline, at, recovered, deliveries[next].at + clockGap)
            }
            if (t < newest) reordered += 1
            newest = Math.max(newest, t)
            // The receiver's monotonic clock is unrelated to the room clock.
            addMuseumVisitorSample(visitor.timeline, t, pose, deliveries[next].at + clockGap)
            visitor.pose = visitor.timeline.samples.at(-1).pose
            next += 1
        }
        if (!visitor.pose) continue
        const shown = museumVisitorPoseAt(visitor, now + clockGap)
        if (previous) worstJump = Math.max(worstJump, Math.hypot(shown.x - previous.x, shown.z - previous.z))
        previous = shown
        if (now > 3000) {
            const expected = truth(now + clockGap - visitor.timeline.delay)
            const error = Math.hypot(shown.x - expected.x, shown.z - expected.z)
            worstError = Math.max(worstError, error)
            totalError += error
            frames += 1
        }
    }
    return { worstJump, worstError, meanError: totalError / frames, delay: visitor.timeline.delay - clockGap, reordered }
}

describe('remote visitor snapshot interpolation', () => {
    it('stays smooth under 150 ± 60 ms latency, 5% loss and reordering', () => {
        const result = simulateRemoteWalk({ latency: 150, jitter: 60, loss: 0.05 })
        const redundant = simulateRemoteWalk({ latency: 150, jitter: 60, loss: 0.1, history: 2 })
        if (globalThis.process?.env.MUSEUM_NET_REPORT) {
            globalThis.process.stderr.write(`interpolation 150±60 5%: ${JSON.stringify(result)}\n`)
            globalThis.process.stderr.write(`interpolation 150±60 10% with history: ${JSON.stringify(redundant)}\n`)
        }
        // Two earlier samples per packet absorb even 10% loss.
        expect(redundant.worstJump).toBeLessThan(0.065)
        expect(redundant.worstError).toBeLessThan(0.05)
        // The walker covers about 0.06 m per 60 Hz frame at most.
        expect(result.reordered).toBeGreaterThan(0)
        expect(result.worstJump).toBeLessThan(0.12)
        expect(result.meanError).toBeLessThan(0.02)
        expect(result.worstError).toBeLessThan(0.25)
        // Render delay above the newest data stays within one update interval,
        // the measured jitter and a little for what is still being won back.
        expect(result.delay).toBeGreaterThan(150 + 100)
        expect(result.delay).toBeLessThan(150 + 60 + 100 + 60)
    })

    it('shrinks the playout delay on a clean link and grows it with jitter', () => {
        const clean = simulateRemoteWalk({ latency: 20, jitter: 0, loss: 0 })
        const noisy = simulateRemoteWalk({ latency: 20, jitter: 120, loss: 0, seed: 8 })
        expect(clean.delay).toBeLessThan(140)
        expect(clean.worstJump).toBeLessThan(0.07)
        expect(noisy.delay).toBeGreaterThan(clean.delay + 80)
        expect(noisy.worstJump).toBeLessThan(0.12)
    })

    it('ignores duplicate and stale samples and orders late ones', () => {
        const timeline = createMuseumVisitorTimeline()
        const pose = x => ({ space: 'museum', layout: 'a', x, z: 0, yaw: 0, height: 0, speed: 1 })
        expect(addMuseumVisitorSample(timeline, 1000, pose(1), 0)).toBe(true)
        expect(addMuseumVisitorSample(timeline, 1000, pose(9), 0)).toBe(false)
        expect(addMuseumVisitorSample(timeline, 1200, pose(1.2), 0)).toBe(true)
        expect(addMuseumVisitorSample(timeline, 1100, pose(1.1), 0)).toBe(true)
        expect(timeline.samples.map(sample => sample.t)).toEqual([1000, 1100, 1200])
        expect(addMuseumVisitorSample(timeline, 1200 - MUSEUM_VISITOR_INTERPOLATION.historyMs - 1, pose(0), 0)).toBe(false)
        expect(addMuseumVisitorSample(timeline, NaN, pose(0), 0)).toBe(false)
        for (let index = 0; index < 60; index += 1) addMuseumVisitorSample(timeline, 1300 + index * 10, pose(2), 0)
        expect(timeline.samples.length).toBeLessThanOrEqual(MUSEUM_VISITOR_INTERPOLATION.maxSamples)
        expect(timeline.lateness.length).toBeLessThanOrEqual(MUSEUM_VISITOR_INTERPOLATION.latenessWindow)
        expect(museumVisitorPoseAt({ pose: pose(5) }, 0)).toEqual(pose(5))
    })

    it('shows the newest sample until one has been timed', () => {
        const timeline = createMuseumVisitorTimeline()
        const pose = x => ({ space: 'museum', layout: 'a', x, z: 0, yaw: 0, height: 0, speed: 0 })
        // A snapshot stamped long ago is kept but not timed.
        addMuseumVisitorSample(timeline, 1000, pose(1), 9000, { measure: false })
        expect(timeline.target).toBeNull()
        expect(museumVisitorPoseAt({ timeline }, 9016).x).toBe(1)
        expect(timeline.delay).toBeNull()
        addMuseumVisitorSample(timeline, 9050, pose(2), 9100)
        museumVisitorPoseAt({ timeline }, 9116)
        expect(timeline.delay).toBe(timeline.target)
        // Until ten samples are timed: behind the latest of them, plus an allowance for jitter.
        const { latenessSettled, unsettledMarginMs } = MUSEUM_VISITOR_INTERPOLATION
        expect(timeline.target).toBe(50 + timeline.interval + 10 + unsettledMarginMs)
        for (let index = 1; index < latenessSettled; index += 1) {
            addMuseumVisitorSample(timeline, 9050 + index * 100, pose(2), 9100 + index * 100 + (index === 3 ? 90 : 0))
            const latest = index >= 3 ? 140 : 50
            if (index < latenessSettled - 1) expect(timeline.target).toBeCloseTo(latest + timeline.interval + 10 + unsettledMarginMs)
        }
        // Then the 95th percentile, without the allowance.
        expect(timeline.target).toBeCloseTo(140 + timeline.interval + 10)
    })

    it('snaps across teleports and seat changes, waits briefly for late packets, then holds', () => {
        const timeline = createMuseumVisitorTimeline()
        const pose = (x, extra = {}) => ({ space: 'museum', layout: 'a', x, z: 0, yaw: 0, height: 0, speed: 3, ...extra })
        addMuseumVisitorSample(timeline, 0, pose(0), 0)
        addMuseumVisitorSample(timeline, 100, pose(30), 100)
        addMuseumVisitorSample(timeline, 200, pose(30.3, { wheelchair: { id: 'wheelchair-1', wheelAngle: 0 } }), 200)
        addMuseumVisitorSample(timeline, 300, pose(30.6, { wheelchair: { id: 'wheelchair-1', wheelAngle: -1 } }), 300)
        const visitor = { timeline }
        const at = renderTime => {
            timeline.delay = timeline.target = 0
            timeline.renderedAt = renderTime
            return museumVisitorPoseAt(visitor, renderTime)
        }
        expect(at(-50).x).toBe(0)
        expect(at(50).x).toBe(0)
        expect(at(150).x).toBe(30)
        expect(at(150).wheelchair).toBeUndefined()
        expect(at(250).x).toBeCloseTo(30.45)
        expect(at(250).wheelchair.wheelAngle).toBeCloseTo(-0.5)
        // Long past the newest sample: hold it.
        expect(at(2000).x).toBeCloseTo(30.6)
        addMuseumVisitorSample(timeline, 400, pose(30.6, { speed: 0, wheelchair: { id: 'wheelchair-1', wheelAngle: -1 } }), 400)
        expect(at(600).x).toBe(30.6)
        // The playout delay changes by at most 8% of elapsed time.
        addMuseumVisitorSample(timeline, 1050, pose(30.6, { speed: 0, wheelchair: { id: 'wheelchair-1', wheelAngle: -1 } }), 1050)
        timeline.delay = 100
        timeline.target = 300
        timeline.renderedAt = 1000
        museumVisitorPoseAt(visitor, 1100)
        expect(timeline.delay).toBeCloseTo(108)
    })

    it('glides a late correction in at a little over the visitor’s own speed', () => {
        // Three lost packets through a turn: the buffered path cut across it,
        // so the newly interpolated pose lands 0.3 m from the drawn one.
        const display = { ...initial, x: 0, z: 9 }
        advanceMuseumVisitorDisplay(display, { ...initial, x: 0, z: 9 }, hall, hallSpace, 1 / 60)
        const steps = []
        for (let frame = 0; frame < 30; frame += 1) {
            const before = display.z
            advanceMuseumVisitorDisplay(display, { ...initial, x: 0, z: 8.7, speed: 3.25 }, hall, hallSpace, 1 / 60)
            steps.push((before - display.z) * 60)
        }
        const { correctionSpeed, maxCorrection } = MUSEUM_VISITOR_INTERPOLATION
        expect(steps[0]).toBeCloseTo(3.25 * 1.15 + correctionSpeed + maxCorrection)
        expect(Math.max(...steps)).toBe(steps[0])
        expect(display.z).toBeCloseTo(8.7)
        // A visitor standing still is pulled in at the correction speed alone.
        const still = { ...initial, x: 0, z: 9 }
        advanceMuseumVisitorDisplay(still, { ...initial, x: 0, z: 9 }, hall, hallSpace, 1 / 60)
        advanceMuseumVisitorDisplay(still, { ...initial, x: 0, z: 8 }, hall, hallSpace, 0.3)
        expect(9 - still.z).toBeCloseTo((correctionSpeed + maxCorrection) * 0.12)
    })

    it('blends a remote crouch between samples and shows it on the drawn body', () => {
        const timeline = createMuseumVisitorTimeline()
        const pose = (x, crouch) => ({ space: hallSpace, layout: 'a', x, z: 9, yaw: 0, height: 0, speed: 1, ...(crouch ? { crouch } : {}) })
        addMuseumVisitorSample(timeline, 0, pose(0), 0, { measure: false })
        addMuseumVisitorSample(timeline, 100, pose(0.1, 1), 100, { measure: false })
        timeline.target = timeline.delay = 50
        timeline.renderedAt = 100
        const halfway = museumVisitorPoseAt({ timeline }, 100)
        expect(halfway.crouch).toBeCloseTo(0.5)
        const display = { space: null }
        advanceMuseumVisitorDisplay(display, halfway, hall, hallSpace, 1 / 60)
        expect(display.crouch).toBeCloseTo(0.5)
        advanceMuseumVisitorDisplay(display, pose(0.05), hall, hallSpace, 1 / 60)
        expect(display.crouch).toBe(0)
    })

    it('draws a bench sitter on the seat itself, hides an unknown seat, and starts from the pose on standing up', () => {
        const seat = museumBenchSeats(hall)[0]
        const display = { space: null }
        advanceMuseumVisitorDisplay(display, { ...initial, x: seat.front.x, z: seat.front.z, seat: seat.id }, hall, hallSpace, 1 / 60)
        expect(display).toMatchObject({ space: hallSpace, x: seat.x, z: seat.z, yaw: seat.yaw, seat: seat.id, crouch: 0, speed: 0 })
        // Standing up: start at the new pose rather than gliding off the cushion.
        advanceMuseumVisitorDisplay(display, { ...initial, x: seat.front.x, z: seat.front.z }, hall, hallSpace, 1 / 60)
        expect(display).toMatchObject({ x: seat.front.x, z: seat.front.z, seat: null })
        advanceMuseumVisitorDisplay(display, { ...initial, seat: 'missing-bench:l0' }, hall, hallSpace, 1 / 60)
        expect(display).toMatchObject({ space: null, visible: false })
        // A seat change is not something to interpolate across.
        const timeline = createMuseumVisitorTimeline()
        addMuseumVisitorSample(timeline, 0, { ...initial, layout: 'a', x: 0 }, 0, { measure: false })
        addMuseumVisitorSample(timeline, 100, { ...initial, layout: 'a', x: 0.1, seat: seat.id }, 100, { measure: false })
        timeline.target = timeline.delay = 50
        timeline.renderedAt = 100
        expect(museumVisitorPoseAt({ timeline }, 100).x).toBe(0)
    })

    it('eases up where lost packets leave a walker, never past a turn, and wins the time back gently', () => {
        // 3.25 m/s along x, then back again from t = 700; everything sent
        // between 600 and 1200 is lost, and 1200 brings the last two with it.
        const path = t => ({ space: 'museum', layout: 'a', x: 3.25 * (t < 700 ? t : 1400 - t) / 1000, z: 0, yaw: 0, height: 0, speed: 3.25 })
        const timeline = createMuseumVisitorTimeline()
        const visitor = { timeline }
        let previous = null
        let farthest = 0
        let fastest = 0
        let hardest = 0
        let speed = 0
        let behind = 0
        for (let now = 0; now <= 6000; now += 1000 / 60) {
            for (let t = 0; t <= Math.min(now - 100, 5000); t += 100) {
                if (t > 600 && t < 1200 && (t < 1000 || now < 1300)) continue
                addMuseumVisitorSample(timeline, t, path(t), now)
            }
            if (!timeline.samples.length) continue
            const { x } = museumVisitorPoseAt(visitor, now)
            if (previous != null && now < 5000) {
                const next = Math.abs(x - previous) * 60
                if (now > 700) hardest = Math.max(hardest, Math.abs(next - speed))
                speed = next
                fastest = Math.max(fastest, speed)
            }
            previous = x
            farthest = Math.max(farthest, x)
            if (now < 5000) behind = timeline.delay - timeline.target
        }
        expect(farthest).toBeLessThanOrEqual(path(700).x)
        expect(fastest).toBeLessThan(3.25 * (1 + MUSEUM_VISITOR_INTERPOLATION.maxCatchUp))
        // Slowing down, not stopping dead.
        expect(hardest).toBeLessThan(2.4)
        expect(behind).toBeLessThan(MUSEUM_VISITOR_INTERPOLATION.catchUpAfterMs + 1)
    })

    it('waits a moment at a hole in the path for the piece that is missing, instead of cutting the corner', () => {
        // Out and back along x, turning at t = 900. 700 to 1000 are lost; 1100
        // brings the two before it, and 800 comes in late after all.
        const path = t => ({ space: 'museum', layout: 'a', x: 3 * (t < 900 ? t : 1800 - t) / 1000, z: 0, yaw: 0, height: 0, speed: 3 })
        const arrive = [...[0, 100, 200, 300, 400, 500, 600].map(t => [t + 100, [t]]), [1200, [900, 1000, 1100]], [1290, [700, 800]],
            ...Array.from({ length: 20 }, (_, index) => [1300 + index * 100, [1200 + index * 100]])]
        const timeline = createMuseumVisitorTimeline()
        const visitor = { timeline }
        let previous = null
        let fastest = 0
        let farthest = 0
        for (let now = 100; now <= 3000; now += 1000 / 60) {
            while (arrive[0]?.[0] <= now) for (const t of arrive.shift()[1]) addMuseumVisitorSample(timeline, t, path(t), now)
            const { x } = museumVisitorPoseAt(visitor, now)
            if (previous != null) fastest = Math.max(fastest, Math.abs(x - previous) * 60)
            farthest = Math.max(farthest, x)
            previous = x
            if (now > 1200 && now < 1290) expect(timeline.hole).toMatchObject({ t: 600 })
        }
        expect(timeline.hole).toBeNull()
        expect(farthest).toBeGreaterThan(2.6)
        expect(fastest).toBeLessThan(3 * (1 + MUSEUM_VISITOR_INTERPOLATION.maxCatchUp) + 0.01)
        // It is not waited for forever.
        addMuseumVisitorSample(timeline, 3600, path(3600), 3000)
        expect(timeline.hole.until).toBe(3000 + MUSEUM_VISITOR_INTERPOLATION.holeWaitMs)
        museumVisitorPoseAt(visitor, 3016)
        const stuck = timeline.renderedAt - timeline.delay
        for (let now = 3033; now < 3600; now += 16) museumVisitorPoseAt(visitor, now)
        expect(timeline.renderedAt - timeline.delay).toBeGreaterThan(stuck + 300)
    })

    it('plays the start of a move after standing still instead of skipping it', () => {
        const timeline = createMuseumVisitorTimeline()
        const pose = (x, speed) => ({ space: 'museum', layout: 'a', x, z: 0, yaw: 0, height: 0, speed })
        addMuseumVisitorSample(timeline, 0, pose(0, 0), 0, { measure: false })
        timeline.interval = 100
        const visitor = { timeline }
        timeline.target = timeline.delay = 300
        timeline.renderedAt = 0
        // Standing: playback runs on past the resting sample.
        for (let now = 300; now <= 1500; now += 100) expect(museumVisitorPoseAt(visitor, now).x).toBe(0)
        expect(timeline.restingAt).toBe(0)
        // The first steps arrive late together: the move began after t = 1000.
        addMuseumVisitorSample(timeline, 1100, pose(0.2, 2), 1500, { measure: false })
        addMuseumVisitorSample(timeline, 1200, pose(0.5, 3), 1500, { measure: false })
        // Rendering 1500 - 300 = 1200 would jump 0.5 m; it rewinds to 1000
        // (just before the first moving sample) and plays the move from there.
        expect(museumVisitorPoseAt(visitor, 1500).x).toBe(0)
        expect(timeline.delay).toBe(500)
        expect(timeline.restingAt).toBeNull()
        expect(museumVisitorPoseAt(visitor, 1550).x).toBeGreaterThan(0)
        expect(museumVisitorPoseAt(visitor, 1550).x).toBeLessThan(0.15)
    })

    it('converts a remote emote start to the local clock', () => {
        const timeline = createMuseumVisitorTimeline()
        const emote = { id: 'griddy', startedAt: 5000 }
        addMuseumVisitorSample(timeline, 100, { space: 'museum', layout: 'a', x: 0, z: 0, yaw: 0, height: 0, speed: 0, emote }, 100)
        const shown = museumVisitorPoseAt({ timeline, clock: { toLocal: time => time - 2500 } }, 500)
        expect(shown.emote).toEqual({ id: 'griddy', startedAt: 2500 })
        expect(museumVisitorPoseAt({ timeline }, 500).emote).toBe(emote)
    })
})


describe('escaping a parked wheelchair', () => {
    it('ignores parked chairs only while the player is inside one', async () => {
        const { museumMovementWorld, moveMuseumVisitor } = await import('./museumVisitorMotion')
        const { createMuseumWheelchairs, museumWheelchairCollisionLayout } = await import('./museumWheelchairs')
        const layout = hall
        const spot = { x: 0, z: layout.spawn[2] - 3 }
        const chair = { ...createMuseumWheelchairs(layout)[0], position: [spot.x, 0, spot.z], rotationY: 0 }
        const withChair = museumWheelchairCollisionLayout(layout, [chair])
        // Standing on the chair: the chair-free world lets the player step out.
        const world = museumMovementWorld(withChair, layout, spot)
        expect(world).toBe(layout)
        const out = moveMuseumVisitor(world, spot, { x: 0, z: 0.5 })
        expect(out.z).toBeGreaterThan(spot.z + 0.4)
        // Clear of it: the chair blocks as usual.
        const beside = { x: spot.x, z: spot.z + 1.2 }
        expect(museumMovementWorld(withChair, layout, beside)).toBe(withChair)
        const blocked = moveMuseumVisitor(withChair, beside, { x: 0, z: -1.2 })
        expect(blocked.z).toBeGreaterThan(spot.z + 0.5)
        // Inside a wall the fixed world still holds.
        const wall = { x: 999, z: spot.z }
        expect(museumMovementWorld(withChair, layout, wall)).toBe(withChair)
    })
})

describe('the picture a visitor stands before', () => {
    it('is the nearest one ahead that faces them, never one behind them or behind its wall', () => {
        for (const [world, art] of [[hall, hall.rooms[0].paintings[0]], [wing, wing.bays.flatMap(bay => bay.prints)[0]]]) {
            const [x, , z] = art.position
            const [nx, , nz] = art.normal
            const facing = Math.atan2(nx, nz)
            const seen = museumArtInView(world, x + nx * 2, z + nz * 2, facing)
            expect([seen.x, seen.z]).toEqual([x, z])
            const behind = museumArtInView(world, x + nx * 2, z + nz * 2, facing + Math.PI)
            expect(behind?.x === x && behind?.z === z).toBe(false)
            const throughWall = museumArtInView(world, x - nx * 2, z - nz * 2, facing + Math.PI)
            expect(throughWall?.x === x && throughWall?.z === z).toBe(false)
        }
    })
})
