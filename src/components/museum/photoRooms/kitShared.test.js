import { afterEach, describe, expect, it, vi } from 'vitest'

const frames = callback => window.setTimeout(() => callback({ timeRemaining: () => 10 }), 1)
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function gallery() {
    vi.resetModules()
    vi.stubGlobal('requestIdleCallback', frames)
    window.requestIdleCallback = frames
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ fillRect() {} }))
    vi.stubGlobal('createImageBitmap', async () => ({ width: 64, height: 64 }))
    return { still: await import('../../../utils/museumStill'), queue: await import('./themes/roomPrebuild'), kit: await import('./kit') }
}

describe('a picture two rooms wear', () => {
    afterEach(() => {
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
        delete window.requestIdleCallback
    })

    it('is painted for whichever of them is stepped into', async () => {
        const { still, queue, kit } = await gallery()
        const draw = vi.fn()
        const shared = () => kit.paintedTexture('shared-bough', 64, draw)
        // On the way past the photograph that opens on the one.
        const walk = setInterval(still.museumMoved, 10)
        still.museumMoved()
        queue.prebuildWhenIdle([shared])
        queue.claimPrebuilds('rooftop')
        await wait(60)
        expect(queue.prebuildsLeft('rooftop')).toBe(false)
        expect(draw).not.toHaveBeenCalled()
        // On to another's, which opens on the other, and straight in.
        still.museumTaken('photograph', true)
        queue.preferPrebuilds('forest')
        const texture = shared()
        clearInterval(walk)
        still.museumTaken('photograph', false)
        still.museumTaken('away', true)
        while (queue.finishAside('forest'));
        expect(draw).toHaveBeenCalledOnce()
        await texture.userData.ready
        expect(texture.image.width).toBe(64)
        // Back where the first is: nothing is painted twice.
        still.museumTaken('away', false)
        await wait(400)
        shared()
        await wait(50)
        expect(draw).toHaveBeenCalledOnce()
    })

    it('waits in line once for each room, however often it is asked for', async () => {
        const { still, queue, kit } = await gallery()
        still.museumTaken('photograph', true)
        queue.preferPrebuilds('zen')
        still.museumMoved()
        const walk = setInterval(still.museumMoved, 10)
        const write = vi.fn()
        for (let asked = 0; asked < 3; asked += 1) kit.signTexture('shared-sign', 8, 8, write)
        expect(queue.finishAside('zen')).toBe(false)
        expect(write).toHaveBeenCalledOnce()
        clearInterval(walk)
    })
})
