import { describe, expect, it } from 'vitest'
import { buildMuseumLayout } from './museumLayout'
import { createMuseumDemoCrowd, MUSEUM_DEMO_CROWD_MAX, museumDemoCrowdCount } from './museumCrowdDemo'
import { isMuseumVisitorPositionWalkable } from './museumVisitorMotion'

describe('museum demo crowd', () => {
    it('reads a visitor count from the development flag', () => {
        expect(museumDemoCrowdCount('12')).toBe(12)
        expect(museumDemoCrowdCount('99')).toBe(MUSEUM_DEMO_CROWD_MAX)
        expect(museumDemoCrowdCount('0')).toBeNull()
        expect(museumDemoCrowdCount('many')).toBeNull()
        expect(museumDemoCrowdCount(null)).toBeNull()
    })

    it('places a spread-out crowd of walkers and dancers on open floor', () => {
        const layout = buildMuseumLayout([])
        const crowd = createMuseumDemoCrowd(layout, 'museum:test', 12, 10_000)
        expect(crowd).toHaveLength(12)
        expect(new Set(crowd.map(visitor => visitor.id)).size).toBe(12)
        expect(new Set(crowd.map(visitor => visitor.avatar.id)).size).toBe(10)
        for (const visitor of crowd) {
            expect(isMuseumVisitorPositionWalkable(layout, visitor.pose.x, visitor.pose.z)).toBe(true)
            if (visitor.path) expect(visitor.path.every(([x, z]) => isMuseumVisitorPositionWalkable(layout, x, z))).toBe(true)
            else expect(visitor.pose.emote.startedAt).toBeLessThanOrEqual(10_000)
        }
        expect(crowd.filter(visitor => visitor.pose.emote)).toHaveLength(4)
        const distances = crowd.map(visitor => Math.hypot(visitor.pose.x - layout.spawn[0], visitor.pose.z - layout.spawn[2]))
        expect(Math.min(...distances)).toBeLessThan(6)
        expect(Math.max(...distances)).toBeGreaterThan(15)
    })
})
