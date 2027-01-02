import * as THREE from 'three'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { DRIVE_IN_ARC_Z, DRIVE_IN_ARRIVAL_ROUTE, DRIVE_IN_BAY_XS, DRIVE_IN_BOOTH, DRIVE_IN_BUILDING, DRIVE_IN_CARS, DRIVE_IN_GATE, DRIVE_IN_LAMPS, DRIVE_IN_ROWS, DRIVE_IN_SPEAKERS,
    DRIVE_IN_TABLES, DRIVE_IN_TOWER, driveInBay } from '../../../../utils/museumDriveInLot'
import { firGeometry } from './treeCards'
import { awayFrom, groundNoise, mergeSnowInParts, outsideBox, snowFieldInParts, snowGeometryInParts } from './snowDrifts'
import { rutted, trackedSnow, walked } from './winterTracks'
import { atYearsEnd, BULBS, oneByOne, winterTree, present, snowman, strungLights, woundLights, wreath } from './winterFestive'
import { likelyRoomQuality, piece, prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { SEASON, dressedBough } from './forestSeasons'

// Winter at the drive-in: the night's snow over the lot, driven down to slush
// along the lane and the aisles, melted black under the cars that came early,
// trodden through where people walk to the snack bar; the white country beyond
// the fence; and, at the end of the year, two lit firs, a family of snowmen
// and lights round the screen.

const { smoothstep } = THREE.MathUtils
const LANE = [[-15, 3], [-15, -8], [-16, -20], [-16.2, -31], [-14.6, -38]]
const WALK = [[0, 0.6], [0.2, -8], [-0.2, -20], [0, -33], [0, -40]]
const TO_SNACKS = [[0, -2.2], [6.4, -2]]
// The aisles between the rows, as radii about the rows' centre.
const AISLES = [DRIVE_IN_ROWS[0] - 4.4, DRIVE_IN_ROWS[1] - 4, DRIVE_IN_ROWS[2] - 4, DRIVE_IN_ROWS[2] + 4.4]
const arc = (radius, from, to, steps = 12) => Array.from({ length: steps + 1 }, (_, step) => {
    const x = from + (to - from) * step / steps
    return [x, DRIVE_IN_ARC_Z + Math.sqrt(radius * radius - x * x)]
})

function depthOver(puddles) {
    const cars = DRIVE_IN_CARS.map(({ x, z, rotationY }) => ({ position: [x, 0, z], size: [1.7, 0, 4.1], rotationY }))
    const building = { position: [(DRIVE_IN_BUILDING.left + DRIVE_IN_BUILDING.right) / 2, 0, 2.3], size: [DRIVE_IN_BUILDING.right - DRIVE_IN_BUILDING.left, 0, 4.6] }
    return (x, z) => {
        const broad = groundNoise(x * 0.27 + 11, z * 0.27)
        const small = groundNoise(x * 1.2, z * 1.2 + 5)
        let depth = 0.05 + 0.13 * broad * broad + 0.05 * small
        // Ploughed up along the fences.
        const fence = Math.min(20.4 - Math.abs(x), z + 46.4)
        depth += 0.34 * Math.exp(-(((fence - 0.7) / 0.75) ** 2)) * (0.6 + 0.7 * broad)
        // Packed where cars drive: thin, but white.
        const radius = Math.hypot(x, z - DRIVE_IN_ARC_Z)
        const stray = (groundNoise(x * 0.8 + 3, z * 0.8) - 0.5) * 0.8
        const driven = Math.min(...AISLES.map(aisle => Math.abs(radius - aisle) + (Math.abs(x) > 13 ? (Math.abs(x) - 13) * 0.5 : 0)), awayFrom(x, z, LANE)) + stray
        depth *= 0.34 + 0.66 * smoothstep(driven, 0.9, 1.9)
        // Two wheels' width of it gone down to the wet tarmac.
        const wheel = Math.abs(driven - stray - 0.75) + stray * 0.35
        depth *= 0.25 + 0.75 * smoothstep(wheel, 0.12, 0.42)
        // And quite gone where everybody walks, and out in front of the building.
        const feet = Math.min(awayFrom(x, z, WALK) - 0.35, awayFrom(x, z, TO_SNACKS) - 0.6) + stray * 0.9
        depth *= 0.04 + 0.96 * smoothstep(feet, 0.35, 1.35)
        depth += 0.05 * Math.exp(-(((feet - 1.4) / 0.3) ** 2))
        for (const car of cars) {
            const out = outsideBox(x, z, car)
            if (out < 1.2) depth *= smoothstep(out + (small - 0.5) * 0.35, 0.05, 0.6)
        }
        const wall = outsideBox(x, z, building)
        depth *= smoothstep(wall + stray, 0.1, 1.2)
        for (const { x: px, z: pz, rx, rz, angle } of puddles) {
            const [dx, dz] = [x - px, z - pz]
            const [c, s] = [Math.cos(angle), Math.sin(angle)]
            depth *= smoothstep(Math.hypot((dx * c - dz * s) / rx, (dx * s + dz * c) / rz), 0.7, 1.5)
        }
        return depth < 0.003 ? 0 : depth
    }
}

const FIRS = [{ position: [22.9, -0.05, -7.4], height: 8.2 }, { position: [-23, -0.05, -15.5], height: 7.4 }]
const SPREAD = 0.29
const framed = ({ position: [x, y, z], rotationY }, [lx, ly, lz]) => [x + Math.cos(rotationY) * lx + Math.sin(rotationY) * lz, y + ly, z - Math.sin(rotationY) * lx + Math.cos(rotationY) * lz]

function* buildLying() {
    const { x: gate, half, fenceZ } = DRIVE_IN_GATE
    const { tower, stand, restrooms, left, right } = DRIVE_IN_BUILDING
    const [roadLeft, roadRight] = [gate - half - 0.5, gate + half + 0.5]
    const span = (from, to, z, depth, height, grain) => ({ position: [(from + to) / 2, 0.006, z], scale: [to - from, height, depth], grain })
    const [boothX, , boothZ] = tower.position
    const parts = [yield* snowGeometryInParts([
        // Outside, all the way to the trees.
        ...[-1, 1].map(side => ({ position: [side * 27.6, -0.03, -23], scale: [14, 0.34, 62], grain: 2.6 })),
        span(-34, 34, -54, 14.6, 0.34, 2.4), span(-34, roadLeft - 0.4, 12, 22, 0.3, 2.4), span(roadRight + 0.4, left - 0.4, 12, 22, 0.3, 2.4),
        span(right + 0.4, 34, 12, 22, 0.3, 2.4), span(right + 0.4, 20.2, fenceZ - 0.7, 1.2, 0.26, 0.3),
        // Heaped round each lamp's foot and speaker's post.
        ...DRIVE_IN_LAMPS.map(([x, z], index) => ({ position: [x, 0.02, z], turn: index, scale: [2.3, 0.26, 1.9], pool: true })),
        ...DRIVE_IN_SPEAKERS.map(({ x, z }, index) => ({ position: [x, 0.02, z], turn: index, scale: [1.15, 0.15, 0.95], pool: true, grain: 0.16 })),
        // The roofs, and the ticket booth's.
        { position: [boothX, DRIVE_IN_TOWER.booth.roof, boothZ + 0.4 - DRIVE_IN_TOWER.booth.front + DRIVE_IN_TOWER.booth.depth / 2], scale: [DRIVE_IN_TOWER.booth.width, 0.2, DRIVE_IN_TOWER.booth.depth] },
        { position: [stand.position[0], 3.555, stand.position[2]], scale: [7.36, 0.2, 4.9] },
        { position: [restrooms.position[0], 3.555, restrooms.position[2]], scale: [5.34, 0.2, 4.94] },
        { position: [0, 12.62, -42.75], scale: [17.4, 0.22, 0.6] },
        // The further picnic table, which nobody has sat down at.
        ...[[0, 0.79, 0, 1.86, 0.1, 0.74], [0, 0.475, 0.62, 1.84, 0.07, 0.26], [0, 0.475, -0.62, 1.84, 0.07, 0.26]].map(([lx, y, lz, w, h, d]) => {
            const [x, z, turn] = DRIVE_IN_TABLES[1]
            return { position: framed({ position: [x, 0, z], rotationY: turn }, [lx, y, lz]), turn, scale: [w, h, d], grain: 0.1 }
        }),
    ])]
    if (SEASON.snow) {
        const [ticketX, , ticketZ] = DRIVE_IN_BOOTH.position
        parts.push(
            ...yield* oneByOne(snowman, [{ position: [21.75, 0.1, -4.1], turn: -1.35, scale: 1.25, scarf: '#c81e2a' }, { position: [21.9, 0.1, -2.7], turn: -1.75, scale: 1.0, scarf: '#1f7a4a', hat: '#5a2030' },
                { position: [21.6, 0.1, -3.35], turn: -1.55, scale: 0.6, scarf: '#e8b02a', hat: '#22456a' }, { position: [-21.8, 0.1, -9.4], turn: 1.4, scale: 1.2, scarf: '#d02a7a' }]),
            // On the building's front and the ticket booth.
            ...atYearsEnd(wreath, { position: [-4.2, 2.0, -0.12], turn: Math.PI, radius: 0.34, thick: 0.1 }), ...atYearsEnd(wreath, { position: [2.62, 2.1, -0.12], turn: Math.PI, radius: 0.24, thick: 0.07 }),
            ...atYearsEnd(wreath, { position: [ticketX + 0.2, 1.1, ticketZ - 1.02], turn: Math.PI, radius: 0.24, thick: 0.07 }),
            ...atYearsEnd(present, { position: [21.6, 0.12, -6.1], turn: 0.3, size: [0.5, 0.42, 0.5], paper: '#b8202c' }), ...atYearsEnd(present, { position: [21.4, 0.12, -8.2], turn: -0.6, size: [0.62, 0.3, 0.42], paper: '#1f6a4a', ribbon: '#ffffff' }),
            ...atYearsEnd(present, { position: [21.3, 0.12, -7.3], turn: 1.2, size: [0.36, 0.5, 0.36], paper: '#26408a', ribbon: '#ffd870' }),
        )
    }
    return yield* mergeSnowInParts(parts)
}

const behind = (bay, distance) => [bay.x + Math.sin(bay.rotationY) * distance, bay.z + Math.cos(bay.rotationY) * distance]
const OLD_PRINTS = () => [
    // Everyone's way in: down the lane, round an aisle and into the bay.
    ...rutted('tread', LANE, { gauge: 1.5, size: 0.9 }), ...rutted('tread', LANE.map(([x, z]) => [x + 0.5, z - 0.6]), { gauge: 1.5, size: 0.9, strength: 0.6 }),
    ...AISLES.slice(1).flatMap((radius, aisle) => rutted('tread', arc(radius + 0.1, -13.5, 13.5), { gauge: 1.5, size: 0.9, strength: aisle % 2 ? 0.8 : 1 })),
    ...DRIVE_IN_CARS.flatMap(car => {
        const bay = driveInBay(car.row, car.x)
        const [x, z] = behind(bay, 4.2)
        return rutted('tread', [[x - 3.4, z + 0.5], [x - 1.2, z + 0.1], behind(bay, 2.6), behind(bay, 1.2)], { gauge: 1.45, size: 0.86 })
    }),
    ...rutted('tread', DRIVE_IN_ARRIVAL_ROUTE.slice(2), { gauge: 1.45, size: 0.86, strength: 0.5 }),
    // From the cars to the snack bar and back.
    ...DRIVE_IN_CARS.filter((_, index) => index % 2 === 0).flatMap(({ x, z, rotationY }, index) => {
        const door = [x + Math.cos(rotationY) * 1.25, z - Math.sin(rotationY) * 1.25]
        return walked('boot', [door, [door[0] + 0.4, door[1] + 3], [door[0] * 0.45 + 1, door[1] + 5.4], [1.4, Math.min(-3, door[1] + 9)]], { seed: index })
    }),
    ...walked('boot', [[9.6, -2.6], [12, -4.2], [13, -7], [14.2, -7.6]], { seed: 11 }), ...walked('boot', [[8.8, -2.9], [11.8, -6.4], [13.2, -7.6]], { seed: 12 }),
    ...walked('boot', [[-3.4, -2], [-9, -4.4], [-16.4, -3]], { seed: 13 }), ...walked('boot', [[16.6, -6], [18.6, -5], [19.3, -3.6]], { seed: 14 }),
    ...walked('fox', [[-19, -27], [-12, -30.6], [-4, -37.4], [6, -38.4], [15, -34], [19.4, -30]], { seed: 3 }),
    ...walked('bird', [[12.2, -2.6], [13.4, -3], [13, -4], [15.4, -3.4], [16, -5]]), ...DRIVE_IN_BAY_XS.slice(0, 3).flatMap((x, index) => walked('bird', [[x, -36], [x + 1.4, -37.2], [x + 0.6, -38.4 - index]])),
]

function festiveItems() {
    const items = FIRS.flatMap(({ position, height }, index) => winterTree({ at: position, height, spread: SPREAD, seed: index + 3, turns: 9, gap: 0.42, bulb: 0.5, colours: index ? undefined : BULBS, star: 1.7, baubles: 44 }))
    // (The rest is for the end of the year.)
    if (!SEASON.festive) return items
    // Round the screen's frame, and wound up the lamps by the walk in.
    const [w, low, high, z] = [9.35, 1.95, 12.75, -42.3]
    items.push(...strungLights([[-w, low, z], [-w, high, z], [w, high, z], [w, low, z]], { gap: 0.55, bulb: 0.62, colours: ['#ffd48a', '#ffb060', '#ffe4b4'] }))
    for (const [x, lampZ] of DRIVE_IN_LAMPS.slice(0, 4)) items.push(...woundLights({ at: [x, 0.35, lampZ], top: 4.6, radius: 0.1, turns: 10, gap: 0.26, bulb: 0.32, colours: ['#ff4a3a', '#ffffff'] }))
    // Along the fence, swagged from post to post.
    for (const side of [-1, 1]) items.push(...strungLights(Array.from({ length: 13 }, (_, post) => [side * 20.32, 1.2, -1.9 - post * 2.5]), { gap: 0.36, sag: 0.2, bulb: 0.32 }))
    return items
}

const fir = () => prebuilt('drivein-dressed-fir', () => firGeometry(33, { spread: SPREAD }))
// They stand with the rest of the woods, in the same draw (DriveInTheme's Surroundings).
export const dressedFirs = () => FIRS.map(({ position, height }, index) => ({ geometry: fir(), position, scale: [height, height, height], rotation: [0, index * 2.1, 0], color: new THREE.Color(0.17, 0.4, 0.27) }))

// Where a gust shakes it down: the woods round the lot (never the screen: nothing falls
// in front of the photograph).
const SHED = [...Array.from({ length: 12 }, (_, index) => [index % 2 ? 24.4 : -24.4, 4.2 + (index % 3) * 1.3, -2 - index * 3.7]), ...[-14, -5, 5, 14].map(x => [x, 5.2, -49]), [6.6, 3.8, 0.4]]

// What WinterGround draws: each piece built once.
export function driveInWinter(quality, puddles) {
    const lying = prebuilt('drivein-snow-lies', () => {
        const depth = depthOver(puddles)
        return (x, z) => {
            const deep = depth(x, z)
            return deep > 0.012 ? 0.01 + deep : null
        }
    })
    return {
        lying,
        field: piece(`drivein-snow:${quality}`, () => snowFieldInParts({ low: [-20.4, -46.5], high: [20.4, 0.5], fine: quality === 'high' ? 128 : 64, depth: depthOver(puddles) })),
        solid: piece('drivein-snow-lying', buildLying),
        prints: () => prebuilt('drivein-snow-prints', () => trackedSnow(OLD_PRINTS(), lying)),
        shed: SHED,
        ...(SEASON.snow ? { lights: () => prebuilt('drivein-festive', festiveItems) } : {}),
    }
}

// Shaped in idle time, ahead of the visit.
export function prebuildDriveInWinter(puddles) {
    if (!museumPhotoTheme('drive-in') || !SEASON.snow) return
    const { field, solid, prints, lights } = driveInWinter(likelyRoomQuality(), puddles)
    prebuildWhenIdle([field, solid, prints, ...(SEASON.snow ? [fir, dressedBough, lights] : [])])
}
