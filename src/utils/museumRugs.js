import { createMuseumRoundedBox, joinGeometries } from './museumPlainGeometry'
import * as THREE from 'three'

export const BENCH_PALETTES = [
    { base: '#342126', cushion: '#7a2f3d', frame: '#6e4b38', rugOuter: '#3e282c', rugInner: '#5b3940', rugBorder: '#8a744f', rugCenter: '#48292f' },
    { base: '#252c31', cushion: '#3f6676', frame: '#5b4334', rugOuter: '#273137', rugInner: '#3f535d', rugBorder: '#9a8257', rugCenter: '#30444e' },
    { base: '#352d22', cushion: '#7d6540', frame: '#7a5a3f', rugOuter: '#393128', rugInner: '#5b4e3d', rugBorder: '#a28958', rugCenter: '#493d30' },
    { base: '#222e25', cushion: '#3f6248', frame: '#5e4532', rugOuter: '#24332a', rugInner: '#46604a', rugBorder: '#b59a5c', rugCenter: '#2f4636' },
    { base: '#2e2230', cushion: '#6e3a5c', frame: '#5c4038', rugOuter: '#35243a', rugInner: '#6a4560', rugBorder: '#b8975e', rugCenter: '#4a2c4c' },
    { base: '#1f2d30', cushion: '#2f6a6c', frame: '#5b4334', rugOuter: '#1f3338', rugInner: '#3c676a', rugBorder: '#c0a468', rugCenter: '#28494e' },
    { base: '#232a32', cushion: '#46586a', frame: '#4e4238', rugOuter: '#252d36', rugInner: '#4a5a6a', rugBorder: '#b3a88c', rugCenter: '#33414f' },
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
export function createMuseumRugGeometry(benches, fringed = true) {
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
        const count = fringed ? Math.max(2, Math.floor((width - 0.06) / MUSEUM_RUG.fringePitch)) : 0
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
    const geometry = createMuseumRoundedBox(width, height, depth, 2, radius)
    const at = geometry.getAttribute('position').array
    const facing = geometry.getAttribute('normal').array
    const uvs = geometry.getAttribute('uv').array
    for (let corner = 0, to = 0; corner < at.length; corner += 3, to += 2) {
        const end = Math.abs(facing[corner]) > 0.7
        uvs[to] = end ? at[corner + 2] + z : at[corner] + x
        uvs[to + 1] = end ? at[corner + 1] : at[corner + 2] + z
        at[corner] += x
        at[corner + 1] += y
        at[corner + 2] += z
    }
    return geometry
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
        const merged = joinGeometries(parts.map(part => [part]))
        merged.computeBoundingSphere()
        return merged
    }
    return { fabric: merge(fabric), edges: merge(edges) }
}

// The hall's long carpet: a woven crimson field of ogee lattice and
// rosettes with a medallion each stride, between vine-scroll borders and
// gold guard lines. One tile is 3.1 m wide by 6.2 m long and repeats end to end.
export const MUSEUM_HALL_CARPET = Object.freeze({ width: 512, height: 1024, tileLength: 6.2 })

// A red of the hall's carpet as another room's wool would have it: the same
// depth, another hue. (Golds and creams are left alone.)
const WOOL = { green: [0.4, 0.5], blue: [0.62, 0.62], plum: [0.83, 0.5], teal: [0.51, 0.62], ochre: [0.095, 0.72], slate: [0.58, 0.32], midnight: [0.64, 0.55] }
function wool(dye) {
    const colour = new THREE.Color()
    const hsl = {}
    const mixed = new Map()
    return (hex, alpha = 1) => {
        if (mixed.has(hex + alpha)) return mixed.get(hex + alpha)
        colour.set(hex)
        if (WOOL[dye]) {
            colour.getHSL(hsl, THREE.SRGBColorSpace)
            colour.setHSL(WOOL[dye][0], Math.min(hsl.s, WOOL[dye][1]), hsl.l * (dye === 'ochre' ? 1.12 : 1), THREE.SRGBColorSpace)
        }
        const [r, g, b] = [1, 3, 5].map(at => parseInt(`#${colour.getHexString()}`.slice(at, at + 2), 16))
        mixed.set(hex + alpha, `rgba(${r},${g},${b},${alpha})`)
        return mixed.get(hex + alpha)
    }
}
function drawMuseumHallCarpet(context, dye = null) {
    const red = wool(dye)
    const { width, height } = MUSEUM_HALL_CARPET
    const random = pseudoRandom(977)
    const gold = '#c99f5c'
    const pale = '#ead0a0'
    const middle = width / 2
    context.fillStyle = red('#4a0f1a')
    context.fillRect(0, 0, width, height)
    const field = 96
    context.fillStyle = red('#7d2230')
    context.fillRect(field, 0, width - field * 2, height)
    // Abrash: the dye runs a little lighter and darker down the length.
    for (let y = 0; y < height; y += 4) {
        const wave = Math.sin(y / height * Math.PI * 6) * 0.05 + Math.sin(y / height * Math.PI * 14 + 1) * 0.03
        context.fillStyle = wave > 0 ? `rgba(255,150,130,${wave})` : `rgba(20,0,8,${-wave * 1.6})`
        context.fillRect(field, y, width - field * 2, 4)
    }
    const petal = (x, y, angle, length, wide, fill) => {
        context.save()
        context.translate(x, y)
        context.rotate(angle)
        context.fillStyle = fill
        context.beginPath()
        context.moveTo(0, 0)
        context.quadraticCurveTo(length * 0.45, -wide, length, 0)
        context.quadraticCurveTo(length * 0.45, wide, 0, 0)
        context.fill()
        context.restore()
    }
    const rosette = (x, y, petals, length, wide, fill, heart) => {
        for (let index = 0; index < petals; index += 1) petal(x, y, index / petals * Math.PI * 2, length, wide, fill)
        context.fillStyle = heart
        context.beginPath()
        context.arc(x, y, length * 0.26, 0, Math.PI * 2)
        context.fill()
    }
    // Field: an ogee lattice of leafy stems, a rosette in every cell.
    context.save()
    context.beginPath()
    context.rect(field, 0, width - field * 2, height)
    context.clip()
    const [cellX, cellY] = [80, 128]
    for (let column = -3; column <= 3; column += 1) {
        for (const side of [-1, 1]) {
            context.strokeStyle = red('#3a0814', 0.8)
            context.lineWidth = 5
            context.beginPath()
            for (let y = -8; y <= height + 8; y += 8) context.lineTo(middle + column * cellX + side * Math.cos(y / cellY * Math.PI * 2) * cellX / 4, y)
            context.stroke()
            context.strokeStyle = 'rgba(201,140,88,0.5)'
            context.lineWidth = 1.6
            context.stroke()
        }
        for (let row = 0; row <= height / cellY * 2; row += 1) {
            const y = row * cellY / 2
            const x = middle + (column + (row % 2 ? 0.5 : 0)) * cellX
            rosette(x, y, 8, 15, 5, red('#c46054', 0.72), 'rgba(226,186,120,0.8)')
            for (const up of [-1, 1]) petal(x, y + up * 18, up * Math.PI / 2, 16, 5, red('#420c1a', 0.85))
        }
    }
    context.restore()
    // Medallions on the centre line, whole across the tile's own joins.
    for (const y of [0, height / 2, height]) {
        const lozenge = (rx, ry, fill, stroke) => {
            context.beginPath()
            for (let step = 0; step <= 64; step += 1) {
                const angle = step / 64 * Math.PI * 2
                const lobe = 1 + 0.09 * Math.cos(angle * 8)
                context.lineTo(middle + Math.cos(angle) * rx * lobe, y + Math.sin(angle) * ry * lobe)
            }
            context.fillStyle = fill
            context.fill()
            context.strokeStyle = stroke
            context.lineWidth = 3
            context.stroke()
        }
        lozenge(92, 122, red('#3a0d18'), gold)
        lozenge(74, 100, red('#5e1624'), 'rgba(201,159,92,0.6)')
        rosette(middle, y, 16, 88, 9, red('#b24a44', 0.75), red('#3a0d18'))
        rosette(middle, y, 12, 58, 8, gold, red('#3a0d18'))
        rosette(middle, y, 8, 30, 7, pale, red('#7d2230'))
    }
    // Borders, mirrored: guard lines, then a vine with a palmette in each turn.
    for (const side of [-1, 1]) {
        const at = x => middle + side * (middle - x)
        const band = (from, to, fill) => {
            context.fillStyle = fill
            context.fillRect(Math.min(at(from), at(to)), 0, to - from, height)
        }
        band(0, 18, red('#2e0912'))
        band(18, 24, gold)
        band(24, 80, red('#2a1420'))
        band(80, 84, gold)
        band(84, 92, red('#2e0912'))
        band(92, 96, pale)
        for (let y = 4; y < height; y += 16) {
            context.fillStyle = gold
            context.fillRect(Math.min(at(85), at(91)), y, 6, 8)
        }
        context.strokeStyle = gold
        context.lineWidth = 3
        context.beginPath()
        for (let y = -8; y <= height + 8; y += 4) context.lineTo(at(52 + Math.sin(y / 128 * Math.PI * 2) * 15), y)
        context.stroke()
        for (let turn = 0; turn <= height / 64; turn += 1) {
            const y = turn * 64 + 32
            const lean = Math.sin(y / 128 * Math.PI * 2)
            rosette(at(52 - lean * 10), y, 7, 15, 5, red('#b5504c'), pale)
            for (const up of [-1, 1]) petal(at(52 + lean * 15), y, up * 0.9 + (side * lean > 0 ? Math.PI : 0), 17, 5, '#8f8a58')
        }
        for (let turn = 0; turn <= height / 64; turn += 1) petal(at(52), turn * 64, turn % 2 ? 0.7 : -0.7, 13, 4, red('#c98a6a'))
    }
    // The pile: every tuft of wool a shade off its neighbour.
    // (Laid one over another in an image of a dot to each, then drawn once: twenty-
    // six thousand little rectangles held the page up on their own.)
    const [across, down] = [Math.ceil(width / 2), Math.ceil(height / 3)]
    const pile = document.createElement('canvas')
    pile.width = across
    pile.height = down
    const strands = pile.getContext('2d')
    const image = strands.createImageData(across, down)
    const [light, dark] = [[255, 220, 190, 0.07], [10, 0, 4, 0.13]]
    const tufts = new Float32Array(across * down * 4)
    for (let index = 0; index < 26000; index += 1) {
        const [r, g, b, a] = random() < 0.5 ? light : dark
        const x = Math.floor(random() * width / 2)
        const at = (Math.floor(random() * height / 3) * across + x) * 4
        tufts[at] = r * a + tufts[at] * (1 - a)
        tufts[at + 1] = g * a + tufts[at + 1] * (1 - a)
        tufts[at + 2] = b * a + tufts[at + 2] * (1 - a)
        tufts[at + 3] = a + tufts[at + 3] * (1 - a)
    }
    for (let at = 0; at < tufts.length; at += 4) {
        const a = tufts[at + 3]
        if (!a) continue
        for (let tone = 0; tone < 3; tone += 1) image.data[at + tone] = tufts[at + tone] / a
        image.data[at + 3] = a * 255
    }
    strands.putImageData(image, 0, 0)
    context.imageSmoothingEnabled = false
    context.drawImage(pile, 0, 0, across * 2, down * 3)
    context.imageSmoothingEnabled = true
}

// One woven image serves the hall and every room runner; each lays it out with its own transform.
// A room's runner in its own wool, at half the size.
const carpets = new Map()
export function museumHallCarpetTexture(dye = null) {
    if (carpets.has(dye)) return carpets.get(dye)
    const canvas = document.createElement('canvas')
    const scale = dye ? 0.5 : 1
    canvas.width = MUSEUM_HALL_CARPET.width * scale
    canvas.height = MUSEUM_HALL_CARPET.height * scale
    const context = canvas.getContext('2d')
    context.scale(scale, scale)
    drawMuseumHallCarpet(context, dye)
    const carpet = new THREE.CanvasTexture(canvas)
    carpet.colorSpace = THREE.SRGBColorSpace
    carpet.wrapS = carpet.wrapT = THREE.RepeatWrapping
    carpet.anisotropy = 8
    carpets.set(dye, carpet)
    return carpet
}
export function layMuseumRunnerCarpet(texture, centerZ) {
    texture.matrixAutoUpdate = false
    texture.matrix.set(0, 1 / MUSEUM_ROOM_RUNNER.width, 0.5 - centerZ / MUSEUM_ROOM_RUNNER.width, 1 / MUSEUM_HALL_CARPET.tileLength, 0, 0, 0, 0, 1)
    return texture
}
