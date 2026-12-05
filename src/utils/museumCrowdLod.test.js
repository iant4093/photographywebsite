import { describe, expect, it } from 'vitest'
import { Frustum, Matrix4, PerspectiveCamera, Sphere } from 'three'
import {
    MUSEUM_CROWD_LOD_PROFILES, museumCrowdDetail, museumCrowdLodProfile, museumCrowdUpdateDue, museumVisitorInView, planMuseumCrowdLod,
} from './museumCrowdLod'

const phone = MUSEUM_CROWD_LOD_PROFILES.touch
const desktop = MUSEUM_CROWD_LOD_PROFILES.desktop
const visitor = (id, distance, extra = {}) => ({ id, distance, inView: true, ...extra })

describe('museum crowd level of detail', () => {
    it('picks the phone profile for touch controls', () => {
        expect(museumCrowdLodProfile(true)).toBe(phone)
        expect(museumCrowdLodProfile(false)).toBe(desktop)
    })

    it('caps fully animated visitors at the nearest few in view', () => {
        const crowd = Array.from({ length: 12 }, (_, index) => visitor(`v${index}`, 1 + index * 0.5))
        const plan = planMuseumCrowdLod(crowd, phone)
        const full = [...plan].filter(([, tier]) => tier === 'full').map(([id]) => id)
        expect(full).toEqual(['v0', 'v1', 'v2'])
        expect(plan.get('v3')).toBe('mid')
    })

    it('drops to far detail beyond the middle distance', () => {
        const plan = planMuseumCrowdLod([visitor('near', 2), visitor('mid', 10), visitor('far', 30)], phone)
        expect(Object.fromEntries(plan)).toEqual({ near: 'full', mid: 'mid', far: 'far' })
    })

    it('gives full-detail slots to visitors in view before nearer ones behind the camera', () => {
        const plan = planMuseumCrowdLod([
            visitor('behind-1', 1, { inView: false }), visitor('behind-2', 1.2, { inView: false }),
            visitor('behind-3', 1.4, { inView: false }), visitor('ahead', 5),
        ], phone)
        expect(plan.get('ahead')).toBe('full')
        expect(plan.get('behind-3')).toBe('mid')
    })

    it('always keeps a pinned visitor at full detail', () => {
        const plan = planMuseumCrowdLod([visitor('a', 1), visitor('b', 2), visitor('c', 3), visitor('crossing', 40, { pinned: true })], phone)
        expect(plan.get('crossing')).toBe('full')
        expect([...plan.values()].filter(tier => tier === 'full')).toHaveLength(phone.fullDetail)
    })

    it('holds a level across a threshold until the visitor is clearly past it', () => {
        const edge = phone.fullDistance + 0.4
        expect(planMuseumCrowdLod([visitor('a', edge)], phone).get('a')).toBe('mid')
        expect(planMuseumCrowdLod([visitor('a', edge)], phone, new Map([['a', 'full']])).get('a')).toBe('full')
        expect(planMuseumCrowdLod([visitor('a', edge + 1)], phone, new Map([['a', 'full']])).get('a')).toBe('mid')
        const farEdge = phone.midDistance + 0.4
        expect(planMuseumCrowdLod([visitor('a', farEdge)], phone, new Map([['a', 'mid']])).get('a')).toBe('mid')
        expect(planMuseumCrowdLod([visitor('a', farEdge)], phone, new Map([['a', 'far']])).get('a')).toBe('far')
    })

    it('spreads reduced-rate updates over frames and never updates a culled visitor', () => {
        const due = (tier, slot) => Array.from({ length: 8 }, (_, frame) => museumCrowdUpdateDue(tier, frame, slot, phone))
        expect(due('full', 0).every(Boolean)).toBe(true)
        expect(due('mid', 0).filter(Boolean)).toHaveLength(8 / phone.midInterval)
        expect(due('far', 0).filter(Boolean)).toHaveLength(8 / phone.farInterval)
        expect(due('far', 1)).not.toEqual(due('far', 0))
        expect(due('culled', 0).some(Boolean)).toBe(false)
        expect(Array.from({ length: 6 }, (_, frame) => museumCrowdUpdateDue('far', frame, 0, desktop)).filter(Boolean)).toHaveLength(2)
    })

    it('keeps secondary motion and contact shadows for close, full-detail visitors only', () => {
        expect(museumCrowdDetail('full', 2, phone)).toEqual({ secondary: true, contactShadows: true })
        expect(museumCrowdDetail('full', phone.shadowDistance + 1, phone)).toEqual({ secondary: true, contactShadows: false })
        expect(museumCrowdDetail('mid', 2, phone)).toEqual({ secondary: false, contactShadows: false })
        expect(museumCrowdDetail('culled', 2, phone)).toEqual({ secondary: false, contactShadows: false })
    })

    it('culls with a sphere that still catches limbs past the frame edge', () => {
        const camera = new PerspectiveCamera(70, 16 / 9, 0.08, 220)
        camera.position.set(0, 1.94, 0)
        camera.lookAt(0, 1.94, -1)
        camera.updateMatrixWorld()
        const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
        const sphere = new Sphere()
        expect(museumVisitorInView(frustum, sphere, 0, 0, -5)).toBe(true)
        expect(museumVisitorInView(frustum, sphere, 0, 0, 5)).toBe(false)
        // Body centre just outside the left edge at 4 m: an outstretched arm can still show.
        expect(museumVisitorInView(frustum, sphere, -8.2, 0, -4)).toBe(true)
        expect(museumVisitorInView(frustum, sphere, -14, 0, -4)).toBe(false)
        // A portal stretch scales the sphere with the body.
        expect(museumVisitorInView(frustum, sphere, -12, 0, -4, 3)).toBe(true)
    })
})
