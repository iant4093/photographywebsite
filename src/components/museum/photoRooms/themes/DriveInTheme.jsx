/* eslint-disable react-hooks/immutability -- The projector's beam, lamp and the screen's glow flicker in place while the reel is changed. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { boughTexture, firGeometry, grassTuft, grassTuftTexture, leafClumpTexture, leafyGeometry, treeMaterial } from './treeCards'
import { bar, box, glowPointsMaterial, glowSprite, partsBuilder, transform } from './DriveInRooftopParts'
import { Batched, GlowPoints, GlowSprites, Merged } from './DriveInRooftopMerged'
import { prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { Glow, Instances, LightBeam, Particles, PhotoScreen, SkyDome, glowTexture, paintedTexture, reliefMaps, seeded, signTexture, speckle } from '../kit'
import { useMuseumProp } from '../../useMuseumProp'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { playMuseumSound } from '../../museumSound'
import { CarHorns, LeaderOverlay, PopcornMachine, ReelWindow } from './DriveInProps'
import { REEL_SECONDS, REEL_TICKS, inFrame, reelAt, seconds } from './DriveInReel'
import DriveInLife from './DriveInLife'
import { CampThings, GateTimbers, MarqueeFrame, Restrooms, RoofGravel, SignFrame, SpeakerPosts, StandFittings, StandInterior, StandRoof, TicketBooth, TowerFittings } from './DriveInSet'
import { CANVAS, CHAIRS, COOLERS, STAND_WINDOWS, awningTexture, standShell, tileMaterial } from './DriveInInteriors'
import { detailed, surface } from './roomSurfaces'
import { DRIVE_IN_ARC_Z, DRIVE_IN_ARRIVAL_BAY, DRIVE_IN_ARRIVAL_ROUTE, DRIVE_IN_BAY_XS, DRIVE_IN_BINS, DRIVE_IN_BLANKET, DRIVE_IN_BOOTH, DRIVE_IN_BUILDING, DRIVE_IN_GATE,
    DRIVE_IN_LAMPS, DRIVE_IN_MARQUEE, DRIVE_IN_MOVING, DRIVE_IN_POLES, DRIVE_IN_ROWS, DRIVE_IN_TABLES, DRIVE_IN_TOWER as TOWER, driveInArcPoint, driveInArrivalCurve, fitSignLine } from '../../../../utils/museumDriveInLot'
import { intersectsObstacle } from '../../../../utils/museumLayout'
import { happeningStarted, useHappenings, useSeason } from './roomLife'
import './roomSounds'

// What happens on its own (DriveInLife.jsx, and the late arrival below).
const HAPPENINGS = [
    { id: 'drive-in-arrival', every: 420, seconds: 200 },
    { id: 'drive-in-plane', every: 190, seconds: 40 },
    { id: 'drive-in-hiccup', every: 300, seconds: 9, chance: 0.8 },
    { id: 'drive-in-fireworks', every: 3600, seconds: 62 },
]

// Starlight Drive-In: a summer night at a 1950s-style drive-in. Cars face a
// tall lattice screen; the photo is projected from the booth behind them.

const SKY = { top: '#020612', bottom: '#1a2744', horizon: '#33405e', moon: [-0.35, 0.42, -0.84] }
const LOT = { width: 41, depth: 47.4, z: -23 }

// ------------------------------------------------------------------ helpers


// A wire hanging between two points.
function catenary(a, b, sag, steps) {
    return Array.from({ length: steps + 1 }, (_, step) => {
        const t = step / steps
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * sag, a[2] + (b[2] - a[2]) * t]
    })
}

// The night outside, as a reflection map: the bright screen ahead, the tree
// line, the moon and the stand's warm windows. Paint, chrome, glass and the
// puddles all mirror it, so the screen shows in every wet and shiny surface.
let environment = null
function nightEnvironment() {
    if (environment) return environment
    const width = 1024
    const height = 512
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    const random = seeded(23)
    const at = (x, y, z) => {
        const length = Math.hypot(x, y, z)
        return [(Math.atan2(z, x) / (Math.PI * 2) + 0.5) * width, (0.5 - Math.asin(y / length) / Math.PI) * height]
    }
    const sky = context.createLinearGradient(0, 0, 0, height)
    // The dusk the lot stands under, down to its bright last band, and the
    // lamplit tarmac below: chrome is all horizon.
    sky.addColorStop(0, '#1a2358')
    sky.addColorStop(0.28, '#343a80')
    sky.addColorStop(0.41, '#8a5a9a')
    sky.addColorStop(0.475, '#ffb48c')
    sky.addColorStop(0.499, '#ffd9b4')
    sky.addColorStop(0.5, '#4a3a38')
    sky.addColorStop(0.62, '#5a4844')
    sky.addColorStop(1, '#231c1e')
    context.fillStyle = sky
    context.fillRect(0, 0, width, height)
    for (let index = 0; index < 500; index += 1) {
        context.fillStyle = `rgba(230,236,255,${0.3 + random() * 0.6})`
        context.fillRect(random() * width, random() * height * 0.42, 1.2, 1.2)
    }
    const glow = (x, y, radius, colour) => {
        const gradient = context.createRadialGradient(x, y, 0, x, y, radius)
        gradient.addColorStop(0, colour)
        gradient.addColorStop(1, 'rgba(0,0,0,0)')
        context.fillStyle = gradient
        context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }
    const [mx, my] = at(...SKY.moon)
    glow(mx, my, 60, 'rgba(160,180,230,0.35)')
    glow(mx, my, 9, 'rgba(250,250,240,1)')
    // Tree line all round the horizon.
    context.fillStyle = '#10181a'
    for (let x = 0; x < width; x += 5) {
        const tall = 3 + random() * 13
        context.beginPath()
        context.moveTo(x - 6, height / 2 + 1)
        context.lineTo(x, height / 2 - tall)
        context.lineTo(x + 6, height / 2 + 1)
        context.fill()
    }
    // The screen, straight ahead, and its glow in the haze.
    const [sx, top] = at(0, 12.2 - 1.9, -40)
    const [, bottom] = at(0, 2.4 - 1.9, -40)
    const [left] = at(-9, 0, -40)
    const [right] = at(9, 0, -40)
    glow(sx, (top + bottom) / 2, 120, 'rgba(255,236,200,0.35)')
    // A muted stand-in for the picture, so reflections glow without a flat white slab.
    const face = context.createLinearGradient(0, top, 0, bottom)
    face.addColorStop(0, '#8a8272')
    face.addColorStop(1, '#5a5448')
    context.fillStyle = face
    context.fillRect(left, top, right - left, bottom - top)
    // The building's windows behind, lamp heads and the marquee off to the sides.
    for (const [x, y, z, radius, colour] of [[6.6, 1, 0.5, 30, 'rgba(255,190,110,0.8)'], [0, 1.5, 0.5, 18, 'rgba(255,230,190,0.7)'],
        [17.8, 4, -12, 10, 'rgba(255,210,150,0.9)'], [-17.8, 4, -9, 10, 'rgba(255,210,150,0.9)'], [17.8, 4, -26, 8, 'rgba(255,210,150,0.9)'],
        [-17.8, 4, -24, 8, 'rgba(255,210,150,0.9)'], [-22, 5, 2.2, 26, 'rgba(255,90,150,0.6)']]) {
        const [px, py] = at(x, y, z)
        glow(px, py, radius, colour)
    }
    environment = new THREE.CanvasTexture(canvas)
    environment.mapping = THREE.EquirectangularReflectionMapping
    environment.colorSpace = THREE.SRGBColorSpace
    return environment
}

// ----------------------------------------------------------------- textures

// Even, fine-grained gravel tarmac: no large blotches, so the tiles never
// show as a mottled repeat across the lot.
const lotTexture = () => paintedTexture('drivein-tarmac5', 1024, (context, size, random) => {
    speckle(context, size, random, {
        base: '#5d5a53', flecks: ['#767167', '#45423d', '#888276', '#4e4b45', '#9a9385', '#38352f'], count: 60000, flecksSize: [0.8, 2.6],
    })
    // Loose stones catching the light, and a few hairline cracks.
    for (let index = 0; index < 1100; index += 1) {
        const x = random() * size
        const y = random() * size
        const r = 1.2 + random() * 2.6
        context.fillStyle = ['#8a8372', '#9b927f', '#6d675b'][Math.floor(random() * 3)]
        context.beginPath(); context.ellipse(x, y, r, r * (0.6 + random() * 0.4), random() * 3, 0, Math.PI * 2); context.fill()
        context.fillStyle = 'rgba(0,0,0,0.25)'
        context.fillRect(x - r * 0.6, y + r * 0.6, r * 1.4, 1.2)
    }
    context.strokeStyle = 'rgba(20,20,20,0.35)'
    for (let index = 0; index < 6; index += 1) {
        let x = random() * size
        let y = random() * size
        context.lineWidth = 0.8 + random() * 1.4
        context.beginPath(); context.moveTo(x, y)
        for (let step = 0; step < 14; step += 1) { x += (random() - 0.5) * 34; y += (random() - 0.5) * 34; context.lineTo(x, y) }
        context.stroke()
    }
}, { repeat: [12, 14] })

// One unrepeated layer over the whole lot: tyre tracks, oil, parking lines,
// arrows and the wet ground round the puddles.
const lotDetailTexture = (cars, puddles) => paintedTexture('drivein-lot-detail5', 1024, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    const kx = size / LOT.width
    const kz = size / LOT.depth
    const at = (x, z) => [(x + LOT.width / 2) * kx, (z - (LOT.z - LOT.depth / 2)) * kz]
    const soft = (x, z, rx, rz, colour) => {
        const [px, py] = at(x, z)
        context.save()
        context.translate(px, py)
        context.scale(1, (rz * kz) / (rx * kx))
        const gradient = context.createRadialGradient(0, 0, 0, 0, 0, rx * kx)
        gradient.addColorStop(0, colour)
        gradient.addColorStop(1, 'rgba(0,0,0,0)')
        context.fillStyle = gradient
        context.fillRect(-rx * kx, -rx * kx, rx * kx * 2, rx * kx * 2)
        context.restore()
    }
    // Worn driving aisles behind each row (along its arc) and down the lane.
    for (const radius of DRIVE_IN_ROWS) {
        for (let x = -12; x <= 12.01; x += 2) {
            const [px, pz] = driveInArcPoint(radius + 4, x)
            soft(px, pz, 2.2, 1.6, 'rgba(14,13,12,0.1)')
        }
    }
    for (let z = 0; z >= -34; z -= 2) soft(z > -8 ? DRIVE_IN_GATE.x : -15.8, z, 1.8, 2.2, 'rgba(14,13,12,0.1)')
    // Tyre tracks: pairs of streaks curving from the aisle behind each bay into it.
    const track = (points, alpha) => {
        for (const side of [-0.86, 0.86]) {
            for (let pass = 0; pass < 3; pass += 1) {
                context.strokeStyle = `rgba(16,15,14,${alpha * 0.55 * (0.5 + random() * 0.5)})`
                context.lineWidth = (0.16 + random() * 0.1) * kx
                context.beginPath()
                points.forEach(([x, z, dx, dz], index) => {
                    const length = Math.hypot(dx, dz) || 1
                    const jitter = (random() - 0.5) * 0.12
                    const [px, py] = at(x + (-dz / length) * (side + jitter), z + (dx / length) * (side + jitter))
                    if (index) context.lineTo(px, py); else context.moveTo(px, py)
                })
                context.stroke()
            }
        }
    }
    const curve = (a, control, b, steps = 16) => Array.from({ length: steps + 1 }, (_, step) => {
        const t = step / steps
        const x = (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * control[0] + t * t * b[0]
        const z = (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * control[1] + t * t * b[1]
        const dx = 2 * (1 - t) * (control[0] - a[0]) + 2 * t * (b[0] - control[0])
        const dz = 2 * (1 - t) * (control[1] - a[1]) + 2 * t * (b[1] - control[1])
        return [x, z, dx, dz]
    })
    for (const { x, z, rotationY } of cars) {
        // Behind the bay (toward the forecourt) and along the arc.
        const rear = [Math.sin(rotationY), Math.cos(rotationY)]
        const along = [Math.cos(rotationY), -Math.sin(rotationY)]
        const from = x < 0 ? -1 : 1
        const point = (back, side) => [x + rear[0] * back + along[0] * side, z + rear[1] * back + along[1] * side]
        track(curve(point(4.4, from * 5), point(4.6, 0), point(1.6, 0)), 0.2)
        track(curve(point(5.4, -from * 4), point(4.2, -from * 0.4), point(2, 0)), 0.12)
        // A faint oil mark under the engine, mostly hidden by the car.
        const [ox, oz] = point(-1.3, 0)
        soft(ox, oz, 0.7, 0.9, 'rgba(10,10,12,0.22)')
    }
    // The latecomers' way in, worn down the lane and into the back row's end bay.
    const route = DRIVE_IN_ARRIVAL_ROUTE.slice(2)
    const lane = route.map(([x, z], index) => {
        const [nx, nz] = route[Math.min(route.length - 1, index + 1)]
        const [px, pz] = route[Math.max(0, index - 1)]
        return [x, z, nx - px, nz - pz]
    })
    track(lane, 0.16)
    // Parking lines between the bays, and at each row's ends, along the arcs' radii.
    context.strokeStyle = 'rgba(232,224,196,0.8)'
    context.lineWidth = 0.13 * kx
    const bounds = [DRIVE_IN_BAY_XS[0] - 1.75, ...DRIVE_IN_BAY_XS.slice(1).map((x, index) => (x + DRIVE_IN_BAY_XS[index]) / 2), DRIVE_IN_BAY_XS.at(-1) + 1.75]
    for (const radius of DRIVE_IN_ROWS) {
        for (const x of bounds) {
            const angle = Math.asin(x / radius)
            const [ax, ay] = at(Math.sin(angle) * (radius - 2.5), DRIVE_IN_ARC_Z + Math.cos(angle) * (radius - 2.5))
            const [bx, by] = at(Math.sin(angle) * (radius + 2.5), DRIVE_IN_ARC_Z + Math.cos(angle) * (radius + 2.5))
            context.beginPath(); context.moveTo(ax, ay); context.lineTo(bx, by); context.stroke()
        }
    }
    // Painted arrows and lettering on the lane.
    context.fillStyle = 'rgba(232,224,196,0.75)'
    const arrow = (x, z) => {
        const [px, py] = at(x, z)
        context.beginPath()
        context.moveTo(px, py - 1.4 * kz)
        context.lineTo(px + 0.6 * kx, py - 0.5 * kz)
        context.lineTo(px + 0.2 * kx, py - 0.5 * kz)
        context.lineTo(px + 0.2 * kx, py + 1.2 * kz)
        context.lineTo(px - 0.2 * kx, py + 1.2 * kz)
        context.lineTo(px - 0.2 * kx, py - 0.5 * kz)
        context.lineTo(px - 0.6 * kx, py - 0.5 * kz)
        context.fill()
    }
    arrow(DRIVE_IN_GATE.x, -5)
    arrow(-15.8, -18)
    arrow(-15.8, -30)
    context.save()
    const [tx, ty] = at(DRIVE_IN_GATE.x, -1.8)
    context.translate(tx, ty)
    context.scale(1, 2.2)
    context.font = `bold ${Math.round(0.9 * kx)}px "Trebuchet MS", sans-serif`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('SLOW', 0, 0)
    context.restore()
    // Wear the paint through.
    context.globalCompositeOperation = 'destination-out'
    for (let index = 0; index < 5000; index += 1) {
        context.fillStyle = `rgba(0,0,0,${0.3 + random() * 0.7})`
        const s = 0.6 + random() * 2.6
        context.fillRect(random() * size, random() * size, s, s)
    }
    context.globalCompositeOperation = 'source-over'
    // Sun-bleached and damp-darkened ground, in broad uneven drifts.
    for (let index = 0; index < 110; index += 1) {
        const x = (random() - 0.5) * LOT.width
        const z = LOT.z + (random() - 0.5) * LOT.depth
        soft(x, z, 0.7 + random() * 2.6, 0.6 + random() * 2, index % 5 < 2 ? `rgba(176,166,146,${0.1 + random() * 0.14})` : `rgba(9,9,12,${0.16 + random() * 0.2})`)
    }
    // Years of weather: patched squares of newer asphalt, branching cracks
    // (some sealed with glossy black tar), oil drips down the aisles, and
    // ghosts of the lines painted before the last re-striping.
    for (const [x, z, w, d] of [[-9.5, -17.5, 3.2, 1.8], [5.5, -26.2, 2.2, 2.6], [14.5, -19, 2.6, 1.6], [-3.5, -6.4, 1.8, 1.3], [-16.5, -31, 2.4, 3.4]]) {
        const [px, py] = at(x - w / 2, z - d / 2)
        context.fillStyle = 'rgba(14,14,17,0.42)'
        context.fillRect(px, py, w * kx, d * kz)
        context.strokeStyle = 'rgba(8,8,8,0.35)'
        context.lineWidth = 1.2
        context.strokeRect(px, py, w * kx, d * kz)
    }
    // Each crack: crumbled, paler edges either side of its dark line, so it still reads under the lamps at night.
    let dark = ''
    const score = width => {
        context.strokeStyle = 'rgba(176,168,152,0.34)'
        context.lineWidth = width + 2.4
        context.stroke()
        context.strokeStyle = dark
        context.lineWidth = width
        context.stroke()
    }
    const crack = (x, y, angle, length, width, depth) => {
        context.beginPath(); context.moveTo(x, y)
        for (let step = 0; step < length; step += 1) {
            angle += (random() - 0.5) * 0.9
            x += Math.cos(angle) * 5
            y += Math.sin(angle) * 5
            context.lineTo(x, y)
            if (depth < 2 && random() < 0.06) {
                score(width)
                crack(x, y, angle + (random() < 0.5 ? 1 : -1) * (0.6 + random() * 0.6), length * 0.4, width * 0.7, depth + 1)
                context.beginPath(); context.moveTo(x, y)
            }
        }
        score(width)
    }
    context.lineCap = 'round'
    context.lineJoin = 'round'
    for (let index = 0; index < 26; index += 1) {
        const sealed = index % 3 === 0
        dark = sealed ? 'rgba(6,6,8,0.6)' : 'rgba(8,8,8,0.62)'
        crack(random() * size, random() * size, random() * Math.PI * 2, 18 + random() * 40, sealed ? 3.2 + random() * 1.5 : 1.1 + random() * 0.8, sealed ? 2 : 0)
    }
    // Alligator cracking where the lane comes in at the gate.
    context.strokeStyle = 'rgba(10,10,10,0.35)'
    context.lineWidth = 0.8
    for (let index = 0; index < 40; index += 1) {
        const [px, py] = at(DRIVE_IN_GATE.x + (random() - 0.5) * 3, -3 + (random() - 0.5) * 4)
        context.beginPath(); context.moveTo(px, py)
        for (let step = 0; step < 4; step += 1) context.lineTo(px + (random() - 0.5) * 18, py + (random() - 0.5) * 18)
        context.stroke()
    }
    for (let index = 0; index < 70; index += 1) {
        const x = (random() - 0.5) * LOT.width * 0.8
        const z = LOT.z + (random() - 0.5) * LOT.depth * 0.8
        soft(x, z, 0.12 + random() * 0.4, 0.1 + random() * 0.35, `rgba(6,6,9,${0.28 + random() * 0.35})`)
    }
    context.strokeStyle = 'rgba(232,224,196,0.12)'
    context.lineWidth = 0.1 * kx
    for (const radius of DRIVE_IN_ROWS) {
        for (let x = -12.6; x <= 12.6; x += 4.2) {
            const angle = Math.asin(x / radius)
            const [ax, ay] = at(Math.sin(angle) * (radius - 2.2), DRIVE_IN_ARC_Z + Math.cos(angle) * (radius - 2.2))
            const [bx, by] = at(Math.sin(angle) * (radius + 2.2), DRIVE_IN_ARC_Z + Math.cos(angle) * (radius + 2.2))
            context.beginPath(); context.moveTo(ax, ay); context.lineTo(bx, by); context.stroke()
        }
    }
    // A dirt and gravel fringe where the lot's edge crumbles into the grass.
    for (let index = 0; index < 900; index += 1) {
        const edge = Math.floor(random() * 4)
        const t = random()
        const inset = Math.pow(random(), 2.5) * 0.9
        const x = edge < 2 ? -LOT.width / 2 + t * LOT.width : edge === 2 ? -LOT.width / 2 + inset : LOT.width / 2 - inset
        const z = edge === 0 ? LOT.z - LOT.depth / 2 + inset : edge === 1 ? LOT.z + LOT.depth / 2 - inset : LOT.z - LOT.depth / 2 + t * LOT.depth
        soft(x, z, 0.15 + random() * 0.25, 0.15 + random() * 0.25, `rgba(${70 + random() * 30},${58 + random() * 20},${40},${0.25 + random() * 0.3})`)
    }
    // Wet ground darkening round the puddles.
    for (const puddle of puddles) soft(puddle.x, puddle.z, puddle.rx * 1.5, puddle.rz * 1.5, 'rgba(12,13,16,0.16)')
}, { repeat: [1, 1] })

const grassTexture = () => paintedTexture('drivein-grass', 512, (context, size, random) => speckle(context, size, random, {
    base: '#17210f', flecks: ['#223116', '#0f170a', '#2b3b1a', '#1b2812'], blotches: [['rgba(8,12,5,0.6)', 30, 60]], count: 18000,
}), { repeat: [60, 60] })

const stuccoTexture = () => paintedTexture('drivein-stucco-relief', 512, (context, size, random) => {
    speckle(context, size, random, {
        base: '#d4c7ae', flecks: ['#c5b79d', '#e2d8c3', '#b8aa8f', '#cdbfa5'], blotches: [['rgba(120,100,80,0.2)', 26, 70], ['rgba(255,250,235,0.15)', 20, 50]],
        count: 26000, flecksSize: [0.8, 2.4],
    })
    // Rain streaks and grime rising from the ground.
    const grime = context.createLinearGradient(0, size * 0.7, 0, size)
    grime.addColorStop(0, 'rgba(60,48,36,0)')
    grime.addColorStop(1, 'rgba(60,48,36,0.5)')
    context.fillStyle = grime
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 40; index += 1) {
        context.fillStyle = `rgba(80,66,50,${0.05 + random() * 0.1})`
        context.fillRect(random() * size, 0, 2 + random() * 6, size * (0.2 + random() * 0.4))
    }
}, { repeat: [2, 1] })

const woodTexture = () => paintedTexture('drivein-wood', 512, (context, size, random) => {
    context.fillStyle = '#5b4330'
    context.fillRect(0, 0, size, size)
    const planks = 8
    for (let plank = 0; plank < planks; plank += 1) {
        const y = plank * size / planks
        context.fillStyle = ['#64492f', '#57402c', '#6d5236', '#4f3a28'][Math.floor(random() * 4)]
        context.fillRect(0, y + 2, size, size / planks - 4)
        for (let line = 0; line < 26; line += 1) {
            context.strokeStyle = `rgba(${random() < 0.5 ? '30,20,12' : '120,92,62'},${0.15 + random() * 0.25})`
            context.lineWidth = 0.6 + random() * 1.4
            const yy = y + 4 + random() * (size / planks - 8)
            context.beginPath(); context.moveTo(0, yy)
            for (let x = 0; x <= size; x += 32) context.lineTo(x, yy + Math.sin(x * 0.02 + line) * 1.6)
            context.stroke()
        }
        context.fillStyle = 'rgba(20,12,6,0.85)'
        context.fillRect(0, y, size, 2)
        for (let knot = 0; knot < 2; knot += 1) {
            const x = random() * size
            const yy = y + size / planks / 2
            context.fillStyle = 'rgba(40,26,14,0.6)'
            context.beginPath(); context.ellipse(x, yy, 7, 3, 0, 0, Math.PI * 2); context.fill()
        }
    }
}, { repeat: [1, 1] })

const screenPanelTexture = () => paintedTexture('drivein-screen-panel', 512, (context, size, random) => {
    speckle(context, size, random, { base: '#d3d5d6', flecks: ['#c7c9ca', '#dcdedf', '#bfc1c2'], blotches: [['rgba(90,90,80,0.12)', 20, 80]], count: 10000 })
    context.fillStyle = 'rgba(60,62,64,0.5)'
    for (let x = 0; x < size; x += size / 8) context.fillRect(x, 0, 2, size)
    for (let index = 0; index < 30; index += 1) {
        context.fillStyle = `rgba(90,80,60,${0.04 + random() * 0.08})`
        context.fillRect(random() * size, 0, 3 + random() * 10, size * random())
    }
}, { repeat: [3, 1] })



const puddleAlpha = () => paintedTexture('drivein-puddle-alpha-soft', 128, (context, size) => {
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    gradient.addColorStop(0, '#ffffff')
    gradient.addColorStop(0.4, '#d8d8d8')
    gradient.addColorStop(0.75, '#606060')
    gradient.addColorStop(1, '#000000')
    context.fillStyle = gradient
    context.fillRect(0, 0, size, size)
}, { color: false })

// ---------------------------------------------------------------------- cars

// A state plate: a few letters and numbers inside a border.
const plateTexture = () => signTexture('drivein-plate', 128, 64, (context, width, height) => {
    context.fillStyle = '#d9b548'
    context.fillRect(0, 0, width, height)
    context.strokeStyle = '#2a2414'
    context.lineWidth = 4
    context.strokeRect(4, 4, width - 8, height - 8)
    context.fillStyle = '#2a2414'
    context.font = 'bold 13px "Trebuchet MS", sans-serif'
    context.textAlign = 'center'
    context.fillText('SUNSHINE STATE', width / 2, 19)
    context.font = 'bold 26px "Courier New", monospace'
    context.fillText('5K-218', width / 2, 48)
})

const PAINTS = [['#2f9c95', '#f3ecdc'], ['#c23a3a', '#f4efe2'], ['#e8dcc0', '#7b3f2b'], ['#8fd1b6', '#f6f1e3'],
    ['#e98fb0', '#fbf3ea'], ['#1e2328', '#d8d3c7'], ['#5e9ad6', '#f0ebe0'], ['#d9a441', '#f4efe2'], ['#7a2e4a', '#efe6d8'], ['#3e6b48', '#f1ece0']]
const CAR_TYPES = ['sedan', 'wagon', 'convertible', 'sedan', 'sedan', 'convertible', 'wagon', 'wagon', 'sedan', 'sedan']
const INTERIORS = ['#3a1614', '#3e3428', '#1a2028', '#421816', '#463e34', '#221a16', '#3a2c20', '#30261c', '#1e1e22', '#3a1c18']

// Lower body of a finned 1950s car, up to the belt line (x: length from the
// tail, y: height). The greenhouse is built on top, open, so the cabin and
// the heads inside show through the glass against the screen.
function bodyProfile(fin) {
    const shape = new THREE.Shape()
    shape.moveTo(0, 0.38)
    shape.lineTo(0.04, 0.84)
    shape.lineTo(0.16, fin) // tail fin tip
    shape.quadraticCurveTo(0.5, 0.94, 1.0, 0.93)
    shape.lineTo(3.55, 0.94)
    shape.quadraticCurveTo(4.0, 0.93, 4.35, 0.86)
    shape.quadraticCurveTo(4.62, 0.82, 4.62, 0.62)
    shape.lineTo(4.58, 0.38)
    shape.lineTo(4.25, 0.36)
    shape.absarc(3.72, 0.36, 0.43, 0, Math.PI, false)
    shape.lineTo(1.43, 0.36)
    shape.absarc(0.92, 0.36, 0.43, 0, Math.PI, false)
    shape.lineTo(0, 0.38)
    return shape
}

// The glass house: from the rear window's foot (rearBase) up to the roof
// (rearRoof..frontRoof), down the windscreen to the cowl (frontBase).
function greenhouse({ rearBase, rearRoof, frontRoof, frontBase, belt = 0.98, top = 1.42, rearRake = 0.3 }) {
    const shape = new THREE.Shape()
    shape.moveTo(rearBase, belt)
    shape.quadraticCurveTo(rearBase + rearRake, top - 0.02, rearRoof, top)
    shape.lineTo(frontRoof, top)
    shape.quadraticCurveTo(frontRoof + 0.36, top - 0.03, frontBase, belt)
    shape.lineTo(rearBase, belt)
    return shape
}

// Extrude a side profile and turn it so the car's length runs along -z.
function profileGeometry(shape, depth, bevel) {
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, curveSegments: 20, ...bevel })
    geometry.translate(-2.31, 0, -depth / 2)
    geometry.rotateY(Math.PI / 2)
    return geometry
}

const HOUSES = {
    sedan: { rearBase: 1.15, rearRoof: 2.05, frontRoof: 3.0, frontBase: 3.55 },
    wagon: { rearBase: 0.12, rearRoof: 0.22, frontRoof: 3.0, frontBase: 3.55, rearRake: 0.02 },
}

// The body's top edge at a point along its length (the outline's highest crossing).
function profileTop(points, sx) {
    let top = 0
    for (let index = 1; index < points.length; index += 1) {
        const a = points[index - 1]
        const b = points[index]
        if ((a.x - sx) * (b.x - sx) > 0 || a.x === b.x) continue
        top = Math.max(top, a.y + (b.y - a.y) * (sx - a.x) / (b.x - a.x))
    }
    return top
}

// The shell itself, lofted from cross-sections along the car: flanks that
// swell to a waist and tuck in above it, arches cut over the wheels, a nose
// drawn in to the grille, a crowned hood with a raised centre, and fins
// standing at the edges of a lower deck. `x` runs from the tail (0) to the nose (4.62).
const SHELL = { from: -0.09, to: 4.71, half: 0.932, sill: 0.36, arch: 0.43, wheels: [0.92, 3.72] }
const { clamp: clampTo, smoothstep: ease } = THREE.MathUtils
function carShell(fin) {
    const outline = bodyProfile(fin).getPoints(48)
    // The outline is a run of short straights: averaged along a hand's width, no facet shows in the paint.
    const TAPS = [-2, -1, 0, 1, 2]
    const edge = x => TAPS.reduce((sum, tap) => sum + profileTop(outline, clampTo(x + tap * 0.035, 0.05, 4.61)), 0) / TAPS.length + 0.085
    const half = x => SHELL.half * (1 - 0.15 * ease(x, 4.05, SHELL.to) ** 2 - 0.06 * (1 - ease(x, SHELL.from, 0.55)) ** 2)
    // Down the middle: the boot lid below the fins, level at the cabin, the hood's low ridge.
    const middle = x => edge(x) - (fin - 0.86) * 0.62 * (1 - ease(x, 0.35, 1.25)) + 0.032 * ease(x, 3.5, 3.85) * (1 - ease(x, 4.2, 4.62))
    const top = (x, across) => {
        const e = Math.min(1, Math.abs(across) / half(x))
        const ridge = 0.02 * ease(x, 3.5, 3.85) * (1 - ease(x, 4.25, 4.6)) * (1 - ease(Math.abs(Math.abs(across) - 0.3), 0.02, 0.07))
        return THREE.MathUtils.lerp(middle(x), edge(x), ease(e, 0.6, 0.93)) + 0.022 * (1 - e * e) + ridge
    }
    const low = x => Math.max(SHELL.sill, ...SHELL.wheels.map(at => (Math.abs(x - at) < SHELL.arch ? SHELL.sill + Math.sqrt(SHELL.arch ** 2 - (x - at) ** 2) : 0)))
    const flank = (x, y) => {
        const t = clampTo((y - 0.36) / Math.max(0.1, edge(x) - 0.36), 0, 1)
        const waist = t < 0.55 ? 1 - 0.05 * ((0.55 - t) / 0.55) ** 2 : 1 - 0.075 * ((t - 0.55) / 0.45) ** 2.4
        // The arches flare a little round the wheels.
        const flare = Math.max(...SHELL.wheels.map(at => 0.02 * (1 - ease(Math.abs(Math.hypot(x - at, y - 0.36) - 0.45), 0, 0.1))))
        return half(x) * waist + flare
    }
    return { edge, half, top, low, flank }
}
const FINS = { sedan: 1.0, wagon: 0.94, convertible: 1.04 }
function shellGeometry(fin) {
    const { edge, top, low, flank } = carShell(fin)
    // Closer stations round the arches, where the lower edge turns fast.
    const stations = Array.from({ length: 61 }, (_, index) => SHELL.from + (SHELL.to - SHELL.from) * index / 60)
    for (const at of SHELL.wheels) for (let step = 0; step <= 14; step += 1) stations.push(at - SHELL.arch * Math.cos(step / 14 * Math.PI) * 0.9995)
    stations.sort((a, b) => a - b)
    const rows = 9
    const across = [0.93, 0.86, 0.76, 0.62, 0.46, 0.36, 0.3, 0.24, 0.12, 0]
    const section = x => {
        const points = []
        const from = low(x)
        const shoulder = edge(x) - 0.05
        for (let row = 0; row <= rows; row += 1) {
            const y = from + (shoulder - from) * row / rows
            points.push([flank(x, y), y])
        }
        const reach = flank(x, shoulder)
        for (const share of across) points.push([reach * share, top(x, reach * share)])
        return points
    }
    const sections = stations.map(section)
    const count = sections[0].length
    const width = count * 2 - 1
    const position = []
    const index = []
    sections.forEach((points, station) => {
        const z = 2.31 - stations[station]
        for (let k = 0; k < width; k += 1) {
            const [x, y] = points[k < count ? k : width - 1 - k]
            position.push(k < count ? -x : x, y, z)
        }
    })
    for (let station = 0; station < stations.length - 1; station += 1) {
        for (let k = 0; k < width - 1; k += 1) {
            const a = station * width + k
            index.push(a, a + 1, a + width, a + 1, a + width + 1, a + width)
        }
    }
    const shell = new THREE.BufferGeometry()
    shell.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    shell.setIndex(index)
    shell.computeVertexNormals()
    // The stations bunch up round the arches: even their normals out along the car, so highlights run clean down the flank.
    const normal = shell.getAttribute('normal')
    const mean = new THREE.Vector3()
    const near = new THREE.Vector3()
    for (let pass = 0; pass < 3; pass += 1) {
        const before = normal.clone()
        for (let station = 1; station < stations.length - 1; station += 1) for (let k = 0; k < width; k += 1) {
            const at = station * width + k
            mean.fromBufferAttribute(before, at)
            for (const other of [at - width, at + width]) mean.add(near.fromBufferAttribute(before, other))
            normal.setXYZ(at, ...mean.normalize().toArray())
        }
    }
    // The flat of the tail and the nose, closed with fans of their own.
    const cap = (station, facing) => {
        const points = sections[station]
        const z = 2.31 - stations[station]
        const ring = Array.from({ length: width }, (_, k) => {
            const [x, y] = points[k < count ? k : width - 1 - k]
            return [k < count ? -x : x, y, z]
        })
        const heart = [0, (ring[0][1] + ring[count - 1][1]) / 2, z]
        const corners = []
        for (let k = 0; k < width; k += 1) {
            const next = ring[(k + 1) % width]
            corners.push(...(facing > 0 ? [heart, next, ring[k]] : [heart, ring[k], next]).flat())
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3))
        geometry.computeVertexNormals()
        return geometry
    }
    const merged = mergeGeometries([shell.toNonIndexed(), cap(0, 1), cap(stations.length - 1, -1)])
    shell.dispose()
    return merged
}

// Shut lines pressed into the paint (door gaps down each flank, the trunk
// lid and the hood), and the chrome trim (rocker strips, roof drip rails), in
// the car's frame (z toward the tail, z = 2.31 - x along the profile).
const TAILGATE = { z: 2.405, half: 0.66, low: 0.56, high: 0.95, handle: 0.84 }
const DOORS = { sedan: [1.38, 2.05, 3.25], wagon: [1.38, 2.05, 3.25], convertible: [1.55, 3.25] }
function carSeams(type, fin, roofLength) {
    const shell = carShell(fin)
    const z = sx => 2.31 - sx
    const parts = []
    const line = (from, to, width = 0.009) => parts.push(bar(from, to, width, width).toNonIndexed())
    for (const side of [-1, 1]) {
        for (const sx of DOORS[type]) {
            const high = shell.edge(sx) - 0.06
            for (let step = 0; step < 6; step += 1) {
                const [a, b] = [0.4 + (high - 0.4) * step / 6, 0.4 + (high - 0.4) * (step + 1) / 6]
                line([side * (shell.flank(sx, a) + 0.0005), a, z(sx)], [side * (shell.flank(sx, b) + 0.0005), b, z(sx)], 0.007)
            }
        }
    }
    // A lid outline on the deck (sedans and convertibles) and on the hood, along the curved top.
    const lid = (from, to, half) => {
        const at = (sx, x) => [x, shell.top(sx, x) + 0.0005, z(sx)]
        for (const x of [-half, half]) for (let step = 0; step < 8; step += 1) line(at(from + (to - from) * step / 8, x), at(from + (to - from) * (step + 1) / 8, x))
        for (const sx of [from, to]) for (let step = 0; step < 10; step += 1) line(at(sx, half * (step / 5 - 1)), at(sx, half * ((step + 1) / 5 - 1)))
    }
    if (type !== 'wagon') lid(0.3, type === 'convertible' ? 0.86 : 1.06, 0.66)
    lid(3.62, 4.28, 0.64)
    const trim = []
    // The wagon's tailgate: its outline on the tail and a chrome handle across it.
    if (type === 'wagon') {
        const back = TAILGATE.z
        for (const x of [-TAILGATE.half, TAILGATE.half]) line([x, TAILGATE.low, back], [x, TAILGATE.high, back])
        line([-TAILGATE.half, TAILGATE.low, back], [TAILGATE.half, TAILGATE.low, back])
        trim.push(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6).rotateZ(Math.PI / 2).translate(0, TAILGATE.handle, back + 0.01).toNonIndexed())
    }
    // Bright lips round the wheel arches.
    for (const side of [-1, 1]) for (const at of SHELL.wheels) {
        const rim = Array.from({ length: 17 }, (_, step) => {
            const angle = Math.PI * (0.02 + 0.96 * step / 16)
            const [sx, y] = [at + Math.cos(angle) * (SHELL.arch + 0.008), SHELL.sill + Math.sin(angle) * (SHELL.arch + 0.008)]
            return new THREE.Vector3(side * (shell.flank(sx, y) + 0.004), y, z(sx))
        })
        trim.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim), 24, 0.012, 5).toNonIndexed())
    }
    for (const side of [-1, 1]) trim.push(new THREE.BoxGeometry(0.02, 0.035, z(DOORS[type][0]) - z(3.25)).translate(side * 0.898, 0.42, (z(DOORS[type][0]) + z(3.25)) / 2).toNonIndexed())
    if (roofLength) for (const side of [-1, 1]) trim.push(new THREE.CylinderGeometry(0.014, 0.014, roofLength.length, 6).rotateX(Math.PI / 2).translate(side * 0.8, 1.405, roofLength.z).toNonIndexed())
    return { seams: mergeGeometries(parts), trim: mergeGeometries(trim) }
}

// A roof skin crowned across and rolled down at both ends.
function roofGeometry(house) {
    const length = house.frontRoof - house.rearRoof + 0.18
    const geometry = new RoundedBoxGeometry(1.58, 0.07, length, 3, 0.03)
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index) / 0.79
        const z = position.getZ(index) / (length / 2)
        position.setY(index, position.getY(index) + 0.035 * (1 - x * x) - 0.03 * z ** 4)
    }
    geometry.computeVertexNormals()
    return geometry.translate(0, 1.44, -((house.rearRoof + house.frontRoof) / 2 - 2.31))
}

// The screen's light caught in the glass: soft diagonal bands, as emission.
const glassSheen = () => paintedTexture('drivein-glass-sheen', 128, (context, size) => {
    context.fillStyle = '#000000'
    context.fillRect(0, 0, size, size)
    context.filter = 'blur(6px)'
    context.fillStyle = 'rgba(255,255,255,0.55)'
    context.beginPath(); context.moveTo(size * 0.1, size); context.lineTo(size * 0.35, size); context.lineTo(size * 0.75, 0); context.lineTo(size * 0.5, 0); context.fill()
    context.fillStyle = 'rgba(255,255,255,0.3)'
    context.beginPath(); context.moveTo(size * 0.45, size); context.lineTo(size * 0.52, size); context.lineTo(size * 0.92, 0); context.lineTo(size * 0.85, 0); context.fill()
    context.filter = 'none'
})

// A hubcap's pressed rings, bright and dark, along the lathe's profile, so it reads as chrome even at night.
const hubcapRings = () => paintedTexture('drivein-hubcap-rings', 64, (context, size) => {
    const bands = [[0, 0.18, 0.95], [0.18, 0.26, 0.25], [0.26, 0.48, 0.7], [0.48, 0.54, 0.2], [0.54, 0.78, 0.55], [0.78, 0.86, 0.15], [0.86, 1, 0.8]]
    for (const [from, to, level] of bands) {
        context.fillStyle = `rgb(${level * 255},${level * 255},${level * 250})`
        context.fillRect(0, from * size, size, (to - from) * size)
    }
}, { color: false })

let carKit = null
// A ring's tube swept round the wheel's axis (x), facing out: `angles` (degrees from the outward axis) trace its section.
const halfTube = (radius, tube, angles) => new THREE.LatheGeometry(angles.map(angle => new THREE.Vector2(radius - Math.sin(angle * Math.PI / 180) * tube,
    Math.cos(angle * Math.PI / 180) * tube)), 28).rotateZ(-Math.PI / 2)
function getCarKit() {
    if (carKit) return carKit
    const env = nightEnvironment()
    const bodies = Object.fromEntries(Object.entries(FINS).map(([type, fin]) => [type, shellGeometry(fin)]))
    const glassBevel = { bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 2 }
    const glass = {
        sedan: profileGeometry(greenhouse(HOUSES.sedan), 1.46, glassBevel),
        wagon: profileGeometry(greenhouse(HOUSES.wagon), 1.46, glassBevel),
    }
    // Pillars standing at the glass's corners, in the car's frame (z toward the tail).
    const pillar = (from, to) => {
        const a = new THREE.Vector3(0, from[1], -(from[0] - 2.31))
        const b = new THREE.Vector3(0, to[1], -(to[0] - 2.31))
        const length = a.distanceTo(b)
        const geometry = new THREE.BoxGeometry(0.07, length + 0.04, 0.09)
        geometry.rotateX(Math.atan2(b.z - a.z, b.y - a.y))
        geometry.translate(0, (a.y + b.y) / 2, (a.z + b.z) / 2)
        return geometry
    }
    const pillarSet = house => {
        const sides = [-0.75, 0.75].flatMap(x => [
            pillar([house.frontBase - 0.02, 0.98], [house.frontRoof + 0.06, 1.42]).translate(x, 0, 0),
            pillar([house.rearBase + 0.04, 0.98], [house.rearRoof - 0.04, 1.42]).translate(x, 0, 0),
            pillar([(house.rearRoof + house.frontRoof) / 2, 0.98], [(house.rearRoof + house.frontRoof) / 2, 1.42]).translate(x, 0, 0),
        ])
        return mergeGeometries(sides)
    }
    const roofLength = house => house.frontRoof - house.rearRoof + 0.18
    carKit = {
        bodies, glass,
        pillars: { sedan: pillarSet(HOUSES.sedan), wagon: pillarSet(HOUSES.wagon) },
        roofs: { sedan: roofGeometry(HOUSES.sedan), wagon: roofGeometry(HOUSES.wagon) },
        detail: Object.fromEntries(Object.entries(FINS).map(([type, fin]) => [type,
            carSeams(type, fin, HOUSES[type] && { length: roofLength(HOUSES[type]) - 0.06, z: -((HOUSES[type].rearRoof + HOUSES[type].frontRoof) / 2 - 2.31) })])),
        // Grille: horizontal chrome bars and short teeth over a dark recess.
        grilleBars: mergeGeometries([
            ...[0.57, 0.63, 0.69, 0.745].map(y => new THREE.CylinderGeometry(0.013, 0.013, 1.36, 8).rotateZ(Math.PI / 2).translate(0, y, -2.468).toNonIndexed()),
            ...[-0.5, -0.3, -0.1, 0.1, 0.3, 0.5].map(x => new THREE.CylinderGeometry(0.009, 0.009, 0.2, 6).translate(x, 0.655, -2.466).toNonIndexed()),
        ]),
        // What shows behind the wheels: the dark of the arches and the floor pan.
        underbody: new THREE.BoxGeometry(1.36, 0.6, 4.5).translate(0, 0.58, 0),
        windscreen: new THREE.BoxGeometry(1.5, 0.42, 0.03),
        cockpit: new THREE.BoxGeometry(1.5, 0.05, 2.5),
        tonneau: new THREE.CylinderGeometry(0.11, 0.11, 1.5, 12).rotateZ(Math.PI / 2),
        seatBack: new RoundedBoxGeometry(1.42, 0.42, 0.14, 2, 0.05),
        seatBase: new RoundedBoxGeometry(1.42, 0.12, 0.5, 2, 0.04),
        handle: new RoundedBoxGeometry(0.03, 0.026, 0.13, 2, 0.01),
        exhaust: new THREE.CylinderGeometry(0.038, 0.038, 0.22, 12, 1, true).rotateX(Math.PI / 2),
        ornament: new THREE.ConeGeometry(0.022, 0.16, 8).rotateX(-Math.PI / 2).scale(0.6, 1, 1),
        spinner: new THREE.ConeGeometry(0.07, 0.05, 12).rotateZ(Math.PI / 2),
        innerMirror: new RoundedBoxGeometry(0.2, 0.06, 0.03, 2, 0.01),
        dash: new THREE.BoxGeometry(1.5, 0.12, 0.3),
        wheel: new THREE.TorusGeometry(0.17, 0.018, 6, 20),
        head: new THREE.SphereGeometry(0.115, 12, 10),
        shoulders: new THREE.CapsuleGeometry(0.15, 0.22, 4, 8).rotateZ(Math.PI / 2),
        // A tyre with rounded shoulders, the painted steel rim, and a domed
        // chrome hubcap with a ring pressed in it.
        tire: new THREE.LatheGeometry([[0.2, -0.13], [0.33, -0.13], [0.365, -0.118], [0.382, -0.08], [0.385, 0], [0.382, 0.08], [0.365, 0.118], [0.33, 0.13], [0.2, 0.13]]
            .map(([r, y]) => new THREE.Vector2(r, y)), 28).rotateZ(Math.PI / 2),
        hub: new THREE.CylinderGeometry(0.21, 0.21, 0.255, 20).rotateZ(Math.PI / 2),
        // (Profile from the rim up to the dome's crown, so its faces point outward.)
        hubcap: new THREE.LatheGeometry([[0.2, -0.012], [0.212, 0.0], [0.2, 0.012], [0.17, 0.02], [0.13, 0.034], [0.09, 0.049], [0.05, 0.059], [0.001, 0.062]]
            .map(([r, y]) => new THREE.Vector2(r, y)), 28).rotateZ(-Math.PI / 2),
        // Ring and whitewall: only their outer halves (the rest is buried in the cap and the tyre).
        capRing: halfTube(0.096, 0.007, [-100, -30, 30, 100]),
        whitewall: halfTube(0.29, 0.055, [-100, -45, 0, 45, 100]),
        bumper: new THREE.CapsuleGeometry(0.085, 1.82, 4, 12).rotateZ(Math.PI / 2),
        overrider: new THREE.SphereGeometry(0.1, 12, 8),
        grille: new THREE.BoxGeometry(1.42, 0.24, 0.06),
        bezel: new THREE.TorusGeometry(0.13, 0.025, 8, 28),
        // Headlamp pods: painted barrels running back into the fenders.
        pod: new THREE.LatheGeometry([[0.135, 0], [0.142, -0.05], [0.138, -0.18], [0.105, -0.36], [0.03, -0.52]].map(([r, y]) => new THREE.Vector2(r, y)), 24).rotateX(-Math.PI / 2),
        lamp: new THREE.CircleGeometry(0.115, 20),
        tailLamp: new THREE.CylinderGeometry(0.07, 0.07, 0.12, 12).rotateX(Math.PI / 2),
        spear: new THREE.BoxGeometry(0.03, 0.035, 3.4),
        flash: new THREE.BoxGeometry(0.02, 0.16, 2.3),
        plate: new THREE.BoxGeometry(0.32, 0.16, 0.02),
        antenna: new THREE.CylinderGeometry(0.005, 0.008, 1.0, 4),
        mirror: new THREE.BoxGeometry(0.06, 0.08, 0.12),
        // Paint under a clear coat: a faint orange peel and road dust low
        // down (the clear coat keeps its own gloss over it).
        paint: surface(new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.3, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05,
            envMap: env, envMapIntensity: 1.15 }), 'paint', { local: true, mottle: 0.06, grime: 0.25, grimeColor: '#5a4e42', chips: 0.05, rust: 0.05, bump: 0.2 }),
        glassMaterial: new THREE.MeshStandardMaterial({ color: '#7d8ea3', roughness: 0.03, metalness: 0.9, transparent: true, opacity: 0.55,
            envMap: env, envMapIntensity: 2.4, depthWrite: false, emissive: '#7d90aa', emissiveMap: glassSheen(), emissiveIntensity: 0.32 }),
        chrome: detailed('chrome', { color: '#e4e9ee', metalness: 1, roughness: 0.13, envMap: env, envMapIntensity: 1.6 }, { local: true }),
        capChrome: detailed('chrome', { color: '#e4e9ee', metalness: 1, roughness: 0.16, envMap: env, envMapIntensity: 1.6,
            emissive: '#9aa4b0', emissiveMap: hubcapRings(), emissiveIntensity: 0.45 }, { local: true }),
        seam: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 }),
        rubber: detailed('rubber', { color: '#121315', roughness: 0.85 }, { tile: 0.3, local: true }),
        rim: detailed('paint', { color: '#ffffff', roughness: 0.35, metalness: 0.3, envMap: env, envMapIntensity: 0.8 }, { tile: 0.6, local: true }),
        whitewallMaterial: detailed('rubber', { color: '#ece8df', roughness: 0.55 }, { tile: 0.3, local: true, grime: 0.2 }),
        // Vinyl seats and door cards.
        interior: detailed('vinyl', { color: '#ffffff', roughness: 0.8, emissive: '#ffffff', emissiveIntensity: 0.006 }, { local: true }),
        shadow: new THREE.MeshStandardMaterial({ color: '#0c0b0b', roughness: 0.9 }),
        headlamp: detailed('chrome', { color: '#cfd4d8', roughness: 0.1, metalness: 0.4, envMap: env, envMapIntensity: 1.6 }, { tile: 0.3, local: true }),
        tail: new THREE.MeshBasicMaterial({ color: '#ff3b2f', toneMapped: false }),
        plateMaterial: new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.5, metalness: 0.2 }),
    }
    return carKit
}

// One car's parts, added (by mesh key) to `add`; returns its tail lamps.
function addCarParts(kit, add, car, index, random, { type = CAR_TYPES[index % CAR_TYPES.length], paint: paints = PAINTS[index % PAINTS.length], people = 0.55 } = {}) {
    const lamps = []
    const [paint, accent] = paints
    const id = transform()
    add(`body-${type}`, kit.bodies[type], kit.paint, car, id, paint)
    add('underbody', kit.underbody, kit.shadow, car, id)
    add('flash', kit.flash, kit.paint, car, transform([-0.94, 0.66, 0.1]), accent)
    add('flash', kit.flash, kit.paint, car, transform([0.94, 0.66, 0.1]), accent)
    for (const side of [-1, 1]) add('spear', kit.spear, kit.chrome, car, transform([side * 0.955, 0.78, 0.05]))
    if (type !== 'convertible') {
        add(`glass-${type}`, kit.glass[type], kit.glassMaterial, car, id)
        add(`pillars-${type}`, kit.pillars[type], kit.paint, car, id, accent)
        add(`roof-${type}`, kit.roofs[type], kit.paint, car, id, accent)
    } else {
        add('windscreen', kit.windscreen, kit.glassMaterial, car, transform([0, 1.18, -1.12], [0.5, 0, 0]))
        add('cockpit', kit.cockpit, kit.shadow, car, transform([0, 1.02, 0.1]))
        add('tonneau', kit.tonneau, kit.paint, car, transform([0, 1.04, 1.28]), accent)
    }
    // Shut lines: dark gaps on light paint; on dark paint, a fine lighter line where the panel edges catch the light.
    const shade = new THREE.Color(paint)
    add(`seams-${type}`, kit.detail[type].seams, kit.seam, car, id, shade.getHSL({}).l < 0.36 ? shade.multiplyScalar(1.9).addScalar(0.03).getStyle() : '#060606')
    add(`trim-${type}`, kit.detail[type].trim, kit.chrome, car, id)
    // Cabin: benches, dash, steering wheel, and whoever came to the show.
    const interior = INTERIORS[index % INTERIORS.length]
    for (const z of [0.55, -0.32]) {
        add('seat-back', kit.seatBack, kit.interior, car, transform([0, 1.12, z + 0.22], [-0.12, 0, 0]), interior)
        add('seat-base', kit.seatBase, kit.interior, car, transform([0, 0.98, z - 0.02]), interior)
    }
    add('dash', kit.dash, kit.interior, car, transform([0, 1.02, -1.08]), '#2a2624')
    add('inner-mirror', kit.innerMirror, kit.shadow, car, transform([0, 1.33, -1.02]))
    add('wheel', kit.wheel, kit.shadow, car, transform([-0.42, 1.14, -0.86], [-0.35, 0, 0]))
    const seats = [[-0.4, -0.3], [0.4, -0.3], [-0.35, 0.58], [0.38, 0.58]].filter(() => random() < people)
    for (const [x, z] of seats) {
        const lean = (random() - 0.5) * 0.12
        add('head', kit.head, kit.shadow, car, transform([x + lean, 1.27, z], [0, 0, 0], [1, 1.12, 1]))
        add('shoulders', kit.shoulders, kit.shadow, car, transform([x, 1.08, z + 0.02]))
    }
    // Wheels.
    for (const [x, z] of [[-0.86, 1.39], [0.86, 1.39], [-0.86, -1.41], [0.86, -1.41]]) {
        add('tire', kit.tire, kit.rubber, car, transform([x, 0.38, z]))
        const side = Math.sign(x)
        add('hub', kit.hub, kit.rim, car, transform([x, 0.38, z]), PAINTS[index % PAINTS.length][0])
        add('whitewall', kit.whitewall, kit.whitewallMaterial, car, transform([x + side * 0.135, 0.38, z], [0, side < 0 ? Math.PI : 0, 0]))
        add('hubcap', kit.hubcap, kit.capChrome, car, transform([x + side * 0.128, 0.38, z], [0, side < 0 ? Math.PI : 0, 0], [1, 0.84, 0.84]))
        add('cap-ring', kit.capRing, kit.chrome, car, transform([x + side * 0.165, 0.38, z], [0, side < 0 ? Math.PI : 0, 0]))
        add('spinner', kit.spinner, kit.chrome, car, transform([x + side * 0.195, 0.38, z], [0, side < 0 ? Math.PI : 0, 0]))
    }
    // Chrome: bumpers with overriders, grille, lamp bezels, mirrors.
    for (const z of [-2.4, 2.38]) {
        add('bumper', kit.bumper, kit.chrome, car, transform([0, 0.44, z]))
        for (const x of [-0.5, 0.5]) add('overrider', kit.overrider, kit.chrome, car, transform([x, 0.52, z + Math.sign(z) * 0.05]))
    }
    add('grille', kit.grille, kit.shadow, car, transform([0, 0.64, -2.43]))
    add('grille-bars', kit.grilleBars, kit.chrome, car, id)
    for (const x of [-0.64, 0.64]) {
        add('pod', kit.pod, kit.paint, car, transform([x, 0.78, -2.385]), paint)
        add('bezel', kit.bezel, kit.chrome, car, transform([x, 0.78, -2.39]))
        add('headlamp', kit.lamp, kit.headlamp, car, transform([x, 0.78, -2.4], [0, Math.PI, 0]))
        add('tail', kit.tailLamp, kit.tail, car, transform([x * 1.2, 0.86, 2.32]))
        const world = new THREE.Vector3(x * 1.2, 0.86, 2.5).applyMatrix4(car)
        lamps.push({ position: world.toArray(), color: '#ff2a1c' })
    }
    add('mirror', kit.mirror, kit.chrome, car, transform([-0.98, 1.06, -0.95]))
    // Door handles, a hood ornament and the tailpipe.
    for (const side of [-1, 1]) add('handle', kit.handle, kit.chrome, car, transform([side * 0.935, 0.87, -0.12]))
    add('ornament', kit.ornament, kit.chrome, car, transform([0, 0.975, -2.02]))
    add('exhaust', kit.exhaust, kit.chrome, car, transform([0.55, 0.27, 2.42]))
    add('plate', kit.plate, kit.plateMaterial, car, transform([0, 0.62, 2.45]))
    if (index % 2 === 0) add('antenna', kit.antenna, kit.chrome, car, transform([0.8, 1.4, -1.9], [0, 0, 0.08]))
    return lamps
}

// Every car's parts, one batch per material, so the whole lot draws in a few
// calls and the cars out of view are skipped.
function carBatches(kit, place) {
    const byMaterial = new Map()
    const add = (key, geometry, material, car, local, color) => {
        if (!byMaterial.has(material)) byMaterial.set(material, [])
        byMaterial.get(material).push({ geometry, matrix: car.clone().multiply(local), color })
    }
    const lamps = place(add)
    return { batches: [...byMaterial].map(([material, items]) => [material, items]), lamps }
}

function Cars({ cars, tint }) {
    const kit = getCarKit()
    const { batches, lamps } = useMemo(() => {
        const random = seeded(77)
        return carBatches(kit, add => cars.flatMap((obstacle, index) => addCarParts(kit, add,
            transform([obstacle.position[0], 0, obstacle.position[2]], [0, obstacle.rotationY, 0]), index, random)))
    }, [cars, kit])
    // The screen's light faintly fills each cabin.
    useLayoutEffect(() => {
        kit.interior.emissive.set(tint ?? '#ffffff')
    }, [kit, tint])
    return <group>
        <Batched name="cars" batches={batches} />
        <GlowPoints items={lamps} size={0.9} opacity={0.85} />
    </group>
}

// A latecomer: a car rolls in off the road through the gate with its lamps
// on, its beams swinging across the lot as it comes down the lane, noses
// into the free bay at the end of the back row and puts its lights out. Once
// the happening is over it stays until nobody is looking its way, then it is
// gone. It is solid all the while: it moves the room's own obstacle for it
// (see driveInObstacles), and it never drives into a visitor. It slows and
// waits while one stands in its way (or near its path ahead), then goes on.
const ARRIVAL = { drive: 1.5, park: 26 }
// How near (m, beyond its footprint) a visitor holds it up: a wheelchair's reach and a little more.
const ARRIVAL_CLEARANCE = 0.95
const ARRIVAL_LOOKAHEAD = 1.4
function ArrivingCar({ state, world }) {
    const kit = getCarKit()
    const { batches } = useMemo(() => carBatches(kit, add => addCarParts(kit, add, transform(), 6, seeded(41), { type: 'sedan', paint: ['#5e9ad6', '#f0ebe0'], people: 0.7 })), [kit])
    const curve = useMemo(() => driveInArrivalCurve(), [])
    const length = useMemo(() => curve.getLength(), [curve])
    const obstacle = useMemo(() => world.obstacles.find(item => item.moving === 'drive-in-arrival') ?? null, [world])
    const home = useMemo(() => obstacle && { position: [...obstacle.position], size: [...obstacle.size], rotationY: obstacle.rotationY }, [obstacle])
    // Back to its hiding place (inside a leg of the screen) when the room goes.
    useLayoutEffect(() => () => {
        if (!obstacle) return
        obstacle.position.splice(0, 3, ...home.position)
        obstacle.size.splice(0, 3, ...home.size)
        obstacle.rotationY = home.rotationY
    }, [obstacle, home])
    const materials = useMemo(() => ({ head: glowSprite('#fff3da'), tail: glowSprite('#ff3424'), haze: glowSprite('#ffeccc', 2.4),
        pool: new THREE.MeshBasicMaterial({ map: glowTexture(1.2), color: '#fff0d4', transparent: true, opacity: 0, depthWrite: false,
            blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }),
        shadow: new THREE.MeshBasicMaterial({ map: glowTexture(0.8), color: '#000000', transparent: true, opacity: 0.55, depthWrite: false,
            polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }) }), [])
    useLayoutEffect(() => () => Object.values(materials).forEach(material => material.dispose()), [materials])
    const group = useRef(null)
    const beams = useRef(null)
    const lamps = useRef(null)
    // This occurrence's own clock: it stands still while the car waits.
    const run = useRef({ start: -1, clock: 0, rate: 1, parkedAt: -1, cues: 0 })
    const scratch = useMemo(() => ({ point: new THREE.Vector3(), tangent: new THREE.Vector3(), view: new THREE.Vector3(), forward: new THREE.Vector3(),
        probe: { position: [0, 0.7, 0], size: [DRIVE_IN_MOVING.width, 1.4, DRIVE_IN_MOVING.length], rotationY: 0 } }), [])
    // The car's pose `along` (m) its way, into `probe`.
    const pose = along => {
        const u = Math.min(1, Math.max(0, along / length))
        curve.getPointAt(u, scratch.point)
        const { probe } = scratch
        probe.position[0] = scratch.point.x
        probe.position[2] = scratch.point.z
        if (u >= 0.999) probe.rotationY = DRIVE_IN_ARRIVAL_BAY.rotationY
        else {
            curve.getTangentAt(u, scratch.tangent)
            probe.rotationY = Math.atan2(-scratch.tangent.x, -scratch.tangent.z)
        }
        return probe
    }
    const distance = clock => THREE.MathUtils.smootherstep(clock, ARRIVAL.drive, ARRIVAL.park) * length
    const inTheWay = (along, at, reach) => intersectsObstacle(at.x, at.z, pose(along), reach)
    const hide = () => {
        if (group.current?.visible) group.current.visible = false
        if (obstacle && obstacle.size[0]) {
            obstacle.position.splice(0, 3, ...home.position)
            obstacle.size.splice(0, 3, ...home.size)
            obstacle.rotationY = home.rotationY
        }
    }
    useFrame(({ camera }, delta) => {
        const target = group.current
        if (!target) return
        const own = run.current
        const visitor = camera.position
        if (!state.live) {
            // Over: gone, unless it is in plain view (then it waits).
            if (target.visible) {
                camera.getWorldDirection(scratch.forward)
                scratch.view.subVectors(target.position, camera.position)
                const away = scratch.view.length()
                if (away < 70 && scratch.view.dot(scratch.forward) / away > 0.45) return
            }
            own.start = -1
            hide()
            return
        }
        if (own.start !== state.start) {
            // A new arrival, or one under way as the visitor comes in: join it,
            // unless that would put the car on top of them (then it starts from the road).
            Object.assign(own, { start: state.start, clock: state.elapsed, rate: 1, parkedAt: -1, cues: 0 })
            if (inTheWay(distance(own.clock), visitor, ARRIVAL_CLEARANCE)) own.clock = 0
            if (own.clock >= ARRIVAL.park) own.parkedAt = own.clock
        }
        // Ease off for a visitor near its way ahead; never move onto one.
        const step = Math.min(delta, 0.1)
        const now = distance(own.clock)
        const blocked = now < length - 1e-3 && (inTheWay(Math.min(length, now + ARRIVAL_LOOKAHEAD), visitor, ARRIVAL_CLEARANCE)
            || inTheWay(distance(own.clock + step), visitor, ARRIVAL_CLEARANCE))
        own.rate = THREE.MathUtils.damp(own.rate, blocked ? 0 : 1, 6, step)
        const next = own.clock + step * own.rate
        if (!inTheWay(distance(next), visitor, ARRIVAL_CLEARANCE)) own.clock = next
        else own.rate = 0
        const t = own.clock
        const at = pose(distance(t))
        target.visible = true
        target.position.set(at.position[0], 0, at.position[2])
        target.rotation.y = at.rotationY
        if (obstacle) {
            obstacle.position[0] = at.position[0]
            obstacle.position[2] = at.position[2]
            obstacle.size[0] = DRIVE_IN_MOVING.width
            obstacle.size[2] = DRIVE_IN_MOVING.length
            obstacle.rotationY = at.rotationY
        }
        if (own.parkedAt < 0 && t >= ARRIVAL.park) own.parkedAt = t
        // Headlamps up the lane, then out once it has stopped; brake lights as it pulls up.
        const lit = Math.min(1, t / 1.5) * (1 - THREE.MathUtils.smoothstep(t, ARRIVAL.park + 0.8, ARRIVAL.park + 1.6))
        const braking = Math.max(THREE.MathUtils.smoothstep(t, ARRIVAL.park - 2.5, ARRIVAL.park - 0.5), t < ARRIVAL.park ? 1 - own.rate : 0)
        const tail = (0.45 + 0.55 * braking) * (1 - THREE.MathUtils.smoothstep(t, ARRIVAL.park + 2.5, ARRIVAL.park + 3.5)) * Math.min(1, t / 1.5)
        materials.head.opacity = 0.9 * lit
        materials.haze.opacity = 0.25 * lit
        materials.pool.opacity = 0.45 * lit
        materials.tail.opacity = 0.85 * tail
        if (lamps.current) lamps.current.visible = lit > 0.01 || tail > 0.01
        beams.current?.children.forEach(beam => { beam.material.uniforms.opacity.value = 0.32 * lit })
        // Its engine as it comes in off the road and down the lane, and the doors once it has parked.
        const [bx, , bz] = [DRIVE_IN_ARRIVAL_BAY.x, 0, DRIVE_IN_ARRIVAL_BAY.z]
        if (happeningStarted(state)) playMuseumSound('room-car', { at: [-15, 0.6, 6], reach: 34 })
        if (own.cues === 0 && t >= 12) {
            own.cues = 1
            if (t < 13) playMuseumSound('room-car', { at: [at.position[0], 0.6, at.position[2]], reach: 34, volume: 0.8 })
        }
        if (own.cues === 1 && own.parkedAt >= 0 && t >= own.parkedAt + 3) {
            own.cues = 2
            if (t < own.parkedAt + 3.6) playMuseumSound('thud', { at: [bx, 0.8, bz], reach: 20, volume: 0.35 })
        }
        if (own.cues === 2 && t >= own.parkedAt + 4.4) {
            own.cues = 3
            if (t < own.parkedAt + 5) playMuseumSound('thud', { at: [bx, 0.8, bz], reach: 20, volume: 0.3 })
        }
    })
    return <group ref={group} visible={false}>
        <Batched name="arriving-car" batches={batches} />
        <mesh material={materials.shadow} position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}><planeGeometry args={[3.0, 6.2]} /></mesh>
        <group ref={lamps}>
            {[-0.64, 0.64].map(side => <sprite key={`h${side}`} material={materials.head} position={[side, 0.8, -2.6]} scale={[1.6, 1.6, 1]} renderOrder={4} />)}
            {[-0.77, 0.77].map(side => <sprite key={`t${side}`} material={materials.tail} position={[side, 0.86, 2.5]} scale={[1.1, 1.1, 1]} renderOrder={4} />)}
            <sprite material={materials.haze} position={[0, 1.1, -5]} scale={[7, 7, 1]} renderOrder={4} />
            <mesh material={materials.pool} position={[0, 0.03, -7.2]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}><planeGeometry args={[4.4, 8]} /></mesh>
            <group ref={beams}>
                {[-0.64, 0.64].map(side => <LightBeam key={side} from={[side, 0.78, -2.5]} to={[side * 1.8, 0.1, -11]} radiusFrom={0.1} radiusTo={1.6}
                    color="#fff2d8" opacity={0.2} />)}
            </group>
        </group>
    </group>
}

// ------------------------------------------------------------------- screen

// The screen: a panelled white face on a steel lattice tower, photo projected on it.
function ScreenTower({ screen, photo, portal, reelStart, life }) {
    const steel = useMemo(() => detailed('rust', { color: '#4c4f52', metalness: 0.75, roughness: 0.45, envMap: nightEnvironment(), envMapIntensity: 0.8 },
        { tile: 1.6, stain: ['#5a3624', 0.4] }), [])
    const panel = useMemo(() => {
        const map = screenPanelTexture()
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 0.3, roughness: [0.95, 0.84] }), emissive: '#2a2c30',
            emissiveIntensity: 0.55, emissiveMap: map })
    }, [])
    const [x, y, z] = screen.position
    const panelWidth = 18
    const panelHeight = 10.4
    const panelBottom = y - panelHeight / 2
    const braces = useMemo(() => {
        const items = []
        for (const side of [-1, 1]) {
            for (let level = 0; level < 6; level += 1) {
                const yy = 0.4 + level * 1.0
                items.push({ position: [side * 7.5, yy + 0.5, z - 0.75], rotation: [0, 0, side * 0.78] })
                items.push({ position: [side * 7.5, yy + 0.5, z - 0.75], rotation: [0, 0, -side * 0.78] })
            }
        }
        // Girders behind the face, glimpsed past its edges.
        for (let level = 0; level < 5; level += 1) items.push({ position: [x, panelBottom + 1 + level * 2.1, z - 0.6], rotation: [0, 0, Math.PI / 2], scale: [1.4, panelWidth / 1.42, 1.4] })
        return items
    }, [x, z, panelBottom])
    const brace = useMemo(() => new THREE.BoxGeometry(0.07, 1.42, 0.07), [])
    const legs = useMemo(() => [-1, 1].flatMap(side => [-0.5, 0.5].map(offset => ({ position: [side * 7.5 + offset, (panelBottom + 1.2) / 2, z - 0.75], scale: [1, panelBottom + 1.2, 1] }))), [panelBottom, z])
    const leg = useMemo(() => new THREE.BoxGeometry(0.16, 1, 0.16), [])
    // The picture's glow follows what is on the screen: bright for the
    // runout's white, nearly gone while the lamp is doused, grey for the leader.
    const light = useRef(null)
    // When the projector stumbles (DriveInLife), the picture jumps and drops out.
    const picture = useRef(null)
    const dark = useMemo(() => new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), [])
    useLayoutEffect(() => () => dark.dispose(), [dark])
    const darkMesh = useRef(null)
    useFrame(() => {
        const state = reelAt(seconds() - reelStart.current)
        const showing = state.flash > 0 ? 1 + 0.6 * state.flash : state.count >= 0 ? 0.6 : 0.12
        const level = (1 + (showing - 1) * state.overlay) * (1 - 0.85 * life.hiccup)
        light.current?.children.forEach((glow, index) => { glow.material.opacity = (index ? 0.08 : 0.2) * level })
        if (picture.current) picture.current.position.y = life.jitter
        dark.opacity = life.hiccup * 0.9
        if (darkMesh.current) darkMesh.current.visible = life.hiccup > 0.005
    })
    return <group>
        <Instances geometry={leg} material={steel} items={legs} />
        <Instances geometry={brace} material={steel} items={braces} />
        {/* Back framing and a catwalk with a rail under the face. */}
        <mesh material={steel} position={[x, y, z - 0.3]}><boxGeometry args={[panelWidth + 0.6, panelHeight + 0.6, 0.3]} /></mesh>
        <mesh material={steel} position={[x, panelBottom - 0.9, z + 0.2]}><boxGeometry args={[panelWidth + 0.4, 0.08, 0.9]} /></mesh>
        <mesh material={steel} position={[x, panelBottom - 0.25, z + 0.62]}><boxGeometry args={[panelWidth + 0.4, 0.04, 0.04]} /></mesh>
        <mesh position={[x, y, z - 0.08]} material={panel}>
            <planeGeometry args={[panelWidth, panelHeight]} />
        </mesh>
        <group position={[x, y, z]}>
            <group ref={picture}>
                <PhotoScreen photo={photo} width={screen.width} height={screen.height} portal={portal}
                    effect={{ brightness: 1.08, vignette: 0.32, tint: '#fff4e2' }} />
            </group>
            <mesh ref={darkMesh} material={dark} position={[0, 0, 0.045]} visible={false} renderOrder={3}><planeGeometry args={[screen.width + 0.1, screen.height + 0.1]} /></mesh>
            {/* The runout, the dark and the countdown while the reel is changed. */}
            <group position={[0, 0, 0.03]}><LeaderOverlay width={screen.width} height={screen.height} reelStart={reelStart} /></group>
        </group>
        <group ref={light}>
            <Glow position={[x, y, z + 0.6]} color={photo?.tint ?? '#ffffff'} size={30} opacity={0.2} softness={2.6} />
            {/* Haze lit by the picture, low over the lot in front of it. */}
            <Glow position={[x, 1.6, z + 6]} color={photo?.tint ?? '#ffffff'} size={26} opacity={0.08} softness={2.8} />
        </group>
    </group>
}

// --------------------------------------------------------------- buildings

function wallMaterial() {
    const map = stuccoTexture()
    return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 0.22, roughness: [0.94, 0.84] }) })
}

// The building at the back of the lot (museumDriveInLot.js): the projection
// tower in the middle, the snack stand to its right, the restrooms to its left.
const BOOTH = DRIVE_IN_BUILDING.tower
const STAND = DRIVE_IN_BUILDING.stand
// The rewind room's window beside the tower's door (the exit portal), and the popcorn machine on the stand's
// outside counter shelf (0.42 deep from the wall, its top just under the window's sill trim), clear of the sash and frame.
const REEL_WINDOW = [2.1, 1.85, TOWER.front]
const POPCORN_SPOT = [0.42, 0.965, 2.54]
// The tower's poster case and wall lamp, its sign, the stand's windows and neon, glowing.
const BOOTH_GLOWS = [{ position: [-2.1, 1.75, TOWER.front + 0.45], color: '#ffcf9a', size: 2.4, opacity: 0.3 },
    { position: [-2.1, 2.88, TOWER.front + 0.3], color: '#ffcf8f', size: 2.2, opacity: 0.75 },
    { position: [0, 7.42, 1.9], color: '#56dfff', size: 5, opacity: 0.35 }]
const STAND_GLOWS = [{ position: [0, 1.6, 2.9], color: '#ffbf75', size: 8, opacity: 0.42 }, { position: [0, 4.4, 1.0], color: '#ff4f7a', size: 6.5, opacity: 0.5 }]
const MARQUEE_GLOWS = [{ position: [0, 7.0, 0.6], color: '#ff5aa0', size: 8, opacity: 0.32 }, { position: [0, 4.55, 0.6], color: '#fff0d0', size: 6, opacity: 0.22 },
    { position: [0, 8.9, 0.3], color: '#ffcf6a', size: 3, opacity: 0.5 }]
const PROJECTOR = inFrame(BOOTH, [0, TOWER.port, TOWER.booth.front - 0.4])
const PROJECTOR_PORT = inFrame(BOOTH, [0, TOWER.port, TOWER.booth.front + 0.05])
const SNACKS_SIGN = inFrame(STAND, [0, 4.4, 0.6])
const MARQUEE_SIGN = inFrame(DRIVE_IN_MARQUEE, [0, 7, 0.4])
const SHELF = new THREE.BoxGeometry(1.7, 0.08, 0.42)
// Stainless counter shelves, scuffed by trays.
const SHELF_MATERIAL = detailed('steel', { color: '#d8d2c4', metalness: 0.5, roughness: 0.3 })

// The projection tower: a stucco ground floor (the exit portal stands at
// its door; the rewind room's window and a poster case either side) with
// the teal roof slab and checker band of the stand beside it, and on it the
// projection booth, its port to the screen and the STARLIGHT sign on its roof.
function ProjectionTower({ reelStart, scope, active, stucco }) {
    const materials = useMemo(() => ({
        stucco,
        teal: detailed('paint', { color: '#2e6f73', roughness: 0.6, metalness: 0.2, vertexColors: true }),
        red: detailed('paint', { color: '#8a2c2c', roughness: 0.55, metalness: 0.1, vertexColors: true }),
        checker: tileMaterial(),
        case: detailed('steel', { color: '#2a2a2c', metalness: 0.6, roughness: 0.35, vertexColors: true }),
        // The rewind window's frame (plain meshes, no vertex colours).
        trim: detailed('paint', { color: '#8a2c2c', roughness: 0.55, metalness: 0.1 }),
    }), [stucco])
    useLayoutEffect(() => () => ['teal', 'red', 'checker', 'case', 'trim'].forEach(key => materials[key].dispose()), [materials])
    const trim = materials.trim
    const parts = useMemo(() => {
        const add = partsBuilder()
        const { width, depth } = BOOTH
        const { ground, roof, booth } = TOWER
        add.add('stucco', box(width, ground, depth), [0, ground / 2, 0])
        add.add('teal', box(width + 0.1, 0.3, depth + 0.1), [0, 0.15, 0])
        add.add('checker', box(width + 0.2, 0.16, depth + 0.2), [0, ground - 0.08, 0])
        add.add('teal', box(width + 0.4, roof - ground, depth + 0.4), [0, (ground + roof) / 2, 0])
        const boothZ = booth.front - booth.depth / 2
        add.add('stucco', box(booth.width, booth.top - roof, booth.depth), [0, (roof + booth.top) / 2, boothZ])
        add.add('checker', box(booth.width + 0.2, 0.12, booth.depth + 0.2), [0, booth.top - 0.06, boothZ])
        add.add('red', box(booth.width + 0.4, booth.roof - booth.top, booth.depth + 0.4), [0, (booth.top + booth.roof) / 2, boothZ])
        // The poster case on the ground floor's front.
        add.add('case', box(1.12, 1.6, 0.06), [-2.1, 1.75, TOWER.front + 0.03])
        // The wall lamp over it.
        add.add('case', box(0.22, 0.18, 0.34), [-2.1, 2.98, TOWER.front + 0.17])
        return add.build()
    }, [])
    // Changing the reel: the visitor asks at the rewind room's window, where
    // the feed reel turns; the screen, the beam and the lamp do the rest.
    const reelSpot = useMemo(() => inFrame(BOOTH, [REEL_WINDOW[0], REEL_WINDOW[1], REEL_WINDOW[2] + 0.1]), [])
    const ticked = useRef(Infinity)
    useMuseumProp({
        id: 'drivein-reel', scope, active, radius: 0.55, position: reelSpot,
        label: 'Change the reel',
        onUse: () => {
            if (seconds() - reelStart.current < REEL_SECONDS) return false
            reelStart.current = seconds()
            ticked.current = 0
            playMuseumSound('click', { at: reelSpot })
        },
    })
    const lamp = useRef(null)
    const lampGlow = useRef(null)
    useFrame(() => {
        const t = seconds() - reelStart.current
        // The douser's clunk, the new reel's latch and the leader's ticks.
        for (const [index, mark] of REEL_TICKS.entries()) {
            if (ticked.current < mark && t >= mark) playMuseumSound(index ? 'click' : 'thud', { at: reelSpot, volume: index ? 0.7 : 0.4 })
        }
        ticked.current = t
        const state = reelAt(t)
        lamp.current?.color.setScalar(state.lamp)
        if (lampGlow.current) lampGlow.current.children[0].material.opacity = 0.95 * state.lamp
    })
    const sign = useMemo(() => signTexture('drivein-booth', 512, 128, (context, width, height) => {
        context.fillStyle = '#101418'
        context.fillRect(0, 0, width, height)
        context.font = 'bold 74px "Trebuchet MS", sans-serif'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.shadowColor = '#7fe9ff'
        context.shadowBlur = 22
        context.fillStyle = '#c9f7ff'
        context.fillText('STARLIGHT', width / 2, height / 2 + 4)
    }), [])
    const poster = useMemo(() => signTexture('drivein-poster2', 256, 384, (context, width, height) => {
        const gradient = context.createLinearGradient(0, 0, 0, height)
        gradient.addColorStop(0, '#1c2f5a')
        gradient.addColorStop(0.6, '#b8452e')
        gradient.addColorStop(1, '#f2b35a')
        context.fillStyle = gradient
        context.fillRect(0, 0, width, height)
        context.fillStyle = '#ffe9c2'
        context.beginPath(); context.arc(width * 0.62, height * 0.5, 40, 0, Math.PI * 2); context.fill()
        context.fillStyle = '#1a1410'
        context.beginPath(); context.moveTo(0, height * 0.72)
        for (let x = 0; x <= width; x += 16) context.lineTo(x, height * (0.66 + 0.05 * Math.sin(x * 0.05)))
        context.lineTo(width, height); context.lineTo(0, height); context.fill()
        context.fillStyle = '#fff4dc'
        context.font = 'bold 34px Georgia, serif'
        context.textAlign = 'center'
        context.fillText('COMING', width / 2, 58)
        context.fillText('SOON', width / 2, 96)
        context.strokeStyle = '#f5d9a0'
        context.lineWidth = 6
        context.strokeRect(5, 5, width - 10, height - 10)
    }), [])
    const { booth, port } = TOWER
    const signRoof = booth.roof
    return <group name="projection-tower" position={BOOTH.position} rotation={[0, BOOTH.rotationY, 0]}>
        <Merged parts={parts} materials={materials} />
        <RoofGravel width={BOOTH.width + 0.3} depth={BOOTH.depth + 0.3} y={TOWER.roof + 0.002} />
        <group position={[0, 0, booth.front - booth.depth / 2]}><RoofGravel width={booth.width + 0.3} depth={booth.depth + 0.3} y={booth.roof + 0.002} /></group>
        {/* The projection port, the lamp glowing in it. */}
        <mesh position={[0, port, booth.front + 0.005]}><planeGeometry args={[1.3, 0.7]} /><meshBasicMaterial ref={lamp} color="#fff3d0" toneMapped={false} /></mesh>
        <group ref={lampGlow}><Glow position={[0, port, booth.front + 0.15]} color="#fff1cf" size={2.6} opacity={0.95} /></group>
        <ReelWindow position={REEL_WINDOW} rotationY={0} trim={trim} reelStart={reelStart} />
        <TowerFittings env={nightEnvironment()} />
        <mesh position={[-2.1, 1.75, TOWER.front + 0.062]}><planeGeometry args={[0.96, 1.44]} /><meshBasicMaterial map={poster} toneMapped={false} /></mesh>
        <mesh position={[-2.1, 2.885, TOWER.front + 0.17]} rotation={[Math.PI / 2, 0, 0]}><planeGeometry args={[0.2, 0.3]} />
            <meshBasicMaterial color="#ffe2b4" toneMapped={false} side={THREE.DoubleSide} /></mesh>
        <SignFrame name="booth-sign" width={3.6} height={1.0} y={signRoof + 0.62} roof={signRoof} face={1.5} depth={0.12} env={nightEnvironment()} />
        <mesh position={[0, signRoof + 0.62, 1.505]}><planeGeometry args={[3.4, 0.85]} /><meshBasicMaterial map={sign} toneMapped={false} /></mesh>
        <GlowSprites items={BOOTH_GLOWS} />
    </group>
}

function ConcessionStand({ scope, active, stucco }) {
    const neon = useMemo(() => signTexture('drivein-snacks', 512, 160, (context, width, height) => {
        context.clearRect(0, 0, width, height)
        context.font = 'italic bold 96px "Brush Script MT", "Trebuchet MS", cursive'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.shadowColor = '#ff4f7a'
        context.shadowBlur = 26
        context.strokeStyle = '#ff8fa8'
        context.lineWidth = 5
        context.strokeText('Snacks', width / 2, height / 2)
        context.fillStyle = '#ffe1e8'
        context.fillText('Snacks', width / 2, height / 2)
    }), [])
    const shell = useMemo(() => standShell(STAND_WINDOWS), [])
    useLayoutEffect(() => () => shell.dispose(), [shell])
    // The teal roof slab and plinth (painted concrete), the tile band and the canvas awning.
    const standMaterials = useMemo(() => ({
        slab: detailed('paint', { color: '#2e6f73', roughness: 0.5, metalness: 0.2 }, { tile: 1.8 }),
        tiles: tileMaterial(),
        plinth: detailed('concrete', { color: '#2e6f73', roughness: 0.7 }, { stain: ['#24312e', 0.35] }),
        awning: detailed('cloth', { map: awningTexture(), side: THREE.DoubleSide, roughness: 0.8 }, CANVAS),
    }), [])
    useLayoutEffect(() => () => Object.values(standMaterials).forEach(material => material.dispose()), [standMaterials])
    return <group name="concession-stand" position={STAND.position} rotation={[0, STAND.rotationY, 0]}>
        <mesh material={stucco} geometry={shell} />
        <StandInterior windows={STAND_WINDOWS} />
        <mesh material={standMaterials.slab} position={[0, 3.48, 0]}><boxGeometry args={[7.4, 0.16, 5]} /></mesh>
        <mesh material={standMaterials.tiles} position={[0, 3.32, 0]}><boxGeometry args={[7.2, 0.16, 4.8]} /></mesh>
        <mesh material={standMaterials.plinth} position={[0, 0.15, 0]}><boxGeometry args={[7.1, 0.3, 4.7]} /></mesh>
        {/* Serving windows, warm inside, each with its counter shelf. */}
        <Instances geometry={SHELF} material={SHELF_MATERIAL} items={STAND_WINDOWS.map(x => ({ position: [x, 0.925, 2.5] }))} />
        {/* Striped awning. */}
        <mesh material={standMaterials.awning} position={[0, 2.725, 2.85]} rotation={[-1.037, 0, 0]}><planeGeometry args={[7.2, 1.278]} /></mesh>
        <StandFittings env={nightEnvironment()} />
        <StandRoof env={nightEnvironment()} />
        <PopcornMachine frame={STAND} local={POPCORN_SPOT} envMap={nightEnvironment()} scope={scope} active={active} />
        {/* Neon script on the roof, on its framed backer. */}
        <SignFrame name="snacks-sign" width={4.5} height={1.5} y={4.42} roof={3.56} face={0.56} depth={0.12} posts={[-0.35, 0, 0.35]} backer="#123236"
            env={nightEnvironment()} />
        <mesh position={[0, 4.4, 0.565]}><planeGeometry args={[4.2, 1.3]} /><meshBasicMaterial map={neon} transparent toneMapped={false} depthWrite={false} /></mesh>
        <GlowSprites items={STAND_GLOWS} />
    </group>
}

// A line of the letterboard, fitted inside the board with a margin: shrunk,
// then squeezed across if it is still too long.
function letterLine(context, text, centreX, y, width, size, min, weight = 'bold') {
    const font = at => `${weight} ${at}px "Trebuchet MS", "Arial Narrow", sans-serif`
    const fit = fitSignLine(at => { context.font = font(at); return context.measureText(text).width }, width, size, min)
    context.font = font(fit.size)
    context.save()
    context.translate(centreX, y)
    context.scale(fit.squeeze, 1)
    context.fillText(text, 0, 0)
    context.restore()
}

// A tall roadside marquee: neon name, chaser bulbs and a letterboard showing
// tonight's feature (the album). The boards hang between two poles (MarqueeFrame).
function Marquee({ position, rotationY, title }) {
    const name = useMemo(() => signTexture('drivein-marquee-name', 1024, 384, (context, width, height) => {
        context.fillStyle = '#0d2a35'
        context.fillRect(0, 0, width, height)
        context.strokeStyle = '#f6d58a'
        context.lineWidth = 10
        context.strokeRect(14, 14, width - 28, height - 28)
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.font = 'italic bold 170px "Brush Script MT", "Trebuchet MS", cursive'
        context.shadowColor = '#ff4f9a'
        context.shadowBlur = 30
        context.lineWidth = 8
        context.strokeStyle = '#ff7ab8'
        context.strokeText('Starlight', width / 2, height * 0.4)
        context.fillStyle = '#fff0f6'
        context.fillText('Starlight', width / 2, height * 0.4)
        context.font = 'bold 84px "Trebuchet MS", sans-serif'
        context.shadowColor = '#4fe3ff'
        context.strokeStyle = '#7febff'
        context.lineWidth = 5
        context.strokeText('DRIVE-IN', width / 2, height * 0.78)
        context.fillStyle = '#e9fdff'
        context.fillText('DRIVE-IN', width / 2, height * 0.78)
    }), [])
    const feature = (title || 'Tonight').toUpperCase().replace(/\s+/g, ' ').trim().slice(0, 40)
    const board = useMemo(() => signTexture(`drivein-letterboard2:${feature}`, 1024, 384, (context, width, height) => {
        context.fillStyle = '#fbf6e8'
        context.fillRect(0, 0, width, height)
        context.strokeStyle = 'rgba(0,0,0,0.12)'
        context.lineWidth = 3
        for (const y of [128, 256]) { context.beginPath(); context.moveTo(0, y); context.lineTo(width, y); context.stroke() }
        context.fillStyle = '#16120f'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        // Each line inside the board with 70 px to spare at either side.
        const room = width - 140
        letterLine(context, 'NOW SHOWING', width / 2, 66, room, 84, 60)
        context.fillStyle = '#b3221d'
        letterLine(context, feature, width / 2, 192, room, 96, 52)
        context.fillStyle = '#16120f'
        letterLine(context, 'DUSK TIL DAWN', width / 2, 320, room, 72, 52)
    }), [feature])
    const { bulbs, halos, rays } = useMemo(() => {
        const bulbs = [[], []]
        const halos = [[], []]
        const parent = transform(position, [0, rotationY, 0])
        let index = 0
        const ring = (cx, cy, width, height, spacing) => {
            const perimeter = []
            for (let x = -width / 2; x <= width / 2 + 1e-6; x += spacing) perimeter.push([x, height / 2], [x, -height / 2])
            for (let y = -height / 2 + spacing; y < height / 2 - 1e-6; y += spacing) perimeter.push([-width / 2, y], [width / 2, y])
            for (const [x, y] of perimeter) {
                const local = [cx + x, cy + y, 0.2]
                bulbs[index % 2].push({ position: local })
                halos[index % 2].push({ position: new THREE.Vector3(...local).applyMatrix4(parent).toArray(), color: '#ffd27a' })
                index += 1
            }
        }
        ring(0, 7.0, 5.4, 2.2, 0.3)
        // A starburst on top.
        const rays = Array.from({ length: 14 }, (_, ray) => ({ position: [0, 8.9, 0.05], rotation: [0, 0, ray / 14 * Math.PI * 2], scale: [1, 0.4 + (ray % 2) * 0.45, 1] }))
        return { bulbs, halos, rays }
    }, [position, rotationY])
    const bulbGeometry = useMemo(() => new THREE.SphereGeometry(0.055, 8, 6), [])
    const on = useMemo(() => [new THREE.MeshBasicMaterial({ color: '#ffe7a8', toneMapped: false }), new THREE.MeshBasicMaterial({ color: '#ffe7a8', toneMapped: false })], [])
    const haloMaterials = useMemo(() => [glowPointsMaterial(0.75, 0.9), glowPointsMaterial(0.75, 0.9)], [])
    const ray = useMemo(() => new THREE.BoxGeometry(0.06, 1.0, 0.04).translate(0, 0.55, 0), [])
    const gold = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffcf6a', toneMapped: false }), [])
    // The sign boxes: painted sheet steel, rain-streaked.
    const steel = useMemo(() => detailed('paint', { color: '#3d4247', metalness: 0.7, roughness: 0.4, envMap: nightEnvironment(), envMapIntensity: 1 }), [])
    // Chase: the two sets of bulbs trade places.
    useFrame(({ clock }) => {
        const phase = Math.floor(clock.elapsedTime * 2.6) % 2
        on.forEach((material, set) => { material.color.set(set === phase ? '#fff0c0' : '#6a4a22') })
        haloMaterials.forEach((material, set) => { material.opacity = set === phase ? 0.95 : 0.12 })
    })
    return <group>
        <group position={position} rotation={[0, rotationY, 0]}>
            <MarqueeFrame env={nightEnvironment()} />
            <mesh material={steel} position={[0, 7.0, -0.08]}><boxGeometry args={[5.8, 2.6, 0.3]} /></mesh>
            <mesh position={[0, 7.0, 0.08]}><planeGeometry args={[5.2, 1.95]} /><meshBasicMaterial map={name} toneMapped={false} /></mesh>
            <mesh material={steel} position={[0, 4.55, -0.06]}><boxGeometry args={[5.0, 1.9, 0.26]} /></mesh>
            <mesh position={[0, 4.55, 0.08]}><planeGeometry args={[4.7, 1.62]} /><meshBasicMaterial map={board} toneMapped={false} color="#f2ead6" /></mesh>
            {bulbs.map((items, set) => <Instances key={set} geometry={bulbGeometry} material={on[set]} items={items} />)}
            <Instances geometry={ray} material={gold} items={rays} />
            <mesh position={[0, 8.9, 0.08]}><circleGeometry args={[0.22, 16]} /><meshBasicMaterial color="#fff2c8" toneMapped={false} /></mesh>
            <GlowSprites items={MARQUEE_GLOWS} />
        </group>
        {halos.map((items, set) => <GlowPoints key={set} items={items} material={haloMaterials[set]} />)}
    </group>
}

// ---------------------------------------------------------------- dressing

// Tall lamp posts with a shaded head over the lot.
function LampPosts({ lamps }) {
    const parts = useMemo(() => {
        // Park-green enamel over cast steel.
        const steel = detailed('paint', { color: '#4f6f62', metalness: 0.35, roughness: 0.4, envMap: nightEnvironment(), envMapIntensity: 0.9 })
        const bulb = new THREE.MeshBasicMaterial({ color: '#fff0d2', toneMapped: false })
        const arm = new THREE.CylinderGeometry(0.045, 0.045, 1.3, 8).rotateZ(Math.PI / 2).translate(0.6, 0, 0)
        return [
            { geometry: new THREE.CylinderGeometry(0.08, 0.12, 6.2, 10), material: steel, local: [0, 3.1, 0] },
            { geometry: new THREE.CylinderGeometry(0.22, 0.28, 0.5, 10), material: steel, local: [0, 0.25, 0] },
            { geometry: arm, material: steel, local: [0, 6.0, 0] },
            { geometry: new THREE.ConeGeometry(0.42, 0.32, 16, 1, true), material: steel, local: [1.2, 6.0, 0] },
            { geometry: new THREE.CircleGeometry(0.34, 16).rotateX(Math.PI / 2), material: bulb, local: [1.2, 5.86, 0] },
        ]
    }, [])
    const items = useMemo(() => parts.map(({ local }) => lamps.map(([x, z, angle]) => {
        const [lx, ly, lz] = local
        return { position: [x + Math.cos(angle) * lx - Math.sin(angle) * lz, ly, z - Math.sin(angle) * lx - Math.cos(angle) * lz], rotation: [0, angle, 0] }
    })), [parts, lamps])
    const glows = useMemo(() => lamps.map(([x, z, angle]) => ({ position: [x + Math.cos(angle) * 1.2, 5.75, z - Math.sin(angle) * 1.2], color: '#ffcf94', size: 3.4, opacity: 0.75 })), [lamps])
    return <group>
        {parts.map(({ geometry, material }, index) => <Instances key={index} geometry={geometry} material={material} items={items[index]} />)}
        <GlowSprites items={glows} />
        <GlowPoints items={lamps.map(([x, z, angle]) => ({ position: [x + Math.cos(angle) * 1.2, 5.8, z - Math.sin(angle) * 1.2], color: '#fff2d8' }))} size={1.1} />
    </group>
}

function PicnicArea({ tables }) {
    const parts = useMemo(() => {
        const map = woodTexture()
        const wood = new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 2.4, roughness: [0.95, 0.7] }) })
        const legGeometry = new THREE.BoxGeometry(0.08, 0.95, 0.08)
        return [
            { geometry: new THREE.BoxGeometry(1.9, 0.06, 0.78), material: wood, local: [[0, 0.76, 0, 0]] },
            { geometry: new THREE.BoxGeometry(1.9, 0.05, 0.28), material: wood, local: [[0, 0.45, 0.62, 0], [0, 0.45, -0.62, 0]] },
            { geometry: new THREE.BoxGeometry(0.08, 0.06, 1.5), material: wood, local: [[-0.7, 0.4, 0, 0], [0.7, 0.4, 0, 0]] },
            { geometry: legGeometry, material: wood, local: [[-0.7, 0.4, 0.3, -0.55], [-0.7, 0.4, -0.3, 0.55], [0.7, 0.4, 0.3, -0.55], [0.7, 0.4, -0.3, 0.55]] },
        ]
    }, [])
    const items = useMemo(() => parts.map(({ local }) => tables.flatMap(([x, z, angle]) => local.map(([lx, ly, lz, tilt]) => ({
        position: [x + Math.cos(angle) * lx + Math.sin(angle) * lz, ly, z - Math.sin(angle) * lx + Math.cos(angle) * lz],
        rotation: [tilt, angle, 0],
    })))), [parts, tables])
    // Popcorn boxes and soda cups left on the tables.
    const props = useMemo(() => {
        const random = seeded(31)
        const cups = []
        const boxes = []
        for (const [x, z] of tables) {
            for (let index = 0; index < 2; index += 1) {
                const position = [x + (random() - 0.5) * 1.4, 0.79, z + (random() - 0.5) * 0.4]
                if (index) cups.push({ position: [position[0], 0.86, position[2]], color: random() < 0.5 ? '#e23d3d' : '#f2efe8' })
                else boxes.push({ position: [position[0], 0.87, position[2]], rotation: [0, random() * 3, 0] })
            }
        }
        return { cups, boxes }
    }, [tables])
    const cup = useMemo(() => new THREE.CylinderGeometry(0.045, 0.035, 0.14, 10), [])
    const box = useMemo(() => new THREE.BoxGeometry(0.11, 0.16, 0.08), [])
    const paper = useMemo(() => detailed('cloth', { color: '#ffffff', roughness: 0.7 }, { tile: 0.1, weave: 0.2 }), [])
    const popcorn = useMemo(() => new THREE.MeshStandardMaterial({ map: awningTexture(), roughness: 0.7 }), [])
    return <group>
        {parts.map(({ geometry, material }, index) => <Instances key={index} geometry={geometry} material={material} items={items[index]} />)}
        <Instances geometry={cup} material={paper} items={props.cups} />
        <Instances geometry={box} material={popcorn} items={props.boxes} />
    </group>
}

function TrashBins({ bins }) {
    const can = useMemo(() => new THREE.CylinderGeometry(0.3, 0.27, 0.9, 16), [])
    const lid = useMemo(() => new THREE.SphereGeometry(0.31, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), [])
    // Painted steel bins, dented and grimy.
    const metal = useMemo(() => detailed('paint', { color: '#2d5d58', metalness: 0.5, roughness: 0.45, envMap: nightEnvironment(), envMapIntensity: 1 }, { tile: 0.6 }), [])
    return <group>
        <Instances geometry={can} material={metal} items={bins.map(([x, z]) => ({ position: [x, 0.45, z] }))} />
        <Instances geometry={lid} material={metal} items={bins.map(([x, z]) => ({ position: [x, 0.9, z] }))} />
    </group>
}

// Warm bulbs and pennant bunting strung on sagging wires.
function strandParts(lights, bunting) {
    return prebuilt(`drivein-strands:${lights}:${bunting}`, () => {
        const random = seeded(13)
        const lines = []
        const bulbs = []
        const flags = []
        const colours = ['#d8322c', '#f3efe4', '#2f6fbf', '#f2c230', '#2f9c95']
        for (const [a, b, sag] of lights) {
            const points = catenary(a, b, sag, 18)
            lines.push(points)
            points.forEach((point, index) => {
                if (index % 2 === 1) bulbs.push({ position: [point[0], point[1] - 0.08, point[2]], color: random() < 0.15 ? '#ffb27a' : '#ffd9a0' })
            })
        }
        for (const [a, b, sag] of bunting) {
            const steps = Math.max(6, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.42))
            const points = catenary(a, b, sag, steps)
            lines.push(points)
            points.forEach((point, index) => {
                if (!index) return
                const previous = points[index - 1]
                // No pennant right at either end, where the line is tied off.
                if (index === 1 || index === points.length - 1) return
                const mid = previous.map((value, axis) => (value + point[axis]) / 2)
                flags.push({ position: mid, rotation: [0, -Math.atan2(point[2] - previous[2], point[0] - previous[0]), Math.atan2(point[1] - previous[1], Math.hypot(point[0] - previous[0], point[2] - previous[2]))],
                    color: colours[index % colours.length] })
            })
        }
        // The wires as thin cables, a socket over each bulb.
        const parts = lines.map(points => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point))), points.length * 2, 0.009, 4, false).toNonIndexed())
        for (const { position: [x, y, z] } of bulbs) parts.push(new THREE.CylinderGeometry(0.02, 0.026, 0.07, 8).translate(x, y + 0.085, z).toNonIndexed())
        const wire = mergeGeometries(parts)
        parts.forEach(part => part.dispose())
        // Each span's bounds, for clipping checks in development.
        wire.userData.parts = lines.flatMap(points => points.slice(1).map((point, index) => new THREE.Box3().setFromPoints([new THREE.Vector3(...points[index]),
            new THREE.Vector3(...point)]).expandByScalar(0.01)))
        return { wire, bulbs, flags }
    })
}

function Strands({ lights = [], bunting = [], poles = [] }) {
    const { wire, bulbs, flags } = useMemo(() => strandParts(lights, bunting), [lights, bunting])
    useLayoutEffect(() => () => wire.dispose(), [wire])
    const bulb = useMemo(() => new THREE.SphereGeometry(0.065, 10, 8), [])
    const bulbMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffe0aa', toneMapped: false }), [])
    const flag = useMemo(() => {
        const shape = new THREE.Shape()
        shape.moveTo(-0.17, 0)
        shape.lineTo(0.17, 0)
        shape.lineTo(0, -0.34)
        shape.lineTo(-0.17, 0)
        return new THREE.ShapeGeometry(shape)
    }, [])
    const cloth = useMemo(() => detailed('cloth', { color: '#ffffff', roughness: 0.85, side: THREE.DoubleSide }, { tile: 0.1 }), [])
    const pole = useMemo(() => new THREE.CylinderGeometry(0.07, 0.09, 4.4, 8), [])
    const wood = useMemo(() => new THREE.MeshStandardMaterial({ map: woodTexture(), color: '#8a7a6a', ...reliefMaps(woodTexture(), { strength: 2.4, roughness: [0.95, 0.75] }) }), [])
    return <group>
        <mesh name="strand-wires" geometry={wire}><meshStandardMaterial color="#121110" roughness={0.6} /></mesh>
        <Instances geometry={bulb} material={bulbMaterial} items={bulbs.map(({ position }) => ({ position }))} />
        <GlowPoints items={bulbs} size={0.75} opacity={0.75} />
        {flags.length > 0 && <Instances geometry={flag} material={cloth} items={flags} />}
        {poles.length > 0 && <Instances geometry={pole} material={wood} items={poles.map(([x, z]) => ({ position: [x, 2.2, z] }))} />}
    </group>
}

// Low puddles of rainwater: dark, glassy, mirroring the screen and the sky.
function Puddles({ puddles }) {
    const geometry = useMemo(() => {
        const random = seeded(8)
        const shape = new THREE.Shape()
        const steps = 28
        const wobble = Array.from({ length: 4 }, () => [random() * 6, 0.08 + random() * 0.1])
        for (let step = 0; step <= steps; step += 1) {
            const angle = step / steps * Math.PI * 2
            const r = 1 + wobble.reduce((sum, [phase, amount], octave) => sum + Math.sin(angle * (octave + 2) + phase) * amount, 0)
            const point = [Math.cos(angle) * r * 0.5, Math.sin(angle) * r * 0.5]
            if (step) shape.lineTo(...point); else shape.moveTo(...point)
        }
        const result = new THREE.ShapeGeometry(shape, 4)
        // UVs from the centre outward, for the soft rim.
        const position = result.getAttribute('position')
        const uv = result.getAttribute('uv')
        for (let index = 0; index < position.count; index += 1) uv.setXY(index, position.getX(index) / 1.4 + 0.5, position.getY(index) / 1.4 + 0.5)
        result.rotateX(-Math.PI / 2)
        return result
    }, [])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4a5060', roughness: 0.06, metalness: 1, envMap: nightEnvironment(), envMapIntensity: 0.75,
        alphaMap: puddleAlpha(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }), [])
    const items = useMemo(() => puddles.map(({ x, z, rx, rz, angle }) => ({ position: [x, 0.012, z], rotation: [0, angle, 0], scale: [rx * 2, 1, rz * 2] })), [puddles])
    return <Instances geometry={geometry} material={material} items={items} />
}

// The woods' four tree shapes (near and far spruces and broadleaves), built once ahead of time.
const treeShapes = () => prebuilt('drivein-trees', () => ({ pine: [firGeometry(61, { spread: 0.52 }), firGeometry(62, { near: false, spread: 0.52 })],
    oak: [leafyGeometry(71), leafyGeometry(72, { near: false })] }))

// The hills behind, wooded to the top: rows of crowns, each row a little
// lighter than the one behind it, with the dusk along their western edges.
const hillWoods = () => paintedTexture('drivein-hill-woods', 512, (context, size, random) => {
    context.fillStyle = '#131d1c'
    context.fillRect(0, 0, size, size)
    for (let row = 0; row < 26; row += 1) {
        const y = row / 26 * size
        for (let index = 0; index < 44; index += 1) {
            const x = (index + random()) / 44 * size
            const tall = 26 + random() * 26
            const wide = 5 + random() * 6
            const tone = 20 + random() * 16
            const lit = 0.1 + random() * 0.16
            for (const [at, down] of [[x, y], [x - size, y], [x, y + size]]) {
                context.fillStyle = `rgb(${tone * 0.8},${tone * 1.25},${tone * 1.05})`
                context.beginPath(); context.moveTo(at, down - tall); context.lineTo(at + wide, down + 8); context.lineTo(at - wide, down + 8); context.fill()
                context.fillStyle = `rgba(150,110,120,${lit})`
                context.beginPath(); context.moveTo(at, down - tall); context.lineTo(at + wide, down + 8); context.lineTo(at + wide * 0.35, down + 8); context.fill()
            }
        }
    }
}, { repeat: [22, 7] })
// Treetops break the ridge line.
const hillShape = () => prebuilt('drivein-hill', () => {
    const geometry = new THREE.SphereGeometry(1, 150, 28, 0, Math.PI * 2, 0, Math.PI * 0.55)
    const position = geometry.getAttribute('position')
    const random = seeded(19)
    const jag = Array.from({ length: 151 }, () => 0.985 + random() * 0.05)
    for (let index = 0; index < position.count; index += 1) {
        const [column, row] = [index % 151, Math.floor(index / 151)]
        const broad = 1 + 0.05 * Math.sin(column / 150 * Math.PI * 10) * Math.sin(row * 0.4)
        const spike = column === 150 ? jag[0] : jag[column]
        position.setXYZ(index, position.getX(index) * broad, position.getY(index) * broad * (row ? spike * (0.99 + random() * 0.025) : 1), position.getZ(index) * broad)
    }
    geometry.computeVertexNormals()
    return geometry
})
function Surroundings({ quality, lot }) {
    const { trees, hills, posts, rails, town, tufts } = useMemo(() => {
        const random = seeded(41)
        // Spruces and broadleaves, near (by the fence) and far: four sets.
        const trees = { pine: [[], []], oak: [[], []] }
        const count = quality === 'high' ? 300 : 130
        const [mx, , mz] = DRIVE_IN_MARQUEE.position
        for (let index = 0; index < count; index += 1) {
            const angle = random() * Math.PI * 2
            const radius = 30 + random() * 46
            const x = Math.cos(angle) * radius
            const z = -23 + Math.sin(angle) * radius * 0.9
            const h = 6 + random() * 9
            const shade = 0.6 + random() * 0.4
            const isPine = random() < 0.7
            const turn = random() * 6
            // None inside the fence or over the building behind it, on the road in, or by the marquee.
            if (Math.abs(x) < 23.5 && z > -50 && z < 9) continue
            if (x > -21 && x < -9 && z > 0) continue
            if (Math.hypot(x - mx, z - mz) < 7) continue
            const far = radius > 50 ? 1 : 0
            if (isPine) trees.pine[far].push({ position: [x, 0, z], scale: [h * 0.32, h, h * 0.32], rotation: [0, turn, 0], color: new THREE.Color(1.25, 1.5, 1.4).multiplyScalar(shade) })
            else trees.oak[far].push({ position: [x, 0, z], scale: [h * 0.55, h * 0.68, h * 0.55], rotation: [0, turn, 0], color: new THREE.Color(1.4, 1.55, 1.3).multiplyScalar(shade) })
        }
        const hills = Array.from({ length: 9 }, (_, index) => {
            const angle = (index / 9) * Math.PI * 2 + random()
            return { position: [Math.cos(angle) * 110, -6, -23 + Math.sin(angle) * 110], scale: [40 + random() * 30, 14 + random() * 10, 30] }
        })
        // The front fence runs from the corners to the gate's posts and to the building's ends.
        const { x: gate, half, fenceZ } = DRIVE_IN_GATE
        const { left, right } = DRIVE_IN_BUILDING
        const front = [[-20.4, gate - half], [gate + half, left], [right, 20.4]]
        const posts = []
        for (const [from, to] of front) {
            const steps = Math.max(1, Math.round((to - from) / 2.5))
            for (let step = 0; step <= steps; step += 1) {
                const x = from + (to - from) * step / steps
                // Not against the building's walls.
                if (Math.abs(x - left) < 0.01 || Math.abs(x - right) < 0.01) continue
                posts.push({ position: [x, 0.6, fenceZ] })
            }
        }
        for (let x = -20; x <= 20; x += 2.5) posts.push({ position: [x, 0.6, -46.6] })
        for (let z = 0.6; z >= -46.6; z -= 2.5) posts.push({ position: [-20.4, 0.6, z] }, { position: [20.4, 0.6, z] })
        const rails = [...front.map(([from, to]) => [(from + to) / 2, fenceZ, to - from - 0.04, 0]),
            [0, -46.6, 40.8, 0], [-20.4, -23, 47.2, Math.PI / 2], [20.4, -23, 47.2, Math.PI / 2]]
        // Rough grass where nobody mows: along the fence, round the lamps and further out.
        const tufts = []
        const tuft = (x, z, tall) => {
            // Not on the road in, nor inside the building.
            if (Math.abs(x - gate) < 3.3 && z > 0) return
            if (x > left - 0.6 && x < right + 0.6 && z > -1 && z < 9) return
            const shade = 0.75 + random() * 0.5
            tufts.push({ position: [x, -0.03, z], rotation: [0, random() * 6, 0], scale: [tall * (0.9 + random() * 0.5), tall, tall * (0.9 + random() * 0.5)], color: new THREE.Color(shade * 1.1, shade * 1.1, shade * 0.85) })
        }
        const every = quality === 'high' ? 0.42 : 1.1
        for (let z = 0.4; z > -46.6; z -= every) for (const side of [-1, 1]) tuft(side * (20.45 + random() ** 2 * 1.7), z + random() * 0.4, 0.28 + random() * 0.4)
        for (let x = -20; x < 20; x += every) tuft(x + random() * 0.4, -46.7 - random() ** 2 * 1.7, 0.28 + random() * 0.4)
        for (let x = -20.3; x < 20.4; x += every) tuft(x, fenceZ + 0.25 + random() ** 2 * 1.6, 0.28 + random() * 0.4)
        for (let z = fenceZ + 1; z < 44; z += every * 1.6) for (const side of [-1, 1]) tuft(gate + side * (3.45 + random() ** 2 * 3), z, 0.25 + random() * 0.45)
        for (let index = 0; index < (quality === 'high' ? 260 : 60); index += 1) {
            const angle = random() * Math.PI * 2
            const [x, z] = [Math.cos(angle) * (24 + random() * 14), -23 + Math.sin(angle) * (28 + random() * 12)]
            if (Math.abs(x) > 21.5 || z < -48.5) tuft(x, z, 0.4 + random() * 0.6)
        }
        // A small town's glow low on the horizon, off to one side.
        const town = Array.from({ length: 5 }, (_, index) => ({ position: [60 + index * 9, 2 + random() * 2, -80 - random() * 20], color: '#ffb070', size: 26, opacity: 0.12, softness: 2.4 }))
        return { trees, hills, posts, rails, town, tufts }
    }, [quality])
    const shapes = useMemo(() => treeShapes(), [])
    const needles = useMemo(() => treeMaterial(boughTexture()), [])
    const leaves = useMemo(() => treeMaterial(leafClumpTexture()), [])
    const hill = useMemo(() => hillShape(), [])
    const hillMaterial = useMemo(() => new THREE.MeshStandardMaterial({ map: hillWoods(), roughness: 1, emissive: '#2a2136', emissiveIntensity: 0.35 }), [])
    const blades = useMemo(() => treeMaterial(grassTuftTexture()), [])
    const tuftShapes = useMemo(() => [grassTuft(3), grassTuft(8)], [])
    const post = useMemo(() => new THREE.BoxGeometry(0.12, 1.2, 0.12), [])
    const rail = useMemo(() => new THREE.BoxGeometry(1, 0.1, 0.05), [])
    const wood = useMemo(() => {
        const map = woodTexture()
        return new THREE.MeshStandardMaterial({ map, color: '#d2bfa8', ...reliefMaps(map, { strength: 2.4, roughness: [0.95, 0.75] }) })
    }, [])
    // The road in: tarmac like the lot's (the same texel size), from the gate out to the trees.
    const road = useMemo(() => {
        const [width, from, to] = [6, DRIVE_IN_GATE.fenceZ, 70]
        const geometry = new THREE.PlaneGeometry(width, to - from).rotateX(-Math.PI / 2).translate(DRIVE_IN_GATE.x, 0, (from + to) / 2)
        const uv = geometry.getAttribute('uv')
        for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getX(index) * width / LOT.width, uv.getY(index) * (to - from) / LOT.depth)
        return geometry
    }, [])
    useLayoutEffect(() => () => road.dispose(), [road])
    // The woods in one draw (the trees out of view skipped), and the fence's posts and rails in another.
    const batches = useMemo(() => [
        ...[['pine', needles], ['oak', leaves]].map(([kind, material]) => [material,
            [0, 1].flatMap(far => trees[kind][far].map(item => ({ ...item, geometry: shapes[kind][far] }))),
            { attributes: ['position', 'normal', 'uv', 'color'], sort: true }]),
        [blades, tufts.map((item, index) => ({ ...item, geometry: tuftShapes[index % 2] })), { attributes: ['position', 'normal', 'uv', 'color'], sort: true }],
        [wood, [...posts.map(item => ({ ...item, geometry: post })),
            ...rails.flatMap(([x, z, length, rotation]) => [0.45, 0.95].map(y => ({ geometry: rail, position: [x, y, z], rotation: [0, rotation, 0], scale: [length, 1, 1] })))]],
    ], [needles, leaves, blades, tufts, tuftShapes, trees, shapes, wood, posts, rails, post, rail])
    return <group>
        <Batched name="woods" batches={batches} />
        <mesh name="road" geometry={road} material={lot} position={[0, 0.004, 0]} />
        <Instances geometry={hill} material={hillMaterial} items={hills} />
        <GlowSprites items={town} />
    </group>
}

// ------------------------------------------------------------------- layout

const LAMPS = DRIVE_IN_LAMPS
const TABLES = DRIVE_IN_TABLES
const BINS = DRIVE_IN_BINS
// Puddles in the aisles, on the lane and in front of the screen.
const PUDDLES = [
    { x: 1.8, z: -25.0, rx: 1.0, rz: 0.6, angle: -0.3 },
    { x: -2.0, z: -17.3, rx: 2.0, rz: 1.0, angle: 0.15 },
    { x: -6.4, z: -25.6, rx: 1.4, rz: 0.8, angle: -0.5 }, { x: 8.6, z: -17.6, rx: 1.6, rz: 0.9, angle: 0.4 },
    { x: -3.2, z: -34.6, rx: 2.0, rz: 1.2, angle: 0.3 }, { x: 5.0, z: -36.2, rx: 1.3, rz: 0.8, angle: -0.2 },
    { x: 15.6, z: -20.4, rx: 1.2, rz: 0.7, angle: 0.8 }, { x: -16.0, z: -22.0, rx: 1.7, rz: 1.0, angle: 0.2 },
    { x: 0.4, z: -39.0, rx: 2.6, rz: 1.3, angle: 0.05 },
]

// Warm bulbs over the picnic tables, strung from the stand's roof to two
// poles and on to a lamp post; bunting from the restrooms to the gate.
const POLE_TOP = 4.3
const [POLE_A, POLE_B] = DRIVE_IN_POLES.map(([x, z]) => [x, POLE_TOP, z])
const STAND_CORNER = [DRIVE_IN_BUILDING.right + 0.1, 3.45, -0.25]
const GATE_POSTS = [-1, 1].map(side => [DRIVE_IN_GATE.x + side * 2.4, 4.5, DRIVE_IN_GATE.fenceZ - 0.17])
const STRANDS = {
    poles: DRIVE_IN_POLES,
    lights: [
        [STAND_CORNER, POLE_A, 0.6], [POLE_A, POLE_B, 0.6], [STAND_CORNER, POLE_B, 0.7],
        [POLE_B, [18.92, 5.3, -12], 0.5],
    ],
    bunting: [
        [[DRIVE_IN_BUILDING.left - 0.25, 3.5, -0.25], GATE_POSTS[1], 0.5],
    ],
}

const plaidTexture = () => paintedTexture('drivein-plaid', 256, context => {
    context.fillStyle = '#b8322c'
    context.fillRect(0, 0, 256, 256)
    for (let index = 0; index < 8; index += 1) {
        context.fillStyle = index % 2 ? 'rgba(20,24,40,0.55)' : 'rgba(250,240,220,0.35)'
        context.fillRect(index * 32 + 4, 0, index % 2 ? 14 : 5, 256)
        context.fillRect(0, index * 32 + 4, 256, index % 2 ? 14 : 5)
    }
}, { repeat: [2, 2] })

// Folks' things in the empty bays: camp chairs, coolers and a blanket on the
// ground, and another blanket over one car's roof. Chairs face the screen.
function Picnickers({ roofBlanket }) {
    const blanket = useMemo(() => new THREE.MeshStandardMaterial({ map: plaidTexture(), roughness: 0.95, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }), [])
    const { x, z, rotationY, width, depth } = DRIVE_IN_BLANKET
    return <group name="picnickers">
        <CampThings chairs={CHAIRS} coolers={COOLERS} env={nightEnvironment()} />
        <mesh material={blanket} position={[x, 0.015, z]} rotation={[-Math.PI / 2, 0, rotationY]}><planeGeometry args={[width, depth]} /></mesh>
        {roofBlanket && <group position={[roofBlanket.position[0], 0, roofBlanket.position[2]]} rotation={[0, roofBlanket.rotationY, 0]}>
            <mesh material={blanket} position={[0, 1.495, -0.2]}><boxGeometry args={[1.66, 0.025, 1.05]} /></mesh>
            <mesh material={blanket} position={[0.83, 1.33, -0.2]} rotation={[0, 0, 0.25]}><boxGeometry args={[0.025, 0.34, 1.05]} /></mesh>
        </group>}
    </group>
}

// The way in: a lit arch over the lane at the gap in the fence.
function EntranceGate() {
    const { x, fenceZ } = DRIVE_IN_GATE
    // The sign's painted steel box.
    const signBox = useMemo(() => detailed('paint', { color: '#14181c', roughness: 0.6 }), [])
    const sign = useMemo(() => signTexture('drivein-entrance', 1024, 192, (context, width, height) => {
        context.fillStyle = '#122a33'
        context.fillRect(0, 0, width, height)
        context.strokeStyle = '#f6d58a'
        context.lineWidth = 8
        context.strokeRect(10, 10, width - 20, height - 20)
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.font = 'bold 104px "Trebuchet MS", sans-serif'
        context.shadowColor = '#ffcf6a'
        context.shadowBlur = 20
        context.fillStyle = '#fff2cf'
        context.fillText('ENTRANCE', width / 2, height / 2 + 4)
    }), [])
    const bulbs = useMemo(() => Array.from({ length: 15 }, (_, index) => ({ position: [x - 2.1 + index * 0.3, 4.95, fenceZ + 0.15], color: '#ffd9a0' })), [x, fenceZ])
    return <group>
        <GateTimbers env={nightEnvironment()} x={x} z={fenceZ} />
        <mesh material={signBox} position={[x, 4.2, fenceZ]}><boxGeometry args={[3.8, 0.78, 0.12]} /></mesh>
        {[-1, 1].map(side => <mesh key={side} position={[x, 4.2, fenceZ + side * 0.065]} rotation={[0, side < 0 ? Math.PI : 0, 0]}>
            <planeGeometry args={[3.6, 0.66]} /><meshBasicMaterial map={sign} toneMapped={false} /></mesh>)}
        <GlowPoints items={bulbs} size={0.6} opacity={0.85} />
        <Glow position={[x, 4.2, fenceZ - 0.8]} color="#ffcf6a" size={5} opacity={0.22} />
    </group>
}

// The projector's beam: a broad hazy cone and a brighter core, flickering,
// flaring and doused with the lamp while the reel is changed.
function ProjectorBeam({ target, radius, reelStart, life }) {
    const beams = useRef(null)
    useFrame(() => {
        const { beam } = reelAt(seconds() - reelStart.current)
        // Fainter in the dusk before the show, and broken while the projector stumbles.
        const level = beam * (1 - 0.8 * life.hiccup) * (1 - 0.35 * life.dusk)
        beams.current?.children.forEach((child, index) => { child.material.uniforms.opacity.value = (index ? 0.16 : 0.3) * level })
    })
    return <group ref={beams}>
        <LightBeam from={PROJECTOR_PORT} to={target} radiusFrom={0.25} radiusTo={radius * 0.42} color="#fff1d6" opacity={0.3} />
        <LightBeam from={PROJECTOR_PORT} to={target} radiusFrom={0.12} radiusTo={radius * 0.2} color="#fff6e6" opacity={0.16} />
    </group>
}

export default function DriveInTheme({ world, theme, photo, quality, visible }) {
    const cars = useMemo(() => parkedCars(theme.obstacles), [theme])
    const speakers = useMemo(() => theme.obstacles.filter(obstacle => obstacle.speaker), [theme])
    const lot = useMemo(() => {
        const map = lotTexture()
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.5, roughness: [0.88, 0.72] }), envMap: nightEnvironment(), envMapIntensity: 0.4 })
    }, [])
    const detail = useMemo(() => new THREE.MeshStandardMaterial({
        map: lotDetailTexture(lotCars(cars), PUDDLES), transparent: true, depthWrite: false, roughness: 0.9,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    }), [cars])
    const grass = useMemo(() => {
        const map = grassTexture()
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 2, roughness: [1, 0.85] }) })
    }, [])
    const portal = world.print
    const stucco = useMemo(() => wallMaterial(), [])
    const tint = useMemo(() => {
        const colour = new THREE.Color(photo?.tint ?? '#ffffff')
        return colour.multiplyScalar(1 / Math.max(0.05, colour.r, colour.g, colour.b))
    }, [photo])
    const beamTarget = useMemo(() => [0, world.screen.position[1], world.screen.position[2] + 0.5], [world.screen])
    // When the reel was last changed; the booth, beam and screen read it each frame.
    const reelStart = useRef(-Infinity)
    // The happenings, the time of day and the season (DriveInLife runs them;
    // `life` carries their levels to the screen, the beam and the sky).
    const states = useHappenings(world, HAPPENINGS, visible)
    const season = useSeason()
    const life = useMemo(() => ({ dusk: 0, hiccup: 0, jitter: 0, burst: 0, burstColour: new THREE.Color() }), [])
    const sky = useRef(null)
    const anchor = useRef(null)
    // The projector's whirr from the booth, and the buzz of the neon.
    useMuseumSoundEmitter('projector', PROJECTOR, { reach: 12, active: visible })
    useMuseumSoundEmitter('hum', SNACKS_SIGN, { reach: 7, active: visible })
    useMuseumSoundEmitter('hum', MARQUEE_SIGN, { reach: 8, active: visible })
    return <group ref={anchor} name="drivein-theme">
        <group ref={sky}><SkyDome top={SKY.top} bottom={SKY.bottom} horizon={SKY.horizon} stars={1} moon={SKY.moon} /></group>
        <DriveInLife states={states} visible={visible} sky={sky} anchor={anchor} life={life} season={season} screen={world.screen}
            booth={PROJECTOR} stand={STAND} />
        <ArrivingCar state={states['drive-in-arrival']} world={world} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, -23]} material={grass}>
            <planeGeometry args={[400, 400]} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, LOT.z]} material={lot}>
            <planeGeometry args={[LOT.width, LOT.depth]} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, LOT.z]} material={detail} renderOrder={1}>
            <planeGeometry args={[LOT.width, LOT.depth]} />
        </mesh>
        <Puddles puddles={quality === 'high' ? PUDDLES : PUDDLES.slice(0, 7)} />
        <Surroundings quality={quality} lot={lot} />
        <ScreenTower screen={world.screen} photo={photo} portal={portal} reelStart={reelStart} life={life} />
        <ProjectorBeam target={beamTarget} radius={Math.hypot(world.screen.width, world.screen.height)} reelStart={reelStart} life={life} />
        <Particles kind="dust" count={quality === 'high' ? 480 : 180} low={[-6, 3, -40]} high={[6, 8.5, -4]} size={0.045} speed={0.5}
            color="#fff2d8" opacity={0.55} seed={11} />
        <ProjectionTower reelStart={reelStart} scope={world} active={visible} stucco={stucco} />
        <ConcessionStand scope={world} active={visible} stucco={stucco} />
        <Restrooms position={DRIVE_IN_BUILDING.restrooms.position} rotationY={DRIVE_IN_BUILDING.restrooms.rotationY} stucco={stucco} env={nightEnvironment()} />
        <TicketBooth position={DRIVE_IN_BOOTH.position} rotationY={DRIVE_IN_BOOTH.rotationY} stucco={stucco} env={nightEnvironment()} />
        <Marquee position={DRIVE_IN_MARQUEE.position} rotationY={DRIVE_IN_MARQUEE.rotationY} title={world.album?.title} />
        <Cars cars={cars} tint={tint} />
        <CarHorns cars={cars} scope={world} active={visible} />
        <SpeakerPosts posts={speakers} env={nightEnvironment()} />
        <LampPosts lamps={LAMPS} />
        <PicnicArea tables={TABLES} />
        <TrashBins bins={BINS} />
        <Picnickers roofBlanket={cars[9]} />
        <EntranceGate />
        <Strands {...STRANDS} />
        <Particles kind="firefly" count={quality === 'high' ? 90 : 36} low={[-19, 0.3, -46]} high={[19, 2.4, -28]} size={0.12}
            speed={0.6} color="#d8ff7a" colorB="#9dff6a" seed={5} />
        <Particles kind="firefly" count={quality === 'high' ? 40 : 16} low={[-24, 0.3, -30]} high={[-19, 2.0, -4]} size={0.11}
            speed={0.5} color="#d8ff7a" colorB="#b6ff6a" seed={6} />
        <Particles kind="firefly" count={quality === 'high' ? 40 : 16} low={[19, 0.3, -30]} high={[24, 2.0, -4]} size={0.11}
            speed={0.5} color="#d8ff7a" colorB="#b6ff6a" seed={7} />
    </group>
}

// Built in idle time once this code has loaded, ahead of the visit: the woods,
// the cars, the strung lights and the painted ground.
const DRIVE_IN = museumPhotoTheme('drive-in')
const parkedCars = obstacles => obstacles.filter(obstacle => obstacle.car)
const lotCars = cars => cars.map(car => ({ x: car.position[0], z: car.position[2], rotationY: car.rotationY }))
prebuildWhenIdle([treeShapes, getCarKit, () => strandParts(STRANDS.lights, STRANDS.bunting), lotTexture, grassTexture, stuccoTexture, woodTexture,
    () => lotDetailTexture(lotCars(parkedCars(DRIVE_IN.obstacles)), PUDDLES)])
