import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'
import { layeredIndex, museumTouch } from '../../utils/museumLayers'
import { MUSEUM_TAPESTRY } from '../../utils/museumRoomDressing'

// Woven hangings for the walls that carry no pictures: the four seasons of one
// tree in a field of flowers, with a stag, and a fox who has set up a camera to
// take its portrait. One picture holds all four, painted while the page is
// idle; a wall of hangings (cloth, fringe and pole) is one draw.

const CELL = [512, 640]
// Along the foot of the picture: gold thread for the fringe, dark wood for the pole.
const FOOT = 16
// Under that, the photographs for the easels: four wide, and four tall.
const WIDE = [256, 170]
const TALL = [120, 170]
const PRINTS = CELL[1] * 2 + FOOT
const SHEET = [CELL[0] * 2, PRINTS + WIDE[1] + TALL[1]]
const SEASONS = [
    { field: '#1d3f3c', deep: '#122a2b', crown: ['#f3b9cd', '#fbe0e8', '#e58fae', '#ffffff'], fruit: null, bloom: ['#f7d9e2', '#f2b84e', '#e87f8e', '#fbf3dc'], border: '#7a2432' },
    { field: '#17384a', deep: '#0e2432', crown: ['#4f8a3e', '#79ab4c', '#356a35', '#a3c45c'], fruit: '#d8402c', bloom: ['#f7f0da', '#e9b23c', '#d9553f', '#8fb7d8'], border: '#6e1f2c' },
    { field: '#3f2a1c', deep: '#2a1a12', crown: ['#d9772a', '#b8431f', '#eeaa3c', '#8f2c1a'], fruit: '#e8b03a', bloom: ['#e9c06a', '#c9552c', '#f2e2bc', '#a86f9a'], border: '#23463c' },
    { field: '#1b2f4c', deep: '#101d33', crown: ['#dfe9f2', '#b9cbdc', '#ffffff', '#8fa8c2'], fruit: '#c3262b', bloom: ['#ffffff', '#c9d9ea', '#c3262b', '#e4c67c'], border: '#5f1b2a' },
]

const random32 = seed => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
}

function weave(context, left, top, { field, deep, crown, fruit, bloom, border }, winter, seed) {
    const [w, h] = CELL
    const random = random32(seed)
    const pick = list => list[Math.floor(random() * list.length)]
    const gold = '#d9ae5c'
    const fill = (colour, draw) => { context.fillStyle = colour; context.beginPath(); draw(); context.fill() }
    const oval = (colour, x, y, rx, ry, turn = 0) => fill(colour, () => context.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2))
    const line = (colour, width, points) => {
        context.strokeStyle = colour
        context.lineWidth = width
        context.beginPath()
        points.forEach((point, index) => (point.length === 4 ? context.quadraticCurveTo(...point) : context[index ? 'lineTo' : 'moveTo'](...point)))
        context.stroke()
    }
    const leaf = (colour, x, y, turn, long, wide) => {
        context.save()
        context.translate(x, y)
        context.rotate(turn)
        fill(colour, () => { context.moveTo(0, 0); context.quadraticCurveTo(long / 2, -wide, long, 0); context.quadraticCurveTo(long / 2, wide, 0, 0) })
        context.restore()
    }
    const flower = (x, y, r, colour, heart = gold) => {
        for (let petal = 0; petal < 5; petal += 1) oval(colour, x + Math.cos(petal * 1.257) * r * 0.62, y + Math.sin(petal * 1.257) * r * 0.62, r * 0.5, r * 0.5)
        oval(heart, x, y, r * 0.34, r * 0.34)
    }
    context.save()
    context.beginPath()
    context.rect(left, top, w, h)
    context.clip()
    context.translate(left, top)
    context.lineCap = context.lineJoin = 'round'
    // The field, darker toward its edges, sown with little plants in flower.
    const ground = context.createRadialGradient(w / 2, h * 0.45, 60, w / 2, h / 2, h * 0.62)
    ground.addColorStop(0, field)
    ground.addColorStop(1, deep)
    context.fillStyle = ground
    context.fillRect(0, 0, w, h)
    for (let plant = 0; plant < 190; plant += 1) {
        const [x, y] = [58 + ((plant * 0.618) % 1) * (w - 116), 66 + (plant + random()) / 190 * (h - 128)]
        const green = pick(winter ? ['#6f8a94', '#8fa6ae'] : ['#5f8a4c', '#7da05a', '#456f45'])
        line(green, 2, [[x, y + 12], [x + (random() - 0.5) * 6, y, x + (random() - 0.5) * 8, y - 6]])
        for (const side of [-1, 1]) leaf(green, x, y + 7, side > 0 ? -0.5 : Math.PI + 0.5, 10, 3.5)
        flower(x, y - 7, 5 + random() * 3, pick(bloom), pick([gold, '#fff2cf']))
    }
    // A little hill for the tree and the beasts to stand on.
    fill(winter ? '#dbe5ee' : '#4b6a3a', () => { context.moveTo(40, h - 96); context.quadraticCurveTo(w * 0.3, h - 182, w / 2, h - 176); context.quadraticCurveTo(w * 0.72, h - 170, w - 40, h - 100); context.lineTo(w - 40, h - 40); context.lineTo(40, h - 40) })
    for (let tuft = 0; tuft < 120; tuft += 1) {
        const x = 56 + random() * (w - 112)
        const y = h - 160 + Math.abs(x / w - 0.5) ** 2 * 260 + random() * 96
        leaf(pick(winter ? ['#f4f8fc', '#b9cbdc', '#c9d7e4'] : ['#6f9350', '#86a85c', '#35522e']), x, y, -1.57 + (random() - 0.5), 13, 2.6)
        if (tuft % 5 === 0) flower(x, y - 9, 5.5, pick(bloom))
    }
    // The tree: a forked trunk, then boughs laden for the season.
    const wood = ['#4a3224', '#6b4a32']
    const tips = []
    const grow = (x, y, turn, long, wide, depth) => {
        const to = [x + Math.sin(turn) * long, y - Math.cos(turn) * long]
        const bend = [(x + to[0]) / 2 + (random() - 0.5) * long * 0.35, (y + to[1]) / 2]
        line(wood[0], wide, [[x, y], [...bend, ...to]])
        line(wood[1], wide * 0.45, [[x - wide * 0.16, y], [bend[0] - wide * 0.16, bend[1], to[0] - wide * 0.1, to[1]]])
        if (depth > 1) tips.push(to)
        if (depth > 3) return
        for (const way of depth < 1 ? [-0.75, 0.05, 0.8] : [-0.5, 0.5]) grow(...to, turn + way * (0.86 - depth * 0.06) + (random() - 0.5) * 0.3, long * (0.74 + random() * 0.1), wide * 0.6, depth + 1)
    }
    grow(w / 2, h - 170, 0.02, 116, 27, 0)
    for (const side of [-1, 1]) line(wood[0], 12, [[w / 2 + side * 4, h - 176], [w / 2 + side * 22, h - 168, w / 2 + side * 34, h - 156]])
    for (const [x, y] of tips) for (let spray = 0; spray < (winter ? 9 : 17); spray += 1) {
        const [turn, away] = [random() * 6.283, Math.sqrt(random()) * 34]
        const at = [x + Math.cos(turn) * away, y + Math.sin(turn) * away]
        if (at[0] < 62 || at[0] > w - 62 || at[1] < 66) continue
        leaf(pick(crown), ...at, random() * 6.283, 13 + random() * 7, 4.6)
        if (fruit && spray % 8 === 0) { oval(fruit, ...at, 6.5, 6.5); oval('rgba(255,255,255,0.5)', at[0] - 2, at[1] - 2, 1.8, 1.8) }
    }
    // Birds in it, each facing its own way.
    for (const [x, y, way, coat] of [[158, 208, 1, '#3f7fae'], [352, 176, -1, '#d0502e'], [286, 316, 1, '#e6c25c'], [118, 332, -1, '#c9553a']]) {
        oval(coat, x, y, 15, 9.5, way * -0.25)
        oval(coat, x + way * 13, y - 9, 7, 6.5)
        leaf('#f3e6c8', x - way * 2, y + 1, way > 0 ? 2.8 : 0.34, 24, 5)
        leaf(gold, x + way * 18, y - 9, way > 0 ? 0 : Math.PI, 8, 2.6)
        oval('#1a1410', x + way * 15, y - 10.5, 1.4, 1.4)
    }
    // The stag, head up, keeping very still.
    const stag = ['#b8743c', '#8f5428', '#ecd3a4']
    const [sx, sy] = [366, h - 168]
    for (const [x, back] of [[-38, 1], [-26, 0], [26, 1], [36, 0]]) line(back ? stag[1] : stag[0], 8, [[sx + x, sy + 12], [sx + x + (x < 0 ? -4 : 3), sy + 44], [sx + x + (x < 0 ? 1 : 0), sy + 76]])
    fill(stag[0], () => { context.moveTo(sx - 52, sy - 8); context.quadraticCurveTo(sx - 20, sy - 26, sx + 22, sy - 20); context.quadraticCurveTo(sx - 6 + 48, sy - 26, sx + 40, sy + 6); context.quadraticCurveTo(sx + 30, sy + 26, sx - 6, sy + 20); context.quadraticCurveTo(sx - 58, sy + 26, sx - 52, sy - 8) })
    // Its neck turns back toward the camera.
    fill(stag[0], () => { context.moveTo(sx - 54, sy + 6); context.quadraticCurveTo(sx - 74, sy - 30, sx - 62, sy - 66); context.lineTo(sx - 40, sy - 62); context.quadraticCurveTo(sx - 38, sy - 34, sx - 14, sy - 18) })
    oval(stag[0], sx - 62, sy - 72, 21, 11, 0.28)
    oval(stag[2], sx - 50, sy - 8, 9, 20, 0.35)
    oval('#2a1a10', sx - 81, sy - 66, 4, 3.4)
    oval('#1a1009', sx - 62, sy - 76, 2.4, 2.4)
    leaf(stag[1], sx - 44, sy - 78, -0.35, 18, 5)
    for (const lean of [-1, 0.6]) {
        const root = [sx - 50 + lean * 5, sy - 82]
        const tip = [root[0] + lean * 34, root[1] - 58]
        line('#e9d2a0', 5, [root, [root[0] + lean * 34, root[1] - 16, ...tip]])
        for (const t of [0.3, 0.55, 0.8]) line('#e9d2a0', 3.6, [[root[0] + lean * 34 * t * 1.12, root[1] - 58 * t ** 1.5], [root[0] + lean * 34 * t * 1.12 - lean * 14, root[1] - 58 * t ** 1.5 - 20]])
    }
    for (let spot = 0; spot < 11; spot += 1) oval(stag[2], sx - 32 + spot * 6.4, sy - 9 + (spot % 3) * 8, 2.7, 2.2)
    leaf(stag[2], sx + 40, sy - 8, 0.9, 18, 6)
    // The fox under the cloth of its plate camera.
    const [fx, fy] = [150, h - 176]
    for (const x of [-30, 2, 26]) line('#8a5a34', 5.5, [[fx + 4, fy + 6], [fx + x + 6, fy + 86]])
    fill('#a86c3c', () => context.rect(fx - 14, fy - 30, 14, 38))
    for (let pleat = 0; pleat < 6; pleat += 1) fill(pleat % 2 ? '#7c2a24' : '#a8443a', () => context.rect(fx + pleat * 5, fy - 27 + pleat * 1.6, 5.4, 32 - pleat * 3.2))
    fill('#a86c3c', () => context.rect(fx + 29, fy - 20, 7, 22))
    oval(gold, fx + 41, fy - 9, 6, 8)
    oval('#22363c', fx + 45, fy - 9, 2.6, 5)
    fill('#d4682c', () => { context.moveTo(fx - 66, fy + 84); context.quadraticCurveTo(fx - 76, fy + 20, fx - 46, fy + 2); context.quadraticCurveTo(fx - 18, fy - 6, fx - 24, fy + 30); context.lineTo(fx - 32, fy + 84) })
    oval('#f4e4c6', fx - 34, fy + 40, 8, 24, 0.1)
    fill('#d4682c', () => { context.moveTo(fx - 58, fy + 80); context.quadraticCurveTo(fx - 112, fy + 86, fx - 98, fy + 32); context.quadraticCurveTo(fx - 84, fy + 62, fx - 52, fy + 60) })
    leaf('#f8efdc', fx - 97, fy + 34, 1.2, 26, 9)
    // Its head, ears up, peering in.
    fill('#d4682c', () => { context.moveTo(fx - 62, fy - 22); context.lineTo(fx - 58, fy - 46); context.lineTo(fx - 45, fy - 32); context.lineTo(fx - 34, fy - 45); context.lineTo(fx - 28, fy - 24); context.lineTo(fx - 13, fy - 9); context.quadraticCurveTo(fx - 36, fy + 10, fx - 58, fy - 2) })
    fill('#f8efdc', () => { context.moveTo(fx - 13, fy - 9); context.quadraticCurveTo(fx - 30, fy + 6, fx - 48, fy - 1); context.quadraticCurveTo(fx - 32, fy - 6, fx - 26, fy - 14) })
    oval('#1a1009', fx - 13, fy - 9, 3, 3)
    oval('#1a1009', fx - 34, fy - 19, 2.4, 2.6)
    // The border: roses on a vine, between two gold fillets.
    const edge = 46
    context.fillStyle = border
    for (const box of [[0, 0, w, edge], [0, h - edge, w, edge], [0, 0, edge, h], [w - edge, 0, edge, h]]) context.fillRect(...box)
    context.strokeStyle = gold
    for (const [at, width] of [[4, 5], [edge, 4], [edge - 6, 1.5]]) { context.lineWidth = width; context.strokeRect(at, at, w - at * 2, h - at * 2) }
    const middle = edge / 2 + 1
    const run = (from, to, place, turned) => {
        const steps = Math.round((to - from) / 14)
        const wave = Array.from({ length: steps + 1 }, (_, step) => { const s = from + (to - from) * step / steps; return place(s, Math.sin((s - from) / (to - from) * Math.PI * 2 * Math.round((to - from) / 74)) * 8) })
        line('#8aa85e', 2.4, wave)
        wave.forEach(([x, y], step) => {
            leaf('#8aa85e', x, y, (step % 2 ? 0.9 : -0.9) + (turned ? 1.57 : 0), 13, 4)
            if (step % 3 === 1) flower(x, y, 9.5, pick(bloom))
        })
    }
    run(edge, w - edge, (s, wave) => [s, middle + wave])
    run(edge, w - edge, (s, wave) => [s, h - middle + wave])
    run(edge, h - edge, (s, wave) => [middle + wave, s], true)
    run(edge, h - edge, (s, wave) => [w - middle + wave, s], true)
    for (const [x, y] of [[middle, middle], [w - middle, middle], [middle, h - middle], [w - middle, h - middle]]) {
        oval(gold, x, y, 19, 19)
        oval(border, x, y, 15, 15)
        flower(x, y, 13, '#f3e2bc', '#c8892c')
    }
    // Threads: the ribs of the weave catch the light.
    for (let rib = 0; rib < h; rib += 4) { context.fillStyle = rib % 8 ? 'rgba(255,240,210,0.05)' : 'rgba(10,6,4,0.10)'; context.fillRect(0, rib, w, 2) }
    context.restore()
}

// The cloth breathes on its pole, and billows a little as someone goes by.
function stir(shader) {
    Object.assign(shader.uniforms, MUSEUM_AMBIENT_UNIFORMS)
    shader.vertexShader = `attribute float hang;\nuniform float museumAmbientTime;\nuniform float museumAmbientMotion;\nuniform vec4 museumVisitor;\n${shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        {
            float along = position.x + position.z;
            float near = (1.0 - smoothstep(1.0, 3.8, distance(position.xz, museumVisitor.xz))) * museumVisitor.w * museumAmbientMotion;
            // It lifts off the wall and a fold runs across it in the draught, then it swings back and settles.
            float fold = museumAmbientTime * 4.2 - along * 3.4 + position.y * 1.5;
            float wave = 0.02 * sin(museumAmbientTime * 0.9 + along * 1.7 - position.y * 1.3) + near * (0.19 + 0.13 * sin(fold));
            #ifdef USE_COLOR
                vColor.rgb *= 1.0 + hang * (near * 0.42 * cos(fold) + 0.05 * cos(museumAmbientTime * 0.9 + along * 1.7 - position.y * 1.3));
            #endif
            transformed += normal * hang * sqrt(hang) * max(wave, -0.03);
        }`)}`
}

// Silver prints, a little warm: a mountain lake, the sea at a lighthouse, a
// wet street at night and a lone tree in snow; or a portrait, a stair, a flower
// and a tower.
function develop(context) {
    const random = random32(301)
    const grey = (value, alpha = 1) => `rgba(${value}, ${Math.round(value * 0.965)}, ${Math.round(value * 0.9)}, ${alpha})`
    const cell = (tall, index, draw) => {
        const [w, h] = tall ? TALL : WIDE
        context.save()
        context.translate(index * w, PRINTS + (tall ? WIDE[1] : 0))
        context.beginPath(); context.rect(0, 0, w, h); context.clip()
        const wash = (stops, top = 0, bottom = h) => {
            const sky = context.createLinearGradient(0, top, 0, bottom)
            stops.forEach(([at, value]) => sky.addColorStop(at, grey(value)))
            context.fillStyle = sky
            context.fillRect(0, top, w, bottom - top)
        }
        const shape = (value, points, alpha = 1) => {
            context.fillStyle = grey(value, alpha)
            context.beginPath()
            points.forEach(([x, y], step) => context[step ? 'lineTo' : 'moveTo'](x * w, y * h))
            context.fill()
        }
        const glow = (value, x, y, r, alpha = 1) => {
            const light = context.createRadialGradient(x * w, y * h, 0, x * w, y * h, r * h)
            light.addColorStop(0, grey(value, alpha)); light.addColorStop(1, grey(value, 0))
            context.fillStyle = light
            context.fillRect(0, 0, w, h)
        }
        const ridge = (value, base, rise, peaks, seed) => {
            const line = [[0, 1.1]]
            for (let step = 0; step <= 40; step += 1) { const x = step / 40; line.push([x, base - rise * Math.abs(Math.sin(x * peaks + seed)) ** 1.6 - 0.016 * Math.sin(step * 2.9 + seed) - random() * 0.012]) }
            shape(value, [...line, [1, 1.1]])
        }
        draw({ wash, shape, glow, ridge, w, h })
        for (let grain = 0; grain < 900; grain += 1) { context.fillStyle = grey(random() < 0.5 ? 20 : 240, 0.07); context.fillRect(random() * w, random() * h, 1.2, 1.2) }
        const edge = context.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.62)
        edge.addColorStop(0, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(0,0,0,0.5)')
        context.fillStyle = edge
        context.fillRect(0, 0, w, h)
        context.restore()
    }
    cell(false, 0, ({ wash, ridge, glow, shape }) => {
        wash([[0, 88], [0.4, 214], [1, 230]])
        glow(255, 0.68, 0.2, 0.5, 0.9)
        ridge(168, 0.56, 0.3, 5, 0.6); ridge(108, 0.6, 0.2, 7, 2.2); ridge(52, 0.62, 0.08, 13, 1)
        wash([[0, 150], [0.25, 196], [1, 62]], 106, 170)
        for (let ripple = 0; ripple < 26; ripple += 1) { const y = 0.64 + ripple * 0.014; shape(ripple % 2 ? 230 : 70, [[random() * 0.9, y], [random(), y + 0.004], [random(), y + 0.008]], 0.4) }
        for (let fir = 0; fir < 15; fir += 1) { const [x, t] = [fir / 15 * 0.42 + random() * 0.02, 0.2 + 0.2 * random() * (1 - fir / 17)]; shape(14, [[x - 0.018, 0.99], [x, 0.98 - t], [x + 0.018, 0.99]]) }
    })
    cell(false, 1, ({ wash, glow, shape, w, h }) => {
        wash([[0, 44], [0.5, 150], [0.62, 226]])
        for (let cloud = 0; cloud < 16; cloud += 1) glow(cloud % 3 ? 210 : 30, random(), random() * 0.42, 0.12 + random() * 0.14, 0.4)
        wash([[0, 196], [0.12, 92], [1, 22]], h * 0.6, h)
        for (let wave = 0; wave < 90; wave += 1) { const y = 0.61 + (wave / 90) ** 1.6 * 0.38; const x = random(); shape(240, [[x, y], [x + 0.02 + wave * 0.0009, y - 0.004], [x + 0.05 + wave * 0.001, y + 0.004]], 0.55) }
        shape(12, [[0.55, 0.72], [0.66, 0.54], [0.78, 0.5], [0.92, 0.56], [1, 0.62], [1, 0.8], [0.7, 0.78]])
        shape(236, [[0.765, 0.52], [0.775, 0.2], [0.805, 0.2], [0.815, 0.52]]); shape(30, [[0.768, 0.4], [0.771, 0.31], [0.809, 0.31], [0.812, 0.4]])
        shape(18, [[0.768, 0.2], [0.772, 0.14], [0.79, 0.09], [0.808, 0.14], [0.812, 0.2]])
        context.globalCompositeOperation = 'lighter'
        shape(90, [[0.775, 0.16], [0, 0.02], [0, 0.22]], 0.45)
        context.globalCompositeOperation = 'source-over'
        glow(255, 0.785, 0.165, 0.1); context.fillStyle = '#fff'; context.fillRect(w * 0.779, h * 0.15, 3, 4)
    })
    cell(false, 2, ({ wash, glow, shape }) => {
        wash([[0, 18], [0.6, 74], [1, 26]])
        for (const side of [-1, 1]) for (let house = 0; house < 5; house += 1) {
            const [a, b] = [0.5 + side * (0.62 - house * 0.12), 0.5 + side * (0.5 - house * 0.11)]
            shape(34 + house * 11, [[a, -0.1 + house * 0.09], [b, house * 0.095], [b, 0.72 - house * 0.035], [a, 0.78 - house * 0.04]])
            for (let pane = 0; pane < 7; pane += 1) { const x = a + (b - a) * (0.2 + (pane % 2) * 0.4); const y = 0.16 + house * 0.06 + Math.floor(pane / 2) * (0.13 - house * 0.02); if (random() < 0.7) shape(232, [[x, y], [x + 0.022, y + 0.004], [x + 0.022, y + 0.07 - house * 0.008], [x, y + 0.07 - house * 0.008]], 0.9) }
        }
        for (const [x, y, r] of [[0.36, 0.42, 0.12], [0.66, 0.38, 0.16], [0.44, 0.5, 0.07], [0.55, 0.52, 0.06]]) { glow(255, x, y, r); glow(220, x, 0.86, r * 0.9, 0.6) }
        for (let streak = 0; streak < 46; streak += 1) { const [x, y] = [0.12 + random() * 0.76, 0.72 + random() * 0.27]; shape(238, [[x, y], [x + 0.03 + random() * 0.04, y + 0.004], [x, y + 0.009]], 0.45) }
        shape(6, [[0.49, 0.9], [0.485, 0.7], [0.495, 0.6], [0.515, 0.6], [0.53, 0.7], [0.522, 0.9]]); shape(6, [[0.43, 0.61], [0.46, 0.53], [0.506, 0.505], [0.556, 0.53], [0.584, 0.61]])
    })
    const branch = (x, y, turn, long, wide, w, h) => {
        const to = [x + Math.sin(turn) * long, y - Math.cos(turn) * long]
        context.strokeStyle = grey(16)
        context.lineWidth = wide
        context.beginPath(); context.moveTo(x * h, y * h); context.lineTo(to[0] * h, to[1] * h); context.stroke()
        if (wide > 0.5) for (const way of [-0.5, 0.08, 0.55]) branch(...to, turn + way + (random() - 0.5) * 0.4, long * 0.7, wide * 0.6, w, h)
    }
    cell(false, 3, ({ wash, glow, shape, w, h }) => {
        wash([[0, 168], [0.7, 238], [1, 222]])
        glow(255, 0.3, 0.3, 0.6)
        shape(250, [[0, 0.74], [0.4, 0.68], [1, 0.76], [1, 1], [0, 1]]); shape(196, [[0, 0.86], [0.6, 0.8], [1, 0.9], [1, 1], [0, 1]], 0.7)
        branch(0.96, 0.75, 0.04, 0.18, 6, w, h)
        shape(150, [[0.64, 0.73], [0.63, 0.75], [0.1, 0.96], [0.2, 0.96]], 0.35)
    })
    cell(true, 0, ({ wash, glow, shape }) => {
        wash([[0, 40], [1, 24]])
        glow(120, 0.75, 0.3, 0.5, 0.7)
        shape(30, [[0.08, 1], [0.16, 0.78], [0.38, 0.68], [0.64, 0.68], [0.86, 0.78], [0.95, 1]]); shape(226, [[0.42, 0.7], [0.5, 0.86], [0.6, 0.7]])
        shape(168, [[0.42, 0.72], [0.42, 0.56], [0.6, 0.56], [0.6, 0.72], [0.51, 0.78]])
        context.fillStyle = grey(206); context.beginPath(); context.ellipse(TALL[0] * 0.51, TALL[1] * 0.42, 21, 30, 0.04, 0, 7); context.fill()
        glow(90, 0.3, 0.44, 0.17, 0.75)
        shape(18, [[0.3, 0.5], [0.27, 0.3], [0.38, 0.18], [0.58, 0.16], [0.72, 0.26], [0.72, 0.42], [0.66, 0.3], [0.46, 0.28], [0.36, 0.36]])
        for (const x of [0.45, 0.6]) shape(28, [[x - 0.04, 0.41], [x, 0.4], [x + 0.04, 0.415], [x, 0.425]])
        shape(110, [[0.47, 0.525], [0.53, 0.52], [0.59, 0.525], [0.53, 0.54]]); shape(150, [[0.535, 0.42], [0.555, 0.485], [0.52, 0.485]])
    })
    cell(true, 1, ({ wash, shape, glow }) => {
        wash([[0, 226], [1, 120]])
        for (let step = 0; step < 34; step += 1) {
            const [a, r] = [step * 0.42, 0.52 - step * 0.0145]
            const at = (angle, radius) => [0.5 + Math.cos(angle) * radius * 1.35, 0.5 + Math.sin(angle) * radius]
            shape(step % 2 ? 40 : 188 - step * 2, [at(a, r), at(a + 0.42, r - 0.012), at(a + 0.42, r * 0.62), at(a, r * 0.64)])
        }
        glow(255, 0.5, 0.5, 0.12)
    })
    cell(true, 2, ({ wash, shape, glow }) => {
        wash([[0, 12], [1, 20]])
        shape(70, [[0.49, 1], [0.47, 0.5], [0.52, 0.5], [0.53, 1]])
        for (let petal = 0; petal < 15; petal += 1) {
            const a = petal * 2.39996
            const r = 0.33 - petal * 0.014
            const at = (angle, reach) => [0.5 + Math.cos(angle) * reach * 1.35, 0.36 + Math.sin(angle) * reach]
            shape(150 + petal * 7, [at(a, 0.02), at(a - 0.42, r * 0.7), at(a - 0.1, r), at(a + 0.14, r * 0.97), at(a + 0.42, r * 0.68)], 0.92)
        }
        glow(40, 0.5, 0.36, 0.05)
    })
    cell(true, 3, ({ wash, shape, glow }) => {
        wash([[0, 70], [0.8, 220], [1, 160]])
        glow(250, 0.2, 0.6, 0.5, 0.8)
        for (let side = -1; side <= 1; side += 2) shape(18, [[0.5 + side * 0.02, 0.04], [0.5 + side * 0.05, 0.4], [0.5 + side * 0.4, 0.96], [0.5 + side * 0.28, 0.96], [0.5 + side * 0.015, 0.42]])
        for (let brace = 0; brace < 13; brace += 1) { const [y, wide] = [0.1 + brace * 0.066, 0.03 + (brace / 13) ** 1.7 * 0.33]; shape(18, [[0.5 - wide, y], [0.5 + wide, y + 0.05], [0.5 + wide, y + 0.062], [0.5 - wide, y + 0.012]]); shape(18, [[0.5 + wide, y], [0.5 - wide, y + 0.05], [0.5 - wide, y + 0.062], [0.5 + wide, y + 0.012]]) }
        shape(12, [[0, 0.97], [1, 0.94], [1, 1], [0, 1]])
    })
}

let cloth = null
export function museumTapestryMaterial() {
    if (cloth) return cloth
    const canvas = document.createElement('canvas')
    canvas.width = SHEET[0]
    canvas.height = SHEET[1]
    const context = canvas.getContext('2d')
    context.fillStyle = '#3a2226'
    context.fillRect(0, 0, ...SHEET)
    context.fillStyle = '#d6a650'
    context.fillRect(0, PRINTS - FOOT, SHEET[0] / 2, FOOT)
    context.fillStyle = '#7a4c2c'
    context.fillRect(SHEET[0] / 2, PRINTS - FOOT, SHEET[0] / 2, FOOT)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 8
    cloth = applyMuseumFinish(new THREE.MeshStandardMaterial({ map: texture, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, emissiveMap: texture, emissive: '#ffd9b0', emissiveIntensity: 0.22 }), 'cloth', { chain: stir, chainKey: 'tapestry-stir' })
    const steps = SEASONS.map((season, index) => () => weave(context, (index % 2) * CELL[0], Math.floor(index / 2) * CELL[1], season, index === 3, 90 + index * 17))
    steps.push(() => develop(context))
    const idle = typeof window !== 'undefined' && window.requestIdleCallback ? callback => window.requestIdleCallback(callback, { timeout: 50 }) : callback => setTimeout(callback, 40)
    // (In the pauses while the first view's shaders are being built, not after:
    // the start screen waits for what is still being painted.)
    texture.userData.ready = new Promise(done => {
        const next = () => {
            steps.shift()()
            if (steps.length) return idle(next)
            texture.needsUpdate = true
            done()
        }
        idle(next)
    })
    return cloth
}

// The hangings as one geometry: { position (its top middle), facing, design },
// and with them the photographs on the easels (museumEaselPrint).
export function createMuseumTapestryGeometry(hangings, prints = []) {
    const { width, height } = MUSEUM_TAPESTRY
    const parts = []
    const turn = new THREE.Matrix4()
    const spans = []
    const drawn = () => parts.reduce((sum, part) => sum + part.index.count, 0)
    for (const { position, facing, design } of hangings) for (const plain of [false, true]) {
        const from = drawn()
        const place = turn.makeRotationY(facing).setPosition(...position).clone()
        const sheet = (columns, rows, shape) => {
            const plane = new THREE.PlaneGeometry(1, 1, columns, rows)
            const [points, uvs] = [plane.getAttribute('position'), plane.getAttribute('uv')]
            const colours = new Float32Array(points.count * 3)
            const hangs = new Float32Array(points.count)
            for (let index = 0; index < points.count; index += 1) {
                const { at, uv, shade, hang } = shape(uvs.getX(index), 1 - uvs.getY(index))
                points.setXYZ(index, ...at)
                uvs.setXY(index, uv[0] / SHEET[0], 1 - uv[1] / SHEET[1])
                colours.fill(shade, index * 3, index * 3 + 3)
                hangs[index] = hang
            }
            plane.setAttribute('hang', new THREE.BufferAttribute(hangs, 1))
            plane.setAttribute('color', new THREE.BufferAttribute(colours, 3))
            plane.computeVertexNormals()
            parts.push(plane.applyMatrix4(place))
        }
        // It hangs in shallow folds that open toward the foot.
        const fold = (u, v) => 0.05 + 0.02 * (0.35 + v) * Math.sin(u * 13 + design * 2 + v * 0.8)
        const lit = (u, v) => 0.98 + 0.34 * Math.cos(u * 13 + design * 2 + v * 0.8) * (0.35 + v) * 0.6
        const corner = [(design % 2) * CELL[0], Math.floor(design / 2) * CELL[1]]
        sheet(plain ? 4 : 16, plain ? 1 : 6, (u, v) => ({ at: [(u - 0.5) * width, -0.07 - v * height, fold(u, v)], uv: [corner[0] + u * CELL[0], corner[1] + v * CELL[1]], shade: lit(u, v), hang: v }))
        const gold = [SHEET[0] * 0.25, PRINTS - FOOT / 2]
        const wood = [SHEET[0] * 0.75, PRINTS - FOOT / 2]
        // Knotted fringe: every other thread in shadow, their ends uneven.
        sheet(plain ? 6 : 30, 1, (u, v) => {
            const thread = Math.round(u * 30)
            return { at: [(u - 0.5) * width, -0.06 - height - v * (0.13 - 0.05 * (plain ? 0.5 : thread % 2)), fold(u, 1) + 0.008], uv: gold, shade: plain ? 0.8 : (thread % 2 ? 0.35 : 1.25) * (v > 0.5 ? 0.8 : 1), hang: 1 }
        })
        const solid = (geometry, uv, shade) => {
            const count = geometry.getAttribute('position').count
            const uvs = geometry.getAttribute('uv')
            for (let index = 0; index < count; index += 1) uvs.setXY(index, uv[0] / SHEET[0], 1 - uv[1] / SHEET[1])
            geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(shade), 3))
            geometry.setAttribute('hang', new THREE.BufferAttribute(new Float32Array(count), 1))
            parts.push(geometry.applyMatrix4(place))
        }
        solid(new THREE.CylinderGeometry(0.032, 0.032, width + 0.26, plain ? 3 : 6).rotateZ(Math.PI / 2).translate(0, 0, 0.06), wood, 0.9)
        if (!plain) for (const side of [-1, 1]) solid(new THREE.SphereGeometry(0.062, 7, 4).translate(side * (width / 2 + 0.17), 0, 0.06), gold, 1.1)
        if (!plain) for (let tab = 0; tab < 6; tab += 1) solid(new THREE.CylinderGeometry(0.039, 0.039, 0.13, 5, 1, true).rotateZ(Math.PI / 2).translate(((tab + 0.5) / 6 - 0.5) * width, 0, 0.06), gold, 0.95)
        if (plain) spans.at(-1).far = [from, drawn() - from]
        else spans.push({ x: position[0], z: position[2], near: [from, drawn() - from] })
    }
    for (const { position, yaw, tilt, size, portrait, picture } of prints) {
        const from = drawn()
        const print = new THREE.PlaneGeometry(...size)
        const uvs = print.getAttribute('uv')
        const [w, h] = portrait ? TALL : WIDE
        const top = PRINTS + (portrait ? WIDE[1] : 0)
        for (let index = 0; index < 4; index += 1) uvs.setXY(index, (picture * w + 1 + uvs.getX(index) * (w - 2)) / SHEET[0], 1 - (top + 1 + (1 - uvs.getY(index)) * (h - 2)) / SHEET[1])
        print.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(1.25), 3))
        print.setAttribute('hang', new THREE.BufferAttribute(new Float32Array(4), 1))
        parts.push(print.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-tilt, yaw, 0, 'YXZ')).setPosition(...position)))
        const span = [from, drawn() - from]
        spans.push({ x: position[0], z: position[2], near: span, far: span })
    }
    const joined = mergeGeometries(parts, false)
    parts.forEach(part => part.dispose())
    const geometry = joined.toNonIndexed()
    joined.dispose()
    geometry.computeBoundingSphere()
    return { geometry, show: layeredIndex(geometry, spans, museumTouch() ? 8 : 28) }
}
