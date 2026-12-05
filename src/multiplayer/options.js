// Development query flags for shared visits. Kept free of transport code so
// the page can read them without pulling the room into its chunk.

// 'latency:120,jitter:40,loss:0.03,reorder:0.05,duplicate:0.01' -> options.
// latency and jitter are one-way milliseconds; the rest are probabilities.
export function parseNetworkSimulation(text) {
    if (typeof text !== 'string' || !text.trim()) return null
    const options = { latency: 0, jitter: 0, loss: 0, reorder: 0, duplicate: 0 }
    for (const part of text.split(',')) {
        const [key, raw] = part.split(':').map(value => value.trim())
        const value = Number(raw)
        if (!Object.hasOwn(options, key) || !Number.isFinite(value) || value < 0) continue
        options[key] = ['loss', 'reorder', 'duplicate'].includes(key) ? Math.min(1, value) : Math.min(10000, value)
    }
    return options
}

// Reads the development query flags:
//   museum-multiplayer=1                       -> 'local'
//   museum-multiplayer=ws://127.0.0.1:8787/room -> that WebSocket
//   museum-net=latency:120,jitter:40,loss:0.03  -> network simulator
export function museumMultiplayerTarget(search) {
    const params = typeof search === 'string' ? new URLSearchParams(search) : search
    const value = params?.get('museum-multiplayer')
    if (!value || value === '0') return null
    let url = 'local'
    if (/^wss?:\/\//i.test(value)) {
        try {
            const parsed = new URL(value)
            url = parsed.href
        } catch {
            return null
        }
    } else if (value !== '1' && value !== 'local') return null
    return { url, simulate: parseNetworkSimulation(params.get('museum-net')) }
}

