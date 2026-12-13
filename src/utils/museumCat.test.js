import { describe, expect, it } from 'vitest'
import { buildMuseumLayout } from './museumLayout'
import { createMuseumWheelchairs } from './museumWheelchairs'
import { isMuseumPositionWalkable } from './museumLayout'
import { museumReadingProps } from './museumDecor'
import {
    MUSEUM_CAT, MUSEUM_CAT_DESK, MUSEUM_CAT_HIND, museumCatFloorY, museumCatHindLeg, museumCatHindReach, MUSEUM_CAT_KNOCK, MUSEUM_CAT_MOTH, MUSEUM_PEN, museumCatAt, museumCatClear, museumCatDeskAt,
    museumCatDeskPlaces, museumCatKnocks, museumCatMothAt, museumCatMothChase, museumCatPenAt, museumCatPenFall,
    museumCatRoute, museumCatSchedule,
} from './museumCat'

const layoutOf = counts => buildMuseumLayout(counts.map((count, index) => ({ id: `room-${index}`, name: `Room ${index}`,
    albums: Array.from({ length: count }, (_, album) => ({ albumId: `${index}-${album}` })) })))

const clearOfChairs = (chairs, x, z) => chairs.every(chair => Math.abs(x - chair.position[0]) - chair.size[0] / 2 > 0.15
    || Math.abs(z - chair.position[2]) - chair.size[2] / 2 > 0.15)

describe('the gallery cat', () => {
    for (const counts of [[2], [6, 6], [6, 6, 26, 70, 12, 9, 30, 15]]) {
        it(`walks only open floor and keeps clear of the parked chairs (${counts.length} rooms)`, () => {
            const layout = layoutOf(counts)
            const chairs = createMuseumWheelchairs(layout)
            const schedule = museumCatSchedule(museumCatRoute(layout))
            for (let t = 0; t < schedule.length; t += 0.25) {
                const cat = museumCatAt(schedule, t)
                expect(isMuseumPositionWalkable(layout, cat.x, cat.z, MUSEUM_CAT.radius), `t=${t} at ${cat.x},${cat.z}`).toBe(true)
                expect(clearOfChairs(chairs, cat.x, cat.z), `t=${t}`).toBe(true)
            }
        })
    }

    it('moves continuously round its loop and back to the start', () => {
        const schedule = museumCatSchedule(museumCatRoute(layoutOf([6, 6])))
        let previous = museumCatAt(schedule, 0)
        for (let t = 0.1; t <= schedule.length + 0.05; t += 0.1) {
            const cat = museumCatAt(schedule, t)
            expect(Math.hypot(cat.x - previous.x, cat.z - previous.z)).toBeLessThanOrEqual(MUSEUM_CAT.speed * 0.1 + 1e-6)
            previous = cat
        }
        expect(museumCatAt(schedule, schedule.length + 3)).toEqual(museumCatAt(schedule, 3))
    })

    it('waits by reception once a loop, and knocks the pen off on about half its visits', () => {
        const schedule = museumCatSchedule(museumCatRoute(layoutOf([6, 6])))
        expect(schedule.deskStart).not.toBeNull()
        expect(schedule.tidyStart).toBeLessThan(schedule.deskStart)
        const waiting = museumCatAt(schedule, schedule.deskStart + 5)
        expect(waiting.desk).toBe(true)
        expect(waiting.elapsed).toBeCloseTo(5)
        let knocks = 0
        for (let loop = 0; loop < 400; loop += 1) knocks += museumCatKnocks(schedule, (loop + 0.5) * schedule.length) ? 1 : 0
        expect(knocks / 400).toBeGreaterThan(MUSEUM_CAT_DESK.chance - 0.1)
        expect(knocks / 400).toBeLessThan(MUSEUM_CAT_DESK.chance + 0.1)
    })
})

describe('the cat sitting down', () => {
    // The body's hip height and tilt as MuseumCat.jsx blends from walking (0) to sitting (1).
    const hip = rear => 0.215 - 0.085 * rear
    const tilt = rear => -0.62 * rear

    it('folds the hind legs with the hock and paw flat on the floor, ahead of the hip', () => {
        const hindLeg = museumCatHindLeg(1, tilt(1), hip(1))
        const reach = museumCatHindReach(hindLeg, hip(1))
        expect(reach.paw).toBeCloseTo(0, 4)
        expect(reach.hock).toBeCloseTo(MUSEUM_CAT_HIND.pad, 4)
        // Thigh forward, shin back down, foot lying forward.
        expect(hindLeg[0]).toBeLessThan(-0.8)
        expect(hindLeg[1]).toBeGreaterThan(0)
        expect(hindLeg[2]).toBeCloseTo(-Math.PI / 2)
        expect(reach.knee).toBeGreaterThan(0.04)
        expect(reach.toes).toBeGreaterThan(reach.knee)
    })

    it('keeps the paws on the floor, never through it, all the way down and stands as a straight leg', () => {
        const paws = []
        for (let step = 0; step <= 100; step += 1) {
            const rear = step / 100
            paws.push(museumCatHindReach(museumCatHindLeg(rear, tilt(rear), hip(rear)), hip(rear)).paw)
        }
        expect(Math.min(...paws)).toBeGreaterThan(-0.003)
        expect(Math.max(...paws)).toBeLessThan(0.003)
        // Walking (no fold): the leg swings as one straight piece.
        expect(museumCatHindLeg(0, 0.4, hip(0))).toEqual([0.4, 0.4, 0.4])
    })
})

describe('the pen on the reception desk', () => {
    const layout = layoutOf([6, 6, 26, 70, 12, 9, 30, 15])
    const chairs = createMuseumWheelchairs(layout)
    const desk = layout.desk
    const places = museumCatDeskPlaces(desk)
    const half = desk.countertop.size[0] / 2

    for (const knock of [true, false]) {
        it(`keeps the cat on open floor or on the counter top, moving smoothly (${knock ? 'knock' : 'no knock'})`, () => {
            let previous = museumCatDeskAt(desk, 0, knock)
            expect(previous.x).toBeCloseTo(places.spot[0])
            expect(previous.z).toBeCloseTo(places.spot[1])
            for (let t = 0; t <= MUSEUM_CAT_DESK.seconds; t += 0.05) {
                const cat = museumCatDeskAt(desk, t, knock)
                if (cat.y === 0) {
                    expect(isMuseumPositionWalkable(layout, cat.x, cat.z, MUSEUM_CAT.radius), `t=${t}`).toBe(true)
                    expect(clearOfChairs(chairs, cat.x, cat.z)).toBe(true)
                } else if (cat.air === 0) {
                    expect(cat.y).toBeCloseTo(places.top)
                    // On the counter: its body along the clear front strip.
                    expect(Math.abs(cat.x - desk.position[0])).toBeLessThan(half - 0.4)
                    expect(cat.z).toBeGreaterThan(places.front - 0.3)
                    expect(cat.z).toBeLessThan(places.front - 0.1)
                }
                expect(Math.hypot(cat.x - previous.x, cat.z - previous.z, cat.y - previous.y), `t=${t}`).toBeLessThan(0.2)
                previous = cat
            }
            // Ends where its walk on begins.
            expect(previous.x).toBeCloseTo(places.spot[0])
            expect(previous.z).toBeCloseTo(places.spot[1])
            expect(previous.y).toBe(0)
        })
    }

    it('clears the counter edge in its hops, and keeps off the things on the counter', () => {
        const parts = museumReadingProps(layout).filter(part => part.support?.id === 'reception' && part.detail !== 'reception-pen')
        for (let t = 0; t <= MUSEUM_CAT_DESK.seconds; t += 0.02) {
            const cat = museumCatDeskAt(desk, t, true)
            // Over the counter (with a paw's margin), its feet are above the top.
            if (cat.z < places.front + 0.06 && Math.abs(cat.x - desk.position[0]) < half + 0.06) {
                expect(cat.y, `t=${t}`).toBeGreaterThan(places.top - 0.005)
            }
            if (cat.y < places.top - 0.005 || cat.air > 0) continue
            const sin = Math.sin(cat.heading)
            const cos = Math.cos(cat.heading)
            const inside = (x, z, part, margin) => Math.abs(x - part.position[0]) < part.size[0] / 2 + margin
                && Math.abs(z - part.position[2]) < part.size[2] / 2 + margin
            // Its paws stand on bare counter.
            for (const [along, side] of [[0.33, 0.06], [0.33, -0.06], [-0.18, 0.065], [-0.18, -0.065]]) {
                const px = cat.x + sin * along + cos * side
                const pz = cat.z + cos * along - sin * side
                expect(Math.abs(pz - places.front) > 0 && pz < places.front, `t=${t} paw off the edge`).toBe(true)
                // Look for a hit first and assert once: an expect per part per
                // sample is slow enough to threaten the CI timeout under coverage.
                const under = parts.find(part => inside(px, pz, part, 0.02))
                expect(under, under && `t=${t} paw on ${under.detail ?? 'a book'} at ${under.position}`).toBeUndefined()
            }
            // Its body passes over the low guestbook, but never into a book pile, the bell or the camera.
            for (let along = -0.33; along <= 0.37; along += 0.07) {
                const bx = cat.x + sin * along
                const bz = cat.z + cos * along
                const hit = parts.find(part => part.position[1] + part.size[1] / 2 >= places.top + 0.07 && inside(bx, bz, part, 0.1))
                expect(hit, hit && `t=${t} body in ${hit.detail ?? 'a book'} at ${hit.position}`).toBeUndefined()
            }
        }
    })

    it('falls off the front and comes to rest on the floor, clear of the cat', () => {
        const start = museumCatPenFall(places, 0)
        expect(start.y).toBeCloseTo(places.top + MUSEUM_PEN.radius)
        let previous = start
        for (let t = 0; t < 20; t += 0.02) {
            const pen = museumCatPenFall(places, t)
            expect(pen.z).toBeGreaterThanOrEqual(previous.z - 1e-9)
            expect(pen.y).toBeGreaterThanOrEqual(MUSEUM_PEN.radius - 1e-9)
            // Never inside the counter: above it while over it.
            if (pen.z < places.front) expect(pen.y).toBeGreaterThan(places.top)
            previous = pen
        }
        expect(previous.floor).toBe(true)
        expect(previous.y).toBeCloseTo(MUSEUM_PEN.radius + museumCatFloorY(previous.x))
        expect(previous.z).toBeGreaterThan(places.front + 0.2)
        expect(isMuseumPositionWalkable(layout, previous.x, previous.z, 0.05)).toBe(true)
        const end = museumCatDeskAt(desk, MUSEUM_CAT_DESK.seconds, true)
        expect(Math.hypot(end.x - previous.x, end.z - previous.z)).toBeGreaterThan(0.6)
        // The swipe is what sends it: it is still on the counter until then.
        expect(museumCatPenFall(places, MUSEUM_CAT_KNOCK.hit - 0.01).y).toBeCloseTo(places.top + MUSEUM_PEN.radius)
    })

    it('lies on the floor after a knock until the cat reaches the far end, then is back', () => {
        const schedule = museumCatSchedule(museumCatRoute(layout))
        let loop = 1000
        while (!museumCatKnocks(schedule, (loop + 0.5) * schedule.length)) loop += 1
        const base = loop * schedule.length
        expect(museumCatPenAt(schedule, desk, base + schedule.deskStart + 1, 'gallery').floor).toBe(false)
        expect(museumCatPenAt(schedule, desk, base + schedule.deskStart + 20, 'gallery').floor).toBe(true)
        expect(museumCatPenAt(schedule, desk, base + schedule.length + 10, 'gallery').floor).toBe(true)
        expect(museumCatPenAt(schedule, desk, base + schedule.length + schedule.tidyStart - 0.1, 'gallery').presence).toBeLessThan(0.5)
        const back = museumCatPenAt(schedule, desk, base + schedule.length + schedule.tidyStart + 2, 'gallery')
        expect(back.floor).toBe(false)
        expect(back.presence).toBe(1)
    })
})

describe('the moth chase', () => {
    for (const counts of [[2], [6, 6, 26, 70, 12, 9, 30, 15]]) {
        it(`only runs over open floor, clear of the chairs, and ends where it began (${counts.length} rooms)`, () => {
            const layout = layoutOf(counts)
            const chairs = createMuseumWheelchairs(layout)
            const schedule = museumCatSchedule(museumCatRoute(layout))
            let found = 0
            let tried = 0
            for (let t = 0; t < schedule.length; t += 4) {
                const anchor = museumCatAt(schedule, t)
                tried += 1
                const chase = museumCatMothChase(layout, chairs, anchor, (t * 0.137) % 1)
                if (!chase) continue
                found += 1
                for (let s = 0; s <= MUSEUM_CAT_MOTH.seconds; s += 0.1) {
                    const { cat, moth } = museumCatMothAt(chase, s)
                    expect(museumCatClear(layout, chairs, cat.x, cat.z), `t=${t} s=${s}`).toBe(true)
                    expect(clearOfChairs(chairs, cat.x, cat.z)).toBe(true)
                    expect(Math.hypot(cat.x - anchor.x, cat.z - anchor.z)).toBeLessThan(2)
                    expect(moth.y).toBeGreaterThan(0.2)
                }
                const end = museumCatMothAt(chase, MUSEUM_CAT_MOTH.seconds)
                expect(Math.hypot(end.cat.x - anchor.x, end.cat.z - anchor.z)).toBeLessThan(0.02)
                expect(end.moth.opacity).toBe(0)
                expect(museumCatMothAt(chase, 0).moth.opacity).toBe(0)
            }
            expect(found / tried).toBeGreaterThan(0.9)
        })
    }
})
