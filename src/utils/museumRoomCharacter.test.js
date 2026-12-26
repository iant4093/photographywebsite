import { expect, it } from 'vitest'
import { museumRoomCharacters } from './museumRoomCharacter'

const room = (name, uploadedAt) => ({ id: name, name, albums: uploadedAt ? [{ uploadedAt }] : [] })
const characters = rooms => Object.fromEntries(museumRoomCharacters(rooms))

it('gives a room the character its name suggests, and any other name one that is still free', () => {
    const chosen = characters(['Weddings', 'Landscapes', 'Street', 'Misc', 'Beaches', 'Film'].map(name => room(name)))
    expect(chosen).toMatchObject({ Weddings: 'people', Landscapes: 'nature', Street: 'city', Beaches: 'sea' })
    expect(new Set(Object.values(chosen)).size).toBe(6)
})

it('leaves the rooms there are as they were when categories are added, wherever they are hung', () => {
    const old = [room('Hikes', '2025-03-01'), room('Portraits', '2025-01-01'), room('Oddments', '2026-02-01')]
    const before = characters(old)
    const added = ['Landscapes', 'Weddings', 'Aardvarks', 'Concerts', 'City nights', 'More', 'Even more', 'And more'].map(name => room(name, '2027-05-01'))
    expect(characters([...added, ...old])).toMatchObject(before)
    expect(characters([...old, ...added])).toEqual(characters([...added, ...old]))
    // A second of a kind is the plain room, and a third a second of its own.
    expect(characters([room('Street', '2025-01-01'), room('City nights', '2026-01-01'), room('Prague 2026', '2026-10-01')]))
        .toEqual({ Street: 'city', 'City nights': 'archive', 'Prague 2026': 'city' })
})

it('sends a place and its year to the city, the climbing to its own room, and never a second mountain room to the city', () => {
    const rooms = ['Hikes', 'Mountaineering', 'Portraits', 'Prague 2026'].map(name => ({ id: name, name }))
    expect(Object.fromEntries(museumRoomCharacters(rooms))).toEqual({ Hikes: 'nature', Mountaineering: 'climbing', Portraits: 'people', 'Prague 2026': 'city' })
    expect(museumRoomCharacters(['Hikes', 'Landscapes'].map(name => ({ id: name, name }))).get('Landscapes')).toBe('archive')
})

it('gives the oldest room about the night sky the stars, and changes no other for it', () => {
    const rooms = ['Weddings', 'Oddments', 'Landscapes', 'Aardvarks', 'Concerts', 'Beaches', 'Street', 'More', 'Even more'].map((name, index) => room(name, `2025-0${index + 1}-01`))
    for (const name of ['Astrophotography', 'Starry nights', 'The Milky Way', 'Full moons', 'Northern night skies', 'Galaxies']) {
        const plain = characters([...rooms.slice(0, 4), room('Zebras', '2025-04-20'), ...rooms.slice(4)])
        const chosen = characters([...rooms.slice(0, 4), room(name, '2025-04-20'), ...rooms.slice(4)])
        expect(chosen[name]).toBe('night')
        // (Nights belong to the city, and take its turn as they always did.)
        if (!/night/i.test(name)) for (const { name: other } of rooms) expect(chosen[other], `${other} beside ${name}`).toBe(plain[other])
    }
    expect(characters([room('Galaxies', '2025-02-01'), room('Eclipses', '2025-01-01')])).toMatchObject({ Eclipses: 'night', Galaxies: expect.not.stringMatching('night') })
    // Not every star or night is one in the sky.
    expect(Object.values(characters(['Honeymoons', 'Starters', 'City nights', 'Startups'].map(name => room(name))))).not.toContain('night')
})
