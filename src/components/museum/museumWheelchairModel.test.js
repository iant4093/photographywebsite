import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { createMuseumWheelchairs } from '../../utils/museumWheelchairs'
import { ARMREST, ARMRESTS, CASTERS, FLAME, FOOTPLATES, FRAME, HANDLES, NOZZLE_EXIT, NOZZLE_GLOW, PACK_METAL, PACK_PAINTED, PLAIN,
    REAR_WHEEL_AT, REAR_WHEELS, ROCKETS, SEAT, SIDES } from './museumWheelchairModel'

const layout = { desk: { position: [0, 0, 0] } }
const [chair] = createMuseumWheelchairs(layout)
const half = { x: chair.size[0] / 2, z: chair.size[2] / 2 }

function bounds(geometry, position = [0, 0, 0], rotation = [0, 0, 0]) {
    const copy = geometry.clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...position),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(1, 1, 1)))
    copy.computeBoundingBox()
    return copy.boundingBox
}
// The rear wheels spin: their whole disc, at any angle.
function wheelBounds(side, part) {
    const box = bounds(REAR_WHEELS[side][part], REAR_WHEEL_AT(side), [0, Math.PI / 2, 0])
    const [, y, z] = REAR_WHEEL_AT(side)
    const radius = REAR_WHEELS[side][part].boundingSphere ?? (REAR_WHEELS[side][part].computeBoundingSphere(), REAR_WHEELS[side][part].boundingSphere)
    box.min.y = Math.min(box.min.y, y - radius.radius)
    box.max.z = Math.max(box.max.z, z + radius.radius)
    return box
}
const backrest = new THREE.Box3(new THREE.Vector3(-0.35, 0.59, 0.25), new THREE.Vector3(0.35, 1.23, 0.35))
const handles = bounds(HANDLES)
const posts = SIDES.map(side => new THREE.Box3(new THREE.Vector3(side * 0.38 - 0.019, 0.555, 0.291), new THREE.Vector3(side * 0.38 + 0.019, 1.165, 0.341)))

describe('museum wheelchair model', () => {
    it('keeps every solid part, at any wheel angle, inside the parked collision box', () => {
        const all = [bounds(FRAME), bounds(SEAT), bounds(HANDLES), bounds(FOOTPLATES), bounds(PACK_METAL), bounds(PACK_PAINTED),
            ...ARMRESTS.map(position => bounds(ARMREST, position)),
            ...CASTERS('metal').concat(CASTERS('tyre')).map(([geometry, position, , rotation]) => bounds(geometry, position, rotation)),
            ...SIDES.flatMap(side => ['metal', 'tyre'].map(part => wheelBounds(side, part)))]
        const reach = all.reduce((most, box) => ({
            x: Math.max(most.x, -box.min.x, box.max.x), z: Math.max(most.z, -box.min.z, box.max.z), y: Math.min(most.y, box.min.y),
        }), { x: 0, z: 0, y: Infinity })
        expect(reach.x).toBeLessThanOrEqual(half.x)
        expect(reach.z).toBeLessThanOrEqual(half.z)
        expect(reach.y).toBeGreaterThanOrEqual(-1e-6)
    })

    it('mounts the boost pack clear of the backrest, back posts, handles and wheels', () => {
        const pack = [bounds(PACK_PAINTED)]
        // The clamps close round the back posts by design; the rest of the
        // metal (rails, straps, brace) must stay off the backrest.
        const metal = bounds(PACK_METAL)
        const wheels = SIDES.flatMap(side => ['metal', 'tyre'].map(part => wheelBounds(side, part)))
        const hits = [
            ...pack.flatMap(box => [backrest, handles, ...posts, ...wheels].filter(other => other.intersectsBox(box))),
            ...[handles, ...wheels].filter(other => other.intersectsBox(metal)),
        ]
        expect(hits).toHaveLength(0)
        // Clamp bolts stay inside the tyres' inner faces.
        expect(Math.max(-metal.min.x, metal.max.x)).toBeLessThan(0.475)
    })

    it('lights the flames at the nozzle exits, inside the collision box', () => {
        const pack = bounds(PACK_PAINTED)
        const exits = ROCKETS.map(([x, y, z]) => ({ x, y, z }))
        expect(exits.every(exit => exit.z <= half.z && Math.abs(exit.z - NOZZLE_EXIT.z) < 1e-9)).toBe(true)
        expect(Math.abs(pack.max.z - NOZZLE_EXIT.z)).toBeLessThan(0.002)
        // Flames grow from z = 0 backwards; the nozzle glow sits within the pack.
        for (const layer of Object.values(FLAME)) {
            layer.computeBoundingBox()
            expect(layer.boundingBox.min.z).toBeGreaterThanOrEqual(-1e-6)
        }
        NOZZLE_GLOW.computeBoundingBox()
        expect(NOZZLE_GLOW.boundingBox.max.z).toBeLessThanOrEqual(NOZZLE_EXIT.z)
    })

    it('has a plain copy for a few steps off: an eighth of the triangles in the same outline', () => {
        const triangles = geometry => (geometry.index?.count ?? geometry.attributes.position.count) / 3
        const wheels = shapes => SIDES.flatMap(side => [shapes[side].metal, shapes[side].tyre])
        const full = [FRAME, SEAT, ...ARMRESTS.map(() => ARMREST), HANDLES, FOOTPLATES, PACK_METAL, PACK_PAINTED,
            ...CASTERS('metal').concat(CASTERS('tyre')).map(([geometry]) => geometry), ...wheels(REAR_WHEELS)]
        const plain = [PLAIN.FRAME, PLAIN.SEAT, PLAIN.RUBBER, PLAIN.PACK, ...wheels(PLAIN.WHEELS)]
        const count = parts => parts.reduce((sum, part) => sum + triangles(part), 0)
        expect(count(plain)).toBeLessThan(3700)
        expect(count(full)).toBeGreaterThan(7 * count(plain))
        const union = boxes => boxes.reduce((all, box) => all.union(box), new THREE.Box3())
        const pairs = [
            [union([bounds(SEAT), ...ARMRESTS.map(position => bounds(ARMREST, position))]), bounds(PLAIN.SEAT)],
            [bounds(PACK_PAINTED), bounds(PLAIN.PACK)],
            [union([bounds(HANDLES), bounds(FOOTPLATES), ...CASTERS('tyre').map(([geometry, position, , rotation]) => bounds(geometry, position, rotation))]), bounds(PLAIN.RUBBER)],
            ...SIDES.flatMap(side => ['metal', 'tyre'].map(part => [bounds(REAR_WHEELS[side][part]), bounds(PLAIN.WHEELS[side][part])])),
        ]
        for (const [near, far] of pairs) {
            expect(near.min.distanceTo(far.min)).toBeLessThan(0.02)
            expect(near.max.distanceTo(far.max)).toBeLessThan(0.02)
        }
        for (const part of plain) for (const name of ['position', 'normal', 'uv']) expect(part.attributes[name].array.every(Number.isFinite)).toBe(true)
    })
})
