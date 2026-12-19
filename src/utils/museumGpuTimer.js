// GPU time of the gallery's main draw (EXT_disjoint_timer_query_webgl2, in
// Chrome and Edge; Firefox and Safari do not expose it). The resolution
// governor uses it to tell a GPU-bound frame, which a smaller drawing buffer
// helps, from a CPU-bound one, which it does not, and to prove headroom before
// drawing more pixels. Queries are pooled; results arrive a few frames late.
const MAX_PENDING = 8
const timers = new WeakMap()

export function createMuseumGpuTimer(context) {
    const extension = context?.getExtension?.('EXT_disjoint_timer_query_webgl2')
    if (!extension || typeof context.createQuery !== 'function') return null
    const free = []
    const pending = []
    let active = null
    return {
        begin() {
            if (active || pending.length >= MAX_PENDING || context.isContextLost()) return
            active = free.pop() || context.createQuery()
            context.beginQuery(extension.TIME_ELAPSED_EXT, active)
        },
        end() {
            if (!active) return
            context.endQuery(extension.TIME_ELAPSED_EXT)
            pending.push(active)
            active = null
        },
        // Reports each finished draw's GPU milliseconds, oldest first. A
        // disjoint period (power state change) only skews a sample or two of a
        // window; the governor uses percentiles, so it is not polled here.
        collect(onResult) {
            while (pending.length && context.getQueryParameter(pending[0], context.QUERY_RESULT_AVAILABLE)) {
                const query = pending.shift()
                onResult(context.getQueryParameter(query, context.QUERY_RESULT) / 1e6)
                free.push(query)
            }
        },
        dispose() {
            if (active) context.endQuery(extension.TIME_ELAPSED_EXT)
            for (const query of [...free, ...pending, active]) if (query) context.deleteQuery(query)
            free.length = 0
            pending.length = 0
            active = null
        },
    }
}

// One timer per renderer, created by the resolution governor on desktop and
// wrapped around the main draw by the view renderer.
export function enableMuseumGpuTimer(renderer) {
    if (!renderer) return null
    if (!timers.has(renderer)) timers.set(renderer, createMuseumGpuTimer(renderer.getContext?.()))
    return timers.get(renderer)
}

export function disableMuseumGpuTimer(renderer) {
    timers.get(renderer)?.dispose()
    timers.delete(renderer)
}

export function museumGpuTimer(renderer) {
    return timers.get(renderer) ?? null
}
