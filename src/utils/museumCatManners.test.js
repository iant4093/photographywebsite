import { describe, expect, it } from 'vitest'
import { MUSEUM_CAT, museumCatAt, museumCatRoute, museumCatSchedule } from './museumCat'
import { CAT_LATE, CAT_MANNERS, catChased, catGuest, catLateness, catVisitSpot, catWatches } from './museumCatManners'
import { buildMuseumLayout } from './museumLayout'

const person = (seed, x, z, more = {}) => ({ seed, x, z, yaw: 0, speed: 0, emote: null, ...more })

describe('the cat\'s manners', () => {
    it('goes up to the same person on every page, whatever order they are in and to the centimetre or so', () => {
        const people = [person(11, 1, 0), person(902, 0, 2), person(4711, -1.2, 1)]
        const chosen = new Set()
        let visits = 0
        for (let slot = 0; slot < 200; slot += 1) {
            const guest = catGuest(people, 0, 0, slot)
            const elsewhere = catGuest([...people].reverse().map(one => ({ ...one, x: one.x + 0.02 })), 0.01, 0, slot)
            expect(elsewhere?.seed).toBe(guest?.seed)
            if (!guest) continue
            visits += 1
            chosen.add(guest.seed)
        }
        expect(chosen.size).toBe(3)
        expect(visits / 200).toBeGreaterThan(CAT_MANNERS.stops - 0.12)
        expect(visits).toBeLessThan(200)
    })

    it('leaves those who walk by, or stand far off, alone', () => {
        for (let slot = 0; slot < 40; slot += 1) {
            expect(catGuest([person(1, 1, 0, { speed: 1.2 }), person(2, 0, CAT_MANNERS.sees + 1)], 0, 0, slot)).toBe(null)
        }
    })

    it('runs from whoever runs at it, not from a runner going the other way or a walker', () => {
        // At (0, 1.5), running towards -z: at the cat.
        const runner = person(1, 0, 1.5, { speed: 5 })
        expect(catChased([runner], 0, 0)).toBe(runner)
        expect(catChased([{ ...runner, yaw: Math.PI }], 0, 0)).toBe(null)
        expect(catChased([{ ...runner, speed: 1.4 }], 0, 0)).toBe(null)
        expect(catChased([{ ...runner, z: 4 }], 0, 0)).toBe(null)
    })

    it('looks up at the noisy one rather than the nearest, unless it has somebody on its mind', () => {
        const [near, dancer] = [person(1, 1, 0), person(2, 4, 0, { emote: 'griddy' })]
        expect(catWatches([near, dancer], 0, 0)).toBe(dancer)
        expect(catWatches([near, { ...dancer, x: 9 }], 0, 0)).toBe(near)
        expect(catWatches([near, dancer], 0, 0, near)).toBe(near)
        expect(catWatches([], 0, 0)).toBe(null)
    })

    it('keeps its distance first, then comes round their legs without a jump, and settles close by', () => {
        const at = seconds => catVisitSpot(3, -2, 1, seconds)
        const away = spot => Math.hypot(spot.x - 3, spot.z + 2)
        expect(away(at(1))).toBeCloseTo(CAT_MANNERS.polite)
        expect(away(at(CAT_MANNERS.looks + 3))).toBeCloseTo(CAT_MANNERS.round)
        expect(away(at(CAT_MANNERS.seconds - 1))).toBeCloseTo(CAT_MANNERS.close)
        for (let t = CAT_MANNERS.looks + 0.1; t < CAT_MANNERS.seconds; t += 0.05) {
            const [a, b] = [at(t), at(t + 0.05)]
            expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.14)
        }
    })

    it('is back on its round soon after a visit, without sliding or dozing off again', () => {
        const schedule = museumCatSchedule(museumCatRoute(buildMuseumLayout([])))
        // A visit of 24 s from every stop and every walk of its round, in turn.
        const frame = 1 / 30
        const late = []
        const wins = []
        for (const phase of schedule.phases) {
            if (phase.desk) continue
            let hold = 0
            let where = null
            let back = null
            let previous = null
            for (let now = phase.start + 1.2; now < phase.start + 200; now += frame) {
                const away = now < phase.start + 25.2
                hold = catLateness(hold, where, frame, away)
                where = museumCatAt(schedule, now - hold)
                if (!away) {
                    // It never goes faster than a trot, however late it is.
                    if (previous) expect(Math.hypot(where.x - previous.x, where.z - previous.z) / frame).toBeLessThan(MUSEUM_CAT.speed * (1 + CAT_LATE.trot) + 0.05)
                    previous = where
                    if (now - frame < phase.start + 25.2) late.push(hold)
                    if (hold === 0) back ??= now - phase.start - 25.2
                }
            }
            wins.push(back)
        }
        const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length
        if (globalThis.process?.env.MUSEUM_CAT_REPORT) globalThis.process.stderr.write(`late ${mean(late).toFixed(1)} (most ${Math.max(...late).toFixed(1)}) s, back on time after ${mean(wins).toFixed(1)} (most ${Math.max(...wins).toFixed(1)}) s\n`)
        expect(Math.max(...late)).toBeLessThan(24.1)
        // (Longest by far with the pen to see to on the way.)
        expect(wins.every(value => value !== null && value < 36)).toBe(true)
        expect(mean(wins)).toBeLessThan(15)
        // Kept from its nap: it gets up, and does not lie down again first.
        const nap = schedule.phases.find(phase => phase.pose === 'loaf')
        const cut = catLateness(20, museumCatAt(schedule, nap.start + 0.1), frame, false)
        expect(museumCatAt(schedule, nap.start + 0.1 + 20 - cut).remaining).toBeGreaterThan(CAT_LATE.up.arrived)
        expect(catLateness(0, null, frame, false)).toBe(0)
    })
})
