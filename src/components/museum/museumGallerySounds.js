import { registerMuseumSounds, museumSoundKit } from './museumSound'

// The main gallery's weather and happenings, generated like every other
// museum sound. Peaks stay at or under the existing one-shots: these are
// background details, heard rather than listened to.
const { tone, noise, envelope, loop, scheduler, random } = museumSoundKit

// The rain loop's two layers, so the driver can fade the shower in and out
// and bring the glass patter up under a skylight. One shower at a time.
const rain = { roof: null, glass: null, context: null }

function rattle(out, bus, t, count, spacing, peak) {
    let time = t
    for (let index = 0; index < count; index += 1) {
        const strength = peak * random(0.5, 1) * (1 - index / (count + 2))
        noise(out, bus, { start: time, peak: strength, decay: random(0.008, 0.016), frequency: random(1900, 2900), q: 4 })
        tone(out, { type: 'triangle', frequency: random(820, 1060), start: time, attack: 0.002, peak: strength * 0.22, decay: 0.03 })
        time += spacing * random(0.6, 1.4)
    }
}

function creak(out, t, { from = 44, to = 30, seconds = 0.9, peak = 0.05, frequency = 900 } = {}) {
    const { context } = out
    const oscillator = context.createOscillator()
    oscillator.type = 'sawtooth'
    oscillator.frequency.setValueAtTime(from, t)
    oscillator.frequency.linearRampToValueAtTime(to, t + seconds)
    const biquad = context.createBiquadFilter()
    biquad.type = 'bandpass'
    biquad.frequency.value = frequency
    biquad.Q.value = 8
    const gain = context.createGain()
    envelope(gain.gain, t, { attack: 0.1, peak, hold: seconds * 0.6, decay: seconds * 0.4 })
    oscillator.connect(biquad)
    biquad.connect(gain)
    gain.connect(out.input)
    out.nodes.push(oscillator, biquad, gain)
    oscillator.start(t)
    oscillator.stop(t + seconds + 0.6)
}

function step(out, bus, t, level) {
    // A heel on stone, far off: a soft knock with a little grit.
    noise(out, bus, { start: t, peak: 0.07 * level, decay: 0.04, filter: 'lowpass', frequency: 1500 })
    tone(out, { frequency: 170, to: 105, glide: 0.05, start: t, attack: 0.003, peak: 0.05 * level, decay: 0.07 })
    noise(out, bus, { start: t + 0.09, peak: 0.02 * level, decay: 0.03, frequency: 2600, q: 1.2 })
}

registerMuseumSounds({
    recipes: {
        // Wind swells against the roof; a skylight's frame creaks and its
        // glass rattles in its glazing bars.
        'gallery-gust': (out, bus, t) => {
            noise(out, bus, { color: 'pink', start: t, attack: 1, peak: 0.11, hold: 1.6, decay: 2.2, frequency: 320, to: 900, sweep: 1.6, q: 0.8 })
            noise(out, bus, { color: 'pink', start: t + 0.5, attack: 0.6, peak: 0.04, hold: 0.8, decay: 1.6, filter: 'highpass', frequency: 2400, q: 0.5 })
            creak(out, t + 0.9, { peak: 0.05 })
            rattle(out, bus, t + 1.1, 9, 0.06, 0.05)
            rattle(out, bus, t + 2.3, 5, 0.08, 0.035)
            return 5.2
        },
        // A pigeon's soft three-part coo.
        'gallery-coo': (out, bus, t) => {
            const notes = [[0, 340, 410, 0.24], [0.34, 420, 390, 0.46], [0.92, 370, 320, 0.34]]
            for (const [offset, from, to, length] of notes) {
                tone(out, { frequency: from, to, glide: length, start: t + offset, attack: 0.04, peak: 0.045, hold: length * 0.5, decay: length * 0.6, filter: { frequency: 900 } })
                tone(out, { frequency: from * 2, to: to * 2, glide: length, start: t + offset, attack: 0.05, peak: 0.008, hold: length * 0.4, decay: length * 0.5, filter: { frequency: 1400 } })
            }
            return 1.8
        },
        // Wings clapping as it lands or takes off.
        'gallery-flutter': (out, bus, t) => {
            let time = t
            for (let index = 0; index < 12; index += 1) {
                const level = 1 - index / 14
                noise(out, bus, { color: 'pink', start: time, attack: 0.006, peak: 0.24 * level, decay: 0.045, frequency: 1100, q: 0.7 })
                noise(out, bus, { start: time, peak: 0.07 * level, decay: 0.012, frequency: 3200, q: 1.5 })
                time += 0.075 + index * 0.006
            }
            return 1.6
        },
        // A transformer's soft buzz with a couple of crackles, as the lights stutter.
        'gallery-buzz': (out, bus, t) => {
            const { context } = out
            for (const [frequency, type, peak] of [[100, 'sawtooth', 0.016], [200, 'square', 0.006], [300, 'sawtooth', 0.004]]) {
                const oscillator = context.createOscillator()
                oscillator.type = type
                oscillator.frequency.value = frequency
                const biquad = context.createBiquadFilter()
                biquad.type = 'bandpass'
                biquad.frequency.value = 900
                biquad.Q.value = 0.8
                const gain = context.createGain()
                // Follows the first burst of dips, then fades.
                gain.gain.setValueAtTime(0.0001, t)
                gain.gain.exponentialRampToValueAtTime(peak, t + 0.05)
                gain.gain.setValueAtTime(peak, t + 0.6)
                gain.gain.exponentialRampToValueAtTime(peak * 0.3, t + 0.9)
                gain.gain.setValueAtTime(peak * 0.3, t + 3)
                gain.gain.exponentialRampToValueAtTime(peak, t + 3.1)
                gain.gain.setValueAtTime(peak, t + 3.7)
                gain.gain.exponentialRampToValueAtTime(0.0001, t + 4.4)
                oscillator.connect(biquad)
                biquad.connect(gain)
                gain.connect(out.input)
                out.nodes.push(oscillator, biquad, gain)
                oscillator.start(t)
                oscillator.stop(t + 4.5)
            }
            for (const offset of [0.06, 0.4, 3.12, 3.55]) {
                noise(out, bus, { start: t + offset, peak: 0.05, decay: 0.02, filter: 'highpass', frequency: 3000 })
            }
            return 4.8
        },
        // Someone unseen walks away down a stone corridor.
        'gallery-steps': (out, bus, t) => {
            const pace = random(0.5, 0.58)
            for (let index = 0; index < 10; index += 1) {
                step(out, bus, t + index * pace + random(-0.02, 0.02), 1 - index * 0.06)
            }
            return 10 * pace + 0.8
        },
        // A heavy door swings shut somewhere: a thump, then the latch.
        'gallery-door': (out, bus, t) => {
            tone(out, { frequency: 72, to: 44, glide: 0.25, start: t, attack: 0.004, peak: 0.16, decay: 0.4 })
            noise(out, bus, { color: 'brown', start: t, peak: 0.16, decay: 0.32, filter: 'lowpass', frequency: 360 })
            noise(out, bus, { start: t + 0.09, peak: 0.05, decay: 0.014, frequency: 2400, q: 2 })
            tone(out, { type: 'triangle', frequency: 1450, start: t + 0.09, attack: 0.002, peak: 0.01, decay: 0.03 })
            return 2.2
        },
    },
    emitters: {
        // Rain on the roof (muffled, everywhere) and on skylight glass (a
        // brighter patter, brought up under a skylight), plus the odd drip.
        'gallery-rain': (bus, gain) => {
            const { context } = bus
            const roof = context.createGain()
            const glass = context.createGain()
            roof.gain.value = 0.0001
            glass.gain.value = 0.0001
            roof.connect(gain)
            glass.connect(gain)
            const nodes = [
                roof, glass,
                ...loop(bus, roof, { color: 'brown', frequency: 480, gain: 0.075, lfo: [{ rate: 0.07, depth: 0.25 }] }),
                ...loop(bus, roof, { color: 'pink', filter: 'bandpass', frequency: 1200, q: 0.5, gain: 0.024, lfo: [{ rate: 0.13, depth: 0.3 }] }),
                ...loop(bus, glass, { color: 'white', filter: 'bandpass', frequency: 3400, q: 0.7, gain: 0.022, lfo: [{ rate: 0.4, depth: 0.3 }] }),
            ]
            const bed = { stopped: false, gain: glass }
            const timers = scheduler(bus, bed, [
                { every: [0.05, 0.3], play: (out, b, time) => {
                    const frequency = random(2200, 4200)
                    tone(out, { frequency, to: frequency * 1.3, glide: 0.02, start: time, attack: 0.002, peak: random(0.004, 0.012), decay: 0.03 })
                } },
            ])
            rain.roof = roof
            rain.glass = glass
            rain.context = context
            return { nodes, timers, bed }
        },
    },
})

// Fade the shower: `level` 0..1 overall, `glass` 0..1 how much of the
// skylight patter is heard (the visitor under or near a skylight).
export function setGalleryRainMix(level, glass) {
    if (!rain.context) return
    const now = rain.context.currentTime
    rain.roof?.gain.setTargetAtTime(Math.max(0.0001, level * (1 - glass * 0.35)), now, 0.6)
    rain.glass?.gain.setTargetAtTime(Math.max(0.0001, level * glass), now, 0.6)
}

export function releaseGalleryRain() {
    rain.roof = rain.glass = rain.context = null
}
