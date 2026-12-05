import { expect, it } from 'vitest'
import { MUSEUM_EMOTES, museumEmote, museumEmoteAt, museumEmoteEffect, museumEmoteSector } from './museumEmotes'
import { isMuseumVisitorPositionWalkable, moveMuseumVisitor, museumEmoteFits } from './museumVisitorMotion'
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

it('checks emote space around walls, props, other visitors and overhead clearance', () => {
    const flip = museumEmote('backflip')
    const wall = { x: 3.5, z: -4 }
    const bench = { x: 0, z: -6.2 }
    const open = { x: 0, z: -4 }
    expect(isMuseumVisitorPositionWalkable(wing, wall.x, wall.z)).toBe(true)
    expect(isMuseumVisitorPositionWalkable(wing, bench.x, bench.z)).toBe(true)
    expect(museumEmoteFits(wing, wall, flip)).toBe(false)
    expect(museumEmoteFits(wing, bench, flip)).toBe(false)
    expect(museumEmoteFits(wing, open, flip, [{ x: 1.2, z: -4, radius: 0.35 }])).toBe(false)
    expect(museumEmoteFits({ ...wing, height: 3 }, open, flip)).toBe(false)
    expect(museumEmoteFits(wing, open, flip, [], true)).toBe(false)
    expect(museumEmoteFits(wing, open, museumEmote('wave'), [], true)).toBe(true)
    expect(museumEmoteFits(wing, open, flip)).toBe(true)
})

it('uses the travelling dance footprint to stop at a wall and slide along it', () => {
    const { radius } = museumEmote('griddy')
    const next = moveMuseumVisitor(wing, { x: 2.8, z: -3 }, { x: 2, z: -2.5 }, radius)
    expect(next.x).toBeLessThanOrEqual(4 - radius)
    expect(next.z).toBeCloseTo(-5.5)
    expect(museumEmoteFits(wing, next, museumEmote('griddy'))).toBe(true)
})

it('plays the Worm once from slot six and requires room to lie down', () => {
    const worm = MUSEUM_EMOTES[5]
    expect(worm.id).toBe('worm')
    expect(museumEmote('groove')).toBeUndefined()
    expect(museumEmoteAt({ id: worm.id, startedAt: 25000 }, 29400)?.emote).toBe(worm)
    expect(museumEmoteAt({ id: worm.id, startedAt: 25000 }, 30500)).toBeNull()
    const open = { x: 0, z: -4 }
    expect(museumEmoteFits(wing, open, worm)).toBe(true)
    expect(museumEmoteFits(wing, open, worm, [], true)).toBe(false)
    expect(museumEmoteFits(wing, { x: 2.7, z: -4 }, worm)).toBe(false)
})

it('only gives the laugh, clap, and backflip an emote sound', () => {
    for (const id of ['laugh', 'clap', 'backflip']) {
        expect(museumEmoteEffect(museumEmote(id))).toBe(`/assets/museum/emotes/${id}.mp3`)
    }
    for (const id of ['griddy', 'renegade', 'worm', 'wave', 'point']) {
        expect(museumEmoteEffect(museumEmote(id))).toBeNull()
    }
})
