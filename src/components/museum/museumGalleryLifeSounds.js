import { registerMuseumSounds, museumSoundKit } from './museumSound'

// Reception desk life: the cat's pen on the floor, its little thumps and
// chatter, and the desk telephone. Generated like the other one-shots, and
// no louder than them.
const { tone, noise, strike, random } = museumSoundKit

// One ring of an old two-bell telephone: a clapper hammering between two
// small bells, about twenty blows a second.
function bellBurst(out, t, seconds, peak) {
    const count = Math.round(seconds * 21)
    for (let index = 0; index < count; index += 1) {
        const frequency = index % 2 ? 1385 : 1180
        const fade = Math.min(1, index / 2) * (index > count - 3 ? 0.7 : 1)
        strike(out, t + index / 21 + random(-0.003, 0.003), frequency, [[1, 1, 0.42], [2.76, 0.32, 0.16], [5.4, 0.12, 0.07]], peak * fade)
    }
}

registerMuseumSounds({
    recipes: {
        // A pen on stone: a first knock, a smaller bounce, then a short rattle as it rolls.
        'cat-pen-clatter': (out, bus, t) => {
            for (const [delay, peak] of [[0, 0.16], [0.2, 0.07], [0.29, 0.035], [0.36, 0.02]]) {
                noise(out, bus, { start: t + delay, peak, decay: 0.012, frequency: random(3000, 4200), q: 3 })
                tone(out, { type: 'triangle', frequency: random(2100, 2500), start: t + delay, attack: 0.001, peak: peak * 0.35, decay: 0.05 })
            }
            noise(out, bus, { start: t + 0.42, attack: 0.05, peak: 0.018, hold: 0.5, decay: 0.4, frequency: 2600, q: 1.5 })
            return 1.6
        },
        // A paw on the pen: a tiny tick.
        'cat-pen-tap': (out, bus, t) => {
            noise(out, bus, { start: t, peak: 0.12, decay: 0.01, frequency: 3400, q: 2.5 })
            return 0.2
        },
        // Four paws landing on wood or stone: a soft, padded thump.
        'cat-land': (out, bus, t) => {
            noise(out, bus, { color: 'brown', start: t, peak: 0.12, decay: 0.07, filter: 'lowpass', frequency: 420 })
            noise(out, bus, { color: 'brown', start: t + 0.05, peak: 0.07, decay: 0.06, filter: 'lowpass', frequency: 380 })
            return 0.4
        },
        // A cat chattering at something it cannot reach: quick soft "ek-ek-ek".
        'cat-chatter': (out, bus, t) => {
            const count = 5 + Math.floor(random(0, 3))
            for (let index = 0; index < count; index += 1) {
                const start = t + index * random(0.075, 0.095)
                tone(out, { type: 'sawtooth', frequency: random(820, 960), to: random(600, 700), glide: 0.04, start, attack: 0.006, peak: 0.05, decay: 0.045,
                    filter: { type: 'bandpass', frequency: 1700, q: 2 } })
                noise(out, bus, { start, peak: 0.04, decay: 0.02, frequency: 2600, q: 2 })
            }
            return 1
        },
        // One double ring ("brr-brring"), soft and a little distant.
        'desk-phone-ring': (out, bus, t) => {
            bellBurst(out, t, 0.42, 0.05)
            bellBurst(out, t + 0.62, 0.42, 0.05)
            return 1.8
        },
        // The handset lifted or set down on its cradle.
        'desk-phone-click': (out, bus, t) => {
            noise(out, bus, { start: t, peak: 0.12, decay: 0.018, frequency: 1700, q: 1.6 })
            tone(out, { type: 'triangle', frequency: 520, to: 380, glide: 0.04, start: t, attack: 0.002, peak: 0.05, decay: 0.05 })
            noise(out, bus, { start: t + 0.06, peak: 0.04, decay: 0.012, frequency: 2400, q: 2 })
            return 0.4
        },
        // The line's dial tone, small in the earpiece.
        'desk-phone-tone': (out, bus, t) => {
            for (const frequency of [350, 440]) {
                tone(out, { frequency, start: t, attack: 0.03, peak: 0.018, hold: 2.1, decay: 0.12, filter: { type: 'bandpass', frequency: 600, q: 0.8 } })
            }
            noise(out, bus, { start: t, attack: 0.1, peak: 0.006, hold: 2, decay: 0.2, frequency: 2000, q: 0.6 })
            return 2.6
        },
        // A small, far-off voice in the earpiece: a few vowel-ish syllables
        // through the narrow band of an old line, under a faint hiss.
        'desk-phone-murmur': (out, bus, t) => {
            const { context } = out
            noise(out, bus, { start: t, attack: 0.2, peak: 0.012, hold: 2.4, decay: 0.3, frequency: 1800, q: 0.7 })
            let time = t + 0.25
            for (let phrase = 0; phrase < 2; phrase += 1) {
                const syllables = 4 + Math.floor(random(0, 3))
                const pitch = random(170, 210)
                for (let index = 0; index < syllables; index += 1) {
                    const length = random(0.1, 0.19)
                    const voice = context.createOscillator()
                    voice.type = 'sawtooth'
                    voice.frequency.setValueAtTime(pitch * random(0.92, 1.12), time)
                    voice.frequency.linearRampToValueAtTime(pitch * random(0.85, 1.05), time + length)
                    const formant = context.createBiquadFilter()
                    formant.type = 'bandpass'
                    formant.Q.value = 4
                    formant.frequency.setValueAtTime(random(600, 1300), time)
                    formant.frequency.linearRampToValueAtTime(random(700, 1700), time + length)
                    const band = context.createBiquadFilter()
                    band.type = 'highpass'
                    band.frequency.value = 420
                    const gain = context.createGain()
                    gain.gain.setValueAtTime(0.0001, time)
                    gain.gain.exponentialRampToValueAtTime(0.05, time + 0.025)
                    gain.gain.exponentialRampToValueAtTime(0.0001, time + length)
                    voice.connect(formant); formant.connect(band); band.connect(gain); gain.connect(out.input)
                    out.nodes.push(voice, formant, band, gain)
                    voice.start(time)
                    voice.stop(time + length + 0.02)
                    time += length + random(0.02, 0.07)
                }
                time += random(0.3, 0.45)
            }
            return time - t + 0.4
        },
    },
})
