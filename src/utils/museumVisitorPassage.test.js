import { expect, it } from 'vitest'
import { findMuseumPassagePainting, museumVisitorArrivalFrame, museumVisitorPassageFrame } from './museumVisitorPassage'

const painting = { id: 'print', position: [0, 2.5, 0], normal: [0, 0, 1] }
const pose = { x: 0, z: 2.35, yaw: 0, height: 0 }

it('accelerates toward the painting, stretches in depth and shrinks before reaching its surface', () => {
    const [start, early, midway, end] = [0, 0.3, 0.6, 1].map(progress => museumVisitorPassageFrame(pose, painting, progress))
    expect(start).toMatchObject({ z: pose.z, y: 0, width: 1, height: 1, length: 1, glow: 0 })
    expect(early.z - midway.z).toBeGreaterThan(start.z - early.z)
    expect(midway.length).toBeGreaterThan(2 * midway.width)
    expect(midway.y).toBeGreaterThan(start.y)
    expect(midway.glow).toBeGreaterThan(0.3)
    expect(end.z).toBeGreaterThan(0)
    expect(end.z).toBeLessThan(0.15)
    expect(end.width).toBeLessThan(0.05)
    expect(end.glow).toBe(0)
})

it('emerges at the portal, stretches into the room and settles into the live pose', () => {
    const destination = { ...pose, x: 0.45, yaw: Math.PI }
    const [start, early, midway, end] = [0, 0.24, 0.6, 1].map(progress => museumVisitorArrivalFrame(destination, painting, progress))
    expect(start).toMatchObject({ x: 0, z: 0.15, width: 0.045, glow: 0 })
    expect(start.y).toBeGreaterThan(2)
    expect(early.z - start.z).toBeGreaterThan(midway.z - early.z)
    expect(early.length).toBeGreaterThan(2 * early.width)
    expect(early.glow).toBeGreaterThan(0.5)
    expect(midway.y).toBeLessThan(early.y)
    expect(end).toMatchObject({ x: destination.x, z: destination.z, y: 0, width: 1, height: 1, length: 1, glow: 0 })
    expect(Math.cos(end.yaw - destination.yaw)).toBeCloseTo(1)
})

it('resolves the portal surface from either a museum room or an album wing', () => {
    expect(findMuseumPassagePainting({ rooms: [{ paintings: [] }, { paintings: [painting] }] }, painting.id)).toBe(painting)
    expect(findMuseumPassagePainting({ bays: [], portals: [painting] }, painting.id)).toBe(painting)
})
