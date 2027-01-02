import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('../pages/ImmersiveGalleryDesktop', () => ({ default: () => null }))
vi.mock('./museumAlbums', () => ({ requestMuseumAlbums: vi.fn() }))
vi.mock('./museumSupport', () => ({ supportsImmersiveGallery: vi.fn(() => true) }))

let connection
beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    connection = {}
    Object.defineProperty(navigator, 'connection', { configurable: true, get: () => connection })
})
afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    delete navigator.connection
})

it('gets the code ready when Explore has settled, and the albums only when somebody is about to open it', async () => {
    const { requestMuseumAlbums } = await import('./museumAlbums')
    const { supportsImmersiveGallery } = await import('./museumSupport')
    const { prepareImmersiveGallery, prepareImmersiveGalleryWhenIdle } = await import('./museumAhead')
    const stop = prepareImmersiveGalleryWhenIdle()
    expect(supportsImmersiveGallery).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(6000)
    expect(supportsImmersiveGallery).toHaveBeenCalled()
    expect(requestMuseumAlbums).not.toHaveBeenCalled()
    prepareImmersiveGallery({ sure: true })
    expect(requestMuseumAlbums).toHaveBeenCalled()
    stop()
})

it('spares a slow or metered connection', async () => {
    const { supportsImmersiveGallery } = await import('./museumSupport')
    const { prepareImmersiveGallery } = await import('./museumAhead')
    for (const slow of [{ saveData: true }, { effectiveType: '3g' }]) {
        connection = slow
        prepareImmersiveGallery({ sure: true })
    }
    expect(supportsImmersiveGallery).not.toHaveBeenCalled()
})

it('goes on behind the start panel while the pointer is on its way to a button', async () => {
    const { museumArrived, museumQuietFor, museumUntouchedFor } = await import('./museumAhead')
    museumArrived()
    await vi.advanceTimersByTimeAsync(400)
    window.dispatchEvent(new Event('pointermove'))
    expect([museumQuietFor(300), museumUntouchedFor(300)]).toEqual([false, true])
    window.dispatchEvent(new Event('pointerdown'))
    expect(museumUntouchedFor(300)).toBe(false)
    await vi.advanceTimersByTimeAsync(400)
    expect(museumUntouchedFor(300)).toBe(true)
})

it('builds nothing while the page is being used, until the gallery is there', async () => {
    const { museumArrived, museumMayBuild, prepareImmersiveGallery } = await import('./museumAhead')
    prepareImmersiveGallery()
    window.dispatchEvent(new Event('wheel'))
    expect(museumMayBuild()).toBe(false)
    await vi.advanceTimersByTimeAsync(400)
    expect(museumMayBuild()).toBe(true)
    window.dispatchEvent(new Event('wheel'))
    museumArrived()
    expect(museumMayBuild()).toBe(true)
})
