import { describe, expect, it } from 'vitest'
import { buildMuseumLayout } from './museumLayout'
import { createMuseumWheelchairs } from './museumWheelchairs'
import { isMuseumPositionWalkable } from './museumLayout'
import {
    MUSEUM_CAT, MUSEUM_CAT_DESK, museumCatFloorY, MUSEUM_CAT_KNOCK, MUSEUM_CAT_MOTH, MUSEUM_PEN, museumCatAt, museumCatClear, museumCatDeskAt,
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
