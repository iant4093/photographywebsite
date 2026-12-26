// The wheelchair's materials: upholstery, brushed frame metal, tyre rubber
// and the boost pack's painted atlas, each a colour canvas plus a surface
// canvas (red: height for the bump, green: roughness, blue: metalness).
// Every one has the same set of maps, so all four share a single shader
// program. Painted once, on first use, from a few hundred vector strokes
// (no per-pixel loops), and shared by every chair.
import * as THREE from 'three'
import { wearOneShader } from './museumOneShader'

function seeded(seed) {
    let state = (Math.imul(seed, 2654435761) >>> 0) || 1
    return () => {
        state ^= state << 13
        state ^= state >>> 17
        state ^= state << 5
        return (state >>> 0) / 4294967296
    }
}

function canvasTexture(size, draw, color) {
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    let context
    try {
        context = canvas.getContext('2d')
    } catch {
        context = null
    }
    if (!context) return null
    draw(context, size)
    const texture = new THREE.CanvasTexture(canvas)
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.anisotropy = 4
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
    return texture
}

// Draws `paint(x, y)` again across each edge it reaches, so the texture tiles.
function wrapped(size, x, y, reach, paint) {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
        if (x + dx + reach < 0 || x + dx - reach > size || y + dy + reach < 0 || y + dy - reach > size) continue
        paint(x + dx, y + dy)
    }
}
function blot(context, size, x, y, radius, colour) {
    wrapped(size, x, y, radius, (px, py) => {
        const gradient = context.createRadialGradient(px, py, 0, px, py, radius)
        gradient.addColorStop(0, colour)
        gradient.addColorStop(1, colour.replace(/[\d.]+\)$/, '0)'))
        context.fillStyle = gradient
        context.fillRect(px - radius, py - radius, radius * 2, radius * 2)
    })
}
function pattern(context, cell, draw) {
    const tile = document.createElement('canvas')
    tile.width = tile.height = cell
    draw(tile.getContext('2d'))
    return context.createPattern(tile, 'repeat')
}

// ---------------------------------------------------------------- fabric

// A plain weave (4 px threads, about 2.3 mm at the seat's scale) with
// slubs, fibre fuzz and worn, flattened patches.
function fabricWear(size) {
    const random = seeded(11)
    return Array.from({ length: 26 }, (_, i) => ({ x: random() * size, y: random() * size, r: size * (0.05 + random() * 0.13), worn: i < 16 }))
}
function weave(context, size, [light, mid, dark]) {
    context.fillStyle = pattern(context, 8, tile => {
        tile.fillStyle = dark
        tile.fillRect(0, 0, 8, 8)
        for (const [x, y, across] of [[0, 0, true], [4, 4, true], [4, 0, false], [0, 4, false]]) {
            tile.fillStyle = mid
            tile.fillRect(x + (across ? 0 : 0.5), y + (across ? 0.5 : 0), across ? 4 : 3, across ? 3 : 4)
            tile.fillStyle = light
            tile.fillRect(x + (across ? 0.5 : 1.5), y + (across ? 1.5 : 0.5), across ? 3 : 1, across ? 1 : 3)
        }
    })
    context.fillRect(0, 0, size, size)
}
function paintFabric(context, size) {
    const random = seeded(3)
    context.fillStyle = '#3d606c'
    context.fillRect(0, 0, size, size)
    context.globalAlpha = 0.85
    weave(context, size, ['#527a87', '#426773', '#2a434b'])
    context.globalAlpha = 1
    // Slubs: a few thicker, lighter or darker runs of yarn.
    for (let i = 0; i < 90; i += 1) {
        const y = Math.floor(random() * size / 4) * 4 + 1
        const x = random() * size
        const length = 12 + random() * 70
        context.fillStyle = random() < 0.5 ? 'rgba(150,185,190,0.09)' : 'rgba(5,15,18,0.12)'
        wrapped(size, x + length / 2, y, length, px => context.fillRect(px - length / 2, y, length, 2))
    }
    for (let i = 0; i < 2400; i += 1) {
        context.fillStyle = random() < 0.5 ? 'rgba(170,200,205,0.12)' : 'rgba(0,8,10,0.16)'
        context.fillRect(random() * size, random() * size, 1, 1)
    }
    for (const { x, y, r, worn } of fabricWear(size)) {
        blot(context, size, x, y, r, worn ? 'rgba(128,156,160,0.10)' : 'rgba(8,12,12,0.14)')
    }
}
function paintFabricSurface(context, size) {
    context.fillStyle = 'rgb(110,215,0)'
    context.fillRect(0, 0, size, size)
    weave(context, size, ['rgb(215,215,0)', 'rgb(160,215,0)', 'rgb(40,220,0)'])
    // Worn patches: the pile flattened and a little shinier.
    for (const { x, y, r, worn } of fabricWear(size)) if (worn) blot(context, size, x, y, r, 'rgba(120,165,0,0.45)')
}

// ----------------------------------------------------------------- metal

// Brushed aluminium: fine streaks along u, a few scratches and smudges.
function metalStrokes(size) {
    const random = seeded(5)
    const streaks = Array.from({ length: 520 }, () => ({
        x: random() * size, y: random() * size, length: 20 + random() * size, light: random() < 0.55, alpha: 0.04 + random() * 0.12,
    }))
    const scratches = Array.from({ length: 26 }, () => {
        const angle = (random() - 0.5) * 1.2
        const length = 5 + random() * 26
        return { x: random() * size, y: random() * size, dx: Math.cos(angle) * length, dy: Math.sin(angle) * length }
    })
    const smudges = Array.from({ length: 9 }, () => ({ x: random() * size, y: random() * size, r: 14 + random() * 40 }))
    return { streaks, scratches, smudges }
}
function paintMetalLayer(context, size, { base, light, dark, scratch, smudge }) {
    const { streaks, scratches, smudges } = metalStrokes(size)
    context.fillStyle = base
    context.fillRect(0, 0, size, size)
    for (const { x, y, length, light: isLight, alpha } of streaks) {
        context.fillStyle = (isLight ? light : dark).replace('A', alpha.toFixed(3))
        context.fillRect(x, Math.floor(y), length, 1)
        if (x + length > size) context.fillRect(x - size, Math.floor(y), length, 1)
    }
    context.strokeStyle = scratch
    context.lineWidth = 0.7
    context.beginPath()
    for (const { x, y, dx, dy } of scratches) {
        context.moveTo(x, y)
        context.lineTo(x + dx, y + dy)
    }
    context.stroke()
    for (const { x, y, r } of smudges) blot(context, size, x, y, r, smudge)
}
const paintMetal = (context, size) => paintMetalLayer(context, size, {
    base: '#d9dde0', light: 'rgba(255,255,255,A)', dark: 'rgba(120,128,134,A)', scratch: 'rgba(250,252,255,0.35)', smudge: 'rgba(90,86,80,0.06)',
})
const paintMetalSurface = (context, size) => paintMetalLayer(context, size, {
    base: 'rgb(128,88,195)', light: 'rgba(190,70,195,A)', dark: 'rgba(70,115,195,A)', scratch: 'rgba(60,150,195,0.6)', smudge: 'rgba(128,170,150,0.35)',
})

// ---------------------------------------------------------------- rubber

// The tyre round its tube (see museumWheelchairModel's tyre): tread at the
// top and bottom edges (v = 0 wraps), sidewalls with moulded ribs and
// lettering, the plain bead (also the push handles' grips) at the middle.
// Eight tread blocks across, with chevron sipes.
const row = (size, v) => (1 - v) * size
function paintTyreLayer(context, size, colours) {
    const random = seeded(9)
    const { base, sidewall, rib, letter, block, groove, dust, stipple } = colours
    context.fillStyle = base
    context.fillRect(0, 0, size, size)
    for (const [v0, v1] of [[0.17, 0.43], [0.57, 0.83]]) {
        context.fillStyle = sidewall
        context.fillRect(0, row(size, v1), size, (v1 - v0) * size)
    }
    context.fillStyle = rib
    for (const v of [0.2, 0.215, 0.39, 0.405, 0.595, 0.61, 0.785, 0.8]) context.fillRect(0, row(size, v), size, 1.5)
    // Moulded lettering: short runs of raised blocks on each sidewall.
    context.fillStyle = letter
    for (const v of [0.3, 0.7]) {
        let x = random() * 20
        while (x < size - 30) {
            const letters = 3 + Math.floor(random() * 6)
            for (let i = 0; i < letters; i += 1) {
                const width = 2 + Math.floor(random() * 3)
                context.fillRect(x, row(size, v) - 3, width, 6)
                x += width + 2
            }
            x += 18 + random() * 40
        }
    }
    // Tread: blocks over v 0.88..1 and 0..0.12, the centre groove on v = 0.
    const half = 0.13 * size
    context.fillStyle = block
    context.fillRect(0, 0, size, half)
    context.fillRect(0, size - half, size, half)
    context.strokeStyle = groove
    context.lineCap = 'butt'
    const blocks = 8
    const pitch = size / blocks
    for (let i = 0; i <= blocks; i += 1) {
        const x = i * pitch
        context.lineWidth = 3
        context.beginPath()
        // Chevrons pointing round the wheel, mirrored either side of the centre.
        context.moveTo(x, 2)
        context.lineTo(x + pitch * 0.45, half - 4)
        context.moveTo(x, size - 2)
        context.lineTo(x + pitch * 0.45, size - half + 4)
        context.stroke()
        context.lineWidth = 1.5
        context.beginPath()
        context.moveTo(x + pitch * 0.5, 6)
        context.lineTo(x + pitch * 0.72, half * 0.62)
        context.moveTo(x + pitch * 0.5, size - 6)
        context.lineTo(x + pitch * 0.72, size - half * 0.62)
        context.stroke()
    }
    context.fillStyle = groove
    context.fillRect(0, 0, size, 2.5)
    context.fillRect(0, size - 2.5, size, 2.5)
    context.fillRect(0, half - 1, size, 2)
    context.fillRect(0, size - half - 1, size, 2)
    // Dust worn into the tread, and a fine stipple everywhere.
    for (let i = 0; i < 700; i += 1) {
        const y = random() < 0.5 ? random() * half : size - random() * half
        context.fillStyle = dust
        context.fillRect(random() * size, y, 1 + random() * 1.5, 1)
    }
    context.fillStyle = stipple
    for (let i = 0; i < 1400; i += 1) context.fillRect(random() * size, random() * size, 1, 1)
}
const paintRubber = (context, size) => paintTyreLayer(context, size, {
    base: '#1d2023', sidewall: '#212427', rib: 'rgba(58,62,66,0.7)', letter: '#2d3134', block: '#24272a',
    groove: '#0b0c0d', dust: 'rgba(110,100,86,0.22)', stipple: 'rgba(70,74,78,0.35)',
})
const paintRubberSurface = (context, size) => paintTyreLayer(context, size, {
    base: 'rgb(128,205,0)', sidewall: 'rgb(118,180,0)', rib: 'rgba(185,180,0,0.8)', letter: 'rgb(190,175,0)', block: 'rgb(200,235,0)',
    groove: 'rgb(25,240,0)', dust: 'rgba(170,250,0,0.4)', stipple: 'rgba(95,215,0,0.5)',
})

// ------------------------------------------------------------- boost pack

// The pack's atlas (museumWheelchairModel): booster skin over v 0..0.6 (u
// round it: 0.25 is the right booster's outer side, 0.75 the left's),
// nozzle bell 0.6..0.7, bare trim and the bell's sooty inside 0.7..0.72,
// the backplate's face 0.72..1 (u across it, seen from behind).
function packChips(size) {
    const random = seeded(21)
    const chips = []
    const near = [[0.04, 0.075, 50], [0.29, 0.31, 22], [0.44, 0.46, 22], [0.5, 0.6, 46], [0.06, 0.5, 50], [0.73, 1, 40]]
    for (const [v0, v1, count] of near) for (let i = 0; i < count; i += 1) {
        const x = random() * size
        const y = row(size, v0 + random() * (v1 - v0))
        const r = 0.5 + random() * random() * 2.6
        const points = Array.from({ length: 5 }, (_, k) => {
            const angle = k / 5 * Math.PI * 2 + random() * 0.8
            const reach = r * (0.5 + random() * 0.7)
            return [x + Math.cos(angle) * reach, y + Math.sin(angle) * reach * 0.8]
        })
        chips.push(points)
    }
    return chips
}
function textAlong(context, text, x, v0, v1, size, upright, font) {
    context.save()
    context.translate(x, row(size, (v0 + v1) / 2))
    context.rotate(upright ? Math.PI / 2 : -Math.PI / 2)
    context.font = font
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(text, 0, 0)
    context.restore()
}
function paintPackLayer(context, size, c, surface) {
    const band = (v0, v1, fill) => {
        context.fillStyle = fill
        context.fillRect(0, row(size, v1), size, (v1 - v0) * size)
    }
    // Booster skin.
    band(0.04, 0.6, c.paint)
    band(0, 0.04, c.flange)
    context.fillStyle = c.rivet
    for (let i = 0; i < 12; i += 1) {
        context.beginPath()
        context.arc((i + 0.5) / 12 * size, row(size, 0.022), 2.2, 0, Math.PI * 2)
        context.fill()
    }
    band(0.04, 0.16, c.stripe) // the nose fairing
    band(0.16, 0.166, c.pinstripe)
    // Panel lines round the body and along it, with rivets beside them.
    for (const v of [0.3, 0.45]) {
        band(v - 0.002, v + 0.002, c.panel)
        context.fillStyle = c.rivet
        for (let i = 0; i < 32; i += 1) context.fillRect((i + 0.5) / 32 * size - 1, row(size, v + 0.012) - 1, 2, 2)
    }
    context.fillStyle = c.panel
    for (const u of [0, 0.5, 1]) context.fillRect(u * size - 1, row(size, 0.52), 2, (0.52 - 0.166) * size)
    // Hazard ring before the tail.
    band(0.52, 0.56, c.hazard)
    context.save()
    context.beginPath()
    context.rect(0, row(size, 0.56), size, 0.04 * size)
    context.clip()
    context.strokeStyle = c.hazardStripe
    context.lineWidth = 6
    context.beginPath()
    for (let x = -24; x < size + 24; x += 16) {
        context.moveTo(x, row(size, 0.56))
        context.lineTo(x + 20, row(size, 0.52))
    }
    context.stroke()
    context.restore()
    // Markings on each booster's outer side, reading front to back from that
    // side: a model number, an aft-pointing chevron and a small data plate.
    for (const [u, upright] of [[0.25, true], [0.75, false]]) {
        const x = u * size
        context.fillStyle = c.decal
        textAlong(context, 'MK·II', x, 0.19, 0.28, size, upright, `bold ${Math.round(size * 0.05)}px sans-serif`)
        context.fillStyle = c.decalAccent
        context.beginPath()
        const vy = v => row(size, v)
        context.moveTo(x - 9, vy(0.36))
        context.lineTo(x, vy(0.4))
        context.lineTo(x + 9, vy(0.36))
        context.lineTo(x + 9, vy(0.375))
        context.lineTo(x, vy(0.415))
        context.lineTo(x - 9, vy(0.375))
        context.closePath()
        context.fill()
        const side = upright ? -1 : 1
        context.fillStyle = c.plate
        context.fillRect(x + side * 22 - 9, vy(0.42), 18, 0.07 * size)
        context.fillStyle = c.plateText
        for (let i = 0; i < 4; i += 1) context.fillRect(x + side * 22 - 6 + i * 3.5, vy(0.415), 1.2, 0.06 * size)
    }
    // Soot towards the tail.
    const soot = context.createLinearGradient(0, row(size, 0.545), 0, row(size, 0.6))
    soot.addColorStop(0, c.sootClear)
    soot.addColorStop(1, c.soot)
    context.fillStyle = soot
    context.fillRect(0, row(size, 0.6), size, 0.055 * size)
    // Nozzle bell: heat tint from the throat to the exit.
    const bell = context.createLinearGradient(0, row(size, 0.6), 0, row(size, 0.7))
    c.bell.forEach(([at, colour]) => bell.addColorStop(at, colour))
    context.fillStyle = bell
    context.fillRect(0, row(size, 0.7), size, 0.1 * size)
    band(0.7, 0.72, c.trim)
    band(0.704, 0.72, c.inside)
    // Backplate: anodised panel, inset border, corner bolts, accent stripes, the pod's grille.
    band(0.72, 1, c.backplate)
    const top = row(size, 1)
    const bottom = row(size, 0.72)
    context.strokeStyle = c.border
    context.lineWidth = 2
    context.strokeRect(8, top + 7, size - 16, bottom - top - 14)
    context.fillStyle = c.rivet
    for (const [x, y] of [[16, top + 15], [size - 16, top + 15], [16, bottom - 15], [size - 16, bottom - 15]]) {
        context.beginPath()
        context.arc(x, y, 3.5, 0, Math.PI * 2)
        context.fill()
    }
    band(0.758, 0.764, c.accent)
    band(0.768, 0.77, c.accent)
    context.fillStyle = c.plateLabel
    context.font = `bold ${Math.round(size * 0.022)}px sans-serif`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('B O O S T', size / 2, row(size, 0.787))
    band(0.9, 0.97, c.pod)
    context.fillStyle = c.grille
    for (let i = 0; i < 5; i += 1) context.fillRect(0.415 * size, row(size, 0.957 - i * 0.012), 0.17 * size, 0.006 * size)
    // Chips to bare metal and a few scuffs.
    context.fillStyle = c.chip
    for (const points of packChips(size)) {
        context.beginPath()
        points.forEach(([x, y], k) => (k ? context.lineTo(x, y) : context.moveTo(x, y)))
        context.closePath()
        context.fill()
    }
    if (!surface) {
        const random = seeded(4)
        context.strokeStyle = 'rgba(255,235,225,0.10)'
        context.lineWidth = 1
        context.beginPath()
        for (let i = 0; i < 40; i += 1) {
            const x = random() * size
            const y = row(size, 0.05 + random() * 0.5)
            context.moveTo(x, y)
            context.lineTo(x + (random() - 0.5) * 30, y + (random() - 0.5) * 6)
        }
        context.stroke()
    }
}
const paintPack = (context, size) => paintPackLayer(context, size, {
    paint: '#a3241c', flange: '#3a3f44', rivet: '#9aa1a6', pinstripe: '#141618', stripe: '#ebe6dc', panel: 'rgba(28,6,4,0.9)',
    hazard: '#e3b11c', hazardStripe: '#16171a', decal: '#f1ede4', decalAccent: '#16171a', plate: '#c9ccc8', plateText: '#3a3d40',
    sootClear: 'rgba(22,15,12,0)', soot: 'rgba(22,15,12,0.85)',
    bell: [[0, '#a4a9ad'], [0.18, '#c9a462'], [0.42, '#96608e'], [0.62, '#5b7cae'], [0.88, '#9199a0'], [1, '#6c7177']],
    trim: '#4a5056', inside: '#18191a', backplate: '#4a535b', border: 'rgba(0,0,0,0.55)', accent: '#e0661c', plateLabel: 'rgba(232,230,224,0.85)',
    pod: '#3a4249', grille: '#0b0d0f', chip: '#a2a8ac',
}, false)
const paintPackSurface = (context, size) => paintPackLayer(context, size, {
    paint: 'rgb(150,70,0)', flange: 'rgb(150,110,165)', rivet: 'rgb(225,95,210)', pinstripe: 'rgb(152,72,0)', stripe: 'rgb(152,72,0)',
    panel: 'rgb(35,140,0)', hazard: 'rgb(152,80,0)', hazardStripe: 'rgb(150,85,0)', decal: 'rgb(156,75,0)', decalAccent: 'rgb(154,75,0)',
    plate: 'rgb(170,90,150)', plateText: 'rgb(120,120,150)', sootClear: 'rgba(120,200,0,0)', soot: 'rgba(120,205,0,0.9)',
    bell: [[0, 'rgb(128,95,165)'], [1, 'rgb(128,110,165)']], trim: 'rgb(128,110,160)', inside: 'rgb(110,225,90)',
    backplate: 'rgb(150,140,45)', border: 'rgb(60,165,45)', accent: 'rgb(155,95,0)', plateLabel: 'rgb(158,100,0)',
    pod: 'rgb(150,140,45)', grille: 'rgb(15,200,120)', chip: 'rgb(105,120,235)',
}, true)

// ------------------------------------------------------------- materials

function material(paint, paintSurface, size, options) {
    const map = canvasTexture(size, paint, true)
    const surface = map && canvasTexture(size, paintSurface, false)
    if (!map || !surface) return new THREE.MeshStandardMaterial({ color: options.color, roughness: options.fallbackRoughness, metalness: options.fallbackMetalness })
    return new THREE.MeshStandardMaterial({
        color: options.color, map, bumpMap: surface, bumpScale: options.bump,
        roughnessMap: surface, roughness: 1, metalnessMap: surface, metalness: 1,
    })
}

let materials = null
export function museumWheelchairMaterials() {
    materials ??= {
        upholstery: material(paintFabric, paintFabricSurface, 512, { color: '#ffffff', bump: 0.9, fallbackRoughness: 0.8, fallbackMetalness: 0 }),
        metal: material(paintMetal, paintMetalSurface, 256, { color: '#d6dde0', bump: 0.25, fallbackRoughness: 0.35, fallbackMetalness: 0.75 }),
        rubber: material(paintRubber, paintRubberSurface, 256, { color: '#ffffff', bump: 1.6, fallbackRoughness: 0.85, fallbackMetalness: 0 }),
        pack: material(paintPack, paintPackSurface, 512, { color: '#ffffff', bump: 0.6, fallbackRoughness: 0.35, fallbackMetalness: 0.2 }),
    }
    // Every visitor carries a chair about, folded away, into whatever room they go.
    for (const finish of Object.values(materials)) wearOneShader(finish, 'museum-chair')
    return materials
}

// The boost flames' material: one per chair (its opacity follows that
// chair's thrust), all sharing one unlit additive program. Brightness comes
// from the vertex colours (black is invisible); shells fade towards their
// silhouettes so they read as soft glowing gas, with ripples running down
// the flame for a flicker of heat shimmer.
const FLAME_VERTEX = /* glsl */`
    varying vec3 vColour;
    varying vec3 vNormal;
    varying vec3 vView;
    varying float vAlong;
    void main() {
        vColour = color;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = -view.xyz;
        vAlong = position.z;
        gl_Position = projectionMatrix * view;
    }
`
const FLAME_FRAGMENT = /* glsl */`
    uniform float opacity;
    uniform float time;
    varying vec3 vColour;
    varying vec3 vNormal;
    varying vec3 vView;
    varying float vAlong;
    void main() {
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float ripple = 0.84 + 0.16 * sin(vAlong * 38.0 - time * 55.0);
        gl_FragColor = vec4(vColour * pow(facing, 1.3) * ripple * opacity * 1.35, 1.0);
    }
`
export function museumWheelchairFlameMaterial() {
    return wearOneShader(new THREE.ShaderMaterial({
        vertexShader: FLAME_VERTEX, fragmentShader: FLAME_FRAGMENT, vertexColors: true,
        uniforms: { opacity: { value: 0 }, time: { value: 0 } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    }), 'museum-flame')
}
