/* eslint-disable react-hooks/immutability -- Shader uniforms are animated in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, Glow, PhotoScreen, SkyDome, paintedTexture, reliefMaps, rockGeometry, stoneSurface, seeded, speckle, useTime } from '../kit'
import { KoiFood, ZenLanterns } from './ZenProps'
import { ZenLife } from './ZenLife'
import { useSeason } from './roomAmbience'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { museumSeason } from '../../../../utils/museumDaylight'
import { likelyRoomQuality, prebuildWhenIdle, prebuilt } from './roomPrebuild'
import { asset, bake, board, compose, craggy, merge, part, pick, taperedTube, underside } from './forestZenGeometry'
import { ZEN_AIR, crownTexture, leafBall, windyFoliage } from './forestFoliage'
import { SEASON, dye, ladenTexture, paleTexture, snowLaden } from './forestSeasons'
import { FallingLeaves, Fireflies, GroundMist } from './ForestAir'
import { WinterGround } from './WinterGround'
import { SeasonScene } from './SeasonScene'
import { prebuildSeason, zenSeason } from './seasonRooms'
import { zenWinter } from './zenDrifts'
import { Azaleas, Koi, ShishiOdoshi, Tsukubai } from './ZenSet'
import { WATER_Y, basinStone, pondBedGeometry, sandGeometry } from './zenShapes'
import { detailed } from './roomSurfaces'
import { Motes } from './Motes'
import { Instances } from './Placed'
import { SettleShaders } from './SettleShaders'
import { Afterglow } from './Afterglow'

// Moon Garden: a raked-sand garden under a full moon. Stone lanterns light
// the stepping stones, a red bridge arches over the koi pond, bamboo rustles
// behind the fence, and the photo glows on a shoji screen inside a
// lantern-lit pavilion.

const SKY = { top: '#0a1230', bottom: '#33375e', horizon: '#4b4a72', moon: [0.3, 0.5, -0.81] }
const MOON = new THREE.Vector3(...SKY.moon).normalize()
const LANTERN_GLOW = '#ffb259'
// The pavilion's roof and beams sit above this, so nothing crosses the photo's top edge.
const ROOF_Y = 5.25

// --------------------------------------------------------------- helpers


const MOSS = new THREE.Color('#4f6a2a')
// Moss on the tops of stones, patchy.
const mossTop = (amount = 1) => (color, point, normal) => {
    const moss = THREE.MathUtils.smoothstep(normal.y, 0.35, 0.85) * (0.6 + 0.4 * Math.sin(point.x * 6.1 + point.z * 4.7)) * amount
    color.lerp(MOSS, THREE.MathUtils.clamp(moss, 0, 0.85))
}
const MOSS_TOP = mossTop
const SNOW = new THREE.Color(2.3, 2.45, 2.65)
// In winter, a dusting of snow where the moss would be (a little on everything that faces up).
const snowTop = (amount = 1) => (color, point, normal) => {
    const snow = THREE.MathUtils.smoothstep(normal.y, 0.45, 0.9) * (0.75 + 0.25 * Math.sin(point.x * 7.3 + point.z * 5.1)) * Math.max(0.55, amount)
    color.lerp(SNOW, THREE.MathUtils.clamp(snow, 0, 0.9))
}

// -------------------------------------------------------------- textures

const sandTexture = () => paintedTexture('zen-sand-2', 1024, (context, size, random) => speckle(context, size, random, {
    base: '#c4c0b4', flecks: ['#b2ad9f', '#d6d2c6', '#a19c8e', '#e4e0d4', '#8f8a7e'],
    blotches: [['rgba(150,146,134,0.1)', 40, 110], ['rgba(220,216,204,0.1)', 40, 110]], count: 90000, flecksSize: [0.6, 2],
}), { repeat: [8, 9] })

const stoneTexture = () => paintedTexture('zen-granite', 512, (context, size, random) => {
    speckle(context, size, random, {
        base: '#a9a69e', flecks: ['#928f88', '#bebbb2', '#78756f', '#cfccc2', '#86837c'],
        blotches: [['rgba(60,60,58,0.4)', 30, 60], ['rgba(170,168,160,0.35)', 30, 50], ['rgba(110,130,80,0.3)', 14, 30]], count: 26000,
    })
    for (let index = 0; index < 30; index += 1) {
        context.strokeStyle = 'rgba(40,40,38,0.55)'
        context.lineWidth = 1 + random()
        let x = random() * size
        let y = random() * size
        context.beginPath(); context.moveTo(x, y)
        for (let step = 0; step < 6; step += 1) { x += (random() - 0.5) * 40; y += (random() - 0.5) * 40; context.lineTo(x, y) }
        context.stroke()
    }
}, { repeat: [2, 2] })

// Cushion moss: tight little domes, lit on top and dark between, in a few greens.
const mossTexture = () => paintedTexture('zen-moss-2', 512, (context, size, random) => {
    speckle(context, size, random, {
        base: '#2c3f18', flecks: ['#3a5220', '#22320f', '#4a6426'],
        blotches: [['rgba(110,140,60,0.25)', 30, 60], ['rgba(16,24,8,0.3)', 30, 50]], count: 6000, flecksSize: [1, 2],
    })
    for (let index = 0; index < 2600; index += 1) {
        const x = random() * size
        const y = random() * size
        const r = 3 + random() * 7
        const tone = random()
        const top = tone < 0.4 ? [120, 150, 60] : tone < 0.8 ? [96, 128, 46] : [140, 150, 70]
        for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
            if (x + dx < -r || x + dx > size + r || y + dy < -r || y + dy > size + r) continue
            const gradient = context.createRadialGradient(x + dx - r * 0.3, y + dy - r * 0.35, 0, x + dx, y + dy, r)
            gradient.addColorStop(0, `rgba(${top[0]},${top[1]},${top[2]},0.95)`)
            gradient.addColorStop(0.65, 'rgba(58,82,30,0.9)')
            gradient.addColorStop(1, 'rgba(20,30,10,0)')
            context.fillStyle = gradient
            context.fillRect(x + dx - r, y + dy - r, r * 2, r * 2)
        }
    }
}, { repeat: [2.5, 2.5] })

const earthTexture = () => paintedTexture('zen-earth', 512, (context, size, random) => speckle(context, size, random, {
    base: '#262c1a', flecks: ['#323a20', '#1c2012', '#3a4224', '#2a2416'],
    blotches: [['rgba(60,80,34,0.5)', 30, 70], ['rgba(20,18,12,0.5)', 30, 60]], count: 20000, flecksSize: [1, 3],
}), { repeat: [60, 60] })

// Aged cedar: fine straight grain with darker streaks.
const woodTexture = () => paintedTexture('zen-wood-2', 512, (context, size, random) => {
    context.fillStyle = '#8a6448'
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 320; index += 1) {
        context.strokeStyle = pick(random, ['rgba(60,38,24,0.5)', 'rgba(140,104,76,0.45)', 'rgba(44,26,16,0.45)', 'rgba(110,80,56,0.4)'])
        context.lineWidth = 0.8 + random() * 2.4
        const y = random() * size
        context.beginPath(); context.moveTo(0, y)
        for (let x = 0; x <= size; x += 32) context.lineTo(x, y + Math.sin(x * 0.012 + y * 0.1) * 3)
        context.stroke()
    }
    for (let index = 0; index < 6; index += 1) {
        const x = random() * size
        const y = random() * size
        context.fillStyle = 'rgba(40,24,14,0.6)'
        context.beginPath(); context.ellipse(x, y, 9 + random() * 6, 3 + random() * 2, 0, 0, Math.PI * 2); context.fill()
    }
})

// Deck boards: grain across, a dark seam between boards.
const deckTexture = () => paintedTexture('zen-deck', 512, (context, size, random) => {
    context.drawImage(woodTexture().userData.canvas, 0, 0)
    for (let y = 0; y < size; y += size / 8) {
        context.fillStyle = 'rgba(20,12,8,0.8)'
        context.fillRect(0, y, size, 3)
        context.fillStyle = `rgba(${random() < 0.5 ? '255,230,200' : '30,20,12'},0.08)`
        context.fillRect(0, y + 3, size, size / 8 - 3)
    }
}, { repeat: [3, 1.4] })

// Kawara roof tiles: rounded columns in overlapping courses.
const tileTexture = () => paintedTexture('zen-tiles', 512, context => {
    const columns = 6
    const rows = 8
    const w = 512 / columns
    const h = 512 / rows
    for (let column = 0; column < columns; column += 1) {
        const gradient = context.createLinearGradient(column * w, 0, (column + 1) * w, 0)
        gradient.addColorStop(0, '#24282e')
        gradient.addColorStop(0.3, '#6a7280')
        gradient.addColorStop(0.55, '#8a92a0')
        gradient.addColorStop(0.85, '#3a4048')
        gradient.addColorStop(1, '#14161a')
        context.fillStyle = gradient
        context.fillRect(column * w, 0, w, 512)
    }
    for (let row = 0; row < rows; row += 1) {
        const shade = context.createLinearGradient(0, row * h, 0, (row + 1) * h)
        shade.addColorStop(0, 'rgba(0,0,0,0)')
        shade.addColorStop(0.8, 'rgba(0,0,0,0.25)')
        shade.addColorStop(1, 'rgba(0,0,0,0.75)')
        context.fillStyle = shade
        context.fillRect(0, row * h, 512, h)
    }
}, { repeat: [6, 2] })

// Shoji paper with its kumiko lattice, glowing from within.
const shojiTexture = () => paintedTexture('zen-shoji', 512, (context, size, random) => {
    const glow = context.createRadialGradient(size / 2, size / 2, 20, size / 2, size / 2, size * 0.75)
    glow.addColorStop(0, '#fff0d0')
    glow.addColorStop(1, '#e8c890')
    context.fillStyle = glow
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 900; index += 1) {
        context.strokeStyle = 'rgba(200,170,120,0.18)'
        context.lineWidth = 0.6
        const x = random() * size
        const y = random() * size
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + (random() - 0.5) * 30, y + (random() - 0.5) * 30); context.stroke()
    }
    context.fillStyle = '#2a1a10'
    for (let column = 0; column <= 4; column += 1) context.fillRect(column * size / 4 - 4, 0, 8, size)
    for (let row = 0; row <= 6; row += 1) context.fillRect(0, row * size / 6 - 4, size, 8)
})

// Chochin: red paper over bamboo ribs, black caps (u around, v up).
const chochinTexture = () => paintedTexture('zen-chochin', 512, context => {
    const body = context.createLinearGradient(0, 0, 512, 0)
    body.addColorStop(0, '#c83a24')
    body.addColorStop(0.25, '#ff7a4a')
    body.addColorStop(0.5, '#c83a24')
    body.addColorStop(0.75, '#ff7a4a')
    body.addColorStop(1, '#c83a24')
    context.fillStyle = body
    context.fillRect(0, 0, 512, 512)
    context.fillStyle = 'rgba(70,14,8,0.6)'
    for (let y = 40; y < 470; y += 22) context.fillRect(0, y, 512, 3)
    context.fillStyle = '#140c08'
    context.fillRect(0, 0, 512, 40)
    context.fillRect(0, 472, 512, 40)
    // A pale mon on each side.
    for (const x of [128, 384]) {
        context.fillStyle = 'rgba(255,236,200,0.85)'
        context.beginPath(); context.arc(x, 256, 70, 0, Math.PI * 2); context.fill()
        context.fillStyle = '#c83a24'
        for (let petal = 0; petal < 5; petal += 1) {
            const a = petal / 5 * Math.PI * 2
            context.beginPath(); context.arc(x + Math.cos(a) * 30, 256 + Math.sin(a) * 30, 20, 0, Math.PI * 2); context.fill()
        }
    }
})

// Green bamboo with a node at each tile (u around, v up the stalk).
const bambooTexture = (key, repeat, light) => paintedTexture(key, 256, (context, size, random) => {
    context.fillStyle = light ? '#c8b880' : '#7a9a44'
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 120; index += 1) {
        context.fillStyle = `rgba(${light ? '120,100,60' : '40,70,20'},${0.15 + random() * 0.2})`
        context.fillRect(random() * size, 0, 1 + random() * 2, size)
    }
    context.fillStyle = light ? '#7a6a40' : '#3a5420'
    context.fillRect(0, size * 0.48, size, 7)
    context.fillStyle = light ? '#e8d8a0' : '#a8c060'
    context.fillRect(0, size * 0.48 - 4, size, 4)
    const shade = context.createLinearGradient(0, size * 0.5, 0, size * 0.7)
    shade.addColorStop(0, 'rgba(0,0,0,0.25)')
    shade.addColorStop(1, 'rgba(0,0,0,0)')
    context.fillStyle = shade
    context.fillRect(0, size * 0.5, size, size * 0.2)
}, { repeat })

// Sprays of long narrow bamboo leaves.
const bambooLeafTexture = () => paintedTexture('zen-bamboo-leaves', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    for (let spray = 0; spray < 9; spray += 1) {
        const x = 60 + random() * (size - 120)
        const y = 60 + random() * (size - 120)
        for (let index = 0; index < 7; index += 1) {
            const angle = Math.PI * 0.35 + (random() - 0.5) * 1.8 + (index % 2 ? 0 : Math.PI)
            const length = 70 + random() * 70
            context.save()
            context.translate(x, y)
            context.rotate(angle)
            context.fillStyle = pick(random, ['#3f6a26', '#4f7a2e', '#5a8434', '#35581e'])
            context.beginPath()
            context.moveTo(0, 0)
            context.quadraticCurveTo(length * 0.4, -9, length, 0)
            context.quadraticCurveTo(length * 0.4, 9, 0, 0)
            context.fill()
            context.restore()
        }
    }
})

// The grove beyond the planted stalks, painted on a ring: stalks crowding
// back into green shade under a ragged crown of leaves (clear above it).
const groveTexture = () => {
    const texture = paintedTexture(`zen-grove-${SEASON.snow ? 'snow' : 'green'}`, 1024, (context, size, random) => {
        context.clearRect(0, 0, size, size)
        const crown = x => size * (0.16 + 0.05 * Math.sin(x / size * Math.PI * 2 * 3 + 1) + 0.03 * Math.sin(x / size * Math.PI * 2 * 11))
        const depth = context.createLinearGradient(0, size * 0.2, 0, size)
        depth.addColorStop(0, '#2e4220')
        depth.addColorStop(1, '#1a2612')
        context.fillStyle = depth
        context.fillRect(0, size * 0.32, size, size * 0.68)
        // Stalks, the far ones darker and thinner, a node every so often.
        for (let layer = 0; layer < 3; layer += 1) {
            for (let index = 0; index < 90; index += 1) {
                const x = random() * size
                const w = 2 + layer * 2 + random() * 2
                const top = crown(x) + random() * size * 0.12
                const tone = 70 + layer * 35 + random() * 30
                for (const dx of [-size, 0, size]) {
                    context.fillStyle = `rgb(${tone * 0.86},${tone * 0.94},${tone * 0.56})`
                    context.fillRect(x + dx, top, w, size - top)
                    context.fillStyle = 'rgba(20,30,10,0.6)'
                    for (let y = top + 30 + random() * 40; y < size; y += 50 + random() * 30) context.fillRect(x + dx - 1, y, w + 2, 2)
                }
            }
        }
        // The crown: sprays of narrow leaves, dark below, catching light above.
        for (let index = 0; index < 5200; index += 1) {
            const x = random() * size
            const y = crown(x) + Math.pow(random(), 1.6) * size * 0.5
            const length = 6 + random() * 12
            const lit = y < crown(x) + size * 0.08 && random() < 0.5
            context.fillStyle = lit ? pick(random, ['#6f9a3c', '#86a84a', '#5c8a30']) : pick(random, ['#243a18', '#2e4a1e', '#3a5a24', '#1c3012'])
            const angle = Math.PI * 0.5 + (random() - 0.5) * 2.2
            for (const dx of [-size, 0, size]) {
                context.save()
                context.translate(x + dx, y)
                context.rotate(angle)
                context.beginPath(); context.ellipse(length / 2, 0, length / 2, 1.4, 0, 0, Math.PI * 2); context.fill()
                context.restore()
            }
        }
        // A night's snow along the sprays, thickest on the crown.
        if (SEASON.snow) for (let index = 0; index < 5200; index += 1) {
            const x = random() * size
            const y = crown(x) + Math.pow(random(), 1.9) * size * 0.5
            const length = 5 + random() * 12
            context.fillStyle = pick(random, ['#f4f8ff', '#dfe8f4', '#c4d2e4', '#ffffff'])
            for (const dx of [-size, 0, size]) {
                context.save()
                context.translate(x + dx, y)
                context.rotate((random() - 0.5) * 1.1 + 0.25)
                context.beginPath(); context.ellipse(length / 2, 0, length / 2, 1.7, 0, 0, Math.PI * 2); context.fill()
                context.restore()
            }
        }
    }, { repeat: [7, 1] })
    texture.wrapT = THREE.ClampToEdgeWrapping
    return texture
}

// Japanese maple leaves: seven narrow, pointed lobes fanned from the stalk,
// pale so instance colours give the red (each leaf a little lighter or darker).
const mapleTexture = () => paintedTexture('zen-maple-3', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    context.strokeStyle = '#3a2418'
    context.lineWidth = 2
    for (let index = 0; index < 8; index += 1) {
        const angle = random() * Math.PI * 2
        context.beginPath(); context.moveTo(size / 2, size / 2); context.lineTo(size / 2 + Math.cos(angle) * size * 0.4, size / 2 + Math.sin(angle) * size * 0.4); context.stroke()
    }
    for (let index = 0; index < 360; index += 1) {
        const r = Math.sqrt(random()) * size * 0.45
        const a = random() * Math.PI * 2
        const s = 15 + random() * 11
        const tone = 150 + index / 360 * 80 + random() * 25
        context.save()
        context.translate(size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r)
        context.rotate(random() * Math.PI * 2)
        context.fillStyle = `rgb(${tone},${tone * (0.7 + random() * 0.25)},${tone * 0.66})`
        for (let lobe = 0; lobe < 7; lobe += 1) {
            const spread = (lobe - 3) / 3
            const length = s * (1 - 0.45 * Math.abs(spread) ** 1.5)
            context.save()
            context.rotate(spread * 2.1)
            context.beginPath()
            context.moveTo(0, 0)
            context.quadraticCurveTo(length * 0.5, -s * 0.16, length, 0)
            context.quadraticCurveTo(length * 0.5, s * 0.16, 0, 0)
            context.fill()
            context.restore()
        }
        context.strokeStyle = 'rgba(70,20,12,0.6)'
        context.lineWidth = 1
        context.beginPath(); context.moveTo(0, 0); context.lineTo(-s * 0.7, 0); context.stroke()
        context.restore()
    }
})

// One fallen petal or leaf (white; instance colours tint it).
const fallenTexture = () => paintedTexture('zen-fallen', 64, context => {
    context.clearRect(0, 0, 64, 64)
    context.fillStyle = '#ffffff'
    context.beginPath()
    context.moveTo(32, 60)
    context.bezierCurveTo(4, 44, 6, 10, 26, 6)
    context.lineTo(32, 13)
    context.lineTo(38, 6)
    context.bezierCurveTo(58, 10, 60, 44, 32, 60)
    context.fill()
    context.strokeStyle = 'rgba(120,80,80,0.35)'
    context.lineWidth = 2
    context.beginPath(); context.moveTo(32, 58); context.lineTo(32, 16); context.stroke()
})

// Cherry bark: smooth reddish grey, banded with horizontal lenticels, a few
// shallow cracks and pale lichen (u round the trunk, v up it in metres).
const zenBarkTexture = () => paintedTexture('zen-bark', 512, (context, size, random) => {
    speckle(context, size, random, {
        base: '#6c5a52', flecks: ['#5a4842', '#7a6860', '#4a3a36', '#847268'],
        blotches: [['rgba(40,30,28,0.35)', 30, 60], ['rgba(150,140,130,0.25)', 24, 50]], count: 9000, flecksSize: [1, 3],
    })
    for (let index = 0; index < 420; index += 1) {
        const x = random() * size
        const y = random() * size
        const w = 8 + random() * 30
        context.fillStyle = `rgba(${random() < 0.5 ? '40,26,22' : '170,150,130'},${0.45 + random() * 0.35})`
        for (const dx of [-size, 0, size]) context.fillRect(x + dx, y, w, 2 + random() * 2.5)
    }
    for (let index = 0; index < 26; index += 1) {
        const x0 = random() * size
        const p = random() * 6
        context.strokeStyle = 'rgba(30,20,18,0.5)'
        context.lineWidth = 1 + random() * 1.5
        context.beginPath()
        for (let y = 0; y <= size; y += 8) context.lineTo(x0 + 6 * Math.sin(y / size * Math.PI * 2 + p) + 2 * Math.sin(y / size * Math.PI * 10 + p), y)
        context.stroke()
    }
    for (let index = 0; index < 40; index += 1) {
        const x = random() * size
        const y = random() * size
        context.fillStyle = 'rgba(170,180,150,0.35)'
        context.beginPath(); context.ellipse(x, y, 4 + random() * 10, 3 + random() * 6, 0, 0, Math.PI * 2); context.fill()
    }
}, { repeat: [2, 1] })

// Cherry blossom in full flower: bunches of five-petalled blooms, blushing at
// their hearts, the shaded ones behind a deeper pink, a few young leaves.
const blossomTexture = () => paintedTexture('zen-blossom-3', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    context.strokeStyle = '#5a3a34'
    context.lineWidth = 3
    for (let index = 0; index < 7; index += 1) {
        const angle = index / 7 * Math.PI * 2 + random() * 0.6
        context.beginPath(); context.moveTo(size / 2, size / 2)
        context.quadraticCurveTo(size / 2 + Math.cos(angle + 0.3) * size * 0.2, size / 2 + Math.sin(angle + 0.3) * size * 0.2, size / 2 + Math.cos(angle) * size * 0.42, size / 2 + Math.sin(angle) * size * 0.42); context.stroke()
    }
    const petals = [['#d989a6', '#c26b8c'], ['#eba9c0', '#d983a2'], ['#f6c8d6', '#e79ab4'], ['#fde4ec', '#f3b3c8'], ['#fff6f8', '#f7c4d4']]
    for (let index = 0; index < 330; index += 1) {
        const late = index / 330
        const angle = random() * Math.PI * 2
        const r = Math.sqrt(random()) * size * 0.45 * (0.82 + 0.18 * Math.sin(angle * 5))
        const x = size / 2 + Math.cos(angle) * r
        const y = size / 2 + Math.sin(angle) * r
        const s = 10 + random() * 7
        const [rim, heart] = petals[Math.min(petals.length - 1, Math.floor(late * 3.4 + random() * 1.8))]
        if (random() < 0.05) {
            context.fillStyle = '#a8784a'
            context.beginPath(); context.ellipse(x, y, s * 1.3, s * 0.45, random() * 6, 0, Math.PI * 2); context.fill()
            continue
        }
        context.save()
        context.translate(x, y)
        context.rotate(random() * 6)
        context.scale(1, 0.62 + random() * 0.38)
        for (let petal = 0; petal < 5; petal += 1) {
            context.rotate(Math.PI * 2 / 5)
            const tone = context.createLinearGradient(0, 0, 0, -s)
            tone.addColorStop(0, heart); tone.addColorStop(0.55, rim); tone.addColorStop(1, rim)
            context.fillStyle = tone
            context.beginPath(); context.moveTo(0, 0)
            context.bezierCurveTo(-s * 0.75, -s * 0.35, -s * 0.5, -s * 1.05, -s * 0.12, -s); context.lineTo(0, -s * 0.86); context.lineTo(s * 0.12, -s)
            context.bezierCurveTo(s * 0.5, -s * 1.05, s * 0.75, -s * 0.35, 0, 0); context.fill()
        }
        context.strokeStyle = '#b84a6c'
        context.lineWidth = 1
        for (let thread = 0; thread < 5; thread += 1) { context.rotate(1.26); context.beginPath(); context.moveTo(0, 0); context.lineTo(0, -s * 0.42); context.stroke() }
        context.restore()
    }
})

// A lily pad from above: veins forking out from the stalk to a bronzed rim, a waxy bloom between them.
const padTexture = () => paintedTexture('zen-lilypad-2', 256, (context, size, random) => {
    const c = 128
    const fill = context.createRadialGradient(c, c, 6, c, c, 128)
    fill.addColorStop(0, '#7f9a4a')
    fill.addColorStop(0.35, '#4f7436')
    fill.addColorStop(0.86, '#36562a')
    fill.addColorStop(1, '#6a4a2c')
    context.fillStyle = fill
    context.fillRect(0, 0, 256, 256)
    for (let index = 0; index < 500; index += 1) {
        const a = random() * Math.PI * 2
        const r = Math.sqrt(random()) * 124
        context.fillStyle = random() < 0.5 ? 'rgba(150,176,96,0.16)' : 'rgba(24,40,18,0.18)'
        context.beginPath(); context.ellipse(c + Math.cos(a) * r, c + Math.sin(a) * r, 3 + random() * 8, 2 + random() * 3, a, 0, Math.PI * 2); context.fill()
    }
    context.strokeStyle = 'rgba(160,186,108,0.5)'
    for (let index = 0; index < 15; index += 1) {
        const a = index / 15 * Math.PI * 2 + 0.1
        const at = (r, turn = 0) => [c + Math.cos(a + turn) * r, c + Math.sin(a + turn) * r]
        context.lineWidth = 1.6
        context.beginPath(); context.moveTo(c, c); context.lineTo(...at(72)); context.stroke()
        context.lineWidth = 0.9
        for (const turn of [-0.13, 0.13]) { context.beginPath(); context.moveTo(...at(70)); context.lineTo(...at(122, turn)); context.stroke() }
    }
})

// ------------------------------------------------------------- materials

// The cherry flowers in spring, is green in summer, turns gold in autumn and stands
// under snow in winter; the maples open green in spring.
const inFlower = SEASON.blossom
const blossomPicture = () => inFlower ? blossomTexture() : paleTexture('forest-crown', crownTexture(), { keep: 0.1 })
const maplePicture = () => SEASON.blossom ? paleTexture('zen-maple', mapleTexture()) : mapleTexture()
const CHERRY = { summer: [['#6fa63c', '#a4cc5a'], ['#5c9434', '#8cbc4c'], ['#7ab044', '#b4d668']], autumn: [['#f0a020', '#ffd04a'], ['#e8741c', '#f6b430'], ['#f2bc34', '#dc6a20']], winter: [['#e6eef6', '#ffffff', 0.9], ['#dce8f4', '#f4f8fc', 0.8]] }[SEASON.season]
const MAPLES = { spring: [['#b8ea3a', '#dcf870', 0.45], ['#96d832', '#ccf05c', 0.4], ['#c8ee4c', '#f0b858', 0.4]], winter: [['#e6eef6', '#ffffff', 0.7], ['#d6e2ee', '#f4f8fc', 0.6]] }[SEASON.season]
// What lies on the sand under the cherry: [colours, how many times the summer's, how far it reaches, size].
const UNDER_CHERRY = {
    spring: [['#f08ab0', '#f8b4cc', '#e8709c', '#ffd6e4', '#f49cbc'], 3.4, 5.6, 2],
    summer: [['#7a9a44', '#a8b85a', '#5f8434'], 0.12, 3.8, 1.6],
    autumn: [['#f0a020', '#e87a1c', '#ffcc40', '#c85a18', '#d89a28'], 1.5, 4.8, 2.3],
    winter: [['#ffffff', '#eef4fa'], 0.2, 3, 1],
}[SEASON.season]
const UNDER_MAPLES = {
    spring: [['#b8dc4a', '#d8b85a', '#96c83a'], 0.25, 2.4, 1],
    summer: [['#c81e24', '#e0402a', '#a01820', '#d86a2a', '#8a2a1a'], 1, 2.6, 1],
    autumn: [['#e01e20', '#f0502a', '#b01820', '#f0802a', '#c83418'], 4.2, 4.4, 2.5],
    winter: [['#8a2a1a', '#a01820', '#6a2a1e'], 0.6, 2.6, 1],
}[SEASON.season]
// The leaves in the air round each: [shape, colour, other colour, share].
const FALLING = {
    spring: { cherry: ['petal', '#f59abc', '#ffd8e6', 1.5], maples: ['maple', '#b8dc4a', '#e8d070', 0.3] },
    summer: { cherry: ['leaf', '#8ab84c', '#c8d870', 0.12], maples: ['maple', '#d8402a', '#ff9a44', 1] },
    autumn: { cherry: ['leaf', '#f0a020', '#ffd04a', 0.6], maples: ['maple', '#d8242a', '#ff8a34', 1.6] },
    winter: { cherry: ['petal', '#ffffff', '#eef4fa', 0.3], maples: ['petal', '#ffffff', '#eef4fa', 0.4] },
}[SEASON.season]

const BAMBOO_BEND = [0.016, 1.75, 0.03]
const MATERIALS = {
    get stone() {
        return this._stone ??= stoneSurface(new THREE.MeshStandardMaterial({ color: '#dcdad2', roughness: 0.82, vertexColors: true }), { scale: 2.6, cleft: 0.35, moss: 0.3, mossColor: '#5c6f36', dark: '#77746c', light: '#e4e0d4' })
    },
    get pebble() { return this._pebble ??= new THREE.MeshStandardMaterial({ map: stoneTexture(), ...reliefMaps(stoneTexture(), { strength: 3, roughness: [0.8, 0.4] }) }) },
    get moss() { return this._moss ??= new THREE.MeshStandardMaterial({ map: mossTexture(), ...reliefMaps(mossTexture(), { strength: 4, roughness: [1, 0.85] }), color: '#c8d2b4', vertexColors: true }) },
    get wood() {
        return this._wood ??= new THREE.MeshStandardMaterial({ map: woodTexture(), ...reliefMaps(woodTexture(), { strength: 2.2, roughness: [0.85, 0.6] }), vertexColors: true })
    },
    get deck() { return this._deck ??= new THREE.MeshStandardMaterial({ map: deckTexture(), ...reliefMaps(deckTexture(), { strength: 2.4, roughness: [0.8, 0.5] }), color: '#b08a6a' }) },
    // The wood's own relief, filled and polished.
    get lacquer() {
        return this._lacquer ??= new THREE.MeshStandardMaterial({ map: woodTexture(), ...reliefMaps(woodTexture(), { strength: 2.2, roughness: [0.85, 0.6] }), roughness: 0.56, normalScale: new THREE.Vector2(0.55, 0.55), vertexColors: true })
    },
    get tiles() { return this._tiles ??= new THREE.MeshStandardMaterial({ map: tileTexture(), ...reliefMaps(tileTexture(), { strength: 3, roughness: [0.7, 0.35] }), metalness: 0.25, side: THREE.DoubleSide }) },
    get shoji() { return this._shoji ??= new THREE.MeshBasicMaterial({ map: shojiTexture(), color: '#d8a868', toneMapped: false }) },
    get chochin() { return this._chochin ??= new THREE.MeshBasicMaterial({ map: chochinTexture(), toneMapped: false }) },
    get bark() { return this._bark ??= new THREE.MeshStandardMaterial({ map: zenBarkTexture(), ...reliefMaps(zenBarkTexture(), { strength: 3, roughness: [0.95, 0.75] }), color: new THREE.Color(1.9, 1.75, 1.65), vertexColors: true }) },
    // Everything that grows leaves shares the wind and the glade's foliage program.
    get blossom() { return this._blossom ??= windyFoliage(blossomPicture(), { air: ZEN_AIR, bend: [0.035, 1, 0.045], through: 0.5 }) },
    get maple() { return this._maple ??= windyFoliage(maplePicture(), { air: ZEN_AIR, bend: [0.04, 1, 0.05], through: 0.9 }) },
    // Tall canes lean and spring back from the root, their leaves with them.
    get stalk() { return this._stalk ??= windyFoliage(bambooTexture('zen-bamboo-stalk', [1, 7], false), { air: ZEN_AIR, bend: BAMBOO_BEND, through: 0.12 }, { roughness: 0.42 }) },
    get bambooLeaves() { return this._bambooLeaves ??= windyFoliage(SEASON.snow ? ladenTexture('zen-bamboo', bambooLeafTexture(), 4) : bambooLeafTexture(), { air: ZEN_AIR, bend: BAMBOO_BEND, through: 0.8 }) },
    get fallen() { return this._fallen ??= new THREE.MeshStandardMaterial({ map: fallenTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }) },
    get grove() { return this._grove ??= new THREE.MeshStandardMaterial({ map: groveTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, emissive: '#18262a', emissiveMap: groveTexture(), emissiveIntensity: 1.6 }) },
    get fence() { return this._fence ??= staggered(new THREE.MeshStandardMaterial({ map: bambooTexture('zen-bamboo-fence', [1, 2], true), roughness: 0.5, color: '#b0a088' })) },
    get cord() { return this._cord ??= detailed('cloth', { color: '#ffffff', roughness: 0.95 }, { tile: 0.06 }) },
    get rail() { return this._rail ??= new THREE.MeshStandardMaterial({ map: bambooTexture('zen-bamboo-rail', [8, 1], true), roughness: 0.5, vertexColors: true, color: '#b0a088' }) },
    get pad() { return this._pad ??= new THREE.MeshStandardMaterial({ map: padTexture(), roughness: 0.35, side: THREE.DoubleSide, color: new THREE.Color(1.7, 1.7, 1.5) }) },
    // Petals veined and flushed paler at the edges.
    get lotus() {
        return this._lotus ??= detailed('leaf', { vertexColors: true, roughness: 0.5, emissive: '#5a2040', emissiveIntensity: 0.5, side: THREE.DoubleSide },
            { tile: 0.08, stain: ['#f4dce6', 0.3] })
    },
    get pondBed() { return this._pondBed ??= new THREE.MeshStandardMaterial({ map: stoneTexture(), ...reliefMaps(stoneTexture(), { strength: 3, roughness: [0.8, 0.4] }), roughness: 1.4, color: '#5e6650' }) },
    // Cast bronze lanterns with verdigris; dark forged iron.
    get bronze() { return this._bronze ??= detailed('bronze', { color: '#c89a52', roughness: 0.42, metalness: 0.65, vertexColors: true }) },
    get iron() { return this._iron ??= detailed('iron', { color: '#1a1410', roughness: 0.7, metalness: 0.4 }) },
    // The roof's underside: dark boarded soffit.
    get soffit() { return this._soffit ??= detailed('timber', { color: '#2a1a12', roughness: 0.9, side: THREE.DoubleSide }, { tile: 1.2 }) },
}

// Instanced canes with their nodes at their own heights (the texture shifted
// up each cane by an amount from where it stands), not in one level line.
function staggered(material) {
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
#if defined(USE_INSTANCING) && defined(USE_MAP)
vMapUv.y += fract(instanceMatrix[3].x * 3.71 + instanceMatrix[3].z * 2.93);
#endif`)
    }
    material.customProgramCacheKey = () => 'zen-staggered'
    return material
}

// ------------------------------------------------------------------ sand

// Raked sand: straight furrows across the garden that turn into rings round
// every stone, lantern, the basin and the pond. The furrows are computed per
// pixel from world position, so they stay crisp, and fade into plain grain
// where they would shimmer in the distance.
function sandMaterial(rings, [pondX, pondZ, pondW, pondD]) {
    const texture = sandTexture()
    const material = new THREE.MeshStandardMaterial({ map: texture, ...reliefMaps(texture, { strength: 1.3, roughness: [0.95, 0.88] }) })
    material.onBeforeCompile = shader => {
        shader.uniforms.rakeRings = { value: rings.map(([x, z, rx, rz]) => new THREE.Vector4(x, z, rx, rz)) }
        shader.uniforms.pondEdge = { value: new THREE.Vector4(pondX, pondZ, pondW / 2, pondD / 2) }
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vRakeWorld;')
            .replace('#include <project_vertex>', '#include <project_vertex>\nvRakeWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
varying vec3 vRakeWorld;
uniform vec4 rakeRings[${rings.length}];
uniform vec4 pondEdge;
${GLSL_NOISE}
vec2 rakeGrad;
float rakeHeight;
void rake() {
vec2 p = vRakeWorld.xz;
float d = 1e3;
vec2 away = vec2(0.0, 1.0);
for (int i = 0; i < ${rings.length}; i++) {
vec4 r = rakeRings[i];
vec2 q = (p - r.xy) / r.zw;
float di = (length(q) - 1.0) * min(r.z, r.w);
if (di < d) { d = di; away = normalize(q / r.zw + 1e-5); }
}
const float period = 0.13;
float ring = smoothstep(1.45, 1.05, d);
// Raked by hand: the straight furrows waver a little, the rings breathe.
float wander = 0.035 * sin(p.x * 1.3 + 0.7) + 0.02 * sin(p.x * 3.1 + p.y * 0.4);
float phase = mix((p.y + wander) / period, max(d + 0.012 * sin(atan(away.y, away.x) * 5.0 + d * 3.0), 0.0) / period, ring);
float fade = 1.0 - smoothstep(0.22, 0.55, fwidth(phase));
// A flattened band where the rake turns from rings to lines.
fade *= 1.0 - 0.6 * smoothstep(0.0, 0.5, ring) * smoothstep(1.0, 0.5, ring);
fade *= 0.7 + 0.45 * kitNoise(vec3(p * 0.7, 3.3));
rakeHeight = sin(phase * 6.2831853) * fade;
rakeGrad = mix(vec2(0.0, 1.0), away, ring) * cos(phase * 6.2831853) * fade;
}`)
            .replace('#include <map_fragment>', `#include <map_fragment>
rake();
diffuseColor.rgb *= 1.0 + 0.2 * rakeHeight;
// Broad, faint changes of tone: warmer and cooler drifts, a darker scuff here and there.
float drift = kitNoise(vec3(vRakeWorld.xz * 0.2, 1.7));
// Damp and darker in a band round the pond, drying out unevenly.
vec2 pondQ = (vRakeWorld.xz - pondEdge.xy) / pondEdge.zw;
float damp = 1.0 - smoothstep(0.0, 0.42 + 0.18 * kitNoise(vec3(vRakeWorld.xz * 1.1, 7.0)), (length(pondQ) - 1.0) * min(pondEdge.z, pondEdge.w));
diffuseColor.rgb *= mix(vec3(1.0), vec3(0.8, 0.8, 0.76), damp);
diffuseColor.rgb *= (0.9 + 0.14 * drift + 0.05 * kitNoise(vec3(vRakeWorld.xz * 1.4, 4.1))) * mix(vec3(0.97, 0.99, 1.03), vec3(1.03, 1.0, 0.93), drift);`)
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize(normal + (viewMatrix * vec4(-rakeGrad.x * 0.8, 0.0, -rakeGrad.y * 0.8, 0.0)).xyz);`)
    }
    material.customProgramCacheKey = () => `zen-sand-2-${rings.length}`
    return material
}

// ------------------------------------------------------------------ stones

// Everything carved or found in stone, merged into one mesh: the rock
// groups, the stepping stones, the pond's rim, the four lanterns and the
// basin. Moss settles on the tops. (The lanterns' fires are ZenLanterns.)
// Old stone: darker under its overhangs and toward the ground, streaked
// where rain runs off, in patchy tones; then moss (or snow) on the tops.
const weathered = (top, amount) => {
    const settle = top(amount)
    return (color, point, normal) => {
        const streak = 0.5 + 0.5 * Math.sin(point.x * 31 + point.z * 27) * Math.sin(point.y * 3.1 + point.x * 5)
        color.multiplyScalar((normal.y < -0.3 ? 0.62 : 1) * (0.8 + 0.2 * Math.min(1, point.y / 0.9)) * (0.88 + 0.12 * streak))
        settle(color, point, normal)
    }
}

function lanternParts(parts, x, z, random, top = mossTop) {
    const at = (geometry, y, rotation = [0, 0, 0], scale = 1) => parts.push(part(geometry, compose([x, y, z], rotation, scale), '#e0ddd4', weathered(top, 0.7)))
    const turn = random() * 0.5
    at(new THREE.CylinderGeometry(0.42, 0.48, 0.22, 6), 0.11, [0, turn, 0])
    at(new THREE.CylinderGeometry(0.3, 0.36, 0.1, 6), 0.27, [0, turn, 0])
    at(new THREE.CylinderGeometry(0.11, 0.13, 0.75, 10), 0.69)
    at(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 10), 0.75)
    at(new THREE.CylinderGeometry(0.36, 0.24, 0.16, 6), 1.14, [0, turn, 0])
    // The fire box's six chamfered posts, and a band round the shaft.
    for (let corner = 0; corner < 6; corner += 1) {
        const a = turn + corner * Math.PI / 3 + Math.PI / 6
        parts.push(part(board(0.065, 0.36, 0.065, 0.012), compose([x + Math.cos(a) * 0.21, 1.4, z - Math.sin(a) * 0.21], [0, a, 0]), '#e0ddd4', weathered(top, 0)))
    }
    at(new THREE.CylinderGeometry(0.125, 0.125, 0.04, 12), 0.5)
    at(new THREE.CylinderGeometry(0.26, 0.26, 0.05, 6), 1.6, [0, turn, 0])
    // Kasa: a hexagonal roof, its slopes sagging between ridges that run out
    // to corners turned up into knobs (warabi-de).
    const roof = new THREE.CylinderGeometry(0.07, 0.58, 0.28, 18, 4)
    const position = roof.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const px = position.getX(index)
        const pz = position.getZ(index)
        const r = Math.hypot(px, pz)
        // Toward a corner (every 60 degrees) the roof reaches further and lifts.
        const corner = Math.cos(((Math.atan2(pz, px) % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3) * 6 - Math.PI) * 0.5 + 0.5
        const t = THREE.MathUtils.clamp((r - 0.07) / 0.51, 0, 1)
        const reach = 1 + 0.08 * corner * t
        position.setXYZ(index, px * reach, position.getY(index) - 0.05 * Math.sin(Math.PI * t) * (1 - corner) + 0.09 * corner * t ** 3 + (r > 0.5 ? 0.04 : 0), pz * reach)
    }
    roof.computeVertexNormals()
    parts.push(part(roof, compose([x, 1.76, z], [0, turn + Math.PI / 6, 0]), '#e0ddd4', weathered(top, 0.3)))
    at(new THREE.CylinderGeometry(0.55, 0.5, 0.05, 6), 1.64, [0, turn, 0])
    for (let corner = 0; corner < 6; corner += 1) {
        const a = turn + corner * Math.PI / 3
        parts.push(part(new THREE.SphereGeometry(0.035, 8, 6), compose([x + Math.cos(a) * 0.615, 1.775, z - Math.sin(a) * 0.615], [0, -a, 0.5], [1.3, 1, 0.9]), '#e0ddd4', top(0.3)))
    }
    // The hoju: a jewel with a drawn-up point on a lotus collar.
    at(new THREE.CylinderGeometry(0.07, 0.1, 0.08, 8), 1.93)
    at(new THREE.LatheGeometry(HOJU, 14), 1.97)
}

const HOJU = Array.from({ length: 12 }, (_, index) => {
    const t = index / 11
    return new THREE.Vector2(Math.max(0.11 * Math.sin(Math.PI * t ** 0.8) ** 0.9, 0.075 * (1 - t / 0.15)), t * 0.26)
})

// A soft mound of moss with a lobed edge, its top lumpy with cushions,
// tucked down at the rim so it meets the sand (no hard facets).
function mossMound(seed) {
    const random = seeded(seed)
    const phases = Array.from({ length: 6 }, () => random() * 6)
    const geometry = new THREE.SphereGeometry(1, 48, 10, 0, Math.PI * 2, 0, Math.PI / 2)
    const position = geometry.getAttribute('position')
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index)
        const z = position.getZ(index)
        const y = position.getY(index)
        const a = Math.atan2(z, x)
        const lobe = 1 + 0.12 * Math.sin(a * 3 + phases[0]) + 0.07 * Math.sin(a * 5 + phases[1]) + 0.04 * Math.sin(a * 9 + phases[2])
        const lumps = 1 + y * (0.35 * Math.sin(x * 7 + phases[3]) * Math.sin(z * 6 + phases[4]) + 0.2 * Math.sin(x * 13 + z * 11 + phases[5]))
        position.setXYZ(index, x * lobe, y * lumps, z * lobe)
        uv.setXY(index, x * lobe * 0.5, z * lobe * 0.5)
    }
    geometry.computeVertexNormals()
    return geometry
}
// Moss shading: lighter on the crowns of the cushions, darker in the
// hollows and where it tucks into the sand, patchy in tone.
const DRY_MOSS = new THREE.Color('#d8d090')
const MOSS_SHADE = (color, point, normal) => {
    const patch = 0.5 + 0.5 * Math.sin(point.x * 2.3 + point.z * 1.7) * Math.sin(point.x * 0.9 - point.z * 2.9)
    color.multiplyScalar(0.62 + 0.38 * Math.max(0, normal.y) + 0.12 * patch)
    color.lerp(DRY_MOSS, 0.12 * (1 - patch))
}

// The garden's stones take tens of milliseconds to shape, too long for the
// frame the visitor steps in on. They are built once per theme and season,
// first in idle time as soon as this room's code has loaded.
const stoneSets = new Map()

function zenStones(theme, winter) {
    const key = `${theme.id}:${winter ? 'winter' : 'plain'}`
    if (!stoneSets.has(key)) stoneSets.set(key, buildStones(theme, winter))
    return stoneSets.get(key)
}

function buildStones(theme, winter) {
    {
        const mossTop = winter ? snowTop : MOSS_TOP
        const random = seeded(909)
        const parts = []
        const mossParts = []
        const obstacles = theme.obstacles
        // Rock groups: a main stone and two companions, sitting in moss.
        const groups = [obstacles[6], obstacles[7], obstacles[15]].filter(Boolean)
        groups.forEach(({ position: [x, , z], size: [w, , d], rotationY }, index) => {
            asset(`rock-group-${index}`)
            parts.push(part(craggy(rockGeometry(40 + index, 1, 4, 0.9), 40 + index, 0.05), compose([x, 0.1, z], [0, rotationY, 0], [w * 0.5, 0.95 + index * 0.15, d * 0.5]), '#d8d4cc', mossTop(0.8)))
            for (let extra = 0; extra < 2; extra += 1) {
                const a = rotationY + extra * 2.6 + random()
                const s = 0.25 + random() * 0.25
                parts.push(part(craggy(rockGeometry(50 + index * 4 + extra, 1, 3), extra, 0.07), compose([x + Math.cos(a) * w * 0.6, 0.02, z - Math.sin(a) * d * 0.6], [0, random() * 6, 0], [s * 1.3, s, s]),
                    '#d8d4cc', mossTop(0.8)))
            }
            mossParts.push(part(mossMound(60 + index), compose([x, -0.03, z], [0, rotationY, 0], [w * 0.7, 0.22, d * 0.7]), '#ffffff', MOSS_SHADE))
        })
        // Stepping stones up the middle to the pavilion's steps.
        for (let index = 0; index < 15; index += 1) {
            asset(`step-${index}`)
            const s = 0.42 + random() * 0.14
            parts.push(part(craggy(rockGeometry(70 + index, 1, 3, 0.3), index, 0.03), compose([Math.sin(index * 0.7) * 0.6, 0.0, -3.0 - index * 1.27], [0, random() * 3, 0], [s, 0.09, s * 0.85]),
                '#ffffff', mossTop(0.08)))
        }
        // The pond's rim of stones.
        const pond = obstacles[0]
        const [px, , pz] = pond.position
        const [pw, , pd] = pond.size
        // Stones of mixed sizes laid edge to edge round it (each set by the
        // last one's width), dark and wet along the waterline, mossy on top.
        const WET = new THREE.Color('#5a5850')
        const rimShade = (color, point, normal) => {
            mossTop(1)(color, point, normal)
            const inward = Math.hypot((point.x - px) / (pw / 2), (point.z - pz) / (pd / 2)) < 1.06
            if (inward) color.lerp(WET, THREE.MathUtils.clamp(1 - (point.y - 0.0) / 0.12, 0, 0.75))
        }
        // Each stone's actual reach along the rim (its rough sides stick out
        // past its scale) sets the next one's place, so neighbours meet
        // rather than run into each other; the gap left at the end of the
        // ring is shared out between them.
        const rim = []
        let a = 0
        let previous = 0
        for (let index = 0; index < 80; index += 1) {
            const big = random() < 0.3
            const s = big ? 0.42 + random() * 0.14 : 0.2 + random() * 0.14
            const flat = random() < 0.45
            const geometry = craggy(rockGeometry(100 + index, 1, 2), index, 0.08)
            geometry.computeBoundingBox()
            const { min, max } = geometry.boundingBox
            // Metres of ring per radian here (the pond is an ellipse).
            const radius = Math.hypot(Math.sin(a) * pw * 0.52, Math.cos(a) * pd * 0.52) * 1.04
            // How far it reaches each way along the ring, turned a little off it.
            const turn = (random() - 0.5) * 0.3
            const across = Math.max(-min.z, max.z) * s * Math.abs(Math.sin(turn))
            const reach = x => x * s * 1.25 * Math.cos(turn) + across
            // Round the ring the next stone lies off this one's -x side.
            if (index) a += (previous + reach(max.x)) / radius
            if (index && a + (reach(-min.x) + rim[0].back) / radius > Math.PI * 2) { geometry.dispose(); break }
            previous = reach(-min.x)
            rim.push({ a, big, s, flat, geometry, back: reach(max.x), turn })
        }
        const slack = (Math.PI * 2 - rim.at(-1).a - (previous + rim[0].back) / (pd * 0.52 * 1.04)) / rim.length
        rim.forEach(({ a, big, s, flat, geometry, turn }, index) => {
            asset(`pond-rim-${index}`)
            const angle = a + Math.max(0, slack) * index
            const at = [px + Math.cos(angle) * pw * 0.52 * (1 + (big ? 0.04 : -0.02)), 0.02, pz + Math.sin(angle) * pd * 0.52 * (1 + (big ? 0.04 : -0.02))]
            parts.push(part(geometry, compose(at, [0, Math.PI / 2 - angle + turn, 0], [s * 1.25, s * (flat ? 0.4 : 0.62), s]), '#c8c4bc', rimShade))
        })
        asset('pond-moss')
        mossParts.push(part(new THREE.RingGeometry(1, 1.12, 48, 1).rotateX(-Math.PI / 2), compose([px, 0.012, pz], [0, 0, 0], [pw * 0.5, 1, pd * 0.5]), '#ffffff', MOSS_SHADE))
        // Stone lanterns, with moss at their feet.
        obstacles.slice(2, 6).forEach(({ position: [x, , z] }, index) => {
            asset(`lantern-${index}`)
            lanternParts(parts, x, z, random, mossTop)
            mossParts.push(part(mossMound(131 + index), compose([x, -0.03, z], [0, random() * 6, 0], [0.72, 0.16, 0.68]), '#ffffff', MOSS_SHADE))
        })
        // Tsukubai: a low basin among three stones.
        const basin = obstacles[12]
        if (basin) {
            asset('basin')
            const [bx, , bz] = basin.position
            parts.push(part(basinStone(random), compose([bx, 0, bz]), '#d0ccc4', mossTop(0.5)))
            for (const [dx, dz, s] of [[-0.75, 0.35, 0.36], [0.4, 0.68, 0.28], [0.1, -0.7, 0.3]]) {
                parts.push(part(craggy(rockGeometry(150 + Math.round(dx * 10), 1, 3), dx * 10, 0.07), compose([bx + dx, 0.02, bz + dz], [0, random() * 6, 0], [s * 1.3, s, s]), '#d0ccc4', mossTop(0.9)))
            }
            mossParts.push(part(mossMound(160), compose([bx, -0.03, bz], [0, 0, 0], [1.1, 0.2, 0.95]), '#ffffff', MOSS_SHADE))
        }
        // Flagstones under the entrance, edged with long kerb stones.
        asset('entrance-paving')
        const rows = [[-0.15, 0.85], [-1.05, 0.75], [-1.85, 0.7]]
        for (const [z0, depth] of rows) {
            let x = -2.0
            while (x < 1.95) {
                const w = Math.min(0.7 + random() * 0.6, 2.0 - x)
                parts.push(part(new THREE.BoxGeometry(w - 0.07, 0.06, depth - 0.07), compose([x + w / 2, 0.03, z0 - depth / 2], [0, (random() - 0.5) * 0.03, 0]),
                    pick(random, ['#e8e4dc', '#d8d4cc', '#f0ece4', '#cfcac2'])))
                x += w
            }
        }
        for (const side of [-1, 1]) parts.push(part(new THREE.BoxGeometry(0.2, 0.12, 2.75), compose([side * 2.12, 0.06, -1.25]), '#c8c4bc', mossTop(0.3)))
        for (const side of [-1, 1]) parts.push(part(new THREE.BoxGeometry(1.55, 0.12, 0.2), compose([side * 1.37, 0.06, -2.7]), '#c8c4bc', mossTop(0.3)))
        return { stones: merge(parts), moss: merge(mossParts) }
    }
}

function Stones({ theme, winter }) {
    const { stones, moss } = useMemo(() => zenStones(theme, winter), [theme, winter])
    return <group name="stones">
        <mesh geometry={stones} material={MATERIALS.stone} />
        <mesh name="moss" geometry={moss} material={MATERIALS.moss} />
    </group>
}

// -------------------------------------------------------------------- pond

const POND = /* glsl */`
uniform float time; uniform vec3 moonColour; uniform vec3 moonDir; uniform vec3 warmColour; uniform vec4 warm[4]; uniform vec4 drops[6];
uniform vec3 skyLow; uniform vec3 skyHigh; uniform float breeze; uniform vec3 sunColour; uniform vec3 grove; uniform vec4 arch; uniform float daylight;
varying vec2 vUv; varying vec3 vWorld;
${GLSL_NOISE}
// How high the water stands: a slow swell, small wind ripples, rings where koi
// touch the surface, and where food lands.
float wind;
float surface(vec2 at) {
vec2 p = (at - arch.xy) / arch.w;
float h = (kitNoise(vec3(at * 1.1, time * 0.22)) - 0.5) * 0.06 + (kitNoise(vec3(at * 3.7 + vec2(-time * 0.25, time * 0.12), time * 0.3)) - 0.5) * 0.016;
h += wind * (kitNoise(vec3(at.x * 9.0 + time * 4.0, at.y * 13.0, time * 1.6)) - 0.5) * 0.05;
for (int i = 0; i < 3; i++) {
float fi = float(i);
float turn = floor(time * 0.16 + fi * 0.37);
float t = fract(time * 0.16 + fi * 0.37);
vec2 c = vec2(sin(fi * 2.1 + turn * 1.7), cos(fi * 1.7 + turn * 2.3)) * vec2(1.6, 1.3);
float d = length(at - arch.xy - c) - t * 1.9;
h += sin(d * 30.0) * exp(-abs(d) * 9.0) * (1.0 - t) * (1.0 - t) * 0.011;
}
for (int i = 0; i < 6; i++) {
float age = time - drops[i].z;
if (age < 0.0 || age > 2.8) continue;
float d = length(at - drops[i].xy) - age * 0.5;
h += drops[i].w * sin(d * 42.0) * exp(-abs(d) * 11.0) * (1.0 - age / 2.8) * smoothstep(0.0, 0.1, age) * 0.022;
}
return h;
}
// The red bridge mirrored: where the bounced ray meets its near and far sides.
float archAt(float x) { float u = (x - arch.z) / 8.4; return u > 0.0 && u < 1.0 ? 0.18 + 1.25 * pow(sin(3.14159 * u), 0.85) : -9.0; }
vec4 side(vec3 from, vec3 ray, float z) {
float t = (z - from.z) / ray.z;
if (t < 0.0) return vec4(0.0, 0.0, 0.0, -1.0);
vec3 hit = from + ray * t;
float y = hit.y - archAt(hit.x);
float beam = step(abs(y + 0.12), 0.12);
float u = (hit.x - arch.z) / 8.4;
float rail = step(abs(y - 0.86), 0.05) + step(abs(y - 0.45), 0.035) + step(abs(fract(u * 7.14) - 0.5), 0.045) * step(0.0, y) * step(y, 0.9);
return vec4(vec3(0.42, 0.045, 0.03) * (0.45 + 0.75 * step(0.3, y)), min(1.0, beam + rail));
}
void main() {
vec2 p = (vUv - 0.5) * 2.0;
float r = length(p);
wind = breeze * smoothstep(0.35, 0.65, kitNoise(vec3(vWorld.xz * 0.9 - vec2(-time * 0.8, 0.0), time * 0.2)));
vec3 view = normalize(cameraPosition - vWorld);
float h = surface(vWorld.xz);
vec3 normal = normalize(vec3((h - surface(vWorld.xz + vec2(0.03, 0.0))) / 0.03, 1.0, (h - surface(vWorld.xz + vec2(0.0, 0.03))) / 0.03));
float fresnel = 0.05 + 0.95 * pow(1.0 - clamp(dot(view, normal), 0.0, 1.0), 4.0);
vec3 bounce = reflect(-view, normal);
bounce.y = abs(bounce.y);
// The garden upside down: bamboo with its canes, ragged at the top, then the sky.
float angle = atan(bounce.x, bounce.z);
float edge = 0.4 + 0.1 * kitNoise(vec3(angle * 9.0, 1.0, 2.0)) + 0.05 * kitNoise(vec3(angle * 40.0, 1.0, 5.0));
float canes = 0.55 + 0.75 * kitNoise(vec3(angle * 60.0, bounce.y * 2.0, 3.0));
vec3 mirrored = mix(grove * canes * (0.55 + bounce.y), mix(skyLow, skyHigh, clamp(bounce.y, 0.0, 1.0)), smoothstep(edge - 0.02, edge + 0.05, bounce.y));
float facing = max(dot(bounce, moonDir), 0.0);
mirrored += moonColour * (smoothstep(0.9965, 0.9985, facing) * 3.0 + pow(facing, 60.0) * 0.35 + pow(facing, 6.0) * 0.06);
// Nearest thing first: the far side of the bridge, its deck from below, then the near side over both.
float towards = bounce.z > 0.0 ? 1.0 : -1.0;
vec4 far = side(vWorld, bounce, arch.y + 0.78 * towards);
vec4 near = side(vWorld, bounce, arch.y - 0.78 * towards);
vec3 red = vec3(1.0) * (0.35 + 0.65 * daylight);
if (far.a > 0.5) mirrored = far.rgb * red;
float t0 = (arch.y - 0.78 * towards - vWorld.z) / bounce.z;
float t1 = (arch.y + 0.78 * towards - vWorld.z) / bounce.z;
vec3 in0 = vWorld + bounce * max(t0, 0.0); vec3 in1 = vWorld + bounce * max(t1, 0.0);
if (t1 > 0.0 && in0.y < archAt(in0.x) && in1.y > archAt(in1.x) - 0.05) mirrored = vec3(0.075, 0.045, 0.03) * red;
if (near.a > 0.5) mirrored = near.rgb * red;
// The water itself: green and clear, light netted on the bed where the day reaches it.
float depth = smoothstep(1.0, 0.45, r);
vec3 body = mix(vec3(0.05, 0.07, 0.035), vec3(0.012, 0.045, 0.034), depth) * (0.25 + 1.15 * daylight);
vec2 bedAt = vWorld.xz - view.xz / max(view.y, 0.35) * 0.3 + normal.xz * 0.6;
float net = 1.0 - abs(kitNoise(vec3(bedAt * 2.6 + 0.4 * kitNoise(vec3(bedAt * 1.3, time * 0.2)), time * 0.35)) * 2.0 - 1.0);
body += sunColour * pow(net, 16.0) * 0.2 * daylight * (0.4 + 0.6 * depth);
vec3 colour = mix(body, mirrored, clamp(fresnel * 1.25 + 0.12, 0.0, 1.0));
// Lantern light trembling on the water nearest to them.
for (int i = 0; i < 4; i++) {
float d = length(vWorld.xz - warm[i].xy);
float broken = smoothstep(0.35, 0.75, kitNoise(vec3(vWorld.xz * vec2(7.0, 11.0) + normal.xz * 14.0, time * 0.9)));
colour += warmColour * warm[i].z * exp(-d * 1.25) * (0.15 + 1.2 * broken) * (1.0 - 0.75 * daylight);
}
// Crests of the rings catch the sky.
colour += (skyLow + skyHigh) * smoothstep(0.03, 0.14, length(normal.xz)) * 0.22;
colour *= mix(0.55, 1.0, smoothstep(1.0, 0.86, r));
float alpha = clamp(mix(0.3, 0.42, depth) + fresnel * 1.1, 0.0, 0.97);
gl_FragColor = vec4(colour, max(alpha, smoothstep(0.9, 1.0, r) * 0.9));
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`

// The lanterns whose light trembles on the water (warm[0] and warm[1]); the
// bridge's two (warm[2], warm[3]) never go out.
const POND_LANTERNS = [[0, 0.35], [2, 0.3]]

// A lily pad: notched, dished a little at its middle, its rim turned up here and there.
function lilyPad() {
    const pad = new THREE.RingGeometry(0.02, 1, 28, 4, 0.18, Math.PI * 2 - 0.36)
    const position = pad.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index)
        const y = position.getY(index)
        const r = Math.hypot(x, y)
        const a = Math.atan2(y, x)
        const k = 1 + 0.035 * Math.sin(a * 5 + 1)
        position.setXYZ(index, x * k, y * k, 0.03 * r + 0.1 * Math.max(0, r - 0.8) / 0.2 * (0.45 + 0.55 * Math.sin(a * 3 + 0.6)))
    }
    pad.rotateX(-Math.PI / 2)
    pad.computeVertexNormals()
    return pad
}

function Pond({ obstacle, garden, piers }) {
    const [x, , z] = obstacle.position
    const [width, , depth] = obstacle.size
    const water = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, moonColour: { value: new THREE.Color('#d8e2ff') }, moonDir: { value: MOON.clone() },
            warmColour: { value: new THREE.Color('#ff9a4a') },
            warm: { value: [[-3.2, -9.2, 0.35], [-3.2, -14.2, 0.3], [-2.4, -10.5, 0.25], [-10.6, -10.5, 0.25]].map(([a, b, c]) => new THREE.Vector4(a, b, c, 0)) },
            drops: { value: garden.drops }, skyLow: { value: new THREE.Color(0.05, 0.07, 0.16) }, skyHigh: { value: new THREE.Color(0.12, 0.14, 0.28) },
            breeze: { value: 0 }, sunColour: { value: new THREE.Color('#fff0d8') }, grove: { value: new THREE.Color('#243c18') }, daylight: { value: 0 },
            // The pond's centre, where the bridge starts, and the pond's half-depth.
            arch: { value: new THREE.Vector4(x, z, x - 4.2, depth / 2) } },
        vertexShader: 'varying vec2 vUv; varying vec3 vWorld; void main(){ vUv = uv; vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: POND, fog: false, transparent: true, depthWrite: false,
    }), [garden, x, z, depth])
    useTime([water])
    // ZenLife tints its sky by the time of day and ruffles it in a breeze.
    useLayoutEffect(() => {
        garden.water = water
        return () => { if (garden.water === water) garden.water = null }
    }, [garden, water])
    useFrame(() => {
        POND_LANTERNS.forEach(([lantern, strength], index) => { water.uniforms.warm.value[index].z = strength * garden.lanterns[lantern] })
    })
    const { pads, flowers } = useMemo(() => {
        const random = seeded(4)
        const items = []
        const blooms = []
        for (let index = 0; index < 60; index += 1) {
            const a = random() * Math.PI * 2
            const r = 0.4 + random() * 0.55
            const position = [x + Math.cos(a) * r * width * 0.45, WATER_Y + 0.008 + (index % 3) * 0.004, z + Math.sin(a) * r * depth * 0.42]
            if (Math.abs(position[2] - z) < 1.1) continue
            const s = 0.14 + random() * random() * 0.34
            if (items.some(({ position: [ox, , oz], scale }) => Math.hypot(ox - position[0], oz - position[2]) < (scale + s) * 0.8)) continue
            items.push({ position, rotation: [0, random() * 6, 0], scale: s, color: pick(random, ['#ffffff', '#e8e0a8', '#c8d0a0', '#d0b088']) })
            if (s > 0.2 && random() < 0.6) blooms.push({ position: [position[0], WATER_Y - 0.012, position[2]], rotation: [0, random() * 6, 0], scale: 0.8 + random() * 0.5 })
        }
        return { pads: items, flowers: blooms }
    }, [x, z, width, depth])
    const geometries = useMemo(() => {
        const petals = []
        for (let ring = 0; ring < 2; ring += 1) for (let index = 0; index < 7; index += 1) {
            const a = index / 7 * Math.PI * 2 + ring * 0.45
            const petal = new THREE.SphereGeometry(0.06, 8, 6).scale(0.55, 0.35, 1)
            petals.push(part(petal, compose([Math.cos(a) * 0.05 * (1 - ring * 0.4), 0.04 + ring * 0.03, -Math.sin(a) * 0.05 * (1 - ring * 0.4)], [0.9 - ring * 0.4, a + Math.PI / 2, 0]),
                ring ? '#ffe0ec' : '#f08ab0'))
        }
        petals.push(part(new THREE.SphereGeometry(0.025, 8, 6), compose([0, 0.06, 0]), '#ffd040'))
        return {
            pad: lilyPad(),
            lotus: merge(petals),
        }
    }, [])
    const bed = useMemo(() => pondBedGeometry(width / 2, depth / 2), [width, depth])
    useLayoutEffect(() => () => bed.dispose(), [bed])
    return <group name="pond">
        <mesh name="pond-bed" geometry={bed} material={MATERIALS.pondBed} position={[x, 0, z]} />
        <mesh name="pond-water" material={water} position={[x, WATER_Y, z]} rotation={[-Math.PI / 2, 0, 0]} scale={[width / 2, depth / 2, 1]}>
            <circleGeometry args={[1, 64]} />
        </mesh>
        <group name="lily"><Instances geometry={geometries.pad} material={MATERIALS.pad} items={pads} /></group>
        <group name="lily"><Instances geometry={geometries.lotus} material={MATERIALS.lotus} items={flowers} /></group>
        <Koi center={[x, z]} radius={[width * 0.3, depth * 0.28]} bounds={[width * 0.4, depth * 0.38]} feed={garden.feed} piers={piers} />
    </group>
}

// ------------------------------------------------------------------ bridge

// A taiko-bashi: a red lacquered drum bridge arching over the pond, with
// railings, bronze giboshi on the end posts and a lantern at each end.
// The giboshi's onion: swelling from its collar, then drawn up to a point.
const GIBOSHI = Array.from({ length: 13 }, (_, index) => {
    const u = Math.min(1, index / 9)
    const r = index > 9 ? 0.008 - (index - 9) * 0.002 : 0.035 * (1 - u) + 0.008 * u + 0.058 * Math.sin(Math.PI * u) ** 0.9
    return new THREE.Vector2(r, index > 9 ? 0.18 + (index - 9) * 0.022 : u * 0.18)
})

const BRIDGE_ARCH = u => 0.18 + 1.25 * Math.sin(Math.PI * u) ** 0.85
function buildBridge(obstacle) {
    const [cx, , cz] = obstacle.position
    const length = obstacle.size[0] - 0.2
    {
        asset('bridge')
        const red = []
        const planks = []
        const bronze = []
        const steps = 28
        const arch = BRIDGE_ARCH
        const point = u => [cx - length / 2 + u * length, arch(u)]
        const slope = u => Math.atan2(arch(u + 0.01) - arch(u - 0.01), length * 0.02)
        for (let index = 0; index < steps; index += 1) {
            const u = (index + 0.5) / steps
            const [x, y] = point(u)
            const tilt = slope(u)
            const segment = length / steps / Math.cos(tilt)
            planks.push(part(new THREE.BoxGeometry(segment * 0.94, 0.07, 1.5), compose([x, y, cz], [0, 0, tilt]), '#ffffff'))
            for (const side of [-1, 1]) {
                // Side beams below the deck, and top and middle rails.
                red.push(part(new THREE.BoxGeometry(segment + 0.02, 0.22, 0.1), compose([x, y - 0.12, cz + side * 0.78], [0, 0, tilt]), '#c0341e'))
                red.push(part(new THREE.BoxGeometry(segment + 0.02, 0.07, 0.08), compose([x, y + 0.86, cz + side * 0.74], [0, 0, tilt]), '#c0341e'))
                red.push(part(new THREE.BoxGeometry(segment + 0.02, 0.05, 0.05), compose([x, y + 0.45, cz + side * 0.74], [0, 0, tilt]), '#c0341e'))
            }
        }
        for (let index = 0; index <= 7; index += 1) {
            const u = index / 7 * 0.98 + 0.01
            const [x, y] = point(u)
            for (const side of [-1, 1]) {
                const end = index === 0 || index === 7
                red.push(part(new THREE.BoxGeometry(end ? 0.14 : 0.09, end ? 1.15 : 0.95, end ? 0.14 : 0.09), compose([x, y + (end ? 0.5 : 0.42), cz + side * 0.74]), '#c0341e'))
                if (end) {
                    // Giboshi: a bronze onion finial on a collar, its tip drawn up into a point.
                    bronze.push(part(new THREE.CylinderGeometry(0.082, 0.082, 0.05, 14), compose([x, y + 1.075, cz + side * 0.74]), '#8a6a34'))
                    bronze.push(part(new THREE.LatheGeometry(GIBOSHI, 14), compose([x, y + 1.1, cz + side * 0.74]), '#ffffff'))
                }
            }
        }
        // Piers standing in the water: pairs of squared timber posts, a cap
        // beam under the deck and a tie through both, dark and slimed green
        // at the waterline, with iron bands at their heads.
        const waterline = (color, at) => {
            const below = THREE.MathUtils.smoothstep(WATER_Y + 0.06 - at.y, 0, 0.1)
            color.lerp(MOSS, 0.55 * Math.exp(-((at.y - WATER_Y - 0.02) ** 2) * 900)).multiplyScalar(1 - 0.45 * below)
        }
        for (const u of [0.22, 0.5, 0.78]) {
            const [x, y] = point(u)
            const top = y - 0.2 - 0.1 * Math.abs(Math.sin(slope(u)))
            for (const side of [-1, 1]) {
                planks.push(part(board(0.15, top + 0.46, 0.15, 0.02), compose([x, (top - 0.46) / 2, cz + side * 0.6], [0, 0.05 * side, 0]), '#7a5a42', waterline))
                planks.push(part(board(0.17, 0.035, 0.17, 0.006), compose([x, top - 0.06, cz + side * 0.6]), '#2a2420'))
            }
            planks.push(part(board(0.14, 0.13, 1.55, 0.02), compose([x, top + 0.065, cz]), '#6a4a36'))
            planks.push(part(board(0.08, 0.1, 1.42, 0.015), compose([x, Math.min(top - 0.35, WATER_Y + 0.42), cz]), '#6a4a36', waterline))
        }
        // An andon at each end: a post, a stone foot, a shelf, a paper box in a
        // dark iron frame under a little hipped roof (one mesh per material).
        const iron = []
        const foot = []
        const paper = []
        for (const [index, [ex]] of [point(0.005), point(0.995)].entries()) {
            const at = compose([ex + (index ? -0.1 : 0.1), 0, cz + 1.0])
            const piece = (list, geometry, position, rotation, colour = '#ffffff') => list.push(part(geometry, at.clone().multiply(compose(position, rotation)), colour))
            piece(planks, new THREE.BoxGeometry(0.1, 1.16, 0.1), [0, 0.58, 0], undefined, '#4a3628')
            piece(foot, new THREE.CylinderGeometry(0.13, 0.16, 0.08, 8), [0, 0.04, 0])
            piece(iron, new THREE.BoxGeometry(0.28, 0.03, 0.28), [0, 1.16, 0])
            piece(paper, new THREE.BoxGeometry(0.2, 0.24, 0.2), [0, 1.295, 0])
            for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) piece(iron, new THREE.BoxGeometry(0.022, 0.25, 0.022), [a * 0.105, 1.295, b * 0.105])
            for (const y of [1.21, 1.38]) piece(iron, new THREE.BoxGeometry(0.235, 0.014, 0.235), [0, y, 0])
            piece(iron, new THREE.ConeGeometry(0.22, 0.15, 4), [0, 1.47, 0], [0, Math.PI / 4, 0])
            piece(iron, new THREE.SphereGeometry(0.022, 8, 6), [0, 1.565, 0])
        }
        return { red: merge(red), planks: merge(planks), bronze: merge(bronze), iron: merge(iron), foot: merge(foot), paper: merge(paper), ends: [point(0.005), point(0.995)] }
    }
}

function Bridge({ obstacle }) {
    const cz = obstacle.position[2]
    const geometry = useMemo(() => prebuilt(`zen-bridge:${obstacle.position}:${obstacle.size}`, () => buildBridge(obstacle)), [obstacle])
    return <group name="bridge">
        <mesh geometry={geometry.red} material={MATERIALS.lacquer} />
        <mesh geometry={geometry.planks} material={MATERIALS.wood} />
        <mesh geometry={geometry.bronze} material={MATERIALS.bronze} />
        <mesh geometry={geometry.iron} material={MATERIALS.iron} />
        <mesh geometry={geometry.foot} material={MATERIALS.pebble} />
        <mesh geometry={geometry.paper} material={MATERIALS.shoji} />
        {geometry.ends.map(([x], index) => <Glow key={index} position={[x + (index ? -0.1 : 0.1), 1.3, cz + 1.0]} color={LANTERN_GLOW} size={2} opacity={0.6} />)}
    </group>
}

// ------------------------------------------------------------------- trees

// Bark darkening and greening toward the roots.
// The bark's ridges catch the light, its furrows stay dark (from how far
// each point stands out from the trunk's line).
const BARK_SHADE = (color, point, normal) => MOSS_FOOT(color.multiplyScalar(0.82 + 0.18 * Math.abs(normal.y) + 0.12 * Math.sin(point.y * 23 + Math.atan2(normal.z, normal.x) * 5)), point)
const MOSS_FOOT = (color, point) => color.lerp(MOSS, THREE.MathUtils.clamp(0.5 - point.y * 0.9, 0, 0.45)).multiplyScalar(0.75 + 0.25 * THREE.MathUtils.clamp(point.y, 0, 1))

// A gnarled ornamental tree: a curving trunk, arching limbs and a canopy of
// cards. Returns its wood (merged parts) and canopy cards.
function gnarled(random, [x, z], { height, spread, limbs, masses, squash, colours, wood, foliage, bark = '#ffffff', wears = null }) {
    const lean = random() * Math.PI * 2
    const trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(Math.cos(lean) * 0.3, height * 0.35, Math.sin(lean) * 0.3),
        new THREE.Vector3(-Math.cos(lean) * 0.2, height * 0.65, -Math.sin(lean) * 0.15), new THREE.Vector3(Math.cos(lean) * 0.35, height, Math.sin(lean) * 0.2),
    ])
    // A tapering trunk that flares into roots at the sand, its bark ridged.
    const flare = t => 1 + 0.9 * Math.max(0, 1 - t / 0.09) ** 2
    // Ridged, slightly twisting bark and buttressed roots at the foot.
    wood.push(part(taperedTube(trunkCurve, 32, t => 0.25 * (1 - 0.45 * t) * flare(t), 20,
        { wobble: (t, a) => 1 + 0.06 * Math.sin(a * 5 + t * 9) + 0.25 * Math.max(0, 1 - t / 0.09) * Math.max(0, Math.sin(a * 4 + 1))
            + 0.045 * (Math.abs(Math.sin(a * 5 + t * 4 + 0.8 * Math.sin(t * 23 + a * 2))) - 0.6) }), compose([x, 0, z]), bark, BARK_SHADE))
    const centres = []
    for (let index = 0; index < limbs; index += 1) {
        const start = trunkCurve.getPoint(0.45 + index * 0.5 / limbs)
        const angle = index * 2.4 + random()
        const end = start.clone().add(new THREE.Vector3(Math.cos(angle) * spread, 0.7 + random() * 0.9, Math.sin(angle) * spread))
        const middle = start.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 0.45, 0))
        const limb = new THREE.QuadraticBezierCurve3(start, middle, end)
        wood.push(part(taperedTube(limb, 12, t => 0.1 * (1 - 0.65 * t), 7), compose([x, 0, z]), bark))
        centres.push(end)
        // Forking branches off the limb, thinning out into the crown.
        for (const along of [0.5, 0.75, 1]) {
            const from = limb.getPoint(along)
            const turn = angle + (random() - 0.5) * 2.2
            const reach = spread * (0.3 + random() * 0.25)
            const to = from.clone().add(new THREE.Vector3(Math.cos(turn) * reach, 0.3 + random() * 0.6, Math.sin(turn) * reach))
            const bend = from.clone().lerp(to, 0.5).add(new THREE.Vector3((random() - 0.5) * 0.3, 0.2, (random() - 0.5) * 0.3))
            const radius = 0.1 * (1 - 0.65 * along) * 0.75
            wood.push(part(taperedTube(new THREE.QuadraticBezierCurve3(from, bend, to), 6, t => radius * (1 - 0.7 * t), 5), compose([x, 0, z]), bark))
            if (along < 1) centres.push(to)
        }
    }
    centres.push(trunkCurve.getPoint(1).add(new THREE.Vector3(0, 0.4, 0)))
    // Clouds of leaf at the end of every branch, smaller ones filling between, paler on top.
    for (let index = 0; index < masses; index += 1) {
        const first = index < centres.length
        const c = centres[index % centres.length]
        const offset = new THREE.Vector3(random() * 2 - 1, (random() * 2 - 1) * squash, random() * 2 - 1).multiplyScalar(first ? 0.1 : spread * 0.34)
        const size = spread * (first ? 0.34 + random() * 0.1 : 0.2 + random() * 0.12)
        const colour = pick(random, colours).clone().multiplyScalar((0.78 + 0.16 * THREE.MathUtils.clamp((c.y + offset.y - height * 0.8) / 1.4, 0, 1.4)) * (0.92 + random() * 0.16))
        if (wears) dye(colour, wears[index % wears.length], (index * 0.618) % 1, 0.85)
        foliage.push({ position: [x + c.x + offset.x, c.y + offset.y + size * 0.15, z + c.z + offset.z], rotation: [(random() - 0.5) * 0.5, random() * 6.28, (random() - 0.5) * 0.5],
            scale: [size, size * squash, size], color: colour })
    }
}

const shades = (list, gain) => list.map(colour => new THREE.Color(colour).multiplyScalar(gain))
function buildTrees(theme, quality) {
    {
        const random = seeded(15)
        const woodParts = []
        const blossomCards = []
        const mapleCards = []
        const many = quality === 'high' ? 1 : 0.55
        const sakura = theme.obstacles[1].position
        asset('sakura')
        gnarled(random, [sakura[0], sakura[2]], { height: 3.7, spread: 2.3, limbs: 6, masses: Math.round(58 * many), squash: 0.72,
            colours: shades(['#ffffff', '#fff0f5', '#ffe0ea'], 1.25), wood: woodParts, foliage: blossomCards, wears: CHERRY })
        for (const [number, obstacle] of theme.obstacles.slice(13, 15).entries()) {
            asset(`maple-${number}`)
            gnarled(random, [obstacle.position[0], obstacle.position[2]], { height: 3.1, spread: 2.1, limbs: 5, masses: Math.round(50 * many), squash: 0.5,
                colours: shades(number ? ['#f0602a', '#e8482a', '#ff8a34', '#d8382a'] : ['#e0302a', '#c8242a', '#f0482a', '#b01c26'], 1.3), wood: woodParts, foliage: mapleCards, bark: '#b0aaa8', wears: MAPLES })
        }
        // Petals and leaves fallen on the sand under each tree, thickest near the trunk.
        const fallen = []
        const scatter = ([tx, , tz], usual, [colours, times, reach, large]) => {
            for (let index = 0; index < usual * times; index += 1) {
                const a = random() * Math.PI * 2
                const d = Math.pow(random(), 0.7) * reach
                const s = (0.035 + random() * 0.03) * large
                fallen.push({ position: [tx + Math.cos(a) * d, 0.006 + random() * 0.004, tz + Math.sin(a) * d], rotation: [-Math.PI / 2 + (random() - 0.5) * 0.4, 0, random() * 6],
                    scale: [s, s * 1.2, 1], color: pick(random, colours) })
            }
        }
        scatter(sakura, Math.round(900 * many), UNDER_CHERRY)
        // Dry bamboo leaves blown in under the fence, among the river stones.
        const half = theme.width / 2 + 0.3
        for (let index = 0; index < Math.round(260 * many); index += 1) {
            const s = 0.03 + random() * 0.02
            const edge = random()
            const off = 0.2 + random() ** 2 * 0.9
            const x = edge < 0.75 ? (random() < 0.5 ? -1 : 1) * (half - off) : (random() - 0.5) * (half - 0.4) * 2
            const z = edge < 0.75 ? 0.2 - random() * (theme.length + 0.4) : -theme.length - 0.3 + off
            if (z > -1.4 && Math.abs(x) < 2) continue
            fallen.push({ position: [x, 0.008 + random() * 0.006, z], rotation: [-Math.PI / 2 + (random() - 0.5) * 0.5, 0, random() * 6], scale: [s * 0.45, s * 2.8, 1],
                color: pick(random, ['#b8a878', '#a09060', '#c8b888', '#8a8a58', '#9a7a50']) })
        }
        for (const obstacle of theme.obstacles.slice(13, 15)) scatter(obstacle.position, Math.round(220 * many), UNDER_MAPLES)
        return { wood: merge(woodParts), blossom: blossomCards, maple: mapleCards, fallen }
    }
}

function Trees({ theme, quality, fallingRef }) {
    const { wood, blossom, maple, fallen } = useMemo(() => prebuilt(`zen-trees:${theme.id}:${quality}`, () => buildTrees(theme, quality)), [theme, quality])
    const card = useMemo(() => new THREE.PlaneGeometry(1, 1), [])
    const ball = useMemo(() => prebuilt('forest-leaf-ball', () => leafBall(9)), [])
    const laden = useMemo(() => SEASON.snow ? prebuilt('zen-cherry-ball-snow', () => snowLaden(leafBall(9), [0.42, 0.45, 0.5])) : ball, [ball])
    // A maple keeps its red under the snow.
    const ladenMaple = useMemo(() => SEASON.snow ? prebuilt('zen-maple-ball-snow', () => snowLaden(leafBall(9), [0.75, 0.05, 0.05])) : ball, [ball])
    const [sx, , sz] = theme.obstacles[1].position
    return <group name="trees">
        <mesh geometry={wood} material={MATERIALS.bark} />
        <group name="canopy"><Instances geometry={laden} material={MATERIALS.blossom} items={blossom} /></group>
        <group name="canopy"><Instances geometry={ladenMaple} material={MATERIALS.maple} items={maple} /></group>
        <group name="lily"><Instances geometry={card} material={MATERIALS.fallen} items={fallen} /></group>
        {/* Petals and leaves let go, tumble down the wind and lie on the sand a while. */}
        <group ref={fallingRef}>
            <FallingLeaves air={ZEN_AIR} shape={FALLING.cherry[0]} count={Math.round((quality === 'high' ? 260 : 100) * FALLING.cherry[3])} low={[sx - 3.4, 0, sz - 3.2]} high={[sx + 2.6, 4.6, sz + 3.2]} size={FALLING.cherry[0] === 'leaf' ? 0.13 : 0.085} fall={0.55} rest={9} carry={1.1}
                color={FALLING.cherry[1]} colorB={FALLING.cherry[2]} seed={3} />
            {theme.obstacles.slice(13, 15).map(({ position: [x, , z] }, index) => <FallingLeaves key={index} air={ZEN_AIR} shape={FALLING.maples[0]} count={Math.round((quality === 'high' ? 46 : 18) * FALLING.maples[3])}
                low={[x - 2.8, 0, z - 2.6]} high={[x + 2.4, 3.8, z + 2.6]} size={0.11} fall={0.6} rest={12} carry={0.8} color={FALLING.maples[1]} colorB={FALLING.maples[2]} seed={31 + index * 7} />)}
        </group>
    </group>
}

// --------------------------------------------------------- fence & bamboo

// The painted grove sinks into shade as the lanterns take over at night.
const GROVE_DAY = new THREE.Color('#a8aa9c')
// (never to black: moonlight still finds the nearer stalks)
const GROVE_NIGHT = new THREE.Color('#a9bfa4')

// A cord tie round a batten (along x, the garden toward +z): two crossed
// wraps, a knot and two short loose ends.
const CORD = ['#2a2018', '#1c1612', '#30261c'].map(colour => new THREE.Color(colour))
function cordKnot() {
    // Only the front of each wrap shows: its back runs behind the batten.
    const wraps = [-1, 1].map(side => new THREE.TorusGeometry(0.04, 0.0055, 3, 5, Math.PI * 1.25).rotateZ(Math.PI * 0.375).rotateY(Math.PI / 2).rotateZ(side * 0.6).toNonIndexed())
    const knot = new THREE.SphereGeometry(0.012, 5, 3).translate(0, 0, 0.042).toNonIndexed()
    const ends = [-1, 1].map(side => new THREE.CylinderGeometry(0.004, 0.003, 0.06, 4, 1, true).translate(0, -0.03, 0).rotateZ(side * 0.25).translate(side * 0.006, -0.004, 0.044).toNonIndexed())
    const parts = [...wraps, knot, ...ends]
    parts.forEach(item => item.deleteAttribute('uv'))
    const merged = mergeGeometries(parts, false)
    parts.forEach(item => item.dispose())
    return merged
}

function Bamboo({ theme, quality, garden }) {
    useFrame(() => {
        const night = THREE.MathUtils.clamp(((garden.lampLevel ?? 1) - 0.28) / 0.72, 0, 1)
        MATERIALS.grove.color.copy(GROVE_DAY).lerp(GROVE_NIGHT, night)
    })
    const { poles, rails, stalks, leaves, pebbles, knots } = useMemo(() => prebuilt(`zen-bamboo:${theme.id}:${quality}`, () => buildBamboo(theme, quality)), [theme, quality])
    const geometries = useMemo(() => prebuilt('zen-bamboo-shapes', bambooShapes), [])
    return <group name="bamboo">
        <group name="fence"><Instances geometry={geometries.pole} material={MATERIALS.fence} items={poles} /></group>
        <mesh name="fence-rails" geometry={rails} material={MATERIALS.rail} />
        <group name="fence-ties"><Instances geometry={geometries.knot} material={MATERIALS.cord} items={knots} /></group>
        <group name="grove"><Instances geometry={geometries.stalk} material={MATERIALS.stalk} items={stalks} /></group>
        <mesh name="grove-leaves" material={MATERIALS.grove} position={[0, 5.4, -14]}><cylinderGeometry args={[21.5, 21.5, 11, 64, 1, true]} /></mesh>
        <group name="grove-leaves"><Instances geometry={geometries.leaf} material={MATERIALS.bambooLeaves} items={leaves} /></group>
        <group name="river-stones"><Instances geometry={geometries.pebble} material={MATERIALS.pebble} items={pebbles} /></group>
    </group>
}

const bambooShapes = () => ({
    pole: new THREE.CylinderGeometry(0.06, 0.065, 1, 8),
    // In lengths, so it can bend.
    stalk: part(new THREE.CylinderGeometry(0.045, 0.06, 1, 6, 3, true)),
    leaf: part(new THREE.PlaneGeometry(1.2, 1.2)),
    pebble: underside(rockGeometry(21, 1, 1, 0.6)),
    knot: cordKnot(),
})

function buildBamboo(theme, quality) {
    {
        const random = seeded(61)
        const half = theme.width / 2 + 0.3
        const back = -theme.length - 0.3
        const front = 0.9
        const poleItems = []
        // Each cane its own shade of weathered straw, a few greyer or greener.
        const canes = ['#ffffff', '#f2e8d4', '#e4d8bc', '#d8ccae', '#fff4e0', '#cfc6b0', '#e8e4c8'].map(colour => new THREE.Color(colour))
        const cane = () => pick(random, canes)
        // Canes of uneven height and girth, a little off true, sunk into the sand.
        const pole = ([x, , z]) => {
            const h = 1.86 + random() * 0.18 + (random() < 0.08 ? 0.08 : 0)
            const jitter = (random() - 0.5) * 0.022
            poleItems.push({ position: [x + (z === back || z === front ? jitter : 0), h / 2 - 0.04, z + (z === back || z === front ? 0 : jitter)],
                rotation: [(random() - 0.5) * 0.02, random() * 6, (random() - 0.5) * 0.02], scale: [0.9 + random() * 0.18, h, 0.9 + random() * 0.18], color: cane() })
        }
        for (let z = front; z > back; z -= 0.15) for (const side of [-1, 1]) pole([side * half, 0, z])
        for (let x = -half; x < half; x += 0.15) pole([x, 0, back])
        // The front run, behind the way out.
        for (let x = -half; x < half; x += 0.15) if (Math.abs(x) > 1.78) pole([x, 0, front])
        // Three rails along each run, lashed to the poles with black cord.
        asset('fence-rails')
        const railParts = []
        for (const y of [0.35, 1.0, 1.65]) {
            for (const side of [-1, 1]) {
                const run = front - back
                railParts.push(part(new THREE.CylinderGeometry(0.04, 0.04, run, 8).rotateX(Math.PI / 2), compose([side * (half + 0.105), y, (front + back) / 2]), '#ffffff'))
                for (let z = 0; z > back; z -= 1.2) railParts.push(part(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 8).rotateX(Math.PI / 2).rotateY(Math.PI / 2), compose([side * (half + 0.1), y, z]), '#1a1410'))
            }
            railParts.push(part(new THREE.CylinderGeometry(0.04, 0.04, (half - 0.085) * 2, 8).rotateZ(Math.PI / 2), compose([0, y, back + 0.105]), '#ffffff'))
            for (const side of [-1, 1]) railParts.push(part(new THREE.CylinderGeometry(0.04, 0.04, half - 1.55, 8).rotateZ(Math.PI / 2), compose([side * (half + 1.55) / 2, y, front - 0.105]), '#ffffff'))
            for (let x = -half; x < half; x += 1.2) railParts.push(part(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 8), compose([x, y, back + 0.1], [Math.PI / 2, 0, 0]), '#1a1410'))
        }
        // Split-bamboo battens along the garden face at two heights, lashed
        // to the canes with black palm-fibre cord in crossed ties.
        const knotItems = []
        const batten = (from, to, y, facing) => {
            const length = Math.hypot(to[0] - from[0], to[1] - from[1])
            const geometry = new THREE.CylinderGeometry(0.034, 0.034, length, 8, 1, true, -Math.PI / 2, Math.PI)
            const uv = geometry.getAttribute('uv')
            for (let index = 0; index < uv.count; index += 1) uv.setY(index, uv.getY(index) * length / 0.45)
            // Along +x, its round face toward `facing` (the garden).
            geometry.rotateZ(Math.PI / 2)
            const face = Math.atan2(facing[0], facing[1])
            railParts.push(part(geometry, compose([(from[0] + to[0]) / 2 + facing[0] * 0.002, y, (from[1] + to[1]) / 2 + facing[1] * 0.002], [0, face, 0]), '#f0e4c8'))
            for (let along = 0.3; along < length - 0.2; along += 0.6) {
                const t = along / length
                knotItems.push({ position: [from[0] + (to[0] - from[0]) * t, y, from[1] + (to[1] - from[1]) * t],
                    rotation: [0, face, (random() - 0.5) * 0.3], scale: 0.9 + random() * 0.2, color: pick(random, CORD) })
            }
        }
        for (const y of [0.55, 1.42]) {
            for (const side of [-1, 1]) batten([side * (half - 0.064), front - 0.05], [side * (half - 0.064), back + 0.05], y, [-side, 0])
            batten([-half + 0.1, back + 0.064], [half - 0.1, back + 0.064], y, [0, 1])
            for (const side of [-1, 1]) batten([side * 1.86, front - 0.064], [side * (half - 0.1), front - 0.064], y, [0, -1])
        }
        // A grove of tall bamboo behind the fence.
        const stalkItems = []
        const leafItems = []
        const count = quality === 'high' ? 240 : 100
        // Young canes bright, old ones straw or bluish, those at the back sunk in shade.
        const greens = ['#f4e8c8', '#ffeec0', '#d8dcc0', '#ffe0a8', '#c8d4c8', '#fff4d4'].map(colour => new THREE.Color(colour))
        const sprays = (SEASON.snow ? ['#ffffff', '#f0f6ff', '#dce8f4', '#f4f4f0'] : ['#fff8dc', '#f0ecc8', '#dce0c0', '#ffeeb8']).map(colour => new THREE.Color(colour))
        for (let index = 0; index < count; index += 1) {
            let x
            let z
            const where = random()
            if (where < 0.42) { x = (random() - 0.5) * 36; z = back - 0.6 - random() * 6 } else if (where < 0.58) {
                x = (random() - 0.5) * 36
                z = front + 0.6 + random() * 5
            } else {
                const side = where < 0.79 ? -1 : 1
                x = side * (half + 0.6 + random() * 5)
                z = 5 - random() * 36
            }
            const h = 6 + random() * 5
            const deep = 1 - 0.55 * THREE.MathUtils.clamp((Math.max(Math.abs(x) - half, back - z, z - front) - 0.6) / 5, 0, 1)
            const r = 0.05 + random() * 0.05
            const tilt = [(random() - 0.5) * 0.08, 0, (random() - 0.5) * 0.08]
            stalkItems.push({ position: [x, h / 2, z], rotation: tilt, scale: [r / 0.06, h, r / 0.06], color: pick(random, greens).clone().multiplyScalar(deep * (0.8 + random() * 0.4)) })
            for (let leaf = 0; leaf < (quality === 'high' ? 11 : 5); leaf += 1) {
                const y = h * (0.45 + random() * 0.55)
                const a = random() * Math.PI * 2
                leafItems.push({ position: [x + Math.cos(a) * 0.5 + tilt[2] * y, y, z + Math.sin(a) * 0.5 - tilt[0] * y], rotation: [random() * 3, random() * 3, random() * 3],
                    scale: 1.1 + random() * 0.9, color: pick(random, sprays).clone().multiplyScalar(1.35 * (0.45 + 0.55 * deep) * (0.6 + 0.5 * y / h)) })
            }
        }
        // A border of dark river stones where the sand meets the fence.
        const pebbleItems = []
        for (let index = 0; index < (quality === 'high' ? 900 : 380); index += 1) {
            const s = 0.05 + random() * 0.07
            const edge = random()
            const position = edge < 0.7
                ? [(random() < 0.5 ? -1 : 1) * (half - 0.32 - random() * 0.4), s * 0.3, 0.3 - random() * (-back)]
                : [(random() - 0.5) * (half - 0.35) * 2, s * 0.3, back + 0.32 + random() * 0.4]
            if (position[2] > -1.4 && Math.abs(position[0]) < 2) continue
            pebbleItems.push({ position, rotation: [0, random() * 6, 0], scale: [s * 1.3, s * 0.7, s], color: pick(random, ['#5a5a5e', '#46464c', '#6a6a70', '#3a3a3e']) })
        }
        // Gravel round the pavilion's plinth (not across its steps).
        for (let index = 0; index < (quality === 'high' ? 520 : 240); index += 1) {
            const s = 0.04 + random() * 0.05
            const t = random()
            let position
            if (t < 0.6) position = [(random() < 0.5 ? -1 : 1) * (5.28 + random() * 0.4), s * 0.3, -21.9 - random() * 5.2]
            else if (t < 0.8) position = [(random() - 0.5) * 11, s * 0.3, -26.98 - random() * 0.4]
            else {
                position = [(random() < 0.5 ? -1 : 1) * (1.55 + random() * 3.65), s * 0.3, -21.72 - random() * 0.24]
            }
            pebbleItems.push({ position, rotation: [0, random() * 6, 0], scale: [s * 1.3, s * 0.7, s], color: pick(random, ['#6a6a70', '#58585e', '#7a7a80', '#4a4a50']) })
        }
        return { poles: poleItems, rails: merge(railParts), stalks: stalkItems, leaves: leafItems, pebbles: pebbleItems, knots: knotItems }
    }
}

// ---------------------------------------------------------------- pavilion

// A hipped roof whose ridge runs across and whose eaves sweep up at the
// corners, concave like a temple roof. Tiles run down the slope.
const roofHeight = (across, along) => {
    const x = across / 6
    const z = along / 3.2
    const hip = Math.max(0, Math.abs(x) - 0.4) / 0.6
    const ridge = 1 - Math.max(hip, Math.abs(z))
    const corner = Math.pow(Math.abs(x) * Math.abs(z), 3) * 0.8
    return Math.pow(Math.max(ridge, 0), 1.5) * 2.0 + corner + (1 - Math.abs(z)) * 0.05
}
function roofGeometry() {
    const geometry = new THREE.PlaneGeometry(12, 6.4, 48, 24)
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) position.setZ(index, roofHeight(position.getX(index), position.getY(index)))
    geometry.rotateX(-Math.PI / 2)
    geometry.computeVertexNormals()
    return geometry
}

function pavilionFrame() {
    asset('pavilion')
    const parts = []
    const stoneParts = []
    const posts = [[-4.5, -26.2], [-1.5, -26.2], [1.5, -26.2], [4.5, -26.2], [-4.5, -22.6], [4.5, -22.6]]
    for (const [x, z] of posts) {
        parts.push(part(new THREE.CylinderGeometry(0.15, 0.16, ROOF_Y - 0.45, 12), compose([x, 0.45 + (ROOF_Y - 0.45) / 2, z]), '#7a3020'))
        parts.push(part(new THREE.BoxGeometry(0.42, 0.22, 0.42), compose([x, ROOF_Y - 0.25, z]), '#5a2418'))
        stoneParts.push(part(new THREE.CylinderGeometry(0.24, 0.3, 0.3, 8), compose([x, 0.55, z]), '#d0ccc4'))
    }
    // Beams: the front one above the photo, back and sides lower.
    parts.push(part(new THREE.BoxGeometry(9.5, 0.26, 0.24), compose([0, ROOF_Y - 0.03, -22.6]), '#5a2418'))
    parts.push(part(new THREE.BoxGeometry(9.5, 0.26, 0.24), compose([0, ROOF_Y - 0.03, -26.2]), '#5a2418'))
    parts.push(part(new THREE.BoxGeometry(9.5, 0.16, 0.16), compose([0, 4.2, -26.2]), '#5a2418'))
    for (const side of [-1, 1]) {
        parts.push(part(new THREE.BoxGeometry(0.24, 0.26, 3.8), compose([side * 4.5, ROOF_Y - 0.03, -24.4]), '#5a2418'))
        parts.push(part(new THREE.BoxGeometry(0.16, 0.16, 3.6), compose([side * 4.5, 4.2, -24.4]), '#5a2418'))
    }
    // Rafter ends under the eaves, front and back.
    for (let x = -5.6; x <= 5.6; x += 0.32) for (const [z, dir] of [[-21.7, 1], [-27.3, -1]]) {
        parts.push(part(new THREE.BoxGeometry(0.08, 0.1, 1.4), compose([x, ROOF_Y + 0.08, z - dir * 0.3], [dir * -0.18, 0, 0]), '#4a2014'))
    }
    // Fascia along the eaves.
    for (const z of [-21.32, -27.68]) parts.push(part(new THREE.BoxGeometry(12, 0.16, 0.08), compose([0, ROOF_Y + 0.1, z]), '#3a1810'))
    // Stone plinth and steps.
    stoneParts.push(part(new THREE.BoxGeometry(10.2, 0.32, 4.6), compose([0, 0.16, -24.5]), '#c8c4bc', mossTop(0.15)))
    stoneParts.push(part(new THREE.BoxGeometry(2.6, 0.14, 0.4), compose([0, 0.07, -22.0]), '#d0ccc4'))
    stoneParts.push(part(new THREE.BoxGeometry(2.6, 0.28, 0.32), compose([0, 0.14, -22.3]), '#d0ccc4'))
    return { frame: merge(parts), roof: roofGeometry(), stone: merge(stoneParts) }
}

const CHOCHIN = [[-4.8, -22.2], [4.8, -22.2], [-4.8, -26.6], [4.8, -26.6]]

// From the beam down to the middle of a lantern.
const WIRE = 1.42

function Pavilion({ screen, photo, portal, garden }) {
    const { frame, roof, stone } = useMemo(() => prebuilt('zen-pavilion', pavilionFrame), [])    // Ridge cap with onigawara at the ends.
    const ridge = useMemo(() => {
        const tile = [new THREE.BoxGeometry(5.2, 0.24, 0.34).translate(0, ROOF_Y + 2.12, -24.5)]
        for (const side of [-1, 1]) {
            tile.push(new THREE.BoxGeometry(0.3, 0.55, 0.42).translate(side * 2.7, ROOF_Y + 2.25, -24.5))
            tile.push(new THREE.CylinderGeometry(0.08, 0.12, 0.4, 8).rotateZ(side * -0.6).translate(side * 2.9, ROOF_Y + 2.5, -24.5))
        }
        return mergeGeometries(tile.map(item => item.toNonIndexed()), false)
    }, [])
    const [x, y, z] = screen.position
    const { width, height } = screen
    // The paper panel round the photo stands on the deck (top at 0.46).
    const screenPanel = useMemo(() => {
        const top = height / 2 + 0.6
        const bottom = -(y - 0.47)
        return { outerW: width + 1.4, outerH: top - bottom, middle: (top + bottom) / 2 }
    }, [width, height, y])
    const bars = useMemo(() => {
        // Kumiko lattice round the photo.
        const items = []
        const { outerW, outerH, middle } = screenPanel
        for (let i = 0; i <= 8; i += 1) {
            const xx = -outerW / 2 + (i / 8) * outerW
            if (Math.abs(xx) > width / 2 + 0.05) items.push({ position: [xx, middle, 0.03], scale: [1, outerH, 1] })
        }
        for (let j = 0; j <= 6; j += 1) {
            const yy = middle - outerH / 2 + (j / 6) * outerH
            if (Math.abs(yy) > height / 2 + 0.05 && yy > middle - outerH / 2 + 0.02) items.push({ position: [0, yy, 0.03], rotation: [0, 0, Math.PI / 2], scale: [1, outerW, 1] })
        }
        return items
    }, [width, height, screenPanel])
    const bar = useMemo(() => new THREE.BoxGeometry(0.04, 1, 0.04), [])
    // Chochin hanging from the eaves, outside the photo's frame, each on its own
    // wire from the beam: paper bodies in one draw, wires and caps in another.
    const chochin = useMemo(() => {
        const points = []
        for (let index = 0; index <= 16; index += 1) {
            const t = index / 16
            points.push(new THREE.Vector2(0.06 + Math.sin(Math.PI * t) * 0.28, (t - 0.5) * 0.8 - WIRE))
        }
        return {
            paper: new THREE.LatheGeometry(points, 24),
            caps: bake([[new THREE.CylinderGeometry(0.01, 0.01, 1.1, 4), [0, 0.95 - WIRE, 0]], ...[0.42, -0.42].map(y => [new THREE.CylinderGeometry(0.1, 0.1, 0.06, 12), [0, y - WIRE, 0]]),
                // A tassel below.
                [new THREE.CylinderGeometry(0.012, 0.03, 0.2, 8), [0, -0.56 - WIRE, 0]]]),
        }
    }, [])
    const swing = useMemo(() => ({ matrix: new THREE.Matrix4(), turn: new THREE.Euler(), at: new THREE.Vector3(), quaternion: new THREE.Quaternion(), one: new THREE.Vector3(1, 1, 1) }), [])
    const paperRef = useRef(null)
    const capsRef = useRef(null)
    const haloRefs = useRef([])
    useFrame(({ clock }) => {
        if (!paperRef.current || !capsRef.current) return
        const { matrix, turn, at, quaternion, one } = swing
        const t = clock.elapsedTime
        CHOCHIN.forEach(([px, pz], index) => {
            // A pendulum of that length swings once in about 2.4 s; a gust pushes it over and sets it going.
            const gust = garden.breeze ?? 0
            const lively = 0.035 + 0.02 * Math.sin(t * 0.23 + index * 1.9) + 0.13 * gust
            turn.set(lively * 0.6 * Math.sin(t * 2.35 + index * 2.1), 0.3 * Math.sin(t * 0.5 + index), lively * Math.sin(t * 2.6 + index * 1.4) - 0.1 * gust)
            quaternion.setFromEuler(turn)
            matrix.compose(at.set(px, 3.7 + WIRE, pz), quaternion, one)
            paperRef.current.setMatrixAt(index, matrix)
            capsRef.current.setMatrixAt(index, matrix)
            haloRefs.current[index]?.position.set(0, -WIRE, 0).applyQuaternion(quaternion).add(at)
        })
        paperRef.current.instanceMatrix.needsUpdate = true
        capsRef.current.instanceMatrix.needsUpdate = true
    })
    // The glowing shoji along the back and sides, one mesh.
    const shoji = useMemo(() => bake([[new THREE.PlaneGeometry(8.8, 3.7), [0, 2.3, -26.12]],
        ...[-1, 1].map(side => [new THREE.PlaneGeometry(3.4, 3.7), [side * 4.42, 2.3, -24.4], [0, -side * Math.PI / 2, 0]])]), [])
    const dark = MATERIALS.iron
    return <group name="pavilion">
        <mesh geometry={stone} material={MATERIALS.stone} />
        <mesh material={MATERIALS.deck} position={[0, 0.39, -24.5]}><boxGeometry args={[9.6, 0.14, 4.2]} /></mesh>
        <mesh geometry={frame} material={MATERIALS.lacquer} />
        <mesh geometry={roof} material={MATERIALS.tiles} position={[0, ROOF_Y + 0.15, -24.5]} />
        <mesh geometry={roof} material={MATERIALS.soffit} position={[0, ROOF_Y + 0.02, -24.5]} />
        <mesh geometry={ridge} material={MATERIALS.tiles} />
        <mesh geometry={shoji} material={MATERIALS.shoji} />
        {/* The photo on a shoji screen: paper glowing round it, lattice over it. */}
        <group position={[x, y, z]}>
            <mesh material={MATERIALS.shoji} position={[0, screenPanel.middle, -0.04]}><planeGeometry args={[screenPanel.outerW, screenPanel.outerH]} /></mesh>
            <PhotoScreen photo={photo} width={width} height={height} portal={portal} effect={{ brightness: 1.0, vignette: 0.08 }} />
            <Instances geometry={bar} material={dark} items={bars} />
            <mesh material={dark} position={[0, screenPanel.middle + 0.05, -0.06]}><boxGeometry args={[width + 1.6, screenPanel.outerH + 0.1, 0.06]} /></mesh>
            <Glow position={[0, 0, -0.5]} color="#ffd9a0" size={Math.max(width, height) * 2.2} opacity={0.22} />
        </group>
        <instancedMesh ref={paperRef} args={[chochin.paper, MATERIALS.chochin, CHOCHIN.length]} frustumCulled={false} />
        <instancedMesh ref={capsRef} args={[chochin.caps, dark, CHOCHIN.length]} frustumCulled={false} />
        {CHOCHIN.map(([px, pz], index) => <group key={`${px},${pz}`} ref={element => { haloRefs.current[index] = element }} position={[px, 3.7, pz]}>
            <Glow color="#ff7a4a" size={2.6} opacity={0.65} />
            <Glow color="#ff8a4a" size={7} opacity={0.1} softness={2.4} />
        </group>)}
    </group>
}

// ------------------------------------------------------------- set pieces

// A roofed wooden gate in the front fence, behind the way out.
function Gate() {
    const z = 0.9
    const { frame, roof } = useMemo(() => {
        asset('gate')
        const parts = []
        for (const side of [-1, 1]) {
            parts.push(part(new THREE.BoxGeometry(0.18, 2.7, 0.18), compose([side * 1.5, 1.35, z]), '#4a2014'))
            parts.push(part(new THREE.CylinderGeometry(0.16, 0.2, 0.2, 8), compose([side * 1.5, 0.1, z]), '#9a968e'))
        }
        parts.push(part(new THREE.BoxGeometry(3.6, 0.2, 0.22), compose([0, 2.5, z]), '#4a2014'))
        parts.push(part(new THREE.BoxGeometry(3.2, 0.12, 0.16), compose([0, 2.12, z]), '#4a2014'))
        // Two closed doors of vertical boards with cross battens.
        for (const side of [-1, 1]) {
            for (let board = 0; board < 6; board += 1) {
                parts.push(part(new THREE.BoxGeometry(0.22, 1.95, 0.05), compose([side * (0.13 + board * 0.23), 1.03, z], [0, 0, 0]), board % 2 ? '#a07a5c' : '#946e52'))
            }
            for (const y of [0.45, 1.6]) parts.push(part(new THREE.BoxGeometry(1.35, 0.1, 0.05), compose([side * 0.72, y, z - 0.05]), '#6a4a34'))
        }
        return { frame: merge(parts), roof: bake([...[-1, 1].map(side => [new THREE.BoxGeometry(4.2, 0.06, 0.95), [0, 2.82, z + side * 0.36], [side * 0.62, 0, 0]]),
            [new THREE.BoxGeometry(4.0, 0.14, 0.18), [0, 3.12, z]]]) }
    }, [])
    return <group name="gate">
        <mesh geometry={frame} material={MATERIALS.lacquer} />
        <mesh geometry={roof} material={MATERIALS.tiles} />
    </group>
}

// ------------------------------------------------------------------- theme

// The garden's shared, mutable state: how lit each stone lantern is, where
// the koi were last fed, and rings on the pond (x, z, start time, strength).
function createGarden() {
    const drops = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -100, 0))
    let next = 0
    return {
        lanterns: [1, 1, 1, 1],
        // How much the lanterns carry the garden (low by day) and the breeze, from ZenLife.
        lampLevel: 1,
        breeze: 0,
        water: null,
        feed: { x: 0, z: 0, start: -100 },
        drops,
        drop(x, z, start, strength) {
            drops[next].set(x, z, start, strength)
            next = (next + 1) % drops.length
        },
    }
}

// What ZenLife restyles by the time of day.
const PAPER = { get shoji() { return MATERIALS.shoji }, get chochin() { return MATERIALS.chochin } }

const MIST = [[-6.5, 0, -10.2, 0.8, 5.5, 0.8], [-6.6, 0, -13, 0.8, 5.5, 0.9], [-11.6, 0, -17, 0.7, 7, 1.3], [11.6, 0, -18, 0.7, 7, 1.3], [11.8, 0, -8, 0.6, 7, 1.2], [-7.5, 0, -27.6, 0.7, 8, 1.4], [8, 0, -27.6, 0.7, 8, 1.4]]

// What the snow lies on and drifts against (zenDrifts.js).
const snowLayout = theme => {
    const { obstacles } = theme
    const bridge = obstacles[11]
    const half = theme.width / 2 + 0.3
    return { roofAt: roofHeight, roof: [0, ROOF_Y + 0.15, -24.5], gate: { top: 3.09, z: 0.9 },
        bridge: bridge && { x: bridge.position[0], z: bridge.position[2], length: bridge.size[0] - 0.2, archAt: BRIDGE_ARCH },
        lanterns: obstacles.slice(2, 6).map(({ position: [x, , z] }) => [x, z]), fence: { half, back: -theme.length - 0.3, front: 0.9, high: 1.94 },
        banked: [1, 2, 3, 4, 5, 6, 7, 13, 14, 15, 16, 17, 18, 19, 20, 21].filter(index => obstacles[index]).map(index => { const { position: [x, , z], size: [w, , d] } = obstacles[index]; return index > 1 && index < 6 ? [x, z, 0.4, 0.4, 0.4] : [x, z, w, d] }),
        rocks: () => zenStones(theme, true).stones, maples: [13, 14].map(index => obstacles[index].position).map(([x, , z]) => [x, z]), cherry: [obstacles[1].position[0], obstacles[1].position[2]],
        clear: [[obstacles[0].position[0], obstacles[0].position[2], obstacles[0].size[0] / 2, obstacles[0].size[2] / 2]], stones: Array.from({ length: 15 }, (_, index) => [Math.sin(index * 0.7) * 0.6, -3.0 - index * 1.27, 0.5]),
        open: [[4.6, -3.4, 3.4, 2], [-9.9, -11.5, 2, 5], [9.4, -9.8, 3, 4.4], [3.6, -12.4, 3.2, 1.8], [-4.2, -18.6, 2.8, 1.8], [9.6, -21.4, 2.8, 2.4]] }
}

// (Phones draw no shade: open snow would wash out.)
const unshaded = () => 0.86
const winterOf = (theme, quality) => zenWinter(`${theme.id}:${quality}`, quality, () => snowLayout(theme))

export default function ZenTheme({ world, theme, photo, quality, visible }) {
    const obstacles = theme.obstacles
    const season = useSeason()
    const winter = useMemo(() => season.snow ? winterOf(theme, quality) : null, [season, theme, quality])
    const dressed = useMemo(() => zenSeason(quality, () => snowLayout(theme)), [theme, quality])
    const skyRef = useRef(null)
    const glowsRef = useRef(null)
    const firefliesRef = useRef(null)
    const fallingRef = useRef(null)
    const mistRef = useRef(null)
    useLayoutEffect(() => { if (season.snow) MATERIALS.moss.color.setRGB(6.5, 4.2, 13); else MATERIALS.moss.color.set('#c8d2b4') }, [season])
    const pond = obstacles[0]
    const garden = useMemo(() => createGarden(), [])
    const lanterns = useMemo(() => obstacles.slice(2, 6), [obstacles])
    const sand = useMemo(() => {
        const rings = [
            ...[6, 7, 15].filter(index => obstacles[index]).map(index => {
                const { position: [x, , z], size: [w, , d] } = obstacles[index]
                return [x, z, w * 0.62 + 0.25, d * 0.62 + 0.25]
            }),
            [pond.position[0], pond.position[2], pond.size[0] * 0.52 + 0.4, pond.size[2] * 0.52 + 0.4],
            ...obstacles.slice(2, 6).map(({ position: [x, , z] }) => [x, z, 0.7, 0.7]),
            ...(obstacles[12] ? [[obstacles[12].position[0], obstacles[12].position[2], 1.1, 1.0]] : []),
            ...obstacles.slice(13, 15).map(({ position: [x, , z] }) => [x, z, 0.6, 0.6]),
            ...obstacles.slice(16, 22).map(({ position: [x, , z] }) => [x, z, 0.75, 0.65]),
        ]
        const raked = sandMaterial(rings, [pond.position[0], pond.position[2], pond.size[0], pond.size[2]])
        // In winter it is the snow that is raked.
        if (season.snow) raked.color.setRGB(0.98, 1.1, 1.36)
        return raked
    }, [obstacles, pond, season])
    const earth = useMemo(() => new THREE.MeshStandardMaterial({ map: earthTexture(), ...reliefMaps(earthTexture(), { strength: 2, roughness: [1, 0.85] }) }), [])
    // The sand, with the pond sunk into it.
    const { sandShape, earthShape } = useMemo(() => {
        const hole = { x: pond.position[0], z: pond.position[2], rx: pond.size[0] / 2, rz: pond.size[2] / 2 }
        return { sandShape: sandGeometry(theme.width + 1, theme.length + 1, [0, -14], hole), earthShape: sandGeometry(300, 300, [0, -14], hole) }
    }, [theme, pond])
    useLayoutEffect(() => () => { sandShape.dispose(); earthShape.dispose() }, [sandShape, earthShape])
    // The bridge's piers, which the koi swim round (as Bridge places them).
    const piers = useMemo(() => {
        const bridge = obstacles[11]
        if (!bridge) return []
        const length = bridge.size[0] - 0.2
        return [0.22, 0.5, 0.78].flatMap(u => [-1, 1].map(side => [bridge.position[0] - length / 2 + u * length, bridge.position[2] + side * 0.6]))
    }, [obstacles])
    return <group name="zen-theme">
        <Afterglow way={[-0.5, -0.86]} visible={visible} />
        <group ref={skyRef}><SkyDome top={SKY.top} bottom={SKY.bottom} horizon={SKY.horizon} stars={0.6} moon={SKY.moon} /></group>
        <mesh name="sand" material={sand} geometry={sandShape} position={[0, 0, -14]} />
        <mesh material={earth} geometry={earthShape} position={[0, -0.02, -14]} />
        <Stones theme={theme} winter={season.snow} />
        {dressed && <SeasonScene photo={photo} screen={world.screen} scene={dressed} light={theme.light.sunPosition} visible={visible} />}
        {winter && <WinterGround photo={photo} screen={world.screen} winter={winter} light={theme.light.sunPosition} visible={visible} tone="#dcdee6" dim={quality === 'high' ? null : unshaded} />}
        <ZenLanterns lanterns={lanterns} scope={world} active={visible} garden={garden} />
        {obstacles[12] && <Tsukubai obstacle={obstacles[12]} active={visible} bamboo={MATERIALS.fence} garden={garden} />}
        {obstacles[22] && <ShishiOdoshi obstacle={obstacles[22]} active={visible} bamboo={MATERIALS.fence} stoneMaterial={MATERIALS.pebble} />}
        <Azaleas theme={theme} />
        <Gate />
        <mesh material={MATERIALS.pebble} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, -1.25]}><planeGeometry args={[4.1, 2.75]} /></mesh>
        <Pond obstacle={pond} garden={garden} piers={piers} />
        <KoiFood pond={pond} scope={world} active={visible} garden={garden} />
        <group ref={glowsRef}>
            {obstacles[11] && <Bridge obstacle={obstacles[11]} />}
            <Pavilion screen={world.screen} photo={photo} portal={world.print} garden={garden} />
        </group>
        <Trees theme={theme} quality={quality} fallingRef={fallingRef} />
        <Bamboo theme={theme} quality={quality} garden={garden} />
        {/* A breath of mist over the pond and under the bamboo. */}
        <GroundMist ref={mistRef} banks={MIST} />
        <group ref={firefliesRef}>
            <Fireflies count={quality === 'high' ? 90 : 40} low={[-11, 0.3, -20.5]} high={[11, 2.6, -3]} size={0.42} color="#ffd060" colorB="#d8f05a" seed={13} />
        </group>
        <Motes kind="dust" count={quality === 'high' ? 160 : 60} low={[-11, 0.3, -20.5]} high={[11, 5, -3]} size={0.025} speed={0.2}
            color="#c8d4ff" opacity={0.45} seed={14} />
        <ZenLife world={world} visible={visible} quality={quality} garden={garden} paper={PAPER} fallingRef={fallingRef} mistRef={mistRef} skyRef={skyRef} glowsRef={glowsRef}
            firefliesRef={firefliesRef} />
        <SettleShaders />
    </group>
}

// Built in idle time while the visitor is still on the other side of the
// print (this module is fetched ahead, on the approach).
prebuildWhenIdle([...(museumSeason().snow ? ['field', 'solid', 'prints', 'lights'].map(piece => () => winterOf(museumPhotoTheme('zen'), likelyRoomQuality())[piece]()) : []), sandTexture, groveTexture, stoneTexture, woodTexture, () => zenStones(museumPhotoTheme('zen'), museumSeason().snow),
    ...[[buildBamboo, 'bamboo'], [buildTrees, 'trees']].map(([build, key]) => () => {
        const theme = museumPhotoTheme('zen')
        prebuilt(`zen-${key}:${theme.id}:${likelyRoomQuality()}`, () => build(theme, likelyRoomQuality()))
    }),
    () => { const bridge = museumPhotoTheme('zen').obstacles[11]; prebuilt(`zen-bridge:${bridge.position}:${bridge.size}`, () => buildBridge(bridge)) },
    () => prebuilt('zen-bamboo-shapes', bambooShapes), () => prebuilt('zen-pavilion', pavilionFrame)])
prebuildSeason('zen', () => zenSeason(likelyRoomQuality(), () => snowLayout(museumPhotoTheme('zen'))))
