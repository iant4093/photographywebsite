import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMediaUploadSession, createUploadConcurrency } from './mediaUpload'
import { createUploadProgress } from './uploadProgress'

const api = vi.hoisted(() => ({
    requestUploadUrls: vi.fn(), uploadFileToS3: vi.fn(),
    uploadMultipartToS3: vi.fn(), signUploadParts: vi.fn(), completeMultipartUpload: vi.fn(),
}))
vi.mock('./api', () => api)
vi.mock('./adminApi', () => api)

const entries = (count = 1) => Array.from({ length: count }, (_, i) => ({ file: new File(['photo'], `${i}.jpg`, { type: 'image/jpeg' }) }))
function setup(files = entries()) {
    const session = createMediaUploadSession({ albumId: 'album', s3Prefix: 'albums/album/', entries: files })
    const getIdToken = vi.fn().mockResolvedValue('fresh-token')
    const prepare = vi.fn().mockResolvedValue({ thumbnail: new Blob(['thumb'], { type: 'image/jpeg' }), width: 400, height: 300, blurhash: 'hash' })
    const transfer = createUploadProgress(files.map(({ file }) => file))
    return { session, getIdToken, prepare, transfer, files }
}
async function finish(promise) {
    // Attach both handlers before advancing timers, including rejected cases.
    const result = promise.then(value => ({ value }), error => ({ error }))
    await vi.runAllTimersAsync()
    return result
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.resetAllMocks()
    let id = 0
    api.requestUploadUrls.mockImplementation(async (_token, albumId, files) => ({
        uploads: files.map(({ kind }) => ({ key: `albums/${albumId}/${kind}/${id++}.jpg`, uploadUrl: `https://upload.test/${kind}/${id}`, requiredHeaders: { 'x-amz-tagging': 'visibility=pending' } })),
    }))
    api.uploadFileToS3.mockImplementation(async (_url, file, _headers, { onProgress }) => { onProgress({ loaded: file.size }) })
})
afterEach(() => vi.useRealTimers())

describe('bounded, resumable media uploads', () => {
    it('uploads 220 photos in order, bounds preparation and authorization, and refreshes the token per request', async () => {
        const options = setup(entries(220))
        let preparing = 0
        let maxPreparing = 0
        options.prepare.mockImplementation(async () => {
            preparing += 1
            maxPreparing = Math.max(maxPreparing, preparing)
            await new Promise(resolve => setTimeout(resolve, 2))
            preparing -= 1
            return { thumbnail: new Blob(['t']), width: 400, height: 300 }
        })
        const { value } = await finish(options.session.run(options))
        expect(value).toHaveLength(220)
        expect(value.map(item => item.originalFilename)).toEqual(options.files.map(({ file }) => file.name))
        expect(api.uploadFileToS3).toHaveBeenCalledTimes(440)
        expect(api.requestUploadUrls.mock.calls.length).toBeLessThanOrEqual(110)
        expect(api.requestUploadUrls.mock.calls.every(call => call[2].length <= 8)).toBe(true)
        expect(options.getIdToken).toHaveBeenCalledTimes(api.requestUploadUrls.mock.calls.length)
        expect(maxPreparing).toBeLessThanOrEqual(2)
        expect(options.transfer.snapshot()).toMatchObject({ completedFiles: 220, loadedBytes: 1320, totalBytes: 1320 })
    })

    it('waits for in-flight work, reuses each successful part, and does not reprocess or resign completed files', async () => {
        const options = setup(entries(5))
        let releaseThumbnail
        api.uploadFileToS3.mockImplementation(async (url, file, _headers, { onProgress }) => {
            if (url.endsWith('/original/1')) throw new Error('offline')
            if (url.endsWith('/thumbnail/2')) await new Promise(resolve => { releaseThumbnail = resolve })
            onProgress({ loaded: file.size })
        })
        let settled = false
        const first = options.session.run(options).catch(error => { settled = true; return error })
        await vi.advanceTimersByTimeAsync(10)
        expect(settled).toBe(false)
        releaseThumbnail()
        await vi.runAllTimersAsync()
        expect((await first).message).toBe('offline')
        const successes = api.uploadFileToS3.mock.calls.filter(([url]) => !url.endsWith('/original/1')).length
        api.uploadFileToS3.mockImplementation(async (_url, file, _headers, { onProgress }) => onProgress({ loaded: file.size }))
        options.transfer = createUploadProgress(options.files.map(({ file }) => file))
        expect((await finish(options.session.run(options))).value).toHaveLength(5)
        expect(api.uploadFileToS3).toHaveBeenCalledTimes(11) // ten objects plus one failed attempt
        expect(successes).toBeGreaterThan(0)
        expect(options.prepare).toHaveBeenCalledTimes(5)
        expect(options.transfer.snapshot()).toMatchObject({ completedFiles: 5, loadedBytes: 50, totalBytes: 50 })
    })

    it('retries expired permissions once and commits the newly issued key', async () => {
        const options = setup()
        api.uploadFileToS3.mockRejectedValueOnce({ status: 403 })
        const { value } = await finish(options.session.run(options))
        expect(api.requestUploadUrls).toHaveBeenCalledTimes(2)
        expect(api.requestUploadUrls.mock.calls[1][2]).toHaveLength(1)
        expect(value[0].rawKey).toBe('albums/album/original/2.jpg')
        expect(api.uploadFileToS3).toHaveBeenCalledTimes(3)
    })

    it('surfaces repeated 403s and malformed permissions instead of looping or saving', async () => {
        const options = setup()
        api.uploadFileToS3.mockRejectedValue({ status: 403 })
        expect((await finish(options.session.run(options))).error).toMatchObject({ status: 403 })
        expect(api.uploadFileToS3).toHaveBeenCalledTimes(4)
        api.requestUploadUrls.mockResolvedValue({ uploads: [] })
        expect((await finish(options.session.run(options))).error.message).toMatch(/incomplete/)
    })

    it('saves the edited details after a save without an answer, whether or not it had arrived', async () => {
        const lost = Object.assign(new Error('lost'), { code: 'NETWORK_ERROR' })
        const conflict = Object.assign(new Error('conflict'), { status: 409 })
        const first = { title: 'A', visibility: 'public' }
        const second = { title: 'B', visibility: 'private' }
        const third = { title: 'C', visibility: 'private' }
        // `stored` is the request the server knows the album by.
        const attempt = (session, body, { stored, failure } = {}) => {
            const sent = []
            const create = vi.fn(async (next) => {
                sent.push(next.title)
                if (failure) throw failure
                if (stored && stored !== next) throw conflict
                return { saved: next.title }
            })
            const update = vi.fn(async () => ({ updated: body.title }))
            return session.commit(body, { create, update }).then(value => ({ value, sent }), error => ({ error, sent }))
        }

        // It never arrived: only the new details are sent.
        let { session } = setup()
        expect(await attempt(session, first, { failure: lost })).toMatchObject({ error: lost })
        expect(await attempt(session, second)).toEqual({ value: { saved: 'B' }, sent: ['B'] })

        // It arrived: the album is found again and changed, after several tries too.
        session = setup().session
        await attempt(session, first, { failure: lost })
        await attempt(session, second, { failure: { status: 504 } })
        expect(await attempt(session, third, { stored: second })).toEqual({ value: { updated: 'C' }, sent: ['C', 'A', 'B'] })

        // Pressing save again with nothing edited repeats the same request.
        session = setup().session
        await attempt(session, first, { failure: lost })
        expect(await attempt(session, { ...first }, { failure: conflict })).toMatchObject({ error: conflict, sent: ['A'] })
        expect(await attempt(session, second, { stored: first })).toEqual({ value: { updated: 'B' }, sent: ['B', 'A'] })

        // Refused details are forgotten, an unanswered save is not.
        session = setup().session
        await attempt(session, first, { failure: lost })
        await attempt(session, second, { failure: { status: 400 } })
        expect(await attempt(session, third, { stored: first })).toEqual({ value: { updated: 'C' }, sent: ['C', 'A'] })

        // Without an earlier save a conflict is shown as it is.
        expect(await attempt(setup().session, first, { failure: conflict })).toMatchObject({ error: conflict, sent: ['A'] })
    })

    it('can retry authorization/preparation errors without uploading again', async () => {
        const options = setup()
        options.prepare.mockRejectedValueOnce(new Error('decode'))
        expect((await finish(options.session.run(options))).error.message).toBe('decode')
        options.getIdToken.mockRejectedValueOnce(new Error('sign in'))
        expect((await finish(options.session.run(options))).error.message).toBe('sign in')
        expect((await finish(options.session.run(options))).value).toHaveLength(1)
        const previous = api.uploadFileToS3.mock.calls.length
        expect((await finish(options.session.run(options))).value).toHaveLength(1)
        expect(api.uploadFileToS3).toHaveBeenCalledTimes(previous)
        expect(options.session.matches(options.files)).toBe(true)
        expect(options.session.matches(entries())).toBe(false)
        expect(options.session.matches(options.files, 'different-album')).toBe(false)
        expect(options.session.matches([{ ...options.files[0], time: 2 }])).toBe(false)
    })

    it('forwards cancellation into preparation so a stalled decoder releases the session', async () => {
        const options = setup()
        let preparationSignal
        options.prepare.mockImplementation((_entry, _index, _total, { signal }) => new Promise((_resolve, reject) => {
            preparationSignal = signal
            signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')), { once: true })
        }))
        const result = options.session.run(options).catch(error => error)
        await vi.advanceTimersByTimeAsync(1)
        expect(preparationSignal).toBeInstanceOf(AbortSignal)
        options.session.cancel()
        expect((await result).name).toBe('AbortError')
        expect(preparationSignal.aborted).toBe(true)
        expect(api.uploadFileToS3).not.toHaveBeenCalled()
    })

    it('cancels before authorization and refuses overlapping runs', async () => {
        const options = setup()
        const first = options.session.run(options).catch(error => error)
        await expect(options.session.run(options)).rejects.toThrow(/already running/)
        options.session.cancel()
        await vi.runAllTimersAsync()
        expect((await first).name).toBe('AbortError')
        expect(api.uploadFileToS3).not.toHaveBeenCalled()
    })
})

describe('adaptive transfer concurrency', () => {
    it('keeps four only after a meaningful measured throughput gain', () => {
        for (const [probe, expected] of [[400, 4], [201, 2]]) {
            const controller = createUploadConcurrency({ effectiveType: '4g' })
            controller.observe(200, 1000, 2)
            expect(controller.limit).toBe(2)
            controller.observe(200, 1000, 2)
            expect(controller.limit).toBe(4)
            controller.observe(probe, 1000, 4)
            expect(controller.limit).toBe(expected)
            controller.observe(100000, 1, 4)
            expect(controller.limit).toBe(expected)
        }
    })
    it('does not probe on a slow or metered connection, or learn from partial windows', () => {
        for (const connection of [{ saveData: true }, { effectiveType: 'slow-2g' }, { effectiveType: '2g' }, { effectiveType: '3g' }]) {
            const controller = createUploadConcurrency(connection)
            for (let i = 0; i < 8; i++) controller.observe(1000, 100, 2)
            expect(controller.limit).toBe(2)
        }
        const controller = createUploadConcurrency({})
        controller.observe(100, 0, 2)
        controller.observe(100, 100, 1)
        expect(controller.limit).toBe(2)
    })
})

it('cancels a stalled token refresh and allows retry before the old callback arrives', async () => {
    const options = setup()
    let oldToken
    options.getIdToken.mockImplementationOnce(() => new Promise(resolve => { oldToken = resolve }))
    const first = options.session.run(options).catch(error => error)
    await vi.advanceTimersByTimeAsync(5)
    options.session.cancel()
    expect((await first).name).toBe('AbortError')
    expect(api.requestUploadUrls).not.toHaveBeenCalled()
    expect((await finish(options.session.run(options))).value).toHaveLength(1)
    oldToken('stale-token')
    await vi.runAllTimersAsync()
    expect(api.requestUploadUrls).toHaveBeenCalledOnce()
    expect(api.requestUploadUrls.mock.calls[0][0]).toBe('fresh-token')
})

describe('big video part uploads', () => {
    const video = () => [{ file: new File(['v'.repeat(20)], 'render.mp4', { type: 'video/mp4' }), time: 1 }]
    function videoSetup() {
        const options = setup(video())
        options.session = createMediaUploadSession({ albumId: 'album', s3Prefix: 'albums/album/', entries: options.files, video: true })
        let id = 0
        api.requestUploadUrls.mockImplementation(async (_token, albumId, files) => ({
            uploads: files.map(({ kind }) => kind === 'original'
                ? { key: `albums/${albumId}/original/v${id++}.mp4`, multipart: { uploadId: `upload-${id}`, partSize: 8, partCount: 3 } }
                : { key: `albums/${albumId}/thumbnail/${id++}.jpg`, uploadUrl: `https://upload.test/thumbnail/${id}`, requiredHeaders: {} }),
        }))
        return options
    }

    it('asks for part uploads and sends the video through them with fresh tokens', async () => {
        const options = videoSetup()
        api.uploadMultipartToS3.mockImplementation(async (file, _plan, { signParts, complete, onProgress }) => {
            await signParts([1, 2])
            await complete()
            onProgress({ loaded: file.size, total: file.size })
        })
        const { value } = await finish(options.session.run(options))
        expect(api.requestUploadUrls.mock.calls[0][3]).toMatchObject({ multipart: true })
        expect(value[0].rawKey).toBe('albums/album/original/v0.mp4')
        const reference = { key: 'albums/album/original/v0.mp4', uploadId: 'upload-1', size: 20 }
        expect(api.signUploadParts).toHaveBeenCalledWith('fresh-token', 'album', reference, [1, 2], expect.anything())
        expect(api.completeMultipartUpload).toHaveBeenCalledWith('fresh-token', 'album', reference, expect.anything())
        expect(api.uploadFileToS3).toHaveBeenCalledOnce() // only the thumbnail
        expect(options.transfer.snapshot()).toMatchObject({ completedFiles: 1 })
    })

    it('resumes the same part upload on retry instead of starting the video over', async () => {
        const options = videoSetup()
        api.uploadMultipartToS3.mockImplementationOnce(async (_file, plan) => {
            plan.done = new Set([1, 2])
            throw new Error('offline')
        })
        expect((await finish(options.session.run(options))).error.message).toBe('offline')
        api.uploadMultipartToS3.mockImplementation(async () => {})
        const { value } = await finish(options.session.run(options))
        expect(value[0].rawKey).toBe('albums/album/original/v0.mp4')
        expect(api.requestUploadUrls).toHaveBeenCalledOnce()
        expect([...api.uploadMultipartToS3.mock.calls[1][1].done]).toEqual([1, 2])
    })

    it('starts a fresh part upload when S3 has already discarded the old one', async () => {
        const options = videoSetup()
        api.uploadMultipartToS3.mockRejectedValueOnce({ status: 404 })
        expect((await finish(options.session.run(options))).error).toEqual({ status: 404 })
        api.uploadMultipartToS3.mockImplementation(async () => {})
        const { value } = await finish(options.session.run(options))
        expect(api.requestUploadUrls).toHaveBeenCalledTimes(2)
        expect(api.requestUploadUrls.mock.calls[1][2]).toEqual([expect.objectContaining({ kind: 'original' })])
        expect(value[0].rawKey).toBe('albums/album/original/v2.mp4')
    })
})

