import { expect, it } from 'vitest'
import { MUSEUM_PHOTO, museumPhotoMoment, museumPhotoStarted } from './museumAvatarPhoto'

it('has each visitor take a picture now and then, whole, and at the same moment on every page', () => {
    const start = 1766400000000
    for (const seed of [7, 991, 123456789]) {
        const times = []
        let last = null
        for (let wall = start; wall < start + 20 * MUSEUM_PHOTO.every; wall += 100) {
            const seconds = museumPhotoMoment(seed, wall)
            expect(museumPhotoMoment(seed, wall)).toBe(seconds)
            if (seconds !== null && last === null) times.push(wall)
            // It begins at the beginning and runs to the end.
            if (seconds !== null) expect(seconds - (last ?? 0)).toBeLessThan(0.11)
            else if (last !== null) expect(last).toBeGreaterThan(MUSEUM_PHOTO.seconds - 0.11)
            last = seconds
        }
        expect(times.length).toBeGreaterThan(2)
        expect(times.length).toBeLessThan(17)
    }
    const at = Array.from({ length: 400 }, (_, index) => start + index * 1000)
    expect(at.map(wall => museumPhotoMoment(7, wall) !== null)).not.toEqual(at.map(wall => museumPhotoMoment(8, wall) !== null))
})

it('never comes in halfway through', () => {
    expect(museumPhotoStarted(null, 60)).toBe(false)
    expect(museumPhotoStarted(4, 5)).toBe(false)
    expect(museumPhotoStarted(4, 6.9)).toBe(false)
    expect(museumPhotoStarted(0, 3.1)).toBe(true)
    expect(museumPhotoStarted(6.5, 9.6)).toBe(true)
    // There before this page first saw them.
    expect(museumPhotoStarted(4, Infinity)).toBe(true)
})
