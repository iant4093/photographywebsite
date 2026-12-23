// What makes one category room unlike the next: the colour of its damask, the
// painting on its ceiling, its rugs, and something to do with its pictures on
// the console. Chosen by the category's name, or failing that in turn; no two
// rooms are alike until all seven have been used.
export const MUSEUM_ROOM_CHARACTERS = Object.freeze({
    archive: Object.freeze({ dye: null, ceiling: 'stars', rug: 0, keepsake: null }),
    nature: Object.freeze({ dye: 'green', ceiling: 'leaves', rug: 3, keepsake: 'globe' }),
    city: Object.freeze({ dye: 'blue', ceiling: 'compass', rug: 1, keepsake: 'tower' }),
    people: Object.freeze({ dye: 'plum', ceiling: 'roses', rug: 4, keepsake: 'frames' }),
    sea: Object.freeze({ dye: 'teal', ceiling: 'waves', rug: 5, keepsake: 'ship' }),
    occasions: Object.freeze({ dye: 'ochre', ceiling: 'suns', rug: 2, keepsake: 'cup' }),
    climbing: Object.freeze({ dye: 'slate', ceiling: 'contours', rug: 6, keepsake: 'axe' }),
})
const NAMED = [
    ['climbing', /\b(mountaineer|climb|alpin|summit|boulder|belay|glacier|ski)/i],
    ['sea', /\b(sea|ocean|beach|coast|water|lake|river|harbou?r|boat|surf|island|underwater)/i],
    ['nature', /\b(nature|landscape|mountain|forest|wild|hik|outdoor|garden|flower|animal|bird|park|travel|trip|countryside|snow)/i],
    ['city', /\b(city|cities|street|urban|architect|building|night|skyline|cars?|auto|transport|train|downtown|industrial)/i],
    ['people', /\b(portrait|people|wedding|engage|famil|couple|bab(y|ies)|fashion|headshot|model|friend|maternity|senior)/i],
    ['occasions', /\b(event|part(y|ies)|graduat|concert|sport|festival|holiday|birthday|celebrat|performance|music|ceremony|competition|game)/i],
    // Somewhere they went: a city by name, or a place and its year.
    ['city', /\b(prague|paris|london|rome|vienna|berlin|amsterdam|barcelona|lisbon|budapest|istanbul|tokyo|kyoto|osaka|seoul|taipei|singapore|bangkok|hanoi|saigon|hong kong|new york|nyc|chicago|boston|seattle|vancouver|san francisco|los angeles|toronto|(19|20)\d\d)\b/i],
]
const ORDER = ['archive', 'nature', 'city', 'people', 'sea', 'occasions', 'climbing']

export function museumRoomCharacters(rooms) {
    const chosen = new Map()
    const used = []
    const fresh = kind => used.filter(other => other === kind).length === Math.min(...ORDER.map(each => used.filter(other => other === each).length))
    const take = (room, kind) => { chosen.set(room.id, kind); used.push(kind) }
    const named = room => NAMED.find(([, words]) => words.test(room.name ?? ''))?.[0]
    for (const room of rooms) { const kind = named(room); if (kind && fresh(kind)) take(room, kind) }
    // The room that suits it is taken: rather the plain one than a skyline among the mountains.
    for (const room of rooms) if (!chosen.has(room.id) && named(room) && fresh('archive')) take(room, 'archive')
    for (const room of rooms) if (!chosen.has(room.id)) take(room, ORDER.find(fresh))
    return chosen
}
export const museumRoomCharacter = room => MUSEUM_ROOM_CHARACTERS[room.character] ?? MUSEUM_ROOM_CHARACTERS.archive
