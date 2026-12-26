import { afterEach, describe, expect, it } from 'vitest'
import { createMuseumCompany, leaveMuseumCompany, MUSEUM_COMPANY, museumBearing, museumCurtainPush, museumRemark, museumPeople, museumStroking, museumTalk, nameMuseumPlayer, reportMuseumCompany, museumCompanyNear } from './museumAvatarCompany'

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

    it('gives three together one speaker at a time, the same from each of them, and one good laugh', () => {
        const three = [{ seed: 11 }, { seed: 902 }, { seed: 4711 }]
        const spoke = new Set()
        let laughs = 0
        for (let wall = 5e5; wall < 5e5 + 80 * MUSEUM_COMPANY.turn; wall += 300) {
            const told = three.map(one => museumTalk(one.seed, three.filter(other => other !== one), wall, {}))
            const who = told.map(({ who }, index) => (who === null ? three[index] : who))
            expect(who[1]).toBe(who[0])
            expect(who[2]).toBe(who[0])
            if (who[0]) spoke.add(who[0])
            const loud = told.filter(({ laugh }) => laugh > 0.4).length
            expect(loud).toBeLessThan(2)
            // Nobody laughs that hard at their own joke.
            told.forEach(({ laugh }, index) => { if (who[0] === three[index]) expect(laugh).toBeLessThan(0.4) })
            laughs += loud
        }
        expect(spoke.size).toBe(3)
        expect(laughs).toBeGreaterThan(3)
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

describe('who is near a spot', () => {
    it('counts another visitor within reach just now, never the player, the cat or somebody gone', () => {
        reportMuseumCompany('near-a', {}, 'visitor', 100.5, 1.6, 50, 0, 0, null, 1000)
        reportMuseumCompany('near-player', {}, 'player', 200, 1.6, 50, 0, 0, null, 1000)
        reportMuseumCompany('near-cat', {}, 'cat', 300, 0.3, 50, 0, 0, null, 1000)
        expect(museumCompanyNear(100, 50, 0.75, 1000)).toBe(true)
        expect(museumCompanyNear(100, 50, 0.4, 1000)).toBe(false)
        expect(museumCompanyNear(100, 50, 0.75, 1400)).toBe(false)
        expect(museumCompanyNear(200, 50, 0.75, 1000)).toBe(false)
        expect(museumCompanyNear(300, 50, 0.75, 1000)).toBe(false)
        for (const id of ['near-a', 'near-player', 'near-cat']) leaveMuseumCompany(id)
        expect(museumCompanyNear(100, 50, 0.75, 1000)).toBe(false)
    })
})

describe('the cat in company', () => {
    afterEach(() => ['near', 'far', 'player', 'museum-cat'].forEach(leaveMuseumCompany))
    const back = { x: 0, y: 0.3, z: 0 }
    const purring = (art = back) => reportMuseumCompany('museum-cat', world, 'cat', 0, 0.3, 0, 0, 0, null, 1000, art)

    it('is stroked by whoever is nearest, and by nobody while it is not', () => {
        reportMuseumCompany('near', world, 'visitor', 0.5, 1.6, 0, 0, 0, null, 1000)
        reportMuseumCompany('far', world, 'visitor', 0, 1.6, 0.9, 0, 0, null, 1000)
        purring(null)
        expect(museumStroking('near', world, 0.5, 0, 1000)).toBe(null)
        purring()
        expect(museumStroking('near', world, 0.5, 0, 1000)?.art).toBe(back)
        expect(museumStroking('far', world, 0, 0.9, 1000)).toBe(null)
        expect(museumStroking('near', {}, 0.5, 0, 1000)).toBe(null)
        leaveMuseumCompany('near')
        expect(museumStroking('far', world, 0, 0.9, 1000)?.id).toBe('museum-cat')
        // Too far off to reach it.
        expect(museumStroking('far', world, 0, 2, 1000)).toBe(null)
    })

    it('knows this page\'s own visitor by the name the others know them by', () => {
        reportMuseumCompany('player', world, 'player', 0, 1.6, 0, 0, 0, null, 1000)
        reportMuseumCompany('far', world, 'visitor', 1, 1.6, 0, 0, 0, null, 1000)
        purring()
        const [before] = museumPeople(world, 1000)
        const seed = before.seed
        nameMuseumPlayer('abc123')
        const people = museumPeople(world, 1000)
        expect(people.map(({ id }) => id)).toEqual(['player', 'far'])
        expect(people[0].seed).not.toBe(seed)
        leaveMuseumCompany('far')
        reportMuseumCompany('abc123', world, 'visitor', 0, 1.6, 0, 0, 0, null, 1000)
        const onTheirs = museumPeople(world, 1000).find(({ id }) => id === 'abc123')
        expect(onTheirs.seed).toBe(people[0].seed)
        leaveMuseumCompany('abc123')
    })
})
