// AbortSignal.any is missing before Safari 17.4.
export function combineSignals(...signals) {
    const activeSignals = signals.filter(Boolean)
    const controller = new AbortController()
    const abort = () => controller.abort()
    for (const signal of activeSignals) {
        if (signal.aborted) {
            controller.abort()
            break
        }
        signal.addEventListener('abort', abort, { once: true })
    }
    return {
        signal: controller.signal,
        dispose: () => activeSignals.forEach(signal => signal.removeEventListener('abort', abort)),
    }
}
