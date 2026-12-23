/* eslint-disable react-hooks/immutability -- The projector's beam, lamp and the screen's glow flicker in place while the reel is changed. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { boughTexture, firGeometry, grassTuft, grassTuftTexture, leafClumpTexture, leafyGeometry, treeMaterial } from './treeCards'
import { box, glowPointsMaterial, partsBuilder, transform } from './DriveInRooftopParts'
import { Batched, GlowPoints, GlowSprites, Merged } from './DriveInRooftopMerged'
import { likelyRoomQuality, prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { Glow, Instances, LightBeam, Particles, PhotoScreen, SkyDome, paintedTexture, reliefMaps, seeded, signTexture, speckle } from '../kit'
import { useMuseumProp } from '../../useMuseumProp'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { playMuseumSound } from '../../museumSound'
import { CarHorns, LeaderOverlay, PopcornMachine, ReelWindow } from './DriveInProps'
import { REEL_SECONDS, REEL_TICKS, inFrame, reelAt, seconds } from './DriveInReel'
import { LightStrings, Moths, NeonSign, WetMirror } from './DriveInRooftopMotion'
import { WinterGround } from './WinterGround'
import { SeasonScene } from './SeasonScene'
import { driveInSeason, prebuildSeason } from './seasonRooms'
import { dressedFirs, driveInWinter, prebuildDriveInWinter } from './driveInSnow'
import { bareTree } from './winterTrees'
import DriveInLife from './DriveInLife'
import { ArrivingCar, Cars } from './DriveInCars'
import { carPiece } from './DriveInCarShapes'
import { SKY, nightEnvironment, woodTexture } from './DriveInNight'
import { CampThings, GateTimbers, MarqueeFrame, Restrooms, RoofGravel, SignFrame, SpeakerPosts, StandFittings, StandInterior, StandRoof, TicketBooth, TowerFittings } from './DriveInSet'
import { CANVAS, CHAIRS, COOLERS, STAND_WINDOWS, awningTexture, standShell, tileMaterial } from './DriveInInteriors'
import { detailed } from './roomSurfaces'
import { DRIVE_IN_ARC_Z, DRIVE_IN_ARRIVAL_ROUTE, DRIVE_IN_BAY_XS, DRIVE_IN_BINS, DRIVE_IN_BLANKET, DRIVE_IN_BOOTH, DRIVE_IN_BUILDING, DRIVE_IN_GATE,
    DRIVE_IN_LAMPS, DRIVE_IN_MARQUEE, DRIVE_IN_POLES, DRIVE_IN_ROWS, DRIVE_IN_TABLES, DRIVE_IN_TOWER as TOWER, driveInArcPoint, fitSignLine } from '../../../../utils/museumDriveInLot'
import { prefersReducedMotion, useHappenings, useSeason } from './roomLife'
import { SEASON, crownFor, paleTexture } from './forestSeasons'
import './roomSounds'

// What happens on its own (DriveInLife.jsx, and the late arrival in DriveInCars.jsx).
const HAPPENINGS = [
    { id: 'drive-in-arrival', every: 420, seconds: 200 },
    { id: 'drive-in-plane', every: 190, seconds: 40 },
    { id: 'drive-in-hiccup', every: 300, seconds: 9, chance: 0.8 },
    { id: 'drive-in-fireworks', every: 3600, seconds: 62 },
]

// Starlight Drive-In: a summer night at a 1950s-style drive-in. Cars face a
// tall lattice screen; the photo is projected from the booth behind them.

const LOT = { width: 41, depth: 47.4, z: -23 }

// ------------------------------------------------------------------ helpers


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
// Summer: the children waiting for the dark have drawn on the forecourt in
// chalk. `at` is a place on the lot (x, z) on the canvas, `metre` its scale.
function chalked(context, at, metre) {
    const draw = (x, z, turn, colour, path, { width = 0.075, fill = false } = {}) => {
        context.save()
        context.translate(...at(x, z))
        context.rotate(turn)
        context.scale(metre, metre)
        context.lineWidth = width
        context.lineCap = context.lineJoin = 'round'
        context.strokeStyle = context.fillStyle = colour
        context.beginPath()
        path(context)
        if (fill) context.fill()
        else context.stroke()
        context.restore()
    }
    const [white, pink, yellow, blue, green, orange] = ['#f4f0e8', '#ff9ac0', '#ffe066', '#8accff', '#a8ec90', '#ffb070']
    // Hopscotch, off to the right of the way in.
    const squares = [[0, 0], [0, -0.62], [-0.32, -1.24], [0.32, -1.24], [0, -1.86], [-0.32, -2.48], [0.32, -2.48], [0, -3.1]]
    squares.forEach(([x, z], index) => draw(3.6 + x, -3.2 + z, 0, [white, yellow, pink, blue][index % 4], c => c.rect(-0.29, -0.29, 0.58, 0.58)))
    draw(3.6, -7.0, 0, orange, c => c.arc(0, 0, 0.42, Math.PI, 0))
    // A great sun, the rocket off the poster, a moon, stars, a flower and a cat.
    draw(-4.4, -5.0, 0, yellow, c => c.arc(0, 0, 0.8, 0, 7), { fill: true })
    for (let ray = 0; ray < 12; ray += 1) draw(-4.4, -5.0, ray / 12 * Math.PI * 2, ray % 2 ? orange : yellow, c => { c.moveTo(0, -1.02); c.lineTo(0, ray % 2 ? -1.35 : -1.6) }, { width: 0.11 })
    draw(-2.2, -7.6, 0.45, white, c => { c.moveTo(0, -1.2); c.quadraticCurveTo(0.5, -0.5, 0.34, 0.6); c.lineTo(-0.34, 0.6); c.quadraticCurveTo(-0.5, -0.5, 0, -1.2) }, { fill: true })
    for (const side of [-1, 1]) draw(-2.2, -7.6, 0.45, pink, c => { c.moveTo(side * 0.34, 0.05); c.lineTo(side * 0.72, 0.75); c.lineTo(side * 0.3, 0.6); c.closePath() }, { fill: true })
    draw(-2.2, -7.6, 0.45, blue, c => c.arc(0, -0.35, 0.17, 0, 7), { fill: true })
    draw(-2.2, -7.6, 0.45, orange, c => { c.moveTo(-0.2, 0.7); c.lineTo(0, 1.35); c.lineTo(0.2, 0.7); c.closePath() }, { fill: true })
    for (const [x, z, size, colour] of [[-0.9, -8.6, 0.26, yellow], [-3.7, -8.4, 0.2, blue], [-1.2, -6.3, 0.2, pink], [5.4, -4.4, 0.3, yellow], [6.3, -6.4, 0.22, green]]) draw(x, z, x, colour, c => {
        for (let point = 0; point < 10; point += 1) c.lineTo(Math.sin(point / 5 * Math.PI) * size * (point % 2 ? 0.45 : 1), -Math.cos(point / 5 * Math.PI) * size * (point % 2 ? 0.45 : 1))
        c.closePath()
    }, { fill: true })
    for (let petal = 0; petal < 6; petal += 1) draw(5.6, -5.6, petal / 6 * Math.PI * 2, petal % 2 ? pink : white, c => c.ellipse(0, -0.42, 0.2, 0.32, 0, 0, 7), { fill: true })
    draw(5.6, -5.6, 0, yellow, c => c.arc(0, 0, 0.17, 0, 7), { fill: true })
    draw(5.6, -4.65, 0, green, c => { c.moveTo(0, -0.4); c.quadraticCurveTo(0.14, 0.2, 0, 0.7) }, { width: 0.09 })
}
const lotDetailTexture = (cars, puddles) => paintedTexture(`drivein-lot-detail5-${SEASON.season === 'summer' ? 'chalk' : 'plain'}`, 1024, (context, size, random) => {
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
    if (SEASON.season === 'summer') chalked(context, at, kx)
    // Wet ground darkening round the puddles.
    for (const puddle of puddles) soft(puddle.x, puddle.z, puddle.rx * 1.5, puddle.rz * 1.5, 'rgba(12,13,16,0.16)')
}, { color: false })

// The lot's marks as a stain over the tarmac's own light: twice what is there
// times this, so 0.5 leaves it be. (Lit in their own right they cost as much
// again as the tarmac, over the whole lot.) `base` is the tarmac they were painted for.
const marksMaterial = map => new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, base: { value: new THREE.Vector3(0.4, 0.385, 0.355) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform vec3 base; varying vec2 vUv;
        void main() { vec4 mark = texture2D(map, vUv); gl_FragColor = vec4(0.5 * (1.0 - mark.a + mark.rgb / base), 1.0); }`,
    blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    transparent: true, depthWrite: false, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
})

const grassTexture = () => paintedTexture('drivein-grass', 512, (context, size, random) => speckle(context, size, random, {
    base: '#17210f', flecks: ['#223116', '#0f170a', '#2b3b1a', '#1b2812'], blotches: [['rgba(8,12,5,0.6)', 30, 60]], count: 18000,
}), { repeat: [60, 60] })

const stuccoTexture = () => paintedTexture('drivein-stucco-relief2', 512, (context, size, random) => {
    speckle(context, size, random, {
        base: '#d4c7ae', flecks: ['#c5b79d', '#e2d8c3', '#b8aa8f', '#cdbfa5'], blotches: [['rgba(120,100,80,0.2)', 26, 70], ['rgba(255,250,235,0.15)', 20, 50]],
        count: 30000, flecksSize: [0.6, 1.3],
    })
    // Trowelled on by hand: broad, shallow sweeps.
    context.lineCap = 'round'
    for (let index = 0; index < 150; index += 1) {
        const [x, y, r, turn] = [random() * size, random() * size, 14 + random() * 30, random() * 6]
        context.strokeStyle = random() < 0.5 ? 'rgba(255,250,236,0.1)' : 'rgba(110,92,70,0.09)'
        context.lineWidth = 3 + random() * 7
        context.beginPath(); context.arc(x, y, r, turn, turn + 0.8 + random()); context.stroke()
    }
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

// ------------------------------------------------------------------- screen

// The screen: a panelled white face on a steel lattice tower, photo projected on it.
function ScreenTower({ screen, photo, portal, reelStart, life }) {
    const steel = useMemo(() => detailed('rust', { color: '#4c4f52', metalness: 0.75, roughness: 0.45, envMap: nightEnvironment(), envMapIntensity: 0.8 },
        { tile: 1.6, stain: ['#5a3624', 0.4] }), [])
    const panel = useMemo(() => {
        const map = screenPanelTexture()
        return new THREE.MeshStandardMaterial({ map, roughness: 0.9, emissive: '#2a2c30',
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
        life.wet.level = level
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
    return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 0.5, roughness: [0.97, 0.9] }) })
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
const STAND_GLOWS = [{ position: [0, 1.6, 2.9], color: '#ffbf75', size: 7, opacity: 0.22 }, { position: [0, 4.4, 1.0], color: '#ff4f7a', size: 6.5, opacity: 0.5 }]
const MARQUEE_GLOWS = [{ position: [0, 7.0, 0.6], color: '#ff5aa0', size: 8, opacity: 0.32 }, { position: [0, 4.55, 0.6], color: '#fff0d0', size: 6, opacity: 0.22 },
    { position: [0, 8.9, 0.3], color: '#ffcf6a', size: 3, opacity: 0.5 }]
const PROJECTOR = inFrame(BOOTH, [0, TOWER.port, TOWER.booth.front - 0.4])
const PROJECTOR_PORT = inFrame(BOOTH, [0, TOWER.port, TOWER.booth.front + 0.05])
const SNACKS_SIGN = inFrame(STAND, [0, 4.4, 0.6])
const MARQUEE_SIGN = inFrame(DRIVE_IN_MARQUEE, [0, 7, 0.4])
const SHELF = new THREE.BoxGeometry(1.7, 0.08, 0.42)
// Stainless counter shelves, scuffed by trays.
const SHELF_MATERIAL = detailed('steel', { color: '#d8d2c4', metalness: 0.5, roughness: 0.3 })

// Next week's feature: a rocket over a ringed planet, in three printed colours and a lot of nerve.
const moviePoster = () => signTexture('drivein-poster3', 384, 576, (context, width, height) => {
    const random = seeded(6)
    const sky = context.createLinearGradient(0, 0, 0, height)
    for (const [at, colour] of [[0, '#12183e'], [0.45, '#4a2a6a'], [0.72, '#d8532e'], [1, '#f6b04a']]) sky.addColorStop(at, colour)
    context.fillStyle = sky
    context.fillRect(0, 0, width, height)
    for (let star = 0; star < 90; star += 1) {
        context.fillStyle = `rgba(255,244,214,${0.3 + random() * 0.7})`
        context.fillRect(random() * width, random() * height * 0.55, 1.5 + random() * 1.5, 1.5 + random() * 1.5)
    }
    // The planet and its rings.
    context.save()
    context.translate(width * 0.68, height * 0.36)
    const ring = front => {
        context.strokeStyle = 'rgba(255,214,140,0.9)'
        for (const [r, wide] of [[128, 9], [146, 4]]) {
            context.lineWidth = wide
            context.beginPath(); context.ellipse(0, 0, r, r * 0.24, -0.35, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); context.stroke()
        }
    }
    ring(false)
    const ball = context.createRadialGradient(-28, -30, 8, 0, 0, 82)
    ball.addColorStop(0, '#ffe9b0'); ball.addColorStop(0.5, '#e8743a'); ball.addColorStop(1, '#5a1c3a')
    context.fillStyle = ball
    context.beginPath(); context.arc(0, 0, 80, 0, Math.PI * 2); context.fill()
    ring(true)
    context.restore()
    // The rocket, climbing out of the dunes on its flame.
    context.save()
    context.translate(width * 0.3, height * 0.55)
    context.rotate(0.38)
    const flame = context.createLinearGradient(0, 70, 0, 190)
    flame.addColorStop(0, '#fff6d0'); flame.addColorStop(0.4, '#ffb02e'); flame.addColorStop(1, 'rgba(255,90,30,0)')
    context.fillStyle = flame
    context.beginPath(); context.moveTo(-17, 70); context.quadraticCurveTo(-26, 130, 0, 190); context.quadraticCurveTo(26, 130, 17, 70); context.fill()
    context.fillStyle = '#b8261f'
    for (const side of [-1, 1]) { context.beginPath(); context.moveTo(side * 18, 22); context.quadraticCurveTo(side * 50, 50, side * 46, 94); context.lineTo(side * 14, 66); context.fill() }
    const hull = context.createLinearGradient(-26, 0, 26, 0)
    hull.addColorStop(0, '#8d97a8'); hull.addColorStop(0.35, '#ffffff'); hull.addColorStop(1, '#59627a')
    context.fillStyle = hull
    context.beginPath(); context.moveTo(0, -100); context.quadraticCurveTo(34, -30, 20, 74); context.lineTo(-20, 74); context.quadraticCurveTo(-34, -30, 0, -100); context.fill()
    context.fillStyle = '#b8261f'
    context.beginPath(); context.moveTo(0, -100); context.quadraticCurveTo(14, -72, 19, -50); context.lineTo(-19, -50); context.quadraticCurveTo(-14, -72, 0, -100); context.fill()
    context.fillStyle = '#1c2a4a'
    for (const y of [-26, 8]) { context.beginPath(); context.arc(0, y, 9, 0, Math.PI * 2); context.fill() }
    context.restore()
    context.fillStyle = '#2a1420'
    context.beginPath(); context.moveTo(0, height * 0.86)
    for (let x = 0; x <= width; x += 12) context.lineTo(x, height * (0.83 + 0.03 * Math.sin(x * 0.021) + 0.012 * Math.sin(x * 0.07)))
    context.lineTo(width, height); context.lineTo(0, height); context.fill()
    context.textAlign = 'center'
    context.font = 'italic bold 25px Georgia, serif'
    context.fillStyle = '#ffe9c2'
    context.fillText('Coming soon', width / 2, 44)
    context.font = 'bold 60px "Arial Narrow", "Trebuchet MS", sans-serif'
    context.lineWidth = 9
    context.strokeStyle = '#7a1420'
    for (const [line, y] of [['MOON', 102], ['RIDERS', 158]]) { context.strokeText(line, width / 2, y); context.fillStyle = '#ffd84a'; context.fillText(line, width / 2, y) }
    context.font = 'bold 19px "Trebuchet MS", sans-serif'
    context.fillStyle = '#f6d9a0'
    context.fillText('IN BLAZING STARLIGHT COLOUR', width / 2, height - 30)
    context.strokeStyle = '#f5d9a0'
    context.lineWidth = 8
    context.strokeRect(7, 7, width - 14, height - 14)
})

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
    const poster = useMemo(() => moviePoster(), [])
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
        <NeonSign sign={BOOTH_LETTERS} position={[0, signRoof + 0.62, 1.505]} />
        <GlowSprites items={BOOTH_GLOWS} />
    </group>
}

function ConcessionStand({ scope, active, stucco }) {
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
        <NeonSign sign={SNACKS_LETTERS} position={[0, 4.4, 0.565]} spill={0.5} />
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

const SNACKS_LETTERS = { scripts: [{ text: 'Snacks', y: -0.34, height: 0.92, colour: '#ff3d62' }], border: { width: 4.1, height: 1.22, colour: '#38d6c4' }, tube: 0.032, stand: 0.08, seed: 5 }
const NAME_LETTERS = { scripts: [{ text: 'Starlight', y: -0.1, height: 0.92, colour: '#ff4f9a' }], tube: 0.034, stand: 0.08, seed: 2 }
const DRIVE_IN_LETTERS = { lines: [{ text: 'DRIVE-IN', height: 0.42, colour: '#35d8ff' }], tube: 0.033, stand: 0.07, faults: [4], seed: 3 }
const BOOTH_LETTERS = { lines: [{ text: 'STARLIGHT', height: 0.5, colour: '#46dcff' }], border: { width: 3.36, height: 0.84, colour: '#ff5a9a' }, tube: 0.034, stand: 0.07, faults: [6], seed: 7 }
const ENTRANCE_LETTERS = { lines: [{ text: 'ENTRANCE', height: 0.36, colour: '#ffb62e' }], tube: 0.027, stand: 0.055, seed: 11 }

// A tall roadside marquee: neon name, chaser bulbs and a letterboard showing
// tonight's feature (the album). The boards hang between two poles (MarqueeFrame).
function Marquee({ position, rotationY, title }) {
    const name = useMemo(() => signTexture('drivein-marquee-name3', 1024, 384, (context, width, height) => {
        context.fillStyle = '#0d2a35'
        context.fillRect(0, 0, width, height)
        context.strokeStyle = '#f6d58a'
        context.lineWidth = 10
        context.strokeRect(14, 14, width - 28, height - 28)
    }), [])
    const feature = (title || 'Tonight').toUpperCase().replace(/\s+/g, ' ').trim().slice(0, 40)
    const board = useMemo(() => signTexture(`drivein-letterboard2:${SEASON.festive}:${feature}`, 1024, 384, (context, width, height) => {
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
        letterLine(context, SEASON.festive ? 'HAPPY HOLIDAYS' : 'DUSK TIL DAWN', width / 2, 320, room, 72, 52)
    }), [feature])
    const { bulbs, halos, rays } = useMemo(() => {
        const bulbs = [[], [], []]
        const halos = [[], [], []]
        const parent = transform(position, [0, rotationY, 0])
        // Round the edge in order, so the light runs along it.
        const [cy, w, h] = [7.0, 2.7, 1.1]
        const edge = [[-w, h], [w, h], [w, -h], [-w, -h], [-w, h]]
        let index = 0
        for (let side = 0; side < 4; side += 1) {
            const [from, to] = [edge[side], edge[side + 1]]
            const steps = Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.3)
            for (let step = 0; step < steps; step += 1) {
                const local = [from[0] + (to[0] - from[0]) * step / steps, cy + from[1] + (to[1] - from[1]) * step / steps, 0.2]
                bulbs[index % 3].push({ position: local })
                halos[index % 3].push({ position: new THREE.Vector3(...local).applyMatrix4(parent).toArray(), color: '#ffd27a' })
                index += 1
            }
        }
        // A starburst on top.
        const rays = Array.from({ length: 14 }, (_, ray) => ({ position: [0, 0, 0], rotation: [0, 0, ray / 14 * Math.PI * 2], scale: [1, 0.4 + (ray % 2) * 0.45, 1] }))
        return { bulbs, halos, rays }
    }, [position, rotationY])
    const bulbGeometry = useMemo(() => new THREE.SphereGeometry(0.055, 8, 6), [])
    const on = useMemo(() => [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: '#ffe7a8', toneMapped: false })), [])
    const haloMaterials = useMemo(() => [0, 1, 2].map(() => glowPointsMaterial(0.75, 0.9)), [])
    const filament = useMemo(() => ({ hot: new THREE.Color('#fff0c0'), cold: new THREE.Color('#4a2c12') }), [])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const star = useRef(null)
    const ray = useMemo(() => new THREE.BoxGeometry(0.06, 1.0, 0.04).translate(0, 0.55, 0), [])
    const gold = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffcf6a', toneMapped: false }), [])
    // The sign boxes: painted sheet steel, rain-streaked.
    const steel = useMemo(() => detailed('paint', { color: '#3d4247', metalness: 0.7, roughness: 0.4, envMap: nightEnvironment(), envMapIntensity: 1 }), [])
    // The chase: a third of the bulbs flare in turn, each cooling slowly after.
    // Every so often the whole edge blinks twice together, then runs on.
    useFrame(({ clock }) => {
        const t = clock.elapsedTime
        const show = t % 14
        on.forEach((material, set) => {
            const p = (t * 1.5 - set / 3 + 1) % 1
            let level = p < 0.1 ? p / 0.1 : Math.exp(-(p - 0.1) * 4.2)
            if (show > 12) level = Math.max(0, Math.sin((show - 12) * Math.PI * 2)) ** 0.5
            if (reduced) level = 0.7
            material.color.copy(filament.cold).lerp(filament.hot, level)
            haloMaterials[set].opacity = 0.08 + 0.87 * level
        })
        if (star.current) {
            star.current.rotation.z = reduced ? 0 : t * 0.12
            star.current.scale.setScalar(reduced ? 1 : 1 + 0.07 * Math.sin(t * 2.1) + 0.03 * Math.sin(t * 5.3))
        }
    })
    return <group>
        <group position={position} rotation={[0, rotationY, 0]}>
            <MarqueeFrame env={nightEnvironment()} />
            <mesh material={steel} position={[0, 7.0, -0.08]}><boxGeometry args={[5.8, 2.6, 0.3]} /></mesh>
            <mesh position={[0, 7.0, 0.08]}><planeGeometry args={[5.2, 1.95]} /><meshBasicMaterial map={name} toneMapped={false} /></mesh>
            <NeonSign sign={NAME_LETTERS} position={[0, 7.05, 0.1]} spill={0.45} />
            <NeonSign sign={DRIVE_IN_LETTERS} position={[0, 6.42, 0.1]} />
            <mesh material={steel} position={[0, 4.55, -0.06]}><boxGeometry args={[5.0, 1.9, 0.26]} /></mesh>
            <mesh position={[0, 4.55, 0.08]}><planeGeometry args={[4.7, 1.62]} /><meshBasicMaterial map={board} toneMapped={false} color="#f2ead6" /></mesh>
            {bulbs.map((items, set) => <Instances key={set} geometry={bulbGeometry} material={on[set]} items={items} />)}
            <group ref={star} position={[0, 8.9, 0.05]}><Instances geometry={ray} material={gold} items={rays} /></group>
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
        const legGeometry = new THREE.BoxGeometry(0.08, 0.83, 0.08)
        return [
            { geometry: new THREE.BoxGeometry(1.9, 0.06, 0.78), material: wood, local: [[0, 0.76, 0, 0]] },
            { geometry: new THREE.BoxGeometry(1.9, 0.05, 0.28), material: wood, local: [[0, 0.45, 0.62, 0], [0, 0.45, -0.62, 0]] },
            { geometry: new THREE.BoxGeometry(0.08, 0.06, 1.5), material: wood, local: [[-0.7, 0.4, 0, 0], [0.7, 0.4, 0, 0]] },
            { geometry: legGeometry, material: wood, local: [[-0.7, 0.362, 0.36, -0.55], [-0.7, 0.362, -0.36, 0.55], [0.7, 0.362, 0.36, -0.55], [0.7, 0.362, -0.36, 0.55]] },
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

// The timber poles the warm bulbs over the picnic tables are strung from
// (the strings themselves swing in the wind: LightStrings).
function StringPoles({ poles }) {
    const pole = useMemo(() => new THREE.CylinderGeometry(0.07, 0.09, 4.4, 8), [])
    const wood = useMemo(() => new THREE.MeshStandardMaterial({ map: woodTexture(), color: '#8a7a6a', ...reliefMaps(woodTexture(), { strength: 2.4, roughness: [0.95, 0.75] }) }), [])
    const items = useMemo(() => poles.map(([x, z]) => ({ position: [x, 2.2, z] })), [poles])
    return <Instances geometry={pole} material={wood} items={items} />
}

// Low puddles of rainwater: dark, glassy, mirroring the screen and the sky.
function Puddles({ puddles, mirrored }) {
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
    const material = useMemo(() => new THREE.MeshStandardMaterial({ color: '#163838', roughness: 0.06, metalness: 1, envMap: nightEnvironment(), envMapIntensity: mirrored ? 0.25 : 0.9, // (The mirror laid over them brings the sky.)
        alphaMap: puddleAlpha(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }), [mirrored])
    const items = useMemo(() => puddles.map(({ x, z, rx, rz, angle }) => ({ position: [x, 0.012, z], rotation: [0, angle, 0], scale: [rx * 2, 1, rz * 2] })), [puddles])
    return <Instances geometry={geometry} material={material} items={items} />
}

// The woods' four tree shapes (near and far spruces and broadleaves), built once ahead of time.
const treeShapes = () => prebuilt('drivein-trees', () => ({ pine: [firGeometry(61, { spread: 0.52 }), firGeometry(62, { near: false, spread: 0.52 })],
    oak: SEASON.snow ? [bareTree(71), bareTree(72, { near: false })] : [leafyGeometry(71), leafyGeometry(72, { near: false })] }))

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
    const geometry = new THREE.SphereGeometry(1, 150, 7, 0, Math.PI * 2, 0, Math.PI * 0.55)
    const position = geometry.getAttribute('position')
    const random = seeded(19)
    const jag = Array.from({ length: 151 }, () => 0.985 + random() * 0.05)
    for (let index = 0; index < position.count; index += 1) {
        const [column, row] = [index % 151, Math.floor(index / 151)]
        const broad = 1 + 0.05 * Math.sin(column / 150 * Math.PI * 10) * Math.sin(row * 1.14)
        const spike = column === 150 ? jag[0] : jag[column]
        position.setXYZ(index, position.getX(index) * broad, position.getY(index) * broad * (row ? spike * (0.99 + random() * 0.025) : 1), position.getZ(index) * broad)
    }
    geometry.computeVertexNormals()
    return geometry
})
// The woods through the year: the same leaves as the other outdoor rooms, dyed tree by tree.
const leafPicture = () => SEASON.season === 'summer' ? leafClumpTexture() : paleTexture('forest-crown', leafClumpTexture(), { keep: 0.1 })
const VERGE = { spring: [1.05, 1.25, 0.9], summer: [1, 1, 1], autumn: [1.7, 0.95, 0.5], winter: [1.5, 1.55, 4] }
const HILLSIDE = { spring: [1.2, 1.4, 1], summer: [1, 1, 1], autumn: [3.4, 1.5, 0.8], winter: [3.6, 3.4, 4.2] }
function Surroundings({ quality, lot }) {
    const { trees, hills, posts, rails, town, tufts } = useMemo(() => {
        const random = seeded(41)
        // Spruces and broadleaves, near (by the fence) and far: four sets.
        const trees = { pine: [[], []], oak: [[], []] }
        const wood = { pine: SEASON.snow ? [0.92, 1.12, 1.16] : [1.25, 1.5, 1.4], oak: [1.4, 1.55, 1.3] }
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
            const far = radius > 42 ? 1 : 0
            if (isPine) trees.pine[far].push({ position: [x, 0, z], scale: [h * 0.32, h, h * 0.32], rotation: [0, turn, 0], color: new THREE.Color(...wood.pine).multiplyScalar(shade) })
            else trees.oak[far].push({ position: [x, 0, z], scale: [h * 0.55, h * 0.68, h * 0.55], rotation: [0, turn, 0], color: crownFor(index) ? new THREE.Color(crownFor(index)[0]).multiplyScalar(shade * 1.25) : new THREE.Color(...wood.oak).multiplyScalar(shade) })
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
        // The picnic meadow, mown short by the tables and long at its edge.
        if (SEASON.blossom || SEASON.season === 'summer') for (let index = 0; index < (quality === 'high' ? 150 : 40); index += 1) {
            const angle = random() * Math.PI * 2
            const reach = 0.6 + 0.36 * random()
            const [x, z] = [17 + Math.cos(angle) * 6 * reach, -6 + Math.sin(angle) * 5.8 * reach]
            if (Math.abs(x) < 20.2 && z < -1.2) tuft(x, z, 0.16 + random() * 0.3)
        }
        // A small town's glow low on the horizon, off to one side.
        const town = Array.from({ length: 5 }, (_, index) => ({ position: [60 + index * 9, 2 + random() * 2, -80 - random() * 20], color: '#ffb070', size: 26, opacity: 0.12, softness: 2.4 }))
        return { trees, hills, posts, rails, town, tufts }
    }, [quality])
    const shapes = useMemo(() => treeShapes(), [])
    const needles = useMemo(() => treeMaterial(boughTexture(SEASON.snow)), [])
    const leaves = useMemo(() => treeMaterial(leafPicture()), [])
    const hill = useMemo(() => hillShape(), [])
    const hillMaterial = useMemo(() => new THREE.MeshStandardMaterial({ map: hillWoods(), color: new THREE.Color(...HILLSIDE[SEASON.season]), roughness: 1, emissive: '#2a2136', emissiveIntensity: 0.35 }), [])
    const blades = useMemo(() => treeMaterial(grassTuftTexture(), { color: new THREE.Color(...VERGE[SEASON.season]) }), [])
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
            [...(kind === 'pine' && SEASON.snow ? dressedFirs() : []), ...[0, 1].flatMap(far => trees[kind][far].map(item => ({ ...item, geometry: shapes[kind][far] })))],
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
const strand = (from, to, sag) => ({ from, to, sag, bulbs: Math.round(Math.hypot(to[0] - from[0], to[2] - from[2]) / 0.8), colours: ['#ffd9a0', '#ffd9a0', '#ffcf8c', '#ffb27a'], size: 0.06 })
const STRANDS = [strand(STAND_CORNER, POLE_A, 0.6), strand(POLE_A, POLE_B, 0.6), strand(STAND_CORNER, POLE_B, 0.7), strand(POLE_B, [18.92, 5.3, -12], 0.5)]
const BUNTING = [{ from: [DRIVE_IN_BUILDING.left - 0.25, 3.5, -0.25], to: GATE_POSTS[1], sag: 0.5, flags: 11 }]
// Where the moths are: under the heads of the lamp posts.
const LAMP_HEADS = DRIVE_IN_LAMPS.map(([x, z, angle]) => [x + Math.cos(angle) * 1.2, 5.8, z - Math.sin(angle) * 1.2])
// What the puddles and the damp lot mirror besides the picture: the snack bar's windows and neon, and the projector's port.
const MIRRORED = [{ position: [6.6, 1.55, 0.1], width: 5.6, height: 1.1, axis: 'z', colour: '#ffbf7a', power: 1.1 }, { position: [6.6, 4.4, 1.7], width: 3.6, height: 0.9, axis: 'z', colour: '#ff4f7a', power: 1 },
    { position: [0, 5.2, 0.4], width: 1.3, height: 0.7, axis: 'z', colour: '#fff1cf', power: 1 }, { position: [-23.4, 6, 3.2], width: 5, height: 4.4, axis: 'z', colour: '#ff9ac0', power: 0.7 }]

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
            <mesh material={blanket} geometry={carPiece('blanket')} dispose={null} />
        </group>}
    </group>
}

// The way in: a lit arch over the lane at the gap in the fence.
function EntranceGate() {
    const { x, fenceZ } = DRIVE_IN_GATE
    // The sign's painted steel box.
    const signBox = useMemo(() => detailed('paint', { color: '#14181c', roughness: 0.6 }), [])
    const sign = useMemo(() => signTexture('drivein-entrance2', 1024, 192, (context, width, height) => {
        context.fillStyle = '#122a33'
        context.fillRect(0, 0, width, height)
        context.strokeStyle = '#f6d58a'
        context.lineWidth = 8
        context.strokeRect(10, 10, width - 20, height - 20)
    }), [])
    const bulbs = useMemo(() => Array.from({ length: 15 }, (_, index) => ({ position: [x - 2.1 + index * 0.3, 4.95, fenceZ + 0.15], color: '#ffd9a0' })), [x, fenceZ])
    return <group>
        <GateTimbers env={nightEnvironment()} x={x} z={fenceZ} />
        <mesh material={signBox} position={[x, 4.2, fenceZ]}><boxGeometry args={[3.8, 0.78, 0.12]} /></mesh>
        {[-1, 1].map(side => <mesh key={side} position={[x, 4.2, fenceZ + side * 0.065]} rotation={[0, side < 0 ? Math.PI : 0, 0]}>
            <planeGeometry args={[3.6, 0.66]} /><meshBasicMaterial map={sign} toneMapped={false} /></mesh>)}
        <NeonSign sign={ENTRANCE_LETTERS} position={[x, 4.2, fenceZ - 0.068]} rotation={[0, Math.PI, 0]} />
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
        <LightBeam from={PROJECTOR_PORT} to={target} radiusFrom={0.25} radiusTo={radius * 0.3} color="#fff1d6" opacity={0.3} melt={0.45} />
        <LightBeam from={PROJECTOR_PORT} to={target} radiusFrom={0.12} radiusTo={radius * 0.2} color="#fff6e6" opacity={0.16} melt={0.45} />
    </group>
}

export default function DriveInTheme({ world, theme, photo, quality, visible }) {
    const cars = useMemo(() => parkedCars(theme.obstacles), [theme])
    const speakers = useMemo(() => theme.obstacles.filter(obstacle => obstacle.speaker), [theme])
    const lot = useMemo(() => {
        const map = lotTexture()
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.5, roughness: [0.88, 0.72] }), envMap: nightEnvironment(), envMapIntensity: 0.4 })
    }, [])
    const detail = useMemo(() => marksMaterial(lotDetailTexture(lotCars(cars), PUDDLES)), [cars])
    const grass = useMemo(() => {
        const map = grassTexture()
        return new THREE.MeshStandardMaterial({ map, roughness: 0.94 })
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
    const life = useMemo(() => ({ dusk: 0, hiccup: 0, jitter: 0, burst: 0, burstColour: new THREE.Color(), nudge: null, cloth: new THREE.Color(0.4, 0.4, 0.45), wet: { level: 1, rain: 0, sky: new THREE.Color(0, 0, 0) } }), [])
    const dressed = useMemo(() => driveInSeason(quality), [quality])
    const winter = useMemo(() => season.snow ? driveInWinter(quality, PUDDLES) : null, [season, quality])
    const sky = useRef(null)
    const anchor = useRef(null)
    // The projector's whirr from the booth, and the buzz of the neon.
    useMuseumSoundEmitter('projector', PROJECTOR, { reach: 12, active: visible })
    useMuseumSoundEmitter('hum', SNACKS_SIGN, { reach: 7, active: visible })
    useMuseumSoundEmitter('hum', MARQUEE_SIGN, { reach: 8, active: visible })
    return <group ref={anchor} name="drivein-theme">
        <group ref={sky}><SkyDome top={SKY.top} bottom={SKY.bottom} horizon={SKY.horizon} stars={1} moon={SKY.moon} /></group>
        <DriveInLife states={states} visible={visible} quality={quality} sky={sky} anchor={anchor} life={life} season={season} screen={world.screen}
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
        <Puddles puddles={quality === 'high' ? PUDDLES : PUDDLES.slice(0, 7)} mirrored={quality === 'high'} />
        {quality === 'high' && <WetMirror area={[0, LOT.z, LOT.width, LOT.depth]} puddles={PUDDLES} screen={world.screen} photo={photo} signs={MIRRORED} damp={0.34} state={life.wet} strength={2.6} />}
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
        <Cars cars={cars} tint={tint} life={life} visible={visible} />
        <CarHorns cars={cars} scope={world} active={visible} life={life} />
        <SpeakerPosts posts={speakers} env={nightEnvironment()} />
        <LampPosts lamps={LAMPS} />
        <PicnicArea tables={TABLES} />
        <TrashBins bins={BINS} />
        <Picnickers roofBlanket={cars[9]} />
        <EntranceGate />
        <StringPoles poles={DRIVE_IN_POLES} />
        <LightStrings name="strand-wires" strands={STRANDS} light={life.cloth} />
        <LightStrings name="bunting" strands={BUNTING} light={life.cloth} wind={1.5} />
        {!season.snow && <Moths lamps={quality === 'high' ? LAMP_HEADS : LAMP_HEADS.slice(0, 3)} />}
        {/* Fat and onions: the kitchen's fan breathes over the roof. */}
        <Particles kind="ember" wind={0.8} count={quality === 'high' ? 46 : 20} low={[8.6, 4.5, 3.6]} high={[9.1, 8.2, 4.1]} size={0.9} speed={0.4} color="#8a7a78" opacity={0.2} additive={false} seed={15} />
        {!season.snow && <>
            <Particles kind="firefly" count={quality === 'high' ? 90 : 36} low={[-19, 0.3, -46]} high={[19, 2.4, -28]} size={0.12}
                speed={0.6} color="#d8ff7a" colorB="#9dff6a" seed={5} />
            <Particles kind="firefly" count={quality === 'high' ? 40 : 16} low={[-24, 0.3, -30]} high={[-19, 2.0, -4]} size={0.11}
                speed={0.5} color="#d8ff7a" colorB="#b6ff6a" seed={6} />
            <Particles kind="firefly" count={quality === 'high' ? 40 : 16} low={[19, 0.3, -30]} high={[24, 2.0, -4]} size={0.11}
                speed={0.5} color="#d8ff7a" colorB="#b6ff6a" seed={7} />
        </>}
        {dressed && <SeasonScene scene={dressed} light={theme.light.sunPosition} visible={visible} />}
        {winter && <WinterGround winter={winter} light={theme.light.sunPosition} visible={visible} />}
    </group>
}

// Built in idle time once this code has loaded, ahead of the visit: the woods,
// the cars, the strung lights and the painted ground.
const DRIVE_IN = museumPhotoTheme('drive-in')
const parkedCars = obstacles => obstacles.filter(obstacle => obstacle.car)
const lotCars = cars => cars.map(car => ({ x: car.position[0], z: car.position[2], rotationY: car.rotationY }))
prebuildWhenIdle([treeShapes, lotTexture, grassTexture, stuccoTexture, woodTexture,
    () => lotDetailTexture(lotCars(parkedCars(DRIVE_IN.obstacles)), PUDDLES)])
prebuildDriveInWinter(PUDDLES)
prebuildSeason('drive-in', () => driveInSeason(likelyRoomQuality()))
