import { afterEach, expect, it, vi } from 'vitest'
import { museumEmote } from '../../utils/museumEmotes'
import { createMuseumEmoteAudio } from './museumEmoteAudio'

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

it('plays effects once and uses the shared emote time when loading audio', () => {
    const media = {
        src: '', readyState: 1, currentTime: 0, duration: 3.2, paused: true, ended: false,
        pause: vi.fn(),
        play: vi.fn(async () => {}),
        addEventListener: vi.fn(),
    }
    vi.stubGlobal('Audio', function Audio() { return media })
    vi.spyOn(Date, 'now').mockReturnValue(21850)
    const channel = createMuseumEmoteAudio()
    const clap = { emote: museumEmote('clap'), startedAt: 21000, volume: .58 }

    channel.update(clap)
    expect(media.src).toMatch(/clap\.mp3$/)
    expect(media.loop).toBe(false)
    expect(media.play).toHaveBeenCalledTimes(1)
    const [event, seek] = media.addEventListener.mock.calls[0]
    expect(event).toBe('loadedmetadata')
    seek()
    expect(media.currentTime).toBeCloseTo(.85)

    media.ended = true
    channel.update(clap)
    expect(media.play).toHaveBeenCalledTimes(1)

    media.ended = false
    media.duration = 1.93
    channel.update({ emote: museumEmote('backflip'), startedAt: 21000, volume: .32 })
    expect(media.src).toMatch(/backflip\.mp3$/)
    expect(media.loop).toBe(false)
    expect(media.play).toHaveBeenCalledTimes(2)

    const count = media.pause.mock.calls.length
    channel.update({ emote: museumEmote('griddy'), startedAt: 21850, volume: .48 })
    expect(media.pause).toHaveBeenCalledTimes(count + 1)
    expect(media.play).toHaveBeenCalledTimes(2)
})
