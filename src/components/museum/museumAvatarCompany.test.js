import { afterEach, describe, expect, it } from 'vitest'
import { createMuseumCompany, leaveMuseumCompany, MUSEUM_COMPANY, museumBearing, museumCurtainPush, museumRemark, reportMuseumCompany } from './museumAvatarCompany'

const world = {}
const step = 1 / 30

// Runs `company` from (0, 0), facing -z, for `seconds`; `each` sees the state.
function run(company, seconds, each = () => {}, more = {}) {
    let state
    for (let index = 0; index * step < seconds; index += 1) {
        state = company.update(step, { world, x: 0, z: 0, yaw: 0, idle: true, wall: 1e6 + index * step * 1000, now: 0, ...more })
        each(state, index * step)
    }
    return state
}

describe('museum company', () => {
    afterEach(() => ['a', 'b', 'c', 'cat', 'player'].forEach(leaveMuseumCompany))

    it('knows which way somebody lies', () => {
        expect(museumBearing({ x: 0, z: 0, yaw: 0 }, { x: 0, z: -2 })).toBeCloseTo(0)
        expect(museumBearing({ x: 0, z: 0, yaw: 0 }, { x: -2, z: 0 })).toBeCloseTo(Math.PI / 2)
    })

    it('agrees on every page about whose turn it is to speak', () => {
        const speakers = new Set()
        for (let turn = 0; turn < 60; turn += 1) {
            const wall = 5e5 + turn * 1700
            const [one, other] = [museumRemark(11, 902, wall, {}), museumRemark(902, 11, wall, {})]
            expect(one.speaker + other.speaker).toBe(0)
            expect(one.progress).toBe(other.progress)
            speakers.add(one.speaker)
        }
        expect(speakers.size).toBeGreaterThanOrEqual(2)
    })

    it('greets someone who comes close once, with a nod, and talks to a friend but never to the player', () => {
        const company = createMuseumCompany('a', 0.4)
        reportMuseumCompany('b', world, 'visitor', 0, 1.6, -1.2, Math.PI, 0, null, 0)
        let talked = 0
        let smiled = 0
        run(company, 30, state => {
            talked = Math.max(talked, state.talk)
            smiled = Math.max(smiled, state.smile)
        })
        expect(smiled).toBeGreaterThan(0.9)
        expect(talked).toBeGreaterThan(0.9)
        expect(company.state.nods).toBeGreaterThan(0)
        leaveMuseumCompany('b')
        reportMuseumCompany('player', world, 'player', 0, 1.6, -1.2, Math.PI, 0, null, 0)
        run(company, 30, state => expect(state.talk).toBe(0))
    })

    it('turns to a dance across the room at once, and not to one next door or behind', () => {
        const company = createMuseumCompany('a', 0.2)
        reportMuseumCompany('b', {}, 'visitor', 0, 1.6, -3, 0, 0, 'griddy', 0)
        reportMuseumCompany('c', world, 'visitor', 0, 1.6, 4, 0, 0, 'griddy', 0)
        expect(run(company, 1).weight).toBe(0)
        reportMuseumCompany('c', world, 'visitor', 3, 1.6, -4, 0, 0, 'griddy', 0)
        const state = run(company, MUSEUM_COMPANY.scan * 2)
        expect(state).toMatchObject({ weight: 1, kind: 'show', eager: true, x: 3 })
        expect(state.smile).toBeGreaterThan(0.5)
    })

    it('looks at who is pointing and then at what they point to', () => {
        const company = createMuseumCompany('a', 0.2)
        const point = now => {
            reportMuseumCompany('b', world, 'visitor', 1, 1.6, -0.2, 0, 0, 'point', now, { x: 0.6, y: 1.9, z: -3 })
            return company.update(step, { world, x: 0, z: 0, yaw: 0, idle: true, wall: 1e6, now })
        }
        for (let now = 0; now < 400; now += 33) point(now)
        expect(company.state).toMatchObject({ kind: 'show', x: 1, y: 1.6 })
        for (let now = 400; now < 700; now += 33) point(now)
        expect(company.state).toMatchObject({ kind: 'show', x: 0.6, y: 1.9, z: -3, weight: 1 })
    })

    it('leaves a visitor on the move alone', () => {
        const company = createMuseumCompany('a')
        reportMuseumCompany('b', world, 'visitor', 0, 1.6, -1, 0, 0, 'wave', 0)
        run(company, 1)
        expect(run(company, 0.1, () => {}, { idle: false })).toMatchObject({ weight: 0, smile: 0, talk: 0 })
    })
})

describe('a closed curtain', () => {
    it('parts for whoever walks through it, and only there', () => {
        const world = {}
        const walk = (id, kind, x, z) => reportMuseumCompany(id, world, kind, x, 1.6, z, 0, 1, null, 1000)
        walk('guest', 'visitor', -5, -8)
        expect(museumCurtainPush(-5, -7, 2.3, 1000)).toMatchObject({ open: 1, at: -1 })
        // Not for one who left, walks past the wall beside it, or is still well short of it; nor for the player.
        expect(museumCurtainPush(-5, -7, 2.3, 2000).open).toBe(0)
        expect(museumCurtainPush(-5, 0, 2.3, 1000).open).toBe(0)
        expect(museumCurtainPush(-3, -7, 2.3, 1000).open).toBe(0)
        walk('guest', 'player', -5, -8)
        expect(museumCurtainPush(-5, -7, 2.3, 1000).open).toBe(0)
        walk('guest', 'cat', -5, -8)
        expect(museumCurtainPush(-5, -7, 2.3, 1000).open).toBeCloseTo(0.45)
        leaveMuseumCompany('guest')
    })
})
