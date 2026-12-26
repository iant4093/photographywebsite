import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchAllAlbums } from './api'
import { museumAlbums, requestMuseumAlbums } from './museumAlbums'

vi.mock('./api', () => ({ fetchAllAlbums: vi.fn() }))

describe('the gallery\'s albums', () => {
    beforeEach(() => { fetchAllAlbums.mockReset() })

    it('are asked for once however often the page starts, and handed over once', async () => {
        fetchAllAlbums.mockResolvedValueOnce(['first']).mockResolvedValueOnce(['second'])
        requestMuseumAlbums()
        requestMuseumAlbums()
        expect(fetchAllAlbums).toHaveBeenCalledTimes(1)
        await expect(museumAlbums({})).resolves.toEqual(['first'])
        await expect(museumAlbums({})).resolves.toEqual(['second'])
    })

    it('hands a failure to whoever asks, and the next try is a new one', async () => {
        fetchAllAlbums.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(['back'])
        requestMuseumAlbums()
        await expect(museumAlbums({})).rejects.toThrow('offline')
        await expect(museumAlbums({})).resolves.toEqual(['back'])
    })

    it('does not hand over a list asked for long ago', async () => {
        vi.useFakeTimers()
        fetchAllAlbums.mockResolvedValueOnce(['old']).mockResolvedValueOnce(['new'])
        requestMuseumAlbums()
        vi.advanceTimersByTime(60_000)
        await expect(museumAlbums({})).resolves.toEqual(['new'])
        vi.useRealTimers()
    })
})
