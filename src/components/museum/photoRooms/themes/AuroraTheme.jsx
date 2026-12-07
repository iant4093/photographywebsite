/* eslint-disable react-hooks/immutability -- Snow, ice and fire shaders and the fire's glow animate in place every frame. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { blurredLayer, Glow, glowTexture, GLSL_NOISE, Instances, paintedTexture, Particles, PhotoScreen, reliefMaps, rockGeometry, seeded, SkyDome, speckle, useTime } from '../kit'
import { useMuseumProp } from '../../useMuseumProp'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { playMuseumSound } from '../../museumSound'
import AuroraLife from './AuroraLife'
import { useSeason } from './roomLife'

// Aurora Tundra: a frozen plain under the northern lights. The photo is set in
// a slab of cracked ice; a campfire, an igloo, a lit canvas tent and a dog
// sled keep the night company beside a frozen lake, ringed by snow-laden
// pines and far mountains.

const SKY = { top: '#020814', bottom: '#0f2a3e', horizon: '#1d4258' }
const LAKE = { x: 9.8, z: -23, rx: 6.2, rz: 4.6 }
const IGLOO_DOOR = 0.5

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

const rockTexture = () => paintedTexture('tundra-rock', 512, (context, size, random) => {
    speckle(context, size, random, {
        base: '#5d6878', flecks: ['#4a5463', '#6d7988', '#3a424e', '#7f8c9c', '#9aa7b6'],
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

// Heavy canvas: weave, seams, a patch and water stains.
const canvasTexture = () => paintedTexture('tundra-canvas', 512, (context, size, random) => {
    speckle(context, size, random, { base: '#c8b28a', flecks: ['#bba57c', '#d4c09a', '#ad976f'], count: 9000,
        blotches: [['rgba(90,70,40,0.16)', 18, 70], ['rgba(255,240,210,0.15)', 14, 60]] })
    context.globalAlpha = 0.09
    for (let line = 0; line < size; line += 3) {
        context.fillStyle = line % 6 ? '#000' : '#fff'
        context.fillRect(0, line, size, 1)
        context.fillRect(line, 0, 1, size)
    }
    context.globalAlpha = 1
    context.strokeStyle = 'rgba(80,60,35,0.55)'
    context.lineWidth = 3
    for (const x of [size * 0.25, size * 0.5, size * 0.75]) { context.beginPath(); context.moveTo(x, 0); context.lineTo(x, size); context.stroke() }
    context.setLineDash([5, 5])
    context.strokeStyle = 'rgba(60,45,25,0.5)'
    context.lineWidth = 1
    for (const x of [size * 0.25 + 5, size * 0.5 + 5, size * 0.75 + 5]) { context.beginPath(); context.moveTo(x, 0); context.lineTo(x, size); context.stroke() }
    context.setLineDash([])
    context.fillStyle = '#a99064'
    context.fillRect(size * 0.58, size * 0.62, size * 0.12, size * 0.1)
    context.strokeStyle = 'rgba(60,45,25,0.6)'
    context.strokeRect(size * 0.58, size * 0.62, size * 0.12, size * 0.1)
}, { repeat: [0.5, 0.5] })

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
// [geometry, colour] where colour is a THREE.Color or (point, normal) => THREE.Color.
function bake(parts) {
    const point = new THREE.Vector3()
    const normal = new THREE.Vector3()
    return mergeGeometries(parts.map(([source, colour]) => {
        const geometry = source.index ? source.toNonIndexed() : source
        if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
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

// A spruce one unit tall: a trunk and five drooping tiers of needles, each
// loaded with snow on its upper face. Tier edges are jagged by angle so the
// seams of each cone still meet.
function spruceGeometry(seed) {
    const random = seeded(seed)
    const needle = [C('#16301f'), C('#1f3d2a'), C('#2a4a33')]
    const snow = C('#e4ecf6')
    const snowShade = C('#b9c9de')
    const parts = [[new THREE.CylinderGeometry(0.025, 0.045, 0.3, 6).translate(0, 0.15, 0), C('#2d2018')]]
    const tiers = 6
    for (let tier = 0; tier < tiers; tier += 1) {
        const f = tier / (tiers - 1)
        const bottom = 0.1 + f * 0.62
        const height = 0.34 - f * 0.12
        const radius = (0.38 - f * 0.29) * (0.9 + random() * 0.2)
        const cone = new THREE.ConeGeometry(radius, height, 14, 4, true)
        cone.translate(0, bottom + height / 2, 0)
        const phase = random() * 10
        const lobes = 5 + Math.floor(random() * 3)
        const position = cone.getAttribute('position')
        for (let index = 0; index < position.count; index += 1) {
            const x = position.getX(index)
            const y = position.getY(index)
            const z = position.getZ(index)
            const angle = Math.atan2(z, x)
            const t = (y - bottom) / height
            const jag = 1 + 0.22 * Math.sin(angle * lobes + phase) * (1 - t) + 0.1 * Math.sin(angle * 13 + phase * 2) * (1 - t)
            const droop = t < 0.01 ? -0.05 * (0.6 + 0.4 * Math.sin(angle * lobes + phase)) : 0
            position.setXYZ(index, x * jag, y + droop, z * jag)
        }
        cone.computeVertexNormals()
        const tone = needle[tier % needle.length]
        parts.push([cone, p => {
            const t = (p.y - bottom) / height
            const angle = Math.atan2(p.z, p.x)
            const line = 0.2 + 0.1 * Math.sin(angle * 7 + phase) + 0.06 * Math.sin(angle * 17)
            if (t < line) return tone
            return t < line + 0.06 ? snowShade : snow
        }])
    }
    parts.push([new THREE.ConeGeometry(0.035, 0.14, 6).translate(0, 0.98, 0), snow])
    return bake(parts)
}

// Snow-capped mountains on a ring around the camp: a ridge of overlapping
// peaks, faceted and shaded per face (unlit, so they read as silhouettes
// against the aurora), with snow above a ragged snowline and rock in gullies.
function mountainGeometry({ radius, base, height, seed, rock, snow, haze, hazeAmount, segments = 200, rows = 8 }) {
    const random = seeded(seed)
    const o = Array.from({ length: 8 }, () => random() * 100)
    const peak = x => (1 - Math.abs(Math.sin(x))) ** 1.6
    const ridge = a => 0.18 + 0.5 * peak(a * 2.5 + o[0]) + 0.28 * peak(a * 6 + o[1]) + 0.14 * peak(a * 13 + o[2]) + 0.05 * peak(a * 31 + o[3])
    const grid = []
    for (let row = 0; row <= rows; row += 1) {
        const line = []
        const t = row / rows
        for (let column = 0; column <= segments; column += 1) {
            const jitter = row && row < rows ? (random() - 0.5) * 0.6 : 0
            const a = (column + jitter) / segments * Math.PI * 2
            const top = base + ridge(a) * height
            const r = radius - (1 - t) * top * 0.7 + (row < rows ? (random() - 0.5) * 3 : 0)
            line.push([Math.cos(a) * r, t * top + (row && row < rows ? (random() - 0.5) * 2 : 0), -20 + Math.sin(a) * r, t, a])
        }
        grid.push(line)
    }
    const positions = []
    const colours = []
    const light = new THREE.Vector3(0.35, 0.75, 0.55).normalize()
    const [a, b, c, e1, e2, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
    const colour = new THREE.Color()
    const face = (p, q, r) => {
        a.set(p[0], p[1], p[2]); b.set(q[0], q[1], q[2]); c.set(r[0], r[1], r[2])
        n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize()
        const t = (p[3] + q[3] + r[3]) / 3
        const angle = (p[4] + q[4] + r[4]) / 3
        const snowline = 0.5 + 0.14 * Math.sin(angle * 9 + o[4]) + 0.08 * Math.sin(angle * 23 + o[5])
        const gully = Math.sin(angle * 70 + o[6]) > 0.55 && t < 0.85
        const snowy = !gully && t > snowline + (random() - 0.5) * 0.05
        const shade = 0.42 + 0.58 * Math.max(0, n.dot(light))
        colour.copy(snowy ? snow : rock).multiplyScalar(snowy ? shade : 0.6 + 0.4 * shade)
        colour.lerp(haze, hazeAmount * (1 - t * 0.35))
        for (const v of [a, b, c]) { positions.push(v.x, v.y, v.z); colours.push(colour.r, colour.g, colour.b) }
    }
    for (let row = 0; row < rows; row += 1) for (let column = 0; column < segments; column += 1) {
        const p00 = grid[row][column]
        const p01 = grid[row][column + 1]
        const p10 = grid[row + 1][column]
        const p11 = grid[row + 1][column + 1]
        face(p00, p10, p01)
        face(p01, p10, p11)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    geometry.computeBoundingSphere()
    return geometry
}

// Snow lying on a rock: the rock's top above a gently wavering snowline,
// puffed out a little so it sits on the stone as one smooth cap.
function snowCapGeometry(rock) {
    const source = rock.index ? rock.toNonIndexed() : rock
    source.computeBoundingBox()
    const { min, max } = source.boundingBox
    const position = source.getAttribute('position')
    const [a, b, c, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
    const kept = []
    for (let index = 0; index < position.count; index += 3) {
        a.fromBufferAttribute(position, index)
        b.fromBufferAttribute(position, index + 1)
        c.fromBufferAttribute(position, index + 2)
        n.crossVectors(new THREE.Vector3().subVectors(b, a), new THREE.Vector3().subVectors(c, a)).normalize()
        const height = ((a.y + b.y + c.y) / 3 - min.y) / (max.y - min.y)
        const angle = Math.atan2(a.z + b.z + c.z, a.x + b.x + c.x)
        if (n.y < 0.15 || height < 0.58 + 0.08 * Math.sin(angle * 3) + 0.04 * Math.sin(angle * 7)) continue
        for (const v of [a, b, c]) {
            const out = v.clone().normalize().multiplyScalar(0.05)
            kept.push(v.x + out.x, v.y + Math.max(out.y, 0.03), v.z + out.z)
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(kept, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(kept.flatMap((value, index) => (index % 3 === 1 ? [] : [value * 0.5])), 2))
    geometry.computeVertexNormals()
    return geometry
}

// A pointed hexagonal ice crystal one unit tall, standing on its base.
function crystalGeometry() {
    const prism = new THREE.CylinderGeometry(0.18, 0.22, 0.75, 6, 1).translate(0, 0.375, 0)
    const tip = new THREE.ConeGeometry(0.18, 0.25, 6).translate(0, 0.875, 0)
    return bake([[prism, p => C('#3f8fc4').lerp(C('#bfeaff'), Math.min(1, p.y / 0.75))], [tip, C('#e8fbff')]])
}

// Snowfield: flat where visitors walk, rising into drifts and ridges beyond.
function snowfield() {
    const geometry = new THREE.PlaneGeometry(260, 260, 160, 160)
    geometry.rotateX(-Math.PI / 2)
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index)
        const z = position.getZ(index) - 20
        const outside = Math.max(0, Math.max(Math.abs(x) - 19, Math.abs(z + 20) - 21))
        const drift = Math.sin(x * 0.11) * Math.cos(z * 0.09) * 1.2 + Math.sin(x * 0.031 + z * 0.027) * 3.5 + Math.sin(x * 0.37 + z * 0.21) * 0.35
        position.setY(index, Math.min(outside * 0.18, 1) * drift + outside * outside * 0.0026)
    }
    geometry.computeVertexNormals()
    return geometry
}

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

// Uses of a prop closer together than `seconds` are ignored.
function useCooldown(seconds) {
    const last = useRef(-Infinity)
    return () => {
        const now = performance.now() / 1000
        if (now - last.current < seconds) return false
        last.current = now
        return true
    }
}

// A glow sprite whose brightness is set every frame (a flash, a glint).
function useGlowSprite(color, softness = 1.6) {
    const material = useMemo(() => new THREE.SpriteMaterial({ map: glowTexture(softness), color, transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false, fog: false }), [color, softness])
    useEffect(() => () => material.dispose(), [material])
    return material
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

function Campfire({ position, quality, bark, rock, light, scope, active }) {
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
    const stone = useMemo(() => rockGeometry(4, 1, 1), [])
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
    const logGeometry = useMemo(() => bake([[new THREE.CylinderGeometry(0.06, 0.07, 1, 7, 6), p => C('#3b2a1b').lerp(C('#070504'), THREE.MathUtils.smoothstep(Math.abs(p.y), 0.18, 0.46))]]), [])
    const charred = useMemo(() => new THREE.MeshStandardMaterial({ map: bark, vertexColors: true, roughness: 0.95, emissive: '#ff4a10', emissiveIntensity: 0.05 }), [bark])
    const flameShapes = useMemo(() => {
        const random = seeded(21)
        return flames.map((material, index) => {
            const height = index === 4 ? 0.9 : 1.2 + random() * 0.45
            return { material, position: [(random() - 0.5) * 0.18, 0.08 + height / 2, (random() - 0.5) * 0.18], rotation: [0, index * 0.72 + random() * 0.3, 0],
                size: [index === 4 ? 0.9 : 1.05 + random() * 0.3, height] }
        })
    }, [flames])
    const seat = useMemo(() => new THREE.MeshStandardMaterial({ map: bark, ...reliefMaps(bark, { strength: 3, roughness: [0.95, 0.8] }) }), [bark])
    const stoneMaterial = useMemo(() => new THREE.MeshStandardMaterial({ map: rock, ...reliefMaps(rock, { strength: 2.4 }), color: '#c4beb6' }), [rock])
    const high = quality === 'high'
    return <group ref={anchor} position={position}>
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
        {/* Two logs to sit on. */}
        {[[-1.7, 0.5], [1.4, -1.2]].map(([x, z]) => <mesh key={x} material={seat} position={[x, 0.22, z]} rotation={[0, x > 0 ? 0.9 : -0.5, Math.PI / 2]}>
            <cylinderGeometry args={[0.22, 0.24, 1.6, 12]} />
        </mesh>)}
    </group>
}

// Split firewood stacked against a stump, with an axe left in it.
function Woodpile({ position, rotationY, bark, snowProp }) {
    const logs = useMemo(() => {
        const random = seeded(19)
        const items = []
        for (let row = 0; row < 4; row += 1) {
            const count = 5 - row
            for (let index = 0; index < count; index += 1) {
                items.push({ position: [(index - (count - 1) / 2) * 0.27, 0.12 + row * 0.22, (random() - 0.5) * 0.08],
                    rotation: [Math.PI / 2, 0, random() * 6], scale: [1 + random() * 0.25, 0.95 + random() * 0.2, 1 + random() * 0.25] })
            }
        }
        return items
    }, [])
    const log = useMemo(() => new THREE.CylinderGeometry(0.12, 0.12, 1, 7), [])
    const wood = useMemo(() => new THREE.MeshStandardMaterial({ map: bark, ...reliefMaps(bark, { strength: 3, roughness: [0.95, 0.8] }) }), [bark])
    const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#6b7178', metalness: 0.8, roughness: 0.35 }), [])
    return <group position={position} rotation={[0, rotationY, 0]}>
        <Instances geometry={log} material={wood} items={logs} />
        <mesh material={snowProp} position={[0, 0.9, 0]} scale={[0.36, 0.1, 0.56]}><sphereGeometry args={[1, 14, 8]} /></mesh>
        <mesh material={wood} position={[0.95, 0.22, 0.15]}><cylinderGeometry args={[0.3, 0.34, 0.44, 12]} /></mesh>
        <mesh material={snowProp} position={[0.95, 0.45, 0.15]} scale={[0.3, 0.05, 0.3]}><sphereGeometry args={[1, 12, 6]} /></mesh>
        <group position={[0.95, 0.5, 0.15]} rotation={[0, 0.6, -0.35]}>
            <mesh material={wood} position={[0, 0.35, 0]}><cylinderGeometry args={[0.022, 0.026, 0.7, 6]} /></mesh>
            <mesh material={steel} position={[0.06, 0.02, 0]}><boxGeometry args={[0.18, 0.11, 0.025]} /></mesh>
        </group>
    </group>
}

// ---------------------------------------------------------------- shelters

function Igloo({ obstacle, snowProp }) {
    const [x, , z] = obstacle.position
    const blocks = useMemo(() => {
        const random = seeded(23)
        const items = []
        const radius = 2.1
        for (let row = 0; row < 7; row += 1) {
            const phi = (row + 0.5) / 7 * Math.PI / 2
            const ringRadius = Math.cos(phi) * radius
            const y = Math.sin(phi) * radius
            const count = Math.max(4, Math.round(ringRadius * 2 * Math.PI / 0.62))
            for (let index = 0; index < count; index += 1) {
                const angle = (index + (row % 2) * 0.5) / count * Math.PI * 2
                // Leave the doorway open.
                if (row < 2 && Math.abs(Math.atan2(Math.sin(angle - IGLOO_DOOR), Math.cos(angle - IGLOO_DOOR))) < 0.35) continue
                const tone = 0.86 + random() * 0.14
                items.push({ position: [Math.cos(angle) * ringRadius, y, Math.sin(angle) * ringRadius],
                    rotation: [0, -angle, phi], scale: [0.26, 0.5, 2 * Math.PI * ringRadius / count * 0.94],
                    color: new THREE.Color(tone, tone * 1.01, Math.min(1, tone * 1.06)) })
            }
        }
        return items
    }, [])
    const block = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const drifts = useMemo(() => {
        const random = seeded(24)
        return Array.from({ length: 14 }, (_, index) => {
            const angle = index / 14 * Math.PI * 2 + random() * 0.3
            if (Math.abs(Math.atan2(Math.sin(angle - IGLOO_DOOR), Math.cos(angle - IGLOO_DOOR))) < 0.5) return null
            const r = 2.05 + random() * 0.2
            return { position: [Math.cos(angle) * r, 0, Math.sin(angle) * r], rotation: [0, -angle, 0], scale: [0.55 + random() * 0.3, 0.35 + random() * 0.25, 0.9 + random() * 0.5] }
        }).filter(Boolean)
    }, [])
    const mound = useMemo(() => new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), [])
    const tunnelAngle = Math.atan2(Math.cos(IGLOO_DOOR), Math.sin(IGLOO_DOOR))
    const inside = useMemo(() => new THREE.MeshBasicMaterial({ color: '#d2803e', side: THREE.BackSide }), [])
    const ice = useMemo(() => new THREE.MeshStandardMaterial({ color: '#e6eef7', roughness: 0.55, emissive: '#1a2a3a', emissiveIntensity: 0.3 }), [])
    const door = [Math.cos(IGLOO_DOOR), Math.sin(IGLOO_DOOR)]
    return <group position={[x, 0, z]}>
        <Instances geometry={block} material={ice} items={blocks} />
        <Instances geometry={mound} material={snowProp} items={drifts} />
        <mesh material={snowProp} position={[0, 2.05, 0]}><sphereGeometry args={[0.38, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
        {/* Entrance tunnel, lit warm from within. */}
        <group position={[door[0] * 2.25, 0, door[1] * 2.25]} rotation={[0, tunnelAngle, 0]}>
            <mesh material={snowProp} rotation={[-Math.PI / 2, 0, 0]} scale={[1, 1, 1]}>
                <cylinderGeometry args={[0.82, 0.82, 1.4, 16, 1, true, -Math.PI / 2, Math.PI]} />
            </mesh>
            <mesh material={inside} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -0.05]}>
                <cylinderGeometry args={[0.74, 0.74, 1.5, 16, 1, true, -Math.PI / 2, Math.PI]} />
            </mesh>
        </group>
        <Glow position={[door[0] * 3.0, 0.55, door[1] * 3.0]} color="#ffb060" size={3} opacity={0.7} />
        <Glow position={[door[0] * 1.6, 0.8, door[1] * 1.6]} color="#ff9a40" size={2.4} opacity={0.6} />
    </group>
}

// A canvas wall tent, glowing amber from a stove inside; its stovepipe smokes.
function Tent({ obstacle, snowProp, quality }) {
    const [x, , z] = obstacle.position
    const canvas = canvasTexture()
    const shell = useMemo(() => {
        const shape = new THREE.Shape()
        shape.moveTo(-1.5, 0)
        shape.lineTo(1.5, 0)
        shape.lineTo(1.5, 0.95)
        shape.lineTo(0, 2.35)
        shape.lineTo(-1.5, 0.95)
        shape.closePath()
        return new THREE.ExtrudeGeometry(shape, { depth: 3.2, bevelEnabled: false }).translate(0, 0, -1.6)
    }, [])
    const cloth = useMemo(() => new THREE.MeshStandardMaterial({ map: canvas, ...reliefMaps(canvas, { strength: 1.4, roughness: [0.95, 0.85] }),
        emissive: '#ff8a3a', emissiveMap: canvas, emissiveIntensity: 0.55 }), [canvas])
    const doorway = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffb86a', toneMapped: false }), [])
    const rope = useMemo(() => new THREE.LineBasicMaterial({ color: '#8a7a62', transparent: true, opacity: 0.8 }), [])
    const pole = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4a3a2a', roughness: 0.8 }), [])
    const pipe = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a2d31', metalness: 0.7, roughness: 0.5 }), [])
    const ropes = useMemo(() => {
        const points = []
        for (const side of [-1, 1]) for (const along of [-1.3, 0, 1.3]) points.push(new THREE.Vector3(side * 1.5, 0.95, along), new THREE.Vector3(side * 2.6, 0.02, along * 1.15))
        for (const end of [-1, 1]) points.push(new THREE.Vector3(0, 2.35, end * 1.6), new THREE.Vector3(0, 0.02, end * 2.9))
        return new THREE.BufferGeometry().setFromPoints(points)
    }, [])
    const roofAngle = Math.atan2(1.4, 1.5)
    const door = useMemo(() => new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-0.55, 0), new THREE.Vector2(0.55, 0), new THREE.Vector2(0, 1.75)])), [])
    const flaps = useMemo(() => [-1, 1].map(side => new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-0.2, 0), new THREE.Vector2(0.2, 0),
        new THREE.Vector2(-side * 0.08, 1.4)]))), [])
    return <group position={[x, 0, z]} rotation={[0, obstacle.rotationY, 0]}>
        <mesh geometry={shell} material={cloth} />
        {/* Snow lying along each pitch of the roof. */}
        {[-1, 1].map(side => <mesh key={side} material={snowProp} position={[side * 0.68, 1.72, -0.15]} rotation={[0, 0, side * -roofAngle]} scale={[0.75, 0.07, 1.45]}>
            <sphereGeometry args={[1, 14, 6]} />
        </mesh>)}
        {/* Open door: a lit triangle with the flaps tied back. */}
        <mesh geometry={door} material={doorway} position={[0, 0, 1.605]} />
        {[-1, 1].map((side, index) => <mesh key={`flap${side}`} geometry={flaps[index]} material={cloth} position={[side * 0.62, 0.05, 1.68]}
            rotation={[0, side * 0.5, 0]} />)}
        {[-1, 1].map(end => <mesh key={`pole${end}`} material={pole} position={[0, 2.38, end * 1.68]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.035, 0.035, 0.2, 6]} />
        </mesh>)}
        <lineSegments geometry={ropes} material={rope} />
        <mesh material={pipe} position={[0.75, 2.05, -0.8]}><cylinderGeometry args={[0.07, 0.07, 1.2, 8]} /></mesh>
        <mesh material={pipe} position={[0.75, 2.68, -0.8]}><cylinderGeometry args={[0.12, 0.08, 0.1, 8]} /></mesh>
        <Particles kind="ember" count={quality === 'high' ? 40 : 18} low={[0.55, 2.7, -1.0]} high={[1.6, 7, -0.4]} size={0.45} speed={0.25}
            color="#5a6370" colorB="#38404a" opacity={0.16} additive={false} seed={31} />
        <Glow position={[0, 0.8, 2.1]} color="#ffae5a" size={3.2} opacity={0.6} />
        <Glow position={[0, 1.1, 0]} color="#ff9440" size={5.5} opacity={0.32} />
        {/* A lantern hung by the door. */}
        <mesh position={[0.85, 1.05, 1.75]}><cylinderGeometry args={[0.07, 0.07, 0.16, 8]} /><meshBasicMaterial color="#ffd38a" toneMapped={false} /></mesh>
        <Glow position={[0.85, 1.05, 1.8]} color="#ffc070" size={1.2} opacity={0.8} />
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
    const brass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#d2a443', metalness: 0.85, roughness: 0.28, emissive: '#5a3a08', emissiveIntensity: 0.55 }), [])
    const leather = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4a2416', roughness: 0.75 }), [])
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

// A wooden dog sled with a lashed cargo bundle, parked in the snow.
function Sled({ obstacle, snowProp }) {
    const [x, , z] = obstacle.position
    const wood = useMemo(() => {
        const plank = C('#6a4a30')
        const dark = C('#3d2a1c')
        const parts = []
        for (const side of [-1, 1]) {
            const runner = new THREE.CatmullRomCurve3([[side * 0.42, 0.04, -1.3], [side * 0.42, 0.03, 0.6], [side * 0.42, 0.1, 1.05], [side * 0.42, 0.35, 1.3], [side * 0.42, 0.5, 1.22]]
                .map(p => new THREE.Vector3(...p)))
            parts.push([new THREE.TubeGeometry(runner, 24, 0.025, 6), dark])
            for (const along of [-1.1, -0.4, 0.3, 0.85]) parts.push([new THREE.BoxGeometry(0.05, 0.32, 0.05).translate(side * 0.4, 0.2, along), dark])
            // Rails and the handlebar's uprights at the back.
            parts.push([new THREE.BoxGeometry(0.04, 0.04, 2.0).translate(side * 0.4, 0.5, -0.15), plank])
            parts.push([new THREE.CylinderGeometry(0.02, 0.02, 0.75, 6).translate(side * 0.4, 0.72, -1.25), dark])
        }
        for (let slat = 0; slat < 9; slat += 1) parts.push([new THREE.BoxGeometry(0.88, 0.025, 0.17).translate(0, 0.37, -1.15 + slat * 0.24), slat % 2 ? plank : C('#5d4029')])
        parts.push([new THREE.CylinderGeometry(0.022, 0.022, 0.84, 6).rotateZ(Math.PI / 2).translate(0, 1.08, -1.25), dark])
        parts.push([new THREE.CylinderGeometry(0.03, 0.03, 0.84, 6).rotateZ(Math.PI / 2).translate(0, 0.5, 1.22), dark])
        return bake(parts)
    }, [])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), [])
    const canvas = canvasTexture()
    const tarp = useMemo(() => new THREE.MeshStandardMaterial({ map: canvas, ...reliefMaps(canvas, { strength: 1.4, roughness: [0.95, 0.85] }), color: '#7e8c6c' }), [canvas])
    const strap = useMemo(() => new THREE.MeshStandardMaterial({ color: '#3a2a1c', roughness: 0.8 }), [])
    return <group position={[x, 0, z]} rotation={[0, obstacle.rotationY, 0]}>
        <mesh geometry={wood} material={material} />
        <mesh material={tarp} position={[0, 0.62, -0.25]} scale={[0.4, 0.26, 0.8]}><sphereGeometry args={[1, 16, 10]} /></mesh>
        {[-0.5, 0.05].map(along => <mesh key={along} material={strap} position={[0, 0.62, -0.25 + along]} scale={[0.41, 0.27, 1]} rotation={[0, 0, 0]}>
            <torusGeometry args={[1, 0.035, 4, 24]} />
        </mesh>)}
        <mesh material={snowProp} position={[0, 0.86, -0.3]} scale={[0.28, 0.05, 0.55]}><sphereGeometry args={[1, 12, 6]} /></mesh>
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
    const back = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0d2233', roughness: 0.6, emissive: '#06121c' }), [])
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
    const variants = useMemo(() => [spruceGeometry(5), spruceGeometry(9)], [])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true, emissive: '#0b1826', emissiveIntensity: 0.5 }), [])
    const groups = useMemo(() => {
        const random = seeded(55)
        const result = [[], []]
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
            result[placed % 2].push({ position: [x, ground - 0.2, z], rotation: [0, random() * 6, (random() - 0.5) * 0.06], scale: [h * 0.85, h, h * 0.85],
                color: new THREE.Color(tone, tone, tone * 1.04) })
            placed += 1
        }
        return result
    }, [quality])
    return <group>
        {groups.map((items, index) => <Instances key={index} geometry={variants[index]} material={material} items={items} />)}
    </group>
}

function Mountains() {
    const { near, far } = useMemo(() => ({
        near: mountainGeometry({ radius: 118, base: 10, height: 24, seed: 3, rock: C('#0e1724'), snow: C('#6d87a3'), haze: C('#163248'), hazeAmount: 0.5 }),
        far: mountainGeometry({ radius: 152, base: 18, height: 34, seed: 8, rock: C('#122033'), snow: C('#647f9d'), haze: C('#1b3d54'), hazeAmount: 0.68, segments: 160 }),
    }), [])
    const material = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }), [])
    return <group>
        <mesh geometry={far} material={material} renderOrder={-9} />
        <mesh geometry={near} material={material} renderOrder={-8} />
    </group>
}

// Wind-carved ridges and drifts across the plain, low enough to walk over.
function Drifts({ quality }) {
    const snowProp = useMemo(() => new THREE.MeshStandardMaterial({ color: '#dce6f1', roughness: 0.8, emissive: '#16304a', emissiveIntensity: 0.22 }), [])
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
    const mound = useMemo(() => new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), [])
    return <group>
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
    const slab = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    // A low bank of snow around the shore.
    const rim = useMemo(() => {
        const points = Array.from({ length: 64 }, (_, index) => {
            const angle = index / 64 * Math.PI * 2
            const wobble = 1 + 0.025 * Math.sin(angle * 5) + 0.015 * Math.sin(angle * 11)
            return new THREE.Vector3(LAKE.x + Math.cos(angle) * (LAKE.rx + 0.12) * wobble, 0, LAKE.z + Math.sin(angle) * (LAKE.rz + 0.12) * wobble)
        })
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 128, 0.32, 8, true)
    }, [])
    const slabMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: '#9fd8f4', roughness: 0.1, metalness: 0.1, emissive: '#1d5a7a', emissiveIntensity: 0.45 }), [])
    return <group>
        <mesh material={lake} position={[LAKE.x, 0.008, LAKE.z]} rotation={[-Math.PI / 2, 0, 0]} scale={[LAKE.rx, LAKE.rz, 1]}>
            <circleGeometry args={[1, 64]} />
        </mesh>
        <group scale={[1, 0.3, 1]}><mesh geometry={rim} material={snowProp} /></group>
        <Instances geometry={slab} material={slabMaterial} items={slabs} />
        <mesh material={snowProp} position={[16.6, 0, LAKE.z]} scale={[1.1, 0.35, 3.2]}><sphereGeometry args={[1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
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
            glows.push([cx, base + size * 0.5, cz, size * 3])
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
    }
    return bake(parts)
}

const signTexture = text => paintedTexture(`tundra-sign-${text}`, 256, (context, size) => {
    context.fillStyle = '#6b4a2c'
    context.fillRect(0, 0, size, size)
    context.strokeStyle = 'rgba(40,24,12,0.35)'
    for (let y = 4; y < size; y += 7) { context.beginPath(); context.moveTo(0, y); context.lineTo(size, y + Math.sin(y) * 2); context.stroke() }
    context.fillStyle = '#f2e8d8'
    context.font = '700 76px Georgia, serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(text, size / 2, size / 2 + 4)
}, { repeat: [1, 1] })

// Set dressing across the open snow: a signpost and a lantern by the path, a
// camera on its tripod aimed at the sky, skis, snowy boulders and shrubs,
// and an ice-fishing hole with its stool out on the lake.
function CampDetails({ theme, quality, bark, rockMaterial, snowProp }) {
    // Obstacles 18 sign, 19 lantern, 20 tripod, 21 skis, 22 fishing hole, 23-25 boulders.
    const [sign, lantern, tripod, skis, hole] = theme.obstacles.slice(18, 23)
    const boulders = useMemo(() => theme.obstacles.slice(23, 26), [theme])
    const wood = useMemo(() => new THREE.MeshStandardMaterial({ map: bark, ...reliefMaps(bark, { strength: 2, roughness: [0.9, 0.8] }), color: '#c8b8a8' }), [bark])
    const metal = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2b2f35', metalness: 0.7, roughness: 0.4 }), [])
    const red = useMemo(() => new THREE.MeshStandardMaterial({ color: '#b8322a', roughness: 0.45, metalness: 0.1 }), [])
    const lamp = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffd28a', toneMapped: false }), [])
    const water = useMemo(() => new THREE.MeshStandardMaterial({ color: '#04121c', roughness: 0.05, metalness: 0.4 }), [])
    const boards = useMemo(() => [['CAMP', -0.4, 0.2], ['LAKE', 2.6, 1.0], ['NORTH', 0.9, 1.6]].map(([text, yaw, y]) => {
        const map = signTexture(text)
        return { text, yaw, y, material: new THREE.MeshStandardMaterial({ map, roughness: 0.85 }) }
    }), [])
    const boulderShapes = useMemo(() => boulders.map((_, index) => rockGeometry(160 + index, 1, 3, 0.7)), [boulders])
    const boulderCaps = useMemo(() => boulderShapes.map(shape => snowCapGeometry(shape)), [boulderShapes])
    const shrubs = useMemo(() => {
        const random = seeded(101)
        const avoid = theme.obstacles.map(({ position: [x, , z], size: [w, , d] }) => [x, z, Math.hypot(w, d) / 2 + 0.6])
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
    const shrubMaterial = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, emissive: '#16304a', emissiveIntensity: 0.22 }), [])
    const ice = useMemo(() => {
        const random = seeded(7)
        return Array.from({ length: 10 }, (_, index) => {
            const angle = index / 10 * Math.PI * 2
            return { position: [Math.cos(angle) * 0.48, 0.03, Math.sin(angle) * 0.48], rotation: [random() * 0.5, -angle, random() * 0.4], scale: [0.16 + random() * 0.1, 0.06, 0.1 + random() * 0.08] }
        })
    }, [])
    const chunk = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const iceMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: '#bfe6f8', roughness: 0.1, emissive: '#1d5a7a', emissiveIntensity: 0.4 }), [])
    const line = useMemo(() => new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0.95, 1.12, 0.05), new THREE.Vector3(0.12, 0.0, 0.05)]), [])
    const lineMaterial = useMemo(() => new THREE.LineBasicMaterial({ color: '#d8dde4', transparent: true, opacity: 0.6 }), [])
    const at = obstacle => [obstacle.position[0], 0, obstacle.position[2]]
    return <group>
        {shrubs.map((items, index) => <Instances key={index} geometry={shrubShapes[index]} material={shrubMaterial} items={items} />)}
        {/* Signpost. */}
        <group position={at(sign)}>
            <mesh material={wood} position={[0, 1.05, 0]}><cylinderGeometry args={[0.06, 0.07, 2.1, 8]} /></mesh>
            <mesh material={snowProp} position={[0, 2.12, 0]} scale={[0.09, 0.05, 0.09]}><sphereGeometry args={[1, 10, 6]} /></mesh>
            {boards.map(({ text, yaw, y, material }) => <group key={text} position={[0, 1.1 + y * 0.3, 0]} rotation={[0, yaw, 0]}>
                <mesh material={material} position={[0.42, 0, 0]}><boxGeometry args={[0.8, 0.2, 0.03]} /></mesh>
                <mesh material={snowProp} position={[0.42, 0.11, 0]} scale={[0.38, 0.02, 0.02]}><sphereGeometry args={[1, 8, 4]} /></mesh>
            </group>)}
        </group>
        {/* Lantern on a pole. */}
        <group position={at(lantern)}>
            <mesh material={wood} position={[0, 1.1, 0]}><cylinderGeometry args={[0.05, 0.06, 2.2, 8]} /></mesh>
            <mesh material={wood} position={[-0.25, 2.1, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.03, 0.03, 0.55, 6]} /></mesh>
            <mesh material={metal} position={[-0.48, 1.86, 0]}><cylinderGeometry args={[0.1, 0.12, 0.05, 8]} /></mesh>
            <mesh material={lamp} position={[-0.48, 1.74, 0]}><cylinderGeometry args={[0.08, 0.08, 0.2, 8]} /></mesh>
            <mesh material={metal} position={[-0.48, 1.62, 0]}><cylinderGeometry args={[0.11, 0.1, 0.04, 8]} /></mesh>
            <Glow position={[-0.48, 1.74, 0]} color="#ffc070" size={1.3} opacity={0.85} />
            <Glow position={[-0.48, 1.6, 0]} color="#ff9a50" size={3.5} opacity={0.22} />
        </group>
        {/* Camera on a tripod, aimed up at the aurora. */}
        <group position={at(tripod)} rotation={[0, 0.5, 0]}>
            {[0, 2.1, 4.2].map(angle => <mesh key={angle} material={metal} position={[Math.cos(angle) * 0.22, 0.62, Math.sin(angle) * 0.22]}
                rotation={[Math.sin(angle) * 0.36, 0, -Math.cos(angle) * 0.36]}><cylinderGeometry args={[0.015, 0.02, 1.32, 6]} /></mesh>)}
            <group position={[0, 1.3, 0]} rotation={[0.75, 0, 0]}>
                <mesh material={metal}><boxGeometry args={[0.16, 0.11, 0.09]} /></mesh>
                <mesh material={metal} position={[0, 0, -0.12]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.045, 0.04, 0.16, 12]} /></mesh>
                <mesh material={lamp} position={[0.06, 0.04, 0.046]}><boxGeometry args={[0.012, 0.012, 0.004]} /></mesh>
            </group>
        </group>
        {/* Skis and poles stood in a drift. */}
        <group position={at(skis)} rotation={[0, -0.3, 0]}>
            <mesh material={snowProp} scale={[0.55, 0.22, 0.4]}><sphereGeometry args={[1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
            {[-0.09, 0.09].map(dx => <group key={dx} position={[dx, 0.75, 0]} rotation={[0.05, 0, dx * 0.8]}>
                <mesh material={red}><boxGeometry args={[0.09, 1.7, 0.02]} /></mesh>
                <mesh material={red} position={[0, 0.9, 0.04]} rotation={[0.5, 0, 0]}><boxGeometry args={[0.09, 0.18, 0.02]} /></mesh>
            </group>)}
            {[-0.32, 0.3].map(dx => <group key={dx} position={[dx, 0.62, 0.12]} rotation={[0.1, 0, dx * 0.3]}>
                <mesh material={metal}><cylinderGeometry args={[0.012, 0.012, 1.3, 6]} /></mesh>
                <mesh material={metal} position={[0, -0.5, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.05, 0.008, 4, 12]} /></mesh>
            </group>)}
        </group>
        {/* Ice-fishing hole with a stool, a bucket and a rod. */}
        <group position={at(hole)}>
            <mesh material={water} position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.38, 20]} /></mesh>
            <Instances geometry={chunk} material={iceMaterial} items={ice} />
            <group position={[0.75, 0, 0.2]}>
                <mesh material={wood} position={[0, 0.42, 0]}><cylinderGeometry args={[0.2, 0.2, 0.05, 12]} /></mesh>
                {[0, 2.1, 4.2].map(angle => <mesh key={angle} material={wood} position={[Math.cos(angle) * 0.13, 0.2, Math.sin(angle) * 0.13]}
                    rotation={[Math.sin(angle) * 0.15, 0, -Math.cos(angle) * 0.15]}><cylinderGeometry args={[0.02, 0.02, 0.42, 5]} /></mesh>)}
            </group>
            <mesh material={red} position={[-0.6, 0.16, 0.35]}><cylinderGeometry args={[0.15, 0.12, 0.32, 12, 1, true]} /></mesh>
            <mesh material={metal} position={[0.55, 0.6, 0.05]} rotation={[0, 0, 0.95]}><cylinderGeometry args={[0.01, 0.015, 1.2, 5]} /></mesh>
            <lineSegments geometry={line} material={lineMaterial} />
        </group>
        {/* Snowy boulders. */}
        {boulders.map(({ position: [x, , z], size: [w, h, d], rotationY }, index) => <group key={index} position={[x, 0, z]} rotation={[0, rotationY, 0]}>
            <mesh geometry={boulderShapes[index]} material={rockMaterial} position={[0, 0.15, 0]} scale={[w * 0.5, h * 0.75, d * 0.5]} />
            <mesh geometry={boulderCaps[index]} material={snowProp} position={[0, 0.15, 0]} scale={[w * 0.5, h * 0.75, d * 0.5]} />
        </group>)}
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
    const field = useMemo(() => snowfield(), [])
    const snowProp = useMemo(() => {
        const map = snowPropTexture()
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 2.6, roughness: [0.9, 0.6] }), emissive: '#16304a', emissiveIntensity: 0.22 })
    }, [])
    const rock = rockTexture()
    const bark = barkTexture()
    const rockMaterial = useMemo(() => new THREE.MeshStandardMaterial({ map: rock, ...reliefMaps(rock, { strength: 2.8, roughness: [0.95, 0.65] }), color: '#d0dcea',
        emissive: '#1a3048', emissiveIntensity: 0.5 }), [rock])
    const glacier = glacierTexture()
    const rimMaterial = useMemo(() => new THREE.MeshStandardMaterial({ map: glacier, ...reliefMaps(glacier, { strength: 2.2, roughness: [0.4, 0.06], invert: true }),
        metalness: 0.1, emissive: '#3a8cc0', emissiveIntensity: 0.32 }), [glacier])
    const crystalMaterial = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.2, flatShading: true,
        emissive: '#2a88c0', emissiveIntensity: 0.6 }), [])
    const crystalShape = useMemo(() => crystalGeometry(), [])
    const rocks = useMemo(() => theme.obstacles.slice(2, 6), [theme])
    const rockShapes = useMemo(() => rocks.map((_, index) => rockGeometry(60 + index, 1, 3)), [rocks])
    const caps = useMemo(() => rockShapes.map(shape => snowCapGeometry(shape)), [rockShapes])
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
            crystals={<Instances geometry={crystalShape} material={crystalMaterial} items={crystals.items} />} />
        {crystals.glows.map(([x, y, z, size]) => <Glow key={`${x},${z}`} position={[x, y, z]} color="#7fe6ff" size={size} opacity={0.18} softness={2} />)}
        <Campfire position={[fire[0], 0, fire[2]]} quality={quality} bark={bark} rock={rock} light={theme.points?.[0]} scope={world} active={visible} />
        <CampDetails theme={theme} quality={quality} bark={bark} rockMaterial={rockMaterial} snowProp={snowProp} />
        <Woodpile position={[woodpile.position[0], 0, woodpile.position[2]]} rotationY={woodpile.rotationY} bark={bark} snowProp={snowProp} />
        <Igloo obstacle={theme.obstacles[1]} snowProp={snowProp} />
        <Tent obstacle={tent} snowProp={snowProp} quality={quality} />
        <Sled obstacle={sled} snowProp={snowProp} />
        {rocks.map(({ position: [x, , z], size: [w, , d], rotationY }, index) => <group key={index} position={[x, 0, z]} rotation={[0, rotationY, 0]}>
            <mesh geometry={rockShapes[index]} material={rockMaterial} position={[0, 0.3, 0]} scale={[w * 0.5, 1.2, d * 0.5]} />
            <mesh geometry={caps[index]} material={snowProp} position={[0, 0.3, 0]} scale={[w * 0.5, 1.2, d * 0.5]} />
        </group>)}
        <Particles kind="snow" count={quality === 'high' ? 1600 : 600} low={[-20, 0, -42]} high={[20, 12, 3]} size={0.07} speed={0.8}
            color="#ffffff" opacity={0.85} additive={false} seed={44} />
        <Particles kind="dust" count={quality === 'high' ? 420 : 160} low={[-17, 0.02, -38]} high={[17, 0.3, -1]} size={0.03} speed={0.5}
            color="#e6f6ff" opacity={0.6} seed={45} />
    </group>
}
