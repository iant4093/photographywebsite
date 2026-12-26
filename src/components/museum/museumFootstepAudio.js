function createFootstepBank(context) {
    return [0, 1, 2, 3].map((variant) => {
        const carpet = variant >= 2
        const length = Math.round(context.sampleRate * (carpet ? 0.09 : 0.075))
        const buffer = context.createBuffer(1, length, context.sampleRate)
        const data = buffer.getChannelData(0)
        let seed = 1837 + (variant * 991)
        for (let index = 0; index < length; index += 1) {
            seed = (seed * 16807) % 2147483647
            const noise = ((seed / 2147483647) * 2) - 1
            const progress = index / length
            const envelope = Math.exp(-progress * (carpet ? 5.2 : 7.5))
            const heel = Math.sin(progress * Math.PI * (carpet ? 2.2 : 3.5)) * Math.exp(-progress * 12)
            data[index] = ((noise * (carpet ? 0.62 : 0.78)) + (heel * (carpet ? 0.22 : 0.36))) * envelope
        }
        return buffer
    })
}

function createMuseumFootstepReverb(context) {
    const length = Math.round(context.sampleRate * 0.18)
    const impulse = context.createBuffer(2, length, context.sampleRate)
    for (let channel = 0; channel < 2; channel += 1) {
        const data = impulse.getChannelData(channel)
        let seed = 9173 + (channel * 371)
        for (let index = 0; index < length; index += 1) {
            seed = (seed * 16807) % 2147483647
            const noise = ((seed / 2147483647) * 2) - 1
            data[index] = noise * Math.pow(1 - (index / length), 3.8) * 0.26
        }
    }
    const convolver = context.createConvolver()
    convolver.buffer = impulse
    return convolver
}

// One context serves the player's own steps and nearby visitors' steps, so
// remote steps are heard only once the player's gesture has unlocked it.
let shared = null

function furnish(audio, context) {
    const convolver = createMuseumFootstepReverb(context)
    const reverbWet = context.createGain()
    reverbWet.gain.value = 0.58
    convolver.connect(reverbWet)
    reverbWet.connect(context.destination)
    return Object.assign(audio, { context, buffers: createFootstepBank(context), convolver, reverbWet })
}

export function createMuseumFootstepAudio() {
    const AudioContext = window.AudioContext || window.webkitAudioContext
    if (!AudioContext) return null
    // Opening the sound device held the page for 140 ms, 260 on a busy machine:
    // Chrome waits for it when a context is made. One made for no device at all
    // costs nothing, and is then moved to the real one while the page goes on.
    // (Elsewhere, where a context cannot be moved, making one is quick.)
    const moves = typeof AudioContext.prototype?.setSinkId === 'function'
    const audio = furnish({}, moves ? new AudioContext({ sinkId: { type: 'none' } }) : new AudioContext())
    shared = audio
    if (moves) {
        const quiet = audio.context
        // It would start by itself, being silent; the walk starts it.
        quiet.suspend().catch(() => {})
        quiet.setSinkId('').catch(() => {
            // Not allowed to be moved (a site's policy, an odd device): an ordinary one after all.
            if (quiet.state === 'closed') return
            const running = quiet.state === 'running'
            furnish(audio, new AudioContext())
            if (running) audio.context.resume().catch(() => {})
            quiet.close().catch(() => {})
        })
    }
    return audio
}

// The running shared context, or null before it is unlocked or after it closes.
export function museumFootstepAudio() {
    return shared?.context.state === 'running' ? shared : null
}

// `pan` places a step left or right of the listener; by default the player's
// own feet sit just either side of centre.
export function playMuseumFootstep(audio, stepIndex, speedRatio, volume = 1, surface = 'carpet', pan = null) {
    if (!audio?.context || audio.context.state !== 'running') return
    const { context, buffers, convolver } = audio
    const now = context.currentTime
    const source = context.createBufferSource()
    const filter = context.createBiquadFilter()
    const gain = context.createGain()
    const panner = context.createStereoPanner?.()
    let send = null
    const surfaceOffset = surface === 'wood' ? 0 : 2
    source.buffer = buffers[surfaceOffset + (Math.abs(stepIndex) % 2)]
    source.playbackRate.value = 0.88 + (Math.min(1.35, speedRatio) * 0.13)
    filter.type = 'bandpass'
    filter.frequency.value = (surface === 'wood' ? 980 : 590) + ((stepIndex % 2) * 80)
    filter.Q.value = surface === 'wood' ? 0.82 : 0.62
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(
        Math.max(0.0001, 0.032 * Math.max(0.35, speedRatio) * volume),
        now + 0.006,
    )
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.082)
    source.connect(filter)
    filter.connect(gain)
    if (panner) {
        panner.pan.value = Math.max(-1, Math.min(1, (pan ?? 0) + (stepIndex % 2 ? 0.08 : -0.08)))
        gain.connect(panner)
        panner.connect(context.destination)
    } else {
        gain.connect(context.destination)
    }
    if (convolver) {
        send = context.createGain()
        send.gain.value = surface === 'wood' ? 0.055 : 0.032
        gain.connect(send)
        send.connect(convolver)
    }
    source.onended = () => {
        // AudioNode connections are strong graph edges. Explicitly sever this
        // short-lived branch so an extended walk cannot retain one dry and
        // reverb-send chain for every footstep that has already finished.
        source.disconnect()
        filter.disconnect()
        gain.disconnect()
        panner?.disconnect()
        send?.disconnect()
    }
    source.start(now)
    source.stop(now + 0.09)
}
