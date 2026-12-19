// Image decodes one at a time, a frame apart. Chrome decodes an ImageBitmap
// off the main thread but hands it over (with its flip, crop and resize) in
// a main-thread task: a dozen prints arriving together were a dozen such
// tasks back to back, a tenth of a second without a frame while a wing
// opened. Higher `priority` goes first; an aborted request leaves the queue.
export function createMuseumDecodeQueue({ nextFrame = defaultNextFrame } = {}) {
    const waiting = []
    let running = false
    const pump = () => {
        if (!running && waiting.length) {
            waiting.sort((left, right) => right.priority - left.priority || left.order - right.order)
            const job = waiting.shift()
            job.signal?.removeEventListener('abort', job.abort)
            running = true
            Promise.resolve().then(job.task).then(job.resolve, job.reject).finally(() => {
                nextFrame(() => {
                    running = false
                    pump()
                })
            })
        }
    }
    let order = 0
    return (task, { priority = 0, signal } = {}) => new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(signal.reason)
            return
        }
        const job = { task, priority, signal, order: order += 1, resolve, reject }
        job.abort = () => {
            const index = waiting.indexOf(job)
            if (index >= 0) waiting.splice(index, 1)
            reject(signal.reason)
        }
        signal?.addEventListener('abort', job.abort, { once: true })
        waiting.push(job)
        pump()
    })
}

function defaultNextFrame(callback) {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => callback())
    else setTimeout(callback, 16)
}
