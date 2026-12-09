import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import * as THREE from 'three'

export const BENCH_PALETTES = [
    { base: '#342126', cushion: '#75464f', frame: '#6e4b38', rugOuter: '#3e282c', rugInner: '#5b3940', rugBorder: '#8a744f', rugCenter: '#48292f' },
    { base: '#252c31', cushion: '#4f6570', frame: '#5b4334', rugOuter: '#273137', rugInner: '#3f535d', rugBorder: '#9a8257', rugCenter: '#30444e' },
    { base: '#352d22', cushion: '#70604b', frame: '#7a5a3f', rugOuter: '#393128', rugInner: '#5b4e3d', rugBorder: '#a28958', rugCenter: '#493d30' },
]

// One small atlas serves every salon rug: a 256 px tile per colourway and a
// thin wool strip that the bound edges and knotted fringe sample.
export const MUSEUM_RUG_ATLAS = Object.freeze({ tile: 256, strip: 32 })
const ATLAS_HEIGHT = MUSEUM_RUG_ATLAS.tile * BENCH_PALETTES.length + MUSEUM_RUG_ATLAS.strip

export const MUSEUM_RUG = Object.freeze({
    top: 0.049,
    // The bound edge rolls down to the floor just outside the woven field.
    bindingReach: 0.012,
    bindingFoot: 0.003,
    fringeLength: 0.07,
    fringePitch: 0.042,
    fringeWidth: 0.026,
})

export function museumRugSize(bench) {
    return [bench.size[0] + 1.15, bench.rugLength ?? bench.size[2] + 0.95]
}

// Atlas v for a tile row (0 = top tile) and a local v (0 bottom .. 1 top).
function tileV(row, localV) {
    const { tile } = MUSEUM_RUG_ATLAS
    // Keep samples inside the tile so distant mip levels cannot borrow a
    // contrasting edge from the next colourway.
    const y = row * tile + (0.015 + (1 - localV) * 0.97) * tile
    return 1 - y / ATLAS_HEIGHT
}

const STRIP_V = 1 - (MUSEUM_RUG_ATLAS.tile * BENCH_PALETTES.length + MUSEUM_RUG_ATLAS.strip / 2) / ATLAS_HEIGHT
const FRINGE_U = 0.25
const BINDING_U = 0.75

function pseudoRandom(seed) {
    let state = seed >>> 0
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        return state / 4294967296
    }
}

function drawRugTile(context, palette, random) {
    const { tile } = MUSEUM_RUG_ATLAS
    const diamond = (x, y, rx, ry, fill) => {
        context.beginPath()
        context.moveTo(x, y - ry)
        context.lineTo(x + rx, y)
        context.lineTo(x, y + ry)
        context.lineTo(x - rx, y)
        context.closePath()
        if (fill) context.fill()
        else context.stroke()
    }
    context.fillStyle = palette.rugOuter
    context.fillRect(0, 0, tile, tile)
    // Outer guard stripe, main border band with a running motif, inner guard.
    context.strokeStyle = palette.rugBorder
    context.lineWidth = 2
    context.strokeRect(6, 6, tile - 12, tile - 12)
    context.fillStyle = palette.rugInner
    context.fillRect(12, 12, tile - 24, tile - 24)
    context.fillStyle = palette.rugBorder
    context.globalAlpha = 0.75
    for (let along = 22; along < tile - 16; along += 14) {
        for (const [x, y] of [[along, 20], [along, tile - 20], [20, along], [tile - 20, along]]) diamond(x, y, 4, 4, true)
    }
    context.globalAlpha = 1
    context.lineWidth = 1.5
    context.strokeRect(29, 29, tile - 58, tile - 58)
    context.fillStyle = palette.rugCenter
    context.fillRect(32, 32, tile - 64, tile - 64)
    // Field: a fine trellis with small rosettes at its crossings.
    context.strokeStyle = palette.rugBorder
    context.globalAlpha = 0.42
    context.lineWidth = 1
    for (let offset = -tile; offset < tile * 2; offset += 24) {
        context.beginPath()
        context.moveTo(32 + offset, 32)
        context.lineTo(32 + offset + (tile - 64), tile - 32)
        context.moveTo(32 + offset, tile - 32)
        context.lineTo(32 + offset + (tile - 64), 32)
        context.stroke()
    }
    context.globalAlpha = 1
    context.fillStyle = palette.rugCenter
    context.fillRect(0, 0, tile, 32)
    context.fillRect(0, tile - 32, tile, 32)
    context.fillRect(0, 0, 32, tile)
    context.fillRect(tile - 32, 0, 32, tile)
    // Redraw the borders over the clipped trellis edges.
    context.fillStyle = palette.rugOuter
    context.fillRect(0, 0, tile, 12)
    context.fillRect(0, tile - 12, tile, 12)
    context.fillRect(0, 0, 12, tile)
    context.fillRect(tile - 12, 0, 12, tile)
    context.strokeStyle = palette.rugBorder
    context.lineWidth = 2
    context.strokeRect(6, 6, tile - 12, tile - 12)
    context.fillStyle = palette.rugInner
    for (const [x, y, w, h] of [[12, 12, tile - 24, 17], [12, tile - 29, tile - 24, 17], [12, 12, 17, tile - 24], [tile - 29, 12, 17, tile - 24]]) context.fillRect(x, y, w, h)
    context.fillStyle = palette.rugBorder
    context.globalAlpha = 0.75
    for (let along = 22; along < tile - 16; along += 14) {
        for (const [x, y] of [[along, 20], [along, tile - 20], [20, along], [tile - 20, along]]) diamond(x, y, 4, 4, true)
    }
    context.globalAlpha = 1
    context.lineWidth = 1.5
    context.strokeRect(29, 29, tile - 58, tile - 58)
    // Central medallion and corner spandrels.
    const center = tile / 2
    context.fillStyle = palette.rugOuter
    diamond(center, center, 44, 58, true)
    context.strokeStyle = palette.rugBorder
    context.lineWidth = 2
    diamond(center, center, 44, 58, false)
    context.fillStyle = palette.rugInner
    diamond(center, center, 26, 36, true)
    context.fillStyle = palette.rugBorder
    diamond(center, center, 8, 11, true)
    for (const [x, y, sx, sy] of [[32, 32, 1, 1], [tile - 32, 32, -1, 1], [32, tile - 32, 1, -1], [tile - 32, tile - 32, -1, -1]]) {
        context.fillStyle = palette.rugOuter
        context.beginPath()
        context.moveTo(x, y)
        context.lineTo(x + sx * 34, y)
        context.quadraticCurveTo(x + sx * 18, y + sy * 18, x, y + sy * 34)
        context.closePath()
        context.fill()
        context.strokeStyle = palette.rugBorder
        context.stroke()
    }
    // Hand-knotted pile: faint abrash rows and speckle, from a fixed seed.
    context.globalAlpha = 0.08
    context.strokeStyle = '#eadbc1'
    for (let line = 2; line < tile; line += 3) {
        context.beginPath()
        context.moveTo(1, line)
        context.lineTo(tile - 1, line)
        context.stroke()
    }
    for (let speck = 0; speck < 900; speck += 1) {
        context.fillStyle = random() < 0.5 ? '#000000' : '#f2e3c6'
        context.fillRect(Math.floor(random() * tile), Math.floor(random() * tile), 1, 1)
    }
    context.globalAlpha = 1
}

export function createMuseumRugAtlas() {
    const canvas = document.createElement('canvas')
    const { tile, strip } = MUSEUM_RUG_ATLAS
    canvas.width = tile
    canvas.height = ATLAS_HEIGHT
    const context = canvas.getContext('2d')
    const random = pseudoRandom(0x5a17)
    BENCH_PALETTES.forEach((palette, index) => {
        context.save()
        context.translate(0, index * tile)
        drawRugTile(context, palette, random)
        context.restore()
    })
    // Strip: undyed wool fringe on the left half, dark binding on the right.
    const y = tile * BENCH_PALETTES.length
    context.fillStyle = '#d9ccb2'
    context.fillRect(0, y, tile / 2, strip)
    context.fillStyle = '#2b211c'
    context.fillRect(tile / 2, y, tile / 2, strip)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    return texture
}

// Every rug in a batch as one geometry: the woven top, a bound edge that
// rolls down to the floor, and knotted fringe tassels on both short ends.
export function createMuseumRugGeometry(benches) {
    const positions = []
    const uvs = []
    const quad = (a, b, c, d, uvA, uvB, uvC, uvD) => {
        positions.push(...a, ...b, ...c, ...a, ...c, ...d)
        uvs.push(...uvA, ...uvB, ...uvC, ...uvA, ...uvC, ...uvD)
    }
    for (const { bench, variant } of benches) {
        const [width, length] = museumRugSize(bench)
        const row = variant % BENCH_PALETTES.length
        const angle = bench.rotationY || 0
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        const at = (x, y, z) => [bench.position[0] + x * cos + z * sin, y, bench.position[2] - x * sin + z * cos]
        const hw = width / 2
        const hl = length / 2
        const top = MUSEUM_RUG.top
        const uv = (x, z) => [0.015 + (x / width + 0.5) * 0.97, tileV(row, 0.5 - z / length)]
        // Woven field, wound counter-clockwise from above.
        quad(at(-hw, top, hl), at(hw, top, hl), at(hw, top, -hl), at(-hw, top, -hl), uv(-hw, hl), uv(hw, hl), uv(hw, -hl), uv(-hw, -hl))
        const reach = MUSEUM_RUG.bindingReach
        const foot = MUSEUM_RUG.bindingFoot
        const bind = [BINDING_U, STRIP_V]
        const corners = [[-hw, hl], [hw, hl], [hw, -hl], [-hw, -hl]]
        for (let index = 0; index < 4; index += 1) {
            const [x0, z0] = corners[index]
            const [x1, z1] = corners[(index + 1) % 4]
            quad(at(x1, top, z1), at(x0, top, z0),
                at(x0 + Math.sign(x0) * reach, foot, z0 + Math.sign(z0) * reach),
                at(x1 + Math.sign(x1) * reach, foot, z1 + Math.sign(z1) * reach), bind, bind, bind, bind)
        }
        // Tassels sit on the floor beyond the binding, slightly varied in length.
        const fringe = [FRINGE_U, STRIP_V]
        const count = Math.max(2, Math.floor((width - 0.06) / MUSEUM_RUG.fringePitch))
        const random = pseudoRandom(Math.round((bench.position[0] * 131 + bench.position[2] * 71) * 100))
        for (const end of [-1, 1]) {
            const z0 = end * (hl + reach * 0.5)
            for (let index = 0; index < count; index += 1) {
                const x = -hw + 0.03 + (index + 0.5) * (width - 0.06) / count
                const half = MUSEUM_RUG.fringeWidth / 2
                const tip = end * (hl + reach + MUSEUM_RUG.fringeLength * (0.82 + random() * 0.18))
                const sway = (random() - 0.5) * 0.012
                const a = at(x - half, foot + 0.022, z0)
                const b = at(x + half, foot + 0.022, z0)
                const c = at(x + half * 0.55 + sway, foot, tip)
                const d = at(x - half * 0.55 + sway, foot, tip)
                if (end < 0) quad(a, b, c, d, fringe, fringe, fringe, fringe)
                else quad(b, a, d, c, fringe, fringe, fringe, fringe)
            }
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    geometry.userData.museumFixture = 'rug'
    return geometry
}

// A gallery's runner, broken where each salon rug lies so the rugs' bound
// edges and fringe rest on the parquet instead of sinking into the runner's
// pile. Segments are merged into one fabric and one brass-edge geometry, with
// UVs in metres (the fabric maps repeat once per material tile).
export const MUSEUM_ROOM_RUNNER = Object.freeze({ width: 2.5, height: 0.028, centerY: 0.012, edgeOffset: 1.18, edgeWidth: 0.045, edgeHeight: 0.018, edgeY: 0.031, rugClearance: 0.06 })

export function museumRoomRunnerSegments(room, centerX, length) {
    const { rugClearance } = MUSEUM_ROOM_RUNNER
    const start = centerX - length / 2
    const end = centerX + length / 2
    const gaps = (room.benches ?? []).map(bench => {
        const reach = museumRugSize(bench)[1] / 2 + MUSEUM_RUG.bindingReach + MUSEUM_RUG.fringeLength + rugClearance
        return [bench.position[0] - reach, bench.position[0] + reach]
    }).sort((a, b) => a[0] - b[0])
    const segments = []
    let cursor = start
    for (const [from, to] of gaps) {
        if (from - cursor > 0.3) segments.push([cursor, Math.min(from, end)])
        cursor = Math.max(cursor, to)
    }
    if (end - cursor > 0.3) segments.push([cursor, end])
    return segments
}

function metricBox(width, height, depth, radius, x, y, z) {
    const geometry = new RoundedBoxGeometry(width, height, depth, 2, radius)
    const positions = geometry.getAttribute('position')
    const normals = geometry.getAttribute('normal')
    const uvs = geometry.getAttribute('uv')
    for (let index = 0; index < positions.count; index += 1) {
        const px = positions.getX(index) + x
        const pz = positions.getZ(index) + z
        uvs.setXY(index, Math.abs(normals.getX(index)) > 0.7 ? pz : px, Math.abs(normals.getX(index)) > 0.7 ? positions.getY(index) : pz)
    }
    return geometry.translate(x, y, z)
}

export function createMuseumRoomRunnerGeometry(room, centerX, length) {
    const { width, height, centerY, edgeOffset, edgeWidth, edgeHeight, edgeY } = MUSEUM_ROOM_RUNNER
    const fabric = []
    const edges = []
    for (const [from, to] of museumRoomRunnerSegments(room, centerX, length)) {
        const middle = (from + to) / 2
        fabric.push(metricBox(to - from, height, width, 0.012, middle, centerY, room.centerZ))
        for (const direction of [-1, 1]) {
            edges.push(metricBox(to - from - 0.04, edgeHeight, edgeWidth, 0.008, middle, edgeY, room.centerZ + direction * edgeOffset))
        }
    }
    const merge = parts => {
        if (!parts.length) return null
        const merged = mergeGeometries(parts.map(part => part.index ? part.toNonIndexed() : part), false)
        parts.forEach(part => part.dispose())
        merged.computeBoundingSphere()
        return merged
    }
    return { fabric: merge(fabric), edges: merge(edges) }
}
