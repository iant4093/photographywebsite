import { museumEmoteEffect } from '../../utils/museumEmotes'

export function createMuseumEmoteAudio() {
    const audio = new Audio()
    audio.preload = 'none'
    audio.loop = false
    let current = null
    let pending = null
    let retryAt = 0

    function stop() {
        audio.pause()
        current = null
        pending = null
        retryAt = 0
    }

    return {
        update(source) {
            const url = museumEmoteEffect(source?.emote)
            if (!url) {
                if (current) stop()
                return
            }
            if (current?.startedAt === source.startedAt && current.url === url) {
                audio.volume = source.volume
                if (current.expired || audio.ended || !audio.paused || pending || performance.now() < retryAt) return
            } else {
                stop()
                const sameAsset = audio.src.endsWith(url)
                if (!sameAsset) audio.src = url
                const next = { url, startedAt: source.startedAt, expired: false }
                current = next
                audio.volume = source.volume
                const seek = () => {
                    if (current !== next || !Number.isFinite(audio.duration)) return
                    const seconds = Math.max(0, (Date.now() - source.startedAt) / 1000)
                    next.expired = seconds >= audio.duration
                    if (next.expired) audio.pause()
                    else audio.currentTime = seconds
                }
                if (sameAsset && audio.readyState > 0) seek()
                else audio.addEventListener('loadedmetadata', seek, { once: true })
            }
            if (current.expired) return
            const attempt = audio.play().catch(() => {
                if (pending === attempt) retryAt = performance.now() + 1200
            }).finally(() => {
                if (pending === attempt) pending = null
            })
            pending = attempt
        },
        dispose() {
            stop()
            audio.removeAttribute('src')
        },
    }
}
