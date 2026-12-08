/* eslint-disable react-hooks/immutability -- Shader uniforms are animated in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, Glow, Instances, LightBeam, Particles, PhotoScreen, SkyDome, paintedTexture, reliefMaps, rockGeometry, seeded, signTexture, speckle, useTime } from '../kit'
import { Birdhouse, ShrineBell, StoneSkipping, StreamSound } from './ForestProps'
import { ForestLife } from './ForestLife'
import { useSeason } from './roomAmbience'

// Firefly Glade: a clearing in an old forest at golden hour. A dirt path
// winds between mossy oaks to the photo, hung in a little timber shrine at
// the far side of the meadow. Low sun pours through the canopy in shafts.

const SUN = [0.55, 0.16, -0.82]
// Where the shafts of light come from (steeper than the sun, for the look).
const SHAFT = new THREE.Vector3(0.45, 0.75, -0.48).normalize()
const SUN_SIDE = new THREE.Vector3(SUN[0], 0.35, SUN[2]).normalize()
const EYE = [0, 1.94, -3]
// Where the moon rides at night, in the gap in the canopy ahead.
const MOON = [-0.32, 0.5, -0.8]

// --------------------------------------------------------------- helpers

// The path's centre line: a lazy S that settles straight in front of the photo.
const pathX = z => {
    const settle = THREE.MathUtils.smoothstep(-z, 25, 28.5)
    return (0.62 * Math.sin(z * 0.19 + 0.4) + 0.24 * Math.sin(z * 0.47 + 1.3)) * (1 - settle)
}
const pathWidth = z => 2.5 + 3.2 * THREE.MathUtils.smoothstep(-z, 26.5, 29.5)

// True when something at (x, y, z) with radius r would stand between the
// spawn view and the photo (with a margin round the frame).
function photoBlocker(screen, margin = 0.7) {
    const [sx, sy, sz] = screen.position
    const total = EYE[2] - sz
    return (x, y, z, r = 0) => {
        const depth = EYE[2] - z
        if (depth <= 0.2 || depth >= total + 0.4) return false
        const t = depth / total
        const cx = EYE[0] + (sx - EYE[0]) * t
        const cy = EYE[1] + (sy - EYE[1]) * t
        return Math.abs(x - cx) < (screen.width / 2 + margin) * t + r && Math.abs(y - cy) < (screen.height / 2 + margin) * t + r
    }
}

const scratch = { color: new THREE.Color(), point: new THREE.Vector3(), normal: new THREE.Vector3() }

// A piece of a merged mesh: placed by `matrix`, then coloured per vertex in
// world space (`shade(color, point, normal)`), non-indexed.
function part(geometry, matrix, color = '#ffffff', shade = null) {
    const result = geometry.index ? geometry.toNonIndexed() : geometry.clone()
    geometry.dispose()
    if (matrix) result.applyMatrix4(matrix)
    const position = result.getAttribute('position')
    const normal = result.getAttribute('normal')
    const colors = new Float32Array(position.count * 3)
    const base = new THREE.Color(color)
    for (let index = 0; index < position.count; index += 1) {
        scratch.color.copy(base)
        if (shade) shade(scratch.color, scratch.point.fromBufferAttribute(position, index), scratch.normal.fromBufferAttribute(normal, index))
        colors[index * 3] = scratch.color.r
        colors[index * 3 + 1] = scratch.color.g
        colors[index * 3 + 2] = scratch.color.b
    }
    result.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return result
}

function merge(parts) {
    const geometry = mergeGeometries(parts, false)
    parts.forEach(item => item.dispose())
    return geometry
}

const compose = (position, rotation = [0, 0, 0], scale = 1) => new THREE.Matrix4().compose(new THREE.Vector3(...position),
    rotation instanceof THREE.Quaternion ? rotation : new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...(Array.isArray(scale) ? scale : [scale, scale, scale])))
const UP = new THREE.Vector3(0, 1, 0)
const toward = direction => new THREE.Quaternion().setFromUnitVectors(UP, direction.clone().normalize())

// Paint `draw` at (x, y) and at its wrapped copies, so the texture tiles.
function wrapped(context, size, x, y, reach, draw) {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
        if (x + dx < -reach || x + dx > size + reach || y + dy < -reach || y + dy > size + reach) continue
        context.save()
        context.translate(x + dx, y + dy)
        draw()
        context.restore()
    }
}

function leafShape(context, length, width) {
    context.beginPath()
    context.moveTo(-length / 2, 0)
    context.quadraticCurveTo(-length * 0.1, -width, length / 2, 0)
    context.quadraticCurveTo(-length * 0.1, width, -length / 2, 0)
    context.fill()
}

const pick = (random, list) => list[Math.floor(random() * list.length)]

// -------------------------------------------------------------- textures

// Forest floor: soil, moss and last year's leaves, with twigs.
const floorTexture = () => paintedTexture('forest-floor', 1024, (context, size, random) => {
    speckle(context, size, random, {
        base: '#3b3a22', flecks: ['#4a5a2a', '#2e2c18', '#5b6a30', '#6b5d36', '#3a2e1c', '#7a6a40'],
        blotches: [['rgba(78,104,40,0.2)', 60, 140], ['rgba(36,28,16,0.18)', 50, 110], ['rgba(120,96,52,0.14)', 40, 100]], count: 26000, flecksSize: [0.8, 2.8],
    })
    const leaves = ['#7a5a2c', '#8c6a32', '#5e4424', '#9a7a3c', '#6b6a32', '#4c3a20', '#a5803e']
    for (let index = 0; index < 1500; index += 1) {
        const x = random() * size
        const y = random() * size
        const length = 9 + random() * 11
        const angle = random() * Math.PI * 2
        const colour = pick(random, leaves)
        wrapped(context, size, x, y, 20, () => {
            context.rotate(angle)
            context.fillStyle = colour
            leafShape(context, length, length * 0.32)
            context.strokeStyle = 'rgba(30,20,10,0.5)'
            context.lineWidth = 0.7
            context.beginPath(); context.moveTo(-length / 2, 0); context.lineTo(length / 2, 0); context.stroke()
        })
    }
    for (let index = 0; index < 160; index += 1) {
        const x = random() * size
        const y = random() * size
        const length = 20 + random() * 50
        const angle = random() * Math.PI * 2
        wrapped(context, size, x, y, 60, () => {
            context.rotate(angle)
            context.strokeStyle = random() < 0.5 ? '#2a1e12' : '#5a4630'
            context.lineWidth = 1.2 + random() * 1.6
            context.beginPath(); context.moveTo(0, 0); context.quadraticCurveTo(length / 2, (random() - 0.5) * 8, length, (random() - 0.5) * 6); context.stroke()
        })
    }
}, { repeat: [18, 18] })

// Packed dirt for the path: pebbles, ruts and a few leaves.
const pathTexture = () => paintedTexture('forest-path', 512, (context, size, random) => {
    speckle(context, size, random, {
        base: '#82684a', flecks: ['#6d553a', '#9a8060', '#5a4430', '#a89070', '#74603e'],
        // Many small, faint blotches: the tile repeats every 2.4 m along the
        // path, so any large dark patch would read as a stripe across it.
        blotches: [['rgba(160,130,92,0.1)', 110, 26], ['rgba(70,52,32,0.1)', 110, 24], ['rgba(90,100,50,0.07)', 40, 22]], count: 14000, flecksSize: [0.6, 2.2],
    })
    // Ruts worn along the path.
    for (const x of [size * 0.32, size * 0.68]) {
        const gradient = context.createLinearGradient(x - 40, 0, x + 40, 0)
        gradient.addColorStop(0, 'rgba(60,44,28,0)')
        gradient.addColorStop(0.5, 'rgba(60,44,28,0.16)')
        gradient.addColorStop(1, 'rgba(60,44,28,0)')
        context.fillStyle = gradient
        context.fillRect(x - 40, 0, 80, size)
    }
    // Pebbles kept close to the dirt's tone: small, bright, high-contrast
    // flecks average darker in the distant mip levels and show as a dark band
    // a few metres ahead of the camera.
    for (let index = 0; index < 300; index += 1) {
        const x = random() * size
        const y = random() * size
        const r = 1.5 + random() * 4.5
        const tone = 118 + random() * 36
        wrapped(context, size, x, y, 8, () => {
            context.fillStyle = 'rgba(60,44,28,0.28)'
            context.beginPath(); context.ellipse(0.8, 1.2, r * 1.15, r * 0.9, 0, 0, Math.PI * 2); context.fill()
            context.fillStyle = `rgb(${tone},${tone * 0.86},${tone * 0.68})`
            context.beginPath(); context.ellipse(0, 0, r, r * 0.8, random() * 3, 0, Math.PI * 2); context.fill()
        })
    }
    const leaves = ['#8c6a32', '#a5803e', '#6b4a22', '#b8923e']
    for (let index = 0; index < 120; index += 1) {
        const x = random() * size
        const y = random() * size
        const length = 10 + random() * 10
        const angle = random() * Math.PI * 2
        const colour = pick(random, leaves)
        wrapped(context, size, x, y, 20, () => { context.rotate(angle); context.fillStyle = colour; leafShape(context, length, length * 0.3) })
    }
}, { repeat: [1, 1 / 2.4] })

// Bark: deep vertical furrows between corky plates, with lichen.
const barkTexture = () => paintedTexture('forest-bark-2', 512, (context, size, random) => {
    context.fillStyle = '#8a7660'
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 260; index += 1) {
        const x = random() * size
        const y = random() * size
        const w = 6 + random() * 16
        const h = 30 + random() * 90
        const tone = 110 + random() * 60
        wrapped(context, size, x, y, 120, () => {
            context.fillStyle = `rgb(${tone},${tone * 0.86},${tone * 0.7})`
            context.beginPath(); context.ellipse(0, 0, w, h / 2, 0, 0, Math.PI * 2); context.fill()
        })
    }
    for (let index = 0; index < 70; index += 1) {
        const x0 = random() * size
        const width = 2 + random() * 5
        context.strokeStyle = `rgba(28,20,14,${0.6 + random() * 0.35})`
        context.lineWidth = width
        for (const dx of [-size, 0, size]) {
            context.beginPath()
            let x = x0 + dx
            context.moveTo(x, -10)
            for (let y = 0; y <= size + 20; y += 20) {
                x += (random() - 0.5) * 9
                context.lineTo(x, y)
            }
            context.stroke()
        }
    }
    for (let index = 0; index < 90; index += 1) {
        const x = random() * size
        const y = random() * size
        context.strokeStyle = 'rgba(30,22,15,0.55)'
        context.lineWidth = 1.5
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + 6 + random() * 14, y + (random() - 0.5) * 4); context.stroke()
    }
    for (let index = 0; index < 50; index += 1) {
        const x = random() * size
        const y = random() * size
        const r = 3 + random() * 10
        wrapped(context, size, x, y, 14, () => {
            context.fillStyle = random() < 0.5 ? 'rgba(160,170,120,0.45)' : 'rgba(110,130,60,0.5)'
            context.beginPath(); context.arc(0, 0, r, 0, Math.PI * 2); context.fill()
        })
    }
}, { repeat: [3, 2.2] })

// The cut face of a log: rings, radial checks and a bark rim.
const logEndTexture = () => paintedTexture('forest-log-end', 256, (context, size, random) => {
    const c = size / 2
    context.fillStyle = '#3a2a1c'
    context.fillRect(0, 0, size, size)
    for (let r = c * 0.94; r > 2; r -= 2 + random() * 3) {
        context.fillStyle = r > c * 0.86 ? '#4a3626' : `rgb(${170 + random() * 30},${128 + random() * 24},${84 + random() * 20})`
        context.beginPath(); context.arc(c + (random() - 0.5) * 2, c + (random() - 0.5) * 2, r, 0, Math.PI * 2); context.fill()
        context.strokeStyle = 'rgba(90,60,36,0.45)'
        context.lineWidth = 1
        context.stroke()
    }
    for (let index = 0; index < 7; index += 1) {
        const angle = random() * Math.PI * 2
        context.strokeStyle = 'rgba(40,26,16,0.8)'
        context.lineWidth = 1.5
        context.beginPath(); context.moveTo(c, c); context.lineTo(c + Math.cos(angle) * c * (0.4 + random() * 0.5), c + Math.sin(angle) * c * (0.4 + random() * 0.5)); context.stroke()
    }
})

// A spray of leaves on twigs, for canopy cards.
const leafTexture = () => paintedTexture('forest-leaves-2', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    const greens = ['#5f8a32', '#73993a', '#4c7428', '#8aad44', '#6a8f30', '#9ab64c', '#40662a']
    context.strokeStyle = '#4a3a24'
    for (let index = 0; index < 9; index += 1) {
        const angle = random() * Math.PI * 2
        context.lineWidth = 2
        context.beginPath(); context.moveTo(size / 2, size / 2); context.lineTo(size / 2 + Math.cos(angle) * size * 0.4, size / 2 + Math.sin(angle) * size * 0.4); context.stroke()
    }
    for (let index = 0; index < 520; index += 1) {
        const r = Math.sqrt(random()) * size * 0.42
        const angle = random() * Math.PI * 2
        const length = 16 + random() * 16
        context.save()
        context.translate(size / 2 + Math.cos(angle) * r, size / 2 + Math.sin(angle) * r)
        context.rotate(angle + (random() - 0.5) * 1.6)
        context.fillStyle = 'rgba(20,34,10,0.6)'
        leafShape(context, length + 2, length * 0.36 + 1)
        context.fillStyle = pick(random, greens)
        leafShape(context, length, length * 0.34)
        context.strokeStyle = 'rgba(200,220,140,0.35)'
        context.lineWidth = 1
        context.beginPath(); context.moveTo(-length / 2, 0); context.lineTo(length / 2, 0); context.stroke()
        context.restore()
    }
})

// One fern frond: a stem with paired leaflets, tapering to the tip (base at the bottom).
const fernTexture = () => paintedTexture('forest-fern', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    const c = size / 2
    context.strokeStyle = '#4e6a24'
    context.lineWidth = 4
    context.beginPath(); context.moveTo(c, size); context.lineTo(c, 6); context.stroke()
    for (let y = size - 30; y > 12; y -= 11) {
        const t = 1 - y / size
        const length = Math.sin(Math.PI * Math.min(1, t * 1.05)) * size * 0.4 * (1 - t * 0.25) + 6
        for (const side of [-1, 1]) {
            context.save()
            context.translate(c, y)
            context.rotate(side * (Math.PI / 2 - 0.45))
            context.fillStyle = pick(random, ['#6f9a34', '#5f8a2c', '#7fa83c', '#56802a'])
            context.beginPath()
            context.moveTo(0, 0)
            context.quadraticCurveTo(length * 0.5, -side * 7, length, 0)
            context.quadraticCurveTo(length * 0.5, side * 7, 0, 0)
            context.fill()
            context.restore()
        }
    }
})

// A single fallen leaf, pale so instance colours give it its autumn shade.
const litterTexture = () => paintedTexture('forest-litter', 128, context => {
    context.clearRect(0, 0, 128, 128)
    context.translate(64, 64)
    context.fillStyle = '#efe2c4'
    context.beginPath()
    for (let index = 0; index <= 40; index += 1) {
        const t = index / 40 * Math.PI * 2
        const lobes = 1 + 0.18 * Math.sin(t * 7)
        context.lineTo(Math.cos(t) * 54 * lobes, Math.sin(t) * 30 * lobes)
    }
    context.fill()
    context.strokeStyle = 'rgba(110,80,40,0.7)'
    context.lineWidth = 2
    context.beginPath(); context.moveTo(-58, 0); context.lineTo(54, 0); context.stroke()
    for (let index = -3; index <= 3; index += 1) {
        context.beginPath(); context.moveTo(index * 13, 0); context.lineTo(index * 13 + 12, -22); context.moveTo(index * 13, 0); context.lineTo(index * 13 + 12, 22); context.stroke()
    }
})

// A five-petalled bloom, white so instance colours give the species.
const bloomTexture = () => paintedTexture('forest-bloom', 128, context => {
    context.clearRect(0, 0, 128, 128)
    context.translate(64, 64)
    for (let index = 0; index < 5; index += 1) {
        context.rotate(Math.PI * 2 / 5)
        const gradient = context.createLinearGradient(0, 0, 0, -58)
        gradient.addColorStop(0, '#d8d2c0')
        gradient.addColorStop(1, '#ffffff')
        context.fillStyle = gradient
        context.beginPath(); context.ellipse(0, -30, 18, 30, 0, 0, Math.PI * 2); context.fill()
    }
    context.fillStyle = '#f2c23a'
    context.beginPath(); context.arc(0, 0, 13, 0, Math.PI * 2); context.fill()
})

const rockTexture = () => paintedTexture('forest-rock-2', 512, (context, size, random) => {
    speckle(context, size, random, {
        base: '#8c887c', flecks: ['#77746a', '#a29e90', '#5c5a52', '#b0ab9c', '#6f6c60'],
        blotches: [['rgba(60,58,52,0.45)', 30, 60], ['rgba(170,166,150,0.4)', 30, 50], ['rgba(150,160,110,0.35)', 16, 30]], count: 18000,
    })
    for (let index = 0; index < 40; index += 1) {
        context.strokeStyle = 'rgba(40,38,34,0.6)'
        context.lineWidth = 1 + random() * 1.5
        let x = random() * size
        let y = random() * size
        context.beginPath(); context.moveTo(x, y)
        for (let step = 0; step < 6; step += 1) { x += (random() - 0.5) * 40; y += (random() - 0.5) * 40; context.lineTo(x, y) }
        context.stroke()
    }
}, { repeat: [2, 2] })

// Weathered planks for the shrine frame.
const plankTexture = () => paintedTexture('forest-planks', 512, (context, size, random) => {
    context.fillStyle = '#8a6a48'
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 260; index += 1) {
        const y = random() * size
        context.strokeStyle = pick(random, ['rgba(70,50,32,0.6)', 'rgba(150,120,86,0.5)', 'rgba(50,36,22,0.5)'])
        context.lineWidth = 0.8 + random() * 2
        context.beginPath(); context.moveTo(0, y)
        for (let x = 0; x <= size; x += 32) context.lineTo(x, y + Math.sin(x * 0.015 + y) * 3)
        context.stroke()
    }
    for (let index = 0; index < 8; index += 1) {
        const x = random() * size
        const y = random() * size
        context.fillStyle = 'rgba(50,32,18,0.7)'
        context.beginPath(); context.ellipse(x, y, 6 + random() * 5, 3 + random() * 2, 0, 0, Math.PI * 2); context.fill()
    }
})

// Wooden shingles in overlapping courses, mossy at the bottom edges.
const shingleTexture = () => paintedTexture('forest-shingles', 512, (context, size, random) => {
    context.fillStyle = '#4a3a2a'
    context.fillRect(0, 0, size, size)
    const rows = 8
    for (let row = 0; row < rows; row += 1) {
        const y = row * size / rows
        let x = row % 2 ? -size / 16 : 0
        while (x < size) {
            const w = size / 10 + random() * size / 14
            const tone = 90 + random() * 50
            context.fillStyle = `rgb(${tone},${tone * 0.78},${tone * 0.58})`
            context.fillRect(x + 1, y, w - 2, size / rows - 2)
            context.fillStyle = 'rgba(20,14,8,0.6)'
            context.fillRect(x + 1, y + size / rows - 6, w - 2, 4)
            if (random() < 0.35) {
                context.fillStyle = 'rgba(96,120,50,0.6)'
                context.fillRect(x + 1, y + size / rows - 12, w * random(), 6)
            }
            x += w
        }
    }
})

// A far treeline painted as a matte: trunks over dark understory, crowns lit
// gold on the sun side, misty at the foot. Wrapped round the clearing.
// (1024 px spans about 58 m across and 28 m up, so shapes are drawn narrow.)
const treelineTexture = (key, seed, haze) => {
    const texture = paintedTexture(key, 1024, (context, size, random) => {
        context.clearRect(0, 0, size, size)
        const floor = context.createLinearGradient(0, size * 0.5, 0, size)
        floor.addColorStop(0, '#1e2816')
        floor.addColorStop(1, '#151b0e')
        context.fillStyle = floor
        context.fillRect(0, size * 0.52, size, size * 0.48)
        // Trunks, tapering upward, with a lit edge toward the sun.
        for (let index = 0; index < 120; index += 1) {
            const x = random() * size
            const w = 4 + random() * 9
            const top = size * (0.28 + random() * 0.3)
            const tone = random()
            wrapped(context, size, x, 0, 40, () => {
                context.fillStyle = tone < 0.5 ? '#251c13' : '#30251a'
                context.beginPath(); context.moveTo(-w * 0.35, top); context.lineTo(w * 0.35, top); context.lineTo(w * 0.6, size); context.lineTo(-w * 0.6, size); context.fill()
                context.fillStyle = 'rgba(150,110,60,0.16)'
                context.fillRect(w * 0.15, top, w * 0.3, size - top)
            })
        }
        // Undergrowth along the foot.
        for (let index = 0; index < 260; index += 1) {
            const x = random() * size
            const y = size * (0.8 + random() * 0.2)
            const r = 14 + random() * 30
            const colour = pick(random, ['#1c2612', '#24301a', '#2c3a1e', '#1a2010'])
            wrapped(context, size, x, 0, 60, () => {
                context.fillStyle = colour
                context.beginPath(); context.ellipse(0, y, r, r * 1.4, 0, 0, Math.PI * 2); context.fill()
            })
        }
        // Crowns: dark masses, then sunlit leaves on their upper right.
        for (let index = 0; index < 110; index += 1) {
            const x = random() * size
            const cy = size * (0.16 + random() * 0.32)
            const rx = 45 + random() * 45
            const ry = rx * (1.6 + random() * 0.6)
            const conifer = random() < 0.25
            wrapped(context, size, x, 0, 160, () => {
                if (conifer) {
                    for (let tier = 0; tier < 9; tier += 1) {
                        const y = cy - ry + tier * ry * 0.26
                        const w = rx * 0.25 * (tier + 1) / 3
                        context.fillStyle = pick(random, ['#18220f', '#1e2a14', '#223018'])
                        context.beginPath(); context.moveTo(0, y); context.lineTo(-w, y + ry * 0.4); context.lineTo(w, y + ry * 0.4); context.fill()
                        context.fillStyle = 'rgba(110,120,50,0.35)'
                        context.beginPath(); context.moveTo(0, y); context.lineTo(w, y + ry * 0.4); context.lineTo(w * 0.4, y + ry * 0.4); context.fill()
                    }
                    return
                }
                for (let blob = 0; blob < 40; blob += 1) {
                    const a = random() * Math.PI * 2
                    const d = Math.sqrt(random())
                    context.fillStyle = pick(random, ['#1a2612', '#22301a', '#2a381e', '#1e2a14'])
                    context.beginPath(); context.ellipse(Math.cos(a) * d * rx, cy + Math.sin(a) * d * ry * 0.8, 9 + random() * 16, 14 + random() * 22, 0, 0, Math.PI * 2); context.fill()
                }
                for (let blob = 0; blob < 22; blob += 1) {
                    const a = -Math.PI / 2 + random() * Math.PI * 0.75
                    const d = 0.45 + random() * 0.5
                    context.fillStyle = pick(random, ['rgba(70,90,40,0.8)', 'rgba(96,110,46,0.7)', 'rgba(130,128,56,0.55)'])
                    context.beginPath(); context.ellipse(Math.cos(a) * d * rx, cy + Math.sin(a) * d * ry * 0.75, 5 + random() * 9, 8 + random() * 12, 0, 0, Math.PI * 2); context.fill()
                }
            })
        }
        // Haze over everything, thickest in the mist at the foot.
        context.globalCompositeOperation = 'source-atop'
        const mist = context.createLinearGradient(0, 0, 0, size)
        mist.addColorStop(0, `rgba(200,160,116,${haze})`)
        mist.addColorStop(0.6, `rgba(200,160,116,${haze + 0.1})`)
        mist.addColorStop(1, `rgba(205,168,120,${Math.min(0.85, haze + 0.4)})`)
        context.fillStyle = mist
        context.fillRect(0, 0, size, size)
        context.globalCompositeOperation = 'source-over'
    }, { repeat: [5, 1], seed })
    // Clamped top to bottom, so the silhouette's top edge never picks up its filled base.
    texture.wrapT = THREE.ClampToEdgeWrapping
    return texture
}

// ------------------------------------------------------------- materials

const MATERIALS = {
    get bark() {
        return this._bark ??= new THREE.MeshStandardMaterial({ map: barkTexture(), ...reliefMaps(barkTexture(), { strength: 4.5, roughness: [1, 0.8] }), vertexColors: true })
    },
    get logEnd() { return this._logEnd ??= new THREE.MeshStandardMaterial({ map: logEndTexture(), ...reliefMaps(logEndTexture(), { strength: 2 }) }) },
    get rock() {
        return this._rock ??= new THREE.MeshStandardMaterial({ map: rockTexture(), ...reliefMaps(rockTexture(), { strength: 3, roughness: [0.95, 0.7] }), vertexColors: true })
    },
    get pebble() { return this._pebble ??= new THREE.MeshStandardMaterial({ map: rockTexture(), ...reliefMaps(rockTexture(), { strength: 3, roughness: [0.9, 0.5] }) }) },
    get leaves() { return this._leaves ??= swaying(new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.75, vertexColors: true }), 0.06) },
    get fern() { return this._fern ??= swaying(new THREE.MeshStandardMaterial({ map: fernTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8, vertexColors: true }), 0.05) },
    get litter() { return this._litter ??= new THREE.MeshStandardMaterial({ map: litterTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }) },
    get bloom() { return this._bloom ??= new THREE.MeshStandardMaterial({ map: bloomTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6 }) },
    get stem() { return this._stem ??= new THREE.MeshStandardMaterial({ color: '#4a6a26', roughness: 0.8 }) },
    get planks() { return this._planks ??= new THREE.MeshStandardMaterial({ map: plankTexture(), ...reliefMaps(plankTexture(), { strength: 2.4, roughness: [0.95, 0.75] }) }) },
    get shingles() { return this._shingles ??= new THREE.MeshStandardMaterial({ map: shingleTexture(), ...reliefMaps(shingleTexture(), { strength: 3 }), side: THREE.DoubleSide }) },
    get cap() { return this._cap ??= new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.45 }) },
    get capStem() { return this._capStem ??= new THREE.MeshStandardMaterial({ color: '#efe4cc', roughness: 0.8 }) },
}

// Foliage that stirs in the breeze: the instance's tip moves, its root stays.
function swaying(material, amount) {
    material.onBeforeCompile = shader => {
        shader.uniforms.time = { value: 0 }
        shader.uniforms.swayAmount = { value: amount }
        material.userData.shader = shader
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float time;\nuniform float swayAmount;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                #ifdef USE_INSTANCING
                    vec3 swayRoot = instanceMatrix[3].xyz;
                    float swayPhase = swayRoot.x * 0.37 + swayRoot.z * 0.29;
                    float swayLift = max(position.y, 0.0) + 0.5;
                    transformed.x += sin(time * 1.3 + swayPhase) * swayAmount * swayLift;
                    transformed.z += cos(time * 1.1 + swayPhase * 1.3) * swayAmount * 0.7 * swayLift;
                #endif`)
    }
    // One program for every swaying material here (the amount is a uniform).
    material.customProgramCacheKey = () => 'forest-sway'
    return material
}

function useShaderTime(materials) {
    useFrame(({ clock }) => {
        for (const material of materials) {
            const uniform = material.userData.shader?.uniforms.time
            if (uniform) uniform.value = clock.elapsedTime
        }
    })
}

// ------------------------------------------------------------------ grass

function grassMaterial() {
    const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, side: THREE.DoubleSide, vertexColors: true })
    // A breeze (ForestLife) runs across as a wave: its strength, where its
    // front is along x and which way it travels.
    material.userData.wind = { gust: { value: 0 }, front: { value: -100 }, dir: { value: 1 } }
    material.onBeforeCompile = shader => {
        shader.uniforms.time = { value: 0 }
        shader.uniforms.windGust = material.userData.wind.gust
        shader.uniforms.windFront = material.userData.wind.front
        shader.uniforms.windDir = material.userData.wind.dir
        material.userData.shader = shader
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nuniform float time;\nuniform float windGust;\nuniform float windFront;\nuniform float windDir;\n${GLSL_NOISE}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vec3 rootWorld = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
                float gust = kitNoise(vec3(rootWorld.xz * 0.12 + vec2(time * 0.35, time * 0.2), time * 0.1));
                float bend = position.y * position.y * (0.25 + 0.75 * gust);
                transformed.x += bend * 0.55 * sin(time * 1.6 + rootWorld.x * 0.4);
                transformed.z += bend * 0.35 * cos(time * 1.3 + rootWorld.z * 0.4);
                float windAt = rootWorld.x * windDir - windFront;
                float wave = windGust * exp(-windAt * windAt * 0.02) * (0.75 + 0.25 * sin(time * 7.0 + rootWorld.z * 1.3));
                transformed.x += position.y * position.y * wave * 0.7 * windDir;
                transformed.y -= position.y * position.y * wave * 0.12;`)
            .replace('#include <color_vertex>', `#include <color_vertex>
                vColor.rgb *= mix(0.32, 1.12, position.y);
                vColor.rgb = mix(vColor.rgb, vColor.rgb * vec3(1.45, 1.2, 0.62), position.y * position.y * 0.7);`)
    }
    material.customProgramCacheKey = () => 'forest-grass'
    return material
}

function Grass({ quality, ambience }) {
    const { geometry, material, items } = useMemo(() => {
        const blade = new THREE.BufferGeometry()
        // A tapering blade, three segments high, 0..1 tall.
        const vertices = [-0.035, 0, 0, 0.035, 0, 0, -0.028, 0.35, 0, 0.028, 0.35, 0, -0.016, 0.7, 0, 0.016, 0.7, 0, 0, 1, 0]
        blade.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
        blade.setAttribute('color', new THREE.Float32BufferAttribute(new Array(21).fill(1), 3))
        blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6])
        blade.computeVertexNormals()
        const random = seeded(77)
        const count = quality === 'high' ? 24000 : 8000
        const tints = ['#58772a', '#6f8c33', '#8a9a3a', '#4b6a25', '#a39a45', '#7a8a30']
        const result = []
        for (let index = 0; index < count; index += 1) {
            const x = (random() - 0.5) * 38
            const z = -random() * 42 + 2
            // Keep the path to the photo, the shrine and the stream clear.
            if (z < 0.4 && z > -31 && Math.abs(x - pathX(z)) < pathWidth(z) / 2 + 0.15 + 0.5 * random()) continue
            if (z > -1.4 && Math.abs(x) < 1.8) continue
            if (x < -13.7 && x > -16.8) continue
            // Thinner in the deep shade under the oaks at the edges.
            const h = 0.3 + random() * 0.55
            result.push({ position: [x, 0, z], rotation: [0, random() * Math.PI, 0], scale: [1 + random(), h, 1], color: pick(random, tints) })
        }
        // Reeds along both banks of the stream.
        for (let index = 0; index < (quality === 'high' ? 700 : 260); index += 1) {
            const side = random() < 0.5 ? -1 : 1
            result.push({ position: [-15.2 + side * (1.3 + random() * 0.55), 0, 3 - random() * 44], rotation: [0, random() * Math.PI, 0],
                scale: [1.6 + random(), 0.9 + random() * 0.9, 1], color: pick(random, ['#5a7428', '#6e8a30', '#4a6224', '#8a8a3a']) })
        }
        return { geometry: blade, material: grassMaterial(), items: result }
    }, [quality])
    useShaderTime([material])
    useFrame(() => {
        const { wind } = material.userData
        wind.gust.value = ambience.gust
        wind.front.value = ambience.front
        wind.dir.value = ambience.dir
        // The canopy tosses with the gust.
        const sway = MATERIALS.leaves.userData.shader?.uniforms.swayAmount
        if (sway) sway.value = 0.06 * (1 + 2.2 * ambience.gust)
    })
    return <Instances geometry={geometry} material={material} items={items} />
}

// ------------------------------------------------------------------ trees

// A trunk: tapering, with buttress roots, bark ridges and a gentle lean.
function trunkGeometry(random, radius, height, lean, segments = 14, rows = 10) {
    const geometry = new THREE.CylinderGeometry(radius * 0.52, radius, height, segments, rows, true)
    geometry.translate(0, height / 2 - 0.15, 0)
    const position = geometry.getAttribute('position')
    const phase = random() * 6
    const roots = 4 + Math.floor(random() * 3)
    for (let index = 0; index < position.count; index += 1) {
        let x = position.getX(index)
        const y = position.getY(index)
        let z = position.getZ(index)
        const angle = Math.atan2(z, x)
        let grow = 1 + 0.07 * Math.sin(angle * 3 + y * 1.1 + phase)
        grow += Math.pow(Math.max(0, 1 - y / 1.5), 2.4) * (0.35 + 0.9 * Math.max(0, Math.sin(angle * roots + phase)))
        x *= grow
        z *= grow
        const bend = Math.max(0, y) ** 2 / height
        position.setXYZ(index, x + lean[0] * bend, y, z + lean[1] * bend)
    }
    geometry.computeVertexNormals()
    return geometry
}

// Bark tinted mossy low on the trunk and on the side away from the sun.
const MOSS = new THREE.Color('#7f9a3c')
const mossy = (low, high = 0.55) => (color, point, normal) => {
    const away = 0.5 - 0.5 * (normal.x * SUN_SIDE.x + normal.z * SUN_SIDE.z)
    const amount = THREE.MathUtils.smoothstep(low - point.y, 0, low) * (0.35 + 0.65 * away) + Math.max(0, normal.y) * high
    color.lerp(MOSS, THREE.MathUtils.clamp(amount * (0.75 + 0.5 * Math.sin(point.x * 3.1 + point.z * 2.3)), 0, 0.85))
}

// Leaf cards for a clump of canopy. Tops and the sun side are lit gold,
// the undersides deep green.
function clump(cards, random, center, radius, count, { scale = [1.1, 1.8], hue = 0, dark = 0, blocked = null } = {}) {
    const lit = new THREE.Color('#ffe7a0')
    const shade = new THREE.Color('#5a7050')
    const base = new THREE.Color().setHSL(0.2 + hue, 0.35, 0.78 - dark * 0.2)
    const offset = new THREE.Vector3()
    for (let index = 0; index < count; index += 1) {
        offset.set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1)
        if (offset.lengthSq() > 1 || offset.lengthSq() < 0.01) { index -= 1; continue }
        offset.normalize()
        const r = radius * (0.4 + 0.6 * Math.cbrt(random()))
        const position = [center[0] + offset.x * r, center[1] + offset.y * r * 0.68, center[2] + offset.z * r]
        const s = scale[0] + random() * (scale[1] - scale[0])
        if (blocked?.(position[0], position[1], position[2], s * 0.6)) continue
        const top = 0.5 + 0.5 * offset.y
        const sun = Math.max(0, offset.dot(SUN_SIDE))
        const color = shade.clone().lerp(base, top * (1 - dark * 0.5)).lerp(lit, sun * 0.55 * (1 - dark))
        cards.push({ position, rotation: [random() * Math.PI, random() * Math.PI, random() * Math.PI], scale: s, color })
    }
}

function buildForest(trees, theme, quality) {
    const random = seeded(301)
    const wood = []
    const cards = []
    const blocked = photoBlocker(theme.screen)
    const density = quality === 'high' ? 1 : 0.5
    const ivyGreens = ['#6f8f58', '#5a7a48', '#809a60', '#4c6a40']
    const tree = (x, z, { height, radius, dark = 0, clumps = 5, perClump = 64, cardScale = [1.1, 1.8], segments = 14, ivy = false }) => {
        const lean = [(random() - 0.5) * 0.5, (random() - 0.5) * 0.5]
        const trunkHeight = height * 0.72
        const axis = y => [x + lean[0] * y * y / trunkHeight, y, z + lean[1] * y * y / trunkHeight]
        wood.push(part(trunkGeometry(random, radius, trunkHeight, lean, segments, segments > 10 ? 10 : 5), compose([x, 0, z]), '#d8c8b4', mossy(2.4)))
        // Ivy spiralling up the trunk.
        if (ivy) for (let index = 0; index < Math.round(70 * density); index += 1) {
            const y = 0.2 + Math.pow(random(), 1.3) * height * 0.45
            const a = y * 1.4 + random() * 1.6 + (index % 2) * Math.PI
            const r = radius * (1 - 0.45 * y / trunkHeight) + 0.06
            const [ax, , az] = axis(y)
            cards.push({ position: [ax + Math.cos(a) * r, y, az + Math.sin(a) * r], rotation: [random() * 3, random() * 3, random() * 3], scale: 0.3 + random() * 0.25,
                color: pick(random, ivyGreens) })
        }
        const hue = (random() - 0.5) * 0.06
        for (let index = 0; index < clumps - 1; index += 1) {
            const y = height * (0.42 + 0.075 * index + random() * 0.05)
            const start = axis(y)
            const angle = index * 2.4 + random() * 1.2
            const elevation = 0.45 + random() * 0.45
            const length = height * (0.24 + random() * 0.12)
            const direction = new THREE.Vector3(Math.cos(angle) * Math.cos(elevation), Math.sin(elevation), Math.sin(angle) * Math.cos(elevation))
            const end = new THREE.Vector3(...start).addScaledVector(direction, length)
            const middle = new THREE.Vector3(...start).addScaledVector(direction, length / 2)
            if (segments > 10 || index < 2) {
                wood.push(part(new THREE.CylinderGeometry(radius * 0.12, radius * 0.32, length, 7, 1, true), compose(middle.toArray(), toward(direction)), '#d8c8b4', mossy(0, 0.6)))
            }
            clump(cards, random, [end.x, end.y + 0.3, end.z], height * (0.16 + random() * 0.06), Math.round(perClump * density), { scale: cardScale, hue, dark, blocked })
        }
        const top = axis(trunkHeight)
        clump(cards, random, [top[0], top[1] + height * 0.12, top[2]], height * 0.22, Math.round(perClump * 1.3 * density), { scale: cardScale, hue, dark, blocked })
    }
    // The oaks round the clearing (their trunks are the room's obstacles).
    trees.forEach(({ position: [x, , z] }, index) => tree(x, z, { height: 9 + random() * 4.5, radius: 0.5 + random() * 0.16, ivy: index % 3 !== 1 }))
    // A second ring of trees deeper in, darker in their own shade.
    const ring = quality === 'high' ? 44 : 22
    for (let index = 0; index < ring; index += 1) {
        const angle = (index / ring) * Math.PI * 2 + random() * 0.12
        const rx = 21 + random() * 8
        const rz = 23 + random() * 8
        tree(Math.cos(angle) * rx, -19 + Math.sin(angle) * rz, { height: 11 + random() * 6, radius: 0.45 + random() * 0.2, dark: 0.55,
            clumps: 3, perClump: 46, cardScale: [1.8, 2.8], segments: 8 })
    }
    // Undergrowth: low leafy shrubs along the forest edge.
    for (let index = 0; index < (quality === 'high' ? 46 : 22); index += 1) {
        const side = index % 2 ? 1 : -1
        const x = side * (12.5 + random() * 5)
        const z = 1 - random() * 42
        if (side < 0 && x > -17) continue
        clump(cards, random, [x, 0.7, z], 1.1 + random() * 0.6, Math.round(28 * density), { scale: [0.8, 1.2], dark: 0.25, blocked })
    }
    for (let index = 0; index < (quality === 'high' ? 16 : 8); index += 1) {
        const x = (random() - 0.5) * 20
        clump(cards, random, [x, 0.8, -36 - random() * 4], 1.3 + random() * 0.6, Math.round(30 * density), { scale: [0.8, 1.3], dark: 0.3, blocked })
    }
    return { wood, cards }
}

function Forest({ theme, quality }) {
    const { trunks, cards, caps } = useMemo(() => {
        const trees = theme.obstacles.filter(obstacle => obstacle.size[0] === 1.1)
        const { wood, cards: leafCards } = buildForest(trees, theme, quality)
        const random = seeded(404)
        const capParts = []
        // Fallen logs (obstacles at least 4 m long and under a metre deep).
        for (const { position: [x, , z], size: [length], rotationY } of theme.obstacles.filter(obstacle => obstacle.size[0] >= 4 && obstacle.size[2] < 1.2)) {
            const radius = 0.34 + random() * 0.06
            const log = new THREE.CylinderGeometry(radius * 0.92, radius, length, 16, 6, true).rotateZ(Math.PI / 2)
            const where = compose([x, radius * 0.82, z], [0, rotationY, 0])
            wood.push(part(log, where, '#cfbfa8', (color, point, normal) => color.lerp(MOSS, THREE.MathUtils.clamp(normal.y * 0.9 + 0.15 * Math.sin(point.x * 4 + point.z * 3), 0, 0.8))))
            for (const end of [-1, 1]) {
                const face = new THREE.CircleGeometry(radius * (end > 0 ? 0.92 : 1), 18).rotateY(end * Math.PI / 2).translate(end * length / 2, 0, 0)
                capParts.push(part(face, where))
            }
            // A broken branch stub.
            wood.push(part(new THREE.CylinderGeometry(0.05, 0.1, 0.9, 6, 1, true), compose([x, radius * 0.82, z], [0, rotationY, 0])
                .multiply(compose([length * 0.15, radius + 0.25, 0], [0.4, 0, -0.5])), '#cfbfa8', mossy(0, 0.5)))
        }
        // A cut stump, mossy, with rings on top (the 1 m obstacle).
        for (const { position: [x, , z] } of theme.obstacles.filter(obstacle => obstacle.size[0] === 1 && obstacle.size[2] === 1)) {
            wood.push(part(trunkGeometry(random, 0.46, 0.85, [0, 0], 14, 3), compose([x, 0, z]), '#d0c0a8', mossy(0.9, 0.2)))
            capParts.push(part(new THREE.CircleGeometry(0.24, 18).rotateX(-Math.PI / 2), compose([x, 0.7, z])))
        }
        // Rounds of log set across the stream as stepping stones.
        for (const [x, z] of [[-16.35, -9.3], [-15.65, -9.6], [-14.95, -9.35], [-14.25, -9.65]]) {
            const r = 0.22 + random() * 0.06
            wood.push(part(new THREE.CylinderGeometry(r, r * 1.05, 0.42, 14, 1, true), compose([x, 0.05, z], [0, random() * 6, 0]), '#cfbfa8', mossy(0.25, 0)))
            capParts.push(part(new THREE.CircleGeometry(r, 16).rotateX(-Math.PI / 2), compose([x, 0.26, z])))
        }
        return { trunks: merge(wood), cards: leafCards, caps: merge(capParts) }
    }, [theme, quality])
    const card = useMemo(() => part(new THREE.PlaneGeometry(1.2, 1.2)), [])
    useShaderTime([MATERIALS.leaves])
    return <group>
        <mesh geometry={trunks} material={MATERIALS.bark} />
        <mesh geometry={caps} material={MATERIALS.logEnd} />
        <Instances geometry={card} material={MATERIALS.leaves} items={cards} />
    </group>
}

// ---------------------------------------------------------- ground cover

function GroundCover({ theme, quality }) {
    const high = quality === 'high'
    const { fern, ferns, litter, blooms, stems, caps, pebbles, shrooms } = useMemo(() => {
        const random = seeded(515)
        const trees = theme.obstacles.filter(obstacle => obstacle.size[0] === 1.1).map(obstacle => obstacle.position)
        const logs = theme.obstacles.filter(obstacle => (obstacle.size[0] >= 4 && obstacle.size[2] < 1.2) || (obstacle.size[0] === 1 && obstacle.size[2] === 1))
        const onPath = (x, z, pad = 0) => z < 0.6 && z > -31 && Math.abs(x - pathX(z)) < pathWidth(z) / 2 + pad
        // A fern: eight arching fronds.
        const fronds = []
        for (let index = 0; index < 8; index += 1) {
            const frond = new THREE.PlaneGeometry(0.34, 1, 1, 6).translate(0, 0.5, 0)
            const position = frond.getAttribute('position')
            for (let vertex = 0; vertex < position.count; vertex += 1) {
                const t = position.getY(vertex)
                position.setXYZ(vertex, position.getX(vertex), Math.sin(t * 1.9) * 0.55, t * 0.85 + t * t * 0.1)
            }
            frond.computeVertexNormals()
            const tilt = 0.15 + (index % 3) * 0.2
            fronds.push(part(frond, compose([0, 0, 0], [tilt, index * Math.PI * 2 / 8 + (index % 2) * 0.3, 0], [1, 1, 0.8 + (index % 3) * 0.12]),
                '#ffffff', (color, point) => color.multiplyScalar(0.55 + 0.45 * Math.min(1, point.y / 0.5))))
        }
        const fernItems = []
        const fernTints = ['#c8e0a0', '#e0e8b0', '#b0c890', '#f0e0a0']
        const addFern = (x, z, s = 1) => {
            if (onPath(x, z, 0.4) || (x < -13.6 && x > -16.8) || (z > -1.6 && Math.abs(x) < 2)) return
            fernItems.push({ position: [x, 0, z], rotation: [0, random() * 6, 0], scale: (0.8 + random() * 0.7) * s, color: pick(random, fernTints) })
        }
        for (const [x, , z] of trees) for (let index = 0; index < (high ? 5 : 3); index += 1) {
            const a = random() * Math.PI * 2
            const d = 0.9 + random() * 1.6
            addFern(x + Math.cos(a) * d, z + Math.sin(a) * d)
        }
        for (const { position: [x, , z], size: [w], rotationY } of logs) for (let index = 0; index < 4; index += 1) {
            const along = (random() - 0.5) * w
            const side = random() < 0.5 ? -0.9 : 0.9
            addFern(x + Math.cos(rotationY) * along + Math.sin(rotationY) * side, z - Math.sin(rotationY) * along + Math.cos(rotationY) * side, 0.9)
        }
        for (let index = 0; index < (high ? 90 : 40); index += 1) {
            const side = random() < 0.5 ? -1 : 1
            addFern(side * (9 + random() * 8.5), 1 - random() * 40)
        }
        // Fallen leaves: thick along the path's edges and under the trees.
        const litterItems = []
        const autumn = ['#c8842e', '#a8622a', '#d8a440', '#8a5a2a', '#b89a4a', '#7a6a32', '#e0b050']
        const addLeaf = (x, z) => litterItems.push({ position: [x, 0.018 + random() * 0.01, z], rotation: [-Math.PI / 2 + (random() - 0.5) * 0.5, 0, random() * 6],
            scale: [0.1 + random() * 0.07, 0.1 + random() * 0.07, 1], color: pick(random, autumn) })
        for (let index = 0; index < (high ? 1400 : 500); index += 1) {
            const z = 0.2 - random() * 31
            const across = (random() - 0.5) * pathWidth(z) * (random() < 0.6 ? 1.05 : 0.6)
            if (z > -1.4 && Math.abs(across) < 1.4) continue
            addLeaf(pathX(z) + across, z)
        }
        for (const [x, , z] of trees) for (let index = 0; index < (high ? 40 : 16); index += 1) {
            const a = random() * Math.PI * 2
            const d = 0.6 + Math.sqrt(random()) * 2.6
            addLeaf(x + Math.cos(a) * d, z + Math.sin(a) * d)
        }
        // Wildflowers in drifts through the meadow.
        const bloomItems = []
        const stemItems = []
        const species = [['#ffffff', '#f4f0e0'], ['#ffd23a', '#f6b82a'], ['#b06ad8', '#9a58c8'], ['#ff8a5a', '#f06a3a'], ['#ff9ac0', '#f27aa8'], ['#8ab4ff', '#6a94f0']]
        const drifts = high ? 34 : 18
        for (let drift = 0; drift < drifts; drift += 1) {
            const cx = (random() - 0.5) * 26
            const cz = -3 - random() * 26
            const [a, b] = pick(random, species)
            for (let index = 0; index < (high ? 26 : 14); index += 1) {
                const x = cx + (random() - 0.5) * 3.2
                const z = cz + (random() - 0.5) * 3.2
                if (onPath(x, z, 0.3) || x < -13.4 || (z > -1.6 && Math.abs(x) < 2)) continue
                const h = 0.32 + random() * 0.4
                stemItems.push({ position: [x, h / 2, z], rotation: [(random() - 0.5) * 0.2, 0, (random() - 0.5) * 0.2], scale: [1, h, 1] })
                bloomItems.push({ position: [x, h, z], rotation: [-Math.PI / 2 + (random() - 0.5) * 0.9, 0, random() * 6], scale: 0.1 + random() * 0.07,
                    color: random() < 0.5 ? a : b })
            }
        }
        // A bed of flowers before the shrine.
        const [sx, , sz] = theme.screen.position
        for (let index = 0; index < (high ? 110 : 60); index += 1) {
            const x = sx + (random() - 0.5) * (theme.screen.width + 2.4)
            const z = sz + 0.7 + random() * 1.5
            const h = 0.1 + random() * 0.2
            stemItems.push({ position: [x, h / 2, z], scale: [1, h, 1] })
            bloomItems.push({ position: [x, h, z], rotation: [-Math.PI / 2 + (random() - 0.5) * 0.7, 0, random() * 6], scale: 0.09 + random() * 0.06,
                color: pick(random, species)[0] })
        }
        // Mushrooms in clusters by the logs, stump and trees.
        const shroomItems = []
        const shroomCaps = []
        const capColours = ['#c23a22', '#b87a3e', '#d8a050', '#a8582a', '#e8d8b8']
        const addShrooms = (x, z) => {
            const colour = pick(random, capColours)
            for (let index = 0; index < 3 + Math.floor(random() * 4); index += 1) {
                const px = x + (random() - 0.5) * 0.6
                const pz = z + (random() - 0.5) * 0.6
                const s = 0.7 + random() * 0.9
                const tilt = [(random() - 0.5) * 0.3, 0, (random() - 0.5) * 0.3]
                shroomItems.push({ position: [px, 0, pz], rotation: tilt, scale: s })
                shroomCaps.push({ position: [px, 0.13 * s, pz], rotation: tilt, scale: [s, s * 0.62, s], color: colour })
            }
        }
        for (const { position: [x, , z], size: [w], rotationY } of logs) for (let index = 0; index < 3; index += 1) {
            const along = (random() - 0.5) * w * 0.8
            const side = random() < 0.5 ? -0.6 : 0.6
            addShrooms(x + Math.cos(rotationY) * along + Math.sin(rotationY) * side, z - Math.sin(rotationY) * along + Math.cos(rotationY) * side)
        }
        for (const [x, , z] of trees) if (random() < 0.6) addShrooms(x + (random() < 0.5 ? -0.9 : 0.9), z + (random() - 0.5) * 1.4)
        // Pebbles along the path edges.
        const pebbleItems = []
        for (let index = 0; index < (high ? 110 : 50); index += 1) {
            const z = -0.5 - random() * 30
            const side = random() < 0.5 ? -1 : 1
            const x = pathX(z) + side * (pathWidth(z) / 2 - 0.2 + random() * 1.4)
            if (z > -1.4 && Math.abs(x) < 1.6) continue
            const s = 0.04 + random() * random() * 0.18
            pebbleItems.push({ position: [x, s * 0.2, z], rotation: [0, random() * 6, 0], scale: [s * (1 + random() * 0.6), s * 0.8, s] })
        }
        return { fern: merge(fronds), ferns: fernItems, litter: litterItems, blooms: bloomItems, stems: stemItems, caps: shroomCaps, pebbles: pebbleItems, shrooms: shroomItems }
    }, [theme, high])
    const geometries = useMemo(() => ({
        litter: new THREE.PlaneGeometry(1, 1),
        bloom: new THREE.PlaneGeometry(1, 1),
        stem: new THREE.CylinderGeometry(0.006, 0.009, 1, 4, 1, true),
        shroomStem: new THREE.CylinderGeometry(0.022, 0.032, 0.14, 8, 1).translate(0, 0.07, 0),
        cap: new THREE.SphereGeometry(0.075, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2),
        pebble: rockGeometry(61, 1, 1, 0.6),
    }), [])
    useShaderTime([MATERIALS.fern])
    return <group>
        <Instances geometry={fern} material={MATERIALS.fern} items={ferns} />
        <Instances geometry={geometries.litter} material={MATERIALS.litter} items={litter} />
        <Instances geometry={geometries.stem} material={MATERIALS.stem} items={stems} />
        <Instances geometry={geometries.bloom} material={MATERIALS.bloom} items={blooms} />
        <Instances geometry={geometries.shroomStem} material={MATERIALS.capStem} items={shrooms} />
        <Instances geometry={geometries.cap} material={MATERIALS.cap} items={caps} />
        <Instances geometry={geometries.pebble} material={MATERIALS.pebble} items={pebbles} />
    </group>
}

// ------------------------------------------------------------------ rocks

// Mossy boulders: the room's rock obstacles, each a cluster, plus stones
// along the stream banks. One merged mesh, moss painted on the tops.
function Rocks({ theme }) {
    const geometry = useMemo(() => {
        const random = seeded(606)
        const parts = []
        const mossTop = (color, point, normal) => {
            const moss = THREE.MathUtils.smoothstep(normal.y, 0.25, 0.75) * (0.7 + 0.3 * Math.sin(point.x * 5 + point.z * 4))
            color.lerp(MOSS, THREE.MathUtils.clamp(moss, 0, 0.9))
        }
        const rocks = theme.obstacles.filter(obstacle => obstacle.size[0] > 1.2 && obstacle.size[0] < 3 && obstacle.size[2] < 3 && obstacle.shade !== false)
        rocks.forEach(({ position: [x, , z], size: [w, , d], rotationY }, index) => {
            parts.push(part(rockGeometry(30 + index, 1, 3), compose([x, 0.15, z], [0, rotationY, 0], [w * 0.55, 0.95, d * 0.6]), '#d8d4c8', mossTop))
            for (let extra = 0; extra < 2; extra += 1) {
                const a = random() * Math.PI * 2
                const s = 0.3 + random() * 0.25
                parts.push(part(rockGeometry(40 + index * 3 + extra, 1, 2), compose([x + Math.cos(a) * w * 0.55, 0.05, z + Math.sin(a) * d * 0.55], [0, random() * 6, 0], [s * 1.2, s, s]),
                    '#d8d4c8', mossTop))
            }
        })
        // Stones along the stream banks.
        for (let index = 0; index < 22; index += 1) {
            const side = index % 2 ? -1 : 1
            const s = 0.25 + random() * 0.4
            parts.push(part(rockGeometry(70 + index, 1, 2), compose([-15.2 + side * (1.25 + random() * 0.3), 0, 2 - index * 2 - random()], [0, random() * 6, 0], [s * 1.4, s * 0.8, s]),
                '#c8c4b8', mossTop))
        }
        return merge(parts)
    }, [theme])
    return <mesh geometry={geometry} material={MATERIALS.rock} />
}

// ----------------------------------------------------------------- stream

const WATER = /* glsl */`
uniform float time; uniform vec3 sunColour; uniform vec3 skyColour; uniform vec3 deepColour; uniform vec4 ripples[8];
varying vec2 vUv; varying vec3 vWorld;
${GLSL_NOISE}
void main() {
    vec3 view = normalize(cameraPosition - vWorld);
    float fresnel = pow(1.0 - clamp(view.y, 0.0, 1.0), 3.0);
    vec2 flow = vec2(vWorld.x * 1.6, vWorld.z * 0.5 + time * 0.8);
    float body = kitFbm(vec3(flow, time * 0.25));
    float streaks = smoothstep(0.5, 0.85, kitNoise(vec3(vWorld.x * 2.6, vWorld.z * 0.3 + time * 1.1, time * 0.2)));
    float sparkle = pow(kitNoise(vec3(vWorld.x * 7.0, vWorld.z * 3.0 + time * 2.2, time * 0.8)), 26.0);
    vec3 colour = mix(deepColour, deepColour * 2.2 + vec3(0.012, 0.02, 0.008), body);
    // Mostly the dark canopy mirrored, with sky where the leaves part.
    float gaps = smoothstep(0.55, 0.8, kitNoise(vec3(vWorld.xz * 0.35, 0.0)));
    vec3 mirrored = mix(vec3(0.012, 0.018, 0.01), skyColour, gaps * 0.45);
    colour = mix(colour, mirrored, clamp(0.2 + fresnel * 0.45 + streaks * 0.1, 0.0, 0.65));
    colour += sunColour * sparkle * 2.5;
    float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
    float foam = (1.0 - edge) * smoothstep(0.45, 0.75, kitNoise(vec3(vWorld.xz * 6.0 + vec2(0.0, time * 1.5), time)));
    colour = mix(colour, vec3(0.4, 0.38, 0.32), foam * 0.3);
    // Rings spreading where a skipped stone touched, carried off downstream.
    float ring = 0.0;
    for (int i = 0; i < 8; i++) {
        float age = time - ripples[i].z;
        if (age < 0.0 || age > 2.2) continue;
        vec2 centre = ripples[i].xy - vec2(0.0, age * 0.3);
        float d = length(vWorld.xz - centre) - (0.04 + age * 0.6);
        ring += ripples[i].w * (exp(-d * d * 900.0) + 0.5 * exp(-(d + 0.12) * (d + 0.12) * 900.0)) * (1.0 - age / 2.2);
    }
    colour += vec3(0.75, 0.68, 0.5) * ring * 0.55;
    gl_FragColor = vec4(colour, 0.82 + 0.16 * edge);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`

function Stream({ quality, ripples }) {
    const water = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, sunColour: { value: new THREE.Color('#ffd590') }, skyColour: { value: new THREE.Color('#8a7a56') },
            deepColour: { value: new THREE.Color('#08120e') }, ripples: { value: ripples } },
        vertexShader: 'varying vec2 vUv; varying vec3 vWorld; void main(){ vUv = uv; vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: WATER, transparent: true, fog: false,
    }), [ripples])
    useTime([water])
    const stones = useMemo(() => {
        const random = seeded(19)
        return Array.from({ length: quality === 'high' ? 80 : 34 }, () => {
            const s = 0.12 + random() * 0.3
            return { position: [-15.2 + (random() - 0.5) * 2.8, 0.0, 2 - random() * 44], rotation: [0, random() * 6, 0], scale: [s * 1.3, s * 0.7, s] }
        })
    }, [quality])
    const stone = useMemo(() => rockGeometry(5, 1, 2), [])
    const bed = useMemo(() => new THREE.MeshStandardMaterial({ map: paintedTexture('forest-streambed', 512, (context, size, random) => speckle(context, size, random, {
        base: '#3a3a2a', flecks: ['#5a5844', '#2a2a1e', '#6a6650', '#48463a'], blotches: [['rgba(90,86,70,0.5)', 40, 30], ['rgba(20,24,16,0.5)', 20, 40]], count: 12000, flecksSize: [1, 4],
    }), { repeat: [1, 14] }), roughness: 0.4 }), [])
    const banks = useMemo(() => new THREE.MeshStandardMaterial({ map: paintedTexture('forest-mud', 512, (context, size, random) => speckle(context, size, random, {
        base: '#3a3020', flecks: ['#2a2216', '#4a3e2a', '#5a5030', '#3e4a22'], blotches: [['rgba(60,80,30,0.25)', 24, 50], ['rgba(20,16,10,0.25)', 24, 40]], count: 9000,
    }), { repeat: [1, 10] }), roughness: 0.55 }), [])
    return <group>
        <mesh material={bed} position={[-15.2, -0.12, -19]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[2.8, 46]} /></mesh>
        {[-1, 1].map(side => <mesh key={side} material={banks} position={[-15.2 + side * 1.45, 0.006, -19]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.7, 46]} />
        </mesh>)}
        <mesh material={water} position={[-15.2, 0.03, -19]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[2.9, 46, 1, 1]} /></mesh>
        <Instances geometry={stone} material={MATERIALS.pebble} items={stones} />
    </group>
}

// ----------------------------------------------------------------- shrine

// The photo hangs in a timber frame between two log posts under a little
// shingled roof, with lanterns hung from the beam.
function Shrine({ screen, photo, portal }) {
    const [x, y, z] = screen.position
    const { width, height } = screen
    const postX = width / 2 + 0.5
    const top = y + height / 2
    const beamY = top + 0.55
    const posts = useMemo(() => {
        const random = seeded(808)
        const parts = [-1, 1].map(side => part(trunkGeometry(random, 0.2, beamY + 0.35, [0, 0], 10, 4), compose([x + side * postX, 0, z - 0.12]), '#d0c0a8', mossy(1.2, 0.2)))
        parts.push(part(new THREE.CylinderGeometry(0.17, 0.19, postX * 2 + 1.4, 10, 2, true).rotateZ(Math.PI / 2), compose([x, beamY, z - 0.12]), '#d0c0a8', mossy(0, 0.6)))
        return merge(parts)
    }, [x, z, postX, beamY])
    const roofWidth = postX * 2 + 1.5
    const frame = 0.26
    return <group>
        <mesh geometry={posts} material={MATERIALS.bark} />
        {/* Shingled roof, two pitches meeting over the beam. */}
        {[-1, 1].map(side => <mesh key={side} material={MATERIALS.shingles} position={[x, beamY + 0.5, z - 0.12 + side * 0.55]} rotation={[side * -0.75 - Math.PI / 2, 0, 0]}>
            <planeGeometry args={[roofWidth, 1.45]} />
        </mesh>)}
        <mesh material={MATERIALS.planks} position={[x, beamY + 0.98, z - 0.12]}><boxGeometry args={[roofWidth + 0.1, 0.12, 0.2]} /></mesh>
        <group position={[x, y, z]}>
            <mesh material={MATERIALS.planks} position={[0, 0, -0.12]}><boxGeometry args={[width + 0.3, height + 0.3, 0.1]} /></mesh>
            {[-1, 1].map(side => <mesh key={`v${side}`} material={MATERIALS.planks} position={[side * (width / 2 + frame / 2), 0, 0]}>
                <boxGeometry args={[frame, height + frame * 2, 0.16]} />
            </mesh>)}
            {[-1, 1].map(side => <mesh key={`h${side}`} material={MATERIALS.planks} position={[0, side * (height / 2 + frame / 2), 0.01]}>
                <boxGeometry args={[width + frame * 2 + 0.12, frame, 0.18]} />
            </mesh>)}
            <PhotoScreen photo={photo} width={width} height={height} portal={portal} effect={{ brightness: 0.98 }} />
        </group>
        {/* Lanterns hung from the ends of the beam, outside the frame. */}
        {[-1, 1].map(side => <group key={side} position={[x + side * (postX + 0.55), beamY - 0.5, z + 0.05]}>
            <mesh position={[0, 0.3, 0]}><cylinderGeometry args={[0.008, 0.008, 0.5, 4]} /><meshStandardMaterial color="#2a2018" /></mesh>
            <mesh><boxGeometry args={[0.2, 0.28, 0.2]} /><meshBasicMaterial color="#ffb85a" toneMapped={false} /></mesh>
            {[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => <mesh key={`${a}${b}`} position={[a * 0.105, 0, b * 0.105]}>
                <boxGeometry args={[0.03, 0.32, 0.03]} /><meshStandardMaterial color="#2a2018" metalness={0.5} roughness={0.5} />
            </mesh>)}
            <mesh position={[0, -0.16, 0]}><boxGeometry args={[0.25, 0.04, 0.25]} /><meshStandardMaterial color="#2a2018" metalness={0.5} roughness={0.5} /></mesh>
            <mesh position={[0, 0.2, 0]} rotation={[0, Math.PI / 4, 0]}><coneGeometry args={[0.22, 0.14, 4]} /><meshStandardMaterial color="#2a2018" metalness={0.5} roughness={0.5} /></mesh>
            <Glow color="#ffb860" size={1.8} opacity={0.55} />
        </group>)}
        {/* The photo's warmth, behind the frame so it never veils the print. */}
        <Glow position={[x, y, z - 0.4]} color={photo?.tint ?? '#ffe0b0'} size={Math.max(width, height) * 1.8} opacity={0.16} />
    </group>
}

// ------------------------------------------------------------ furniture

// Several boxes as one mesh (they share the plank material).
function boxes(list) {
    return mergeGeometries(list.map(([w, h, d, position, rotation = [0, 0, 0]]) => {
        const geometry = new THREE.BoxGeometry(w, h, d).toNonIndexed()
        geometry.applyMatrix4(compose(position, rotation))
        return geometry
    }), false)
}

// A carved wooden sign: pale letters cut into stained planks.
const signFace = (key, text, arrow) => signTexture(`forest-sign-${key}`, 512, 128, (context, width, height) => {
    context.fillStyle = '#7a5a3a'
    context.fillRect(0, 0, width, height)
    for (let y = 6; y < height; y += 9) {
        context.fillStyle = y % 2 ? 'rgba(50,32,18,0.35)' : 'rgba(150,116,80,0.3)'
        context.fillRect(0, y, width, 2)
    }
    context.fillStyle = '#efe0c0'
    context.font = '600 56px Georgia, serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(arrow < 0 ? `← ${text}` : arrow > 0 ? `${text} →` : text, width / 2, height / 2 + 4)
})

// A bench beside the path, a birdhouse on a pole at its end, and a
// signpost by the entrance.
function Furniture({ theme }) {
    const bench = theme.obstacles.find(obstacle => obstacle.size[0] === 0.7 && obstacle.size[2] === 1.9)
    const post = theme.obstacles.find(obstacle => obstacle.size[0] === 0.4 && obstacle.size[2] === 0.4)
    const geometry = useMemo(() => {
        const list = []
        if (bench) {
            const [x, , z] = bench.position
            for (const dz of [-0.75, 0.75]) list.push([0.08, 0.45, 0.08, [x - 0.15, 0.225, z + dz]], [0.08, 0.95, 0.08, [x + 0.2, 0.475, z + dz], [0, 0, -0.12]],
                [0.5, 0.06, 0.08, [x, 0.33, z + dz]])
            for (const dx of [-0.18, 0, 0.18]) list.push([0.16, 0.05, 1.9, [x + dx - 0.02, 0.47, z]])
            for (const y of [0.68, 0.86]) list.push([0.04, 0.13, 1.9, [x + 0.22 + (y - 0.47) * 0.12, y, z], [0, 0, -0.12]])
            // The birdhouse pole and box at the bench's far end.
            list.push([0.08, 2.3, 0.08, [x + 0.28, 1.15, z - 0.85]], [0.3, 0.34, 0.28, [x + 0.28, 2.42, z - 0.85]], [0.04, 0.04, 0.14, [x + 0.12, 2.32, z - 0.85], [0, Math.PI / 2, 0]])
        }
        if (post) {
            const [x, , z] = post.position
            list.push([0.12, 1.6, 0.12, [x, 0.8, z]])
            list.push([0.92, 0.2, 0.05, [x + 0.38, 1.38, z], [0, 0.18, 0]], [0.92, 0.2, 0.05, [x - 0.38, 1.1, z], [0, -0.22, 0]])
        }
        return list.length ? boxes(list) : null
    }, [bench, post])
    const roof = useMemo(() => bench && mergeGeometries([-1, 1].map(side => {
        const plane = new THREE.BoxGeometry(0.38, 0.03, 0.24).toNonIndexed()
        plane.applyMatrix4(compose([bench.position[0] + 0.28, 2.66, bench.position[2] - 0.85 + side * 0.1], [side * 0.6, 0, 0]))
        return plane
    }), false), [bench])
    const signs = useMemo(() => [signFace('shrine', 'SHRINE', 1), signFace('stream', 'STREAM', -1), signFace('glade', 'FIREFLY GLADE', 0), signFace('path', 'STAY ON THE PATH', 0)], [])
    return <group>
        {geometry && <mesh geometry={geometry} material={MATERIALS.planks} />}
        {roof && <mesh geometry={roof} material={MATERIALS.shingles} />}
        {bench && <mesh position={[bench.position[0] + 0.115, 2.44, bench.position[2] - 0.85]} rotation={[0, -Math.PI / 2, 0]}>
            <circleGeometry args={[0.045, 12]} /><meshBasicMaterial color="#120c08" />
        </mesh>}
        {post && [[0.38, 1.38, 0.18, 0], [-0.38, 1.1, -0.22, 1]].map(([dx, y, turn, index]) => <mesh key={index}
            position={[post.position[0] + dx + 0.03 * Math.sin(turn), y, post.position[2] + 0.03 * Math.cos(turn)]} rotation={[0, turn, 0]}>
            <planeGeometry args={[0.88, 0.18]} /><meshStandardMaterial map={signs[index]} roughness={0.9} />
        </mesh>)}
        {/* Their backs, read on the way out. */}
        {post && [[0.38, 1.38, 0.18, 2], [-0.38, 1.1, -0.22, 3]].map(([dx, y, turn, index]) => <mesh key={index}
            position={[post.position[0] + dx - 0.03 * Math.sin(turn), y, post.position[2] - 0.03 * Math.cos(turn)]} rotation={[0, turn + Math.PI, 0]}>
            <planeGeometry args={[0.88, 0.18]} /><meshStandardMaterial map={signs[index]} roughness={0.9} />
        </mesh>)}
    </group>
}

// Clover in low patches by the entrance and along the path's edges.
const cloverTexture = () => paintedTexture('forest-clover', 128, context => {
    context.clearRect(0, 0, 128, 128)
    context.translate(64, 64)
    for (let leaf = 0; leaf < 3; leaf += 1) {
        context.save()
        context.rotate(leaf * Math.PI * 2 / 3)
        context.fillStyle = '#5f8a34'
        context.beginPath()
        context.moveTo(0, 0)
        context.bezierCurveTo(-34, -20, -28, -58, 0, -44)
        context.bezierCurveTo(28, -58, 34, -20, 0, 0)
        context.fill()
        context.strokeStyle = 'rgba(210,230,170,0.55)'
        context.lineWidth = 3
        context.beginPath(); context.moveTo(-12, -30); context.lineTo(0, -22); context.lineTo(12, -30); context.stroke()
        context.restore()
    }
})

function Clover({ quality }) {
    const items = useMemo(() => {
        const random = seeded(717)
        const result = []
        const patches = [[-2.4, -2.2], [2.6, -2.6], [-3.4, -5.6], [3.2, -5.2], [1.9, -10.5], [-2.3, -12.5], [2.2, -16.5], [-2.1, -20], [2.4, -24.5]]
        const tints = ['#ffffff', '#e0f0c8', '#c8e0b0', '#f0f0d0']
        for (const [cx, cz] of patches) for (let index = 0; index < (quality === 'high' ? 90 : 40); index += 1) {
            const a = random() * Math.PI * 2
            const d = Math.sqrt(random()) * 1.1
            const x = cx + Math.cos(a) * d * 1.3
            const z = cz + Math.sin(a) * d
            if (z > -1.4 && Math.abs(x) < 1.6) continue
            result.push({ position: [x, 0.03 + random() * 0.07, z], rotation: [-Math.PI / 2 + (random() - 0.5) * 0.6, 0, random() * 6],
                scale: 0.1 + random() * 0.08, color: pick(random, tints) })
        }
        return result
    }, [quality])
    const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1), [])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ map: cloverTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }), [])
    return <Instances geometry={geometry} material={material} items={items} />
}

// Butterflies wandering over the meadow, wings flapping. Walk up to one and
// it flutters off, up and away from you, and drifts back once you leave.
const wingTexture = () => paintedTexture('forest-wing', 128, context => {
    context.clearRect(0, 0, 128, 128)
    context.fillStyle = '#1a120c'
    context.beginPath(); context.ellipse(54, 40, 54, 38, -0.35, 0, Math.PI * 2); context.fill()
    context.beginPath(); context.ellipse(40, 92, 38, 30, 0.4, 0, Math.PI * 2); context.fill()
    context.fillStyle = '#ffffff'
    context.beginPath(); context.ellipse(52, 42, 46, 30, -0.35, 0, Math.PI * 2); context.fill()
    context.beginPath(); context.ellipse(38, 90, 30, 23, 0.4, 0, Math.PI * 2); context.fill()
    context.strokeStyle = 'rgba(26,18,12,0.7)'
    context.lineWidth = 2
    for (const [x, y] of [[96, 20], [100, 48], [80, 70], [60, 112], [24, 116]]) { context.beginPath(); context.moveTo(2, 64); context.lineTo(x, y); context.stroke() }
    context.fillStyle = '#ffffff'
    for (const [x, y] of [[92, 22], [100, 36], [70, 110]]) { context.beginPath(); context.arc(x, y, 4, 0, Math.PI * 2); context.fill() }
})

function Butterflies({ quality }) {
    const count = quality === 'high' ? 10 : 5
    const mesh = useRef(null)
    const flights = useMemo(() => {
        const random = seeded(828)
        return Array.from({ length: count }, () => {
            const side = random() < 0.5 ? -1 : 1
            return { center: [side * (3 + random() * 7), -4 - random() * 22], phase: random() * 20, speed: 0.7 + random() * 0.5,
                color: pick(random, ['#ff9a2a', '#ffffff', '#ffe26a', '#8ab8ff', '#ffb0d0']) }
        })
    }, [count])
    const geometry = useMemo(() => new THREE.PlaneGeometry(0.11, 0.11).translate(0.055, 0, 0), [])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ map: wingTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }), [])
    useLayoutEffect(() => {
        const target = mesh.current
        if (!target) return
        const color = new THREE.Color()
        flights.forEach((flight, index) => {
            color.set(flight.color)
            target.setColorAt(index * 2, color)
            target.setColorAt(index * 2 + 1, color)
        })
        target.instanceColor.needsUpdate = true
    }, [flights])
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), wing: new THREE.Matrix4(), flat: new THREE.Matrix4().makeRotationX(-Math.PI / 2),
        turn: new THREE.Matrix4(), flap: new THREE.Matrix4(), flip: new THREE.Matrix4(),
        startled: flights.map(() => ({ fright: 0, away: [0, 0], wing: 0 })) }), [flights])
    useFrame(({ clock, camera }, delta) => {
        const target = mesh.current
        if (!target) return
        const dt = Math.min(delta, 0.05)
        const { matrix, wing, flat, turn, flap, flip, startled } = work
        flights.forEach((flight, index) => {
            const t = clock.elapsedTime * flight.speed + flight.phase
            let x = flight.center[0] + Math.sin(t * 0.5) * 1.8 + Math.sin(t * 1.7) * 0.3
            let z = flight.center[1] + Math.cos(t * 0.37) * 1.8
            let y = 0.8 + 0.35 * Math.sin(t * 1.3) + 0.12 * Math.sin(t * 5.1)
            // Startled by a visitor near its usual path: fright rises fast and
            // ebbs slowly, and the flight is pushed up and away from them.
            const scare = startled[index]
            const dx = x - camera.position.x
            const dz = z - camera.position.z
            const near = Math.hypot(dx, dz)
            scare.fright = near < 2.1 ? Math.min(1, scare.fright + dt * 2.5) : Math.max(0, scare.fright - dt * 0.35)
            if (near < 2.1 && near > 0.01) {
                const blend = Math.min(1, dt * 4)
                scare.away[0] += (dx / near - scare.away[0]) * blend
                scare.away[1] += (dz / near - scare.away[1]) * blend
            }
            const push = scare.fright * scare.fright * (3 - 2 * scare.fright)
            x += scare.away[0] * push * 2.4
            z += scare.away[1] * push * 2.4
            y += push * 1.4
            scare.wing += dt * (13 + 14 * push)
            const yaw = Math.atan2(Math.cos(t * 0.5) * 0.9 + Math.cos(t * 1.7) * 0.5, -Math.sin(t * 0.37) * 0.67)
            const beat = 0.15 + 1.0 * Math.abs(Math.sin(scare.wing + flight.phase))
            for (const side of [1, -1]) {
                matrix.makeTranslation(x, y, z).multiply(turn.makeRotationY(yaw)).multiply(flap.makeRotationZ(side * beat))
                    .multiply(flip.makeScale(side, 1, 1)).multiply(wing.copy(flat))
                target.setMatrixAt(index * 2 + (side > 0 ? 0 : 1), matrix)
            }
        })
        target.instanceMatrix.needsUpdate = true
    })
    return <instancedMesh ref={mesh} args={[geometry, material, count * 2]} frustumCulled={false} />
}

// --------------------------------------------------------------- the rest

// The dirt path: a ribbon whose ragged, soft edges are baked into vertex
// alpha. (An alpha map stretched along the path bled its edge into the
// middle at a distance, showing the dark ground through as a stripe.)
function Path() {
    const geometry = useMemo(() => {
        const positions = []
        const uvs = []
        const normals = []
        const colors = []
        const indices = []
        const across = 20
        let along = 0
        let previous = null
        let rows = 0
        for (let z = 0.8; z >= -31; z -= 0.3) {
            const cx = pathX(z)
            const width = pathWidth(z) + 0.6
            if (previous) along += Math.hypot(cx - previous[0], z - previous[1])
            previous = [cx, z]
            const left = 0.12 + 0.05 * Math.sin(z * 1.7 + 0.4) + 0.03 * Math.sin(z * 4.3 + 2) + 0.015 * Math.sin(z * 9.1)
            const right = 0.12 + 0.05 * Math.sin(z * 1.3 + 2.1) + 0.03 * Math.sin(z * 3.7 + 0.7) + 0.015 * Math.sin(z * 8.3 + 1)
            for (let column = 0; column <= across; column += 1) {
                const u = column / across
                positions.push(cx + (u - 0.5) * width, 0.012, z)
                uvs.push(u, along)
                normals.push(0, 1, 0)
                const edge = Math.min(u - left, 1 - right - u)
                colors.push(1, 1, 1, THREE.MathUtils.smoothstep(edge, -0.05, 0.09))
            }
            rows += 1
        }
        for (let row = 0; row < rows - 1; row += 1) for (let column = 0; column < across; column += 1) {
            const a = row * (across + 1) + column
            const b = a + 1
            const c = a + across + 1
            const d = c + 1
            indices.push(a, b, c, b, d, c)
        }
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        result.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
        result.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
        result.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4))
        result.setIndex(indices)
        return result
    }, [])
    // Fully rough, so it never mirrors the environment.
    const material = useMemo(() => {
        const { normalMap } = reliefMaps(pathTexture(), { strength: 2, roughness: [1, 1] })
        return new THREE.MeshStandardMaterial({ map: pathTexture(), vertexColors: true, transparent: true, depthWrite: false, normalMap, roughness: 1 })
    }, [])
    return <mesh geometry={geometry} material={material} />
}

// Distant forest: silhouettes wrapped round the clearing, softened by haze.
function Treeline() {
    const near = useMemo(() => new THREE.MeshBasicMaterial({ map: treelineTexture('forest-treeline-near', 11, 0.08), alphaTest: 0.5, side: THREE.DoubleSide }), [])
    const far = useMemo(() => new THREE.MeshBasicMaterial({ map: treelineTexture('forest-treeline-far', 23, 0.3), alphaTest: 0.5, side: THREE.DoubleSide }), [])
    return <group position={[0, 0, -19]}>
        <mesh material={near} position={[0, 12, 0]}><cylinderGeometry args={[44, 44, 28, 72, 1, true]} /></mesh>
        <mesh material={far} position={[0, 16, 0]} rotation={[0, 1.3, 0]}><cylinderGeometry args={[58, 58, 36, 72, 1, true]} /></mesh>
    </group>
}

// Shafts of sun through gaps in the canopy, landing off the path so their
// bright feet never patch it. None crosses the view of the photo.
const SHAFTS = [[3.4, -11, 0.11], [-7.4, -17, 0.1], [5.2, -22, 0.1], [-9, -25, 0.09]]

// The canopy's colour through the year (multiplied into its leaves).
const FOLIAGE = { spring: '#e2ffd0', summer: '#ffffff', autumn: '#ffb070', winter: '#c8ccbc' }

export default function ForestTheme({ world, theme, photo, quality, visible }) {
    // What ForestLife moves: the breeze through the grass (and, from it, night).
    const ambience = useMemo(() => ({ gust: 0, front: -100, dir: 1, night: 0 }), [])
    // Groups round the parts the time of day restyles (read in ForestLife's frames).
    const skyRef = useRef(null)
    const sunRef = useRef(null)
    const firefliesRef = useRef(null)
    const dustRef = useRef(null)
    const treelineRef = useRef(null)
    const streamRef = useRef(null)
    const leavesRef = useRef(null)
    const season = useSeason()
    useLayoutEffect(() => {
        MATERIALS.leaves.color.set(FOLIAGE[season.season] ?? '#ffffff')
        MATERIALS.fern.color.set(season.season === 'autumn' ? '#ffd090' : season.season === 'winter' ? '#d0d4c4' : '#ffffff')
    }, [season])
    // Where skipped stones touched the stream, for the water's rings.
    const ripples = useMemo(() => Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -100, 0)), [])
    const bench = theme.obstacles.find(obstacle => obstacle.size[0] === 0.7 && obstacle.size[2] === 1.9)
    const ground = useMemo(() => new THREE.MeshStandardMaterial({ map: floorTexture(), ...reliefMaps(floorTexture(), { strength: 1.6, roughness: [1, 0.93] }) }), [])
    const shafts = quality === 'high' ? SHAFTS : SHAFTS.slice(0, 2)
    return <group>
        <group ref={skyRef}><SkyDome top="#4f7fc0" bottom="#f4c088" horizon="#ffd6a0" sun={SUN} sunColor="#ffd28a" moon={MOON} /></group>
        <mesh material={ground} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -19]}><planeGeometry args={[200, 200]} /></mesh>
        <group ref={treelineRef}><Treeline /></group>
        <Path />
        <Grass quality={quality} ambience={ambience} />
        <Forest theme={theme} quality={quality} />
        <GroundCover theme={theme} quality={quality} />
        <Rocks theme={theme} />
        <Furniture theme={theme} />
        <Clover quality={quality} />
        <Butterflies quality={quality} />
        <group ref={streamRef}><Stream quality={quality} ripples={ripples} /></group>
        <Shrine screen={world.screen} photo={photo} portal={world.print} />
        <ShrineBell screen={world.screen} scope={world} active={visible} />
        {bench && <Birdhouse bench={bench} scope={world} active={visible} />}
        <StoneSkipping scope={world} active={visible} ripples={ripples} />
        <StreamSound active={visible} />
        <group ref={sunRef}>
            {shafts.map(([x, z, opacity]) => <LightBeam key={`${x}${z}`} from={[x + SHAFT.x * 19, SHAFT.y * 19, z + SHAFT.z * 19]} to={[x, 0, z]}
                radiusFrom={0.7} radiusTo={2.1} color="#ffd9a0" opacity={opacity} />)}
            {/* The sun's glare low between the trunks on the right. */}
            <Glow position={[SUN[0] * 60, 6 + SUN[1] * 60, -19 + SUN[2] * 60]} color="#ffc070" size={34} opacity={0.32} softness={2.2} />
        </group>
        <group ref={dustRef}>
            <Particles kind="dust" count={quality === 'high' ? 520 : 180} low={[-14, 0.3, -34]} high={[14, 7, -2]} size={0.035} speed={0.3}
                color="#ffe3a8" opacity={0.7} seed={21} />
        </group>
        <group ref={firefliesRef}>
            <Particles kind="firefly" count={quality === 'high' ? 110 : 44} low={[-14, 0.3, -34]} high={[14, 2.6, -4]} size={0.11} speed={0.55}
                color="#e8ff7a" colorB="#ffd86a" seed={22} />
        </group>
        <group ref={leavesRef}>
            <Particles kind="petal" count={quality === 'high' ? 70 : 28} low={[-12, 0.1, -32]} high={[12, 9, -3]} size={0.12} speed={0.25}
                color="#d8a040" colorB="#a8b04a" additive={false} seed={23} />
        </group>
        <ForestLife world={world} visible={visible} quality={quality} skyRef={skyRef} sunRef={sunRef} firefliesRef={firefliesRef} dustRef={dustRef}
            treelineRef={treelineRef} streamRef={streamRef} leavesRef={leavesRef} ambience={ambience} />
    </group>
}
