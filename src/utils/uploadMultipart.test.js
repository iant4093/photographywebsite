import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { uploadMultipartToS3 } from './uploadTransport'

// Each fake request answers on the next tick with the status the test picks
// for its URL, after reporting the bytes it was given.
let requests
let statusFor
class TestXHR {
    upload = {}
    headers = {}
    responseText = ''
    setRequestHeader = (key, value) => { this.headers[key] = value }
    getAllResponseHeaders = () => ''
    abort = vi.fn(() => this.onabort())
    open = vi.fn((_method, url) => { this.url = url })
    send = vi.fn(blob => {
        this.blob = blob
        requests.push(this)
        setTimeout(() => {
            this.upload.onprogress?.({ loaded: blob.size })
            this.status = statusFor(this.url)
            this.onload()
        }, 0)
    })
}

function plan(file, partSize) {
    return { uploadId: 'u', partSize, partCount: Math.ceil(file.size / partSize) }
}
function signer() {
    let generation = 0
    return vi.fn(async numbers => {
        generation += 1
        return { expiresIn: 300, parts: numbers.map(partNumber => ({ partNumber, uploadUrl: `https://s3.test/${partNumber}?g=${generation}` })) }
    })
}
const readText = blob => new Promise(resolve => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.readAsText(blob)
})
const partOf = url => Number(new URL(url).pathname.slice(1))

describe('multipart video uploads', () => {
    beforeEach(() => {
        requests = []
        statusFor = () => 200
        vi.useFakeTimers()
        vi.stubGlobal('XMLHttpRequest', TestXHR)
    })
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

    it('sends each exact slice once, signs ahead in batches, reports overall progress, then completes', async () => {
        const file = new File(['abcdefghijklmnopqrstuvwxy'], 'render.mp4', { type: 'video/mp4' })
        const multipart = plan(file, 4)
        const signParts = signer()
        const complete = vi.fn().mockResolvedValue({ key: 'k' })
        const onProgress = vi.fn()
        const result = uploadMultipartToS3(file, multipart, { signParts, complete, onProgress, concurrency: 2 })
        await vi.runAllTimersAsync()
        await expect(result).resolves.toEqual({ key: 'k' })
        expect(requests).toHaveLength(7)
        vi.useRealTimers()
        const sent = await Promise.all([...requests].sort((a, b) => partOf(a.url) - partOf(b.url)).map(request => readText(request.blob)))
        expect(sent.join('')).toBe('abcdefghijklmnopqrstuvwxy')
        expect(requests.every(request => !('Content-Type' in request.headers))).toBe(true)
        expect(signParts.mock.calls.every(([numbers]) => numbers.length <= 4)).toBe(true)
        expect(signParts.mock.calls.flatMap(([numbers]) => numbers).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7])
        expect(complete).toHaveBeenCalledOnce()
        expect(onProgress).toHaveBeenLastCalledWith({ loaded: 25, total: 25 })
        expect([...multipart.done].sort()).toEqual([1, 2, 3, 4, 5, 6, 7])
    })

    it('signs an expired part again and keeps finished parts when a run fails', async () => {
        const file = new File(['0123456789ab'], 'render.mp4', { type: 'video/mp4' })
        const multipart = plan(file, 4)
        const signParts = signer()
        const complete = vi.fn().mockResolvedValue({})
        // Part 2's first link is rejected as expired; part 3 keeps failing.
        statusFor = url => (partOf(url) === 2 && url.endsWith('g=1')) ? 403 : partOf(url) === 3 ? 500 : 200
        const first = uploadMultipartToS3(file, multipart, { signParts, complete, concurrency: 1 })
            .then(() => null, error => error)
        await vi.runAllTimersAsync()
        expect(await first).toMatchObject({ code: 'UPLOAD_FAILED', status: 500 })
        expect(complete).not.toHaveBeenCalled()
        expect([...multipart.done].sort()).toEqual([1, 2])

        requests = []
        statusFor = () => 200
        const second = uploadMultipartToS3(file, multipart, { signParts, complete, concurrency: 1 })
        await vi.runAllTimersAsync()
        await second
        expect(requests.map(request => partOf(request.url))).toEqual([3])
        expect(complete).toHaveBeenCalledOnce()
    })

    it('sends six parts at most at a time across every video, and keeps going when one fails', async () => {
        let answered = 0
        let most = 0
        class CountedXHR extends TestXHR {
            constructor() {
                super()
                const send = this.send
                this.send = blob => { send(blob); most = Math.max(most, requests.length - answered) }
            }
        }
        vi.stubGlobal('XMLHttpRequest', CountedXHR)
        statusFor = url => { answered += 1; return new URL(url).hostname === 'broken.test' ? 400 : 200 }
        const upload = (host = 's3.test') => {
            const file = new File(['abcdefghijklmnopqrstuvwxy'], 'render.mp4', { type: 'video/mp4' })
            const signParts = async numbers => ({ expiresIn: 300, parts: numbers.map(partNumber => ({ partNumber, uploadUrl: `https://${host}/${partNumber}?g=1` })) })
            return uploadMultipartToS3(file, plan(file, 2), { signParts, complete: async () => ({ done: true }) })
                .catch(error => error.code)
        }
        for (const expected of [
            ['s3.test', 'broken.test', 's3.test', 's3.test', 's3.test'],
            ['s3.test', 's3.test'],
        ]) {
            const results = Promise.all(expected.map(upload))
            await vi.runAllTimersAsync()
            expect(await results).toEqual(expected.map(host => (host === 's3.test' ? { done: true } : 'UPLOAD_FAILED')))
            expect(most).toBe(6)
            most = 0
        }
    })

    it('refuses a plan that does not match the file', async () => {
        const file = new File(['0123456789'], 'render.mp4', { type: 'video/mp4' })
        await expect(uploadMultipartToS3(file, { uploadId: 'u', partSize: 4, partCount: 2 }, {
            signParts: vi.fn(), complete: vi.fn(),
        })).rejects.toMatchObject({ code: 'UPLOAD_FAILED' })
    })
})
