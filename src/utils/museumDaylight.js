// The light outside, by the visitor's own clock: the gallery's skylights and
// windows (and the photo rooms with a sky) go from morning blue to a sunset
// to night with the lamps on. Seasons by the date add snow on the skylight,
// autumn leaves, and lanterns at the end of December.
//
// Development only: ?museum-time=19:30 and ?museum-date=2026-12-24 set the
// clock and calendar, so every hour and season can be looked at.

let override = { time: null, date: null }
if (import.meta.env?.DEV && typeof window !== 'undefined') {
    const search = new URLSearchParams(window.location.search)
    const time = search.get('museum-time')?.match(/^(\d{1,2})(?::(\d{2}))?$/)
    const date = search.get('museum-date')?.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    override = {
        time: time ? Math.min(23.99, Number(time[1]) + Number(time[2] ?? 0) / 60) : null,
        date: date ? { year: Number(date[1]), month: Number(date[2]) - 1, day: Number(date[3]) } : null,
    }
}

// Keyframes through the day (hours at the equinox): sky colours at the top
// and the horizon, the sun's colour and strength, and how much the lamps
// inside carry the room (1 at night).
const DAY = [
    { hour: 0, top: '#070b1c', horizon: '#141a33', sun: '#8aa0ff', strength: 0, lamps: 1 },
    { hour: 4.8, top: '#0b1128', horizon: '#232646', sun: '#8aa0ff', strength: 0, lamps: 1 },
    { hour: 6, top: '#2c3c72', horizon: '#c77a6a', sun: '#ff9a6a', strength: 0.2, lamps: 0.8 },
    { hour: 7.2, top: '#5a82c4', horizon: '#f2b48a', sun: '#ffc08a', strength: 0.55, lamps: 0.45 },
    { hour: 9.5, top: '#5f97da', horizon: '#cfe0f2', sun: '#fff0d6', strength: 0.9, lamps: 0.15 },
    { hour: 13, top: '#4f8fd8', horizon: '#d6e8f8', sun: '#ffffff', strength: 1, lamps: 0.1 },
    { hour: 16.5, top: '#5a92d2', horizon: '#ecdcb8', sun: '#ffe2b0', strength: 0.88, lamps: 0.18 },
    { hour: 18.2, top: '#45609e', horizon: '#ff9a5c', sun: '#ff9050', strength: 0.5, lamps: 0.5 },
    { hour: 19.3, top: '#24306a', horizon: '#c0566a', sun: '#ff6a4a', strength: 0.18, lamps: 0.85 },
    { hour: 20.6, top: '#0e1430', horizon: '#3a2c52', sun: '#8aa0ff', strength: 0.02, lamps: 1 },
    { hour: 24, top: '#070b1c', horizon: '#141a33', sun: '#8aa0ff', strength: 0, lamps: 1 },
]

const parse = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
const KEYS = DAY.map(key => ({ ...key, top: parse(key.top), horizon: parse(key.horizon), sun: parse(key.sun) }))
const mix = (a, b, t) => a.map((value, index) => value + (b[index] - value) * t)
const smooth = t => t * t * (3 - 2 * t)

function dayOfYear(year, month, day) {
    return Math.round((Date.UTC(year, month, day) - Date.UTC(year, 0, 1)) / 86400000)
}

// The visitor's calendar date and hour (fractional, local time).
export function museumLocalTime(now = new Date()) {
    const hour = override.time ?? now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600
    const date = override.date ?? { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() }
    return { hour, ...date }
}

// What the sky looks like: colours as [r, g, b] in 0..1.
//   phase: 'night' | 'dawn' | 'day' | 'dusk'
//   strength: sunlight 0..1, lamps: indoor lamps' share 0..1,
//   top / horizon: sky colours, sun: sunlight colour.
export function museumDaylight(now = new Date()) {
    const time = museumLocalTime(now)
    // Longer days in summer: sunrise up to an hour earlier and sunset an hour
    // later at midsummer (and the reverse at midwinter), northern hemisphere.
    const summer = Math.cos(((dayOfYear(time.year, time.month, time.day) - 172) / 365) * Math.PI * 2)
    const noon = 12.75
    const stretch = 1 + summer * 0.16
    const hour = ((noon + (time.hour - noon) / stretch) % 24 + 24) % 24
    let index = 0
    while (index < KEYS.length - 2 && KEYS[index + 1].hour <= hour) index += 1
    const from = KEYS[index]
    const to = KEYS[index + 1]
    const t = smooth((hour - from.hour) / (to.hour - from.hour))
    const strength = from.strength + (to.strength - from.strength) * t
    const lamps = from.lamps + (to.lamps - from.lamps) * t
    const phase = strength < 0.05 ? 'night' : strength > 0.6 ? 'day' : hour < noon ? 'dawn' : 'dusk'
    return { hour: time.hour, phase, strength, lamps, top: mix(from.top, to.top, t), horizon: mix(from.horizon, to.horizon, t), sun: mix(from.sun, to.sun, t) }
}

// The season by the date (northern hemisphere), and its touches.
export function museumSeason(now = new Date()) {
    const { month, day } = museumLocalTime(now)
    const season = month === 11 || month <= 1 ? 'winter' : month <= 4 ? 'spring' : month <= 7 ? 'summer' : 'autumn'
    return {
        season,
        snow: season === 'winter',
        leaves: season === 'autumn',
        blossom: season === 'spring',
        // The end of the year: lanterns, a little extra glow.
        festive: (month === 11 && day >= 18) || (month === 0 && day <= 2),
    }
}
