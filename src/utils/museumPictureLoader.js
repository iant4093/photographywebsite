import { fetchMuseumPicture } from './museumPictures'

// Pictures come through one worker. Where there is none, or it failed, the page
// does it itself.
let worker = null
let gone = false
let count = 0
const waiting = new Map()

function fail() {
    gone = true
    worker?.terminate()
    worker = null
    // (Whoever waits has it done by the page.)
    for (const { again } of waiting.values()) again()
    waiting.clear()
}

function start() {
    if (worker || gone) return worker
    if (typeof Worker === 'undefined') {
        gone = true
        return null
    }
    try {
        worker = new Worker(new URL('./museumPictureWorker.js', import.meta.url), { type: 'module' })
    } catch {
        gone = true
        return null
    }
    worker.onerror = fail
    worker.onmessage = ({ data: { id, bitmap, name, message } }) => {
        const job = waiting.get(id)
        waiting.delete(id)
        if (!job) bitmap?.close?.()
        else if (bitmap) job.resolve(bitmap)
        else job.reject(Object.assign(new Error(message), { name }))
    }
    return worker
}

export function loadMuseumPicture(url, { signal, ...options } = {}) {
    const thread = start()
    if (!thread) return fetchMuseumPicture(url, { signal, ...options })
    const id = count += 1
    return new Promise((resolve, reject) => {
        const leave = () => signal?.removeEventListener('abort', stop)
        const stop = () => {
            leave()
            waiting.delete(id)
            worker?.postMessage({ id, stop: true })
            reject(signal.reason)
        }
        if (signal?.aborted) return reject(signal.reason)
        signal?.addEventListener('abort', stop, { once: true })
        waiting.set(id, {
            resolve: bitmap => { leave(); resolve(bitmap) },
            reject: error => { leave(); reject(error) },
            again: () => { leave(); resolve(fetchMuseumPicture(url, { signal, ...options })) },
        })
        thread.postMessage({ id, url, ...options })
    })
}
