// Heavy scenery (hundreds of grass blades, merged trees, shaped rocks) takes
// tens of milliseconds to build: too long for the frame a visitor steps into a
// room on. A theme builds such pieces through `prebuilt`, once per key, and
// names them in `prebuildWhenIdle` so they are made in idle time as soon as
// the theme's code has loaded (it is fetched ahead, on the approach).
const built = new Map()

export function prebuilt(key, build) {
    if (!built.has(key)) built.set(key, build())
    return built.get(key)
}

// Each task runs in its own idle slot, so none of them is a long frame either.
export function prebuildWhenIdle(tasks) {
    if (typeof window === 'undefined') return
    const idle = window.requestIdleCallback
        ? callback => window.requestIdleCallback(callback, { timeout: 4000 })
        : callback => window.setTimeout(callback, 300)
    const queue = [...tasks]
    const next = () => {
        const task = queue.shift()
        if (!task) return
        try { task() } catch { /* built on demand instead */ }
        idle(next)
    }
    idle(next)
}

// The room quality the page will ask for: touch devices get 'low'.
export function likelyRoomQuality() {
    if (typeof window === 'undefined') return 'high'
    return window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ? 'low' : 'high'
}
