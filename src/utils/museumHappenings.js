// Little things that happen on their own: a pigeon on the skylight, rain on
// the windows, a whale past the reef. When each one happens follows from the
// wall clock alone (like the gallery cat), so every visitor in a room sees the
// same thing at the same moment without any messages.
//
// A happening: { id, every, seconds, chance = 1 }. The clock is cut into
// `every`-second slots per happening; in each slot it happens at most once,
// for `seconds`, at an offset (and with a 0..1 `roll` for variety) hashed
// from the slot, so it never looks regular. `chance` skips some slots.

function hash(text) {
    let value = 2166136261
    for (let index = 0; index < text.length; index += 1) value = Math.imul(value ^ text.charCodeAt(index), 16777619)
    value ^= value >>> 15
    value = Math.imul(value, 2246822507)
    value ^= value >>> 13
    return (value >>> 0) / 4294967296
}

// Development only: ?museum-happening=<id> makes that happening come round
// every few seconds, so it can be looked at and photographed.
let forced = null
if (import.meta.env?.DEV && typeof window !== 'undefined') {
    forced = new URLSearchParams(window.location.search).get('museum-happening')
}

// The occurrence of `happening` in `world` (a string, so rooms differ) that is
// under way at `seconds` (wall-clock seconds), or null:
// { id, start, end, elapsed, progress 0..1, roll 0..1 }.
export function museumHappeningAt(world, happening, seconds) {
    const { id, every, seconds: length, chance = 1 } = happening
    if (forced === id) {
        const cycle = length + 4
        const start = Math.floor(seconds / cycle) * cycle
        const elapsed = seconds - start
        if (elapsed > length) return null
        return { id, start, end: start + length, elapsed, progress: elapsed / length, roll: hash(`${world}|${id}|${start}`) }
    }
    const slot = Math.floor(seconds / every)
    const key = `${world}|${id}|${slot}`
    if (hash(`${key}|chance`) >= chance) return null
    const start = slot * every + hash(`${key}|at`) * Math.max(0, every - length)
    const elapsed = seconds - start
    if (elapsed < 0 || elapsed > length) return null
    return { id, start, end: start + length, elapsed, progress: elapsed / length, roll: hash(`${key}|roll`) }
}

// Every happening under way, in list order.
export function museumHappeningsAt(world, happenings, seconds) {
    const live = []
    for (const happening of happenings) {
        const occurrence = museumHappeningAt(world, happening, seconds)
        if (occurrence) live.push(occurrence)
    }
    return live
}

// The next start of `happening` after `seconds` (looking at most `slots` slots ahead).
export function nextMuseumHappening(world, happening, seconds, slots = 48) {
    if (forced === happening.id) return Math.ceil(seconds / (happening.seconds + 4)) * (happening.seconds + 4)
    const first = Math.floor(seconds / happening.every)
    for (let slot = first; slot < first + slots; slot += 1) {
        const key = `${world}|${happening.id}|${slot}`
        if (hash(`${key}|chance`) >= (happening.chance ?? 1)) continue
        const start = slot * happening.every + hash(`${key}|at`) * Math.max(0, happening.every - happening.seconds)
        if (start > seconds) return start
    }
    return null
}

// A deterministic 0..1 number for a happening's details (which window, which way).
export function museumHappeningRandom(occurrence, salt) {
    return hash(`${occurrence.id}|${occurrence.start}|${salt}`)
}

export const museumNow = () => Date.now() / 1000
