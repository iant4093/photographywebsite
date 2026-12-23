import { MUSEUM_DIMENSIONS, museumHallEndSconces } from './museumLayout'
import { ALBUM_HANG_HEIGHT } from './museumAlbumWing'
import { museumSconceMount } from './museumDecor'
import { museumHallWallDressing, museumRoomWallDressing, museumWingLamps } from './museumRoomDressing'
import { MUSEUM_RUG } from './museumRugs'

// Placement for MuseumDecals: soft contact shadows, corner occlusion and
// light pools, as plain data so the layouts can be checked without WebGL.
//
// A decal is { position, normal, size: [width, height], spin, shape, strength, color }.
// Floor decals face up; `spin` turns them about that normal. Shapes:
// ellipse and box (centred), edge (darkest along its v = 0 side) and wash
// (a downward fan from a picture light at its top edge).
export const MUSEUM_DECAL_SHAPES = Object.freeze({ ellipse: 0, box: 1, edge: 2, wash: 3 })

// Floor decals float a few centimetres over parquet and stone. The hall and
// room runners stand taller and hide them (the pools light the bare floor);
// a bench's shadow lies on its salon rug instead.
const FLOOR_Y = 0.024
const RUG_Y = MUSEUM_RUG.top + 0.003
const UP = Object.freeze([0, 1, 0])

export function floorShadow(x, z, width, depth, { rotationY = 0, shape = 'ellipse', strength = 0.4, y = FLOOR_Y } = {}) {
    // A floor plane's local +Y runs along world -Z; spin it to follow rotationY.
    return { position: [x, y, z], normal: UP, size: [width, depth], spin: rotationY, shape, strength }
}

// A strip of floor along a wall, darkest at the wall. `inward` is the unit
// direction from the wall into the room.
export function floorEdge(x, z, length, inward, { width = 0.6, strength = 0.3, y = FLOOR_Y } = {}) {
    const [dx, dz] = inward
    return { position: [x + dx * width / 2, y, z + dz * width / 2], normal: UP, size: [length, width],
        spin: Math.atan2(-dx, -dz), shape: 'edge', strength }
}

// A band up a wall from the floor (or down from the ceiling with `fromTop`).
// `normal` faces into the room.
export function wallEdge(x, z, length, normal, { bottom = 0, height = 0.7, strength = 0.28, fromTop = false, offset = 0.004 } = {}) {
    const [nx, nz] = normal
    return { position: [x + nx * offset, bottom + height / 2, z + nz * offset], normal: [nx, 0, nz], size: [length, height],
        spin: fromTop ? Math.PI : 0, shape: 'edge', strength }
}

// The four sides of a rectangular room's floor and ceiling junctions.
// `openings`: [{ side: 'minX'|'maxX'|'minZ'|'maxZ', from, to }] gaps such as doorways.
export function roomCorners({ minX, maxX, minZ, maxZ }, { ceilingY, openings = [], floor = 0.28, wall = 0.22, ceiling = 0.3, inset = 0 }) {
    const shadows = []
    const sides = [
        { side: 'minX', fixed: minX + inset, from: minZ, to: maxZ, inward: [1, 0], along: 'z' },
        { side: 'maxX', fixed: maxX - inset, from: minZ, to: maxZ, inward: [-1, 0], along: 'z' },
        { side: 'minZ', fixed: minZ + inset, from: minX, to: maxX, inward: [0, 1], along: 'x' },
        { side: 'maxZ', fixed: maxZ - inset, from: minX, to: maxX, inward: [0, -1], along: 'x' },
    ]
    for (const { side, fixed, from, to, inward, along } of sides) {
        for (const [a, b] of wallRuns(from, to, openings.filter(opening => opening.side === side))) {
            const length = b - a
            const middle = (a + b) / 2
            const [x, z] = along === 'z' ? [fixed, middle] : [middle, fixed]
            if (floor) shadows.push(floorEdge(x, z, length, inward, { strength: floor }))
            if (wall) shadows.push(wallEdge(x, z, length, inward, { strength: wall, height: 0.55 }))
            if (ceiling && ceilingY) shadows.push(wallEdge(x, z, length, inward, { strength: ceiling, height: 1.1, bottom: ceilingY - 1.1, fromTop: true }))
        }
    }
    return shadows
}

// A picture light's fan on the wall behind a frame. `position` is the
// frame's centre, `normal` faces out of the wall, `wallDepth` is how far the
// frame stands off the wall.
export function pictureWash(position, normal, { width = 4.6, top = 1.55, height = 3.05, wallDepth = 0.11, strength = 0.5, color = '#ffcf94', bounce = 0.3 } = {}) {
    const [nx, , nz] = normal
    return {
        position: [position[0] - nx * wallDepth, position[1] + top - height / 2, position[2] - nz * wallDepth],
        normal: [nx, 0, nz], size: [width, height], spin: 0, shape: 'wash', strength, color, bounce,
    }
}

// Width along the item's local x, depth along its local z.
function furnitureShadow(item, { margin = 0.35, strength = 0.42, shape = 'box', y = FLOOR_Y } = {}) {
    const [width, , depth = item.size[1]] = item.size
    return floorShadow(item.position[0], item.position[2], width + margin, depth + margin,
        { rotationY: item.rotationY ?? 0, shape, strength, y })
}

// Stretches of [from, to] left after cutting out the gaps.
export function wallRuns(from, to, gaps = []) {
    const runs = []
    let start = from
    for (const gap of [...gaps].sort((a, b) => a.from - b.from)) {
        if (gap.from > start) runs.push([start, Math.min(gap.from, to)])
        start = Math.max(start, gap.to)
    }
    if (to > start) runs.push([start, to])
    return runs.filter(([a, b]) => b - a >= 0.3)
}

// A ceiling spot's soft pool on the floor around a free-standing exhibit,
// centred a little in front of it (its local +z), so each piece is lit like
// a deliberate display rather than left in the room's general gloom.
const SPOTLIT = new Set(['camera-case', 'print-easel', 'field-camera', 'sculpture'])
function exhibitPool(display) {
    const yaw = display.rotationY ?? 0
    const reach = display.size[2] / 2 + 0.35
    return floorShadow(display.position[0] + Math.sin(yaw) * reach * 0.5, display.position[2] + Math.cos(yaw) * reach * 0.5,
        2.4, 2.2, { rotationY: yaw, strength: 0.13 })
}

function plantShadow(plant, strength = 0.38) {
    const radius = Math.max(plant.size?.[0] ?? 1, plant.size?.[2] ?? 1) * 0.62
    return floorShadow(plant.position[0], plant.position[2], radius * 2, radius * 2, { strength })
}

// The main gallery: hall, lobby and every category room.
// A hall sconce's uplight fanning up the wall above its shade, and a softer
// spill below it. `placements` are { side, z } (museumHallSconcePlacements).
export function sconceWashes(placements, { wallX = 4.6, shadeY = 3.86, strength = 0.45, color = '#ffc98a' } = {}) {
    return placements.flatMap(({ side, z: sideZ, x: endX, wallZ }) => {
        // End-wall fittings ({ x, wallZ }) wash the terminal wall instead.
        const endWall = wallZ !== undefined
        const normal = endWall ? [0, 0, 1] : [-side, 0, 0]
        const x = endWall ? endX : side * wallX
        const z = endWall ? wallZ + 0.04 : sideZ
        return [
            { position: [x, shadeY + 1.3, z], normal, size: [2.6, 2.6], spin: Math.PI, shape: 'wash', strength, color, bounce: 0.3 },
            { position: [x, shadeY - 0.75, z], normal, size: [1.8, 1.5], spin: 0, shape: 'wash', strength: strength * 0.5, color, bounce: 0.3 },
        ]
    })
}

// A lamp on the wall lights the floor at its foot. `lamps`: { x, z, normal, dye? }.
const lampPools = lamps => lamps.map(({ x, z, normal: [nx, nz] }) => floorShadow(x + nx * 0.75, z + nz * 0.75, nx ? 2.3 : 2.9, nx ? 2.9 : 2.3, { strength: 0.17 }))

export function museumGalleryDecals(layout, { ceilingLights = [], sconces = [] } = {}) {
    const shadows = []
    const lights = []
    const { hallHalfWidth, roomCeilingY, doorwayWidth } = MUSEUM_DIMENSIONS
    for (const room of layout.rooms ?? []) {
        const entranceSide = room.side < 0 ? 'maxX' : 'minX'
        shadows.push(...roomCorners(room.bounds, {
            ceilingY: roomCeilingY, inset: 0.15,
            openings: [{ side: entranceSide, from: room.centerZ - doorwayWidth / 2, to: room.centerZ + doorwayWidth / 2 }],
        }))
        for (const bench of room.benches ?? []) shadows.push(furnitureShadow(bench, { y: RUG_Y }))
        for (const plant of room.plants ?? []) shadows.push(plantShadow(plant))
        for (const display of room.displays ?? []) {
            shadows.push(furnitureShadow(display, { margin: 0.4, strength: 0.36 }))
            if (SPOTLIT.has(display.kind)) lights.push(exhibitPool(display))
        }
        for (const painting of room.paintings ?? []) lights.push(pictureWash(painting.position, painting.normal))
        if (room.paintings) lights.push(...lampPools(museumRoomWallDressing(room).sconces))
        // The room's ceiling fixture lights a soft pool on the floor below it.
        lights.push(floorShadow(room.centerX, room.centerZ, room.width * 0.95, room.depth * 0.95, { strength: 0.09 }))
    }
    const dressing = layout.dressing ?? {}
    for (const plant of [...(dressing.lobbyPlants ?? []), ...(dressing.hallPlants ?? [])]) shadows.push(plantShadow(plant))
    for (const display of dressing.displays ?? []) {
        if (display.roomId) continue
        shadows.push(furnitureShadow(display, { margin: 0.4, strength: 0.36 }))
        if (SPOTLIT.has(display.kind)) lights.push(exhibitPool(display))
    }
    // The welcome stanchions are layout data only (nothing is rendered or
    // collides there), so they cast no shadow: their old decals left two dark
    // smudges on the bare lobby floor either side of the desk.
    if (layout.desk) {
        const { position, size } = layout.desk
        shadows.push(floorShadow(position[0], position[2], size[0] + 0.7, (size[2] ?? 1.2) + 0.7, { shape: 'box', strength: 0.5 }))
    }
    // The hall's floor meets its walls between the gallery doorways.
    if (Number.isFinite(layout.hallBackZ)) {
        const wallX = hallHalfWidth - 0.16
        for (const side of [-1, 1]) {
            const doorways = (layout.rooms ?? []).filter(room => room.side === side)
                .map(room => ({ from: room.centerZ - doorwayWidth / 2 - 0.4, to: room.centerZ + doorwayWidth / 2 + 0.4 }))
            for (const [a, b] of wallRuns(layout.hallBackZ, MUSEUM_DIMENSIONS.lobbyFrontZ, doorways)) {
                shadows.push(floorEdge(side * wallX, (a + b) / 2, b - a, [-side, 0], { strength: 0.26 }))
            }
        }
    }
    lights.push(...lampPools([...sconces.map(museumSconceMount), ...museumHallWallDressing(layout).lamps.map(museumSconceMount), ...museumHallEndSconces(layout).map(museumSconceMount)]))
    lights.push(...sconceWashes([...sconces, ...museumHallEndSconces(layout)]))
    // Pools of warm light under the hall chandeliers.
    for (const z of ceilingLights) lights.push(floorShadow(0, z, 9, 11, { strength: 0.1 }))
    return { shadows, lights }
}

// An album wing's built bays: bench and plant shadows, corner occlusion and
// chandelier pools. Picture-light pools are already baked into its walls.
export function museumAlbumWingDecals(wing, bays) {
    const shadows = []
    const lights = []
    lights.push(...lampPools(museumWingLamps(bays, wing)))
    for (const bay of bays) {
        const half = bay.width / 2
        const openings = []
        // Arches at both ends of a bay (the near exit room's front is a solid end wall).
        if (bay.front !== 0) openings.push({ side: 'maxZ', from: -1.9, to: 1.9 })
        if (bay !== wing.bays[wing.bays.length - 1]) openings.push({ side: 'minZ', from: -1.9, to: 1.9 })
        shadows.push(...roomCorners({ minX: -half, maxX: half, minZ: bay.back, maxZ: bay.front }, { ceilingY: wing.height, openings, inset: 0.02 }))
        for (const bench of bay.benches ?? []) shadows.push(furnitureShadow(bench, { margin: 0.4 }))
        for (const plant of bay.plants ?? []) shadows.push(plantShadow(plant))
        for (const display of bay.displays ?? []) {
            shadows.push(furnitureShadow(display, { margin: 0.4, strength: 0.36 }))
            lights.push(exhibitPool(display))
        }
        lights.push(floorShadow(0, (bay.front + bay.back) / 2, bay.width * 0.95, Math.min(bay.length, 11), { strength: 0.09 }))
        for (const print of bay.prints ?? []) {
            lights.push(pictureWash([print.position[0], ALBUM_HANG_HEIGHT, print.position[2]], print.normal,
                { width: print.frameWidth + 1.6, top: 1.4, height: 3.6, wallDepth: 0.05, strength: 0.32, bounce: 0.6 }))
        }
    }
    return { shadows, lights }
}

// A photo room: contact shadows under its solid props (obstacles marked
// `shade: false`, such as lava, water and ponds, cast none), the screen's
// light spilling across the ground in the photograph's own colour, and the
// theme's own pools of light (`theme.pools`: [x, z, width, depth, colour,
// strength, shape, rotationY, glow]; `glow` adds light that must show on black).
export function museumPhotoRoomDecals(world, theme, tint = '#ffffff') {
    const shadows = []
    const lights = []
    const y = theme.floorY ?? FLOOR_Y
    for (const obstacle of world.obstacles ?? []) {
        if (obstacle.shade === false) continue
        const { shape = 'box', scale = 1, strength = theme.shadowStrength ?? 0.42, margin = 0.6 } = obstacle.shadow ?? {}
        const [width, , depth] = obstacle.size
        shadows.push(floorShadow(obstacle.position[0], obstacle.position[2], (width + margin) * scale, (depth + margin) * scale,
            { rotationY: obstacle.rotationY ?? 0, shape, strength, y }))
    }
    const screen = world.screen
    if (screen) {
        const reach = Math.min(world.bays?.[0]?.length ?? 20, 24) * 0.6
        lights.push({ position: [screen.position[0], y + 0.002, screen.position[2] + reach / 2 + 0.4], normal: UP,
            size: [screen.width * 1.7, reach], spin: 0, shape: 'wash', strength: theme.spill ?? 0.16, color: tint })
    }
    for (const pool of theme.pools ?? []) {
        const [x, z, width, depth, color, strength = 0.12, shape = 'ellipse', rotationY = 0, glow = false] = pool
        lights.push({ ...floorShadow(x, z, width, depth, { rotationY, shape, strength, y: y + 0.003 }), color, glow })
    }
    return { shadows, lights }
}
