/* eslint-disable react-hooks/immutability -- Beacons, fans, neon and the rain ripples animate their three.js objects in place. */
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, Glow, Instances, Particles, PhotoScreen, SkyDome, paintedTexture, reliefMaps, seeded, signTexture, speckle } from '../kit'
import { useMuseumProp } from '../../useMuseumProp'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { playMuseumSound } from '../../museumSound'
import { Breaker, PuddleSplash, Spray } from './RooftopProps'
import { NEON, createPowerGrid, seconds, usePowered } from './RooftopPower'
import { AccessHut, BillboardExtras, Crates, GardenCorner, HvacDetails, LiveSign, LoungeFurniture, LoungePoles, Parapets, RoofVents, SatelliteDish, SkylightCurb, WaterTower } from './RooftopSet'
import { box, partsBuilder } from './DriveInRooftopParts'
import { Batched, GlowPoints, GlowSprites } from './DriveInRooftopMerged'
import { LightStrings, NeonSign, WetMirror } from './DriveInRooftopMotion'
import RooftopLife from './RooftopLife'
import { PropBurst } from './PropBurst'
import { WinterGround } from './WinterGround'
import { SeasonScene } from './SeasonScene'
import { prebuildSeason, rooftopSeason } from './seasonRooms'
import { prebuildRooftopWinter, rooftopWinter } from './rooftopSnow'
import { SEASON } from './forestSeasons'
import { Expressway, Searchlights } from './RooftopTraffic'
import { FAN_SPEED, cooling, inTheRoad } from './RooftopMotion'
import { detailed } from './roomSurfaces'
import { likelyRoomQuality, prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { prefersReducedMotion, useRoomLights, useSeason } from './roomLife'

// Neon Rooftop: a rain-slick roof high above a city. The photo is lit up on a
// billboard framed in neon.

const SKY = { top: '#05030c', bottom: '#2c1238', horizon: '#5a2a5a' }

// ------------------------------------------------------------------ helpers

// The city at night as a reflection map: purple sky, a sea of lit windows
// below the horizon, neon off every side and the billboard straight ahead.
// The wet roof, puddles and steel mirror it.
let environment = null
function neonEnvironment() {
    if (environment) return environment
    const width = 1024
    const height = 512
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    const random = seeded(61)
    const at = (x, y, z) => {
        const length = Math.hypot(x, y, z)
        return [(Math.atan2(z, x) / (Math.PI * 2) + 0.5) * width, (0.5 - Math.asin(y / length) / Math.PI) * height]
    }
    const sky = context.createLinearGradient(0, 0, 0, height)
    // Lit from below by the whole city: even straight up is a deep violet,
    // so standing water holds a sky rather than a hole.
    sky.addColorStop(0, '#2b1d52')
    sky.addColorStop(0.3, '#4b2a70')
    sky.addColorStop(0.47, '#8a4c80')
    sky.addColorStop(0.5, '#2a1434')
    sky.addColorStop(0.62, '#0d0814')
    sky.addColorStop(1, '#040306')
    context.fillStyle = sky
    context.fillRect(0, 0, width, height)
    // The city below: dense window lights thinning toward the street.
    for (let index = 0; index < 9000; index += 1) {
        const y = height / 2 + Math.pow(random(), 1.8) * height * 0.16
        const warm = random() < 0.6
        context.fillStyle = warm ? `rgba(255,${170 + random() * 50},${90 + random() * 40},${0.3 + random() * 0.6})` : `rgba(140,200,255,${0.3 + random() * 0.6})`
        context.fillRect(random() * width, y, 1.4, 1.4)
    }
    // Distant towers rising past the roof line, with their own windows.
    for (let index = 0; index < 60; index += 1) {
        const x = random() * width
        const w = 6 + random() * 18
        const h = 4 + Math.pow(random(), 2) * 40
        context.fillStyle = '#0b0712'
        context.fillRect(x, height / 2 - h, w, h + 2)
        for (let dot = 0; dot < h * w * 0.08; dot += 1) {
            context.fillStyle = random() < 0.5 ? 'rgba(255,200,130,0.7)' : 'rgba(150,210,255,0.6)'
            context.fillRect(x + random() * w, height / 2 - random() * h, 1, 1)
        }
    }
    const glow = (x, y, radius, colour) => {
        const gradient = context.createRadialGradient(x, y, 0, x, y, radius)
        gradient.addColorStop(0, colour)
        gradient.addColorStop(1, 'rgba(0,0,0,0)')
        context.fillStyle = gradient
        context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }
    // Neon signs on the nearby towers and street glow.
    for (const [x, y, z, radius, colour] of [[-34, 6, -16, 40, 'rgba(255,60,160,0.85)'], [36, 8, -30, 40, 'rgba(60,220,255,0.85)'],
        [-22, 10, -58, 34, 'rgba(255,170,50,0.8)'], [26, 4, -56, 30, 'rgba(120,255,160,0.7)'], [30, 3, 10, 40, 'rgba(255,80,120,0.6)'],
        [-30, 3, 18, 40, 'rgba(90,140,255,0.6)'], [11.5, 2, -11, 14, 'rgba(255,60,150,0.9)'], [-9, 2.5, -6, 14, 'rgba(255,170,40,0.9)']]) {
        const [px, py] = at(x, y, z)
        glow(px, py, radius, colour)
    }
    // The billboard: photo-bright, framed in pink and cyan.
    const [left, top] = at(-6.3, 10.5 - 1.94, -25)
    const [right, bottom] = at(6.3, 3.1 - 1.94, -25)
    glow((left + right) / 2, (top + bottom) / 2, 90, 'rgba(255,120,200,0.4)')
    // A soft, muted stand-in for the photo itself.
    const face = context.createLinearGradient(0, top, 0, bottom)
    face.addColorStop(0, '#3a2440')
    face.addColorStop(0.5, '#4a2c48')
    face.addColorStop(1, '#2a1a30')
    context.fillStyle = face
    context.fillRect(left, top, right - left, bottom - top)
    environment = new THREE.CanvasTexture(canvas)
    environment.mapping = THREE.EquirectangularReflectionMapping
    environment.colorSpace = THREE.SRGBColorSpace
    return environment
}

// ----------------------------------------------------------------- textures

// Concrete roof pavers, set in a grid with dark joints, stained and wet.
const roofTexture = () => paintedTexture('roof-pavers2', 1024, (context, size, random) => {
    speckle(context, size, random, {
        base: '#2e2d31', flecks: ['#343337', '#28272b', '#38373c', '#2b2a2e', '#3c3b40'], count: 40000,
    })
    const tiles = 4
    const step = size / tiles
    for (let x = 0; x < tiles; x += 1) for (let y = 0; y < tiles; y += 1) {
        // Each slab a slightly different shade.
        const shade = random()
        context.fillStyle = shade < 0.5 ? `rgba(0,0,0,${0.02 + shade * 0.06})` : `rgba(90,86,100,${(shade - 0.5) * 0.06})`
        context.fillRect(x * step + 4, y * step + 4, step - 8, step - 8)
        // A worn, lighter centre and a chipped corner or two.
        const gradient = context.createRadialGradient(x * step + step / 2, y * step + step / 2, 0, x * step + step / 2, y * step + step / 2, step * 0.6)
        gradient.addColorStop(0, 'rgba(120,116,130,0.05)')
        gradient.addColorStop(1, 'rgba(0,0,0,0)')
        context.fillStyle = gradient
        context.fillRect(x * step, y * step, step, step)
    }
    context.fillStyle = '#141416'
    for (let index = 0; index <= tiles; index += 1) {
        context.fillRect(index * step - 4, 0, 8, size)
        context.fillRect(0, index * step - 4, size, 8)
    }
    // Moss and grime in the joints, rust drips and cracks.
    for (let index = 0; index < 400; index += 1) {
        const along = Math.floor(random() * (tiles + 1)) * step
        const offset = random() * size
        const [x, y] = random() < 0.5 ? [along, offset] : [offset, along]
        context.fillStyle = random() < 0.5 ? 'rgba(40,52,30,0.3)' : 'rgba(20,18,16,0.35)'
        context.beginPath(); context.arc(x + (random() - 0.5) * 5, y + (random() - 0.5) * 5, 1.5 + random() * 3, 0, Math.PI * 2); context.fill()
    }
    context.strokeStyle = 'rgba(10,10,12,0.4)'
    for (let index = 0; index < 6; index += 1) {
        let x = random() * size
        let y = random() * size
        context.lineWidth = 0.8 + random()
        context.beginPath(); context.moveTo(x, y)
        for (let segment = 0; segment < 8; segment += 1) { x += (random() - 0.5) * 40; y += (random() - 0.5) * 40; context.lineTo(x, y) }
        context.stroke()
    }
}, { repeat: [6.5, 7.5] })

const concreteTexture = () => paintedTexture('roof-concrete-relief', 512, (context, size, random) => {
    speckle(context, size, random, {
        base: '#5a5b60', flecks: ['#4a4b4f', '#66676c', '#3f4044', '#707177'], blotches: [['rgba(20,20,30,0.35)', 24, 70], ['rgba(120,120,130,0.15)', 16, 50]], count: 22000,
    })
    // Formwork lines and rain streaks running down from the coping.
    context.fillStyle = 'rgba(20,20,26,0.5)'
    for (let x = 0; x < size; x += size / 4) context.fillRect(x, 0, 2, size)
    for (let index = 0; index < 70; index += 1) {
        context.fillStyle = `rgba(16,14,20,${0.08 + random() * 0.18})`
        context.fillRect(random() * size, 0, 1.5 + random() * 5, size * (0.2 + random() * 0.6))
    }
}, { repeat: [8, 1] })

// The units' intake panels: folded slats, each catching light along its lip
// and dark beneath it, in a screwed frame; grime and a little rust run down.
const louvreTexture = () => paintedTexture('roof-louvre-2', 512, (context, size, random) => {
    context.fillStyle = '#858a8f'
    context.fillRect(0, 0, size, size)
    const pitch = 32
    for (let y = 0; y < size; y += pitch) {
        const slat = context.createLinearGradient(0, y, 0, y + pitch)
        for (const [at, colour] of [[0, '#5f6468'], [0.18, '#8d9297'], [0.62, '#b4b9bd'], [0.68, '#d6dadd'], [0.72, '#1a1b1e'], [0.92, '#0e0f11'], [1, '#3a3d40']]) slat.addColorStop(at, colour)
        context.fillStyle = slat
        context.fillRect(18, y, size - 36, pitch)
    }
    for (const x of [0, size - 18]) {
        context.fillStyle = '#9da2a7'
        context.fillRect(x, 0, 18, size)
        context.fillStyle = 'rgba(20,22,24,0.55)'
        context.fillRect(x || 16, 0, 2, size)
        for (let y = 16; y < size; y += 64) {
            context.fillStyle = '#5c6064'
            context.beginPath(); context.arc(x + 9, y, 3.4, 0, Math.PI * 2); context.fill()
        }
    }
    // Soft dirt, gathered under the slats and drawn down by rain.
    for (let index = 0; index < 46; index += 1) {
        const [x, y, tall] = [random() * size, random() * size, 40 + random() * 150]
        const run = context.createLinearGradient(0, y, 0, y + tall)
        const colour = random() < 0.3 ? '112,62,34' : '34,30,28'
        run.addColorStop(0, `rgba(${colour},${0.1 + random() * 0.2})`)
        run.addColorStop(1, `rgba(${colour},0)`)
        context.fillStyle = run
        context.fillRect(x, y, 3 + random() * 9, tall)
    }
}, { repeat: [2, 1] })

// Galvanised sheet weathered on the units' lids: dull spangle, rust round
// the screws and seams, grime pooled toward the edges, a few droppings.
const lidTexture = () => paintedTexture('roof-hvac-lid', 256, (context, size, random) => {
    speckle(context, size, random, { base: '#6f7479', flecks: ['#7b8086', '#62676c', '#858a90', '#5a5f64'], count: 9000, flecksSize: [1, 3] })
    const gradient = context.createRadialGradient(size / 2, size / 2, size * 0.25, size / 2, size / 2, size * 0.72)
    gradient.addColorStop(0, 'rgba(0,0,0,0)'); gradient.addColorStop(1, 'rgba(28,24,20,0.55)')
    context.fillStyle = gradient; context.fillRect(0, 0, size, size)
    for (let index = 0; index < 30; index += 1) {
        const x = random() * size; const y = random() * size
        context.fillStyle = `rgba(${120 + random() * 40},${60 + random() * 20},30,${0.15 + random() * 0.25})`
        context.beginPath(); context.ellipse(x, y, 2 + random() * 6, 2 + random() * 14, random() * 3, 0, Math.PI * 2); context.fill()
    }
    for (let index = 0; index < 14; index += 1) {
        context.fillStyle = 'rgba(225,222,210,0.55)'
        context.beginPath(); context.arc(random() * size, random() * size, 1 + random() * 2.5, 0, Math.PI * 2); context.fill()
    }
}, { repeat: [1, 1] })

const stavesTexture = () => paintedTexture('roof-staves-relief', 512, (context, size, random) => {
    for (let index = 0; index < 32; index += 1) {
        context.fillStyle = ['#5a3d29', '#4b3222', '#664631'][Math.floor(random() * 3)]
        context.fillRect(index * 16, 0, 15, size)
        for (let line = 0; line < 4; line += 1) {
            context.fillStyle = `rgba(30,18,10,${0.2 + random() * 0.3})`
            context.fillRect(index * 16 + random() * 14, 0, 1, size)
        }
    }
    context.fillStyle = 'rgba(10,6,4,0.8)'
    for (let index = 0; index < 32; index += 1) context.fillRect(index * 16 + 15, 0, 1, size)
}, { repeat: [2, 1] })

const puddleAlpha = () => paintedTexture('roof-puddle-alpha-soft', 128, (context, size) => {
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    gradient.addColorStop(0, '#ffffff')
    gradient.addColorStop(0.4, '#d8d8d8')
    gradient.addColorStop(0.75, '#606060')
    gradient.addColorStop(1, '#000000')
    context.fillStyle = gradient
    context.fillRect(0, 0, size, size)
}, { color: false })

// One unrepeated layer over the whole roof: grime banked against the
// parapets, tar-sealed joints and patches, rust weeping from the pipe
// stands, scuffed paths from the hut's door, and stains round the puddles.
const ROOF = { width: 26.6, length: 30.8, z: -15 }
const roofDetailTexture = puddles => paintedTexture('roof-detail', 1024, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    const k = [size / ROOF.width, size / ROOF.length]
    const at = (x, z) => [(x + ROOF.width / 2) * k[0], (z - (ROOF.z - ROOF.length / 2)) * k[1]]
    const soft = (x, z, rx, rz, colour) => {
        const [px, py] = at(x, z)
        context.save(); context.translate(px, py); context.scale(1, (rz * k[1]) / (rx * k[0]))
        const gradient = context.createRadialGradient(0, 0, 0, 0, 0, rx * k[0])
        gradient.addColorStop(0, colour); gradient.addColorStop(1, 'rgba(0,0,0,0)')
        context.fillStyle = gradient; context.fillRect(-rx * k[0], -rx * k[0], rx * k[0] * 2, rx * k[0] * 2)
        context.restore()
    }
    // Grime along the parapets' feet, thickest in the corners.
    const edge = 0.9 * k[0]
    for (const [x0, y0, x1, y1] of [[0, 0, size, edge], [0, size - edge, size, size], [0, 0, edge, size], [size - edge, 0, size, size]]) {
        const horizontal = x1 - x0 > y1 - y0
        const gradient = horizontal ? context.createLinearGradient(0, y0 === 0 ? 0 : size, 0, y0 === 0 ? edge : size - edge)
            : context.createLinearGradient(x0 === 0 ? 0 : size, 0, x0 === 0 ? edge : size - edge, 0)
        gradient.addColorStop(0, 'rgba(14,12,10,0.55)'); gradient.addColorStop(1, 'rgba(14,12,10,0)')
        context.fillStyle = gradient; context.fillRect(x0, y0, x1 - x0, y1 - y0)
    }
    for (const [x, z] of [[-13, 0], [13, 0], [-13, -30], [13, -30]]) soft(x, z, 2.4, 2.4, 'rgba(18,20,14,0.5)')
    // Tar poured along some joints (the pavers are 26.6 / 6.5 m apart), and patches.
    context.strokeStyle = 'rgba(8,8,10,0.55)'
    context.lineCap = 'round'
    for (let index = 0; index < 16; index += 1) {
        const step = ROOF.width / 6.5 / 4
        const along = random() < 0.5
        const line = Math.round((random() - 0.5) * 26 / step) * step
        const from = (random() - 0.5) * 26
        const length = 1.5 + random() * 5
        context.lineWidth = (0.06 + random() * 0.08) * k[0]
        context.beginPath()
        for (let t = 0; t <= 1.001; t += 0.1) {
            const wobble = (random() - 0.5) * 0.05
            const [px, py] = along ? at(line + wobble, -15 + from + t * length) : at(from + t * length, -15 + line + wobble)
            if (t) context.lineTo(px, py); else context.moveTo(px, py)
        }
        context.stroke()
    }
    // Patched slabs: a skim of fresh mortar or a square of tar, edged a little darker.
    for (let index = 0; index < 7; index += 1) {
        const [px, py] = at((random() - 0.5) * 22, -2 - random() * 26)
        const [w, h] = [(0.5 + random() * 0.9) * k[0], (0.4 + random() * 0.7) * k[1]]
        context.save(); context.translate(px, py); context.rotate((random() - 0.5) * 0.2)
        const tar = random() < 0.5
        context.fillStyle = tar ? 'rgba(12,12,14,0.32)' : 'rgba(120,118,112,0.14)'
        context.fillRect(-w / 2, -h / 2, w, h)
        context.strokeStyle = tar ? 'rgba(6,6,8,0.4)' : 'rgba(30,30,32,0.25)'
        context.lineWidth = 2
        context.strokeRect(-w / 2, -h / 2, w, h)
        context.restore()
    }
    // Rust bleeding from the pipe stands along the right parapet, and under the units.
    for (let z = -3; z > -27; z -= 2.5) soft(12.5 + (random() - 0.5) * 0.2, z + 0.15, 0.55, 0.4, 'rgba(110,52,22,0.35)')
    soft(7.8, -8.5, 2.2, 1.6, 'rgba(70,40,22,0.25)')
    soft(8.6, -15.5, 1.9, 1.9, 'rgba(70,40,22,0.25)')
    soft(-8.4, -18, 2.6, 2.6, 'rgba(30,26,18,0.35)')
    // Worn paths: from the hut's door to the billboard and to the lounge.
    for (const [ax, az, bx, bz] of [[-6.6, -6.5, -1, -22], [-6.6, -6.5, 8, -19.5], [-6.6, -6.5, 0, -1.5]]) {
        for (let t = 0; t <= 1; t += 0.02) soft(ax + (bx - ax) * t + (random() - 0.5) * 0.4, az + (bz - az) * t, 0.7, 0.7, 'rgba(120,116,124,0.035)')
    }
    // Water marks round the puddles.
    for (const { x, z, rx, rz } of puddles) {
        soft(x, z, rx * 1.4, rz * 1.4, 'rgba(10,10,14,0.22)')
        const [px, py] = at(x, z)
        context.strokeStyle = 'rgba(150,146,140,0.12)'
        context.lineWidth = 2
        context.beginPath(); context.ellipse(px, py, rx * 0.85 * k[0], rz * 0.85 * k[1], 0, 0, Math.PI * 2); context.stroke()
    }
    // Grit, cigarette ends and leaves blown into the corners.
    for (let index = 0; index < 900; index += 1) {
        const corner = random() < 0.6
        const x = corner ? (random() < 0.5 ? -1 : 1) * (12.4 - Math.pow(random(), 2) * 3) : (random() - 0.5) * 25
        const z = corner ? -0.4 - Math.pow(random(), 1.5) * 29.6 : -0.5 - random() * 29
        const [px, py] = at(x, z)
        context.fillStyle = random() < 0.85 ? `rgba(${20 + random() * 40},${18 + random() * 30},${14 + random() * 20},0.6)` : 'rgba(220,210,190,0.6)'
        context.fillRect(px, py, 1 + random() * 2.2, 1 + random() * 1.4)
    }
}, { repeat: [1, 1] })

const withRelief = (map, options, extra = {}) => new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, options), ...extra })

// --------------------------------------------------------------------- city

// City blocks: every tower has its own facade (glass curtain wall, brick
// with punched windows, or concrete with ribbon windows), true-size floors,
// solid corners and a parapet crown, darker toward the street; rooms lit at
// random, warm or cool, with the night haze folded in. Roofs show gravel,
// a rim and their plant boxes (the small blocks).
// Snow on the city's roofs, ledges and sills in winter.
const WHITE_ROOFS = `const float snowed = ${SEASON.snow ? '1.0' : '0.0'}; const vec3 citySnow = vec3(0.86, 0.9, 0.98);`
const CITY = /* glsl */`
${WHITE_ROOFS}
uniform float time; uniform vec3 haze; uniform vec3 sky; uniform float day; uniform float rain;
varying vec3 vWorld; varying vec3 vLocal; varying vec3 vSize; varying vec3 vNormalLocal; varying float vSeed;
${GLSL_NOISE}
void main() {
    vec3 n = normalize(vNormalLocal);
    float h1 = fract(vSeed * 13.7); float h2 = fract(vSeed * 71.3); float h3 = fract(vSeed * 191.9);
    float style = vSeed < 0.32 ? 0.0 : vSeed < 0.64 ? 1.0 : 2.0;
    float plain = step(vSize.y, 7.5);
    float light = 0.55 + 0.45 * max(n.y, 0.0);
    // By day the towers show their glass, brick or concrete.
    vec3 stone = style < 0.5 ? mix(vec3(0.16, 0.22, 0.27), vec3(0.22, 0.27, 0.26), h1)
        : style < 1.5 ? mix(vec3(0.42, 0.24, 0.18), vec3(0.5, 0.36, 0.26), h1) : mix(vec3(0.5, 0.49, 0.46), vec3(0.6, 0.56, 0.5), h1);
    vec3 night = vec3(0.025, 0.025, 0.035) * (style > 1.5 ? 1.25 : 1.0);
    // Darker down in the street canyons.
    float canyon = mix(0.45, 1.0, smoothstep(-70.0, 20.0, vWorld.y));
    vec3 colour;
    if (n.y > 0.5) {
        // Roof: gravel, a lighter parapet rim, dark patches.
        vec2 edge = vSize.xz * 0.5 - abs(vLocal.xz);
        float rim = 1.0 - step(0.45, min(edge.x, edge.y));
        float gravel = 0.8 + 0.25 * kitNoise(vLocal * 1.7 + vSeed * 40.0) - 0.15 * step(0.7, kitNoise(vLocal * 0.25 + 3.0));
        vec3 roof = mix(vec3(0.27, 0.27, 0.28), vec3(0.45, 0.44, 0.42), rim) * gravel;
        float lying = snowed * smoothstep(0.24, 0.42, kitNoise(vLocal * 0.55 + vSeed * 17.0) + 0.3 * rim);
        roof = mix(roof, citySnow, lying);
        colour = mix(mix(night * (1.0 + rim), vec3(0.12, 0.11, 0.19), lying), roof * mix(vec3(1.0), sky, 0.2), day);
    } else {
        vec2 facade = vec2(abs(n.x) > 0.5 ? vLocal.z : vLocal.x, vWorld.y);
        float across = abs(n.x) > 0.5 ? vSize.z : vSize.x;
        vec2 size = vec2(mix(1.7, 2.9, h2), mix(3.1, 3.7, h3));
        vec2 cell = floor(facade / size);
        vec2 inCell = fract(facade / size);
        vec4 opening = style < 0.5 ? vec4(0.05, 0.95, 0.14, 0.94) : style < 1.5 ? vec4(0.26, 0.74, 0.3, 0.8) : vec4(0.03, 0.97, 0.36, 0.78);
        float window = step(opening.x, inCell.x) * step(inCell.x, opening.y) * step(opening.z, inCell.y) * step(inCell.y, opening.w);
        // Solid corners and a crown at the top; small blocks have none.
        float corner = step(abs(facade.x), across * 0.5 - 0.9);
        float top = vLocal.y + vSize.y * 0.5;
        float crown = step(vSize.y - 1.6, top);
        window *= corner * (1.0 - crown) * (1.0 - plain);
        // Facade texture: brick courses, concrete floor bands, glass spandrels.
        float grain = 0.9 + 0.12 * kitNoise(vec3(facade * vec2(1.3, 2.4), vSeed * 30.0));
        // Close towers earn finer work, gone before it could shimmer.
        float pixel = fwidth(facade.x) + fwidth(facade.y);
        float fine = 1.0 - smoothstep(0.03, 0.09, pixel);
        // Rain runs down from every sill, soot gathers under the crown.
        float streak = kitNoise(vec3(facade.x * 3.4, facade.y * 0.16, vSeed * 9.0));
        grain *= 1.0 - 0.3 * smoothstep(0.5, 0.85, streak) - 0.16 * smoothstep(0.55, 0.9, kitNoise(vec3(facade * 0.11, 4.0 + vSeed)));
        float courses = 1.0;
        if (style > 0.5 && style < 1.5) {
            // Brick, laid in stretcher bond, each one its own shade.
            vec2 laid = vec2(facade.x * 3.6, facade.y * 9.0);
            laid.x += 0.5 * mod(floor(laid.y), 2.0);
            vec2 joint = step(vec2(0.06, 0.14), fract(laid));
            float brick = mix(1.18, 0.8 + 0.34 * kitHash(vec3(floor(laid), 5.0)), joint.x * joint.y);
            courses = mix(0.98, brick, fine);
        }
        float band = style > 1.5 ? 1.0 - 0.18 * step(inCell.y, 0.12) : 1.0;
        float cap = 1.0 - 0.35 * step(vSize.y - 0.25, top);
        // A pale lintel over each opening and a sill below it, casting a line of shade.
        float bay = step(opening.x - 0.05, inCell.x) * step(inCell.x, opening.y + 0.05) * corner * (1.0 - crown) * (1.0 - plain) * step(0.5, style) * step(style, 1.5);
        float sill = bay * step(opening.z - 0.045, inCell.y) * step(inCell.y, opening.z);
        float lintel = bay * step(opening.w, inCell.y) * step(inCell.y, opening.w + 0.07);
        float under = bay * step(opening.z - 0.11, inCell.y) * step(inCell.y, opening.z - 0.045);
        // Storey ledges on the taller brick and concrete fronts.
        float ledge = step(0.5, style) * (1.0 - plain) * step(mod(cell.y, 5.0), 0.5) * step(inCell.y, 0.07);
        cap *= (1.0 + 0.4 * (sill + lintel) + 0.3 * ledge) * (1.0 - 0.38 * under);
        vec3 wall = stone * grain * courses * band * cap * (1.0 + 0.12 * crown) * (0.8 + 0.2 * n.x);
        // Plant rooms and stair bulkheads: steel panels with seams, a louvred
        // intake, a door with a lamp over it.
        float doorX = (h3 - 0.5) * across * 0.5;
        float door = plain * step(top, min(2.1, vSize.y * 0.75)) * step(abs(facade.x - doorX), 0.5) * step(0.5, h2);
        if (plain > 0.5) {
            float seam = 1.0 - 0.3 * (1.0 - step(0.035, fract(facade.x / 1.25)));
            float louvre = step(vSize.y * 0.4, top) * step(top, vSize.y - 0.3) * step(abs(facade.x + doorX * 0.6), across * 0.2);
            float slats = 0.55 + 0.45 * step(0.45, fract(top * 8.0));
            vec3 panel = mix(vec3(0.44, 0.44, 0.42), vec3(0.56, 0.53, 0.47), h1) * seam * grain * (0.8 + 0.2 * n.x);
            wall = mix(mix(panel, panel * 0.55 * slats, louvre), vec3(0.16, 0.17, 0.19), door);
        }
        colour = mix(night * (0.85 + 0.3 * crown), wall * mix(vec3(1.0), sky, 0.25), day);
        // Fewer windows lit by day.
        // Folks come home and go to bed: about a third of the rooms change over the evening, each at its own hour.
        float restless = kitHash(vec3(cell, 31.0));
        float hours = floor(time / (16.0 + 90.0 * restless) + restless * 37.0) * step(0.66, restless);
        float lit = step(0.55 - 0.25 * h1 + 0.3 * day, kitHash(vec3(cell + hours * 0.7131, floor(vSeed * 97.0))));
        // Here and there somebody has the television on.
        float set_ = step(0.93, kitHash(vec3(cell, 3.0)));
        float flicker = mix(1.0, 0.35 + 0.75 * kitNoise(vec3(time * 3.1 + restless * 90.0, floor(time * 1.7 + restless * 9.0), 2.0)), set_);
        vec3 glass = mix(vec3(1.0, 0.72, 0.38), vec3(0.55, 0.78, 1.0), max(set_, step(0.6, kitHash(vec3(cell, 9.0)))));
        // Each window split by a mullion and a transom; lit rooms vary in
        // brightness, some with a blind part way down.
        float bars = (1.0 - step(abs(inCell.x - 0.5), 0.014)) * (1.0 - step(abs(inCell.y - 0.66), 0.012));
        float level = 0.5 + 0.65 * kitHash(vec3(cell, 13.0));
        float blind = inCell.y > mix(0.5, 0.85, kitHash(vec3(cell, 21.0))) && kitHash(vec3(cell, 5.0)) > 0.45 ? 0.4 : 1.0;
        float lamp = 0.85 + 0.3 * (1.0 - smoothstep(0.25, 0.8, inCell.y));
        // By day the panes mirror the sky, a little different pane to pane.
        // Clouds and the towers opposite slide across the glass as you move.
        vec3 look = reflect(normalize(vWorld - cameraPosition), n);
        float cloud = smoothstep(0.42, 0.72, kitNoise(look * vec3(3.0, 5.0, 3.0) + kitHash(vec3(cell, 17.0)) * 0.35));
        float across2 = smoothstep(0.02, -0.02, look.y - 0.16 + 0.2 * kitHash(vec3(floor(atan(look.z, look.x) * 9.0), 2.0, 7.0)));
        vec3 pane = mix(sky * (0.5 + 0.55 * cloud), stone * 0.45 + sky * 0.1, across2 * 0.75) * (style < 0.5 ? 1.0 : 0.72) * (0.85 + 0.25 * kitHash(vec3(cell, 17.0))) + 0.02;
        // Set back in the wall: the head and one jamb shade the pane.
        float inset = style < 0.5 ? 0.0 : max(smoothstep(opening.w - 0.09, opening.w - 0.05, inCell.y), smoothstep(opening.x + 0.055, opening.x + 0.03, inCell.x));
        pane *= 1.0 - 0.6 * inset;
        colour = mix(colour, mix(colour * 0.4, pane, day), window * bars);
        colour = mix(colour, glass * 1.4 * flicker * level * blind * lamp, window * bars * lit * (1.0 - 0.45 * day));
        // The bulkhead door's lamp, a warm spot at night.
        colour += vec3(1.0, 0.72, 0.42) * plain * step(0.5, h2) * (1.0 - day) * smoothstep(0.35, 0.0, length(vec2(facade.x - doorX, top - min(2.4, vSize.y * 0.85))));
        // Lying on the sills and storey ledges, and hanging over the crown.
        float shelf = snowed * max(max(sill, ledge), step(vSize.y - 0.45 - 0.4 * kitNoise(vec3(facade.x * 0.8, vSeed * 9.0, 1.0)), top)) * (1.0 - smoothstep(0.12, 0.3, pixel) * 0.6);
        colour = mix(colour, mix(vec3(0.13, 0.12, 0.2), citySnow * mix(vec3(1.0), sky, 0.2), day), shelf);
        colour *= canyon;
    }
    colour *= light;
    float distance = length(vWorld - cameraPosition);
    colour = mix(colour, haze, 1.0 - exp(-distance * (0.006 - 0.0037 * day + 0.007 * rain)));
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`
const CITY_VERTEX = /* glsl */`
varying vec3 vWorld; varying vec3 vLocal; varying vec3 vSize; varying vec3 vNormalLocal; varying float vSeed;
void main() {
    vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    vLocal = position * vSize;
    vNormalLocal = normal;
    vec3 at = instanceMatrix[3].xyz;
    vSeed = fract(sin(dot(floor(at.xz + 0.5), vec2(12.9898, 78.233))) * 43758.5453);
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}`

// The roofs' water tanks and radio masts: vertex-coloured, lit and hazed
// like the towers they stand on.
const CITY_PROP_VERTEX = /* glsl */`
varying vec3 vWorld; varying vec3 vNormalWorld; varying vec3 vColour;
void main() {
    vColour = color;
    vNormalWorld = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}`
const CITY_PROP = /* glsl */`
${WHITE_ROOFS}
uniform vec3 haze; uniform vec3 sky; uniform float day; uniform float rain;
varying vec3 vWorld; varying vec3 vNormalWorld; varying vec3 vColour;
void main() {
    vec3 n = normalize(vNormalWorld);
    float light = 0.55 + 0.35 * max(n.y, 0.0) + 0.12 * n.x;
    // (The great fir shakes most of it off.)
    float lying = snowed * smoothstep(0.35, 0.6, n.y) * (1.0 - 0.85 * step(vColour.r * 1.5, vColour.g));
    vec3 colour = mix(mix(vColour * 0.07, vec3(0.12, 0.11, 0.19), lying), mix(vColour, citySnow, lying) * mix(vec3(1.0), sky, 0.2), day) * light;
    // Colours past white are lamps and lit windows.
    float bright = max(vColour.r, max(vColour.g, vColour.b));
    if (bright > 1.2) colour = mix(vColour * 0.42, vec3(0.35, 0.38, 0.42) + vColour * 0.08, day);
    float distance = length(vWorld - cameraPosition);
    colour = mix(colour, haze, 1.0 - exp(-distance * (0.006 - 0.0037 * day + 0.007 * rain)));
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`
function cityProps() {
    const tank = partsBuilder()
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) tank.add('p', box(0.1, 1.2, 0.1), [x * 0.62, 0.6, z * 0.62], [0, 0, 0], 1, '#2e2c2a')
    for (const angle of [0, Math.PI / 2]) tank.add('p', box(1.5, 0.06, 0.06), [0, 0.5, 0], [0, angle, Math.PI / 5], 1, '#2e2c2a')
    tank.add('p', box(1.5, 0.08, 1.5), [0, 1.24, 0], [0, 0, 0], 1, '#3a3632')
    // (The tank's ends are hidden under its roof and on its deck, the hoops' ends against the tank.)
    // Its staves, each a shade off its neighbours; a ladder up the side and a hatch in the roof.
    const staves = new THREE.CylinderGeometry(0.85, 0.88, 1.5, 14, 1, true).toNonIndexed()
    const stave = staves.getAttribute('position')
    staves.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: stave.count }, (_, index) => {
        const third = index - index % 3
        const angle = Math.atan2([0, 1, 2].reduce((sum, k) => sum + stave.getZ(third + k), 0), [0, 1, 2].reduce((sum, k) => sum + stave.getX(third + k), 0))
        return Array(3).fill(Math.round((angle + Math.PI) / (Math.PI * 2) * 14) % 2 ? 0.86 : 1.04)
    }).flat(), 3))
    tank.add('p', staves, [0, 2.03, 0], [0, 0, 0], 1, '#7a5a3c')
    tank.add('p', box(0.28, 2.3, 0.03), [0, 2.3, 0.93], [0, 0, 0], 1, '#2e2c2a')
    tank.add('p', box(0.3, 0.06, 0.3), [0.34, 3.08, 0.34], [-0.36, Math.PI / 4, 0], 1, '#3a3430')
    for (const y of [1.55, 2.05, 2.55]) tank.add('p', new THREE.CylinderGeometry(0.895, 0.895, 0.05, 14, 1, true), [0, y, 0], [0, 0, 0], 1, '#2a2826')
    tank.add('p', new THREE.ConeGeometry(0.95, 0.55, 14), [0, 3.05, 0], [0, 0, 0], 1, '#4a4440')
    // Streets away in the haze only its outline shows: legs, drum and roof.
    const farTank = partsBuilder()
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) farTank.add('p', new THREE.CylinderGeometry(0.07, 0.07, 1.2, 3, 1, true), [x * 0.62, 0.6, z * 0.62], [0, 0, 0], 1, '#2e2c2a')
    farTank.add('p', new THREE.CylinderGeometry(0.87, 0.87, 1.56, 9, 1, true), [0, 2.0, 0], [0, 0, 0], 1, '#72543a')
    farTank.add('p', new THREE.ConeGeometry(0.95, 0.55, 9), [0, 3.05, 0], [0, 0, 0], 1, '#4a4440')
    const mast = partsBuilder()
    mast.add('p', new THREE.CylinderGeometry(0.05, 0.09, 8, 5), [0, 4, 0], [0, 0, 0], 1, '#8a8c90')
    for (const y of [2.5, 4.5, 6.5]) mast.add('p', box(1.4 - y * 0.12, 0.05, 0.05), [0, y, 0], [0, y, 0], 1, '#8a8c90')
    mast.add('p', new THREE.CylinderGeometry(0.4, 0.4, 0.15, 10), [0.25, 5.4, 0], [Math.PI / 2, 0, 0], 1, '#c8c8c4')
    // A parapet round a roof (scaled to each tower's plan): a square ring with a coping, no floor.
    const ring = new THREE.Shape([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, y]) => new THREE.Vector2(x, y)))
    ring.holes.push(new THREE.Path([[-0.475, -0.475], [-0.475, 0.475], [0.475, 0.475], [0.475, -0.475]].map(([x, y]) => new THREE.Vector2(x, y))))
    const parapet = partsBuilder()
    const wall = new THREE.ExtrudeGeometry(ring, { depth: 1.1, bevelEnabled: false }).rotateX(-Math.PI / 2)
    const normal = wall.getAttribute('normal')
    const kept = Array.from({ length: normal.count / 3 }, (_, face) => face).filter(face => normal.getY(face * 3) > -0.5)
    wall.setIndex(kept.flatMap(face => [face * 3, face * 3 + 1, face * 3 + 2]))
    parapet.add('p', wall, [0, 0, 0], [0, 0, 0], 1, '#5a5660')
    // The great fir on another roof at the end of the year (its lights are rooftopSnow's).
    const fir = partsBuilder()
    // (Steep tiers, whose slopes the city's snow leaves green, and a white skirt under each.)
    for (let tier = 0; tier < 8; tier += 1) {
        const wide = 0.3 * (1 - tier / 8) ** 0.86 + 0.012
        fir.add('p', new THREE.CylinderGeometry(wide * 0.3, wide, 0.2, 13, 1, true), [0, 0.18 + tier * 0.108, 0], [0, tier * 1.3, 0], 1, tier % 2 ? '#2a5a38' : '#214c30')
        fir.add('p', new THREE.CylinderGeometry(wide * 0.98, wide * 1.03, 0.014, 13, 1, true), [0, 0.082 + tier * 0.108, 0], [0, tier * 1.3, 0], 1, '#dfe8f4')
    }
    fir.add('p', new THREE.CylinderGeometry(0.03, 0.035, 0.1, 7), [0, 0.03, 0], [0, 0, 0], 1, '#3a2a1c')
    return { fir: fir.build().p, tank: tank.build().p, farTank: farTank.build().p, mast: mast.build().p, parapet: parapet.build().p }
}

// Near towers that rise past this roof, each carrying a big neon sign.
const NEIGHBOURS = [
    { position: [-36, -20, -14], size: [14, 70, 18], sign: { text: 'HOTEL', colour: '#ff3d9a', face: [1, 0], at: [0, 7, 0], size: [3.2, 11], vertical: true, letter: 1.45, faults: [2] } },
    { position: [38, -18, -32], size: [16, 76, 16], sign: { text: 'BAR 24H', colour: '#3fe0ff', face: [-1, 0], at: [0, 9, 2], size: [10, 3], letter: 1.45, faults: [4] } },
    { position: [-24, -26, -62], size: [18, 78, 14], sign: { text: 'RAMEN', colour: '#ffb02e', face: [0, 1], at: [0, 8, 0], size: [11, 3.4], letter: 1.9 } },
    { position: [28, -30, -60], size: [14, 74, 14], sign: { text: 'ARCADE', colour: '#7dff9a', face: [0, 1], at: [0, 8.4, 0], size: [10, 2.8], letter: 1.45, faults: [0] } },
]

const GREAT_FIR = [{ position: [28, 6.4, -58], scale: 18 }]
const NIGHT_HAZE = new THREE.Color('#2a1736')
const BOX = new THREE.BoxGeometry(1, 1, 1)
function City({ quality, life }) {
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, haze: { value: new THREE.Color('#2a1736') }, sky: { value: new THREE.Color('#5f97da') }, day: { value: 0 }, rain: { value: 0 } },
        vertexShader: CITY_VERTEX, fragmentShader: CITY, fog: false,
    }), [])
    useFrame(({ clock }) => {
        const { uniforms } = material
        uniforms.time.value = clock.elapsedTime
        // The time of day and the weather, from the room's sky (RooftopLife).
        uniforms.day.value = life.day
        uniforms.rain.value = life.rain
        uniforms.sky.value.copy(life.top)
        uniforms.haze.value.copy(NIGHT_HAZE).lerp(life.horizon, Math.min(1, life.day * 1.2) * 0.8).lerp(life.storm, life.rain * 0.4)
    })
    const { towers, beacons, tanks, farTanks, masts, parapets } = useMemo(() => {
        const random = seeded(99)
        const towers = []
        const parapets = []
        const beacons = []
        const tanks = []
        const farTanks = []
        const masts = []
        const lists = [towers, parapets, tanks, farTanks, masts, beacons]
        const count = quality === 'high' ? 340 : 160
        // This roof is high up: nearby blocks sit well below it, and only
        // distant towers rise past it, so the city spreads out underfoot.
        for (let index = 0; index < count; index += 1) {
            const angle = random() * Math.PI * 2
            const radius = 30 + Math.pow(random(), 0.8) * 130
            const x = Math.cos(angle) * radius
            const z = -15 + Math.sin(angle) * radius
            const width = 9 + random() * 16
            const depth = 9 + random() * 16
            const reach = THREE.MathUtils.smoothstep(radius, 45, 140)
            const top = -38 + random() * 26 + Math.pow(random(), 2.2) * 80 * reach
            const height = top + 120
            // Keep clear of the near neighbours.
            if (NEIGHBOURS.some(({ position }) => Math.hypot(position[0] - x, position[2] - z) < 16)) continue
            const rotation = [0, Math.round(random() * 3) * 0.1, 0]
            const before = lists.map(list => list.length)
            towers.push({ position: [x, top - height / 2, z], scale: [width, height, depth], rotation })
            // (Parapets on the nearer roofs only: further off they are lost in the haze.)
            const near = radius < 85
            if (near) parapets.push({ position: [x, top, z], scale: [width, 1, depth], rotation })
            // A setback storey or two (same centre, so the same facade), then
            // plant rooms and a stair bulkhead on the roof.
            let roof = top
            if (random() < 0.45) {
                const rise = 8 + random() * 9
                const plan = [width * (0.55 + random() * 0.25), depth * (0.55 + random() * 0.25)]
                towers.push({ position: [x, roof + rise / 2, z], scale: [plan[0], rise, plan[1]], rotation })
                if (near) parapets.push({ position: [x, roof + rise, z], scale: [plan[0], 1, plan[1]], rotation })
                roof += rise
            }
            const turn = new THREE.Vector2()
            for (let box = 0, boxes = 1 + Math.floor(random() * 3); box < boxes; box += 1) {
                const [bw, bh, bd] = [1.5 + random() * 3, 1.4 + random() * 2.6, 1.5 + random() * 3]
                turn.set((random() - 0.5) * width * 0.35, (random() - 0.5) * depth * 0.35).rotateAround(new THREE.Vector2(), -rotation[1])
                towers.push({ position: [x + turn.x, roof + bh / 2, z + turn.y], scale: [bw, bh, bd], rotation })
            }
            // A timber water tank on stilts, or a radio mast, on some roofs.
            const spot = new THREE.Vector2((random() - 0.5) * width * 0.5, (random() - 0.5) * depth * 0.5).rotateAround(new THREE.Vector2(), -rotation[1])
            if (random() < 0.35) (radius < 62 ? tanks : farTanks).push({ position: [x + spot.x, roof, z + spot.y], scale: 1.4 + random() * 1.2, rotation })
            else if (random() < 0.3) masts.push({ position: [x - spot.x, roof, z - spot.y], scale: [1, 0.7 + random() * 0.9, 1], rotation: [0, random() * 3, 0] })
            if (roof > 18 && random() < 0.6) beacons.push([x, roof + 1.5, z])
            // Nothing stands in the expressway's way: the building goes whole, with all that is on its roof.
            if (inTheRoad(z, depth + width * 0.3, roof + 5)) lists.forEach((list, index) => { list.length = before[index] })
        }
        for (const { position, size } of NEIGHBOURS) {
            towers.push({ position, scale: size })
            beacons.push([position[0], position[1] + size[1] / 2 + 1.2, position[2]])
        }
        return { towers, beacons, tanks, farTanks, masts, parapets }
    }, [quality])
    // Towers without their floors (always far underground).
    const box = useMemo(() => {
        const result = new THREE.BoxGeometry(1, 1, 1)
        result.setIndex([...result.index.array.slice(0, 18), ...result.index.array.slice(24)])
        return result
    }, [])
    const props = useMemo(() => prebuilt('roof-city-props', cityProps), [])
    const propMaterial = useMemo(() => new THREE.ShaderMaterial({ uniforms: material.uniforms, vertexShader: CITY_PROP_VERTEX, fragmentShader: CITY_PROP,
        vertexColors: true, fog: false }), [material])
    useLayoutEffect(() => () => { Object.values(props).forEach(geometry => geometry.dispose()); propMaterial.dispose() }, [props, propMaterial])
    // The beacons blink, each in its own time; the neighbours' signs glow.
    const glows = useMemo(() => ({
        beacons: beacons.map((position, index) => ({ position, color: '#ff2a2a', size: 3, phase: index * 1.7 })),
        signs: NEIGHBOURS.map(({ position, size, sign }) => {
            const [x, y, z] = signCentre(position, size, sign)
            return { position: [x + sign.face[0] * 1.2, y, z + sign.face[1] * 1.2], color: sign.colour, size: Math.max(...sign.size) * 1.9, opacity: 0.4, softness: 2 }
        }),
    }), [beacons])
    return <group>
        <Instances geometry={box} material={material} items={towers} />
        <Instances geometry={props.tank} material={propMaterial} items={tanks} />
        <Instances geometry={props.farTank} material={propMaterial} items={farTanks} />
        <Instances geometry={props.mast} material={propMaterial} items={masts} />
        <Instances geometry={props.parapet} material={propMaterial} items={parapets} />
        {SEASON.festive && <Instances geometry={props.fir} material={propMaterial} items={GREAT_FIR} />}
        <Expressway uniforms={material.uniforms} fragment={CITY_PROP} quality={quality} />
        <Searchlights life={life} />
        <GlowSprites items={glows.beacons} map={beaconMap()} renderOrder={0} />
        <GlowSprites items={glows.signs} />
        {NEIGHBOURS.map(({ position, size, sign }) => <NeighbourSign key={sign.text} position={position} size={size} sign={sign} />)}
    </group>
}

// Where a neighbour's sign hangs: off its tower's face, below the top.
function signCentre(position, size, { face: [fx, fz], at, size: [, height] }) {
    return [position[0] + fx * (size[0] / 2 + 0.6) + at[2] * fz, Math.min(at[1], position[1] + size[1] / 2 - height / 2 - 0.8), position[2] + fz * (size[2] / 2 + 0.6) + at[2] * fx]
}

// The neighbours' sign boxes: one painted sheet-steel material for them all.
let signBoxMaterial = null
const signBox = () => (signBoxMaterial ??= detailed('paint', { color: '#0b0910', roughness: 0.6, metalness: 0.4 }))

function NeighbourSign({ position, size, sign }) {
    const letters = useMemo(() => ({ lines: [{ text: sign.text, height: sign.letter, colour: sign.colour, vertical: sign.vertical }],
        border: { width: sign.size[0] - 0.35, height: sign.size[1] - 0.35, colour: sign.colour }, tube: 0.125, stand: 0.2, faults: sign.faults, seed: sign.text.length + sign.letter }), [sign])
    const centre = signCentre(position, size, sign)
    const rotationY = Math.atan2(...sign.face)
    return <group position={centre} rotation={[0, rotationY, 0]}>
        {/* The sign's box, bridging back to the tower's face. */}
        <mesh material={signBox()} position={[0, 0, -0.32]}><boxGeometry args={[sign.size[0] + 0.3, sign.size[1] + 0.3, 0.6]} /></mesh>
        <mesh position={[0, 0, 0.01]}><planeGeometry args={sign.size} /><meshBasicMaterial color="#0a0610" /></mesh>
        <NeonSign sign={letters} position={[0, 0, 0.02]} spill={0.7} />
    </group>
}

let beaconTexture = null
function beaconMap() {
    if (beaconTexture) return beaconTexture
    beaconTexture = paintedTexture('roof-beacon', 64, (context, size) => {
        const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
        gradient.addColorStop(0, 'rgba(255,255,255,1)')
        gradient.addColorStop(0.2, 'rgba(255,255,255,0.6)')
        gradient.addColorStop(1, 'rgba(255,255,255,0)')
        context.fillStyle = gradient
        context.fillRect(0, 0, size, size)
    }, { color: false })
    beaconTexture.wrapS = beaconTexture.wrapT = THREE.ClampToEdgeWrapping
    return beaconTexture
}

// ------------------------------------------------------------------- props

// The billboard's tubes, three circuits: along the top, down the sides, along the bottom.
const FRAME = [12.6, 7.4]
const [TUBE_X, TUBE_Y] = [FRAME[0] / 2 + 0.06, FRAME[1] / 2 + 0.06]
const billboardTube = (runs, seed) => ({ runs, tube: 0.05, stand: 0.1, seed })
const TUBES = {
    top: billboardTube([{ points: [[-TUBE_X, TUBE_Y], [-0.05, TUBE_Y]], colour: '#ff3aa6' }, { points: [[0.05, TUBE_Y], [TUBE_X, TUBE_Y]], colour: '#ff3aa6' }], 1),
    bottom: billboardTube([{ points: [[-TUBE_X, -TUBE_Y], [-0.05, -TUBE_Y]], colour: '#ff3aa6' }, { points: [[0.05, -TUBE_Y], [TUBE_X, -TUBE_Y]], colour: '#ff3aa6', fault: true }], 2),
    sides: billboardTube([-1, 1].map(side => ({ points: [[side * TUBE_X, -TUBE_Y + 0.12], [side * TUBE_X, TUBE_Y - 0.12]], colour: '#2fd6ff' })), 3),
}

function Billboard({ screen, photo, portal, grid, wet }) {
    const steel = useMemo(() => detailed('paint', { color: '#3b3e44', metalness: 0.85, roughness: 0.32, envMap: neonEnvironment(), envMapIntensity: 1.2 },
        { stain: ['#4e3022', 0.35] }), [])
    // With its lamps out the board falls dim, though the photo still shows.
    const board = useRef(null)
    usePowered(grid, NEON.lamps, level => {
        const uniforms = board.current?.children[0]?.material.uniforms
        if (uniforms) uniforms.brightness.value = 1.12 * (0.3 + 0.7 * level)
        wet.level = 0.3 + 0.7 * level
    })
    const [x, y, z] = screen.position
    const { width, height } = screen
    const frameW = 12.6
    const frameH = 7.4
    const legHeight = y - frameH / 2
    const braces = useMemo(() => {
        const items = []
        // X-bracing between the legs, under the board.
        const span = Math.hypot(9, legHeight)
        items.push({ position: [0, legHeight / 2, 0.2], rotation: [0, 0, Math.atan2(9, legHeight)], scale: [1, span, 1] })
        items.push({ position: [0, legHeight / 2, 0.2], rotation: [0, 0, -Math.atan2(9, legHeight)], scale: [1, span, 1] })
        // Back framing behind the board.
        for (const px of [-4.5, -1.5, 1.5, 4.5]) items.push({ position: [px, y, -0.45], scale: [1.6, frameH, 1.6] })
        for (const py of [-2.4, 0, 2.4]) items.push({ position: [0, y + py, -0.45], rotation: [0, 0, Math.PI / 2], scale: [1.6, frameW, 1.6] })
        return items
    }, [legHeight, y])
    const strut = useMemo(() => new THREE.BoxGeometry(0.12, 1, 0.12), [])
    // Legs, bracing, catwalk, the board's back and the lamps on their arms: one draw.
    const steelwork = useMemo(() => {
        const unit = BOX
        const arm = new THREE.CylinderGeometry(0.03, 0.03, 1.2, 6)
        const lampY = y - frameH / 2 - 0.1
        return [[steel, [
            ...[-4.5, 4.5].map(px => ({ geometry: unit, position: [px, legHeight / 2, 0.2], scale: [0.5, legHeight, 0.5] })),
            ...braces.map(item => ({ ...item, geometry: strut })),
            { geometry: unit, position: [0, y - frameH / 2 - 0.4, 0.2], scale: [frameW + 0.4, 0.2, 0.3] },
            { geometry: unit, position: [0, y - frameH / 2 - 0.15, 0.9], scale: [frameW, 0.06, 1.2] },
            { geometry: unit, position: [0, y, -0.15], scale: [frameW + 0.3, frameH + 0.3, 0.3] },
            ...[-4.5, -1.5, 1.5, 4.5].flatMap(px => [{ geometry: arm, position: [px, lampY, 0.9], rotation: [Math.PI / 2, 0, 0] },
                { geometry: unit, position: [px, lampY, 1.5], rotation: [-0.6, 0, 0], scale: [0.4, 0.2, 0.3] }]),
        ], { cull: false }]]
    }, [steel, braces, strut, legHeight, y])
    // The tubes' and lamps' halos, and the board's own glow, on their circuits.
    const glows = useMemo(() => [
        { order: NEON.top, position: [0, y + frameH / 2, -0.35], color: '#ff4fb4', size: 10, opacity: 0.35 },
        { order: NEON.bottom, position: [0, y - frameH / 2, -0.35], color: '#ff4fb4', size: 10, opacity: 0.35 },
        ...[-1, 1].map(side => ({ order: NEON.sides, position: [side * frameW / 2, y, -0.35], color: '#3fe0ff', size: 7, opacity: 0.4 })),
        ...[-4.5, -1.5, 1.5, 4.5].map(px => ({ order: NEON.lamps, position: [px, y - frameH / 2 - 0.12, 1.5], color: '#fff3d8', size: 0.9, opacity: 0.8 })),
        { order: NEON.lamps, position: [0, y, -0.35], color: photo?.tint ?? '#ffffff', size: 20, opacity: 0.14, softness: 2.4 },
    ], [y, photo?.tint])
    return <group position={[x, 0, z]}>
        {/* Legs, cross-bracing and catwalk. */}
        <Batched name="billboard-steel" batches={steelwork} />
        <BillboardExtras legHeight={legHeight} frameW={frameW} env={neonEnvironment()} />
        <mesh position={[0, y, 0.005]}><planeGeometry args={[frameW, frameH]} /><meshBasicMaterial color="#05050a" /></mesh>
        <group ref={board} position={[0, y, 0.02]}>
            <PhotoScreen photo={photo} width={width} height={height} portal={portal} effect={{ brightness: 1.12, vignette: 0.12 }} />
        </group>
        {/* Neon tubes around the frame. */}
        <NeonSign sign={TUBES.top} position={[0, y, 0]} grid={grid} order={NEON.top} />
        <NeonSign sign={TUBES.bottom} position={[0, y, 0]} grid={grid} order={NEON.bottom} />
        <NeonSign sign={TUBES.sides} position={[0, y, 0]} grid={grid} order={NEON.sides} />
        {/* The tubes' halos sit just behind the board, so they glow round
            its edges without washing over the photo. */}
        <GlowSprites items={glows} grid={grid} />
    </group>
}

// Kicking a unit: a thud, a shudder, and the fan spins up hard, flinging the
// rain off its blades, then winds back down. With the breaker off the fans
// coast to a stop (a kick still sets one turning).
// Swept, twisted blades: coarse at the hub, fine toward the tip.
function fanBlades(radius) {
    const [count, across, along] = [5, 3, 5]
    const position = []
    const index = []
    for (let blade = 0; blade < count; blade += 1) for (let row = 0; row <= along; row += 1) {
        const v = row / along
        const r = THREE.MathUtils.lerp(0.1, radius * 0.93, v)
        const pitch = THREE.MathUtils.lerp(0.85, 0.36, v)
        const chord = 0.2 + 0.16 * Math.sin(Math.PI * Math.min(1, v * 0.8 + 0.15))
        const middle = blade / count * Math.PI * 2 + 0.38 * v * v
        for (let column = 0; column <= across; column += 1) {
            const c = (column / across - 0.5) * chord
            const angle = middle + c * Math.cos(pitch) / Math.max(r, 0.16)
            position.push(Math.cos(angle) * r, c * Math.sin(pitch) - 0.02 * Math.cos(column / across * Math.PI * 2), Math.sin(angle) * r)
        }
    }
    const wide = across + 1
    for (let blade = 0; blade < count; blade += 1) for (let row = 0; row < along; row += 1) for (let column = 0; column < across; column += 1) {
        const a = (blade * (along + 1) + row) * wide + column
        index.push(a, a + wide, a + 1, a + 1, a + wide, a + wide + 1)
    }
    // Both faces, each smooth with its own normals.
    const sheet = new THREE.BufferGeometry()
    sheet.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    sheet.setIndex(index)
    sheet.computeVertexNormals()
    const under = sheet.clone()
    under.setIndex(index.map((_, at) => index[at - at % 3 + [0, 2, 1][at % 3]]))
    under.computeVertexNormals()
    const both = mergeGeometries([sheet, under])
    sheet.dispose()
    under.dispose()
    return both
}
// What a kick knocks off the lid: the snow on it, the leaves or petals blown onto it, a season's dust.
const KNOCKED = { winter: ['#f4f8ff', null, 110], autumn: ['#e87a1c', '#b8301c', 46], spring: ['#ffc0d4', '#ffe4ec', 60], summer: ['#b8a488', '#d8c8a8', 40] }[SEASON.season]
const LID_SPREAD = [1.35, 0.06, 0.95]
function Hvac({ obstacle, grid, scope, active, id }) {
    const [x, , z] = obstacle.position
    const [width, , depth] = obstacle.size
    const top = useMemo(() => [x, 1.6, z], [x, z])
    const speed = useRef(FAN_SPEED)
    const kicked = useRef(-Infinity)
    const body = useRef(null)
    const knocked = useRef(null)
    useMuseumProp({
        id: `rooftop-fan-${id}`, scope, active, radius: Math.max(width, depth) * 0.45, position: [x, 1.0, z],
        label: 'Kick the fan',
        onUse: () => {
            if (seconds() - kicked.current < 0.6) return false
            kicked.current = seconds()
            knocked.current?.fire()
            speed.current = Math.min(speed.current + 26, 40)
            playMuseumSound('thud', { at: [x, 0.5, z] })
            playMuseumSound('whoosh', { at: top, volume: 0.6 })
        },
    })
    const shell = useMemo(() => withRelief(louvreTexture(), { strength: 2.2, roughness: [0.6, 0.3] }, { metalness: 0.6, envMap: neonEnvironment(), envMapIntensity: 1 }), [])
    const dark = useMemo(() => detailed('paint', { color: '#1a1b1d', roughness: 0.6 }), [])
    const blade = useMemo(() => detailed('galvanised', { color: '#9ea3a8', metalness: 0.8, roughness: 0.3, envMap: neonEnvironment(), envMapIntensity: 1 }, { tile: 0.5 }), [])
    const lid = useMemo(() => withRelief(lidTexture(), { strength: 1.2, roughness: [0.75, 0.4] }, { metalness: 0.5, envMap: neonEnvironment(), envMapIntensity: 0.7 }), [])
    const fan = useRef(null)
    const started = useRef(-Infinity)
    const called = useRef(true)
    useFrame(({ clock }, delta) => {
        const step = Math.min(delta, 0.05)
        const calling = grid.live && cooling(id === 'a' ? 0 : 1, clock.elapsedTime)
        // The contactor drops in with a clunk that shakes the casing.
        if (calling && !called.current && speed.current < 4) started.current = seconds()
        called.current = calling
        // Hauled up to speed, then left to coast a long while on its own weight; the last turns drag and stop.
        const goal = calling ? FAN_SPEED : 0
        speed.current += (goal - speed.current) * Math.min(1, step * (calling ? 0.75 : 0.28))
        if (!calling && speed.current < 0.35) speed.current = Math.max(0, speed.current - step * 0.12)
        if (fan.current) fan.current.rotation.y += step * speed.current
        // A shudder for half a second after the kick.
        const since = seconds() - kicked.current
        if (body.current) {
            const shake = since < 1.1 ? (1 - since / 1.1) ** 2 : 0
            const start = seconds() - started.current
            const lurch = start < 0.7 ? (1 - start / 0.7) ** 2 : 0
            // A faint shiver while the fan passes through the speed the casing hums at.
            const hum = Math.exp(-((speed.current - 4.6) ** 2) * 0.9)
            const t = clock.elapsedTime
            body.current.position.x = (shake ? Math.sin(since * 52) * 0.05 * shake : 0) + (lurch ? Math.sin(start * 48) * 0.007 * lurch : 0) + 0.0016 * hum * Math.sin(t * 88)
            body.current.rotation.z = shake ? Math.sin(since * 39 + 1) * 0.032 * shake : 0
            body.current.rotation.y = lurch ? -Math.sin(start * 30) * 0.006 * lurch : 0
        }
    })
    const radius = Math.min(width, depth) * 0.38
    const pilot = useMemo(() => [{ order: NEON.hut, position: [width / 2 + 0.02, 1.25, depth / 2 - 0.3], color: '#4dff7a', size: 0.35, opacity: 0.9 }], [width, depth])
    // The rails, the shroud's floor and the hub in one mesh; the four blades in another.
    const parts = useMemo(() => {
        const built = partsBuilder()
        for (const side of [-1, 1]) built.add('dark', box(width + 0.2, 0.1, 0.18), [0, 0.05, side * (depth / 2 - 0.15)])
        built.add('dark', new THREE.CircleGeometry(radius + 0.05, 28), [0, 1.565, 0], [-Math.PI / 2, 0, 0])
        // The coil below glimpsed as rings, the motor on its three struts.
        for (const share of [0.45, 0.62, 0.79, 0.96]) built.add('coil', new THREE.RingGeometry(radius * share - 0.012, radius * share, 28), [0, 1.568, 0], [-Math.PI / 2, 0, 0])
        for (let strut = 0; strut < 3; strut += 1) built.add('coil', box(radius, 0.014, 0.03), [Math.cos(strut * 2.094) * radius / 2, 1.574, Math.sin(strut * 2.094) * radius / 2], [0, -strut * 2.094, 0])
        const blades = fanBlades(radius)
        built.add('blades', blades, [0, 0, 0])
        blades.dispose()
        built.add('blades', new THREE.CylinderGeometry(0.07, 0.11, 0.07, 14), [0, 0.02, 0])
        built.add('blades', box(0.05, 0.012, 0.16), [0, 0.06, 0])
        return built.build()
    }, [width, depth, radius])
    useLayoutEffect(() => () => Object.values(parts).forEach(geometry => geometry.dispose()), [parts])
    return <group name={`hvac-${id}`} position={[x, 0, z]} rotation={[0, obstacle.rotationY, 0]}>
        <PropBurst ref={knocked} at={[0, 1.66, 0]} kind="snow" count={KNOCKED[2]} spread={LID_SPREAD} reach={0.9} size={SEASON.leaves ? 1.9 : 1.2} color={KNOCKED[0]} colorB={KNOCKED[1]} />
        <group ref={body}>
        <HvacDetails width={width} depth={depth} radius={radius} env={neonEnvironment()} />
        <mesh material={shell} position={[0, 0.8, 0]}><boxGeometry args={[width, 1.4, depth]} /></mesh>
        {/* Rails it stands on, a top lid and the fan in its shroud. */}
        <mesh material={dark} geometry={parts.dark} />
        <mesh material={lid} position={[0, 1.53, 0]}><boxGeometry args={[width + 0.06, 0.06, depth + 0.06]} /></mesh>
        <mesh material={blade} position={[0, 1.62, 0]}><cylinderGeometry args={[radius + 0.06, radius + 0.06, 0.14, 28, 1, true]} /></mesh>
        <mesh material={blade} geometry={parts.coil} />
        <mesh ref={fan} material={blade} geometry={parts.blades} position={[0, 1.635, 0]} />
        <GlowSprites grid={grid} items={pilot} />
        <group position={[0, 1.62, 0]}><Spray startRef={kicked} count={64} radius={radius * 0.9} spread={2.4} lift={2.4} size={0.07} floorY={-1.6} seed={31} /></group>
    </group></group>
}

// Ducts along the left parapet into the hut, a pipe run along the right one,
// mushroom vents breathing steam, and a dish on a tripod.
function Services({ quality }) {
    // Galvanised ducts (spangle, white rust, rain runs), a red-oxide water
    // main flaking to rust, the yellow gas line, black rubber pipe stands.
    const galvanised = useMemo(() => detailed('galvanised', { color: '#8b9097', metalness: 0.85, roughness: 0.3, envMap: neonEnvironment(), envMapIntensity: 1.3 }), [])
    const pipe = useMemo(() => detailed('rust', { color: '#7d5a4a', metalness: 0.6, roughness: 0.4, envMap: neonEnvironment(), envMapIntensity: 1 }, { stain: ['#5a2c18', 0.5] }), [])
    const yellow = useMemo(() => detailed('paint', { color: '#c8a42a', metalness: 0.5, roughness: 0.45, envMap: neonEnvironment(), envMapIntensity: 1 }, { tile: 0.8 }), [])
    const dark = useMemo(() => detailed('rubber', { color: '#1d1e22', roughness: 0.7 }), [])
    const unit = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const tube = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 14), [])
    const parts = useMemo(() => {
        const duct = [{ position: [-12.2, 0.85, -16.5], scale: [0.7, 0.6, 19] }, { position: [-11.45, 0.85, -7.3], scale: [0.8, 0.6, 0.7] }]
        const seams = []
        for (let z = -7.5; z > -26; z -= 1.2) seams.push({ position: [-12.2, 0.85, z], scale: [0.76, 0.66, 0.05] })
        const stands = []
        for (let z = -8; z > -26; z -= 2.4) stands.push({ position: [-12.2, 0.27, z], scale: [0.9, 0.54, 0.12] })
        const pipes = [{ position: [12.35, 0.42, -14.5], rotation: [Math.PI / 2, 0, 0], scale: [0.13, 25, 0.13] }]
        const gas = [{ position: [12.7, 0.38, -14.5], rotation: [Math.PI / 2, 0, 0], scale: [0.07, 25, 0.07] }]
        const pipeStands = []
        for (let z = -3; z > -27; z -= 2.5) pipeStands.push({ position: [12.5, 0.14, z], scale: [0.7, 0.28, 0.14] })
        // Flanged joints every few metres, and a steel saddle under the pipes on each stand.
        const flanges = []
        const gasFlanges = []
        for (let z = -3.8; z > -26.5; z -= 3.1) {
            flanges.push({ position: [12.35, 0.42, z], rotation: [Math.PI / 2, 0, 0], scale: [0.19, 0.05, 0.19] })
            gasFlanges.push({ position: [12.7, 0.38, z - 1.2], rotation: [Math.PI / 2, 0, 0], scale: [0.11, 0.035, 0.11] })
        }
        const straps = []
        for (let z = -3; z > -27; z -= 2.5) straps.push({ position: [12.5, 0.29, z], scale: [0.72, 0.02, 0.06] })
        const vents = [[-4.6, -10.6], [4.8, -5.6], [-6.4, -22]]
        return { duct, seams, stands, pipes, gas, pipeStands, vents, flanges, gasFlanges, straps }
    }, [])
    return <group>
        <Instances geometry={unit} material={galvanised} items={parts.duct} />
        <Instances geometry={unit} material={dark} items={parts.seams} />
        <Instances geometry={unit} material={dark} items={[...parts.stands, ...parts.pipeStands]} />
        <Instances geometry={tube} material={pipe} items={[...parts.pipes, ...parts.flanges]} />
        <Instances geometry={tube} material={yellow} items={[...parts.gas, ...parts.gasFlanges]} />
        <Instances geometry={unit} material={galvanised} items={parts.straps} />
        <RoofVents positions={parts.vents} env={neonEnvironment()} />
        {parts.vents.map(([x, z], index) => index !== 1 && <Particles key={index} kind="ember" wind={0.9} count={quality === 'high' ? 70 : 30} low={[x - 0.3, 0.9, z - 0.3]}
            high={[x + 0.3, 4.6, z + 0.3]} size={0.75} speed={0.22} color="#6a5a78" opacity={0.28} additive={false} seed={9 + index} />)}
        <SatelliteDish position={[-10.6, 0, -25.4]} rotationY={0.6} env={neonEnvironment()} />
    </group>
}

// A sheltered corner to sit and watch: loungers, a table, planters, and
// warm bulbs strung between four poles.
const LOUNGE = { poles: [[6.8, -19], [11.2, -19], [11.2, -25.2], [6.8, -25.2]], chairs: [[7.9, -21.2], [10.1, -21.2]], table: [9, -23.4],
    planters: [[11.2, -22.1], [6.8, -22.1]] }
const LOUNGE_STRINGS = LOUNGE.poles.map((a, index) => {
    const b = LOUNGE.poles[(index + 1) % LOUNGE.poles.length]
    return { from: [a[0], 2.8, a[1]], to: [b[0], 2.8, b[1]], sag: 0.48, bulbs: 7, colours: ['#ffcf8a', '#ffcf8a', '#ffc070'], size: 0.045 }
})
function Lounge({ grid }) {
    // The lantern's candle gutters in the breeze.
    const flame = useRef(null)
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        const t = clock.elapsedTime
        const gust = reduced ? 1 : 0.86 + 0.07 * Math.sin(t * 9.7) + 0.05 * Math.sin(t * 23.1 + Math.sin(t * 3.3)) - 0.22 * Math.max(0, Math.sin(t * 0.83)) ** 14
        flame.current?.color.setRGB(gust, 0.63 * gust * gust, 0.27 * gust * gust * gust)
    })
    const [tx, tz] = LOUNGE.table
    // The lantern's glow (on batteries), and the lit lounge's warm haze on the breaker's circuit.
    const glows = useMemo(() => [{ position: [tx, 0.65, tz], color: '#ffb060', size: 1.8, opacity: 0.7 },
        { order: NEON.lounge, position: [tx, 1.6, tz + 1], color: '#ffb870', size: 7, opacity: 0.12, softness: 2.4 }], [tx, tz])
    return <group name="lounge">
        <LoungeFurniture chairs={LOUNGE.chairs} table={LOUNGE.table} planters={LOUNGE.planters} env={neonEnvironment()} />
        <LoungePoles poles={LOUNGE.poles} env={neonEnvironment()} />
        <LightStrings name="lounge-wire" strands={LOUNGE_STRINGS} halo={0.7} grid={grid} order={NEON.lounge} wind={1.25} />
        {/* A lantern on the table (on batteries: it stays lit when the breaker is off). */}
        <mesh position={[tx, 0.61, tz]}><cylinderGeometry args={[0.075, 0.075, 0.23, 12]} /><meshBasicMaterial ref={flame} color="#ffcf8a" toneMapped={false} /></mesh>
        <GlowSprites grid={grid} items={glows} />
    </group>
}

// A pyramid skylight over the stairwell below, warm light glowing up through it.
const SKYLIGHT = [3.4, -11]
// What shows through it: the stairs turning down round a lamplit landing.
const stairwellTexture = () => paintedTexture('roof-stairwell', 256, (context, size, random) => {
    const wall = context.createRadialGradient(size * 0.62, size * 0.5, 8, size * 0.5, size * 0.5, size * 0.75)
    wall.addColorStop(0, '#ffe9c0')
    wall.addColorStop(0.35, '#f0b56c')
    wall.addColorStop(1, '#6a3c1c')
    context.fillStyle = wall
    context.fillRect(0, 0, size, size)
    // Treads down the left and along the far side, each deeper in shade.
    for (let step = 0; step < 9; step += 1) {
        const y = size * (0.1 + step * 0.085)
        context.fillStyle = `rgba(${70 + step * 14},${44 + step * 9},${26 + step * 6},0.9)`
        context.fillRect(size * 0.06, y, size * 0.34, size * 0.06)
        context.fillStyle = 'rgba(255,226,170,0.7)'
        context.fillRect(size * 0.06, y, size * 0.34, 2.5)
    }
    for (let step = 0; step < 6; step += 1) {
        const x = size * (0.44 + step * 0.085)
        context.fillStyle = `rgba(${150 - step * 14},${98 - step * 10},${56 - step * 6},0.9)`
        context.fillRect(x, size * 0.72, size * 0.06, size * 0.22)
        context.fillStyle = 'rgba(255,226,170,0.55)'
        context.fillRect(x, size * 0.72, 2.5, size * 0.22)
    }
    context.strokeStyle = '#3a2214'
    context.lineWidth = 5
    context.beginPath(); context.moveTo(size * 0.43, size * 0.06); context.lineTo(size * 0.43, size * 0.69); context.lineTo(size * 0.96, size * 0.69); context.stroke()
    const lamp = context.createRadialGradient(size * 0.7, size * 0.36, 2, size * 0.7, size * 0.36, size * 0.17)
    lamp.addColorStop(0, '#fffdf2')
    lamp.addColorStop(0.3, 'rgba(255,240,200,0.9)')
    lamp.addColorStop(1, 'rgba(255,214,140,0)')
    context.fillStyle = lamp
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 400; index += 1) {
        context.fillStyle = `rgba(40,20,8,${random() * 0.09})`
        context.fillRect(random() * size, random() * size, 2, 2)
    }
}, { repeat: [1, 1] })
function Skylight({ position }) {
    const frame = useMemo(() => detailed('steel', { color: '#5c636b', metalness: 0.7, roughness: 0.42, envMap: neonEnvironment(), envMapIntensity: 1 }, { tile: 0.5 }), [])
    const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#a8bccb', metalness: 0.15, roughness: 0.04, transparent: true, opacity: 0.38,
        depthWrite: false, envMap: neonEnvironment(), envMapIntensity: 1.8 }), [])
    const below = useMemo(() => new THREE.MeshBasicMaterial({ map: stairwellTexture(), color: '#ffe3bd', toneMapped: false }), [])
    // Four triangular panes on a rectangular curb, meeting at the apex.
    const [w, d, base, apex] = [0.86, 0.67, 0.44, 0.84]
    const panes = useMemo(() => {
        const corners = { a: [-w, base, -d], b: [w, base, -d], c: [w, base, d], e: [-w, base, d], t: [0, apex, 0] }
        const faces = [['e', 'c', 't'], ['c', 'b', 't'], ['b', 'a', 't'], ['a', 'e', 't']]
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap(face => face.flatMap(key => corners[key])), 3))
        geometry.computeVertexNormals()
        return geometry
    }, [w, d, base, apex])
    useLayoutEffect(() => () => panes.dispose(), [panes])
    // Metal frame: hip ribs to the apex, a sill round the curb and a glazing bar across each pane.
    const bars = useMemo(() => {
        const between = (from, to, thickness = 0.04) => {
            const a = new THREE.Vector3(...from)
            const b = new THREE.Vector3(...to)
            const direction = b.clone().sub(a)
            const euler = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize()))
            return { position: a.clone().add(b).multiplyScalar(0.5).toArray(), rotation: [euler.x, euler.y, euler.z], scale: [thickness, direction.length(), thickness] }
        }
        const mid = (base + apex) / 2
        return [
            ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => between([sx * w, base, sz * d], [0, apex, 0], 0.045)),
            between([-w, base, -d], [w, base, -d], 0.06), between([-w, base, d], [w, base, d], 0.06),
            between([-w, base, -d], [-w, base, d], 0.06), between([w, base, -d], [w, base, d], 0.06),
            between([-w / 2, mid, d / 2], [w / 2, mid, d / 2]), between([-w / 2, mid, -d / 2], [w / 2, mid, -d / 2]),
            between([w / 2, mid, -d / 2], [w / 2, mid, d / 2]), between([-w / 2, mid, -d / 2], [-w / 2, mid, d / 2]),
        ]
    }, [w, d, base, apex])
    const bar = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const [x, z] = position
    return <group position={[x, 0, z]}>
        <SkylightCurb w={0.95} d={0.75} h={0.42} env={neonEnvironment()} />
        {/* The lit stairwell below, seen through the glass. */}
        <mesh material={below} position={[0, base + 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[1.7, 1.34]} /></mesh>
        <mesh geometry={panes} material={glass} renderOrder={2} />
        <Instances geometry={bar} material={frame} items={bars} />
        <Glow position={[0, 0.75, 0]} color="#ffb86a" size={3.4} opacity={0.32} softness={2.4} />
    </group>
}

// A worn helipad marking painted on the roof.
function Helipad() {
    const texture = useMemo(() => signTexture('roof-helipad', 512, 512, (context, width) => {
        context.clearRect(0, 0, width, width)
        context.strokeStyle = 'rgba(224,190,70,0.85)'
        context.lineWidth = 22
        context.beginPath(); context.arc(width / 2, width / 2, width / 2 - 20, 0, Math.PI * 2); context.stroke()
        context.fillStyle = 'rgba(232,228,214,0.8)'
        context.fillRect(150, 130, 50, 252)
        context.fillRect(312, 130, 50, 252)
        context.fillRect(150, 232, 212, 48)
        // Scuffed by years of boots and rain.
        context.globalCompositeOperation = 'destination-out'
        const random = seeded(19)
        for (let index = 0; index < 2600; index += 1) {
            context.fillStyle = `rgba(0,0,0,${0.2 + random() * 0.8})`
            const size = 1 + random() * 5
            context.fillRect(random() * width, random() * width, size, size)
        }
        context.globalCompositeOperation = 'source-over'
    }), [])
    return <mesh position={[0, 0.008, -15.6]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[5.6, 5.6]} />
        <meshStandardMaterial map={texture} transparent depthWrite={false} roughness={0.55} metalness={0.1} envMap={neonEnvironment()} envMapIntensity={0.6}
            polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-4} />
    </mesh>
}

// Low puddles: dark mirrors of the neon city.
const PUDDLES = [
    { x: -2.4, z: -8.4, rx: 1.8, rz: 1.0, angle: 0.3 }, { x: 1.9, z: -13.4, rx: 1.3, rz: 0.75, angle: -0.4 },
    { x: -1.2, z: -16.2, rx: 2.4, rz: 1.2, angle: 0.1 }, { x: 4.6, z: -19.8, rx: 1.2, rz: 0.7, angle: 0.5 },
    { x: -4.8, z: -14.6, rx: 1.0, rz: 0.6, angle: -0.2 }, { x: 0.8, z: -22.4, rx: 2.0, rz: 1.0, angle: 0.05 },
    { x: -7.6, z: -11.8, rx: 1.3, rz: 0.8, angle: 0.7 }, { x: 6.2, z: -3.8, rx: 1.1, rz: 0.7, angle: -0.6 },
    { x: -3.6, z: -25.0, rx: 1.4, rz: 0.8, angle: 0.2 },
]
// The signs the wet roof mirrors: LIVE on the parapet, NOODLES on the hut, and the two brightest neighbours.
const MIRRORED = [{ position: [13.6, 1.96, -11], width: 2.4, height: 0.8, axis: 'x', colour: '#ff3d9a', power: 1.5 }, { position: [-7.1, 3.68, -6.8], width: 2.5, height: 0.8, axis: 'x', colour: '#ffa42a', power: 1.4 },
    { position: [-28.4, 7, -14], width: 3.4, height: 11, axis: 'x', colour: '#ff3d9a', power: 0.9 }, { position: [29.4, 9, -30], width: 10, height: 3, axis: 'x', colour: '#3fe0ff', power: 0.9 }]
const FRAME_COLOURS = ['#ff3aa6', '#2fd6ff']
function Puddles({ puddles, sky = null }) {
    const geometry = useMemo(() => {
        const random = seeded(4)
        const shape = new THREE.Shape()
        const steps = 30
        const wobble = Array.from({ length: 4 }, () => [random() * 6, 0.08 + random() * 0.1])
        for (let step = 0; step <= steps; step += 1) {
            const angle = step / steps * Math.PI * 2
            const r = 1 + wobble.reduce((sum, [phase, amount], octave) => sum + Math.sin(angle * (octave + 2) + phase) * amount, 0)
            const point = [Math.cos(angle) * r * 0.5, Math.sin(angle) * r * 0.5]
            if (step) shape.lineTo(...point); else shape.moveTo(...point)
        }
        const result = new THREE.ShapeGeometry(shape, 4)
        const position = result.getAttribute('position')
        const uv = result.getAttribute('uv')
        for (let index = 0; index < position.count; index += 1) uv.setXY(index, position.getX(index) / 1.4 + 0.5, position.getY(index) / 1.4 + 0.5)
        result.rotateX(-Math.PI / 2)
        return result
    }, [])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8f8aa8', roughness: 0.05, metalness: 1, envMap: neonEnvironment(), envMapIntensity: 0.8,
        alphaMap: puddleAlpha(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }), [])
    // On phones (no mirror laid over them) they take the day's sky themselves: what they reflect is painted for the night.
    useFrame(() => { if (sky) material.emissive.copy(sky.top).lerp(sky.horizon, 0.4).multiplyScalar(0.62 * sky.day) })
    const items = useMemo(() => puddles.map(({ x, z, rx, rz, angle }) => ({ position: [x, 0.01, z], rotation: [0, angle, 0], scale: [rx * 2, 1, rz * 2] })), [puddles])
    return <Instances geometry={geometry} material={material} items={items} />
}

// Rain striking the roof: rings spreading and fading in a scatter of cells,
// one quad over the whole floor.
const RIPPLE_FRAGMENT = /* glsl */`
uniform float time; uniform float level; varying vec2 vWorld;
${GLSL_NOISE}
void main() {
    float total = 0.0;
    for (int layer = 0; layer < 2; layer++) {
        float fl = float(layer);
        vec2 p = vWorld * (1.6 + fl * 0.7) + fl * 13.1;
        vec2 cell = floor(p);
        vec2 local = fract(p);
        float h = kitHash(vec3(cell, fl));
        vec2 centre = vec2(kitHash(vec3(cell, 4.0 + fl)), kitHash(vec3(cell, 8.0 + fl))) * 0.6 + 0.2;
        float life = fract(time * (0.7 + 0.5 * h) + h * 9.0);
        float r = length(local - centre);
        float ring = smoothstep(0.025, 0.0, abs(r - life * 0.32)) * (1.0 - life) * (1.0 - life);
        // Heavier rain: more cells ringing.
        total += ring * step(0.35 - 0.3 * min(level, 1.0), h);
    }
    gl_FragColor = vec4(vec3(0.75, 0.8, 1.0), total * 0.11 * (1.0 + 1.2 * level));
}`
function RainRipples({ width, length, life }) {
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, level: { value: 0 } },
        vertexShader: 'varying vec2 vWorld; void main(){ vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xz; gl_Position = projectionMatrix * viewMatrix * world; }',
        fragmentShader: RIPPLE_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
    }), [])
    useFrame(({ clock }) => {
        material.uniforms.time.value = clock.elapsedTime
        material.uniforms.level.value = life.rain
    })
    useLayoutEffect(() => () => material.dispose(), [material])
    return <mesh material={material} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, -length / 2]} renderOrder={3}>
        <planeGeometry args={[width, length]} />
    </mesh>
}

// The buzz of the roof's neon and the HVAC, heard as you walk up to them; it
// stops while the breaker is off. Its own component, so the breaker only
// re-renders this when the power goes and comes back.
function RoofHum({ grid, visible, hut, hvacs: [a, b], half }) {
    const [live, setLive] = useState(true)
    useFrame(() => { if (grid.live !== live) setLive(grid.live) })
    const active = visible && live
    useMuseumSoundEmitter('hum', [0, 3.1, -27], { reach: 11, active })
    useMuseumSoundEmitter('hum', [hut.position[0] + hut.size[0] / 2, 3.6, hut.position[2] - 0.6], { reach: 6, active })
    useMuseumSoundEmitter('hum', [(a.position[0] + b.position[0]) / 2, 1.4, (a.position[2] + b.position[2]) / 2], { reach: 7, active })
    useMuseumSoundEmitter('hum', [half + 0.2, 1.9, -11], { reach: 5, active })
    return null
}

// The room's own coloured lights are on the breaker's circuit too: the
// billboard's pink and cyan spots, the point lights standing in for the
// billboard lamps, the hut's sign, the lounge bulbs and the LIVE sign, and the
// neon's reflections on the wet roof (the theme's glowing floor pools). They
// are the shared room lights (ThemeLights and the floor decals), found in the
// room's scene and dimmed in step with the signs they belong to.
const POINT_CIRCUITS = [NEON.lamps, NEON.hut, NEON.lounge, NEON.live]
const SPOT_CIRCUITS = [NEON.top, NEON.sides]
function BlackoutLights({ grid, anchor }) {
    const lights = useRoomLights(anchor)
    // Each circuit's level as the breaker cycles (1 = lit), applied next frame.
    const power = useMemo(() => ({ levels: {}, dirty: false, pools: null }), [])
    usePowered(grid, NEON.top, value => { power.levels[NEON.top] = value; power.dirty = true })
    usePowered(grid, NEON.sides, value => { power.levels[NEON.sides] = value; power.dirty = true })
    usePowered(grid, NEON.lamps, value => { power.levels[NEON.lamps] = value; power.dirty = true })
    usePowered(grid, NEON.hut, value => { power.levels[NEON.hut] = value; power.dirty = true })
    usePowered(grid, NEON.lounge, value => { power.levels[NEON.lounge] = value; power.dirty = true })
    usePowered(grid, NEON.live, value => { power.levels[NEON.live] = value; power.dirty = true })
    useFrame(() => {
        const room = lights.current
        if (!power.dirty || !room) return
        power.dirty = false
        const level = order => power.levels[order] ?? 1
        room.spots.forEach((spot, index) => {
            const base = room.base.spots[index]
            if (base) spot.intensity = base.intensity * (0.04 + 0.96 * level(SPOT_CIRCUITS[index] ?? NEON.top))
        })
        room.points.forEach((point, index) => {
            const base = room.base.points[index]
            if (base && POINT_CIRCUITS[index] !== undefined) point.intensity = base.intensity * (0.04 + 0.96 * level(POINT_CIRCUITS[index]))
        })
        // The neon pools on the roof: pink follows the top tubes, cyan the sides.
        if (!power.pools && anchor.current) {
            let root = anchor.current
            while (root.parent && !root.isScene) root = root.parent
            root.traverse(object => {
                const attribute = object.isInstancedMesh && object.material?.defines?.DECAL_GLOW !== undefined && object.geometry.getAttribute('decalColor')
                if (attribute && !power.pools) power.pools = { attribute, base: Float32Array.from(attribute.array) }
            })
        }
        if (power.pools) {
            const { attribute, base } = power.pools
            for (let index = 0; index < attribute.count; index += 1) {
                const pink = base[index * 4] > base[index * 4 + 2]
                attribute.array[index * 4 + 3] = base[index * 4 + 3] * level(pink ? NEON.top : NEON.sides)
            }
            attribute.needsUpdate = true
        }
    })
    return null
}

export default function RooftopTheme({ world, theme, photo, quality, visible }) {
    const roof = useMemo(() => withRelief(roofTexture(), { strength: 1.5, roughness: [0.6, 0.42] },
        { metalness: 0.2, envMap: neonEnvironment(), envMapIntensity: 1.15 }), [])
    const concrete = useMemo(() => withRelief(concreteTexture(), { strength: 1.4, roughness: [0.92, 0.7] }, { envMap: neonEnvironment(), envMapIntensity: 0.5 }), [])
    // The parapets' galvanised coping.
    const cap = useMemo(() => detailed('galvanised', { color: '#8c9096', metalness: 0.8, roughness: 0.25, envMap: neonEnvironment(), envMapIntensity: 1.4 }), [])
    const staves = useMemo(() => withRelief(stavesTexture(), { strength: 2.4, roughness: [0.9, 0.55] }, { envMap: neonEnvironment(), envMapIntensity: 0.6 }), [])
    const half = theme.width / 2
    const [hvacA, hvacB] = [theme.obstacles[1], theme.obstacles[2]]
    const hut = theme.obstacles[3]
    // The roof's circuit: the breaker drives it, the neon and fans follow it.
    const grid = useMemo(() => createPowerGrid(), [])
    const puddles = useMemo(() => (quality === 'high' ? PUDDLES : PUDDLES.slice(0, 6)), [quality])
    const roofDetail = useMemo(() => new THREE.MeshStandardMaterial({ map: roofDetailTexture(PUDDLES), transparent: true, depthWrite: false, roughness: 0.7,
        metalness: 0.1, envMap: neonEnvironment(), envMapIntensity: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), [])
    // The time of day, the weather and the season (RooftopLife runs them):
    // `life` carries the levels to the city, the ripples and the wet roof.
    const season = useSeason()
    const life = useMemo(() => ({ day: 0, rain: 0, flash: 0, top: new THREE.Color(SKY.top), horizon: new THREE.Color(SKY.horizon), storm: new THREE.Color('#3a3f4c'), wet: { level: 1, rain: 0, signs: [1, 1, 1, 1], sky: new THREE.Color(0, 0, 0) } }), [])
    const winter = useMemo(() => season.snow ? rooftopWinter(theme, quality, PUDDLES) : null, [season, theme, quality])
    const dressed = useMemo(() => rooftopSeason(theme, quality), [theme, quality])
    // The year's end lights hang on the lounge's circuit: the breaker takes them too.
    const mains = useRef(1)
    usePowered(grid, NEON.lounge, level => { mains.current = level })
    const lampsByDay = useMemo(() => () => (1 - 0.6 * life.day) * mains.current, [life])
    const snowByDay = useMemo(() => () => 1 - 0.36 * life.day, [life])
    const sky = useRef(null)
    const anchor = useRef(null)
    // Every shiny thing here mirrors a painted neon night: by day that fades
    // (each material's own strength is noted the first time it is seen).
    const shiny = useRef(null)
    const lastDay = useRef(-1)
    usePowered(grid, NEON.live, level => { life.wet.signs[0] = level })
    usePowered(grid, NEON.hut, level => { life.wet.signs[1] = level })
    useFrame(() => {
        life.wet.rain = 0.18 + 0.82 * life.rain
        life.wet.sky.copy(life.top).lerp(life.horizon, 0.35).multiplyScalar(0.25 + 0.5 * life.day)
        if (!visible || !anchor.current) return
        if (Math.abs(life.day - lastDay.current) < 0.004) return
        lastDay.current = life.day
        if (!shiny.current) {
            shiny.current = new Map()
            anchor.current.traverse(object => {
                for (const material of [object.material].flat()) if (material?.envMap === neonEnvironment()) shiny.current.set(material, material.envMapIntensity)
            })
        }
        for (const [material, strength] of shiny.current) material.envMapIntensity = strength * (1 - 0.8 * life.day)
        roof.color.setScalar(1 + 1.1 * life.day)
    })
    return <group ref={anchor} name="rooftop-theme">
        <RoofHum grid={grid} visible={visible} hut={hut} hvacs={[hvacA, hvacB]} half={half} />
        <BlackoutLights grid={grid} anchor={anchor} />
        <group ref={sky}><SkyDome top={SKY.top} bottom={SKY.bottom} horizon={SKY.horizon} stars={0.15} /></group>
        <RooftopLife world={world} theme={theme} visible={visible} quality={quality} sky={sky} anchor={anchor} life={life} season={season} />
        <City quality={quality} life={life} />
        <mesh material={roof} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -15]}>{/* (Under the parapets' feet: a gap there showed the street.) */}<planeGeometry args={[theme.width + 1.2, theme.length + 1]} /></mesh>
        <mesh material={roofDetail} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, ROOF.z]} renderOrder={-1}>
            <planeGeometry args={[ROOF.width, ROOF.length]} />
        </mesh>
        <Puddles puddles={puddles} sky={quality === 'high' ? null : life} />
        {quality === 'high' && <WetMirror area={[0, ROOF.z, ROOF.width, ROOF.length]} puddles={PUDDLES} screen={world.screen} photo={photo} signs={MIRRORED} edges={FRAME_COLOURS} damp={0.5} state={life.wet} strength={1.9} />}
        <PuddleSplash puddles={puddles} scope={world} active={visible} />
        {quality === 'high' && !season.snow && <RainRipples width={theme.width} length={theme.length} life={life} />}
        <Parapets half={half} length={theme.length} concrete={concrete} cap={cap} />
        <Billboard screen={world.screen} photo={photo} portal={world.print} grid={grid} wet={life.wet} />
        <WaterTower position={theme.obstacles[0].position} env={neonEnvironment()} wood={staves} />
        <Hvac obstacle={hvacA} grid={grid} scope={world} active={visible} id="a" />
        <Hvac obstacle={hvacB} grid={grid} scope={world} active={visible} id="b" />
        <AccessHut obstacle={hut} grid={grid} scope={world} active={visible} env={neonEnvironment()} />
        <Services quality={quality} />
        <Lounge grid={grid} />
        <Skylight position={SKYLIGHT} />
        <Helipad />
        <GardenCorner env={neonEnvironment()} />
        <Crates env={neonEnvironment()} />
        {/* A neon box sign standing on the right parapet's coping. */}
        <LiveSign position={[half + 0.66, 1.96, -11]} grid={grid} env={neonEnvironment()} />
        {winter && <WinterGround winter={winter} light={theme.light.sunPosition} visible={visible} level={lampsByDay} tone="#bccadf" dim={snowByDay} />}
        {dressed && <SeasonScene scene={dressed} light={theme.light.sunPosition} visible={visible} level={lampsByDay} />}
        {/* In winter the drizzle is a light snowfall. */}
        {season.snow
            ? <Particles kind="snow" wind={1.4} count={quality === 'high' ? 900 : 350} low={[-14, 0, -31]} high={[14, 14, 1]} size={0.07} speed={0.7}
                color="#ffffff" opacity={0.8} additive={false} seed={17} />
            : <Particles kind="rain" wind={0.9} count={quality === 'high' ? 1600 : 600} low={[-14, 0, -31]} high={[14, 14, 1]} size={0.55} speed={7}
                color="#9fb6d8" opacity={0.35} additive={false} seed={17} />}
    </group>
}

// Built in idle time once this code has loaded, ahead of the visit: the
// reflections, the painted roof and the city's roof props.
prebuildWhenIdle([neonEnvironment, roofTexture, () => roofDetailTexture(PUDDLES), concreteTexture, stavesTexture, louvreTexture, lidTexture,
    () => prebuilt('roof-city-props', cityProps)])
prebuildRooftopWinter(PUDDLES)
prebuildSeason('rooftop', () => rooftopSeason(museumPhotoTheme('rooftop'), likelyRoomQuality()))
