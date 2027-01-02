import { ApiError, wait, responseRetryDelay, MAX_AUTOMATIC_RETRY_DELAY_MS } from './api'

// fetch does not expose upload progress. Use XHR for transfers that display it,
// keeping the same signed PUT, headers, response and cancellation semantics.
export function uploadWithProgress(url, file, headers, { signal, onProgress = () => {}, stallTimeoutMs = 120_000 }) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new DOMException('Request aborted', 'AbortError'))
            return
        }
        const xhr = new XMLHttpRequest()
        let timer
        let stalled = false
        let lastLoaded = 0
        const cleanup = () => {
            clearTimeout(timer)
            signal?.removeEventListener('abort', abort)
        }
        const watchProgress = () => {
            clearTimeout(timer)
            timer = setTimeout(() => { stalled = true; xhr.abort() }, Math.max(1000, stallTimeoutMs))
        }
        const abort = () => xhr.abort()
        xhr.upload.onprogress = (event) => {
            if (event.loaded > lastLoaded) { lastLoaded = event.loaded; watchProgress() }
            onProgress({ loaded: Math.min(event.loaded, file.size), total: file.size })
        }
        xhr.upload.onload = watchProgress
        xhr.onload = () => {
            cleanup()
            const responseHeaders = new Headers()
            for (const line of xhr.getAllResponseHeaders().trim().split(/[\r\n]+/)) {
                const separator = line.indexOf(':')
                if (separator > 0) responseHeaders.append(line.slice(0, separator), line.slice(separator + 1).trim())
            }
            try { resolve(new Response(xhr.responseText || null, { status: xhr.status, headers: responseHeaders })) }
            catch (error) { reject(error) }
        }
        xhr.onerror = xhr.ontimeout = () => {
            cleanup()
            reject(new TypeError('Upload connection failed'))
        }
        xhr.onabort = () => {
            cleanup()
            reject(stalled ? new TypeError('Upload connection stalled') : new DOMException('Request aborted', 'AbortError'))
        }
        try {
            xhr.open('PUT', url)
            for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value)
            signal?.addEventListener('abort', abort, { once: true })
            // A retry starts this file over; do not count its previous attempt
            // as completed progress. The rate tracker still counts bytes sent.
            onProgress({ loaded: 0, total: file.size })
            watchProgress()
            xhr.send(file)
        } catch (error) {
            cleanup()
            reject(error)
        }
    })
}

export async function uploadFileToS3(presignedUrl, file, requiredHeaders = {}, options = {}) {
    const uploadHeaders = Object.keys(requiredHeaders).length > 0
        ? requiredHeaders
        // A slice of a file has no type; video parts need no Content-Type.
        : file.type ? { 'Content-Type': file.type } : {}
    const retries = Math.max(0, Math.min(options.retries ?? 1, 2))

    for (let attempt = 0; attempt <= retries; attempt += 1) {
        let response
        try {
            // Track bytes internally even when the current control has no
            // progress display. Every signed upload gets the same stall guard.
            response = await uploadWithProgress(presignedUrl, file, uploadHeaders, options)
        } catch (error) {
            if (error?.name === 'AbortError') throw error
            if (attempt < retries) {
                await wait(400 * (2 ** attempt) + Math.random() * 200, options.signal)
                continue
            }
            throw new ApiError('The upload was interrupted. Please try again.', { code: 'UPLOAD_NETWORK_ERROR' })
        }

        const retryable = [408, 425, 429, 500, 502, 503, 504].includes(response.status)
        if (retryable && attempt < retries) {
            const delay = responseRetryDelay(response, attempt, 400, 200)
            if (delay <= MAX_AUTOMATIC_RETRY_DELAY_MS) {
                await response.text().catch(() => '')
                await wait(delay, options.signal)
                continue
            }
        }
        if (!response.ok) throw new ApiError('The upload could not be completed. Please try again.', {
            status: response.status,
            code: 'UPLOAD_FAILED',
        })
        options.onProgress?.({ loaded: file.size, total: file.size })
        return response
    }

    throw new ApiError('The upload could not be completed. Please try again.', { code: 'UPLOAD_FAILED' })
}

// A browser sends six requests at a time to one address and holds the rest,
// which would then look stalled. Parts of all videos share these places.
let freePlaces = 6
const waitingParts = []
async function takePlace() {
    if (freePlaces > 0) freePlaces -= 1
    else await new Promise(resolve => waitingParts.push(resolve))
}
function leavePlace() {
    if (waitingParts.length) waitingParts.shift()()
    else freePlaces += 1
}

// Large videos upload as numbered parts, several at a time. A failed part is
// retried on its own, and `multipart.done` survives a failed run so pressing
// retry only sends the parts that never arrived. The server re-checks every
// part's size before joining them into the finished file.
export async function uploadMultipartToS3(file, multipart, {
    signParts, complete, signal, onProgress = () => {}, concurrency = 4,
}) {
    const { partSize, partCount } = multipart
    if (!(partSize > 0) || !(partCount > 0) || Math.ceil(file.size / partSize) !== partCount) {
        throw new ApiError('The service returned an invalid video upload plan. Please retry.', { code: 'UPLOAD_FAILED' })
    }
    multipart.done ||= new Set()
    const lengthOf = number => Math.min(partSize, file.size - (number - 1) * partSize)
    const inFlight = new Map()
    const report = () => {
        let loaded = 0
        for (const number of multipart.done) loaded += lengthOf(number)
        for (const bytes of inFlight.values()) loaded += bytes
        onProgress({ loaded: Math.min(loaded, file.size), total: file.size })
    }
    const queue = []
    for (let number = 1; number <= partCount; number += 1) {
        if (!multipart.done.has(number)) queue.push(number)
    }
    report()

    // Sign a few parts ahead, never so many that a slow connection reaches
    // them after their links expire. S3 checks expiry when a part starts.
    const batchSize = Math.max(2, concurrency * 2)
    const signed = new Map()
    const signing = new Map()
    let next = 0
    const fresh = number => (signed.get(number)?.expiresAt ?? 0) - Date.now() > 30_000
    async function urlFor(number, renew) {
        if (renew) signed.delete(number)
        if (fresh(number)) return signed.get(number).url
        if (!signing.has(number)) {
            const batch = [number, ...queue.slice(next)
                .filter(candidate => candidate !== number && !fresh(candidate) && !signing.has(candidate))
                .slice(0, batchSize - 1)]
            const request = Promise.resolve(signParts(batch)).then(result => {
                const expiresAt = Date.now() + Math.max(60, Number(result?.expiresIn) || 300) * 1000
                for (const part of Array.isArray(result?.parts) ? result.parts : []) {
                    if (batch.includes(part?.partNumber) && part.uploadUrl) {
                        signed.set(part.partNumber, { url: part.uploadUrl, expiresAt })
                    }
                }
            }).finally(() => batch.forEach(candidate => signing.delete(candidate)))
            batch.forEach(candidate => signing.set(candidate, request))
        }
        await signing.get(number)
        if (!signed.has(number)) {
            throw new ApiError('The service returned incomplete upload permissions. Please retry.', { code: 'UPLOAD_FAILED' })
        }
        return signed.get(number).url
    }

    async function uploadPart(number) {
        const start = (number - 1) * partSize
        const blob = file.slice(start, start + lengthOf(number))
        const onPartProgress = event => { inFlight.set(number, event.loaded); report() }
        try {
            try {
                await uploadFileToS3(await urlFor(number, false), blob, {}, { signal, retries: 2, onProgress: onPartProgress })
            } catch (error) {
                // An expired link: sign this part again and send it once more.
                if (error?.status !== 403) throw error
                await uploadFileToS3(await urlFor(number, true), blob, {}, { signal, retries: 2, onProgress: onPartProgress })
            }
            multipart.done.add(number)
        } finally {
            inFlight.delete(number)
            report()
        }
    }

    let failure
    async function worker() {
        while (!failure && next < queue.length) {
            const number = queue[next++]
            await takePlace()
            try { if (!failure) await uploadPart(number) }
            catch (error) { failure ||= error }
            finally { leavePlace() }
        }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker))
    if (failure) throw failure
    signal?.throwIfAborted()
    const result = await complete()
    onProgress({ loaded: file.size, total: file.size })
    return result
}
