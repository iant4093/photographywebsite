import * as THREE from 'three'
import { MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { museumSeason } from '../../utils/museumDaylight'
import { museumHappeningAt, museumNow } from '../../utils/museumHappenings'

// The street outside the front doors. It is worked out in the door glass's own
// shader (nothing is built or drawn beyond the glass): each pixel follows the
// visitor's line of sight out to a row of houses over the road, the lamps and
// trees on the kerb, the ground, people and traffic (museumStreetLife.js), so near things slide past far
// ones as they walk by. The hour, the weather and the season are the same as
// the skylights'.

// Metres beyond the glass, and the stretch of street painted before it repeats.
const FAR = 15
const NEAR = 2.9
const KERB = 3.3
const FAR_KERB = 11.4
const SPAN = 36
const HIGH = 11.25
const NEAR_SPAN = 18
const NEAR_HIGH = 9
// The painted people's and vehicles' pictures, in metres (museumStreetLife.js, loaded once there is time to paint).
export const FOLK_CELL = 2.4
export const CAR_CELL = [5.4, 2.4]
const LAMPS = [-2.7, 6.2]
const TREES = [2.5, -6.4]

const seeded = seed => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
}
const canvas = (width, height) => {
    const element = document.createElement('canvas')
    element.width = width
    element.height = height
    return [element, element.getContext('2d')]
}

// ------------------------------------------------------------- the houses

const HOUSES = [
    { wide: 6.2, high: 9.6, wall: '#8a4a38', trim: '#d8cbb4', shop: ['#1f4038', 'BOOKS'] },
    { wide: 5.4, high: 10.5, wall: '#c9b490', trim: '#efe6d2', shop: null },
    { wide: 6.6, high: 9.2, wall: '#6f7a80', trim: '#dcd8cc', shop: ['#7a2430', 'CAFÉ'] },
    { wide: 5.6, high: 10.2, wall: '#a0583e', trim: '#e2d4ba', shop: null },
    { wide: 6.4, high: 9.8, wall: '#d6cbb4', trim: '#f6f0e0', shop: ['#24344e', 'BAKERY'] },
    { wide: 5.8, high: 10.8, wall: '#7c3f34', trim: '#cfc0a6', shop: null },
]
const PX = 2048 / SPAN

// The walls by day, and what shines after dark, as two pictures.
function paintHouses(snow, festive) {
    const [day, a] = canvas(2048, Math.round(HIGH * PX))
    const [night, b] = canvas(1024, Math.round(HIGH * PX / 2))
    const random = seeded(77)
    const base = day.height
    b.scale(0.5, 0.5)
    b.fillStyle = '#000'
    b.fillRect(0, 0, 2048, base)
    a.scale(1, 1)
    let left = 0
    for (const { wide, high, wall, trim, shop } of HOUSES) {
        const [x, w, h] = [left * PX, wide * PX, high * PX]
        const box = (colour, bx, by, bw, bh) => { a.fillStyle = colour; a.fillRect(x + bx * PX, base - (by + bh) * PX, bw * PX, bh * PX) }
        const glow = (colour, bx, by, bw, bh) => { b.fillStyle = colour; b.fillRect(x + bx * PX, base - (by + bh) * PX, bw * PX, bh * PX) }
        const spot = (context, colour, bx, by, r) => { context.fillStyle = colour; context.beginPath(); context.arc(x + bx * PX, base - by * PX, r * PX, 0, Math.PI * 2); context.fill() }
        const sprigs = (bx, by, count) => { for (let sprig = 0; sprig < count; sprig += 1) spot(a, ['#1d4a2a', '#2f6e3c', '#16361f'][sprig % 3], bx + (random() - 0.5) * 0.2, by + (random() - 0.5) * 0.17, 0.05) }
        const bulb = (bx, by, index) => { const tone = ['#ffd890', '#ff6048', '#ffd890', '#74e090'][index % 4]; spot(a, tone, bx, by, 0.032); spot(b, tone, bx, by, 0.05) }
        const bowed = (bx, by) => { for (const side of [-1, 1]) spot(a, '#c4242c', bx + side * 0.09, by, 0.085); box('#a01820', bx - 0.09, by - 0.28, 0.07, 0.26); box('#a01820', bx + 0.02, by - 0.28, 0.07, 0.26) }
        // Fir in swags along a front, with bulbs in it and a bow at each end.
        const garland = (from, to, high) => {
            const swags = Math.max(1, Math.round((to - from) / 1.5))
            for (let step = 0; step <= swags * 12; step += 1) {
                const [bx, by] = [from + (to - from) * step / (swags * 12), high - 0.24 * Math.sin(Math.PI * (step % 12) / 12)]
                sprigs(bx, by, 7)
                if (step % 2) bulb(bx, by, (step - 1) / 2)
            }
            for (let end = 0; end <= swags; end += 1) bowed(from + (to - from) * end / swags, high)
        }
        const wreath = (bx, by, r) => {
            for (let step = 0; step < 16; step += 1) sprigs(bx + Math.cos(step / 2.546) * r, by + Math.sin(step / 2.546) * r, 4)
            bowed(bx, by - r)
        }
        a.fillStyle = wall
        a.fillRect(x, base - h, w, h)
        // Courses of brick, weathered under the ledges.
        for (let row = 0; row < high / 0.16; row += 1) {
            a.fillStyle = `rgba(${random() < 0.5 ? '20,12,8' : '255,240,220'},${0.03 + random() * 0.07})`
            a.fillRect(x, base - row * 0.16 * PX, w, 0.16 * PX - 1.2)
        }
        const shade = a.createLinearGradient(x, 0, x + w, 0)
        shade.addColorStop(0, 'rgba(0,0,0,0.32)')
        shade.addColorStop(0.06, 'rgba(0,0,0,0)')
        shade.addColorStop(0.95, 'rgba(0,0,0,0)')
        shade.addColorStop(1, 'rgba(0,0,0,0.25)')
        a.fillStyle = shade
        a.fillRect(x, base - h, w, h)
        // A cornice on brackets, and chimneys.
        box('rgba(0,0,0,0.35)', 0, high - 0.72, wide, 0.12)
        box(trim, -0.06, high - 0.6, wide + 0.12, 0.42)
        box('rgba(0,0,0,0.18)', -0.06, high - 0.42, wide + 0.12, 0.05)
        for (let at = 0.2; at < wide - 0.1; at += 0.5) box(trim, at, high - 0.8, 0.13, 0.24)
        if (snow) box('#f4f7fc', -0.08, high - 0.2, wide + 0.16, 0.2)
        const bays = Math.round(wide / 1.75)
        const pitch = wide / bays
        // Two floors of sash windows, some of them lit.
        for (const floor of [3.75, 6.6]) for (let bay = 0; bay < bays; bay += 1) {
            const at = pitch * (bay + 0.5) - 0.5
            box('rgba(0,0,0,0.3)', at - 0.12, floor - 0.12, 1.26, 2.05)
            box(trim, at - 0.14, floor - 0.06, 1.28, 2.1)
            box(trim, at - 0.24, floor + 1.94, 1.48, 0.2)
            box('#28323a', at, floor, 1, 1.85)
            const pane = a.createLinearGradient(0, base - (floor + 1.85) * PX, 0, base - floor * PX)
            pane.addColorStop(0, 'rgba(190,212,228,0.55)')
            pane.addColorStop(0.5, 'rgba(110,130,146,0.3)')
            pane.addColorStop(1, 'rgba(40,50,58,0.2)')
            a.fillStyle = pane
            a.fillRect(x + at * PX, base - (floor + 1.85) * PX, PX, 1.85 * PX)
            // Curtains, drawn back.
            for (const side of [0, 0.8]) box('rgba(226,214,190,0.55)', at + side, floor, 0.2, 1.85)
            box(trim, at, floor + 0.92, 1, 0.07)
            box(trim, at + 0.475, floor, 0.05, 1.85)
            box(trim, at - 0.2, floor - 0.2, 1.4, 0.15)
            if (snow) box('#f4f7fc', at - 0.2, floor - 0.06, 1.4, 0.08)
            if (random() < 0.62) {
                const warm = random()
                const tone = `rgb(255,${176 + Math.round(warm * 44)},${92 + Math.round(warm * 74)})`
                glow(tone, at, floor, 1, 1.85)
                glow('rgba(0,0,0,0.45)', at, floor, 0.2, 1.85)
                glow('rgba(0,0,0,0.45)', at + 0.8, floor, 0.2, 1.85)
                glow('#000', at, floor + 0.92, 1, 0.07)
                glow('#000', at + 0.475, floor, 0.05, 1.85)
                // Somebody's lamp, or their plant on the sill.
                if (random() < 0.5) glow('#fff2d0', at + 0.24 + random() * 0.3, floor + 0.3, 0.2, 0.26)
                else glow('rgba(0,0,0,0.75)', at + 0.26 + random() * 0.3, floor, 0.24, 0.42)
            }
            if (festive) for (let bulb = 0; bulb < 9; bulb += 1) glow(['#ff5038', '#ffd070', '#50d878', '#60a8ff'][bulb % 4], at - 0.1 + bulb * 0.14, floor - 0.1, 0.06, 0.06)
        }
        if (shop) {
            const [paint, name] = shop
            box(paint, 0.25, 0, wide - 0.5, 3.1)
            box('rgba(255,255,255,0.12)', 0.25, 3.0, wide - 0.5, 0.1)
            const pane = wide - 2.4
            box('#1c2226', 0.55, 0.6, pane, 1.75)
            box('rgba(170,196,212,0.35)', 0.55, 1.4, pane, 0.95)
            box('#1c2226', wide - 1.6, 0.05, 1.05, 2.3)
            box(paint, wide - 1.48, 0.15, 0.81, 0.7)
            glow('#ffc988', 0.55, 0.6, pane, 1.75)
            glow('#ffe6b4', 0.55, 1.95, pane, 0.4)
            glow('#e0a060', wide - 1.48, 0.9, 0.81, 1.4)
            // What is in the window, against its light.
            for (let at = 0.7; at < pane + 0.3; at += 0.34) {
                const tall = 0.18 + random() * 0.5
                glow('rgba(40,18,8,0.8)', at, 0.6, 0.24, tall)
                box(['#c8a064', '#a04838', '#6a8a70', '#e0d4b8'][Math.floor(random() * 4)], at, 0.6, 0.24, tall)
            }
            box(paint, 0.55 + pane / 2 - 0.04, 0.6, 0.08, 1.75)
            glow('#000', 0.55 + pane / 2 - 0.04, 0.6, 0.08, 1.75)
            for (const [context, colour] of [[a, '#f2e2b8'], [b, '#c89a50']]) {
                context.fillStyle = colour
                context.font = `600 ${0.4 * PX}px Georgia, serif`
                context.textAlign = 'center'
                context.textBaseline = 'middle'
                context.fillText(name, x + w / 2, base - 2.73 * PX, w * 0.8)
            }
            // A striped awning.
            for (let stripe = 0; stripe < Math.floor((wide - 0.6) / 0.3); stripe += 1) box(stripe % 2 ? '#efe6d2' : paint, 0.3 + stripe * 0.3, 2.1, 0.3, 0.42)
            for (let stripe = 0; stripe < Math.floor((wide - 0.6) / 0.3); stripe += 1) glow('rgba(0,0,0,0.8)', 0.3 + stripe * 0.3, 2.1, 0.3, 0.42)
            if (snow) box('#f4f7fc', 0.28, 2.48, wide - 0.56, 0.1)
            if (festive) garland(0.3, wide - 0.3, 3.12)
        } else {
            // A front door up a few steps under a fanlight, and the parlour's windows.
            for (let step = 0; step < 3; step += 1) box(snow ? '#e6ebf2' : '#a8a294', 0.35 - step * 0.05 + step * 0.05, step * 0.17, 1.7, 0.17)
            box(trim, 0.5, 0.5, 1.4, 2.7)
            box(['#24443a', '#7a2028', '#20304c'][Math.floor(left) % 3], 0.68, 0.5, 1.04, 2.05)
            box('rgba(0,0,0,0.25)', 0.8, 0.7, 0.36, 0.7)
            box('rgba(0,0,0,0.25)', 1.24, 0.7, 0.36, 0.7)
            box('#26303a', 0.68, 2.62, 1.04, 0.42)
            glow('#ffca80', 0.68, 2.62, 1.04, 0.42)
            for (let bay = 1; bay < bays; bay += 1) {
                const at = pitch * (bay + 0.5) - 0.5
                box(trim, at - 0.14, 0.86, 1.28, 2.2)
                box('#28323a', at, 0.95, 1, 1.95)
                box('rgba(180,204,220,0.35)', at, 1.9, 1, 1)
                box(trim, at + 0.475, 0.95, 0.05, 1.95)
                box(trim, at, 1.9, 1, 0.07)
                if (snow) box('#f4f7fc', at - 0.18, 0.9, 1.36, 0.08)
                glow('#ffb868', at, 0.95, 1, 1.95)
                glow('#000', at + 0.475, 0.95, 0.05, 1.95)
                glow('#000', at, 1.9, 1, 0.07)
            }
            if (festive) { wreath(1.2, 1.85, 0.27); garland(0.42, 1.98, 3.2) }
            // Railings to the area below.
            for (let at = 2.2; at < wide - 0.1; at += 0.16) box('#14161a', at, 0, 0.035, 0.95)
            box('#14161a', 2.2, 0.86, wide - 2.3, 0.05)
        }
        left += wide
    }
    return [day, night]
}

// ------------------------------------------------- the kerb: lamps and trees

// Something on the pavement by the doors for each season: tubs of tulips, a café table, a heap of pumpkins.
function paintCorner(season, oval, line) {
    const x = -1.15
    if (season === 'winter') return
    if (season === 'summer') {
        // A café table, a chair either side and a parasol.
        line('#e8e4d8', 0.04, [[x, 0], [x, 2.3]])
        line('#e8e4d8', 0.05, [[x - 0.4, 0.74], [x + 0.4, 0.74]])
        for (const side of [-1, 1]) {
            line('#2f6a5a', 0.035, [[x + side * 0.92, 1.0], [x + side * 0.84, 0.46], [x + side * 0.52, 0.46], [x + side * 0.48, 0]])
            line('#2f6a5a', 0.035, [[x + side * 0.84, 0.46], [x + side * 0.92, 0]])
        }
        for (let stripe = 0; stripe < 8; stripe += 1) line(stripe % 2 ? '#f4ecd8' : '#d8483c', 0.24, [[x + (stripe - 3.5) * 0.22, 1.94], [x + (stripe - 3.5) * 0.05, 2.26]])
        oval('#ffffff', x + 0.18, 0.81, 0.05, 0.06)
        oval('#e8a03c', x - 0.16, 0.83, 0.05, 0.08)
        return
    }
    for (const [dx, wide] of [[-0.42, 0.3], [0.36, 0.34]]) {
        if (season === 'spring') {
            line('#8a5a3c', 0.3, [[x + dx - wide * 0.42, 0.18], [x + dx + wide * 0.42, 0.18]])
            line('#9a6846', 0.22, [[x + dx - wide * 0.66, 0.36], [x + dx + wide * 0.66, 0.36]])
            line('#6a4028', 0.06, [[x + dx - wide, 0.5], [x + dx + wide, 0.5]])
            for (let stem = 0; stem < 13; stem += 1) {
                const [sx, tall] = [x + dx + (stem / 12 - 0.5) * wide * 1.9, 0.84 + 0.16 * Math.sin(stem * 2.4)]
                line('#4f8a3e', 0.024, [[sx, 0.5], [sx, tall]])
                oval('#5f9a48', sx + 0.04, 0.62, 0.026, 0.13, 0.3)
                oval(['#e0404c', '#f4c83c', '#f08ab0', '#fff2e0'][stem % 4], sx, tall + 0.05, 0.05, 0.08)
            }
        } else for (const [px, py, r] of [[-0.2, 0.17, 0.24], [0.22, 0.15, 0.21], [0.02, 0.46, 0.19]]) {
            for (const rib of [-0.62, 0.62, -0.34, 0.34, 0]) oval(['#c85a18', '#e07a22', '#f09434'][Math.round((0.62 - Math.abs(rib)) * 3.2)], x + dx + px + rib * r, py, r * 0.46, r * 0.8)
            line('#5a6a34', 0.035, [[x + dx + px, py + r * 0.74], [x + dx + px + 0.03, py + r * 1.05]])
        }
    }
}

function paintKerb(season) {
    const scale = 2048 / NEAR_SPAN
    const [element, context] = canvas(2048, NEAR_HIGH * scale)
    const random = seeded(19)
    const base = element.height
    context.lineCap = 'round'
    const point = (x, y) => [(x + NEAR_SPAN / 2) * scale, base - y * scale]
    const leaves = { spring: ['#f2b8cc', '#fbdce6', '#e08aa8'], summer: ['#4a7a34', '#6a9a48', '#325a26'], autumn: ['#d8782a', '#b84a20', '#e8a83c'], winter: null }[season]
    const tips = []
    const branch = (x, y, angle, length, width, depth) => {
        const to = [x + Math.sin(angle) * length, y + Math.cos(angle) * length]
        context.strokeStyle = depth < 2 ? '#3a2e26' : '#443830'
        context.lineWidth = Math.max(0.7, width * scale)
        context.beginPath()
        context.moveTo(...point(x, y))
        context.lineTo(...point(...to))
        context.stroke()
        if (!leaves && depth > 0 && Math.abs(Math.sin(angle)) > 0.35) {
            // Snow lying along the upper side of each bough.
            context.strokeStyle = 'rgba(244,248,255,0.92)'
            context.lineWidth = Math.max(0.8, width * scale * 0.55)
            context.beginPath()
            context.moveTo(...point(x, y + width * 0.55))
            context.lineTo(...point(to[0], to[1] + width * 0.5))
            context.stroke()
        }
        if (depth > 2) tips.push(to)
        if (depth > 5) return
        const forks = depth < 1 ? 3 : 2 + (random() < 0.35 ? 1 : 0)
        for (let fork = 0; fork < forks; fork += 1) branch(...to, angle + (fork - (forks - 1) / 2) * (0.62 - depth * 0.03) + (random() - 0.5) * 0.4, length * (0.68 + random() * 0.18), width * 0.62, depth + 1)
    }
    for (const x of TREES) {
        // A trunk that flares at its foot, ridged bark, in a square of earth (or snow).
        const lean = (random() - 0.5) * 0.12
        const side = way => Array.from({ length: 13 }, (_, step) => {
            const y = step / 12 * 2.15
            return [x + lean * y / 2.15 + way * (0.085 + 0.05 * (1 - y / 2.15) + 0.13 * Math.exp(-y * 6)) + 0.012 * Math.sin(y * 9 + way), y]
        })
        context.fillStyle = '#3d3029'
        context.beginPath()
        for (const at of [...side(-1), ...side(1).reverse()]) context.lineTo(...point(...at))
        context.fill()
        for (let ridge = 0; ridge < 40; ridge += 1) {
            const y = random() * 1.9
            const across = (random() - 0.5) * 0.17
            context.strokeStyle = random() < 0.6 ? 'rgba(16,10,8,0.6)' : 'rgba(150,130,112,0.45)'
            context.lineWidth = 1.6 + random() * 2
            context.beginPath()
            context.moveTo(...point(x + lean * y / 2.15 + across, y))
            context.lineTo(...point(x + lean * y / 2.15 + across * 0.9 + 0.01, y + 0.15 + random() * 0.25))
            context.stroke()
        }
        for (const fork of [-0.5, 0.06, 0.52]) branch(x + lean, 2.05, fork + (random() - 0.5) * 0.2, 1.35 + random() * 0.35, 0.12, 1)
        if (!leaves) {
            context.fillStyle = '#eef3fb'
            context.beginPath()
            context.ellipse(...point(x, 0.0), 0.5 * scale, 0.13 * scale, 0, Math.PI, 0)
            context.fill()
        }
    }
    if (leaves) for (const [x, y] of tips) for (let leaf = 0; leaf < 15; leaf += 1) {
        const [px, py] = point(x + (random() - 0.5) * 0.9, y + (random() - 0.5) * 0.8)
        context.fillStyle = leaves[Math.floor(random() * 3)]
        context.globalAlpha = 0.85
        context.beginPath()
        context.ellipse(px, py, 4 + random() * 5.5, 2.6 + random() * 3.2, random() * 3, 0, Math.PI * 2)
        context.fill()
    }
    context.globalAlpha = 1
    paintCorner(season, (colour, x, y, rx, ry = rx, turn = 0) => { context.fillStyle = colour; context.beginPath(); context.ellipse(...point(x, y), rx * scale, ry * scale, -turn, 0, Math.PI * 2); context.fill() },
        (colour, width, points) => { context.strokeStyle = colour; context.lineWidth = width * scale; context.beginPath(); points.forEach((at, index) => context[index ? 'lineTo' : 'moveTo'](...point(...at))); context.stroke() })
    // Cast iron lamps with a glass lantern.
    for (const x of LAMPS) {
        const bar = (colour, bx, by, w, h) => { context.fillStyle = colour; const [px, py] = point(x + bx - w / 2, by + h); context.fillRect(px, py, w * scale, h * scale) }
        bar('#15191c', 0, 0, 0.34, 0.5)
        if (!leaves) {
            context.fillStyle = '#eef3fb'
            context.beginPath()
            context.ellipse(...point(x, 0), 0.42 * scale, 0.12 * scale, 0, Math.PI, 0)
            context.fill()
        }
        bar('#15191c', 0, 0.5, 0.2, 0.5)
        bar('#1c2226', 0, 1, 0.1, 2.5)
        bar('#15191c', 0, 2.9, 0.7, 0.05)
        bar('#15191c', 0, 3.44, 0.32, 0.06)
        context.fillStyle = '#d8dcd6'
        context.beginPath()
        for (const [bx, by] of [[-0.12, 3.5], [0.12, 3.5], [0.2, 4], [-0.2, 4]]) context.lineTo(...point(x + bx, by))
        context.fill()
        context.strokeStyle = '#15191c'
        context.lineWidth = 4.8
        context.closePath()
        context.stroke()
        context.fillStyle = leaves ? '#15191c' : '#eef3fb'
        context.beginPath()
        for (const [bx, by] of [[-0.25, 4], [0.25, 4], [0, 4.28]]) context.lineTo(...point(x + bx, by))
        context.fill()
    }
    return element
}

// --------------------------------------------------------------- the glass

// Who is out walking: which one, which way, how fast, and where along the
// street they start (the child keeps by the first, the dog by the old man).
const FOLK = [[0, 1, 1.22, 3], [1, -1, 1.45, 11], [2, 1, 1.22, 2.35], [3, -1, 0.86, 24], [6, -1, 0.86, 23.05], [4, 1, 1.36, 19], [5, -1, 1.1, 1.5]]
const PARS = /* glsl */`
uniform sampler2D streetDay; uniform sampler2D streetNight; uniform sampler2D streetKerb; uniform sampler2D streetFolk; uniform sampler2D streetCars;
uniform vec3 streetLegs[6]; uniform vec3 streetSleeves[6]; uniform vec3 streetFall; uniform vec3 streetNow; uniform float streetShift;
const vec4 FOLK[7] = vec4[7](${FOLK.map(one => `vec4(${one.map(value => value.toFixed(2)).join(', ')})`).join(', ')});
const float FOLK_CELL = ${FOLK_CELL.toFixed(2)};
const vec2 CAR_CELL = vec2(${CAR_CELL.map(value => value.toFixed(2)).join(', ')});
uniform vec3 skyTop; uniform vec3 skyHorizon; uniform vec4 skyLight; uniform vec4 skyWeather; uniform float museumAmbientTime;
varying vec3 vStreet;
float streetHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 43.7); }
float streetNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(streetHash(i), streetHash(i + vec2(1, 0)), f.x), mix(streetHash(i + vec2(0, 1)), streetHash(i + 1.0), f.x), f.y); }
float streetLimb(vec2 p, vec2 a, vec2 b, float r) { vec2 along = b - a; return length(p - a - along * clamp(dot(p - a, along) / dot(along, along), 0.0, 1.0)) - r; }
// One of the painted figures q metres from its foot; crisp when it is larger than it was painted.
vec4 streetFigure(float cell, vec2 q, float metre) {
    if (abs(q.x) > 1.18 || q.y < 0.0 || q.y > 2.36) return vec4(0.0);
    vec4 body = textureLod(streetFolk, (vec2(mod(cell, 4.0), 2.0 - floor(cell / 4.0)) + vec2(q.x / FOLK_CELL + 0.5, max(q.y, 0.01) / FOLK_CELL)) * vec2(0.25, 1.0 / 3.0), log2(max(metre * 106.7, 1.0)));
    body.rgb /= max(body.a, 0.05);
    float grain = metre * 106.7;
    body.a = mix(clamp((body.a - 0.5) / max(grain, 0.25) + 0.5, 0.0, 1.0), body.a, smoothstep(0.5, 1.0, grain));
    return body;
}
vec3 streetView(vec3 at, vec3 ray) {
    float day = smoothstep(0.02, 0.6, skyLight.x);
    float snow = skyWeather.y;
    // (Everyone's street runs from the same clock, so nobody always arrives to the same taxi.)
    float t = museumAmbientTime + streetShift;
    vec3 low = pow(skyHorizon, vec3(2.2));
    vec3 air = low * mix(0.55, 0.9, day);
    // (The sky's colour, half its strength, warmed where the sun is out.)
    vec3 sky = mix(low, vec3(dot(low, vec3(0.3, 0.55, 0.15))), 0.4);
    vec3 lit = mix(vec3(0.030, 0.034, 0.055), (sky * 0.62 + 0.10) * mix(vec3(1.0), vec3(1.16, 1.03, 0.86), day * (1.0 - skyLight.z)), day);
    float lamps = 1.0 - smoothstep(0.1, 0.5, skyLight.x);
    float haze = 0.08 + 0.17 * max(skyWeather.x, skyWeather.z);
    // Seen from inside, looking out: right is the other way.
    at.x = -at.x; ray.x = -ray.x;
    ray.z = max(ray.z, 0.03);
    vec2 slope = ray.xy / ray.z;
    // Over the road.
    vec2 far = at.xy + slope * ${FAR.toFixed(1)};
    vec2 uv = vec2(far.x / ${SPAN.toFixed(1)} + 0.5, far.y / ${HIGH.toFixed(2)});
    vec3 colour = mix(low, pow(skyTop, vec3(2.2)), smoothstep(0.0, 0.7, ray.y)) * mix(0.8, 1.0, day);
    vec4 wall = texture2D(streetDay, uv);
    vec3 shine = texture2D(streetNight, uv).rgb;
    if (far.y > 0.0 && uv.y < 0.998) {
        vec3 house = wall.rgb * lit + shine * shine * mix(0.10, 1.15, lamps);
        colour = mix(colour, mix(house, air, haze), wall.a);
    }
    if (far.y <= 0.0) {
        // The ground, out from the doors: x along the street, y away from them.
        float reach = at.y / max(-ray.y, 1e-3);
        vec2 g = vec2(at.x + ray.x * reach, ray.z * reach);
        float soft = fwidth(g.y) + 0.01;
        float road = smoothstep(${KERB.toFixed(1)}, ${KERB.toFixed(1)} + soft, g.y) * (1.0 - smoothstep(${FAR_KERB.toFixed(1)}, ${FAR_KERB.toFixed(1)} + soft, g.y));
        float kerb = 1.0 - smoothstep(0.09, 0.09 + soft, min(abs(g.y - ${KERB.toFixed(1)}), abs(g.y - ${FAR_KERB.toFixed(1)})));
        float rough = streetNoise(g * 2.3) * 0.6 + streetNoise(g * 7.0) * 0.4;
        vec2 slab = abs(fract(g * vec2(1.0, 1.25)) - 0.5);
        vec3 paving = vec3(0.34, 0.32, 0.29) * (0.8 + 0.35 * rough) * (1.0 - 0.35 * smoothstep(0.47, 0.49, max(slab.x, slab.y)) * (1.0 - smoothstep(0.05, 0.3, soft)));
        vec3 tarmac = vec3(0.075, 0.078, 0.085) * (0.75 + 0.5 * rough);
        float line = (1.0 - smoothstep(0.06, 0.06 + soft, abs(g.y - 7.35))) * step(fract(g.x * 0.22), 0.5);
        tarmac = mix(tarmac, vec3(0.6), line * 0.8);
        // Snow: trodden on the pavement, ploughed to slush with wheel tracks on the road.
        float trodden = smoothstep(0.25, 0.75, streetNoise(g * vec2(0.8, 1.7) + 4.0)) * (1.0 - smoothstep(0.4, 1.5, abs(g.y - 1.6)));
        paving = mix(paving, vec3(0.80, 0.84, 0.92) * (0.86 + 0.18 * rough), snow * (1.0 - 0.45 * trodden));
        float tracks = min(min(abs(g.y - 4.7), abs(g.y - 6.1)), min(abs(g.y - 8.6), abs(g.y - 10.0)));
        tarmac = mix(tarmac, vec3(0.56, 0.59, 0.65) * (0.7 + 0.5 * rough), snow * smoothstep(0.18, 0.5, tracks + 0.22 * (rough - 0.5)));
        // What the trees let fall lies about, thickest along the kerb.
        vec2 drift = g * 3.4;
        float leaf = streetHash(floor(drift) + 17.0);
        vec2 lies = fract(drift) - 0.5 - 0.5 * (vec2(leaf, fract(leaf * 7.3)) - 0.5);
        lies = mat2(cos(leaf * 40.0), sin(leaf * 40.0), -sin(leaf * 40.0), cos(leaf * 40.0)) * lies;
        float gutter = exp(-pow(g.y - ${KERB.toFixed(1)}, 2.0) * 5.0);
        float fallen = (1.0 - smoothstep(0.10, 0.10 + soft * 3.0, length(lies * vec2(1.0, 2.1)))) * step(fract(leaf * 13.7), 0.22 + 0.5 * gutter) * smoothstep(0.02, 0.06, streetFall.r) * (1.0 - smoothstep(0.06, 0.25, soft));
        vec3 shed = streetFall * (0.65 + 0.7 * fract(leaf * 3.1));
        paving = mix(paving, shed, fallen);
        tarmac = mix(tarmac, shed * 0.8, fallen);
        vec3 ground = mix(mix(paving, tarmac, road), vec3(0.5, 0.48, 0.45) * mix(1.0, 1.6, snow), kerb * 0.8) * lit;
        // The shadows of whatever stands along this kerb (its picture, laid down
        // towards the doors), and the dark where each of them meets the ground.
        float before = ${NEAR.toFixed(1)} - g.y;
        float thrown = textureLod(streetKerb, vec2((g.x - 0.55 * before) / ${NEAR_SPAN.toFixed(1)} + 0.5, clamp(before * 1.25, 0.02, 4.0) / ${NEAR_HIGH.toFixed(1)}), 2.0 + before).a * step(0.0, before);
        float foot = textureLod(streetKerb, vec2(g.x / ${NEAR_SPAN.toFixed(1)} + 0.5, 0.08 / ${NEAR_HIGH.toFixed(1)}), 3.0).a * exp(-before * before * 40.0);
        ground *= 1.0 - 0.42 * thrown * day * (1.0 - 0.8 * skyWeather.x);
        // Lamplight in pools, light spilling from the shops, and all of it again in the wet.
        float pools = 0.0;
        for (int i = 0; i < 2; i++) { vec2 d = g - vec2(i == 0 ? ${LAMPS[0].toFixed(1)} : ${LAMPS[1].toFixed(1)}, ${NEAR.toFixed(1)}); pools += exp(-dot(d, d) * 0.16); }
        vec3 albedo = mix(mix(paving, tarmac, road), vec3(0.6), kerb * 0.5);
        ground += albedo * vec3(1.0, 0.62, 0.30) * pools * 0.95 * lamps;
        vec2 shop = vec2(g.x / ${SPAN.toFixed(1)} + 0.5, (0.4 + (${FAR.toFixed(1)} - g.y) * 0.32) / ${HIGH.toFixed(2)});
        vec3 spill = textureLod(streetNight, shop, 3.0).rgb;
        ground += spill * spill * lamps * (albedo * exp(-(${FAR.toFixed(1)} - g.y) * 0.35) + 0.16 * max(skyWeather.x, 0.35) * road);
        ground *= 1.0 - 0.55 * foot;
        // Rain lies on it like dark glass: the houses and their windows again, upside down and broken by the drops.
        float wet = skyWeather.x;
        if (wet > 0.02) {
            float ripple = streetNoise(vec2(g.x * 2.0, g.y * 7.0 - t * 0.6)) - 0.5;
            vec2 ring = fract(g * vec2(1.6, 2.6)) - 0.5;
            float drop = streetHash(floor(g * vec2(1.6, 2.6)));
            float life = fract(t * 1.3 + drop * 7.0);
            float ringed = (1.0 - smoothstep(0.0, 0.05 + soft, abs(length(ring - 0.2 * vec2(drop - 0.5)) - life * 0.32))) * (1.0 - life) * (1.0 - smoothstep(3.0, 9.0, g.y));
            vec2 mirror = vec2((far.x + ripple * mix(0.22, 0.5, lamps)) / ${SPAN.toFixed(1)} + 0.5, (-far.y * 0.9 + ripple * 0.7) / ${HIGH.toFixed(2)});
            vec3 above = mix(textureLod(streetDay, mirror, 3.4).rgb, low * 0.8, step(0.98, mirror.y)) * lit;
            vec3 shining = textureLod(streetNight, mirror, 1.0).rgb;
            float sheen = wet * mix(0.34, 0.62, road) * smoothstep(0.5, 6.0, g.y) * (0.75 + 0.5 * rough);
            ground = mix(ground * (1.0 - 0.35 * wet), above * 0.62 + shining * shining * mix(0.05, 0.9, lamps), sheen);
            ground += ringed * wet * (lit * 0.3 + vec3(0.12, 0.08, 0.04) * lamps);
        }
        colour = mix(ground, air, haze * smoothstep(1.0, 14.0, g.y));
    }
    // Folk on the pavement opposite, each at a pace of their own: painted from
    // the coat up, their legs and near arm swinging from hip, knee and shoulder.
    vec2 walk = at.xy + slope * 13.2;
    float metre = max(fwidth(walk.y), 0.002);
    vec3 streetlit = lit * 0.95 + vec3(0.38, 0.22, 0.10) * lamps;
    for (int i = 0; i < 7; i++) {
        vec4 one = FOLK[i];
        float cell = one.x;
        float tall = cell == 2.0 ? 0.64 : 0.95 + 0.06 * fract(one.w * 0.37);
        vec2 q = vec2(fract((walk.x * one.y - t * one.z + one.w) / 34.0) * 34.0 - 17.0, walk.y) / tall;
        if (abs(q.x) > 1.15 || q.y > 2.36) continue;
        float fine = metre * 1.3 / tall;
        bool dog = cell == 6.0;
        float beat = t * one.z * (dog ? 13.0 : 4.35) / tall + one.w;
        q.y -= (dog ? 0.012 : 0.026) * abs(cos(beat));
        vec3 trousers = dog ? vec3(0.42, 0.26, 0.11) : streetLegs[i > 4 ? i - 1 : i];
        for (int side = 0; side < 2; side++) {
            float turn = beat + (side == 0 ? 3.14159 : 0.0);
            float thigh = (dog ? 0.5 : 0.44) * sin(turn);
            float shin = thigh - 0.10 - 0.95 * max(0.0, cos(turn));
            vec2 leg = dog ? vec2(0.17, 0.15) : vec2(0.45, 0.43);
            for (int pair = 0; pair < (dog ? 2 : 1); pair++) {
                vec2 hip = dog ? vec2(pair == 0 ? -0.20 : 0.15, 0.34) : vec2(-0.01, 0.92);
                vec2 knee = hip + leg.x * vec2(sin(thigh), -cos(thigh));
                vec2 foot = knee + leg.y * vec2(sin(shin), -cos(shin));
                float d = min(streetLimb(q, hip, knee, dog ? 0.035 : 0.085), streetLimb(q, knee, foot, dog ? 0.024 : 0.06));
                colour = mix(colour, trousers * streetlit * (side == 0 ? 0.55 : 1.0), 1.0 - smoothstep(0.0, fine, d));
                if (!dog) colour = mix(colour, vec3(0.022, 0.016, 0.013) * (0.4 + streetlit), 1.0 - smoothstep(0.0, fine, streetLimb(q, foot + vec2(-0.03, -0.01), foot + vec2(0.13, -0.025 + 0.06 * max(0.0, cos(turn))), 0.045)));
            }
        }
        float lod = log2(max(fwidth(walk.y) / tall * 106.7, 1.0));
        vec2 place = vec2(mod(cell, 4.0), 2.0 - floor(cell / 4.0));
        vec4 body = textureLod(streetFolk, (place + vec2(q.x / FOLK_CELL + 0.5, max(q.y, 0.01) / FOLK_CELL)) * vec2(0.25, 1.0 / 3.0), lod);
        if (abs(q.x) < 1.15) colour = mix(colour, body.rgb / max(body.a, 0.05) * streetlit, body.a);
        // The near arm, for those with a hand free.
        if (cell < 2.0) {
            float swing = -0.5 * sin(beat);
            vec2 shoulder = vec2(-0.02, 1.37);
            vec2 elbow = shoulder + 0.29 * vec2(sin(swing), -cos(swing));
            vec2 hand = elbow + 0.26 * vec2(sin(swing + 0.4), -cos(swing + 0.4));
            vec3 sleeve = streetSleeves[i] * streetlit;
            float arm = min(streetLimb(q, shoulder, elbow, 0.062), streetLimb(q, elbow, hand, 0.05));
            colour = mix(colour, sleeve * 0.45, 1.0 - smoothstep(0.0, fine, arm - 0.014));
            colour = mix(colour, sleeve, 1.0 - smoothstep(0.0, fine, arm));
            colour = mix(colour, vec3(0.62, 0.36, 0.25) * streetlit, 1.0 - smoothstep(0.0, fine, length(q - hand - vec2(0.012, -0.055)) - 0.042));
        }
        if (skyWeather.x > 0.05 && cell != 2.0 && !dog) {
            vec4 brolly = textureLod(streetFolk, (vec2(3.0, 1.0) + vec2(q.x / FOLK_CELL + 0.5, max(q.y, 0.02) / FOLK_CELL)) * vec2(0.25, 1.0 / 3.0), lod);
            vec3 cloth = i == 0 ? vec3(0.62, 0.07, 0.08) : i == 1 ? vec3(0.03, 0.035, 0.05) : i == 3 ? vec3(0.05, 0.20, 0.15) : i == 5 ? vec3(0.75, 0.48, 0.05) : vec3(0.08, 0.17, 0.42);
            colour = mix(colour, brolly.rgb / max(brolly.a, 0.05) * cloth * streetlit, brolly.a * smoothstep(0.05, 0.25, skyWeather.x));
        }
    }
    // Two lanes of traffic: the near one to the right, the far one to the left.
    for (int lane = 1; lane >= 0; lane--) {
        float l = float(lane);
        float dir = lane == 0 ? 1.0 : -1.0;
        vec2 p = at.xy + slope * (lane == 0 ? 5.4 : 9.3);
        float speed = lane == 0 ? 6.4 : 7.3;
        float along = p.x * dir - t * speed + l * 31.0;
        float number = floor(along / 46.0);
        float pick = streetHash(vec2(number, l * 7.0 + 3.0));
        float kind = floor(streetHash(vec2(number + 0.5, l * 5.0 + 11.0)) * 7.99);
        // (Lettered ones only go the way that can be read.)
        if (lane == 1 && mod(kind, 3.0) == 0.0) kind += 1.0;
        vec2 c = vec2(fract(along / 46.0) * 46.0 - 23.0 - (pick - 0.5) * 14.0, p.y);
        float aa = max(fwidth(p.y), 0.004) * 1.5;
        if (pick > 0.85) continue; // A gap in the traffic.
        // Its shadow on the road.
        colour *= 1.0 - 0.62 * exp(-c.y * c.y * 34.0) * (1.0 - smoothstep(1.7, 2.35, abs(c.x)));
        if (abs(c.x) < 2.66) {
            // The body rides on its springs; the wheels stay on the road.
            float ride = c.y > 0.45 ? 0.012 * sin(t * 9.0 + number) + 0.006 * c.x * sin(t * 2.3 + number * 2.0) : 0.0;
            vec2 cell = vec2(mod(kind, 2.0), 3.0 - floor(kind / 2.0));
            vec2 inside = vec2(c.x / CAR_CELL.x + 0.5, clamp((c.y - ride) / CAR_CELL.y, 0.004, 0.99));
            vec4 car = c.y < 0.0 || c.y > 2.34 ? vec4(0.0) : textureLod(streetCars, (cell + inside) * vec2(0.5, 0.25), log2(max(fwidth(p.y) * 142.2, 1.0)));
            vec3 paint = car.rgb / max(car.a, 0.05);
            vec2 hub = vec2(abs(c.x) - 1.36, c.y - 0.34);
            float spoke = atan(hub.y, (c.x > 0.0 ? 1.0 : -1.0) * hub.x) * 5.0 + t * speed / 0.34 * 5.0;
            paint *= 1.0 - 0.45 * smoothstep(0.0, 0.6, sin(spoke)) * step(length(hub), 0.19) * step(0.075, length(hub));
            paint = paint * (lit * 1.12 + vec3(0.17, 0.105, 0.055) * lamps) + low * 0.10 * day * exp(-pow((c.y - 0.92) * 12.0, 2.0));
            colour = mix(colour, mix(paint, air, haze * 0.35), car.a);
        }
        // Its lamps, and their glare after dark.
        float head = length((c - vec2(2.1, 0.72)) * vec2(1.0, 1.2));
        float tail = length((c - vec2(-2.12, 0.74)) * vec2(1.3, 1.0));
        colour += vec3(1.0, 0.93, 0.78) * ((1.0 - smoothstep(0.08, 0.08 + aa, head)) * mix(2.2, 0.5, day) + lamps * (0.35 * exp(-head * head * 5.0) + 0.10 * exp(-head * 1.4)));
        colour += vec3(1.0, 0.07, 0.03) * ((1.0 - smoothstep(0.08, 0.08 + aa, tail)) * mix(1.4, 0.3, day) + lamps * 0.35 * exp(-tail * tail * 6.0));
        float throw_ = c.x - 2.1;
        colour += vec3(1.0, 0.9, 0.7) * lamps * 0.12 * step(0.0, throw_) * exp(-throw_ * 0.5) * (1.0 - smoothstep(0.0, 0.22, abs(c.y - 0.2)));
        // Spray off the wheels in the wet, and the lamps again, long, in the road.
        float wet = skyWeather.x;
        if (wet > 0.05 && c.y < 0.5) {
            float mist = exp(-max(0.0, -c.x - 1.3) * 0.8) * step(c.x, 1.0) * smoothstep(0.42, 0.0, c.y) * step(0.0, c.y);
            colour = mix(colour, lit * 0.75 + vec3(0.07, 0.05, 0.03) * lamps, 0.4 * wet * mist * (0.6 + 0.4 * streetNoise(vec2(c.x * 5.0 + t * 9.0, c.y * 9.0))));
            float under = smoothstep(-1.5, -0.05, c.y) * step(c.y, 0.0);
            colour += wet * under * (vec3(1.0, 0.88, 0.62) * exp(-abs(c.x - 2.1) * 4.0) * mix(0.5, 0.12, day) + vec3(1.0, 0.08, 0.04) * exp(-abs(c.x + 2.1) * 4.5) * mix(0.55, 0.1, day)) * (0.6 + 0.4 * streetNoise(vec2(c.x * 3.0, c.y * 14.0 - t * 2.0)));
        }
    }
    // Now and then a delivery bicycle goes by, close in to the kerb.
    if (streetNow.x == 1.0) {
        vec2 p = at.xy + slope * 4.0;
        float along = streetNow.y * 4.4 - 14.0;
        vec2 q = p - vec2(along, 0.0);
        float metre = max(fwidth(p.y), 0.001);
        float fine = metre * 1.3;
        if (abs(q.x) < 1.2 && q.y < 2.4 && q.y > -0.1) {
            float turn = along / 0.42;
            colour *= 1.0 - 0.4 * exp(-q.y * q.y * 90.0) * (1.0 - smoothstep(0.6, 1.0, abs(q.x)));
            for (int side = 0; side < 2; side++) {
                float a = -turn + (side == 0 ? 3.14159 : 0.0);
                vec2 hip = vec2(-0.2, 0.96);
                vec2 foot = vec2(-0.02, 0.34) + 0.16 * vec2(cos(a), sin(a));
                vec2 span = foot - hip;
                float reach = min(length(span), 0.85);
                float half_ = 0.5 * reach;
                vec2 knee = hip + 0.5 * span + sqrt(max(0.0, 0.1892 - half_ * half_)) * normalize(vec2(-span.y, span.x));
                float leg = min(streetLimb(q, hip, knee, 0.078), streetLimb(q, knee, foot, 0.055));
                colour = mix(colour, streetLegs[1] * 1.6 * streetlit * (side == 0 ? 0.5 : 1.0), 1.0 - smoothstep(0.0, fine, leg));
                colour = mix(colour, vec3(0.03) * (0.4 + streetlit), 1.0 - smoothstep(0.0, fine, streetLimb(q, foot + vec2(-0.05, -0.02), foot + vec2(0.11, -0.03), 0.04)));
            }
            for (int wheel = 0; wheel < 2; wheel++) {
                vec2 d = q - vec2(wheel == 0 ? -0.53 : 0.53, 0.34);
                float r = length(d);
                colour = mix(colour, vec3(0.02), 1.0 - smoothstep(0.0, fine, abs(r - 0.315) - 0.02));
                float spoke = abs(fract((atan(d.y, d.x) + along / 0.34) * 1.2732) - 0.5) * r * 0.785;
                colour = mix(colour, vec3(0.5) * streetlit, 0.6 * (1.0 - smoothstep(0.004, 0.004 + fine, spoke)) * step(r, 0.3));
            }
            vec4 rider = streetFigure(9.0, q + vec2(0.0, 0.008 * sin(turn * 2.0)) * step(0.9, q.y), metre);
            colour = mix(colour, rider.rgb * streetlit, rider.a);
            float lamp = length(q - vec2(0.56, 0.8));
            colour += vec3(1.0, 0.85, 0.55) * lamps * ((1.0 - smoothstep(0.03, 0.03 + fine, lamp)) + 0.3 * exp(-lamp * lamp * 14.0));
        }
    }
    // The kerb on this side.
    vec2 near = at.xy + slope * ${NEAR.toFixed(1)};
    vec2 bough = near;
    bough.x += 0.03 * smoothstep(2.0, 6.0, near.y) * sin(t * 1.1 + near.y) * (1.0 + 2.0 * abs(skyWeather.w));
    vec4 kerbside = texture2D(streetKerb, vec2(bough.x / ${NEAR_SPAN.toFixed(1)} + 0.5, near.y / ${NEAR_HIGH.toFixed(1)}));
    if (near.y > 0.0 && near.y < ${(NEAR_HIGH - 0.05).toFixed(2)}) {
        // Close to, its edges are cut clean rather than left to blur.
        float grain = fwidth(near.y) * 114.0;
        kerbside.a = mix(clamp((kerbside.a - 0.5) / max(grain, 0.2) + 0.5, 0.0, 1.0), kerbside.a, smoothstep(0.5, 1.0, grain));
        colour = mix(colour, kerbside.rgb / max(kerbside.a, 0.05) * (lit + vec3(0.10, 0.06, 0.03) * lamps), kerbside.a);
    }
    float nearly = max(fwidth(near.y), 0.001);
    if (snow > 0.5) {
        // The snowman: he sags and leans as rain gets into him, and somebody pats him back into shape after.
        float sag = streetNow.z;
        vec2 q = near - vec2(-1.15, 0.0);
        float down = q.y / (1.0 - 0.52 * sag);
        q = vec2((q.x - 0.28 * sag * smoothstep(0.7, 1.9, down)) / (1.0 + 0.42 * sag * (1.0 - smoothstep(0.0, 1.1, down))), down);
        colour = mix(colour, vec3(0.80, 0.84, 0.92) * lit, 0.7 * sag * (1.0 - smoothstep(0.7, 1.0, length((near - vec2(-1.1, 0.02)) * vec2(1.0, 7.0)))));
        vec4 man = streetFigure(8.0, q, nearly);
        colour = mix(colour, man.rgb * (lit + vec3(0.16, 0.10, 0.05) * lamps) * (1.0 - 0.12 * sag), man.a);
    }
    if (streetNow.x == 3.0) {
        // Carol singers come along to the lamp, sing a while and go on; notes drift up from them.
        float come = 1.0 - smoothstep(0.0, 7.0, streetNow.y);
        float go = smoothstep(38.0, 46.0, streetNow.y);
        float moving = min(1.0, 4.0 * come * (1.0 - come)) + min(1.0, 4.0 * go * (1.0 - go));
        vec2 q = near - vec2(0.95 + 9.0 * come - 11.0 * go, 0.0);
        float who = floor((q.x + 0.84) / 0.56);
        q.y -= 0.03 * moving * abs(sin(t * 5.0 + who * 1.3));
        q.x += (1.0 - moving) * 0.022 * sin(t * 1.5 + who * 0.8) * smoothstep(0.2, 1.6, q.y);
        vec4 choir = streetFigure(10.0, q, nearly);
        colour = mix(colour, choir.rgb * (lit + vec3(0.30, 0.19, 0.09) * lamps), choir.a);
        float lantern = length(q - vec2(-0.8, 1.86));
        colour += lamps * vec3(1.0, 0.68, 0.32) * (0.7 * exp(-lantern * lantern * 40.0) + 0.22 * exp(-lantern * 2.2));
        for (int i = 0; i < 4; i++) {
            float f = float(i);
            float life = fract(t * 0.21 + f * 0.25);
            vec2 d = q - vec2(-0.5 + 0.42 * f + 0.12 * sin(t * 1.3 + f * 2.0), 1.75 + life * 1.1);
            float note = min(length((d + vec2(0.0, 0.0)) * vec2(1.0, 1.35)) - 0.042, max(abs(d.x - 0.036) - 0.009, abs(d.y - 0.09) - 0.09));
            note = min(note, max(abs(d.x - 0.065) - 0.035, abs(d.y - 0.165 + 0.5 * (d.x - 0.036)) - 0.014));
            colour = mix(colour, vec3(1.0, 0.86, 0.55) * mix(0.9, 0.4, day), (1.0 - smoothstep(0.0, nearly * 1.4, note)) * sin(life * 3.14159) * (1.0 - moving) * 0.9);
        }
    }
    for (int i = 0; i < 2; i++) {
        vec2 d = near - vec2(i == 0 ? ${LAMPS[0].toFixed(1)} : ${LAMPS[1].toFixed(1)}, 3.76);
        float r = length(d * vec2(1.15, 1.0));
        colour += lamps * (vec3(1.0, 0.78, 0.46) * (1.0 - smoothstep(0.12, 0.22, r)) * 2.4 + vec3(1.0, 0.60, 0.28) * (0.55 * exp(-r * r * 4.0) + 0.16 * exp(-r * 1.1)));
    }
    // Snow coming down, near and far, or rain.
    for (int layer = 0; layer < 3; layer++) {
        float f = float(layer);
        float depth = 0.5 + f * f * 1.6 + f * 0.7;
        vec2 p = at.xy + slope * depth;
        if (skyWeather.z > 0.01) {
            float cell = 0.30 + 0.10 * f;
            vec2 q = vec2(p.x + 0.12 * sin(t * 0.7 + p.y * 1.3 + f) + t * (0.10 + 0.4 * skyWeather.w), p.y + t * (0.75 + 0.12 * f)) / cell;
            vec2 id = floor(q);
            float h = streetHash(id + f * 17.0);
            vec2 off = q - id - 0.5 - 0.3 * vec2(sin(h * 40.0 + t), cos(h * 70.0));
            float size = 0.028 + 0.03 * h;
            float flake = (1.0 - smoothstep(size * 0.4, size + fwidth(q.y), length(off))) * step(1.0 - 0.75 * skyWeather.z, fract(h * 13.7));
            colour = mix(colour, vec3(0.92, 0.95, 1.0) * (lit * 1.5 + vec3(0.16, 0.12, 0.08) * lamps), flake * 0.85);
        }
        // Blossom or leaves coming off the trees, turning over as they fall.
        if (streetFall.x > 0.0 && skyWeather.z <= 0.01) {
            float cell = 0.85 + 0.35 * f;
            vec2 q = vec2(p.x + t * (0.28 + 0.9 * skyWeather.w) + 0.28 * sin(t * 0.9 + p.y * 1.6 + f * 2.0), p.y + t * (0.42 + 0.10 * f)) / cell;
            vec2 id = floor(q);
            float h = streetHash(id + f * 23.0);
            vec2 off = (q - id - 0.5 - 0.28 * vec2(sin(h * 40.0), cos(h * 70.0))) * cell;
            float turn = h * 6.0 + t * (1.4 + h * 2.0);
            off = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * off;
            float petal = length(off * vec2(1.0, 1.7 + 1.5 * abs(sin(t * 2.2 + h * 9.0)))) - (0.022 + 0.018 * h);
            colour = mix(colour, streetFall * (0.75 + 0.5 * h) * (lit * 1.15 + vec3(0.12, 0.07, 0.03) * lamps), (1.0 - smoothstep(0.0, fwidth(p.y) * 1.4 + 0.004, petal)) * step(h, 0.55));
        }
        if (skyWeather.x > 0.01) {
            vec2 q = vec2(p.x * 14.0, p.y * 0.9 + t * (7.0 + f));
            float h = streetHash(floor(q) + f * 11.0);
            float streak = step(1.0 - 0.32 * skyWeather.x, h) * (1.0 - smoothstep(0.02, 0.16, abs(fract(q.x) - 0.5))) * smoothstep(0.0, 0.5, fract(q.y));
            colour += (lit * 0.35 + vec3(0.10, 0.07, 0.04) * lamps) * streak * 0.5;
        }
    }
    if (streetNow.x == 2.0) {
        // A snowball: thrown from across the road, bursts on the glass, and slides off it.
        vec2 aim = vec2(0.92, 1.82);
        float flight = clamp(streetNow.y / 0.75, 0.0, 1.0);
        if (flight < 1.0) {
            vec2 p = at.xy + slope * mix(8.0, 0.05, flight) - (aim + vec2(2.2 * (1.0 - flight), 1.5 * flight * (1.0 - flight)));
            colour = mix(colour, vec3(0.94, 0.96, 1.0) * (lit * 1.3 + 0.12 * lamps), 1.0 - smoothstep(0.075, 0.075 + 2.0 * fwidth(p.y), length(p)));
        } else {
            float after = streetNow.y - 0.75;
            float slide = 0.03 * after * after * 0.35;
            vec2 p = at.xy - aim + vec2(0.0, slide);
            p.y *= p.y > 0.0 ? 1.0 / (1.0 + slide * 1.4) : 1.0;
            float size = 0.30 * (1.0 - exp(-after * 26.0)) * (1.0 - 0.35 * smoothstep(3.0, 12.0, after));
            vec4 burst = streetFigure(11.0, p / max(size, 0.01) + vec2(0.0, 1.2), fwidth(at.y) / max(size, 0.01));
            float melt = smoothstep(4.0, 13.0, after + 2.5 * streetNoise(at.xy * 24.0));
            colour = mix(colour, burst.rgb * (lit * 1.25 + vec3(0.18, 0.14, 0.10) * lamps), burst.a * 0.94 * (1.0 - melt));
        }
    }
    return colour;
}`

// Every few minutes, for whoever happens to be looking: a delivery bicycle, a
// snowball at the glass, or (at the end of the year) three carol singers. From
// the shared clock, so visitors standing together see it together.
const SURPRISES = ['bicycle', 'snowball', 'carols']
const LASTS = { bicycle: 7, snowball: 16, carols: 47 }
const SURPRISE = Object.freeze({ id: 'street-surprise', every: 210, seconds: 47, chance: 0.85 })
export function museumStreetSurprise(now, { snow, festive, rain }) {
    const occurrence = museumHappeningAt('gallery', SURPRISE, now)
    if (!occurrence) return null
    const among = SURPRISES.filter(kind => kind === 'bicycle' || (snow && !rain && (kind === 'snowball' || festive)))
    const kind = among[Math.floor(occurrence.roll * among.length)]
    return occurrence.elapsed < LASTS[kind] ? { kind, elapsed: occurrence.elapsed } : null
}

// Seconds the street runs ahead of the ambient clock (also for its light on the lobby floor).
export const STREET_SHIFT = { value: 0 }
// What each wears on their legs and arm, per season, as the glass needs them:
// [trousers, sleeve] in the order they are painted.
const WARDROBE = {
    winter: [['#2a2430', '#8c1f2a'], ['#20242c', '#1f2c46'], ['#5a2f4c', '#d8a62c'], ['#3c342a', '#6a4a2c'], ['#2c3a50', '#b2502a'], ['#241f1c', '#1f4a3a']],
    spring: [['#c9a78a', '#d86a86'], ['#4a4e58', '#7a8a9a'], ['#c9a78a', '#f0c040'], ['#6a5c48', '#8a9a6a'], ['#34486a', '#d8d2c4'], ['#7a4a3a', '#3f8f86']],
    summer: [['#d2a184', '#d2a184'], ['#b8a88a', '#e8e4d8'], ['#d8ab90', '#e8604a'], ['#a08a68', '#c8d4dc'], ['#4a6a8c', '#d8a184'], ['#6b4230', '#6b4230']],
    autumn: [['#4a3438', '#b0522c'], ['#2c3038', '#5a5048'], ['#5a4030', '#c03a2c'], ['#4a4032', '#7a6438'], ['#2f3c52', '#8a3a30'], ['#3a2a20', '#6a7a3c']],
}
export const museumStreetWardrobe = season => WARDROBE[season]

// What comes off the trees in the wind.
const FALLING = { spring: '#f8c6d8', autumn: '#d9762a' }
const BLANK = () => {
    const texture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
    texture.needsUpdate = true
    return texture
}
const picture = (element, colorSpace = THREE.SRGBColorSpace) => {
    const texture = new THREE.CanvasTexture(element)
    texture.colorSpace = colorSpace
    texture.wrapS = THREE.RepeatWrapping
    texture.anisotropy = 4
    return texture
}

// (By itself for the building of its shader ahead: museumKindling.)
export function streetGlassShader(glass, uniforms = {}) {
    glass.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms, { skyTop: MUSEUM_SKY_UNIFORMS.skyTop, skyHorizon: MUSEUM_SKY_UNIFORMS.skyHorizon,
            skyLight: MUSEUM_SKY_UNIFORMS.skyLight, skyWeather: MUSEUM_SKY_UNIFORMS.skyWeather, museumAmbientTime: MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime })
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vStreet;')
            .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvStreet = (modelMatrix * vec4(transformed, 1.0)).xyz;')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${PARS}`)
            .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = streetView(vStreet, normalize(vStreet - cameraPosition));')
    }
    glass.customProgramCacheKey = () => 'museum-street-glass-4'
    return glass
}

// The doors' glass. The pictures are painted when the page is idle (a visitor
// starts out facing the other way); until then only the sky and road show.
export function createMuseumStreetGlass() {
    const glass = new THREE.MeshStandardMaterial({ color: '#0d1113', emissive: '#ffffff', emissiveIntensity: 1, roughness: 0.08, metalness: 0 })
    const uniforms = { streetDay: { value: BLANK() }, streetNight: { value: BLANK() }, streetKerb: { value: BLANK() }, streetFolk: { value: BLANK() }, streetCars: { value: BLANK() },
        streetLegs: { value: Array.from({ length: 6 }, () => new THREE.Color()) }, streetSleeves: { value: Array.from({ length: 6 }, () => new THREE.Color()) }, streetFall: { value: new THREE.Color(0, 0, 0) }, streetNow: { value: new THREE.Vector3() }, streetShift: STREET_SHIFT }
    streetGlassShader(glass, uniforms)
    glass.userData.street = uniforms
    const idle = typeof window !== 'undefined' && window.requestIdleCallback ? callback => window.requestIdleCallback(callback, { timeout: 3000 }) : callback => setTimeout(callback, 60)
    let looked = 0
    let asked = 0
    let kind = 0
    let since = 0
    glass.onBeforeRender = () => {
        const now = museumNow()
        const passed = Math.min(2, now - looked)
        looked = now
        const { value } = uniforms.streetNow
        // (What is going on is only worked out four times a second.)
        if (now - asked > 0.25) {
            asked = now
            const { snow, festive } = museumSeason()
            const surprise = museumStreetSurprise(now, { snow, festive, rain: MUSEUM_SKY_UNIFORMS.skyWeather.value.x > 0.2 })
            kind = surprise ? SURPRISES.indexOf(surprise.kind) + 1 : 0
            since = surprise ? now - surprise.elapsed : now
        }
        value.x = kind
        value.y = now - since
        // Half a minute of rain has the snowman in a heap; it takes a couple of minutes to put him right.
        value.z = Math.min(1, Math.max(0, value.z + passed * (MUSEUM_SKY_UNIFORMS.skyWeather.value.x > 0.2 ? 1 / 30 : -1 / 120)))
    }
    // Paints the street, and has `send` take each picture to the GPU in an idle
    // moment of its own: left to the first look at the doors, all five went
    // together and held the screen for a sixth of a second. The function it
    // returns lets go of everything.
    return { glass, open(send = null) {
        let live = true
        STREET_SHIFT.value = Math.max(0, museumNow() % 1800 - MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime.value)
        const { season, snow, festive } = museumSeason()
        const show = (name, element) => {
            uniforms[name].value.dispose()
            const texture = uniforms[name].value = picture(element)
            if (send) idle(() => live && send(texture))
        }
        const clothes = museumStreetWardrobe(season)
        clothes.forEach(([trousers, sleeve], index) => { uniforms.streetLegs.value[index].set(trousers); uniforms.streetSleeves.value[index].set(sleeve) })
        uniforms.streetFall.value.set(FALLING[season] ?? '#000000')
        // (Without it, should it fail to load, the street is simply empty.)
        const life = import('./museumStreetLife').catch(() => null)
        let night = null
        const steps = [() => {
            const [day, lights] = paintHouses(snow, festive)
            night = lights
            show('streetDay', day)
        }, () => show('streetNight', night), () => show('streetKerb', paintKerb(season)), () => life.then(painter => painter && live && show('streetFolk', painter.paintStreetFolk(season, festive))),
        () => life.then(painter => painter && live && show('streetCars', painter.paintStreetCars(season, festive)))]
        const next = () => {
            if (!live) return
            steps.shift()?.()
            if (steps.length) idle(next)
        }
        idle(next)
        return () => {
            live = false
            glass.dispose()
            for (const name of ['streetDay', 'streetNight', 'streetKerb', 'streetFolk', 'streetCars']) uniforms[name].value.dispose()
        }
    } }
}
