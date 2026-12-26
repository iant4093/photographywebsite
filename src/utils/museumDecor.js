import { museumSeason } from './museumDaylight'
import { museumRoomCharacter } from './museumRoomCharacter'
import { MUSEUM_FIGURES } from './museumSculptures'
import { MUSEUM_EXHIBIT_SIZES, museumExhibitParts, museumRoomExhibits } from './museumExhibits'
import { createMuseumReceptionDesk } from './museumReceptionDesk'

// The receptionist's swivel chair, pushed in behind the desk at a slight angle.
// The footprint stays square to the hall (yaw 0) and the chair swivels within
// it, so its collider never depends on the sense of a rotated obstacle.
export const MUSEUM_RECEPTION_CHAIR = Object.freeze({ offset: [0.62, -1.11], swivel: 0.25, size: [0.76, 1.0, 0.76] })

// Reading accessories remain on existing supports. Floor-standing display
// furniture below exposes the same complete bounds to rendering and collision.
export function museumGalleryDisplays(layout) {
    const displays = []
    const add = (id, kind, position, rotationY, size, roomId = null, variant = 0, extra = null) => {
        displays.push({ id, kind, position, rotationY, size, roomId, variant, ...extra })
    }
    for (const [index, plant] of (layout.dressing?.hallPlants || []).entries()) {
        const side = Math.sign(plant.position[0]) || -1
        add(`hall-console-${index}`, 'console', [-side * 4.08, 0, plant.position[2]], side * Math.PI / 2, [1.88, 1.87, 0.64], null, index)
        // Existing plants sit 5.3m before their doorway. This plinth occupies
        // the solid panel 5.2m after it, with the full arch and aisle untouched.
        add(`hall-sculpture-${index}`, 'sculpture', [side * 4.08, 0, plant.position[2] - 10.5], -side * Math.PI / 2, [0.82, 2.23, 0.70], null, index)
    }
    // A pair of camera vitrines on the lobby's side walls, between the
    // reception desk (z 5.69-7.11) and the lobby plants, facing the aisle.
    for (const [index, plant] of (layout.dressing?.lobbyPlants || []).entries()) {
        const side = Math.sign(plant.position[0]) || -1
        add(`lobby-camera-case-${index}`, 'camera-case', [side * 4.07, 0, plant.position[2] - 2.25], -side * Math.PI / 2, [...MUSEUM_EXHIBIT_SIZES['camera-case']], null, 5 + index * 2)
    }
    if (layout.dressing?.lobbyPlants?.length) {
        const desk = createMuseumReceptionDesk()
        const { offset, size } = MUSEUM_RECEPTION_CHAIR
        add('reception-chair', 'desk-chair', [desk.position[0] + offset[0], 0, desk.position[2] + offset[1]], 0, [...size])
    }
    for (const [roomIndex, room] of layout.rooms.entries()) {
        add(`${room.id}-console`, 'console', [room.outerX - room.side * 0.72, 0, room.centerZ], -room.side * Math.PI / 2, [1.88, 1.87, 0.64], room.id, roomIndex, { keepsake: museumRoomCharacter(room).keepsake })
        const rowXs = [...new Set(room.paintings.map(painting => painting.position[0]))]
        const gaps = rowXs.slice(0, -1).map((x, index) => (x + rowXs[index + 1]) / 2)
        const standCount = Math.min(4, Math.floor(gaps.length / 3))
        for (let index = 0; index < standCount; index += 1) {
            const gapIndex = Math.min(gaps.length - 1, Math.floor((index + 0.5) * gaps.length / standCount))
            const direction = (roomIndex + index) % 2 === 0 ? -1 : 1
            add(`${room.id}-reading-stand-${index}`, 'reading-stand', [gaps[gapIndex], 0, room.centerZ + direction * (room.width / 2 - 0.82)], direction < 0 ? 0 : Math.PI, [0.84, 1.43, 0.66], room.id, roomIndex + index)
        }
        displays.push(...museumRoomExhibits(room))
    }
    return displays
}

// Half-leather bindings: calf, morocco, forest and black.
const BOOK_HIDES = ['#6b4129', '#5d2524', '#2e4636', '#2f2724']

// Flowers cut for the season ([main, second, leaves]): tulip colours, dahlias,
// red winter roses in dark leaves, and the summer garden's blush and butter.
const BOUQUETS = {
    spring: [['#f4a8bc', '#fff0b8', '#7fae6a'], ['#f7d24a', '#f6ecd8', '#6f9f58'], ['#d8a0dc', '#f7e2ee', '#82ad74']],
    autumn: [['#e2702c', '#f0b040', '#8a7a3c'], ['#b83a24', '#ee9a34', '#8f6a34'], ['#f2c04a', '#c8502a', '#7f7a40']],
    winter: [['#d41f2a', '#f6efe2', '#2f5a3c'], ['#f4efe6', '#d8242e', '#35624a'], ['#b8141f', '#e8b848', '#2c5438']],
    summer: [['#f0b3ac', '#f7e6d0', '#7f9c80'], ['#f6ecd8', '#f0d089', '#6f9168'], ['#ef8d6b', '#f6cf9a', '#86a07c']],
}

const YARD = { turn: 0.95, cos: Math.cos(0.95), sin: Math.sin(0.95) }
// Something on a room's console that belongs with its pictures.
function keepsake(put, kind) {
    const [x0, y0, z0] = [-0.45, 1.115, 0]
    const place = (at, size, color, surface, shape, rotation = [0, 0, 0], properties = {}) => put([x0 + at[0], y0 + at[1], z0 + at[2]], size, color, surface, shape, rotation, properties)
    const gilt = ['#c79a4c', 'brass']
    const ivory = { roughness: 0.8, metalness: 0, finish: 'paper' }
    if (kind === 'globe') {
        place([0, 0.02, 0], [0.13, 0.04, 0.13], '#6b4129', 'wood', 'chamfer')
        place([0, 0.012, 0], [0.12, 0.024, 0.12], '#8a5a34', 'brass', 'cylinder')
        place([0, 0.075, 0], [0.05, 0.1, 0.05], ...gilt, 'turned-leg')
        place([0, 0.3, 0], [0.19, 0.19, 0.19], ...gilt, 'lens-ring', [0, 0.5, 0.4])
        place([0, 0.3, 0], [0.205, 0.205, 0.12], ...gilt, 'lens-ring', [Math.PI / 2, 0, 0])
        place([0, 0.3, 0], [0.34, 0.34, 0.34], '#3f7286', 'ceramic', 'pebble', [0, 0, 0.4], { roughness: 0.32, metalness: 0, finish: 'none' })
        // Continents, laid a millimetre proud.
        for (const [turn, up, w, h, tone] of [[0.3, 0.35, 0.15, 0.13, '#b89a58'], [0.75, -0.25, 0.09, 0.15, '#9aa05a'], [-0.7, 0.2, 0.12, 0.17, '#c4a566'], [-1.35, 0.5, 0.16, 0.09, '#a88a50'], [2.4, 0.1, 0.17, 0.14, '#9aa05a'], [1.7, 0.45, 0.13, 0.1, '#c4a566']]) {
            place([Math.sin(turn) * Math.cos(up) * 0.148, 0.3 + Math.sin(up) * 0.148, Math.cos(turn) * Math.cos(up) * 0.148], [w, h, 0.05], tone, 'ceramic', 'pebble', [-up, turn, 0], { roughness: 0.45, metalness: 0, finish: 'none' })
        }
    } else if (kind === 'tower') {
        // A skyline in bronze, its windows lit.
        place([0, 0.015, 0], [0.62, 0.03, 0.26], '#2b211b', 'wood', 'chamfer')
        const tower = (x, z, wide, tall, tone) => {
            for (const [tier, share] of [[0, 0.52], [1, 0.28], [2, 0.14]]) {
                const [low, w] = [tier === 0 ? 0 : tier === 1 ? 0.52 : 0.8, wide * (1 - tier * 0.27)]
                place([x, 0.03 + (low + share / 2) * tall, z], [w, share * tall, w * 0.86], tone, 'brass', 'chamfer')
                for (let line = 0; line < 3 - tier; line += 1) place([x + (line - (2 - tier) / 2) * w * 0.3, 0.03 + (low + share / 2) * tall, z + w * 0.432], [w * 0.09, share * tall * 0.78, 0.003], '#ffd488', 'ceramic', 'box', [0, 0, 0], { roughness: 0.6, metalness: 0, finish: 'none', lit: 2.6 })
            }
            place([x, 0.03 + tall * 1.02, z], [0.006, tall * 0.24, 0.006], ...gilt, 'cylinder')
        }
        tower(0.0, -0.01, 0.15, 0.5, '#a67f45'); tower(-0.17, 0.02, 0.12, 0.31, '#7c6248'); tower(0.17, 0.01, 0.13, 0.38, '#8d6a38'); tower(-0.27, -0.04, 0.08, 0.2, '#a67f45'); tower(0.27, 0.05, 0.08, 0.17, '#7c6248')
    } else if (kind === 'frames') {
        // Photographs of somebody's family, in standing frames.
        for (const [x, z, turn, w, h, tone] of [[-0.16, -0.03, 0.32, 0.25, 0.33, '#c79a4c'], [0.13, 0.04, -0.22, 0.2, 0.26, '#cfc6b4']]) {
            const at = (u, v, out) => [x + u * Math.cos(turn) + out * Math.sin(turn), v + 0.004, z - u * Math.sin(turn) + out * Math.cos(turn) - v * 0.16]
            const piece = (u, v, out, size, color, surface = 'ceramic', shape = 'box', properties = ivory) => place(at(u, v, out), size, color, surface, shape, [-0.16, turn, 0], properties)
            piece(0, h / 2, 0, [w, h, 0.018], tone, 'brass', 'chamfer', {})
            piece(0, h / 2, 0.0098, [w * 0.84, h * 0.88, 0.003], '#efe6d2')
            piece(0, h / 2, 0.0115, [w * 0.62, h * 0.68, 0.003], '#6f6a62')
            for (const [u, tall] of w > 0.22 ? [[-0.032, 0.6], [0.03, 0.54], [0.0, 0.4]] : [[0, 0.56]]) {
                piece(u, h * tall, 0.0135, [0.03, 0.036, 0.004], '#ddd2c0', 'ceramic', 'pebble')
                piece(u, h * tall - 0.052, 0.0135, [0.056, 0.075, 0.004], u ? '#2c2a2a' : '#c9bfae', 'ceramic', 'pebble')
            }
        }
        place([0.3, 0.05, 0.02], [0.045, 0.1, 0.045], '#efe6d2', 'ceramic', 'cylinder', [0, 0, 0], ivory)
        place([0.3, 0.112, 0.02], [0.014, 0.034, 0.014], '#ffd488', 'ceramic', 'pebble', [0, 0, 0], { roughness: 0.6, metalness: 0, finish: 'none', lit: 5 })
    } else if (kind === 'ship') {
        // A three-master on its cradle.
        place([0, 0.015, 0], [0.62, 0.03, 0.17], '#5c3a24', 'wood', 'chamfer')
        for (const x of [-0.13, 0.13]) place([x, 0.055, 0], [0.02, 0.07, 0.1], ...gilt, 'chamfer')
        place([0, 0.115, 0], [0.11, 0.09, 0.44], '#7a4a2c', 'ceramic', 'half-round', [Math.PI, Math.PI / 2, 0], { roughness: 0.4, metalness: 0, finish: 'none' })
        place([0, 0.158, 0], [0.5, 0.014, 0.115], '#d8b46a', 'brass', 'chamfer')
        place([-0.2, 0.185, 0], [0.1, 0.045, 0.1], '#7a4a2c', 'ceramic', 'chamfer', [0, 0, 0], { roughness: 0.4, metalness: 0, finish: 'none' })
        place([0.3, 0.2, 0], [0.006, 0.17, 0.006], '#5c3a24', 'ceramic', 'cylinder', [0, 0, -1.2], ivory)
        for (const [x, tall] of [[-0.15, 0.3], [0.01, 0.39], [0.16, 0.32]]) {
            place([x, 0.16 + tall / 2, 0], [0.006, tall, 0.006], '#5c3a24', 'ceramic', 'cylinder', [0, 0, 0], ivory)
            // The yards braced round, and each sail bellied by the wind: its middle panel stands forward of its edges.
            for (const [low, high, wide] of [[0.08, 0.44, 0.2], [0.5, 0.78, 0.155], [0.82, 0.98, 0.1]]) for (const [side, out, share] of [[-1, 0.012, 0.3], [0, 0.026, 0.42], [1, 0.012, 0.3]]) {
                place([x + out * YARD.cos + side * wide * 0.35 * YARD.sin, 0.16 + tall * (low + high) / 2, side * wide * 0.35 * YARD.cos - out * YARD.sin], [0.005, tall * (high - low), wide * share], '#f0e6d0', 'ceramic', 'box', [0, YARD.turn + side * -0.42, 0], ivory)
            }
            place([x + 0.02, 0.165 + tall, 0], [0.045, 0.014, 0.002], '#a3242a', 'ceramic', 'box', [0, 0, 0], ivory)
        }
    } else if (kind === 'telescope') {
        // A brass refractor on its tripod, pointed up out of the room, and a little ringed planet.
        const lean = 0.88
        const up = [Math.sin(lean), Math.cos(lean)]
        const along = (s, off = 0) => [0.04 + up[0] * s - up[1] * off, 0.31 + up[1] * s + up[0] * off, 0]
        const tube = (s, off, radius, long, tone, surface = 'brass', properties = {}) => place(along(s, off), [radius, long, radius], tone, surface, 'cylinder', [0, 0, -lean], properties)
        for (const angle of [0.5, 2.6, 4.7]) {
            const [splay, long] = [0.5, 0.32]
            place([0.04 + Math.sin(splay) * Math.cos(angle) * long / 2, 0.145, Math.sin(splay) * Math.sin(angle) * long / 2], [0.009, long, 0.009], '#8a5a34', 'wood', 'cylinder', [0, -angle, -splay])
        }
        place([0.04, 0.285, 0], [0.026, 0.05, 0.026], ...gilt, 'cylinder')
        tube(0.02, 0, 0.036, 0.4, '#22305e', 'ceramic', { roughness: 0.35, metalness: 0, finish: 'none' })
        tube(0.235, 0, 0.045, 0.09, ...gilt)
        tube(0.282, 0, 0.037, 0.004, '#a9c4e6', 'ceramic', { roughness: 0.12, metalness: 0, finish: 'none' })
        for (const s of [-0.16, 0.04]) tube(s, 0, 0.0395, 0.018, ...gilt)
        tube(-0.22, 0, 0.022, 0.09, ...gilt)
        tube(-0.275, 0, 0.015, 0.05, '#1a1513', 'ceramic', { roughness: 0.4, metalness: 0, finish: 'none' })
        tube(-0.06, 0.056, 0.012, 0.17, ...gilt)
        place([-0.25, 0.012, 0.03], [0.05, 0.024, 0.05], '#5c3a24', 'wood', 'cylinder')
        place([-0.25, 0.07, 0.03], [0.005, 0.1, 0.005], ...gilt, 'cylinder')
        place([-0.25, 0.165, 0.03], [0.13, 0.13, 0.13], '#d8b98a', 'ceramic', 'pebble', [0, 0, 0.4], { roughness: 0.4, metalness: 0, finish: 'none' })
        place([-0.25, 0.165, 0.03], [0.108, 0.108, 0.05], ...gilt, 'lens-ring', [1.25, 0.35, 0])
        place([-0.25, 0.165, 0.03], [0.09, 0.09, 0.04], '#e6d3ab', 'brass', 'lens-ring', [1.25, 0.35, 0])
    } else if (kind === 'axe') {
        // A coil of rope, and an ice axe leant across a stone from the top.
        place([-0.1, 0.035, 0.0], [0.13, 0.13, 0.17], '#d8542c', 'ceramic', 'ring', [Math.PI / 2, 0, 0], { roughness: 0.85, metalness: 0, finish: 'cloth' })
        for (const [up, x, z, tone] of [[0.075, 0.006, -0.004, '#e0632f'], [0.113, -0.006, 0.006, '#c94a26']]) place([-0.1 + x, up, z], [0.126, 0.126, 0.16], tone, 'ceramic', 'ring', [Math.PI / 2, up * 9, 0], { roughness: 0.85, metalness: 0, finish: 'cloth' })
        place([-0.1, 0.075, 0.155], [0.05, 0.12, 0.05], '#f0d8b0', 'ceramic', 'box', [0.12, 0, 0], { roughness: 0.85, metalness: 0, finish: 'cloth' })
        place([0.2, 0.055, -0.02], [0.24, 0.15, 0.2], '#6f7a84', 'ceramic', 'pebble', [0, 0.5, 0.08], { roughness: 0.7, metalness: 0, finish: 'stone' })
        place([0.21, 0.1, -0.02], [0.15, 0.07, 0.13], '#eef2f4', 'ceramic', 'pebble', [0, 0.5, 0.08], { roughness: 0.6, metalness: 0, finish: 'none' })
        // The axe: ash shaft, steel spike, and a head with its pick and its adze.
        const [turn, lean] = [0.12, 0.62]
        const along = (s, u = 0, w = 0) => [-0.2 + (s * Math.cos(lean) - u * Math.sin(lean)) * Math.cos(turn) + w * Math.sin(turn), 0.09 + s * Math.sin(lean) + u * Math.cos(lean), 0.1 - (s * Math.cos(lean) - u * Math.sin(lean)) * Math.sin(turn) + w * Math.cos(turn)]
        const steel = { roughness: 0.42, metalness: 0.45, finish: 'nickel' }
        place(along(0.27), [0.5, 0.026, 0.017], '#c8955a', 'ceramic', 'chamfer', [0, turn, lean], { roughness: 0.5, metalness: 0, finish: 'none' })
        place(along(-0.02), [0.09, 0.016, 0.014], '#e2e7ea', 'brass', 'chamfer', [0, turn, lean], steel)
        place(along(0.53), [0.05, 0.05, 0.024], '#e2e7ea', 'brass', 'chamfer', [0, turn, lean], steel)
        place(along(0.525, 0.075), [0.026, 0.12, 0.011], '#f2f5f7', 'brass', 'box', [0, turn, lean + 0.1], steel)
        place(along(0.505, 0.155), [0.018, 0.08, 0.009], '#f2f5f7', 'brass', 'box', [0, turn, lean + 0.34], steel)
        place(along(0.53, -0.055), [0.018, 0.075, 0.055], '#f2f5f7', 'brass', 'chamfer', [0, turn, lean - 0.12], steel)
        place([0.06, 0.012, 0.16], [0.034, 0.05, 0.05], '#f2f5f7', 'brass', 'lens-ring', [Math.PI / 2, 0, 0.7], steel)
    } else if (kind === 'cup') {
        // First prize.
        place([0, 0.04, 0], [0.19, 0.08, 0.19], '#1a1513', 'ceramic', 'chamfer', [0, 0, 0], { roughness: 0.2, metalness: 0, finish: 'none' })
        place([0, 0.042, 0.0965], [0.11, 0.04, 0.002], ...gilt, 'box')
        place([0, 0.25, 0], [0.24, 0.34, 0.24], '#e0b45c', 'brass', 'urn', [0, 0, 0], { roughness: 0.24, metalness: 0.88 })
        for (const side of [-1, 1]) place([side * 0.115, 0.3, 0], [0.055, 0.08, 0.09], '#e0b45c', 'brass', 'lens-ring', [0, 0, side * -0.2], { roughness: 0.24, metalness: 0.88 })
        for (const side of [-1, 1]) for (let leaf = 0; leaf < 7; leaf += 1) {
            const turn = side * (0.35 + leaf * 0.36)
            place([Math.sin(turn) * 0.25, 0.012, 0.09 + Math.cos(turn) * 0.13], [0.035, 0.014, 0.085], leaf % 2 ? '#c79a4c' : '#a8803f', 'brass', 'pebble', [0.2, turn + side * 1.2, 0])
        }
    }
}

export function museumGalleryDisplayParts(display) {
    const parts = []
    const yaw = display.rotationY || 0
    const place = (position, size, color, surface = 'wood', shape = 'box', rotation = [0, 0, 0], properties = {}) => {
        const [x, y, z] = position
        parts.push({
            position: [display.position[0] + x * Math.cos(yaw) + z * Math.sin(yaw), display.position[1] + y, display.position[2] - x * Math.sin(yaw) + z * Math.cos(yaw)],
            size, color, surface, shape,
            rotation: [rotation[0], yaw + rotation[1], rotation[2], 'YXZ'],
            displayId: display.id,
            ...properties,
        })
    }
    const paper = { roughness: 0.9, metalness: 0, finish: 'paper' }
    const cloth = { roughness: 0.86, metalness: 0, finish: 'cloth' }
    const stone = { finish: 'stone' }
    let bookIndex = 0
    const book = (x, y, z, color, width = 0.52, height = 0.09, depth = 0.40, angle = 0) => {
        const objectId = `${display.id}-book-${bookIndex++}`
        const part = (dx, dy, dz, size, tone, properties = cloth, surface = 'ceramic') => {
            place([x + dx * Math.cos(angle) + dz * Math.sin(angle), y + dy, z - dx * Math.sin(angle) + dz * Math.cos(angle)], size, tone, surface, 'box', [0, angle, properties.roll ?? 0], { objectId, ...properties })
        }
        part(0, 0.009, 0, [width, 0.018, depth], color, { ...cloth, detail: 'book-cover', fineShade: 'underface' })
        part(0, height / 2, 0, [width - 0.036, height - 0.036, depth - 0.026], '#d8cab3', { ...paper, detail: 'book-paper', shape: 'page-block', fineShade: 'paper-edge' })
        part(0, height - 0.009, 0, [width, 0.018, depth], color, { ...cloth, detail: 'book-cover', fineShade: 'underface' })
        // A rounded leather spine, turned over the boards, and leather corners.
        const calf = { ...cloth, finish: 'leather' }
        const hide = BOOK_HIDES[(bookIndex + display.variant) % BOOK_HIDES.length]
        part(-width / 2 + 0.009, height / 2, 0, [height - 0.002, 0.018, depth], hide, { ...calf, shape: 'half-round', roll: Math.PI / 2 })
        part(-width / 2 + width * 0.09, height + 0.0002, 0, [width * 0.15, 0.0012, depth], hide, calf)
        for (const side of [-1, 1]) part(width / 2 - 0.0225, height + 0.0002, side * (depth / 2 - 0.0225), [0.045, 0.0012, 0.045], hide, calf)
        // Thin page signatures and spine bands break up the solid blocks. They
        // stay below the upper cover, so the next book rests on a flat surface.
        for (const fraction of [0.38, 0.64]) {
            part(0.012, height * fraction, depth / 2 - 0.0128, [width - 0.066, 0.0015, 0.001], '#b5a990', paper)
        }
        for (const direction of [-1, 1]) {
            part(-width / 2 - 0.0005, height / 2, direction * depth * 0.32, [0.0015, height - 0.036, 0.009], '#b49b69', cloth)
        }
        part(0, height + 0.001, -depth * 0.15, [width * 0.47, 0.002, 0.012], '#b99960', cloth)
        part(0, height + 0.001, depth * 0.23, [width * 0.22, 0.002, 0.008], '#b99960', cloth)
        // A blind-tooled rule frames the title on each cover.
        for (const side of [-1, 1]) {
            part(0.01, height + 0.0004, side * depth * 0.42, [width * 0.86, 0.0008, 0.005], '#a5864f', cloth)
            part(0.01 + side * width * 0.43, height + 0.0004, 0, [0.005, 0.0008, depth * 0.84], '#a5864f', cloth)
        }
    }

    // Garden roses and eucalyptus loosely arranged in a vase whose lip is at
    // (x, y, z): blooms domed over the lip, sprays leaning out between them.
    const petal = { roughness: 0.78, metalness: 0, finish: 'none' }
    const bouquet = (x, y, z, variant) => {
        const [main, second, leaf] = BOUQUETS[museumSeason().season][variant % 3]
        for (let index = 0; index < 6; index += 1) {
            const angle = index * 2.399 + variant
            const lean = 0.45 + (index % 3) * 0.22
            place([x + Math.sin(angle) * 0.04, y, z + Math.cos(angle) * 0.03], [0.3, 0.32 - (index % 3) * 0.02, 0.3], leaf, 'ceramic', 'sprig', [lean, angle, 0], { ...petal, finish: 'leaf', detail: 'flowers' })
        }
        for (const [index, [out, up, size]] of [[0, 0.17, 0.22], [0.1, 0.12, 0.2], [0.11, 0.105, 0.21], [0.105, 0.125, 0.19], [0.145, 0.035, 0.2], [0.145, 0.03, 0.19]].entries()) {
            const angle = index * 2.2 + variant * 0.7
            place([x + Math.sin(angle) * out, y + up, z + Math.cos(angle) * out], [size, size, size], index % 3 === 2 ? second : main, 'ceramic', 'bloom', [out * 6.5, angle, 0], { ...petal, detail: 'flowers' })
        }
    }

    if (display.kind === 'console') {
        const supportShadow = (position, size, color, angle = 0, round = false) => {
            place(position, [size[0], 1, size[1]], color, 'wood', round ? 'contact-circle' : 'contact-rectangle', [0, angle, 0], {
                detail: 'display-contact', uvFrame: { origin: display.position, yaw },
            })
        }
        // Slim, chamfered walnut casework and a low shelf form a repeatable
        // gallery console without a cabinet-sized obstacle in the room.
        place([0, 1.065, 0], [1.82, 0.10, 0.60], '#a18a72', 'wood', 'chamfer', [0, 0, 0], { fineShade: 'underface' })
        place([0, 0.265, 0], [1.58, 0.06, 0.47], '#b4967b', 'wood', 'chamfer', [0, 0, 0], { fineShade: 'underface' })
        for (const x of [-0.76, 0.76]) {
            for (const z of [-0.20, 0.20]) {
                // Square blocks where the apron and shelf are jointed in,
                // turned columns between them, on brass cup castors.
                place([x, 0.9075, z], [0.075, 0.215, 0.075], '#b4967b', 'wood', 'chamfer', [0, 0, 0], { fineShade: 'joint' })
                place([x, 0.265, z], [0.075, 0.09, 0.075], '#b4967b', 'wood', 'chamfer', [0, 0, 0], { fineShade: 'joint' })
                place([x, 0.555, z], [0.08, 0.49, 0.08], '#b4967b', 'wood', 'turned-leg')
                place([x, 0.155, z], [0.06, 0.13, 0.06], '#b4967b', 'wood', 'chamfer', [0, 0, 0], { fineShade: 'joint' })
                place([x, 0.045, z], [0.085, 0.09, 0.085], '#a48754', 'brass', 'chamfer')
            }
        }
        for (const z of [-0.24, 0.24]) {
            place([0, 0.925, z], [1.52, 0.20, 0.05], '#a48970', 'wood', 'box', [0, 0, 0], { fineShade: 'joint' })
            place([0, 1.028, z], [1.54, 0.012, 0.015], '#af9058', 'brass')
        }
        for (const x of [-0.37, 0.37]) place([x, 0.936, 0.276], [0.09, 0.015, 0.02], '#b59a65', 'brass', 'chamfer')
        supportShadow([-0.47, 1.116, 0.015], [0.61, 0.46], '#a18a72', -0.065)
        supportShadow([0.17, 0.296, 0], [0.655, 0.379], '#b4967b', 0.055)
        supportShadow([0.51, 1.116, -0.035], [0.328, 0.328], '#a18a72', 0, true)
        supportShadow([0.16, 1.116, 0.04], [0.19, 0.19], '#a18a72', 0, true)
        if (display.keepsake) keepsake(place, display.keepsake)
        else {
            book(-0.47, 1.115, 0.015, '#39545a', 0.55, 0.09, 0.42, -0.065)
            book(-0.455, 1.205, 0.015, display.variant % 2 ? '#82554a' : '#9a8059', 0.49, 0.078, 0.36, 0.045)
        }
        book(0.17, 0.295, 0, '#6a4446', 0.62, 0.095, 0.36, 0.055)
        const [vaseColor, budColor] = [['#7fa89a', '#d8c8a6'], ['#8e3a30', '#c9b184'], ['#46689a', '#dcd2bd']][display.variant % 3]
        place([0.51, 1.115, -0.035], [0.17, 0.42, 0.17], vaseColor, 'ceramic', 'vase')
        bouquet(0.51, 1.5, -0.035, display.variant)
        place([0.16, 1.115, 0.04], [0.12, 0.36, 0.12], budColor, 'ceramic', 'bud-vase')
        // A joinery reveal under each drawer and an inset top rail give the
        // shallow console a made object scale without increasing its bounds.
        place([0, 0.927, 0.266], [0.009, 0.17, 0.003], '#251d19')
        place([0, 0.837, 0.266], [1.43, 0.004, 0.003], '#251d19')
    } else if (display.kind === 'sculpture') {
        const variant = display.variant || 0
        // Three pedestals take turns: panelled limestone, a fluted drum, and
        // dark serpentine with gilt mouldings, each under a square cap.
        const pedestal = variant % 3
        const [bed, body, field, cap] = [['#8d745e', '#d2c3a6', '#c8b89b', '#e0d2b7'], ['#6f5a48', '#ddd3c0', '#ddd3c0', '#e9e0cf'], ['#2b211b', '#2f4a3e', '#3c5c4c', '#3a5748']][pedestal]
        const cut = { roughness: 0.6, metalness: 0, ...stone }
        place([0, 0.055, 0], [0.78, 0.11, 0.66], bed, 'wood', 'chamfer')
        place([0, 1.14, 0], [0.68, 0.10, 0.60], cap, 'ceramic', 'chamfer', [0, 0, 0], stone)
        place([0, 1.1, 0], [0.56, 0.035, 0.5], field, 'ceramic', 'chamfer', [0, 0, 0], stone)
        place([0, 1.23, 0], [0.42, 0.08, 0.32], pedestal === 2 ? '#c8b89b' : '#6d5442', pedestal === 2 ? 'ceramic' : 'wood', 'chamfer', [0, 0, 0], pedestal === 2 ? stone : {})
        if (pedestal === 1) {
            // Turned mouldings top and bottom of the drum, and a gilt band.
            place([0, 0.62, 0], [0.5, 0.86, 0.46], body, 'ceramic', 'drum', [0, 0, 0], stone)
            place([0, 0.165, 0], [0.62, 0.11, 0.57], body, 'ceramic', 'turned-base', [0, 0, 0], stone)
            place([0, 1.055, 0], [0.58, 0.08, 0.53], body, 'ceramic', 'turned-base', [Math.PI, 0, 0], stone)
            place([0, 0.232, 0], [0.265, 0.018, 0.243], '#c29a52', 'brass', 'cylinder')
            place([0, 0.996, 0], [0.25, 0.014, 0.23], '#c29a52', 'brass', 'cylinder')
        } else {
            place([0, 0.63, 0], [0.52, 1.0, 0.46], body, 'ceramic', 'chamfer', [0, 0, 0], stone)
            place([0, 0.14, 0], [0.60, 0.06, 0.54], '#a38755', 'brass', 'chamfer')
            // A sunk panel on each side of the column, ringed by a fine bead
            // with a carved roundel in it, and a scotia under the cap.
            const bead = pedestal === 2 ? ['#c29a52', 'brass', {}] : ['#e3d6bd', 'ceramic', cut]
            for (const [axis, sign] of [[0, -1], [0, 1], [1, -1], [1, 1]]) {
                const face = axis ? 0.23 : 0.26
                const across = axis ? 0.44 : 0.38
                const at = (u, y, out) => (axis ? [u, y, sign * (face + out)] : [sign * (face + out), y, u])
                const size = (u, h) => (axis ? [u, h, 0.004] : [0.004, h, u])
                place(at(0, 0.59, 0.0015), size(across, 0.58), field, 'ceramic', 'box', [0, 0, 0], { ...cut, roughness: 0.7 })
                for (const y of [0.29, 0.89]) place(at(0, y, 0.003), size(across + 0.03, 0.012), bead[0], bead[1], 'box', [0, 0, 0], bead[2])
                for (const u of [-1, 1]) place(at(u * (across + 0.015) / 2, 0.59, 0.003), size(0.012, 0.61), bead[0], bead[1], 'box', [0, 0, 0], bead[2])
                place(at(0, 0.59, 0.002), [0.11, 0.11, 0.09], bead[0], bead[1], 'lens-ring', [0, axis ? 0 : Math.PI / 2, 0], bead[2])
                for (let leaf = 0; leaf < 8; leaf += 1) {
                    const turn = leaf * Math.PI / 4
                    const [u, v] = [Math.sin(turn) * 0.05, Math.cos(turn) * 0.05]
                    place(at(u, 0.59 + v, 0.002), axis ? [0.034, 0.075, 0.014] : [0.014, 0.075, 0.034], bead[0], bead[1], 'pebble', axis ? [0, 0, -turn] : [turn, 0, 0], bead[2])
                }
            }
        }
        // Eight works take turns on them, so a walk down the hall (and from
        // room to room) meets a different piece at each one.
        const work = variant % 8
        const figure = { 0: 'dancer', 1: 'owl', 2: 'hare', 5: 'photographer', 6: 'nautilus', 7: 'heron' }[work]
        if (figure) {
            const { surface, ...skin } = MUSEUM_FIGURES[figure]
            // Turned a little either way, toward whoever is coming.
            place([0, 1.262, 0], [1, 1, 1], '#ffffff', surface, `figure:${figure}`, [0, [0.22, -0.16, 0.55, 0, 0, -0.12, -0.32, 0.16][work], 0], skin)
        } else if (work === 3) {
            // A white marble campana urn with gilt handles, heaped with roses.
            place([0, 1.505, 0], [0.42, 0.47, 0.42], '#f1e8d6', 'ceramic', 'urn', [0, 0, 0], { roughness: 0.34, metalness: 0, ...stone })
            for (const side of [-1, 1]) place([side * 0.165, 1.52, 0], [0.075, 0.105, 0.11], '#d3a957', 'brass', 'lens-ring', [0, 0, side * -0.25])
            bouquet(0, 1.72, 0, display.variant || 0)
        } else if (work === 4) {
            // An armillary sphere: a gilt cradle of nested hoops tilted to the
            // pole, a small ivory earth on its axis, on a turned bronze stem.
            const centre = 1.79
            place([0, 1.295, 0], [0.13, 0.05, 0.13], '#8d6a38', 'brass', 'cylinder')
            place([0, 1.4, 0], [0.09, 0.24, 0.09], '#a67f45', 'brass', 'turned-leg')
            const gilt = { roughness: 0.3, metalness: 0.86 }
            for (const [radius, color, rotation] of [
                [0.29, '#c39a50', [0, 0, 0]], [0.285, '#a8803f', [0, Math.PI / 2, 0]], [0.29, '#c9a257', [Math.PI / 2, 0, 0]],
                [0.25, '#b48c48', [Math.PI / 2 + 0.41, 0.4, 0]], [0.215, '#d0aa61', [Math.PI / 2 - 0.55, 1.2, 0]], [0.18, '#a8803f', [0.4, 0.9, 0]],
            ]) place([0, centre, 0], [radius, radius, radius], color, 'brass', 'hoop', rotation, gilt)
            place([0, centre, 0], [0.012, 0.54, 0.012], '#c39a50', 'brass', 'cylinder', [0.41, 0, 0], gilt)
            place([0, centre, 0], [0.15, 0.15, 0.15], '#5c86a0', 'ceramic', 'pebble', [0.41, 0, 0], { roughness: 0.25, metalness: 0, finish: 'glaze' })
        }
        // Small, flush curator labels add human scale to the sculptural plinths.
        place([0, 0.995, 0.233], [0.30, 0.13, 0.012], '#302a24')
        place([-0.094, 1.022, 0.240], [0.057, 0.006, 0.002], '#b89b66', 'brass')
        place([0.025, 1.022, 0.240], [0.14, 0.005, 0.002], '#ded3be', 'ceramic', 'box', [0, 0, 0], paper)
        place([-0.018, 0.989, 0.240], [0.21, 0.004, 0.002], '#b9ad97', 'ceramic', 'box', [0, 0, 0], paper)
        place([-0.05, 0.972, 0.240], [0.145, 0.004, 0.002], '#b9ad97', 'ceramic', 'box', [0, 0, 0], paper)
    } else if (display.kind === 'desk-chair') {
        // A turn-of-the-century oak swivel chair: five-star iron base on
        // castors, a screw column, a leather seat, spindle back and arms.
        // Swivelled a little towards the hall within its square footprint.
        const { swivel } = MUSEUM_RECEPTION_CHAIR
        const seat = (position, size, color, surface, shape, rotation = [0, 0, 0], properties) => place(
            [position[0] * Math.cos(swivel) + position[2] * Math.sin(swivel), position[1], -position[0] * Math.sin(swivel) + position[2] * Math.cos(swivel)],
            size, color, surface, shape, [rotation[0], rotation[1] + swivel, rotation[2]], properties)
        const beam = (a, b, width, depth, color, surface = 'wood', properties = {}) => {
            const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
            seat(a.map((value, axis) => (value + b[axis]) / 2), [width, depth, Math.hypot(dx, dy, dz)], color, surface, 'box',
                [-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0], properties)
        }
        const iron = { roughness: 0.48, metalness: 0.72 }
        const oak = '#b08a62'
        seat([0, 0.1, 0], [0.05, 0.07, 0.05], '#2f2a25', 'brass', 'cylinder', [0, 0, 0], iron)
        for (let leg = 0; leg < 5; leg += 1) {
            const angle = leg * Math.PI * 2 / 5 + 0.3
            const [sx, sz] = [Math.sin(angle), Math.cos(angle)]
            beam([sx * 0.03, 0.105, sz * 0.03], [sx * 0.262, 0.07, sz * 0.262], 0.036, 0.028, '#3a332c', 'brass', iron)
            // Fork and wheel, the axle across the leg.
            seat([sx * 0.27, 0.06, sz * 0.27], [0.03, 0.03, 0.03], '#2f2a25', 'brass', 'chamfer', [0, angle, 0], iron)
            seat([sx * 0.27, 0.0255, sz * 0.27], [0.025, 0.022, 0.025], '#1e1b19', 'ceramic', 'cylinder', [0, angle, Math.PI / 2], { roughness: 0.6, metalness: 0, finish: 'none' })
        }
        seat([0, 0.27, 0], [0.026, 0.3, 0.026], '#6e5a3c', 'brass', 'cylinder', [0, 0, 0], { roughness: 0.4, metalness: 0.8 })
        seat([0, 0.43, 0], [0.07, 0.03, 0.07], '#3a332c', 'brass', 'cylinder', [0, 0, 0], iron)
        seat([0, 0.455, 0], [0.3, 0.02, 0.26], '#3a332c', 'brass', 'chamfer', [0, 0, 0], iron)
        seat([0, 0.49, 0], [0.5, 0.05, 0.46], oak, 'wood', 'chamfer', [0, 0, 0], { fineShade: 'underface' })
        seat([0, 0.527, 0.01], [0.44, 0.04, 0.4], '#5c2f27', 'ceramic', 'chamfer', [0, 0, 0], { roughness: 0.58, metalness: 0, fineShade: 'underface', finish: 'leather' })
        // Back: raked stiles, a crest rail, a lower rail and five spindles.
        const rake = (y, z) => [z - (y - 0.51) * 0.16, y]
        for (const side of [-1, 1]) {
            const [z0] = rake(0.51, -0.2)
            const [z1] = rake(0.93, -0.2)
            beam([side * 0.215, 0.5, z0], [side * 0.225, 0.93, z1], 0.04, 0.036, oak, 'wood', { fineShade: 'joint' })
            // Arms on a turned post, running back into the stile.
            beam([side * 0.235, 0.51, 0.14], [side * 0.245, 0.69, 0.12], 0.032, 0.032, oak)
            const [za] = rake(0.7, -0.2)
            seat([side * 0.24, 0.705, (0.17 + za) / 2], [0.055, 0.028, 0.17 - za], oak, 'wood', 'chamfer')
        }
        const [crestZ] = rake(0.9, -0.21)
        seat([0, 0.9, crestZ], [0.5, 0.09, 0.045], oak, 'wood', 'chamfer', [-0.16, 0, 0], { fineShade: 'underface' })
        const [railZ] = rake(0.6, -0.205)
        seat([0, 0.6, railZ], [0.42, 0.04, 0.034], oak, 'wood', 'chamfer', [-0.16, 0, 0])
        for (const x of [-0.14, -0.07, 0, 0.07, 0.14]) {
            beam([x, 0.6, rake(0.6, -0.205)[0]], [x, 0.86, rake(0.86, -0.205)[0]], 0.018, 0.018, oak)
        }
    } else if (display.kind === 'reading-stand') {
        place([0, 0.04, 0], [0.68, 0.08, 0.50], '#a88d72', 'wood', 'chamfer')
        // A stepped plinth, a turned walnut column and brass collars where it
        // meets the plinth and the desk.
        place([0, 0.1, -0.025], [0.3, 0.04, 0.26], '#9a7f64', 'wood', 'chamfer')
        place([0, 0.66, -0.025], [0.08, 1.08, 0.08], '#9a7f64', 'wood', 'turned-leg')
        for (const y of [0.13, 1.13]) place([0, y, -0.025], [0.07, 0.03, 0.07], '#a08350', 'brass', 'cylinder')
        const tilt = 0.34
        const tilted = (x, y, z, size, color, surface = 'wood', shape = 'box', roll = 0, properties = {}) => {
            place([x, 1.18 + y * Math.cos(tilt) - z * Math.sin(tilt), y * Math.sin(tilt) + z * Math.cos(tilt)], size, color, surface, shape, [tilt, 0, roll], properties)
        }
        tilted(0, 0, 0, [0.76, 0.045, 0.50], '#bba18b', 'wood', 'chamfer')
        tilted(0, 0.0315, 0, [0.59, 0.018, 0.40], '#48646a', 'ceramic', 'box', 0, cloth)
        for (const direction of [-1, 1]) {
            const roll = direction * 0.035
            const page = (x, y, z, size, color, properties = paper) => {
                tilted(direction * 0.14 + x * Math.cos(roll) - y * Math.sin(roll), 0.0525 + x * Math.sin(roll) + y * Math.cos(roll), z, size, color, 'ceramic', 'box', roll, properties)
            }
            page(0, 0, 0, [0.265, 0.014, 0.368], '#e4d8bd', { ...paper, detail: 'catalog-page' })
            if (direction < 0) {
                // A quiet landscape plate and caption, physically separated
                // from the opposing page by the recessed binding gutter.
                page(0, 0.008, -0.025, [0.209, 0.002, 0.22], '#718990')
                page(0, 0.0095, 0.013, [0.209, 0.001, 0.094], '#41565a')
                page(-0.038, 0.0105, 0.029, [0.133, 0.001, 0.062], '#807865')
                page(-0.026, 0.008, 0.12, [0.158, 0.002, 0.004], '#857b67')
                page(-0.053, 0.008, 0.135, [0.103, 0.002, 0.003], '#9c927e')
            } else {
                page(-0.012, 0.008, -0.114, [0.18, 0.002, 0.014], '#554e43')
                page(-0.04, 0.008, -0.089, [0.122, 0.002, 0.007], '#8b7959')
                for (let line = 0; line < 6; line += 1) {
                    page(-0.005, 0.008, -0.026 + line * 0.024, [0.195 - line % 3 * 0.017, 0.002, 0.003], '#9b917d')
                }
            }
        }
        tilted(0, 0.043, 0.022, [0.012, 0.004, 0.39], '#8c4a43', 'ceramic', 'box', 0, { ...cloth, detail: 'catalog-bookmark' })
        tilted(0, 0.037, 0.235, [0.71, 0.072, 0.026], '#b3965f', 'brass', 'chamfer')
    } else {
        museumExhibitParts(display, place)
    }
    return parts
}

export function museumReadingProps(layout) {
    const parts = []
    let support
    const place = (position, size, color, rotation = [0, 0, 0], shape = 'box', properties = {}) => {
        parts.push({ position, size, color, rotation, shape, support, ...properties })
    }
    const book = (x, y, z, width, depth, height, color, angle = 0, leather = '#5a3527') => {
        const rotate = (dx, dz) => [x + dx * Math.cos(angle) + dz * Math.sin(angle), z - dx * Math.sin(angle) + dz * Math.cos(angle)]
        const part = (dx, dy, dz, size, tone, properties = {}) => {
            const [px, pz] = rotate(dx, dz)
            place([px, y + dy, pz], size, tone, [0, angle, properties.roll ?? 0], 'box', { finish: 'cloth', ...properties })
        }
        part(0, 0.009, 0, [width, 0.018, depth], color, { fineShade: 'underface' })
        part(0, height / 2, 0, [width - 0.045, height - 0.036, depth - 0.035], '#d9cdb5', { shape: 'page-block', fineShade: 'paper-edge', roughness: 0.9, finish: 'paper' })
        part(0, height - 0.009, 0, [width, 0.018, depth], color, { fineShade: 'underface' })
        const hide = { finish: 'leather', roughness: 0.6 }
        part(-width / 2 + 0.012, height / 2, 0, [height - 0.002, 0.024, depth], leather, { ...hide, shape: 'half-round', roll: Math.PI / 2 })
        part(-width / 2 + width * 0.09, height + 0.0002, 0, [width * 0.15, 0.0012, depth], leather, hide)
        for (const side of [-1, 1]) part(width / 2 - 0.035, height + 0.0002, side * (depth / 2 - 0.035), [0.07, 0.0012, 0.07], leather, hide)
        // Gilt either side of the raised bands down the spine, and a silk marker.
        for (const at of [-0.36, -0.18, 0.18, 0.36]) part(-width / 2 + 0.0115, height / 2 + 0.0004, at * depth, [0.0235, height * 0.86, 0.011], '#c9a55e', { finish: 'brass', roughness: 0.4, metalness: 0.7 })
        part(width * 0.1, height * 0.42, depth / 2 + 0.004, [0.012, 0.004, 0.05], '#9c2f2c', { roughness: 0.8 })
        part(0, height + 0.002, -depth * 0.12, [width * 0.52, 0.004, 0.022], '#b89b61')
        part(0, height + 0.002, depth * 0.24, [width * 0.26, 0.004, 0.013], '#b89b61')
        for (const side of [-1, 1]) {
            part(0.012, height + 0.0005, side * depth * 0.43, [width * 0.86, 0.001, 0.007], '#a5864f')
            part(0.012 + side * width * 0.43, height + 0.0005, 0, [0.007, 0.001, depth * 0.86], '#a5864f')
        }
    }

    // Album rooms build their own bench books (museumReadingProps({ rooms: [room] })),
    // so a closed room's props leave the render list with its interior.
    if (layout.desk) {
        const [deskX, , deskZ] = layout.desk.position
        support = { id: 'reception', position: [deskX, layout.desk.surfaceY, deskZ], rotationY: 0, size: [layout.desk.countertop.size[0], layout.desk.countertop.size[2]] }
        const deskTop = support.position[1]
        book(deskX - 1.36, deskTop, deskZ - 0.01, 0.62, 0.83, 0.095, '#32474e', -0.08, '#6e4229')
        book(deskX - 1.34, deskTop + 0.099, deskZ, 0.57, 0.76, 0.09, '#75484a', 0.06, '#3d2a24')
        book(deskX - 1.35, deskTop + 0.193, deskZ, 0.54, 0.73, 0.075, '#a39577', -0.025, '#5b2d2a')

        // An open guestbook and its pen give reception a small human presence.
        place([deskX + 0.08, deskTop + 0.012, deskZ + 0.02], [0.98, 0.024, 0.65], '#43322a', [0, 0, 0], 'box', { finish: 'leather' })
        for (const direction of [-1, 1]) {
            place([deskX + 0.08 + direction * 0.24, deskTop + 0.034, deskZ + 0.02], [0.455, 0.022, 0.615], '#e5dcc9', [0, 0, 0], 'box', { finish: 'paper' })
            for (let line = 0; line < 5; line += 1) {
                place([deskX + 0.08 + direction * 0.24, deskTop + 0.046, deskZ - 0.14 + line * 0.068], [0.30 - (line % 3) * 0.04, 0.002, 0.008], '#a19580', [0, 0, 0], 'box', { finish: 'paper' })
            }
        }
        const penYaw = -0.24
        // Use adjoining sections on one axis so brass and lacquer never occupy
        // the same top surface when the desk is viewed at a grazing angle.
        for (const [start, end, width, color, shape] of [
            [-0.185, -0.144, 0.019, '#433f38', 'chamfer'],
            [-0.144, 0.14, 0.025, '#3b3833', 'box'],
            [0.14, 0.188, 0.028, '#b49b61', 'box'],
        ]) {
            const along = (start + end) / 2
            place([deskX + 0.77 + Math.sin(penYaw) * along, deskTop + 0.0155, deskZ + 0.04 + Math.cos(penYaw) * along],
                [width, width, end - start], color, [0, penYaw, 0], shape, { detail: 'reception-pen' })
        }

        // A banker's lamp on the staff side of the counter: weighted brass foot,
        // stem and yoke under a cased green glass shade with brass end caps and
        // a pull chain. It reads from the hall and stays clear of the cat's path.
        const lampMetal = { roughness: 0.3, metalness: 0.82, detail: 'reception-lamp', finish: 'brass' }
        const lamp = (position, size, color, shape = 'box', rotation = [0, 0, 0], properties = lampMetal) => {
            place([deskX - 0.76 + position[0], deskTop + position[1], deskZ - 0.43 + position[2]], size, color, rotation, shape, { detail: 'reception-lamp', ...properties })
        }
        lamp([0, 0.01, 0], [0.085, 0.02, 0.085], '#9c7c45', 'cylinder')
        lamp([0, 0.027, 0], [0.062, 0.016, 0.062], '#b08f55', 'cylinder')
        lamp([0, 0.15, 0], [0.011, 0.24, 0.011], '#a8874f', 'cylinder')
        lamp([0, 0.268, 0], [0.19, 0.012, 0.014], '#a8874f', 'box')
        for (const side of [-1, 1]) lamp([side * 0.09, 0.282, 0], [0.008, 0.024, 0.008], '#a8874f')
        lamp([0, 0.3265, 0], [0.13, 0.065, 0.28], '#1f5a3a', 'half-round', [0, Math.PI / 2, 0], { roughness: 0.14, metalness: 0.05, finish: 'glaze' })
        lamp([0, 0.2955, 0], [0.122, 0.002, 0.272], '#efe3c2', 'box', [0, Math.PI / 2, 0], { roughness: 0.5, metalness: 0, finish: 'glaze' })
        for (const side of [-1, 1]) lamp([side * 0.141, 0.3255, 0], [0.138, 0.069, 0.006], '#b08f55', 'half-round', [0, Math.PI / 2, 0])
        lamp([0.05, 0.268, 0.02], [0.003, 0.05, 0.003], '#b08f55')
        lamp([0.05, 0.239, 0.02], [0.008, 0.012, 0.008], '#b08f55', 'chamfer')
        // A worn metal-and-leather camera, with its strap resting on the desk,
        // makes reception feel inhabited. It still shares the reading-detail draw.
        const metal = { roughness: 0.32, metalness: 0.78, finish: 'nickel' }
        const leather = { roughness: 0.84, metalness: 0, fineShade: 'underface', finish: 'leather' }
        const camera = (position, size, color, shape = 'box', rotation = [0, 0, 0], properties = leather) => {
            place([deskX + 1.42 + position[0], deskTop + position[1], deskZ + position[2]], size, color, rotation, shape, { detail: 'reception-camera', ...properties })
        }
        camera([0, 0.012, -0.01], [0.565, 0.024, 0.23], '#a99e89', 'chamfer', [0, 0, 0], metal)
        camera([0, 0.16, -0.01], [0.55, 0.27, 0.22], '#38352f', 'chamfer')
        camera([0, 0.305, -0.01], [0.565, 0.02, 0.23], '#c0b49c', 'chamfer', [0, 0, 0], metal)
        for (const direction of [-1, 1]) {
            camera([direction * 0.205, 0.16, 0.109], [0.108, 0.205, 0.018], '#272925', 'chamfer')
            camera([direction * 0.26, 0.16, 0.12], [0.003, 0.19, 0.002], '#726956')
            camera([direction * 0.29, 0.235, -0.042], [0.020, 0.020, 0.05], '#aba18b', 'lens-ring', [0, 0, 0], metal)
        }
        camera([-0.045, 0.34, -0.005], [0.17, 0.05, 0.14], '#9c9482', 'chamfer', [0, 0, 0], metal)
        camera([-0.045, 0.341, 0.067], [0.097, 0.027, 0.006], '#253637', 'box', [0, 0, 0], { roughness: 0.15, metalness: 0, finish: 'none' })
        camera([0.18, 0.327, -0.025], [0.043, 0.023, 0.043], '#baae94', 'cylinder', [0, 0, 0], metal)
        camera([0.18, 0.341, -0.025], [0.014, 0.007, 0.014], '#645e50', 'cylinder', [0, 0, 0], metal)
        for (const x of [-0.076, -0.014]) camera([x, 0.368, -0.006], [0.011, 0.006, 0.075], '#c3b9a4', 'box', [0, 0, 0], metal)
        for (const [z, radius, depth, color] of [
            [0.145, 0.122, 0.11, '#57564c'], [0.205, 0.118, 0.04, '#282e2a'],
            [0.195, 0.119, 0.006, '#9f9988'], [0.215, 0.119, 0.006, '#9f9988'],
            [0.24, 0.115, 0.04, '#282d2a'],
        ]) camera([0, 0.16, z], [radius, depth, radius], color, 'cylinder', [Math.PI / 2, 0, 0], metal)
        camera([0, 0.16, 0.263], [0.096, 0.006, 0.096], '#253e40', 'cylinder', [Math.PI / 2, 0, 0], { roughness: 0.12, metalness: 0, finish: 'none' })
        camera([0, 0.16, 0.265], [0.105, 0.105, 0.1], '#b6ad96', 'lens-ring', [0, 0, 0], { ...metal, fineShade: 'lens' })
        for (let index = -3; index <= 3; index += 1) {
            const angle = index * 0.22
            camera([Math.sin(angle) * 0.104, 0.16 + Math.cos(angle) * 0.104, 0.272], [0.003, index === 0 ? 0.008 : 0.005, 0.0015], '#eee2c8', 'box', [0, 0, -angle], { roughness: 0.75, metalness: 0, finish: 'paper' })
        }
        const strapPath = [
            [-0.29, 0.235, -0.042], [-0.35, 0.035, -0.165], [-0.32, 0.006, -0.28],
            [-0.12, 0.006, -0.395], [0.26, 0.006, -0.4], [0.41, 0.006, -0.285],
            [0.36, 0.035, -0.16], [0.29, 0.235, -0.042],
        ]
        // A centripetal-free Catmull-Rom through the authored points lays the
        // leather in an easy curve rather than a polygon of straight runs.
        const smooth = []
        for (let span = 0; span < strapPath.length - 1; span += 1) {
            const [p0, p1, p2, p3] = [strapPath[Math.max(0, span - 1)], strapPath[span], strapPath[span + 1], strapPath[Math.min(strapPath.length - 1, span + 2)]]
            for (let step = 0; step < 4; step += 1) {
                const t = step / 4
                smooth.push(p1.map((_, axis) => 0.5 * ((2 * p1[axis]) + (-p0[axis] + p2[axis]) * t
                    + (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * t * t + (-p0[axis] + 3 * p1[axis] - 3 * p2[axis] + p3[axis]) * t * t * t)))
            }
        }
        smooth.push(strapPath.at(-1))
        // Points on the desk stay on it (the curve may dip a hair below).
        for (const point of smooth) point[1] = Math.max(0.006, point[1])
        for (let index = 1; index < smooth.length; index += 1) {
            const a = smooth[index - 1]
            const b = smooth[index]
            const dx = b[0] - a[0]
            const dy = b[1] - a[1]
            const dz = b[2] - a[2]
            camera(a.map((value, axis) => (value + b[axis]) / 2), [0.032, 0.006, Math.hypot(dx, dy, dz) + 0.005], '#684b37', 'box', [-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0, 'YXZ'], { ...leather, detail: 'camera-strap' })
        }
        // The paper of a contact sheet; its nine frames are printed by MuseumDeskLife.jsx.
        const sheetAngle = -0.09
        const sheet = (x, y, z, size, color) => {
            place([deskX + 1.905 + x * Math.cos(sheetAngle) + z * Math.sin(sheetAngle), deskTop + y, deskZ + 0.245 - x * Math.sin(sheetAngle) + z * Math.cos(sheetAngle)], size, color, [0, sheetAngle, 0], 'box', { detail: 'contact-sheet', roughness: 0.93, metalness: 0, fineShade: 'underface', finish: 'paper' })
        }
        sheet(0, 0.002, 0, [0.39, 0.003, 0.51], '#d8cfba')
    }

    for (const room of layout.rooms) {
        const bench = room.benches[0]
        if (!bench) continue
        const [width, height, depth] = bench.size
        const angle = bench.rotationY || 0
        const top = bench.position[1] + height * 0.58
        const z = depth / 2 - 0.49
        support = { id: bench.id, position: [0, top, 0], rotationY: 0, size: [width, depth] }
        const start = parts.length
        book(0, top, z, 0.60, 0.48, 0.078, '#334c51', -0.045)
        book(0.012, top + 0.082, z, 0.56, 0.44, 0.069, '#a58c67', 0.055)
        for (const part of parts.slice(start)) {
            const [x, y, localZ] = part.position
            part.position = [bench.position[0] + x * Math.cos(angle) + localZ * Math.sin(angle), y, bench.position[2] - x * Math.sin(angle) + localZ * Math.cos(angle)]
            part.rotation[1] += angle
        }
        support.position = [bench.position[0], top, bench.position[2]]
        support.rotationY = angle
    }
    return parts
}

// Hall sconce halos, centered in the shade just above the bulb. Mirrors the
// fixture transform in InstancedWallSconces (wall plate at |x| = 4.64, lamp
// 0.39 m into the hall).
export const MUSEUM_SCONCE_GLOW = Object.freeze({ wallX: 4.64, reach: 0.39, y: 3.8, radius: 0.62, strength: 0.85 })

// Where a fitting is fixed and which way its wall faces: { side, z } on the
// hall's side walls, { x, wallZ } on its end wall, { x, z, normal } anywhere.
export function museumSconceMount({ side, z, x, wallZ, normal }) {
    if (normal) return { x, z, normal }
    return wallZ === undefined ? { x: side * MUSEUM_SCONCE_GLOW.wallX, z, normal: [-side, 0] } : { x, z: wallZ, normal: [0, 1] }
}

export function museumSconceGlows(placements = []) {
    return placements.map(placement => {
        const { x, z, normal: [nx, nz] } = museumSconceMount(placement)
        return {
            position: [x + nx * MUSEUM_SCONCE_GLOW.reach, MUSEUM_SCONCE_GLOW.y, z + nz * MUSEUM_SCONCE_GLOW.reach],
            radius: MUSEUM_SCONCE_GLOW.radius,
            strength: MUSEUM_SCONCE_GLOW.strength,
        }
    })
}
