// Procedural canvas surfaces for the main gallery's architecture: walnut
// veneer for the hall's raised dado panels, a veined stone counter for the
// reception desk, frosted entrance glass and the lobby's two exhibition
// posters. Each is drawn once, on first use, and shared for the session.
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

// Frosted entrance glass: daylight brighter at the head, the blurred dark of
// clipped box hedges outside at the foot, an etched margin and faint streaks.
// It multiplies the glass's time-of-day colour, so dusk and night still tint it.
export function museumFrostedGlassTexture() {
    return canvasTexture('frosted-glass', 256, 512, (context, width, height) => {
        const random = seeded(5)
        const sky = context.createLinearGradient(0, 0, 0, height)
        sky.addColorStop(0, '#ffffff')
        sky.addColorStop(0.6, '#e6e9ea')
        sky.addColorStop(1, '#b4b8b4')
        context.fillStyle = sky
        context.fillRect(0, 0, width, height)
        context.filter = 'blur(10px)'
        for (let shrub = 0; shrub < 6; shrub += 1) {
            context.fillStyle = 'rgba(58, 70, 58, 0.55)'
            context.beginPath()
            context.ellipse(random() * width, height * (0.86 + random() * 0.06), 40 + random() * 40, 30 + random() * 26, 0, 0, Math.PI * 2)
            context.fill()
        }
        context.fillStyle = 'rgba(60, 66, 62, 0.5)'
        context.fillRect(0, height * 0.9, width, height * 0.1)
        context.filter = 'none'
        context.strokeStyle = 'rgba(255, 255, 255, 0.55)'
        context.lineWidth = 6
        context.strokeRect(16, 16, width - 32, height - 32)
        context.lineWidth = 1.5
        context.strokeRect(28, 28, width - 56, height - 56)
        for (let streak = 0; streak < 3; streak += 1) {
            const x = 40 + random() * (width - 80)
            const gradient = context.createLinearGradient(x, 0, x + 60, height)
            gradient.addColorStop(0, 'rgba(255, 255, 255, 0)')
            gradient.addColorStop(0.5, 'rgba(255, 255, 255, 0.16)')
            gradient.addColorStop(1, 'rgba(255, 255, 255, 0)')
            context.fillStyle = gradient
            context.beginPath()
            context.moveTo(x, 0)
            context.lineTo(x + 26, 0)
            context.lineTo(x + 86, height)
            context.lineTo(x + 60, height)
            context.fill()
        }
    })
}

// What the frosted doors pass after dark: a warm street lamp and a fainter
// one further off, lit windows across the street and the pavement's glow
// behind the hedges, all blurred by the frosting. Black where nothing shines;
// it is added to the glass's emission as the sky darkens.
export function museumStreetGlowTexture() {
    return canvasTexture('street-glow', 128, 256, (context, width, height) => {
        const random = seeded(11)
        context.fillStyle = '#000000'
        context.fillRect(0, 0, width, height)
        context.filter = 'blur(6px)'
        const pavement = context.createLinearGradient(0, height * 0.55, 0, height)
        pavement.addColorStop(0, 'rgba(255, 168, 92, 0)')
        pavement.addColorStop(0.75, 'rgba(255, 168, 92, 0.34)')
        pavement.addColorStop(1, 'rgba(255, 178, 104, 0.42)')
        context.fillStyle = pavement
        context.fillRect(0, height * 0.55, width, height * 0.45)
        for (let pane = 0; pane < 7; pane += 1) {
            context.fillStyle = `rgba(255, ${190 + Math.round(random() * 40)}, 130, ${0.1 + random() * 0.14})`
            context.fillRect(random() * width, height * (0.48 + random() * 0.14), 7 + random() * 6, 9 + random() * 6)
        }
        for (const [x, y, radius, alpha] of [[0.7, 0.36, 44, 0.95], [0.16, 0.5, 20, 0.5]]) {
            const lamp = context.createRadialGradient(x * width, y * height, 0, x * width, y * height, radius)
            lamp.addColorStop(0, `rgba(255, 214, 150, ${alpha})`)
            lamp.addColorStop(0.25, `rgba(255, 170, 90, ${alpha * 0.55})`)
            lamp.addColorStop(1, 'rgba(255, 150, 70, 0)')
            context.fillStyle = lamp
            context.fillRect(0, 0, width, height)
        }
        context.fillStyle = 'rgba(0, 0, 0, 0.85)'
        for (let shrub = 0; shrub < 5; shrub += 1) {
            context.beginPath()
            context.ellipse(random() * width, height * (0.88 + random() * 0.05), 20 + random() * 20, 14 + random() * 12, 0, 0, Math.PI * 2)
            context.fill()
        }
        context.fillRect(0, height * 0.93, width, height * 0.07)
    })
}

function posterText(context, text, x, y, size, color, { weight = 400, spacing = 0, font = 'Georgia, "Times New Roman", serif', maxWidth = 0 } = {}) {
    let fitted = size
    const apply = () => {
        context.font = `${weight} ${fitted}px ${font}`
        if ('letterSpacing' in context) context.letterSpacing = `${spacing * fitted}px`
    }
    apply()
    while (maxWidth && context.measureText(text).width > maxWidth && fitted > 10) {
        fitted -= 2
        apply()
    }
    context.fillStyle = color
    context.textAlign = 'center'
    context.fillText(text, x, y)
    if ('letterSpacing' in context) context.letterSpacing = '0px'
}

function drawLandscapePoster(context, width, height, random) {
    const sky = context.createLinearGradient(0, 0, 0, height * 0.7)
    sky.addColorStop(0, '#d9b9a0')
    sky.addColorStop(1, '#f1e2cc')
    context.fillStyle = sky
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#e9c78f'
    context.beginPath()
    context.arc(width * 0.64, height * 0.3, width * 0.13, 0, Math.PI * 2)
    context.fill()
    // Layered ridges, nearer ones darker.
    const ridges = ['#a9a294', '#7f8580', '#56625f', '#33403f']
    ridges.forEach((tone, index) => {
        const base = height * (0.44 + index * 0.07)
        const phase = random() * 10
        context.fillStyle = tone
        context.beginPath()
        context.moveTo(0, height)
        for (let x = 0; x <= width; x += 8) {
            const y = base - Math.abs(Math.sin(x * 0.006 + phase)) * height * 0.08 - Math.sin(x * 0.021 + phase * 2) * height * 0.015
            context.lineTo(x, y)
        }
        context.lineTo(width, height)
        context.fill()
    })
    context.fillStyle = '#1f2726'
    context.fillRect(0, height * 0.72, width, height * 0.28)
    posterText(context, 'LIGHT & DISTANCE', width / 2, height * 0.81, 58, '#efe3cc', { spacing: 0.12, maxWidth: width - 90 })
    context.fillStyle = '#c9a466'
    context.fillRect(width / 2 - 70, height * 0.835, 140, 3)
    posterText(context, 'Photographs from the Archive', width / 2, height * 0.885, 34, '#d8ccb6', { maxWidth: width - 90 })
    posterText(context, 'GALLERIES I – VII  ·  OPEN DAILY', width / 2, height * 0.945, 22, '#a99c86', { spacing: 0.14, maxWidth: width - 90 })
}

function drawAperturePoster(context, width, height) {
    context.fillStyle = '#243229'
    context.fillRect(0, 0, width, height)
    const cx = width / 2
    const cy = height * 0.37
    const outer = width * 0.33
    const inner = width * 0.12
    context.fillStyle = '#2f4035'
    context.beginPath()
    context.arc(cx, cy, outer * 1.18, 0, Math.PI * 2)
    context.fill()
    // Six iris blades around a hexagonal opening.
    for (let blade = 0; blade < 6; blade += 1) {
        const a = blade * Math.PI / 3
        const b = a + Math.PI / 3
        context.fillStyle = blade % 2 ? '#c8a564' : '#b48f52'
        context.beginPath()
        context.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner)
        context.lineTo(cx + Math.cos(a + 0.35) * outer, cy + Math.sin(a + 0.35) * outer)
        context.arc(cx, cy, outer, a + 0.35, b + 0.35)
        context.lineTo(cx + Math.cos(b) * inner, cy + Math.sin(b) * inner)
        context.closePath()
        context.fill()
        context.strokeStyle = 'rgba(36, 50, 41, 0.8)'
        context.lineWidth = 3
        context.stroke()
    }
    context.strokeStyle = '#e8dcc2'
    context.lineWidth = 5
    context.beginPath()
    context.arc(cx, cy, outer * 1.08, 0, Math.PI * 2)
    context.stroke()
    posterText(context, 'FIELD NOTES', width / 2, height * 0.76, 66, '#efe3cc', { spacing: 0.14, maxWidth: width - 90 })
    context.fillStyle = '#c9a466'
    context.fillRect(width / 2 - 70, height * 0.79, 140, 3)
    posterText(context, 'The cameras, the prints, the process', width / 2, height * 0.845, 32, '#d8ccb6', { maxWidth: width - 90 })
    posterText(context, 'THE PHOTOGRAPHY ARCHIVE  ·  EST. 2026', width / 2, height * 0.93, 22, '#a3a58f', { spacing: 0.14, maxWidth: width - 90 })
}

// Two exhibition posters side by side on one canvas: u 0..0.5 and 0.5..1.
export function museumLobbyPosterTexture() {
    return canvasTexture('lobby-posters', 1280, 880, (context, width, height) => {
        const random = seeded(31)
        const half = width / 2
        drawLandscapePoster(context, half, height, random)
        context.save()
        context.translate(half, 0)
        drawAperturePoster(context, half, height)
        context.restore()
        // A faint paper tooth over both.
        for (let speck = 0; speck < 5000; speck += 1) {
            context.fillStyle = random() < 0.5 ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.05)'
            context.fillRect(random() * width, random() * height, 2, 2)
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
