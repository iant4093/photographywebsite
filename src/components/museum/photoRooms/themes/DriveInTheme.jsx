/* eslint-disable react-hooks/immutability -- The projector's beam, lamp and the screen's glow flicker in place while the reel is changed. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { spruceGeometry, broadleafGeometry } from './DriveInTrees'
import { bar } from './DriveInRooftopParts'
import { prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { Glow, Instances, LightBeam, Particles, PhotoScreen, SkyDome, glowTexture, paintedTexture, reliefMaps, seeded, signTexture, speckle } from '../kit'
import { useMuseumProp } from '../../useMuseumProp'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { playMuseumSound } from '../../museumSound'
import { CarHorns, LeaderOverlay, PopcornMachine, ReelWindow } from './DriveInProps'
import { REEL_SECONDS, REEL_TICKS, inFrame, reelAt, seconds } from './DriveInReel'
import DriveInLife from './DriveInLife'
import { BoothFittings, CampThings, SignFrame, SpeakerPosts, StandFittings, StandInterior, GateTimbers, MarqueeFrame, RoofGravel, StandRoof, TicketBooth } from './DriveInSet'
import { standShell } from './DriveInInteriors'
import { happeningCue, happeningStarted, useHappenings, useSeason } from './roomLife'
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

const matrix = (position = [0, 0, 0], rotation = [0, 0, 0], scale = 1) => new THREE.Matrix4().compose(new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(...(Array.isArray(scale) ? scale : [scale, scale, scale])))

// Instances from prebuilt matrices (parts placed inside a parent's frame).
function MatrixInstances({ geometry, material, items, renderOrder = 0 }) {
    const mesh = useRef(null)
    useLayoutEffect(() => {
        const target = mesh.current
        if (!target) return
        const colour = new THREE.Color()
        items.forEach((item, index) => {
            target.setMatrixAt(index, item.matrix)
            if (item.color) target.setColorAt(index, colour.set(item.color))
        })
        target.instanceMatrix.needsUpdate = true
        if (target.instanceColor) target.instanceColor.needsUpdate = true
        target.computeBoundingSphere()
    }, [items])
    return <instancedMesh ref={mesh} args={[geometry, material, items.length]} frustumCulled={false} renderOrder={renderOrder} />
}

// Many small halos (bulbs, tail lights) in one draw.
function GlowPoints({ items, size = 0.6, opacity = 1, material: shared = null }) {
    const geometry = useMemo(() => {
        const positions = new Float32Array(items.length * 3)
        const colours = new Float32Array(items.length * 3)
        const colour = new THREE.Color()
        items.forEach((item, index) => {
            positions.set(item.position, index * 3)
            colour.set(item.color ?? '#ffffff').toArray(colours, index * 3)
        })
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        result.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        return result
    }, [items])
    const own = useMemo(() => shared ?? glowPointsMaterial(size, opacity), [shared, size, opacity])
    useLayoutEffect(() => () => geometry.dispose(), [geometry])
    return <points geometry={geometry} material={own} frustumCulled={false} renderOrder={4} />
}
// A glow sprite material whose opacity is set every frame.
const glowSprite = (color, softness = 1.6) => new THREE.SpriteMaterial({ map: glowTexture(softness), color, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false })
function glowPointsMaterial(size, opacity) {
    return new THREE.PointsMaterial({ size, map: glowTexture(1.4), vertexColors: true, transparent: true, opacity, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true })
}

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
    sky.addColorStop(0, '#02050d')
    sky.addColorStop(0.38, '#0d1730')
    sky.addColorStop(0.49, '#2a3758')
    sky.addColorStop(0.5, '#07090c')
    sky.addColorStop(1, '#030304')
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
    context.fillStyle = '#05080a'
    for (let x = 0; x < width; x += 4) {
        const tall = 6 + random() * 16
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
    // Stand windows, lamp heads and the marquee off to the sides.
    for (const [x, y, z, radius, colour] of [[14, 1, -6, 30, 'rgba(255,190,110,0.8)'], [-7, 1, -4, 18, 'rgba(255,230,190,0.7)'],
        [16, 4, -12, 10, 'rgba(255,210,150,0.9)'], [-15, 4, -10, 10, 'rgba(255,210,150,0.9)'], [16, 4, -27, 8, 'rgba(255,210,150,0.9)'],
        [-15, 4, -26, 8, 'rgba(255,210,150,0.9)'], [17, 5, -18, 26, 'rgba(255,90,150,0.6)']]) {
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
const lotTexture = () => paintedTexture('drivein-tarmac4', 1024, (context, size, random) => {
    speckle(context, size, random, {
        base: '#5d5a53', flecks: ['#6b675f', '#4f4c46', '#77726a', '#56534c', '#837d72', '#47443f'], count: 60000, flecksSize: [0.8, 2.6],
    })
    // Loose stones catching the light, and a few hairline cracks.
    for (let index = 0; index < 1100; index += 1) {
        const x = random() * size
        const y = random() * size
        const r = 1.2 + random() * 2.6
        context.fillStyle = ['#716b5e', '#7c7568', '#625d53'][Math.floor(random() * 3)]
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
const lotDetailTexture = (cars, puddles) => paintedTexture('drivein-lot-detail3', 1024, (context, size, random) => {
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
    // Worn driving aisles behind each row and up from the entrance.
    for (const z of [-19.6, -28]) soft(0, z, 24, 3.2, 'rgba(14,13,12,0.12)')
    // Tyre tracks: pairs of streaks curving from the aisles into each bay.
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
    for (const { x, z } of cars) {
        const from = x < 0 ? -1 : 1
        track(curve([x + from * 6, z + 5.2], [x, z + 5.4], [x, z + 1.6]), 0.2)
        track(curve([x - from * 5, z + 6.5], [x - from * 0.5, z + 5], [x, z + 2]), 0.12)
        // A faint oil mark under the engine, mostly hidden by the car.
        soft(x, z - 1.3, 0.7, 0.9, 'rgba(10,10,12,0.22)')
    }
    track(curve([-12, 0.5], [-12, -10], [0, -11.6]), 0.16)
    track(curve([-12, 0.5], [-11, -18], [4, -19.6]), 0.14)
    track(curve([-14, -11.6], [16, -12], [17, -28]), 0.1)
    // Parking lines, worn through in places.
    context.strokeStyle = 'rgba(232,224,196,0.8)'
    context.lineWidth = 0.13 * kx
    for (const [z, xs] of [[-24, [-14, -7, 0, 7, 14]], [-16, [-10.5, -3.5, 3.5, 10.5]], [-10.8, [-14.4, -7.7, -1.1, 1.1, 7.7]]]) {
        for (const x of xs) {
            const [px, top] = at(x, z - 2.5)
            const [, bottom] = at(x, z + 2.5)
            context.beginPath(); context.moveTo(px, top); context.lineTo(px, bottom); context.stroke()
        }
    }
    // Painted arrows and lettering on the entry lane.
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
    arrow(-13.9, -6.4)
    arrow(17, -8)
    arrow(-17, -20)
    context.save()
    const [tx, ty] = at(-12, -4.6)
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
    // Years of weather: patched squares of newer asphalt, branching cracks
    // (some sealed with glossy black tar), oil drips down the aisles, and
    // ghosts of the lines painted before the last re-striping.
    for (const [x, z, w, d] of [[-9.5, -20.5, 3.2, 1.8], [5.5, -27.2, 2.2, 2.6], [12.5, -19, 2.6, 1.6], [-3.5, -8.4, 1.8, 1.3], [-16.5, -31, 2.4, 3.4]]) {
        const [px, py] = at(x - w / 2, z - d / 2)
        context.fillStyle = 'rgba(16,16,18,0.2)'
        context.fillRect(px, py, w * kx, d * kz)
        context.strokeStyle = 'rgba(8,8,8,0.35)'
        context.lineWidth = 1.2
        context.strokeRect(px, py, w * kx, d * kz)
    }
    const crack = (x, y, angle, length, width, depth) => {
        context.lineWidth = width
        context.beginPath(); context.moveTo(x, y)
        for (let step = 0; step < length; step += 1) {
            angle += (random() - 0.5) * 0.9
            x += Math.cos(angle) * 5
            y += Math.sin(angle) * 5
            context.lineTo(x, y)
            if (depth < 2 && random() < 0.06) {
                context.stroke()
                crack(x, y, angle + (random() < 0.5 ? 1 : -1) * (0.6 + random() * 0.6), length * 0.4, width * 0.7, depth + 1)
                context.lineWidth = width
                context.beginPath(); context.moveTo(x, y)
            }
        }
        context.stroke()
    }
    context.lineCap = 'round'
    context.lineJoin = 'round'
    for (let index = 0; index < 26; index += 1) {
        const sealed = index % 3 === 0
        context.strokeStyle = sealed ? 'rgba(6,6,8,0.55)' : 'rgba(10,10,10,0.42)'
        crack(random() * size, random() * size, random() * Math.PI * 2, 18 + random() * 40, sealed ? 3.2 + random() * 1.5 : 0.9 + random() * 0.7, sealed ? 2 : 0)
    }
    // Alligator cracking where the lane turns in from the gate.
    context.strokeStyle = 'rgba(10,10,10,0.35)'
    context.lineWidth = 0.8
    for (let index = 0; index < 40; index += 1) {
        const [px, py] = at(-12.5 + (random() - 0.5) * 3, -5 + (random() - 0.5) * 4)
        context.beginPath(); context.moveTo(px, py)
        for (let step = 0; step < 4; step += 1) context.lineTo(px + (random() - 0.5) * 18, py + (random() - 0.5) * 18)
        context.stroke()
    }
    for (let index = 0; index < 70; index += 1) {
        const x = (random() - 0.5) * LOT.width * 0.8
        const z = LOT.z + (random() - 0.5) * LOT.depth * 0.8
        soft(x, z, 0.12 + random() * 0.4, 0.1 + random() * 0.35, `rgba(8,8,10,${0.12 + random() * 0.2})`)
    }
    context.strokeStyle = 'rgba(232,224,196,0.12)'
    context.lineWidth = 0.1 * kx
    for (const z of [-24, -16, -10.8]) {
        for (let x = -16; x <= 16; x += 4.6) {
            const [px, top] = at(x + 1.3, z - 2.2)
            const [, bottom] = at(x + 1.3, z + 2.2)
            context.beginPath(); context.moveTo(px, top); context.lineTo(px, bottom); context.stroke()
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

const awningTexture = () => paintedTexture('drivein-awning', 256, context => {
    for (let index = 0; index < 8; index += 1) {
        context.fillStyle = index % 2 ? '#f4efe4' : '#c4252e'
        context.fillRect(index * 32, 0, 32, 256)
    }
}, { repeat: [3, 1] })

const checkerTexture = () => paintedTexture('drivein-checker', 128, context => {
    for (let x = 0; x < 8; x += 1) for (let y = 0; y < 2; y += 1) {
        context.fillStyle = (x + y) % 2 ? '#f2ece0' : '#16191c'
        context.fillRect(x * 16, y * 64, 16, 64)
    }
}, { repeat: [14, 1] })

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

// Shut lines pressed into the paint (door gaps down each flank, the trunk
// lid and the hood), and the chrome trim (rocker strips, roof drip rails), in
// the car's frame (z toward the tail, z = 2.31 - x along the profile).
const DOORS = { sedan: [1.38, 2.05, 3.25], wagon: [1.38, 2.05, 3.25], convertible: [1.55, 3.25] }
function carSeams(type, fin, roofLength) {
    const points = bodyProfile(fin).getPoints(48)
    const z = sx => 2.31 - sx
    const parts = []
    const line = (from, to, width = 0.009) => parts.push(bar(from, to, width, width).toNonIndexed())
    for (const side of [-1, 1]) {
        for (const sx of DOORS[type]) line([side * 0.922, 0.4, z(sx)], [side * 0.922, Math.min(0.92, profileTop(points, sx) - 0.03), z(sx)], 0.007)
    }
    // A lid outline on the deck (sedans and convertibles) and on the hood, along the curved top.
    const lid = (from, to, half) => {
        const top = sx => profileTop(points, sx) + 0.088
        for (const x of [-half, half]) {
            for (let step = 0; step < 6; step += 1) {
                const a = from + (to - from) * step / 6
                const b = from + (to - from) * (step + 1) / 6
                line([x, top(a), z(a)], [x, top(b), z(b)])
            }
        }
        for (const sx of [from, to]) line([-half, top(sx), z(sx)], [half, top(sx), z(sx)])
    }
    if (type !== 'wagon') lid(0.3, type === 'convertible' ? 0.86 : 1.06, 0.66)
    lid(3.62, 4.28, 0.64)
    const trim = []
    for (const side of [-1, 1]) trim.push(new THREE.BoxGeometry(0.02, 0.035, z(DOORS[type][0]) - z(3.25)).translate(side * 0.926, 0.45, (z(DOORS[type][0]) + z(3.25)) / 2).toNonIndexed())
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
function getCarKit() {
    if (carKit) return carKit
    const env = nightEnvironment()
    const bodyBevel = { bevelThickness: 0.17, bevelSize: 0.09, bevelSegments: 6 }
    const bodies = {
        sedan: profileGeometry(bodyProfile(1.0), 1.5, bodyBevel),
        wagon: profileGeometry(bodyProfile(0.94), 1.5, bodyBevel),
        convertible: profileGeometry(bodyProfile(1.04), 1.5, bodyBevel),
    }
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
        detail: Object.fromEntries(Object.entries({ sedan: 1.0, wagon: 0.94, convertible: 1.04 }).map(([type, fin]) => [type,
            carSeams(type, fin, HOUSES[type] && { length: roofLength(HOUSES[type]) - 0.06, z: -((HOUSES[type].rearRoof + HOUSES[type].frontRoof) / 2 - 2.31) })])),
        // Grille: horizontal chrome bars and short teeth over a dark recess.
        grilleBars: mergeGeometries([
            ...[0.57, 0.63, 0.69, 0.745].map(y => new THREE.CylinderGeometry(0.013, 0.013, 1.36, 8).rotateZ(Math.PI / 2).translate(0, y, -2.468).toNonIndexed()),
            ...[-0.5, -0.3, -0.1, 0.1, 0.3, 0.5].map(x => new THREE.CylinderGeometry(0.009, 0.009, 0.2, 6).translate(x, 0.655, -2.466).toNonIndexed()),
        ]),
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
        capRing: new THREE.TorusGeometry(0.096, 0.007, 5, 28).rotateY(Math.PI / 2),
        whitewall: new THREE.TorusGeometry(0.29, 0.055, 8, 28).rotateY(Math.PI / 2),
        bumper: new THREE.CapsuleGeometry(0.085, 1.82, 4, 12).rotateZ(Math.PI / 2),
        overrider: new THREE.SphereGeometry(0.1, 12, 8),
        grille: new THREE.BoxGeometry(1.42, 0.24, 0.06),
        bezel: new THREE.TorusGeometry(0.13, 0.025, 8, 20),
        lamp: new THREE.CircleGeometry(0.115, 20),
        tailLamp: new THREE.CylinderGeometry(0.07, 0.07, 0.12, 12).rotateX(Math.PI / 2),
        spear: new THREE.BoxGeometry(0.03, 0.035, 3.4),
        flash: new THREE.BoxGeometry(0.02, 0.16, 2.3),
        plate: new THREE.BoxGeometry(0.32, 0.16, 0.02),
        antenna: new THREE.CylinderGeometry(0.005, 0.008, 1.0, 4),
        mirror: new THREE.BoxGeometry(0.06, 0.08, 0.12),
        paint: new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.3, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05,
            envMap: env, envMapIntensity: 1.25 }),
        glassMaterial: new THREE.MeshStandardMaterial({ color: '#7d8ea3', roughness: 0.03, metalness: 0.9, transparent: true, opacity: 0.55,
            envMap: env, envMapIntensity: 2.4, depthWrite: false, emissive: '#7d90aa', emissiveMap: glassSheen(), emissiveIntensity: 0.32 }),
        chrome: new THREE.MeshStandardMaterial({ color: '#e4e9ee', metalness: 1, roughness: 0.13, envMap: env, envMapIntensity: 1.6 }),
        capChrome: new THREE.MeshStandardMaterial({ color: '#e4e9ee', metalness: 1, roughness: 0.16, envMap: env, envMapIntensity: 1.6,
            emissive: '#9aa4b0', emissiveMap: hubcapRings(), emissiveIntensity: 0.45 }),
        seam: new THREE.MeshStandardMaterial({ color: '#060606', roughness: 0.7 }),
        rubber: new THREE.MeshStandardMaterial({ color: '#121315', roughness: 0.85 }),
        rim: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0.3, envMap: env, envMapIntensity: 0.8 }),
        whitewallMaterial: new THREE.MeshStandardMaterial({ color: '#ece8df', roughness: 0.55 }),
        interior: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8, emissive: '#ffffff', emissiveIntensity: 0.006 }),
        shadow: new THREE.MeshStandardMaterial({ color: '#0c0b0b', roughness: 0.9 }),
        headlamp: new THREE.MeshStandardMaterial({ color: '#cfd4d8', roughness: 0.1, metalness: 0.4, envMap: env, envMapIntensity: 1.6 }),
        tail: new THREE.MeshBasicMaterial({ color: '#ff3b2f', toneMapped: false }),
        plateMaterial: new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.5, metalness: 0.2 }),
    }
    return carKit
}

// One car's parts, added (by mesh key) to `add`; returns its tail lamps.
function addCarParts(kit, add, car, index, random, { type = CAR_TYPES[index % CAR_TYPES.length], paint: paints = PAINTS[index % PAINTS.length], people = 0.55 } = {}) {
    const lamps = []
    const [paint, accent] = paints
    const id = matrix()
    add(`body-${type}`, kit.bodies[type], kit.paint, car, id, paint)
    add('flash', kit.flash, kit.paint, car, matrix([-0.94, 0.66, 0.1]), accent)
    add('flash', kit.flash, kit.paint, car, matrix([0.94, 0.66, 0.1]), accent)
    for (const side of [-1, 1]) add('spear', kit.spear, kit.chrome, car, matrix([side * 0.955, 0.78, 0.05]))
    if (type !== 'convertible') {
        add(`glass-${type}`, kit.glass[type], kit.glassMaterial, car, id)
        add(`pillars-${type}`, kit.pillars[type], kit.paint, car, id, accent)
        add(`roof-${type}`, kit.roofs[type], kit.paint, car, id, accent)
    } else {
        add('windscreen', kit.windscreen, kit.glassMaterial, car, matrix([0, 1.18, -1.12], [0.5, 0, 0]))
        add('cockpit', kit.cockpit, kit.shadow, car, matrix([0, 1.02, 0.1]))
        add('tonneau', kit.tonneau, kit.paint, car, matrix([0, 1.04, 1.28]), accent)
    }
    add(`seams-${type}`, kit.detail[type].seams, kit.seam, car, id)
    add(`trim-${type}`, kit.detail[type].trim, kit.chrome, car, id)
    // Cabin: benches, dash, steering wheel, and whoever came to the show.
    const interior = INTERIORS[index % INTERIORS.length]
    for (const z of [0.55, -0.32]) {
        add('seat-back', kit.seatBack, kit.interior, car, matrix([0, 1.12, z + 0.22], [-0.12, 0, 0]), interior)
        add('seat-base', kit.seatBase, kit.interior, car, matrix([0, 0.98, z - 0.02]), interior)
    }
    add('dash', kit.dash, kit.interior, car, matrix([0, 1.02, -1.08]), '#2a2624')
    add('inner-mirror', kit.innerMirror, kit.shadow, car, matrix([0, 1.33, -1.02]))
    add('wheel', kit.wheel, kit.shadow, car, matrix([-0.42, 1.14, -0.86], [-0.35, 0, 0]))
    const seats = [[-0.4, -0.3], [0.4, -0.3], [-0.35, 0.58], [0.38, 0.58]].filter(() => random() < people)
    for (const [x, z] of seats) {
        const lean = (random() - 0.5) * 0.12
        add('head', kit.head, kit.shadow, car, matrix([x + lean, 1.27, z], [0, 0, 0], [1, 1.12, 1]))
        add('shoulders', kit.shoulders, kit.shadow, car, matrix([x, 1.08, z + 0.02]))
    }
    // Wheels.
    for (const [x, z] of [[-0.86, 1.39], [0.86, 1.39], [-0.86, -1.41], [0.86, -1.41]]) {
        add('tire', kit.tire, kit.rubber, car, matrix([x, 0.38, z]))
        const side = Math.sign(x)
        add('hub', kit.hub, kit.rim, car, matrix([x, 0.38, z]), PAINTS[index % PAINTS.length][0])
        add('whitewall', kit.whitewall, kit.whitewallMaterial, car, matrix([x + side * 0.135, 0.38, z]))
        add('hubcap', kit.hubcap, kit.capChrome, car, matrix([x + side * 0.128, 0.38, z], [0, side < 0 ? Math.PI : 0, 0], [1, 0.84, 0.84]))
        add('cap-ring', kit.capRing, kit.chrome, car, matrix([x + side * 0.165, 0.38, z]))
        add('spinner', kit.spinner, kit.chrome, car, matrix([x + side * 0.195, 0.38, z], [0, side < 0 ? Math.PI : 0, 0]))
    }
    // Chrome: bumpers with overriders, grille, lamp bezels, mirrors.
    for (const z of [-2.4, 2.38]) {
        add('bumper', kit.bumper, kit.chrome, car, matrix([0, 0.44, z]))
        for (const x of [-0.5, 0.5]) add('overrider', kit.overrider, kit.chrome, car, matrix([x, 0.52, z + Math.sign(z) * 0.05]))
    }
    add('grille', kit.grille, kit.shadow, car, matrix([0, 0.64, -2.43]))
    add('grille-bars', kit.grilleBars, kit.chrome, car, id)
    for (const x of [-0.64, 0.64]) {
        add('bezel', kit.bezel, kit.chrome, car, matrix([x, 0.78, -2.39]))
        add('headlamp', kit.lamp, kit.headlamp, car, matrix([x, 0.78, -2.4], [0, Math.PI, 0]))
        add('tail', kit.tailLamp, kit.tail, car, matrix([x * 1.2, 0.86, 2.32]))
        const world = new THREE.Vector3(x * 1.2, 0.86, 2.5).applyMatrix4(car)
        lamps.push({ position: world.toArray(), color: '#ff2a1c' })
    }
    add('mirror', kit.mirror, kit.chrome, car, matrix([-0.98, 1.06, -0.95]))
    // Door handles, a hood ornament and the tailpipe.
    for (const side of [-1, 1]) add('handle', kit.handle, kit.chrome, car, matrix([side * 0.935, 0.87, -0.12]))
    add('ornament', kit.ornament, kit.chrome, car, matrix([0, 0.975, -2.02]))
    add('exhaust', kit.exhaust, kit.chrome, car, matrix([0.55, 0.27, 2.42]))
    add('plate', kit.plate, kit.plateMaterial, car, matrix([0, 0.62, 2.45]))
    if (index % 2 === 0) add('antenna', kit.antenna, kit.chrome, car, matrix([0.8, 1.4, -1.9], [0, 0, 0.08]))
    return lamps
}

// Every car's parts, grouped by mesh so the whole lot draws in a few calls.
function Cars({ cars, tint }) {
    const kit = getCarKit()
    const groups = useMemo(() => {
        const random = seeded(77)
        const parts = new Map()
        const add = (key, geometry, material, car, local, color) => {
            if (!parts.has(key)) parts.set(key, { geometry, material, items: [] })
            parts.get(key).items.push({ matrix: car.clone().multiply(local), color })
        }
        const lamps = []
        cars.forEach((obstacle, index) => {
            const car = matrix([obstacle.position[0], 0, obstacle.position[2]], [0, obstacle.rotationY, 0])
            lamps.push(...addCarParts(kit, add, car, index, random))
        })
        return { meshes: [...parts.entries()], lamps }
    }, [cars, kit])
    // The screen's light faintly fills each cabin.
    useLayoutEffect(() => {
        kit.interior.emissive.set(tint ?? '#ffffff')
    }, [kit, tint])
    return <group>
        {groups.meshes.map(([key, { geometry, material, items }]) => <MatrixInstances key={key} geometry={geometry} material={material} items={items}
            renderOrder={material.transparent ? 2 : 0} />)}
        <GlowPoints items={groups.lamps} size={0.9} opacity={0.85} />
    </group>
}

// A latecomer: a car rolls in through the gate with its lamps on, its
// beams swinging across the lot as it turns up the row, parks at the end of
// it and puts its lights out. Once the happening is over it stays parked
// until nobody is looking its way, then it is gone.
const ARRIVAL_PATH = [[-12, 40], [-12, 10], [-12.2, 0.6], [-13, -6], [-13.7, -12], [-14.2, -17.4]]
const ARRIVAL = { drive: 1.5, park: 21 }
function ArrivingCar({ state }) {
    const kit = getCarKit()
    const parts = useMemo(() => {
        const found = new Map()
        const add = (key, geometry, material, car, local, color) => {
            if (!found.has(key)) found.set(key, { geometry, material, items: [] })
            found.get(key).items.push({ matrix: car.clone().multiply(local), color })
        }
        addCarParts(kit, add, matrix(), 6, seeded(41), { type: 'sedan', paint: ['#5e9ad6', '#f0ebe0'], people: 0.7 })
        return [...found.entries()]
    }, [kit])
    const curve = useMemo(() => new THREE.CatmullRomCurve3(ARRIVAL_PATH.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal'), [])
    const materials = useMemo(() => ({ head: glowSprite('#fff3da'), tail: glowSprite('#ff3424'), haze: glowSprite('#ffeccc', 2.4),
        pool: new THREE.MeshBasicMaterial({ map: glowTexture(1.2), color: '#fff0d4', transparent: true, opacity: 0, depthWrite: false,
            blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }) }), [])
    useLayoutEffect(() => () => Object.values(materials).forEach(material => material.dispose()), [materials])
    const group = useRef(null)
    const beams = useRef(null)
    const lamps = useRef(null)
    const parked = useRef(false)
    const scratch = useMemo(() => ({ ahead: new THREE.Vector3(), view: new THREE.Vector3(), forward: new THREE.Vector3() }), [])
    useFrame(({ camera }) => {
        const target = group.current
        if (!target) return
        if (!state.live) {
            // Over: gone, unless it is parked in plain view (then it waits).
            if (parked.current) {
                camera.getWorldDirection(scratch.forward)
                scratch.view.subVectors(target.position, camera.position)
                const distance = scratch.view.length()
                if (distance < 70 && scratch.view.dot(scratch.forward) / distance > 0.45) return
            }
            parked.current = false
            if (target.visible) target.visible = false
            return
        }
        target.visible = true
        const t = state.elapsed
        const u = THREE.MathUtils.smootherstep(t, ARRIVAL.drive, ARRIVAL.park)
        curve.getPointAt(u, target.position)
        if (u < 0.999) {
            curve.getPointAt(Math.min(1, u + 0.004), scratch.ahead)
            const dx = scratch.ahead.x - target.position.x
            const dz = scratch.ahead.z - target.position.z
            if (dx * dx + dz * dz > 1e-8) target.rotation.y = Math.atan2(-dx, -dz)
        } else if (!parked.current) target.rotation.y = Math.atan2(0.5, 5.4)
        parked.current = u >= 0.999
        // Headlamps up the lane, then out once it has stopped; brake lights as it pulls up.
        const lit = Math.min(1, t / 1.5) * (1 - THREE.MathUtils.smoothstep(t, ARRIVAL.park + 0.8, ARRIVAL.park + 1.6))
        const braking = THREE.MathUtils.smoothstep(t, ARRIVAL.park - 2.5, ARRIVAL.park - 0.5)
        const tail = (0.45 + 0.55 * braking) * (1 - THREE.MathUtils.smoothstep(t, ARRIVAL.park + 2.5, ARRIVAL.park + 3.5)) * Math.min(1, t / 1.5)
        materials.head.opacity = 0.9 * lit
        materials.haze.opacity = 0.25 * lit
        materials.pool.opacity = 0.45 * lit
        materials.tail.opacity = 0.85 * tail
        if (lamps.current) lamps.current.visible = lit > 0.01 || tail > 0.01
        beams.current?.children.forEach(beam => { beam.material.uniforms.opacity.value = 0.32 * lit })
        if (happeningStarted(state)) playMuseumSound('room-car', { at: [-12, 0.6, 6], reach: 34 })
        if (happeningCue(state, 'roll', 10)) playMuseumSound('room-car', { at: [-13.2, 0.6, -8], reach: 34, volume: 0.8 })
        if (happeningCue(state, 'door', ARRIVAL.park + 3)) playMuseumSound('thud', { at: [-14.2, 0.8, -17.4], reach: 20, volume: 0.35 })
        if (happeningCue(state, 'door-2', ARRIVAL.park + 4.4)) playMuseumSound('thud', { at: [-14.2, 0.8, -17.4], reach: 20, volume: 0.3 })
    })
    return <group ref={group} visible={false}>
        {parts.map(([key, { geometry, material, items }]) => <MatrixInstances key={key} geometry={geometry} material={material} items={items}
            renderOrder={material.transparent ? 2 : 0} />)}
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
    const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4c4f52', metalness: 0.75, roughness: 0.45, envMap: nightEnvironment(), envMapIntensity: 0.8 }), [])
    const panel = useMemo(() => {
        const map = screenPanelTexture()
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.2, roughness: [0.95, 0.8] }), emissive: '#2a2c30',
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
    return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 0.7, roughness: [0.92, 0.82] }) })
}

// Where the booth and the snack stand stand, and the things on them to use.
const BOOTH = { position: [-7, 0, -6.5], rotationY: -0.18 }
const STAND = { position: [14.5, 0, -9], rotationY: -Math.PI / 2 }
const REEL_WINDOW = [2.2, 1.85, -0.85]
const POPCORN_SPOT = [0.42, 0.99, 2.45]
const PROJECTOR = inFrame(BOOTH, [0, 2.6, -1.3])
const SNACKS_SIGN = inFrame(STAND, [0, 4.4, 0.6])
const MARQUEE_SIGN = [17.4, 7, -21.6]
const STAND_WINDOWS = [-2, 0, 2]
const SHELF = new THREE.BoxGeometry(1.7, 0.08, 0.32)
const SHELF_MATERIAL = new THREE.MeshStandardMaterial({ color: '#d8d2c4', metalness: 0.5, roughness: 0.3 })

function ProjectionBooth({ reelStart, scope, active }) {
    const stucco = useMemo(() => wallMaterial(), [])
    const trim = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8a2c2c', roughness: 0.55, metalness: 0.1 }), [])
    // Changing the reel: the visitor asks at the lot-side window, where the
    // feed reel turns; the screen, the beam and the lamp do the rest.
    const reelSpot = useMemo(() => inFrame(BOOTH, [REEL_WINDOW[0] + 0.1, REEL_WINDOW[1], REEL_WINDOW[2]]), [])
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
    return <group position={BOOTH.position} rotation={[0, BOOTH.rotationY, 0]}>
        <mesh material={stucco} position={[0, 1.8, 0]}><boxGeometry args={[4.4, 3.6, 3.2]} /></mesh>
        <mesh material={trim} position={[0, 3.66, 0]}><boxGeometry args={[4.8, 0.14, 3.6]} /></mesh>
        <mesh position={[0, 3.56, 0]}><boxGeometry args={[4.6, 0.12, 3.4]} /><meshStandardMaterial map={checkerTexture()} roughness={0.6} /></mesh>
        <mesh position={[0, 0.12, 0]}><boxGeometry args={[4.5, 0.24, 3.3]} /><meshStandardMaterial color="#3a3632" roughness={0.9} /></mesh>
        {/* Projection window facing the screen, with the lamp glowing in it. */}
        <mesh position={[0, 2.6, -1.61]}><planeGeometry args={[1.3, 0.7]} /><meshBasicMaterial ref={lamp} color="#fff3d0" toneMapped={false} /></mesh>
        <group ref={lampGlow}><Glow position={[0, 2.6, -1.75]} color="#fff1cf" size={2.6} opacity={0.95} /></group>
        <ReelWindow position={REEL_WINDOW} trim={trim} reelStart={reelStart} />
        <BoothFittings env={nightEnvironment()} />
        <RoofGravel width={4.5} depth={3.3} y={3.732} />
        {/* Lit poster case and a wall lamp on the side facing the lot. */}
        <mesh position={[2.21, 1.75, 0.45]} rotation={[0, Math.PI / 2, 0]}><boxGeometry args={[1.12, 1.6, 0.06]} /><meshStandardMaterial color="#2a2a2c" metalness={0.6} roughness={0.35} /></mesh>
        <mesh position={[2.25, 1.75, 0.45]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[0.96, 1.44]} /><meshBasicMaterial map={poster} toneMapped={false} /></mesh>
        <Glow position={[2.6, 1.75, 0.45]} color="#ffcf9a" size={2.4} opacity={0.3} />
        <mesh position={[2.3, 3.05, -0.75]}><boxGeometry args={[0.22, 0.18, 0.34]} /><meshStandardMaterial color="#2e3134" metalness={0.6} roughness={0.4} /></mesh>
        <mesh position={[2.3, 2.95, -0.75]} rotation={[Math.PI / 2, 0, 0]}><planeGeometry args={[0.2, 0.3]} /><meshBasicMaterial color="#ffe2b4" toneMapped={false} side={THREE.DoubleSide} /></mesh>
        <Glow position={[2.45, 2.9, -0.75]} color="#ffcf8f" size={2.2} opacity={0.75} />
        <SignFrame name="booth-sign" width={3.6} height={1.0} y={4.35} roof={3.73} face={0.26} depth={0.12} env={nightEnvironment()} />
        <mesh position={[0, 4.35, 0.265]}><planeGeometry args={[3.4, 0.85]} /><meshBasicMaterial map={sign} toneMapped={false} /></mesh>
        <Glow position={[0, 4.35, 0.6]} color="#56dfff" size={5} opacity={0.35} />
    </group>
}

function ConcessionStand({ scope, active }) {
    const stucco = useMemo(() => wallMaterial(), [])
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
    return <group name="concession-stand" position={STAND.position} rotation={[0, STAND.rotationY, 0]}>
        <mesh material={stucco} geometry={shell} />
        <StandInterior windows={STAND_WINDOWS} />
        <mesh position={[0, 3.48, 0]}><boxGeometry args={[7.4, 0.16, 5]} /><meshStandardMaterial color="#2e6f73" roughness={0.5} metalness={0.2} /></mesh>
        <mesh position={[0, 3.32, 0]}><boxGeometry args={[7.2, 0.16, 4.8]} /><meshStandardMaterial map={checkerTexture()} roughness={0.6} /></mesh>
        <mesh position={[0, 0.15, 0]}><boxGeometry args={[7.1, 0.3, 4.7]} /><meshStandardMaterial color="#2e6f73" roughness={0.7} /></mesh>
        {/* Serving windows, warm inside, each with its counter shelf. */}
        <Instances geometry={SHELF} material={SHELF_MATERIAL} items={STAND_WINDOWS.map(x => ({ position: [x, 0.95, 2.45] }))} />
        <Glow position={[0, 1.6, 2.9]} color="#ffbf75" size={8} opacity={0.42} />
        {/* Striped awning. */}
        <mesh position={[0, 2.725, 2.85]} rotation={[-1.037, 0, 0]}><planeGeometry args={[7.2, 1.278]} />
            <meshStandardMaterial map={awningTexture()} side={THREE.DoubleSide} roughness={0.8} /></mesh>
        <StandFittings env={nightEnvironment()} />
        <StandRoof env={nightEnvironment()} />
        <PopcornMachine frame={STAND} local={POPCORN_SPOT} envMap={nightEnvironment()} scope={scope} active={active} />
        {/* Neon script on the roof, on its framed backer. */}
        <SignFrame name="snacks-sign" width={4.5} height={1.5} y={4.42} roof={3.56} face={0.56} depth={0.12} posts={[-0.35, 0, 0.35]} backer="#123236"
            env={nightEnvironment()} />
        <mesh position={[0, 4.4, 0.565]}><planeGeometry args={[4.2, 1.3]} /><meshBasicMaterial map={neon} transparent toneMapped={false} depthWrite={false} /></mesh>
        <Glow position={[0, 4.4, 1.0]} color="#ff4f7a" size={6.5} opacity={0.5} />
    </group>
}

// A tall roadside marquee: neon name, chaser bulbs and a letterboard showing
// tonight's feature (the album).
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
    const feature = (title || 'Tonight').toUpperCase().slice(0, 22)
    const board = useMemo(() => signTexture(`drivein-letterboard:${feature}`, 1024, 384, (context, width, height) => {
        context.fillStyle = '#fbf6e8'
        context.fillRect(0, 0, width, height)
        context.strokeStyle = 'rgba(0,0,0,0.12)'
        context.lineWidth = 3
        for (const y of [128, 256]) { context.beginPath(); context.moveTo(0, y); context.lineTo(width, y); context.stroke() }
        context.fillStyle = '#16120f'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.font = 'bold 84px "Trebuchet MS", "Arial Narrow", sans-serif'
        context.fillText('NOW SHOWING', width / 2, 66)
        let size = 96
        context.font = `bold ${size}px "Trebuchet MS", "Arial Narrow", sans-serif`
        while (context.measureText(feature).width > width - 60 && size > 40) {
            size -= 4
            context.font = `bold ${size}px "Trebuchet MS", "Arial Narrow", sans-serif`
        }
        context.fillStyle = '#b3221d'
        context.fillText(feature, width / 2, 192)
        context.fillStyle = '#16120f'
        context.font = 'bold 72px "Trebuchet MS", "Arial Narrow", sans-serif'
        context.fillText('DUSK TIL DAWN', width / 2, 320)
    }), [feature])
    const { bulbs, halos, rays } = useMemo(() => {
        const bulbs = [[], []]
        const halos = [[], []]
        const parent = matrix(position, [0, rotationY, 0])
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
    const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#3d4247', metalness: 0.7, roughness: 0.4, envMap: nightEnvironment(), envMapIntensity: 1 }), [])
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
            <Glow position={[0, 7.0, 0.6]} color="#ff5aa0" size={8} opacity={0.32} />
            <Glow position={[0, 4.55, 0.6]} color="#fff0d0" size={6} opacity={0.22} />
            <Glow position={[0, 8.9, 0.3]} color="#ffcf6a" size={3} opacity={0.5} />
        </group>
        {halos.map((items, set) => <GlowPoints key={set} items={items} material={haloMaterials[set]} />)}
    </group>
}

// ---------------------------------------------------------------- dressing

// Tall lamp posts with a shaded head over the lot.
function LampPosts({ lamps }) {
    const parts = useMemo(() => {
        const steel = new THREE.MeshStandardMaterial({ color: '#2f3336', metalness: 0.7, roughness: 0.45, envMap: nightEnvironment(), envMapIntensity: 1 })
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
    return <group>
        {parts.map(({ geometry, material }, index) => <Instances key={index} geometry={geometry} material={material} items={items[index]} />)}
        {lamps.map(([x, z, angle]) => <Glow key={`${x},${z}`} position={[x + Math.cos(angle) * 1.2, 5.75, z - Math.sin(angle) * 1.2]} color="#ffcf94" size={3.4} opacity={0.75} />)}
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
    const paper = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 }), [])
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
    const metal = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2d5d58', metalness: 0.5, roughness: 0.45, envMap: nightEnvironment(), envMapIntensity: 1 }), [])
    return <group>
        <Instances geometry={can} material={metal} items={bins.map(([x, z]) => ({ position: [x, 0.45, z] }))} />
        <Instances geometry={lid} material={metal} items={bins.map(([x, z]) => ({ position: [x, 0.9, z] }))} />
    </group>
}

// Warm bulbs and pennant bunting strung on sagging wires.
function Strands({ lights = [], bunting = [], poles = [] }) {
    const { wire, bulbs, flags } = useMemo(() => {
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
    }, [lights, bunting])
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
    const cloth = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, side: THREE.DoubleSide }), [])
    const pole = useMemo(() => new THREE.CylinderGeometry(0.07, 0.09, 4.4, 8), [])
    const wood = useMemo(() => new THREE.MeshStandardMaterial({ map: woodTexture(), color: '#8a7a6a', roughness: 0.9 }), [])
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
const treeShapes = () => prebuilt('drivein-trees', () => ({ pine: [spruceGeometry(true), spruceGeometry(false)], oak: [broadleafGeometry(true), broadleafGeometry(false)] }))
prebuildWhenIdle([treeShapes])

function Surroundings({ quality }) {
    const { trees, hills, posts, town } = useMemo(() => {
        const random = seeded(41)
        // Spruces and broadleaves, near (by the fence) and far: four sets.
        const trees = { pine: [[], []], oak: [[], []] }
        const count = quality === 'high' ? 300 : 130
        for (let index = 0; index < count; index += 1) {
            const angle = random() * Math.PI * 2
            const radius = 30 + random() * 46
            const x = Math.cos(angle) * radius
            const z = -23 + Math.sin(angle) * radius * 0.9
            const h = 6 + random() * 9
            const shade = 0.6 + random() * 0.4
            const isPine = random() < 0.7
            const turn = random() * 6
            // None inside the fence (or leaning over it onto the gate and the booths).
            if (Math.abs(x) < 23.5 && z > -50 && z < 4) continue
            const far = radius > 50 ? 1 : 0
            if (isPine) trees.pine[far].push({ position: [x, 0, z], scale: [h * 0.32, h, h * 0.32], rotation: [0, turn, 0], color: new THREE.Color('#0e1c13').multiplyScalar(shade) })
            else trees.oak[far].push({ position: [x, 0, z], scale: [h * 0.55, h * 0.68, h * 0.55], rotation: [0, turn, 0], color: new THREE.Color('#121e12').multiplyScalar(shade) })
        }
        const hills = Array.from({ length: 9 }, (_, index) => {
            const angle = (index / 9) * Math.PI * 2 + random()
            return { position: [Math.cos(angle) * 110, -6, -23 + Math.sin(angle) * 110], scale: [40 + random() * 30, 14 + random() * 10, 30] }
        })
        const posts = []
        // The front fence leaves the entry lane open between the gate's posts.
        for (let x = -20; x <= 20; x += 2.5) {
            if (x < -14.6 || x > -9.4) posts.push({ position: [x, 0.6, 0.6] })
            posts.push({ position: [x, 0.6, -46.6] })
        }
        for (let z = 0.6; z >= -46.6; z -= 2.5) posts.push({ position: [-20.4, 0.6, z] }, { position: [20.4, 0.6, z] })
        // A small town's glow low on the horizon, off to one side.
        const town = Array.from({ length: 5 }, (_, index) => [60 + index * 9, 2 + random() * 2, -80 - random() * 20])
        return { trees, hills, posts, town }
    }, [quality])
    const shapes = useMemo(() => treeShapes(), [])
    const leaves = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, vertexColors: true, side: THREE.DoubleSide }), [])
    const hill = useMemo(() => new THREE.SphereGeometry(1, 16, 10), [])
    const hillMaterial = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0a1010', roughness: 1 }), [])
    const post = useMemo(() => new THREE.BoxGeometry(0.12, 1.2, 0.12), [])
    const wood = useMemo(() => {
        const map = woodTexture()
        return new THREE.MeshStandardMaterial({ map, color: '#9a8a7a', ...reliefMaps(map, { strength: 2.4, roughness: [0.95, 0.75] }) })
    }, [])
    return <group>
        {['pine', 'oak'].flatMap(kind => [0, 1].map(far => <Instances key={kind + far} geometry={shapes[kind][far]} material={leaves} items={trees[kind][far]} />))}
        <Instances geometry={hill} material={hillMaterial} items={hills} />
        <Instances geometry={post} material={wood} items={posts} />
        {/* Fence rails. */}
        {[[-17.4, 0.6, 6, 0], [5.4, 0.6, 30, 0], [0, -46.6, 40.8, 0], [-20.4, -23, 47.2, Math.PI / 2], [20.4, -23, 47.2, Math.PI / 2]].map(([x, z, length, rotation]) =>
            [0.45, 0.95].map(y => <mesh key={`${x},${z},${y}`} material={wood} position={[x, y, z]} rotation={[0, rotation, 0]}>
                <boxGeometry args={[length, 0.1, 0.05]} />
            </mesh>))}
        {town.map((position, index) => <Glow key={index} position={position} color="#ffb070" size={26} opacity={0.12} softness={2.4} />)}
    </group>
}

// ------------------------------------------------------------------- layout

const LAMPS = [[-15.6, -12.5, 0], [-15.6, -29, 0], [15.6, -15.8, Math.PI], [15.6, -30, Math.PI], [-12.2, -38.6, 0], [12.2, -38.6, Math.PI]]
const TABLES = [[9.0, -7.0, 0], [9.0, -10.6, 0]]
const BINS = [[11.6, -4.6], [11.6, -13.2]]
const PUDDLES = [
    { x: 1.7, z: -13.4, rx: 1.0, rz: 0.6, angle: -0.3 },
    { x: 1.6, z: -19.6, rx: 2.2, rz: 1.1, angle: 0.2 },
    { x: -11.8, z: -19.8, rx: 1.4, rz: 0.8, angle: -0.5 }, { x: 8.6, z: -20.2, rx: 1.6, rz: 0.9, angle: 0.6 },
    { x: -3.2, z: -28.6, rx: 2.0, rz: 1.2, angle: 0.3 }, { x: 5.0, z: -30.8, rx: 1.3, rz: 0.8, angle: -0.2 },
    { x: 13.4, z: -26.4, rx: 1.2, rz: 0.7, angle: 0.8 }, { x: -14.4, z: -34.0, rx: 1.7, rz: 1.0, angle: 0.2 },
    { x: 0.4, z: -35.6, rx: 2.6, rz: 1.3, angle: 0.05 },
]

// Folks' things by their cars: camp chairs, coolers and blankets (the
// third row nearest the entrance). Chairs face the screen.
const CHAIRS = [[-8.5, -11.3], [-6.9, -11.3], [6.1, -10.9]]
const COOLERS = [[-7.7, -9.9, '#c8352e'], [6.0, -9.3, '#2f6fbf']]
const GROUND_BLANKETS = [[-7.7, -11.0, 2.6, 1.9, 0.05]]

const plaidTexture = () => paintedTexture('drivein-plaid', 256, context => {
    context.fillStyle = '#b8322c'
    context.fillRect(0, 0, 256, 256)
    for (let index = 0; index < 8; index += 1) {
        context.fillStyle = index % 2 ? 'rgba(20,24,40,0.55)' : 'rgba(250,240,220,0.35)'
        context.fillRect(index * 32 + 4, 0, index % 2 ? 14 : 5, 256)
        context.fillRect(0, index * 32 + 4, 256, index % 2 ? 14 : 5)
    }
}, { repeat: [2, 2] })

function Picnickers({ roofBlanket }) {
    const blanket = useMemo(() => new THREE.MeshStandardMaterial({ map: plaidTexture(), roughness: 0.95, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }), [])
    return <group name="picnickers">
        <CampThings chairs={CHAIRS} coolers={COOLERS} env={nightEnvironment()} />
        {GROUND_BLANKETS.map(([x, z, width, depth, angle]) => <mesh key={`${x},${z}`} material={blanket} position={[x, 0.015, z]} rotation={[-Math.PI / 2, 0, angle]}>
            <planeGeometry args={[width, depth]} /></mesh>)}
        {roofBlanket && <group position={[roofBlanket.position[0], 0, roofBlanket.position[2]]} rotation={[0, roofBlanket.rotationY, 0]}>
            <mesh material={blanket} position={[0, 1.495, -0.2]}><boxGeometry args={[1.66, 0.025, 1.05]} /></mesh>
            <mesh material={blanket} position={[0.83, 1.33, -0.2]} rotation={[0, 0, 0.25]}><boxGeometry args={[0.025, 0.34, 1.05]} /></mesh>
        </group>}
    </group>
}

// The way in: a lit arch over the entry lane by the ticket booth.
function EntranceGate() {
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
    const bulbs = useMemo(() => Array.from({ length: 15 }, (_, index) => ({ position: [-12 - 2.1 + index * 0.3, 4.95, 0.75], color: '#ffd9a0' })), [])
    return <group>
        <GateTimbers env={nightEnvironment()} />
        <mesh position={[-12, 4.2, 0.6]}><boxGeometry args={[3.8, 0.78, 0.12]} /><meshStandardMaterial color="#14181c" roughness={0.6} /></mesh>
        {[-1, 1].map(side => <mesh key={side} position={[-12, 4.2, 0.6 + side * 0.065]} rotation={[0, side < 0 ? Math.PI : 0, 0]}>
            <planeGeometry args={[3.6, 0.66]} /><meshBasicMaterial map={sign} toneMapped={false} /></mesh>)}
        <GlowPoints items={bulbs} size={0.6} opacity={0.85} />
        <Glow position={[-12, 4.2, -0.2]} color="#ffcf6a" size={5} opacity={0.22} />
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
        <LightBeam from={[-6.7, 2.6, -8.1]} to={target} radiusFrom={0.25} radiusTo={radius * 0.42} color="#fff1d6" opacity={0.3} />
        <LightBeam from={[-6.7, 2.6, -8.1]} to={target} radiusFrom={0.12} radiusTo={radius * 0.2} color="#fff6e6" opacity={0.16} />
    </group>
}

export default function DriveInTheme({ world, theme, photo, quality, visible }) {
    // The first seven obstacles are cars; the third row is appended later, tagged.
    const cars = useMemo(() => [...theme.obstacles.slice(0, 7), ...theme.obstacles.filter(obstacle => obstacle.car)], [theme])
    const speakers = useMemo(() => theme.obstacles.slice(7, 14), [theme])
    const lot = useMemo(() => {
        const map = lotTexture()
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.5, roughness: [0.88, 0.72] }), envMap: nightEnvironment(), envMapIntensity: 0.7 })
    }, [])
    const detail = useMemo(() => new THREE.MeshStandardMaterial({
        map: lotDetailTexture(cars.map(car => ({ x: car.position[0], z: car.position[2] })), PUDDLES), transparent: true, depthWrite: false, roughness: 0.9,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    }), [cars])
    const grass = useMemo(() => {
        const map = grassTexture()
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 2, roughness: [1, 0.85] }) })
    }, [])
    const portal = world.print
    const boothStucco = useMemo(() => wallMaterial(), [])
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
        <ArrivingCar state={states['drive-in-arrival']} />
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
        <Surroundings quality={quality} />
        <ScreenTower screen={world.screen} photo={photo} portal={portal} reelStart={reelStart} life={life} />
        <ProjectorBeam target={beamTarget} radius={Math.hypot(world.screen.width, world.screen.height)} reelStart={reelStart} life={life} />
        <Particles kind="dust" count={quality === 'high' ? 480 : 180} low={[-6, 2.5, -40]} high={[6, 8, -10]} size={0.045} speed={0.5}
            color="#fff2d8" opacity={0.55} seed={11} />
        <ProjectionBooth reelStart={reelStart} scope={world} active={visible} />
        <ConcessionStand scope={world} active={visible} />
        <TicketBooth position={[-15.8, 0, -2.6]} rotationY={Math.PI / 2} stucco={boothStucco} env={nightEnvironment()} />
        <Marquee position={[17.4, 0, -21.6]} rotationY={-0.74} title={world.album?.title} />
        <Cars cars={cars} tint={tint} />
        <CarHorns cars={cars} scope={world} active={visible} />
        <SpeakerPosts posts={speakers} env={nightEnvironment()} />
        <LampPosts lamps={LAMPS} />
        <PicnicArea tables={TABLES} />
        <TrashBins bins={BINS} />
        <Picnickers roofBlanket={cars[9]} />
        <EntranceGate />
        <Strands
            poles={[[6.4, -5.0], [6.4, -12.8], [-12.6, -4.4]]}
            lights={[
                [[6.4, 4.3, -5.0], [12.15, 3.45, -6.2], 0.5], [[6.4, 4.3, -12.8], [12.15, 3.45, -11.8], 0.5], [[6.4, 4.3, -5.0], [6.4, 4.3, -12.8], 0.7],
                [[6.4, 4.3, -5.0], [12.15, 3.45, -11.8], 0.8], [[6.4, 4.3, -12.8], [12.15, 3.45, -6.2], 0.8],
                [[-12.6, 4.3, -4.4], [-9.0, 3.7, -5.0], 0.4], [[-12.6, 4.3, -4.4], [-14.6, 2.32, -3.55], 0.35],
            ]}
            bunting={[
                [[-9.25, 3.72, -8.0], [-15.5, 5.6, -12.5], 0.6], [[-12.6, 4.2, -4.4], [-15.5, 5.6, -12.5], 0.7],
                [[12.15, 3.6, -12.4], [15.6, 5.7, -15.8], 0.5],
            ]} />
        <Particles kind="firefly" count={quality === 'high' ? 90 : 36} low={[-19, 0.3, -46]} high={[19, 2.4, -28]} size={0.12}
            speed={0.6} color="#d8ff7a" colorB="#9dff6a" seed={5} />
        <Particles kind="firefly" count={quality === 'high' ? 40 : 16} low={[-24, 0.3, -30]} high={[-19, 2.0, -2]} size={0.11}
            speed={0.5} color="#d8ff7a" colorB="#b6ff6a" seed={6} />
        <Particles kind="firefly" count={quality === 'high' ? 40 : 16} low={[19, 0.3, -30]} high={[24, 2.0, -2]} size={0.11}
            speed={0.5} color="#d8ff7a" colorB="#b6ff6a" seed={7} />
    </group>
}
