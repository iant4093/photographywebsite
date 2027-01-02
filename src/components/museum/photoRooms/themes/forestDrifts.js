import * as THREE from 'three'
import { firGeometry } from './treeCards'
import { piece, prebuilt } from './roomPrebuild'
import { SEASON } from './forestSeasons'
import { groundNoise, mergeSnowInParts, snowFieldInParts, snowGeometry, snowGeometryInParts, snowOverInParts } from './snowDrifts'
import { trackedSnow, walked } from './winterTracks'
import { atYearsEnd, BULBS, oneByOne, winterTree, present, snowman, strungLights, woundLights, wreath } from './winterFestive'

// Winter in the glade: snow over the whole clearing, thin and leafy under the
// oaks and trodden along the path, banked against every trunk, lying on the
// limbs, logs, boulders and the shrine's roof, with the tracks of everything
// that has crossed it. At the end of the year somebody has dressed two firs,
// wound lights up the oaks by the shrine and built a snowman on the far bank.

const { smoothstep } = THREE.MathUtils

function depthOver({ trunks, ring, logs, pathX, pathWidth, streamX }) {
    const trees = [...trunks.map(([x, , z]) => [x, z, 0.62]), ...ring.map(([x, z]) => [x, z, 0.42])]
    return (x, z) => {
        const broad = groundNoise(x * 0.24 + 7, z * 0.24)
        const small = groundNoise(x * 1.15, z * 1.15 + 3)
        let depth = 0.05 + 0.2 * broad * broad + 0.05 * small
        for (const [tx, tz, r] of trees) {
            const [dx, dz] = [x - tx, z - tz]
            const d = Math.hypot(dx, dz)
            if (d > 4.5) continue
            // Heaped on the side the wind blew from, a bare hollow on the other.
            const windward = 0.5 + 0.5 * (dx * 0.6 + dz * 0.8) / (d || 1)
            depth += 0.26 * windward * Math.exp(-(((d - r - 0.2) / 0.62) ** 2))
            depth *= 1 - (1 - windward) ** 1.6 * 0.96 * (1 - smoothstep(d, r + 0.5, r + 1.9 + small * 0.8))
        }
        for (const [ax, az, bx, bz] of logs) {
            const [dx, dz] = [bx - ax, bz - az]
            const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1)
            depth += 0.2 * Math.exp(-((Math.hypot(x - ax - dx * t, z - az - dz * t) / 0.75) ** 2)) * (0.5 + broad)
        }
        // The path, trodden thin, with what was kicked aside along it.
        if (z > -30.5) {
            const edge = Math.abs(x - pathX(z)) - pathWidth(z) / 2 + (small - 0.5) * 0.5
            depth *= 0.13 + 0.87 * smoothstep(edge, -0.75, 0.35)
            depth += 0.1 * Math.exp(-(((edge - 0.5) / 0.32) ** 2)) * (0.5 + broad)
        }
        // Down to nothing at the stream's banks.
        depth *= smoothstep(Math.abs(x - streamX) + (small - 0.5) * 0.3, 1.2, 1.95)
        return depth < 0.003 ? 0 : depth
    }
}

// The shrine is built to its photograph, whatever the shape of it, so what
// lies and hangs on it is worked out from that frame ({ position, width, height }).
const shrineOf = ({ position: [x, y, z], width, height }) => ({ x, z, post: width / 2 + 0.5, beam: y + height / 2 + 0.55, middle: y + height * 0.2 })
function* buildFramed(screen, shakes) {
    const { x, z, post, middle } = shrineOf(screen)
    return yield* mergeSnowInParts([yield* snowOverInParts(shakes.clone().translate(x, 0, z), { thick: 0.15, steep: [0.3, 0.6] }),
        ...[-1, 1].flatMap(side => atYearsEnd(wreath, { position: [x + side * post, middle, z + 0.22], radius: 0.36, thick: 0.1 }))])
}
function framedLights(screen) {
    if (!SEASON.festive) return []
    const { x, z, post, beam } = shrineOf(screen)
    const spans = Math.max(2, Math.round((post + 0.7) / 1.2))
    return strungLights(Array.from({ length: spans + 1 }, (_, index) => [x + (index / spans * 2 - 1) * (post + 0.7), beam - 0.06, z + 0.48]), { gap: 0.27, sag: 0.2, bulb: 0.34 })
}

function* buildLying({ rocks, wood, bench, house, post, stump }) {
    const parts = [
        yield* snowOverInParts(rocks(), { thick: 0.09, steep: [0.3, 0.75] }),
        // Limbs and fallen logs; not so high or so far off that nobody could see it.
        yield* snowOverInParts(wood(), { thick: 0.05, steep: [0.42, 0.85], keep: (x, y, z) => y > 0.12 && y < 6.2 && Math.abs(x) < 13.6 && z > -37 && z < 1 }),
    ]
    const drifts = []
    if (bench) drifts.push({ position: [bench.position[0] + 0.02, 0.475, bench.position[2]], scale: [0.42, 0.09, 1.64], grain: 0.1 }, { position: [bench.position[0] + 0.24, 0.945, bench.position[2]], scale: [0.08, 0.06, 1.62], grain: 0.1 })
    if (post) drifts.push({ position: [post.position[0], 1.8, post.position[2]], scale: [0.27, 0.11, 0.27], pool: true, grain: 0.025 })
    if (stump) drifts.push({ position: [stump.position[0], 0.52, stump.position[2]], scale: [0.95, 0.1, 0.95], pool: true, grain: 0.1 })
    if (house) for (const side of [-1, 1]) {
        const slope = snowGeometry([{ position: [0, 0, 0], scale: [0.27, 0.06, 0.46], grain: 0.05 }]).rotateZ(-side * 0.62).translate(house[0] + side * 0.11, house[1] + 0.235, house[2])
        parts.push(slope)
    }
    parts.push(yield* snowGeometryInParts(drifts))
    parts.push(
        ...yield* oneByOne(snowman, [{ position: [-17.9, 0.12, -8.2], turn: 1.45, scale: 1.25, scarf: '#c81e2a' }, { position: [-18.3, 0.12, -9.7], turn: 1.15, scale: 0.8, scarf: '#2a7a4a', hat: '#5a2030' }]),
        ...atYearsEnd(present, { position: [-18.1, 0.1, -12.2], turn: 0.5, size: [0.5, 0.36, 0.5], paper: '#b8202c' }), ...atYearsEnd(present, { position: [-17.8, 0.1, -13.6], turn: -0.4, size: [0.4, 0.5, 0.4], paper: '#26508a', ribbon: '#ffffff' }),
    )
    return yield* mergeSnowInParts(parts)
}

const OLD_PRINTS = ({ pathX }) => [
    // Boots along the path, there and back.
    ...walked('boot', Array.from({ length: 12 }, (_, step) => [pathX(-0.6 - step * 2.5) + 0.42, -0.6 - step * 2.5]), { seed: 1, strength: 0.9 }),
    ...walked('boot', Array.from({ length: 11 }, (_, step) => [pathX(-27 + step * 2.4) - 0.5, -27 + step * 2.4]), { seed: 2, strength: 0.7 }),
    ...walked('dog', Array.from({ length: 11 }, (_, step) => [pathX(-1.5 - step * 2.5) + 0.95 + 0.5 * Math.sin(step * 1.9), -1.5 - step * 2.5]), { seed: 3 }),
    // The fox's own line, straight as a needle; a hare; the doe out of the trees.
    ...walked('fox', [[-13.2, -9.6], [-8.4, -10.7], [-3.4, -10.6], [2, -12.9], [6.2, -13.4], [11.6, -10.6], [17, -9.4]], { seed: 4 }),
    ...walked('hare', [[12.6, -3.2], [8.8, -4.4], [5.2, -3.6], [3.4, -6], [5.6, -8.4], [10, -7.6], [15, -5.2]], { seed: 5 }),
    ...walked('hare', [[-12.6, -16], [-8.8, -15.6], [-5, -17.4], [-3.6, -20], [-6.2, -24.4], [-12, -25.6]], { seed: 6 }),
    ...walked('deer', [[7.2, -37.5], [6.6, -31], [6.4, -26.2], [8.4, -22.4], [6.8, -18.4], [11.2, -12.6], [16.6, -12.8]], { seed: 7 }),
    ...walked('deer', [[-12.2, -34], [-10.4, -29.6], [-8.6, -25.4], [-5.8, -19.6], [-6.8, -13.2], [-11.6, -10.2]], { seed: 8 }),
    ...walked('bird', [[3.6, -6.4], [4.6, -7.2], [4, -8.4], [5.2, -9]]), ...walked('bird', [[-3.4, -7], [-4.6, -6.2], [-5, -4.6], [-3.8, -3.8]]), ...walked('bird', [[2.8, -15], [3.8, -16.2], [2.9, -17.4]]),
]

const FIRS = [{ position: [-18.7, -0.03, -13.2], height: 7.6 }, { position: [18.9, -0.03, -17.4], height: 6.8 }]
const SPREAD = 0.31

function festiveItems({ trunks }) {
    const items = FIRS.flatMap(({ position, height }, index) => winterTree({ at: position, height, spread: SPREAD, seed: index + 7, turns: 9, gap: 0.36, bulb: 0.44, star: 1.4, baubles: 44, colours: index ? BULBS : undefined }))
    // (The rest is for the end of the year.)
    if (!SEASON.festive) return items
    // Up the oaks either side of the way to the shrine.
    for (const [x, , z] of trunks) if (Math.abs(x) < 10.6 && z > -30) items.push(...woundLights({ at: [x, 0.35, z], top: 3.7, radius: 0.72, taper: 0.76, turns: 7, gap: 0.42, bulb: 0.4, colours: ['#ffc870', '#ffb050', '#ffe0a0'] }))
    // And from oak to oak over the path (above the line from the way in to the tallest photo).
    items.push(...strungLights([[-6.2, 3.7, -8], [6.9, 3.8, -10.5]], { gap: 0.42, sag: 0.75, bulb: 0.42 }))
    return items
}

const fir = () => prebuilt('forest-dressed-fir', () => firGeometry(45, { spread: SPREAD }))
const FIRS_STAND = FIRS.map(({ position, height }, index) => ({ position, scale: height, rotation: [0, index * 2.1, 0] }))

// What WinterGround draws: each piece built once. `layout()` says where the wood's things stand.
// `screen` is the photograph's frame.
export function forestWinter(id, quality, layout, screen) {
    const shape = `${screen.width.toFixed(2)}:${screen.height.toFixed(2)}`
    const lying = (x, z) => {
        const deep = prebuilt(`forest-snow-depth:${id}`, () => depthOver(layout()))(x, z)
        return deep > 0.008 ? 0.02 + deep : null
    }
    return {
        lying,
        field: piece(`forest-snow:${id}`, () => snowFieldInParts({ low: [-25, -44], high: [25, 4], fine: quality === 'high' ? 128 : 64, close: 0.022, base: 0.016, depth: depthOver(layout()) })),
        solid: piece(`forest-snow-lying:${id}`, () => buildLying(layout())),
        framed: piece(`forest-snow-framed:${shape}`, () => buildFramed(screen, layout().shakes(screen))),
        prints: () => prebuilt(`forest-snow-prints:${id}`, () => trackedSnow(OLD_PRINTS(layout()), lying)),
        shed: layout().trunks.filter(([x, , z]) => Math.abs(x) < 14.6 && z > -26).flatMap(([x, , z], tree) => [0, 1].map(limb => [x + 2.3 * Math.cos(tree * 2.1 + limb * 2.6), 4.6 + (tree + limb) % 3 * 0.8, z + 2.3 * Math.sin(tree * 2.1 + limb * 2.6)])),
        ...(SEASON.snow ? { fir, firs: FIRS_STAND, lights: () => prebuilt(`forest-festive:${id}:${shape}`, () => [...prebuilt(`forest-festive:${id}`, () => festiveItems(layout())), ...framedLights(screen)]) } : {}),
    }
}
