import { museumSoundKit, registerMuseumSounds } from '../../museumSound'

// The sounds of the Aurora, Starship, Drive-In and Rooftop rooms' happenings,
// generated like the rest: far-off things (a plane, a siren, thunder, a
// howl) are soft and wet, with long tails into the reverb. Registered once,
// when the first of those rooms loads.

const { tone, noise, strike, envelope, loop, random } = museumSoundKit

// A noise source whose gain swells and falls over `seconds`, with an optional
// flutter (a rotor's chop, a bird's wings) of `rate` Hz on its level.
function band(out, bus, { start, seconds, color = 'pink', filter = 'lowpass', frequency, to = null, q = 0.7, peak, attack = 0.3, decay = 0.6, rate = 0, depth = 0.8 }) {
    const { context } = out
    const source = context.createBufferSource()
    source.buffer = bus.noise[color]
    source.loop = true
    const biquad = context.createBiquadFilter()
    biquad.type = filter
    biquad.Q.value = q
    biquad.frequency.setValueAtTime(frequency, start)
    if (to) biquad.frequency.exponentialRampToValueAtTime(to, start + seconds)
    const gain = context.createGain()
    envelope(gain.gain, start, { attack, peak, hold: Math.max(0, seconds - attack - decay), decay })
    source.connect(biquad)
    let tail = biquad
    if (rate) {
        const chop = context.createGain()
        chop.gain.value = 1 - depth / 2
        const flutter = context.createOscillator()
        flutter.frequency.value = rate
        const amount = context.createGain()
        amount.gain.value = depth / 2
        flutter.connect(amount)
        amount.connect(chop.gain)
        biquad.connect(chop)
        tail = chop
        flutter.start(start)
        flutter.stop(start + seconds + 0.1)
        out.nodes.push(chop, flutter, amount)
    }
    tail.connect(gain)
    gain.connect(out.input)
    out.nodes.push(source, biquad, gain)
    source.start(start, Math.random() * 2)
    source.stop(start + seconds + 0.1)
}

// A voice gliding through `path` ([seconds, Hz] pairs) through a formant.
function voice(out, { start, path, peak, formant, q = 5, type = 'sawtooth', vibrato = 0 }) {
    const { context } = out
    const oscillator = context.createOscillator()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(path[0][1], start)
    for (const [at, frequency] of path.slice(1)) oscillator.frequency.linearRampToValueAtTime(frequency, start + at)
    const length = path[path.length - 1][0]
    if (vibrato) {
        const wobble = context.createOscillator()
        wobble.frequency.value = 5.2
        const amount = context.createGain()
        amount.gain.value = vibrato
        wobble.connect(amount)
        amount.connect(oscillator.frequency)
        wobble.start(start)
        wobble.stop(start + length + 0.1)
        out.nodes.push(wobble, amount)
    }
    const filter = context.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = formant
    filter.Q.value = q
    const gain = context.createGain()
    envelope(gain.gain, start, { attack: length * 0.25, peak, hold: length * 0.35, decay: length * 0.4 })
    oscillator.connect(filter)
    filter.connect(gain)
    gain.connect(out.input)
    out.nodes.push(oscillator, filter, gain)
    oscillator.start(start)
    oscillator.stop(start + length + 0.1)
}

const RECIPES = {
    // A jet high overhead: a broad roar that swells and slides down as it passes.
    'room-plane': (out, bus, t) => {
        band(out, bus, { start: t, seconds: 7.6, color: 'pink', frequency: 520, to: 240, q: 0.6, peak: 0.05, attack: 3, decay: 3.4 })
        band(out, bus, { start: t, seconds: 7.6, color: 'brown', frequency: 160, peak: 0.08, attack: 3.4, decay: 3.2 })
        return 7.8
    },
    // A helicopter's blades chopping the air, coming and going.
    'room-helicopter': (out, bus, t) => {
        band(out, bus, { start: t, seconds: 7.6, color: 'brown', frequency: 420, peak: 0.16, attack: 2.6, decay: 3, rate: 12.5, depth: 0.9 })
        band(out, bus, { start: t, seconds: 7.6, color: 'pink', frequency: 1500, q: 0.8, filter: 'bandpass', peak: 0.02, attack: 2.6, decay: 3, rate: 25, depth: 0.6 })
        return 7.8
    },
    // A siren streets away: two slow wails, muffled by the distance.
    'room-siren': (out, bus, t) => {
        const { context } = out
        const oscillator = context.createOscillator()
        oscillator.type = 'triangle'
        oscillator.frequency.setValueAtTime(620, t)
        for (let cycle = 0; cycle < 3; cycle += 1) {
            oscillator.frequency.linearRampToValueAtTime(940, t + cycle * 2.4 + 1.1)
            oscillator.frequency.linearRampToValueAtTime(620, t + cycle * 2.4 + 2.4)
        }
        const filter = context.createBiquadFilter()
        filter.type = 'lowpass'
        filter.frequency.value = 1400
        const gain = context.createGain()
        envelope(gain.gain, t, { attack: 1.6, peak: 0.022, hold: 3.6, decay: 2 })
        oscillator.connect(filter)
        filter.connect(gain)
        gain.connect(out.input)
        out.nodes.push(oscillator, filter, gain)
        oscillator.start(t)
        oscillator.stop(t + 7.4)
        return 7.6
    },
    // The street far below: traffic swelling, a horn or two.
    'room-traffic': (out, bus, t) => {
        band(out, bus, { start: t, seconds: 6.5, color: 'brown', frequency: 340, peak: 0.12, attack: 2.2, decay: 3 })
        for (const at of [1.8, 2.15]) {
            tone(out, { type: 'square', frequency: 392, start: t + at + random(0, 0.3), attack: 0.02, peak: 0.006, hold: 0.16, decay: 0.08, filter: { frequency: 900 } })
        }
        return 7
    },
    // Thunder rolling over the city: a crack, then a long low rumble.
    'room-thunder': (out, bus, t) => {
        noise(out, bus, { color: 'brown', start: t, attack: 0.02, peak: 0.18, decay: 0.6, filter: 'lowpass', frequency: 900, to: 200, sweep: 0.5 })
        band(out, bus, { start: t + 0.2, seconds: 7, color: 'brown', frequency: 150, to: 70, peak: 0.42, attack: 0.5, decay: 5, rate: 1.7, depth: 0.5 })
        return 7.6
    },
    // Wings: a pigeon (or three) clattering up or settling down.
    'room-wings': (out, bus, t) => {
        band(out, bus, { start: t, seconds: 1.1, color: 'pink', filter: 'bandpass', frequency: 1100, q: 0.9, peak: 0.09, attack: 0.05, decay: 0.6, rate: 14, depth: 1 })
        band(out, bus, { start: t + 0.25, seconds: 0.8, color: 'pink', filter: 'bandpass', frequency: 1500, q: 0.9, peak: 0.05, attack: 0.05, decay: 0.5, rate: 17, depth: 1 })
        return 1.6
    },
    // A pigeon's soft, throaty coo.
    'room-coo': (out, bus, t) => {
        for (const [at, from, to, length] of [[0, 330, 380, 0.22], [0.3, 360, 300, 0.5]]) {
            tone(out, { frequency: from, to, glide: length, start: t + at, attack: 0.05, peak: 0.035, hold: length * 0.5, decay: length * 0.5, filter: { frequency: 700 } })
        }
        return 1.2
    },
    // Far across the tundra, a long howl and an answer from further off.
    'room-howl': (out, bus, t) => {
        voice(out, { start: t, path: [[0, 360], [0.5, 560], [2.0, 600], [3.0, 430]], peak: 0.05, formant: 700, q: 4, vibrato: 5 })
        voice(out, { start: t, path: [[0, 720], [0.5, 1120], [2.0, 1200], [3.0, 860]], peak: 0.012, formant: 1300, q: 6, vibrato: 9 })
        voice(out, { start: t + 3.6, path: [[0, 400], [0.6, 620], [1.8, 640], [2.6, 470]], peak: 0.02, formant: 760, q: 4, vibrato: 6 })
        return 6.8
    },
    // The aurora flaring: a high, glassy shimmer that rises and fades.
    'room-shimmer': (out, bus, t) => {
        for (const [frequency, delay] of [[1318.5, 0], [1975.5, 0.6], [2637, 1.2], [1568, 1.9]]) {
            tone(out, { frequency, start: t + delay, attack: 1.8, peak: 0.007, hold: 1.4, decay: 2.6 })
            tone(out, { frequency: frequency * 1.004, start: t + delay, attack: 2, peak: 0.005, hold: 1.2, decay: 2.6 })
        }
        return 7.6
    },
    // A shuttle's manoeuvring thrusters: soft hissing puffs over its drive's hum.
    'room-thrusters': (out, bus, t) => {
        tone(out, { type: 'sawtooth', frequency: 58, to: 74, glide: 5, start: t, attack: 1.5, peak: 0.03, hold: 2.4, decay: 2.2, filter: { frequency: 260 } })
        for (const at of [0.4, 1.3, 1.6, 3.1, 4.4]) {
            noise(out, bus, { color: 'pink', start: t + at, attack: 0.04, peak: 0.12, hold: 0.12, decay: 0.35, frequency: 900, to: 500, sweep: 0.4, q: 0.8 })
        }
        return 6.6
    },
    // The ship's announcement chime: three soft falling notes.
    'room-ship-chime': (out, bus, t) => {
        ;[1318.5, 1046.5, 784].forEach((frequency, index) => strike(out, t + index * 0.32, frequency, [[1, 1, 1.6], [2, 0.2, 0.6], [3, 0.06, 0.3]], 0.05))
        return 2.8
    },
    // Something vast sliding past the hull: a low swell felt more than heard.
    'room-swell': (out, bus, t) => {
        tone(out, { frequency: 46, to: 38, glide: 7, start: t, attack: 3, peak: 0.12, hold: 1.5, decay: 3 })
        band(out, bus, { start: t, seconds: 7.4, color: 'brown', frequency: 220, peak: 0.08, attack: 3, decay: 3.4 })
        return 7.6
    },
    // An old car rolling in on gravel: the engine's burble and the tyres' crunch.
    'room-car': (out, bus, t) => {
        const { context } = out
        const engine = context.createOscillator()
        engine.type = 'sawtooth'
        engine.frequency.setValueAtTime(34, t)
        engine.frequency.linearRampToValueAtTime(40, t + 2.5)
        engine.frequency.linearRampToValueAtTime(30, t + 7)
        const filter = context.createBiquadFilter()
        filter.type = 'lowpass'
        filter.frequency.value = 220
        const gain = context.createGain()
        envelope(gain.gain, t, { attack: 1.2, peak: 0.08, hold: 3.6, decay: 2.4 })
        engine.connect(filter)
        filter.connect(gain)
        gain.connect(out.input)
        out.nodes.push(engine, filter, gain)
        engine.start(t)
        engine.stop(t + 7.4)
        band(out, bus, { start: t, seconds: 7, color: 'brown', filter: 'bandpass', frequency: 900, q: 0.6, peak: 0.05, attack: 1.5, decay: 2.5 })
        for (let index = 0; index < 30; index += 1) {
            noise(out, bus, { start: t + random(0.5, 6), peak: random(0.01, 0.03), decay: random(0.008, 0.02), filter: 'highpass', frequency: random(1800, 3600) })
        }
        return 7.6
    },
    // The projector stumbling: the film chattering in the gate, then catching.
    'room-projector-hiccup': (out, bus, t) => {
        for (let index = 0; index < 22; index += 1) {
            noise(out, bus, { start: t + index * 0.055 + random(0, 0.01), peak: random(0.05, 0.1), decay: 0.012, frequency: random(1600, 2600), q: 1.4 })
        }
        tone(out, { type: 'sawtooth', frequency: 96, to: 70, glide: 0.6, start: t, attack: 0.02, peak: 0.02, hold: 0.6, decay: 0.4, filter: { frequency: 400 } })
        return 2
    },
    // A firework: a thump, the burst's boom, and a crackle as it falls.
    'room-firework': (out, bus, t) => {
        tone(out, { frequency: 90, to: 40, glide: 0.4, start: t, attack: 0.004, peak: 0.22, decay: 0.5 })
        noise(out, bus, { color: 'brown', start: t, attack: 0.004, peak: 0.3, decay: 0.9, filter: 'lowpass', frequency: 700, to: 160, sweep: 0.8 })
        for (let index = 0; index < 24; index += 1) {
            noise(out, bus, { start: t + random(0.3, 2.2), peak: random(0.02, 0.06), decay: random(0.006, 0.02), filter: 'highpass', frequency: random(2200, 5000) })
        }
        return 3
    },
    // A rocket climbing before it bursts: a thin rising whistle.
    'room-firework-launch': (out, bus, t) => {
        tone(out, { frequency: 700, to: 2300, glide: 1.1, start: t, attack: 0.1, peak: 0.008, hold: 0.8, decay: 0.3 })
        noise(out, bus, { color: 'pink', start: t, attack: 0.05, peak: 0.04, decay: 0.8, frequency: 1600, q: 1 })
        return 1.6
    },
}

// Loops for the long ones (they last longer than a one-shot may).
const EMITTERS = {
    // A downpour on the roof: a heavy hiss over the patter, swelling in slowly.
    'room-downpour': (bus, gain) => {
        const { context } = bus
        const swellGain = context.createGain()
        swellGain.gain.value = 0.0001
        swellGain.gain.setTargetAtTime(1, context.currentTime, 2.5)
        swellGain.connect(gain)
        const nodes = [
            ...loop(bus, swellGain, { color: 'pink', filter: 'highpass', frequency: 1100, gain: 0.2, lfo: [{ rate: 0.13, depth: 0.25 }] }),
            ...loop(bus, swellGain, { color: 'white', filter: 'bandpass', frequency: 3600, q: 0.6, gain: 0.05, lfo: [{ rate: 0.4, depth: 0.3 }] }),
            ...loop(bus, swellGain, { color: 'brown', frequency: 420, gain: 0.08 }),
            swellGain,
        ]
        return { nodes, timers: [] }
    },
    // Blowing snow: wind rising and falling over the plain.
    'room-gust': (bus, gain) => {
        const { context } = bus
        const swellGain = context.createGain()
        swellGain.gain.value = 0.0001
        swellGain.gain.setTargetAtTime(1, context.currentTime, 2)
        swellGain.connect(gain)
        const nodes = [
            ...loop(bus, swellGain, { color: 'pink', filter: 'bandpass', frequency: 700, q: 1.1, gain: 0.16, lfo: [{ rate: 0.21, depth: 0.6 }, { rate: 0.07, depth: 0.3 }] }),
            ...loop(bus, swellGain, { color: 'white', filter: 'highpass', frequency: 3200, gain: 0.02, lfo: [{ rate: 0.33, depth: 0.5 }] }),
            swellGain,
        ]
        return { nodes, timers: [] }
    },
}

registerMuseumSounds({ recipes: RECIPES, emitters: EMITTERS })

export const ROOM_SOUNDS = Object.freeze(Object.keys(RECIPES))
