import * as THREE from 'three'

// The main gallery's light, sky and weather (lobby, hall, side rooms and the
// album wings; not the photo rooms). One driver (MuseumGalleryHappenings)
// reads the visitor's local time, the season and the shared happenings, eases
// toward the targets below and writes the results into these shared objects.
// The skylight glass, beams, motes, glows and picture-light washes read the
// uniforms by reference; the scene lights read MUSEUM_SKY_STATE each frame.
// Nothing here adds lights or changes shader programs at runtime.

// Shader uniforms shared by every skylight, beam, glow and wash.
export const MUSEUM_SKY_UNIFORMS = {
    // Sky colours in display space (straight from museumDaylight()).
    skyTop: { value: new THREE.Vector3(0.31, 0.56, 0.85) },
    skyHorizon: { value: new THREE.Vector3(0.84, 0.91, 0.97) },
    skySun: { value: new THREE.Vector3(1, 1, 1) },
    // x sunlight 0..1, y night (stars) 0..1, z overcast 0..1, w lamps' share 0..1.
    skyLight: { value: new THREE.Vector4(1, 0, 0, 0.1) },
    // x rain on the glass, y snow resting on it, z flakes falling past, w gust.
    skyWeather: { value: new THREE.Vector4(0, 0, 0, 0) },
    // x autumn leaves, y spring petals, z festive warmth, w lights' flicker (1 = steady).
    skySeason: { value: new THREE.Vector4(0, 0, 0, 1) },
    // The pigeon: world x, z on the glass, heading (radians), visibility 0..1.
    skyPigeon: { value: new THREE.Vector4(0, 0, 0, 0) },
    // Its pose: x peck 0..1, y wings open 0..1, z lift off the glass 0..1, w wing beat phase.
    skyPigeonPose: { value: new THREE.Vector4(0, 0, 0, 0) },
    // A shooting star: the skylight it crosses (world x, z), progress 0..1 (or -1), angle.
    skyMeteor: { value: new THREE.Vector4(0, 0, -1, 0) },
    // A cloud's shadow over the openings: direction x, z, position (-2..2 in
    // half-openings), depth 0..1 (0 = none).
    skyShade: { value: new THREE.Vector4(1, 0, 0, 0) },
    // The skylight beams: strength and colour (follow the sun), motes' brightness.
    skyShaftStrength: { value: 0.26 },
    skyShaftColor: { value: new THREE.Vector3(0.84, 0.9, 1) },
    skyMotes: { value: 1 },
    // The skylight's pool on floors and walls (strength baked per vertex):
    // its colour now, by time of day, weather and passing cloud.
    skylightPool: { value: new THREE.Vector3(0.095, 0.18, 0.29) },
    // Picture lights, chandeliers and sconces: gain (lamps carry the room at
    // night, flicker) and warmth (0 neutral, 1 warmest).
    lampGain: { value: 1 },
    lampWarmth: { value: 0 },
}

// Eased values for the scene lights and the hall's emissive fixtures, read
// by the light rig in the page and by the chandeliers each frame.
export const MUSEUM_SKY_STATE = {
    ambient: 1,
    ambientTint: new THREE.Color(1, 1, 1),
    hemisphere: 1,
    hemisphereTint: new THREE.Color(1, 1, 1),
    directional: 1,
    directionalTint: new THREE.Color(1, 1, 1),
    lamps: 1,
    // A passing cloud's depth over the sun (0..1).
    cloud: 0,
    // A skylight's rattle in a gust: world-space offset in metres.
    shake: new THREE.Vector3(),
    // How much the visitor is "in" each side room (eased 0..1), by room id.
    presence: new Map(),
}

const clamp01 = value => Math.min(1, Math.max(0, value))
const smooth = (edge0, edge1, value) => {
    const t = clamp01((value - edge0) / (edge1 - edge0))
    return t * t * (3 - 2 * t)
}
const lerp = (a, b, t) => a + (b - a) * t
const mixColor = (a, b, t) => a.map((value, index) => lerp(value, b[index], t))

// Happenings in the main gallery. Ids are unique across the museum.
export const GALLERY_HAPPENINGS = Object.freeze({
    // Rain on the skylights (a flurry in winter), a few minutes long.
    rain: Object.freeze({ id: 'gallery-rain', every: 780, seconds: 200 }),
    // A gust rattles a skylight and swirls the dust in the beams.
    gust: Object.freeze({ id: 'gallery-gust', every: 420, seconds: 10, chance: 0.85 }),
    // A pigeon lands on a skylight, walks, pecks and flies off (daytime, and
    // never in the rain: see museumPigeonSheltering).
    pigeon: Object.freeze({ id: 'gallery-pigeon', every: 540, seconds: 30, chance: 0.85 }),
    // Rare: a shooting star across the night skylight.
    shootingStar: Object.freeze({ id: 'gallery-shooting-star', every: 3600, seconds: 8 }),
    // Rare: the lights flicker with a soft electrical buzz.
    flicker: Object.freeze({ id: 'gallery-flicker', every: 3600, seconds: 7 }),
    // Someone unseen walks off down a corridor and a door closes.
    footsteps: Object.freeze({ id: 'gallery-footsteps', every: 360, seconds: 16, chance: 0.85 }),
    // A cloud drifts across the sun: its shadow crosses a skylight's beam (by day, not in rain).
    cloud: Object.freeze({ id: 'gallery-cloud', every: 240, seconds: 24, chance: 0.8 }),
})

// Whether a pigeon visit starting at `start` should be skipped because rain
// falls at any point during it (pigeons shelter; a visit never ends early).
// `rainAt(seconds)` returns the rain occurrence under way then, or null.
export function museumPigeonSheltering(start, rainAt) {
    const { seconds } = GALLERY_HAPPENINGS.pigeon
    for (let offset = 0; offset <= seconds; offset += seconds / 4) {
        const rain = rainAt(start + offset)
        if (rain && museumRainAmount((start + offset - rain.start) / GALLERY_HAPPENINGS.rain.seconds) > 0.02) return true
    }
    return false
}

// A cloud's shadow crossing the opening: where its soft edge is (-2..2 in
// half-openings, along its direction) and how deep it is (0..1), from progress.
export function museumCloudShadow(progress) {
    const depth = smooth(0, 0.2, progress) * (1 - smooth(0.8, 1, progress))
    return { position: lerp(-2.2, 2.2, progress), depth }
}

// How hard it is raining (0..1) through an occurrence: it builds over the
// first half minute and clears over the last.
export function museumRainAmount(progress) {
    return smooth(0, 0.15, progress) * (1 - smooth(0.82, 1, progress))
}

// A gust: rises in about a second, holds, then dies away.
export function museumGustAmount(elapsed) {
    if (elapsed < 0) return 0
    if (elapsed < 1.1) return smooth(0, 1.1, elapsed)
    if (elapsed < 3) return 1
    return Math.exp(-(elapsed - 3) * 0.8)
}

// The lights' flicker: a few dips in two bursts, then steady (1 = steady).
const FLICKER_DIPS = [
    [0.05, 0.13, 0.35], [0.22, 0.27, 0.62], [0.38, 0.58, 0.45], [0.7, 0.74, 0.7],
    [3.1, 3.18, 0.4], [3.3, 3.36, 0.75], [3.5, 3.72, 0.55],
]
export function museumFlickerLevel(elapsed) {
    let level = 1
    for (const [start, end, depth] of FLICKER_DIPS) {
        if (elapsed < start - 0.03 || elapsed > end + 0.03) continue
        // Short ramps, so a dip reads as a filament stutter, not a cut.
        const edge = Math.min(smooth(start - 0.03, start, elapsed), 1 - smooth(end, end + 0.03, elapsed))
        level = Math.min(level, lerp(1, depth, edge))
    }
    return level
}

// A shooting star's progress (0..1) across the glass, or -1 when not shown.
export function museumMeteorProgress(elapsed) {
    const start = 1.8
    const length = 1.5
    if (elapsed < start || elapsed > start + length) return -1
    return (elapsed - start) / length
}

// The pigeon's pose `elapsed` seconds into a visit. `seeds` are four 0..1
// numbers (stable per occurrence) choosing where it lands and walks.
// Positions are metres from the skylight's centre (x across, z along).
// Returns { visible, x, z, heading, peck, wings, lift, beat }.
export const MUSEUM_PIGEON_VISIT = Object.freeze({ land: 1.8, leave: 25, gone: 27.5, halfX: 0.8, halfZ: 0.9 })
export function museumPigeonPose(elapsed, seeds, out = {}) {
    const { land, leave, gone, halfX, halfZ } = MUSEUM_PIGEON_VISIT
    const [a = 0.3, b = 0.6, c = 0.2, d = 0.8] = seeds
    // Three resting spots on the glass, walked between in turn.
    const spots = [
        [lerp(-halfX, halfX, a) * 0.7, lerp(-halfZ, halfZ, b) * 0.7],
        [lerp(-halfX, halfX, c) * 0.85, lerp(-halfZ, halfZ, 1 - b) * 0.8],
        [lerp(-halfX, halfX, 1 - a) * 0.6, lerp(-halfZ, halfZ, d) * 0.75],
    ]
    const arriveFrom = d > 0.5 ? 1 : -1
    out.visible = elapsed >= 0 && elapsed <= gone ? 1 : 0
    out.peck = 0
    out.wings = 0
    out.lift = 0
    out.beat = elapsed * 11
    if (elapsed < land) {
        // Gliding in from beyond one end, wings out, settling onto the glass.
        const t = smooth(0, land, elapsed)
        out.x = lerp(spots[0][0] + arriveFrom * 0.9, spots[0][0], t)
        out.z = lerp(spots[0][1] + arriveFrom * 1.6, spots[0][1], t)
        out.heading = Math.atan2(-arriveFrom * 0.9, -arriveFrom * 1.6)
        out.wings = 1 - smooth(land * 0.65, land, elapsed)
        out.lift = 1 - t
        return out
    }
    if (elapsed > leave) {
        const t = smooth(leave, gone, elapsed)
        const [x, z] = spots[2]
        const away = c > 0.5 ? 1 : -1
        out.heading = Math.atan2(away * 0.8, 1.4)
        out.x = x + Math.sin(out.heading) * t * 2.2
        out.z = z + Math.cos(out.heading) * t * 2.2
        out.wings = smooth(leave, leave + 0.35, elapsed)
        out.lift = t
        return out
    }
    // On the glass: rest and peck at each spot, walk to the next.
    const legs = [[land, 6.5], [10.5, 14], [18, 21.5]]
    let x = spots[0][0]
    let z = spots[0][1]
    let heading = Math.atan2(-arriveFrom * 0.9, -arriveFrom * 1.6)
    for (let index = 0; index < spots.length; index += 1) {
        const [restFrom, restTo] = legs[index]
        const [sx, sz] = spots[index]
        if (elapsed <= restTo) {
            x = sx
            z = sz
            const rest = elapsed - restFrom
            // Pecks in little runs of two or three.
            const run = (rest % 1.7) / 1.7
            out.peck = run < 0.55 ? Math.max(0, Math.sin((run / 0.55) * Math.PI * 3)) : 0
            heading += Math.sin(rest * 0.9 + index) * 0.5
            break
        }
        const next = spots[Math.min(index + 1, spots.length - 1)]
        const walkTo = legs[index + 1]?.[0] ?? leave
        if (elapsed <= walkTo) {
            const t = smooth(restTo, walkTo, elapsed)
            x = lerp(sx, next[0], t)
            z = lerp(sz, next[1], t)
            heading = Math.atan2(next[0] - sx, next[1] - sz)
            // The head bobs with every step.
            out.peck = Math.max(0, Math.sin(elapsed * 9)) * 0.3
            break
        }
        x = next[0]
        z = next[1]
        heading = Math.atan2(next[0] - sx, next[1] - sz)
    }
    out.x = x
    out.z = z
    out.heading = heading
    return out
}

// What the gallery's lights aim for, from museumDaylight() and museumSeason()
// plus the weather. Scales multiply the page's own tuned base values, so the
// late-afternoon look stays as it was designed; colours are [r, g, b].
const AMBIENT_BASE = [0.937, 0.831, 0.675]
const AMBIENT_DAY = [0.9, 0.9, 0.92]
const HEMISPHERE_BASE = [0.796, 0.761, 0.706]
const HEMISPHERE_DAY = [0.76, 0.82, 0.92]
const DIRECTIONAL_BASE = [0.918, 0.847, 0.741]
const MOON = [0.62, 0.7, 0.92]
const SHAFT_DAY = [0.84, 0.9, 1]
const POOL = [0.095, 0.18, 0.29]

export function museumGalleryLightTargets(daylight, { overcast = 0, festive = false } = {}) {
    const day = clamp01(daylight.strength * (1 - overcast * 0.5))
    const lamps = clamp01(daylight.lamps + overcast * 0.2)
    // Sunset warmth: the sun is low and red.
    const warmSun = clamp01((daylight.sun[0] - daylight.sun[2]) * 1.6) * (1 - overcast * 0.6)
    const sunTint = mixColor([1, 1, 1], daylight.sun, 0.6)
    // A multiplier for the page's base colour.
    const tint = (base, toward, amount) => mixColor(base, toward, amount).map((value, index) => value / base[index])
    return {
        // By day the room is brighter and cooler; at night the lamps carry it
        // and the corners fall a little darker.
        ambient: 0.8 + 0.4 * day,
        ambientTint: tint(AMBIENT_BASE, AMBIENT_DAY, day * 0.55),
        hemisphere: 0.74 + 0.56 * day,
        // Scales the scene's environment (reflection) intensity.
        environment: 0.74 + 0.4 * day,
        hemisphereTint: tint(HEMISPHERE_BASE, mixColor(HEMISPHERE_DAY, daylight.sun, warmSun * 0.5), day * 0.7),
        directional: 0.8 + 0.6 * day,
        directionalTint: tint(DIRECTIONAL_BASE, mixColor(DIRECTIONAL_BASE, sunTint, 0.9), Math.max(day, warmSun * 0.6)),
        lamps: 0.9 + 0.32 * lamps + (festive ? 0.05 : 0),
        lampWarmth: clamp01(lamps * 0.8 + (festive ? 0.25 : 0)),
        // The beams follow the sun (and turn to faint moonlight at night).
        shaftStrength: 0.26 * (0.12 + 1.05 * day),
        shaftColor: mixColor(MOON, mixColor(SHAFT_DAY, daylight.sun, 0.55 + warmSun * 0.3), smooth(0, 0.35, daylight.strength)),
        motes: 0.25 + 0.9 * day,
        // The pool the skylight lays on the floor and walls: as designed at
        // full day, faint moonlight at night, warm at sunset (tinted like the beam).
        pool: (() => {
            const beam = mixColor(MOON, mixColor(SHAFT_DAY, daylight.sun, 0.55 + warmSun * 0.3), smooth(0, 0.35, daylight.strength))
            const amount = 0.16 + 0.84 * day
            return POOL.map((channel, index) => channel * amount * Math.min(1.4, beam[index] / SHAFT_DAY[index]))
        })(),
        night: clamp01(1 - daylight.strength * 5) * (1 - overcast),
    }
}

// The side room (if any) the visitor stands in.
export function museumGalleryRoomAt(rooms, x, z) {
    for (const room of rooms) {
        if (Math.abs(room.centerX - x) < room.depth / 2 && Math.abs(room.centerZ - z) < room.width / 2) return room
    }
    return null
}
