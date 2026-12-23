// Procedural canvas surfaces for the main gallery's architecture: walnut
// veneer for the hall's raised dado panels, a veined stone counter for the
// reception desk and frosted entrance glass, plus the street glow behind it.
// Each is drawn once, on first use, and shared for the session.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const cache = new Map()

function seeded(seed) {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6d2b79f5) >>> 0
        let value = state
        value = Math.imul(value ^ (value >>> 15), value | 1)
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296
    }
}

function canvasTexture(key, width, height, draw, { color = true, anisotropy = 4 } = {}) {
    if (cache.has(key)) return cache.get(key)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    draw(canvas.getContext('2d'), width, height)
    const texture = new THREE.CanvasTexture(canvas)
    if (color) texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = anisotropy
    cache.set(key, texture)
    return texture
}

// Flowing grain lines across a rectangle, `mirror` bookmatching the two halves.
function drawGrain(context, x, y, width, height, random, { lines = 70, vertical = false, mirror = false, light = '#7a5233', dark = '#2a190f' } = {}) {
    context.save()
    context.beginPath()
    context.rect(x, y, width, height)
    context.clip()
    const along = vertical ? height : width
    const across = vertical ? width : height
    for (let line = 0; line < lines; line += 1) {
        const offset = (line / lines) * across * 1.3 - across * 0.15
        const amplitude = 3 + random() * across * 0.06
        const frequency = (1.2 + random() * 2.4) / along * Math.PI * 2
        const phase = random() * Math.PI * 2
        context.strokeStyle = random() < 0.55 ? dark : light
        context.globalAlpha = 0.08 + random() * 0.22
        context.lineWidth = 0.6 + random() * 2.2
        context.beginPath()
        for (let step = 0; step <= 64; step += 1) {
            let t = (step / 64) * along
            if (mirror) t = Math.abs(t - along / 2)
            // A flame figure that rises toward the bookmatch seam.
            const flame = mirror ? (1 - t / (along / 2)) * across * 0.18 : 0
            const wave = offset + Math.sin(t * frequency + phase) * amplitude + Math.sin(t * frequency * 2.7 + phase) * amplitude * 0.3 - flame
            const u = (step / 64) * along
            const px = vertical ? x + wave : x + u
            const py = vertical ? y + u : y + wave
            if (step) context.lineTo(px, py)
            else context.moveTo(px, py)
        }
        context.stroke()
    }
    context.restore()
}

// A fielded walnut panel: crossbanded border, a bookmatched field and a gilt
// bead between them, under a soft varnish bloom. UV 0..1 spans the panel face.
export function museumVeneerPanelTexture() {
    return canvasTexture('veneer', 1024, 288, (context, width, height) => {
        const random = seeded(73)
        context.fillStyle = '#4b301e'
        context.fillRect(0, 0, width, height)
        const band = 30
        // Crossbanding: grain running across the border strips.
        drawGrain(context, 0, 0, width, band, random, { lines: 90, vertical: true, light: '#80583a' })
        drawGrain(context, 0, height - band, width, band, random, { lines: 90, vertical: true, light: '#80583a' })
        drawGrain(context, 0, 0, band, height, random, { lines: 14, light: '#80583a' })
        drawGrain(context, width - band, 0, band, height, random, { lines: 14, light: '#80583a' })
        context.fillStyle = '#63412a'
        context.fillRect(band + 6, band + 6, width - 2 * band - 12, height - 2 * band - 12)
        drawGrain(context, band + 6, band + 6, width - 2 * band - 12, height - 2 * band - 12, random, { lines: 110, mirror: true })
        // The bookmatch seam down the middle of the field.
        context.globalAlpha = 0.25
        context.fillStyle = '#24150c'
        context.fillRect(width / 2 - 1, band + 6, 2, height - 2 * band - 12)
        // Gilt bead with its shadow line, inside the crossband.
        context.globalAlpha = 1
        context.strokeStyle = '#2a1a10'
        context.lineWidth = 4
        context.strokeRect(band + 3, band + 4, width - 2 * band - 6, height - 2 * band - 6)
        context.strokeStyle = '#c29a5a'
        context.lineWidth = 3
        context.strokeRect(band + 2, band + 2, width - 2 * band - 4, height - 2 * band - 4)
        // Marquetry: a compass star in holly, box and ebony in the middle, a fan in every corner.
        const [cx, cy] = [width / 2, height / 2]
        const wedge = (angle, reach, half, colour) => {
            context.fillStyle = colour
            context.beginPath(); context.moveTo(cx, cy)
            context.lineTo(cx + Math.cos(angle - half) * reach * 0.34, cy + Math.sin(angle - half) * reach * 0.34)
            context.lineTo(cx + Math.cos(angle) * reach, cy + Math.sin(angle) * reach)
            context.closePath(); context.fill()
        }
        context.fillStyle = '#2a180e'
        context.beginPath(); context.arc(cx, cy, 66, 0, Math.PI * 2); context.fill()
        for (const [ring, line] of [[66, 4], [58, 1.5]]) { context.strokeStyle = '#c29a5a'; context.lineWidth = line; context.beginPath(); context.arc(cx, cy, ring, 0, Math.PI * 2); context.stroke() }
        for (const [count, reach, half, offset] of [[16, 34, 0.3, Math.PI / 16], [8, 46, 0.42, Math.PI / 8], [8, 57, 0.52, 0]]) for (let ray = 0; ray < count; ray += 1) {
            const angle = offset + ray / count * Math.PI * 2
            wedge(angle, reach, half, '#e2c48c')
            wedge(angle, reach, -half, count === 8 && !offset ? '#8a4a26' : '#5c351c')
        }
        for (const sx of [0, 1]) for (const sy of [0, 1]) for (let rib = 0; rib < 6; rib += 1) {
            const [x, y] = [sx ? width - band - 6 : band + 6, sy ? height - band - 6 : band + 6]
            const from = (sx ? Math.PI : 0) + (sx === sy ? 0 : -Math.PI / 2) + (sx && !sy ? Math.PI : 0) + (!sx && sy ? 0 : 0)
            context.fillStyle = rib % 2 ? '#d9b980' : '#7a4524'
            context.beginPath(); context.moveTo(x, y); context.arc(x, y, 44, from + rib * Math.PI / 12, from + (rib + 1) * Math.PI / 12); context.closePath(); context.fill()
        }
        // Varnish bloom: lighter toward the top, darker toward the skirting.
        const bloom = context.createLinearGradient(0, 0, 0, height)
        bloom.addColorStop(0, 'rgba(255, 226, 180, 0.10)')
        bloom.addColorStop(0.55, 'rgba(255, 226, 180, 0)')
        bloom.addColorStop(1, 'rgba(0, 0, 0, 0.22)')
        context.fillStyle = bloom
        context.fillRect(0, 0, width, height)
    })
}

// A warm limestone counter top with soft grey veins and fine speckle.
export function museumCounterStoneTexture() {
    return canvasTexture('counter-stone', 1536, 512, (context, width, height) => {
        const random = seeded(19)
        context.fillStyle = '#dcd2c2'
        context.fillRect(0, 0, width, height)
        for (let cloud = 0; cloud < 60; cloud += 1) {
            const x = random() * width
            const y = random() * height
            const r = 40 + random() * 160
            const gradient = context.createRadialGradient(x, y, 0, x, y, r)
            const tone = random() < 0.5 ? '200, 186, 166' : '236, 229, 216'
            gradient.addColorStop(0, `rgba(${tone}, 0.35)`)
            gradient.addColorStop(1, `rgba(${tone}, 0)`)
            context.fillStyle = gradient
            context.fillRect(x - r, y - r, r * 2, r * 2)
        }
        for (let vein = 0; vein < 16; vein += 1) {
            let x = random() * width
            let y = random() * height
            let heading = (random() - 0.5) * 1.2
            context.strokeStyle = random() < 0.7 ? '#9e9284' : '#b7a58c'
            context.globalAlpha = 0.18 + random() * 0.3
            context.lineWidth = 0.6 + random() * 1.8
            context.beginPath()
            context.moveTo(x, y)
            for (let step = 0; step < 50; step += 1) {
                heading += (random() - 0.5) * 0.5
                x += Math.cos(heading) * 14
                y += Math.sin(heading) * 14 * 0.6
                context.lineTo(x, y)
            }
            context.stroke()
        }
        context.globalAlpha = 1
        for (let speck = 0; speck < 2600; speck += 1) {
            context.fillStyle = random() < 0.5 ? 'rgba(120, 104, 86, 0.25)' : 'rgba(250, 246, 238, 0.35)'
            context.fillRect(random() * width, random() * height, 1.5, 1.5)
        }
    })
}

let veneerMaterial = null
// One shared walnut material for every raised panel in the hall.
export function museumVeneerMaterial() {
    veneerMaterial ??= new THREE.MeshStandardMaterial({ map: museumVeneerPanelTexture(), roughness: 0.46, metalness: 0, color: '#ffeedd' })
    return veneerMaterial
}

// Raised wainscot panels in a wall's local frame (x along the wall, y up,
// +z out of the wall face at z = 0): a moulded frame, a painted field and the
// walnut veneer, stepping out `depths` = [frame, field, veneer] in metres.
// Returns three merged geometries, one per material.
export function createMuseumRaisedPanels(panels, depths = [0.03, 0.018, 0.014], rounded) {
    const layers = [[], [], []]
    const unit = rounded ?? new THREE.BoxGeometry(1, 1, 1)
    for (const { x, y, width, height } of panels) {
        const insets = [[0, 0], [0.16, 0.16], [0.4, 0.32]]
        let z = 0
        depths.forEach((depth, layer) => {
            const [insetW, insetH] = insets[layer]
            // Each layer overlaps the one behind by 4 mm so no seam opens.
            const back = Math.max(0, z - 0.004)
            const front = z + depth
            layers[layer].push(unit.clone().scale(width - insetW, height - insetH, front - back).translate(x, y, (back + front) / 2))
            z = front
        })
    }
    return layers.map(parts => {
        const merged = mergeGeometries(parts.map(part => (part.index ? part.toNonIndexed() : part)), false)
        parts.forEach(part => part.dispose())
        return merged
    })
}

const PLACE = { matrix: new THREE.Matrix4(), position: new THREE.Vector3(), rotation: new THREE.Quaternion(), euler: new THREE.Euler(), scale: new THREE.Vector3() }
// Static parts that share one material, baked into one geometry (one draw):
// each [geometry, position, scale, rotation] exactly as its mesh placed it.
export function mergeMuseumPlacedParts(parts) {
    const pieces = parts.map(([geometry, position = [0, 0, 0], scale = [1, 1, 1], rotation = [0, 0, 0]]) => {
        const piece = geometry.index ? geometry.toNonIndexed() : geometry.clone()
        piece.clearGroups()
        PLACE.matrix.compose(PLACE.position.fromArray(position), PLACE.rotation.setFromEuler(PLACE.euler.fromArray(rotation)), PLACE.scale.fromArray(scale))
        return piece.applyMatrix4(PLACE.matrix)
    })
    const merged = mergeGeometries(pieces, false)
    pieces.forEach(piece => piece.dispose())
    return merged
}

// Lamplight falling on a counter: brightest a little in front of the lamp,
// gone before the edges.
let lampPool = null
export function museumLampPoolTexture() {
    if (lampPool) return lampPool
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const context = canvas.getContext('2d')
    context.fillStyle = '#000000'
    context.fillRect(0, 0, 128, 128)
    const gradient = context.createRadialGradient(64, 46, 0, 64, 60, 62)
    gradient.addColorStop(0, '#ffd592')
    gradient.addColorStop(0.3, '#c08a45')
    gradient.addColorStop(0.65, '#3d2610')
    gradient.addColorStop(1, '#000000')
    context.fillStyle = gradient
    context.fillRect(0, 0, 128, 128)
    lampPool = new THREE.CanvasTexture(canvas)
    lampPool.colorSpace = THREE.SRGBColorSpace
    return lampPool
}
