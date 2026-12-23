import { expect, it } from 'vitest'
import { MUSEUM_FRAME_STYLES, museumFrameStyle } from './museumFrameStyles'
import { albumFrameGeometry } from './museumAlbumFrame'
import { createMuseumGalleryFrameGeometry, MUSEUM_GALLERY_FRAME } from './museumFixtureGeometry'

it('gives albums every style of frame, and each album always the same one', () => {
    const styles = Array.from({ length: 60 }, (_, index) => museumFrameStyle(`album-${index}`))
    expect(new Set(styles).size).toBe(MUSEUM_FRAME_STYLES)
    expect(museumFrameStyle('album-7')).toBe(styles[7])
})

it('keeps every style off the picture, on the wall, and light', () => {
    const [sightX, sightY] = MUSEUM_GALLERY_FRAME.sight
    for (let style = 0; style < MUSEUM_FRAME_STYLES; style += 1) {
        const { gilt } = createMuseumGalleryFrameGeometry(style)
        const at = gilt.getAttribute('position')
        expect(at.count / 3).toBeLessThan(1000)
        for (let index = 0; index < at.count; index += 1) {
            const [x, y] = [Math.abs(at.getX(index)), Math.abs(at.getY(index))]
            expect(x > sightX - 0.041 || y > sightY - 0.041).toBe(true)
            expect(x).toBeLessThan(MUSEUM_GALLERY_FRAME.halfWidth + 0.01)
        }
        gilt.computeBoundingBox()
        expect(gilt.boundingBox.max.z).toBeLessThan(MUSEUM_GALLERY_FRAME.maxZ + 0.02)
        const album = albumFrameGeometry(2, 1.4, style).getAttribute('position')
        for (let index = 0; index < album.count; index += 1) {
            if (album.getY(index) < 0.9) expect(Math.abs(album.getX(index)) > 0.99 || Math.abs(album.getY(index)) > 0.69).toBe(true)
        }
    }
})
