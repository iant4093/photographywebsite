import { museumSoundKit, registerMuseumSounds } from '../../museumSound'

// The sounds of the Lair, Reef, Forest and Zen rooms' happenings, generated
// like the rest (no audio files) and kept soft: ambient, heard in passing.
// Each recipe stays under eight seconds (one-shot outputs are freed then);
// longer sounds are played as overlapping one-shots.

const { tone, noise, strike, envelope, random, pick } = museumSoundKit

// A voice: an oscillator gliding through `glide` ([seconds, Hz] pairs), shaped
// by formant band-passes ([Hz, Q, level]) under one envelope.
function voiced(out, start, { type = 'sawtooth', glide, formants, attack = 0.02, peak = 0.06, hold = 0.1, decay = 0.15, vibrato = 0 }) {
    const { context } = out
    const voice = context.createOscillator()
    voice.type = type
    voice.frequency.setValueAtTime(glide[0][1], start)
    for (const [at, frequency] of glide.slice(1)) voice.frequency.linearRampToValueAtTime(frequency, start + at)
    const gain = context.createGain()
    envelope(gain.gain, start, { attack, peak, hold, decay })
    const end = start + attack + hold + decay + 0.05
    if (vibrato) {
        const wobble = context.createOscillator()
        wobble.frequency.value = 5.2
        const depth = context.createGain()
        depth.gain.value = vibrato
        wobble.connect(depth)
        depth.connect(voice.frequency)
        out.nodes.push(wobble, depth)
        wobble.start(start)
        wobble.stop(end)
    }
    if (formants) {
        for (const [frequency, q, level] of formants) {
            const band = context.createBiquadFilter()
            band.type = 'bandpass'
            band.frequency.value = frequency
            band.Q.value = q
            const mix = context.createGain()
            mix.gain.value = level
            voice.connect(band)
            band.connect(mix)
            mix.connect(gain)
            out.nodes.push(band, mix)
        }
    } else voice.connect(gain)
    gain.connect(out.input)
    out.nodes.push(voice, gain)
    voice.start(start)
    voice.stop(end)
}

const PENTATONIC = [1046.5, 1174.7, 1318.5, 1568, 1760, 2093, 2349.3]

const RECIPES = {
    // A fox's two or three short, hoarse yips.
    'fox-yip': (out, bus, t) => {
        const count = 2 + Math.floor(Math.random() * 2)
        let start = t
        for (let index = 0; index < count; index += 1) {
            const pitch = random(0.92, 1.08)
            voiced(out, start, { glide: [[0, 640 * pitch], [0.05, 1020 * pitch], [0.17, 560 * pitch]], formants: [[1400, 3, 1], [2700, 5, 0.45]],
                attack: 0.012, peak: 0.13, hold: 0.06, decay: 0.11 })
            noise(out, bus, { start, peak: 0.012, decay: 0.12, frequency: 2600, q: 1 })
            start += random(0.34, 0.48)
        }
        return start - t + 0.5
    },
    // A whale far off: a slow moan that rises, falls and rises again.
    'whale-song': (out, bus, t) => {
        const lift = random(0.9, 1.1)
        const glide = [[0, 150 * lift], [1.3, 235 * lift], [2.4, 205 * lift], [3.5, 290 * lift], [5.2, 170 * lift]]
        voiced(out, t, { type: 'sine', glide, attack: 0.9, peak: 0.07, hold: 3.6, decay: 1.6, vibrato: 3 })
        voiced(out, t + 0.05, { type: 'triangle', glide: glide.map(([at, frequency]) => [at, frequency * 2.01]), attack: 1.1, peak: 0.018, hold: 3.2, decay: 1.6, vibrato: 6 })
        noise(out, bus, { color: 'brown', start: t, attack: 1.5, peak: 0.03, hold: 2.5, decay: 2, filter: 'lowpass', frequency: 220 })
        return 6.4
    },
    // A heron's harsh, low "fraank".
    'heron-call': (out, bus, t) => {
        voiced(out, t, { glide: [[0, 290], [0.1, 310], [0.42, 215]], formants: [[850, 4, 1], [1650, 6, 0.6], [2600, 8, 0.25]], attack: 0.03, peak: 0.12, hold: 0.24, decay: 0.2 })
        noise(out, bus, { start: t, attack: 0.03, peak: 0.02, hold: 0.25, decay: 0.2, frequency: 1300, q: 1.5 })
        return 1
    },
    // Big soft wingbeats, slowing as the bird settles.
    wingbeats: (out, bus, t) => {
        let start = t
        for (let index = 0; index < 5; index += 1) {
            noise(out, bus, { color: 'pink', start, attack: 0.05, peak: 0.07 - index * 0.008, decay: 0.16, filter: 'lowpass', frequency: 700, to: 300, sweep: 0.2 })
            start += 0.24 + index * 0.05
        }
        return start - t + 0.4
    },
    // Steam escaping a pipe joint: a puff, then a hiss that tails off.
    'steam-hiss': (out, bus, t) => {
        tone(out, { frequency: 140, to: 70, glide: 0.15, start: t, peak: 0.05, decay: 0.2 })
        noise(out, bus, { start: t, attack: 0.04, peak: 0.075, hold: 1.4, decay: 1.8, filter: 'highpass', frequency: 2600, to: 4200, sweep: 3, q: 0.6 })
        noise(out, bus, { color: 'pink', start: t, attack: 0.05, peak: 0.04, hold: 0.8, decay: 1.4, frequency: 1100, q: 0.7 })
        return 3.6
    },
    // A tawny owl's call: a long hoot, a pause, then a quavering one.
    'owl-hoot': (out, bus, t) => {
        const hoot = (start, length, from, to, peak) => {
            voiced(out, start, { type: 'sine', glide: [[0, from], [length * 0.3, from * 1.02], [length, to]], attack: 0.07, peak, hold: length * 0.6, decay: length * 0.4 + 0.1 })
            noise(out, bus, { start, attack: 0.06, peak: peak * 0.12, hold: length * 0.5, decay: 0.2, filter: 'lowpass', frequency: 900 })
        }
        hoot(t, 0.42, 410, 372, 0.07)
        hoot(t + 1.4, 0.12, 380, 360, 0.04)
        hoot(t + 1.62, 0.12, 395, 370, 0.045)
        hoot(t + 1.86, 0.7, 405, 360, 0.065)
        return 3.2
    },
    // A gust of wind through trees: a rising, falling hush with leaves in it.
    'wind-gust': (out, bus, t) => {
        noise(out, bus, { color: 'pink', start: t, attack: 1.4, peak: 0.1, hold: 1.2, decay: 2.4, frequency: 380, to: 1300, sweep: 2.6, q: 0.6 })
        noise(out, bus, { color: 'pink', start: t + 0.4, attack: 1.2, peak: 0.05, hold: 1, decay: 2.2, filter: 'highpass', frequency: 2200 })
        for (let index = 0; index < 28; index += 1) {
            noise(out, bus, { start: t + 0.6 + random(0, 3.8), peak: random(0.01, 0.03), decay: random(0.01, 0.03), filter: 'highpass', frequency: random(2500, 5200) })
        }
        return 5.6
    },
    // The lava heaving: a deep swell with gouts bursting at the surface.
    'lava-surge': (out, bus, t) => {
        noise(out, bus, { color: 'brown', start: t, attack: 1.6, peak: 0.26, hold: 1.8, decay: 2.6, filter: 'lowpass', frequency: 150 })
        for (let index = 0; index < 11; index += 1) {
            tone(out, { frequency: random(48, 80), to: random(130, 200), glide: 0.12, start: t + random(0.4, 5), attack: 0.01, peak: random(0.06, 0.11), decay: 0.18 })
        }
        return 6.6
    },
    // A rocket engine on the test stand, heard through rock (overlapped).
    'rocket-rumble': (out, bus, t) => {
        noise(out, bus, { color: 'brown', start: t, attack: 1.5, peak: 0.28, hold: 3, decay: 2.4, filter: 'lowpass', frequency: 120 })
        noise(out, bus, { color: 'pink', start: t, attack: 1.5, peak: 0.05, hold: 3, decay: 2.4, frequency: 520, q: 0.5 })
        for (let index = 0; index < 36; index += 1) {
            noise(out, bus, { start: t + random(0.3, 6), peak: random(0.01, 0.035), decay: random(0.01, 0.03), filter: 'highpass', frequency: random(900, 2400) })
        }
        return 7.2
    },
    'rocket-ignite': (out, bus, t) => {
        tone(out, { frequency: 80, to: 38, glide: 0.5, start: t, peak: 0.22, decay: 0.7 })
        noise(out, bus, { color: 'pink', start: t, attack: 0.04, peak: 0.14, decay: 1.4, filter: 'lowpass', frequency: 2200, to: 360, sweep: 1.2 })
        return 1.8
    },
    // A cage lift's latch and brake: a dull clank with a ring.
    'lift-clank': (out, bus, t) => {
        noise(out, bus, { start: t, peak: 0.12, decay: 0.04, frequency: 1700, q: 1.8 })
        strike(out, t, 196, [[1, 1, 0.5], [2.71, 0.5, 0.32], [5.18, 0.28, 0.16]], 0.07)
        tone(out, { frequency: 90, to: 60, glide: 0.08, start: t, peak: 0.06, decay: 0.12 })
        return 1
    },
    // Its motor, winding.
    'lift-hum': (out, bus, t) => {
        tone(out, { type: 'sawtooth', frequency: 78, to: 92, glide: 1.2, start: t, attack: 0.5, peak: 0.04, hold: 4.6, decay: 0.8, filter: { frequency: 380 } })
        tone(out, { frequency: 184, start: t, attack: 0.5, peak: 0.012, hold: 4.6, decay: 0.8 })
        noise(out, bus, { color: 'pink', start: t, attack: 0.5, peak: 0.015, hold: 4.6, decay: 0.8, frequency: 1600, q: 2 })
        return 6.5
    },
    // Sunlight breaking through the water: slow glassy tones.
    shimmer: (out, bus, t) => {
        for (let index = 0; index < 7; index += 1) {
            tone(out, { frequency: pick(PENTATONIC) * 1.5, start: t + index * random(0.35, 0.6), attack: 0.4, peak: 0.016, decay: 2.4 })
        }
        return 6.6
    },
    // Plankton lighting up: tiny scattered plinks.
    twinkle: (out, bus, t) => {
        for (let index = 0; index < 14; index += 1) {
            strike(out, t + random(0, 4.5), pick(PENTATONIC) * 2, [[1, 1, 0.5], [2.76, 0.2, 0.2]], 0.014)
        }
        return 5.5
    },
    // A dry twig breaking underfoot.
    'twig-snap': (out, bus, t) => {
        noise(out, bus, { start: t, peak: 0.16, decay: 0.012, filter: 'highpass', frequency: 1900 })
        noise(out, bus, { start: t + 0.025, peak: 0.07, decay: 0.05, frequency: 950, q: 1.4 })
        return 0.4
    },
    // A passing shower on leaves (overlapped for longer).
    'rain-patter': (out, bus, t) => {
        noise(out, bus, { color: 'pink', start: t, attack: 1.4, peak: 0.06, hold: 3.2, decay: 2.2, filter: 'highpass', frequency: 1400 })
        for (let index = 0; index < 80; index += 1) {
            noise(out, bus, { start: t + random(0.3, 6.4), peak: random(0.008, 0.028), decay: random(0.006, 0.02), filter: 'highpass', frequency: random(2600, 6000) })
        }
        return 7.2
    },
    // A school of fish turning together: a soft rush of water, swelling and
    // swirling round, with a flutter of fins in it.
    'school-rush': (out, bus, t) => {
        noise(out, bus, { color: 'pink', start: t, attack: 1.4, peak: 0.12, hold: 1.6, decay: 2.4, frequency: 520, to: 1100, sweep: 2.8, q: 0.7 })
        noise(out, bus, { color: 'pink', start: t + 0.8, attack: 1, peak: 0.06, hold: 1.2, decay: 2, frequency: 1500, to: 800, sweep: 2.5, q: 1.1 })
        for (let index = 0; index < 18; index += 1) {
            noise(out, bus, { color: 'pink', start: t + 0.5 + random(0, 4), attack: 0.05, peak: random(0.008, 0.02), decay: 0.12, frequency: random(900, 2000), q: 2 })
        }
        return 6
    },
    // Paper lanterns catching the air: a soft breathy lift.
    'lantern-rise': (out, bus, t) => {
        noise(out, bus, { color: 'pink', start: t, attack: 0.6, peak: 0.05, hold: 0.6, decay: 1.6, frequency: 500, to: 1400, sweep: 1.8, q: 0.8 })
        for (let index = 0; index < 4; index += 1) strike(out, t + 0.4 + index * random(0.4, 0.7), pick(PENTATONIC), [[1, 1, 1.6], [2.76, 0.25, 0.6]], 0.02)
        return 4
    },
}

registerMuseumSounds({ recipes: RECIPES })

export const ROOM_AMBIENCE_SOUNDS = Object.keys(RECIPES)
