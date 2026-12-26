import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { assemble, cylinder, fitText, rope, rounded, tube, unitCylinder, UP, useDisposable } from './auroraStarshipParts'
import { paintedTexture, reliefMaps, seeded, speckle, surfaceDetail } from '../kit'
import { driftGeometry } from './auroraScenery'
import { prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { Instances } from './Placed'
import { pictureMaterial } from './filmLooks'
import { GlowSprites } from './DriveInRooftopMerged'

// The Aurora Tundra's camp, modelled in detail: the wall tent, the igloo,
// the dog sled, the woodpile, the seat logs and kettle by the fire, the
// signpost, the lantern post, the camera on its tripod, the skis and the
// ice-fishing hole. Parts sharing a material are merged (with vertex colours)
// so each prop draws in a few calls.

const C = hex => new THREE.Color(hex)

// ----------------------------------------------------------------- textures

// End grain: growth rings round a pith, radial checks, darker bark ring.
const endGrainTexture = () => paintedTexture('tundra-end-grain', 256, (context, size, random) => {
    const c = size / 2
    context.fillStyle = '#2c1e14'
    context.fillRect(0, 0, size, size)
    const wood = context.createRadialGradient(c, c, 2, c, c, c * 0.92)
    wood.addColorStop(0, '#d9b98a'); wood.addColorStop(0.7, '#c49d6c'); wood.addColorStop(1, '#a37d52')
    context.fillStyle = wood
    context.beginPath(); context.arc(c, c, c * 0.92, 0, Math.PI * 2); context.fill()
    for (let ring = 3; ring < c * 0.9; ring += 3 + random() * 4) {
        context.strokeStyle = `rgba(110,72,40,${0.25 + random() * 0.3})`
        context.lineWidth = 0.8 + random() * 1.2
        context.beginPath()
        for (let step = 0; step <= 40; step += 1) {
            const a = step / 40 * Math.PI * 2
            const r = ring * (1 + 0.03 * Math.sin(a * 3 + ring))
            if (step) context.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r)
            else context.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r)
        }
        context.stroke()
    }
    context.strokeStyle = 'rgba(40,24,12,0.7)'
    for (let crack = 0; crack < 5; crack += 1) {
        const a = random() * Math.PI * 2
        context.lineWidth = 1 + random() * 1.5
        context.beginPath(); context.moveTo(c + Math.cos(a) * c * 0.15, c + Math.sin(a) * c * 0.15)
        context.lineTo(c + Math.cos(a + 0.05) * c * (0.5 + random() * 0.4), c + Math.sin(a + 0.05) * c * (0.5 + random() * 0.4)); context.stroke()
    }
    context.strokeStyle = '#3b2617'
    context.lineWidth = c * 0.12
    context.beginPath(); context.arc(c, c, c * 0.95, 0, Math.PI * 2); context.stroke()
}, { repeat: [1, 1] })

// Split firewood: pale grain running the length of the piece.
const splitWoodTexture = () => paintedTexture('tundra-split-wood', 256, (context, size, random) => {
    context.fillStyle = '#b8936a'
    context.fillRect(0, 0, size, size)
    for (let line = 0; line < 120; line += 1) {
        const x = random() * size
        context.strokeStyle = ['rgba(120,82,48,0.5)', 'rgba(220,190,150,0.4)', 'rgba(90,60,36,0.35)'][line % 3]
        context.lineWidth = 0.6 + random() * 2
        context.beginPath(); context.moveTo(x, 0)
        let px = x
        for (let y = 0; y <= size; y += 16) { px += (random() - 0.5) * 3; context.lineTo(px, y) }
        context.stroke()
    }
}, { repeat: [4, 2] })

// Heavy cotton canvas: a fine weave, panel seams, stitching, a darker sod
// cloth at the foot and weathering. Mapped in metres.
const tentCanvasTexture = () => paintedTexture('tundra-tent-canvas', 1024, (context, size, random) => {
    speckle(context, size, random, { base: '#cdb991', flecks: ['#c2ad84', '#d6c4a0', '#b9a378'], count: 26000, flecksSize: [0.5, 1.4],
        blotches: [['rgba(110,86,52,0.12)', 22, 120], ['rgba(255,244,220,0.12)', 18, 100]] })
    context.globalAlpha = 0.07
    for (let line = 0; line < size; line += 2) {
        context.fillStyle = line % 4 ? '#000' : '#fff'
        context.fillRect(0, line, size, 1)
        context.fillRect(line, 0, 1, size)
    }
    context.globalAlpha = 1
    // Seams every 0.5 m, with stitching either side.
    for (const x of [0, size / 2]) {
        context.fillStyle = 'rgba(90,70,40,0.35)'
        context.fillRect(x, 0, 6, size)
        context.strokeStyle = 'rgba(70,52,28,0.55)'
        context.setLineDash([4, 4])
        context.lineWidth = 1
        for (const dx of [-3, 9]) { context.beginPath(); context.moveTo(x + dx, 0); context.lineTo(x + dx, size); context.stroke() }
        context.setLineDash([])
    }
    // Water stains and soot.
    for (let index = 0; index < 6; index += 1) {
        const gradient = context.createRadialGradient(0, 0, 0, 0, 0, 60)
        gradient.addColorStop(0, 'rgba(120,96,60,0.18)'); gradient.addColorStop(1, 'rgba(120,96,60,0)')
        context.save(); context.translate(random() * size, random() * size); context.scale(1, 2.5)
        context.fillStyle = gradient; context.fillRect(-60, -60, 120, 120); context.restore()
    }
}, { repeat: [1, 1] })

// The fishing hole: dark water deep down a shaft of blue ice.
const holeTexture = () => paintedTexture('tundra-fishing-hole', 256, (context, size) => {
    context.clearRect(0, 0, size, size)
    const c = size / 2
    const shaft = context.createRadialGradient(c, c * 1.06, c * 0.3, c, c, c)
    shaft.addColorStop(0, '#02080d'); shaft.addColorStop(0.55, '#0a2232'); shaft.addColorStop(0.82, '#3f7c9e'); shaft.addColorStop(0.95, '#bfe4f4'); shaft.addColorStop(1, '#e8f6ff')
    context.fillStyle = shaft
    context.beginPath(); context.arc(c, c, c, 0, Math.PI * 2); context.fill()
    context.fillStyle = 'rgba(150,200,230,0.12)'
    context.beginPath(); context.ellipse(c - c * 0.18, c - c * 0.22, c * 0.22, c * 0.08, -0.4, 0, Math.PI * 2); context.fill()
}, { repeat: [1, 1] })

// ------------------------------------------------------------------ the tent

const TENT = { half: 1.5, length: 3.2, eave: 0.95, ridge: 2.35 }
const TENT_PROFILE = [[1.5, 0], [1.5, 0.32], [1.5, 0.64], [1.5, 0.95], [1.31, 1.13], [1.12, 1.3], [0.94, 1.47], [0.75, 1.65], [0.56, 1.82], [0.37, 2.0], [0.19, 2.17], [0, 2.35]]
const RAFTERS = [-1.6, -0.53, 0.53, 1.6]

// The sag of the canvas between rafters (roof) and corners (walls).
function tentSag(x, y, z) {
    const span = RAFTERS.findIndex(r => r >= z) - 1
    const z0 = RAFTERS[Math.max(0, span)]
    const z1 = RAFTERS[Math.max(1, span + 1)]
    const between = Math.sin(Math.PI * THREE.MathUtils.clamp((z - z0) / (z1 - z0), 0, 1))
    if (y > TENT.eave + 0.01 && y < TENT.ridge - 0.01) return [0, -0.045 * between * Math.sin(Math.PI * (y - TENT.eave) / (TENT.ridge - TENT.eave))]
    const along = Math.sin(Math.PI * (z + TENT.length / 2) / TENT.length)
    return [-0.035 * along * Math.sin(Math.PI * Math.min(1, y / TENT.eave)) + (y < 0.06 ? 0.03 : 0), 0]
}

// How brightly the lamp and stove inside show through the canvas at a point:
// dim at the foot (the sod cloth and the banked snow), shadowed by the
// rafters and ridge pole on the roof and walls, warmest beside the stove.
function withGlow(geometry, frame) {
    const position = geometry.getAttribute('position')
    const glow = new Float32Array(position.count)
    for (let index = 0; index < position.count; index += 1) {
        const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
        let g = 0.28 + 0.72 * THREE.MathUtils.smoothstep(y, 0.02, 0.75) * (1 - 0.3 * THREE.MathUtils.smoothstep(y, 1.7, 2.35))
        if (frame) {
            for (const r of RAFTERS) g *= 1 - 0.55 * Math.exp(-(((z - r) / 0.07) ** 2))
            g *= 1 - 0.45 * Math.exp(-((x / 0.09) ** 2)) * THREE.MathUtils.smoothstep(y, 2.05, 2.3)
        }
        glow[index] = g + 0.4 * Math.exp(-((x - 0.75) ** 2 + (z + 0.8) ** 2 + (y - 0.6) ** 2) / 0.9)
    }
    geometry.setAttribute('glow', new THREE.BufferAttribute(glow, 1))
    return geometry
}

function tentShell() {
    const columns = 64
    const positions = []
    const uvs = []
    for (const side of [-1, 1]) {
        let arc = 0
        const rows = TENT_PROFILE.map(([x, y], index) => {
            if (index) arc += Math.hypot(x - TENT_PROFILE[index - 1][0], y - TENT_PROFILE[index - 1][1])
            return { x, y, arc }
        })
        const vertex = (row, column) => {
            const z = -TENT.length / 2 + column / columns * TENT.length
            const { x, y, arc: u } = rows[row]
            const [dx, dy] = tentSag(x, y, z)
            return { p: [side * (x + dx), y + dy, z], uv: [u * side, z] }
        }
        for (let row = 0; row < rows.length - 1; row += 1) for (let column = 0; column < columns; column += 1) {
            const a = vertex(row, column); const b = vertex(row, column + 1); const c = vertex(row + 1, column + 1); const d = vertex(row + 1, column)
            const quad = side > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]
            for (const v of quad) { positions.push(...v.p); uvs.push(...v.uv) }
        }
    }
    const walls = new THREE.BufferGeometry()
    walls.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    walls.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    walls.computeVertexNormals()
    withGlow(walls, true)
    return mergeGeometries([walls, tentGable(true), tentGable(false)], false)
}

// An end wall, finely divided so it can hang: drawn in slightly between its
// corners, creased by the pull toward the eaves and the ridge, with a hemmed
// edge and (at the back) a little screened window. The glow says how the
// light inside shows through: dimmer at the doubled hem and the sod cloth,
// a shadow where the cot stands against it, bright through the window.
function tentGable(front) {
    const rows = 24
    const columns = 26
    const width = y => (y < TENT.eave ? TENT.half : TENT.half * (TENT.ridge - y) / (TENT.ridge - TENT.eave))
    const door = y => (front && y < 1.78 ? 0.56 * (1 - y / 1.78) : 0)
    const positions = []
    const uvs = []
    const glows = []
    const point = (u, row, side) => {
        const y = row / rows * TENT.ridge
        const w = Math.max(width(y), 1e-3)
        const d = Math.min(door(y), w)
        // u runs -1..1 across the cloth, skipping the door's slit.
        const x = side * (d + Math.abs(u) * (w - d))
        const edge = Math.min(w - Math.abs(x), y, Math.abs(x) - d + (d ? 0 : 1))
        const inX = 1 - (x / TENT.half) ** 2
        const sag = 0.05 * inX * Math.sin(Math.PI * Math.min(1, y / TENT.ridge))
        // Tension creases fanning from the eave corners toward the middle.
        const crease = Math.sin((Math.atan2(y - TENT.eave, Math.abs(x) - TENT.half) * 9)) * Math.exp(-Math.hypot(Math.abs(x) - TENT.half, y - TENT.eave) * 1.6)
        const z = TENT.length / 2 - sag - 0.012 * crease
        let glow = 0.28 + 0.72 * THREE.MathUtils.smoothstep(y, 0.02, 0.75) * (1 - 0.3 * THREE.MathUtils.smoothstep(y, 1.7, 2.35))
        glow *= 1 - 0.45 * Math.exp(-edge / 0.05) - 0.12 * crease
        glow *= 0.85 + 0.15 * inX
        if (!front) {
            // The cot's shadow, and the stove's warmth near the floor.
            if (x > 0.62 && x < 1.28 && y < 0.56) glow *= 0.55 + 0.45 * THREE.MathUtils.smoothstep(Math.min(x - 0.62, 1.28 - x), 0, 0.08) * 0.3
            glow += 0.3 * Math.exp(-((x + 0.75) ** 2 + (y - 0.5) ** 2) / 0.5)
            const win = Math.max(Math.abs(x) / 0.28, Math.abs(y - 1.42) / 0.2)
            if (win < 1) glow *= 1.6
            else if (win < 1.35) glow *= 0.45
        } else glow += 0.25 * Math.exp(-((x * x) + (y - 0.4) ** 2) / 0.4)
        return { p: [x, y, z], uv: [x, y], glow }
    }
    for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
        const [u0, u1] = [column / columns * 2 - 1, (column + 1) / columns * 2 - 1]
        const side = column < columns / 2 ? -1 : 1
        const a = point(u0, row, side); const b = point(u1, row, side); const c = point(u1, row + 1, side); const d = point(u0, row + 1, side)
        for (const v of [a, b, c, a, c, d]) { positions.push(...v.p); uvs.push(...v.uv); glows.push(v.glow) }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setAttribute('glow', new THREE.Float32BufferAttribute(glows, 1))
    geometry.computeVertexNormals()
    if (!front) geometry.rotateY(Math.PI)
    return geometry
}

// Snow lying along each pitch of the roof: an offset of the upper roof with
// a rounded lower lip, thicker toward the ridge.
function tentSnow() {
    const random = seeded(71)
    const positions = []
    const columns = 30
    for (const side of [-1, 1]) {
        const rows = 7
        for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
            const v = (r, c) => {
                const t = r / (rows - 1)
                const z = -1.62 + c / columns * 3.24
                const x = 1.32 - t * 1.32
                const y = TENT.eave + (1.5 - x) / 1.5 * 1.4
                const [, dy] = tentSag(x, y, z)
                const lip = r === 0 ? 0 : 1
                const depth = lip * (0.035 + 0.04 * t + 0.012 * Math.sin(z * 7 + side)) + (r === 0 ? 0 : 0.004 * random())
                // Outward along the roof's normal.
                return [side * (x + depth * 0.68 * (1 - t)), y + dy + depth * (0.73 + 0.27 * t) - (r === 0 ? 0.01 : 0), z]
            }
            const a = v(row, column); const b = v(row, column + 1); const c = v(row + 1, column + 1); const d = v(row + 1, column)
            const quad = side > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]
            for (const p of quad) positions.push(...p)
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(positions.flatMap((value, index) => (index % 3 === 1 ? [] : [value * 0.5])), 2))
    geometry.computeVertexNormals()
    return geometry
}

// A hurricane lantern: base, glass globe in a wire guard, top and bail.
function lanternParts(scale = 1) {
    const s = scale
    const iron = '#2b2d31'
    const metal = assemble([
        [cylinder(0.075 * s, 0.085 * s, 0.05 * s, 16), { p: [0, 0.025 * s, 0], c: iron }],
        [cylinder(0.06 * s, 0.075 * s, 0.03 * s, 16), { p: [0, 0.065 * s, 0], c: iron }],
        [cylinder(0.035 * s, 0.07 * s, 0.05 * s, 16), { p: [0, 0.255 * s, 0], c: iron }],
        [cylinder(0.02 * s, 0.03 * s, 0.035 * s, 10), { p: [0, 0.296 * s, 0], c: iron }],
        ...[0, 1, 2, 3].map(index => [unitCylinder(0.004 * s, 4), { from: [Math.cos(index * 1.571) * 0.066 * s, 0.07 * s, Math.sin(index * 1.571) * 0.066 * s],
            to: [Math.cos(index * 1.571) * 0.055 * s, 0.235 * s, Math.sin(index * 1.571) * 0.055 * s], c: iron }]),
        [new THREE.TorusGeometry(0.064 * s, 0.003 * s, 4, 20).rotateX(Math.PI / 2), { p: [0, 0.15 * s, 0], c: iron }],
        [new THREE.TorusGeometry(0.06 * s, 0.003 * s, 4, 20, Math.PI).rotateX(0), { p: [0, 0.31 * s, 0], c: iron }],
    ])
    const globe = new THREE.LatheGeometry([[0.03, 0], [0.05, 0.03], [0.056, 0.08], [0.05, 0.13], [0.03, 0.16]].map(([r, y]) => new THREE.Vector2(r * s, y * s)), 16)
        .translate(0, 0.075 * s, 0)
    return { metal, globe }
}

// The canvas lit from within, as brightly as its `glow` says.
function glowingCanvas(material) {
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying float vGlow;')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGlow;')
    }
    material.customProgramCacheKey = () => 'tundra-tent-glow'
    return material
}

function tentParts() {
    const shell = tentShell()
    const snow = tentSnow()
    const wood = '#5b4330'
    const random = seeded(17)
    const stakes = []
    const ropes = []
    const guy = (from, to) => {
        ropes.push([rope(from, [to[0], 0.1, to[2]], 0.035), { c: '#9a8a70' }])
        const lean = Math.atan2(to[0] - from[0], 1) * 0.25
        stakes.push([rounded(0.035, 0.3, 0.035, 0.008, 1), { p: [to[0], 0.06, to[2]], r: [0, random() * 0.5, -lean], c: '#6a4e34' }])
        stakes.push([rounded(0.05, 0.02, 0.025, 0.006, 1), { p: [to[0], 0.2, to[2]], r: [0, 0, -lean], c: '#5a3f28' }])
    }
    for (const side of [-1, 1]) for (const along of RAFTERS) guy([side * 1.52, TENT.eave, along], [side * 2.45, 0, along * 1.08])
    for (const end of [-1, 1]) guy([0, TENT.ridge + 0.03, end * 1.78], [0, 0, end * 2.85])
    // Ridge pole ends, the door's uprights, and the stove inside.
    const timber = assemble([
        [cylinder(0.035, 0.035, 3.56, 8).rotateX(Math.PI / 2), { p: [0, TENT.ridge - 0.04, 0], c: wood }],
        [cylinder(0.03, 0.032, TENT.ridge - 0.06, 8), { p: [0, (TENT.ridge - 0.06) / 2, TENT.length / 2 - 0.1], c: wood }],
        // Plank floor inside.
        ...Array.from({ length: 10 }, (_, index) => [rounded(0.28, 0.025, 3.0, 0.008, 1), { p: [-1.33 + index * 0.296, 0.013, 0], c: index % 2 ? '#6e5038' : '#63472f' }]),
        // A cot along the right wall.
        [rounded(0.7, 0.06, 1.9, 0.02, 1), { p: [-0.95, 0.42, -0.3], c: '#56402c' }],
        ...[[-0.6, -1.2], [-0.6, 0.6], [0.6, -1.2], [0.6, 0.6]].map(([dx, dz]) => [unitCylinder(0.02, 6), { from: [-0.95 + dx * 0.5, 0.02, -0.3 + dz], to: [-0.95 + dx * 0.5, 0.4, -0.3 + dz], c: wood }]),
        [rounded(0.66, 0.08, 1.85, 0.035, 2), { p: [-0.95, 0.49, -0.3], c: '#7a2e24' }],
        ...stakes,
        ...ropes,
    ])
    const stove = assemble([
        [rounded(0.55, 0.36, 0.4, 0.02, 1), { p: [0.75, 0.38, -0.8], c: '#232527' }],
        ...[[-0.22, -0.15], [0.22, -0.15], [-0.22, 0.15], [0.22, 0.15]].map(([dx, dz]) => [unitCylinder(0.018, 6), { from: [0.75 + dx, 0, -0.8 + dz], to: [0.75 + dx, 0.21, -0.8 + dz], c: '#232527' }]),
        // The stovepipe out through the roof, with its flashing and a rain cap.
        [cylinder(0.065, 0.065, 2.2, 14), { p: [0.75, 1.65, -0.8], c: '#2e3134' }],
        [cylinder(0.075, 0.075, 0.12, 12, true), { p: [0.75, 2.79, -0.8], c: '#3a3d40' }],
        ...[0, 2.1, 4.2].map(a => [unitCylinder(0.006, 4), { from: [0.75 + Math.cos(a) * 0.06, 2.84, -0.8 + Math.sin(a) * 0.06], to: [0.75 + Math.cos(a) * 0.1, 2.93, -0.8 + Math.sin(a) * 0.1], c: '#2e3134' }]),
        [cylinder(0.01, 0.16, 0.08, 16), { p: [0.75, 2.97, -0.8], c: '#2e3134' }],
    ])
    const firebox = new THREE.PlaneGeometry(0.22, 0.12).translate(0.75, 0.38, -0.595)
    // Door flaps tied back: canvas from the slit's edge pulled to each side.
    const flap = side => {
        const positions = []
        const uvs = []
        const rows = 10
        const edge = t => [side * 0.56 * (1 - t), 1.78 * t, TENT.length / 2 + 0.004]
        // The slit's free edge, pulled back and tied at the side.
        const free = t => {
            const [x, y] = t < 0.45 ? [0.86 - 0.04 * t / 0.45, 0.05 + 0.75 * t / 0.45] : [0.82 * (1 - (t - 0.45) / 0.55), 0.8 + 0.98 * (t - 0.45) / 0.55]
            return [side * x, y, TENT.length / 2 + 0.012 + 0.13 * Math.sin(Math.PI * Math.min(1, t * 1.1))]
        }
        for (let row = 0; row < rows; row += 1) {
            const [a, b] = [row / rows, (row + 1) / rows]
            const quad = [edge(a), free(a), free(b), edge(a), free(b), edge(b)]
            const ordered = side > 0 ? quad : [quad[0], quad[2], quad[1], quad[3], quad[5], quad[4]]
            for (const p of ordered) { positions.push(...p); uvs.push(p[0], p[1]) }
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
        geometry.setAttribute('glow', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3).fill(0.55), 1))
        geometry.computeVertexNormals()
        return geometry
    }
    const flaps = mergeGeometries([flap(1), flap(-1)], false)
    const ties = assemble([
        ...[-1, 1].map(side => [new THREE.TorusGeometry(0.05, 0.009, 5, 14), { p: [side * 0.83, 0.8, TENT.length / 2 + 0.1], r: [Math.PI / 2, 0, 0], s: [1, 0.7, 1], c: '#7a6a52' }]),
        // The back window: bound edges, its storm flap rolled up and tied.
        ...[1.22, 1.62].map(y => [rounded(0.62, 0.026, 0.01, 0.004, 1), { p: [0, y, -1.562], c: '#a08a62' }]),
        ...[-0.3, 0.3].map(x => [rounded(0.026, 0.42, 0.01, 0.004, 1), { p: [x, 1.42, -1.562], c: '#a08a62' }]),
        [cylinder(0.04, 0.04, 0.66, 12).rotateZ(Math.PI / 2), { p: [0, 1.68, -1.6], c: '#b49d72' }],
        ...[-0.2, 0.2].map(x => [rounded(0.025, 0.12, 0.09, 0.006, 1), { p: [x, 1.68, -1.6], c: '#5e4a32' }]),
    ])
    // A snow skirt banked along the foot of the walls (not across the door).
    const skirt = assemble([
        ...[-1, 1].map(side => [new THREE.CapsuleGeometry(0.14, 3.0, 4, 8).rotateX(Math.PI / 2), { p: [side * 1.56, 0, 0], s: [1, 0.55, 1], c: '#ffffff' }]),
        [new THREE.CapsuleGeometry(0.14, 2.8, 4, 8).rotateZ(Math.PI / 2), { p: [0, 0, -1.66], s: [1, 0.55, 1], c: '#ffffff' }],
        ...[-1, 1].map(side => [new THREE.CapsuleGeometry(0.14, 0.75, 4, 8).rotateZ(Math.PI / 2), { p: [side * 1.08, 0, 1.66], s: [1, 0.55, 1], c: '#ffffff' }]),
    ])
    const lantern = lanternParts(0.9)
    return { shell, snow, timber, stove, firebox, flaps, ties, skirt, lantern }
}

const TENT_LANTERN_GLOW = [{ position: [0, 0.15, 0.03], color: '#ffc070', size: 1.1, opacity: 0.75 }]
const TENT_GLOWS = [{ position: [0, 0.8, 2.1], color: '#ffae5a', size: 3.2, opacity: 0.5 }, { position: [0.75, 0.4, -0.5], color: '#ff7a2a', size: 1.2, opacity: 0.5 }, { position: [0, 1.1, 0], color: '#ff9440', size: 5.5, opacity: 0.14 }]
export function Tent({ obstacle, snowProp, quality }) {
    const [x, , z] = obstacle.position
    const canvas = tentCanvasTexture()
    const parts = prebuilt('tundra-tent-parts', tentParts)
    const materials = useMemo(() => ({
        cloth: glowingCanvas(new THREE.MeshStandardMaterial({ map: canvas, ...reliefMaps(canvas, { strength: 1.2, roughness: [0.96, 0.86] }), side: THREE.DoubleSide,
            emissive: '#ff9a4a', emissiveMap: canvas, emissiveIntensity: 1.0 })),
        // Tent poles and pegs: weathered timber; stove and fittings: black iron with rust.
        wood: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 }), 'wood', { scale: 6 }),
        iron: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.7 }), 'bareMetal', { scale: 8, rust: 0.35 }),
        fire: new THREE.MeshBasicMaterial({ color: '#ff9a3a', toneMapped: false }),
        flame: new THREE.MeshBasicMaterial({ color: '#ffd38a', toneMapped: false }),
    }), [canvas])
    useDisposable(useMemo(() => [Object.values(parts).filter(item => item.isBufferGeometry), parts.lantern.metal, parts.lantern.globe,
        Object.values(materials)], [parts, materials]))
    return <group name="asset:tent" position={[x, 0, z]} rotation={[0, obstacle.rotationY, 0]}>
        <mesh geometry={parts.shell} material={materials.cloth} />
        <mesh geometry={parts.flaps} material={materials.cloth} />
        <mesh geometry={parts.snow} material={snowProp} userData={{ soft: true }} />
        <mesh geometry={parts.skirt} material={snowProp} userData={{ soft: true }} />
        <mesh geometry={parts.timber} material={materials.wood} />
        <mesh geometry={parts.ties} material={materials.wood} />
        <mesh geometry={parts.stove} material={materials.iron} />
        <mesh geometry={parts.firebox} material={materials.fire} />
        {/* A lantern hung by the door on a nail. */}
        <group position={[1.15, 0.98, TENT.length / 2 + 0.09]}>
            <mesh geometry={parts.lantern.metal} material={materials.iron} />
            <mesh geometry={parts.lantern.globe} material={materials.flame} />
            <GlowSprites items={TENT_LANTERN_GLOW} />
        </group>
        <GlowSprites items={quality === 'high' ? TENT_GLOWS : TENT_GLOWS.slice(0, 2)} />
    </group>
}

// ------------------------------------------------------------------ the igloo

const IGLOO_DOOR = 0.5
const IGLOO_GLOWS = [[3.1, 0.55, '#ffb060', 2.6, 0.55], [1.7, 0.8, '#ff9a40', 2.2, 0.5]].map(([out, y, color, size, opacity]) => ({ position: [Math.cos(IGLOO_DOOR) * out, y, Math.sin(IGLOO_DOOR) * out], color, size, opacity }))

export function Igloo({ obstacle, snowProp }) {
    const [x, , z] = obstacle.position
    const radius = 2.1
    const blocks = useMemo(() => {
        const random = seeded(23)
        const items = []
        for (let row = 0; row < 7; row += 1) {
            const phi = (row + 0.5) / 7 * Math.PI / 2
            const ringRadius = Math.cos(phi) * radius
            const y = Math.sin(phi) * radius
            const count = Math.max(4, Math.round(ringRadius * 2 * Math.PI / 0.62))
            for (let index = 0; index < count; index += 1) {
                const angle = (index + (row % 2) * 0.5) / count * Math.PI * 2
                if (row < 2 && Math.abs(Math.atan2(Math.sin(angle - IGLOO_DOOR), Math.cos(angle - IGLOO_DOOR))) < 0.38) continue
                const tone = 0.88 + random() * 0.12
                // Hand-cut: each block a little off square and off size.
                const jitter = () => (random() - 0.5) * 0.05
                items.push({ position: [Math.cos(angle) * ringRadius, y, Math.sin(angle) * ringRadius],
                    rotation: [jitter(), -angle + jitter(), phi + jitter()], scale: [0.28 * (0.94 + random() * 0.12), 0.48 * (0.95 + random() * 0.08), 2 * Math.PI * ringRadius / count * (0.91 + random() * 0.06)],
                    color: new THREE.Color(tone * 0.98, tone, Math.min(1, tone * 1.05)) })
            }
        }
        // The tunnel: two rings of blocks in an arch round its axis.
        const along = [Math.cos(IGLOO_DOOR), Math.sin(IGLOO_DOOR)]
        const yawQuaternion = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(along[0], along[1]))
        const axis = new THREE.Vector3(0, 0, 1)
        for (const d of [2.22, 2.6, 2.98]) {
            for (let index = 0; index < 7; index += 1) {
                const a = (index + 0.5 + (d === 2.6 ? 0.5 : 0)) / (d === 2.6 ? 8 : 7) * Math.PI
                if (a > Math.PI) continue
                const tone = 0.88 + random() * 0.12
                const q = yawQuaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, a - Math.PI / 2))
                const position = new THREE.Vector3(Math.cos(a) * 0.84, Math.sin(a) * 0.84, d).applyQuaternion(yawQuaternion)
                items.push({ position: position.toArray(), rotation: new THREE.Euler().setFromQuaternion(q).toArray().slice(0, 3),
                    scale: [0.39, 0.2, 0.38], color: new THREE.Color(tone * 0.98, tone, Math.min(1, tone * 1.05)) })
            }
        }
        return items
    }, [])
    const geometry = useMemo(() => ({
        block: new RoundedBoxGeometry(1, 1, 1, 2, 0.09),
        // Packed snow filling the joints behind the blocks, and the warm inside.
        joints: withDoorway(new THREE.SphereGeometry(radius - 0.13, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2)),
        tunnel: new THREE.CylinderGeometry(0.72, 0.72, 1.22, 18, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2),
        floor: new THREE.PlaneGeometry(1.4, 1.5).rotateX(-Math.PI / 2),
        vent: new THREE.CircleGeometry(0.1, 12),
        mound: driftGeometry(24),
    }), [])
    const drifts = useMemo(() => {
        const random = seeded(24)
        return Array.from({ length: 14 }, (_, index) => {
            const angle = index / 14 * Math.PI * 2 + random() * 0.3
            if (Math.abs(Math.atan2(Math.sin(angle - IGLOO_DOOR), Math.cos(angle - IGLOO_DOOR))) < 0.75) return null
            const r = 2.05 + random() * 0.2
            return { position: [Math.cos(angle) * r, 0, Math.sin(angle) * r], rotation: [0, -angle, 0], scale: [0.55 + random() * 0.3, 0.35 + random() * 0.25, 0.9 + random() * 0.5] }
        }).filter(Boolean)
    }, [])
    const materials = useMemo(() => {
        // The igloo's inside, lit by a lamp: amber near the door, deeper further in.
        const glow = paintedTexture('tundra-igloo-inside', 128, (context, size) => {
            const gradient = context.createLinearGradient(0, 0, 0, size)
            gradient.addColorStop(0, '#ffcf8a'); gradient.addColorStop(0.5, '#e98c3e'); gradient.addColorStop(1, '#7a3a14')
            context.fillStyle = gradient
            context.fillRect(0, 0, size, size)
        })
        return {
            // Cut snow: the packed grain of the snowfield, with its relief.
            ice: new THREE.MeshStandardMaterial({ map: snowProp.map, ...reliefMaps(snowProp.map, { strength: 2.6, roughness: [0.9, 0.6] }), color: '#f4f8fd',
                emissive: '#1a2a3a', emissiveIntensity: 0.3 }),
            // Packed snow in the joints between blocks.
            joints: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#b8c8da', roughness: 0.9, emissive: '#0e1a28', emissiveIntensity: 0.3 }), 'snow', { scale: 12 }),
            inside: new THREE.MeshBasicMaterial({ map: glow, side: THREE.BackSide, toneMapped: false }),
            vent: new THREE.MeshBasicMaterial({ color: '#3a2012' }),
        }
    }, [snowProp])
    useDisposable(useMemo(() => [Object.values(geometry), Object.values(materials)], [geometry, materials]))
    const door = [Math.cos(IGLOO_DOOR), Math.sin(IGLOO_DOOR)]
    const yaw = Math.atan2(door[0], door[1])
    return <group name="asset:igloo" position={[x, 0, z]}>
        <Instances geometry={geometry.block} material={materials.ice} items={blocks} />
        <mesh geometry={geometry.joints} material={materials.joints} />
        <mesh geometry={geometry.joints} material={materials.inside} scale={0.995} />
        <Instances geometry={geometry.mound} material={snowProp} items={drifts} />
        <mesh geometry={geometry.vent} material={materials.vent} position={[0, radius + 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]} />
        {/* The tunnel's warm-lit inside and its packed floor. */}
        <group position={[door[0] * 2.56, 0, door[1] * 2.56]} rotation={[0, yaw, 0]}>
            <mesh geometry={geometry.tunnel} material={materials.inside} />
            <mesh geometry={geometry.floor} material={snowProp} position={[0, 0.012, -0.1]} userData={{ soft: true }} />
        </group>
        <GlowSprites items={IGLOO_GLOWS} />
        <Snowshoes position={[Math.cos(IGLOO_DOOR + 1.05) * 2.32, 0, Math.sin(IGLOO_DOOR + 1.05) * 2.32]} yaw={-(IGLOO_DOOR + 1.05) - Math.PI / 2} />
    </group>
}

// The packed snow behind the blocks, open where the tunnel comes in.
function withDoorway(source) {
    const geometry = source.toNonIndexed()
    const position = geometry.getAttribute('position')
    const kept = []
    for (let index = 0; index < position.count; index += 3) {
        let cx = 0; let cy = 0; let cz = 0
        for (let k = 0; k < 3; k += 1) { cx += position.getX(index + k); cy += position.getY(index + k); cz += position.getZ(index + k) }
        const angle = Math.atan2(cz, cx)
        if (cy / 3 < 0.95 && Math.abs(Math.atan2(Math.sin(angle - IGLOO_DOOR), Math.cos(angle - IGLOO_DOOR))) < 0.4) continue
        for (let k = 0; k < 3; k += 1) kept.push(position.getX(index + k), position.getY(index + k), position.getZ(index + k))
    }
    const result = new THREE.BufferGeometry()
    result.setAttribute('position', new THREE.Float32BufferAttribute(kept, 3))
    result.computeVertexNormals()
    source.dispose()
    geometry.dispose()
    return result
}

// A pair of wood-and-rawhide snowshoes leaning on the igloo.
function Snowshoes({ position, yaw }) {
    const geometry = useMemo(() => {
        const parts = []
        for (const offset of [-0.17, 0.17]) {
            const frame = []
            for (let step = 0; step <= 28; step += 1) {
                const t = step / 28 * Math.PI * 2
                const y = Math.sin(t) * 0.46
                const w = 0.14 * Math.cos(t) * (y > 0 ? 1 : 1 - 0.55 * (-y / 0.46) ** 1.5)
                frame.push(new THREE.Vector3(w, y, 0))
            }
            const shoe = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(frame, true), 40, 0.012, 5, true)
            parts.push([shoe, { p: [offset, 0.5, 0], r: [0, 0, offset * 0.4], c: '#7a5634' }])
            // Rawhide lacing as a lattice, and the binding.
            for (let k = -3; k <= 3; k += 1) {
                parts.push([unitCylinder(0.003, 3), { from: [offset - 0.11 * Math.cos(k * 0.4), 0.5 + k * 0.1 - 0.04, 0], to: [offset + 0.11 * Math.cos(k * 0.4), 0.5 + k * 0.1 + 0.04, 0], c: '#cdb68a' }])
                parts.push([unitCylinder(0.003, 3), { from: [offset + 0.11 * Math.cos(k * 0.4), 0.5 + k * 0.1 - 0.04, 0], to: [offset - 0.11 * Math.cos(k * 0.4), 0.5 + k * 0.1 + 0.04, 0], c: '#cdb68a' }])
            }
            parts.push([rounded(0.1, 0.12, 0.03, 0.01, 1), { p: [offset, 0.56, -0.02], c: '#3a2416' }])
        }
        return assemble(parts)
    }, [])
    // Ash frames and rawhide lacing: grain and wear.
    const material = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), 'wood', { scale: 10, axis: [0, 0, 1] }), [])
    useDisposable(useMemo(() => [geometry, material], [geometry, material]))
    return <group position={position} rotation={[0, yaw, 0]}><mesh geometry={geometry} material={material} rotation={[0.28, 0, 0]} /></group>
}

// ------------------------------------------------------------------ the sled

function sledParts() {
    const ash = '#7a5638'
    const dark = '#4a3222'
    const parts = []
    for (const side of [-1, 1]) {
        const runner = new THREE.CatmullRomCurve3([[side * 0.42, 0.02, -1.33], [side * 0.42, 0.02, 0.55], [side * 0.42, 0.08, 1.02], [side * 0.42, 0.3, 1.28], [side * 0.42, 0.5, 1.22]]
            .map(p => new THREE.Vector3(...p)))
        const strip = new THREE.Shape([new THREE.Vector2(-0.02, -0.012), new THREE.Vector2(0.02, -0.012), new THREE.Vector2(0.02, 0.012), new THREE.Vector2(-0.02, 0.012)])
        parts.push([new THREE.ExtrudeGeometry(strip, { steps: 40, extrudePath: runner }), { c: ash }])
        // Stanchions with braces, the side rail and foot boards.
        for (const along of [-1.1, -0.45, 0.2, 0.8]) {
            parts.push([rounded(0.04, 0.35, 0.04, 0.008, 1), { p: [side * 0.42, 0.195, along], c: dark }])
            parts.push([unitCylinder(0.01, 5), { from: [side * 0.42, 0.05, along - 0.2], to: [side * 0.42, 0.34, along], c: dark }])
        }
        parts.push([rounded(0.035, 0.035, 2.25, 0.01, 1), { p: [side * 0.4, 0.52, -0.2], c: ash }])
        for (const along of [-1.1, -0.45, 0.2, 0.8]) parts.push([unitCylinder(0.012, 5), { from: [side * 0.42, 0.37, along], to: [side * 0.4, 0.51, along], c: dark }])
        parts.push([rounded(0.06, 0.014, 0.3, 0.005, 1), { p: [side * 0.47, 0.047, -1.17], c: '#2f2219' }])
        // Handlebar uprights, curving back from the rear stanchion.
        parts.push([tube([[side * 0.4, 0.37, -1.1], [side * 0.39, 0.7, -1.17], [side * 0.38, 0.98, -1.23], [side * 0.36, 1.08, -1.25]], 0.02, 10, 6), { c: ash }])
    }
    for (let slat = 0; slat < 9; slat += 1) parts.push([rounded(0.86, 0.022, 0.18, 0.006, 1), { p: [0, 0.38, -1.15 + slat * 0.25], c: slat % 2 ? ash : '#6a4a30' }])
    for (const along of [-1.1, -0.45, 0.2, 0.8]) parts.push([rounded(0.88, 0.035, 0.05, 0.008, 1), { p: [0, 0.355, along], c: dark }])
    // The handlebar and the brush bow round the front.
    parts.push([cylinder(0.022, 0.022, 0.8, 10).rotateZ(Math.PI / 2), { p: [0, 1.08, -1.25], c: dark }])
    parts.push([tube([[-0.42, 0.5, 1.22], [-0.3, 0.46, 1.42], [0, 0.44, 1.5], [0.3, 0.46, 1.42], [0.42, 0.5, 1.22]], 0.02, 16, 6), { c: ash }])
    const wood = assemble(parts)
    // Cargo: a duffel, a crate and a bedroll, lashed down.
    const cargo = assemble([
        [new THREE.CapsuleGeometry(0.2, 0.75, 6, 14).rotateX(Math.PI / 2), { p: [0, 0.59, -0.5], s: [1.05, 0.95, 1], c: '#6f7b5e' }],
        [cylinder(0.12, 0.12, 0.72, 14).rotateZ(Math.PI / 2), { p: [0, 0.51, 0.3], c: '#8a3a2a' }],
        ...[-0.22, 0.22].map(dx => [new THREE.TorusGeometry(0.125, 0.012, 4, 16).rotateY(Math.PI / 2), { p: [dx, 0.51, 0.3], c: '#2e2018' }]),
    ])
    const box = rounded(0.5, 0.3, 0.36, 0.02, 1)
    const iron = assemble([
        [box, { p: [0, 0.55, 0.85], c: '#6d4a2c' }],
        [rounded(0.52, 0.03, 0.38, 0.01, 1), { p: [0, 0.71, 0.85], c: '#5c3e25' }],
        ...[-0.75, -0.25].map(along => [new THREE.TorusGeometry(1, 0.018, 4, 28), { p: [0, 0.59, along], s: [0.217, 0.198, 1], c: '#3a2618' }]),
        [new THREE.TorusGeometry(1, 0.012, 4, 20), { p: [0, 0.55, 0.85], r: [Math.PI / 2, 0, 0], s: [0.26, 0.19, 1], c: '#3a2618' }],
    ])
    const snow = assemble([
        [new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), { p: [0, 0.76, -0.5], s: [0.17, 0.04, 0.48], c: '#ffffff' }],
        [new THREE.SphereGeometry(1, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), { p: [0, 0.725, 0.85], s: [0.22, 0.03, 0.15], c: '#ffffff' }],
    ])
    return { wood, cargo, iron, snow }
}

export function Sled({ obstacle, snowProp }) {
    const [x, , z] = obstacle.position
    const canvas = tentCanvasTexture()
    const { wood, cargo, iron, snow } = prebuilt('tundra-sled-parts', sledParts)
    const materials = useMemo(() => ({
        // Sled runners and slats: timber, grain along the sled.
        wood: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), 'wood', { scale: 6, axis: [0, 0, 1] }),
        cloth: new THREE.MeshStandardMaterial({ map: canvas, ...reliefMaps(canvas, { strength: 1.2, roughness: [0.96, 0.86] }), vertexColors: true }), // (The tent's own weave.)
    }), [canvas])
    useDisposable(useMemo(() => [wood, cargo, iron, snow, Object.values(materials)], [wood, cargo, iron, snow, materials]))
    return <group name="asset:sled" position={[x, 0, z]} rotation={[0, obstacle.rotationY, 0]}>
        <mesh geometry={wood} material={materials.wood} />
        <mesh geometry={iron} material={materials.wood} />
        <mesh geometry={cargo} material={materials.cloth} />
        <mesh geometry={snow} material={snowProp} userData={{ soft: true }} />
    </group>
}

// --------------------------------------------------------- the fire's company

// Bark-clad round with end grain at both ends, `length` long along x.
function logParts(length, radius, seed) {
    const random = seeded(seed)
    const body = new THREE.CylinderGeometry(radius, radius, length, 16, 6, true).rotateZ(Math.PI / 2)
    const position = body.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const px = position.getX(index)
        const a = Math.atan2(position.getZ(index), position.getY(index))
        // Gnarled bark, smoothing to a clean round at the sawn ends.
        const end = Math.min(1, (length / 2 - Math.abs(px)) / (length * 0.12))
        const bump = 1 + end * (0.035 * Math.sin(a * 5 + px * 3) + 0.02 * Math.sin(a * 11))
        position.setY(index, position.getY(index) * bump)
        position.setZ(index, position.getZ(index) * bump)
    }
    body.computeVertexNormals()
    // Bark UVs: around the log, and along it.
    const uv = body.getAttribute('uv')
    for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getX(index) * 2, uv.getY(index) * length * 0.6)
    const ends = mergeGeometries([-1, 1].map(side => new THREE.CircleGeometry(radius * 1.005, 16).rotateY(side * Math.PI / 2).translate(side * length / 2, 0, 0)))
    // A branch stub or two.
    const stubs = [0, 1].map(() => cylinder(radius * 0.18, radius * 0.25, radius * 0.5, 7).translate(0, radius * 1.05, 0)
        .rotateX((random() - 0.5) * 2.4).translate((random() - 0.5) * length * 0.6, 0, 0))
    return { bark: mergeGeometries([body, ...stubs.map(stub => stub.toNonIndexed())].map(g => (g.index ? g.toNonIndexed() : g)), false), ends }
}

function fireSideParts() {
    const log = logParts(1.6, 0.23, 4)
    const kettle = assemble([
        [new THREE.LatheGeometry([[0, 0], [0.1, 0], [0.12, 0.03], [0.125, 0.1], [0.1, 0.16], [0.06, 0.18], [0.055, 0.19], [0, 0.2]].map(([r, y]) => new THREE.Vector2(r, y)), 20), { c: '#3d6f94' }],
        [new THREE.SphereGeometry(0.018, 8, 6), { p: [0, 0.205, 0], c: '#14181c' }],
        [tube([[0.09, 0.08, 0], [0.16, 0.13, 0], [0.2, 0.18, 0]], 0.014, 6, 6), { c: '#3d6f94' }],
        [new THREE.TorusGeometry(0.1, 0.006, 4, 16, Math.PI), { p: [0, 0.19, 0], r: [0, Math.PI / 2, 0], c: '#202326' }],
    ])
    const mug = assemble([
        [new THREE.LatheGeometry([[0, 0], [0.04, 0], [0.042, 0.09], [0.038, 0.09], [0.036, 0.005], [0, 0.005]].map(([r, y]) => new THREE.Vector2(r, y)), 16), { c: '#e8e4da' }],
        [new THREE.TorusGeometry(0.026, 0.006, 4, 10, Math.PI), { p: [0.042, 0.045, 0], r: [0, 0, -Math.PI / 2], c: '#e8e4da' }],
        [new THREE.TorusGeometry(0.041, 0.003, 4, 16).rotateX(Math.PI / 2), { p: [0, 0.09, 0], c: '#1c2a3a' }],
    ])
    const snow = new THREE.SphereGeometry(1, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2)
    return { log, kettle, mug, snow }
}

// Two logs to sit on, an enamel kettle and a mug.
export function FireSide({ bark, snowProp }) {
    const grain = endGrainTexture()
    const parts = prebuilt('tundra-fireside-parts', fireSideParts)
    const materials = useMemo(() => ({
        bark: new THREE.MeshStandardMaterial({ map: bark, ...reliefMaps(bark, { strength: 3, roughness: [0.95, 0.8] }) }),
        grain: new THREE.MeshStandardMaterial({ map: grain, roughness: 0.85 }),
        // Enamelware: glossy, chipped to black iron at the rims, sooty.
        enamel: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.1 }), 'paintedMetal',
            { scale: 14, rust: 0.05, chips: 0.45, chipColor: '#1a1a1c', chipMetal: 0.5, grime: 0.35 }),
    }), [bark, grain])
    useDisposable(useMemo(() => [parts.log.bark, parts.log.ends, parts.kettle, parts.mug, parts.snow, Object.values(materials)], [parts, materials]))
    return <group name="asset:fireside">
        {[[-1.7, 0.5, -0.5], [1.4, -1.2, 0.9]].map(([x, z, yaw]) => <group key={x} position={[x, 0.2, z]} rotation={[0, yaw, 0]}>
            <mesh geometry={parts.log.bark} material={materials.bark} />
            <mesh geometry={parts.log.ends} material={materials.grain} />
            <mesh geometry={parts.snow} material={snowProp} position={[x > 0 ? -0.35 : 0.4, 0.212, 0]} scale={[0.38, 0.04, 0.08]} userData={{ soft: true }} />
        </group>)}
        <mesh geometry={parts.kettle} material={materials.enamel} position={[-1.06, 0.0, -0.99]} rotation={[0, 0.7, 0]} />
        {/* A mug left on the seat log. */}
        <mesh geometry={parts.mug} material={materials.enamel} position={[-1.7 - 0.25 * Math.cos(0.5), 0.428, 0.5 + 0.25 * Math.sin(-0.5)]} rotation={[0, 1.2, 0]} />
    </group>
}

function woodpileParts() {
    // A quarter-round split: two split faces and the bark arc.
    const R = 0.075
    const shape = new THREE.Shape()
    shape.moveTo(0, 0)
    for (let step = 0; step <= 10; step += 1) {
        const a = step / 10 * Math.PI
        const r = R * (1 + 0.04 * Math.sin(step * 2.3))
        shape.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    shape.closePath()
    const piece = new THREE.ExtrudeGeometry(shape, { depth: 0.44, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 4 })
    piece.translate(0, -R * 0.42, -0.22)
    // Caps take the end grain (centred on the heart); sides the split face, bark on the arc.
    const position = piece.getAttribute('position')
    const normal = piece.getAttribute('normal')
    const uv = piece.getAttribute('uv')
    const colour = new Float32Array(position.count * 3)
    for (let index = 0; index < position.count; index += 1) {
        const px = position.getX(index)
        const py = position.getY(index) + R * 0.42
        if (Math.abs(normal.getZ(index)) > 0.9) uv.setXY(index, 0.5 + px / (2.2 * R), 0.5 + py / (2.2 * R))
        const radial = Math.hypot(px, py) > R * 0.9 && (normal.getX(index) * px + normal.getY(index) * py) > 0.05
        const c = radial ? C('#4a3524') : C('#ffffff')
        colour.set([c.r, c.g, c.b], index * 3)
    }
    piece.setAttribute('color', new THREE.BufferAttribute(colour, 3))
    const random = seeded(19)
    const items = []
    for (let row = 0; row < 5; row += 1) {
        for (let column = 0; column < 12; column += 1) {
            const x = -1.22 + column * 0.15 + (row % 2) * 0.07 + (random() - 0.5) * 0.02
            if (x > 0.5) continue
            items.push({ position: [x, 0.075 + row * 0.13, (random() - 0.5) * 0.05], rotation: [0, (random() - 0.5) * 0.08, random() * Math.PI * 2],
                scale: [0.95 + random() * 0.15, 0.95 + random() * 0.15, 0.9 + random() * 0.2] })
        }
    }
    const stump = logParts(0.46, 0.3, 9)
    // Built handle along +x, the bit pointing down (-y).
    const axe = assemble([
        [tube([[-0.04, 0, 0], [0.25, 0.01, 0], [0.5, -0.008, 0], [0.7, 0.014, 0]], 0.017, 12, 7), { c: '#8a6a44' }],
        [new THREE.ExtrudeGeometry(new THREE.Shape([[-0.05, -0.04], [0.05, -0.04], [0.06, -0.02], [0.17, -0.07], [0.18, 0.07], [0.06, 0.025], [0.05, 0.04], [-0.05, 0.04]]
            .map(([u, v]) => new THREE.Vector2(u, v))), { depth: 0.03, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.003, bevelSegments: 1 }).translate(0, 0, -0.015)
            .rotateZ(-Math.PI / 2), { c: p => (p.y < -0.12 ? C('#c9ced4') : C('#4f555c')) }],
    ])
    const snow = new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2)
    return { piece, items, stump, axe, snow }
}

// Split firewood stacked between stakes, a chopping stump and an axe.
export function Woodpile({ position, rotationY, bark, snowProp }) {
    const grain = endGrainTexture()
    const split = splitWoodTexture()
    const { piece, items, stump, axe, snow } = prebuilt('tundra-woodpile-parts', woodpileParts)
    const materials = useMemo(() => ({
        // (The ends carry white: both halves then share one shader.)
        piece: [new THREE.MeshStandardMaterial({ map: grain, vertexColors: true, roughness: 0.85 }), new THREE.MeshStandardMaterial({ map: split, vertexColors: true, roughness: 0.9 })],
        bark: new THREE.MeshStandardMaterial({ map: bark, ...reliefMaps(bark, { strength: 3, roughness: [0.95, 0.8] }) }),
        grain: new THREE.MeshStandardMaterial({ map: grain, roughness: 0.85 }),
        axe: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.5 }), 'bareMetal', { scale: 12, rust: 0.3 }),
        stake: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#4a3524', roughness: 0.9 }), 'wood', { scale: 6 }),
    }), [bark, grain, split])
    useDisposable(useMemo(() => [piece, stump.bark, stump.ends, axe, snow, materials.piece, materials.bark, materials.grain, materials.axe, materials.stake],
        [piece, stump, axe, snow, materials]))
    return <group name="asset:woodpile" position={position} rotation={[0, rotationY, 0]}>
        <Instances geometry={piece} material={materials.piece} items={items} />
        {[-1.33, 0.6].map(px => <mesh key={px} material={materials.stake} position={[px, 0.42, 0]}><boxGeometry args={[0.05, 0.86, 0.05]} /></mesh>)}
        <mesh material={snowProp} position={[-0.36, 0.625, 0]} scale={[0.9, 0.06, 0.25]} geometry={snow} userData={{ soft: true }} />
        {/* The chopping stump, with an axe sunk in its top. */}
        <group position={[0.97, 0.23, 0.12]} rotation={[0, 0, Math.PI / 2]}>
            <mesh geometry={stump.bark} material={materials.bark} />
            <mesh geometry={stump.ends} material={materials.grain} />
        </group>
        <mesh geometry={snow} material={snowProp} position={[1.06, 0.46, 0.08]} scale={[0.14, 0.025, 0.12]} userData={{ soft: true }} />
        <mesh geometry={axe} material={materials.axe} position={[0.97, 0.6, 0.1]} rotation={[0, 0.7, 0.3]} />
    </group>
}

// --------------------------------------------------------------- set dressing

// A sign board: an arrow-pointed plank with the name painted on its face.
function boardTexture(text) {
    return paintedTexture(`tundra-board-${text}`, 512, (context, size, random) => {
        context.fillStyle = '#6b4a2c'
        context.fillRect(0, 0, size, size)
        for (let y = 2; y < size; y += 3 + random() * 4) {
            context.strokeStyle = `rgba(${random() < 0.5 ? '40,24,12' : '150,110,70'},${0.15 + random() * 0.25})`
            context.lineWidth = 1 + random() * 1.5
            context.beginPath(); context.moveTo(0, y); context.bezierCurveTo(size * 0.3, y + (random() - 0.5) * 8, size * 0.7, y + (random() - 0.5) * 8, size, y); context.stroke()
        }
        // The board's face is the band at the canvas's middle (512 x 118); the
        // text keeps clear of the ends, which also wrap round the arrow's point.
        context.fillStyle = '#efe4cf'
        fitText(context, text, { x: size / 2, y: size / 2 + 4, width: size * 0.68, size: 72, family: 'Georgia, "Times New Roman", serif' })
    }, { repeat: [1, 1] })
}

const BOARD = { length: 0.86, height: 0.17, point: 0.12, depth: 0.028 }

function boardGeometry() {
    const { length, height, point } = BOARD
    const shape = new THREE.Shape()
    shape.moveTo(0, -height / 2); shape.lineTo(length - point, -height / 2); shape.lineTo(length, 0); shape.lineTo(length - point, height / 2); shape.lineTo(0, height / 2); shape.closePath()
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: BOARD.depth, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 })
    geometry.translate(0, 0, -BOARD.depth / 2)
    // The texture's middle band (512 x 118) spans the board's straight part, front and back.
    const position = geometry.getAttribute('position')
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < position.count; index += 1) {
        const front = position.getZ(index) > 0
        const u = position.getX(index) / (length - point)
        uv.setXY(index, front ? u : 1 - u, 0.5 + position.getY(index) / height * (118 / 512))
    }
    return geometry
}

function campDressingParts() {
    const board = boardGeometry()
    const post = assemble([
        [cylinder(0.055, 0.065, 2.0, 10), { p: [0, 1.0, 0], c: '#6a4b31' }],
        [new THREE.ConeGeometry(0.075, 0.1, 10), { p: [0, 2.05, 0], c: '#4f3725' }],
    ])
    // Lantern post: a squared timber, an iron arm with a brace and a hook.
    const lanternPost = assemble([
        [rounded(0.11, 2.2, 0.11, 0.015, 1), { p: [0, 1.1, 0], c: '#5e4430' }],
        [new THREE.ConeGeometry(0.09, 0.08, 4).rotateY(Math.PI / 4), { p: [0, 2.24, 0], c: '#4a3424' }],
        [rounded(0.4, 0.03, 0.03, 0.006, 1), { p: [-0.2, 2.0, 0], c: '#26282b' }],
        [unitCylinder(0.01, 5), { from: [-0.05, 1.78, 0], to: [-0.3, 1.99, 0], c: '#26282b' }],
        [new THREE.TorusGeometry(0.025, 0.004, 4, 12), { p: [-0.26, 1.965, 0], c: '#26282b' }],
        [rounded(0.04, 0.12, 0.125, 0.006, 1), { p: [-0.075, 1.88, 0], c: '#26282b' }],
    ])
    // The tripod: three two-section legs from a hub, a centre column and a ball head.
    const legs = []
    for (let index = 0; index < 3; index += 1) {
        const a = index / 3 * Math.PI * 2 + 0.3
        const top = [Math.cos(a) * 0.045, 1.16, Math.sin(a) * 0.045]
        const foot = [Math.cos(a) * 0.46, 0.02, Math.sin(a) * 0.46]
        const mid = top.map((v, k) => v + (foot[k] - v) * 0.5)
        legs.push([unitCylinder(0.014, 8), { from: top, to: mid, c: '#1f2124' }])
        legs.push([unitCylinder(0.01, 8), { from: mid, to: foot, c: '#3a3d42' }])
        legs.push([unitCylinder(0.018, 8), { from: mid.map((v, k) => v - (foot[k] - top[k]) * 0.03), to: mid.map((v, k) => v + (foot[k] - top[k]) * 0.03), c: '#111214' }])
        legs.push([new THREE.SphereGeometry(0.018, 8, 6), { p: foot, c: '#111214' }])
    }
    const stand = assemble([
        ...legs,
        [cylinder(0.05, 0.05, 0.06, 12), { p: [0, 1.17, 0], c: '#1f2124' }],
        [cylinder(0.013, 0.013, 0.14, 8), { p: [0, 1.21, 0], c: '#9aa0a8' }],
        [new THREE.SphereGeometry(0.026, 12, 8), { p: [0, 1.25, 0], c: '#2a2c30' }],
        [unitCylinder(0.007, 6), { from: [0, 1.25, 0], to: [0.16, 1.2, 0.08], c: '#2a2c30' }],
    ])
    // The camera, built lens toward -z: body, grip, prism, lens and hood.
    const camera = assemble([
        [rounded(0.15, 0.1, 0.075, 0.012, 2), { c: '#1b1c1f' }],
        [rounded(0.04, 0.095, 0.09, 0.015, 2), { p: [0.06, -0.003, -0.01], c: '#141517' }],
        [rounded(0.06, 0.045, 0.06, 0.01, 2), { p: [0, 0.065, 0], c: '#1b1c1f' }],
        [cylinder(0.012, 0.012, 0.012, 10), { p: [0.045, 0.055, 0.005], c: '#3a3c40' }],
        [new THREE.LatheGeometry([[0.034, 0], [0.036, 0.02], [0.036, 0.06], [0.039, 0.065], [0.039, 0.11], [0.036, 0.115], [0.038, 0.14], [0.05, 0.19], [0.048, 0.19], [0.036, 0.145]]
            .map(([r, y]) => new THREE.Vector2(r, y)), 20).rotateX(-Math.PI / 2), { p: [0, 0, -0.035], c: p => (p.z < -0.1 && p.z > -0.15 ? C('#2c2d30') : C('#111214')) }],
        [new THREE.CircleGeometry(0.034, 18).rotateY(Math.PI), { p: [0, 0, -0.18], c: '#1b2a3c' }],
        [rounded(0.06, 0.04, 0.003, 0.002, 1), { p: [-0.02, 0.005, 0.039], c: '#0c1014' }],
        [rounded(0.05, 0.012, 0.04, 0.004, 1), { p: [0, -0.055, 0], c: '#2a2c30' }],
    ])
    const ski = (() => {
        const geometry = new THREE.BoxGeometry(0.075, 1.7, 0.016, 1, 34, 1)
        const position = geometry.getAttribute('position')
        for (let index = 0; index < position.count; index += 1) {
            const y = position.getY(index)
            const t = (y + 0.85) / 1.7
            const taper = 1 - 0.18 * Math.sin(Math.PI * t)
            const tip = Math.max(0, (t - 0.86) / 0.14)
            position.setX(index, position.getX(index) * taper * (1 - 0.45 * tip * tip))
            position.setZ(index, position.getZ(index) + tip * tip * 0.09)
            position.setY(index, y - tip * tip * 0.02)
        }
        geometry.computeVertexNormals()
        return geometry
    })()
    const skiSet = assemble([
        ...[-0.07, 0.07].flatMap(dx => [
            [ski, { p: [dx, 0.8, 0], r: [0.05, 0, dx * 0.9], c: (p, n) => (Math.abs(n.z) > 0.5 && p.y > 0.95 && p.y < 1.05 ? C('#f2efe8') : C(n.z < -0.5 ? '#1c1c1e' : '#b8322a')) }],
            [rounded(0.08, 0.12, 0.05, 0.01, 1), { p: [dx * 1.0, 0.72, 0.02], r: [0.05, 0, dx * 0.9], c: '#26282b' }],
            [rounded(0.07, 0.05, 0.035, 0.008, 1), { p: [dx * 1.0, 0.9, 0.018], r: [0.05, 0, dx * 0.9], c: '#d8d8d4' }],
        ]),
        ...[-0.3, 0.3].flatMap(dx => [
            [unitCylinder(0.009, 8), { from: [dx * 1.05, -0.05, 0.12], to: [dx * 0.92, 1.25, 0.06], c: '#a7adb4' }],
            [cylinder(0.016, 0.014, 1, 10), { from: [dx * 0.935, 1.12, 0.066], to: [dx * 0.92, 1.28, 0.06], c: '#1a1a1c' }],
            [new THREE.TorusGeometry(0.04, 0.005, 4, 12), { p: [dx * 0.91, 1.25, 0.06], r: [0, 0, 0], s: [1, 1.5, 1], c: '#2a3a6a' }],
            [new THREE.TorusGeometry(0.045, 0.006, 4, 16).rotateX(Math.PI / 2), { p: [dx * 1.045, 0.12, 0.117], c: '#1a1a1c' }],
        ]),
    ])
    // The fishing camp: a slush ring, a folding stool, a bucket, a fish, a rod on a forked stick.
    const random = seeded(7)
    const slush = new THREE.TorusGeometry(0.44, 0.09, 6, 26)
    const sp = slush.getAttribute('position')
    for (let index = 0; index < sp.count; index += 1) {
        const n = 1 + 0.25 * Math.sin(index * 1.7) * random()
        sp.setZ(index, Math.max(0, sp.getZ(index)) * 0.45 * n)
    }
    slush.rotateX(-Math.PI / 2)
    slush.computeVertexNormals()
    const gear = assemble([
        // Stool: crossed legs and a canvas seat.
        ...[-1, 1].flatMap(side => [-1, 1].map(lean => [unitCylinder(0.01, 6), { from: [0.75 + side * 0.13, 0.0, 0.2 - lean * 0.13], to: [0.75 + side * 0.13, 0.42, 0.2 + lean * 0.13], c: '#4c5258' }])),
        ...[-1, 1].map(lean => [cylinder(0.012, 0.012, 0.3, 6).rotateZ(Math.PI / 2), { p: [0.75, 0.43, 0.2 + lean * 0.13], c: '#4c5258' }]),
        [rounded(0.3, 0.012, 0.24, 0.005, 1), { p: [0.75, 0.43, 0.2], c: '#2f4a3a' }],
        // The bucket.
        [new THREE.LatheGeometry([[0, 0.005], [0.12, 0.005], [0.15, 0.3], [0.158, 0.31], [0.152, 0.31], [0.142, 0.29], [0.115, 0.02], [0, 0.02]].map(([r, y]) => new THREE.Vector2(r, y)), 20),
            { p: [-0.6, 0, 0.35], c: '#a52a24' }],
        [new THREE.CircleGeometry(0.13, 16).rotateX(-Math.PI / 2), { p: [-0.6, 0.2, 0.35], c: '#0d1a22' }],
        [new THREE.TorusGeometry(0.15, 0.004, 4, 16, Math.PI), { p: [-0.6, 0.31, 0.35], r: [0, 0.3, 0], c: '#2a2c30' }],
        // A fish on the ice.
        [new THREE.SphereGeometry(0.05, 10, 8), { p: [-0.62, 0.02, -0.3], s: [3.2, 0.55, 1], r: [0, 0.4, 0], c: (p, n) => (n.y > 0.2 ? C('#4a6650') : C('#c8cfc4')) }],
        [new THREE.ConeGeometry(0.04, 0.07, 4).rotateZ(Math.PI / 2), { p: [-0.45, 0.02, -0.37], r: [0, 0.4 + Math.PI, 0], s: [1, 1, 0.25], c: '#3c5242' }],
        // The forked stick, the rod with its reel and the line into the hole.
        [unitCylinder(0.012, 6), { from: [0.55, 0.0, -0.28], to: [0.55, 0.42, -0.28], c: '#5a4230' }],
        [unitCylinder(0.008, 5), { from: [0.55, 0.4, -0.28], to: [0.5, 0.5, -0.28], c: '#5a4230' }],
        [unitCylinder(0.008, 5), { from: [0.55, 0.4, -0.28], to: [0.6, 0.5, -0.28], c: '#5a4230' }],
        [cylinder(0.006, 0.013, 1, 8), { from: [0.2, 0.8, -0.28], to: [0.98, 0.015, -0.28], c: '#2a2a2e' }],
        [cylinder(0.016, 0.016, 1, 8), { from: [0.97, 0.025, -0.28], to: [0.83, 0.166, -0.28], c: '#b08a5a' }],
        [cylinder(0.035, 0.035, 0.025, 14).rotateX(Math.PI / 2), { p: [0.79, 0.215, -0.25], c: '#6a7078' }],
        [unitCylinder(0.0015, 3), { from: [0.2, 0.8, -0.28], to: [0.05, 0.004, -0.05], c: '#e6e8ea' }],
    ])
    return { board, post, lanternPost, stand, camera, skiSet, slush, gear, lantern: lanternParts(1.05),
        snow: new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), drift: driftGeometry(31, 16), disc: new THREE.CircleGeometry(0.37, 28) }
}

const POST_GLOWS = [{ position: [0, 0.16, 0], color: '#ffc070', size: 1.3, opacity: 0.85 }, { position: [0, 0.05, 0], color: '#ff9a50', size: 3.5, opacity: 0.2 }]
export function CampDressing({ sign, lantern, tripod, skis, hole, bark, snowProp }) {
    const parts = prebuilt('tundra-camp-dressing-parts', campDressingParts)
    const boards = useMemo(() => [['CAMP', -0.4, 1.25], ['LAKE', 2.6, 1.5], ['NORTH', 0.9, 1.75]].map(([text, yaw, y]) => ({
        text, yaw, y, material: new THREE.MeshStandardMaterial({ map: boardTexture(text), roughness: 0.85 }) })), [])
    const materials = useMemo(() => ({
        wood: new THREE.MeshStandardMaterial({ map: bark, vertexColors: true, roughness: 0.85 }),
        painted: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 }), 'paintedMetal', { scale: 8, rust: 0.2 }),
        metal: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.6 }), 'bareMetal', { scale: 8 }),
        flame: new THREE.MeshBasicMaterial({ color: '#ffd28a', toneMapped: false }),
        hole: pictureMaterial(holeTexture(), '#ffffff', { polygonOffset: true, polygonOffsetFactor: -2 }),
        slush: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#dceefa', roughness: 0.75, emissive: '#16304a', emissiveIntensity: 0.25 }), 'ice', { scale: 8, cracks: 0.2 }),
    }), [bark])
    useDisposable(useMemo(() => [Object.values(parts).filter(item => item.isBufferGeometry), parts.lantern.metal, parts.lantern.globe,
        Object.values(materials), boards.map(board => board.material)], [parts, materials, boards]))
    const at = obstacle => [obstacle.position[0], 0, obstacle.position[2]]
    return <group>
        <group name="asset:signpost" position={at(sign)}>
            <mesh geometry={parts.post} material={materials.wood} />
            <mesh geometry={parts.snow} material={snowProp} position={[0, 2.08, 0]} scale={[0.07, 0.035, 0.07]} userData={{ soft: true }} />
            {boards.map(({ text, yaw, y, material }) => <group key={text} position={[0, y, 0]} rotation={[0, yaw, 0]}>
                <mesh geometry={parts.board} material={material} position={[0.062, 0, 0]} />
                <mesh geometry={parts.snow} material={snowProp} position={[0.42, BOARD.height / 2 + 0.004, 0]} scale={[0.32, 0.018, 0.016]} userData={{ soft: true }} />
            </group>)}
        </group>
        <group name="asset:lantern-post" position={at(lantern)}>
            <mesh geometry={parts.lanternPost} material={materials.metal} />
            <group position={[-0.26, 1.62, 0]}>
                <mesh geometry={parts.lantern.metal} material={materials.metal} />
                <mesh geometry={parts.lantern.globe} material={materials.flame} />
                <GlowSprites items={POST_GLOWS} />
            </group>
        </group>
        <group name="asset:tripod" position={at(tripod)} rotation={[0, 0.5, 0]}>
            <mesh geometry={parts.stand} material={materials.metal} />
            <mesh geometry={parts.camera} material={materials.painted} position={[0, 1.3, 0]} rotation={[0.75, 0, 0]} />
            {[0.3, 2.39, 4.49].map(a => <mesh key={a} geometry={parts.drift} material={snowProp} position={[Math.cos(a) * 0.46, 0, Math.sin(a) * 0.46]} scale={[0.13, 0.05, 0.13]}
                userData={{ soft: true }} />)}
        </group>
        <group name="asset:skis" position={at(skis)} rotation={[0, -0.3, 0]}>
            <mesh geometry={parts.drift} material={snowProp} scale={[0.72, 0.2, 0.52]} userData={{ soft: true }} />
            <mesh geometry={parts.skiSet} material={materials.painted} />
        </group>
        <group name="asset:fishing" position={at(hole)}>
            <mesh geometry={parts.disc} material={materials.hole} position={[0, 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} />
            <mesh geometry={parts.slush} material={materials.slush} position={[0, 0.0, 0]} userData={{ soft: true }} />
            <mesh geometry={parts.gear} material={materials.painted} />
        </group>
    </group>
}

prebuildWhenIdle([tentCanvasTexture, () => prebuilt('tundra-tent-parts', tentParts), () => prebuilt('tundra-sled-parts', sledParts), () => prebuilt('tundra-fireside-parts', fireSideParts),
    () => prebuilt('tundra-woodpile-parts', woodpileParts), () => prebuilt('tundra-camp-dressing-parts', campDressingParts)])
