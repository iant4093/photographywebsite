import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMuseumFootstepAudio, museumFootstepAudio } from './museumFootstepAudio'

const made = []
function soundDevice({ moves, allowed = true }) {
    class FakeContext {
        constructor(options) {
            this.options = options
            this.state = options ? 'running' : 'suspended'
            this.sampleRate = 1000
            this.destination = {}
            made.push(this)
        }
        createBuffer(channels, length) { const data = Array.from({ length: channels }, () => new Float32Array(length)); return { getChannelData: channel => data[channel] } }
        createConvolver() { return { connect() {} } }
        createGain() { return { gain: {}, connect() {} } }
        async suspend() { this.state = 'suspended' }
        async resume() { this.state = 'running' }
        async close() { this.state = 'closed' }
    }
    if (moves) FakeContext.prototype.setSinkId = vi.fn(async function (id) { if (!allowed) throw new Error('not allowed'); this.sink = id })
    vi.stubGlobal('AudioContext', FakeContext)
}
const settle = () => new Promise(done => setTimeout(done))

describe('opening the sound device', () => {
    afterEach(() => { made.length = 0; vi.unstubAllGlobals() })

    it('makes a silent context and moves it to the real device, so that the page never waits', async () => {
        soundDevice({ moves: true })
        const audio = createMuseumFootstepAudio()
        expect(made).toHaveLength(1)
        expect(made[0].options).toEqual({ sinkId: { type: 'none' } })
        // Nothing is heard behind the start screen.
        expect(museumFootstepAudio()).toBeNull()
        await settle()
        expect(made[0].sink).toBe('')
        await audio.context.resume()
        expect(museumFootstepAudio()).toBe(audio)
    })

    it('goes back to an ordinary one, already playing if it was, where a context may not be moved', async () => {
        soundDevice({ moves: true, allowed: false })
        const audio = createMuseumFootstepAudio()
        await audio.context.resume()
        await settle()
        expect(made).toHaveLength(2)
        expect(audio.context).toBe(made[1])
        expect(made[1].options).toBeUndefined()
        expect(made.map(context => context.state)).toEqual(['closed', 'running'])
        expect(museumFootstepAudio()).toBe(audio)
    })

    it('makes an ordinary one where contexts cannot be moved at all', () => {
        soundDevice({ moves: false })
        expect(createMuseumFootstepAudio().context.options).toBeUndefined()
        expect(made).toHaveLength(1)
    })
})
