import { describe, expect, it } from 'vitest'
import { museumDaylight } from './museumDaylight'
import {
    GALLERY_HAPPENINGS, MUSEUM_PIGEON_VISIT, museumCloudShadow, museumFlickerLevel, museumGalleryLightTargets, museumGalleryRoomAt,
    museumGustAmount, museumMeteorProgress, museumPigeonPose, museumPigeonSheltering, museumRainAmount,
} from './museumGallerySky'

const at = (hour, minute = 0) => museumDaylight(new Date(2026, 2, 21, hour, minute))

describe('gallery sky', () => {
    it('names every happening uniquely under the gallery prefix', () => {
        const ids = Object.values(GALLERY_HAPPENINGS).map(happening => happening.id)
        expect(new Set(ids).size).toBe(ids.length)
        for (const happening of Object.values(GALLERY_HAPPENINGS)) {
            expect(happening.id.startsWith('gallery-')).toBe(true)
            expect(happening.seconds).toBeLessThan(happening.every)
        }
    })

    it('lights the room brighter and cooler by day, warmer with the lamps at night', () => {
        const noon = museumGalleryLightTargets(at(13))
        const night = museumGalleryLightTargets(at(23))
        expect(noon.ambient).toBeGreaterThan(night.ambient)
        expect(noon.hemisphere).toBeGreaterThan(night.hemisphere)
        expect(night.lamps).toBeGreaterThan(noon.lamps)
        expect(night.lampWarmth).toBeGreaterThan(noon.lampWarmth)
        expect(noon.shaftStrength).toBeGreaterThan(night.shaftStrength * 5)
        expect(night.night).toBeGreaterThan(0.95)
        expect(noon.night).toBe(0)
        // Cooler by day: the ambient tint loses red relative to blue.
        expect(noon.ambientTint[2] / noon.ambientTint[0]).toBeGreaterThan(night.ambientTint[2] / night.ambientTint[0])
        // A sunset beam is warm.
        const sunset = museumGalleryLightTargets(at(18, 45))
        expect(sunset.shaftColor[0]).toBeGreaterThan(sunset.shaftColor[2])
    })

    it('dims the sun and hides the stars under rain, and warms the lamps late in December', () => {
        const clear = museumGalleryLightTargets(at(13))
        const rainy = museumGalleryLightTargets(at(13), { overcast: 1 })
        expect(rainy.shaftStrength).toBeLessThan(clear.shaftStrength)
        expect(museumGalleryLightTargets(at(23), { overcast: 1 }).night).toBe(0)
        expect(museumGalleryLightTargets(at(23), { festive: true }).lampWarmth).toBeGreaterThan(museumGalleryLightTargets(at(23)).lampWarmth)
    })

    it('builds and clears a shower, and lets a gust die away', () => {
        expect(museumRainAmount(0)).toBe(0)
        expect(museumRainAmount(0.5)).toBe(1)
        expect(museumRainAmount(1)).toBe(0)
        expect(museumGustAmount(2)).toBe(1)
        expect(museumGustAmount(9)).toBeLessThan(0.01)
    })

    it('flickers in short dips and is steady otherwise', () => {
        expect(museumFlickerLevel(0.45)).toBeLessThan(0.6)
        expect(museumFlickerLevel(2)).toBe(1)
        expect(museumFlickerLevel(6)).toBe(1)
        for (let t = 0; t < 7; t += 0.01) {
            expect(museumFlickerLevel(t)).toBeGreaterThanOrEqual(0.35)
            expect(museumFlickerLevel(t)).toBeLessThanOrEqual(1)
        }
    })

    it('shows a shooting star only for a moment', () => {
        expect(museumMeteorProgress(0)).toBe(-1)
        expect(museumMeteorProgress(2.5)).toBeGreaterThan(0)
        expect(museumMeteorProgress(7)).toBe(-1)
    })

    it('lands the pigeon on the glass, keeps it there while it walks, and flies it off', () => {
        const seeds = [0.2, 0.7, 0.9, 0.3]
        const landing = museumPigeonPose(0.2, seeds)
        expect(landing.lift).toBeGreaterThan(0.5)
        expect(landing.wings).toBeGreaterThan(0.5)
        let previous = null
        for (let t = MUSEUM_PIGEON_VISIT.land; t <= MUSEUM_PIGEON_VISIT.leave; t += 0.1) {
            const pose = museumPigeonPose(t, seeds)
            expect(pose.lift).toBe(0)
            expect(Math.abs(pose.x)).toBeLessThanOrEqual(MUSEUM_PIGEON_VISIT.halfX)
            expect(Math.abs(pose.z)).toBeLessThanOrEqual(MUSEUM_PIGEON_VISIT.halfZ)
            // It walks: no jumps between frames.
            if (previous) expect(Math.hypot(pose.x - previous.x, pose.z - previous.z)).toBeLessThan(0.1)
            previous = { ...pose }
        }
        const leaving = museumPigeonPose(MUSEUM_PIGEON_VISIT.leave + 1.5, seeds)
        expect(leaving.lift).toBeGreaterThan(0.3)
        expect(museumPigeonPose(MUSEUM_PIGEON_VISIT.gone + 1, seeds).visible).toBe(0)
    })

    it('finds the side room a visitor stands in', () => {
        const rooms = [{ id: 'a', centerX: 10, centerZ: 0, depth: 8, width: 6 }]
        expect(museumGalleryRoomAt(rooms, 11, 1)?.id).toBe('a')
        expect(museumGalleryRoomAt(rooms, 0, 0)).toBe(null)
    })

    it('keeps the pigeon away whenever rain overlaps its visit', () => {
        const rain = { start: 1000, end: 1000 + GALLERY_HAPPENINGS.rain.seconds }
        const rainAt = seconds => (seconds >= rain.start && seconds <= rain.end ? rain : null)
        expect(museumPigeonSheltering(500, rainAt)).toBe(false)
        // Rain arrives mid-visit, is under way at the start, or is ending.
        expect(museumPigeonSheltering(990, rainAt)).toBe(true)
        expect(museumPigeonSheltering(1100, rainAt)).toBe(true)
        expect(museumPigeonSheltering(rain.end + 10, rainAt)).toBe(false)
    })

    it('sweeps a cloud shadow across the opening and fades it at both ends', () => {
        expect(museumCloudShadow(0).depth).toBe(0)
        expect(museumCloudShadow(1).depth).toBe(0)
        expect(museumCloudShadow(0.5).depth).toBe(1)
        expect(museumCloudShadow(0.1).position).toBeLessThan(museumCloudShadow(0.9).position)
    })
})
