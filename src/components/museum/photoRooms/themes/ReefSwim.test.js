import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { seeded } from '../kit'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { clearOfGlass, CRABS, createSchool, GLASS, mantaPath, pose, stepSchool, WHALE_ROUTE } from './ReefSwim'
import { FAR_FISH, FISH } from './ReefCreatures'

const inGlass = (x, y, z) => Math.hypot(x / GLASS.rx, Math.max(0, y) / GLASS.ry, (z - GLASS.z) / GLASS.rz)

describe('the reef swimming', () => {
    it('brings the whale close along the glass but never into it', () => {
        const at = new THREE.Vector3()
        let nearest = Infinity
        for (let step = 0; step <= 300; step += 1) {
            WHALE_ROUTE.getPoint(step / 300, at)
            // Half its beam and a flipper: about three metres.
            nearest = Math.min(nearest, Math.hypot(at.x / (GLASS.rx + 3), at.y / (GLASS.ry + 3), (at.z - GLASS.z) / (GLASS.rz + 3)))
        }
        expect(nearest).toBeGreaterThan(1)
        expect(nearest).toBeLessThan(1.6)
    })

    it('sends a shark that cuts a corner round the dome', () => {
        expect(clearOfGlass(new THREE.Vector3(20, 3, -12))).toEqual(new THREE.Vector3(20, 3, -12))
        for (const point of [[9, 3, -20], [-4, 2, -25], [1, 3, -11]]) {
            const { x, z } = clearOfGlass(new THREE.Vector3(...point))
            expect(Math.hypot(x / GLASS.rx, (z - GLASS.z) / GLASS.rz)).toBeGreaterThan(1)
        }
    })

    it('keeps a school together, moving, and outside the glass, whatever startles it', () => {
        const school = createSchool({ count: 30, near: 1.35, sway: 0.1, height: 3, climb: 1.2, speed: 1.1, spread: [1.5, 0.8, 3], size: 1, seed: 0.4 }, seeded(4))
        const shark = { x: 0, y: 3, z: 0, reach: 3.4 }
        for (let step = 0; step < 60 * 60; step += 1) {
            // A shark that keeps cutting through the middle of them.
            const at = Math.floor(step / 300) % 2 ? 0 : 60
            shark.x = school.at[0] + at
            shark.y = school.at[1]
            shark.z = school.at[2]
            stepSchool(school, step / 60, 1 / 60, [shark])
            for (let index = 0; index < 30; index += 1) {
                const [x, y, z] = school.at.subarray(index * 3, index * 3 + 3)
                expect(Number.isFinite(x + y + z)).toBe(true)
                if (inGlass(x, y, z) < 1.05 || y < 0.2) throw new Error(`fish ${index} at ${x}, ${y}, ${z} on step ${step}`)
            }
        }
        const middle = [0, 1, 2].map(axis => Array.from({ length: 30 }, (_, index) => school.at[index * 3 + axis]).reduce((a, b) => a + b) / 30)
        for (let index = 0; index < 30; index += 1) expect(Math.hypot(...middle.map((value, axis) => school.at[index * 3 + axis] - value))).toBeLessThan(12)
    })
    it('sails the manta clear of the dome, wing tips and all', () => {
        const at = new THREE.Vector3()
        for (let u = 0; u < Math.PI * 2; u += 0.02) {
            mantaPath(u, at)
            const out = new THREE.Vector3(at.x / GLASS.rx ** 2, at.y / GLASS.ry ** 2, (at.z - GLASS.z) / GLASS.rz ** 2).normalize()
            // Its deepest downstroke reaches 1.6 m below its back.
            expect(inGlass(...at.clone().addScaledVector(out, -1.7).toArray())).toBeGreaterThan(1.02)
        }
    })
    it('poses a swimmer nose first and the right way up', () => {
        const matrix = pose(new THREE.Matrix4(), new THREE.Vector3(1, 2, 3), new THREE.Vector3(1, 0, 0), 0, 2)
        expect(new THREE.Vector3(0, 0, 1).applyMatrix4(matrix).toArray()).toEqual([3, 2, 3])
        expect(new THREE.Vector3(0, 1, 0).applyMatrix4(matrix).y).toBeCloseTo(4)
        expect(matrix.determinant()).toBeGreaterThan(0)
    })
    it('gives every crab a run clear of the furniture and inside the glass', () => {
        const { obstacles } = museumPhotoTheme('reef')
        for (const [x, z, way, reach] of CRABS) for (const along of [-reach, 0, reach]) {
            const [cx, cz] = [x + Math.cos(way) * along, z + Math.sin(way) * along]
            expect(inGlass(cx, 0, cz)).toBeLessThan(0.86)
            for (const { position: [ox, , oz], size: [w, , d], rotationY = 0 } of obstacles) {
                const [c, s] = [Math.cos(rotationY), Math.sin(rotationY)]
                const [lx, lz] = [(cx - ox) * c - (cz - oz) * s, (cx - ox) * s + (cz - oz) * c]
                if (Math.abs(lx) < w / 2 + 0.2 && Math.abs(lz) < d / 2 + 0.2) throw new Error(`crab ${x},${z} at ${cx},${cz} meets ${ox},${oz}`)
            }
        }
    })
})

describe('a school with a visitor at the glass', () => {
    // The school comes round to where somebody stands just inside the dome; how near do its fish get?
    const nearest = visitor => {
        let state = 7
        const random = () => (state = (state * 16807) % 2147483647) / 2147483647
        const school = createSchool({ count: 14, near: 1.33, sway: 0.06, height: 2.9, climb: 1.1, speed: 0.75, spread: [1, 0.8, 1.7], size: 1.25, seed: 4.6 }, random)
        school.next = 1e9
        const near = Array(14).fill(Infinity)
        for (let t = 0; t < 90; t += 1 / 30) {
            stepSchool(school, t, 1 / 30, [visitor])
            for (let i = 0; i < 14; i += 1) near[i] = Math.min(near[i], Math.hypot(school.at[i * 3] - visitor.x, school.at[i * 3 + 1] - visitor.y, school.at[i * 3 + 2] - visitor.z))
        }
        return near.sort((a, b) => a - b).slice(0, 4).reduce((sum, d) => sum + d, 0) / 4
    }
    const at = { x: -9.5, y: 2.2, z: -12 }
    const ignored = nearest({ ...at, reach: 0, lure: 0 })
    it('shies away from one who hurries by', () => {
        expect(nearest({ ...at, reach: 10.8, lure: 0 })).toBeGreaterThan(ignored + 1)
    })
    it('sends its bolder fish in to look at one who stands still', () => {
        expect(nearest({ ...at, reach: 0, lure: 1 })).toBeLessThan(ignored - 0.4)
    })
})

describe('fish out beyond the glass', () => {
    it('are the same fish in far fewer triangles', () => {
        for (const kind of Object.keys(FISH)) {
            const [near, far] = [FISH[kind](), FAR_FISH[kind]()]
            const triangles = geometry => (geometry.index?.count ?? geometry.getAttribute('position').count) / 3
            expect(triangles(far)).toBeLessThan(triangles(near) * 0.72)
            for (const geometry of [near, far]) geometry.computeBoundingBox()
            for (const axis of ['x', 'y', 'z']) for (const end of ['min', 'max']) expect(far.boundingBox[end][axis]).toBeCloseTo(near.boundingBox[end][axis], 1)
        }
    })
})
