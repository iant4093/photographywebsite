import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const byPage = vi.fn(async url => `page:${url}`)
vi.mock('./museumPictures', () => ({ fetchMuseumPicture: (...rest) => byPage(...rest) }))

let workers
class FakeWorker {
    constructor() { workers.push(this); this.sent = []; this.terminate = vi.fn() }
    postMessage(data) { this.sent.push(data) }
}
const load = async () => (await import('./museumPictureLoader')).loadMuseumPicture

beforeEach(() => {
    workers = []
    vi.resetModules()
    byPage.mockClear()
    vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => vi.unstubAllGlobals())

describe('pictures through a worker', () => {
    it('asks one worker for all, and gives each its own', async () => {
        const loadMuseumPicture = await load()
        const [a, b] = [loadMuseumPicture('a', { targetWidth: 960 }), loadMuseumPicture('b')]
        expect(workers).toHaveLength(1)
        const [first, second] = workers[0].sent
        expect(first).toMatchObject({ url: 'a', targetWidth: 960 })
        workers[0].onmessage({ data: { id: second.id, bitmap: 'B' } })
        workers[0].onmessage({ data: { id: first.id, bitmap: 'A' } })
        expect(await Promise.all([a, b])).toEqual(['A', 'B'])
    })

    it('passes on what went wrong', async () => {
        const loadMuseumPicture = await load()
        const asked = loadMuseumPicture('a')
        workers[0].onmessage({ data: { id: workers[0].sent[0].id, name: 'Error', message: 'Museum cover request failed (404)' } })
        await expect(asked).rejects.toThrow('request failed (404)')
    })

    it('stops when nobody wants it any more, and throws away what comes too late', async () => {
        const loadMuseumPicture = await load()
        const controller = new AbortController()
        const asked = loadMuseumPicture('a', { signal: controller.signal })
        controller.abort(new Error('left'))
        await expect(asked).rejects.toThrow('left')
        const { id } = workers[0].sent[0]
        expect(workers[0].sent.at(-1)).toEqual({ id, stop: true })
        const close = vi.fn()
        workers[0].onmessage({ data: { id, bitmap: { close } } })
        expect(close).toHaveBeenCalled()
    })

    it('has the page do it where the worker failed, what was waiting as well', async () => {
        const loadMuseumPicture = await load()
        const asked = loadMuseumPicture('a')
        workers[0].onerror()
        expect(await asked).toBe('page:a')
        expect(await loadMuseumPicture('b')).toBe('page:b')
        expect(workers).toHaveLength(1)
    })

    it('has the page do it where there are no workers', async () => {
        vi.stubGlobal('Worker', undefined)
        expect(await (await load())('a')).toBe('page:a')
    })
})
