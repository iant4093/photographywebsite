import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seeded } from '../kit'
import { prebuilt } from './roomPrebuild'
import { snowGeometry } from './snowDrifts'

// Winter in the Moon Garden: a night's snow on the pavilion and the gate, along
// the bridge and the fence, on the lanterns' hats, and banked round everything
// that stands in the raked ground. One mesh.

const { clamp, smoothstep } = THREE.MathUtils

// A sheet facing up from a grid of points.
function sheet(columns, rows, at) {
    const geometry = new THREE.PlaneGeometry(1, 1, columns, rows).rotateX(-Math.PI / 2)
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) position.setXYZ(index, ...at(position.getX(index) + 0.5, position.getZ(index) + 0.5))
    geometry.computeVertexNormals()
    return geometry.toNonIndexed()
}
const lumpy = (x, z, seed = 0) => 0.5 + 0.25 * Math.sin(x * 2.7 + seed + Math.sin(z * 1.9)) + 0.25 * Math.sin(z * 3.3 - seed + 1.3 * Math.sin(x * 2.1))

// `roofAt(x, z)` is the tiles' height over the pavilion's middle.
function buildSnow({ roofAt, roof, bridge, lanterns, fence, gate, banked, open }) {
    const random = seeded(818)
    const parts = []
    // The pavilion's roof: thick to within a hand of the eaves, where it has slid and the tiles show.
    const [rx, ry, rz] = roof
    parts.push(sheet(64, 32, (u, v) => {
        const [x, z] = [(u * 2 - 1) * 6, (v * 2 - 1) * 3.2]
        const out = Math.max(Math.abs(x) / 6, Math.abs(z) / 3.2)
        const lying = 1 - smoothstep(out + 0.07 * Math.sin(x * 2.3 + z) + 0.05 * Math.sin(x * 5.1 - z * 3), 0.84, 0.95)
        return [rx + x, ry + roofAt(x, z) - 0.05 + lying * (0.13 + 0.07 * lumpy(x, z)), rz + z]
    }))
    // Along its ridge.
    parts.push(sheet(26, 5, (u, v) => {
        const x = (u * 2 - 1) * 2.55
        const across = v * 2 - 1
        return [rx + x, ry + 2.09 + 0.1 * (1 - across ** 4) * (0.7 + 0.5 * lumpy(x * 2, 0, 3)), rz + across * 0.19]
    }))
    // The gate's two slopes.
    for (const side of [-1, 1]) parts.push(sheet(30, 7, (u, v) => {
        const x = (u * 2 - 1) * 2.06
        const down = v * 0.9
        const lying = (1 - smoothstep(v + 0.06 * Math.sin(x * 4 + side), 0.74, 0.92)) * (1 - Math.abs(u * 2 - 1) ** 9)
        return [x, gate.top - down * Math.sin(0.62) - 0.03 + 0.12 * lying * (0.75 + 0.5 * lumpy(x, down, side)), gate.z + side * (0.02 + down * Math.cos(0.62))]
    }))
    // The bridge: deep against the posts, trodden thin down the middle, and a line along each rail.
    if (bridge) {
        const { x: cx, z: cz, length, archAt } = bridge
        parts.push(sheet(44, 10, (u, v) => {
            const across = v * 2 - 1
            const t = clamp(u, 0.012, 0.988)
            const deep = smoothstep(Math.abs(across), 0.35, 0.85) * (0.75 + 0.5 * lumpy(u * 14, across * 2)) * (1 - Math.abs(across) ** 14)
            return [cx - length / 2 + t * length, archAt(t) + 0.024 + 0.075 * deep + 0.012 * lumpy(u * 20, across * 3, 2), cz + across * 0.68]
        }))
        for (const side of [-1, 1]) parts.push(sheet(56, 4, (u, v) => {
            const across = v * 2 - 1
            const t = 0.02 + u * 0.96
            return [cx - length / 2 + t * length, archAt(t) + 0.885 + 0.05 * (1 - across ** 4) * (0.55 + 0.7 * lumpy(u * 17, side, side)), cz + side * 0.74 + across * 0.043]
        }))
    }
    // The lanterns' hats.
    for (const [x, z] of lanterns) {
        const profile = Array.from({ length: 9 }, (_, step) => {
            const t = step / 8
            return new THREE.Vector2(0.075 + t * 0.44, 1.905 - 0.275 * t - 0.045 * Math.sin(Math.PI * t) + 0.06 * (1 - t ** 5) - 0.02 * t ** 8)
        }).reverse()
        parts.push(new THREE.LatheGeometry(profile, 20).translate(x, 0, z).toNonIndexed())
    }
    // Lying along the top of the fence.
    const { half, back, front, high } = fence
    const cap = (from, to, along) => {
        const length = Math.abs(to - from)
        parts.push(sheet(Math.round(length / 0.28), 4, (u, v) => {
            const across = v * 2 - 1
            const at = from + (to - from) * u
            const top = high + 0.02 + 0.085 * (1 - across ** 4) * (0.5 + 0.75 * lumpy(at * 1.7, length, along ? 1 : 4))
            return along ? [along * half + across * 0.075, top, at] : [at, top, back + across * 0.075]
        }))
    }
    for (const side of [-1, 1]) cap(front, back, side)
    cap(-half, half, 0)
    const drifts = []
    // Blown up against the fence.
    for (const side of [-1, 1]) for (let z = -2.4; z > back + 1; z -= 3.1) drifts.push({ position: [side * (half - 0.55), -0.02, z], scale: [1.5 + random() * 0.8, 0.3 + random() * 0.14, 3.6 + random()], turn: (random() - 0.5) * 0.2, pool: true, grain: 0.3 })
    for (let x = -half + 1.5; x < half - 1; x += 3) drifts.push({ position: [x, -0.02, back + 0.55], scale: [3.6 + random(), 0.32 + random() * 0.14, 1.5 + random() * 0.6], turn: (random() - 0.5) * 0.2, pool: true, grain: 0.3 })
    // Round the trees, stones and shrubs, and a few broad patches the rake went round.
    for (const [x, z, w, d, deep = 0.22] of banked) drifts.push({ position: [x, -0.025, z], scale: [w + 1.5, deep, d + 1.5], turn: random() * 6, pool: true, grain: 0.24 })
    for (const [x, z, w, d] of open) drifts.push({ position: [x, -0.02, z], scale: [w, 0.15, d], turn: random() * 6, pool: true, grain: 0.3 })
    const fallen = snowGeometry(drifts)
    const all = [...parts, fallen].map(part => { for (const name of Object.keys(part.attributes)) if (!['position', 'normal', 'uv'].includes(name)) part.deleteAttribute(name); return part })
    const merged = mergeGeometries(all)
    all.forEach(part => part.dispose())
    return merged
}

export const zenSnow = (id, layout) => prebuilt(`zen-snow:${id}`, () => buildSnow(layout()))
