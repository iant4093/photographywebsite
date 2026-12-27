import { afterEach, expect, it, vi } from 'vitest'

const page = vi.hoisted(() => ({ load: () => ({ default: () => null }) }))
vi.mock('../pages/ImmersiveGallery', () => page.load())
vi.mock('../pages/ImmersiveGalleryDesktop', () => ({ default: () => null }))
vi.mock('../components/museum/MuseumAlbumWing', () => ({ default: () => null }))
vi.mock('../components/museum/MuseumDressing.jsx', () => ({ default: () => null }))
vi.mock('./museumAhead', () => ({ openMuseumAtOnce: vi.fn() }))
import { loadedGalleryPage, warmDirectGallery } from './routePreload'
import { openMuseumAtOnce } from './museumAhead'

afterEach(() => { vi.useRealTimers() })

it('asks for nothing of the gallery on any other page', () => {
    for (const path of ['/', '/explore', '/explore/colors', '/album/immersive-gallery']) expect(warmDirectGallery(path)).toBeNull()
    expect(openMuseumAtOnce).not.toHaveBeenCalled()
})

it('has the gallery to show once it says so, when it was opened straight from a link', async () => {
    expect(loadedGalleryPage()).toBeNull()
    await warmDirectGallery('/explore/immersive-gallery/')
    expect(loadedGalleryPage()).toBeTypeOf('function')
    await vi.waitFor(() => expect(openMuseumAtOnce).toHaveBeenCalled())
})
