/* eslint-disable react-hooks/immutability -- Monitor shaders, lava cracks, rack LEDs and the alarm animate in place. */
import { Suspense, useEffect, useMemo, useRef } from 'react'
import { readyOrLate } from '../readyOrLate'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, Glow, PhotoScreen, glowTexture, paintedTexture, reliefMaps, rockGeometry, stoneSurface, seeded, signTexture, speckle, surfaceDetail, useTime } from '../kit'
import { glassy, insideOut, RoomPaint } from './roomPaint'
import { Pieces, Settled, Specks } from './RoomPieces'
import { useMuseumProp } from '../../useMuseumProp'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { playMuseumSound } from '../../museumSound'
import { fireMuseumFlash } from '../../museumEffects'
import { LairLife } from './LairLife'
import { ALARM_SECONDS, alarmLevel, consoleLampMaterial, createAlarm, rackLampMaterial, SHAFT_LAMPS, shaftLightMaterial } from './LairSilo'
import { LairMotion } from './LairMotion'
import { AmmoCrates, CommandChair, WorkLight } from './LairProps'
import { LAVA_END, lavaGeometry, lavaMaterial } from './LairLava'
import { lavaSpatter } from './LairGeysers'
import { CRACKS, lavaCrackMaterial, openVent, rockPush, rockSkin, rockSurface, stalactiteGeometry, VENT, ventGeometry } from './LairRock'
import { LairVent } from './LairVent'
import { createPair, PairPlaces } from './PairPlaces'
import { photoLight } from './roomPhotoLight'
import { PhotoLight } from './PhotoLight'
import { prefersReducedMotion, useSeason } from './roomAmbience'
import { museumSeason } from '../../../../utils/museumDaylight'
import { piece, prebuildWhenIdle, prebuilt } from './roomPrebuild'
import { Extinguishers, FloorCables, RailPlates } from './LairDressing'
import { CONSOLE_TILE, consoleTexture, MONITOR } from './LairScreens'
import { StaticBatch } from './LairReefBatch'
import { wrapped } from './LairReefShapes'
import { bezelGeometry, deskBackParts, deskDetails, deskGeometry, deskSlope, drabTexture, drumGeometry, keyboardTexture, leatherTexture, onDesk, rackParts, torpedoFittings, torpedoHull, torpedoTexture } from './LairShapes'

// The Island Lair: a command deck carved into a volcano. A curved wall of
// monitors fills the far end; the photo takes the great centre screen. Lava
// runs in trenches either side, a rocket waits in its silo behind the left
// wall, and catwalks, pipes and server racks line the cave.

// ------------------------------------------------------------------ helpers

function scaleUV(geometry, u, v) {
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getX(index) * u, uv.getY(index) * v)
    return geometry
}

const UP = new THREE.Vector3(0, 1, 0)

// One geometry from many placed parts: { geometry, position, rotation, scale }
// or { geometry, from, to } for a beam stretched between two points.
function merge(parts) {
    const matrix = new THREE.Matrix4()
    const quaternion = new THREE.Quaternion()
    const euler = new THREE.Euler()
    const scale = new THREE.Vector3()
    const position = new THREE.Vector3()
    return mergeGeometries(parts.map(part => {
        if (part.from) {
            const a = new THREE.Vector3(...part.from)
            const b = new THREE.Vector3(...part.to)
            const direction = b.clone().sub(a)
            quaternion.setFromUnitVectors(UP, direction.clone().normalize())
            position.copy(a).add(b).multiplyScalar(0.5)
            scale.set(1, direction.length(), 1)
        } else {
            euler.set(...(part.rotation ?? [0, 0, 0]))
            quaternion.setFromEuler(euler)
            const s = part.scale ?? 1
            scale.set(...(Array.isArray(s) ? s : [s, s, s]))
            position.set(...(part.position ?? [0, 0, 0]))
        }
        return part.geometry.clone().applyMatrix4(matrix.compose(position, quaternion, scale))
    }))
}


function strokePath(context, points) {
    context.beginPath()
    context.moveTo(...points[0])
    for (const point of points.slice(1)) context.lineTo(...point)
    context.stroke()
}

// ----------------------------------------------------------------- textures

// Broken basalt: slabs and chips, each with its own tilt to the light, so the
// relief made from it reads as hewn facets rather than grain.
const rockTexture = () => paintedTexture('lair-rock3', 1024, (context, size, random) => {
    context.fillStyle = '#2c2624'
    context.fillRect(0, 0, size, size)
    const tones = [[70, 60, 54], [54, 47, 44], [84, 68, 57], [44, 39, 38], [96, 74, 58]]
    for (let index = 0; index < 900; index += 1) {
        const reach = 14 + (1 - index / 900) * 80 * (0.5 + random() * 0.7)
        const [x, y, corners, spin] = [random() * size, random() * size, 5 + Math.floor(random() * 3), random() * Math.PI * 2]
        const points = Array.from({ length: corners }, (_, k) => {
            const turn = spin + (k + random() * 0.6) / corners * Math.PI * 2
            const r = reach * (0.7 + random() * 0.4)
            return [Math.cos(turn) * r * 1.25, Math.sin(turn) * r * 0.75]
        })
        const tone = tones[Math.floor(random() * tones.length)]
        const lit = 0.75 + random() * 0.75
        const tilt = random() * Math.PI * 2
        // (Only the copies that reach the tile's edges are drawn again across them.)
        for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
            if (Math.abs(x + dx - size / 2) > size / 2 + reach * 1.4 || Math.abs(y + dy - size / 2) > size / 2 + reach) continue
            context.save()
            context.translate(x + dx, y + dy)
            const slope = context.createLinearGradient(Math.cos(tilt) * reach, Math.sin(tilt) * reach, -Math.cos(tilt) * reach, -Math.sin(tilt) * reach)
            const shade = k => `rgb(${tone.map(value => Math.round(value * lit * k)).join(',')})`
            slope.addColorStop(0, shade(1.35)); slope.addColorStop(1, shade(0.5))
            context.fillStyle = slope
            context.beginPath(); context.moveTo(...points[0])
            for (const point of points.slice(1)) context.lineTo(...point)
            context.closePath(); context.fill()
            context.strokeStyle = 'rgba(8,5,4,0.6)'
            context.lineWidth = 2.2
            context.stroke()
            context.restore()
        }
    }
    for (let index = 0; index < 9000; index += 1) {
        context.fillStyle = random() < 0.5 ? 'rgba(10,7,6,0.3)' : 'rgba(170,140,120,0.14)'
        context.fillRect(random() * size, random() * size, 1 + random() * 2, 1 + random() * 2)
    }
    // Fissures: dark meandering cracks with a lighter lip above them.
    context.lineCap = 'round'
    for (let index = 0; index < 34; index += 1) {
        let x = random() * size
        let y = random() * size
        let angle = random() * Math.PI * 2
        const points = [[x, y]]
        const steps = 12 + Math.floor(random() * 40)
        for (let step = 0; step < steps; step += 1) {
            angle += (random() - 0.5) * 0.9
            x += Math.cos(angle) * 5
            y += Math.sin(angle) * 5
            points.push([x, y])
        }
        const width = 0.8 + random() * 2.6
        wrapped(context, size, () => {
            context.strokeStyle = 'rgba(130,100,85,0.3)'
            context.lineWidth = width * 0.9
            context.save(); context.translate(-1.2, -1.2); strokePath(context, points); context.restore()
            context.strokeStyle = '#060404'
            context.lineWidth = width
            strokePath(context, points)
        })
    }
}, { repeat: [3, 2] })

// Deck plates: big bevelled steel plates, alternate ones with diamond tread,
// riveted, scuffed and oil-stained.
const deckTexture = () => paintedTexture('lair-deck2', 1024, (context, size, random) => {
    speckle(context, size, random, {
        base: '#2d2f33', flecks: ['#34373c', '#26282c', '#3d4045', '#1e2023', '#45474b'],
        blotches: [['rgba(0,0,0,0.12)', 30, 110], ['rgba(110,60,30,0.06)', 18, 80]],
        count: 26000, flecksSize: [0.6, 2.2],
    })
    const plate = size / 2
    for (let px = 0; px < 2; px += 1) for (let py = 0; py < 2; py += 1) {
        const x0 = px * plate
        const y0 = py * plate
        // Two treaded plates, two of smooth, darker steel, on the diagonal.
        const smooth = (px + py) % 2 === 1
        if (smooth) { context.fillStyle = 'rgba(12,13,17,0.5)'; context.fillRect(x0, y0, plate, plate) } else {
            for (let gy = 0; gy < plate; gy += 28) for (let gx = 0; gx < plate; gx += 28) {
                context.save()
                context.translate(x0 + gx + 14, y0 + gy + 14)
                context.rotate(((gx + gy) / 28) % 2 ? 0.785 : -0.785)
                context.fillStyle = 'rgba(0,0,0,0.3)'
                context.beginPath(); context.ellipse(1.5, 1.5, 10, 2.6, 0, 0, Math.PI * 2); context.fill()
                context.fillStyle = '#3e4146'
                context.beginPath(); context.ellipse(0, 0, 10, 2.6, 0, 0, Math.PI * 2); context.fill()
                context.restore()
            }
        }
        context.fillStyle = '#08090b'
        context.fillRect(x0, y0, plate, 6); context.fillRect(x0, y0, 6, plate)
        context.fillStyle = 'rgba(255,255,255,0.12)'
        context.fillRect(x0 + 6, y0 + 6, plate - 6, 3); context.fillRect(x0 + 6, y0 + 6, 3, plate - 6)
        context.fillStyle = 'rgba(0,0,0,0.4)'
        context.fillRect(x0 + 6, y0 + plate - 4, plate - 6, 4); context.fillRect(x0 + plate - 4, y0 + 6, 4, plate - 6)
        for (let k = 1; k < 8; k += 1) {
            for (const [rx, ry] of [[x0 + k * plate / 8, y0 + 18], [x0 + k * plate / 8, y0 + plate - 14], [x0 + 18, y0 + k * plate / 8], [x0 + plate - 14, y0 + k * plate / 8]]) {
                const gradient = context.createRadialGradient(rx - 1.5, ry - 1.5, 0, rx, ry, 6)
                gradient.addColorStop(0, '#9a9da2'); gradient.addColorStop(0.6, '#3a3c40'); gradient.addColorStop(1, 'rgba(0,0,0,0.6)')
                context.fillStyle = gradient
                context.beginPath(); context.arc(rx, ry, 5, 0, Math.PI * 2); context.fill()
            }
        }
    }
    context.lineWidth = 1
    for (let index = 0; index < 320; index += 1) {
        const x = random() * size
        const y = random() * size
        const angle = random() * Math.PI
        const length = 10 + random() * 60
        context.strokeStyle = random() < 0.5 ? `rgba(200,200,205,${0.05 + random() * 0.12})` : `rgba(0,0,0,${0.1 + random() * 0.2})`
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length); context.stroke()
    }
    for (let index = 0; index < 8; index += 1) {
        const x = random() * size
        const y = random() * size
        const r = 20 + random() * 70
        const gradient = context.createRadialGradient(x, y, 0, x, y, r)
        gradient.addColorStop(0, 'rgba(5,4,3,0.2)'); gradient.addColorStop(1, 'rgba(5,4,3,0)')
        context.fillStyle = gradient
        context.fillRect(x - r, y - r, 2 * r, 2 * r)
    }
})

// What years of work have left on the deck, drawn over the plates from wall
// to wall (17.6 by 27 m, the door's end at the foot): a gear ring round the
// seal, bay numbers, lanes, the path worn by boots, oil and soot.
const deckMarksTexture = () => paintedTexture('lair-deck-marks', 1024, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    // Metres: x from the middle, z as in the room.
    context.scale(size / 17.6, size / 27)
    context.translate(8.8, 26.5)
    const spill = (x, z, r, colour, alpha, squash = 1) => {
        context.save()
        context.translate(x, z)
        context.scale(1, squash)
        const pool = context.createRadialGradient(0, 0, 0, 0, 0, r)
        pool.addColorStop(0, `rgba(${colour},${alpha})`); pool.addColorStop(0.6, `rgba(${colour},${alpha * 0.7})`); pool.addColorStop(1, `rgba(${colour},0)`)
        context.fillStyle = pool
        context.fillRect(-r, -r, r * 2, r * 2)
        context.restore()
    }
    // Soot drifting in from the trenches; steel burnished along the way in and round the desk.
    for (let index = 0; index < 90; index += 1) spill((random() < 0.5 ? -1 : 1) * (7.2 + random() * 1.6), -random() * 26, 0.5 + random() * 1.3, '6,4,3', 0.16 + random() * 0.2, 1.4)
    for (let index = 0; index < 70; index += 1) spill((random() - 0.5) * 2.2, -random() * 12, 0.4 + random() * 0.7, '190,196,206', 0.05, 1.5)
    for (let index = 0; index < 16; index += 1) spill((random() - 0.5) * 14, -random() * 25, 0.25 + random() * 0.7, '4,4,6', 0.55, 0.6 + random())
    // The gear ring: teeth in worn orange round the seal, a bay number at each quarter.
    const paint = 'rgba(128,52,22,0.9)'
    context.save()
    context.translate(0, -8)
    context.strokeStyle = paint
    context.lineWidth = 0.13
    context.beginPath(); context.arc(0, 0, 2.55, 0, Math.PI * 2); context.stroke()
    context.fillStyle = paint
    for (let tooth = 0; tooth < 24; tooth += 1) {
        context.save(); context.rotate(tooth / 24 * Math.PI * 2)
        context.beginPath(); context.moveTo(-0.2, 2.6); context.lineTo(0.2, 2.6); context.lineTo(0.13, 2.95); context.lineTo(-0.13, 2.95); context.closePath(); context.fill()
        context.restore()
    }
    context.restore()
    // Bay stencils, read by someone coming in.
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const stencil = (text, x, z, height, colour) => {
        context.save()
        context.translate(x, z)
        context.scale(height / 100, height / 100)
        context.fillStyle = colour
        context.font = 'bold 100px Impact, "Arial Black", sans-serif'
        context.fillText(text, 0, 0)
        context.restore()
    }
    const pale = 'rgba(222,214,196,0.85)'
    stencil('07', 0, -2.75, 1.7, pale)
    stencil('COMMAND', 0, -4.35, 0.55, pale)
    stencil('SILO', -6.4, -11.6, 0.8, pale)
    stencil('STORES', 6.3, -11.6, 0.6, pale)
    // Behind the desk: a keep-clear zone hatched before the great screen, and the watch's own circuit, walked bare.
    context.save()
    context.beginPath(); context.rect(-3.1, -21.4, 6.2, 1.5); context.clip()
    context.strokeStyle = 'rgba(214,160,34,0.8)'
    context.lineWidth = 0.13
    for (let x = -7; x < 7; x += 0.52) { context.beginPath(); context.moveTo(x, -19.9); context.lineTo(x + 1.5, -21.4); context.stroke() }
    context.restore()
    context.strokeStyle = 'rgba(214,160,34,0.9)'
    context.lineWidth = 0.1
    context.strokeRect(-3.1, -21.4, 6.2, 1.5)
    for (let index = 0; index < 60; index += 1) { const u = random() * 2 - 1; spill(u * 5.6, -17.4 + 0.9 * u * u, 0.4 + random() * 0.5, '196,186,170', 0.07, 0.8) }
    stencil('FUEL', -4.35, -20.2, 0.62, pale)
    stencil('WASTE', 4.2, -20.2, 0.55, pale)
    // Arrows: to the silo, and on to the desk.
    context.fillStyle = pale
    for (const [x, z, turn] of [[-7.7, -11.6, -Math.PI / 2], [0, -5.0, 0]]) {
        context.save(); context.translate(x, z); context.rotate(turn)
        context.beginPath(); context.moveTo(-0.38, 0.1); context.lineTo(0, -0.28); context.lineTo(0.38, 0.1); context.lineTo(0.38, 0.32); context.lineTo(0, -0.06); context.lineTo(-0.38, 0.32); context.closePath(); context.fill()
        context.restore()
    }
    // Boxes taped out for the torpedo and the cases.
    context.strokeStyle = 'rgba(226,170,40,0.85)'
    context.lineWidth = 0.09
    for (const [x, z, w, h] of [[-5.6, -6.8, 2.3, 4.2], [5.75, -7.0, 2.4, 3.6], [-6.55, -20.2, 2.7, 2.7], [6.55, -20.2, 2.7, 2.7]]) {
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            context.beginPath()
            context.moveTo(x + sx * w / 2, z + sz * (h / 2 - 0.7)); context.lineTo(x + sx * w / 2, z + sz * h / 2); context.lineTo(x + sx * (w / 2 - 0.7), z + sz * h / 2)
            context.stroke()
        }
    }
    // Tyres have been round the ring; paint is scuffed away everywhere.
    context.strokeStyle = 'rgba(5,5,6,0.3)'
    context.lineWidth = 0.16
    for (const [lane, bend] of [[-1.1, 0.5], [-0.55, 0.5], [1.7, -0.9], [2.25, -0.9]]) {
        context.beginPath(); context.moveTo(lane, 0); context.bezierCurveTo(lane + bend, -5, lane * 2.4 + bend, -8, lane * 3 + bend * 3, -12.5); context.stroke()
    }
    context.globalCompositeOperation = 'destination-out'
    for (let index = 0; index < 2600; index += 1) {
        context.fillStyle = `rgba(0,0,0,${0.3 + random() * 0.6})`
        context.fillRect((random() - 0.5) * 17.6, -random() * 26.5, 0.02 + random() * random() * 0.35, 0.015 + random() * 0.05)
    }
})

const hazardTexture = () => paintedTexture('lair-hazard', 512, (context, size, random) => {
    context.fillStyle = '#d6a116'
    context.fillRect(0, 0, size, size)
    context.fillStyle = '#141313'
    const band = size / 4
    for (let k = -8; k < 8; k += 1) {
        context.beginPath()
        context.moveTo(k * band, 0); context.lineTo(k * band + band / 2, 0)
        context.lineTo(k * band + band / 2 + size, size); context.lineTo(k * band + size, size)
        context.closePath(); context.fill()
    }
    // Paint walked off in patches down to dark plate, and long scrapes where cargo was dragged.
    for (let index = 0; index < 26; index += 1) {
        const x = random() * size
        const y = random() * size
        for (let chip = 0; chip < 26; chip += 1) {
            const away = random() * random() * 70
            const turn = random() * Math.PI * 2
            context.fillStyle = `rgba(${random() < 0.75 ? '44,42,42' : '96,92,88'},${0.55 + random() * 0.4})`
            context.beginPath(); context.ellipse(x + Math.cos(turn) * away, y + Math.sin(turn) * away * 0.7, 2 + random() * 11, 1.5 + random() * 7, random() * 3, 0, Math.PI * 2); context.fill()
        }
    }
    for (let index = 0; index < 12; index += 1) {
        const y = random() * size
        for (let line = 0; line < 5; line += 1) { context.fillStyle = `rgba(30,28,27,${0.3 + random() * 0.4})`; context.fillRect(random() * 120, y + line * 4, 160 + random() * 300, 1 + random() * 2) }
    }
    // Worn paint: scrapes down to bare steel, and grime.
    for (let index = 0; index < 900; index += 1) {
        context.fillStyle = random() < 0.6 ? `rgba(40,36,30,${0.2 + random() * 0.4})` : `rgba(150,150,150,${0.2 + random() * 0.3})`
        context.fillRect(random() * size, random() * size, 1 + random() * 8, 1 + random() * 2)
    }
    for (let index = 0; index < 14; index += 1) {
        const x = random() * size
        const y = random() * size
        const r = 20 + random() * 50
        const gradient = context.createRadialGradient(x, y, 0, x, y, r)
        gradient.addColorStop(0, 'rgba(10,8,6,0.4)'); gradient.addColorStop(1, 'rgba(10,8,6,0)')
        context.fillStyle = gradient
        context.fillRect(x - r, y - r, 2 * r, 2 * r)
    }
})

// Dark steel panels with seams, vents and screws, for consoles and cabinets.
const panelTexture = () => paintedTexture('lair-panel', 512, (context, size, random) => {
    speckle(context, size, random, { base: '#24262b', flecks: ['#2a2d32', '#1d1f23', '#30333a'], count: 9000,
        blotches: [['rgba(0,0,0,0.3)', 12, 70]] })
    const panels = [[0, 0, 256, 256], [256, 0, 256, 128], [256, 128, 256, 128], [0, 256, 512, 96], [0, 352, 170, 160], [170, 352, 342, 160]]
    for (const [x, y, w, h] of panels) {
        context.fillStyle = '#0b0c0e'
        context.fillRect(x, y, w, 4); context.fillRect(x, y, 4, h)
        context.fillStyle = 'rgba(255,255,255,0.1)'
        context.fillRect(x + 4, y + 4, w - 4, 2); context.fillRect(x + 4, y + 4, 2, h - 4)
        for (const [sx, sy] of [[x + 12, y + 12], [x + w - 12, y + 12], [x + 12, y + h - 12], [x + w - 12, y + h - 12]]) {
            context.fillStyle = '#5a5d63'
            context.beginPath(); context.arc(sx, sy, 3.5, 0, Math.PI * 2); context.fill()
        }
    }
    // Vent slots.
    for (const [x, y, rows] of [[40, 40, 9], [300, 160, 4], [210, 380, 5]]) {
        for (let row = 0; row < rows; row += 1) {
            context.fillStyle = '#050506'
            context.fillRect(x, y + row * 18, 160, 8)
            context.fillStyle = 'rgba(255,255,255,0.08)'
            context.fillRect(x, y + row * 18 + 8, 160, 2)
        }
    }
})

// Catwalk grating: a dark grid of flat bars.
const grateTexture = () => paintedTexture('lair-grate', 512, (context, size) => {
    context.fillStyle = '#060607'
    context.fillRect(0, 0, size, size)
    for (let y = 0; y < size; y += 22) {
        context.fillStyle = '#3d4046'; context.fillRect(0, y, size, 7)
        context.fillStyle = 'rgba(255,255,255,0.12)'; context.fillRect(0, y, size, 2)
    }
    for (let x = 0; x < size; x += 64) {
        context.fillStyle = '#34373c'; context.fillRect(x, 0, 5, size)
    }
})

// Rack fronts: four 42U racks side by side, 16 px to a unit.
const rackTexture = () => paintedTexture('lair-rack', 1024, (context, size, random) => {
    context.fillStyle = '#16181c'
    context.fillRect(0, 0, size, size)
    for (let rack = 0; rack < 4; rack += 1) {
        const x0 = rack * 256
        context.fillStyle = '#1b1d22'
        context.fillRect(x0 + 6, 0, 18, size); context.fillRect(x0 + 232, 0, 18, size)
        let y = 40
        while (y < size - 40) {
            const units = [1, 1, 2, 2, 3, 4][Math.floor(random() * 6)]
            const h = units * 16
            if (y + h > size - 40) break
            if (random() < 0.12) { y += h; continue }
            const shade = 48 + Math.floor(random() * 30)
            context.fillStyle = `rgb(${shade},${shade + 2},${shade + 6})`
            context.fillRect(x0 + 26, y + 1, 204, h - 2)
            context.fillStyle = 'rgba(255,255,255,0.1)'
            context.fillRect(x0 + 26, y + 1, 204, 1)
            // Vents or drive bays.
            if (units > 1 && random() < 0.6) {
                for (let bay = 0; bay < 8; bay += 1) {
                    context.fillStyle = '#0a0b0d'
                    context.fillRect(x0 + 34 + bay * 18, y + 4, 14, h - 8)
                }
            } else {
                for (let slot = 0; slot < 14; slot += 1) {
                    context.fillStyle = '#08090a'
                    context.fillRect(x0 + 34 + slot * 11, y + 5, 3, h - 10)
                }
            }
            // LED sockets and handles.
            context.fillStyle = '#050505'
            context.fillRect(x0 + 188, y + 3, 38, 10)
            context.fillStyle = '#6a6d73'
            context.fillRect(x0 + 28, y + 3, 4, h - 6); context.fillRect(x0 + 224, y + 3, 4, h - 6)
            y += h
        }
    }
})

const barrelTexture = () => paintedTexture('lair-barrel', 512, (context, size, random) => {
    speckle(context, size, random, { base: '#d2d0cb', flecks: ['#bdbab4', '#e0ded9', '#a8a49c'], count: 6000,
        blotches: [['rgba(120,60,20,0.35)', 26, 50], ['rgba(0,0,0,0.25)', 18, 40]] })
    // Rolling hoops.
    for (const v of [0.08, 0.36, 0.64, 0.92]) {
        const y = v * size
        context.fillStyle = 'rgba(0,0,0,0.55)'; context.fillRect(0, y - 6, size, 4)
        context.fillStyle = 'rgba(255,255,255,0.45)'; context.fillRect(0, y - 2, size, 5)
        context.fillStyle = 'rgba(0,0,0,0.4)'; context.fillRect(0, y + 3, size, 3)
    }
    // Rust drips from the hoops.
    for (let index = 0; index < 60; index += 1) {
        const x = random() * size
        const y = [0.08, 0.36, 0.64][Math.floor(random() * 3)] * size + 4
        const gradient = context.createLinearGradient(0, y, 0, y + 30 + random() * 60)
        gradient.addColorStop(0, 'rgba(110,50,15,0.6)'); gradient.addColorStop(1, 'rgba(110,50,15,0)')
        context.fillStyle = gradient
        context.fillRect(x, y, 2 + random() * 3, 90)
    }
    // A hazard label.
    context.fillStyle = '#111111'
    context.fillRect(size * 0.38, size * 0.42, size * 0.18, size * 0.16)
    context.strokeStyle = '#f2c230'
    context.lineWidth = 4
    context.beginPath()
    context.moveTo(size * 0.47, size * 0.445); context.lineTo(size * 0.535, size * 0.555); context.lineTo(size * 0.405, size * 0.555); context.closePath()
    context.stroke()
})

const concreteTexture = () => paintedTexture('lair-concrete', 512, (context, size, random) => {
    speckle(context, size, random, { base: '#4a4642', flecks: ['#55504b', '#3c3936', '#5f5a54', '#2e2b29'], count: 16000,
        blotches: [['rgba(0,0,0,0.35)', 30, 70], ['rgba(255,240,220,0.06)', 20, 60]] })
    // Streaks running down from the pour seams.
    for (let index = 0; index < 90; index += 1) {
        const x = random() * size
        const y = Math.floor(random() * 4) * 128 + 6
        const gradient = context.createLinearGradient(0, y, 0, y + 40 + random() * 80)
        gradient.addColorStop(0, `rgba(10,8,6,${0.2 + random() * 0.3})`); gradient.addColorStop(1, 'rgba(10,8,6,0)')
        context.fillStyle = gradient
        context.fillRect(x, y, 2 + random() * 6, 120)
    }
    for (let y = 0; y < size; y += 128) {
        context.fillStyle = '#1a1817'; context.fillRect(0, y, size, 5)
        context.fillStyle = 'rgba(255,255,255,0.1)'; context.fillRect(0, y + 5, size, 2)
    }
    for (let x = 0; x < size; x += 256) { context.fillStyle = '#1f1d1b'; context.fillRect(x, 0, 4, size) }
})

// A leaf of the blast door: thick plate in worn ochre-grey, its number a storey
// high, bolt heads round the frame and years of knocks and rust.
const blastDoorTexture = () => paintedTexture('lair-blast-door', 1024, (context, size, random) => {
    speckle(context, size, random, { base: '#7d7a70', flecks: ['#88857a', '#6e6b62', '#959184'], count: 14000,
        blotches: [['rgba(30,20,12,0.22)', 30, 160], ['rgba(190,170,130,0.1)', 20, 120]] })
    context.fillStyle = '#b8541f'
    context.fillRect(0, size * 0.36, size, size * 0.3)
    context.fillStyle = '#ddd2b8'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.font = 'bold 400px Impact, "Arial Black", sans-serif'
    // Stencil bridges cut through the numeral.
    context.fillText('07', size / 2, size * 0.515)
    context.fillStyle = '#b8541f'
    for (const x of [0.375, 0.64]) context.fillRect(size * x - 7, size * 0.37, 14, size * 0.28)
    context.fillStyle = '#25211c'
    context.font = 'bold 46px Arial, sans-serif'
    context.fillText('SEALED IN USE   ·   STAND CLEAR', size / 2, size * 0.7)
    const plate = (x, y, w, h) => {
        context.fillStyle = 'rgba(12,10,8,0.85)'; context.fillRect(x, y, w, 6); context.fillRect(x, y, 6, h)
        context.fillStyle = 'rgba(255,245,220,0.2)'; context.fillRect(x + 6, y + 6, w - 6, 3); context.fillRect(x + 6, y + 6, 3, h - 6)
        for (let k = 0.5; k < w / 64; k += 1) for (const by of [y + 24, y + h - 20]) {
            context.fillStyle = 'rgba(10,8,6,0.7)'; context.beginPath(); context.arc(x + k * 64 + 2, by + 3, 10, 0, Math.PI * 2); context.fill()
            context.fillStyle = '#a8a498'; context.beginPath(); context.arc(x + k * 64, by, 8, 0, Math.PI * 2); context.fill()
        }
    }
    for (const [x, y, w, h] of [[0, 0, 512, 369], [512, 0, 512, 369], [0, 369, 1024, 307], [0, 676, 640, 348], [640, 676, 384, 348]]) plate(x, y, w, h)
    // Rust weeping from the seams, chips and scrapes at the height of a trolley.
    for (let index = 0; index < 130; index += 1) {
        const x = random() * size
        const y = [0, 369, 676][Math.floor(random() * 3)] + 8
        const long = 40 + random() * 220
        const run = context.createLinearGradient(0, y, 0, y + long)
        run.addColorStop(0, `rgba(96,40,14,${0.2 + random() * 0.4})`); run.addColorStop(1, 'rgba(96,40,14,0)')
        context.fillStyle = run; context.fillRect(x, y, 2 + random() * 9, long)
    }
    for (let index = 0; index < 420; index += 1) {
        const low = random() < 0.6
        context.fillStyle = random() < 0.6 ? 'rgba(38,32,28,0.7)' : 'rgba(170,165,152,0.6)'
        context.fillRect(random() * size, low ? size * (0.72 + random() * 0.26) : random() * size, 3 + random() * 34, 1 + random() * 5)
    }
})

// The rocket's skin, top of the canvas at the nose tip and down to the
// base, by height (local y 19.3 to -1.4; see Silo). The visitor sees it from
// the deck down to the nose, the canvas's top half.
const rocketTexture = () => paintedTexture('lair-rocket-2', 1024, (context, size, random) => {
    speckle(context, size, random, { base: '#e4e1da', flecks: ['#d4d0c8', '#eeebe5', '#c8c3ba'], count: 12000,
        blotches: [['rgba(60,50,40,0.12)', 40, 90]] })
    // Roll pattern below the nose and at the base.
    for (const [top, height] of [[0.19, 0.04], [0.8, 0.04]]) {
        for (let quarter = 0; quarter < 4; quarter += 1) {
            context.fillStyle = quarter % 2 ? '#141414' : '#e4e1da'
            context.fillRect(quarter * size / 4, top * size, size / 4, height * size)
        }
    }
    context.fillStyle = '#b3241b'
    context.fillRect(0, size * 0.245, size, size * 0.012)
    context.fillRect(0, size * 0.72, size, size * 0.012)
    // Panel seams and rivet lines.
    context.fillStyle = 'rgba(0,0,0,0.25)'
    for (let v = 0.27; v < 0.72; v += 0.03) context.fillRect(0, v * size, size, 2)
    for (let u = 0; u < 1; u += 0.125) context.fillRect(u * size, size * 0.257, 2, size * 0.463)
    context.fillStyle = 'rgba(0,0,0,0.18)'
    for (let v = 0.27; v < 0.72; v += 0.03) for (let u = 0; u < 1; u += 1 / 64) context.fillRect(u * size, v * size + 5, 2, 2)
    // Stencilled lettering down two sides, fitted between the bands
    // (a canvas pixel is 2 cm tall on the rocket and 0.9 cm round it).
    context.fillStyle = '#1a1a1a'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    for (const u of [0.25, 0.75]) {
        context.save()
        context.translate(u * size, size * 0.36)
        context.rotate(-Math.PI / 2)
        context.scale(0.45, 1)
        context.font = 'bold 64px Arial, sans-serif'
        const width = context.measureText('ORBITER 7').width
        context.font = `bold ${Math.floor(64 * Math.min(1, 380 / width))}px Arial, sans-serif`
        context.fillText('ORBITER 7', 0, 0)
        context.restore()
    }
    // Scorching up from the base.
    const burn = context.createLinearGradient(0, size, 0, size * 0.85)
    burn.addColorStop(0, 'rgba(25,18,12,0.85)'); burn.addColorStop(1, 'rgba(25,18,12,0)')
    context.fillStyle = burn
    context.fillRect(0, size * 0.85, size, size * 0.15)
})

// ----------------------------------------------------------- shaders, panels

// A bank of small monitors as one mesh, each screen's mode (0 photo crop,
// 1 bars, 2 radar, 3 map, 4 text, 5 ticker, 6 seismograph, 7 rocket), crop and tint
// carried by its vertices. Screens: { matrix, width, height, mode, crop, tint }.
function monitorBank(screens) {
    const geometry = mergeGeometries(screens.map(({ matrix, width, height, mode, crop = [0, 0, 1, 1], tint = '#ffffff' }) => {
        const plane = new THREE.PlaneGeometry(width, height).applyMatrix4(matrix)
        const colour = new THREE.Color(tint)
        plane.setAttribute('screenLook', new THREE.Float32BufferAttribute(Array(4).fill([mode, colour.r, colour.g, colour.b]).flat(), 4))
        plane.setAttribute('screenCrop', new THREE.Float32BufferAttribute(Array(4).fill(crop).flat(), 4))
        plane.deleteAttribute('normal')
        return plane
    }))
    const material = new THREE.ShaderMaterial({
        uniforms: { map: { value: null }, time: { value: 0 }, alarm: { value: 0 }, calm: { value: 1 } },
        vertexShader: `attribute vec4 screenLook; attribute vec4 screenCrop; varying vec2 vScreenUv; varying float mode; varying vec4 crop; varying vec3 tint;
void main(){ vScreenUv = uv; mode = screenLook.x; tint = screenLook.yzw; crop = screenCrop; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: MONITOR, fog: false, toneMapped: false,
    })
    return { geometry, material }
}

let wallGlowMap = null
function wallGlow() {
    if (wallGlowMap) return wallGlowMap
    wallGlowMap = paintedTexture('lair-wall-glow', 256, (context, size) => {
        const gradient = context.createLinearGradient(0, size, 0, 0)
        gradient.addColorStop(0, 'rgba(255,255,255,0.95)')
        gradient.addColorStop(0.35, 'rgba(255,255,255,0.35)')
        gradient.addColorStop(1, 'rgba(255,255,255,0)')
        context.fillStyle = gradient
        context.fillRect(0, 0, size, size)
    }, { color: false })
    wallGlowMap.wrapS = wallGlowMap.wrapT = THREE.ClampToEdgeWrapping
    return wallGlowMap
}

// Shared materials, built once on first use.
let shared = null
function materials() {
    if (shared) return shared
    const panel = panelTexture()
    const hazard = hazardTexture()
    const grate = grateTexture()
    shared = {
        panel: new THREE.MeshStandardMaterial({ map: panel, ...reliefMaps(panel, { strength: 2.4, roughness: 0.69 }), color: new THREE.Color(1.75, 1.8, 1.95), metalness: 0.35 }),
        hazard: new THREE.MeshStandardMaterial({ map: hazard, ...reliefMaps(hazard, { strength: 1.2, roughness: 0.81 }), metalness: 0.3 }),
        grate: new THREE.MeshStandardMaterial({ map: grate, ...reliefMaps(grate, { strength: 3, roughness: 0.79 }), metalness: 0.75 }),
        // Rails, flanges, the gantry: bare steel, scuffed and a little rusty.
        steel: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#72777f', metalness: 0.8, roughness: 0.38 }), 'bareMetal'),
        // Catwalks, trusses, kerbs and bezels: dark paint, chipped to the steel, grimy near the deck.
        darkSteel: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#4b4f58', metalness: 0.6, roughness: 0.45 }), 'paintedMetal', { chipColor: '#8a8d92' }),
        // Painted pipe runs, streaked with rust from the flanges and brackets.
        pipe: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#5b4a3a', metalness: 0.7, roughness: 0.42 }), 'paintedMetal', { rust: 0.6 }),
        redPipe: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#6e1d16', metalness: 0.55, roughness: 0.4 }), 'paintedMetal', { chips: 0.35 }),
        // Cable jackets: dusty rubber.
        cable: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#0b0b0c', roughness: 0.55, metalness: 0.2 }), 'rubber', { grime: 0.25 }),
        // Valve handwheels: red paint, knocked about (lit by the room, not glowing).
        valve: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#a3170f', metalness: 0.45, roughness: 0.45 }), 'paintedMetal', { scale: 9, chips: 0.6, rust: 0.1 }),
        warm: new RoomPaint({ color: '#ffd9a8', toneMapped: false }),
        cyan: new RoomPaint({ color: '#38e8ff', toneMapped: false }),
        red: new RoomPaint({ color: '#ff3020', toneMapped: false }),
        amber: new RoomPaint({ color: '#ffa424', toneMapped: false }),
    }
    return shared
}

// A strip of hazard stripes lying on the deck, `length` along z.
function hazardStrip(length, width = 0.42) {
    return scaleUV(new THREE.PlaneGeometry(width, length), 1, length / width)
}

// ------------------------------------------------------------------ alarm

// The big red button sounds the alarm: one shared record of when it was
// pressed (LairSilo), which the beacons, lava, cave veins, lamps and monitors
// each read in their own frame. A press re-renders nothing, and every effect
// fades out on the same clock.
// Long enough that the room has calmed before it can be set off again.
const ALARM_REARM = 7.5
const seconds = () => performance.now() / 1000

const ALARM_RED = new THREE.Color('#ff1a0c')
const REST_CYAN = new THREE.Color('#38e8ff')
const REST_WHITE = new THREE.Color('#ffffff')
const DOME_DARK = new THREE.Color('#4a0d08')

// A beam for the rotating beacons: bright at the lamp in the middle,
// spreading and fading toward both ends, painted once.
let beacon = null
function beaconParts() {
    if (beacon) return beacon
    const texture = paintedTexture('lair-beacon-beam', 256, (context, size) => {
        context.clearRect(0, 0, size, size)
        const middle = size / 2
        for (let x = 0; x < size; x += 1) {
            const d = Math.abs(x + 0.5 - middle) / middle
            const half = size * (0.025 + 0.36 * d)
            const strength = (1 - d) ** 1.4
            const gradient = context.createLinearGradient(0, middle - half, 0, middle + half)
            gradient.addColorStop(0, 'rgba(255,255,255,0)')
            gradient.addColorStop(0.5, `rgba(255,255,255,${strength})`)
            gradient.addColorStop(1, 'rgba(255,255,255,0)')
            context.fillStyle = gradient
            context.fillRect(x, middle - half, 1, half * 2)
        }
    }, { color: false })
    texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping
    beacon = {
        beam: new RoomPaint({ map: texture, color: '#ff3a1c', transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
            depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
        dome: new RoomPaint({ color: DOME_DARK.clone(), toneMapped: false }),
        plane: new THREE.PlaneGeometry(8, 8),
        cap: new THREE.SphereGeometry(0.13, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
        foot: new THREE.CylinderGeometry(0.15, 0.17, 0.1, 14),
        lens: new THREE.CylinderGeometry(0.13, 0.13, 0.08, 16),
    }
    return beacon
}

// A rotating warning beacon: a dark red lens until the alarm, then two beams
// sweeping round (crossed additive planes, no light), and a flare each time
// a beam swings past the visitor.
function AlarmBeacon({ alarm, position, phase = 0 }) {
    const { darkSteel } = materials()
    const parts = beaconParts()
    const spinner = useRef(null)
    const flare = useRef(null)
    const scratch = useMemo(() => ({ at: new THREE.Vector3(), axis: new THREE.Vector3(), toward: new THREE.Vector3() }), [])
    useFrame(({ camera }) => {
        if (!spinner.current || !flare.current) return
        const level = alarmLevel(alarm)
        // Kept in the scene but shrunk to nothing at rest, so its program is
        // built with the room's rather than on the first press.
        spinner.current.scale.setScalar(level > 0 ? 1 : 1e-4)
        flare.current.visible = level > 0
        if (!level) return
        const now = seconds()
        spinner.current.rotation.y = now * 6.5 + phase
        spinner.current.updateMatrixWorld()
        const { at, axis, toward } = scratch
        spinner.current.getWorldPosition(at)
        axis.setFromMatrixColumn(spinner.current.matrixWorld, 0).setY(0).normalize()
        toward.copy(camera.position).sub(at).setY(0).normalize()
        const facing = Math.abs(axis.dot(toward)) ** 10
        flare.current.material.opacity = level * (0.25 + 0.75 * facing)
        flare.current.scale.setScalar(0.9 + 2.2 * facing)
    })
    return <group position={position}>
        <mesh geometry={parts.foot} material={darkSteel} position={[0, 0.05, 0]} />
        <mesh geometry={parts.lens} material={parts.dome} position={[0, 0.14, 0]} />
        <mesh geometry={parts.cap} material={parts.dome} position={[0, 0.18, 0]} />
        <group ref={spinner} position={[0, 0.16, 0]} userData={{ dynamic: true }}>
            <mesh geometry={parts.plane} material={parts.beam} rotation={[-Math.PI / 2, 0, 0]} />
            <mesh geometry={parts.plane} material={parts.beam} />
        </group>
        <sprite ref={flare} position={[0, 0.16, 0]} visible={false} renderOrder={4} userData={{ dynamic: true }}>
            <spriteMaterial map={glowTexture()} color="#ff3a20" transparent opacity={0} depthWrite={false}
                blending={THREE.AdditiveBlending} toneMapped={false} fog={false} />
        </sprite>
    </group>
}

// Everything the alarm turns red at once: the lit strips (shared with the
// deck ring and the screen's edge bars), the beacons' lenses and beams, and
// the console's lamps. Also calls the all-clear as the alarm fades.
function AlarmLighting({ alarm, consoleTop }) {
    const { cyan } = materials()
    const parts = beaconParts()
    const was = useRef(0)
    useFrame(() => {
        const level = alarmLevel(alarm)
        if (!level && !was.current) return
        was.current = level
        const now = seconds()
        const blink = 0.5 + 0.5 * Math.sin(now * 9)
        cyan.color.copy(REST_CYAN).lerp(ALARM_RED, Math.min(1, level * 1.4))
        parts.dome.color.copy(DOME_DARK).lerp(ALARM_RED, level)
        parts.beam.opacity = level * 0.9
        consoleTop.emissive.copy(REST_WHITE).lerp(ALARM_RED, level)
        consoleTop.emissiveIntensity = 0.55 + level * (0.6 + 0.8 * blink)
        if (!alarm.calmed && now - alarm.start > ALARM_SECONDS - 1.9) {
            alarm.calmed = true
            playMuseumSound('power-down', { at: [-2.3, 1.2, -13.9], volume: 0.9 })
        }
    })
    // Shared materials outlive the room: leave them as they were found.
    useEffect(() => () => {
        cyan.color.copy(REST_CYAN)
        parts.dome.color.copy(DOME_DARK)
        parts.beam.opacity = 0
    }, [cyan, parts])
    return null
}

// --------------------------------------------------------------------- cave

const VEIN_GLOW = new THREE.Color('#ff5a1a')

// The end wall kept behind the blast door that stands in it (its knobs would push through the leaves).
function clearOfDoor(geometry) {
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const inside = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(position.getX(index)) - 4.4, position.getY(index) - 1.7), 0, 0.8)
        position.setZ(index, THREE.MathUtils.lerp(position.getZ(index), Math.min(position.getZ(index), 0.9), inside))
    }
    geometry.computeVertexNormals()
    return geometry
}

// The ceiling's height over the deck at (x, z).
const roofHeight = () => {
    const push = rockPush(17, 1.2)
    return (x, z) => 9.4 - push(x, z + 13)
}

// Daylight or moonlight on the rock of the volcano's throat (LairVent).
const VENT_GLOW = { value: new THREE.Color('#9cbcff') }
// The lava's light on the roof and columns, turned to crimson by the alarm.
const LAVA_TINT = { value: new THREE.Color('#ffffff') }
const LAVA_CALM = new THREE.Color('#ffffff')
const LAVA_ALERT = new THREE.Color(1.5, 0.2, 0.1)

// The cave's rock shell (a few hundred thousand noise samples: built ahead in idle time).
const CAVE = {
    right: () => rockSurface(28, 11, 3),
    leftNear: () => rockSurface(10, 11, 5),
    leftFar: () => rockSurface(13.2, 11, 7),
    overSilo: () => rockSurface(5, 3.2, 11, 0.5),
    end: () => rockSurface(26, 11, 9),
    ceiling: () => rockSurface(26, 30, 17, 1.2, 3),
}
const caveGeometries = piece('lair-cave', function* () {
    const made = {}
    for (const [name, build] of Object.entries(CAVE)) {
        made[name] = yield* build()
        yield
    }
    clearOfDoor(made.end)
    yield
    made.ceiling = openVent(made.ceiling)
    yield
    return { ...made, vent: ventGeometry(roofHeight()) }
})

// Rock lit by the lava: `glsl` adds to the emissive light, given the
// fragment's world position (vLavaWorld) and a heat the room animates.
function lavaLit(material, key, glsl, skin = false) {
    // What changes slowly over the roof (UNDERGLOW) is worked out at its vertices.
    const slow = skin ? `${UNDERGLOW_SLOW}\n// rock-low` : ''
    const between = skin ? 'varying vec4 vLavaSlow; varying float vLavaWarm;' : ''
    material.userData.heat = { value: 1 }
    material.onBeforeCompile = shader => {
        shader.uniforms.lavaHeat = material.userData.heat
        shader.uniforms.ventGlow = VENT_GLOW
        shader.uniforms.lavaTint = LAVA_TINT
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vLavaWorld;\n${skin ? `${between} uniform float lavaHeat;\n${GLSL_NOISE}` : ''}`)
            .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vec4 lavaWorld = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
lavaWorld = instanceMatrix * lavaWorld;
#endif
vLavaWorld = (modelMatrix * lavaWorld).xyz;
${slow}`)
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${between}\nuniform float lavaHeat;\nuniform vec3 ventGlow;\nuniform vec3 lavaTint;\nvarying vec3 vLavaWorld;\n${GLSL_NOISE}\n${CRACKS}`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${glsl}`)
        if (skin) rockSkin(shader, 'vLavaWorld')
    }
    material.customProgramCacheKey = () => key
    return material
}

// The boulders glow where the lava laps at them, hotter in a surge.
function hotRockMaterial(basalt) {
    const material = basalt.clone()
    material.flatShading = false
    return lavaLit(material, 'lair-hot-rock-3', `
float lavaLap = 1.0 - smoothstep(-0.1, 0.1, vLavaWorld.y + 0.1 * (kitNoise(vLavaWorld * 3.0) - 0.5));
float lavaCrack = smoothstep(0.74, 0.84, kitNoise(vLavaWorld * 6.0)) * (1.0 - smoothstep(0.0, 0.3, vLavaWorld.y));
totalEmissiveRadiance += vec3(0.6, 0.085, 0.006) * (lavaLap * lavaLap + lavaCrack * 0.6) * lavaHeat;`)
}

// The roof over the trenches catches the lava's glow from below, in patches
// (more on the stalactites' hanging tips), fading toward the middle.
const UNDERGLOW_SLOW = `
vec2 lavaDrift = 0.8 * vec2(kitNoise(vLavaWorld * 0.6), kitNoise(vLavaWorld * 0.6 + 5.0));
vLavaSlow = vec4(lavaDrift, 0.008 + 0.04 * pow(kitNoise(vLavaWorld * 0.9 + 2.0), 2.0), kitNoise(vLavaWorld * 0.24 + 8.0));
vLavaWarm = 0.55 + 0.45 * kitNoise(vLavaWorld * vec3(0.5, 0.5, 0.35) + vec3(0.0, 0.0, lavaHeat * 0.4));`
const UNDERGLOW = `
vec3 lavaFace = inverseTransformDirection(normal, viewMatrix);
// Facets turned toward the nearer trench catch it, the far sides of every swell stay dark.
vec3 lavaFrom = normalize(vec3(sign(vLavaWorld.x) * (10.0 - min(abs(vLavaWorld.x), 9.6)), -vLavaWorld.y * 0.8, 1.4 * sin(vLavaWorld.z * 0.6)));
float lavaRelief = pow(clamp(dot(lavaFace, lavaFrom) * 0.5 + 0.5, 0.0, 1.0), 3.0);
float lavaBelow = (0.24 + 0.76 * smoothstep(3.0, 10.8, abs(vLavaWorld.x))) * vLavaWarm * (1.0 + smoothstep(8.6, 6.2, vLavaWorld.y));
totalEmissiveRadiance += lavaTint * vec3(16.0, 5.6, 1.9) * mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.4))), 0.5) * lavaBelow * lavaRelief * lavaHeat;
// Seams of heat branching across the roof, live in some places and long cold in others.
float lavaLive = smoothstep(0.46, 0.68, vLavaSlow.w);
if (lavaLive > 0.0) {
vec2 lavaSeam = vLavaWorld.xz * 0.36 + vLavaSlow.xy + 0.16 * vec2(kitNoise(vLavaWorld * 2.4), kitNoise(vLavaWorld * 2.4 + 5.0));
float lavaSeamAt = lairCrack(lavaSeam);
float lavaSeamWide = vLavaSlow.z;
totalEmissiveRadiance += lavaTint * (vec3(2.0, 0.42, 0.05) * smoothstep(lavaSeamWide, 0.0, lavaSeamAt) * 0.32 + vec3(0.3, 0.05, 0.008) * pow(smoothstep(0.2, 0.0, lavaSeamAt), 2.0)) * lavaLive * (0.35 + 0.4 * lavaHeat);
}
// Cold light down the volcano's throat: bright on the rock high up it, catching the lip and the roof round the mouth.
vec2 ventAway = vLavaWorld.xz - vec2(${VENT.x.toFixed(2)}, ${VENT.z.toFixed(2)});
float ventNear = length(ventAway);
float ventInside = smoothstep(${(VENT.radius + 0.9).toFixed(2)}, ${(VENT.radius - 0.2).toFixed(2)}, ventNear);
float ventFace = clamp(0.5 - 0.5 * dot(lavaFace.xz, ventAway / max(ventNear, 0.1)) + 0.35 * lavaFace.y, 0.0, 1.0);
totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(0.0), ventInside * smoothstep(8.8, 11.0, vLavaWorld.y) * 0.85);
totalEmissiveRadiance += ventGlow * (0.25 + diffuseColor.rgb * 9.0) * ventFace * ventFace * ventInside * (0.12 + 0.6 * smoothstep(8.6, 14.5, vLavaWorld.y));`

// The columns stand between deck and trench: lit up their lava side, dying away with height.
const COLUMN_GLOW = `
float lavaSide = smoothstep(8.1, 9.5, abs(vLavaWorld.x)) * smoothstep(4.6, 0.0, vLavaWorld.y);
totalEmissiveRadiance += lavaTint * vec3(2.2, 0.62, 0.14) * diffuseColor.rgb * lavaSide * lavaHeat;`

function Cave({ theme, alarm, ambience }) {
    const { wall, ceiling, columnRock, hotRock, dripstone } = useMemo(() => {
        const rock = rockTexture()
        const relief = reliefMaps(rock, { strength: 2.6, roughness: 0.91 })
        const basalt = new THREE.MeshStandardMaterial({ map: rock, ...relief, color: '#7d716a', flatShading: true })
        return {
            hotRock: stoneSurface(hotRockMaterial(basalt), { scale: 1.8, cleft: 1, bump: 1.4, dark: '#5c4a42', light: '#d0b4a2' }),
            // The columns: jointed basalt, lit from below on the lava's side.
            columnRock: stoneSurface(lavaLit(new THREE.MeshStandardMaterial({ color: '#75665e', roughness: 0.82, flatShading: true }), 'lair-column-glow-2', COLUMN_GLOW),
                { scale: 1.5, cleft: 1, bump: 1.5, dark: '#54463f', light: '#d8c0b0' }),
            wall: lavaCrackMaterial(new THREE.MeshStandardMaterial({ map: rock, ...relief, color: '#c8ac9a', vertexColors: true, emissive: '#ff5a1a', emissiveIntensity: 1.0 })),
            ceiling: lavaLit(new THREE.MeshStandardMaterial({ map: rock, ...relief, color: '#544843', vertexColors: true }), 'lair-underglow-6', UNDERGLOW, true),
            // Stalactites catch a little of the lava's light from below.
            dripstone: lavaLit(new THREE.MeshStandardMaterial({ map: rock, ...relief, color: '#a08c80', vertexColors: true, emissive: '#ff6a2a', emissiveIntensity: 0.07 }),
                'lair-underglow-6', UNDERGLOW, true),
        }
    }, [])
    // The veins breathe, slowly; under the alarm they flare red, throbbing.
    useFrame(({ clock }) => {
        const t = clock.elapsedTime
        const level = alarmLevel(alarm)
        wall.emissiveIntensity = (0.72 + 0.18 * Math.sin(t * 0.9) + 0.08 * Math.sin(t * 2.7)) * (1 + level * (1.1 + 0.7 * Math.sin(seconds() * 7)))
            * (1 + 1.5 * ambience.surge + 0.35 * ambience.burn)
        wall.emissive.copy(VEIN_GLOW).lerp(ALARM_RED, level * 0.7)
        LAVA_TINT.value.copy(LAVA_CALM).lerp(LAVA_ALERT, level * (0.75 + 0.25 * Math.sin(seconds() * 7)))
        hotRock.userData.heat.value = (0.85 + 0.15 * Math.sin(t * 1.3)) * (1 + 1.6 * ambience.surge + level)
        ceiling.userData.heat.value = dripstone.userData.heat.value = 1.6 * (0.9 + 0.1 * Math.sin(t * 0.9)) * (1 + 1.2 * ambience.surge + 0.6 * level)
    })
    const geometries = useMemo(() => caveGeometries(), [])
    // Stalactites along the edges of the ceiling, kept clear of the view to
    // the screen, the trusses, catwalks and cable runs, each rooted in the
    // ceiling's own surface (its broad drape buried in the rock).
    const stalactites = useMemo(() => {
        const random = seeded(41)
        const ceiling = rockPush(17, 1.2)
        const top = (x, z) => theme.height + 0.4 - ceiling(x, z + 13)
        const items = [[], []]
        for (let index = 0; index < 44; index += 1) {
            const side = index % 2 ? 1 : -1
            const x = side * (7.2 + random() * 4)
            const z = -0.6 - random() * 24.6
            let length = 0.7 + random() * 2.1
            const width = 0.38 + random() * 0.4
            if (z < -19.5 || (x < -10 && z < -8 && z > -14.8)) continue
            if ([-3.5, -9.5, -15.5, -21.2].some(truss => Math.abs(z - truss) < 0.35 + width)) continue
            const root = Math.max(...[[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => top(x + dx * width * 0.6, z + dz * width * 0.6)))
            if (Math.hypot(x - VENT.x, z - VENT.z) < VENT.radius * 1.7) continue
            // Clear of the catwalk's handrail, and short over the cable runs sagging between the trusses.
            const lowest = Math.abs(x) < 7.3 ? 7.0 : (Math.abs(x) < 9.0 ? 8.5 : 7.2)
            length = Math.min(length, root - lowest)
            if (length < 0.45) continue
            items[index % 3 ? 0 : 1].push({ position: [x, root + 0.06, z], scale: [width, length, width * (0.8 + random() * 0.4)], rotation: [(random() - 0.5) * 0.12, random() * 6, (random() - 0.5) * 0.12] })
        }
        return items
    }, [theme])
    const spikes = useMemo(() => [stalactiteGeometry(3), stalactiteGeometry(8, true)], [])
    // Boulders heaped at the foot of the walls, half sunk in the lava.
    const boulders = useMemo(() => {
        const random = seeded(43)
        const items = []
        for (const side of [-1, 1]) {
            for (let z = -0.5; z > -26; z -= 1.3 + random() * 1.6) {
                if (side < 0 && z < -7.9 && z > -15.4) continue
                if (z < LAVA_END + 0.6) continue
                const s = 0.5 + random() * 0.9
                const tone = 0.75 + random() * 0.4
                items.push({ position: [side * (11.1 + random() * 0.4), -0.1, z], scale: [s, s * (0.8 + random() * 0.6), s * 1.2], rotation: [0, random() * 6, 0],
                    color: new THREE.Color(tone, tone * 0.96, tone * 0.92) })
            }
        }
        return items
    }, [])
    // Smooth-shaded, the icosahedron's seams welded.
    const boulder = useMemo(() => {
        const faceted = rockGeometry(5, 1, 3, 0.8)
        faceted.deleteAttribute('normal')
        const geometry = mergeVertices(faceted)
        geometry.computeVertexNormals()
        return geometry
    }, [])
    const columns = useMemo(() => {
        const random = seeded(23)
        const result = []
        for (const obstacle of theme.obstacles.filter(item => Math.abs(item.position[0]) === 8.6)) {
            const [x, , z] = obstacle.position
            for (const [dx, dz] of [[0, 0], [0.62, 0.3], [-0.5, 0.42], [0.2, -0.6], [-0.42, -0.4]]) {
                const h = 3 + random() * 6.5
                const tone = 0.7 + random() * 0.45
                result.push({ position: [x + dx * 0.9, h / 2, z + dz * 0.9], scale: [0.85 + random() * 0.3, h, 0.85 + random() * 0.3], rotation: [0, random() * 1, 0],
                    color: new THREE.Color(tone, tone * 0.95, tone * 0.9) })
            }
        }
        return result
    }, [theme])
    // Hexagonal, with a worn chamfer round the top so each reads as its own stone.
    const column = useMemo(() => new THREE.LatheGeometry([[0.455, -0.5], [0.42, -0.42], [0.42, 0.485], [0.38, 0.5], [0, 0.5]].map(([r, y]) => new THREE.Vector2(r, y)), 6), [])
    const half = theme.width / 2
    return <group>
        {/* The rock is behind everything else, so it is drawn after it: only what shows is worked out. */}
        <mesh renderOrder={2} geometry={geometries.right} material={wall} position={[half + 0.6, 4.6, -13]} rotation={[0, -Math.PI / 2, 0]} />
        <mesh renderOrder={2} geometry={geometries.leftNear} material={wall} position={[-half - 0.6, 4.6, -4]} rotation={[0, Math.PI / 2, 0]} />
        <mesh renderOrder={2} geometry={geometries.leftFar} material={wall} position={[-half - 0.6, 4.6, -20.4]} rotation={[0, Math.PI / 2, 0]} />
        <mesh renderOrder={2} geometry={geometries.overSilo} material={ceiling} position={[-half - 0.8, 9.2, -11.4]} rotation={[0, Math.PI / 2, 0]} />
        <mesh renderOrder={2} geometry={geometries.end} material={wall} position={[0, 4.6, -theme.length - 0.4]} />
        <mesh renderOrder={2} geometry={geometries.end} material={wall} position={[0, 4.6, 1.5]} rotation={[0, Math.PI, 0]} />
        <mesh renderOrder={2} geometry={geometries.ceiling} material={ceiling} position={[0, theme.height + 0.4, -13]} rotation={[Math.PI / 2, 0, 0]} />
        <mesh renderOrder={2} geometry={geometries.vent} material={ceiling} />
        {spikes.map((spike, index) => <Settled key={index} geometry={spike} material={dripstone} items={stalactites[index]} />)}
        <Pieces geometry={boulder} material={hotRock} items={boulders} />
        <Pieces geometry={column} material={columnRock} items={columns} />
    </group>
}

// ---------------------------------------------------------------- the deck

// The lair's seal.
const emblemTexture = () => signTexture('lair-emblem-2', 768, 768, (context, width) => {
    context.clearRect(0, 0, width, width)
    context.translate(width / 2, width / 2)
    context.scale(width / 512, width / 512)
    // Each line cut twice: a glow round it, a paler heart down its middle, and a hair's breadth beside it for company.
    const cut = (wide, path, beside = null) => {
        context.shadowColor = '#ff4a1a'; context.shadowBlur = 45
        context.strokeStyle = '#ff8246'; context.lineWidth = wide
        context.beginPath(); path(); context.stroke()
        context.shadowBlur = 0
        context.strokeStyle = 'rgba(255,214,164,0.75)'; context.lineWidth = wide * 0.22
        context.beginPath(); path(); context.stroke()
        if (!beside) return
        context.strokeStyle = 'rgba(255,122,60,0.8)'; context.lineWidth = 1.6
        context.beginPath(); beside(); context.stroke()
    }
    cut(13, () => context.arc(0, 0, 200, 0, Math.PI * 2), () => { context.arc(0, 0, 186, 0, Math.PI * 2); context.moveTo(214, 0); context.arc(0, 0, 214, 0, Math.PI * 2) })
    // Marks round it like a dial's, the quarters long.
    for (let mark = 0; mark < 72; mark += 1) {
        const [angle, long] = [mark / 72 * Math.PI * 2, mark % 18 === 0 ? 15 : mark % 6 === 0 ? 9 : 4]
        context.strokeStyle = 'rgba(255,150,86,0.85)'; context.lineWidth = mark % 6 ? 1.4 : 3
        context.beginPath(); context.moveTo(Math.cos(angle) * 183, Math.sin(angle) * 183); context.lineTo(Math.cos(angle) * (183 - long), Math.sin(angle) * (183 - long)); context.stroke()
    }
    // A volcano under a ring of orbit, its flanks hatched down to the foot, melt running out of it.
    const cone = inset => () => { context.moveTo(-150 + inset * 1.9, 110 - inset); context.lineTo(-40 + inset * 0.9, -70 + inset); context.lineTo(40 - inset * 0.9, -70 + inset); context.lineTo(150 - inset * 1.9, 110 - inset); context.closePath() }
    context.strokeStyle = 'rgba(255,112,52,0.42)'; context.lineWidth = 1.8
    for (let line = 1; line < 12; line += 1) { const k = line / 12; context.beginPath(); context.moveTo(-34 + 68 * k, -58); context.lineTo(-124 + 248 * k, 98); context.stroke() }
    cut(8, cone(0), cone(11))
    cut(4, () => { context.moveTo(-6, -62); context.bezierCurveTo(-22, -20, 18, 8, -4, 40); context.bezierCurveTo(-18, 62, 6, 78, -10, 100) })
    cut(8, () => context.ellipse(0, -20, 190, 52, -0.25, 0, Math.PI * 2), () => context.ellipse(0, -20, 178, 43, -0.25, 0, Math.PI * 2))
    context.shadowColor = '#ff4a1a'; context.shadowBlur = 45; context.fillStyle = '#ffd2a0'
    context.beginPath(); context.arc(0, -110, 20, 0, Math.PI * 2); context.fill()
    context.shadowBlur = 0; context.strokeStyle = 'rgba(255,160,96,0.9)'; context.lineWidth = 2
    context.beginPath(); context.arc(0, -110, 28, 0, Math.PI * 2); context.stroke()
})

// With somebody at each side of it (PairPlaces) a second seal of light lifts off
// the first, spinning up as the pair of keys turn, and settles back after.
function Seal({ pair }) {
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const ring = useRef(null)
    const material = useMemo(() => new RoomPaint({ map: emblemTexture(), transparent: true, opacity: 0, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), [])
    useEffect(() => () => material.dispose(), [material])
    useFrame((_, delta) => {
        const { charge } = pair
        ring.current.visible = charge > 0.01
        ring.current.rotation.z -= Math.min(delta, 0.05) * charge * charge * (reduced ? 0.5 : 5)
        ring.current.position.y = 0.03 + 1.25 * charge * charge
        ring.current.scale.setScalar(1 + 0.32 * charge)
        material.opacity = 0.75 * charge
    })
    return <mesh ref={ring} material={material} position={[0, 0.03, -8]} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={3}><planeGeometry args={[4.2, 4.2]} /></mesh>
}

// The great wall of screens lights the deck before it: green and blue from the
// monitors either side (and the picture's own, PhotoLight).
function MonitorLight() {
    const { sides, screens } = useMemo(() => {
        const plane = (w, d, x, z) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, 0.016, z)
        const light = (color, opacity) => new RoomPaint({ map: glowTexture(1.3), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false })
        return { sides: mergeGeometries([-1, 1].flatMap(side => [plane(4.6, 6.4, side * 5.6, -20.6), plane(3, 4, side * 7.6, -19.4)])), screens: light('#35d0a8', 0.3) }
    }, [])
    useEffect(() => () => { for (const item of [sides, screens]) item.dispose() }, [sides, screens])
    useFrame(({ clock }) => {
        const t = clock.elapsedTime
        screens.opacity = 0.27 + 0.05 * Math.sin(t * 1.7) + 0.03 * Math.sin(t * 5.3)
    })
    return <group userData={{ dynamic: true }}>
        <mesh geometry={sides} material={screens} renderOrder={2} />
    </group>
}

// Everything stencilled, worn and spilled on the plates, painted into the deck
// itself: laid over it, the whole floor would be lit twice.
function markedDeck(material) {
    const marks = { value: deckMarksTexture() }
    material.onBeforeCompile = shader => {
        shader.uniforms.deckMarks = marks
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vDeckAt;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 deckAt = (modelMatrix * vec4(position, 1.0)).xyz;\nvDeckAt = vec2(deckAt.x, -13.0 - deckAt.z) / vec2(17.6, 27.0) + 0.5;')
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vDeckAt; uniform sampler2D deckMarks;')
            .replace('#include <map_fragment>', '#include <map_fragment>\nvec4 deckMark = texture2D(deckMarks, vDeckAt);\ndiffuseColor.rgb = mix(diffuseColor.rgb, deckMark.rgb, deckMark.a);')
            .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - 0.45 * deckMark.a;')
    }
    material.customProgramCacheKey = () => 'lair-marked-deck'
    return material
}

function Deck({ ambience }) {
    const { floor, plates } = useMemo(() => {
        const deck = deckTexture()
        return {
            floor: markedDeck(new THREE.MeshStandardMaterial({ map: deck, ...reliefMaps(deck, { strength: 1.7, roughness: [0.62, 0.48] }), metalness: 0.55, color: '#c4c6cc' })),
            plates: scaleUV(new THREE.PlaneGeometry(17.6, 27), 17.6 / 4, 27 / 4),
        }
    }, [])
    const { hazard, panel, cyan } = materials()
    const emblem = useMemo(() => emblemTexture(), [])
    const edge = useMemo(() => hazardStrip(26.4), [])
    const across = useMemo(() => hazardStrip(13.4), [])
    // Lava-lit vent grilles let the trench's glow up through the deck.
    const vent = useMemo(() => {
        const texture = paintedTexture('lair-vent-glow-2', 256, context => {
            context.fillStyle = '#000000'
            context.fillRect(0, 0, 256, 256)
            // Hotter toward the middle of the channel below, in drifts.
            const heat = context.createLinearGradient(0, 0, 256, 0)
            for (const [at, colour] of [[0, '#5a1204'], [0.25, '#e8480e'], [0.5, '#ffb050'], [0.75, '#e8480e'], [1, '#5a1204']]) heat.addColorStop(at, colour)
            for (let y = 8; y < 256; y += 16) {
                context.fillStyle = heat
                context.fillRect(10, y, 236, 8)
                context.fillStyle = `rgba(0,0,0,${0.22 + 0.22 * Math.sin(y * 0.0491)})`
                context.fillRect(10, y, 236, 8)
            }
        })
        return glassy(new THREE.MeshStandardMaterial({ color: '#141416', metalness: 0.7, roughness: 0.5, emissiveMap: texture, emissive: '#ffa648', emissiveIntensity: 1.6 }))
    }, [])
    // Long grilles either side of the way in, over channels of the same lava, and the short ones between the columns.
    const grilles = useMemo(() => mergeGeometries([
        ...[-1, 1].flatMap(side => [-10.5, -14.8].map(z => scaleUV(new THREE.PlaneGeometry(0.9, 1.8), 1, 1).rotateX(-Math.PI / 2).translate(side * 7.3, 0, z))),
        // And a row of them along the foot of the monitor wall.
        ...[-4.4, -2.2, 0, 2.2, 4.4].map(x => scaleUV(new THREE.PlaneGeometry(0.5, 1.7), 1, 1).rotateX(-Math.PI / 2).rotateY(Math.PI / 2).translate(x, 0, -21.9)),
        ...[-1, 1].flatMap(side => [-2.1, -4.7, -7.3, -9.9].map(z => scaleUV(new THREE.PlaneGeometry(0.42, 2.4), 1, 1.4).rotateX(-Math.PI / 2).translate(side * 4.05, 0, z))),
    ]), [])
    // The lava under the grilles heaves with the rest of it.
    useFrame(({ clock }) => {
        const t = clock.elapsedTime
        vent.emissiveIntensity = (1.0 + 0.2 * Math.sin(t * 0.9) + 0.12 * Math.sin(t * 2.3 + 1)) * (1 + 1.4 * ambience.surge + 0.8 * alarmLevel(ambience.alarm))
    })
    return <group>
        <mesh renderOrder={1} geometry={plates} material={floor} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -13]} />
        {/* Hazard stripes along both trench edges and before the monitor wall. */}
        {[-1, 1].map(side => <mesh key={side} geometry={edge} material={hazard} position={[side * 8.5, 0.006, -13.2]} rotation={[-Math.PI / 2, 0, 0]} />)}
        <mesh geometry={across} material={hazard} position={[0, 0.006, -22.75]} rotation={[-Math.PI / 2, 0, Math.PI / 2]} />
        <mesh geometry={grilles} material={vent} position={[0, 0.009, 0]} />
        {/* The lair's seal, inlaid in the floor before the console. */}
        <mesh position={[0, 0.012, -8]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[4.2, 4.2]} />
            <roomPaint map={emblem} transparent opacity={0.85} toneMapped={false} depthWrite={false} blending={THREE.AdditiveBlending} /></mesh>
        {/* Lines of light inlaid in the deck, ringing the command station. */}
        <mesh material={cyan} position={[0, 0.01, -14.6]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[4.56, 4.62, 64, 1, Math.PI + 0.3, Math.PI - 0.6]} />
        </mesh>
        <mesh material={panel} position={[0, 0.008, -14.6]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[4.62, 4.9, 64, 1, Math.PI + 0.3, Math.PI - 0.6]} />
        </mesh>
    </group>
}

// -------------------------------------------------------------------- lava

// Guard rail runs [from z, to z] along each trench, broken at the basalt columns.
const RAIL_RUNS = [[-0.5, -6.45], [-8.7, -16.45], [-18.7, LAVA_END + 0.3]]

function LavaChannels({ theme, quality, alarm, ambience }) {
    const { lava, surface, spatter } = useMemo(() => ({ lava: lavaMaterial(), surface: prebuilt(`lair-lava:${quality === 'high'}`, () => lavaGeometry(quality === 'high')), spatter: lavaSpatter(quality === 'high' ? 9 : 5) }), [quality])
    useEffect(() => () => { lava.dispose(); spatter.geometry.dispose(); spatter.material.dispose() }, [lava, spatter])
    useTime([lava, spatter.material])
    // The lava's glow on the walls and over the trenches swells with a surge.
    const glows = useRef(null)
    const glowBase = useRef(null)
    useFrame(() => {
        lava.uniforms.heat.value = alarmLevel(alarm)
        lava.uniforms.surge.value = ambience.surge
        const group = glows.current
        if (!group) return
        if (!glowBase.current) {
            glowBase.current = []
            group.traverse(object => { if ((object.isSprite || object.material?.isMeshBasicMaterial) && object.material.blending === THREE.AdditiveBlending) glowBase.current.push([object.material, object.material.opacity]) })
        }
        for (const [material, opacity] of glowBase.current) material.opacity = opacity * (1 + 1.1 * ambience.surge)
    })
    const { steel, darkSteel, grate } = materials()
    // The guard rail stops at each basalt column and starts again past it.
    const { posts, rails } = useMemo(() => {
        const items = []
        const runs = []
        for (const side of [-1, 1]) {
            for (const [from, to] of RAIL_RUNS) {
                const count = Math.max(1, Math.round((from - to) / 2.2))
                for (let index = 0; index <= count; index += 1) items.push({ position: [side * 8.65, 0.55, from + (to - from) * index / count] })
                runs.push({ x: side * 8.65, z: (from + to) / 2, length: from - to })
            }
        }
        return { posts: items, rails: runs }
    }, [])
    const post = useMemo(() => new THREE.CylinderGeometry(0.035, 0.035, 1.1, 8), [])
    const half = theme.width / 2
    const length = -LAVA_END
    const middle = LAVA_END / 2
    return <group ref={glows}>
        {/* Both trenches and the falls feeding them, and what the bubbles throw up. */}
        <mesh geometry={surface} material={lava} dispose={null} userData={{ dynamic: true }} />
        <primitive object={spatter} />
        {[-1, 1].map(side => <group key={side}>
            {/* Trench lip: a steel kerb, butting up to each basalt column. */}
            {[[0, -6.9], [-8.1, -16.9], [-18.1, LAVA_END]].map(([from, to]) => <mesh key={from} material={darkSteel} position={[side * 8.8, -0.04, (from + to) / 2]}>
                <boxGeometry args={[0.22, 0.18, from - to]} />
            </mesh>)}
            {/* Lava light thrown up the cave wall. */}
            <mesh position={[side * (half - 0.35), 2.6, middle]} rotation={[0, -side * Math.PI / 2, 0]} userData={{ dynamic: true }}>
                <planeGeometry args={[length, 5.4]} />
                <roomPaint map={wallGlow()} color="#ff5a1a" transparent opacity={0.13} blending={THREE.AdditiveBlending}
                    depthWrite={false} toneMapped={false} />
            </mesh>
            {rails.filter(rail => Math.sign(rail.x) === side).map(rail => <group key={rail.z}>
                <mesh material={steel} position={[rail.x, 1.08, rail.z]}><boxGeometry args={[0.06, 0.06, rail.length + 0.06]} /></mesh>
                <mesh material={steel} position={[rail.x, 0.62, rail.z]}><boxGeometry args={[0.04, 0.04, rail.length]} /></mesh>
            </group>)}
            {/* The trench ends in a steel bulkhead; a grated service ledge runs on behind it, under the monitor wall. */}
            <mesh material={darkSteel} position={[side * (half - 1.1), -0.05, LAVA_END - 0.1]}><boxGeometry args={[2.4, 0.3, 0.2]} /></mesh>
            <mesh material={grate} position={[side * (half - 0.9), -0.05, (LAVA_END - 0.2 - theme.length - 0.6) / 2]}>
                <boxGeometry args={[2.8, 0.1, theme.length + 0.4 + LAVA_END]} />
            </mesh>
            {/* (Swelling with a surge, so left out of the room's static batch.) */}
            <group userData={{ dynamic: true }}>
                {[-2, -6.5, -11, -15.5, -19].map(z => <Glow key={z} position={[side * (half - 1.1), 0.4, z]} color="#ff5a14" size={5} opacity={0.17} />)}
            </group>
            <Specks kind="ember" count={quality === 'high' ? 180 : 60} low={[side * (half - 2), -0.2, LAVA_END + 0.3]} high={[side * (half - 0.1), 7, -1]}
                size={0.06} speed={0.9} color="#ffb24a" colorB="#ff3a10" seed={side > 0 ? 7 : 8} />
            {/* Heat haze: slow, smoky puffs off the lava. */}
            <Specks kind="ember" count={quality === 'high' ? 40 : 14} low={[side * (half - 2), 0, LAVA_END + 0.3]} high={[side * (half - 0.2), 5, -1]}
                size={1.1} speed={0.25} color="#5a4038" opacity={0.16} additive={false} seed={side > 0 ? 17 : 18} />
        </group>)}
        <Pieces geometry={post} material={steel} items={posts} />
    </group>
}

// -------------------------------------------------------------- rocket silo

// Behind an opening in the left wall: a shaft dropping into the mountain with
// a rocket on its pad, gantry alongside.
const SILO = { x: -16.6, z: -11.4, radius: 5 }

function Silo({ quality, ambience }) {
    const { x: cx, z: cz, radius } = SILO
    const { shaft, rocketMaterial } = useMemo(() => {
        const concrete = concreteTexture()
        const rocket = rocketTexture()
        return {
            shaft: new THREE.MeshStandardMaterial({ map: concrete, ...reliefMaps(concrete, { strength: 2.4, roughness: 0.94 }), color: '#b0a8a0' }),
            rocketMaterial: new THREE.MeshStandardMaterial({ map: rocket, ...reliefMaps(rocket, { strength: 0.8, roughness: 0.45 }), metalness: 0.25 }),
        }
    }, [])
    const { steel, darkSteel, hazard, grate, warm, red } = materials()
    // The lamps' light on the wall, the pit's glow, and a test burn's blaze.
    const wash = useMemo(() => shaftLightMaterial(), [])
    useEffect(() => () => wash.dispose(), [wash])
    useFrame(({ clock }) => {
        const { time, burn, warn } = wash.uniforms
        time.value = clock.elapsedTime
        burn.value = ambience.burn
        warn.value = ambience.warn
        // The rocket's skin takes the fire's light from below.
        rocketMaterial.emissive.setRGB(0.3 * ambience.burn + 0.2 * ambience.warn, 0.07 * ambience.burn, 0.008 * ambience.burn)
    })
    const shaftGeometry = useMemo(() => scaleUV(new THREE.CylinderGeometry(radius, radius, 32, 48, 1, true), 8, 7), [radius])
    // (Seen from inside.)
    const shaftWall = useMemo(() => insideOut(shaftGeometry), [shaftGeometry])
    // Ribs ring the shaft except across the opening into the room.
    const rib = useMemo(() => new THREE.TorusGeometry(radius - 0.15, 0.14, 6, 40, Math.PI * 2 - 1.5).rotateZ(0.75), [radius])
    const rocket = useMemo(() => {
        const profile = [[0.001, -1.4], [1.0, -1.4], [0.75, -0.3], [1.45, 0], [1.5, 0.4], [1.5, 11], [1.3, 12], [1.3, 15.5],
            [1.2, 16.6], [0.95, 17.6], [0.6, 18.5], [0.25, 19.1], [0.001, 19.3]]
        const geometry = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 40)
        // Skin mapped by height, so the paint keeps its proportions.
        const position = geometry.getAttribute('position')
        const uv = geometry.getAttribute('uv')
        for (let index = 0; index < position.count; index += 1) uv.setY(index, (position.getY(index) + 1.4) / 20.7)
        return geometry
    }, [])
    const fins = useMemo(() => Array.from({ length: 4 }, (_, index) => {
        const angle = index * Math.PI / 2 + Math.PI / 4
        return { position: [Math.cos(angle) * 1.75, 1.3, Math.sin(angle) * 1.75], rotation: [0, -angle, 0] }
    }), [])
    const fin = useMemo(() => {
        const shape = new THREE.Shape()
        shape.moveTo(-0.3, -1.2); shape.lineTo(0.9, -1.6); shape.lineTo(0.9, -0.6); shape.lineTo(-0.3, 2.4); shape.closePath()
        return new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }).translate(0, 0, -0.06)
    }, [])
    // The gantry tower and its arms, one merged mesh.
    const gantry = useMemo(() => {
        const box = new THREE.BoxGeometry(0.16, 1, 0.16)
        const parts = []
        const gx = cx - 3.0
        for (const [dx, dz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) parts.push({ geometry: box, from: [gx + dx, -12, cz + dz], to: [gx + dx, 15, cz + dz] })
        for (let y = -10; y < 15; y += 1.6) {
            for (const [a, b] of [[[-0.6, -0.6], [0.6, -0.6]], [[0.6, -0.6], [0.6, 0.6]], [[0.6, 0.6], [-0.6, 0.6]], [[-0.6, 0.6], [-0.6, -0.6]]]) {
                parts.push({ geometry: box, from: [gx + a[0], y, cz + a[1]], to: [gx + b[0], y, cz + b[1]] })
                parts.push({ geometry: box, from: [gx + a[0], y, cz + a[1]], to: [gx + b[0], y + 1.6, cz + b[1]] })
            }
        }
        for (const y of [-2.5, 4.5, 10.5]) {
            for (const dz of [-0.45, 0.45]) parts.push({ geometry: box, from: [gx + 0.6, y, cz + dz], to: [cx - 1.5, y, cz + dz] })
            parts.push({ geometry: new THREE.BoxGeometry(0.85, 0.1, 1.1), position: [gx + 1.02, y - 0.08, cz] })
        }
        return merge(parts)
    }, [cx, cz])
    const lintel = useMemo(() => scaleUV(new THREE.PlaneGeometry(5.8, 0.5), 5.8 / 0.5, 1), [])
    // Bulkhead lamps on the shaft wall, ringed at intervals: a glowing lens between steel caps.
    const lamps = useMemo(() => {
        const items = []
        // Between the ribs (at -6, 0, 6 and 12).
        for (const y of SHAFT_LAMPS.rows) {
            for (let index = 0; index < SHAFT_LAMPS.around; index += 1) {
                const angle = index / SHAFT_LAMPS.around * Math.PI * 2
                // Skip the part of the ring hidden behind the room's wall.
                if (Math.cos(angle) > 0.75) continue
                items.push({ position: [cx + Math.cos(angle) * (radius - 0.08), y, cz + Math.sin(angle) * (radius - 0.08)], rotation: [0, -angle, 0] })
            }
        }
        return items
    }, [cx, cz, radius])
    const lamp = useMemo(() => new THREE.CylinderGeometry(0.1, 0.13, 0.3, 6, 1, true).translate(-0.14, 0, 0), [])
    const cage = useMemo(() => merge([
        { geometry: new THREE.BoxGeometry(0.06, 0.62, 0.42), position: [-0.02, 0, 0] },
        ...[0.2, -0.2].map(y => ({ geometry: new THREE.BoxGeometry(0.3, 0.07, 0.34), position: [-0.15, y, 0] })),
    ]), [])
    const frame = useMemo(() => scaleUV(new THREE.PlaneGeometry(1.0, 7.8), 1, 7.8 / 0.42 / 2.4), [])
    return <group>
        <mesh geometry={shaftWall} material={shaft} position={[cx, 0, cz]} />
        <mesh geometry={shaftGeometry} material={wash} position={[cx, 0, cz]} scale={[0.985, 1, 0.985]} renderOrder={1} />
        {/* Ribs ringing the shaft. */}
        {[-6, 0, 6, 12].map(y => <mesh key={y} geometry={rib} material={darkSteel} position={[cx, y, cz]} rotation={[Math.PI / 2, 0, 0]} />)}
        {/* The fire pit far below, and its glow rising up the shaft. */}
        <mesh position={[cx, -13, cz]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[radius, 32]} />
            <roomPaint color="#ff5a14" toneMapped={false} /></mesh>
        <Glow position={[cx, -7, cz]} color="#ff6a1a" size={16} opacity={0.55} />
        <Glow position={[cx, 1, cz]} color="#ff8a3a" size={10} opacity={0.18} />
        <group position={[cx, -9.6, cz]}>
            <mesh geometry={rocket} material={rocketMaterial} />
            <Pieces geometry={fin} material={rocketMaterial} items={fins} />
        </group>
        <mesh geometry={gantry} material={steel} />
        <Pieces geometry={lamp} material={warm} items={lamps} />
        <Pieces geometry={cage} material={darkSteel} items={lamps} />
        <mesh material={red} position={[cx - 3, 15.1, cz]}><sphereGeometry args={[0.18, 12, 8]} /></mesh>
        <Specks kind="ember" count={quality === 'high' ? 50 : 18} low={[cx - 4, -12, cz - 4]} high={[cx + 3, 14, cz + 4]}
            size={1.6} speed={0.35} color="#6a5850" opacity={0.18} additive={false} seed={29} />
        {/* The opening: steel posts, a lintel and hazard paint. */}
        {[-9.0, -13.8].map(z => <group key={z}>
            <mesh material={darkSteel} position={[-11.6, 3.4, z]}><boxGeometry args={[1.6, 8, 1.0]} /></mesh>
            <mesh geometry={frame} material={hazard} position={[-10.79, 3.4, z]} rotation={[0, Math.PI / 2, 0]} />
        </group>)}
        <mesh material={darkSteel} position={[-11.6, 7.6, cz]}><boxGeometry args={[1.8, 0.9, 6.0]} /></mesh>
        <mesh geometry={lintel} material={hazard} position={[-10.69, 7.6, cz]} rotation={[0, Math.PI / 2, 0]} />
        {/* A bridge out over the lava to the gantry, gated at the deck. */}
        <mesh material={grate} position={[-10.7, 0.02, cz]}><boxGeometry args={[3.8, 0.1, 2.2]} /></mesh>
        {[-1, 1].map(side => <mesh key={side} material={steel} position={[-10.7, 1.05, cz + side * 1.05]}><boxGeometry args={[3.8, 0.06, 0.06]} /></mesh>)}
        <mesh material={red} position={[-11.6, 7.0, -9.62]}><boxGeometry args={[0.2, 0.2, 0.2]} /></mesh>
        <mesh material={red} position={[-11.6, 7.0, -13.18]}><boxGeometry args={[0.2, 0.2, 0.2]} /></mesh>
        <Glow position={[-10.9, 7.0, -9.62]} color="#ff2a1a" size={1.2} opacity={0.7} />
        <Glow position={[-10.9, 7.0, -13.18]} color="#ff2a1a" size={1.2} opacity={0.7} />
    </group>
}

// ------------------------------------------------------- catwalks and pipes

function Industry({ theme }) {
    const { steel, darkSteel, grate, pipe, redPipe, cable } = materials()
    const half = theme.width / 2
    // Catwalks along both walls, high over the lava.
    const catwalk = useMemo(() => {
        const box = new THREE.BoxGeometry(1, 1, 1)
        const parts = []
        for (const side of [-1, 1]) {
            const inner = side * 9.45
            for (let z = 0; z >= -22; z -= 1.8) {
                parts.push({ geometry: box, position: [inner, 6.35, z], scale: [0.05, 1.1, 0.05] })
                // Brackets back to the rock (none across the silo's opening, where it spans between the posts).
                if (side > 0 || z > -8.4 || z < -14.4) parts.push({ geometry: box, from: [side * 9.6, 5.75, z], to: [side * 11.9, 3.6, z], scale: 1 })
            }
            parts.push({ geometry: box, position: [inner, 6.9, -11], scale: [0.07, 0.07, 22] })
            parts.push({ geometry: box, position: [inner, 6.4, -11], scale: [0.05, 0.05, 22] })
            parts.push({ geometry: box, position: [side * 10.25, 5.66, -11], scale: [1.7, 0.1, 22] })
        }
        return merge(parts.map(part => part.from ? { ...part, geometry: new THREE.BoxGeometry(0.1, 1, 0.1) } : part))
    }, [])
    const deck = useMemo(() => scaleUV(new THREE.PlaneGeometry(1.6, 22), 2, 22 / 0.8), [])
    // Pipe runs: two along each wall, two along the ceiling, with flanges.
    // The wall runs on the left stop at the silo opening, sleeved into its posts.
    const { pipes, reds, flanges } = useMemo(() => {
        const runs = []
        const redRuns = []
        // Out of the rock behind the blast door and back into it behind the monitor wall.
        const full = [2.8, -28]
        // The wall runs turn into the rock short of the monitor wall's outer
        // wings (which reach the walls at z -20.7), rather than through them.
        const wallEnd = -20.3
        for (const side of [-1, 1]) {
            for (const [from, to] of side < 0 ? [[0.3, -8.7], [-14.1, wallEnd]] : [[full[0], wallEnd]]) {
                runs.push({ x: side * 10.75, y: 2.5, r: 0.2, from, to }, { x: side * 10.85, y: 3.05, r: 0.13, from, to })
            }
            // Through the trusses where a panel is left open for them.
            redRuns.push({ x: side * 5.75, y: 8.75, r: 0.15, from: full[0], to: full[1] })
            runs.push({ x: side * 6.25, y: 8.78, r: 0.1, from: full[0], to: full[1] })
        }
        const run = ({ x, y, r, from, to }) => ({ geometry: new THREE.CylinderGeometry(r, r, from - to, 12, 1, true), position: [x, y, (from + to) / 2], rotation: [Math.PI / 2, 0, 0] })
        const toGeometry = list => merge(list.map(run))
        const rings = []
        // Each wall run's end: an elbow, and a leg back into the rock through a sleeve.
        const bends = runs.filter(item => item.to === wallEnd).flatMap(({ x, y, r }) => {
            rings.push({ geometry: new THREE.CylinderGeometry(r + 0.07, r + 0.07, 0.14, 12), position: [x + Math.sign(x) * 0.55, y, wallEnd], rotation: [0, 0, Math.PI / 2] })
            return [{ geometry: new THREE.SphereGeometry(r, 12, 8), position: [x, y, wallEnd] },
                { geometry: new THREE.CylinderGeometry(r, r, 1.4, 12, 1, true), position: [x + Math.sign(x) * 0.7, y, wallEnd], rotation: [0, 0, Math.PI / 2] }]
        })
        for (const { x, y, r, from, to } of [...runs, ...redRuns]) {
            for (let z = -1.2; z > -26; z -= 2.6) {
                if (z > from - 0.2 || z < to + 0.2) continue
                rings.push({ geometry: new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.12, 12), position: [x, y, z], rotation: [Math.PI / 2, 0, 0] })
                // Wall runs hang off stand-off brackets bolted back into the rock.
                if (Math.abs(x) > 10) rings.push({ geometry: new THREE.BoxGeometry(1.4, 0.05, 0.07), position: [Math.sign(x) * 11.55, y - r - 0.02, z] },
                    { geometry: new THREE.TorusGeometry(r + 0.02, 0.018, 4, 12), position: [x, y, z + 0.1] })
            }
            // Sleeves where the roof runs pass through the monitor wall's header beam.
            if (Math.abs(x) < 7) for (const z of [-23.22, -24.18]) rings.push({ geometry: new THREE.CylinderGeometry(r + 0.06, r + 0.06, 0.08, 12), position: [x, y, z], rotation: [Math.PI / 2, 0, 0] })
            // Wall sleeves where a run meets the silo's posts.
            if (from !== full[0]) rings.push({ geometry: new THREE.CylinderGeometry(r + 0.07, r + 0.07, 0.14, 12), position: [x, y, from - 0.13], rotation: [Math.PI / 2, 0, 0] })
            if (to !== full[1] && to !== wallEnd) rings.push({ geometry: new THREE.CylinderGeometry(r + 0.07, r + 0.07, 0.14, 12), position: [x, y, to + 0.13], rotation: [Math.PI / 2, 0, 0] })
        }
        return { pipes: merge([...runs.map(run), ...bends]), reds: toGeometry(redRuns), flanges: merge(rings) }
    }, [])
    // Roof trusses spanning the cave, high above the sight line to the screen.
    const trusses = useMemo(() => {
        const box = new THREE.BoxGeometry(0.14, 1, 0.14)
        const parts = []
        for (const z of [-3.5, -9.5, -15.5, -21.2]) {
            parts.push({ geometry: box, from: [-half, 9.1, z], to: [half, 9.1, z] })
            parts.push({ geometry: box, from: [-half, 8.45, z], to: [half, 8.45, z] })
            for (let x = -half; x < half - 0.1; x += 1.1) {
                parts.push({ geometry: box, from: [x, 8.45, z], to: [x, 9.1, z] })
                // The panels the ceiling pipes pass through have no diagonal.
                if (Math.abs(Math.abs(x + 0.55) - 6.05) > 0.1) parts.push({ geometry: box, from: [x, 8.45, z], to: [x + 1.1, 9.1, z] })
            }
        }
        return merge(parts)
    }, [half])
    // Cable bundles sagging between the trusses near the walls, and from the racks up to the catwalks.
    const cables = useMemo(() => {
        const random = seeded(31)
        const tubes = []
        for (const side of [-1, 1]) {
            for (const [from, to] of [[-3.5, -9.5], [-9.5, -15.5], [-15.5, -21.2]]) {
                for (let strand = 0; strand < 3; strand += 1) {
                    const x = side * (7.4 + strand * 0.5 + random() * 0.4)
                    const sag = 1.0 + random() * 1.4
                    // Ends at the gondola's truss hang from its top chord, clear of the car.
                    const end = z => (z === -15.5 ? 9.0 : 8.4)
                    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(x, end(from), from), new THREE.Vector3(x + side * 0.3, 8.4 - sag, (from + to) / 2), new THREE.Vector3(x, end(to), to)])
                    tubes.push(new THREE.TubeGeometry(curve, 20, 0.03 + random() * 0.03, 6))
                }
            }
            for (let strand = 0; strand < 4; strand += 1) {
                const z = -2.2 - strand * 0.9
                const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(side * 7.5, 2.4, z), new THREE.Vector3(side * 8.2, 3.6 + strand * 0.1, z - 0.2),
                    new THREE.Vector3(side * 9.0, 4.4, z - 0.3), new THREE.Vector3(side * 9.5, 5.6, z - 0.2)])
                tubes.push(new THREE.TubeGeometry(curve, 16, 0.04, 6))
            }
        }
        return mergeGeometries(tubes)
    }, [])
    return <group>
        <mesh geometry={catwalk} material={darkSteel} />
        {[-1, 1].map(side => <mesh key={side} geometry={deck} material={grate} position={[side * 10.25, 5.72, -11]} rotation={[-Math.PI / 2, 0, 0]} />)}
        <mesh geometry={pipes} material={pipe} />
        <mesh geometry={reds} material={redPipe} />
        <mesh geometry={flanges} material={steel} />
        <mesh geometry={trusses} material={darkSteel} />
        <mesh geometry={cables} material={cable} />
    </group>
}

// ------------------------------------------------- racks, barrels, monitors

function ServerRacks({ alarm }) {
    const { faceMaterial, lamps } = useMemo(() => {
        const face = rackTexture()
        return {
            faceMaterial: new THREE.MeshStandardMaterial({ map: face, ...reliefMaps(face, { strength: 2, roughness: 0.6 }), metalness: 0.35, color: '#e6ebf4' }),
            lamps: rackLampMaterial(),
        }
    }, [])
    useEffect(() => () => { faceMaterial.dispose(); lamps.dispose() }, [faceMaterial, lamps])
    useTime([lamps])
    useFrame(() => { lamps.uniforms.alarm.value = alarmLevel(alarm) })
    const { darkSteel, amber, panel } = materials()
    const hardware = useMemo(() => rackParts(), [])
    const label = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#d8d4c8', roughness: 0.6, emissive: '#2a2824', emissiveIntensity: 0.5 }), 'plastic'), [])
    useEffect(() => () => { hardware.steel.dispose(); hardware.labels.dispose(); label.dispose() }, [hardware, label])
    const post = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const posts = useMemo(() => [-1, 1].flatMap(side => {
        // Rack-local (x along the run, z out of the face) to world.
        const at = (x, y, z, size) => ({ position: [side * 7.35 - side * z, y, -3.4 + x], rotation: [0, -side * Math.PI / 2, 0], scale: size })
        return [...[-1.8, -0.6, 0.6, 1.8].map(x => at(x, 1.2, 0.44, [0.07, 2.32, 0.05])), at(0, 0.05, 0.44, [3.66, 0.1, 0.06]), at(0, 2.37, 0.44, [3.66, 0.05, 0.05])]
    }), [])
    const face = useMemo(() => {
        const geometry = new THREE.PlaneGeometry(3.6, 2.3)
        const uv = geometry.getAttribute('uv')
        for (let index = 0; index < uv.count; index += 1) uv.setX(index, uv.getX(index) * 0.75)
        return geometry
    }, [])
    return <group>
        {[-1, 1].map(side => <group key={side} position={[side * 7.35, 0, -3.4]} rotation={[0, -side * Math.PI / 2, 0]}>
            <mesh material={panel} position={[0, 1.2, -0.06]}><boxGeometry args={[3.7, 2.4, 0.95]} /></mesh>
            <mesh geometry={hardware.steel} material={darkSteel} />
            <mesh geometry={hardware.labels} material={label} />
            <mesh geometry={face} material={faceMaterial} position={[0, 1.2, 0.42]} />
            <mesh geometry={face} material={lamps} position={[0, 1.2, 0.424]} />
            {/* Plinth and top cable tray. */}
            <mesh material={darkSteel} position={[0, 2.48, -0.06]}><boxGeometry args={[3.8, 0.16, 1.0]} /></mesh>
            <mesh material={amber} position={[1.7, 2.62, 0.3]}><cylinderGeometry args={[0.07, 0.07, 0.14, 10]} /></mesh>
            <Glow position={[1.7, 2.66, 0.3]} color="#ffa424" size={0.8} opacity={0.75} />
            <AlarmBeacon alarm={alarm} position={[-1.7, 2.56, 0.3]} phase={side * 2} />
            <Glow position={[0, 1.2, 0.9]} color="#5fd8ff" size={3.4} opacity={0.08} />
        </group>)}
        {/* Each run of racks: frame posts between the cabinets, a kick plate, and the ends. */}
        <Pieces geometry={post} material={darkSteel} items={posts} />
        <Extinguishers darkSteel={darkSteel} />
    </group>
}

function Barrels() {
    const material = useMemo(() => {
        const texture = barrelTexture()
        return new THREE.MeshStandardMaterial({ map: texture, ...reliefMaps(texture, { strength: 2.4, roughness: [0.8, 0.5] }), metalness: 0.45 })
    }, [])
    const geometry = useMemo(() => drumGeometry(), [])
    useEffect(() => () => geometry.dispose(), [geometry])
    const items = useMemo(() => {
        const colours = ['#e0b028', '#a8331f', '#3b4a3c', '#e0b028', '#596068']
        const random = seeded(51)
        const result = []
        for (const [cx, cz, side] of [[-6.5, -20.2, -1], [6.5, -20.2, 1]]) {
            const spots = [[0, 0], [0.68, 0.1], [0.3, 0.62], [-0.4, 0.5]]
            spots.forEach(([dx, dz], index) => result.push({ position: [cx + side * dx, 0.44, cz + dz], rotation: [0, random() * 6, 0], color: colours[(index + (side > 0 ? 2 : 0)) % colours.length] }))
            // One lying on its side, clear of the others and the cabinets.
            result.push({ position: [cx - side * 0.2, 0.297, cz - 0.82], rotation: [0, 0.1 * side, Math.PI / 2], color: colours[4] })
        }
        // Two more beside the left rack.
        result.push({ position: [-7.3, 0.44, -5.75], rotation: [0, 1, 0], color: '#a8331f' }, { position: [7.3, 0.44, -5.75], rotation: [0, 2, 0], color: '#e0b028' })
        return result
    }, [])
    return <Pieces geometry={geometry} material={material} items={items} />
}

// The great screen shows the photo whole, whatever its shape. What that leaves
// of the wall is put to work: instruments up each side of a tall one, a
// ticker and traces over and under a wide one. (Turned well down: see MONITOR.)
const WALL = { width: 11.6, height: 6.5 }
function spareScreens({ position: [cx, cy, cz], width, height }) {
    const items = []
    const z = cz + 0.02
    const beside = (WALL.width - width) / 2 - 0.16
    const above = (WALL.height - height) / 2 - 0.12
    if (beside > 1.5) {
        const columns = beside > 2.7 ? 2 : 1
        const wide = beside / columns
        for (const side of [-1, 1]) for (let column = 0; column < columns; column += 1) for (const row of [0, 1, 2]) {
            items.push({ position: [cx + side * (width / 2 + 0.16 + (column + 0.5) * wide), cy + (row - 1) * WALL.height / 3, z], rotationY: 0, width: wide, height: WALL.height / 3,
                mode: [4, 6, 1][(row + column + (side > 0 ? 1 : 0)) % 3], tint: '#5a6a72' })
        }
    } else if (above > 0.35) {
        for (const side of [-1, 1]) items.push({ position: [cx, cy + side * (height / 2 + 0.12 + above / 2), z], rotationY: 0, width: WALL.width, height: above, mode: side > 0 && above < 0.9 ? 5 : 6, crop: [0, 0, 1.08, 1], tint: '#5a6a72' })
    }
    return items
}
const PLAIN = {}
const DUSK = new THREE.Color('#8a8078')

function MonitorWall({ screen, photo, portal, alarm }) {
    const { panel, darkSteel, hazard, red, cyan } = materials()
    const monitors = useMemo(() => {
        const items = []
        const [cx, cy, cz] = screen.position
        // Columns either side of the centre, angled in to form a curve.
        for (const side of [-1, 1]) {
            for (const [column, angle] of [[0, 0.32], [1, 0.62]]) {
                // The inner columns' bezels stop short of the widest photo (5.75 m out).
                const x = cx + side * (7.3 + column * 3.0)
                const z = cz + 0.55 + column * 1.5
                for (const row of [0, 1, 2]) {
                    const mode = [2, 1, 0, 3, 4, 7, 6, 3, 2, 1, 0, 4][row + column * 3 + (side > 0 ? 6 : 0)]
                    const crop = [(column * 0.3 + row * 0.17) % 0.55, (row * 0.23 + 0.1) % 0.5, 0.4, 0.45]
                    items.push({ position: [x, cy - 2.1 + row * 2.2, z], rotationY: -side * angle, width: 2.9, height: 2.0,
                        mode, crop, tint: ['#9fd8ff', '#ffc89a', '#b0ffcf'][row] })
                }
                // A ticker along the top of each column.
                items.push({ position: [x, cy + 3.75, z], rotationY: -side * angle, width: 2.9, height: 0.6, mode: 5, crop: [0, 0, 0.27, 1] })
            }
        }
        // A long ticker over the great screen.
        items.push({ position: [cx, cy + 3.97, cz + 0.05], rotationY: 0, width: 11.6, height: 0.6, mode: 5, crop: [0, 0, 1.08, 1] })
        items.push(...spareScreens(screen))
        return items
    }, [screen])
    const bank = useMemo(() => monitorBank(monitors.map(({ position, rotationY, width, height, ...look }) => ({ ...look, width, height: height - 0.08,
        matrix: new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromAxisAngle(UP, rotationY), new THREE.Vector3(1, 1, 1)) }))), [monitors])
    useEffect(() => () => { bank.geometry.dispose(); bank.material.dispose() }, [bank])
    useTime([bank.material])
    useFrame(() => { bank.material.uniforms.alarm.value = alarmLevel(alarm) })
    // The wall turns itself down for a dark photo, so that the photo is still what is looked at.
    bank.material.uniforms.calm.value = 0.3 + 0.4 * Math.min(1, 1.7 * photoLight(photo?.tint ?? DUSK))
    bank.material.uniforms.map.value = photo?.texture ?? null
    // Bezels, one instanced set per size of monitor.
    const bezels = useMemo(() => {
        const sizes = new Map()
        for (const { width, height, position, rotationY } of monitors) {
            const key = `${width}x${height}`
            if (!sizes.has(key)) sizes.set(key, { geometry: bezelGeometry(width, height), items: [] })
            sizes.get(key).items.push({ position, rotation: [0, rotationY, 0] })
        }
        return [...sizes.values()]
    }, [monitors])
    useEffect(() => () => bezels.forEach(bezel => bezel.geometry.dispose()), [bezels])
    const [cx, cy, cz] = screen.position
    // [x, z, width, height, rotationY]
    const cabinets = useMemo(() => [[cx, cz - 0.1, 11.6, 0.8, 0], ...[-1, 1].flatMap(side => [[cx + side * 7.3, cz + 0.45, 3.0, 1.2, -side * 0.32],
        [cx + side * 10.3, cz + 1.95, 3.0, 1.2, -side * 0.62]])].map(([x, z, width, height, rotation]) => ({
        x, z, width, height, rotation, toe: scaleUV(new THREE.PlaneGeometry(width, 0.18), width / 0.42, 0.43),
    })), [cx, cz])
    return <group>
        {/* The great screen, a heavy frame and its cabinet. */}
        <mesh material={panel} position={[cx, cy, cz - 0.18]}><boxGeometry args={[11.8, 7.2, 0.3]} /></mesh>
        <mesh position={[cx, cy, cz - 0.02]}><planeGeometry args={[11.6, 6.5]} /><roomPaint color="#020306" /></mesh>
        <group position={[cx, cy, cz]}>
            <PhotoScreen photo={photo} width={screen.width} height={screen.height} portal={portal}
                effect={PLAIN} />
        </group>
        {[-1, 1].map(side => <mesh key={side} material={cyan} position={[cx + side * 5.82, cy, cz - 0.02]}><boxGeometry args={[0.04, 6.9, 0.05]} /></mesh>)}
        {/* Its light in the air round it: from behind, never across the picture. */}
        <group userData={{ dynamic: true }}><Glow position={[cx, cy, cz - 0.4]} color={photo?.tint ?? '#9fd8ff'} size={24} opacity={0.16} softness={2.4} /></group>
        <mesh geometry={bank.geometry} material={bank.material} />
        {bezels.map(bezel => <Pieces key={bezel.geometry.uuid} geometry={bezel.geometry} material={darkSteel} items={bezel.items} />)}
        {/* Cabinets under the wall, with a lit kick strip and hazard-painted toe. */}
        {cabinets.map(({ x, z, width, height, rotation, toe }) => <group key={`${x},${z}`} position={[x, 0, z]} rotation={[0, rotation, 0]}>
            <mesh material={panel} position={[0, height / 2, -0.35]}><boxGeometry args={[width, height, 1.0]} /></mesh>
            <mesh geometry={toe} material={hazard} position={[0, 0.09, 0.155]} />
            <mesh material={red} position={[0, height - 0.2, 0.16]}><boxGeometry args={[width - 0.3, 0.03, 0.02]} /></mesh>
            {/* Alarm beacons on the outermost cabinets, sweeping the lava walls. */}
            {Math.abs(x - cx) > 9 && <AlarmBeacon alarm={alarm} position={[0, height, -0.35]} phase={x} />}
        </group>)}
        {/* A header beam above it all. */}
        <mesh material={darkSteel} position={[cx, cy + 4.6, cz - 0.1]}><boxGeometry args={[14, 0.45, 0.9]} /></mesh>
    </group>
}

// The console: three control desks (a sloping work surface lit with
// buttons, keyboards, knobs along a raised instrument bridge with small
// screens set in it), its big red button, and beacons on the wings' bridges.
const DESKS = [[0, -14.2, 6.2, 0], [-4.35, -13.35, 3, -0.55], [4.35, -13.35, 3, 0.55]]

function Console({ alarm, scope, active }) {
    const { panel, red, cyan, darkSteel, amber, warm } = materials()
    const { top, keys } = useMemo(() => {
        const texture = consoleTexture()
        return { top: glassy(new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: '#ffffff', emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.2 })), keys: consoleLampMaterial(texture) }
    }, [])
    useEffect(() => () => { top.dispose(); keys.dispose() }, [top, keys])
    useTime([keys])
    useFrame(() => { keys.uniforms.alarm.value = alarmLevel(alarm) })
    const keyboard = useMemo(() => new THREE.MeshStandardMaterial({ map: keyboardTexture(), roughness: 0.55, metalness: 0.2 }), [])
    const desks = useMemo(() => DESKS.map(([x, z, width, rotation]) => ({ x, z, width, rotation, body: deskGeometry(width), surface: scaleUV(new THREE.PlaneGeometry(width - 0.16, deskSlope.length - 0.06), (width - 0.16) / CONSOLE_TILE, (deskSlope.length - 0.06) / CONSOLE_TILE), details: deskDetails(width),
        bezels: [-1, 1].map(side => side * width * 0.26) })), [])
    // The small screens in the desks' bridges, all six as one mesh.
    const screens = useMemo(() => monitorBank(DESKS.flatMap(([x, z, width, rotation], index) => [-1, 1].map(side => ({
        mode: [1, 2, 6, 3, 4, 1][index * 2 + (side > 0 ? 1 : 0)], width: 0.46, height: 0.074,
        matrix: new THREE.Matrix4().makeRotationY(rotation).setPosition(x, 0, z).multiply(new THREE.Matrix4().makeTranslation(side * width * 0.26, 1.15, -0.0555)) })))), [])
    useTime([screens.material])
    // The desks' backs, all three in one: access panels, cable glands where
    // the floor cables run in, and service lamps.
    const backs = useMemo(() => {
        const matrix = new THREE.Matrix4()
        const parts = DESKS.map(([x, z, width, rotation], index) => {
            const glands = index === 0 ? [[-1.6, 3], [0.4, 3], [1.8, 2]] : [[Math.sign(x) * 0.546, 2]]
            const back = deskBackParts(width, glands)
            matrix.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotation), new THREE.Vector3(1, 1, 1))
            return { steel: back.steel.applyMatrix4(matrix), lamps: back.lamps.applyMatrix4(matrix) }
        })
        return { steel: mergeGeometries(parts.map(part => part.steel)), lamps: mergeGeometries(parts.map(part => part.lamps)) }
    }, [])
    useEffect(() => () => { backs.steel.dispose(); backs.lamps.dispose() }, [backs])
    useEffect(() => () => desks.forEach(desk => { desk.body.dispose(); desk.surface.dispose(); desk.details.keys.dispose(); desk.details.knobs.dispose() }), [desks])
    useEffect(() => () => { screens.geometry.dispose(); screens.material.dispose() }, [screens])
    // (The desk's bevel stands its faces 12 mm proud of the profile.)
    const [slopeZ, slopeY] = onDesk(0.5, 0.016)
    return <group>
        {desks.map(({ x, z, width, rotation, body, surface, details, bezels }) => <group key={x} position={[x, 0, z]} rotation={[0, rotation, 0]}>
            <mesh geometry={body} material={panel} />
            <mesh geometry={surface} material={top} position={[0, slopeY, slopeZ]} rotation={[deskSlope.angle - Math.PI / 2, 0, 0]} />
            <mesh geometry={surface} material={keys} position={[0, slopeY + 0.0015, slopeZ]} rotation={[deskSlope.angle - Math.PI / 2, 0, 0]} />
            <mesh geometry={details.keys} material={keyboard} />
            <mesh geometry={details.knobs} material={darkSteel} />
            {/* Small screens set in the bridge's sloping face. */}
            {bezels.map(at => <mesh key={at} material={darkSteel} position={[at, 1.15, -0.062]}><boxGeometry args={[0.52, 0.094, 0.012]} /></mesh>)}
            {/* Light along the desk's front lip and a recessed toe light. */}
            <mesh material={cyan} position={[0, 0.79, 0.665]}><boxGeometry args={[width - 0.1, 0.018, 0.012]} /></mesh>
            <mesh material={cyan} position={[0, 0.07, 0.525]}><boxGeometry args={[width - 0.3, 0.02, 0.02]} /></mesh>
            {x !== 0 && <AlarmBeacon alarm={alarm} position={[Math.sign(x) * 1.15, 1.26, -0.4]} phase={x} />}
        </group>)}
        <mesh geometry={screens.geometry} material={screens.material} />
        <mesh geometry={backs.steel} material={darkSteel} userData={{ clipOk: true }} />
        <mesh geometry={backs.lamps} material={amber} />
        {/* A work light behind the console, aimed at its back and the cable runs, and the light it throws. */}
        <WorkLight position={[-3.2, 0, -16.8]} yaw={0.85} darkSteel={darkSteel} warm={warm} />
        <mesh position={[-1.7, 0.014, -15.7]} rotation={[-Math.PI / 2, 0, -0.85]} renderOrder={2}>
            <planeGeometry args={[3.2, 4.2]} />
            <roomPaint map={glowTexture(1.3)} color="#ffb070" transparent opacity={0.5} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh position={[-1.2, 0.7, -14.875]} rotation={[0, Math.PI, 0]} renderOrder={2}>
            <planeGeometry args={[3.4, 1.4]} />
            <roomPaint map={glowTexture(1.2)} color="#ffb070" transparent opacity={0.42} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
        {/* The service lamps' spill on the deck behind each desk. */}
        {DESKS.map(([x, z, width, rotation]) => <mesh key={x} position={[x - Math.sin(rotation) * 0.9, 0.012, z - Math.cos(rotation) * 0.9]} rotation={[-Math.PI / 2, 0, rotation]} renderOrder={2}>
            <planeGeometry args={[width + 0.6, 1.4]} />
            <roomPaint map={glowTexture(1.4)} color="#ff9a3a" transparent opacity={0.24} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>)}
        <BigRedButton alarm={alarm} scope={scope} active={active} red={red} panel={panel} />
        <AlarmLighting alarm={alarm} consoleTop={top} />
    </group>
}

// On the centre desk's work surface, between two keyboards, tilted with it.
const BUTTON_ON = onDesk(0.42, 0.012)
const BUTTON = [-1.05, BUTTON_ON[1], -14.2 + BUTTON_ON[0]]

function BigRedButton({ alarm, scope, active, red, panel }) {
    const cap = useRef(null)
    const glow = useRef(null)
    const press = useRef({ amount: 0, last: -10 })
    const collar = useMemo(() => new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.6, metalness: 0.2 }), [])
    useMuseumProp({
        id: 'lair-red-button', scope, active, radius: 0.26,
        position: [BUTTON[0], BUTTON[1] + 0.12, BUTTON[2]],
        label: 'Press the big red button',
        onUse: () => {
            const now = seconds()
            if (now - press.current.last < 0.3) return false
            press.current = { amount: 1, last: now }
            playMuseumSound('click', { at: BUTTON })
            // Already sounding (or only just calmed): the button just clicks.
            if (now - alarm.start < ALARM_REARM) return
            alarm.start = now
            alarm.calmed = false
            playMuseumSound('klaxon', { volume: 0.85 })
            fireMuseumFlash([BUTTON[0], BUTTON[1] + 0.2, BUTTON[2]], { size: 1.1 })
        },
    })
    useFrame((_, delta) => {
        if (!cap.current || !glow.current) return
        const state = press.current
        state.amount = Math.max(0, state.amount - delta * 5)
        cap.current.position.y = 0.085 - 0.04 * Math.sin(state.amount * Math.PI)
        const level = alarmLevel(alarm)
        glow.current.material.opacity = 0.6 + level * (0.4 + 0.6 * Math.abs(Math.sin(seconds() * 9)))
        glow.current.scale.setScalar(0.45 + level * 0.5)
    })
    // Its housing sits flat on the sloping desk: a striped collar, a
    // chrome bezel and the domed cap.
    return <group position={BUTTON} rotation={[deskSlope.angle, 0, 0]} userData={{ dynamic: true }}>
        <mesh material={collar} position={[0, 0.012, 0]}><cylinderGeometry args={[0.2, 0.21, 0.024, 28]} /></mesh>
        <mesh material={panel} position={[0, 0.045, 0]}><cylinderGeometry args={[0.15, 0.17, 0.045, 24]} /></mesh>
        <mesh ref={cap} material={red} position={[0, 0.085, 0]} scale={[1, 0.55, 1]}><sphereGeometry args={[0.12, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
        <sprite ref={glow} position={[0, 0.16, 0]} scale={[0.45, 0.45, 1]} renderOrder={4}>
            <spriteMaterial map={glowTexture()} color="#ff2a1a" transparent opacity={0.6} depthWrite={false}
                blending={THREE.AdditiveBlending} toneMapped={false} fog={false} />
        </sprite>
    </group>
}

// In front of the left wing desk, 1.4 m out from its middle: clear of it at
// every angle of the spin (the chair reaches 0.68 m from its column), and
// outside the photo's outline from the entrance.
const CHAIR = [-5.08, 0, -12.16]

// A blast door behind the way out, sealed.
function BlastDoor() {
    const { darkSteel, steel, hazard, red, warm } = materials()
    const door = useMemo(() => {
        const texture = blastDoorTexture()
        return new THREE.MeshStandardMaterial({ map: texture, ...reliefMaps(texture, { strength: 1.2, roughness: 0.69 }), metalness: 0.35 })
    }, [])
    // Braces bolted across each leaf, and the rams that would drive them apart.
    const [braces, rams] = useMemo(() => [
        merge([-1, 1].flatMap(side => [
            ...[1.35, 3.95].map(y => ({ geometry: new THREE.BoxGeometry(2.7, 0.26, 0.16), position: [side * 2.0, y, 0.17] })),
        ])),
        merge([-1, 1].flatMap(side => [1.35, 3.95].flatMap(y => [
            { geometry: new THREE.CylinderGeometry(0.07, 0.07, 1.5, 10), position: [side * 1.7, y, 0.3], rotation: [0, 0, Math.PI / 2] },
            { geometry: new THREE.CylinderGeometry(0.12, 0.12, 0.9, 10), position: [side * 2.8, y, 0.3], rotation: [0, 0, Math.PI / 2] },
        ]))),
    ], [])
    const chevrons = useMemo(() => scaleUV(new THREE.PlaneGeometry(7, 0.6), 7 / 0.6, 1), [])
    const edge = useMemo(() => scaleUV(new THREE.PlaneGeometry(0.5, 4.4), 1, 4.4 / 0.5), [])
    return <group position={[0, 0, 0.12]} rotation={[0, Math.PI, 0]}>
        {[-1, 1].map(side => <mesh key={side} material={darkSteel} position={[side * 3.9, 3.1, 0.1]}><boxGeometry args={[0.8, 6.2, 0.5]} /></mesh>)}
        <mesh material={darkSteel} position={[0, 5.7, 0.1]}><boxGeometry args={[8.6, 1.0, 0.5]} /></mesh>
        {[-1, 1].map(side => <mesh key={`door${side}`} material={door} position={[side * 1.75, 2.6, 0]}><boxGeometry args={[3.48, 5.2, 0.2]} /></mesh>)}
        {/* Hazard paint along the doors' meeting edges, and the seam between them. */}
        {[-1, 1].map(side => <mesh key={`edge${side}`} geometry={edge} material={hazard} position={[side * 0.3, 2.6, 0.105]} />)}
        <mesh material={darkSteel} position={[0, 2.6, 0.06]}><boxGeometry args={[0.04, 5.2, 0.12]} /></mesh>
        <mesh geometry={braces} material={darkSteel} />
        <mesh geometry={rams} material={steel} />
        <mesh geometry={chevrons} material={hazard} position={[0, 5.7, 0.36]} />
        <mesh geometry={chevrons} material={hazard} position={[0, 0.3, 0.11]} />
        <mesh material={red} position={[0, 6.3, 0.2]}><boxGeometry args={[0.6, 0.14, 0.1]} /></mesh>
        {/* Work lights over the door wash it from above. */}
        {[-1, 1].map(side => <group key={`lamp${side}`} position={[side * 2.4, 5.05, 0.45]}>
            <mesh material={darkSteel} rotation={[0.5, 0, 0]}><cylinderGeometry args={[0.12, 0.26, 0.3, 14, 1, true]} /></mesh>
            <mesh material={warm} position={[0, -0.1, 0.05]} rotation={[0.5, 0, 0]}><circleGeometry args={[0.2, 14]} /></mesh>
            <Glow position={[0, -0.15, 0.15]} color="#ffc890" size={1.1} opacity={0.6} />
        </group>)}
        <mesh position={[0, 2.6, 0.13]} rotation={[0, 0, Math.PI]}>
            <planeGeometry args={[7, 5.2]} />
            <roomPaint map={wallGlow()} color="#ffb070" transparent opacity={0.34} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
        <Glow position={[0, 6.3, 0.4]} color="#ff2a1a" size={1.4} opacity={0.6} />
    </group>
}

// ---------------------------------------------- foreground and the way out

// Between the entrance and the console: painted walkway lines with floor
// lights, a torpedo on its trolley and a stack of ammunition crates with a
// work light.
const CRATES = [
    { size: [1.2, 0.7, 0.8], position: [0, 0, -0.6], faces: ['front', 'left'] },
    { size: [1.0, 0.56, 0.7], position: [0.05, 0.7, -0.6], rotationY: 0.12, stencil: 1, faces: ['left'] },
    { size: [0.9, 0.9, 0.9], position: [0.1, 0, 0.45], rotationY: -0.08, faces: ['front', 'left'] },
]

// The torpedo's middle, on its trolley.
const TORPEDO = [-5.4, 1.02, -6.8]

function Foreground() {
    const { panel, darkSteel, steel, hazard, amber, warm } = materials()
    // Walkway lines: deck paint worn through to the plates where boots go.
    const paint = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#b8901e', roughness: 0.7, metalness: 0.1 }), 'paintedMetal',
        { chips: 0.7, rust: 0, chipColor: '#3a3c40', chipMetal: 0.55 }), [])
    // Naval grey-green, scuffed; rubber pads and tyres.
    const torpedoMaterial = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#56605a', metalness: 0.55, roughness: 0.38 }), 'paintedMetal',
        { chips: 0.3, rust: 0.25 }), [])
    const rubber = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#111113', roughness: 0.85 }), 'rubber'), [])
    const torpedo = useMemo(() => torpedoFittings(), [])
    // The hull has a painted skin of its own: seams, hatches, stencils, bands.
    const hull = useMemo(() => torpedoHull(), [])
    const skin = useMemo(() => { const map = torpedoTexture(); return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 0.7, roughness: [0.6, 0.34] }), metalness: 0.4 }) }, [])
    // The trolley: a deck on two axles, push handle, saddles with rubber
    // pads and straps over the hull.
    const trolley = useMemo(() => mergeGeometries([
        new THREE.BoxGeometry(0.9, 0.06, 2.9).translate(0, 0.47, 0),
        ...[-1, 1].map(side => new THREE.BoxGeometry(0.06, 0.14, 2.9).translate(side * 0.45, 0.45, 0)),
        ...[-1.1, 1.1].map(z => new THREE.BoxGeometry(0.86, 0.12, 0.1).translate(0, 0.36, z)),
        ...[-1.1, 1.1].flatMap(z => [-1, 1].map(side => new THREE.BoxGeometry(0.06, 0.18, 0.08).translate(side * 0.42, 0.27, z))),
        ...[-1.1, 1.1].map(z => new THREE.CylinderGeometry(0.025, 0.025, 1.04, 8).rotateZ(Math.PI / 2).translate(0, 0.16, z)),
        ...[-0.8, 0.8].map(z => new THREE.BoxGeometry(0.74, 0.16, 0.16).translate(0, 0.58, z)),
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-0.35, 0.5, 1.45], [-0.35, 0.9, 1.75], [0.35, 0.9, 1.75], [0.35, 0.5, 1.45]].map(p => new THREE.Vector3(...p))), 24, 0.02, 6),
    ].map(geometry => (geometry.index ? geometry.toNonIndexed() : geometry))), [])
    const straps = useMemo(() => mergeGeometries([-0.8, 0.8].map(z => new THREE.TorusGeometry(0.352, 0.012, 6, 32, Math.PI).translate(0, 1.02, z))), [])
    const pads = useMemo(() => mergeGeometries([-0.8, 0.8].map(z => new THREE.BoxGeometry(0.3, 0.03, 0.17).translate(0, 0.675, z))), [])
    const wheels = useMemo(() => [-1, 1].flatMap(x => [-1.1, 1.1].map(z => ({ position: [x * 0.53, 0.16, z], rotation: [0, 0, Math.PI / 2] }))), [])
    const wheel = useMemo(() => new THREE.CylinderGeometry(0.16, 0.16, 0.09, 20), [])
    useEffect(() => () => { torpedo.dispose(); hull.dispose(); skin.dispose(); trolley.dispose(); straps.dispose(); pads.dispose() }, [torpedo, hull, skin, trolley, straps, pads])
    const lines = useMemo(() => new THREE.PlaneGeometry(0.09, 9.1), [])
    const studs = useMemo(() => [-1, 1].flatMap(side => Array.from({ length: 7 }, (_, index) => ({ position: [side * 3.0, 0.012, -2.2 - index * 1.4], rotation: [-Math.PI / 2, 0, 0] }))), [])
    const stud = useMemo(() => new THREE.CircleGeometry(0.06, 12), [])
    return <group>
        {[-1, 1].map(side => <mesh key={side} geometry={lines} material={paint} position={[side * 2.8, 0.007, -6.05]} rotation={[-Math.PI / 2, 0, 0]} />)}
        <Pieces geometry={stud} material={amber} items={studs} />
        {/* The torpedo trolley, its nose toward the screen. */}
        <group position={[-5.4, 0, -6.8]}>
            <mesh geometry={trolley} material={panel} />
            <mesh material={hazard} position={[0, 0.47, 1.452]}><planeGeometry args={[0.9, 0.06]} /></mesh>
            <mesh geometry={pads} material={rubber} />
            <mesh geometry={straps} material={darkSteel} />
            <Pieces geometry={wheel} material={rubber} items={wheels} />
            <group position={[0, 1.02, 0]}>
                <mesh geometry={torpedo} material={torpedoMaterial} />
                <mesh geometry={hull} material={skin} />
                <mesh material={steel} position={[0, 0, -1.44]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.012, 0.03, 0.08, 10]} /></mesh>
            </group>
        </group>
        {/* Ammunition crates and a work light on a tripod. */}
        <AmmoCrates crates={CRATES} position={[5.5, 0, -7.1]} />
        <WorkLight position={[4.95, 0, -5.75]} yaw={-2.4} darkSteel={darkSteel} warm={warm} />
    </group>
}

// A control box's face (outward along +z from its door): a lit gauge,
// three toggle switches under their lamps, a rotary selector and two push
// buttons, the door's hinge and latch, and a conduit up out of its top.
function controlBoxParts() {
    const cylinder = (r, h, position, tilt = Math.PI / 2, sides = 12) => ({ geometry: new THREE.CylinderGeometry(r, r, h, sides), position, rotation: [tilt, 0, 0] })
    const box = (size, position, rotation) => ({ geometry: new THREE.BoxGeometry(...size), position, rotation })
    const toggles = [-0.18, 0, 0.18]
    const needle = [Math.sin(0.7), Math.cos(0.7)]
    return {
        panel: merge([box([0.6, 0.8, 0.008], [0, 0, 0.004])]),
        steel: merge([{ geometry: new THREE.TorusGeometry(0.105, 0.012, 6, 28), position: [0.06, 0.2, 0.02] },
            ...toggles.flatMap(x => [cylinder(0.028, 0.02, [x, -0.08, 0.018]), cylinder(0.006, 0.07, [x, -0.08 + 0.48 * 0.035, 0.028 + 0.88 * 0.035], Math.PI / 2 - 0.5, 6)]),
            cylinder(0.03, 0.012, [0.06, -0.26, 0.014]), cylinder(0.03, 0.012, [0.17, -0.26, 0.014]), box([0.008, 0.036, 0.006], [-0.14, -0.24, 0.044]),
            cylinder(0.012, 0.8, [-0.31, 0, 0.012], 0, 8), box([0.03, 0.13, 0.03], [0.27, -0.04, 0.024]),
            cylinder(0.05, 0.04, [-0.2, 0.47, -0.11], 0)]),
        dark: merge([box([0.006, 0.085, 0.004], [0.06 + needle[0] * 0.035, 0.2 + needle[1] * 0.035, 0.016], [0, 0, -0.7]),
            cylinder(0.035, 1.12, [-0.2, 1.0, -0.11], 0), box([0.2, 0.22, 0.12], [-0.2, 1.66, -0.11])]),
        red: merge([cylinder(0.045, 0.03, [-0.14, -0.26, 0.024], Math.PI / 2, 16), cylinder(0.022, 0.024, [0.17, -0.26, 0.026]),
            { geometry: new THREE.SphereGeometry(0.014, 8, 6), position: [0, 0.01, 0.014] }]),
        amber: merge([cylinder(0.022, 0.024, [0.06, -0.26, 0.026]), ...[-0.18, 0.18].map(x => ({ geometry: new THREE.SphereGeometry(0.014, 8, 6), position: [x, 0.01, 0.014] }))]),
        face: new THREE.CircleGeometry(0.098, 28).translate(0.06, 0.2, 0.011),
    }
}

// Pipes, valves, control boxes and a sign around the blast door.
function ExitWall() {
    const { pipe, steel, red, valve, darkSteel, panel, amber, warm } = materials()
    const controls = useMemo(() => controlBoxParts(), [])
    useEffect(() => () => Object.values(controls).forEach(geometry => geometry.dispose()), [controls])
    const sign = useMemo(() => signTexture('lair-command-sign', 512, 96, (context, width, height) => {
        context.fillStyle = '#120806'
        context.fillRect(0, 0, width, height)
        context.strokeStyle = '#ff5a2a'
        context.lineWidth = 3
        context.strokeRect(6, 6, width - 12, height - 12)
        context.fillStyle = '#ff8a4a'
        context.font = 'bold 44px Arial, sans-serif'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.fillText('COMMAND  DECK', width / 2, height / 2 + 2)
    }), [])
    return <group>
        {[-1, 1].map(side => <group key={side} position={[side * 4.75, 0, 0.05]}>
            <mesh material={pipe} position={[0, 4.4, 0]}><cylinderGeometry args={[0.16, 0.16, 8.8, 14]} /></mesh>
            <mesh material={pipe} position={[side * 0.42, 4.4, 0.05]}><cylinderGeometry args={[0.1, 0.1, 8.8, 12]} /></mesh>
            {[0.7, 3.4, 6.8].map(y => <mesh key={y} material={steel} position={[0, y, 0]}><cylinderGeometry args={[0.21, 0.21, 0.12, 14]} /></mesh>)}
            <mesh material={valve} position={[0, 1.55, -0.22]}><torusGeometry args={[0.26, 0.035, 8, 24]} /></mesh>
            <mesh material={steel} position={[0, 1.55, -0.15]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.04, 0.04, 0.16, 8]} /></mesh>
            <mesh material={darkSteel} position={[side * 1.0, 1.35, -0.06]}><boxGeometry args={[0.7, 0.9, 0.22]} /></mesh>
            <group position={[side * 1.0, 1.35, -0.17]} rotation={[0, Math.PI, 0]}>
                {[[controls.panel, panel], [controls.steel, steel], [controls.dark, darkSteel], [controls.red, red], [controls.amber, amber], [controls.face, warm]]
                    .map(([geometry, material]) => <mesh key={geometry.uuid} geometry={geometry} material={material} />)}
            </group>
        </group>)}
        <mesh material={darkSteel} position={[0, 7.05, 0.05]}><boxGeometry args={[3.4, 0.7, 0.1]} /></mesh>
        <mesh position={[0, 7.05, -0.01]} rotation={[0, Math.PI, 0]}><planeGeometry args={[3.2, 0.6]} />
            <roomPaint map={sign} toneMapped={false} /></mesh>
        <Glow position={[0, 7.05, -0.3]} color="#ff5a2a" size={3.4} opacity={0.18} />
    </group>
}

// The tree and the bow, fetched only for the end of December.
const LairFestive = readyOrLate(() => import('./LairFestive').then(module => module.default))

export default function LairTheme({ world, theme, photo, quality, visible }) {
    const alarm = useMemo(() => createAlarm(), [])
    // The room's happenings (LairLife): how hard the lava is surging, how hot the rocket burns, its countdown's red, and the alarm.
    const ambience = useMemo(() => ({ surge: 0, burn: 0, warn: 0, swoop: 0, alarm, pair: createPair() }), [alarm])
    const season = useSeason()
    // Lava bubbling in both trenches, and the server racks humming.
    useMuseumSoundEmitter('lava', [-9.9, 0, -12], { reach: 12, active: visible })
    useMuseumSoundEmitter('lava', [9.9, 0, -12], { reach: 12, active: visible })
    useMuseumSoundEmitter('hum', [-7.35, 1.2, -3.4], { reach: 6, active: visible })
    useMuseumSoundEmitter('hum', [7.35, 1.2, -3.4], { reach: 6, active: visible })
    return <group>
        {/* Everything that stands still drawn in a handful of batches. */}
        <StaticBatch>
        <Deck ambience={ambience} />
        <Cave theme={theme} alarm={alarm} ambience={ambience} />
        <LavaChannels theme={theme} quality={quality} alarm={alarm} ambience={ambience} />
        <RailPlates darkSteel={materials().darkSteel} />
        <FloorCables cable={materials().cable} hazard={materials().hazard} />
        <Silo quality={quality} ambience={ambience} />
        <Industry theme={theme} />
        <ServerRacks alarm={alarm} />
        <Barrels />
        <MonitorWall screen={world.screen} photo={photo} portal={world.print} alarm={alarm} />
        <Console alarm={alarm} scope={world} active={visible} />
        <BlastDoor />
        <Foreground />
        <ExitWall />
        </StaticBatch>
        <CommandChair scope={world} active={visible} position={CHAIR} rotation={0.69} alarm={alarm} />
        <Specks kind="dust" count={quality === 'high' ? 260 : 100} low={[-8, 0.5, -24]} high={[8, 8, -2]} size={0.035} speed={0.4}
            color="#ffcf9a" opacity={0.45} seed={4} />
        {season.festive && <Suspense fallback={null}><LairFestive desk={DESKS[2]} torpedo={TORPEDO} alarm={alarm} /></Suspense>}
        <PairPlaces room="lair" pair={ambience.pair} color="#ff7a2a" active={visible} onFull={() => playMuseumSound('beeps', { at: [0, 1, -8], volume: 0.7 })} />
        <Seal pair={ambience.pair} />
        <MonitorLight />
        <PhotoLight photo={photo} width={world.screen.width} z={-20.4} />
        <LairVent alarm={alarm} glow={VENT_GLOW} quality={quality} ambience={ambience} />
        <LairMotion quality={quality} ambience={ambience} darkSteel={materials().darkSteel} warm={materials().warm} />
        <LairLife world={world} visible={visible} ambience={ambience} quality={quality} />
    </group>
}

// (The big painted sheets too: they are drawn on the main thread.)
prebuildWhenIdle([rockTexture, deckTexture, deckMarksTexture, hazardTexture, panelTexture, concreteTexture, blastDoorTexture, rocketTexture, leatherTexture, drabTexture, torpedoTexture, caveGeometries, () => prebuilt('lair-lava:true', () => lavaGeometry(true))])
// What comes apart from it comes with it (museumPhotoThemeLoader).
LairTheme.ahead = () => (museumSeason().festive ? LairFestive.ahead() : null)
