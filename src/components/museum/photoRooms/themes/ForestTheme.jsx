/* eslint-disable react-hooks/immutability -- Shader uniforms are animated in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { prebuilt, prebuildWhenIdle, likelyRoomQuality } from './roomPrebuild'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { boughTexture, firGeometry, leafyGeometry } from './treeCards'
import { FOREST_AIR, crownTexture, leafBall, meadowTexture, meadowTuft, stemTexture, windyFoliage } from './forestFoliage'
import { FallingLeaves, Fireflies, GroundMist } from './ForestAir'
import { WinterGround } from './WinterGround'
import { SeasonScene } from './SeasonScene'
import { forestSeason, prebuildSeason } from './seasonRooms'
import { forestWinter } from './forestDrifts'
import { GLSL_NOISE, Glow, InstanceColors, SkyDome, paintedTexture, reliefMaps, rockGeometry, stoneSurface, seeded, speckle, useTime } from '../kit'
import { Birdhouse, ShrineBell, StoneSkipping, StreamSound } from './ForestProps'
import { ForestAxe, ForestBench, ForestFootbridge, ForestShrine, ForestSignpost, shrineGeometry } from './ForestSet'
import { BARK_TILE, MOSS, SUN_SIDE, barkUV, birdhouseAt, mossy, trunkGeometry } from './forestShapes'
import { asset, compose, craggy, inFootprint, merge, part, pick, taperedTube, underside } from './forestZenGeometry'
import { ForestLife } from './ForestLife'
import { SEASON, crownFor, dressedBough, dye, paleTexture, seasonKey, snowLaden } from './forestSeasons'
import { detailed } from './roomSurfaces'
import { useSeason } from './roomAmbience'
import { Motes } from './Motes'
import { Shaft } from './Shaft'
import { Instances } from './Placed'
import { SettleShaders } from './SettleShaders'
import { Afterglow } from './Afterglow'

// Firefly Glade: a clearing in an old forest at golden hour. A dirt path
// winds between mossy oaks to the photo, hung in a little timber shrine at
// the far side of the meadow. Low sun pours through the canopy in shafts.

const SUN = [0.55, 0.16, -0.82]
// Where the shafts of light come from (steeper than the sun, for the look).
const SHAFT = new THREE.Vector3(0.45, 0.75, -0.48).normalize()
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

const UP = new THREE.Vector3(0, 1, 0)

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


// Plain geometries merged into one (no vertex colours).
const mergeParts = list => mergeGeometries(list.map(item => {
    const flat = item.index ? item.toNonIndexed() : item
    if (flat !== item) item.dispose()
    return flat
}), false)

// -------------------------------------------------------------- textures

// Forest floor: soil, moss and last year's leaves, with twigs.
const floorTexture = () => paintedTexture(`forest-floor-${seasonKey()}`, 1024, (context, size, random) => {
    speckle(context, size, random, {
        ...(SEASON.snow
            ? { base: '#b6c6dc', flecks: ['#cddaec', '#a2b2c8', '#e2ecf8', '#8e98a6', '#d4e0f0'], blotches: [['rgba(222,234,252,0.35)', 60, 140], ['rgba(110,108,100,0.16)', 40, 90]] }
            : { base: '#3b3a22', flecks: ['#4a5a2a', '#2e2c18', '#5b6a30', '#6b5d36', '#3a2e1c', '#7a6a40'],
                blotches: [['rgba(78,104,40,0.2)', 60, 140], ['rgba(36,28,16,0.18)', 50, 110], ['rgba(120,96,52,0.14)', 40, 100]] }),
        count: 26000, flecksSize: [0.8, 2.8],
    })
    const leaves = SEASON.leaves ? ['#c8781e', '#d8982a', '#a8441a', '#e0b03a', '#8a5a24', '#b8321a', '#6b4a22'] : ['#7a5a2c', '#8c6a32', '#5e4424', '#9a7a3c', '#6b6a32', '#4c3a20', '#a5803e']
    for (let index = 0; index < (SEASON.leaves ? 2600 : SEASON.snow ? 260 : 1500); index += 1) {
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
const pathTexture = () => paintedTexture(`forest-path-${SEASON.snow ? 'snow' : 'dirt'}`, 512, (context, size, random) => {
    speckle(context, size, random, {
        // In winter: snow trodden into the dirt.
        ...(SEASON.snow ? { base: '#aebccf', flecks: ['#cad8ea', '#dfeaf8', '#968f8a', '#bccadc', '#84786c'] } : { base: '#82684a', flecks: ['#6d553a', '#9a8060', '#5a4430', '#a89070', '#74603e'] }),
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
    for (let index = 0; index < (SEASON.snow ? 14 : 120); index += 1) {
        const x = random() * size
        const y = random() * size
        const length = 10 + random() * 10
        const angle = random() * Math.PI * 2
        const colour = pick(random, leaves)
        wrapped(context, size, x, y, 20, () => { context.rotate(angle); context.fillStyle = colour; leafShape(context, length, length * 0.3) })
    }
}, { repeat: [1, 1 / 2.4] })

// Bark: long corky ridges that split and join up the trunk, each cracked across
// into plates, over dark furrows, with grey weathering and lichen.
const barkTexture = () => paintedTexture('forest-bark-7', 512, (context, size, random) => {
    context.fillStyle = '#51443a'
    context.fillRect(0, 0, size, size)
    const columns = 11
    const step = size / columns
    // Each ridge wanders on the same slow waves as its neighbours, so furrows stay open between them.
    const drift = (column, y) => Math.sin(y / size * Math.PI * 2 + column * 1.9) * 7 + Math.sin(y / size * Math.PI * 4 + column * 0.8) * 4.5 + Math.sin(y / size * Math.PI * 10 + column * 2.7) * 1.8
    for (const pass of [0, 1]) for (let column = 0; column < columns; column += 1) {
        let y = random() * 60
        const end = y + size
        while (y < end - 14) {
            const h = Math.min(end - y, 26 + random() * 74)
            const w = step * (0.7 + random() * 0.5) * (pass ? 0.72 : 1)
            const tone = (pass ? 122 : 100) + random() * 34
            const skew = (random() - 0.5) * 6
            const cx = (column + 0.5) * step
            const jag = Array.from({ length: 9 }, () => (random() - 0.5) * 4.5)
            const plate = (dx, dy, grow) => {
                context.beginPath()
                for (let k = 0; k <= 8; k += 1) {
                    const t = k / 8
                    const pinch = Math.sin(Math.PI * Math.min(0.94, Math.max(0.06, t))) ** 0.32
                    context.lineTo(cx + drift(column, y + t * h) - (w / 2 + grow) * pinch + jag[k] + dx, y + t * h + dy + skew * 0.4)
                }
                for (let k = 8; k >= 0; k -= 1) {
                    const t = k / 8
                    const pinch = Math.sin(Math.PI * Math.min(0.94, Math.max(0.06, t))) ** 0.32
                    context.lineTo(cx + drift(column, y + t * h) + (w / 2 + grow) * pinch + jag[8 - k] + dx, y + t * h + dy - skew * 0.4)
                }
                context.closePath(); context.fill()
            }
            for (const oy of [0, -size]) for (const ox of [-size, 0, size]) {
                if ((column > 0 && ox > 0) || (column < columns - 1 && ox < 0)) continue
                context.save(); context.translate(ox, oy)
                context.fillStyle = 'rgba(24,18,13,0.42)'; plate(2.4, 3, 1.5)
                context.fillStyle = `rgb(${tone * 0.8},${tone * 0.69},${tone * 0.56})`; plate(0, 0, 0)
                context.fillStyle = `rgb(${tone},${tone * 0.88},${tone * 0.74})`; plate(-1.6, -1.8, -w * 0.13)
                context.restore()
            }
            y += h + 2.5
        }
    }
    // Fibre up the plates, cracks across them, and grit.
    for (let index = 0; index < 4200; index += 1) {
        const light = random() < 0.5
        context.fillStyle = light ? `rgba(206,186,156,${0.08 + random() * 0.18})` : `rgba(26,18,12,${0.14 + random() * 0.24})`
        context.fillRect(random() * size, random() * size, 1, 4 + random() * 20)
    }
    for (let index = 0; index < 340; index += 1) {
        const x = random() * size
        const y = random() * size
        context.strokeStyle = `rgba(24,16,10,${0.3 + random() * 0.4})`
        context.lineWidth = 0.7 + random() * 1.2
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + 7 + random() * 15, y + (random() - 0.5) * 6); context.stroke()
    }
    for (let index = 0; index < 90; index += 1) {
        const r = 2 + random() * 9
        const colour = pick(random, ['rgba(168,178,140,0.32)', 'rgba(118,138,72,0.36)', 'rgba(190,192,176,0.25)'])
        wrapped(context, size, random() * size, random() * size, 14, () => {
            for (let k = 0; k < 7; k += 1) { context.fillStyle = colour; context.beginPath(); context.arc(Math.cos(k * 2.4) * r * 0.6, Math.sin(k * 2.4) * r * 0.6, r * 0.42, 0, Math.PI * 2); context.fill() }
        })
    }
}, { repeat: [3, 1.6] })

// The cut face of a log, weathered: rings under a grey wash, radial checks
// opened by drying, a dark bark rim and green algae creeping in from it.
const logEndTexture = () => paintedTexture('forest-log-end-2', 256, (context, size, random) => {
    const c = size / 2
    context.fillStyle = '#2e2218'
    context.fillRect(0, 0, size, size)
    for (let r = c * 0.94; r > 2; r -= 2 + random() * 3) {
        const tone = 128 + random() * 26 + (1 - r / c) * 22
        context.fillStyle = r > c * 0.86 ? '#3e2e22' : `rgb(${tone},${tone * 0.8},${tone * 0.6})`
        context.beginPath(); context.arc(c + (random() - 0.5) * 2, c + (random() - 0.5) * 2, r, 0, Math.PI * 2); context.fill()
        context.strokeStyle = 'rgba(70,48,30,0.5)'
        context.lineWidth = 1
        context.stroke()
    }
    // Silvered by the weather, darker toward the rim.
    const wash = context.createRadialGradient(c, c, c * 0.1, c, c, c * 0.86)
    wash.addColorStop(0, 'rgba(150,146,134,0.35)')
    wash.addColorStop(0.8, 'rgba(110,104,92,0.4)')
    wash.addColorStop(1, 'rgba(50,46,30,0.6)')
    context.fillStyle = wash
    context.beginPath(); context.arc(c, c, c * 0.87, 0, Math.PI * 2); context.fill()
    for (let index = 0; index < 9; index += 1) {
        const angle = random() * Math.PI * 2
        const reach = c * (0.35 + random() * 0.5)
        context.strokeStyle = 'rgba(24,16,10,0.85)'
        context.lineWidth = 1 + random() * 2
        context.beginPath(); context.moveTo(c + Math.cos(angle) * c * 0.86, c + Math.sin(angle) * c * 0.86)
        context.lineTo(c + Math.cos(angle + 0.03) * (c * 0.86 - reach), c + Math.sin(angle + 0.03) * (c * 0.86 - reach)); context.stroke()
    }
    for (let index = 0; index < 160; index += 1) {
        const angle = random() * Math.PI * 2
        const r = c * (0.62 + 0.24 * Math.sqrt(random()))
        context.fillStyle = `rgba(${70 + random() * 30},${96 + random() * 30},40,${0.25 + random() * 0.35})`
        context.beginPath(); context.arc(c + Math.cos(angle) * r, c + Math.sin(angle) * r, 1.5 + random() * 4, 0, Math.PI * 2); context.fill()
    }
})

// One fern frond: a stem with paired leaflets, tapering to the tip (base at
// the bottom), each cut into little lobes and clear of its neighbours, so
// the frond still reads as a feather from across the glade.
const fernTexture = () => paintedTexture('forest-fern-3', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    const c = size / 2
    context.strokeStyle = '#6a7434'
    context.lineWidth = 7
    context.beginPath(); context.moveTo(c, size); context.lineTo(c, 8); context.stroke()
    const greens = [[121, 160, 62], [103, 146, 52], [138, 174, 74], [92, 132, 48]]
    for (let y = size - 40, row = 0; y > 10; row += 1) {
        const t = 1 - y / size
        const length = Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.92)) ** 0.8 * size * 0.46 + 5
        const half = 4 + length * 0.055
        for (const side of [-1, 1]) {
            const [r, g, b] = pick(random, greens)
            context.save()
            context.translate(c, y + (side > 0 ? half * 0.6 : 0))
            context.rotate(side > 0 ? -0.42 : Math.PI + 0.42)
            const leaflet = context.createLinearGradient(0, 0, length, 0)
            leaflet.addColorStop(0, `rgb(${r * 0.7},${g * 0.7},${b * 0.7})`)
            leaflet.addColorStop(0.6, `rgb(${r},${g},${b})`)
            leaflet.addColorStop(1, random() < 0.14 ? 'rgb(170,134,66)' : `rgb(${Math.min(255, r * 1.25)},${Math.min(255, g * 1.2)},${b * 1.1})`)
            context.fillStyle = leaflet
            context.beginPath(); context.moveTo(0, 0)
            const lobes = Math.max(3, Math.round(length / 14))
            for (const edge of [-1, 1]) for (let k = 0; k <= lobes * 2; k += 1) {
                const along = edge < 0 ? k / (lobes * 2) : 1 - k / (lobes * 2)
                const wide = half * (1 - along * along) ** 0.6 * (k % 2 ? 1.15 : 0.62)
                context.lineTo(along * length, edge * wide)
            }
            context.closePath(); context.fill()
            context.strokeStyle = 'rgba(214,232,150,0.5)'
            context.lineWidth = 1.2
            context.beginPath(); context.moveTo(1, 0); context.lineTo(length * 0.9, 0); context.stroke()
            context.restore()
        }
        y -= Math.max(6, half * 2.5)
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

// What the far wood is painted in through the year: its leaves (nearest the
// trees that stand in front of it), the mist between them, and its floor.
const FAR_WOOD = {
    spring: { leaves: ['#7fae38', '#94c044', '#6a9a34', '#f2a9c6', '#a8cf58'], mist: [196, 206, 160], floor: '#3a4a20' },
    summer: { leaves: ['#4f7a2c', '#5f8a34', '#446c28', '#74963c'], mist: [178, 172, 122], floor: '#2a2e18' },
    autumn: { leaves: ['#d8901e', '#c85a1c', '#e0ac34', '#a83a1c', '#a08a2c'], mist: [222, 172, 104], floor: '#5a3a1c' },
    winter: { leaves: ['#d4dee8', '#c4d0dc', '#e6eef4'], mist: [204, 208, 208], floor: '#c2cad2' },
}

// A far treeline painted as a matte: the wood going back in five depths, each
// further one drowned deeper in lit mist, its crowns, hazels and brambles
// stamped from the same leaves the real trees wear, so the wood goes on past
// them instead of ending at a wall of posts. Sun falls through in slants.
// Wrapped round the clearing five times; `mx`/`my` are pixels per metre
// across and up, `top` the cylinder's top above the ground in metres.
const treelineTexture = (key, seed, { haze, mx, my, top }) => {
    const { leaves, mist, floor } = FAR_WOOD[SEASON.season]
    const texture = paintedTexture(`${key}-${SEASON.season}`, 1024, (context, size, outer) => {
        context.clearRect(0, 0, size, size)
        // Each shape draws from its own seed, so its wrapped copies match.
        let random = outer
        const copy = (x, reach, draw) => {
            const own = outer() * 1e6
            wrapped(context, size, x, 0, reach, () => { random = seeded(own); draw(); random = outer })
        }
        const Y = metres => (top - metres) * my
        const ground = Y(0)
        // Clumps of leaf, each colour in a sunlit and a shaded copy: bright on top, dark underneath.
        const picture = paleTexture('forest-crown', crownTexture(), { keep: 0.1 }).userData.canvas
        const clump = (colour, light) => {
            const stamp = document.createElement('canvas')
            stamp.width = stamp.height = 112
            const pen = stamp.getContext('2d')
            pen.drawImage(picture, 0, 0, picture.width, picture.height * 0.9, 0, 0, 112, 112)
            pen.globalCompositeOperation = 'source-atop'
            const [r, g, b] = new THREE.Color(colour).getStyle().match(/\d+/g)
            pen.globalAlpha = 0.72
            const shade = pen.createLinearGradient(20, 0, 0, 112)
            const at = k => `rgb(${Math.round(Math.min(255, r * k))},${Math.round(Math.min(255, g * k))},${Math.round(Math.min(255, b * k))})`
            shade.addColorStop(0, at(1.25 * light)); shade.addColorStop(0.45, at(0.8 * light)); shade.addColorStop(1, at(0.36 * light))
            pen.fillStyle = shade
            pen.fillRect(0, 0, 112, 112)
            return stamp
        }
        const sunlit = leaves.map(colour => clump(colour, 1.05))
        const shaded = leaves.map(colour => clump(colour, 0.6))
        const stamp = (image, x, metres, wide) => {
            const w = wide * mx * 1.15
            const h = wide * my
            context.save()
            context.translate(x, Y(metres))
            context.scale(random() < 0.5 ? -1 : 1, 1)
            context.rotate((random() - 0.5) * 0.5)
            context.drawImage(image, -w / 2, -h / 2, w, h)
            context.restore()
        }
        const veil = alpha => {
            context.globalCompositeOperation = 'source-atop'
            const light = context.createLinearGradient(0, Y(11), 0, ground)
            light.addColorStop(0, `rgba(${mist},${alpha * 0.75})`)
            light.addColorStop(0.62, `rgba(${mist.map(value => Math.min(255, value * 1.12))},${alpha})`)
            light.addColorStop(1, `rgba(${mist.map(value => value * 0.8)},${alpha * 0.7})`)
            context.fillStyle = light
            context.fillRect(0, 0, size, size)
            context.globalCompositeOperation = 'source-over'
        }
        // The deepest wood: nothing but lit mist, darker up under the leaves and at the floor.
        const deep = context.createLinearGradient(0, Y(12), 0, ground)
        deep.addColorStop(0, `rgb(${mist.map(value => value * 0.52)})`)
        deep.addColorStop(0.55, `rgb(${mist.map(value => value * 0.98)})`)
        deep.addColorStop(1, `rgb(${mist.map(value => value * 0.6)})`)
        context.fillStyle = deep
        context.fillRect(0, Y(13), size, size)
        const DEPTHS = 5
        for (let layer = 0; layer < DEPTHS; layer += 1) {
            const near = layer / (DEPTHS - 1)
            const count = Math.round([40, 27, 18, 11, 6][layer] * mx / 18)
            for (let index = 0; index < count; index += 1) {
                const x = outer() * size
                copy(x, 110, () => {
                    const w = (0.2 + 0.34 * near + random() * random() * 0.45) * mx
                    const crown = 6.5 + random() * 4.5
                    const lean = (random() - 0.5) * 1.6 * mx
                    const base = ground + (random() - 0.3) * 4
                    // The trunk: round, dark on one side and catching the light down the other, flaring into its roots.
                    const wood = context.createLinearGradient(-w * 0.6, 0, w * 0.6, 0)
                    wood.addColorStop(0, '#231a12'); wood.addColorStop(0.5, '#4c3a2a'); wood.addColorStop(0.8, '#94724e'); wood.addColorStop(1, '#5a4632')
                    context.fillStyle = wood
                    context.beginPath()
                    context.moveTo(lean - w * 0.26, Y(crown + 3)); context.lineTo(lean + w * 0.26, Y(crown + 3))
                    context.quadraticCurveTo(w * 0.36, Y(crown * 0.5), w * 0.5, base - w * 1.6); context.quadraticCurveTo(w * 0.6, base - w * 0.2, w * 1.25, base)
                    context.lineTo(-w * 1.25, base); context.quadraticCurveTo(-w * 0.6, base - w * 0.2, -w * 0.5, base - w * 1.6)
                    context.quadraticCurveTo(-w * 0.36, Y(crown * 0.5), lean - w * 0.26, Y(crown + 3)); context.fill()
                    // Boughs forking off it at their own heights.
                    context.lineCap = 'round'
                    for (let limb = 0; limb < 3; limb += 1) {
                        const side = limb % 2 ? 1 : -1
                        const from = crown * (0.45 + random() * 0.4)
                        const reach = (1.2 + random() * 1.8) * mx
                        context.strokeStyle = side > 0 ? '#5e4834' : '#33271b'
                        context.lineWidth = w * (0.2 + random() * 0.16)
                        context.beginPath(); context.moveTo(lean * from / (crown + 3), Y(from)); context.quadraticCurveTo(side * reach * 0.45, Y(from + 0.5), side * reach, Y(from + 1.5 + random())); context.stroke()
                        for (let leaf = 0; leaf < 3; leaf += 1) stamp(pick(random, shaded), side * reach * (0.7 + random() * 0.5), from + 1.4 + random() * 1.4, 1.5 + random() * 1.3)
                    }
                    const kind = Math.floor(random() * leaves.length)
                    for (let leaf = 0; leaf < 16; leaf += 1) {
                        const a = random() * Math.PI * 2
                        const d = Math.sqrt(random())
                        stamp((Math.sin(a) * d > 0.05 ? sunlit : shaded)[kind], lean + Math.cos(a) * d * 3.6 * mx, crown + 2.6 + Math.sin(a) * d * 2.6, 2 + random() * 1.8)
                    }
                })
            }
            // Hazel, holly and bramble between the trunks, in clumps from knee to twice head height.
            for (let index = 0; index < count * 1.5; index += 1) {
                const x = outer() * size
                copy(x, 90, () => {
                    const tall = 0.8 + random() * random() * 4.4
                    const kind = Math.floor(random() * leaves.length)
                    for (let leaf = 0; leaf < 5 + tall * 3; leaf += 1) {
                        const up = random()
                        stamp((up > 0.45 ? sunlit : shaded)[kind], (random() - 0.5) * (1.3 + tall * 0.5) * (1.2 - up * 0.6) * mx, up * tall, 0.7 + random() * 0.9)
                    }
                })
            }
            // Low growth hiding every trunk's foot, then this depth's floor.
            for (let index = 0; index < 90; index += 1) {
                const x = outer() * size
                copy(x, 30, () => stamp(pick(random, random() < 0.5 ? shaded : sunlit), 0, 0.1 + random() * 0.35, 0.7 + random() * 0.8))
            }
            if (layer < DEPTHS - 1) veil(haze * (2.15 - layer * 0.3))
            // Sun slanting down through this depth.
            if (layer === 1 || layer === 2) for (let index = 0; index < 9; index += 1) {
                const x = outer() * size
                copy(x, 130, () => {
                    const wide = (0.5 + random() * 1.1) * mx
                    const beam = context.createLinearGradient(0, Y(10), 0, ground)
                    beam.addColorStop(0, 'rgba(255,246,214,0)'); beam.addColorStop(0.35, 'rgba(255,246,214,0.26)'); beam.addColorStop(1, 'rgba(255,246,214,0.05)')
                    context.fillStyle = beam
                    context.beginPath(); context.moveTo(60, Y(10)); context.lineTo(60 + wide, Y(10)); context.lineTo(wide * 1.6 - 40, ground); context.lineTo(-40, ground); context.fill()
                })
            }
        }
        // The floor fades into the ground in front.
        context.fillStyle = floor
        context.fillRect(0, ground + 2, size, size)
    }, { repeat: [5, 1], seed })
    // Clamped top to bottom, so the silhouette's top edge never picks up its filled base.
    texture.wrapT = THREE.ClampToEdgeWrapping
    return texture
}

// ------------------------------------------------------------- materials

// Dyed by season (forestSeasons.js); the painted greens in summer.
const leafPicture = () => SEASON.season === 'summer' ? crownTexture() : paleTexture('forest-crown', crownTexture(), { keep: 0.1 })
const grassPicture = () => SEASON.leaves || SEASON.snow ? paleTexture('forest-meadow', meadowTexture()) : meadowTexture()

const MATERIALS = {
    get bark() {
        return this._bark ??= new THREE.MeshStandardMaterial({ map: barkTexture(), ...reliefMaps(barkTexture(), { strength: 5, roughness: [1, 0.8] }), vertexColors: true })
    },
    get logEnd() { return this._logEnd ??= new THREE.MeshStandardMaterial({ map: logEndTexture(), ...reliefMaps(logEndTexture(), { strength: 2, roughness: 0.91 }) }) },
    get rock() {
        return this._rock ??= stoneSurface(new THREE.MeshStandardMaterial({ color: '#b9b4a4', roughness: 0.88, vertexColors: true }), { scale: 1.7, moss: 0.85, ...(SEASON.snow ? { mossColor: '#dfe7ee' } : {}) })
    },
    get pebble() { return this._pebble ??= stoneSurface(new THREE.MeshStandardMaterial({ color: '#c4bfb0', roughness: 0.7 }), { scale: 6, cleft: 0.4 }) },
    // Stream stones: darker and glossy where the water keeps them wet.
    get wetStone() { return this._wetStone ??= stoneSurface(new THREE.MeshStandardMaterial({ color: '#8f8b80', roughness: 0.3, vertexColors: true }), { scale: 4, cleft: 0.4 }) },
    // Everything green shares the foliage program (forestFoliage.js); crowns sway wide and slow, small plants quickly.
    get leaves() { return this._leaves ??= windyFoliage(leafPicture(), { bend: [0.06, 0.9, 0.055], through: 0.85 }) },
    get fern() { return this._fern ??= windyFoliage(SEASON.snow ? paleTexture('forest-fern', fernTexture()) : fernTexture(), { bend: [0.28, 1.4, 0.014], through: 0.7 }) },
    get meadow() { return this._meadow ??= windyFoliage(grassPicture(), { bend: [0.5, 1.5, 0.014], through: 0.75 }) },
    get litter() { return this._litter ??= new THREE.MeshStandardMaterial({ map: litterTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }) },
    get bloom() { return this._bloom ??= windyFoliage(bloomTexture(), { bend: [0.46, 1.5, 0.006], through: 0.5 }) },
    get stem() { return this._stem ??= windyFoliage(stemTexture(), { bend: [0.46, 1.5, 0.006], through: 0.3 }) },
    get cap() { return this._cap ??= detailed('fungus', { color: '#ffffff', roughness: 0.45 }) },
    get capStem() { return this._capStem ??= detailed('fungus', { color: '#efe4cc', roughness: 0.8 }, { stain: ['#9a8a6a', 0.25] }) },
}

// ------------------------------------------------------------------ grass

// Ground the visitor never walks that something stands on: grass, ferns and
// flowers are kept out from under it (the stream is handled on its own).
const standing = theme => theme.obstacles.filter(obstacle => obstacle.shade !== false && obstacle.size[0] !== 1.1)
const trunks = (theme, quality = 'high') => [...theme.obstacles.filter(obstacle => obstacle.size[0] === 1.1).map(obstacle => obstacle.position),
    ...ringTrees(quality).map(([x, z]) => [x, 0, z])]
const clear = (theme, pad, treePad, quality) => {
    const blocks = standing(theme)
    const trees = trunks(theme, quality)
    const rocks = rockLayout(theme)
    return (x, z) => blocks.some(obstacle => inFootprint(obstacle, x, z, pad)) || trees.some(([tx, , tz]) => Math.hypot(x - tx, z - tz) < treePad)
        || rocks.some(({ at, reach }) => Math.hypot(x - at[0], z - at[2]) < reach * 0.84 + pad)
        || (Math.abs(x - FOOTBRIDGE[0]) < 2.3 + pad && Math.abs(z - FOOTBRIDGE[1]) < 0.8 + pad)
}

// How lush the meadow is at a place: 0 worn and strawy, 1 deep green (slow waves, so it lies in patches).
const lush = (x, z) => 0.62 + 0.28 * Math.sin(x * 0.42 + 1.4 * Math.sin(z * 0.19)) + 0.22 * Math.sin(z * 0.51 + 1.1 * Math.sin(x * 0.27 + 2))

function buildGrass(theme, quality) {
    const random = seeded(77)
    const blocked = clear(theme, 0.06, 1.05, quality)
    const high = quality === 'high'
    // Autumn: tawny and gold, green only in the damp hollows. Winter: rimed straw standing out of the snow.
    const [straw, deep, bright] = (SEASON.leaves ? ['#e8ac48', '#9aa63a', 0.62] : SEASON.snow ? ['#cbbfa8', '#f2f6fc', 0.95] : SEASON.blossom ? ['#d6e07a', '#8ee04c', 1.12] : ['#ddd488', '#8ccc58', 1])
        .map(value => typeof value === 'string' ? new THREE.Color(value) : value)
    const short = SEASON.snow ? 0.55 : 1
    const tint = (x, z) => new THREE.Color().copy(straw).lerp(deep, THREE.MathUtils.clamp(lush(x, z) + (random() - 0.5) * 0.5, 0, 1)).multiplyScalar((0.8 + random() * 0.35) * bright)
    const items = [[], []]
    const plant = (x, z, tall, wide, color) => items[random() < 0.5 ? 0 : 1].push({ position: [x, 0, z], rotation: [0, random() * Math.PI * 2, 0], scale: [wide, tall, wide], color })
    for (let index = 0; index < (high ? 7600 : 2800) * (SEASON.snow ? 0.3 : 1); index += 1) {
        const x = (random() - 0.5) * 42
        const z = -random() * 44 + 3
        // Keep the path to the photo, the shrine and the stream clear; it thins and shortens toward the path.
        const edge = z < 0.4 && z > -31 ? Math.abs(x - pathX(z)) - pathWidth(z) / 2 : 9
        if (edge < 0.02 + 0.3 * random() || (z > -1.4 && Math.abs(x) < 1.8) || (x < -13.7 && x > -16.8) || blocked(x, z)) continue
        const rich = lush(x, z)
        const tall = (0.2 + 0.36 * random() + 0.3 * rich * random()) * THREE.MathUtils.lerp(0.45, 1, THREE.MathUtils.smoothstep(edge, 0, 1.3))
        plant(x, z, tall * short, 0.42 + random() * 0.4 + tall * 0.35, tint(x, z))
    }
    const reeds = (SEASON.snow ? ['#d6cbb8', '#e8e6e2', '#c2b49c', '#eef2f6'] : SEASON.leaves ? ['#7a5a2a', '#8a6a34', '#6a5a30', '#94743a'] : ['#a8c46a', '#bcd070', '#8fb05a', '#d0c078']).map(colour => new THREE.Color(colour))
    // Grass hanging over the water from both edges, hiding the line where the
    // bank meets it, and reeds standing along both banks.
    for (let index = 0; index < (high ? 620 : 240); index += 1) {
        const side = random() < 0.5 ? -1 : 1
        const z = 3 - random() * 44
        const x = index % 2 ? -15.2 + side * (1.25 + random() * 0.5) : streamEdge(z, side) + side * (0.05 + random() * 0.14)
        if (blocked(x, z)) continue
        plant(x, z, index % 2 ? 0.75 + random() * 0.75 : 0.28 + random() * 0.25, 0.5 + random() * 0.35, pick(random, reeds))
    }
    return { shapes: SEASON.snow ? [meadowTuft(5, 4, 0.26), meadowTuft(6, 3, 0.32)] : [meadowTuft(5), meadowTuft(6)], items }
}

function Grass({ theme, quality }) {
    const { shapes, items } = useMemo(() => prebuilt(`forest-grass:${theme.id}:${quality}`, () => buildGrass(theme, quality)), [quality, theme])
    return <group name="grass">{shapes.map((shape, index) => <Instances key={index} geometry={shape} material={MATERIALS.meadow} items={items[index]} />)}</group>
}

// ------------------------------------------------------------------ trees

// One ball of leaves in a crown: gold where it catches the sun, deep green
// underneath and toward the crown's heart.
const LEAF_TONES = { lit: new THREE.Color('#fff2b8').multiplyScalar(2.1), base: new THREE.Color('#d4ec98').multiplyScalar(1.75), shade: new THREE.Color('#90ac74').multiplyScalar(1.15) }
// (Its own random numbers, so a wood keeps its shape from season to season.)
const turning = seeded(911)
function leafMass(cards, random, position, radius, { heart = null, hue = 0, dark = 0, blocked = null, squash = 0.8, wears = null } = {}) {
    if (blocked?.(position[0], position[1], position[2], radius * 0.9)) return
    const out = new THREE.Vector3(...position).sub(heart ? new THREE.Vector3(...heart) : new THREE.Vector3(...position).setY(position[1] - 1)).normalize()
    const sun = Math.max(0, out.dot(SUN_SIDE))
    const color = LEAF_TONES.shade.clone().lerp(LEAF_TONES.base, THREE.MathUtils.clamp(0.6 + 0.45 * out.y, 0, 1)).lerp(LEAF_TONES.lit, sun * 0.6)
        .offsetHSL(hue, 0, 0).multiplyScalar((1 - dark * 0.42) * (0.86 + random() * 0.24))
    if (wears) dye(color, wears, turning())
    cards.push({ position, rotation: [(random() - 0.5) * 0.7, random() * 6.28, (random() - 0.5) * 0.7], scale: [radius, radius * squash, radius], color })
}

// The second ring of trees, deeper in: out of the stream and clear of the
// footbridge past the shrine.
const ringCache = new Map()
function ringTrees(quality) {
    if (ringCache.has(quality)) return ringCache.get(quality)
    const random = seeded(302)
    const count = quality === 'high' ? 44 : 22
    const result = []
    for (let index = 0; index < count; index += 1) {
        const angle = (index / count) * Math.PI * 2 + random() * 0.12
        let rx = 21 + random() * 8
        let rz = 23 + random() * 8
        // Pushed further out until clear of the trees already placed.
        for (let attempt = 0; attempt < 6; attempt += 1) {
            let x = Math.cos(angle) * rx
            const z = -19 + Math.sin(angle) * rz
            if (x > -18.6 && x < -11.8) x = x < -15.2 ? -18.6 : -11.8
            if (Math.hypot(x - FOOTBRIDGE[0], z - FOOTBRIDGE[1]) < 3.4) x += x < FOOTBRIDGE[0] ? -2 : 2
            if (attempt < 5 && result.some(([ox, oz]) => Math.hypot(x - ox, z - oz) < 2.6)) { rx += 2.2; rz += 2.2; continue }
            result.push([x, z])
            break
        }
    }
    ringCache.set(quality, result)
    return result
}

function buildForest(trees, theme, quality) {
    const random = seeded(301)
    const wood = []
    const cards = []
    const blocked = photoBlocker(theme.screen)
    const high = quality === 'high'
    // Ivy keeps to the trunk's shady side.
    const SHADY = Math.atan2(-SUN_SIDE.z, -SUN_SIDE.x)
    const evergreen = color => SEASON.season === 'summer' ? color : dye(color, SEASON.snow ? ['#b9c8bc', '#8fa888'] : SEASON.leaves ? ['#8a2f1c', '#5c7a30'] : ['#5c8a34', '#6f9c3c'], turning(), 0.6)
    const ivyGreens = ['#d0f0a8', '#b4d890', '#e4f4b4', '#a0c484'].map(colour => new THREE.Color(colour).multiplyScalar(1.5))
    const tree = (x, z, { height, radius, dark = 0, limbs = 5, twigs = 2, spread = 1, segments = 14, ivy = false, wears = null }) => {
        const lean = [(random() - 0.5) * 0.5, (random() - 0.5) * 0.5]
        const trunkHeight = height * 0.62
        const axis = y => [x + lean[0] * y * y / trunkHeight, y, z + lean[1] * y * y / trunkHeight]
        wood.push(part(trunkGeometry(random, radius, trunkHeight, lean, segments, segments > 10 ? 10 : 5), compose([x, 0, z]), '#d8c8b4', mossy(2.4)))
        // Ivy climbing the trunk in small bunches.
        if (ivy) for (let index = 0; index < (high ? 30 : 12); index += 1) {
            const y = 0.12 + Math.pow(random(), 1.5) * height * 0.4
            const a = SHADY + y * 0.5 + (random() - 0.5) * 2.4 * (1 - 0.6 * y / (height * 0.4))
            const r = radius * (1.08 - 0.45 * y / trunkHeight) + 0.02
            const [ax, , az] = axis(y)
            // Pressed flat against the bark, facing out from it.
            const size = 0.16 + random() * 0.16
            cards.push({ position: [ax + Math.cos(a) * r, y, az + Math.sin(a) * r], rotation: [0, -a, random() * 6], scale: [0.07, size * 1.35, size],
                color: evergreen(pick(random, ivyGreens).clone().multiplyScalar(0.8 + random() * 0.5)) })
        }
        const hue = (random() - 0.5) * 0.05
        const top = axis(trunkHeight)
        const heart = [top[0], height * 0.72, top[2]]
        const bark = { radial: segments > 10 ? 8 : 5, steps: segments > 10 ? 7 : 4 }
        const limb = (from, direction, length, thick, sag) => {
            const start = new THREE.Vector3(...from)
            const end = start.clone().addScaledVector(direction, length)
            const middle = start.clone().lerp(end, 0.5).add(new THREE.Vector3((random() - 0.5) * 0.12 * length, sag * length, (random() - 0.5) * 0.12 * length))
            const curve = new THREE.QuadraticBezierCurve3(start, middle, end)
            const tube = taperedTube(curve, bark.steps, t => thick * (1 - 0.72 * t), bark.radial, { cap: false })
            const uv = tube.getAttribute('uv')
            for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getX(index) * (thick > 0.12 ? 2 / 3 : 1 / 3), uv.getY(index) / (BARK_TILE * 2.2))
            wood.push(part(tube, null, '#d0c0ac', mossy(0, 0.6)))
            return { curve, end }
        }
        // The trunk runs on up into the crown.
        limb(axis(trunkHeight - 0.25), new THREE.Vector3(lean[0] * 1.2 + (random() - 0.5) * 0.3, 1, lean[1] * 1.2 + (random() - 0.5) * 0.3).normalize(), height * 0.24, radius * 0.56, 0)
        for (let index = 0; index < limbs; index += 1) {
            // It forks at its top; lower limbs leave it below, all bending up to the light.
            const fork = index < 2
            const y = fork ? trunkHeight - 0.35 : height * (0.3 + 0.27 * (index - 1) / limbs + random() * 0.04)
            const angle = index * 2.4 + random() * 0.9
            const rise = fork ? 1 + random() * 0.3 : 0.35 + random() * 0.35
            const length = height * (fork ? 0.25 : 0.22 + random() * 0.1) * spread
            const direction = new THREE.Vector3(Math.cos(angle) * Math.cos(rise), Math.sin(rise), Math.sin(angle) * Math.cos(rise))
            const { curve, end } = limb(axis(y), direction, length, radius * (fork ? 0.38 : 0.3), fork ? 0.04 : -0.07)
            leafMass(cards, random, [end.x, end.y + 0.25, end.z], height * (0.15 + random() * 0.04) * spread, { heart, hue, dark, blocked, wears })
            for (let twig = 0; twig < twigs; twig += 1) {
                const from = curve.getPoint(0.5 + 0.25 * twig)
                const turn = angle + (twig % 2 ? -1 : 1) * (0.7 + random() * 0.5)
                const way = new THREE.Vector3(Math.cos(turn) * 0.85, 0.3 + random() * 0.5, Math.sin(turn) * 0.85).normalize()
                const { end: tip } = limb(from.toArray(), way, length * (0.5 + random() * 0.2), radius * 0.11, 0.02)
                leafMass(cards, random, [tip.x, tip.y + 0.1, tip.z], height * (0.1 + random() * 0.035) * spread, { heart, hue, dark, blocked, wears })
            }
        }
        // The crown's roof over the fork.
        for (let index = 0; index < (segments > 10 ? 5 : 3); index += 1) {
            const a = index * 2.4 + random()
            const r = index ? height * 0.13 * spread : 0
            leafMass(cards, random, [top[0] + Math.cos(a) * r, height * (0.8 + (index ? 0.02 : 0.1) + random() * 0.05), top[2] + Math.sin(a) * r], height * (0.13 + random() * 0.04) * spread, { heart, hue, dark, blocked, wears })
        }
    }
    // The oaks round the clearing (their trunks are the room's obstacles).
    trees.forEach(({ position: [x, , z] }, index) => {
        asset(`oak-${index}`)
        tree(x, z, { height: 9.5 + random() * 4, radius: 0.5 + random() * 0.16, ivy: index % 3 !== 1, wears: crownFor(index), limbs: high ? 6 : 5, twigs: high ? 3 : 2 })
    })
    // A second ring of trees deeper in, darker in their own shade.
    ringTrees(quality).forEach(([x, z], index) => {
        asset(`ring-${index}`)
        tree(x, z, { height: 11 + random() * 6, radius: 0.45 + random() * 0.2, dark: 0.5, limbs: 4, twigs: 1, spread: 1.15, segments: 8, wears: crownFor(index * 7 + 2) })
    })
    // Undergrowth along the forest edge: hazel and bramble, each a few masses of leaf of one kind.
    let bushes = 0
    const bush = (x, z, size, hue) => {
        if (blocked(x, 0.8, z, size)) return
        const wears = crownFor(bushes += 1)
        for (let mass = 0; mass < (high ? 5 : 3); mass += 1) {
            const a = mass * 2.4 + random()
            const r = mass ? size * (0.45 + random() * 0.4) : 0
            const s = size * (mass ? 0.42 + random() * 0.25 : 0.72)
            leafMass(cards, random, [x + Math.cos(a) * r, s * 0.62 + random() * 0.12, z + Math.sin(a) * r], s, { heart: [x, -0.2, z], hue, dark: 0.12, squash: 0.95, wears })
        }
    }
    for (let index = 0; index < (high ? 44 : 22); index += 1) {
        const side = index % 2 ? 1 : -1
        const x = side * (12.5 + random() * 5)
        const z = 1 - random() * 42
        if (side < 0 && x > -17.2) continue
        bush(x, z, 0.9 + random() * 0.6, (random() - 0.5) * 0.07)
    }
    for (let index = 0; index < (high ? 16 : 8); index += 1) bush((random() - 0.5) * 22, -36 - random() * 4, 1 + random() * 0.6, (random() - 0.5) * 0.07)
    return { wood, cards }
}

// A cap over the open top (or end) ring of a tube: a fan from its centre,
// UVs laid out flat for the rings of the cut face.
function capRing(geometry, pick, centre, radius) {
    const position = geometry.getAttribute('position')
    const ring = []
    for (let index = 0; index < position.count; index += 1) if (pick(position.getX(index), position.getY(index), position.getZ(index))) ring.push(index)
    const point = new THREE.Vector3()
    const positions = []
    const uvs = []
    const angleOf = index => {
        point.fromBufferAttribute(position, index).sub(centre.point)
        return Math.atan2(point.dot(centre.v), point.dot(centre.u))
    }
    ring.sort((a, b) => angleOf(a) - angleOf(b))
    const uvOf = p => {
        const d = p.clone().sub(centre.point)
        return [0.5 + d.dot(centre.u) / radius * 0.5, 0.5 + d.dot(centre.v) / radius * 0.5]
    }
    for (let index = 0; index < ring.length; index += 1) {
        const a = new THREE.Vector3().fromBufferAttribute(position, ring[index])
        const b = new THREE.Vector3().fromBufferAttribute(position, ring[(index + 1) % ring.length])
        if (a.distanceToSquared(b) < 1e-10) continue
        for (const p of centre.flip ? [centre.point, b, a] : [centre.point, a, b]) {
            positions.push(p.x, p.y, p.z)
            uvs.push(...uvOf(p))
        }
    }
    const cap = new THREE.BufferGeometry()
    cap.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    cap.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    cap.computeVertexNormals()
    return cap
}

// A fallen log along x: an uneven section, bark in plates split by long
// fissures and cross-breaks, patches where the bark has fallen away (`bare`),
// a slight sag and bow; sawn off at one end, snapped off ragged at the other.
const fract = value => value - Math.floor(value)
function logGeometry(random, radius, length) {
    const geometry = new THREE.CylinderGeometry(radius * 0.9, radius, length, 44, 40, true)
    const position = geometry.getAttribute('position')
    const phase = random() * 6
    const bare = (a, y) => Math.sin(a * 2 + y * 1.7 + phase) * Math.sin(y * 3.3 - a + phase * 2) > 0.5
    const snapped = []
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index)
        let y = position.getY(index)
        const z = position.getZ(index)
        const a = Math.atan2(z, x)
        const t = y / length
        const around = (a + Math.PI) / (Math.PI * 2) * 15 + 0.35 * Math.sin(y * 2.1 + phase)
        const fissure = THREE.MathUtils.smoothstep(Math.abs(Math.cos(Math.PI * around)), 0.8, 1)
        const along = fract(y / 0.3 + fract(Math.sin(Math.floor(around) * 12.9898 + phase) * 43758.5))
        const crack = THREE.MathUtils.smoothstep(0.07 - Math.min(along, 1 - along), 0, 0.05)
        let grow = (1 + 0.07 * Math.sin(2 * a + phase + t * 1.5) + 0.04 * Math.sin(3 * a - phase)) * (1 - 0.045 * fissure - 0.03 * crack)
        if (bare(a, y)) grow -= 0.04
        if (y < -length / 2 + 1e-4) {
            snapped.push(index)
            y += 0.02 + 0.1 * Math.abs(Math.sin(a * 3 + phase)) * (0.4 + 0.6 * random())
        }
        position.setXYZ(index, x * grow - 0.05 * (1 - 4 * t * t), y, z * grow - 0.03 * (1 - 4 * t * t))
    }
    geometry.computeVertexNormals()
    // Bark a little finer than the trunks', so its fissures read as plates, not boards.
    barkUV(geometry, radius, length)
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getX(index) * 1.5, uv.getY(index) * 2.6)
    const caps = [capRing(geometry, (px, py) => Math.abs(py - length / 2) < 1e-4,
        { point: new THREE.Vector3(0, length / 2, 0), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 0, 1), flip: true }, radius)]
    // The snapped end: a ragged rim round weathered heartwood, a little hollow.
    const centre = new THREE.Vector3(0.02, -length / 2 + 0.1, 0.01)
    const ring = snapped.map(index => new THREE.Vector3().fromBufferAttribute(position, index)).filter((p, i, all) => all.findIndex(q => q.distanceToSquared(p) < 1e-8) === i)
    ring.sort((p, q) => Math.atan2(p.z, p.x) - Math.atan2(q.z, q.x))
    const points = []
    ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length]
        const [a, b] = [p, q].map((r, k) => r.clone().multiplyScalar(0.6).setY(-length / 2 + 0.05 + 0.05 * Math.sin((i + k) % ring.length * 2.3 + phase)))
        points.push(p, q, a, a, q, b, a, b, centre)
    })
    const end = new THREE.BufferGeometry().setFromPoints(points)
    end.setAttribute('uv', new THREE.Float32BufferAttribute(points.flatMap(p => [0.5 + p.x / radius * 0.48, 0.5 + p.z / radius * 0.48]), 2))
    end.setAttribute('normal', new THREE.Float32BufferAttribute(points.flatMap(p => [p.x * 1.2, -1, p.z * 1.2]), 3))
    geometry.rotateZ(Math.PI / 2)
    end.rotateZ(Math.PI / 2)
    caps.forEach(cap => cap.rotateZ(Math.PI / 2))
    return { side: geometry, caps, end, bare }
}

// Fallen logs: obstacles 4-6 m long and under a metre deep (not the shrine's 9 m footing).
const isLog = obstacle => obstacle.size[0] >= 4 && obstacle.size[0] < 6 && obstacle.size[2] < 1.2

// Shelf fungi on a log's flank.
const fungus = () => new THREE.SphereGeometry(1, 12, 4, 0, Math.PI, 0, Math.PI / 2)

function buildTrees(theme, quality) {
    {
        const trees = theme.obstacles.filter(obstacle => obstacle.size[0] === 1.1)
        const { wood, cards: leafCards } = buildForest(trees, theme, quality)
        const random = seeded(404)
        const capParts = []
        const mossBack = (color, point, normal) => color.lerp(MOSS, THREE.MathUtils.clamp(normal.y * 1.15 + 0.1 + 0.25 * Math.sin(point.x * 4 + point.z * 3) * Math.sin(point.x * 1.3), 0, 0.9))
        // Fallen logs (obstacles at least 4 m long and under a metre deep).
        theme.obstacles.filter(isLog).forEach(({ position: [x, , z], size: [length], rotationY }, number) => {
            asset(`log-${number}`)
            const radius = 0.34 + random() * 0.06
            const where = compose([x, radius * 0.8, z], [0, rotationY, 0])
            const log = logGeometry(random, radius, length - 0.1)
            // Bare wood shows grey-tan where the bark has gone (the pattern in the log's own frame).
            const local = new THREE.Vector3()
            const inverse = where.clone().invert()
            wood.push(part(log.side, where, '#cfbfa8', (color, point, normal) => {
                local.copy(point).applyMatrix4(inverse)
                if (log.bare(Math.atan2(local.z, local.y), -local.x)) color.set('#efe0c8').lerp(MOSS, THREE.MathUtils.clamp(normal.y - 0.6, 0, 0.3))
                else mossBack(color, point, normal)
            }))
            capParts.push(part(log.end, where))
            log.caps.forEach(cap => capParts.push(part(cap, where)))
            // Broken branch stubs, and bracket fungi on the shaded flank.
            for (const [along, a, reach] of [[0.15, -0.5, 0.9], [-0.28, 0.7, 0.5]]) {
                wood.push(part(new THREE.CylinderGeometry(0.04, 0.09, reach, 7, 1, true), where.clone()
                    .multiply(compose([length * along, Math.cos(a) * (radius + reach * 0.35), Math.sin(a) * (radius + reach * 0.35)], [a, 0, (random() - 0.5) * 0.6])), '#cfbfa8', mossy(0, 0.5)))
            }
            for (let shelf = 0; shelf < 4; shelf += 1) {
                const along = (random() - 0.5) * length * 0.6
                const a = 1.75 + random() * 0.4
                const s = 0.05 + random() * 0.05
                wood.push(part(fungus(), where.clone().multiply(compose([along, Math.cos(a) * radius * 0.96, Math.sin(a) * radius * 0.96], [0, 0, 0], [s, s * 0.3, s * 0.8])),
                    pick(random, ['#e8d4a8', '#d8a860', '#f0e4c8'])))
            }
        })
        // A cut stump, mossy, with rings on top (the 1 m obstacle).
        for (const { position: [x, , z] } of theme.obstacles.filter(obstacle => obstacle.size[0] === 1 && obstacle.size[2] === 1)) {
            asset('stump')
            const stump = trunkGeometry(random, 0.46, 0.85, [0, 0], 18, 4, 0.6)
            const top = 0.85 - 0.15
            capParts.push(part(capRing(stump, (px, py) => Math.abs(py - top) < 1e-4, { point: new THREE.Vector3(0, top - 0.015, 0), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 0, -1) }, 0.26),
                compose([x, 0, z])))
            wood.push(part(stump, compose([x, 0, z]), '#d0c0a8', mossy(0.9, 0.2)))
        }
        // Rounds of log set across the stream as stepping stones.
        ROUNDS.forEach(([x, z], number) => {
            asset(`round-${number}`)
            const r = 0.22 + random() * 0.06
            const round = barkUV(new THREE.CylinderGeometry(r, r * 1.05, 0.42, 16, 1, true), r, 0.21)
            capParts.push(part(capRing(round, (px, py) => Math.abs(py - 0.21) < 1e-4, { point: new THREE.Vector3(0, 0.21, 0), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 0, -1) }, r),
                compose([x, 0.05, z], [0, random() * 6, 0])))
            wood.push(part(round, compose([x, 0.05, z], [0, random() * 6, 0]), '#cfbfa8', mossy(0.25, 0)))
        })
        return { trunks: merge(wood), cards: leafCards, caps: merge(capParts) }
    }
}

const crownBall = () => SEASON.snow ? prebuilt('forest-leaf-ball-snow', () => snowLaden(leafBall(9))) : prebuilt('forest-leaf-ball', () => leafBall(9))
function Forest({ theme, quality }) {
    const { trunks, cards, caps } = useMemo(() => prebuilt(`forest-trees:${theme.id}:${quality}`, () => buildTrees(theme, quality)), [theme, quality])
    const ball = useMemo(() => crownBall(), [])
    return <group name="woods">
        <mesh geometry={trunks} material={MATERIALS.bark} />
        <mesh geometry={caps} material={MATERIALS.logEnd} />
        <group name="canopy"><Instances geometry={ball} material={MATERIALS.leaves} items={cards} /></group>
    </group>
}

// ---------------------------------------------------------- ground cover

// What has fallen on the path and under the trees, and how much of it.
const LITTER = {
    spring: { tones: ['#fbd3e0', '#fff4f6', '#f6b4cc', '#ffe6ee'], many: 0.75, size: 0.62 },
    summer: { tones: ['#8a7a42', '#a08a4a', '#7a8a3a', '#6a5a30'], many: 0.3, size: 0.9 },
    autumn: { tones: ['#d8821e', '#b8441a', '#e8b030', '#c8601c', '#f0c040', '#a02c18', '#8a5a2a'], many: 1.7, size: 1.15 },
    winter: { tones: ['#8a6a48', '#6a4e36', '#a08460'], many: 0.1, size: 0.95 },
}
// Spring: sheets of bluebells with primroses and wood anemones among them. Autumn: the last asters.
const FLOWERS = {
    spring: { species: [['#5a5ae8', '#7a6cf4'], ['#6a50dc', '#8a78f0'], ['#fff06a', '#ffe23a'], ['#5a5ae8', '#8a84ff'], ['#ffffff', '#f4f0ff']], drifts: 2.3, tall: 1.05 },
    summer: { species: [['#ffffff', '#f4f0e0'], ['#ffd23a', '#f6b82a'], ['#b06ad8', '#9a58c8'], ['#ff8a5a', '#f06a3a'], ['#ff9ac0', '#f27aa8'], ['#8ab4ff', '#6a94f0']], drifts: 1, tall: 1 },
    autumn: { species: [['#a058d0', '#8a48b8'], ['#e8a028', '#d87a1c']], drifts: 0.35, tall: 0.9 },
    winter: { species: [['#ffffff', '#f0f6ff']], drifts: 0.25, tall: 0.4 },
}
const BERRIES = [['#d81e1e', '#b01414'], ['#ffffff', '#f0f6ff']]

function GroundCover({ theme, quality }) {
    const high = quality === 'high'
    const { fern, ferns, litter, blooms, stems, caps, pebbles, shrooms } = useMemo(() => {
        const random = seeded(515)
        const trees = theme.obstacles.filter(obstacle => obstacle.size[0] === 1.1).map(obstacle => obstacle.position)
        const logs = theme.obstacles.filter(obstacle => isLog(obstacle) || (obstacle.size[0] === 1 && obstacle.size[2] === 1))
        const onPath = (x, z, pad = 0) => z < 0.6 && z > -31 && Math.abs(x - pathX(z)) < pathWidth(z) / 2 + pad
        // A fern: nine arching fronds.
        const fronds = []
        for (let index = 0; index < 9; index += 1) {
            const frond = new THREE.PlaneGeometry(0.44, 1, 1, 6).translate(0, 0.5, 0)
            const position = frond.getAttribute('position')
            for (let vertex = 0; vertex < position.count; vertex += 1) {
                const t = position.getY(vertex)
                position.setXYZ(vertex, position.getX(vertex), Math.sin(t * 1.9) * 0.55, t * 0.85 + t * t * 0.1)
            }
            // Lit from above whichever way a frond lies.
            frond.getAttribute('normal').array.forEach((_, vertex, normals) => { normals[vertex] = vertex % 3 === 1 ? 1 : 0 })
            const tilt = 0.15 + (index % 3) * 0.2
            fronds.push(part(frond, compose([0, 0, 0], [tilt, index * Math.PI * 2 / 9 + (index % 2) * 0.3, 0], [1, 1, 0.8 + (index % 3) * 0.12]),
                '#ffffff', (color, point) => color.multiplyScalar(0.55 + 0.45 * Math.min(1, point.y / 0.5))))
        }
        const fernItems = []
        const fernTints = ['#d8f0b0', '#eef4c0', '#c4dca0', '#fbeab0'].map(colour => new THREE.Color(colour).multiplyScalar(1.45))
        const fernBlocked = clear(theme, 0.3, 1.25, quality)
        const flowerBlocked = clear(theme, 0.15, 1.3, quality)
        const shroomBlocked = clear(theme, 0.4, 1.55, quality)
        const addFern = (x, z, s = 1) => {
            if (SEASON.snow && random() < 0.75) return
            if (fernBlocked(x, z) || onPath(x, z, 0.4) || (x < -13.6 && x > -16.8) || (z > -1.6 && Math.abs(x) < 2)) return
            fernItems.push({ position: [x, 0, z], rotation: [0, random() * 6, 0], scale: (0.8 + random() * 0.7) * s, color: pick(random, fernTints) })
        }
        for (const [x, , z] of trees) for (let index = 0; index < (high ? 5 : 3); index += 1) {
            const a = random() * Math.PI * 2
            const d = 0.9 + random() * 1.6
            addFern(x + Math.cos(a) * d, z + Math.sin(a) * d)
        }
        for (const { position: [x, , z], size: [w], rotationY } of logs) for (let index = 0; index < 4; index += 1) {
            const along = (random() - 0.5) * w
            const side = random() < 0.5 ? -1.3 : 1.3
            addFern(x + Math.cos(rotationY) * along + Math.sin(rotationY) * side, z - Math.sin(rotationY) * along + Math.cos(rotationY) * side, 0.8)
        }
        for (let index = 0; index < (high ? 90 : 40); index += 1) {
            const side = random() < 0.5 ? -1 : 1
            addFern(side * (9 + random() * 8.5), 1 - random() * 40)
        }
        // Fallen leaves: thick along the path's edges and under the trees.
        const litterItems = []
        // (Autumn: a carpet of them, caught in the grass too. Spring: blossom. Otherwise a few old ones.)
        const { tones, many, size: leafSize } = LITTER[SEASON.season]
        const fallen = tones.map(colour => new THREE.Color(colour))
        const addLeaf = (x, z, y = 0.018 + random() * 0.01, tilt = 0.5) => litterItems.push({ position: [x, y, z], rotation: [-Math.PI / 2 + (random() - 0.5) * tilt, 0, random() * 6],
            scale: [(0.1 + random() * 0.07) * leafSize, (0.1 + random() * 0.07) * leafSize, 1], color: pick(random, fallen) })
        for (let index = 0; index < (high ? 1400 : 500) * many; index += 1) {
            const z = 0.2 - random() * 31
            const across = (random() - 0.5) * pathWidth(z) * (random() < 0.6 ? 1.05 : 0.6)
            if (z > -1.4 && Math.abs(across) < 1.4) continue
            addLeaf(pathX(z) + across, z)
        }
        for (const [x, , z] of trees) for (let index = 0; index < (high ? 40 : 16) * Math.max(1, many); index += 1) {
            const a = random() * Math.PI * 2
            const d = 0.6 + Math.sqrt(random()) * 2.6
            addLeaf(x + Math.cos(a) * d, z + Math.sin(a) * d)
        }
        if (SEASON.leaves || SEASON.blossom) for (let index = 0; index < (high ? 2200 : 700); index += 1) {
            const x = (random() - 0.5) * 25
            const z = -random() * 33
            if (!onPath(x, z, 0.1) && x > -13.4) addLeaf(x, z, 0.1 + random() * 0.32, 1.6)
        }
        // Wildflowers in drifts through the meadow.
        const bloomItems = []
        const stemItems = []
        const { species, drifts: thick, tall: stature } = FLOWERS[SEASON.season]
        const head = SEASON.blossom ? 1.35 : 1
        const drifts = Math.round((high ? 34 : 18) * thick)
        for (let drift = 0; drift < drifts; drift += 1) {
            const cx = (random() - 0.5) * 26
            const cz = -3 - random() * 26
            const [a, b] = pick(random, species)
            for (let index = 0; index < (high ? 26 : 14); index += 1) {
                const x = cx + (random() - 0.5) * 3.2
                const z = cz + (random() - 0.5) * 3.2
                if (flowerBlocked(x, z) || onPath(x, z, 0.3) || x < -13.4 || (z > -1.6 && Math.abs(x) < 2)) continue
                const h = (0.32 + random() * 0.4) * stature
                stemItems.push({ position: [x, h / 2, z], rotation: [(random() - 0.5) * 0.2, 0, (random() - 0.5) * 0.2], scale: [1, h, 1] })
                bloomItems.push({ position: [x, h, z], rotation: [-Math.PI / 2 + (random() - 0.5) * 0.9, 0, random() * 6], scale: (0.1 + random() * 0.07) * head,
                    color: random() < 0.5 ? a : b })
            }
        }
        // A bed of flowers before the shrine: clumps of one kind each, low
        // leafy rosettes at their feet, thinning out toward its edges.
        const [sx, , sz] = theme.screen.position
        const bedWidth = theme.screen.width + 2.4
        for (let clump = 0; clump < (high ? 40 : 22); clump += 1) {
            const cx = sx + (random() - 0.5) * bedWidth * (0.6 + 0.4 * random())
            const cz = sz + 0.85 + Math.sqrt(random()) * 1.3
            const kind = pick(random, SEASON.snow ? BERRIES : species)
            const tall = 0.14 + random() * 0.18
            fernItems.push({ position: [cx, 0, cz], rotation: [0, random() * 6, 0], scale: 0.3 + random() * 0.18, color: pick(random, fernTints) })
            for (let index = 0; index < (high ? 7 : 4); index += 1) {
                const x = cx + (random() - 0.5) * 0.5
                const z = cz + (random() - 0.5) * 0.4
                const h = tall * (0.7 + random() * 0.5)
                stemItems.push({ position: [x, h / 2, z], rotation: [(random() - 0.5) * 0.25, 0, (random() - 0.5) * 0.25], scale: [1, h, 1] })
                bloomItems.push({ position: [x, h, z], rotation: [-Math.PI / 2 + (random() - 0.5) * 0.7, 0, random() * 6], scale: 0.08 + random() * 0.06,
                    color: random() < 0.6 ? kind[0] : kind[1] })
            }
        }
        // Mushrooms in clusters by the logs, stump and trees.
        const shroomItems = []
        const shroomCaps = []
        const capColours = ['#c23a22', '#b87a3e', '#d8a050', '#a8582a', '#e8d8b8']
        const addShrooms = (x, z) => {
            const colour = pick(random, capColours)
            for (let index = 0; index < 3 + Math.floor(random() * 4); index += 1) {
                const px = x + (random() - 0.5) * 0.5
                const pz = z + (random() - 0.5) * 0.5
                const s = 0.7 + random() * 0.9
                if (shroomBlocked(px, pz)) continue
                const tilt = [(random() - 0.5) * 0.3, 0, (random() - 0.5) * 0.3]
                shroomItems.push({ position: [px, 0, pz], rotation: tilt, scale: s })
                shroomCaps.push({ position: [px, 0.13 * s, pz], rotation: tilt, scale: [s, s * 0.62, s], color: colour })
            }
        }
        for (const { position: [x, , z], size: [w], rotationY } of logs) for (let index = 0; index < 3; index += 1) {
            const along = (random() - 0.5) * w * 0.8
            const side = random() < 0.5 ? -0.9 : 0.9
            addShrooms(x + Math.cos(rotationY) * along + Math.sin(rotationY) * side, z - Math.sin(rotationY) * along + Math.cos(rotationY) * side)
        }
        for (const [x, , z] of trees) if (random() < 0.6) {
            const a = random() * Math.PI * 2
            addShrooms(x + Math.cos(a) * 1.85, z + Math.sin(a) * 1.85)
        }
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
    }, [theme, high, quality])
    const geometries = useMemo(() => ({
        litter: new THREE.PlaneGeometry(1, 1),
        bloom: part(new THREE.PlaneGeometry(1, 1)),
        // Standing on the ground, so the wind bends it from there.
        stem: part(new THREE.CylinderGeometry(0.006, 0.009, 1, 4, 2, true)),
        // The stem, a skirt-ring under the cap, and the gills (a pale disc under it).
        shroomStem: mergeParts([new THREE.CylinderGeometry(0.02, 0.03, 0.135, 8, 1).translate(0, 0.0675, 0),
            new THREE.TorusGeometry(0.024, 0.006, 5, 10).rotateX(Math.PI / 2).translate(0, 0.1, 0),
            new THREE.CircleGeometry(0.071, 14).rotateX(Math.PI / 2).translate(0, 0.128, 0)]),
        cap: new THREE.SphereGeometry(0.075, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2),
        pebble: underside(rockGeometry(61, 1, 1, 0.6), [1.3, 0.8, 1]),
    }), [])
    return <group name="ground-cover">
        <group name="fern"><Instances geometry={fern} material={MATERIALS.fern} items={ferns} /></group>
        <group name="litter"><Instances geometry={geometries.litter} material={MATERIALS.litter} items={litter} /></group>
        <group name="flower"><Instances geometry={geometries.stem} material={MATERIALS.stem} items={stems} /></group>
        <group name="flower"><Instances geometry={geometries.bloom} material={MATERIALS.bloom} items={blooms} /></group>
        <group name="mushroom"><Instances geometry={geometries.shroomStem} material={MATERIALS.capStem} items={shrooms} /></group>
        <group name="mushroom"><Instances geometry={geometries.cap} material={MATERIALS.cap} items={caps} /></group>
        <group name="pebble"><Instances geometry={geometries.pebble} material={MATERIALS.pebble} items={pebbles} /></group>
    </group>
}

// ------------------------------------------------------------------ rocks

// Where every boulder and bank stone lies (also read by the ground cover,
// which keeps clear of them): seed, place, turn, size and reach.
const rockCache = new WeakMap()
function rockLayout(theme) {
    if (rockCache.has(theme)) return rockCache.get(theme)
    const random = seeded(606)
    const list = []
    const rocks = theme.obstacles.filter(obstacle => obstacle.size[0] > 1.2 && obstacle.size[0] < 3 && obstacle.size[2] < 3 && obstacle.shade !== false)
    rocks.forEach(({ position: [x, , z], size: [w, , d], rotationY }, index) => {
        list.push({ label: `boulder-${index}`, seed: 30 + index, detail: 4, at: [x, 0.15, z], turn: rotationY, scale: [w * 0.55, 0.95, d * 0.6] })
        for (let extra = 0; extra < 2; extra += 1) {
            const a = random() * Math.PI * 2
            const s = 0.3 + random() * 0.25
            list.push({ label: `boulder-${index}`, seed: 40 + index * 3 + extra, detail: 2, at: [x + Math.cos(a) * w * 0.55, 0.05, z + Math.sin(a) * d * 0.55], turn: random() * 6, scale: [s * 1.2, s, s] })
        }
    })
    // Stones along the stream banks, clear of trunks, the rounds and the footbridge.
    const trees = trunks(theme)
    for (let index = 0; index < 22; index += 1) {
        const side = index % 2 ? -1 : 1
        const s = 0.25 + random() * 0.4
        const x = -15.2 + side * (1.25 + random() * 0.3)
        const z = 2 - index * 2 - random()
        const turn = random() * 6
        if (trees.some(([tx, , tz]) => Math.hypot(x - tx, z - tz) < 1.5)) continue
        if (Math.hypot(x - FOOTBRIDGE[0], z - FOOTBRIDGE[1]) < 2.4 || Math.abs(z + 9.45) < 0.9) continue
        list.push({ label: `bank-stone-${index}`, seed: 70 + index, detail: 2, at: [x, 0, z], turn, scale: [s * 1.4, s * 0.8, s] })
    }
    // How far each reaches over the ground (the noise pushes out by up to a third).
    for (const rock of list) rock.reach = Math.max(rock.scale[0], rock.scale[2]) * 1.35
    rockCache.set(theme, list)
    return list
}

// Two sets of fissures across a boulder (0 away from one, 1 in it), in its own space.
const fissure = p => Math.max(...[[0.8, 0.25, 0.55, 6.2], [-0.35, 0.5, 0.8, 5.1]].map(([a, b, c, k]) =>
    1 - THREE.MathUtils.smoothstep(Math.abs(Math.sin((p.x * a + p.y * b + p.z * c) * k + 1.6 * Math.sin(p.y * 4.1 + p.x * 2.3))), 0.04, 0.24)))
const SNOW_ON_STONE = new THREE.Color(1.7, 1.8, 1.9)
const LICHEN = new THREE.Color('#c4c6ae')
const ALGAE = new THREE.Color('#5e6e3a')
const DRY = new THREE.Color('#d8d2c0')
const LICHEN_GOLD = new THREE.Color('#c8b46a')
// A boulder's sides weathered back into ledges (bedding planes), and its
// fissures cut a little in.
function ledges(point, normal, position, index) {
    const side = 1 - Math.abs(normal.y)
    const h = point.y / 0.2 + 0.15 * Math.sin(point.x * 3.1 + point.z * 2.3)
    const step = (Math.floor(h) + THREE.MathUtils.smoothstep(h - Math.floor(h), 0.6, 0.92)) * 0.2
    const inward = 0.045 * side * (1 - THREE.MathUtils.smoothstep(h - Math.floor(h), 0.55, 0.95)) + 0.05 * fissure(point)
    position.setXYZ(index, point.x - normal.x * inward, THREE.MathUtils.lerp(point.y, step, 0.35 * side), point.z - normal.z * inward)
}

// Mossy boulders: the room's rock obstacles, each a cluster, plus stones
// along the stream banks. One merged mesh, moss painted on the tops.
function buildRocks(theme) {
    {
        // Moss on the tops; on the big boulders, crusts of pale lichen on the
        // bare stone and dark fissures (cut in by `split`, below).
        const local = new THREE.Vector3()
        const mossTop = inverse => (color, point, normal) => {
            const boulder = inverse
            const moss = THREE.MathUtils.smoothstep(normal.y, 0.25, 0.75) * (0.7 + 0.3 * Math.sin(point.x * 5 + point.z * 4))
            color.lerp(SEASON.snow ? SNOW_ON_STONE : MOSS, THREE.MathUtils.clamp(moss, 0, 0.9))
            if (!boulder) return
            const lichen = Math.sin(point.x * 9.1 + Math.sin(point.z * 7.3)) * Math.sin(point.z * 8.7 + point.y * 6.1) * Math.sin(point.y * 7.9 - point.x * 3.3)
            color.lerp(lichen > 0 ? LICHEN : LICHEN_GOLD, THREE.MathUtils.smoothstep(Math.abs(lichen), 0.22, 0.42) * 0.7 * (1 - moss * 0.8))
            color.multiplyScalar(1 - 0.62 * fissure(local.copy(point).applyMatrix4(inverse)))
        }
        return merge(rockLayout(theme).map(({ label, seed, detail, at, turn, scale }) => {
            asset(label)
            const boulder = detail > 3
            const matrix = compose(at, [0, turn, 0], scale)
            return part(craggy(rockGeometry(seed, 1, detail), seed, boulder ? 0.05 : 0.07, boulder ? ledges : null), matrix,
                label.startsWith('bank') ? '#c8c4b8' : '#d8d4c8', mossTop(boulder && matrix.clone().invert()))
        }))
    }
}

function Rocks({ theme }) {
    const geometry = useMemo(() => prebuilt(`forest-rocks:${theme.id}`, () => buildRocks(theme)), [theme])
    return <mesh name="rocks" geometry={geometry} material={MATERIALS.rock} />
}

// ----------------------------------------------------------------- stream

const WATER = /* glsl */`
uniform float time; uniform vec3 sunColour; uniform vec3 skyColour; uniform vec3 deepColour; uniform vec4 ripples[8];
uniform sampler2D foamMap; uniform vec3 sunDir; uniform vec3 canopyColour; uniform float lightLevel;
varying vec2 vUv; varying vec3 vWorld;
${GLSL_NOISE}
// Running water: every pattern is carried downstream (-z), fastest down the
// middle, in two copies that take turns so the drift never smears it.
float current(vec2 p, float across, vec2 grain, float lively) {
float speed = mix(0.45, 1.15, across);
float cycle = time * 0.4;
float a = fract(cycle); float b = fract(cycle + 0.5);
float one = kitNoise(vec3(p.x * grain.x, (p.y + (a - 0.5) * 2.5 * speed) * grain.y, time * lively + floor(cycle) * 7.0));
float two = kitNoise(vec3(p.x * grain.x + 31.0, (p.y + (b - 0.5) * 2.5 * speed) * grain.y, time * lively + floor(cycle + 0.5) * 7.0 + 50.0));
return mix(one, two, abs(a - 0.5) * 2.0);
}
void main() {
vec3 view = normalize(cameraPosition - vWorld);
float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
float middle = smoothstep(0.0, 0.45, vUv.x) * smoothstep(1.0, 0.55, vUv.x);
// Ripples: long swells over the stones, fine ones on top, their slope as a normal.
float big = current(vWorld.xz, middle, vec2(3.4, 1.9), 0.25);
float bigX = current(vWorld.xz + vec2(0.07, 0.0), middle, vec2(3.4, 1.9), 0.25);
float bigZ = current(vWorld.xz + vec2(0.0, 0.07), middle, vec2(3.4, 1.9), 0.25);
float fine = current(vWorld.xz, middle, vec2(15.0, 8.0), 0.8);
vec3 n = normalize(vec3((big - bigX) * 2.6 + (fine - 0.5) * 0.24, 1.0, (big - bigZ) * 2.6 + (fine - 0.5) * 0.2));
float fresnel = 0.04 + 0.96 * pow(1.0 - clamp(dot(view, n), 0.0, 1.0), 4.0);
// The gravel bed, bent by the ripples and netted with light where the sun gets in; tea-brown and dimmer with depth.
vec2 bedAt = vWorld.xz + n.xz * 0.22 - view.xz / max(view.y, 0.3) * 0.12 * middle;
float gravel = kitNoise(vec3(bedAt * 9.0, 3.0)) * 0.6 + kitNoise(vec3(bedAt * 23.0, 9.0)) * 0.4;
vec3 bed = mix(vec3(0.045, 0.04, 0.022), vec3(0.24, 0.2, 0.12), smoothstep(0.25, 0.8, gravel));
float net = 1.0 - abs(kitNoise(vec3(bedAt * 4.2, time * 0.55)) * 2.0 - 1.0);
float sunny = smoothstep(0.35, 0.65, kitNoise(vec3(vWorld.xz * 0.32, 5.0)));
bed += sunColour * pow(net, 7.0) * 0.28 * sunny;
vec3 colour = mix(bed * vec3(0.95, 1.0, 0.72), deepColour * 1.6, middle * 0.62) * lightLevel;
// The wood mirrored in it: dark crowns, sky where they part, both broken up by the ripples.
vec2 mirror = vWorld.xz * 0.42 + n.xz * 1.5 - view.xz * 1.4;
float gaps = smoothstep(0.46, 0.7, kitNoise(vec3(mirror, 0.0)));
vec3 mirrored = mix(canopyColour, skyColour * 2.1, gaps);
colour = mix(colour, mirrored, clamp(fresnel * 1.5 + 0.05, 0.0, 0.85));
// Sun on the crests: a broad sheen, and sparks that come and go.
vec3 bounce = reflect(-view, n);
colour += sunColour * (pow(max(dot(bounce, sunDir), 0.0), 60.0) * 0.8 + pow(fine, 9.0) * smoothstep(0.55, 0.75, big) * sunny * 5.0);
// White water: thin threads combed out by the current below every stone, and a lip where it piles up.
vec2 foamUv = vec2((vWorld.x + 16.6) / 2.8, (4.0 - vWorld.z) / 46.0);
vec2 rocks = texture2D(foamMap, foamUv).rg;
float threads = current(vWorld.xz, middle, vec2(26.0, 3.2), 0.6);
float bubbles = current(vWorld.xz, middle, vec2(30.0, 22.0), 1.4);
float foam = smoothstep(0.62, 0.86, threads + rocks.g * 0.42) * smoothstep(0.02, 0.3, rocks.g) * 0.85;
foam += smoothstep(0.75, 1.15, rocks.r * 1.25 + (bubbles - 0.5) * 0.9) * 0.9;
foam += smoothstep(0.72, 0.9, threads * 0.7 + bubbles * 0.35) * (1.0 - edge) * 0.5;
foam = clamp(foam * (0.55 + 0.6 * bubbles), 0.0, 1.0);
colour = mix(colour, (skyColour * 1.8 + sunColour * 0.28 + vec3(0.05)) * (0.35 + 0.65 * lightLevel), foam * 0.8);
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
gl_FragColor = vec4(colour, clamp(mix(0.55, 0.97, smoothstep(0.0, 0.3, middle)) * smoothstep(0.0, 0.06, min(vUv.x, 1.0 - vUv.x)) + 0.3 * foam, 0.0, 1.0));
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`

// The plank footbridge over the stream past the shrine (out of bounds).
const FOOTBRIDGE = [-15.2, -39.6]
// Rounds of log set across the stream as stepping stones.
const ROUNDS = [[-16.35, -9.3], [-15.65, -9.6], [-14.95, -9.35], [-14.25, -9.65]]

// The stream's banks wander: its half-width and its centre along z (both
// inside the zone the visitor keeps out of, 1.3 m either side of x = -15.2).
const streamEdge = (z, side) => -15.2 + 0.06 * Math.sin(z * 0.37 + 1.1) + side * (1.05 + 0.1 * Math.sin(z * 0.9 + side * 2) + 0.05 * Math.sin(z * 2.3 + side))

// A ribbon along the stream: the water between its edges (side 0, uv.x
// across for the shader's foam), or a muddy bank from just under the
// water's edge out over the grass, fading out (vertex alpha).
function streamRibbon(side, reach, y, fade) {
    const positions = []
    const uvs = []
    const colors = []
    const indices = []
    const across = side ? 4 : 10
    let rows = 0
    for (let z = 4; z >= -42.01; z -= 0.25) {
        for (let column = 0; column <= across; column += 1) {
            const u = column / across
            const x = side ? streamEdge(z, side) + side * (-0.12 + u * reach) : THREE.MathUtils.lerp(streamEdge(z, -1), streamEdge(z, 1), u)
            positions.push(x, y, z)
            uvs.push(side ? u : u, (4 - z) / 46)
            // The bank dark and wet at the water, drying out over the grass.
            const wet = fade ? 0.5 + 0.5 * THREE.MathUtils.smoothstep(u, 0.1, 0.45) : 1
            colors.push(wet, wet, wet, fade ? THREE.MathUtils.smoothstep(1 - u, 0, 0.55) * (0.85 + 0.15 * Math.sin(z * 3.1 + u)) : 1)
        }
        rows += 1
    }
    for (let row = 0; row < rows - 1; row += 1) for (let column = 0; column < across; column += 1) {
        const a = row * (across + 1) + column
        indices.push(a, a + across + 1, a + 1, a + 1, a + across + 1, a + across + 2)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    if (geometry.getAttribute('normal').getY(0) < 0) {
        geometry.setIndex(indices.map((value, index) => indices[index - (index % 3) + [0, 2, 1][index % 3]]))
        geometry.computeVertexNormals()
    }
    return geometry
}

function Stream({ theme, quality, ripples }) {
    const water = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, sunColour: { value: new THREE.Color('#ffd590') }, skyColour: { value: new THREE.Color('#8a7a56') },
            deepColour: { value: new THREE.Color('#1c2a1c') }, canopyColour: { value: new THREE.Color('#142012') }, lightLevel: { value: 1 }, ripples: { value: ripples }, foamMap: { value: null }, sunDir: { value: new THREE.Vector3(...SUN).normalize() } },
        vertexShader: 'varying vec2 vUv; varying vec3 vWorld; void main(){ vUv = uv; vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: WATER, transparent: true, fog: false,
    }), [ripples])
    useTime([water])
    // Stones in the water, wet and half sunk, clear of the trunks, the bank
    // stones, the rounds and the footbridge (none inside another).
    const stones = useMemo(() => {
        const random = seeded(19)
        const keep = [...trunks(theme, quality).map(([x, , z]) => [x, z, 1.05]), ...rockLayout(theme).map(({ at, reach }) => [at[0], at[2], reach * 0.8]),
            ...ROUNDS.map(([x, z]) => [x, z, 0.36]), [FOOTBRIDGE[0] - 2, FOOTBRIDGE[1], 0.5], [FOOTBRIDGE[0] + 2, FOOTBRIDGE[1], 0.5]]
        const result = []
        for (let index = 0; index < (quality === 'high' ? 90 : 38); index += 1) {
            const s = 0.1 + random() * random() * 0.34
            const x = -15.2 + (random() - 0.5) * 2.0
            const z = 2 - random() * 44
            if (keep.some(([kx, kz, r]) => Math.hypot(x - kx, z - kz) < r + s * 1.2) || Math.abs(z - FOOTBRIDGE[1]) < 0.75) continue
            keep.push([x, z, s * 1.2])
            result.push({ position: [x, -0.035 - s * 0.12, z], rotation: [0, random() * 6, 0], scale: [s * 1.3, s * 0.7, s], color: new THREE.Color(pick(random, ['#8a8478', '#6e6a60', '#7c7868', '#5e5c52', '#8a8a76'])).multiplyScalar(2.6) })
        }
        return result
    }, [theme, quality])
    // Where the water breaks: round every stone that stands out of it and
    // each round (red), and in a trailing wake downstream, toward -z (green).
    const foam = useMemo(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 64
        canvas.height = 1024
        const context = canvas.getContext('2d')
        context.fillStyle = '#000'
        context.fillRect(0, 0, 64, 1024)
        context.globalCompositeOperation = 'lighter'
        const at = (x, z) => [(x + 16.6) / 2.8 * 64, (4 - z) / 46 * 1024]
        const breaking = [...stones.filter(({ position: [, y], scale: [, sy] }) => y + sy * 0.9 > 0.04).map(({ position: [x, , z], scale: [sx] }) => [x, z, sx * 0.8]),
            ...ROUNDS.map(([x, z]) => [x, z, 0.26])]
        for (const [x, z, r] of breaking) {
            const [px, py] = at(x, z)
            // Piled up on the upstream face, thinning round the flanks.
            const halo = context.createRadialGradient(px, py - r * 6, r * 0.5 * 22.8, px, py, (r + 0.12) * 22.8)
            halo.addColorStop(0, 'rgba(230,0,0,0.85)')
            halo.addColorStop(1, 'rgba(230,0,0,0)')
            context.fillStyle = halo
            context.beginPath(); context.ellipse(px, py - r * 4, (r + 0.1) * 22.8, (r + 0.2) * 22.8, 0, 0, Math.PI * 2); context.fill()
            const wake = context.createLinearGradient(0, py, 0, py + (0.5 + r * 4) * 22.3)
            wake.addColorStop(0, 'rgba(0,200,0,0.8)')
            wake.addColorStop(1, 'rgba(0,200,0,0)')
            context.fillStyle = wake
            context.beginPath(); context.moveTo(px - r * 18, py); context.lineTo(px + r * 18, py)
            context.lineTo(px + r * 30, py + (0.5 + r * 4) * 22.3); context.lineTo(px - r * 30, py + (0.5 + r * 4) * 22.3); context.fill()
        }
        const texture = new THREE.CanvasTexture(canvas)
        texture.flipY = false
        return texture
    }, [stones])
    useLayoutEffect(() => {
        water.uniforms.foamMap.value = foam
        return () => foam.dispose()
    }, [water, foam])
    const stone = useMemo(() => {
        // Dry and pale where they stand out of the water, a green slick of
        // algae at the waterline, dark below it.
        const geometry = underside(rockGeometry(5, 1, 2))
        const position = geometry.getAttribute('position')
        const colors = new Float32Array(position.count * 3)
        const tone = new THREE.Color()
        for (let index = 0; index < position.count; index += 1) {
            const y = position.getY(index)
            tone.setRGB(0.62, 0.62, 0.6).lerp(ALGAE, THREE.MathUtils.smoothstep(y, -0.05, 0.2) * (1 - THREE.MathUtils.smoothstep(y, 0.25, 0.45)))
                .lerp(DRY, THREE.MathUtils.smoothstep(y, 0.38, 0.6)).toArray(colors, index * 3)
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
        return geometry
    }, [])
    const bed = useMemo(() => new THREE.MeshStandardMaterial({ map: paintedTexture('forest-streambed', 512, (context, size, random) => speckle(context, size, random, {
        base: '#3a3a2a', flecks: ['#5a5844', '#2a2a1e', '#6a6650', '#48463a'], blotches: [['rgba(90,86,70,0.5)', 40, 30], ['rgba(20,24,16,0.5)', 20, 40]], count: 12000, flecksSize: [1, 4],
    }), { repeat: [1, 14] }), roughness: 0.4 }), [])
    const banks = useMemo(() => new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, vertexColors: true, map: paintedTexture('forest-mud', 512, (context, size, random) => speckle(context, size, random, {
        base: '#3a3020', flecks: ['#2a2216', '#4a3e2a', '#5a5030', '#3e4a22'], blotches: [['rgba(60,80,30,0.25)', 24, 50], ['rgba(20,16,10,0.25)', 24, 40]], count: 9000,
    }), { repeat: [1, 10] }), roughness: 0.55 }), [])
    const ribbons = useMemo(() => {
        const sides = [-1, 1].map(side => streamRibbon(side, 0.75, 0.008, true))
        const banks = mergeGeometries(sides, false)
        sides.forEach(item => item.dispose())
        return { water: streamRibbon(0, 1, 0.03, false), banks }
    }, [])
    useLayoutEffect(() => () => { ribbons.water.dispose(); ribbons.banks.dispose() }, [ribbons])
    return <group>
        <mesh material={bed} position={[-15.2, -0.12, -19]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[2.8, 46]} /></mesh>
        <mesh geometry={ribbons.banks} material={banks} />
        <mesh material={water} geometry={ribbons.water} />
        <Instances geometry={stone} material={MATERIALS.wetStone} items={stones} />
    </group>
}

// ------------------------------------------------------------ furniture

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
    return <group name="clover"><Instances geometry={geometry} material={material} items={items} /></group>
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

function Butterflies({ theme, quality }) {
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
    // Trunks and boulders to fly round: [x, z, clearance].
    const avoid = useMemo(() => [...trunks(theme, quality).filter(([x, , z]) => Math.abs(x) < 15 && z < 0 && z > -32).map(([x, , z]) => [x, z, 1.25]),
        ...rockLayout(theme).filter(rock => rock.label.startsWith('boulder')).map(({ at, reach }) => [at[0], at[2], reach + 0.25])], [theme, quality])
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
            // Round the trunks, never through them.
            for (const [tx, tz, room] of avoid) {
                const ax = x - tx
                const az = z - tz
                const d = Math.hypot(ax, az)
                if (d < room && d > 1e-4) {
                    x = tx + ax / d * room
                    z = tz + az / d * room
                }
            }
            // A flurry of wingbeats that lifts it, then a moment's glide on spread wings, sinking.
            const flurry = Math.max(push, THREE.MathUtils.smoothstep(Math.sin(clock.elapsedTime * (1.5 + flight.speed) + flight.phase * 3), -0.45, 0.1))
            scare.wing += dt * (15 + 14 * push) * (0.12 + 0.88 * flurry)
            y += 0.045 * Math.cos((scare.wing + flight.phase) * 2) * flurry
            const yaw = Math.atan2(Math.cos(t * 0.5) * 0.9 + Math.cos(t * 1.7) * 0.5, -Math.sin(t * 0.37) * 0.67)
            const beat = THREE.MathUtils.lerp(0.42, -0.1 + 1.35 * Math.abs(Math.sin(scare.wing + flight.phase)), flurry)
            for (const side of [1, -1]) {
                matrix.makeTranslation(x, y, z).multiply(turn.makeRotationY(yaw)).multiply(flap.makeRotationZ(side * beat))
                    .multiply(flip.makeScale(side, 1, 1)).multiply(wing.copy(flat))
                target.setMatrixAt(index * 2 + (side > 0 ? 0 : 1), matrix)
            }
        })
        target.instanceMatrix.needsUpdate = true
    })
    return <instancedMesh ref={mesh} args={[geometry, material, count * 2]} frustumCulled={false}><InstanceColors count={count * 2} /></instancedMesh>
}

// --------------------------------------------------------------- the rest

// The forest floor: fine squares over the glade, wide ones out to the trees.
// Its paint is worked out once: moss and young grass in the open, brown leaf
// mould under the oaks, and soft shade gathered round everything that stands.
function buildGround(theme) {
    const lines = (from, to, step, far) => {
        const list = [-far, -60]
        for (let at = from; at <= to + 1e-6; at += step) list.push(at)
        return [...list, 60, far]
    }
    const xs = lines(-24, 24, 0.75, 100)
    const zs = lines(-46, 10, 0.75, 119)
    const trees = trunks(theme).map(([x, , z]) => [x, z, 0.55])
    const solids = [...rockLayout(theme).map(({ at, reach }) => [at[0], at[2], reach * 0.75]),
        ...theme.obstacles.filter(isLog).flatMap(({ position: [x, , z], size: [w], rotationY }) => [-0.4, -0.2, 0, 0.2, 0.4].map(k => [x + Math.cos(rotationY) * w * k, z - Math.sin(rotationY) * w * k, 0.35]))]
    const [moss, mould] = (SEASON.leaves ? ['#b8a44c', '#d8904a'] : SEASON.snow ? ['#ffffff', '#c4b8a8'] : ['#9fd05e', '#c08a5a']).map(colour => new THREE.Color(colour))
    const colour = new THREE.Color()
    const positions = []
    const uvs = []
    const colours = []
    const indices = []
    zs.forEach(z => xs.forEach(x => {
        positions.push(x, 0, z)
        uvs.push(x / 200 + 0.5, (z + 119) / 200)
        let shade = 1
        let under = 0
        for (const [tx, tz, r] of trees) {
            const d = Math.hypot(x - tx, z - tz)
            shade *= 1 - 0.55 * THREE.MathUtils.smoothstep(r + 1.1 - d, 0, 1.2)
            under = Math.max(under, 1 - THREE.MathUtils.smoothstep(d, 1.4, 4.2))
        }
        for (const [tx, tz, r] of solids) shade *= 1 - 0.4 * THREE.MathUtils.smoothstep(r + 0.55 - Math.hypot(x - tx, z - tz), 0, 0.6)
        const open = THREE.MathUtils.clamp(0.25 + 0.9 * lush(x, z) - under * 0.75, 0, 1)
        colour.copy(mould).lerp(moss, open).multiplyScalar(shade * (1.02 + 0.12 * Math.sin(x * 1.7 + z * 0.9) * Math.sin(z * 1.3 - x * 0.6)))
        colours.push(colour.r, colour.g, colour.b)
    }))
    for (let row = 0; row < zs.length - 1; row += 1) for (let column = 0; column < xs.length - 1; column += 1) {
        const a = row * xs.length + column
        indices.push(a, a + xs.length, a + 1, a + 1, a + xs.length, a + xs.length + 1)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, index) => index % 3 === 1 ? 1 : 0), 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    geometry.setIndex(indices)
    return geometry
}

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
        const { normalMap } = reliefMaps(pathTexture(), { strength: 2, roughness: 1 })
        return new THREE.MeshStandardMaterial({ map: pathTexture(), color: '#d8dcdc', vertexColors: true, transparent: true, depthWrite: false, normalMap, roughness: 1 })
    }, [])
    return <mesh geometry={geometry} material={material} />
}

// Distant forest: two painted rings round the clearing (44 m and 58 m out,
// 28 m and 36 m tall, the texture repeating five times round each).
const TREELINES = {
    near: ['forest-treeline-near-4', 11, { haze: 0.12, mx: 1024 / (2 * Math.PI * 44 / 5), my: 1024 / 28, top: 26 }],
    far: ['forest-treeline-far-4', 23, { haze: 0.2, mx: 1024 / (2 * Math.PI * 58 / 5), my: 1024 / 36, top: 34 }],
}
// Real trees between the glade's own and the painted wood, so the background
// parts and overlaps as you walk instead of sliding by as one flat wall.
const deepWoodShapes = () => prebuilt('forest-deep-wood', () => [leafyGeometry(83, { near: false }), leafyGeometry(84, { near: false }), firGeometry(85, { near: false, spread: 0.32 })])
function DeepWood({ quality }) {
    const shapes = useMemo(() => deepWoodShapes(), [])
    const leaves = useMemo(() => windyFoliage(leafPicture(), { bend: [0.03, 0.9, 0.03], through: 0.7, haze: 0.016 }, { color: '#c4bd94' }), [])
    const needles = useMemo(() => windyFoliage(boughTexture(SEASON.snow), { bend: [0.03, 0.9, 0.03], through: 0.5, haze: 0.014 }, { color: SEASON.snow ? '#e4ebf2' : '#b5bc98' }), [])
    const items = useMemo(() => {
        const random = seeded(407)
        const kinds = [[], [], []]
        const count = quality === 'high' ? 96 : 40
        for (let index = 0; index < count; index += 1) {
            const angle = (index + random() * 0.8) / count * Math.PI * 2
            const reach = 30 + random() * random() * 24
            const kind = random() < 0.12 ? 2 : random() < 0.5 ? 0 : 1
            const tall = kind === 2 ? 12 + random() * 6 : 8 + random() * 4
            const wide = tall * (0.85 + random() * 0.3)
            const shade = 0.62 + random() * 0.4
            const wears = crownFor(index * 11 + 1)
            kinds[kind].push({ position: [Math.cos(angle) * reach, -0.1, -19 + Math.sin(angle) * reach], rotation: [0, random() * 6.28, (random() - 0.5) * 0.06],
                scale: [wide, tall, wide],
                color: wears && kind < 2 ? new THREE.Color(wears[0]).multiplyScalar(shade * 0.8) : `rgb(${Math.round(shade * 250)},${Math.round(shade * 246)},${Math.round(shade * 225)})` })
        }
        return kinds
    }, [quality])
    return <group name="deep-wood">
        {items.map((list, index) => <Instances key={index} geometry={shapes[index]} material={index === 2 ? needles : leaves} items={list} />)}
    </group>
}
function Treeline() {
    const near = useMemo(() => new THREE.MeshBasicMaterial({ map: treelineTexture(...TREELINES.near), alphaTest: 0.5, side: THREE.DoubleSide }), [])
    const far = useMemo(() => new THREE.MeshBasicMaterial({ map: treelineTexture(...TREELINES.far), alphaTest: 0.5, side: THREE.DoubleSide }), [])
    return <group position={[0, 0, -19]}>
        <mesh material={near} position={[0, 12, 0]}><cylinderGeometry args={[44, 44, 28, 72, 1, true]} /></mesh>
        <mesh material={far} position={[0, 16, 0]} rotation={[0, 1.3, 0]}><cylinderGeometry args={[58, 58, 36, 72, 1, true]} /></mesh>
    </group>
}

// Shafts of sun through gaps in the canopy, landing off the path so their
// bright feet never patch it. None crosses the view of the photo.
const SHAFTS = [[3.4, -11, 0.3], [-7.4, -17, 0.27], [5.2, -22, 0.26], [-9, -25, 0.24], [-4.6, -9.5, 0.2], [9.6, -15.5, 0.24], [-11.5, -11, 0.22]]
// Banks of mist: along the stream, and between the trunks at the glade's edge.
const MIST = [[-15.2, 0.02, -6, 0.9, 7, 1.3], [12.5, 0, -17, 0.8, 9, 1.7], [-15, 0.02, -15, 1, 8, 1.4], [-8, 0, -31.5, 0.75, 9, 1.8], [-15.4, 0.02, -24, 1, 8, 1.5], [9, 0, -33, 0.8, 9, 1.9],
    [16, 0, -7, 0.8, 9, 1.8], [-15, 0.02, -33, 0.95, 8, 1.6], [18.5, 0, -26, 0.9, 11, 2.2], [-20.5, 0, -11, 0.9, 11, 2.2], [-21, 0, -27, 0.9, 11, 2.3], [0, 0, -40, 0.9, 14, 2.6], [11, 0, 4.5, 0.8, 11, 2], [-10, 0, 5, 0.8, 11, 2]]

// The ferns through the year: fresh, deep, copper, frosted (multiplied into their green).
const BRACKEN = { spring: [1, 1.1, 0.9], summer: [1, 1, 1], autumn: [2.1, 0.82, 0.4], winter: [0.62, 0.64, 0.66] }
// Stray leaves always on the air: [colour, other colour, share of the summer's].
const ADRIFT = { spring: ['#fbd8e4', '#c8e07a', 0.6], summer: ['#d8a040', '#9fb04a', 0.6], autumn: ['#f0a82a', '#d8581e', 1], winter: ['#8a6a48', '#a08460', 0.25] }

// What the snow drifts against, and what it leaves clear.
const snowLayout = (theme, quality) => ({
    trunks: theme.obstacles.filter(obstacle => obstacle.size[0] === 1.1).map(({ position }) => position), ring: ringTrees(quality),
    logs: theme.obstacles.filter(isLog).map(({ position: [x, , z], size: [w], rotationY }) => [-1, 1].flatMap(end => [x + Math.cos(rotationY) * w * 0.48 * end, z - Math.sin(rotationY) * w * 0.48 * end])),
    bench: theme.obstacles.find(({ size }) => size[0] === 0.7 && size[2] === 1.9), post: theme.obstacles.find(({ size }) => size[0] === 0.4 && size[2] === 0.4),
    stump: theme.obstacles.find(({ size }) => size[0] === 1 && size[2] === 1), house: birdhouseAt(theme.obstacles.find(({ size }) => size[0] === 0.7 && size[2] === 1.9)),
    pathX, pathWidth, streamX: -15.2,
    rocks: () => prebuilt(`forest-rocks:${theme.id}`, () => buildRocks(theme)),
    wood: () => prebuilt(`forest-trees:${theme.id}:${quality}`, () => buildTrees(theme, quality)).trunks,
    shakes: screen => shrineGeometry(screen).shakes,
})
// (Phones draw no shade under the trees: open snow would wash out.)
const unshaded = () => 0.8
const dressedNeedles = () => windyFoliage(dressedBough(), { bend: [0.012, 0.9, 0.02], through: 0.3 }, { color: '#c4dccb' })
const winterOf = (theme, quality, screen = theme.screen) => forestWinter(`${theme.id}:${quality}`, quality, () => snowLayout(theme, quality), screen)

export default function ForestTheme({ world, theme, photo, quality, visible }) {
    // Groups round the parts the time of day restyles (read in ForestLife's frames).
    const skyRef = useRef(null)
    const sunRef = useRef(null)
    const firefliesRef = useRef(null)
    const dustRef = useRef(null)
    const treelineRef = useRef(null)
    const streamRef = useRef(null)
    const leavesRef = useRef(null)
    const mistRef = useRef(null)
    const season = useSeason()
    const dressed = useMemo(() => forestSeason(quality, () => snowLayout(theme, quality)), [theme, quality])
    const winter = useMemo(() => season.snow ? winterOf(theme, quality, world.screen) : null, [season, theme, quality, world.screen])
    useLayoutEffect(() => {
        MATERIALS.fern.color.setRGB(...BRACKEN[season.season])
        // Phones draw no shade under the trees: paler plants would wash out in the open sun.
        const lit = quality === 'high' ? 1 : 0.66
        if (season.season !== 'summer') MATERIALS.leaves.color.setScalar(lit)
        if (season.leaves || season.snow) MATERIALS.meadow.color.setScalar(lit)
    }, [season, quality])
    // Where skipped stones touched the stream, for the water's rings.
    const ripples = useMemo(() => Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -100, 0)), [])
    const bench = theme.obstacles.find(obstacle => obstacle.size[0] === 0.7 && obstacle.size[2] === 1.9)
    const post = theme.obstacles.find(obstacle => obstacle.size[0] === 0.4 && obstacle.size[2] === 0.4)
    const stump = theme.obstacles.find(obstacle => obstacle.size[0] === 1 && obstacle.size[2] === 1)
    const land = useMemo(() => prebuilt(`forest-ground:${theme.id}`, () => buildGround(theme)), [theme])
    const ground = useMemo(() => new THREE.MeshStandardMaterial({ map: floorTexture(), vertexColors: true, ...reliefMaps(floorTexture(), { strength: 1.6, roughness: 0.99 }) }), [])
    const shafts = quality === 'high' ? SHAFTS : SHAFTS.slice(0, 2)
    return <group name="forest-theme">
        <Afterglow way={[SUN[0], SUN[2]]} visible={visible} />
        <group ref={skyRef}><SkyDome top="#4f7fc0" bottom="#f4c088" horizon="#ffd6a0" sun={SUN} sunColor="#ffd28a" moon={MOON} /></group>
        <mesh geometry={land} material={ground} />
        <group ref={treelineRef}><Treeline /></group>
        <DeepWood quality={quality} />
        <Path />
        <Grass theme={theme} quality={quality} />
        <Forest theme={theme} quality={quality} />
        <GroundCover theme={theme} quality={quality} />
        <Rocks theme={theme} />
        {dressed && <SeasonScene photo={photo} screen={world.screen} scene={dressed} light={theme.light.sunPosition} visible={visible} tone="#d8d4cc" />}
        {winter && <WinterGround photo={photo} screen={world.screen} winter={winter} light={theme.light.sunPosition} visible={visible} tone="#b4c2d8" needles={dressedNeedles} dim={quality === 'high' ? null : unshaded} />}
        {bench && <ForestBench bench={bench} />}
        {post && <ForestSignpost post={post} />}
        {stump && <ForestAxe stump={stump} />}
        <ForestFootbridge bark={MATERIALS.bark} at={FOOTBRIDGE} />
        {!season.snow && <Clover quality={quality} />}
        {!season.snow && <group name="butterflies"><Butterflies theme={theme} quality={quality} /></group>}
        <group ref={streamRef} name="stream"><Stream theme={theme} quality={quality} ripples={ripples} /></group>
        <ForestShrine screen={world.screen} photo={photo} portal={world.print} bark={MATERIALS.bark} />
        <group name="shrine"><ShrineBell screen={world.screen} scope={world} active={visible} /></group>
        {bench && <group name="birdhouse"><Birdhouse bench={bench} scope={world} active={visible} /></group>}
        <StoneSkipping scope={world} active={visible} ripples={ripples} />
        <StreamSound active={visible} />
        <group ref={sunRef} name="sun">
            {shafts.map(([x, z, opacity]) => <Shaft key={`${x}${z}`} from={[x + SHAFT.x * 19, SHAFT.y * 19, z + SHAFT.z * 19]} to={[x, 0, z]}
                radiusFrom={0.7} radiusTo={2.1} color="#ffd9a0" opacity={opacity} melt={season.snow ? 0.45 : 0} />)}
            {/* The sun's glare low between the trunks on the right. */}
            <Glow position={[SUN[0] * 60, 6 + SUN[1] * 60, -19 + SUN[2] * 60]} color="#ffc070" size={34} opacity={0.32} softness={2.4} />
        </group>
        <group ref={dustRef}>
            <Motes kind="dust" count={quality === 'high' ? 520 : 180} low={[-14, 0.3, -28]} high={[14, 7, -2]} size={0.035} speed={0.3}
                color="#ffe3a8" opacity={0.7} seed={21} />
        </group>
        <group ref={firefliesRef}>
            <Fireflies count={quality === 'high' ? 300 : 110} low={[-14, 0.25, -28]} high={[14, 3.2, -2]} seed={22} />
        </group>
        <group ref={leavesRef}>
            <FallingLeaves count={Math.round((quality === 'high' ? 110 : 40) * ADRIFT[season.season][2])} low={[-13, 0, -28]} high={[13, 9, -2]} size={0.13} fall={0.75} rest={14}
                color={ADRIFT[season.season][0]} colorB={ADRIFT[season.season][1]} seed={23} />
        </group>
        <GroundMist ref={mistRef} banks={quality === 'high' ? MIST : MIST.filter((_, index) => index % 2 === 0)} />
        <ForestLife world={world} visible={visible} quality={quality} skyRef={skyRef} sunRef={sunRef} firefliesRef={firefliesRef} dustRef={dustRef}
            treelineRef={treelineRef} streamRef={streamRef} leavesRef={leavesRef} mistRef={mistRef} />
        <SettleShaders />
    </group>
}

prebuildWhenIdle([
    floorTexture, pathTexture, barkTexture, meadowTexture, fernTexture, deepWoodShapes, () => crownTexture(), () => boughTexture(SEASON.snow),
    leafPicture, grassPicture, crownBall,
    () => { const theme = museumPhotoTheme('forest'); if (theme) prebuilt(`forest-ground:${theme.id}`, () => buildGround(theme)) },
    () => treelineTexture(...TREELINES.near),
    () => treelineTexture(...TREELINES.far),
    () => { const theme = museumPhotoTheme('forest'); if (theme) buildGrassOnce(theme) },
    () => { const theme = museumPhotoTheme('forest'); if (theme) prebuilt(`forest-trees:${theme.id}:${likelyRoomQuality()}`, () => buildTrees(theme, likelyRoomQuality())) },
    () => { const theme = museumPhotoTheme('forest'); if (theme) prebuilt(`forest-rocks:${theme.id}`, () => buildRocks(theme)) },
    ...['field', 'solid', 'prints', ...(SEASON.festive ? ['fir', 'lights'] : [])].map(piece => () => { const theme = museumPhotoTheme('forest'); if (theme && SEASON.snow) winterOf(theme, likelyRoomQuality())[piece]() }),
])

function buildGrassOnce(theme) {
    const quality = likelyRoomQuality()
    prebuilt(`forest-grass:${theme.id}:${quality}`, () => buildGrass(theme, quality))
}
prebuildSeason('forest', () => forestSeason(likelyRoomQuality(), () => snowLayout(museumPhotoTheme('forest'), likelyRoomQuality())))
