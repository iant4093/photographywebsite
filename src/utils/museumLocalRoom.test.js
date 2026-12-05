import { describe, expect, it, vi } from 'vitest'

vi.mock('../multiplayer/client', () => ({ openMuseumRoom: vi.fn(options => ({ options })) }))

describe('museum local room alias', () => {
    it('opens the in-browser room through the networked client', async () => {
        const { openMuseumLocalRoom } = await import('./museumLocalRoom')
        const onRoster = vi.fn()
        const requestFrames = vi.fn()
        expect(openMuseumLocalRoom(onRoster, requestFrames).options).toEqual({ url: 'local', onRosterChange: onRoster, requestFrames })
    })
})
