// What makes one category room unlike the next: the colour of its damask, the
// painting on its ceiling, its rugs, and something to do with its pictures on
// the console. Nothing to fill in for a new category: its name may suggest one
// (NAMED knows kinds of subject, never the names of real categories), and any
// other name gets one that the fewest rooms have.
export const MUSEUM_ROOM_CHARACTERS = Object.freeze({
    archive: Object.freeze({ dye: null, ceiling: 'stars', rug: 0, keepsake: null }),
    nature: Object.freeze({ dye: 'green', ceiling: 'leaves', rug: 3, keepsake: 'globe' }),
    city: Object.freeze({ dye: 'blue', ceiling: 'compass', rug: 1, keepsake: 'tower' }),
    people: Object.freeze({ dye: 'plum', ceiling: 'roses', rug: 4, keepsake: 'frames' }),
    sea: Object.freeze({ dye: 'teal', ceiling: 'waves', rug: 5, keepsake: 'ship' }),
    occasions: Object.freeze({ dye: 'ochre', ceiling: 'suns', rug: 2, keepsake: 'cup' }),
    climbing: Object.freeze({ dye: 'slate', ceiling: 'contours', rug: 6, keepsake: 'axe' }),
    night: Object.freeze({ dye: 'midnight', ceiling: 'constellations', rug: 1, keepsake: 'telescope' }),
})
// The night sky is only for a room whose name asks for it, and only the oldest
// of those. It comes on top of the turns the others are given out in, so that
// no other room changes for it.
const NIGHT_SKY = /\b(astro|star(s|ry|gaz|light|scape| ?trail)|galax|milky ?way|moon|nebula|cosm(os|ic)|constellation|planet|eclipse|aurora|(night|dark|deep) ?sk(y|ies)|meteor|telescop)/i
const NAMED = [
    ['climbing', /\b(mountaineer|climb|alp(s|in)|summit|boulder|belay|glacier|ski)/i],
    ['sea', /\b(sea|ocean|beach|coast|water|lake|river|harbou?r|boat|surf|island|underwater)/i],
    ['nature', /\b(nature|landscape|mountain|forest|wild|hik|outdoor|garden|flower|animal|bird|park|travel|trip|countryside|snow)/i],
    ['city', /\b(city|cities|street|urban|architect|building|night|skyline|cars?|auto|transport|train|downtown|industrial)/i],
    ['people', /\b(portrait|people|wedding|engage|famil|couple|bab(y|ies)|fashion|headshot|model|friend|maternity|senior)/i],
    ['occasions', /\b(event|part(y|ies)|graduat|concert|sport|festival|holiday|birthday|celebrat|performance|music|ceremony|competition|game)/i],
    // Somewhere they went: a place and its year.
    ['city', /\b(19|20)\d\d\b/],
]
const ORDER = ['archive', 'nature', 'city', 'people', 'sea', 'occasions', 'climbing']

// When a category came to be: its first album's upload.
const since = room => (room.albums ?? []).reduce((first, { uploadedAt, createdAt }) => {
    const at = Date.parse(uploadedAt ?? createdAt ?? '')
    return at < first ? at : first
}, Infinity)

// The oldest category chooses first, so that a new one never changes the rooms there are.
export function museumRoomCharacters(rooms) {
    const chosen = new Map()
    const count = Object.fromEntries(ORDER.map(kind => [kind, 0]))
    const fresh = kind => count[kind] === Math.min(...Object.values(count))
    const byAge = rooms.map(room => ({ room, at: since(room), named: NAMED.find(([, words]) => words.test(room.name ?? ''))?.[0] }))
        // Of the same age, those whose name asks for something before those that take what is left.
        .sort((a, b) => (a.at === b.at ? Boolean(b.named) - Boolean(a.named) || (a.room.id < b.room.id ? -1 : 1) : a.at - b.at))
    for (const { room, named } of byAge) {
        // Where the one that suits it is taken: the plain one, or else a second of its kind,
        // sooner than a skyline among the mountains.
        const kind = named ? (!fresh(named) && fresh('archive') ? 'archive' : named) : ORDER.find(fresh)
        const night = NIGHT_SKY.test(room.name ?? '') && ![...chosen.values()].includes('night')
        chosen.set(room.id, night ? 'night' : kind)
        count[kind] += 1
    }
    return chosen
}
export const museumRoomCharacter = room => MUSEUM_ROOM_CHARACTERS[room.character] ?? MUSEUM_ROOM_CHARACTERS.archive
