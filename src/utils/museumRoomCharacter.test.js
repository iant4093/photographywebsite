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
