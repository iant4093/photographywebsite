import { expect, it } from 'vitest'
import { MUSEUM_EMOTES, museumEmote, museumEmoteAt, museumEmoteEffect, museumEmoteReach, museumEmoteSector } from './museumEmotes'
import { isMuseumVisitorPositionWalkable, moveMuseumVisitor, museumEmoteFits, MUSEUM_VISITOR_RADIUS } from './museumVisitorMotion'
import { ALBUM_WALL_DEPTH } from './museumAlbumWing'

// Walls stand off far enough that a 0.35 m body stops at x ±3.65.
const wing = {
    height: 5.5,
    bays: [{ front: 0, back: -16, width: 8 + 2 * ALBUM_WALL_DEPTH, benches: [{ position: [0, 0, -8], size: [2, 0.7, 1] }], plants: [] }],
}

it('maps the eight wheel directions and ignores the centre', () => {
    expect(MUSEUM_EMOTES).toHaveLength(8)
    expect(museumEmoteSector(0, 0)).toBe(-1)
    for (let index = 0; index < 8; index++) {
        expect(museumEmoteSector(90 * Math.sin(index * Math.PI / 4), -90 * Math.cos(index * Math.PI / 4))).toBe(index)
    }
})

it('expires one-shot emotes and preserves a dance phase across packets', () => {
    const startedAt = 25000
    expect(museumEmoteAt({ id: 'wave', startedAt }, 26000)?.seconds).toBe(1)
    expect(museumEmoteAt({ id: 'wave', startedAt }, 28700)).toBeNull()
    for (const id of ['griddy', 'renegade']) {
        expect(museumEmoteAt({ id, startedAt }, startedAt + 600000)?.seconds).toBe(600)
    }
    expect(museumEmoteAt({ id: 'unlisted', startedAt }, 26000)).toBeNull()
})

// Facing: yaw 0 looks toward -z; +π/2 toward -x; -π/2 toward +x.
const TOWARD_MINUS_X = Math.PI / 2
const TOWARD_PLUS_X = -Math.PI / 2

it('checks an emote’s directional reach against walls, props and overhead clearance', () => {
    const flip = museumEmote('backflip')
    const wall = { x: 3.5, z: -4 }
    const bench = { x: 0, z: -6.9 }
    const open = { x: 0, z: -4 }
    expect(isMuseumVisitorPositionWalkable(wing, wall.x, wall.z)).toBe(true)
    expect(isMuseumVisitorPositionWalkable(wing, bench.x, bench.z)).toBe(true)
    expect(museumEmoteFits(wing, wall, flip)).toBe(false)
    expect(museumEmoteFits(wing, bench, flip)).toBe(false)
    expect(museumEmoteFits({ ...wing, height: 3 }, open, flip)).toBe(false)
    expect(museumEmoteFits(wing, open, flip, true)).toBe(false)
    expect(museumEmoteFits(wing, open, museumEmote('wave'), true)).toBe(true)
    expect(museumEmoteFits(wing, open, flip)).toBe(true)
})

it('lets a wave play with your back to a wall but not with your hand into it', () => {
    const wave = museumEmote('wave')
    const againstWall = { x: 3.62, z: -4 }
    expect(isMuseumVisitorPositionWalkable(wing, againstWall.x, againstWall.z)).toBe(true)
    expect(museumEmoteFits(wing, againstWall, wave, false, TOWARD_MINUS_X)).toBe(true)
    expect(museumEmoteFits(wing, againstWall, wave, false, TOWARD_PLUS_X)).toBe(false)
    // Every gesture plays a step or two from the wall with the visitor's back
    // to it: a laugh leans back and a point swings the other elbow behind.
    for (const [id, x] of [['wave', 3.62], ['clap', 3.62], ['laugh', 3.5], ['point', 3.3]]) {
        expect(museumEmoteFits(wing, { ...againstWall, x }, museumEmote(id), false, TOWARD_MINUS_X)).toBe(true)
    }
})

it('moves the Griddy with the walking body, so it slides along a wall instead of sticking', () => {
    const griddy = museumEmote('griddy')
    expect(museumEmoteReach(griddy)).toBeGreaterThan(MUSEUM_VISITOR_RADIUS)
    const next = moveMuseumVisitor(wing, { x: 2.8, z: -3 }, { x: 2, z: -2.5 }, MUSEUM_VISITOR_RADIUS)
    expect(next.x).toBeLessThanOrEqual(4 - MUSEUM_VISITOR_RADIUS)
    expect(next.x).toBeGreaterThan(3.5)
    expect(next.z).toBeCloseTo(-5.5)
})

it('plays the Worm once from slot six and requires room to lie down', () => {
    const worm = MUSEUM_EMOTES[5]
    expect(worm.id).toBe('worm')
    expect(museumEmote('groove')).toBeUndefined()
    expect(museumEmoteAt({ id: worm.id, startedAt: 25000 }, 29400)?.emote).toBe(worm)
    expect(museumEmoteAt({ id: worm.id, startedAt: 25000 }, 30500)).toBeNull()
    const open = { x: 0, z: -4 }
    expect(museumEmoteFits(wing, open, worm)).toBe(true)
    expect(museumEmoteFits(wing, open, worm, true)).toBe(false)
    // Lying along a wall fits; lying into it does not.
    expect(museumEmoteFits(wing, { x: 2.7, z: -4 }, worm)).toBe(true)
    expect(museumEmoteFits(wing, { x: 2.7, z: -4 }, worm, false, TOWARD_PLUS_X)).toBe(false)
})

it('only gives the laugh, clap, and backflip an emote sound', () => {
    for (const id of ['laugh', 'clap', 'backflip']) {
        expect(museumEmoteEffect(museumEmote(id))).toBe(`/assets/museum/emotes/${id}.mp3`)
    }
    for (const id of ['griddy', 'renegade', 'worm', 'wave', 'point']) {
        expect(museumEmoteEffect(museumEmote(id))).toBeNull()
    }
})
