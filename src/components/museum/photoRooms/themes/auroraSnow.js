import * as THREE from 'three'
import { firGeometry } from './treeCards'
import { AURORA_FOX_PATH } from './auroraStarshipParts'
import { piece, prebuilt } from './roomPrebuild'
import { SEASON } from './forestSeasons'
import { awayFrom, groundNoise, mergeSnowInParts, outsideBox, snowFieldInParts, snowGeometryInParts } from './snowDrifts'
import { rutted, trackedSnow, walked } from './winterTracks'
import { atYearsEnd, BULBS, oneByOne, winterTree, present, snowman, woundLights, wreath } from './winterFestive'

// The snow of the arctic camp: hard sastrugi carved by one steady wind, each
// ridge steep to windward and tailing off behind, soft and trodden round the
// fire, blown up behind everything that stands in the wind; and the tracks of
// the sled and its dogs, of skis, boots and a fox. At the end of the year
// there are dressed firs behind the photo, lights over the igloo and a snowman.

const { clamp, smoothstep } = THREE.MathUtils
// How much of the winter's snow has gone, in metres.
const THAW = { spring: 0.115, summer: 0.2, autumn: 0.13 }[SEASON.season] ?? 0
export const TUNDRA_WIND = [0.88, 0.475]
const [WX, WZ] = TUNDRA_WIND
const WALK = [[0, 0.5], [0.2, -8], [-0.3, -18], [0, -31]]
const SLED_WAY = [[-19.6, 1.6], [-15, -1.6], [-10.6, -3.6], [-7.4, -4.9], [-5.9, -7.4], [-5.3, -9]]
const SKI_WAY = [[4.4, -19.2], [2.8, -16.6], [-1.6, -15.4], [-5.8, -18.4], [-9, -24], [-14, -29.6], [-19.4, -32]]

// One range of ridges: long across the view, sharp-crested, `size` metres from one to the next.
function ridges(x, z, size, shift) {
    const [along, across] = [x * WX + z * WZ + shift, z * WX - x * WZ]
    const bend = groundNoise(across / (size * 2.6) + shift, along / (size * 5)) * size * 2.4
    const phase = ((along + bend) / size % 1 + 1) % 1
    // Up short and steep, down long and hollow.
    const shape = phase < 0.22 ? smoothstep(phase / 0.22, 0, 1) : ((1 - phase) / 0.78) ** 1.7
    return shape * smoothstep(groundNoise(across / (size * 1.5) + shift * 3, along / (size * 2.2)), 0.36, 0.72)
}

function depthOver({ obstacles, lake }) {
    const solid = obstacles.filter(({ size }) => size[0] * size[2] > 0.7)
    // (Only the sled stands clear of it, on its runners.)
    const sled = obstacles[9]
    return (x, z) => {
        const broad = groundNoise(x * 0.17 + 3, z * 0.17)
        const small = groundNoise(x * 1.3, z * 1.3 + 4)
        const edge = Math.min(20.5 - Math.abs(x), z + 42.5, 2.6 - z)
        if (edge <= 0) return 0
        const camp = Math.min(Math.hypot(x - 5.5, z + 13) - 3.4, Math.hypot(x + 9.5, z + 15) - 3.2, Math.hypot(x + 14, z + 20.5) - 2.6, awayFrom(x, z, WALK) - 1)
        const open = smoothstep(camp + (small - 0.5), 0, 2.6)
        let depth = 0.05 + 0.03 * small + 0.07 * broad
        depth += open * (0.34 * ridges(x, z, 2.7, 0) + 0.12 * ridges(x, z, 1.05, 5.3)) + (1 - open) * 0.035 * groundNoise(x * 2.4, z * 2.4)
        for (const box of solid) {
            const out = outsideBox(x, z, box)
            if (out > 3) continue
            // A tail of it downwind of each thing, and a scour before it.
            const lee = ((x - box.position[0]) * WX + (z - box.position[2]) * WZ) / (Math.hypot(x - box.position[0], z - box.position[2]) || 1)
            depth = depth * smoothstep(out, 0.05, 0.75) + (box === sled ? 0.012 : 0.075) * (1 - smoothstep(out, 0.05, 0.75)) + 0.26 * Math.max(0, lee) ** 2 * Math.exp(-out / 0.8) * smoothstep(out, 0, 0.35)
        }
        for (const way of [SLED_WAY, SKI_WAY]) depth *= 0.45 + 0.55 * smoothstep(awayFrom(x, z, way), 0.3, 1.1)
        // The lake is blown clear, the fire has melted its ring.
        depth *= smoothstep(Math.hypot((x - lake.x) / lake.rx, (z - lake.z) / lake.rz) + (small - 0.5) * 0.05, 0.98, 1.1)
        depth *= smoothstep(Math.hypot(x - 5.5, z + 13) + small * 0.3, 1.1, 1.9)
        // Once it thaws only what lay deepest is left, in the hollows and behind the rocks.
        if (THAW) depth = Math.max(0, depth - THAW + 0.1 * (broad - 0.5) - 0.12 * (1 - open)) * 0.8
        return clamp(depth * smoothstep(edge, 0, 2.4), 0, 0.5)
    }
}

const IGLOO = { x: -9.5, z: -15, door: 0.503 }
function* buildLying() {
    const parts = [yield* snowGeometryInParts(Array.from({ length: 26 }, (_, index) => {
        // Drifts beyond the camp's edge, where the ground begins to climb.
        const side = index % 2 ? 1 : -1
        const random = groundNoise(index * 3.7, 1.5)
        return { position: [side * (19.4 + random * 2.6), -0.08, 1 - index * 1.65], turn: random * 5, scale: [4.4 + random * 3, 0.7 + random * 0.5, 3.4 + random * 2], pool: true, grain: 0.5 }
    }))]
    if (SEASON.snow) {
        const [fx, fz] = [Math.cos(IGLOO.door), Math.sin(IGLOO.door)]
        parts.push(...yield* oneByOne(snowman, [{ position: [18.4, 0.12, -7.4], turn: -1.1, scale: 1.3, scarf: '#c81e2a' }, { position: [-18.5, 0.12, -11.2], turn: 1.2, scale: 1.2, scarf: '#2a6ab0', hat: '#4a2430' }]),
            ...atYearsEnd(wreath, { position: [IGLOO.x + fx * 3.2, 1.24, IGLOO.z + fz * 3.2], turn: Math.PI / 2 - IGLOO.door, radius: 0.27, thick: 0.08 }),
            ...atYearsEnd(present, { position: [8.35, 0.86, -10.7], turn: 0.7, size: [0.36, 0.26, 0.3], paper: '#b8202c' }), ...atYearsEnd(present, { position: [18.3, 0.12, -13.2], turn: 0.5, size: [0.6, 0.45, 0.6], paper: '#1f6a4a', ribbon: '#ffffff' }), ...atYearsEnd(present, { position: [18.1, 0.12, -14.8], turn: -0.4, size: [0.46, 0.6, 0.46], paper: '#b8202c' }))
    }
    return yield* mergeSnowInParts(parts)
}

const OLD_PRINTS = () => [
    ...rutted('runner', SLED_WAY, { gauge: 0.72, size: 0.9 }),
    ...walked('dog', SLED_WAY.map(([x, z]) => [x + 0.2, z + 0.28]), { seed: 1 }), ...walked('dog', SLED_WAY.map(([x, z]) => [x - 0.2, z - 0.26]), { seed: 2 }), ...walked('dog', SLED_WAY.slice(0, 5).map(([x, z]) => [x + 0.5, z + 0.7]), { seed: 3 }),
    ...rutted('runner', SKI_WAY, { gauge: 0.24, size: 0.72 }),
    ...walked('boot', [[0.6, -2.2], [2.4, -6], [4.0, -9.8], [4.4, -11.4]], { seed: 2 }), ...walked('boot', [[6.4, -14.6], [3.5, -17], [-3, -18.5], [-10, -19.4], [-12, -19.4]], { seed: 3 }),
    ...walked('boot', [[-6.4, -13.1], [-5.2, -11.6], [-3.6, -7.4], [-1.2, -3.2]], { seed: 4 }), ...walked('boot', [[-1.8, -3.0], [-4.4, -6.4], [-5.2, -7.6]], { seed: 6 }),
    ...walked('boot', [[6.3, -14.9], [5, -18.4], [2.6, -24], [2.4, -30.6]], { seed: 5 }), ...walked('boot', [[7.6, -12], [10, -9.4], [13, -6], [17.4, -4.6]], { seed: 7 }),
    ...walked('fox', [[-17, -6], [-9, -4.6], [-2.4, -10], [-2, -26], [4, -35], [17, -34]], { seed: 9 }),
    ...walked('hare', [[17.6, -17.6], [13, -14.4], [10.6, -16], [12.6, -8], [8, -6.4], [6, -2]], { seed: 10 }), ...walked('bird', [[2.2, -10], [3, -9], [4.4, -9.4], [5.2, -8.4], [6.8, -8.8]]),
    // Where the arctic fox goes by (AuroraLife).
    ...walked('fox', AURORA_FOX_PATH, { seed: 12 }),
]

const FIRS = [{ position: [-10.6, 0.1, -42.2], height: 9.5 }, { position: [11.2, 0.1, -42.6], height: 8.6 }, { position: [19.9, 0, -14.2], height: 6.6 }]
const SPREAD = 0.31
function festiveItems() {
    const items = FIRS.flatMap(({ position, height }, index) => winterTree({ at: position, height, spread: SPREAD, seed: index + 11, turns: 9, gap: index < 2 ? 0.55 : 0.34, bulb: index < 2 ? 0.75 : 0.44, star: index < 2 ? 2.2 : 1.3, baubles: 46, colours: index === 1 ? BULBS : index ? undefined : ['#ffd48a', '#ff5a4a', '#ffd48a'] }))
    // (The rest is for the end of the year.)
    if (!SEASON.festive) return items
    // Lights down every seam of the igloo, and round its door.
    const [fx, fz] = [Math.cos(IGLOO.door), Math.sin(IGLOO.door)]
    for (let seam = 0; seam < 11; seam += 1) {
        const angle = IGLOO.door + (seam + 0.5) / 11 * Math.PI * 2
        for (let step = 0; step < 9; step += 1) {
            const up = 0.14 + step / 8 * 1.22
            const swag = Math.sin(step / 8 * Math.PI) * 0.03
            if (step < 5 && (seam === 0 || seam === 10)) continue
            items.push({ position: [IGLOO.x + Math.cos(angle + swag) * Math.cos(up) * 2.27, Math.sin(up) * 2.27, IGLOO.z + Math.sin(angle + swag) * Math.cos(up) * 2.27], color: BULBS[(seam + step) % 5], size: 0.36 })
        }
    }
    for (let step = 0; step <= 12; step += 1) {
        const angle = step / 12 * Math.PI
        const side = Math.cos(angle) * 1.02
        items.push({ position: [IGLOO.x + fx * 3.18 - fz * side, 0.1 + Math.sin(angle) * 0.98, IGLOO.z + fz * 3.18 + fx * side], color: step % 2 ? '#ffd48a' : '#ff5a4a', size: 0.34 })
    }
    // The lantern's pole and the signpost, wound like barber's poles.
    items.push(...woundLights({ at: [2.78, 0.2, -6.4], top: 2.05, radius: 0.09, turns: 5, gap: 0.15, bulb: 0.17, colours: ['#ff4a3a', '#ffffff'] }), ...woundLights({ at: [-2.9, 0.2, -5.6], top: 1.95, radius: 0.09, turns: 5, gap: 0.15, bulb: 0.17, colours: ['#ff4a3a', '#ffffff'] }))
    return items
}

const fir = () => prebuilt('tundra-dressed-fir', () => firGeometry(87, { spread: SPREAD }))
const FIRS_STAND = FIRS.map(({ position, height }, index) => ({ position, scale: height, rotation: [0, index * 2.1, 0] }))

// Where a gust shakes it down: the spruces round the camp.
const SHED = Array.from({ length: 18 }, (_, index) => index < 12 ? [index % 2 ? 22.5 : -22.5, 4 + (index % 3) * 1.4, 0 - index * 3.4] : [-16 + (index - 12) * 6.4, 5.4, -43.5])

// What WinterGround draws (the tundra is white all year): each piece built once.
export function auroraWinter(theme, quality, lake) {
    const depth = () => prebuilt('tundra-snow-depth', () => depthOver({ obstacles: theme.obstacles, lake }))
    const lying = (x, z) => {
        const deep = depth()(x, z)
        return deep > 0.02 ? 0.012 + deep : null
    }
    return {
        lying,
        snowAt: (x, z) => depth()(x, z),
        field: piece(`tundra-snow:${quality}`, () => snowFieldInParts({ low: [-20.5, -42.5], high: [20.5, 2.6], fine: quality === 'high' ? 128 : 64, close: 0.022, depth: depth() })),
        solid: piece('tundra-snow-lying', buildLying),
        prints: () => prebuilt('tundra-snow-prints', () => trackedSnow(OLD_PRINTS(), lying)),
        shed: SEASON.snow ? SHED : null,
        ...(SEASON.snow ? { fir, firs: FIRS_STAND, lights: () => prebuilt('tundra-festive', festiveItems) } : {}),
    }
}
