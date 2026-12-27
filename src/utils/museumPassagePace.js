// The way into a photograph whose room is not ready yet. Building one holds the
// picture up a dozen times for up to a tenth of a second: in the plunge every one of
// them is seen, over a picture that stands still none is. So the plunge goes first,
// with nothing beside it, slows down where the photograph fills the view, all but
// rests there while the room is built, and goes on in as soon as it is.
const SLOWING = 0.1
const CREEP = 0.015
// How far along (0..1): with their own eyes, and following their figure, which has
// to have walked in first.
export const museumPassageRest = following => (following ? 0.94 : 0.64)
// How fast it goes on at `t`, 1 as ever: braked evenly. (Never quite still: it breathes.)
export const museumPassagePace = (t, rest) => Math.min(1, Math.max(CREEP, Math.sqrt(Math.max(0, rest - t) / SLOWING)))
// Slow enough to begin.
export const museumPassageRests = pace => pace < 0.07
