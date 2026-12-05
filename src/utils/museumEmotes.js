export const MUSEUM_WORM_DURATION = 5.49

export const MUSEUM_EMOTES = [
    { id: 'wave', label: 'Wave', duration: 3.4, radius: 1.10, seated: true },
    { id: 'laugh', label: 'Laugh', duration: 3.3, radius: 1.02, seated: true },
    { id: 'point', label: 'Point', duration: 2.4, radius: 1.15, seated: true },
    { id: 'clap', label: 'Clap', duration: 3.2, radius: 1.02, seated: true },
    { id: 'backflip', label: 'Backflip', duration: 1.93, radius: 1.52, height: 3.45 },
    { id: 'worm', label: 'Worm', duration: MUSEUM_WORM_DURATION, radius: 1.55, bpm: 118 },
    { id: 'griddy', label: 'Griddy', radius: 1.13, bpm: 120, speed: 1.7 },
    { id: 'renegade', label: 'Renegade', radius: 1.22, bpm: 138 },
]

const byId = new Map(MUSEUM_EMOTES.map(emote => [emote.id, emote]))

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
