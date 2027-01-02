import * as THREE from 'three'
import { seeded } from '../kit'
import { piece, prebuilt } from './roomPrebuild'
import { SEASON } from './forestSeasons'
import { groundNoise, mergeSnow, mergeSnowInParts, snowFieldInParts, snowOverInParts } from './snowDrifts'
import { trackedSnow, walked } from './winterTracks'
import { strungLights } from './winterFestive'

// Winter in the Moon Garden: a night's snow on the pavilion and the gate, along
// the bridge and the fence, on the lanterns' hats, and banked round everything
// that stands in the raked ground. The maples wear their winter ropes, tied up
// under the first snow, and lanterns hollowed out of it burn along the fence. At the end of the year
// the cherry is hung with light, and bamboo and pine stand by the pavilion.

const { clamp, smoothstep } = THREE.MathUtils

// A sheet facing up from a grid of points.
function sheet(columns, rows, at) {
    const geometry = new THREE.PlaneGeometry(1, 1, columns, rows).rotateX(-Math.PI / 2)
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) position.setXYZ(index, ...at(position.getX(index) + 0.5, position.getZ(index) + 0.5))
    geometry.computeVertexNormals()
    return geometry
}
const lumpy = (x, z, seed = 0) => 0.5 + 0.25 * Math.sin(x * 2.7 + seed + Math.sin(z * 1.9)) + 0.25 * Math.sin(z * 3.3 - seed + 1.3 * Math.sin(x * 2.1))

// `roofAt(x, z)` is the tiles' height over the pavilion's middle.
function* buildSnow({ roofAt, roof, bridge, lanterns, fence, gate, maples, stones, rocks }) {
    // On the boulders and the pond's rim; the stepping stones have been swept, and the lanterns wear their own.
    const parts = [yield* snowOverInParts(rocks(), { thick: 0.07, steep: [0.35, 0.8], keep: (x, y, z) => y > 0.11 && !stones.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < 0.6) && !lanterns.some(([lx, lz]) => Math.hypot(x - lx, z - lz) < 0.75) })]
    // The pavilion's roof: thick to within a hand of the eaves, where it has slid and the tiles show.
    const [rx, ry, rz] = roof
    parts.push(sheet(64, 32, (u, v) => {
        const [x, z] = [(u * 2 - 1) * 6, (v * 2 - 1) * 3.2]
        const out = Math.max(Math.abs(x) / 6, Math.abs(z) / 3.2)
        const lying = 1 - smoothstep(out + 0.07 * Math.sin(x * 2.3 + z) + 0.05 * Math.sin(x * 5.1 - z * 3), 0.84, 0.95)
        return [rx + x, ry + roofAt(x, z) - 0.05 + lying * (0.13 + 0.07 * lumpy(x, z)), rz + z]
    }))
    yield
    // Along its ridge.
    parts.push(sheet(26, 5, (u, v) => {
        const x = (u * 2 - 1) * 2.55
        const across = v * 2 - 1
        return [rx + x, ry + 2.09 + 0.1 * (1 - across ** 4) * (0.7 + 0.5 * lumpy(x * 2, 0, 3)), rz + across * 0.19]
    }))
    yield
    // The gate's two slopes.
    for (const side of [-1, 1]) parts.push(sheet(30, 7, (u, v) => {
        const x = (u * 2 - 1) * 2.06 * side // (Wound so that either slope faces up.)
        const down = v * 0.9
        const lying = (1 - smoothstep(v + 0.06 * Math.sin(x * 4 + side), 0.74, 0.92)) * (1 - Math.abs(u * 2 - 1) ** 9)
        return [x, gate.top - down * Math.sin(0.62) + 0.2 * lying * (0.75 + 0.5 * lumpy(x, down, side)), gate.z + side * (0.02 + down * Math.cos(0.62))]
    }))
    yield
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
    yield
    // The lanterns' hats.
    for (const [x, z] of lanterns) {
        const profile = Array.from({ length: 9 }, (_, step) => {
            const t = step / 8
            return new THREE.Vector2(0.075 + t * 0.44, 1.905 - 0.275 * t - 0.045 * Math.sin(Math.PI * t) + 0.06 * (1 - t ** 5) - 0.02 * t ** 8)
        }).reverse()
        parts.push(new THREE.LatheGeometry(profile, 20).translate(x, 0, z))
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
    yield
    for (const side of [-1, 1]) cap(front, back, side)
    cap(-half, half, 0)
    yield
    // Thick on the lanterns' ledges, and on the hollowed lanterns of snow.
    parts.push(...snowLanterns(half, back).map(([x, z, turn]) => snowLantern(x, z, turn)))
    yield
    parts.push(...ropes(maples))
    if (SEASON.festive) for (const side of [-1, 1]) parts.push(...pinesAtTheGate([side * 4.02, 0.46, -22.95], side))
    yield
    return yield* mergeSnowInParts(parts)
}

// How deep it lies on the raked ground: nothing but round what stands there.
function depthOver({ fence: { half, back }, banked, open, clear }) {
    return (x, z) => {
        const broad = groundNoise(x * 0.45 + 2, z * 0.45)
        const small = groundNoise(x * 1.6, z * 1.6 + 8)
        const wall = Math.min(half - Math.abs(x), z - back)
        let depth = 0.42 * Math.exp(-((Math.max(0, wall) / 0.85) ** 2)) * (0.35 + 0.95 * broad) * smoothstep(-z, 1.6, 3.2)
        for (const [px, pz, w, d, deep = 0.26] of banked) {
            const reach = Math.hypot((x - px) / (w / 2 + 0.62), (z - pz) / (d / 2 + 0.62)) + (small - 0.5) * 0.28
            if (reach < 1.7) depth = Math.max(depth, deep * (1 - smoothstep(reach, 0.45, 1.5)) * (0.75 + 0.5 * broad))
        }
        for (const [px, pz, w, d] of open) {
            const reach = Math.hypot((x - px) / (w / 2), (z - pz) / (d / 2)) + (small - 0.5) * 0.3
            if (reach < 1.3) depth = Math.max(depth, 0.16 * (1 - smoothstep(reach, 0.3, 1.1)) * (0.7 + 0.5 * broad))
        }
        for (const [px, pz, rx, rz] of clear) depth *= smoothstep(Math.hypot((x - px) / rx, (z - pz) / rz), 0.96, 1.16)
        return depth < 0.004 ? 0 : depth
    }
}

const tinted = (geometry, colour) => {
    const paint = new THREE.Color(colour)
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: geometry.getAttribute('position').count }, () => [paint.r, paint.g, paint.b]).flat(), 3))
    return geometry
}

// Along the fence, and in the corners of ground the pond leaves dry: [x, z, the way it faces].
const snowLanterns = (half, back) => [
    ...[-1, 1].flatMap(side => [-3.6, -7.2, -10.8, -14.4, -18, -21.6].map(z => [side * (half - 0.5), z + (side > 0 ? 0.9 : 0), -side * Math.PI / 2])),
    ...[-9.6, -7.4, 7.4, 9.6].map(x => [x, back + 0.55, 0]), [-9.35, -13.75, 2.6], [-3.75, -13.8, 1.9], [-3.7, -9.25, 0.9],
]
// A dome of packed snow with a hollow in it for a candle.
function snowLantern(x, z, turn) {
    const profile = [[0.3, -0.02], [0.31, 0.1], [0.27, 0.26], [0.2, 0.4], [0.1, 0.49], [0, 0.52]].map(([r, y]) => new THREE.Vector2(r, y))
    const dome = new THREE.LatheGeometry(profile, 18, 0.42, Math.PI * 2 - 0.84)
    const hollow = tinted(new THREE.SphereGeometry(0.2, 12, 8).scale(0.72, 1.15, 0.5).translate(0, 0.19, 0.14), '#ffb050')
    const cap = new THREE.SphereGeometry(0.2, 14, 6, 0, Math.PI * 2, 0, 1.3).scale(1, 0.62, 1).translate(0, 0.42, 0.02)
    return mergeSnow([dome, hollow, cap]).rotateY(turn).translate(x, 0, z)
}

// Ropes from a tall pole's head to the ends of the lowest boughs, against the weight of the snow.
function ropes(maples) {
    const parts = []
    const up = new THREE.Vector3(0, 1, 0)
    for (const [x, z] of maples) {
        const head = new THREE.Vector3(x, 6.3, z)
        parts.push(tinted(new THREE.CylinderGeometry(0.035, 0.05, 6.3, 7).translate(x, 3.15, z), '#b08a50'), tinted(new THREE.ConeGeometry(0.15, 0.34, 9).translate(x, 6.4, z), '#d8b878'),
            new THREE.SphereGeometry(0.1, 9, 6).scale(1, 0.6, 1).translate(x, 6.58, z))
        const count = 22
        for (let rope = 0; rope < count; rope += 1) {
            const angle = rope / count * Math.PI * 2 + 0.1
            const reach = 3.05 + 0.3 * Math.sin(angle * 3 + x)
            const way = new THREE.Vector3(x + Math.cos(angle) * reach, 1.75 + 0.15 * Math.sin(angle * 2), z + Math.sin(angle) * reach * 0.95).sub(head)
            const length = way.length()
            parts.push(tinted(new THREE.CylinderGeometry(0.014, 0.014, length, 4, 1, true).translate(0, -length / 2, 0)
                .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up.clone().negate(), way.normalize())).translate(...head.toArray()), '#f2d8a0'))
        }
    }
    return parts
}

// Three canes cut on the slant, in pine and straw: set out for the new year.
function pinesAtTheGate([x, y, z], side) {
    const random = seeded(57 + side)
    const parts = [tinted(new THREE.CylinderGeometry(0.17, 0.19, 0.34, 16).translate(0, 0.17, 0), '#c8a868')]
    for (const band of [0.08, 0.26]) parts.push(tinted(new THREE.TorusGeometry(0.186, 0.014, 5, 20).rotateX(Math.PI / 2).translate(0, band, 0), '#8a5a28'))
    for (const [cx, cz, tall] of [[0, -0.04, 1.02], [-0.085, 0.05, 0.84], [0.085, 0.05, 0.7]]) {
        const cane = new THREE.CylinderGeometry(0.058, 0.058, tall, 12, 1, false).translate(0, tall / 2, 0)
        const at = cane.getAttribute('position')
        for (let index = 0; index < at.count; index += 1) if (at.getY(index) > tall * 0.9) at.setY(index, tall - at.getZ(index) * 2.1)
        cane.computeVertexNormals()
        parts.push(tinted(cane, '#5f9a3c').translate(cx, 0.1, cz), tinted(new THREE.CircleGeometry(0.045, 12).rotateX(-0.44).translate(cx, 0.1 + tall, cz + 0.006), '#f4ecc8'),
            tinted(new THREE.TorusGeometry(0.06, 0.009, 4, 12).rotateX(Math.PI / 2).translate(cx, 0.1 + tall * 0.62, cz), '#4a7a2c'))
    }
    for (let spike = 0; spike < 130; spike += 1) {
        const angle = random() * Math.PI * 2
        const way = new THREE.Vector3(Math.cos(angle), 0.5 + random() * 1.3, Math.sin(angle)).normalize()
        parts.push(tinted(new THREE.ConeGeometry(0.008, 0.26 + random() * 0.12, 3, 1, true).translate(0, 0.14, 0)
            .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way)).translate(Math.cos(angle) * 0.1, 0.32, Math.sin(angle) * 0.1), spike % 4 ? '#2c6a34' : '#dfeae4'))
    }
    for (let berry = 0; berry < 9; berry += 1) parts.push(tinted(new THREE.IcosahedronGeometry(0.024, 1).translate(Math.cos(berry * 2.4) * 0.17, 0.42 + (berry % 3) * 0.05, Math.abs(Math.sin(berry * 2.4)) * 0.17), '#e0202a'))
    return parts.map(part => part.scale(1.15, 1.15, 1.15).translate(x, y, z))
}

const OLD_PRINTS = () => [
    // Keeping to the stones, mostly.
    ...walked('boot', [[0.9, -2.6], [1.3, -5], [1.0, -8.4], [2.2, -11], [4.6, -11.6], [6.2, -11.6]], { seed: 1 }), ...walked('boot', [[-1.2, -3.4], [-3, -3.4], [-5.6, -4.1], [-7.4, -4.6]], { seed: 2 }),
    ...walked('boot', [[0.8, -14.6], [2.2, -18.4], [1.6, -21]], { seed: 3 }),
    // The heron, from the water's edge and back; the cat that comes over the fence; a sparrow or two.
    ...walked('crane', [[-3.1, -11.2], [-1.9, -9.6], [-1.6, -12.4], [-2.6, -14.9], [-5.4, -15.4], [-8, -15.2]]),
    ...walked('fox', [[11, -10.6], [8.8, -12.4], [6.4, -13.2], [3.8, -14.6], [1.4, -13.4], [-1.4, -16.8], [-3.6, -19.2], [-8, -17.6], [-11.2, -18.4]], { seed: 4, size: 0.85 }),
    ...walked('bird', [[4.6, -7.4], [5.6, -6.6], [5.2, -5.6], [6.4, -5]]), ...walked('bird', [[8.8, -14.6], [8, -13.6], [8.8, -12.8]]), ...walked('bird', [[-7.2, -6.6], [-6.2, -7.4], [-5, -7]]),
]

function festiveItems({ fence: { half, back }, cherry: [x, z] }) {
    // Candles in the snow.
    const items = snowLanterns(half, back).flatMap(([lx, lz, turn]) => [{ position: [lx + Math.sin(turn) * 0.27, 0.2, lz + Math.cos(turn) * 0.27], color: '#ffa040', size: 0.95 }])
    if (!SEASON.festive) return items
    // Strands of light let down through the cherry, like its spring blossom.
    const random = seeded(404)
    for (let strand = 0; strand < 26; strand += 1) {
        const angle = strand * 2.39996
        const reach = 0.7 + 2.5 * Math.sqrt((strand + 0.5) / 26)
        const at = [x + Math.cos(angle) * reach, z + Math.sin(angle) * reach]
        const top = 4.7 - reach * 0.28 + random() * 0.4
        items.push(...strungLights([[at[0], top, at[1]], [at[0], 2.3 + random() * 0.7, at[1]]], { gap: 0.17, bulb: 0.27, colours: strand % 3 ? ['#ffd0dc', '#ffb4c8', '#fff0f0'] : ['#ffe2b0', '#ffd090'] }))
    }
    return items
}

// What WinterGround draws: each piece built once. `layout()` says where the garden's things stand.
export function zenWinter(id, quality, layout) {
    const depth = () => prebuilt(`zen-snow-depth:${id}`, () => depthOver(layout()))
    // The garden's own ground is raked snow: it takes a print wherever there is no stone or water.
    const lying = (x, z) => {
        const { stones, clear } = prebuilt(`zen-layout:${id}`, layout)
        if (z > -2.7 && Math.abs(x) < 2.1) return null
        if (stones.some(([sx, sz, r]) => Math.hypot(x - sx, z - sz) < r + 0.1) || clear.some(([px, pz, rx, rz]) => Math.hypot((x - px) / rx, (z - pz) / rz) < 1.18)) return null
        return 0.014 + depth()(x, z)
    }
    return {
        lying,
        field: piece(`zen-snow:${id}`, () => { const { fence: { half, back } } = layout(); return snowFieldInParts({ low: [-half, back], high: [half, 0.4], fine: quality === 'high' ? 128 : 64, depth: depth() }) }),
        solid: piece(`zen-snow-lying:${id}`, () => buildSnow(layout())),
        prints: () => prebuilt(`zen-snow-prints:${id}`, () => trackedSnow(OLD_PRINTS(), lying)),
        shed: [...[-1, 1].flatMap(side => [-4, -10, -16, -22].map(z => [side * 13, 5.2, z])), ...[-8, -2.6, 2.6, 8].map(x => [x, 5.6, -29]), ...layout().maples.map(([x, z]) => [x, 3.6, z]), [layout().cherry[0] - 1.6, 4.4, layout().cherry[1]], [layout().cherry[0] + 1.2, 4.4, layout().cherry[1] + 1.4]],
        lights: () => prebuilt(`zen-festive:${id}`, () => festiveItems(layout())),
    }
}
