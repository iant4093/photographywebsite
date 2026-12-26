import * as THREE from 'three'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { DRIVE_IN_ARC_Z, DRIVE_IN_CARS, DRIVE_IN_LAMPS, DRIVE_IN_ROWS, DRIVE_IN_TABLES } from '../../../../utils/museumDriveInLot'
import { SEASON, paleTexture } from './forestSeasons'
import { prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { cloverCarpet, leafCarpet, petalCarpet, tundraAutumnCarpet, tundraCarpet, tundraSpringCarpet } from './seasonGround'
import { hayBale, parasol, pumpkin, scarecrow, sunflowers } from './seasonThings'
import { awayFrom, groundNoise, mergeSnow, outsideBox, snowField } from './snowDrifts'
import { leafClumpTexture, leafyGeometry } from './treeCards'

// Spring, summer and autumn on the open-air rooms' ground: what the trees
// have shed, blown up against walls and swept off the ways people walk; grass
// where nobody parks; and what each season sets out. What SeasonScene draws:
// { carpets: [{ shape, picture }], things, trees, tree, lights }, each built once.

const { clamp, smoothstep } = THREE.MathUtils
const { season } = SEASON
const shed = { spring: petalCarpet, autumn: leafCarpet }[season]
// (By day pale petals would wash out to white.)
const shedTone = season === 'spring' ? '#eda6bd' : '#ffffff'
const leaves = () => paleTexture('forest-crown', leafClumpTexture(), { keep: 0.1 })

// ------------------------------------------------------------------ rooftop

const ROOF_WAYS = [[[0, 0.4], [0.1, -5], [-0.5, -11], [0.1, -17], [0, -24]], [[-6.7, -6.1], [-3.4, -5.4], [0, -6.4]], [[0, -16.2], [4.4, -18.6], [8.6, -19.6]]]
// [x, z] of the lounge's planters and the square bed, and how tall a tree stands in each.
const ROOF_TREES = [[11.2, 0.62, -22.1, 1.75], [6.8, 0.62, -22.1, 1.6], [-12.2, 0.6, -4, 1.4], [-9.75, 3.1, -6.9, 1.5]]
const TREE_TONES = { spring: ['#ffb4cc', '#ff9cbc', '#ffd0de', '#ffa8c4'], summer: ['#6a9a3a', '#5c8c34', '#7aa844', '#628f38'], autumn: ['#e8501c', '#f0a01e', '#d8341a', '#f07a1c'] }[season]

function roofCover(theme) {
    const half = theme.width / 2
    const solid = theme.obstacles.filter(({ size }) => size[0] * size[2] > 0.6)
    return (x, z) => {
        const broad = groundNoise(x * 0.42 + 9, z * 0.42)
        const small = groundNoise(x * 1.5, z * 1.5 + 2)
        const wall = Math.min(half + 0.2 - Math.abs(x), -z + 0.2, theme.length + z + 0.2)
        let cover = 0.1 + 0.42 * smoothstep(broad, 0.4, 0.8) + 1.15 * Math.exp(-Math.max(0, wall) / 1.1) * (0.5 + 0.7 * broad)
        for (const box of solid) {
            const out = outsideBox(x, z, box)
            if (out < 1.8) cover += 0.75 * Math.exp(-out / 0.5) * (0.35 + broad)
        }
        // Thickest under the trees that shed it.
        for (const [tx, , tz] of ROOF_TREES.slice(0, 3)) cover += 0.8 * Math.exp(-((Math.hypot(x - tx, z - tz) / 2) ** 2))
        // (Swept off the lounge's rug, all but a few.)
        cover *= 0.24 + 0.76 * smoothstep(Math.max(Math.abs(x - 9) - 1.65, Math.abs(z + 22.8) - 1.25) + (small - 0.5) * 0.5, -0.15, 0.4)
        for (const way of ROOF_WAYS) cover *= 0.1 + 0.9 * smoothstep(awayFrom(x, z, way) + (small - 0.5) * 0.7, 0.45, 1.5)
        return clamp(cover + (small - 0.5) * 0.3, 0, 1)
    }
}

function roofThings(theme) {
    if (season === 'autumn') return [...pumpkin({ position: [-6.45, 0.17, -5.35], turn: 1.2, scale: 1.1, carved: true }), ...pumpkin({ position: [11.6, 1.5, -1.6], turn: -0.9, scale: 0.95, carved: true }), ...pumpkin({ position: [10.25, 0.86, -2.7], turn: -0.6, scale: 0.8, colour: '#f0a030' }),
        ...pumpkin({ position: [7.1, 0.0, -22.45], turn: -0.5, scale: 1.2 }), ...pumpkin({ position: [6.5, 0.0, -21.75], turn: -0.8, scale: 1.0, carved: true }), ...pumpkin({ position: [11.5, 0, -21.72], turn: -0.8, scale: 0.8, colour: '#d85a1a' }),
        ...hayBale({ position: [-9.7, 0.0, -2.78], turn: 0, scale: 0.9 }), ...pumpkin({ position: [-9.95, 0.41, -2.78], turn: 0.4, scale: 0.75, carved: true })]
    if (season === 'summer') {
        const [table] = theme.obstacles.filter(({ position: [x, , z] }) => x === 9 && z === -23.4)
        return [...parasol({ position: [table.position[0], 0, table.position[2] - 0.39], reach: 1.75, height: 2.3 }), ...parasol({ position: [-9.7, 0, -2.24], reach: 1.35, height: 2.35, colours: ['#1f8a8a', '#fff4e0'] }),
            ...sunflowers(Array.from({ length: 13 }, (_, index) => ({ at: [-12 + index * 0.4 + (index > 4 ? 0.35 : 0), 0.6, -1.5 + 0.22 * Math.sin(index * 2.4)], height: 0.9 + 0.5 * groundNoise(index * 1.7, 3), turn: 2.7 + 0.5 * Math.sin(index), colour: index % 4 === 2 ? '#ff8a1c' : '#ffc21a' })))]
    }
    return []
}
const roofLights = () => season === 'autumn' ? [[-6.18, 0.4, -5.25], [11.39, 1.7, -1.45], [6.32, 0.2, -21.57], [-9.88, 0.57, -2.62]].map(position => ({ position, color: '#ffa830', size: 0.85 })) : null

export function rooftopSeason(theme, quality) {
    if (SEASON.snow) return null
    return {
        carpets: shed ? [{ picture: shed, color: shedTone, shape: () => prebuilt(`roof-carpet:${quality}`, () => { const cover = roofCover(theme); return snowField({ low: [-theme.width / 2 - 0.5, -theme.length - 0.4], high: [theme.width / 2 + 0.5, 0.4], fine: quality === 'high' ? 128 : 64, close: 0.006, cover, base: 0.014, depth: (x, z) => 0.05 * cover(x, z) }) }) }] : [],
        things: season === 'spring' ? null : () => prebuilt('roof-season-things', () => mergeSnow(roofThings(theme))),
        tree: () => prebuilt('roof-season-tree', () => leafyGeometry(31)), leaves,
        trees: ROOF_TREES.map(([x, y, z, tall], index) => ({ position: [x, y, z], scale: tall, rotation: [0, index * 1.9, 0], color: TREE_TONES[index] })),
        lights: roofLights() && (() => prebuilt('roof-season-lights', roofLights)),
    }
}

// ----------------------------------------------------------------- drive-in

const LANE = [[-15, 3], [-15, -8], [-16, -20], [-16.2, -31], [-14.6, -38]]
const WALK = [[0, 0.6], [0.2, -8], [-0.2, -20], [0, -33], [0, -40]]
const AISLES = [DRIVE_IN_ROWS[0] - 4.4, DRIVE_IN_ROWS[1] - 4, DRIVE_IN_ROWS[2] - 4, DRIVE_IN_ROWS[2] + 4.4]
function lotCover() {
    return (x, z) => {
        const broad = groundNoise(x * 0.3 + 5, z * 0.3)
        const small = groundNoise(x * 1.3, z * 1.3 + 7)
        const fence = Math.min(20.4 - Math.abs(x), z + 46.4)
        let cover = 0.06 + 0.5 * smoothstep(broad, 0.42, 0.85) + 1.2 * Math.exp(-Math.max(0, fence) / 1.7) * (0.45 + 0.75 * broad)
        for (const [lx, lz] of DRIVE_IN_LAMPS) cover += 0.7 * Math.exp(-((Math.hypot(x - lx, z - lz) / 1.5) ** 2))
        for (const { x: cx, z: cz } of DRIVE_IN_CARS) cover += 0.35 * Math.exp(-(((Math.hypot(x - cx, z - cz) - 2.2) / 0.8) ** 2))
        // Swept up into windrows where cars drive and people walk.
        const driven = Math.min(...AISLES.map(aisle => Math.abs(Math.hypot(x, z - DRIVE_IN_ARC_Z) - aisle)), awayFrom(x, z, LANE), awayFrom(x, z, WALK) + 0.2) + (small - 0.5) * 0.8
        cover = cover * (0.1 + 0.9 * smoothstep(driven, 0.8, 2.1)) + 0.28 * Math.exp(-(((driven - 2.1) / 0.45) ** 2))
        return clamp((cover + (small - 0.5) * 0.3) * smoothstep(-z, 0.4, 1.6), 0, 1)
    }
}
// Where the grass has come in: a meadow round the picnic tables, a verge along
// the fences, and a strip before the noses of each row of cars.
function lawnCover(lush) {
    return (x, z) => {
        const small = groundNoise(x * 1.1 + 4, z * 1.1)
        const broad = groundNoise(x * 0.35, z * 0.35 + 6)
        const lawn = Math.hypot((x - 17) / 6.6, (z + 6) / 6.4)
        const fence = Math.min(20.6 - Math.abs(x), z + 46.6)
        const strip = Math.min(...DRIVE_IN_ROWS.map(row => Math.abs(Math.hypot(x, z - DRIVE_IN_ARC_Z) - row + 2.95)))
        const median = (1.35 - (strip + (small - 0.5) * 0.3) / 0.62) * smoothstep(Math.abs(x), 2.4, 3.6) * smoothstep(13.6 - Math.abs(x), 0, 1.4)
        // And weeds in the tarmac's cracks.
        const cracks = 0.62 - 26 * Math.abs(groundNoise(x * 0.23 + 1, z * 0.23 + 2) - 0.5 + (small - 0.5) * 0.05) + 0.3 * small
        return clamp(lush * Math.max(median, cracks * smoothstep(broad, 0.35, 0.6), 1.25 - smoothstep(lawn + (small - 0.5) * 0.35, 0.75, 1.12) * 1.3, 1.3 - fence / (1.2 + 1.5 * broad) + (small - 0.5) * 0.5), 0, 1) * smoothstep(awayFrom(x, z, LANE), 2.2, 3)
    }
}
// Sunflowers over the fence, in clumps.
const SUNFLOWERS = () => Array.from({ length: 44 }, (_, index) => {
    const side = index % 2 ? 1 : -1
    const along = (index * 0.618) % 1
    return { at: [side * (20.85 + 0.5 * groundNoise(index * 2.3, 1)), 0, -1.6 - 24 * along - 1.6 * Math.sin(along * 40)], height: 1.35 + 0.8 * groundNoise(index * 1.7, 5), turn: -side * (1.35 + 0.4 * Math.sin(index * 3)), colour: index % 5 === 2 ? '#ff9a1c' : '#ffc21a' }
})
function lotThings() {
    if (season === 'summer') return sunflowers(SUNFLOWERS())
    const [tableX, tableZ, turn] = DRIVE_IN_TABLES[1]
    return [...scarecrow({ position: [22, 0, -3.2], turn: -1.4, scale: 1.2 }), ...hayBale({ position: [21.7, 0, -4.9], turn: 1.3 }), ...hayBale({ position: [21.9, 0, -6.2], turn: 1.8 }), ...hayBale({ position: [21.8, 0.46, -5.5], turn: 1.5 }),
        ...hayBale({ position: [-21.8, 0, -10.2], turn: 1.4 }), ...hayBale({ position: [-21.9, 0, -11.6], turn: 1.75 }),
        ...[[21.35, 0, -2.3, 1.7], [21.2, 0, -3.9, 1.3], [21.75, 0.92, -5.5, 1.2], [21.1, 0, -5.7, 1.5], [21.5, 0.46, -6.4, 1.0], [21.1, 0, -7.4, 1.8], [-21.2, 0, -9.3, 1.6], [-21.6, 0.46, -10.3, 1.2], [-21.1, 0, -11.2, 1.4], [-21.2, 0, -12.7, 1.1]]
            .flatMap(([x, y, z, scale], index) => pumpkin({ position: [x, y, z], turn: x > 0 ? -1.5 : 1.5, scale, carved: index % 3 !== 1, colour: ['#e8701a', '#f0902a', '#d85a18'][index % 3] })),
        ...pumpkin({ position: [tableX, 0.79, tableZ], turn: turn - 2.2, scale: 1.1, carved: true })]
}
const lotLights = () => [[21.05, 0.35, -2.3], [21.5, 1.15, -5.5], [20.8, 0.3, -5.7], [20.75, 0.35, -7.4], [-20.8, 0.3, -9.3], [-20.85, 0.28, -11.2], [-20.95, 0.24, -12.7]].map(position => ({ position, color: '#ffa830', size: 1.2 }))

export function driveInSeason(quality) {
    if (SEASON.snow) return null
    const fine = quality === 'high' ? 128 : 64
    const field = (key, cover, high) => prebuilt(`drivein-${key}:${quality}`, () => snowField({ low: [-20.6, -46.6], high: [20.6, 0.5], fine, close: 0.006, cover, base: 0.014, depth: (x, z) => high * cover(x, z) }))
    return {
        carpets: [...(season === 'autumn' ? [] : [{ picture: cloverCarpet, shape: () => field('lawn', lawnCover(season === 'summer' ? 1 : 0.8), 0.045) }]), ...(shed ? [{ picture: shed, color: shedTone, shape: () => field('carpet', lotCover(), 0.06), above: true }] : [])],
        things: season !== 'spring' ? () => prebuilt('drivein-season-things', () => mergeSnow(lotThings())) : null,
        lights: season === 'autumn' ? () => prebuilt('drivein-season-lights', lotLights) : null,
    }
}

// ------------------------------------------------- the Moon Garden, the tundra

// Where the moss lies.
function mossCover(layout) {
    const { banked, clear, fence: { half, back }, cherry: [cx, cz] } = layout()
    return (x, z) => {
        const small = groundNoise(x * 1.4 + 1, z * 1.4)
        const broad = groundNoise(x * 0.4, z * 0.4 + 3)
        const wall = Math.min(half - Math.abs(x), z - back)
        let lying = 1.35 - wall / (1.1 + 1.6 * broad)
        for (const [px, pz, w, d] of banked) lying = Math.max(lying, 1.35 - 0.95 * Math.hypot((x - px) / (w / 2 + 0.85), (z - pz) / (d / 2 + 0.85)))
        lying = Math.max(lying, 1.5 - Math.hypot(x - cx, z - cz) / 2.3)
        for (const [px, pz, rx, rz] of clear) {
            const off = Math.hypot((x - px) / rx, (z - pz) / rz)
            lying = Math.max(lying, 1.2 - Math.abs(off - 1.16) * 5) * smoothstep(off, 1.04, 1.1)
        }
        return clamp(lying * 1.5 + (small - 0.5) * 0.7, 0, 1) * smoothstep(-z, 0.6, 1.8) * (z < back + 5.6 && Math.abs(x) < 5.6 ? 0 : 1)
    }
}
// Autumn: what the maples and the cherry have dropped, thick about their feet and trailing off downwind.
function shedCover(layout) {
    const { maples, cherry, clear } = layout()
    return (x, z) => {
        const small = groundNoise(x * 1.5 + 5, z * 1.5)
        let lying = 0
        for (const [tx, tz, reach] of [...maples.map(([mx, mz]) => [mx, mz, 3.3]), [...cherry, 3.6]]) lying = Math.max(lying, 1.15 - Math.hypot(x - tx - 0.8, z - tz - 0.5) / reach)
        for (const [px, pz, rx, rz] of clear) lying *= smoothstep(Math.hypot((x - px) / rx, (z - pz) / rz), 1.02, 1.2)
        return clamp(lying + 0.5 * (small - 0.5), 0, 1) * smoothstep(-z, 0.6, 1.8) * (z < -21.6 && Math.abs(x) < 5.6 ? 0 : 1)
    }
}
const mossDepth = season === 'autumn' ? 0.025 : 0.05
// How high the moss or the fallen leaves stand (what comes down later lies on top).
export function zenMoss(layout) {
    if (SEASON.snow) return () => 0
    const moss = mossCover(layout)
    const shedding = season === 'autumn' ? shedCover(layout) : () => 0
    return (x, z) => {
        const lying = moss(x, z)
        return shedding(x, z) > 0.2 ? 0.057 : lying > 0.25 ? 0.012 + mossDepth * lying : 0
    }
}

// Moss creeping out over the raked ground from the stones, the trees and the fence.
export function zenSeason(quality, layout) {
    if (SEASON.snow) return null
    const fine = quality === 'high' ? 128 : 64
    const fallen = () => snowField({ low: [-half0, -28.3], high: [half0, 0.4], fine, close: 0.006, base: 0.045, depth: () => 0.012, cover: shedCover(layout) })
    return { carpets: [{ picture: cloverCarpet, shape: () => prebuilt(`zen-moss:${quality}`, () => { const lying = mossCover(layout); return snowField({ low: [-half0, -28.3], high: [half0, 0.4], fine: quality === 'high' ? 128 : 64, close: 0.006, cover: lying, base: 0.012, depth: (x, z) => mossDepth * lying(x, z) }) }) }, ...(season === 'autumn' ? [{ picture: leafCarpet, shape: () => prebuilt(`zen-leaves:${quality}`, fallen) }] : [])] }
}
const half0 = 12.3

// The tundra out of the snow: crocuses through the thaw, moss and flowers at
// midsummer, scarlet bearberry before the first storms; the last snow in the hollows.
const TUNDRA = { spring: [tundraSpringCarpet, 1.5], summer: [tundraCarpet, 1.55], autumn: [tundraAutumnCarpet, 1.5] }[season]
export function auroraSeason(quality, snowAt) {
    if (!TUNDRA) return null
    const [picture, much] = TUNDRA
    const shape = () => prebuilt(`tundra-moss:${quality}`, () => {
        const cover = (x, z) => clamp((much - 9 * snowAt(x, z)) * smoothstep(Math.min(21 - Math.abs(x), z + 43, 3.4 - z) + groundNoise(x, z) * 1.4, 0.4, 2.4) + (groundNoise(x * 1.2, z * 1.2) - 0.5) * 0.5, 0, 1)
        return snowField({ low: [-22, -44], high: [22, 4], fine: quality === 'high' ? 128 : 64, close: 0.01, cover, base: 0.012, depth: (x, z) => 0.03 * groundNoise(x * 0.9, z * 0.9) + 0.02 })
    })
    return { carpets: [{ picture, shape }] }
}

// ------------------------------------------------------------------ forest

// Under the oaks: blossom in spring, clover along the path in summer, leaves
// heaped between the roots and kicked to the sides of the path in autumn.
export function forestSeason(quality, layout) {
    if (SEASON.snow) return null
    const shape = () => prebuilt(`forest-carpet:${quality}`, () => {
        const { trunks, pathX, pathWidth, streamX } = layout()
        const most = { spring: 0.62, summer: 0.35, autumn: 1.05 }[season]
        const cover = (x, z) => {
            const broad = groundNoise(x * 0.33 + 2, z * 0.33)
            const small = groundNoise(x * 1.3, z * 1.3 + 5)
            let lying = most * (0.25 + 0.75 * broad)
            for (const [tx, , tz] of trunks) lying += most * 0.8 * Math.exp(-((Math.hypot(x - tx, z - tz) / 2.6) ** 2))
            if (z > -30.5) {
                const edge = Math.abs(x - pathX(z)) - pathWidth(z) / 2 + (small - 0.5) * 0.5
                lying = lying * (0.22 + 0.78 * smoothstep(edge, -0.8, 0.2)) + most * 0.75 * Math.exp(-(((edge - 0.15) / 0.38) ** 2))
            }
            return clamp((lying + (small - 0.5) * 0.35) * smoothstep(Math.abs(x - streamX), 1.3, 1.9) * smoothstep(Math.min(24 - Math.abs(x), z + 43, 3 - z), 0, 3), 0, 1)
        }
        return snowField({ low: [-24, -43], high: [24, 3], fine: quality === 'high' ? 128 : 64, close: 0.008, cover, base: 0.02, depth: (x, z) => 0.05 * cover(x, z) })
    })
    return { carpets: [{ picture: { spring: petalCarpet, summer: cloverCarpet, autumn: leafCarpet }[season], ...(season === 'spring' ? { color: shedTone } : {}), shape }] }
}

export function prebuildSeason(theme, build) {
    if (SEASON.snow || !museumPhotoTheme(theme)) return
    const scene = build()
    if (!scene) return
    prebuildWhenIdle([...scene.carpets.flatMap(({ shape, picture }) => [picture, shape]), ...[scene.things, scene.tree, scene.lights].filter(Boolean)])
}
