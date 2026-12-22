import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { paintedTexture, speckle } from '../kit'
import { lathe, mergeParts, rod } from './LairReefShapes'

// Shapes and paint for the Island Lair's furniture (LairProps): the chair,
// the console desks, crate stencils, steel drums and the torpedo.

// ---------------------------------------------------------------- textures

// Oxblood leather: a fine pebbled grain, creases and a little wear, on a
// one-metre tile (the chair's extruded faces map a metre to a tile).
export const leatherTexture = () => paintedTexture('lair-leather', 512, (context, size, random) => {
    speckle(context, size, random, { base: '#6a1418', flecks: ['#5a1014', '#741a1e', '#4e0d10', '#7e2024'], count: 26000, flecksSize: [0.6, 1.8],
        blotches: [['rgba(0,0,0,0.18)', 30, 60], ['rgba(255,200,190,0.05)', 20, 50]] })
    context.lineCap = 'round'
    for (let index = 0; index < 140; index += 1) {
        const x = random() * size
        const y = random() * size
        const angle = random() * Math.PI
        const length = 4 + random() * 16
        context.strokeStyle = `rgba(20,0,0,${0.15 + random() * 0.25})`
        context.lineWidth = 0.6 + random()
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length); context.stroke()
    }
}, { repeat: [3, 3] })

// Olive drab paint over steel, chipped at the edges, with drips of grime.
export const drabTexture = () => paintedTexture('lair-drab', 512, (context, size, random) => {
    speckle(context, size, random, { base: '#5d6844', flecks: ['#66714b', '#55603e', '#6e7a52', '#4a5434'], count: 12000,
        blotches: [['rgba(0,0,0,0.16)', 16, 70], ['rgba(255,240,200,0.05)', 12, 50]] })
    for (let index = 0; index < 220; index += 1) {
        context.fillStyle = random() < 0.7 ? `rgba(40,36,30,${0.3 + random() * 0.4})` : `rgba(150,150,140,${0.3 + random() * 0.3})`
        context.beginPath()
        context.ellipse(random() * size, random() * size, 1 + random() * 5, 0.6 + random() * 2, random() * 3, 0, Math.PI * 2)
        context.fill()
    }
    for (let index = 0; index < 40; index += 1) {
        const x = random() * size
        const y = random() * size
        const gradient = context.createLinearGradient(0, y, 0, y + 30 + random() * 60)
        gradient.addColorStop(0, 'rgba(20,18,12,0.35)'); gradient.addColorStop(1, 'rgba(20,18,12,0)')
        context.fillStyle = gradient
        context.fillRect(x, y, 1.5 + random() * 3, 90)
    }
})

// A crate's stencil: words fitted to the canvas so they never run off it.
export function stencilTexture(key, lines) {
    return paintedTexture(`lair-stencil-${key}`, 512, (context, size, random) => {
        context.clearRect(0, 0, size, size)
        const height = size / 2
        context.fillStyle = 'rgba(232,222,186,0.9)'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        const rows = lines.length
        lines.forEach(([text, weight], row) => {
            let font = Math.round(height * weight)
            context.font = `bold ${font}px Arial, sans-serif`
            const width = context.measureText(text).width
            if (width > size * 0.9) {
                font = Math.floor(font * size * 0.9 / width)
                context.font = `bold ${font}px Arial, sans-serif`
            }
            context.fillText(text, size / 2, height * (row + 0.5) / rows + size / 4)
        })
        // Sprayed edges: knock flecks out of the paint.
        context.globalCompositeOperation = 'destination-out'
        for (let index = 0; index < 900; index += 1) {
            context.fillStyle = 'rgba(0,0,0,0.8)'
            context.fillRect(random() * size, size / 4 + random() * height, 1 + random() * 2, 1 + random() * 2)
        }
        context.globalCompositeOperation = 'source-over'
    }, { color: true })
}

// The chair's parts (see CommandChair): base, column, upholstery and buttons.
export function chairParts() {
    // Five-star base: tapered, bevelled legs from a hub, a caster at each tip.
    const leg = new THREE.Shape()
    leg.moveTo(0, -0.04); leg.lineTo(0.33, -0.022); leg.quadraticCurveTo(0.35, 0, 0.33, 0.022); leg.lineTo(0, 0.04); leg.closePath()
    const legGeometry = () => new THREE.ExtrudeGeometry(leg, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 3, curveSegments: 6 })
        .rotateX(Math.PI / 2).translate(0, 0.115, 0)
    const chrome = []
    const dark = []
    for (let index = 0; index < 5; index += 1) {
        const angle = index / 5 * Math.PI * 2
        chrome.push([legGeometry(), [0, 0, 0], [0, angle, 0]])
        const tip = [Math.cos(angle) * 0.315, 0, -Math.sin(angle) * 0.315]
        dark.push([new THREE.CylinderGeometry(0.012, 0.012, 0.05, 8), [tip[0], 0.075, tip[2]]])
        dark.push([new THREE.BoxGeometry(0.05, 0.03, 0.06), [tip[0], 0.06, tip[2]], [0, angle, 0]])
        for (const side of [-1, 1]) {
            const offset = [Math.sin(angle) * 0.016 * side, 0, Math.cos(angle) * 0.016 * side]
            dark.push([new THREE.CylinderGeometry(0.035, 0.035, 0.014, 14), [tip[0] + offset[0], 0.035, tip[2] + offset[2]], [Math.PI / 2, angle, 0, 'YXZ']])
        }
    }
    chrome.push([lathe([[0.001, 0.08], [0.06, 0.08], [0.075, 0.1], [0.07, 0.15], [0.045, 0.16], [0.001, 0.16]], 24)])
    // Gas lift: a chrome column out of a ribbed shroud.
    const column = [[lathe([[0.001, 0.15], [0.027, 0.15], [0.027, 0.46], [0.001, 0.46]], 20)]]
    const ribs = []
    for (let rib = 0; rib <= 8; rib += 1) ribs.push([0.046 + (rib % 2) * 0.006, 0.16 + rib * 0.017])
    const shroud = lathe([[0.03, 0.16], ...ribs, [0.03, 0.3]], 20)
    // Under the seat: the tilt mechanism and its paddle.
    dark.push([shroud], [new THREE.BoxGeometry(0.26, 0.05, 0.3), [0, 0.47, 0]], [new THREE.CylinderGeometry(0.01, 0.01, 0.16, 6), [0.17, 0.465, 0.05], [0, 0, Math.PI / 2]],
        [new THREE.SphereGeometry(0.018, 8, 6), [0.25, 0.465, 0.05]])
    // Armrest supports: bent chrome bars from under the seat up to the pads.
    for (const side of [-1, 1]) {
        column.push([rod([[side * 0.1, 0.475, -0.05], [side * 0.3, 0.49, -0.05], [side * 0.355, 0.56, -0.04], [side * 0.36, 0.72, 0.0]], 0.014, 20, 8)])
        column.push([rod([[side * 0.1, 0.475, 0.12], [side * 0.3, 0.49, 0.12], [side * 0.355, 0.56, 0.1], [side * 0.36, 0.72, 0.06]], 0.014, 20, 8)])
    }
    // The upholstery: a seat cushion, a tall wingback and padded arms.
    const back = new THREE.Shape()
    back.moveTo(-0.3, 0)
    back.lineTo(0.3, 0)
    back.bezierCurveTo(0.33, 0.25, 0.3, 0.45, 0.36, 0.62)
    back.quadraticCurveTo(0.4, 0.78, 0.3, 0.86)
    back.quadraticCurveTo(0, 0.95, -0.3, 0.86)
    back.quadraticCurveTo(-0.4, 0.78, -0.36, 0.62)
    back.bezierCurveTo(-0.3, 0.45, -0.33, 0.25, -0.3, 0)
    const backGeometry = new THREE.ExtrudeGeometry(back, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 4, curveSegments: 14 })
        .translate(0, 0, -0.05)
    const leather = [
        [new RoundedBoxGeometry(0.62, 0.12, 0.58, 4, 0.045), [0, 0.555, 0.03]],
        [backGeometry, [0, 0.6, -0.27], [-0.14, 0, 0]],
        ...[-1, 1].map(side => [new RoundedBoxGeometry(0.085, 0.055, 0.4, 3, 0.022), [side * 0.36, 0.745, 0.04]]),
        // A rolled lumbar bolster.
        [new THREE.CapsuleGeometry(0.05, 0.42, 4, 12).rotateZ(Math.PI / 2), [0, 0.68, -0.205]],
    ]
    // Tufting: buttons in a diamond grid over the back's face.
    const buttons = []
    for (let row = 0; row < 5; row += 1) {
        for (let column = -2; column <= 2; column += 1) {
            const x = (column + (row % 2) * 0.5) * 0.12
            const y = 0.24 + row * 0.12
            if (Math.abs(x) > 0.26) continue
            // On the back's front face, tilted with it.
            const tilt = 0.14
            buttons.push([new THREE.SphereGeometry(0.014, 8, 6), [x, 0.6 + y * Math.cos(tilt) + 0.09 * Math.sin(tilt), -0.27 - y * Math.sin(tilt) + 0.09 * Math.cos(tilt)]])
        }
    }
    return { chrome: mergeParts(chrome), column: mergeParts(column), dark: mergeParts(dark), leather: mergeParts(leather), buttons: mergeParts(buttons) }
}

// ---------------------------------------------------------------- console

// A control desk's side profile, (z, y) from the back to the front: a
// recessed toe, a vertical front with a rounded lip, a sloping work surface
// and a raised instrument bridge at the back. Extruded across `width`.
export const DESK = {
    profile: [[-0.65, 0], [0.5, 0], [0.5, 0.1], [0.6, 0.1], [0.6, 0.78], [0.66, 0.8], [0.68, 0.84], [0.64, 0.87], [-0.08, 1.1], [-0.08, 1.2],
        [-0.14, 1.26], [-0.65, 1.26]],
    // The work surface: from the lip (z 0.64, y 0.87) up to the bridge.
    slope: { from: [0.64, 0.87], to: [-0.08, 1.1] },
}
const SLOPE_ANGLE = Math.atan2(DESK.slope.to[1] - DESK.slope.from[1], DESK.slope.from[0] - DESK.slope.to[0])
const SLOPE_LENGTH = Math.hypot(DESK.slope.to[1] - DESK.slope.from[1], DESK.slope.from[0] - DESK.slope.to[0])
export const deskSlope = { angle: SLOPE_ANGLE, length: SLOPE_LENGTH }

// A point on the work surface `along` (0 at the lip, 1 at the bridge), `lift` above it.
export function onDesk(along, lift = 0.004) {
    const [z0, y0] = DESK.slope.from
    const [z1, y1] = DESK.slope.to
    return [z0 + (z1 - z0) * along + Math.sin(SLOPE_ANGLE) * lift, y0 + (y1 - y0) * along + Math.cos(SLOPE_ANGLE) * lift]
}

export function deskGeometry(width) {
    const shape = new THREE.Shape()
    DESK.profile.forEach(([z, y], index) => (index ? shape.lineTo(z, y) : shape.moveTo(z, y)))
    shape.closePath()
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: width - 0.04, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.012, bevelSegments: 2, curveSegments: 4 })
    geometry.translate(0, 0, -(width - 0.04) / 2).rotateY(-Math.PI / 2)
    // UVs: the panel texture by metres, across the face.
    const position = geometry.getAttribute('position')
    const normal = geometry.getAttribute('normal')
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < position.count; index += 1) {
        const nx = Math.abs(normal.getX(index))
        const u = nx > 0.7 ? position.getZ(index) : position.getX(index)
        uv.setXY(index, u * 0.8, (position.getY(index) + (nx > 0.7 ? 0 : position.getZ(index) * 0.5)) * 0.8)
    }
    return geometry
}

// The desk's furniture: keyboards, rows of knobs and toggles along the
// bridge, and a pair of small screens set in the bridge's face.
export function deskDetails(width) {
    const keys = []
    const knobs = []
    const keyboards = Math.max(1, Math.round(width / 2.4))
    for (let index = 0; index < keyboards; index += 1) {
        const x = (index - (keyboards - 1) / 2) * (width / keyboards)
        const [z, y] = onDesk(0.3, 0.024)
        keys.push([new RoundedBoxGeometry(0.62, 0.025, 0.2, 2, 0.008), [x, y, z], [SLOPE_ANGLE, 0, 0]])
    }
    for (let x = -width / 2 + 0.2; x < width / 2 - 0.15; x += 0.16) {
        // Knobs along the top of the bridge, toggles on the slope's back edge.
        knobs.push([new THREE.CylinderGeometry(0.022, 0.026, 0.03, 10), [x, 1.285, -0.4]])
        const [z, y] = onDesk(0.88, 0.024)
        knobs.push([new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6), [x + 0.05, y + 0.02, z], [SLOPE_ANGLE - 0.4, 0, 0]])
    }
    return { keys: mergeParts(keys), knobs: mergeParts(knobs) }
}

// Key caps: a dark board of pale keys.
export const keyboardTexture = () => paintedTexture('lair-keyboard', 256, (context, size) => {
    context.fillStyle = '#121316'
    context.fillRect(0, 0, size, size)
    for (let row = 0; row < 5; row += 1) {
        for (let column = 0; column < 14; column += 1) {
            context.fillStyle = row === 4 && column > 3 && column < 10 ? '#3a3d42' : (column + row) % 7 === 0 ? '#7a2a22' : '#4a4d53'
            context.fillRect(8 + column * 17.5, 30 + row * 40, 14, 30)
        }
    }
})

// ---------------------------------------------------------------- barrels

// A steel drum: rolled chimes top and bottom, two rolling hoops, and a lid
// set in with two bungs. 0.88 m tall, centred on its middle.
export function drumGeometry() {
    const H = 0.88
    const profile = [[0.001, 0.004], [0.268, 0.004], [0.282, 0], [0.294, 0.01], [0.292, 0.028], [0.286, 0.04],
        [0.286, 0.285], [0.297, 0.297], [0.297, 0.307], [0.286, 0.319],
        [0.286, 0.56], [0.297, 0.572], [0.297, 0.582], [0.286, 0.594],
        [0.286, 0.84], [0.292, 0.852], [0.294, 0.87], [0.282, H], [0.268, 0.872], [0.262, 0.862], [0.001, 0.862]]
    const body = lathe(profile, 24)
    const position = body.getAttribute('position')
    const uv = body.getAttribute('uv')
    for (let index = 0; index < position.count; index += 1) uv.setY(index, position.getY(index) / H)
    const bungs = [0.16, -0.17].map((x, index) => [lathe([[0.001, 0.862], [0.03 + index * 0.012, 0.862], [0.03 + index * 0.012, 0.876], [0.001, 0.876]], 10), [x, 0, 0.05]])
    return mergeParts([[body], ...bungs]).translate(0, -H / 2, 0)
}

// ---------------------------------------------------------------- torpedo

// The torpedo: a turned body with a fuse at the nose, guide studs, lifting
// lugs, cruciform bevelled fins, a shroud ring and a four-bladed screw. Nose
// along -z, 2.92 m long, centred.
// The hull (nose toward -z), its skin mapped by length so stencils keep their shape.
export function torpedoHull() {
    const profile = [[0.001, 0], [0.03, 0.005], [0.05, 0.03], [0.16, 0.06], [0.23, 0.12], [0.285, 0.22], [0.32, 0.34], [0.335, 0.44], [0.34, 0.55], [0.34, 2.3], [0.3, 2.56],
        [0.16, 2.8], [0.1, 2.86], [0.1, 2.92], [0.001, 2.92]]
    const geometry = lathe(profile, 28)
    const position = geometry.getAttribute('position')
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < position.count; index += 1) uv.setY(index, position.getY(index) / 2.92)
    return geometry.translate(0, -1.46, 0).rotateX(Math.PI / 2)
}

// Its paint: x once round the hull (2.1 m), y nose (bottom) to tail (2.9 m).
export const torpedoTexture = () => paintedTexture('lair-torpedo', 1024, (context, size, random) => {
    speckle(context, size, random, { base: '#5d6b5c', flecks: ['#667565', '#525f52', '#707d6c'], count: 16000,
        blotches: [['rgba(20,24,18,0.2)', 40, 110], ['rgba(150,150,120,0.1)', 20, 80]] })
    const at = metres => size * (1 - metres / 2.92)
    const band = (from, to, colour) => { context.fillStyle = colour; context.fillRect(0, at(to), size, at(from) - at(to)) }
    // Brass nose, the red war shot, a white line; yellow at the tail.
    band(0, 0.1, '#b08a3c'); band(0.52, 0.74, '#b3241b'); band(0.76, 0.785, '#e8e2d0'); band(0.485, 0.51, '#e8e2d0'); band(2.18, 2.3, '#d8a21c')
    // Welded joints and their rivets.
    for (const metres of [0.45, 0.9, 1.42, 1.95, 2.36]) {
        context.fillStyle = 'rgba(12,14,10,0.8)'; context.fillRect(0, at(metres), size, 6)
        context.fillStyle = 'rgba(230,235,210,0.3)'; context.fillRect(0, at(metres) + 6, size, 3)
        for (let k = 0; k < 44; k += 1) for (const dy of [-16, 20]) {
            context.fillStyle = 'rgba(10,12,8,0.6)'; context.beginPath(); context.arc(k * size / 44 + 13, at(metres) + dy + 2, 5, 0, Math.PI * 2); context.fill()
            context.fillStyle = '#8b9783'; context.beginPath(); context.arc(k * size / 44 + 12, at(metres) + dy, 4, 0, Math.PI * 2); context.fill()
        }
    }
    for (const u of [0.02, 0.27, 0.52, 0.77]) {
        // An access hatch with its screws, and the stencil beside it, reading along the hull.
        const x = u * size
        const y = at(1.36)
        context.fillStyle = 'rgba(12,14,10,0.75)'; context.fillRect(x, y, 116, 100)
        context.fillStyle = '#74806c'; context.fillRect(x + 5, y + 5, 106, 90)
        for (const [sx, sy] of [[15, 15], [101, 15], [15, 85], [101, 85]]) { context.fillStyle = '#20241c'; context.beginPath(); context.arc(x + sx, y + sy, 5, 0, Math.PI * 2); context.fill() }
        context.save()
        context.translate(x + 185, at(1.42))
        context.rotate(Math.PI / 2)
        context.fillStyle = '#e8e2d0'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.font = 'bold 82px "Arial Narrow", Arial, sans-serif'
        context.fillText('MK VII', -60, 0)
        context.font = 'bold 27px Arial, sans-serif'
        context.fillText('PRACTICE ROUND  ·  LIFT HERE', -60, 58)
        context.restore()
    }
    // Knocks, scrapes along its length, and grease.
    for (let index = 0; index < 260; index += 1) {
        context.fillStyle = random() < 0.55 ? 'rgba(168,172,160,0.65)' : 'rgba(26,24,18,0.55)'
        context.fillRect(random() * size, random() * size, 1 + random() * 4, 3 + random() * 46)
    }
}, { repeat: [1, 1] })

// Everything bolted to it.
export function torpedoFittings() {
    const parts = []
    // Fins and the shroud at the tail (+z).
    const fin = new THREE.Shape()
    fin.moveTo(0, 0); fin.lineTo(0.3, 0.04); fin.lineTo(0.3, 0.22); fin.lineTo(0.06, 0.24); fin.closePath()
    for (let index = 0; index < 4; index += 1) {
        const angle = index * Math.PI / 2 + Math.PI / 4
        const geometry = new THREE.ExtrudeGeometry(fin, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 })
            .translate(0, 0, -0.006).rotateY(-Math.PI / 2)
        // Root along the hull's taper, tip out radially.
        parts.push([geometry, [Math.cos(angle) * 0.2, Math.sin(angle) * 0.2, 1.0], [0, 0, angle - Math.PI / 2]])
    }
    parts.push([new THREE.TorusGeometry(0.42, 0.025, 8, 40), [0, 0, 1.22]])
    parts.push([new THREE.CylinderGeometry(0.42, 0.42, 0.14, 40, 1, true).rotateX(Math.PI / 2), [0, 0, 1.22]])
    // The screw behind it.
    parts.push([new THREE.CylinderGeometry(0.03, 0.05, 0.12, 10).rotateX(Math.PI / 2), [0, 0, 1.5]])
    for (let blade = 0; blade < 4; blade += 1) {
        parts.push([new THREE.BoxGeometry(0.035, 0.18, 0.012), [Math.cos(blade * Math.PI / 2) * 0.1, Math.sin(blade * Math.PI / 2) * 0.1, 1.5], [0.5, 0, blade * Math.PI / 2 - Math.PI / 2]])
    }
    // Lugs on top and a row of guide studs.
    for (const z of [-0.5, 0.45]) parts.push([new THREE.TorusGeometry(0.045, 0.012, 6, 12), [0, 0.37, z], [0, Math.PI / 2, 0]])
    for (const z of [-0.2, 0.15]) parts.push([new THREE.CylinderGeometry(0.02, 0.02, 0.03, 8), [0, 0.35, z]])
    return mergeParts(parts)
}

// ------------------------------------------------- desk backs, racks, bezels

// The back of a desk (desk-local; the back face at z -0.65): two access
// panels with framed edges, louvred vents, pulls and screws; a gland plate
// low down wherever floor cables run in ([x, cables]); and a strip of
// service lamps under the bridge (`lamps`).
export function deskBackParts(width, glands) {
    const steel = []
    const z = -0.65
    for (const side of [-1, 1]) {
        const cx = side * width / 4
        const pw = width / 2 - 0.22
        for (const y of [0.22, 1.02]) steel.push([new THREE.BoxGeometry(pw, 0.03, 0.024), [cx, y, z - 0.012]])
        for (const dx of [-1, 1]) steel.push([new THREE.BoxGeometry(0.03, 0.83, 0.024), [cx + dx * pw / 2, 0.62, z - 0.012]])
        for (let row = 0; row < 5; row += 1) steel.push([new THREE.BoxGeometry(pw * 0.55, 0.012, 0.05), [cx, 0.5 + row * 0.07, z - 0.022], [-0.6, 0, 0]])
        steel.push([new THREE.BoxGeometry(0.18, 0.022, 0.03), [cx, 0.9, z - 0.03]])
        for (const [dx, y] of [[-1, 0.27], [1, 0.27], [-1, 0.97], [1, 0.97]]) {
            steel.push([new THREE.CylinderGeometry(0.011, 0.011, 0.008, 8), [cx + dx * (pw / 2 - 0.06), y, z - 0.004], [Math.PI / 2, 0, 0]])
        }
    }
    for (const [x, count] of glands) steel.push([new THREE.BoxGeometry(count * 0.09 + 0.1, 0.1, 0.03), [x, 0.3, z - 0.012]])
    const lamps = mergeParts([[new THREE.BoxGeometry(width - 0.5, 0.016, 0.012), [0, 1.16, z - 0.007]]])
    return { steel: mergeParts(steel), lamps }
}

// Server-rack hardware for one run of three cabinets (rack-local: the run
// along x, 3.7 m; the faces at z 0.42; body from z -0.535): swing handles
// and key locks on each door, louvred side panels at both ends, levelling
// feet, a cable ladder rising from the top, and small label plates.
export function rackParts() {
    const steel = []
    const labels = []
    for (const cx of [-1.2, 0, 1.2]) {
        steel.push([new THREE.BoxGeometry(0.025, 0.26, 0.022), [cx + 0.48, 1.2, 0.5]])
        for (const dy of [-0.11, 0.11]) steel.push([new THREE.BoxGeometry(0.02, 0.02, 0.06), [cx + 0.48, 1.2 + dy, 0.46]])
        steel.push([new THREE.CylinderGeometry(0.014, 0.014, 0.03, 10), [cx + 0.48, 1.4, 0.445], [Math.PI / 2, 0, 0]])
        labels.push([new THREE.BoxGeometry(0.22, 0.06, 0.006), [cx - 0.3, 2.28, 0.428]])
        // Levelling feet under each corner.
        for (const dx of [-0.52, 0.52]) for (const z of [-0.45, 0.32]) steel.push([new THREE.CylinderGeometry(0.03, 0.04, 0.04, 8), [cx + dx, 0.02, z]])
    }
    for (const end of [-1, 1]) {
        const x = end * 1.86
        steel.push([new THREE.BoxGeometry(0.02, 2.2, 0.86), [x, 1.2, -0.06]])
        for (const [y0, rows] of [[0.35, 7], [1.55, 7]]) {
            for (let row = 0; row < rows; row += 1) steel.push([new THREE.BoxGeometry(0.035, 0.014, 0.6), [x + end * 0.018, y0 + row * 0.07, -0.06], [0, 0, end * 0.6]])
        }
        for (const y of [0.25, 1.2, 2.15]) steel.push([new THREE.BoxGeometry(0.03, 0.02, 0.8), [x + end * 0.012, y, -0.06]])
    }
    // A cable ladder from the top tray up toward the catwalk.
    for (const dz of [-0.2, 0.2]) steel.push([new THREE.BoxGeometry(0.05, 1.6, 0.03), [1.3, 3.36, dz - 0.1]])
    for (let rung = 0; rung < 6; rung += 1) steel.push([new THREE.BoxGeometry(0.03, 0.02, 0.4), [1.3, 2.7 + rung * 0.27, -0.1]])
    return { steel: mergeParts(steel), labels: mergeParts(labels) }
}

// A monitor's bezel and housing (`width` × `height` of picture): a bevelled
// frame round the glass, a rounded body behind with vents in its top, and a
// mounting arm back to the wall. The glass at z 0.
export function bezelGeometry(width, height) {
    const outer = new THREE.Shape()
    const w = width / 2 + 0.07
    const h = height / 2 + 0.05
    outer.moveTo(-w, -h); outer.lineTo(w, -h); outer.lineTo(w, h); outer.lineTo(-w, h); outer.closePath()
    const hole = new THREE.Path()
    const hw = width / 2 + 0.005
    const hh = height / 2 - 0.035
    hole.moveTo(-hw, -hh); hole.lineTo(-hw, hh); hole.lineTo(hw, hh); hole.lineTo(hw, -hh); hole.closePath()
    outer.holes.push(hole)
    const parts = [[new THREE.ExtrudeGeometry(outer, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 1 }), [0, 0, -0.03]]]
    parts.push([new THREE.BoxGeometry(width + 0.1, height + 0.06, 0.16), [0, 0, -0.13]])
    for (let x = -width / 2 + 0.2; x < width / 2 - 0.15; x += 0.12) parts.push([new THREE.BoxGeometry(0.06, 0.012, 0.1), [x, height / 2 + 0.035, -0.13]])
    parts.push([new THREE.CylinderGeometry(0.05, 0.05, 0.4, 10), [0, 0, -0.4], [Math.PI / 2, 0, 0]])
    parts.push([new THREE.BoxGeometry(0.3, 0.3, 0.03), [0, 0, -0.22]])
    return mergeParts(parts)
}
