import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Painted fields for the flat coffered ceilings of the galleries and album
// wings, in the hall vault's colours: a gilt fillet and beads round a
// blue-green ground set with small stars. The picture is three cells by
// three (corners, edges, middle), laid out as many times as a field needs,
// so any size of field keeps its border's width and its corners' scrolls; a big
// field has a painted roundel in its middle as well.
const CELL = 192
const EDGE = 0.4
const atlases = new Map()

// Under the borders, a roundel for the middle of a big field: a sun behind a
// lens's iris, the moon's phases in a ring about it, and a wreath of rays.
function paintMedallion(context, x, y, r, { gold, leaf, star }) {
    const disc = (colour, radius, cx = x, cy = y) => { context.fillStyle = colour; context.beginPath(); context.arc(cx, cy, radius, 0, Math.PI * 2); context.fill() }
    const at = (angle, radius) => [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius]
    context.fillStyle = gold
    for (let ray = 0; ray < 32; ray += 1) leaf(...at(ray * Math.PI / 16, r * 0.76), ray * Math.PI / 16, r * (ray % 2 ? 0.13 : 0.24), r * 0.035)
    disc(gold, r * 0.77)
    disc('#17343f', r * 0.74)
    disc('#e8c883', r * 0.525)
    disc('#8f3a2e', r * 0.505)
    // The moon, waxing and waning round the ring.
    for (let phase = 0; phase < 12; phase += 1) {
        const [cx, cy] = at(phase * Math.PI / 6 - Math.PI / 2, r * 0.633)
        disc('#f0dfb4', r * 0.066, cx, cy)
        if (phase) disc('#17343f', r * 0.068, cx + (phase < 6 ? -1 : 1) * r * 0.132 * (phase < 6 ? 1 - phase / 6 : (phase - 6) / 6) * (phase === 6 ? 0 : 1), cy)
        context.fillStyle = gold
        star(...at((phase + 0.5) * Math.PI / 6 - Math.PI / 2, r * 0.633), r * 0.035)
    }
    // Iris blades, each lapped over the next, and the sun in the opening.
    for (let blade = 0; blade < 9; blade += 1) {
        const a = blade / 9 * Math.PI * 2
        context.beginPath()
        context.moveTo(...at(a, r * 0.49))
        context.arc(x, y, r * 0.49, a, a + 0.698)
        context.lineTo(...at(a + 1.25, r * 0.2))
        context.closePath()
        context.fillStyle = blade % 2 ? '#2f6f70' : '#24575f'
        context.fill()
        context.strokeStyle = gold
        context.lineWidth = r * 0.012
        context.stroke()
    }
    disc('#d99a3c', r * 0.21)
    disc('#f6e2a4', r * 0.15)
    context.fillStyle = '#f6e2a4'
    for (let ray = 0; ray < 16; ray += 1) leaf(...at(ray * Math.PI / 8, r * 0.13), ray * Math.PI / 8, r * (ray % 2 ? 0.1 : 0.17), r * 0.026)
}
function paintRoundel(theme, context, x, y, r, tools) {
    if (theme === 'stars') return paintMedallion(context, x, y, r, tools)
    const { gold, bead, ground, figure, leaf, star, sow } = tools
    const disc = (colour, radius, cx = x, cy = y) => { context.fillStyle = colour; context.beginPath(); context.arc(cx, cy, radius, 0, Math.PI * 2); context.fill() }
    const ring = (colour, radius, width) => { context.strokeStyle = colour; context.lineWidth = width; context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.stroke() }
    const at = (angle, radius) => [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius]
    const spin = (count, draw) => { for (let step = 0; step < count; step += 1) draw(step * Math.PI * 2 / count, step) }
    if (theme === 'leaves') {
        // A laurel wreath tied with gold, a great open flower inside it.
        ring('#7d6a34', r * 0.78, r * 0.02)
        for (const [away, colour, turn] of [[0.86, '#7f9152', 0.55], [0.72, '#a9b56a', -0.55], [0.79, '#c8c07c', 0.1]]) spin(30, angle => { context.fillStyle = colour; leaf(...at(angle, r * away), angle + Math.PI / 2 + turn, r * 0.17, r * 0.045) })
        spin(4, angle => { disc(gold, r * 0.05, ...at(angle, r * 0.79)); disc('#a83a44', r * 0.03, ...at(angle + 0.4, r * 0.7)); disc('#a83a44', r * 0.03, ...at(angle - 0.4, r * 0.7)) })
        for (const [count, reach, wide, colour] of [[12, 0.55, 0.12, gold], [12, 0.46, 0.1, '#e9d9a6'], [8, 0.3, 0.1, '#c06a4c']]) spin(count, angle => { context.fillStyle = colour; leaf(x, y, angle + count * 0.13, r * reach, r * wide) })
        disc(gold, r * 0.09)
    } else if (theme === 'compass') {
        // The winds: a rose of thirty-two points inside a graduated ring.
        disc('#24407a', r * 0.92); ring(gold, r * 0.9, r * 0.035); ring('#e8dcb8', r * 0.8, r * 0.012); ring(gold, r * 0.68, r * 0.02)
        spin(72, (angle, step) => { context.strokeStyle = '#e8dcb8'; context.lineWidth = r * 0.012; context.beginPath(); context.moveTo(...at(angle, r * 0.8)); context.lineTo(...at(angle, r * (step % 6 ? 0.76 : 0.7))); context.stroke() })
        const point = (angle, reach, half, light, dark) => [[half, light], [-half, dark]].forEach(([side, colour]) => { context.fillStyle = colour; context.beginPath(); context.moveTo(x, y); context.lineTo(...at(angle + side, r * reach * 0.36)); context.lineTo(...at(angle, r * reach)); context.closePath(); context.fill() })
        spin(16, angle => point(angle + Math.PI / 16, 0.4, 0.2, '#7f97c4', '#4a669e'))
        spin(8, angle => point(angle + Math.PI / 8, 0.52, 0.36, '#e0b45e', '#94651f'))
        spin(4, angle => point(angle + Math.PI / 4, 0.6, 0.5, '#d86a4a', '#8c3020'))
        spin(4, angle => point(angle, 0.72, 0.58, '#f4ead0', '#c3a86c'))
        disc(gold, r * 0.1); disc('#24407a', r * 0.06)
        context.fillStyle = '#e8dcb8'; star(x, y - r * 0.84, r * 0.07)
    } else if (theme === 'waves') {
        // Breakers running round a ship's sun.
        disc('#122c48', r * 0.92); ring(gold, r * 0.9, r * 0.03)
        for (const [away, size, colour] of [[0.74, 0.15, '#3f7f94'], [0.56, 0.13, '#6fb0b6'], [0.4, 0.1, '#bfe0dc']]) spin(Math.round(away * 26), angle => {
            const [cx, cy] = at(angle, r * away)
            context.strokeStyle = colour; context.lineWidth = r * 0.03; context.lineCap = 'round'
            context.beginPath()
            for (let step = 0; step <= 22; step += 1) { const t = step / 22; const a = angle + Math.PI / 2 + 2.6 - t * 6.2; const reach = r * size * (0.12 + 0.95 * t); context[step ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * reach, cy + Math.sin(a) * reach) }
            context.stroke()
        })
        disc(gold, r * 0.25); disc('#f2dfa8', r * 0.21)
        context.fillStyle = '#c8873a'; for (let ray = 0; ray < 16; ray += 1) leaf(...at(ray * Math.PI / 8, r * 0.06), ray * Math.PI / 8, r * 0.14, r * 0.025)
        context.fillStyle = figure
    } else if (theme === 'contours') {
        // A mountain from the map: contour lines closing on two summits, inside a graduated compass.
        disc('#223140', r * 0.92); ring(gold, r * 0.9, r * 0.03); ring(bead, r * 0.79, r * 0.012)
        spin(60, (angle, step) => { context.strokeStyle = bead; context.lineWidth = r * 0.012; context.beginPath(); context.moveTo(...at(angle, r * 0.79)); context.lineTo(...at(angle, r * (step % 5 ? 0.835 : 0.88))); context.stroke() })
        const height = (px, py) => Math.exp(-((px + 0.17) ** 2 + (py + 0.08) ** 2) * 7) + 0.72 * Math.exp(-((px - 0.32) ** 2 + (py - 0.2) ** 2) * 12) + 0.09 * Math.sin(px * 9 + 1) * Math.cos(py * 8)
        for (let level = 0; level < 9; level += 1) {
            const want = 0.1 + level * 0.105
            for (const [cx, cy] of [[-0.17, -0.08], [0.32, 0.2]]) {
                context.beginPath()
                let open = false
                for (let step = 0; step <= 120; step += 1) {
                    const angle = step / 120 * Math.PI * 2
                    let reach = 0
                    while (reach < 1.2 && height(cx + Math.cos(angle) * reach, cy + Math.sin(angle) * reach) > want) reach += 0.012
                    const [px, py] = [cx + Math.cos(angle) * reach, cy + Math.sin(angle) * reach]
                    if (reach < 0.02 || Math.hypot(px, py) > 0.75) { open = false; continue }
                    context[open ? 'lineTo' : 'moveTo'](x + px * r, y + py * r)
                    open = true
                }
                context.strokeStyle = level % 4 === 3 ? '#f2d490' : '#b4c8d6'
                context.lineWidth = r * (level % 4 === 3 ? 0.026 : 0.016)
                context.stroke()
            }
        }
        for (const [px, py] of [[-0.17, -0.08], [0.32, 0.2]]) { context.fillStyle = '#d8583c'; context.beginPath(); context.moveTo(x + px * r, y + (py - 0.05) * r); context.lineTo(x + (px + 0.045) * r, y + (py + 0.03) * r); context.lineTo(x + (px - 0.045) * r, y + (py + 0.03) * r); context.fill() }
        context.fillStyle = gold; star(x, y - r * 0.68, r * 0.09)
    } else if (theme === 'constellations') {
        // A planisphere: figures of stars joined by fine lines about the pole, the
        // Milky Way across them, inside a ring of hours with the moon on it.
        disc('#0a1030', r * 0.92)
        context.save()
        context.beginPath(); context.arc(x, y, r * 0.76, 0, Math.PI * 2); context.clip()
        for (let cloud = 0; cloud < 90; cloud += 1) {
            const along = (cloud / 89 - 0.5) * 1.7
            const off = 0.1 * Math.sin(cloud * 2.4) + 0.05 * Math.sin(cloud * 7.1)
            context.globalAlpha = 0.05
            disc('#a9b6ee', r * (0.09 + 0.05 * Math.sin(cloud * 1.7)), x + (along * 0.8 + off) * r, y + (along * -0.62 + off) * r)
        }
        context.globalAlpha = 1
        for (let speck = 0; speck < 150; speck += 1) { const angle = speck * 2.39996; disc(speck % 9 ? '#b9c3ee' : '#ffe9b4', r * (speck % 9 ? 0.0055 : 0.011), ...at(angle, r * 0.74 * Math.sqrt((speck + 0.5) / 150))) }
        context.restore()
        ring(gold, r * 0.9, r * 0.035); ring(bead, r * 0.78, r * 0.014); ring('rgba(201,165,88,0.55)', r * 0.44, r * 0.008)
        spin(24, (angle, step) => { context.strokeStyle = bead; context.lineWidth = r * 0.014; context.beginPath(); context.moveTo(...at(angle, r * 0.78)); context.lineTo(...at(angle, r * (step % 6 ? 0.825 : 0.87))); context.stroke() })
        for (const points of [[[-0.62, -0.02], [-0.5, -0.17], [-0.37, -0.2], [-0.22, -0.27], [-0.17, -0.44], [0.02, -0.41], [0.0, -0.24], [-0.22, -0.27]],
            [[0.3, -0.5], [0.4, -0.35], [0.52, -0.42], [0.6, -0.24], [0.7, -0.3]],
            [[0.18, 0.12], [0.46, 0.06], [0.36, 0.26], [0.42, 0.3], [0.48, 0.33], [0.32, 0.58], [0.6, 0.52]], [[0.36, 0.26], [0.18, 0.12]], [[0.48, 0.33], [0.46, 0.06]],
            [[-0.42, 0.2], [-0.24, 0.36], [-0.06, 0.52]], [[-0.36, 0.5], [-0.24, 0.36], [-0.14, 0.18]]]) {
            context.strokeStyle = 'rgba(233,220,176,0.8)'; context.lineWidth = r * 0.012
            context.beginPath(); points.forEach(([px, py], index) => context[index ? 'lineTo' : 'moveTo'](x + px * r, y + py * r)); context.stroke()
            context.fillStyle = '#fff4cf'
            points.forEach(([px, py], index) => star(x + px * r, y + py * r, r * (index % 3 ? 0.045 : 0.07)))
        }
        spin(4, (angle, step) => { const [cx, cy] = at(angle - Math.PI / 4, r * 0.84); disc('#f4e7bd', r * 0.05, cx, cy); if (step) disc('#0a1030', r * 0.052, cx + r * 0.03 * (step - 2 || 0.7), cy) })
        context.fillStyle = gold; star(x, y, r * 0.12)
    } else if (theme === 'roses') {
        // A rose window: petals within petals, and small roses round the rim.
        ring(gold, r * 0.9, r * 0.03); ring(bead, r * 0.63, r * 0.015)
        context.fillStyle = figure
        spin(12, angle => { context.fillStyle = figure; sow(...at(angle, r * 0.765), r * 0.12) })
        for (const [count, away, size, colour] of [[10, 0.38, 0.2, '#a8505e'], [8, 0.27, 0.18, '#cf7480'], [6, 0.16, 0.15, '#eaa2a6'], [4, 0.07, 0.1, '#f6d0cc']]) spin(count, angle => { disc('rgba(40,14,20,0.35)', r * size * 1.05, ...at(angle + count, r * away + 3)); disc(colour, r * size, ...at(angle + count, r * away)) })
        disc(gold, r * 0.045)
    } else {
        // One great sun, a face of plain gold and rays long and curled.
        ring(gold, r * 0.9, r * 0.03)
        spin(48, (angle, step) => { context.fillStyle = step % 2 ? gold : '#f0c86a'; leaf(...at(angle, r * 0.3), angle + (step % 2 ? 0.16 : 0), r * (step % 4 ? 0.36 : 0.54), r * 0.035) })
        disc('#7a4a1c', r * 0.355); disc('#f0c86a', r * 0.335); disc('#d89a3e', r * 0.25); disc(ground, r * 0.2)
        spin(8, angle => { context.fillStyle = '#f6dfa0'; leaf(x, y, angle, r * 0.18, r * 0.05) })
        disc(gold, r * 0.05)
    }
    return undefined
}

// Eight ceilings to go with eight colours of wall: each its own ground, its own
// small figure sown over it, and its own roundel.
const CEILINGS = {
    stars: { ground: '#2b515b', gold: '#cfa152', bead: '#e8c883', figure: '#e0ba70' },
    suns: { ground: '#5a1c26', gold: '#d8a850', bead: '#f0d08a', figure: '#e6b45c' },
    leaves: { ground: '#4a2030', gold: '#cda04e', bead: '#e6c684', figure: '#a9b56a' },
    compass: { ground: '#d8c9a4', gold: '#a9762c', bead: '#8a5a20', figure: '#33528f' },
    waves: { ground: '#1b3a5c', gold: '#cda456', bead: '#ecd9a8', figure: '#8fc4c6' },
    contours: { ground: '#46596b', gold: '#cbbd94', bead: '#d9d3bd', figure: '#c9d6de' },
    constellations: { ground: '#141d45', gold: '#c9a558', bead: '#e9dcb0', figure: '#f2eccb' },
    roses: { ground: '#2f4a40', gold: '#cfa256', bead: '#ecd2a0', figure: '#d98a94' },
}
export function museumCeilingAtlas(theme = 'stars') {
    if (atlases.has(theme)) return atlases.get(theme)
    const { ground, gold, bead, figure } = CEILINGS[theme]
    const canvas = document.createElement('canvas')
    // (Drawn at 576 a side, kept at 512, so a room's ceiling is never a big picture to send.)
    canvas.width = 512
    canvas.height = 1024
    const context = canvas.getContext('2d')
    context.scale(512 / (CELL * 3), 512 / (CELL * 3))
    const size = CELL * 3
    context.fillStyle = ground
    context.fillRect(0, 0, size, size * 2)
    let seed = 31
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
    for (let index = 0; index < 700; index += 1) {
        context.fillStyle = random() < 0.5 ? 'rgba(190,220,215,0.03)' : 'rgba(5,18,26,0.05)'
        context.fillRect(random() * size, random() * size, 10 + random() * 30, 1 + random() * 2)
    }
    context.strokeStyle = gold
    context.lineWidth = 15
    context.strokeRect(12, 12, size - 24, size - 24)
    context.lineWidth = 4
    context.strokeRect(50, 50, size - 100, size - 100)
    context.fillStyle = bead
    // Beads: a whole number to a cell, so edges meet however often they repeat.
    for (let at = CELL / 12; at < size; at += CELL / 6) for (const [x, y] of [[at, 35], [at, size - 35], [35, at], [size - 35, at]]) {
        if (Math.min(x, y, size - x, size - y) < 30) continue
        context.beginPath(); context.arc(x, y, 5, 0, Math.PI * 2); context.fill()
    }
    const leaf = (x, y, angle, length, wide) => {
        context.save()
        context.translate(x, y)
        context.rotate(angle)
        context.beginPath(); context.moveTo(0, 0)
        context.quadraticCurveTo(length * 0.4, -wide, length, 0)
        context.quadraticCurveTo(length * 0.4, wide, 0, 0)
        context.fill()
        context.restore()
    }
    const star = (x, y, r) => { for (let point = 0; point < 8; point += 1) leaf(x, y, point * Math.PI / 4, point % 2 ? r * 0.55 : r, r * 0.16) }
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        context.save()
        context.translate(size / 2, size / 2); context.scale(sx, sy); context.translate(-size / 2, -size / 2)
        context.strokeStyle = context.fillStyle = gold
        context.lineWidth = 6
        context.lineCap = 'round'
        for (const [a, b, c, d] of [[[62, 62], [80, 150], [165, 172], [146, 118]], [[62, 62], [150, 80], [172, 165], [118, 146]]]) {
            context.beginPath(); context.moveTo(...a); context.bezierCurveTo(...b, ...c, ...d); context.stroke()
        }
        for (const [x, y, angle, length] of [[66, 66, 0.785, 82], [84, 120, 2.4, 26], [120, 84, -0.85, 26]]) leaf(x, y, angle, length, 9)
        context.restore()
    }
    context.fillStyle = figure
    const dot = (x, y, r) => { context.beginPath(); context.arc(x, y, r, 0, Math.PI * 2); context.fill() }
    const figures = {
        stars: star, compass: (x, y, r) => { star(x, y, r); context.save(); context.fillStyle = gold; dot(x, y, r * 0.2); context.restore() },
        suns: (x, y, r) => { dot(x, y, r * 0.42); for (let ray = 0; ray < 12; ray += 1) leaf(x + Math.cos(ray * 0.5236) * r * 0.5, y + Math.sin(ray * 0.5236) * r * 0.5, ray * 0.5236, r * 0.5, r * 0.1) },
        leaves: (x, y, r) => { for (const [turn, long] of [[-1.57, 1.1], [-2.5, 0.85], [-0.64, 0.85], [1.57, 0.7]]) leaf(x, y + r * 0.2, turn, r * long, r * 0.3); context.save(); context.fillStyle = gold; dot(x, y + r * 0.2, r * 0.14); context.restore() },
        waves: (x, y, r) => {
            // A scallop: ribs fanned from the hinge.
            for (let rib = -3; rib <= 3; rib += 1) leaf(x, y + r * 0.7, -Math.PI / 2 + rib * 0.33, r * (1.5 - Math.abs(rib) * 0.1), r * 0.17)
        },
        contours: (x, y, r) => {
            // A little peak, its shaded side and its snow.
            const face = points => { context.beginPath(); points.forEach(([px, py], index) => context[index ? 'lineTo' : 'moveTo'](x + px * r, y + py * r)); context.fill() }
            context.save(); context.fillStyle = '#7d93a6'; face([[-0.9, 0.6], [-0.05, -0.75], [0.9, 0.6]]); context.fillStyle = '#55697c'; face([[-0.05, -0.75], [0.9, 0.6], [0.12, 0.6], [0.2, 0.05]])
            context.fillStyle = '#eef3f5'; face([[-0.05, -0.75], [-0.4, -0.2], [-0.16, -0.3], [0.02, -0.08], [0.16, -0.28], [0.34, -0.16]]); context.restore()
        },
        constellations: (x, y, r) => {
            // Four stars and the line that makes something of them.
            const points = [[-0.95, 0.35], [-0.3, -0.45], [0.35, 0.05], [1, -0.6]].map(([px, py]) => [x + px * r, y + py * r])
            context.save(); context.strokeStyle = 'rgba(242,236,203,0.55)'; context.lineWidth = 1.6
            context.beginPath(); points.forEach((point, index) => context[index ? 'lineTo' : 'moveTo'](...point)); context.stroke(); context.restore()
            points.forEach((point, index) => star(...point, r * [0.3, 0.46, 0.26, 0.4][index]))
        },
        roses: (x, y, r) => {
            for (let petal = 0; petal < 5; petal += 1) dot(x + Math.cos(petal * 1.257 - 1.57) * r * 0.42, y + Math.sin(petal * 1.257 - 1.57) * r * 0.42, r * 0.34)
            context.save(); context.fillStyle = bead; dot(x, y, r * 0.2); context.fillStyle = '#7f9a6a'
            for (let tip = 0; tip < 5; tip += 1) leaf(x + Math.cos(tip * 1.257 - 0.94) * r * 0.6, y + Math.sin(tip * 1.257 - 0.94) * r * 0.6, tip * 1.257 - 0.94, r * 0.5, r * 0.13)
            context.restore()
        },
    }
    const sow = figures[theme]
    // One to every cell that is not a corner.
    sow(size / 2, size / 2, 30)
    for (const [x, y] of [[size / 2, 118], [size / 2, size - 118], [118, size / 2], [size - 118, size / 2]]) sow(x, y, 20)
    paintRoundel(theme, context, size / 2, size * 1.5, size / 2 - 14, { ...CEILINGS[theme], leaf, star, sow })
    const atlas = new THREE.CanvasTexture(canvas)
    atlas.colorSpace = THREE.SRGBColorSpace
    atlas.anisotropy = 8
    atlases.set(theme, atlas)
    return atlas
}

// `fields` are { x, y, z, width, depth } in metres (y the ceiling's face), painted face down.
export function createMuseumCeilingFieldGeometry(fields) {
    const positions = []
    const uvs = []
    const index = []
    // Sizes of the cells across a field: two edges, and whole cells between.
    const divide = length => {
        const edge = Math.min(EDGE, length / 3)
        const middle = Math.max(1, Math.round((length - 2 * edge) / EDGE))
        return [edge, ...Array(middle).fill((length - 2 * edge) / middle), edge]
    }
    // Half a texel in, so a cell never takes its neighbour's colour.
    const span = (cell, count) => {
        const third = cell === 0 ? 0 : cell === count - 1 ? 2 : 1
        return [(third * CELL + 0.5) / (CELL * 3), ((third + 1) * CELL - 0.5) / (CELL * 3)]
    }
    for (const { x, y, z, width, depth } of fields) {
        const [columns, rows] = [divide(width), divide(depth)]
        let left = x - width / 2
        columns.forEach((w, column) => {
            let near = z - depth / 2
            rows.forEach((d, row) => {
                const [u0, u1] = span(column, columns.length)
                const [v0, v1] = span(row, rows.length)
                const at = positions.length / 3
                positions.push(left, y, near, left + w, y, near, left + w, y, near + d, left, y, near + d)
                uvs.push(u0, 0.5 + v0 / 2, u1, 0.5 + v0 / 2, u1, 0.5 + v1 / 2, u0, 0.5 + v1 / 2)
                index.push(at, at + 1, at + 2, at, at + 2, at + 3)
                near += d
            })
            left += w
        })
        // A roundel or a row of them down the middle of a field with room for it.
        const [short, long] = [Math.min(width, depth), Math.max(width, depth)]
        if (short < 1.7) continue
        const size = Math.min(2.3, short * 0.66)
        const count = Math.max(1, Math.round(long / (size * 1.75)))
        for (let roundel = 0; roundel < count; roundel += 1) {
            const along = ((roundel + 0.5) / count - 0.5) * long
            const [cx, cz] = width >= depth ? [x + along, z] : [x, z + along]
            const at = positions.length / 3
            const half = size / 2
            positions.push(cx - half, y - 0.003, cz - half, cx + half, y - 0.003, cz - half, cx + half, y - 0.003, cz + half, cx - half, y - 0.003, cz + half)
            uvs.push(0.01, 0.006, 0.99, 0.006, 0.99, 0.494, 0.01, 0.494)
            index.push(at, at + 1, at + 2, at, at + 2, at + 3)
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? -1 : 0)), 3))
    geometry.setIndex(index)
    geometry.computeBoundingSphere()
    return geometry
}

// The same painting on a wall: friezes of { position, facing, length, height },
// each its own strip of bordered panels about two metres long.
export function createMuseumFriezeGeometry(friezes) {
    const parts = friezes.flatMap(({ position, facing, length, height }) => {
        const panels = Math.max(1, Math.round(length / 2.1))
        const place = new THREE.Matrix4().makeRotationY(facing).setPosition(...position).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
        return Array.from({ length: panels }, (_, index) => createMuseumCeilingFieldGeometry([
            { x: ((index + 0.5) / panels - 0.5) * length, y: 0, z: 0, width: length / panels - 0.03, depth: height },
        ]).applyMatrix4(place))
    })
    const merged = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    merged.computeBoundingSphere()
    return merged
}

const paints = new Map()
export function museumCeilingPaint(theme = 'stars') {
    if (!paints.has(theme)) {
        const map = museumCeilingAtlas(theme)
        paints.set(theme, new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffe2b8', emissiveIntensity: theme === 'compass' ? 0.2 : 0.32, roughness: 0.75 }))
    }
    return paints.get(theme)
}
// The ceiling that goes with a wall's colour (museumRoomCharacter.js, albumBayDye).
export const museumCeilingFor = dye => ({ green: 'leaves', blue: 'compass', plum: 'roses', teal: 'waves', ochre: 'suns' })[dye] ?? 'stars'
