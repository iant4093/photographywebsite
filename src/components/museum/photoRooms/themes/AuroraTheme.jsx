/* eslint-disable react-hooks/immutability -- Snow, ice and fire shaders and the fire's glow animate in place every frame. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { blurredLayer, Glow, glowTexture, GLSL_NOISE, Instances, paintedTexture, Particles, PhotoScreen, reliefMaps, seeded, SkyDome, speckle, surfaceDetail, useTime } from '../kit'
import { useMuseumProp } from '../../useMuseumProp'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { playMuseumSound } from '../../museumSound'
import AuroraLife from './AuroraLife'
import CampClutter from './AuroraCamp'
import { CampDressing, FireSide, Igloo, Sled, Tent, Woodpile } from './AuroraProps'
import { AURORA_FOX_PATH } from './auroraStarshipParts'
import { Glows, useCooldown, useGlowSprite } from './auroraStarshipGlows'
import { boulderGeometry, driftGeometry, snowRockMaterial } from './auroraScenery'
import { prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { useSeason } from './roomLife'

// Aurora Tundra: a frozen plain under the northern lights. The photo is set in
// a slab of cracked ice; a campfire, an igloo, a lit canvas tent and a dog
// sled keep the night company beside a frozen lake, ringed by snow-laden
// pines and far mountains.

const SKY = { top: '#020814', bottom: '#0f2a3e', horizon: '#1d4258' }
const LAKE = { x: 9.8, z: -23, rx: 6.2, rz: 4.6 }

// ----------------------------------------------------------------- textures

// Repeat `draw` around the tile's edges so strokes wrap and the texture tiles.
function wrapped(context, size, draw) {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
        context.save()
        context.translate(dx, dy)
        draw()
        context.restore()
    }
}

// Wind-packed snow: soft blue hollows, long wind ripples (sastrugi) lit on one
// edge and shaded on the other, and fine glittering grains.
function drawSnow(context, size, random, { ripples = 70, grains = 26000, hollows = 0.07 } = {}) {
    // Only faint, broad hollows: strong blotches tile into a mottled pattern.
    speckle(context, size, random, {
        base: '#d8e3ef', flecks: ['#d8e3ef'], count: 0,
        blotches: [[`rgba(128,156,196,${hollows})`, 30, size * 0.14], ['rgba(255,255,255,0.1)', 20, size * 0.12], [`rgba(150,175,215,${hollows * 0.6})`, 10, size * 0.28]],
    })
    // Ripples are drawn soft (blurred), like drifted snow rather than scratches.
    blurredLayer(context, size, Math.max(1, size / 400), context => {
    for (let index = 0; index < ripples; index += 1) {
        const y0 = random() * size
        const amplitude = size * (0.004 + random() * 0.012)
        const periods = 1 + Math.floor(random() * 3)
        const phase = random() * Math.PI * 2
        const span = size * (0.2 + random() * 0.6)
        const start = random() * size
        const width = size * (0.003 + random() * 0.006)
        const path = offset => {
            context.beginPath()
            for (let step = 0; step <= 48; step += 1) {
                const x = start + step / 48 * span
                const taper = Math.sin(step / 48 * Math.PI)
                const y = y0 + offset * taper + Math.sin(x / size * Math.PI * 2 * periods + phase) * amplitude
                if (step) context.lineTo(x, y)
                else context.moveTo(x, y)
            }
        }
        wrapped(context, size, () => {
            context.lineCap = 'round'
            context.strokeStyle = 'rgba(112,140,184,0.12)'
            context.lineWidth = width * 1.8
            path(width * 1.3)
            context.stroke()
            context.strokeStyle = 'rgba(255,255,255,0.24)'
            context.lineWidth = width
            path(0)
            context.stroke()
        })
    }
    })
    const flecks = ['#cdd9e8', '#eaf1f9', '#c4d3e4', '#f6f9fd', '#dde8f5']
    for (let index = 0; index < grains; index += 1) {
        context.fillStyle = flecks[Math.floor(random() * flecks.length)]
        const s = 0.6 + random() * 1.6
        context.fillRect(random() * size, random() * size, s, s)
    }
}

// Kit surface detail sets: old leather (creases, pale scuffs) and conifer
// needles / shrub twigs (soft tufts, no shine).
const LEATHER = { scale: 18, mottle: 0.35, pits: 0.35, grime: 0.35, grimeColor: '#a08070', bump: 0.5, roughness: [0.85, 1.2] }
const NEEDLES = { scale: 6, mottle: 0.5, pits: 0.8, grain: 0.4, sparkle: 0.5, grime: 0, bump: 1.4 }

const snowTexture = () => paintedTexture('tundra-snow-sastrugi', 1024, (context, size, random) => drawSnow(context, size, random), { repeat: [42, 42] })
const snowPropTexture = () => paintedTexture('tundra-snow-prop', 512, (context, size, random) => drawSnow(context, size, random, { ripples: 0, grains: 9000, hollows: 0.05 }),
    { repeat: [1, 1], seed: 12 })

// Lake ice: deep blue-green with milky clouds, frozen bubbles and a web of
// white cracks.
function drawIce(context, size, random, { stops, crack = 0.75, cracks: crackCount = 30 }) {
    const gradient = context.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size * 0.72)
    gradient.addColorStop(0, stops[0])
    gradient.addColorStop(0.6, stops[1])
    gradient.addColorStop(1, stops[2])
    context.fillStyle = gradient
    context.fillRect(0, 0, size, size)
    speckle(context, size, random, { base: 'rgba(0,0,0,0)', flecks: ['rgba(200,230,255,0.25)'], count: 0,
        blotches: [['rgba(205,232,250,0.16)', 40, size * 0.08], ['rgba(4,20,36,0.4)', 24, size * 0.09], ['rgba(150,210,235,0.12)', 20, size * 0.16]] })
    // Cracks: wandering lines that branch.
    const cracks = []
    for (let index = 0; index < crackCount; index += 1) cracks.push([random() * size, random() * size, random() * Math.PI * 2, 30 + random() * 90, 1.2 + random() * 1.6])
    while (cracks.length) {
        const [sx, sy, angle0, steps, width] = cracks.pop()
        let [x, y, angle] = [sx, sy, angle0]
        const points = [[x, y]]
        for (let step = 0; step < steps; step += 1) {
            angle += (random() - 0.5) * 0.7
            x += Math.cos(angle) * 6
            y += Math.sin(angle) * 6
            points.push([x, y])
            if (width > 0.7 && random() < 0.05) cracks.push([x, y, angle + (random() < 0.5 ? 1 : -1) * (0.6 + random()), steps * 0.4, width * 0.6])
        }
        for (const [colour, lineWidth] of [['rgba(190,235,255,0.12)', width * 5], [`rgba(238,250,255,${crack})`, width]]) {
            context.strokeStyle = colour
            context.lineWidth = lineWidth
            context.beginPath()
            points.forEach(([px, py], index) => (index ? context.lineTo(px, py) : context.moveTo(px, py)))
            context.stroke()
        }
    }
    // Frozen bubbles in strings.
    for (let index = 0; index < 60; index += 1) {
        let x = random() * size
        let y = random() * size
        for (let step = 0; step < 8; step += 1) {
            x += (random() - 0.5) * 18
            y += (random() - 0.5) * 18
            context.fillStyle = `rgba(235,248,255,${0.25 + random() * 0.4})`
            context.beginPath()
            context.arc(x, y, 1 + random() * 3.5, 0, Math.PI * 2)
            context.fill()
        }
    }
}

const iceTexture = () => paintedTexture('tundra-lake-ice', 1024, (context, size, random) => drawIce(context, size, random,
    { stops: ['#173f58', '#24597a', '#6d9cbc'] }), { repeat: [1, 1] })
// Glacier ice for the photo's slab: pale and milky, finely crazed.
const glacierTexture = () => paintedTexture('tundra-glacier', 512, (context, size, random) => drawIce(context, size, random,
    { stops: ['#d5eefa', '#a9d5ee', '#c8e6f6'], crack: 0.5, cracks: 16 }), { repeat: [1, 1], seed: 5 })

const rockTexture = () => paintedTexture('tundra-rock2', 512, (context, size, random) => {
    speckle(context, size, random, {
        base: '#686b70', flecks: ['#4f5358', '#7a7670', '#3d4045', '#8c8a84', '#a5a39c', '#6e655a'],
        blotches: [['rgba(15,20,28,0.45)', 26, 60], ['rgba(170,195,220,0.35)', 22, 55]], count: 16000, flecksSize: [0.8, 3],
    })
    // Frost in the cracks.
    context.strokeStyle = 'rgba(20,26,34,0.7)'
    for (let index = 0; index < 26; index += 1) {
        context.lineWidth = 1 + random() * 2
        context.beginPath()
        let x = random() * size
        let y = random() * size
        context.moveTo(x, y)
        for (let step = 0; step < 8; step += 1) { x += (random() - 0.5) * 60; y += random() * 40; context.lineTo(x, y) }
        context.stroke()
    }
}, { repeat: [2, 2] })

const barkTexture = () => paintedTexture('tundra-bark', 512, (context, size, random) => {
    context.fillStyle = '#3a291c'
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 340; index += 1) {
        const x = random() * size
        context.strokeStyle = ['#2a1d13', '#4b3524', '#1d140d', '#5a4130'][Math.floor(random() * 4)]
        context.lineWidth = 1 + random() * 4
        context.beginPath()
        context.moveTo(x, 0)
        let px = x
        for (let y = 0; y <= size; y += 32) { px += (random() - 0.5) * 6; context.lineTo(px, y) }
        context.stroke()
    }
}, { repeat: [1, 2] })

const footprintTexture = () => paintedTexture('tundra-footprint', 128, context => {
    context.clearRect(0, 0, 128, 128)
    const print = (cx, cy, rx, ry) => {
        const gradient = context.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry))
        gradient.addColorStop(0, 'rgba(255,255,255,0.95)')
        gradient.addColorStop(0.75, 'rgba(255,255,255,0.7)')
        gradient.addColorStop(1, 'rgba(255,255,255,0)')
        context.fillStyle = gradient
        context.save()
        context.translate(cx, cy)
        context.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry))
        context.translate(-cx, -cy)
        context.beginPath()
        context.arc(cx, cy, Math.max(rx, ry), 0, Math.PI * 2)
        context.fill()
        context.restore()
    }
    print(64, 40, 26, 34)
    print(64, 98, 20, 22)
}, { color: true })

// --------------------------------------------------------------- geometries

// Merge parts into one geometry with vertex colours. A part is
// [geometry, colour] where colour is a THREE.Color or (point, normal) => THREE.Color,
// or null for a geometry that carries its own colours.
function bake(parts) {
    const point = new THREE.Vector3()
    const normal = new THREE.Vector3()
    return mergeGeometries(parts.map(([source, colour]) => {
        const geometry = source.index ? source.toNonIndexed() : source
        if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
        if (!colour) return geometry
        const position = geometry.getAttribute('position')
        const normals = geometry.getAttribute('normal')
        const colours = new Float32Array(position.count * 3)
        for (let index = 0; index < position.count; index += 1) {
            point.fromBufferAttribute(position, index)
            normal.fromBufferAttribute(normals, index)
            const value = typeof colour === 'function' ? colour(point, normal) : colour
            colours.set([value.r, value.g, value.b], index * 3)
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) geometry.deleteAttribute(name)
        return geometry
    }), false)
}

const C = hex => new THREE.Color(hex)

// A spruce one unit tall: a short trunk under many overlapping whorls of
// drooping branches, narrowing to a spire. Each whorl's rim breaks into
// sagging branch tips with snow lying on them in clumps; needles darken
// toward the trunk. Normals lean outward from the trunk so the crown shades
// softly as one mass instead of in facets.
function spruceGeometry(seed, fine = false) {
    const random = seeded(seed)
    const needle = [C('#10261a'), C('#17301f'), C('#1d3a26')]
    const tipGreen = C('#2c5236')
    const snow = C('#e8eff8')
    const snowShade = C('#a9bdd6')
    const parts = [[new THREE.CylinderGeometry(0.018, 0.04, 0.26, 7).translate(0, 0.13, 0), C('#2d2018')]]
    const tiers = fine ? 12 : 8
    const colour = new THREE.Color()
    const n = new THREE.Vector3()
    const out = new THREE.Vector3()
    for (let tier = 0; tier < tiers; tier += 1) {
        const f = tier / (tiers - 1)
        const bottom = 0.07 + f * 0.74
        const height = (0.3 - f * 0.13) * (fine ? 0.92 : 1.05)
        // A slightly convex taper, every whorl a little different.
        const radius = (0.34 * (1 - f) ** 0.85 + 0.035) * (0.88 + random() * 0.24)
        const spin = random() * 10
        const lobes = Math.max(4, Math.round((fine ? 9 : 6) * (1 - f * 0.35) + random() * 2))
        const lobeSize = Array.from({ length: lobes }, () => 0.75 + random() * 0.5)
        // Whole lobes round the rim (four or three edges each, a notch on the
        // first), so every branch tip is drawn alike: scalloped, not jagged.
        const cone = new THREE.ConeGeometry(radius, height, lobes * (fine ? 4 : 3), 2, true)
        cone.translate(0, bottom + height / 2, 0)
        const phase = -Math.PI / 2 + Math.floor(spin) * Math.PI * 2 / lobes
        const position = cone.getAttribute('position')
        const lobeAt = angle => {
            const k = ((angle + phase) / (Math.PI * 2) * lobes % lobes + lobes) % lobes
            const index = Math.min(lobes - 1, Math.floor(k))
            const crest = Math.sin(Math.PI * (k - index)) ** (fine ? 1.6 : 1.1)
            return [crest, lobeSize[index]]
        }
        for (let index = 0; index < position.count; index += 1) {
            const x = position.getX(index)
            const y = position.getY(index)
            const z = position.getZ(index)
            const angle = Math.atan2(z, x)
            const t = THREE.MathUtils.clamp((y - bottom) / height, 0, 1)
            const [crest, size] = lobeAt(angle)
            // Branch tips push out and sag; the gaps between them pull in.
            const reach = 1 + (0.32 * crest * size - 0.14) * (1 - t) ** 1.4
            const sag = (1 - t) ** 2 * (0.045 + 0.05 * crest * size) * (fine ? 1 : 0.8)
            position.setXYZ(index, x * reach, y - sag, z * reach)
        }
        cone.computeVertexNormals()
        const normals = cone.getAttribute('normal')
        const colours = new Float32Array(position.count * 3)
        const tone = needle[tier % needle.length]
        for (let index = 0; index < position.count; index += 1) {
            const x = position.getX(index)
            const y = position.getY(index)
            const z = position.getZ(index)
            const angle = Math.atan2(z, x)
            const t = THREE.MathUtils.clamp((y - bottom + 0.06) / height, 0, 1)
            const [crest] = lobeAt(angle)
            // Foliage normal: mostly outward and up from the trunk.
            out.set(x, Math.max(0.15, radius * 0.8), z).normalize()
            n.fromBufferAttribute(normals, index).lerp(out, 0.65).normalize()
            normals.setXYZ(index, n.x, n.y, n.z)
            // Snow rides the upper faces of the branch tips, in clumps.
            const clump = Math.sin(angle * 7 + spin * 3) * 0.12 + Math.sin(angle * 17 - spin) * 0.06
            const line = 0.26 + 0.3 * (1 - crest) + clump
            colour.copy(tone).lerp(tipGreen, crest * (1 - t) * 0.5).multiplyScalar(0.6 + 0.4 * Math.min(1, (1 - t) * 1.4))
            // Snow a little brighter than white: it sits in the branches' shade.
            if (t > line + 0.07) colour.copy(snow).multiplyScalar(1.12 + 0.2 * crest)
            else if (t > line) colour.copy(snowShade).lerp(tone, 0.2)
            colours.set([colour.r, colour.g, colour.b], index * 3)
        }
        cone.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        parts.push([cone, null])
    }
    parts.push([new THREE.ConeGeometry(0.018, 0.09, 6).translate(0, 0.95, 0), needle[2]])
    return bake(parts)
}

// Snow-capped mountains on a ring around the camp: a craggy skyline over
// slopes carved by couloirs and sharp aretes. Unlit, with moonlight baked into
// the vertex colours: snow on the gentler faces, dark rock on the steep ones
// and down the gullies, forest along the foot, hazier further down.
const MOUNTAINS = {
    near: { radius: 118, base: 10, height: 24, seed: 3, rock: '#0d1622', snow: '#7590ad', haze: '#163248', hazeAmount: 0.42, forest: '#08130f', segments: 420, rows: 22 },
    far: { radius: 152, base: 18, height: 34, seed: 8, rock: '#13213a', snow: '#6a86a6', haze: '#1b3d54', hazeAmount: 0.62, segments: 300, rows: 16 },
}
function mountainGeometry({ radius, base, height, seed, rock, snow, haze, hazeAmount, forest, segments, rows }) {
    const random = seeded(seed)
    const o = Array.from({ length: 12 }, () => random() * 100)
    const [rockColour, snowColour, hazeColour, forestColour] = [rock, snow, haze, forest ?? rock].map(C)
    const peak = x => (1 - Math.abs(Math.sin(x))) ** 1.6
    // Integer frequencies, so the ring closes without a seam.
    const ridge = a => 0.16 + 0.48 * peak(a * 3 + o[0]) + 0.27 * peak(a * 7 + o[1]) + 0.14 * peak(a * 13 + o[2]) + 0.05 * peak(a * 31 + o[3]) + 0.025 * peak(a * 71 + o[4])
    // Aretes and couloirs running down the slopes, wandering a little.
    const carve = (a, t) => {
        const w = 0.35 * Math.sin(t * 4 + a * 5 + o[5])
        return 0.6 * (1 - Math.abs(Math.sin(a * 44 + w + o[6]))) ** 2 + 0.3 * (1 - Math.abs(Math.sin(a * 101 + w * 2 + o[7]))) ** 2
            + 0.1 * Math.sin(a * 233 + t * 9 + o[8])
    }
    const columns = segments + 1
    const positions = new Float32Array((rows + 1) * columns * 3)
    const shape = new Float32Array((rows + 1) * columns * 2)
    for (let row = 0; row <= rows; row += 1) {
        const t = row / rows
        for (let column = 0; column <= segments; column += 1) {
            const a = column / segments * Math.PI * 2
            const top = base + ridge(a) * height
            const c = carve(a, t)
            const relief = top * 0.07 * c * Math.sin(Math.PI * Math.min(1, t * 1.15))
            const r = radius - (1 - t) * top * 0.7 - relief
            const index = row * columns + column
            positions.set([Math.cos(a) * r, t * top - relief * 0.25, -20 + Math.sin(a) * r], index * 3)
            shape.set([t, c], index * 2)
        }
    }
    const indices = []
    for (let row = 0; row < rows; row += 1) for (let column = 0; column < segments; column += 1) {
        const a = row * columns + column
        const b = a + columns
        indices.push(a, b, a + 1, a + 1, b, b + 1)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const normals = geometry.getAttribute('normal')
    const light = new THREE.Vector3(0.35, 0.75, 0.55).normalize()
    const n = new THREE.Vector3()
    const colour = new THREE.Color()
    const colours = new Float32Array(positions.length)
    for (let index = 0; index < positions.length / 3; index += 1) {
        n.fromBufferAttribute(normals, index)
        const [x, , z] = [positions[index * 3], 0, positions[index * 3 + 2] + 20]
        // Face the camp, whichever way the triangles wind.
        if (n.x * x + n.z * z > 0) n.negate()
        const [t, c] = [shape[index * 2], shape[index * 2 + 1]]
        const a = Math.atan2(z, x)
        const snowline = 0.42 + 0.12 * Math.sin(a * 9 + o[9]) + 0.06 * Math.sin(a * 23 + o[10])
        const lie = t - snowline + 0.5 * (n.y - 0.45) - 0.22 * c + 0.05 * Math.sin(a * 157 + t * 13)
        const s = THREE.MathUtils.smoothstep(lie, -0.04, 0.05)
        const shade = 0.4 + 0.6 * Math.max(0, n.dot(light))
        colour.copy(rockColour).multiplyScalar(0.55 + 0.45 * shade).lerp(snowColour.clone().multiplyScalar(shade * (0.92 + 0.16 * c)), s)
        if (forest) colour.lerp(forestColour, 1 - THREE.MathUtils.smoothstep(t, 0.08 + 0.05 * Math.sin(a * 61 + o[11]) + 0.03 * Math.sin(a * 190), 0.2))
        colour.lerp(hazeColour, hazeAmount * (1 - t * 0.4))
        colours.set([colour.r, colour.g, colour.b], index * 3)
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    geometry.deleteAttribute('normal')
    // The snowfield rises over most of the mountains' feet: triangles wholly under it are left out.
    const buried = index => positions[index * 3 + 1] < groundHeight(positions[index * 3], positions[index * 3 + 2]) - 0.5
    geometry.setIndex(indices.filter((_, k) => k % 3 === 0).flatMap((a, k) => {
        const [b, c] = [indices[k * 3 + 1], indices[k * 3 + 2]]
        return buried(a) && buried(b) && buried(c) ? [] : [a, b, c]
    }))
    return geometry
}

// A pointed hexagonal ice crystal one unit tall, standing on its base.
function crystalGeometry() {
    const prism = new THREE.CylinderGeometry(0.18, 0.22, 0.75, 6, 1).translate(0, 0.375, 0)
    const tip = new THREE.ConeGeometry(0.18, 0.25, 6).translate(0, 0.875, 0)
    return bake([[prism, p => C('#3f8fc4').lerp(C('#bfeaff'), Math.min(1, p.y / 0.75))], [tip, C('#e8fbff')]])
}

// Snowfield: flat where visitors walk, rising into drifts and ridges beyond
// (a 260 m square about z = -20; its height at a world x, z).
function groundHeight(x, z) {
    if (Math.abs(x) > 130 || Math.abs(z + 20) > 130) return -Infinity
    const outside = Math.max(0, Math.max(Math.abs(x) - 19, Math.abs(z + 20) - 21))
    const drift = Math.sin(x * 0.11) * Math.cos(z * 0.09) * 1.2 + Math.sin(x * 0.031 + z * 0.027) * 3.5 + Math.sin(x * 0.37 + z * 0.21) * 0.35
    return Math.min(outside * 0.18, 1) * drift + outside * outside * 0.0026
}
function snowfield() {
    const geometry = new THREE.PlaneGeometry(260, 260, 160, 160)
    geometry.rotateX(-Math.PI / 2)
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) position.setY(index, groundHeight(position.getX(index), position.getZ(index) - 20))
    geometry.computeVertexNormals()
    return geometry
}

// The rocks (obstacles 2-5) and the boulders (23-25), each scaled to its obstacle.
function rockFieldGeometry(obstacles) {
    const matrix = new THREE.Matrix4()
    const place = ({ position: [x, , z], size: [w, h, d], rotationY }, seed, options, height) => rockShape(seed, options).clone()
        .applyMatrix4(matrix.makeRotationY(rotationY ?? 0).multiply(new THREE.Matrix4().makeScale(w * 0.5, height ?? h * 0.85, d * 0.5)).setPosition(x, 0, z))
    return mergeGeometries([...obstacles.slice(2, 6).map((rock, index) => place(rock, 60 + index, { squash: 0.75 }, 1.45)),
        ...obstacles.slice(23, 26).map((boulder, index) => place(boulder, 160 + index, { squash: 0.7 }))])
}

// Boulders are heavy to shape: built once, in idle time ahead of a visit.
const ROCKS = [[4, { detail: 3, snow: 0, cuts: 6 }], ...[60, 61, 62, 63].map(seed => [seed, { squash: 0.75 }]), ...[160, 161, 162].map(seed => [seed, { squash: 0.7 }])]
const rockShape = (seed, options) => prebuilt(`tundra-rock:${seed}`, () => boulderGeometry(seed, options))
const SPRUCES = [[5, false], [9, false], [13, true], [17, true]]
const spruceShape = (seed, fine) => prebuilt(`tundra-spruce:${seed}`, () => spruceGeometry(seed, fine))
const mountainShape = key => prebuilt(`tundra-mountains:${key}`, () => mountainGeometry(MOUNTAINS[key]))
prebuildWhenIdle([...ROCKS.map(([seed, options]) => () => rockShape(seed, options)), ...SPRUCES.map(([seed, fine]) => () => spruceShape(seed, fine)),
    () => mountainShape('far'), () => mountainShape('near'), () => prebuilt('tundra-snowfield', snowfield), snowTexture, snowPropTexture, rockTexture, barkTexture,
    iceTexture, glacierTexture])

// ---------------------------------------------------------------- materials

// The snow: glinting grains that twinkle as you move, and the aurora's light
// drifting across it in slow green and violet washes.
function snowMaterial() {
    const map = snowTexture()
    const material = new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.8, roughness: [0.86, 0.74] }), emissive: '#16304a', emissiveIntensity: 0.22 })
    material.onBeforeCompile = shader => {
        shader.uniforms.time = { value: 0 }
        material.userData.shader = shader
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vSnowWorld;')
            .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSnowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nuniform float time;\nvarying vec3 vSnowWorld;\n${GLSL_NOISE}`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                vec3 toEye = cameraPosition - vSnowWorld;
                float eyeDistance = length(toEye);
                vec2 grain = vSnowWorld.xz * 34.0;
                vec2 cell = floor(grain);
                float h = kitHash(vec3(cell, 1.7));
                float facing = kitHash(vec3(cell + floor(toEye.xz / eyeDistance * 9.0 + toEye.y * 0.6), 4.1));
                float glint = step(0.93, h) * step(0.72, facing) * smoothstep(0.42, 0.05, length(fract(grain) - 0.5));
                totalEmissiveRadiance += vec3(0.85, 0.95, 1.0) * glint * 2.6 * (1.0 - smoothstep(3.0, 22.0, eyeDistance));
                float wash = kitNoise(vec3(vSnowWorld.x * 0.045 + time * 0.035, vSnowWorld.z * 0.07, time * 0.05));
                float hue = kitNoise(vec3(vSnowWorld.xz * 0.02 + 7.0, time * 0.02));
                totalEmissiveRadiance += mix(vec3(0.08, 0.75, 0.42), vec3(0.42, 0.2, 0.85), smoothstep(0.35, 0.7, hue)) * smoothstep(0.4, 0.8, wash) * 0.07;`)
    }
    material.customProgramCacheKey = () => 'tundra-snow-glint'
    return material
}

// Black ice that mirrors the aurora (a reflected copy of the sky's curtains,
// strongest at grazing angles) except where it is cracked and milky.
function lakeMaterial() {
    const map = iceTexture()
    const material = new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.6, roughness: [0.5, 0.05], invert: true }),
        color: '#3c566c', metalness: 0.25, emissive: '#000000', envMapIntensity: 0.25 })
    material.onBeforeCompile = shader => {
        shader.uniforms.time = { value: 0 }
        material.userData.shader = shader
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vLakeWorld;')
            .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvLakeWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nuniform float time;\nvarying vec3 vLakeWorld;\n${GLSL_NOISE}`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
                vec3 V = normalize(cameraPosition - vLakeWorld);
                vec3 R = reflect(-V, vec3(0.0, 1.0, 0.0));
                float up = max(R.y, 0.0);
                float a = 0.0;
                for (int i = 0; i < 2; i++) {
                    float fi = float(i);
                    vec2 q = R.xz / (up + 0.25) * (1.2 + 0.35 * fi);
                    float curtain = kitNoise(vec3(q.x * 1.4 + time * 0.05 + fi * 3.0, q.y * 0.4, time * 0.08 + fi));
                    a += exp(-pow((q.y + 1.5 - 0.6 * fi + 0.8 * (curtain - 0.5)) * 1.6, 2.0)) * (0.5 + 0.5 * kitNoise(vec3(q.x * 9.0, time * 0.6, fi)));
                }
                vec3 sky = mix(vec3(0.07, 0.17, 0.26), vec3(0.01, 0.03, 0.08), smoothstep(0.0, 0.6, up));
                sky += mix(vec3(0.15, 1.0, 0.55), vec3(0.55, 0.25, 0.95), smoothstep(0.25, 0.8, up)) * a * smoothstep(0.02, 0.35, up) * 0.9;
                float fresnel = 0.25 + 0.75 * pow(1.0 - max(V.y, 0.0), 3.0);
                float clear = 1.0 - smoothstep(0.3, 0.6, dot(diffuseColor.rgb, vec3(0.333)));
                totalEmissiveRadiance += sky * fresnel * (0.1 + 0.3 * clear);`)
    }
    material.customProgramCacheKey = () => 'tundra-lake-mirror'
    return material
}

function useShaderTime(materials) {
    useFrame(({ clock }) => {
        for (const material of materials) if (material.userData.shader) material.userData.shader.uniforms.time.value = clock.elapsedTime
    })
}

// ------------------------------------------------------------------ campfire

// Tongues of flame licking upward: a body that narrows as it rises, broken
// into flickering tongues by noise scrolling up through it, white-hot at the core.
const FLAME = /* glsl */`
uniform float time; uniform float seed; varying vec2 vUv;
${GLSL_NOISE}
void main() {
    vec2 uv = vUv;
    float n = kitFbm(vec3(uv.x * 4.0 + seed, uv.y * 3.0 - time * 3.2, time * 0.6 + seed));
    float n2 = kitNoise(vec3(uv.x * 9.0 - seed, uv.y * 6.0 - time * 5.0, seed));
    float x = (uv.x - 0.5) + (n - 0.5) * 0.4 * uv.y;
    float width = 0.44 * (1.0 - uv.y * 0.8) * (0.8 + 0.2 * sin(time * 9.0 + seed * 4.0));
    float body = smoothstep(width, width * 0.15, abs(x));
    float tongues = smoothstep(0.25, 0.65, n + n2 * 0.45 - uv.y * 0.75 + 0.38);
    float flame = body * tongues * smoothstep(0.0, 0.1, uv.y);
    float core = smoothstep(0.55, 0.95, flame) * (1.0 - uv.y);
    vec3 colour = mix(vec3(1.1, 0.16, 0.02), vec3(2.4, 1.05, 0.22), smoothstep(0.15, 0.7, flame));
    colour = mix(colour, vec3(3.0, 2.5, 1.5), core);
    gl_FragColor = vec4(colour, flame);
}`

// A firewood round leaning into the fire, a unit long: ridged bark, burnt
// thinner toward each end, black char and grey ash at the tips.
function firewoodGeometry() {
    const geometry = new THREE.CylinderGeometry(0.06, 0.07, 1, 14, 12)
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
        const a = Math.atan2(z, x)
        const k = (1 + 0.07 * Math.sin(a * 9 + y * 4) + 0.035 * Math.sin(a * 17 - y * 9)) * (1 - 0.28 * THREE.MathUtils.smoothstep(Math.abs(y), 0.36, 0.5))
        position.setXYZ(index, x * k, y, z * k)
    }
    geometry.computeVertexNormals()
    return bake([[geometry, p => {
        const burnt = THREE.MathUtils.smoothstep(Math.abs(p.y), 0.16, 0.42)
        return C('#4a3522').lerp(C('#0a0706'), burnt).lerp(C('#6a6560'), THREE.MathUtils.smoothstep(Math.abs(p.y), 0.45, 0.5) * 0.7)
    }]])
}

// Embers in the char: a web of hot cracks, dense at the foot of a log (in the
// coals, the bottom of the texture) and thinning out up its length.
const emberTexture = () => paintedTexture('tundra-ember-log', 256, (context, size, random) => {
    context.fillStyle = '#000000'
    context.fillRect(0, 0, size, size)
    context.lineCap = 'round'
    for (let index = 0; index < 160; index += 1) {
        const y0 = size * (1 - random() ** 2.2)
        const heat = y0 / size
        if (heat < 0.6 && random() < 0.8) continue
        let [x, y] = [random() * size, y0]
        context.strokeStyle = `rgba(255,${120 + Math.floor(random() * 110)},${30 + Math.floor(random() * 50)},${0.35 + heat * 0.6})`
        context.lineWidth = 0.8 + random() * 2.2 * heat
        context.beginPath()
        context.moveTo(x, y)
        for (let step = 0; step < 6; step += 1) {
            x += (random() - 0.5) * 22
            y += (random() - 0.5) * 9
            context.lineTo(x, y)
        }
        context.stroke()
    }
}, { repeat: [1, 1] })

// Glowing coals: dark char split by pulsing orange cracks.
const COALS = /* glsl */`
uniform float time; varying vec2 vUv;
${GLSL_NOISE}
void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float n = kitFbm(vec3(p * 5.0, time * 0.25));
    float cracks = smoothstep(0.08, 0.0, abs(n - 0.5)) + smoothstep(0.55, 0.75, kitNoise(vec3(p * 9.0, time * 0.6)));
    float heat = (1.0 - smoothstep(0.2, 1.0, r)) * (0.7 + 0.3 * sin(time * 3.0 + n * 9.0));
    vec3 colour = mix(vec3(0.05, 0.03, 0.02), vec3(2.2, 0.55, 0.08), clamp(cracks * heat, 0.0, 1.0));
    gl_FragColor = vec4(colour, smoothstep(1.0, 0.8, r));
}`

// A burst of sparks thrown up when the fire is stoked: each one leaves the
// coals fast, slows in the air, keeps rising on the heat and cools from
// yellow-white to red as it dies. Driven by one uniform, `age`.
const SPARK_VERTEX = /* glsl */`
attribute vec4 seed;
uniform float age; uniform float size; uniform float pixelRatio;
varying float vHeat; varying float vAlpha;
void main() {
    float t = max(age - seed.z * 0.3, 0.0);
    float life = 1.1 + 1.5 * seed.w;
    float k = t / life;
    float angle = seed.x * 6.2832;
    float spread = 0.5 + 1.3 * seed.y;
    vec3 velocity = vec3(cos(angle) * spread, 3.0 + 3.6 * seed.w, sin(angle) * spread);
    vec3 p = vec3(cos(angle) * 0.2, 0.3, sin(angle) * 0.2) + velocity * (1.0 - exp(-1.7 * t)) / 1.7;
    p.y += 0.5 * t;
    p.x += sin(t * 5.0 + seed.y * 30.0) * 0.15 * t;
    p.z += cos(t * 4.3 + seed.x * 30.0) * 0.15 * t;
    vHeat = 1.0 - k;
    vAlpha = step(seed.z * 0.3, age) * (1.0 - smoothstep(0.55, 1.0, k));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = size * pixelRatio * (0.6 + 0.8 * seed.y) * (0.45 + 0.55 * vHeat) * (240.0 / max(-mv.z, 0.5));
}`

const SPARK_FRAGMENT = /* glsl */`
varying float vHeat; varying float vAlpha;
void main() {
    float a = pow(max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), 1.6);
    vec3 colour = mix(vec3(1.4, 0.25, 0.04), vec3(2.6, 1.9, 0.9), smoothstep(0.3, 0.95, vHeat));
    gl_FragColor = vec4(colour, a * vAlpha);
}`

const SPARK_SECONDS = 3.1

// A fixed set of sparks; two take turns so a second poke doesn't cut the
// first burst short.
function SparkBurst({ stoke, index, count }) {
    const geometry = useMemo(() => {
        const random = seeded(90 + index)
        const seeds = new Float32Array(count * 4)
        for (let item = 0; item < seeds.length; item += 1) seeds[item] = random()
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        result.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
        return result
    }, [count, index])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { age: { value: -1 }, size: { value: 0.11 }, pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) } },
        vertexShader: SPARK_VERTEX, fragmentShader: SPARK_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }), [])
    useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const points = useRef(null)
    useFrame(() => {
        if (!points.current) return
        const age = stoke.current.bursts[index]
        points.current.visible = age >= 0 && age < SPARK_SECONDS
        material.uniforms.age.value = age
    })
    return <points ref={points} geometry={geometry} material={material} visible={false} frustumCulled={false} renderOrder={6} />
}

function FireGlow({ position, color, size, opacity, speed, seed, stoke, boost = 1 }) {
    const sprite = useRef(null)
    useFrame(({ clock }) => {
        if (!sprite.current) return
        const t = clock.elapsedTime * speed + seed
        const flicker = 0.82 + 0.1 * Math.sin(t * 7.3) + 0.08 * Math.sin(t * 13.1 + 1.3)
        const surge = stoke.current.surge
        sprite.current.material.opacity = opacity * flicker * (1 + boost * surge)
        sprite.current.scale.setScalar(size * (0.95 + 0.05 * flicker) * (1 + 0.3 * boost * surge))
    })
    return <sprite ref={sprite} position={position} scale={[size, size, 1]} renderOrder={4}>
        <spriteMaterial map={glowTexture(1.6)} color={color} transparent opacity={opacity} depthWrite={false} blending={THREE.AdditiveBlending}
            toneMapped={false} fog={false} />
    </sprite>
}

// Flicker a theme point light (ThemeLights renders them; found by position
// under this room's root once it exists).
function useFlickeringLight(anchor, at, base, stoke) {
    const light = useRef(null)
    const tries = useRef(0)
    useFrame(({ clock }) => {
        if (!light.current && anchor.current && tries.current < 120) {
            tries.current += 1
            let root = anchor.current
            while (root.parent) root = root.parent
            root.traverse(object => {
                if (object.isPointLight && Math.abs(object.position.x - at[0]) < 0.01 && Math.abs(object.position.z - at[2]) < 0.01) light.current = object
            })
        }
        if (!light.current) return
        const t = clock.elapsedTime
        light.current.intensity = base * (0.86 + 0.08 * Math.sin(t * 7.3) + 0.06 * Math.sin(t * 13.1 + 1.3) + 0.04 * Math.sin(t * 23.7))
            * (1 + 0.45 * stoke.current.surge)
    })
}

function Campfire({ position, quality, bark, rock, snowProp, light, scope, active }) {
    const anchor = useRef(null)
    // Stoking: `energy` jumps with each poke and burns down over a few
    // seconds; `surge` follows it, quickly up and slowly down, so the flames
    // swell and settle rather than pop. Spark bursts age here too.
    const stoke = useRef({ energy: 0, surge: 0, bursts: [-1, -1], next: 0 })
    useFlickeringLight(anchor, light?.position ?? [0, -99, 0], light?.intensity ?? 0, stoke)
    const flameGroup = useRef(null)
    const ready = useCooldown(1.4)
    const [fx, , fz] = position
    useMuseumProp({
        id: 'aurora-campfire', scope, active, radius: 0.75, position: [fx, 0.7, fz],
        label: 'Stoke the fire',
        onUse: () => {
            if (!ready()) return false
            const state = stoke.current
            state.energy = Math.min(1.6, state.energy + 1)
            state.bursts[state.next] = 0
            state.next = 1 - state.next
            playMuseumSound('crackle', { at: [fx, 0.5, fz] })
            playMuseumSound('whoosh', { at: [fx, 0.8, fz], volume: 0.45 })
        },
    })
    useMuseumSoundEmitter('fire', [fx, 0.5, fz], { reach: 12, active })
    useFrame((_, delta) => {
        const state = stoke.current
        const step = Math.min(delta, 0.05)
        state.energy = Math.max(0, state.energy - step * 0.32)
        const target = Math.min(state.energy, 1)
        state.surge = THREE.MathUtils.damp(state.surge, target, target > state.surge ? 7 : 1.6, step)
        for (let index = 0; index < 2; index += 1) if (state.bursts[index] >= 0 && state.bursts[index] < SPARK_SECONDS) state.bursts[index] += step
        // Taller from the coals up, a little wider.
        const surge = state.surge
        flameGroup.current?.scale.set(1 + 0.18 * surge, 1 + 0.3 * surge, 1 + 0.18 * surge)
    })
    const flames = useMemo(() => [0, 1, 2, 3, 4].map(seed => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, seed: { value: seed * 3.7 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: FLAME, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    })), [])
    const coals = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: COALS, transparent: true, depthWrite: false, fog: false, toneMapped: false,
    }), [])
    useTime([...flames, coals])
    // A ring of fieldstones, part sunk in the snow.
    const stones = useMemo(() => {
        const random = seeded(3)
        return Array.from({ length: 15 }, (_, index) => {
            const angle = (index / 15) * Math.PI * 2 + (random() - 0.5) * 0.15
            const r = 0.82 + (random() - 0.5) * 0.08
            const s = 0.17 + random() * 0.09
            return { position: [Math.cos(angle) * r, 0.03, Math.sin(angle) * r], rotation: [random() * 0.4, random() * 6, random() * 0.4], scale: [s * 1.25, s * 0.95, s] }
        })
    }, [])
    const stone = rockShape(4, { detail: 3, snow: 0, cuts: 6 })
    // An irregular teepee of seven logs over the coals, burnt black at both ends.
    const logs = useMemo(() => {
        const random = seeded(12)
        const up = new THREE.Vector3(0, 1, 0)
        return Array.from({ length: 7 }, (_, index) => {
            const angle = index / 7 * Math.PI * 2 + (random() - 0.5) * 0.5
            const lean = 0.5 + random() * 0.35
            const length = 0.75 + random() * 0.3
            const base = 0.36 + random() * 0.14
            const direction = new THREE.Vector3(-Math.cos(angle) * Math.sin(lean), Math.cos(lean), -Math.sin(angle) * Math.sin(lean))
            const middle = new THREE.Vector3(Math.cos(angle) * base, 0.04, Math.sin(angle) * base).addScaledVector(direction, length / 2)
            const radius = 0.8 + random() * 0.45
            const twist = new THREE.Quaternion().setFromAxisAngle(up, random() * 6)
            const quaternion = new THREE.Quaternion().setFromUnitVectors(up, direction).multiply(twist)
            return { position: middle.toArray(), rotation: new THREE.Euler().setFromQuaternion(quaternion).toArray().slice(0, 3), scale: [radius, length, radius] }
        })
    }, [])
    const logGeometry = useMemo(() => firewoodGeometry(), [])
    // Bark charred black toward both ends, with embers glowing in the cracks
    // of the ends in the coals; they brighten when the fire is stoked.
    const charred = useMemo(() => new THREE.MeshStandardMaterial({ map: bark, vertexColors: true, roughness: 0.95, emissive: '#ff5a14', emissiveMap: emberTexture(),
        emissiveIntensity: 0.7 }), [bark])
    useFrame(({ clock }) => {
        const t = clock.elapsedTime
        charred.emissiveIntensity = (0.6 + 0.15 * Math.sin(t * 2.3) + 0.1 * Math.sin(t * 5.1 + 1)) * (1 + 0.9 * stoke.current.surge)
    })
    const flameShapes = useMemo(() => {
        const random = seeded(21)
        return flames.map((material, index) => {
            const height = index === 4 ? 0.9 : 1.2 + random() * 0.45
            return { material, position: [(random() - 0.5) * 0.18, 0.08 + height / 2, (random() - 0.5) * 0.18], rotation: [0, index * 0.72 + random() * 0.3, 0],
                size: [index === 4 ? 0.9 : 1.05 + random() * 0.3, height] }
        })
    }, [flames])
    const stoneMaterial = useMemo(() => new THREE.MeshStandardMaterial({ map: rock, ...reliefMaps(rock, { strength: 2.4 }), color: '#c4beb6', vertexColors: true }), [rock])
    const high = quality === 'high'
    return <group ref={anchor} name="asset:campfire" position={position}>
        <Instances geometry={stone} material={stoneMaterial} items={stones} />
        <Instances geometry={logGeometry} material={charred} items={logs} />
        <mesh material={coals} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.65, 24]} /></mesh>
        <group ref={flameGroup}>
            {flameShapes.map(({ material, position: p, rotation, size }, index) => <mesh key={index} material={material} position={p} rotation={rotation}>
                <planeGeometry args={size} />
            </mesh>)}
        </group>
        <FireGlow position={[0, 0.35, 0]} color="#fff0c0" size={1.5} opacity={0.85} speed={1.4} seed={5} stoke={stoke} boost={0.3} />
        <FireGlow position={[0, 0.9, 0]} color="#ff8a2a" size={5} opacity={0.6} speed={1} seed={0} stoke={stoke} boost={0.45} />
        <FireGlow position={[0, 0.15, 0]} color="#ff5a14" size={9} opacity={0.26} speed={0.7} seed={2} stoke={stoke} boost={0.5} />
        <SparkBurst stoke={stoke} index={0} count={high ? 90 : 50} />
        <SparkBurst stoke={stoke} index={1} count={high ? 90 : 50} />
        <Particles kind="ember" count={high ? 90 : 40} low={[-0.4, 0.3, -0.4]} high={[0.5, 3.8, 0.5]} size={0.05} speed={1.3} color="#ffc060" colorB="#ff4a10" seed={6} />
        <Particles kind="ember" count={high ? 40 : 16} low={[-0.25, 0.5, -0.25]} high={[0.9, 6.5, 0.7]} size={0.028} speed={2.6} color="#fff0b0" colorB="#ff7a20" seed={7} />
        <Particles kind="ember" count={high ? 60 : 24} low={[-0.3, 1.3, -0.3]} high={[1.6, 8, 1.0]} size={0.6} speed={0.3} color="#4c5563" colorB="#2a313b"
            opacity={0.16} additive={false} seed={8} />
        <FireSide bark={bark} snowProp={snowProp} />
    </group>
}

// Sleigh bells on a leather strap across the sled's handlebar: they stir in
// the wind, and shake and glint when rung.
const BELLS = [-0.25, -0.125, 0, 0.125, 0.25]

function SledBells({ obstacle, scope, active }) {
    const [x, , z] = obstacle.position
    const yaw = obstacle.rotationY
    // The handlebar's middle (sled space [0, 1.0, -1.25]) in the room.
    const at = [x - 1.25 * Math.sin(yaw), 1.0, z - 1.25 * Math.cos(yaw)]
    const ring = useRef(0)
    const bells = useRef([])
    const glint = useRef(null)
    const ready = useCooldown(0.5)
    useMuseumProp({
        id: 'aurora-sled-bells', scope, active, radius: 0.45, position: at,
        label: 'Ring the sled bells',
        onUse: () => {
            if (!ready()) return false
            ring.current = 1
            playMuseumSound('jingle', { at })
        },
    })
    // Brass bells, tarnished in the creases; an old leather strap, creased and scuffed pale.
    const brass = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#d2a443', metalness: 0.85, roughness: 0.28, emissive: '#5a3a08', emissiveIntensity: 0.55 }),
        'anodised', { scale: 30, mottle: 0.25, grime: 0.4, grimeColor: '#3a2a10', chips: 0 }), [])
    const leather = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#4a2416', roughness: 0.75 }), 'stone', LEATHER), [])
    const bell = useMemo(() => new THREE.SphereGeometry(0.036, 14, 10), [])
    const slot = useMemo(() => new THREE.TorusGeometry(0.036, 0.006, 4, 16), [])
    const cord = useMemo(() => new THREE.CylinderGeometry(0.004, 0.004, 0.06, 4).translate(0, -0.03, 0), [])
    const glintMaterial = useGlowSprite('#ffd890')
    useEffect(() => () => {
        for (const item of [brass, leather, bell, slot, cord]) item.dispose()
    }, [brass, leather, bell, slot, cord])
    useFrame(({ clock }, delta) => {
        ring.current = Math.max(0, ring.current - Math.min(delta, 0.05) / 1.5)
        const shake = ring.current ** 1.3
        const t = clock.elapsedTime
        bells.current.forEach((pivot, index) => {
            if (!pivot) return
            // A slow stir from the wind, and a hard shake that dies away.
            pivot.rotation.x = 0.05 * Math.sin(t * 1.1 + index * 0.9) + 0.6 * shake * Math.sin(t * 31 + index * 1.9)
            pivot.rotation.z = 0.04 * Math.sin(t * 1.4 + index * 1.3) + 0.4 * shake * Math.sin(t * 24 + index * 2.7)
        })
        glintMaterial.opacity = 0.55 * shake * (0.75 + 0.25 * Math.sin(t * 40))
        if (glint.current) glint.current.visible = shake > 0.01
    })
    return <group position={[x, 0, z]} rotation={[0, yaw, 0]}>
        <group position={[0, 1.08, -1.25]}>
            <mesh material={leather} position={[0, -0.005, 0.03]}><boxGeometry args={[0.66, 0.035, 0.012]} /></mesh>
            {BELLS.map((bx, index) => <group key={bx} ref={pivot => { bells.current[index] = pivot }} position={[bx, -0.01, 0.03]}>
                <mesh geometry={cord} material={leather} />
                <mesh geometry={bell} material={brass} position={[0, -0.09, 0]} />
                <mesh geometry={slot} material={leather} position={[0, -0.09, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[1.02, 1.02, 0.6]} />
            </group>)}
            <sprite ref={glint} material={glintMaterial} position={[0, -0.09, 0.1]} scale={[0.7, 0.7, 1]} visible={false} renderOrder={6} />
        </group>
    </group>
}

// ----------------------------------------------------------------- the photo

// The photo set into a slab of cracked ice with a jagged rim, crystals
// crowding its shoulders, all lit from behind by a cold halo.
function IceMonolith({ screen, photo, portal, rimMaterial, crystals }) {
    const [x, y, z] = screen.position
    const { width, height } = screen
    const frame = useMemo(() => {
        const random = seeded(29)
        const w = width / 2 + 0.55
        const h = height / 2 + 0.55
        const shape = new THREE.Shape()
        const corners = [[-w, -h], [w, -h], [w, h], [-w, h]]
        corners.forEach(([cx, cy], index) => {
            const [nx, ny] = corners[(index + 1) % 4]
            const length = Math.hypot(nx - cx, ny - cy)
            // Outward normal of a counter-clockwise edge.
            const [ox, oy] = [(ny - cy) / length, -(nx - cx) / length]
            const steps = Math.max(5, Math.round(length / 0.7))
            for (let step = 0; step < steps; step += 1) {
                const t = step / steps
                // Push the rim outward for a jagged, chipped silhouette.
                const out = step ? 0.04 + random() * 0.3 : 0.22
                const px = cx + (nx - cx) * t + ox * out + (step ? 0 : -oy * 0.12)
                const py = cy + (ny - cy) * t + oy * out + (step ? 0 : ox * 0.12)
                if (index === 0 && step === 0) shape.moveTo(px, py)
                else shape.lineTo(px, py)
            }
        })
        shape.closePath()
        const hole = new THREE.Path()
        const iw = width / 2 + 0.04
        const ih = height / 2 + 0.04
        hole.moveTo(-iw, -ih); hole.lineTo(-iw, ih); hole.lineTo(iw, ih); hole.lineTo(iw, -ih); hole.closePath()
        shape.holes.push(hole)
        const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.45, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 2, curveSegments: 1 })
        geometry.translate(0, 0, -0.36)
        geometry.scale(1, 1, 1)
        // Map the cracked-ice texture across the frame (Extrude UVs are in metres).
        const uv = geometry.getAttribute('uv')
        for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getX(index) / 9, uv.getY(index) / 9)
        return geometry
    }, [width, height])
    const back = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#0d2233', roughness: 0.6, emissive: '#06121c' }), 'paintedMetal', { rust: 0.15, chips: 0.3 }), [])
    const pedestalHeight = y - height / 2 - 0.45
    return <group>
        <group position={[x, y, z]}>
            <mesh geometry={frame} material={rimMaterial} />
            <mesh material={back} position={[0, 0, -0.3]}><boxGeometry args={[width + 0.3, height + 0.3, 0.1]} /></mesh>
            <PhotoScreen photo={photo} width={width} height={height} portal={portal} effect={{ brightness: 1.05, tint: '#f2f9ff', vignette: 0.12 }} />
            <Glow position={[0, 0, -0.9]} color="#6fe0ff" size={Math.max(width, height) * 2.6} opacity={0.32} softness={2.2} />
        </group>
        <mesh material={rimMaterial} position={[x, Math.max(0.1, pedestalHeight) / 2, z - 0.3]}><boxGeometry args={[width + 1.2, Math.max(0.2, pedestalHeight), 1.0]} /></mesh>
        {crystals}
    </group>
}

// ------------------------------------------------------------------- scenery

function Spruces({ quality }) {
    const variants = SPRUCES.map(([seed, fine]) => spruceShape(seed, fine))
    // Needle clumps: soft, tufted, no shine.
    const material = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, emissive: '#0b1826', emissiveIntensity: 0.5 }), 'wool', NEEDLES), [])
    const groups = useMemo(() => {
        const random = seeded(55)
        const result = [[], [], [], []]
        const total = quality === 'high' ? 260 : 110
        let placed = 0
        while (placed < total) {
            const angle = random() * Math.PI * 2
            // A few near the camp's edge, most in a broad ring further out.
            const radius = placed < total * 0.25 ? 23 + random() * 9 : 30 + random() * 48
            const x = Math.cos(angle) * radius
            const z = -20 + Math.sin(angle) * radius
            if (Math.abs(x) < 20 && z > -42 && z < 2) continue
            const outside = Math.max(0, Math.max(Math.abs(x) - 19, Math.abs(z + 20) - 21))
            const ground = Math.min(outside * 0.18, 1) * (Math.sin(x * 0.11) * Math.cos(z * 0.09) * 1.2 + Math.sin(x * 0.031 + z * 0.027) * 3.5) + outside * outside * 0.0026
            const h = 5 + random() * 8
            const tone = 0.85 + random() * 0.3
            result[(placed % 2) + (placed < total * 0.25 ? 2 : 0)].push({ position: [x, ground - 0.2, z], rotation: [0, random() * 6, (random() - 0.5) * 0.06], scale: [h * 0.85, h, h * 0.85],
                color: new THREE.Color(tone, tone, tone * 1.04) })
            placed += 1
        }
        return result
    }, [quality])
    return <group name="asset:spruces" userData={{ soft: true }}>
        {groups.map((items, index) => <Instances key={index} geometry={variants[index]} material={material} items={items} />)}
    </group>
}

function Mountains() {
    const [near, far] = [mountainShape('near'), mountainShape('far')]
    const material = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }), [])
    return <group>
        <mesh geometry={far} material={material} renderOrder={-9} />
        <mesh geometry={near} material={material} renderOrder={-8} />
    </group>
}

// Wind-carved ridges and drifts across the plain, low enough to walk over.
function Drifts({ quality }) {
    // Wind-packed snow: soft tone drifts and glinting grains.
    const snowProp = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#dce6f1', roughness: 0.8, emissive: '#16304a', emissiveIntensity: 0.22 }), 'snow'), [])
    const { ridges, mounds } = useMemo(() => {
        const random = seeded(77)
        const ridges = []
        const mounds = []
        const props = [[5.5, -13, 4], [-9.5, -15, 4.5], [-14, -20.5, 4], [-5.4, -9.2, 2.5], [8.9, -11, 2.5], [0, -33, 7]]
        const clear = (x, z) => Math.abs(x) < 2.2 && z > -31 || Math.hypot(x - LAKE.x, (z - LAKE.z) * LAKE.rx / LAKE.rz) < LAKE.rx + 0.6
            || props.some(([px, pz, r]) => Math.hypot(x - px, z - pz) < r)
        for (let index = 0; index < (quality === 'high' ? 90 : 40); index += 1) {
            const x = (random() - 0.5) * 36
            const z = -2 - random() * 37
            if (clear(x, z) || (Math.abs(x) < 11 && z > -28)) continue
            ridges.push({ position: [x, 0, z], rotation: [0, 0.35 + (random() - 0.5) * 0.3, 0], scale: [0.9 + random() * 1.8, 0.035 + random() * 0.05, 0.2 + random() * 0.3] })
        }
        // Drifts banked against the edges of the camp.
        for (let index = 0; index < 34; index += 1) {
            const side = index % 2 ? 1 : -1
            mounds.push({ position: [side * (16.5 + random() * 3), 0, -2 - random() * 37], rotation: [0, random() * 6, 0],
                scale: [1.5 + random() * 2.5, 0.25 + random() * 0.45, 1.2 + random() * 2] })
        }
        return { ridges, mounds }
    }, [quality])
    const ridge = useMemo(() => {
        const geometry = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2)
        // Sastrugi: a sharp windward crest that tails off downwind.
        const position = geometry.getAttribute('position')
        for (let index = 0; index < position.count; index += 1) {
            const x = position.getX(index)
            position.setY(index, position.getY(index) * (1 + 0.6 * Math.max(0, -x)) * (x > 0 ? 1 - x * 0.4 : 1))
        }
        geometry.computeVertexNormals()
        return geometry
    }, [])
    const mound = useMemo(() => driftGeometry(5), [])
    return <group name="asset:drifts" userData={{ soft: true }}>
        <Instances geometry={ridge} material={snowProp} items={ridges} />
        <Instances geometry={mound} material={snowProp} items={mounds} />
    </group>
}

// Boot prints between the tent, the fire, the igloo and the photo, and a
// fox's line of prints across the plain.
function Footprints() {
    const items = useMemo(() => {
        const result = []
        const trail = (points, { stride = 0.72, spread = 0.14, scale = 1, seed = 1 }) => {
            const random = seeded(seed)
            const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)))
            const length = curve.getLength()
            const steps = Math.floor(length / stride)
            for (let step = 0; step < steps; step += 1) {
                const t = step / steps
                const p = curve.getPointAt(t)
                const tangent = curve.getTangentAt(t)
                const side = step % 2 ? 1 : -1
                const yaw = Math.atan2(tangent.x, tangent.z)
                result.push({ position: [p.x - tangent.z * spread * side, 0.012, p.z + tangent.x * spread * side],
                    rotation: [0, yaw + (random() - 0.5) * 0.25, 0], scale: [scale * (0.9 + random() * 0.2), 1, scale * (0.9 + random() * 0.2)] })
            }
        }
        trail([[0.6, -2.2], [2.4, -6], [4.4, -10.4], [4.6, -11.8]], { seed: 2 })
        trail([[6.4, -14.4], [3.5, -17], [-3, -18.5], [-10, -19.6], [-12.2, -19.8]], { seed: 3 })
        trail([[-7.2, -13.2], [-5.2, -11.6], [-3.6, -7.4], [-1.2, -3.2]], { seed: 4 })
        trail([[-1.8, -3.0], [-4.6, -6.6], [-6.0, -8.0]], { seed: 6, stride: 0.66 })
        trail([[6.3, -14.6], [5.4, -20], [3, -26], [2.7, -30.8]], { seed: 5 })
        trail([[-17, -6], [-9, -4.6], [-2, -26], [8, -36], [17, -34]], { seed: 9, stride: 0.42, spread: 0.02, scale: 0.42 })
        return result
    }, [])
    const geometry = useMemo(() => new THREE.PlaneGeometry(0.15, 0.3).rotateX(-Math.PI / 2), [])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ map: footprintTexture(), color: '#6f86a8', transparent: true, opacity: 0.55, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, roughness: 1 }), [])
    return <Instances geometry={geometry} material={material} items={items} />
}

function FrozenLake({ snowProp }) {
    const lake = useMemo(() => lakeMaterial(), [])
    useShaderTime([lake])
    // Pressure ridges: slabs of lake ice heaved up along the far shore.
    const slabs = useMemo(() => {
        const random = seeded(88)
        return Array.from({ length: 11 }, (_, index) => ({
            position: [16.2 + (random() - 0.5) * 1.2, 0.1, LAKE.z - 2.6 + index * 0.5 + (random() - 0.5) * 0.3],
            rotation: [(random() - 0.5) * 0.6, random() * 0.6 - 0.3, 0.5 + random() * 0.6], scale: [0.6 + random() * 0.8, 0.06 + random() * 0.05, 0.4 + random() * 0.4],
        }))
    }, [])
    // A slab of broken lake ice: an irregular plate with chipped, bevelled edges.
    const slab = useMemo(() => {
        const random = seeded(89)
        const shape = new THREE.Shape()
        for (let index = 0; index < 7; index += 1) {
            const a = index / 7 * Math.PI * 2
            const r = 0.4 + random() * 0.12
            if (index) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r)
            else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r)
        }
        shape.closePath()
        return new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.06, bevelSegments: 1 }).rotateX(-Math.PI / 2).translate(0, -0.3, 0)
    }, [])
    // A low bank of snow around the shore.
    const rim = useMemo(() => {
        const points = Array.from({ length: 64 }, (_, index) => {
            const angle = index / 64 * Math.PI * 2
            const wobble = 1 + 0.025 * Math.sin(angle * 5) + 0.015 * Math.sin(angle * 11)
            return new THREE.Vector3(LAKE.x + Math.cos(angle) * (LAKE.rx + 0.12) * wobble, 0, LAKE.z + Math.sin(angle) * (LAKE.rz + 0.12) * wobble)
        })
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 128, 0.32, 8, true)
    }, [])
    const ridgeDrift = useMemo(() => driftGeometry(9), [])
    // Pushed-up ice slabs: clear, with frosted patches and hairline cracks.
    const slabMaterial = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#9fd8f4', roughness: 0.1, metalness: 0.1, emissive: '#1d5a7a', emissiveIntensity: 0.45 }), 'ice'), [])
    return <group>
        <mesh material={lake} position={[LAKE.x, 0.008, LAKE.z]} rotation={[-Math.PI / 2, 0, 0]} scale={[LAKE.rx, LAKE.rz, 1]}>
            <circleGeometry args={[1, 64]} />
        </mesh>
        <group scale={[1, 0.3, 1]} userData={{ soft: true }}><mesh geometry={rim} material={snowProp} /></group>
        <group name="asset:pressure-ridge" userData={{ soft: true }}>
            <Instances geometry={slab} material={slabMaterial} items={slabs} />
            <mesh geometry={ridgeDrift} material={snowProp} position={[16.6, 0, LAKE.z]} scale={[1.5, 0.4, 3.6]} />
        </group>
    </group>
}

// Clusters of ice crystals: by the photo, on the rocks and out on the plain.
function useCrystals(screen, rocks, quality) {
    return useMemo(() => {
        const random = seeded(41)
        const items = []
        const glows = []
        const cluster = (cx, cz, count, size, spread = 0.8, base = 0) => {
            for (let index = 0; index < count; index += 1) {
                const angle = random() * Math.PI * 2
                const r = random() * spread
                const h = size * (0.45 + random() * 0.75) * (1 - r / (spread * 1.6))
                items.push({ position: [cx + Math.cos(angle) * r, base - 0.05, cz + Math.sin(angle) * r],
                    rotation: [Math.sin(angle) * r * 0.55 + (random() - 0.5) * 0.3, random() * 6, -Math.cos(angle) * r * 0.55 + (random() - 0.5) * 0.3],
                    scale: [h * (0.45 + random() * 0.3), h, h * (0.45 + random() * 0.3)] })
            }
            glows.push([[cx, base + size * 0.5, cz], size * 3])
        }
        // Beside and behind the photo, on obstacles 13-16 of the theme.
        const [sx, , sz] = screen.position
        cluster(sx - 5.9, sz - 0.15, 11, 3.4, 0.75)
        cluster(sx + 5.9, sz - 0.15, 11, 3.0, 0.75)
        cluster(sx - 2.5, sz - 3.2, 10, 5, 1.6)
        cluster(sx + 3.5, sz - 4.0, 9, 4, 1.4)
        rocks.forEach(({ position: [x, , z] }, index) => {
            const away = x < 0 ? -1 : 1
            cluster(x + away * 0.6, z - 0.3, 6, 1.6 + index * 0.2, 0.6, 0.6)
        })
        if (quality === 'high') {
            for (const [x, z] of [[-22, -12], [24, -18], [-26, -34], [21, -44], [-8, -46], [10, -50], [-19, 4], [20, 6]]) cluster(x, z, 7, 2.4, 1.2)
        }
        return { items, glows }
    }, [screen.position, rocks, quality])
}

// A low shrub: a few lumps of dark twigs with snow settled on top.
// A low shrub buried in snow: a soft drifted mound with bare twigs poking out.
function shrubGeometry(seed) {
    const random = seeded(seed)
    const parts = [[new THREE.SphereGeometry(0.32, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.2, 0.75, 1), C('#e2eaf4')]]
    const up = new THREE.Vector3(0, 1, 0)
    for (let twig = 0; twig < 14; twig += 1) {
        const angle = random() * Math.PI * 2
        const lean = 0.3 + random() * 0.7
        const length = 0.25 + random() * 0.3
        const direction = new THREE.Vector3(Math.cos(angle) * Math.sin(lean), Math.cos(lean), Math.sin(angle) * Math.sin(lean))
        const base = new THREE.Vector3(Math.cos(angle) * 0.12, 0.12, Math.sin(angle) * 0.12)
        const geometry = new THREE.CylinderGeometry(0.004, 0.012, length, 4).translate(0, length / 2, 0)
        geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, direction)).translate(base.x, base.y, base.z)
        parts.push([geometry, C('#3a2e22')])
        // A side shoot forking off two thirds of the way up, a shade greyer.
        const fork = direction.clone().applyAxisAngle(up, random() < 0.5 ? 1.2 : -1.2).lerp(up, 0.3).normalize()
        const at = base.clone().addScaledVector(direction, length * (0.5 + random() * 0.2))
        parts.push([new THREE.CylinderGeometry(0.002, 0.006, length * 0.4, 3).translate(0, length * 0.2, 0)
            .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, direction.clone().lerp(fork, 0.6).normalize())).translate(at.x, at.y, at.z), C('#4a3d30')])
    }
    return bake(parts)
}

// Set dressing across the open snow: snowy boulders and shrubs, and (in
// AuroraProps) a signpost and a lantern by the path, a camera on its tripod
// aimed at the sky, skis, and an ice-fishing hole out on the lake.
function CampDetails({ theme, quality, bark, snowProp }) {
    // Obstacles 18 sign, 19 lantern, 20 tripod, 21 skis, 22 fishing hole, 23-25 boulders.
    const [sign, lantern, tripod, skis, hole] = theme.obstacles.slice(18, 23)
    const shrubs = useMemo(() => {
        const random = seeded(101)
        const avoid = theme.obstacles.map(({ position: [x, , z], size: [w, , d] }) => [x, z, Math.hypot(w, d) / 2 + 0.6])
        // And the fox's trail.
        const trail = new THREE.CatmullRomCurve3(AURORA_FOX_PATH.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal').getSpacedPoints(160)
        for (const point of trail) avoid.push([point.x, point.z, 1.1])
        const items = [[], []]
        let tries = 0
        while (items[0].length + items[1].length < (quality === 'high' ? 70 : 32) && tries < 600) {
            tries += 1
            const x = (random() - 0.5) * 35
            const z = -1.5 - random() * 37
            if (Math.abs(x) < 3.2 || avoid.some(([ax, az, r]) => Math.hypot(x - ax, z - az) < r)) continue
            if (Math.hypot(x - LAKE.x, (z - LAKE.z) * LAKE.rx / LAKE.rz) < LAKE.rx + 0.8) continue
            const s = 0.6 + random() * 0.7
            items[tries % 2].push({ position: [x, 0, z], rotation: [0, random() * 6, 0], scale: [s, s * (0.7 + random() * 0.4), s] })
        }
        return items
    }, [theme, quality])
    const shrubShapes = useMemo(() => [shrubGeometry(3), shrubGeometry(8)], [])
    const shrubMaterial = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, emissive: '#16304a', emissiveIntensity: 0.22 }), 'wool', NEEDLES), [])
    return <group>
        <group name="asset:shrubs" userData={{ soft: true }}>
            {shrubs.map((items, index) => <Instances key={index} geometry={shrubShapes[index]} material={shrubMaterial} items={items} />)}
        </group>
        <CampDressing sign={sign} lantern={lantern} tripod={tripod} skis={skis} hole={hole} bark={bark} snowProp={snowProp} />
    </group>
}

// ------------------------------------------------------------ the night sky

// The sky dome with a lever on its aurora: a photograph taken of it makes the
// curtains flare brighter and dance faster for a while, and the broad green
// wash over the camp brightens with them. `sky` is shared with the camera and
// the shooting stars.
function AuroraSky({ sky }) {
    const holder = useRef(null)
    const found = useRef({ material: null, wash: null, base: 0, tries: 0 })
    useFrame(({ clock }, delta) => {
        const step = Math.min(delta, 0.05)
        const state = sky.current
        const parts = found.current
        if ((!parts.material || !parts.wash) && holder.current && parts.tries < 120) {
            parts.tries += 1
            holder.current.traverse(object => { if (object.material?.uniforms?.aurora) parts.material = object.material })
            // The theme's first spot: the aurora's wash from high overhead.
            let root = holder.current
            while (root.parent) root = root.parent
            root.traverse(object => {
                if (object.isSpotLight && object.position.y > 25 && !parts.wash) {
                    parts.wash = object
                    parts.base = object.intensity
                }
            })
        }
        state.shotAge += step
        const target = state.shotAge < 8 ? 1 : 0
        state.flare = THREE.MathUtils.damp(state.flare, target, target ? 1.4 : 0.45, step)
        // A surge (AuroraLife) flares them as a photograph does; `level`
        // is how bright the night lets them be (faint in the blue hour).
        const flare = Math.max(state.flare, state.surge)
        // Run the curtains' clock ahead while they flare, so they visibly ripple.
        state.offset += step * flare * 3
        if (parts.material) {
            parts.material.uniforms.aurora.value = state.level * (1 + 0.65 * flare)
            parts.material.uniforms.time.value = clock.elapsedTime + state.offset
        }
        if (parts.wash) parts.wash.intensity = parts.base * (0.55 + 0.45 * state.level) * (1 + 0.6 * flare)
    })
    return <group ref={holder}>
        <SkyDome top={SKY.top} bottom={SKY.bottom} horizon={SKY.horizon} stars={1} aurora={1} />
    </group>
}

// A meteor's streak: brightest at the head, tapering to a thin tail.
const STREAK = /* glsl */`
uniform float opacity; varying vec2 vUv;
void main() {
    float across = abs(vUv.y - 0.5) * 2.0;
    float a = pow(vUv.x, 2.2) * smoothstep(mix(0.12, 1.0, vUv.x), 0.0, across);
    a += smoothstep(0.94, 1.0, vUv.x) * smoothstep(1.0, 0.0, across) * 0.8;
    gl_FragColor = vec4(vec3(0.85, 0.95, 1.0) * 1.8, a * opacity);
}`

// Now and then a shooting star crosses the part of the sky the visitor is
// facing, high above the mountains; one always follows a photograph.
function ShootingStar({ sky }) {
    const mesh = useRef(null)
    const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1).translate(-0.5, 0, 0), [])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { opacity: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: STREAK, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    }), [])
    useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const flight = useRef({ star: null, nextAuto: -1 })
    const scratch = useMemo(() => ({ head: new THREE.Vector3(), forward: new THREE.Vector3(), basis: new THREE.Matrix4(),
        x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3() }), [])
    useFrame(({ clock, camera }, delta) => {
        const target = mesh.current
        if (!target) return
        const now = clock.elapsedTime
        const state = sky.current
        const run = flight.current
        // The first one comes soon after arrival, then every half minute or so.
        if (run.nextAuto < 0) run.nextAuto = now + 8 + Math.random() * 10
        const wanted = state.starAt >= 0 && now >= state.starAt
        if (!run.star && (wanted || now >= run.nextAuto)) {
            if (wanted) {
                state.starAt = -1
                playMuseumSound('sparkle', { volume: 0.5 })
            }
            run.nextAuto = now + 22 + Math.random() * 26
            // Somewhere ahead of the visitor, above the peaks (they top out near 24°).
            camera.getWorldDirection(scratch.forward)
            const yaw = Math.atan2(-scratch.forward.x, -scratch.forward.z) + (Math.random() - 0.5) * 0.9
            const elevation = 0.5 + Math.random() * 0.22
            const side = Math.random() < 0.5 ? -1 : 1
            const towards = (a, e) => new THREE.Vector3(-Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).multiplyScalar(95).add(camera.position)
            const start = towards(yaw, elevation)
            const end = towards(yaw + side * 0.34, elevation - 0.17)
            // Flat to the viewer, its length along the flight.
            scratch.x.subVectors(end, start).normalize()
            scratch.z.subVectors(camera.position, start).normalize()
            scratch.y.crossVectors(scratch.z, scratch.x).normalize()
            scratch.z.crossVectors(scratch.x, scratch.y)
            target.quaternion.setFromRotationMatrix(scratch.basis.makeBasis(scratch.x, scratch.y, scratch.z))
            run.star = { start, end, age: 0, duration: 0.9 + Math.random() * 0.4 }
        }
        const star = run.star
        target.visible = Boolean(star)
        if (!star) return
        star.age += Math.min(delta, 0.05)
        const p = Math.min(1, star.age / star.duration)
        scratch.head.lerpVectors(star.start, star.end, p)
        target.position.copy(scratch.head)
        const swell = Math.sin(Math.PI * p)
        target.scale.set(0.5 + 15 * swell ** 0.7, 0.5, 1)
        material.uniforms.opacity.value = swell ** 0.6
        if (p >= 1) run.star = null
    })
    return <mesh ref={mesh} geometry={geometry} material={material} visible={false} frustumCulled={false} renderOrder={-4} />
}

// The camera on its tripod: take a photograph of the aurora. A flash, the
// shutter, and the sky answers.
function AuroraCamera({ obstacle, sky, scope, active }) {
    const [x, , z] = obstacle.position
    const head = [x, 1.3, z]
    const flash = useRef(-1)
    const sprite = useRef(null)
    const material = useGlowSprite('#e8f4ff', 1.2)
    const ready = useCooldown(2)
    useMuseumProp({
        id: 'aurora-camera', scope, active, radius: 0.35, position: head,
        label: 'Photograph the aurora',
        onUse: () => {
            if (!ready()) return false
            flash.current = 0
            sky.current.shotAge = 0
            sky.current.starAt = -2
            playMuseumSound('shutter', { at: head })
        },
    })
    useFrame(({ clock }, delta) => {
        // A star is booked for a moment after the shot, on the sky's clock.
        if (sky.current.starAt === -2) sky.current.starAt = clock.elapsedTime + 1.6
        if (flash.current < 0 || !sprite.current) return
        flash.current += Math.min(delta, 0.05)
        const t = flash.current / 0.5
        sprite.current.visible = t < 1
        material.opacity = (1 - Math.min(1, t)) ** 2
        sprite.current.scale.setScalar(2.4 + 1.6 * t)
        if (t >= 1) flash.current = -1
    })
    // In front of the lens, which the tripod (turned 0.5) tilts 0.75 up.
    return <sprite ref={sprite} material={material} position={[x - 0.07, 1.44, z - 0.13]} visible={false} renderOrder={6} />
}

export default function AuroraTheme({ world, theme, photo, quality, visible }) {
    const ground = useMemo(() => snowMaterial(), [])
    useShaderTime([ground])
    const field = prebuilt('tundra-snowfield', snowfield)
    const snowProp = useMemo(() => {
        const map = snowPropTexture()
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 2.6, roughness: [0.9, 0.6] }), emissive: '#16304a', emissiveIntensity: 0.22 })
    }, [])
    const rock = rockTexture()
    const bark = barkTexture()
    const rockMaterial = useMemo(() => snowRockMaterial({ map: rock, ...reliefMaps(rock, { strength: 2.8, roughness: [0.95, 0.65] }), color: '#e6e6e6',
        emissive: '#3a4a5e', emissiveIntensity: 0.5 }), [rock])
    const glacier = glacierTexture()
    const rimMaterial = useMemo(() => new THREE.MeshStandardMaterial({ map: glacier, ...reliefMaps(glacier, { strength: 2.2, roughness: [0.4, 0.06], invert: true }),
        metalness: 0.1, emissive: '#3a8cc0', emissiveIntensity: 0.32 }), [glacier])
    const crystalMaterial = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.2, flatShading: true,
        emissive: '#2a88c0', emissiveIntensity: 0.6 }), [])
    const crystalShape = useMemo(() => crystalGeometry(), [])
    const rocks = useMemo(() => theme.obstacles.slice(2, 6), [theme])
    // The rocks and the boulders out on the snow, in one geometry.
    const rockField = useMemo(() => prebuilt(`tundra-rock-field:${theme.obstacles.length}`, () => rockFieldGeometry(theme.obstacles)), [theme])
    const crystals = useCrystals(world.screen, rocks, quality)
    // Obstacles: 0 fire, 1 igloo, 2-5 rocks, 6 photo, 7-8 seats, 9 sled, 10 tent, 11 woodpile.
    const [sled, tent, woodpile] = [theme.obstacles[9], theme.obstacles[10], theme.obstacles[11]]
    const fire = theme.obstacles[0].position
    // Shared by the sky, its shooting stars and the camera that sets them off.
    const sky = useRef({ shotAge: Infinity, flare: 0, offset: 0, starAt: -1, level: 1, surge: 0 })
    // The happenings, the hour and the season (AuroraLife).
    const season = useSeason()
    const holder = useRef(null)
    const anchor = useRef(null)
    return <group ref={anchor}>
        <group ref={holder}><AuroraSky sky={sky} /></group>
        <AuroraLife world={world} visible={visible} quality={quality} sky={sky} holder={holder} anchor={anchor} season={season} />
        <ShootingStar sky={sky} />
        <AuroraCamera obstacle={theme.obstacles[20]} sky={sky} scope={world} active={visible} />
        <SledBells obstacle={sled} scope={world} active={visible} />
        <Mountains />
        <mesh geometry={field} material={ground} position={[0, 0, -20]} />
        <Spruces quality={quality} />
        <Drifts quality={quality} />
        <Footprints />
        <FrozenLake snowProp={snowProp} />
        <IceMonolith screen={world.screen} photo={photo} portal={world.print} rimMaterial={rimMaterial}
            crystals={<group name="asset:crystals" userData={{ soft: true }}><Instances geometry={crystalShape} material={crystalMaterial} items={crystals.items} /></group>} />
        <Glows items={crystals.glows} color="#7fe6ff" opacity={0.18} softness={2} />
        <Campfire position={[fire[0], 0, fire[2]]} quality={quality} bark={bark} rock={rock} snowProp={snowProp} light={theme.points?.[0]} scope={world} active={visible} />
        <CampDetails theme={theme} quality={quality} bark={bark} snowProp={snowProp} />
        <Woodpile position={[woodpile.position[0], 0, woodpile.position[2]]} rotationY={woodpile.rotationY} bark={bark} snowProp={snowProp} />
        <Igloo obstacle={theme.obstacles[1]} snowProp={snowProp} />
        <Tent obstacle={tent} snowProp={snowProp} quality={quality} />
        <Sled obstacle={sled} snowProp={snowProp} />
        <CampClutter />
        <mesh name="asset:rocks" geometry={rockField} material={rockMaterial} />
        <Particles kind="snow" count={quality === 'high' ? 1600 : 600} low={[-20, 0, -42]} high={[20, 12, 3]} size={0.07} speed={0.8}
            color="#ffffff" opacity={0.85} additive={false} seed={44} />
        <Particles kind="dust" count={quality === 'high' ? 420 : 160} low={[-17, 0.02, -38]} high={[17, 0.3, -1]} size={0.03} speed={0.5}
            color="#e6f6ff" opacity={0.6} seed={45} />
    </group>
}
