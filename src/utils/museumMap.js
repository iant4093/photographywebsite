import { ALBUM_DOOR_HALF_WIDTH } from './museumAlbumWing'
import { MUSEUM_DIMENSIONS, MUSEUM_FRAME_SIZE } from './museumLayout'
import { isMuseumPhotoRoom, museumPhotoTheme } from './museumPhotoRooms'
import { MUSEUM_AVATARS } from './museumAvatars'

// The M map: a floor plan of the space the visitor is standing in, generated
// from the same layout data that builds and collides the 3D world.
//
// Orientation is fixed, north up: the map's x is world x and its "down" is
// world +z. Every space is built with its entrance at +z and walks toward -z
// (the gallery from the lobby down the hall, an album wing and a photo room
// from their entrance portal), so "up" is always "further in", labels stay
// upright, and a visitor who memorises a room keeps that picture between
// visits. The player's arrow turns instead of the plan.

// Obstacles that are architecture (drawn as walls and doorways), not furniture.
const STRUCTURAL = new Set(['hall-door-wall-panel', 'hall-door-pier', 'hall-far-wall-panel', 'portal-curtain', 'room-wall-presentation'])

const rect = (minX, maxX, minZ, maxZ, tone) => ({ minX, maxX, minZ, maxZ, tone })

function furnitureOf(obstacle, kind) {
    const [x, , z] = obstacle.position
    const [width, , depth] = obstacle.size
    // Plants and other round props carry a foliage/body radius in their size.
    if (obstacle.renderScale != null) return { shape: 'circle', x, z, radius: Math.max(width, depth) / 2, kind: 'plant' }
    return { shape: 'rect', x, z, width, depth, rotation: Number(obstacle.rotationY) || 0, kind: kind ?? obstacle.kind ?? 'furniture' }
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
    const labels = [
        { x: 0, z: (layout.hallBackZ + 4) / 2, text: 'Main hall', kind: 'area', priority: 1 },
        { x: 0, z: layout.desk.position[2] + 2.2, text: 'Reception', kind: 'area', priority: 2 },
    ]
    for (const side of [-1, 1]) {
        const gaps = layout.rooms.filter(room => room.side === side).map(room => [room.centerZ - half, room.centerZ + half])
        walls.push(...wallWithGaps(side * hallHalfWidth, layout.hallBackZ, side * hallHalfWidth, lobbyFrontZ, gaps))
    }
    for (const room of layout.rooms) {
        const { minX, maxX, minZ, maxZ } = room.bounds
        floors.push(rect(minX, maxX, minZ, maxZ, 'room'))
        walls.push([minX, minZ, maxX, minZ], [minX, maxZ, maxX, maxZ], [room.outerX, minZ, room.outerX, maxZ])
        // The doorway from the hall, named after the room it opens onto.
        doors.push({ kind: 'room', x: room.innerX, z: room.centerZ, along: 'z', width: doorwayWidth, nx: room.side, nz: 0,
            label: room.name, priority: 0 })
        // Every framed album is a door into its own wing.
        for (const painting of room.paintings) {
            const [x, , z] = painting.position
            doors.push({ kind: 'album', x, z, along: 'x', width: MUSEUM_FRAME_SIZE[0], nx: painting.normal[0], nz: painting.normal[2],
                label: painting.album?.title || 'Album', priority: 3 })
        }
    }
    const furniture = (layout.obstacles ?? [])
        .filter(obstacle => !STRUCTURAL.has(obstacle.kind) && obstacle.id !== 'reception-countertop')
        .map(obstacle => furnitureOf(obstacle, obstacle.id === 'reception-desk' ? 'desk' : undefined))
    return {
        kind: 'gallery',
        title: 'Main gallery',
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
        floors.push(rect(-half, half, bay.back, bay.front, index === 0 || index === last ? 'hall' : 'room'))
        walls.push([-half, bay.back, -half, bay.front], [half, bay.back, half, bay.front])
        const arch = [[-ALBUM_DOOR_HALF_WIDTH, ALBUM_DOOR_HALF_WIDTH]]
        walls.push(...wallWithGaps(-half, bay.front, half, bay.front, index > 0 ? arch : []))
        walls.push(...wallWithGaps(-half, bay.back, half, bay.back, index < last ? arch : []))
        for (const print of bay.prints) {
            const [x, , z] = print.position
            doors.push({ kind: 'print', x, z, along: 'z', width: print.frameWidth, nx: print.normal[0], nz: print.normal[2],
                label: String(print.index + 1), priority: 3 })
        }
        for (const bench of bay.benches) furniture.push(furnitureOf(bench, 'bench'))
        for (const plant of bay.plants) furniture.push(furnitureOf(plant))
        for (const display of bay.displays ?? []) furniture.push(furnitureOf(display))
    })
    for (const portal of wing.portals ?? []) {
        doors.push({ kind: 'exit', x: portal.position[0], z: portal.position[2], along: 'x', width: 2.4,
            nx: portal.normal[0], nz: portal.normal[2], label: 'Return to gallery', priority: 0 })
    }
    return {
        kind: 'wing',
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
    // Ground the body keeps out of without anything standing on it (lava,
    // water, the glass's curve) reads as part of the outline, not furniture.
    const voids = []
    const furniture = []
    for (const obstacle of room.obstacles ?? []) {
        if (obstacle.shade === false) voids.push(furnitureOf(obstacle, 'void'))
        else furniture.push(furnitureOf(obstacle))
    }
    const doors = (room.portals ?? []).map(portal => ({ kind: 'exit', x: portal.position[0], z: portal.position[2], along: 'x',
        width: 2.3, nx: portal.normal[0], nz: portal.normal[2], label: `Back to ${room.album?.title || 'the album'}`, priority: 0 }))
    if (room.screen) {
        doors.push({ kind: 'screen', x: room.screen.position[0], z: room.screen.position[2], along: 'x', width: room.screen.width,
            nx: 0, nz: 1, label: 'The photograph', priority: 1 })
    }
    return {
        kind: 'photo',
        title: museumPhotoTheme(room.theme)?.name || 'Photo room',
        subtitle: `${room.album?.title || 'Album'} · photo ${(room.print?.index ?? 0) + 1}`,
        bounds: boundsOf(floors),
        floors, walls, doors, furniture, labels: [], voids,
    }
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
export function museumMapView(bounds, width, height, focus = null, { padding = 28, minScale = 11, maxScale = 40 } = {}) {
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
    return { width, height, scale, centerX: x.center, centerZ: z.center, windowedX: x.windowed, windowedZ: z.windowed }
}

// World (x, z) to canvas CSS pixels.
export function museumMapProject(view, x, z) {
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
export function museumMapHeading(forwardX, forwardZ) {
    return Math.atan2(forwardZ, forwardX)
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

function shorten(text, characters) {
    return text.length > characters ? `${text.slice(0, Math.max(1, characters - 1)).trimEnd()}…` : null
}

// Greedy label placement: highest priority (lowest number) first, each label
// beside its anchor on the side its normal points to. A label that would
// overlap one already placed is tried shortened, then dropped. `taken` boxes
// (the player, the compass) are kept clear too.
export function placeMuseumMapLabels(candidates, measure, { width, height, gap = 5, shortLength = 12, taken = [] } = {}) {
    const placed = []
    const boxes = [...taken]
    const ordered = candidates.map((candidate, order) => ({ ...candidate, order }))
        .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0) || a.order - b.order)
    for (const candidate of ordered) {
        const texts = [candidate.text, shorten(candidate.text, shortLength)].filter(Boolean)
        for (const text of texts) {
            const { width: textWidth, height: textHeight } = measure(text, candidate)
            const nx = candidate.nx ?? 0
            const ny = candidate.ny ?? 0
            const centerX = candidate.x + nx * (gap + textWidth / 2)
            const centerY = candidate.y + ny * (gap + textHeight / 2)
            const box = { left: centerX - textWidth / 2, right: centerX + textWidth / 2,
                top: centerY - textHeight / 2, bottom: centerY + textHeight / 2 }
            if (box.left < 2 || box.top < 2 || box.right > width - 2 || box.bottom > height - 2) continue
            if (boxes.some(other => overlaps(box, other))) continue
            boxes.push(box)
            placed.push({ ...candidate, text, x: centerX, y: centerY, box })
            break
        }
    }
    return placed
}
