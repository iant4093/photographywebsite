import { expect, it } from 'vitest'
import { museumRoomCharacters } from './museumRoomCharacter'

it('gives a room the character its name suggests, and no two the same while there are others left', () => {
    const rooms = ['Weddings', 'Landscapes', 'Street', 'Hiking trips', 'Misc', 'Beaches', 'Film'].map((name, index) => ({ id: `r${index}`, name }))
    const chosen = museumRoomCharacters(rooms)
    expect(chosen.get('r0')).toBe('people')
    expect(chosen.get('r1')).toBe('nature')
    expect(chosen.get('r2')).toBe('city')
    expect(chosen.get('r5')).toBe('sea')
    expect(new Set([...chosen.values()].slice(0, 6)).size).toBe(6)
    expect(chosen.size).toBe(7)
    expect(museumRoomCharacters(rooms)).toEqual(chosen)
})

it('sends a place and its year to the city, the climbing to its own room, and never a second mountain room to the city', () => {
    const rooms = ['Hikes', 'Mountaineering', 'Portraits', 'Prague 2026'].map(name => ({ id: name, name }))
    expect(Object.fromEntries(museumRoomCharacters(rooms))).toEqual({ Hikes: 'nature', Mountaineering: 'climbing', Portraits: 'people', 'Prague 2026': 'city' })
    expect(museumRoomCharacters(['Hikes', 'Landscapes'].map(name => ({ id: name, name }))).get('Landscapes')).toBe('archive')
})
