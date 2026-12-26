import { ALBUM_DOOR_HALF_WIDTH, albumBayDye } from './museumAlbumWing'
import { MUSEUM_DIMENSIONS, MUSEUM_FRAME_SIZE, intersectsObstacle } from './museumLayout'
import { isMuseumPhotoRoom, museumPhotoTheme } from './museumPhotoRooms'
import { MUSEUM_AVATARS } from './museumAvatars'

// The M map: a floor plan of the space the visitor is standing in, generated
// from the same layout data that builds and collides the 3D world.
//
// The plan lies the way that fills the paper best: north up, or turned a
// quarter clockwise with "further in" to the right (a long wing on a wide
// screen). It never turns while it is open, so labels stay upright and the
// player's arrow turns instead. Every space is built with its entrance at +z
// and walks toward -z.

// The plan shows what shapes the walk and leaves out the dressing: walls,
// openings and the big pieces (desk, benches, consoles, large room props).
// Plants and anything with a footprint under a square metre are left out.

// Obstacles that are architecture (drawn as walls and doorways), not furniture.
const STRUCTURAL = new Set(['hall-door-wall-panel', 'hall-door-pier', 'hall-far-wall-panel', 'portal-curtain', 'room-wall-presentation'])
export const MUSEUM_MAP_MIN_AREA = 1

const rect = (minX, maxX, minZ, maxZ, tone) => ({ minX, maxX, minZ, maxZ, tone })

function furnitureOf(obstacle, kind) {
    const [x, , z] = obstacle.position
    const [width, , depth] = obstacle.size
    return { shape: 'rect', x, z, width, depth, rotation: Number(obstacle.rotationY) || 0, kind: kind ?? obstacle.kind ?? 'furniture' }
}

// Big furniture only; plants (they carry a render scale) are dressing.
function significant(obstacle) {
    return obstacle.renderScale == null && obstacle.size[0] * obstacle.size[2] >= MUSEUM_MAP_MIN_AREA
}

function boundsOf(floors) {
    return floors.reduce((bounds, floor) => ({
        minX: Math.min(bounds.minX, floor.minX), maxX: Math.max(bounds.maxX, floor.maxX),
        minZ: Math.min(bounds.minZ, floor.minZ), maxZ: Math.max(bounds.maxZ, floor.maxZ),
    }), { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity })
}

// A wall from (x1, z1) to (x2, z2) with doorway gaps [from, to] along it.
function wallWithGaps(x1, z1, x2, z2, gaps = []) {
    const alongX = z1 === z2
    const start = alongX ? Math.min(x1, x2) : Math.min(z1, z2)
    const end = alongX ? Math.max(x1, x2) : Math.max(z1, z2)
    const segments = []
    let cursor = start
    for (const [from, to] of [...gaps].sort((a, b) => a[0] - b[0])) {
        if (from > cursor) segments.push([cursor, Math.min(from, end)])
        cursor = Math.max(cursor, to)
    }
    if (cursor < end) segments.push([cursor, end])
    return segments.map(([a, b]) => (alongX ? [a, z1, b, z1] : [x1, a, x1, b]))
}

function galleryMap(layout) {
    const { hallHalfWidth, lobbyFrontZ, doorwayWidth } = MUSEUM_DIMENSIONS
    const half = doorwayWidth / 2
    const floors = [rect(-hallHalfWidth, hallHalfWidth, layout.hallBackZ, lobbyFrontZ, 'hall')]
    const walls = [
        [-hallHalfWidth, lobbyFrontZ, hallHalfWidth, lobbyFrontZ],
        [-hallHalfWidth, layout.hallBackZ, hallHalfWidth, layout.hallBackZ],
    ]
    const doors = []
    // Named on the hall side of the desk, clear of the spawn behind it.
    const labels = [{ x: 0, z: layout.desk.position[2] - layout.desk.size[2] / 2, nz: -1, text: 'Reception', kind: 'area', priority: 1 }]
    for (const side of [-1, 1]) {
        const gaps = layout.rooms.filter(room => room.side === side).map(room => [room.centerZ - half, room.centerZ + half])
        walls.push(...wallWithGaps(side * hallHalfWidth, layout.hallBackZ, side * hallHalfWidth, lobbyFrontZ, gaps))
    }
    for (const room of layout.rooms) {
        const { minX, maxX, minZ, maxZ } = room.bounds
        // Tinted like its walls, with a small emblem of what hangs there at its far end.
        floors.push({ ...rect(minX, maxX, minZ, maxZ, 'room'), character: room.character, side: room.side })
        walls.push([minX, minZ, maxX, minZ], [minX, maxZ, maxX, maxZ], [room.outerX, minZ, room.outerX, maxZ])
        // The doorway from the hall, named after the room it opens onto.
        doors.push({ kind: 'room', x: room.innerX, z: room.centerZ, along: 'z', width: doorwayWidth, nx: room.side, nz: 0,
            label: room.name, priority: 0 })
        // Every framed album is a door into its own wing: a quiet mark on
        // the wall, unlabelled (the room's name says what hangs there).
        for (const painting of room.paintings) {
            const [x, , z] = painting.position
            doors.push({ kind: 'album', x, z, along: 'x', width: MUSEUM_FRAME_SIZE[0], nx: painting.normal[0], nz: painting.normal[2] })
        }
    }
    const furniture = (layout.obstacles ?? [])
        .filter(obstacle => !STRUCTURAL.has(obstacle.kind) && obstacle.id !== 'reception-countertop' && significant(obstacle))
        .map(obstacle => furnitureOf(obstacle, obstacle.id === 'reception-desk' ? 'desk' : undefined))
    return {
        kind: 'gallery',
        title: 'Main gallery',
        // With only room names on it, the whole floor reads as an overview
        // well below the scale a wing's corridor needs: fit all of it on any
        // desktop window rather than cutting off the far rooms.
        minScale: 0.65,
        subtitle: `${layout.rooms.length} ${layout.rooms.length === 1 ? 'room' : 'rooms'}`,
        bounds: boundsOf(floors),
        floors, walls, doors, furniture, labels, voids: [],
    }
}

function wingMap(wing) {
    const floors = []
    const walls = []
    const furniture = []
    const doors = []
    const last = wing.bays.length - 1
    wing.bays.forEach((bay, index) => {
        const half = bay.width / 2
        floors.push({ ...rect(-half, half, bay.back, bay.front, index === 0 || index === last ? 'hall' : 'room'), dye: albumBayDye(index, wing.bays.length) })
        walls.push([-half, bay.back, -half, bay.front], [half, bay.back, half, bay.front])
        const arch = [[-ALBUM_DOOR_HALF_WIDTH, ALBUM_DOOR_HALF_WIDTH]]
        walls.push(...wallWithGaps(-half, bay.front, half, bay.front, index > 0 ? arch : []))
        walls.push(...wallWithGaps(-half, bay.back, half, bay.back, index < last ? arch : []))
        for (const print of bay.prints) {
            const [x, , z] = print.position
            doors.push({ kind: 'print', x, z, along: 'z', width: print.frameWidth, nx: print.normal[0], nz: print.normal[2] })
        }
        for (const bench of bay.benches) furniture.push(furnitureOf(bench, 'bench'))
        for (const display of (bay.displays ?? []).filter(significant)) furniture.push(furnitureOf(display))
    })
    for (const portal of wing.portals ?? []) {
        doors.push({ kind: 'exit', x: portal.position[0], z: portal.position[2], along: 'x', width: 2.4,
            nx: portal.normal[0], nz: portal.normal[2], label: 'Return to gallery', priority: 0 })
    }
    return {
        kind: 'wing',
        minScale: 8,
        title: wing.album?.title || 'Album',
        subtitle: `${wing.count} ${wing.count === 1 ? 'photograph' : 'photographs'}`,
        bounds: boundsOf(floors),
        floors, walls, doors, furniture, labels: [], voids: [],
    }
}

function photoRoomMap(room) {
    const bay = room.bays[0]
    const half = bay.width / 2
    const floors = [rect(-half, half, bay.back, bay.front, 'room')]
    const walls = [[-half, bay.back, half, bay.back], [-half, bay.front, half, bay.front],
        [-half, bay.back, -half, bay.front], [half, bay.back, half, bay.front]]
    const doors = (room.portals ?? []).map(portal => ({ kind: 'exit', x: portal.position[0], z: portal.position[2], along: 'x',
        width: 2.3, nx: portal.normal[0], nz: portal.normal[2], label: `Back to ${room.album?.title || 'the album'}`, priority: 0 }))
    // A theme's colliders are authored boxes: overlapping segments, stepped
    // blocks along a curve, posts. Merged into smoothed outlines, they read
    // as the room's shapes; ground the body keeps out of without anything
    // standing on it (lava, water, the glass's curve) is part of the outline.
    // The exit portal's own plinth is the exit marker, not furniture.
    const boxes = (room.obstacles ?? []).filter(obstacle => !doors.some(door => intersectsBox(door.x, door.z, obstacle)))
    const voids = museumMapBlobs(boxes.filter(obstacle => obstacle.shade === false), { kind: 'void' })
    const furniture = museumMapBlobs(boxes.filter(obstacle => obstacle.shade !== false))
    if (room.screen) {
        doors.push({ kind: 'screen', x: room.screen.position[0], z: room.screen.position[2], along: 'x', width: room.screen.width,
            nx: 0, nz: 1, label: 'The photograph', priority: 1 })
    }
    return {
        kind: 'photo',
        minScale: 5,
        title: museumPhotoTheme(room.theme)?.name || 'Photo room',
        subtitle: `${room.album?.title || 'Album'} · photo ${(room.print?.index ?? 0) + 1}`,
        bounds: boundsOf(floors),
        floors, walls, doors, furniture, labels: [], voids,
    }
}

const intersectsBox = (x, z, obstacle) => intersectsObstacle(x, z, obstacle, 0)

// Merge boxes ({ position, size, rotationY }) into smooth outlines: sample
// them on a `cell` grid, soften the samples twice with a 3×3 box filter (a
// stair-stepped run of blocks becomes a slope, square corners round off,
// posts thinner than a cell fade away) and trace the half-way contour with
// marching squares. Loops enclosing less than `minArea` are dropped. Returns
// polygons ({ shape: 'polygon', points: [[x, z], ...] }); drawing all loops
// as one even-odd path keeps any holes.
export function museumMapBlobs(boxes, { cell = 0.25, minArea = MUSEUM_MAP_MIN_AREA, kind = 'furniture' } = {}) {
    const shapes = boxes.map((box) => {
        const [width, , depth] = box.size
        // A long thin barrier (a rail, a low wall) stays visible.
        const grow = (size, other) => (other >= 2 ? Math.max(size, 0.6) : size)
        return { ...box, size: [grow(width, depth), 0, grow(depth, width)], radius: Math.hypot(width, depth) / 2 + 0.3 }
    })
    if (!shapes.length) return []
    const margin = cell * 3
    const minX = Math.min(...shapes.map(box => box.position[0] - box.radius)) - margin
    const minZ = Math.min(...shapes.map(box => box.position[2] - box.radius)) - margin
    const columns = Math.ceil((Math.max(...shapes.map(box => box.position[0] + box.radius)) + margin - minX) / cell) + 1
    const rows = Math.ceil((Math.max(...shapes.map(box => box.position[2] + box.radius)) + margin - minZ) / cell) + 1
    let field = new Float32Array(columns * rows)
    for (const box of shapes) {
        const fromI = Math.max(0, Math.floor((box.position[0] - box.radius - minX) / cell))
        const toI = Math.min(columns - 1, Math.ceil((box.position[0] + box.radius - minX) / cell))
        const fromJ = Math.max(0, Math.floor((box.position[2] - box.radius - minZ) / cell))
        const toJ = Math.min(rows - 1, Math.ceil((box.position[2] + box.radius - minZ) / cell))
        for (let j = fromJ; j <= toJ; j += 1) {
            for (let i = fromI; i <= toI; i += 1) {
                if (intersectsBox(minX + i * cell, minZ + j * cell, box)) field[j * columns + i] = 1
            }
        }
    }
    for (let pass = 0; pass < 2; pass += 1) {
        const soft = new Float32Array(field.length)
        for (let j = 1; j < rows - 1; j += 1) {
            for (let i = 1; i < columns - 1; i += 1) {
                let sum = 0
                for (let dj = -1; dj <= 1; dj += 1) for (let di = -1; di <= 1; di += 1) sum += field[(j + dj) * columns + i + di]
                soft[j * columns + i] = sum / 9
            }
        }
        field = soft
    }
    // Marching squares. Crossings are keyed by grid edge, so the two
    // segments meeting at a crossing find each other without float matching.
    const at = (i, j) => field[j * columns + i]
    const points = new Map()
    const links = new Map()
    const crossing = (i, j, horizontal) => {
        const key = `${i},${j},${horizontal ? 'h' : 'v'}`
        if (!points.has(key)) {
            const from = at(i, j)
            const to = horizontal ? at(i + 1, j) : at(i, j + 1)
            const t = (0.5 - from) / (to - from)
            points.set(key, [minX + (i + (horizontal ? t : 0)) * cell, minZ + (j + (horizontal ? 0 : t)) * cell])
        }
        return key
    }
    const link = (a, b) => {
        links.set(a, [...(links.get(a) ?? []), b])
        links.set(b, [...(links.get(b) ?? []), a])
    }
    // Segment table: corners a (top left), b, c, d clockwise; edges T, R, B, L.
    const table = [[], ['LB'], ['BR'], ['LR'], ['TR'], ['TR', 'LB'], ['TB'], ['TL'],
        ['TL'], ['TB'], ['TL', 'BR'], ['TR'], ['LR'], ['RB'], ['LB'], []]
    for (let j = 0; j < rows - 1; j += 1) {
        for (let i = 0; i < columns - 1; i += 1) {
            const index = (at(i, j) > 0.5) << 3 | (at(i + 1, j) > 0.5) << 2 | (at(i + 1, j + 1) > 0.5) << 1 | (at(i, j + 1) > 0.5)
            if (!index || index === 15) continue
            const edge = { T: () => crossing(i, j, true), R: () => crossing(i + 1, j, false),
                B: () => crossing(i, j + 1, true), L: () => crossing(i, j, false) }
            for (const [from, to] of table[index]) link(edge[from](), edge[to]())
        }
    }
    const loops = []
    const seen = new Set()
    for (const start of links.keys()) {
        if (seen.has(start)) continue
        const loop = []
        let previous = null
        let current = start
        while (current && !seen.has(current)) {
            seen.add(current)
            loop.push(points.get(current))
            const next = links.get(current).find(key => key !== previous && !seen.has(key))
            previous = current
            current = next
        }
        // Drop points that barely bend the outline.
        const simple = loop.filter((point, index) => {
            const before = loop[(index + loop.length - 1) % loop.length]
            const after = loop[(index + 1) % loop.length]
            const length = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1
            return Math.abs((after[0] - before[0]) * (point[1] - before[1]) - (after[1] - before[1]) * (point[0] - before[0])) / length > 0.02
        })
        let area = 0
        simple.forEach((point, index) => {
            const next = simple[(index + 1) % simple.length]
            area += point[0] * next[1] - next[0] * point[1]
        })
        if (simple.length >= 3 && Math.abs(area / 2) >= minArea) loops.push(simple)
    }
    return loops.length ? [{ shape: 'polygon', loops, kind }] : []
}

// The plan of `world`: the gallery layout, an album wing or a photo room.
export function museumMapSpace(world) {
    if (!world) return null
    if (isMuseumPhotoRoom(world)) return photoRoomMap(world)
    if (Array.isArray(world.bays)) return wingMap(world)
    if (Array.isArray(world.rooms)) return galleryMap(world)
    return null
}

// Fit the plan into a width × height canvas (CSS pixels). A space too long
// to read at `minScale` (an archive wing, a very long gallery) is shown as a
// window that follows `focus` along the long axis, clamped to the plan.
export function museumMapView(bounds, width, height, focus = null, { padding = 28, minScale = 11, maxScale = 40, turned = false } = {}) {
    if (turned) bounds = { minX: -bounds.maxZ, maxX: -bounds.minZ, minZ: bounds.minX, maxZ: bounds.maxX }
    if (turned && focus) focus = { x: -focus.z, z: focus.x }
    const innerWidth = Math.max(1, width - padding * 2)
    const innerHeight = Math.max(1, height - padding * 2)
    const spanX = Math.max(1, bounds.maxX - bounds.minX)
    const spanZ = Math.max(1, bounds.maxZ - bounds.minZ)
    const fit = Math.min(innerWidth / spanX, innerHeight / spanZ)
    const scale = Math.min(maxScale, Math.max(fit, Math.min(minScale, maxScale)))
    const axis = (min, max, inner, target) => {
        const half = inner / 2 / scale
        if (max - min <= half * 2) return { center: (min + max) / 2, windowed: false }
        const wanted = Number.isFinite(target) ? target : (min + max) / 2
        return { center: Math.min(max - half, Math.max(min + half, wanted)), windowed: true }
    }
    const x = axis(bounds.minX, bounds.maxX, innerWidth, focus?.x)
    const z = axis(bounds.minZ, bounds.maxZ, innerHeight, focus?.z)
    return { width, height, scale, centerX: turned ? z.center : x.center, centerZ: turned ? -x.center : z.center,
        turned, windowedX: x.windowed, windowedZ: z.windowed }
}

// World (x, z) to canvas CSS pixels.
export function museumMapProject(view, x, z) {
    if (view.turned) {
        return {
            x: (view.centerZ - z) * view.scale + view.width / 2,
            y: (x - view.centerX) * view.scale + view.height / 2,
        }
    }
    return {
        x: (x - view.centerX) * view.scale + view.width / 2,
        y: (z - view.centerZ) * view.scale + view.height / 2,
    }
}

// A following window recentres once the player leaves its middle band, so
// the static plan is redrawn in steps rather than every tick.
export function museumMapNeedsRecentre(view, x, z, band = 0.3) {
    if (!view) return true
    const point = museumMapProject(view, x, z)
    return (view.windowedX && Math.abs(point.x - view.width / 2) > view.width * band)
        || (view.windowedZ && Math.abs(point.y - view.height / 2) > view.height * band)
}

// Canvas rotation (radians, clockwise from +x) of a heading. The world's
// forward vector maps straight onto the plan, so this is its angle there.
export function museumMapHeading(forwardX, forwardZ, turned = false) {
    return turned ? Math.atan2(forwardX, -forwardZ) : Math.atan2(forwardZ, forwardX)
}

// The forward vector of a camera yaw (rotation.y, YXZ): yaw 0 looks along -z.
export function museumMapYawForward(yaw) {
    return { x: -Math.sin(yaw), z: -Math.cos(yaw) }
}

// Dot colours for the ten avatars: light, distinct hues that read on the dark
// panel, keyed by avatar so a visitor's dot matches their name everywhere.
const AVATAR_COLORS = {
    aisha: '#ef8a6f', andre: '#7cc6a0', arjun: '#f2cf7a', emma: '#8fb6ec', ethan: '#c39ae6',
    kenji: '#62cfc9', luca: '#f0a55a', mei: '#f08fb7', olivia: '#b9d36a', priya: '#e7a2f0',
}

export function museumMapVisitorStyle(avatarId) {
    const avatar = MUSEUM_AVATARS.find(option => option.id === avatarId)
    return { name: avatar?.name ?? 'Visitor', color: AVATAR_COLORS[avatar?.id] ?? '#e8dcc6' }
}

function overlaps(a, b) {
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

const boxAround = (x, y, width, height) => ({ left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 })
const grown = (box, by) => ({ left: box.left - by, right: box.right + by, top: box.top - by, bottom: box.bottom + by })
const union = (a, b) => ({ left: Math.min(a.left, b.left), right: Math.max(a.right, b.right), top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) })

// The ways a name can be set: on one line, or broken between words into two
// or three lines of the most even length.
export function museumMapNameLines(text) {
    const words = text.split(/\s+/).filter(Boolean)
    const longest = lines => Math.max(...lines.map(line => line.length))
    const ways = [[words.join(' ')]]
    for (let count = 2; count <= Math.min(3, words.length); count += 1) {
        let best = null
        const split = (from, left, lines) => {
            if (left === 1) {
                const all = [...lines, words.slice(from).join(' ')]
                if (!best || longest(all) < longest(best)) best = all
                return
            }
            for (let to = from + 1; to <= words.length - left + 1; to += 1) split(to, left - 1, [...lines, words.slice(from, to).join(' ')])
        }
        split(0, count, [])
        if (longest(best) < longest(ways.at(-1))) ways.push(best)
    }
    return ways
}

// The plan at `scale`, in canvas pixels from the world's origin.
function planBoxes(space, scale, turned, wall) {
    const at = (x, z) => (turned ? { x: -z * scale, y: x * scale } : { x: x * scale, y: z * scale })
    const rooms = space.floors.map((floor) => {
        const a = at(floor.minX, floor.minZ)
        const b = at(floor.maxX, floor.maxZ)
        return { left: Math.min(a.x, b.x) - wall / 2, right: Math.max(a.x, b.x) + wall / 2,
            top: Math.min(a.y, b.y) - wall / 2, bottom: Math.max(a.y, b.y) + wall / 2 }
    })
    return { at, rooms }
}

const namesOf = space => [...space.doors, ...space.labels].filter(item => item.label ?? item.text)
    .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))

const byRoom = item => item.kind === 'room' || item.kind === 'number'

// The floor a name belongs to: a doorway names the room behind it, anything
// else the floor it stands on.
function floorOfName(space, item) {
    const x = item.x + (byRoom(item) ? item.nx : 0)
    return Math.max(0, space.floors.findIndex((floor, index) => (!byRoom(item) || index > 0)
        && x >= floor.minX - 0.01 && x <= floor.maxX + 0.01 && item.z >= floor.minZ - 0.01 && item.z <= floor.maxZ + 0.01))
}

const REACH = [6, 15, 26, 40, 56, 74]
const SLIDE = [0, -0.25, 0.25, -0.5, 0.5]

// Every name stands on the paper outside the building, where no wall, emblem
// or person can be under it: against its own room's wall, or further out with
// a fine line to it. Positions are canvas pixels at `scale` from the world's
// origin. Null when a name finds no place (unless `partial`).
function placeOutside(space, scale, turned, measure, wall, partial) {
    const { at, rooms } = planBoxes(space, scale, turned, wall)
    const small = space.doors.some(door => door.kind === 'number')
    const names = namesOf(space)
    // The best place for one name among the rooms and the `others` placed so
    // far. `settling` ([width, height] of the sheet at most): the scale is
    // decided, and what counts now is that a name can be no other room's.
    const find = (item, others, paper, settling = null) => {
        const taken = [...rooms.map(room => grown(room, small ? 1 : 3)), ...others.flatMap(({ box, line, strip }) => [grown(box, small ? 2 : 5), ...(line ? [strip] : [])])]
        const text = item.label ?? item.text
        const anchor = at(item.x, item.z)
        const inward = at(item.nx ?? 0, item.nz ?? 0)
        const own = floorOfName(space, item)
        const room = rooms[own]
        const strangers = settling ? [...rooms.filter((_, index) => index && index !== own), ...others.map(({ box }) => box)] : []
        const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]].filter(([nx, ny]) => {
            const along = nx * inward.x + ny * inward.y
            // A number stands only at its room's far end, where it can be no other's.
            if (byRoom(item)) return along > (item.kind === 'number' ? 0.01 : -0.01)
            return item.kind === 'area' ? Math.abs(along) < 0.01 : along < -0.01
        })
        let best = null
        for (const lines of museumMapNameLines(text)) {
            const { width, height } = measure(lines, item)
            for (const [nx, ny] of sides) {
                // How far it may slide along the wall: anywhere on a room's, a little from any other thing.
                const across = !byRoom(item) ? 48 : nx ? room.bottom - room.top : room.right - room.left
                for (const distance of REACH) {
                    // People stand about the desk, their dots wider than the wall.
                    if (item.kind === 'area' && distance < 15) continue
                    for (const slide of SLIDE) {
                        const middleX = byRoom(item) ? (room.left + room.right) / 2 : anchor.x
                        const middleY = byRoom(item) ? (room.top + room.bottom) / 2 : anchor.y
                        const x = nx ? (nx < 0 ? room.left : room.right) + nx * (distance + width / 2) : middleX + slide * across
                        const y = ny ? (ny < 0 ? room.top : room.bottom) + ny * (distance + height / 2) : middleY + slide * across
                        const box = boxAround(x, y, width, height)
                        const whole = union(paper, box)
                        if (settling && (whole.right - whole.left > settling[0] || whole.bottom - whole.top > settling[1])) continue
                        const growth = ((whole.right - whole.left - paper.right + paper.left) * 0.8 + (whole.bottom - whole.top - paper.bottom + paper.top) * 1.1) * (settling ? 0.05 : 1)
                        // Near its wall, on few lines, in the middle of it, and not making the sheet any bigger.
                        let cost = distance * (settling ? 2.5 : 1) + (lines.length - 1) * 7 + Math.abs(slide) * 60 + growth
                        if (best && cost >= best.cost) continue
                        if (taken.some(other => overlaps(box, other))) continue
                        // Between two rooms it must plainly belong to its own.
                        const clear = grown(box, Math.min(18, distance * 2))
                        if (byRoom(item) && nx * inward.x + ny * inward.y < 0.01 && rooms.some((other, index) => index && index !== own && overlaps(clear, other))) continue
                        // The line leaves the wall (or the thing itself) square to it.
                        const from = byRoom(item) ? { x: nx ? (nx < 0 ? room.left : room.right) : x, y: ny ? (ny < 0 ? room.top : room.bottom) : y } : anchor
                        const to = { x: nx ? x - nx * (width / 2 + 1) : x, y: ny ? y - ny * (height / 2 + 1) : y }
                        const line = !byRoom(item) || distance > 12 ? [from, to] : null
                        const strip = { left: Math.min(from.x, to.x) - 1, right: Math.max(from.x, to.x) + 1, top: Math.min(from.y, to.y) - 1, bottom: Math.max(from.y, to.y) + 1 }
                        if (line && (others.some(other => overlaps(strip, other.box)) || rooms.some((other, index) => index !== own && overlaps(strip, other)))) continue
                        // The further from any other room and its name, the plainer whose it is.
                        for (const other of strangers) cost += Math.max(0, 44 - gapBetween(box, other)) * 0.3
                        if (best && cost >= best.cost) continue
                        best = { cost, box, lines, x, y, line, strip, kind: item.kind, text }
                    }
                }
            }
        }
        return best
    }
    let paper = rooms.reduce(union)
    const placed = []
    const items = []
    for (const item of names) {
        const best = find(item, placed, paper)
        if (!best) {
            if (!partial) return null
            continue
        }
        placed.push(best)
        items.push(item)
        paper = union(paper, best.box)
    }
    // Once the rest are known, each looks round again for a plainer place on the same sheet.
    const settle = (most) => {
        const settled = [...placed]
        const sheet = except => settled.reduce((all, { box }, index) => (index === except ? all : union(all, box)), rooms.reduce(union))
        for (let round = 0; round < 2; round += 1) items.forEach((item, index) => {
            if (item.kind === 'room') settled[index] = find(item, settled.filter((_, other) => other !== index), sheet(index), most) ?? settled[index]
        })
        return { placed: settled, paper: sheet(-1) }
    }
    return { placed, paper, settle }
}
const gapBetween = (a, b) => Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom))

// The rooms by number, in whichever count of columns takes the least height.
// It never takes more than two fifths of the sheet: a longer one scrolls.
function museumMapKey(rooms, width, height, measure) {
    const item = { kind: 'key' }
    let best = null
    for (let columns = 1; columns <= Math.min(6, rooms.length); columns += 1) {
        const room = width / columns - 34
        const ways = rooms.map(({ label }) => museumMapNameLines(label).find(way => measure(way, item).width <= room))
        if (columns > 1 && ways.includes(undefined)) break
        const heights = ways.map(way => measure(way ?? ['', '', ''], item).height + 3)
        const tall = Math.max(...heights) + heights.reduce((sum, each) => sum + each, 0) / columns
        if (!best || tall < best.height) best = { height: tall, columns }
    }
    return { columns: best.columns, height: Math.min(best.height, height * 0.4), names: rooms.map(room => room.label) }
}

// Many rooms, or long names: a list down either side of a plan that lies
// north up, each name as near its room's own height as its neighbours let it
// be, and an elbowed line between the two. No line can cross a name, a room or
// another line: rooms on one side never share a height, the names keep the
// rooms' order, and all of them stand beyond the farthest room.
function placeColumns(space, scale, measure, wall, mostLines) {
    const { at, rooms } = planBoxes(space, scale, false, wall)
    const lists = { '-1': [], 1: [] }
    for (const item of namesOf(space)) {
        const side = item.kind === 'room' ? item.nx : lists[1].length < lists[-1].length ? 1 : -1
        const room = rooms[floorOfName(space, item)]
        const lines = museumMapNameLines(item.label ?? item.text).filter(way => way.length <= mostLines).at(-1)
        const y = item.kind === 'room' ? (room.top + room.bottom) / 2 : at(item.x, item.z).y
        lists[side].push({ item, lines, wanted: y, edge: side < 0 ? room.left : room.right, ...measure(lines, item) })
    }
    const placed = []
    let paper = rooms.reduce(union)
    for (const side of [-1, 1]) {
        const list = lists[side].sort((a, b) => a.wanted - b.wanted)
        // Names that crowd each other move apart evenly about where they would like to be.
        const groups = []
        for (const entry of list) {
            groups.push({ entries: [entry], size: entry.height + 4, middle: entry.wanted })
            while (groups.length > 1) {
                const [above, below] = groups.slice(-2)
                if (above.middle + above.size / 2 <= below.middle - below.size / 2) break
                const entries = [...above.entries, ...below.entries]
                const size = above.size + below.size
                let offset = -size / 2
                let sum = 0
                for (const each of entries) {
                    sum += each.wanted - (offset + (each.height + 4) / 2)
                    offset += each.height + 4
                }
                groups.splice(-2, 2, { entries, size, middle: sum / entries.length })
            }
        }
        const edge = side < 0 ? Math.min(...rooms.map(room => room.left)) : Math.max(...rooms.map(room => room.right))
        for (const group of groups) {
            let top = group.middle - group.size / 2
            // A group whose names all stand level with their rooms needs no column of its own.
            const near = group.entries.length === 1
            for (const { item, lines, wanted, width, height, edge: own } of group.entries) {
                const y = top + (height + 4) / 2
                top += height + 4
                const beside = near && !rooms.some(room => room.top < y + height / 2 + 3 && room.bottom > y - height / 2 - 3 && (room[side < 0 ? 'left' : 'right'] - own) * side > 0.5)
                const start = beside ? own + side * (item.kind === 'room' ? 6 : 14) : edge + side * 16
                const x = start + side * width / 2
                const box = boxAround(x, y, width, height)
                const from = item.kind === 'room' ? own : at(item.x, item.z).x
                const line = beside && item.kind === 'room' ? null : [{ x: from, y: wanted }, { x: start - side * 11, y: wanted }, { x: start - side * 2, y }]
                placed.push({ box, lines, x, y, line, kind: item.kind, text: item.label ?? item.text })
                paper = union(paper, box)
            }
        }
    }
    const hits = placed.some((name, index) => rooms.some(room => overlaps(room, name.box)) || placed.some((other, at_) => at_ !== index && (overlaps(name.box, other.box)
        || (other.line && overlaps(name.box, { left: Math.min(other.line[0].x, other.line[1].x), right: Math.max(other.line[0].x, other.line[1].x), top: other.line[0].y - 1, bottom: other.line[0].y + 1 })))))
    return hits ? null : { placed, paper }
}

// The whole sheet: which way round the plan lies and how large it can be with
// every name written in full, on a canvas up to width x height. `measure(lines,
// item)` gives a name's size. The compass takes the corner left emptiest.
export function museumMapSheet(space, width, height, measure, focus = null, { padding = 20, maxScale = 40, compass = 56 } = {}) {
    const wallOf = scale => Math.min(7, Math.max(2.5, scale * 0.42))
    const minScale = Math.min(maxScale, space.minScale ?? 11)
    const spanX = space.bounds.maxX - space.bounds.minX
    const spanZ = space.bounds.maxZ - space.bounds.minZ
    const corners = [[1, 0], [0, 0], [1, 1], [0, 1]]
    // The largest scale at which `place` finds every name a place and the compass a corner.
    const lay = (turned, tall, place) => {
        const fit = Math.min(maxScale, (width - padding * 2) / (turned ? spanZ : spanX), (tall - padding * 2) / (turned ? spanX : spanZ))
        for (let scale = fit; scale >= Math.max(minScale, fit * 0.3); scale *= 0.97) {
            const names = place(scale, turned)
            if (!names) continue
            const most = [width - padding * 2, tall - padding * 2]
            if (names.paper.right - names.paper.left > most[0] || names.paper.bottom - names.paper.top > most[1]) continue
            const cornerFor = ({ paper, placed }) => {
                const left = (paper.left + paper.right - width) / 2
                const top = (paper.top + paper.bottom - tall) / 2
                const things = [...planBoxes(space, scale, turned, wallOf(scale)).rooms, ...placed.map(({ box }) => box)]
                return corners.find(([x, y]) => {
                    const box = boxAround(left + (x ? width - 10 - compass / 2 : 10 + compass / 2), top + (y ? tall - 10 - compass / 2 : 10 + compass / 2), compass, compass)
                    return !things.some(thing => overlaps(box, thing))
                })
            }
            const settled = names.settle?.(most)
            const settledCorner = settled && cornerFor(settled)
            if (settledCorner) return { ...settled, scale, turned, corner: settledCorner }
            const corner = cornerFor(names)
            if (corner) return { ...names, scale, turned, corner }
        }
        return null
    }
    const larger = (a, b, by) => (!a || (b && b.scale > a.scale * by) ? b : a)
    const outside = (scale, turned) => placeOutside(space, scale, turned, measure, wallOf(scale), false)
    let sheet = larger(lay(false, height, outside), lay(true, height, outside), 1.08)
    const rooms = space.doors.filter(door => door.kind === 'room')
    let key = null
    if (rooms.length) {
        for (const lines of [1, 2, 3]) sheet = larger(sheet, lay(false, height, scale => placeColumns(space, scale, measure, wallOf(scale), lines)), 1.15)
        // Too many names for so small a sheet: numbers on the plan and the names in a key under it.
        const list = museumMapKey(rooms, width - padding * 2, height, measure)
        const numbered = { ...space, doors: space.doors.map(door => (door.kind === 'room' ? { ...door, kind: 'number', label: String(rooms.indexOf(door) + 1) } : door)) }
        const tall = height - list.height - 14
        const number = (scale, turned) => placeOutside(numbered, scale, turned, measure, wallOf(scale), false)
        const counted = larger(lay(false, tall, number), lay(true, tall, number), 1.08)
        if (!sheet || larger(sheet, counted, 1.7) !== sheet) {
            key = list
            height = tall
            space = numbered
            sheet = counted
        }
    }
    if (!sheet) {
        // Too long to show whole: a window that follows the visitor, along the
        // plan's long side, at the smallest scale that has a place for every name.
        const turned = (spanZ > spanX) === (width > height)
        let scale = rooms.length ? minScale : Math.max(minScale, Math.min(maxScale, minScale * 1.6, (turned ? height : width) * 0.7 / Math.min(spanX, spanZ)))
        let names = placeOutside(space, scale, turned, measure, wallOf(scale), false)
        for (let tries = 1; !names; tries += 1) {
            scale *= 1.06
            names = placeOutside(space, scale, turned, measure, wallOf(scale), tries > 20)
        }
        sheet = { ...names, scale, turned, cut: true }
    }
    const { paper, scale } = sheet
    const bounds = sheet.turned
        ? { minX: paper.top / scale, maxX: paper.bottom / scale, minZ: -paper.right / scale, maxZ: -paper.left / scale }
        : { minX: paper.left / scale, maxX: paper.right / scale, minZ: paper.top / scale, maxZ: paper.bottom / scale }
    // A hair of play so that rounding never cuts a sheet that fits.
    const view = museumMapView(bounds, width, height, focus, { padding: padding - 0.5, minScale: scale, maxScale: scale, turned: sheet.turned })
    if (sheet.cut) {
        // Whichever corner is free where the window now stands; none, and the compass goes without.
        const origin = museumMapProject(view, 0, 0)
        const things = [...planBoxes(space, scale, sheet.turned, wallOf(scale)).rooms, ...sheet.placed.map(({ box }) => box)]
        sheet.corner = corners.find(([x, y]) => {
            const box = boxAround((x ? width - 10 - compass / 2 : 10 + compass / 2) - origin.x, (y ? height - 10 - compass / 2 : 10 + compass / 2) - origin.y, compass, compass)
            return !things.some(thing => overlaps(box, thing))
        }) ?? null
    }
    return { view, bounds, names: sheet.placed, key: key && { ...key, top: height }, corner: sheet.corner, wall: wallOf(scale), size: { width: paper.right - paper.left + padding * 2, height: paper.bottom - paper.top + padding * 2 + (key ? key.height + 14 : 0) } }
}

// Where a room's emblem fits: the spot nearest the middle of its floor that
// is clear of the furniture, as large as the clearance allows.
export function museumMapEmblem(space, floor, scale) {
    const width = floor.maxX - floor.minX
    const depth = floor.maxZ - floor.minZ
    const inside = space.furniture.filter(item => item.shape === 'rect' && item.x > floor.minX && item.x < floor.maxX && item.z > floor.minZ && item.z < floor.maxZ)
        .map(({ x, z, width: w, depth: d, rotation }) => {
            const [c, n] = [Math.abs(Math.cos(rotation)), Math.abs(Math.sin(rotation))]
            return { x, z, halfX: (w * c + d * n) / 2, halfZ: (w * n + d * c) / 2 }
        })
    const centreX = (floor.minX + floor.maxX) / 2
    const centreZ = (floor.minZ + floor.maxZ) / 2
    // Clear of the frames drawn just inside the walls, too.
    const edge = Math.max(0.8, 8 / scale)
    let best = null
    for (let u = -10; u <= 10; u += 1) {
        for (let v = -3; v <= 3; v += 1) {
            const x = centreX + u / 10 * width / 2
            const z = centreZ + v / 5 * depth / 2
            const clear = Math.min(x - floor.minX - edge, floor.maxX - x - edge, z - floor.minZ - edge, floor.maxZ - z - edge,
                ...inside.map(item => Math.max(Math.abs(x - item.x) - item.halfX, Math.abs(z - item.z) - item.halfZ) - Math.max(0.4, 2 / scale)))
            const radius = Math.min(18, clear * scale)
            const worth = radius - Math.hypot(x - centreX, z - centreZ) / width * 4
            if (radius >= 4.5 && (!best || worth > best.worth)) best = { x, z, radius, worth }
        }
    }
    return best
}

const AROUND = [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]]

// People's names beside their dots, clear of walls, other names, emblems and
// each other; `taken` is all of those. Whoever has no room for a name is
// still told by colour under the plan. `sides` remembers where each name
// stood, so that it does not hop about as its owner walks.
export function placeMuseumVisitorNames(dots, measure, { width, height, radius = 8, taken = [], sides = null } = {}) {
    const boxes = [...taken, ...dots.map(dot => boxAround(dot.x, dot.y, radius * 2, radius * 2))]
    const placed = []
    for (const dot of dots) {
        const size = measure(dot.name)
        const last = sides?.get(dot.id)
        for (let index = last === undefined ? 0 : -1; index < AROUND.length; index += 1) {
            const side = index < 0 ? last : index
            const [nx, ny] = AROUND[side]
            const box = boxAround(dot.x + nx * (radius + 1 + size.width / 2), dot.y + ny * (radius + 1 + size.height / 2), size.width, size.height)
            if (box.left < 2 || box.top < 2 || box.right > width - 2 || box.bottom > height - 2 || boxes.some(other => overlaps(box, other))) continue
            boxes.push(box)
            sides?.set(dot.id, side)
            placed.push({ ...dot, box, x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 })
            break
        }
    }
    return placed
}
