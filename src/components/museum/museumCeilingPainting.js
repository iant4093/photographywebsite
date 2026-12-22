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
let atlas = null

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
export function museumCeilingAtlas() {
    if (atlas) return atlas
    const canvas = document.createElement('canvas')
    canvas.width = CELL * 3
    canvas.height = CELL * 6
    const context = canvas.getContext('2d')
    const size = CELL * 3
    const gold = '#cfa152'
    context.fillStyle = '#2b515b'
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
    context.fillStyle = '#e8c883'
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
    context.fillStyle = '#e0ba70'
    // One star to every cell that is not a corner.
    star(size / 2, size / 2, 30)
    for (const [x, y] of [[size / 2, 118], [size / 2, size - 118], [118, size / 2], [size - 118, size / 2]]) star(x, y, 20)
    paintMedallion(context, size / 2, size * 1.5, size / 2 - 14, { gold, leaf, star })
    atlas = new THREE.CanvasTexture(canvas)
    atlas.colorSpace = THREE.SRGBColorSpace
    atlas.anisotropy = 8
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

let paint = null
export function museumCeilingPaint() {
    const map = museumCeilingAtlas()
    return paint ??= new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffe2b8', emissiveIntensity: 0.32, roughness: 0.75 })
}
