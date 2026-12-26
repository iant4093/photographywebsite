import { museumFootstepAudio } from './museumFootstepAudio'

// Room sound, all of it generated: no audio files to download. Three parts
// share the footsteps' audio context (unlocked by the visitor's first key or
// tap), through one "Room sound" level and one hall reverb:
//   - beds: the background of each world (a soft generative score in the
//     gallery, wind and birds in the forest, rain on the rooftop), started
//     and cross-faded by <MuseumSoundscape kind="…" />;
//   - emitters: loops that live somewhere (a campfire, a stream) and get
//     louder as the visitor walks up to them (useMuseumSoundEmitter);
//   - one-shots: what an interaction sounds like (playMuseumSound).
// Nothing here runs per frame except an emitter's distance gain.

let level = 0.6
let latestBus = null
const buses = new WeakMap()
const listener = { x: 0, y: 1.7, z: 0, rightX: 1, rightZ: 0 }

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

export function setMuseumSoundLevel(value) {
    level = clamp(Number(value) || 0, 0, 1)
    if (latestBus) latestBus.master.gain.setTargetAtTime(level, latestBus.context.currentTime, 0.08)
}

export function setMuseumListener(camera) {
    listener.x = camera.position.x
    listener.y = camera.position.y
    listener.z = camera.position.z
    // The camera's right vector, flattened: what "left" and "right" mean.
    const e = camera.matrixWorld.elements
    const length = Math.hypot(e[0], e[2]) || 1
    listener.rightX = e[0] / length
    listener.rightZ = e[2] / length
}

function seededNoise(context, seconds, color, seed) {
    const length = Math.round(context.sampleRate * seconds)
    const buffer = context.createBuffer(1, length, context.sampleRate)
    const data = buffer.getChannelData(0)
    let state = seed
    let b0 = 0, b1 = 0, b2 = 0, brown = 0
    for (let index = 0; index < length; index += 1) {
        state = (state * 16807) % 2147483647
        const white = (state / 2147483647) * 2 - 1
        if (color === 'brown') {
            brown = (brown + 0.02 * white) / 1.02
            data[index] = brown * 3.2
        } else if (color === 'pink') {
            b0 = 0.99765 * b0 + white * 0.099046
            b1 = 0.963 * b1 + white * 0.2965164
            b2 = 0.57 * b2 + white * 1.0526913
            data[index] = (b0 + b1 + b2 + white * 0.1848) * 0.16
        } else {
            data[index] = white * 0.5
        }
    }
    // Fade the seam so a looped buffer never clicks.
    const fade = Math.min(length >> 3, Math.round(context.sampleRate * 0.05))
    for (let index = 0; index < fade; index += 1) {
        const weight = index / fade
        data[length - fade + index] = data[length - fade + index] * (1 - weight) + data[index] * weight
    }
    return buffer
}

function hallImpulse(context) {
    const length = Math.round(context.sampleRate * 2.4)
    const impulse = context.createBuffer(2, length, context.sampleRate)
    for (let channel = 0; channel < 2; channel += 1) {
        const data = impulse.getChannelData(channel)
        let state = 4111 + channel * 977
        for (let index = 0; index < length; index += 1) {
            state = (state * 16807) % 2147483647
            const progress = index / length
            data[index] = ((state / 2147483647) * 2 - 1) * Math.pow(1 - progress, 2.6) * 0.42
        }
    }
    return impulse
}

// The long sounds everything is mixed from, each some tens of milliseconds'
// work: `prepareMuseumSound` makes them one at a time while the start screen is
// up, and whatever it has not got to is made when first needed.
const PARTS = {
    impulse: hallImpulse,
    white: context => seededNoise(context, 2, 'white', 71),
    pink: context => seededNoise(context, 4, 'pink', 313),
    brown: context => seededNoise(context, 4, 'brown', 977),
}
const partsOf = new WeakMap()
function part(context, name) {
    if (!partsOf.has(context)) partsOf.set(context, {})
    return partsOf.get(context)[name] ??= PARTS[name](context)
}

// `later` runs a callback in an idle moment.
export function prepareMuseumSound(context, later) {
    const names = Object.keys(PARTS)
    const next = () => {
        if (context.state === 'closed') return
        part(context, names.shift())
        if (names.length) later(next)
    }
    later(next)
}

function busFor(context) {
    let bus = buses.get(context)
    if (bus) return bus
    const master = context.createGain()
    master.gain.value = level
    master.connect(context.destination)
    const reverb = context.createConvolver()
    reverb.buffer = part(context, 'impulse')
    const wet = context.createGain()
    wet.gain.value = 0.34
    reverb.connect(wet)
    wet.connect(master)
    bus = {
        context, master, reverb,
        noise: {
            white: part(context, 'white'),
            pink: part(context, 'pink'),
            brown: part(context, 'brown'),
        },
    }
    buses.set(context, bus)
    return bus
}

function currentBus() {
    const audio = museumFootstepAudio()
    if (!audio) return null
    latestBus = busFor(audio.context)
    return latestBus
}

export function museumSoundReady() {
    return Boolean(museumFootstepAudio())
}

// Gain and pan for a sound at `at` ([x, y, z]) heard from the listener.
function placement(at, reach = 14) {
    if (!at) return { gain: 1, pan: 0 }
    const dx = at[0] - listener.x
    const dy = (at[1] ?? listener.y) - listener.y
    const dz = at[2] - listener.z
    const distance = Math.hypot(dx, dy, dz)
    const near = 1.6
    const gain = distance <= near ? 1 : clamp(1 - (distance - near) / reach, 0, 1) ** 2
    const flat = Math.hypot(dx, dz) || 1
    const pan = clamp((dx * listener.rightX + dz * listener.rightZ) / flat, -1, 1) * clamp(distance / 2, 0, 0.8)
    return { gain, pan }
}

// A short-lived output for one sound: gain → pan → master, with a reverb
// send. Everything made through it is disconnected once it has finished.
function output(bus, { gain = 1, pan = 0, wet = 0.3, seconds = 2, destination = bus.master }) {
    const { context } = bus
    const input = context.createGain()
    input.gain.value = gain
    const panner = context.createStereoPanner?.()
    const send = context.createGain()
    send.gain.value = wet
    if (panner) {
        panner.pan.value = pan
        input.connect(panner)
        panner.connect(destination)
    } else {
        input.connect(destination)
    }
    input.connect(send)
    send.connect(bus.reverb)
    const nodes = [input, send, panner].filter(Boolean)
    window.setTimeout(() => nodes.forEach(node => node.disconnect()), (seconds + 0.5) * 1000)
    return { input, nodes, context }
}

function envelope(param, start, { attack = 0.005, peak = 0.2, decay = 1, hold = 0 }) {
    param.setValueAtTime(0.0001, start)
    param.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + attack)
    if (hold) param.setValueAtTime(Math.max(0.0002, peak), start + attack + hold)
    param.exponentialRampToValueAtTime(0.0001, start + attack + hold + decay)
}

function tone(out, { type = 'sine', frequency, start, attack, peak, decay, hold, to = null, glide = 0.1, filter = null }) {
    const { context } = out
    const oscillator = context.createOscillator()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(frequency, start)
    if (to) oscillator.frequency.exponentialRampToValueAtTime(to, start + glide)
    const gain = context.createGain()
    envelope(gain.gain, start, { attack, peak, decay, hold })
    let head = oscillator
    if (filter) {
        const biquad = context.createBiquadFilter()
        biquad.type = filter.type ?? 'lowpass'
        biquad.frequency.value = filter.frequency
        biquad.Q.value = filter.q ?? 0.7
        oscillator.connect(biquad)
        head = biquad
        out.nodes.push(biquad)
    }
    head.connect(gain)
    gain.connect(out.input)
    out.nodes.push(oscillator, gain)
    oscillator.start(start)
    oscillator.stop(start + (attack ?? 0.005) + (hold ?? 0) + (decay ?? 1) + 0.05)
}

function noise(out, bus, { color = 'white', start, attack = 0.003, peak = 0.2, decay = 0.3, hold = 0, filter = 'bandpass', frequency = 2000, q = 0.8, to = null, sweep = 0.3, rate = 1 }) {
    const { context } = out
    const source = context.createBufferSource()
    source.buffer = bus.noise[color]
    source.loop = true
    source.playbackRate.value = rate
    const biquad = context.createBiquadFilter()
    biquad.type = filter
    biquad.frequency.setValueAtTime(frequency, start)
    if (to) biquad.frequency.exponentialRampToValueAtTime(to, start + sweep)
    biquad.Q.value = q
    const gain = context.createGain()
    envelope(gain.gain, start, { attack, peak, decay, hold })
    source.connect(biquad)
    biquad.connect(gain)
    gain.connect(out.input)
    out.nodes.push(source, biquad, gain)
    // A random point in the loop, so repeats never sound identical.
    source.start(start, Math.random() * (source.buffer.duration - 0.1))
    source.stop(start + attack + hold + decay + 0.05)
}

// A struck bell or bar: inharmonic partials, each with its own decay.
function strike(out, start, frequency, partials, peak = 0.2) {
    for (const [ratio, amplitude, decay] of partials) {
        tone(out, { frequency: frequency * ratio, start, attack: 0.002, peak: peak * amplitude, decay })
    }
}

const PENTATONIC = [1568, 1760, 2093, 2349, 2637, 3136]
const random = (low, high) => low + Math.random() * (high - low)
const pick = list => list[Math.floor(Math.random() * list.length)]

const RECIPES = {
    'desk-bell': (out, bus, t) => {
        noise(out, bus, { start: t, peak: 0.08, decay: 0.03, frequency: 4200, q: 2 })
        strike(out, t, 1870, [[1, 1, 2.2], [2.32, 0.45, 1.3], [4.25, 0.25, 0.7], [6.63, 0.12, 0.4]], 0.16)
        return 2.6
    },
    gong: (out, bus, t) => {
        for (const [ratio, amplitude, decay, attack] of [[1, 1, 6, 0.02], [1.47, 0.6, 4.5, 0.12], [2.09, 0.45, 3.6, 0.2], [2.56, 0.3, 3, 0.3], [3.2, 0.22, 2.4, 0.35], [4.1, 0.14, 1.8, 0.4]]) {
            tone(out, { frequency: 96 * ratio, start: t, attack, peak: 0.16 * amplitude, decay })
        }
        noise(out, bus, { start: t, attack: 0.2, peak: 0.03, decay: 2.4, frequency: 2400, q: 0.6, color: 'pink' })
        return 6.5
    },
    'temple-bell': (out, bus, t) => {
        strike(out, t, 233, [[0.5, 0.7, 6], [1, 1, 4.5], [1.19, 0.5, 3.2], [1.56, 0.35, 2.4], [2, 0.3, 2], [2.51, 0.2, 1.4], [3.01, 0.12, 1]], 0.13)
        return 6.5
    },
    chime: (out, bus, t) => {
        for (let index = 0; index < 6; index += 1) {
            strike(out, t + index * random(0.12, 0.3), pick(PENTATONIC), [[1, 1, 1.8], [2.76, 0.3, 0.7], [5.4, 0.1, 0.3]], 0.05)
        }
        return 3.6
    },
    sparkle: (out, bus, t) => {
        ;[2093, 2637, 3136, 4186, 5274].forEach((frequency, index) =>
            strike(out, t + index * 0.07, frequency, [[1, 1, 1.1], [2.76, 0.25, 0.4]], 0.05))
        return 2
    },
    shutter: (out, bus, t) => {
        noise(out, bus, { start: t, peak: 0.25, decay: 0.025, frequency: 2600, q: 1.4 })
        noise(out, bus, { start: t + 0.065, peak: 0.32, decay: 0.035, frequency: 1900, q: 1.2 })
        tone(out, { type: 'triangle', frequency: 180, start: t + 0.06, peak: 0.05, decay: 0.05 })
        return 0.5
    },
    flash: (out, bus, t) => {
        tone(out, { frequency: 1800, to: 6200, glide: 0.55, start: t, attack: 0.05, peak: 0.018, hold: 0.45, decay: 0.08 })
        noise(out, bus, { start: t + 0.58, peak: 0.4, decay: 0.12, filter: 'lowpass', frequency: 3400, q: 0.5 })
        tone(out, { frequency: 140, to: 60, glide: 0.12, start: t + 0.58, peak: 0.16, decay: 0.16 })
        return 1.2
    },
    klaxon: (out, bus, t) => {
        for (let cycle = 0; cycle < 4; cycle += 1) {
            const start = t + cycle * 0.9
            tone(out, { type: 'sawtooth', frequency: 440, start, attack: 0.02, peak: 0.07, hold: 0.36, decay: 0.05, filter: { frequency: 1900 } })
            tone(out, { type: 'sawtooth', frequency: 349, start: start + 0.45, attack: 0.02, peak: 0.07, hold: 0.36, decay: 0.05, filter: { frequency: 1900 } })
        }
        return 4
    },
    hyperdrive: (out, bus, t) => {
        tone(out, { frequency: 70, to: 520, glide: 1.6, start: t, attack: 0.5, peak: 0.08, hold: 1.0, decay: 1.4, type: 'sawtooth', filter: { frequency: 900 } })
        noise(out, bus, { color: 'pink', start: t, attack: 1.2, peak: 0.24, hold: 0.4, decay: 2.2, frequency: 160, to: 4200, sweep: 1.6, q: 1.1 })
        tone(out, { frequency: 42, start: t + 0.6, attack: 0.6, peak: 0.16, hold: 0.8, decay: 2.2 })
        return 4.8
    },
    honk: (out, bus, t) => {
        for (const start of [t, t + 0.32]) {
            for (const frequency of [370, 466]) {
                tone(out, { type: 'square', frequency, start, attack: 0.01, peak: 0.05, hold: 0.18, decay: 0.06, filter: { frequency: 1500, q: 1.4 } })
            }
        }
        return 1
    },
    crackle: (out, bus, t) => {
        noise(out, bus, { color: 'brown', start: t, attack: 0.15, peak: 0.35, decay: 0.9, filter: 'lowpass', frequency: 380 })
        for (let index = 0; index < 26; index += 1) {
            noise(out, bus, { start: t + random(0, 1.8), peak: random(0.05, 0.22), decay: random(0.006, 0.03), filter: 'highpass', frequency: random(1200, 3200), q: 0.7 })
        }
        return 2.4
    },
    bubbles: (out, bus, t) => {
        for (let index = 0; index < 9; index += 1) {
            const frequency = random(320, 700)
            tone(out, { frequency, to: frequency * random(1.8, 2.6), glide: 0.06, start: t + random(0, 1.1), attack: 0.004, peak: 0.07, decay: 0.07 })
        }
        return 1.6
    },
    splash: (out, bus, t) => {
        noise(out, bus, { start: t, peak: 0.3, decay: 0.55, filter: 'lowpass', frequency: 3200, to: 500, sweep: 0.5 })
        for (let index = 0; index < 5; index += 1) {
            const frequency = random(500, 900)
            tone(out, { frequency, to: frequency * 2, glide: 0.05, start: t + random(0.05, 0.6), peak: 0.05, decay: 0.06 })
        }
        return 1.2
    },
    beeps: (out, bus, t) => {
        ;[880, 1175, 1568].forEach((frequency, index) =>
            tone(out, { type: 'square', frequency, start: t + index * 0.09, attack: 0.003, peak: 0.03, hold: 0.05, decay: 0.02, filter: { frequency: 3000 } }))
        return 0.6
    },
    'power-up': (out, bus, t) => {
        tone(out, { type: 'sawtooth', frequency: 55, to: 220, glide: 0.9, start: t, attack: 0.1, peak: 0.08, hold: 0.7, decay: 0.4, filter: { frequency: 700 } })
        tone(out, { frequency: 440, to: 1760, glide: 0.9, start: t, attack: 0.2, peak: 0.02, hold: 0.6, decay: 0.3 })
        return 1.6
    },
    'power-down': (out, bus, t) => {
        tone(out, { type: 'sawtooth', frequency: 220, to: 40, glide: 1, start: t, attack: 0.02, peak: 0.08, hold: 0.6, decay: 0.5, filter: { frequency: 700 } })
        return 1.3
    },
    click: (out, bus, t) => {
        noise(out, bus, { start: t, peak: 0.2, decay: 0.012, frequency: 2600, q: 1.5 })
        tone(out, { type: 'triangle', frequency: 1300, start: t, peak: 0.04, decay: 0.02 })
        return 0.2
    },
    creak: (out, bus, t) => {
        for (const [frequency, q] of [[760, 7], [1240, 9]]) {
            const { context } = out
            const oscillator = context.createOscillator()
            oscillator.type = 'sawtooth'
            oscillator.frequency.setValueAtTime(38, t)
            oscillator.frequency.linearRampToValueAtTime(19, t + 1)
            const biquad = context.createBiquadFilter()
            biquad.type = 'bandpass'
            biquad.frequency.value = frequency
            biquad.Q.value = q
            const gain = context.createGain()
            envelope(gain.gain, t, { attack: 0.08, peak: 0.16, hold: 0.7, decay: 0.3 })
            oscillator.connect(biquad); biquad.connect(gain); gain.connect(out.input)
            out.nodes.push(oscillator, biquad, gain)
            oscillator.start(t)
            oscillator.stop(t + 1.2)
        }
        return 1.4
    },
    chirp: (out, bus, t) => birdPhrase(out, t, 1),
    pop: (out, bus, t) => {
        for (let index = 0; index < 7; index += 1) {
            const start = t + random(0, 1.2)
            noise(out, bus, { start, peak: random(0.1, 0.25), decay: 0.02, frequency: random(900, 1600), q: 1.2 })
            tone(out, { frequency: random(300, 500), to: 140, glide: 0.04, start, peak: 0.05, decay: 0.04 })
        }
        return 1.6
    },
    whoosh: (out, bus, t) => {
        noise(out, bus, { color: 'pink', start: t, attack: 0.25, peak: 0.28, decay: 0.6, frequency: 400, to: 2400, sweep: 0.5, q: 0.9 })
        return 1.1
    },
    thud: (out, bus, t) => {
        tone(out, { frequency: 110, to: 48, glide: 0.18, start: t, peak: 0.25, decay: 0.25 })
        noise(out, bus, { color: 'brown', start: t, peak: 0.25, decay: 0.18, filter: 'lowpass', frequency: 500 })
        return 0.6
    },
    rustle: (out, bus, t) => {
        noise(out, bus, { color: 'pink', start: t, attack: 0.07, peak: 0.07, hold: 0.08, decay: 0.3, frequency: 2600, q: 0.7 })
        for (let index = 0; index < 6; index += 1) {
            noise(out, bus, { start: t + random(0, 0.35), peak: random(0.02, 0.05), decay: 0.015, filter: 'highpass', frequency: random(2500, 5000) })
        }
        return 0.8
    },
    knock: (out, bus, t) => {
        // Knuckle on a small wooden box: a dull thump and a short body tone.
        noise(out, bus, { start: t, peak: 0.16, decay: 0.03, filter: 'lowpass', frequency: 1400 })
        tone(out, { frequency: 310, to: 240, glide: 0.06, start: t, attack: 0.002, peak: 0.12, decay: 0.09 })
        tone(out, { frequency: 760, start: t, attack: 0.002, peak: 0.03, decay: 0.04 })
        return 0.4
    },
    plip: (out, bus, t) => {
        // A pebble kissing water: a rising droplet over a little splash.
        noise(out, bus, { start: t, peak: 0.06, decay: 0.09, filter: 'lowpass', frequency: 2600, to: 900, sweep: 0.08 })
        tone(out, { frequency: 700, to: 1700, glide: 0.05, start: t + 0.01, attack: 0.003, peak: 0.07, decay: 0.06 })
        return 0.4
    },
    bamboo: (out, bus, t) => {
        // A hollow knock: two short resonant tones over a woody click.
        noise(out, bus, { start: t, peak: 0.18, decay: 0.02, frequency: 1800, q: 2 })
        tone(out, { frequency: 620, start: t, attack: 0.002, peak: 0.12, decay: 0.16 })
        tone(out, { frequency: 1460, start: t, attack: 0.002, peak: 0.05, decay: 0.08 })
        return 0.8
    },
    jingle: (out, bus, t) => {
        // Sleigh bells: a shake of small, bright, slightly detuned bells.
        for (let index = 0; index < 22; index += 1) {
            strike(out, t + random(0, 0.9) * (index / 22), random(3600, 5200), [[1, 1, random(0.15, 0.35)], [1.48, 0.4, 0.12]], 0.022)
        }
        return 1.6
    },
    purr: (out, bus, t) => {
        // Three breaths of purring: low rumble chopped at about 26 Hz.
        const { context } = out
        for (let breath = 0; breath < 3; breath += 1) {
            const start = t + breath * 1.05
            const source = context.createBufferSource()
            source.buffer = bus.noise.brown
            source.loop = true
            const biquad = context.createBiquadFilter()
            biquad.type = 'bandpass'
            biquad.frequency.value = breath % 2 ? 150 : 125
            biquad.Q.value = 1.2
            const chop = context.createGain()
            chop.gain.value = 0.5
            const flutter = context.createOscillator()
            flutter.frequency.value = breath % 2 ? 24 : 27
            const depth = context.createGain()
            depth.gain.value = 0.5
            flutter.connect(depth)
            depth.connect(chop.gain)
            const gain = context.createGain()
            envelope(gain.gain, start, { attack: 0.3, peak: 0.55, hold: 0.35, decay: 0.35 })
            source.connect(biquad); biquad.connect(chop); chop.connect(gain); gain.connect(out.input)
            out.nodes.push(source, biquad, chop, flutter, depth, gain)
            source.start(start, Math.random() * 2)
            flutter.start(start)
            source.stop(start + 1.05)
            flutter.stop(start + 1.05)
        }
        return 3.3
    },
    meow: (out, bus, t) => {
        // A voiced glide through two vowel formants ("mee-ow").
        const { context } = out
        const voice = context.createOscillator()
        voice.type = 'sawtooth'
        voice.frequency.setValueAtTime(560, t)
        voice.frequency.linearRampToValueAtTime(760, t + 0.18)
        voice.frequency.linearRampToValueAtTime(470, t + 0.62)
        const gain = context.createGain()
        envelope(gain.gain, t, { attack: 0.06, peak: 0.09, hold: 0.34, decay: 0.24 })
        for (const [from, middle, to, q, level] of [[620, 950, 700, 6, 1], [2300, 1700, 1100, 9, 0.6]]) {
            const formant = context.createBiquadFilter()
            formant.type = 'bandpass'
            formant.Q.value = q
            formant.frequency.setValueAtTime(from, t)
            formant.frequency.linearRampToValueAtTime(middle, t + 0.25)
            formant.frequency.linearRampToValueAtTime(to, t + 0.62)
            const mix = context.createGain()
            mix.gain.value = level
            voice.connect(formant); formant.connect(mix); mix.connect(gain)
            out.nodes.push(formant, mix)
        }
        gain.connect(out.input)
        out.nodes.push(voice, gain)
        voice.start(t)
        voice.stop(t + 0.75)
        return 1
    },
    'music-box': (out, bus, t) => {
        // An original little tune, plucked like a comb.
        const notes = [0, 4, 7, 12, 11, 7, 9, 7, 4, 5, 4, 2, 0, 7, 4, 0]
        notes.forEach((step, index) => {
            const frequency = 1046.5 * 2 ** (step / 12)
            strike(out, t + index * 0.24 + (index % 4 === 3 ? 0.06 : 0), frequency, [[1, 1, 1.4], [3, 0.2, 0.4], [5.1, 0.08, 0.2]], 0.045)
        })
        return 5.8
    },
}

function birdPhrase(out, t, intensity = 1) {
    const kind = Math.floor(Math.random() * 3)
    const base = random(2600, 4200)
    let time = t
    const count = kind === 2 ? 8 : 2 + Math.floor(Math.random() * 4)
    for (let index = 0; index < count; index += 1) {
        const length = kind === 2 ? 0.035 : random(0.06, 0.13)
        const from = kind === 0 ? base : base * random(0.9, 1.15)
        const to = kind === 0 ? base * random(1.25, 1.6) : kind === 1 ? base * random(0.6, 0.8) : from * 1.05
        tone(out, { frequency: from, to, glide: length, start: time, attack: 0.008, peak: 0.03 * intensity, hold: length * 0.5, decay: length * 0.6 })
        time += length + (kind === 2 ? 0.02 : random(0.04, 0.12))
    }
    return time - t + 0.4
}

// Plays a one-shot. `at` places it in the room; without it, it is "here".
export function playMuseumSound(name, { at = null, volume = 1, reach = 16, wet = 0.32 } = {}) {
    const bus = currentBus()
    const recipe = RECIPES[name]
    if (!bus || !recipe) return false
    const { gain, pan } = placement(at, reach)
    if (gain <= 0.001) return false
    const out = output(bus, { gain: gain * volume, pan, wet, seconds: 8 })
    recipe(out, bus, bus.context.currentTime + 0.01)
    return true
}

// ------------------------------------------------------------- beds

function loop(bus, destination, { color = 'brown', filter = 'lowpass', frequency = 300, q = 0.7, gain = 0.1, rate = 1, lfo = null }) {
    const { context } = bus
    const source = context.createBufferSource()
    source.buffer = bus.noise[color]
    source.loop = true
    source.playbackRate.value = rate
    const biquad = context.createBiquadFilter()
    biquad.type = filter
    biquad.frequency.value = frequency
    biquad.Q.value = q
    const amp = context.createGain()
    amp.gain.value = gain
    source.connect(biquad)
    biquad.connect(amp)
    amp.connect(destination)
    const nodes = [source, biquad, amp]
    // Slow swells: one or two low-frequency oscillators on the gain.
    for (const { rate: speed, depth } of lfo ?? []) {
        const oscillator = context.createOscillator()
        oscillator.frequency.value = speed
        const scale = context.createGain()
        scale.gain.value = gain * depth
        oscillator.connect(scale)
        scale.connect(amp.gain)
        oscillator.start()
        nodes.push(oscillator, scale)
    }
    source.start(0, Math.random() * 2)
    return nodes
}

function drone(bus, destination, { type = 'sine', frequency, gain, filter = 900, detune = 0 }) {
    const { context } = bus
    const oscillator = context.createOscillator()
    oscillator.type = type
    oscillator.frequency.value = frequency
    oscillator.detune.value = detune
    const biquad = context.createBiquadFilter()
    biquad.type = 'lowpass'
    biquad.frequency.value = filter
    const amp = context.createGain()
    amp.gain.value = gain
    oscillator.connect(biquad)
    biquad.connect(amp)
    amp.connect(destination)
    oscillator.start()
    return [oscillator, biquad, amp]
}

// Events a bed sprinkles over time: each returns how long until the next.
function scheduler(bus, bed, events) {
    const timers = []
    for (const { every: [low, high], play } of events) {
        const next = () => {
            if (bed.stopped) return
            // An emitter out of earshot keeps its rhythm but builds no sound.
            if (!bed.silent) {
                const at = random(-18, 18)
                const out = output(bus, { gain: 1, pan: clamp(at / 18, -0.9, 0.9), wet: 0.45, seconds: 8, destination: bed.gain })
                play(out, bus, bus.context.currentTime + 0.02)
            }
            timers.push(window.setTimeout(next, random(low, high) * 1000))
        }
        timers.push(window.setTimeout(next, random(low * 0.3, high * 0.6) * 1000))
    }
    return timers
}

const crickets = (out, bus, t, pitch = 4400) => {
    const pulses = 3 + Math.floor(Math.random() * 3)
    for (let index = 0; index < pulses; index += 1) {
        tone(out, { frequency: pitch, start: t + index * 0.045, attack: 0.004, peak: 0.012, hold: 0.012, decay: 0.012 })
    }
}

// The gallery's score: slow pads through a four-chord loop with the odd
// soft note on top, quiet enough to sit under conversation.
const CHORDS = [[146.8, 220, 277.2, 370], [123.5, 185, 246.9, 293.7], [98, 196, 246.9, 370], [110, 220, 277.2, 329.6]]
const MELODY = [587.3, 659.3, 740, 880, 987.8, 1174.7]

function galleryScore(bus, bed) {
    let chord = 0
    const timers = []
    const pad = () => {
        if (bed.stopped) return
        const t = bus.context.currentTime + 0.05
        const out = output(bus, { gain: 1, wet: 0.6, seconds: 14, destination: bed.gain })
        for (const frequency of CHORDS[chord % CHORDS.length]) {
            tone(out, { type: 'triangle', frequency, start: t, attack: 2.6, peak: 0.011, hold: 3.2, decay: 4.5, filter: { frequency: 700 } })
            tone(out, { frequency: frequency * 1.003, start: t, attack: 3, peak: 0.008, hold: 3, decay: 4.5 })
        }
        chord += 1
        timers.push(window.setTimeout(pad, 7600))
    }
    const note = () => {
        if (bed.stopped) return
        const t = bus.context.currentTime + 0.05
        const out = output(bus, { gain: 1, pan: random(-0.4, 0.4), wet: 0.75, seconds: 6, destination: bed.gain })
        strike(out, t, pick(MELODY), [[1, 1, 2.6], [2, 0.18, 1.2], [3, 0.06, 0.5]], 0.016)
        timers.push(window.setTimeout(note, random(2.2, 6) * 1000))
    }
    timers.push(window.setTimeout(pad, 200), window.setTimeout(note, 3000))
    return timers
}

const BEDS = {
    gallery: (bus, bed) => ({
        nodes: loop(bus, bed.gain, { color: 'brown', frequency: 200, gain: 0.05 }),
        timers: galleryScore(bus, bed),
    }),
    lair: (bus, bed) => ({
        nodes: [
            ...loop(bus, bed.gain, { color: 'brown', frequency: 90, gain: 0.16, lfo: [{ rate: 0.07, depth: 0.3 }] }),
            ...drone(bus, bed.gain, { type: 'sawtooth', frequency: 50, gain: 0.02, filter: 160 }),
            ...drone(bus, bed.gain, { type: 'sawtooth', frequency: 100.4, gain: 0.01, filter: 220 }),
        ],
        timers: scheduler(bus, bed, [
            { every: [0.5, 2.2], play: (out, _, t) => tone(out, { frequency: random(70, 110), to: random(150, 210), glide: 0.12, start: t, attack: 0.01, peak: 0.07, decay: 0.16 }) },
            { every: [12, 24], play: (out, b, t) => noise(out, b, { start: t, attack: 0.3, peak: 0.05, hold: 0.6, decay: 0.8, filter: 'highpass', frequency: 3000 }) },
        ]),
    }),
    reef: (bus, bed) => ({
        nodes: loop(bus, bed.gain, { color: 'brown', frequency: 320, gain: 0.12, lfo: [{ rate: 0.08, depth: 0.35 }, { rate: 0.031, depth: 0.2 }] }),
        timers: scheduler(bus, bed, [
            { every: [1, 4], play: (out, b, t) => RECIPES.bubbles(out, b, t) && null },
            { every: [24, 40], play: (out, _, t) => {
                tone(out, { frequency: 170, to: 330, glide: 1.4, start: t, attack: 0.6, peak: 0.022, hold: 1.2, decay: 1.2, filter: { frequency: 700 } })
                tone(out, { frequency: 330, to: 140, glide: 1.6, start: t + 2.2, attack: 0.3, peak: 0.018, hold: 0.8, decay: 1.6, filter: { frequency: 700 } })
            } },
        ]),
    }),
    forest: (bus, bed) => ({
        nodes: [
            ...loop(bus, bed.gain, { color: 'pink', filter: 'bandpass', frequency: 900, q: 0.5, gain: 0.08, lfo: [{ rate: 0.11, depth: 0.5 }, { rate: 0.043, depth: 0.3 }] }),
        ],
        timers: scheduler(bus, bed, [
            { every: [1.5, 5], play: (out, _, t) => birdPhrase(out, t, random(0.5, 1)) },
            { every: [18, 34], play: (out, b, t) => {
                for (let index = 0; index < 14; index += 1) noise(out, b, { start: t + index * 0.05, peak: 0.05, decay: 0.02, frequency: 1500, q: 3 })
            } },
        ]),
    }),
    zen: (bus, bed) => ({
        nodes: loop(bus, bed.gain, { color: 'pink', filter: 'bandpass', frequency: 600, q: 0.6, gain: 0.04, lfo: [{ rate: 0.09, depth: 0.5 }] }),
        timers: scheduler(bus, bed, [
            { every: [0.5, 1.4], play: (out, _, t) => crickets(out, null, t, 4400) },
            { every: [0.8, 2], play: (out, _, t) => crickets(out, null, t, 3900) },
            { every: [40, 70], play: (out, b, t) => RECIPES['temple-bell'](out, b, t) },
            { every: [14, 26], play: (out, b, t) => RECIPES.chime(out, b, t) },
        ]),
    }),
    'drive-in': (bus, bed) => ({
        nodes: [
            ...loop(bus, bed.gain, { color: 'brown', frequency: 380, gain: 0.07, lfo: [{ rate: 0.05, depth: 0.4 }] }),
            // The feature, heard faintly across the lot from the speaker posts.
            ...drone(bus, bed.gain, { type: 'sawtooth', frequency: 110, gain: 0.006, filter: 420 }),
            ...drone(bus, bed.gain, { type: 'sawtooth', frequency: 164.8, gain: 0.005, filter: 420, detune: 4 }),
        ],
        timers: scheduler(bus, bed, [
            { every: [0.6, 1.6], play: (out, _, t) => crickets(out, null, t, 3800) },
            { every: [9, 20], play: (out, b, t) => noise(out, b, { color: 'brown', start: t, attack: 1.2, peak: 0.08, hold: 0.5, decay: 2, filter: 'lowpass', frequency: 500 }) },
        ]),
    }),
    rooftop: (bus, bed) => ({
        nodes: [
            ...loop(bus, bed.gain, { color: 'pink', filter: 'highpass', frequency: 900, gain: 0.1, lfo: [{ rate: 0.06, depth: 0.15 }] }),
            ...loop(bus, bed.gain, { color: 'brown', frequency: 260, gain: 0.06, lfo: [{ rate: 0.04, depth: 0.4 }] }),
        ],
        timers: scheduler(bus, bed, [
            { every: [0.05, 0.25], play: (out, b, t) => noise(out, b, { start: t, peak: random(0.01, 0.04), decay: 0.015, filter: 'highpass', frequency: random(2500, 6000) }) },
            { every: [30, 60], play: (out, _, t) => {
                for (let index = 0; index < 4; index += 1) {
                    tone(out, { frequency: 720, to: 960, glide: 0.6, start: t + index * 1.2, attack: 0.2, peak: 0.006, hold: 0.3, decay: 0.4, filter: { frequency: 1200 } })
                }
            } },
            { every: [45, 90], play: (out, b, t) => noise(out, b, { color: 'brown', start: t, attack: 0.4, peak: 0.4, hold: 0.8, decay: 3, filter: 'lowpass', frequency: 140 }) },
        ]),
    }),
    aurora: (bus, bed) => ({
        nodes: [
            ...loop(bus, bed.gain, { color: 'pink', filter: 'bandpass', frequency: 520, q: 0.9, gain: 0.1, lfo: [{ rate: 0.13, depth: 0.6 }, { rate: 0.05, depth: 0.3 }] }),
        ],
        timers: scheduler(bus, bed, [
            { every: [20, 40], play: (out, _, t) => tone(out, { type: 'sawtooth', frequency: 62, to: 38, glide: 1.4, start: t, attack: 0.3, peak: 0.02, hold: 0.6, decay: 0.8, filter: { frequency: 300, q: 4 } }) },
        ]),
    }),
    starship: (bus, bed) => ({
        nodes: [
            ...drone(bus, bed.gain, { type: 'sawtooth', frequency: 41, gain: 0.035, filter: 240 }),
            ...drone(bus, bed.gain, { type: 'sawtooth', frequency: 41.6, gain: 0.03, filter: 240 }),
            ...drone(bus, bed.gain, { frequency: 82, gain: 0.03, filter: 400 }),
            ...loop(bus, bed.gain, { color: 'pink', filter: 'bandpass', frequency: 1300, q: 0.7, gain: 0.025 }),
        ],
        timers: scheduler(bus, bed, [
            { every: [3, 8], play: (out, _, t) => {
                const count = 2 + Math.floor(Math.random() * 4)
                for (let index = 0; index < count; index += 1) {
                    tone(out, { frequency: pick([1320, 1760, 2093, 2640]), start: t + index * 0.11, attack: 0.003, peak: 0.008, hold: 0.04, decay: 0.03 })
                }
            } },
        ]),
    }),
}
BEDS.wing = BEDS.gallery

let activeBed = null

function stopBed(bed) {
    if (!bed || bed.stopped) return
    bed.stopped = true
    bed.timers?.forEach(timer => window.clearTimeout(timer))
    const { context } = bed.bus
    bed.gain.gain.cancelScheduledValues(context.currentTime)
    bed.gain.gain.setTargetAtTime(0.0001, context.currentTime, 0.5)
    window.setTimeout(() => {
        for (const node of bed.nodes ?? []) {
            try { node.stop?.() } catch { /* already stopped */ }
            node.disconnect()
        }
        bed.gain.disconnect()
    }, 2600)
}

// Starts (or cross-fades to) the bed for `kind`; null fades it out.
export function setMuseumBed(kind) {
    if (activeBed?.kind === kind && !activeBed.stopped) return true
    stopBed(activeBed)
    activeBed = null
    const bus = currentBus()
    if (!bus || !kind || !BEDS[kind]) return !kind
    const gain = bus.context.createGain()
    gain.gain.value = 0.0001
    gain.connect(bus.master)
    const bed = { kind, bus, gain, stopped: false }
    Object.assign(bed, BEDS[kind](bus, bed))
    // Walking in, the room's sound swells a little, then settles.
    const now = bus.context.currentTime
    gain.gain.setTargetAtTime(1.35, now, 0.9)
    gain.gain.setTargetAtTime(1, now + 3.5, 2.2)
    activeBed = bed
    return true
}

// ------------------------------------------------------------- emitters

const EMITTERS = {
    fire: (bus, gain) => {
        const nodes = loop(bus, gain, { color: 'brown', frequency: 420, gain: 0.16, lfo: [{ rate: 0.7, depth: 0.25 }, { rate: 1.9, depth: 0.15 }] })
        const bed = { stopped: false, gain }
        const timers = scheduler(bus, bed, [
            { every: [0.03, 0.22], play: (out, b, t) => noise(out, b, { start: t, peak: random(0.04, 0.2), decay: random(0.005, 0.025), filter: 'highpass', frequency: random(1400, 3600) }) },
        ])
        return { nodes, timers, bed }
    },
    water: (bus, gain) => {
        const nodes = [
            ...loop(bus, gain, { color: 'white', filter: 'bandpass', frequency: 2400, q: 0.9, gain: 0.08, lfo: [{ rate: 3.1, depth: 0.25 }, { rate: 5.3, depth: 0.2 }] }),
            ...loop(bus, gain, { color: 'pink', filter: 'bandpass', frequency: 700, q: 0.7, gain: 0.07, lfo: [{ rate: 1.3, depth: 0.3 }] }),
        ]
        const bed = { stopped: false, gain }
        const timers = scheduler(bus, bed, [
            { every: [0.15, 0.6], play: (out, _, t) => {
                const frequency = random(900, 1800)
                tone(out, { frequency, to: frequency * 1.6, glide: 0.04, start: t, attack: 0.003, peak: 0.02, decay: 0.05 })
            } },
        ])
        return { nodes, timers, bed }
    },
    lava: (bus, gain) => {
        const nodes = loop(bus, gain, { color: 'brown', frequency: 160, gain: 0.18, lfo: [{ rate: 0.4, depth: 0.3 }] })
        const bed = { stopped: false, gain }
        const timers = scheduler(bus, bed, [
            { every: [0.2, 0.9], play: (out, _, t) => tone(out, { frequency: random(60, 100), to: random(140, 220), glide: 0.1, start: t, attack: 0.01, peak: 0.1, decay: 0.14 }) },
        ])
        return { nodes, timers, bed }
    },
    hum: (bus, gain) => ({
        nodes: [
            ...drone(bus, gain, { type: 'sawtooth', frequency: 120, gain: 0.012, filter: 600 }),
            ...drone(bus, gain, { type: 'sine', frequency: 240, gain: 0.006, filter: 1200 }),
        ],
        timers: [],
    }),
    projector: (bus, gain) => ({
        nodes: [
            ...loop(bus, gain, { color: 'pink', filter: 'bandpass', frequency: 1800, q: 1.4, gain: 0.08, lfo: [{ rate: 24, depth: 0.5 }] }),
            ...drone(bus, gain, { type: 'sawtooth', frequency: 96, gain: 0.01, filter: 400 }),
        ],
        timers: [],
    }),
}

// A looping sound at a place: louder as the listener walks up to it.
export function createMuseumEmitter(kind, position, reach = 10) {
    const emitter = { kind, position, reach, live: null, stopped: false }
    const start = () => {
        const bus = currentBus()
        if (!bus || !EMITTERS[kind]) return false
        const gain = bus.context.createGain()
        gain.gain.value = 0.0001
        const panner = bus.context.createStereoPanner?.()
        if (panner) { gain.connect(panner); panner.connect(bus.master) } else gain.connect(bus.master)
        const send = bus.context.createGain()
        send.gain.value = 0.25
        gain.connect(send)
        send.connect(bus.reverb)
        emitter.live = { bus, gain, panner, send, ...EMITTERS[kind](bus, gain) }
        return true
    }
    emitter.update = () => {
        if (emitter.stopped) return
        if (!emitter.live && !start()) return
        const { bus, gain, panner, bed } = emitter.live
        const { gain: level, pan } = placement(emitter.position, emitter.reach)
        if (bed) bed.silent = level <= 0
        gain.gain.setTargetAtTime(Math.max(0.0001, level), bus.context.currentTime, 0.25)
        panner?.pan.setTargetAtTime(pan, bus.context.currentTime, 0.25)
    }
    emitter.stop = () => {
        emitter.stopped = true
        const live = emitter.live
        if (!live) return
        if (live.bed) live.bed.stopped = true
        live.timers?.forEach(timer => window.clearTimeout(timer))
        live.gain.gain.setTargetAtTime(0.0001, live.bus.context.currentTime, 0.3)
        window.setTimeout(() => {
            for (const node of live.nodes ?? []) {
                try { node.stop?.() } catch { /* already stopped */ }
                node.disconnect()
            }
            live.gain.disconnect()
            live.panner?.disconnect()
            live.send.disconnect()
        }, 1500)
    }
    return emitter
}

// Rooms bring their own sounds: one-shots `(out, bus, t) => seconds` and
// emitters `(bus, gain) => ({ nodes, timers, bed? })`, written with the kit.
// Names must not clash with the built-in ones.
export function registerMuseumSounds({ recipes = {}, emitters = {} } = {}) {
    for (const [name, recipe] of Object.entries(recipes)) if (!RECIPES[name]) RECIPES[name] = recipe
    for (const [name, emitter] of Object.entries(emitters)) if (!EMITTERS[name]) EMITTERS[name] = emitter
}

export const museumSoundKit = Object.freeze({ tone, noise, strike, envelope, loop, drone, scheduler, output, random, pick, clamp })

// For the offline loudness check (tests/browser/museum-sound-levels.mjs).
export const museumSoundInternals = { busFor, output, RECIPES, BEDS, EMITTERS }
