export const MUSEUM_WORM_DURATION = 5.49

// `reach`: how far the body reaches (m) during the move in 16 equal wedges
// around the dancer, wedge 0 straight ahead and turning left, measured over
// every avatar (tests/browser/museum-collision-sweep.mjs, profiles phase)
// plus 2 cm; 5 cm for point, backflip and worm, whose hands and feet sweep
// past desk tops, curtain rails and wall trim that stand a little proud of
// their colliders. museumEmoteFits checks it against walls and props.
export const MUSEUM_EMOTES = [
    { id: 'wave', label: 'Wave', duration: 3.4, seated: true,
        reach: [0.32, 0.32, 0.41, 0.51, 0.49, 0.41, 0.32, 0.29, 0.28, 0.30, 0.33, 0.40, 0.55, 0.83, 0.86, 0.47] },
    { id: 'laugh', label: 'Laugh', duration: 3.3, seated: true,
        reach: [0.67, 0.48, 0.46, 0.54, 0.54, 0.46, 0.35, 0.40, 0.45, 0.45, 0.37, 0.42, 0.48, 0.54, 0.61, 0.65] },
    { id: 'point', label: 'Point', duration: 2.4, seated: true,
        reach: [0.47, 0.38, 0.42, 0.47, 0.47, 0.44, 0.38, 0.40, 0.43, 0.70, 0.70, 0.58, 0.55, 0.62, 0.79, 1.15] },
    { id: 'clap', label: 'Clap', duration: 3.2, seated: true,
        reach: [0.56, 0.56, 0.52, 0.47, 0.54, 0.50, 0.36, 0.30, 0.29, 0.30, 0.33, 0.49, 0.52, 0.49, 0.53, 0.55] },
    { id: 'backflip', label: 'Backflip', duration: 1.93, height: 3.45,
        reach: [0.88, 0.90, 0.90, 0.94, 1.04, 1.17, 1.15, 1.18, 1.20, 1.09, 1.21, 1.17, 1.02, 0.69, 0.90, 0.93] },
    { id: 'worm', label: 'Worm', duration: MUSEUM_WORM_DURATION, bpm: 118,
        reach: [1.51, 1.58, 1.06, 0.64, 0.57, 0.56, 0.54, 1.13, 1.57, 1.16, 0.53, 0.55, 0.55, 0.65, 1.06, 1.55] },
    // Travels, turning with the view: it needs this room to start, then
    // moves with the walking body so it never sticks to a wall.
    { id: 'griddy', label: 'Griddy', bpm: 120, speed: 1.7,
        reach: [0.97, 0.92, 0.66, 0.59, 0.74, 0.88, 0.78, 0.66, 0.75, 0.76, 0.66, 0.56, 0.53, 0.68, 0.87, 0.93] },
    { id: 'renegade', label: 'Renegade', bpm: 138,
        reach: [0.73, 0.70, 0.63, 0.66, 0.68, 0.68, 0.64, 0.30, 0.28, 0.54, 0.61, 0.68, 0.68, 0.62, 0.60, 0.69] },
]

const byId = new Map(MUSEUM_EMOTES.map(emote => [emote.id, emote]))

// Farthest any part of the body reaches during the emote (m).
export function museumEmoteReach(emote) {
    return emote?.reach ? Math.max(...emote.reach) : 0
}

export function museumEmote(id) {
    return byId.get(id)
}

export function museumEmoteAt(state, now = Date.now()) {
    const emote = museumEmote(state?.id)
    const seconds = (now - state?.startedAt) / 1000
    return emote && Number.isFinite(seconds) && seconds >= -0.5 && (!emote.duration || seconds < emote.duration)
        ? { emote, seconds: Math.max(0, seconds) } : null
}

export function museumEmoteSector(x, y) {
    if (Math.hypot(x, y) < 29) return -1
    const slice = Math.PI / 4
    return (Math.round(Math.atan2(x, -y) / slice) + MUSEUM_EMOTES.length) % MUSEUM_EMOTES.length
}

const EFFECTS = new Set(['laugh', 'clap', 'backflip'])

export function museumEmoteEffect(emote) {
    return EFFECTS.has(emote?.id) ? `/assets/museum/emotes/${emote.id}.mp3` : null
}

function easeBetween(value, from, to) {
    const t = Math.max(0, Math.min(1, (value - from) / (to - from)))
    return t * t * (3 - 2 * t)
}

// Peaks follow the vocal take. Short gaps let the jaw and shoulders recover
// between chuckles instead of repeating a single loop.
const LAUGH_BURSTS = [[.55, .33, .14], [.74, .74, .165], [.99, .53, .16],
    [1.22, .91, .18], [1.43, .43, .16], [1.67, .56, .18], [1.91, .25, .18]]

export function museumLaughFrame(seconds) {
    const inhale = easeBetween(seconds, .12, .44) * (1 - easeBetween(seconds, .44, .71))
        + .25 * easeBetween(seconds, 1.79, 2.05) * (1 - easeBetween(seconds, 2.10, 2.45))
    const settle = easeBetween(seconds, .30, .83) * (1 - easeBetween(seconds, 1.87, 2.86))
    const release = LAUGH_BURSTS.reduce((sum, [peak, strength, decay]) => sum
        + strength * easeBetween(seconds, peak - .16, peak) * (1 - easeBetween(seconds, peak, peak + decay)), 0)
    return { inhale, settle, release }
}
