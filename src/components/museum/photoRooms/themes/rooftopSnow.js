import * as THREE from 'three'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { firGeometry } from './treeCards'
import { awayFrom, groundNoise, mergeSnowInParts, outsideBox, snowFieldInParts, snowGeometryInParts } from './snowDrifts'
import { trackedSnow, rutted, walked } from './winterTracks'
import { atYearsEnd, BULBS, dressedTree, winterTree, present, snowman, strungLights, woundLights, wreath } from './winterFestive'
import { likelyRoomQuality, piece, prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { SEASON, dressedBough } from './forestSeasons'

// Winter on the roof: a night's snow over the whole deck, banked against the
// parapets, melted round the puddles and the warm vents, trodden down along
// the ways everyone takes, with a cap on everything that stands in it. At the
// end of the year there are fir trees in the lounge's planters and on the
// hut, a snowman by the crates and coloured lights up the water tower.

const { smoothstep } = THREE.MathUtils

// Where the snow is trodden down to the paving: [how wide, the way].
const WAYS = [
    [0.75, [[0, 0.4], [0.1, -5], [-0.5, -11], [0.1, -17], [0, -24]]],
    [0.5, [[-6.7, -6.1], [-3.4, -5.4], [0, -6.4]]],
    [0.5, [[0, -16.2], [4.4, -18.6], [8.6, -19.6]]],
]
const VENTS = [[-4.6, -10.6], [4.8, -5.6], [-6.4, -22]]

function depthOver(theme, puddles) {
    const half = theme.width / 2
    const solid = theme.obstacles.filter(({ size }) => size[0] * size[2] > 1.4)
    return (x, z) => {
        const broad = groundNoise(x * 0.32 + 4, z * 0.32)
        let depth = 0.04 + 0.16 * broad * broad + 0.05 * groundNoise(x * 1.1, z * 1.1 + 9)
        // Blown up against the parapets, and in the lee of whatever stands on the deck.
        const wall = Math.min(half + 0.3 - Math.abs(x), -z + 0.3, theme.length + z + 0.3)
        depth += 0.3 * Math.exp(-Math.max(0, wall) / 0.55) * (0.5 + 0.9 * broad)
        for (const box of solid) {
            const out = outsideBox(x, z, box)
            if (out < 1.6) depth += 0.09 * Math.exp(-out / 0.45) * (0.4 + broad)
        }
        for (const [wide, way] of WAYS) {
            const off = awayFrom(x, z, way) + (groundNoise(x * 0.9 + 3, z * 0.9) - 0.5) * 0.7
            depth *= 0.05 + 0.95 * smoothstep(off, wide - 0.2, wide + 0.7)
            // Kicked aside into a low bank.
            depth += 0.07 * Math.exp(-(((off - wide - 0.75) / 0.26) ** 2))
        }
        for (const { x: px, z: pz, rx, rz, angle } of puddles) {
            const [dx, dz] = [x - px, z - pz]
            const [c, s] = [Math.cos(angle), Math.sin(angle)]
            depth *= smoothstep(Math.hypot((dx * c - dz * s) / rx, (dx * s + dz * c) / rz), 0.6, 1.5)
        }
        for (const [vx, vz] of VENTS) depth *= smoothstep(Math.hypot(x - vx, z - vz) + 0.25 * groundNoise(x * 3, z * 3), 0.55, 1.05)
        return depth < 0.003 ? 0 : depth
    }
}

const cap = (profile, x, y, z) => new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 24).translate(x, y, z)

function* buildCaps({ half, length, hut, hvacs }) {
    const drifts = [
        { position: [0, 1.162, 0.55], scale: [half * 2 + 1.4, 0.15, 0.56] }, { position: [0, 1.162, -length - 0.55], scale: [half * 2 + 1.4, 0.15, 0.56] },
        ...[-1, 1].flatMap(side => [0, 1, 2].map(span => ({ position: [side * (half + 0.6), 1.162, -length / 6 - span * length / 3], scale: [0.56, 0.15, length / 3 + 0.3] }))),
        { position: [hut.position[0], 3.1, hut.position[2]], scale: [hut.size[0] + 0.14, 0.17, hut.size[2] + 0.14] },
        // On the crates (as RooftopSet stacks them), and along the top of the billboard.
        { position: [11.1, 1.52, -1.55], turn: 0.3, scale: [0.84, 0.16, 0.9] }, { position: [10.25, 0.87, -2.72], turn: -0.2, scale: [1.12, 0.16, 0.76] },
        { position: [0, 10.5, -27.75], scale: [12.7, 0.17, 0.5] },
        // The garden's bench and beds.
        { position: [-9.7, 0.47, -2.85], scale: [1.6, 0.09, 0.44], grain: 0.12 },
    ]
    // On the units' lids, round the fan's shroud (never across it: the fan turns there).
    for (const { position: [px, , pz], size: [w, , d], rotationY: turn } of hvacs) {
        const clear = Math.min(w, d) * 0.38 + 0.1
        const at = (lx, lz) => [px + Math.cos(turn) * lx + Math.sin(turn) * lz, 1.558, pz - Math.sin(turn) * lx + Math.cos(turn) * lz]
        for (const side of [-1, 1]) {
            if (d / 2 - clear > 0.08) drifts.push({ position: at(0, side * (clear + d / 2) / 2), turn, scale: [w * 0.98, 0.13, d / 2 - clear + 0.03] })
            if (w / 2 - clear > 0.08) drifts.push({ position: at(side * (clear + w / 2) / 2, 0), turn, scale: [w / 2 - clear + 0.03, 0.13, d * 0.98] })
        }
    }
    const things = [yield* snowGeometryInParts(drifts)]
    for (const [x, z] of VENTS) things.push(cap([[0.455, 0.845], [0.47, 0.88], [0.42, 0.97], [0.28, 1.07], [0.1, 1.115], [0, 1.12]], x, 0, z))
    // The water tower's roof, and a rim of it round the platform.
    things.push(cap([[2.1, 8.33], [2.13, 8.42], [1.9, 8.6], [1.2, 8.98], [0.45, 9.32], [0.09, 9.44], [0, 9.46]], -8.4, 0, -18),
        cap([[2.03, 4.93], [2.05, 5.0], [1.97, 5.06], [1.86, 5.05]], -8.4, 0, -18))
    if (SEASON.snow) {
        things.push(...snowman({ position: [11.75, 0.02, -2.75], turn: -1.0, scale: 1.0, scarf: '#e0208a' }))
        yield
        things.push(...atYearsEnd(wreath, { position: [-6.83, 1.9, -6.1], turn: Math.PI / 2, radius: 0.27, thick: 0.08 }),
            ...atYearsEnd(present, { position: [6.3, 0.02, -21.65], turn: 0.4, size: [0.3, 0.24, 0.3], paper: '#c01c34' }), ...atYearsEnd(present, { position: [7.24, 0.02, -21.75], turn: -0.5, size: [0.36, 0.17, 0.26], paper: '#1c7a6a', ribbon: '#ffffff' }),
            ...atYearsEnd(present, { position: [10.9, 0.02, -21.6], turn: 1.1, size: [0.26, 0.3, 0.26], paper: '#2a4ab8', ribbon: '#ffd870' }))
    }
    return yield* mergeSnowInParts(things)
}

const OLD_PRINTS = () => [
    ...walked('boot', [[0.4, -1.4], [3.6, -3.2], [7.4, -5.6], [11, -6.4], [11.2, -11.4]], { seed: 1 }),
    ...walked('boot', [[9.9, -3.4], [6.4, -6.6], [2.2, -7.6], [0.6, -9]], { seed: 2 }),
    ...walked('boot', [[-6.6, -5.2], [-6.9, -3.6], [-8.2, -3.6], [-9.6, -3.7]], { seed: 3 }),
    ...walked('boot', [[-0.8, -13], [-4.2, -12.6], [-6, -14.6], [-6.1, -19.6], [-3.4, -23.6]], { seed: 4 }),
    ...walked('boot', [[-0.4, -2.4], [-4.4, -2.6], [-6.4, -3.9]], { seed: 5 }), ...walked('boot', [[1.4, -20.6], [2.8, -24.8], [6.2, -26.4]], { seed: 6 }),
    // Pigeons, going nowhere in particular.
    ...walked('bird', [[3.2, -2.2], [4.4, -3.4], [4, -4.6], [5.8, -4.4], [6.8, -5.2]]), ...walked('bird', [[-3.4, -19], [-4.6, -20.4], [-3.6, -21.6], [-5.2, -23]]),
    ...walked('bird', [[8.4, -12.4], [6.6, -13], [6.2, -14.4], [4.4, -14.8]]), ...walked('bird', [[-2.2, -3.6], [-3.4, -4.4], [-2.8, -8.2]]),
    ...rutted('drag', [[10.2, -3.9], [8.8, -5.9], [6.2, -7.2]], { strength: 0.8 }),
]

const FIRS = [{ position: [11.2, 0.62, -22.1], height: 2.3 }, { position: [6.8, 0.62, -22.1], height: 2.1 }, { position: [-9.75, 3.16, -6.9], height: 3.0 }, { position: [-12.2, 0.6, -4], height: 1.7 }]
const SPREAD = 0.27

function festiveItems({ half, length }) {
    const items = FIRS.flatMap(({ position, height }, index) => winterTree({ at: position, height, spread: SPREAD, seed: index + 1, turns: 7, gap: 0.2, bulb: 0.24,
        colours: index % 2 ? BULBS : undefined, star: height * 0.2, baubles: 22 }))
    // (The rest is for the end of the year.)
    if (!SEASON.festive) return items
    // Up the tower's legs, round its platform and crossing over the tank to a star at the very top.
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) items.push(...woundLights({ at: [-8.4 + dx * 1.3, 0.4, -18 + dz * 1.3], top: 4.6, radius: 0.13, turns: 7, gap: 0.3, bulb: 0.34 }))
    items.push(...woundLights({ at: [-8.4, 5.02, -18], top: 8.3, radius: 2.02, taper: 0.97, turns: 5, gap: 0.42, bulb: 0.42, colours: ['#ffc870', '#ff5a4a', '#ffc870', '#4ad88a'] }),
        { position: [-8.4, 10.05, -18], kind: 'star', size: 2.2, color: '#ffd76a' })
    // Along the hut's eaves.
    const [x0, x1, z0, z1] = [-10.82, -6.78, -8.22, -4.78]
    items.push(...strungLights([[x1, 3.0, z0], [x1, 3.0, z1], [x0, 3.0, z1]], { gap: 0.26, bulb: 0.28 }))
    // And, streets away, one great tree on another roof.
    items.push(...dressedTree({ at: [28, 7.2, -58], height: 17, spread: 0.3, turns: 9, gap: 1.25, bulb: 1.7, star: 5, baubles: 0, colours: ['#ffd48a', '#ff5a4a', '#ffd48a', '#5ae08a', '#ffd48a', '#5aa8ff'] }))
    return items.filter(({ position: [x, , z] }) => Math.abs(x) < half + 30 && z > -length - 40)
}

const layout = theme => ({ half: theme.width / 2, length: theme.length, hut: theme.obstacles[3], hvacs: [theme.obstacles[1], theme.obstacles[2]] })
const fir = () => prebuilt('roof-fir', () => firGeometry(21, { spread: SPREAD }))
const FIRS_STAND = FIRS.map(({ position, height }, index) => ({ position, scale: height, rotation: [0, index * 2.1, 0] }))

// Where a gust lifts it: off the parapets, the hut and the tower's roof (never the
// billboard: nothing falls in front of the photograph).
const SHED = [...Array.from({ length: 9 }, (_, index) => [-13.4, 1.5, -2 - index * 3.4]), [-9, 3.6, -7], [-8, 3.6, -5.6], [-8.4, 9.2, -18], [-7.4, 8.9, -17.2], [8.6, 2, -15.5], [7.8, 2, -8.5]]

// What WinterGround draws: each piece built once.
export function rooftopWinter(theme, quality, puddles) {
    const lying = prebuilt('roof-snow-lying', () => {
        const depth = depthOver(theme, puddles)
        return (x, z) => {
            const deep = depth(x, z)
            return deep > 0.03 ? 0.012 + deep : null
        }
    })
    return {
        lying,
        field: piece(`roof-snow:${quality}`, () => snowFieldInParts({ low: [-theme.width / 2 - 0.5, -theme.length - 0.4], high: [theme.width / 2 + 0.5, 0.4], fine: quality === 'high' ? 128 : 64, close: 0.02, depth: depthOver(theme, puddles) })),
        solid: piece('roof-snow-caps', () => buildCaps(layout(theme))),
        prints: () => prebuilt('roof-snow-prints', () => trackedSnow(OLD_PRINTS(), lying)),
        shed: SHED,
        ...(SEASON.snow ? { fir, firs: FIRS_STAND, lights: () => prebuilt('roof-festive', () => festiveItems(layout(theme))) } : {}),
    }
}

// Shaped in idle time, ahead of the visit.
export function prebuildRooftopWinter(puddles) {
    const theme = museumPhotoTheme('rooftop')
    if (!theme || !SEASON.snow) return
    const { field, solid, prints, lights } = rooftopWinter(theme, likelyRoomQuality(), puddles)
    prebuildWhenIdle([field, solid, prints, ...(SEASON.snow ? [dressedBough, fir, lights] : [])])
}
