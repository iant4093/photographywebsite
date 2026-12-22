import * as THREE from 'three'
import { MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { museumSeason } from '../../utils/museumDaylight'

// The street outside the front doors. It is worked out in the door glass's own
// shader (nothing is built or drawn beyond the glass): each pixel follows the
// visitor's line of sight out to a row of houses over the road, the lamps and
// trees on the kerb, the ground and the traffic, so near things slide past far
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
            // Railings to the area below.
            for (let at = 2.2; at < wide - 0.1; at += 0.16) box('#14161a', at, 0, 0.035, 0.95)
            box('#14161a', 2.2, 0.86, wide - 2.3, 0.05)
        }
        left += wide
    }
    return [day, night]
}

// ------------------------------------------------- the kerb: lamps and trees

function paintKerb(season) {
    const scale = 1024 / NEAR_SPAN
    const [element, context] = canvas(1024, NEAR_HIGH * scale)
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
            context.lineWidth = 0.8 + random()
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
    if (leaves) for (const [x, y] of tips) for (let leaf = 0; leaf < 7; leaf += 1) {
        const [px, py] = point(x + (random() - 0.5) * 0.9, y + (random() - 0.5) * 0.8)
        context.fillStyle = leaves[Math.floor(random() * 3)]
        context.globalAlpha = 0.85
        context.beginPath()
        context.ellipse(px, py, 3 + random() * 4, 2 + random() * 2.5, random() * 3, 0, Math.PI * 2)
        context.fill()
    }
    context.globalAlpha = 1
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
        context.lineWidth = 2.4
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

const PARS = /* glsl */`
uniform sampler2D streetDay; uniform sampler2D streetNight; uniform sampler2D streetKerb;
uniform vec3 skyTop; uniform vec3 skyHorizon; uniform vec4 skyLight; uniform vec4 skyWeather; uniform float museumAmbientTime;
varying vec3 vStreet;
float streetHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 43.7); }
float streetNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(streetHash(i), streetHash(i + vec2(1, 0)), f.x), mix(streetHash(i + vec2(0, 1)), streetHash(i + 1.0), f.x), f.y); }
float streetBox(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
vec3 streetView(vec3 at, vec3 ray) {
    float day = smoothstep(0.02, 0.6, skyLight.x);
    float snow = skyWeather.y;
    float t = museumAmbientTime;
    vec3 low = pow(skyHorizon, vec3(2.2));
    vec3 air = low * mix(0.55, 0.9, day);
    // (The sky's colour, half its strength, warmed where the sun is out.)
    vec3 sky = mix(low, vec3(dot(low, vec3(0.3, 0.55, 0.15))), 0.4);
    vec3 lit = mix(vec3(0.030, 0.034, 0.055), (sky * 0.62 + 0.10) * mix(vec3(1.0), vec3(1.16, 1.03, 0.86), day * (1.0 - skyLight.z)), day);
    float lamps = 1.0 - smoothstep(0.1, 0.5, skyLight.x);
    float haze = 0.10 + 0.28 * max(skyWeather.x, skyWeather.z);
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
        vec3 ground = mix(mix(paving, tarmac, road), vec3(0.5, 0.48, 0.45) * mix(1.0, 1.6, snow), kerb * 0.8) * lit;
        // Lamplight in pools, light spilling from the shops, and all of it again in the wet.
        float pools = 0.0;
        for (int i = 0; i < 2; i++) { vec2 d = g - vec2(i == 0 ? ${LAMPS[0].toFixed(1)} : ${LAMPS[1].toFixed(1)}, ${NEAR.toFixed(1)}); pools += exp(-dot(d, d) * 0.16); }
        vec3 albedo = mix(mix(paving, tarmac, road), vec3(0.6), kerb * 0.5);
        ground += albedo * vec3(1.0, 0.62, 0.30) * pools * 0.95 * lamps;
        vec2 shop = vec2(g.x / ${SPAN.toFixed(1)} + 0.5, (0.4 + (${FAR.toFixed(1)} - g.y) * 0.32) / ${HIGH.toFixed(2)});
        vec3 spill = textureLod(streetNight, shop, 3.0).rgb;
        ground += spill * spill * lamps * (albedo * exp(-(${FAR.toFixed(1)} - g.y) * 0.35) + 0.16 * max(skyWeather.x, 0.35) * road);
        colour = mix(ground, air, haze * smoothstep(1.0, 14.0, g.y));
    }
    // Folk on the pavement opposite, bundled up, each at a pace of their own.
    vec2 walk = at.xy + slope * 13.2;
    float fine = max(fwidth(walk.y), 0.004) * 1.4;
    for (int i = 0; i < 4; i++) {
        float f = float(i);
        float way = i == 1 || i == 2 ? -1.0 : 1.0;
        float pace = 1.05 + 0.17 * f;
        float tall = 0.93 + 0.05 * fract(f * 0.618 + 0.3);
        vec2 q = vec2(fract((walk.x * way - t * pace) / 27.0 + f * 0.27 + 0.1) * 27.0 - 13.5, walk.y / tall);
        if (abs(q.x) > 0.7 || q.y > 2.3) continue;
        float beat = t * pace * 4.4 + f;
        q.y -= 0.025 * abs(sin(beat));
        float legs = 9.0;
        for (int side = 0; side < 2; side++) {
            float swing = (side == 0 ? 1.0 : -1.0) * sin(beat) * 0.42;
            vec2 hip = vec2(0.0, 0.86);
            vec2 foot = vec2(swing * 0.75, 0.06 + 0.10 * max(0.0, (side == 0 ? 1.0 : -1.0) * cos(beat)));
            float along = clamp(dot(q - hip, foot - hip) / dot(foot - hip, foot - hip), 0.0, 1.0);
            legs = min(legs, length(q - mix(hip, foot, along)) - 0.075);
        }
        float coat = streetBox(vec2(q.x * (1.0 + 0.32 * (q.y - 0.7)), q.y - 1.10), vec2(0.235, 0.40), 0.12);
        float head = length((q - vec2(0.03, 1.64)) * vec2(1.1, 1.0)) - 0.115;
        float hat = streetBox(q - vec2(0.02, 1.735), vec2(0.13, 0.065), 0.05);
        float scarf = streetBox(q - vec2(0.02, 1.49), vec2(0.13, 0.05), 0.04);
        vec3 cloth = i == 0 ? vec3(0.34, 0.06, 0.07) : i == 1 ? vec3(0.07, 0.10, 0.17) : i == 2 ? vec3(0.42, 0.30, 0.16) : vec3(0.08, 0.17, 0.13);
        vec3 light = lit * 0.95 + vec3(0.16, 0.09, 0.04) * lamps;
        colour = mix(colour, vec3(0.035) * light, 1.0 - smoothstep(0.0, fine, legs));
        colour = mix(colour, cloth * light * (0.75 + 0.35 * q.y), 1.0 - smoothstep(0.0, fine, coat));
        colour = mix(colour, vec3(0.52, 0.33, 0.24) * light, 1.0 - smoothstep(0.0, fine, head));
        colour = mix(colour, (i == 1 ? vec3(0.45, 0.10, 0.09) : cloth * 1.7) * light, 1.0 - smoothstep(0.0, fine, min(hat, scarf)));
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
        vec2 c = vec2(fract(along / 46.0) * 46.0 - 23.0 - (pick - 0.5) * 14.0, p.y);
        float aa = max(fwidth(p.y), 0.004) * 1.5;
        if (pick > 0.8) continue; // A gap in the traffic.
        c.y -= 0.012 * sin(t * 9.0 + number);
        float shell = min(streetBox(c - vec2(0.0, 0.66), vec2(2.15, 0.32), 0.18), streetBox(vec2(c.x + 0.22, c.y - 1.12) * vec2(1.0 + 0.5 * max(0.0, c.y - 0.95), 1.0), vec2(1.2, 0.36), 0.2));
        float body = 1.0 - smoothstep(0.0, aa, shell);
        float wheels = 1.0 - smoothstep(0.0, aa, min(length(c - vec2(-1.36, 0.34)), length(c - vec2(1.36, 0.34))) - 0.34);
        float pane = 1.0 - smoothstep(0.0, aa, max(streetBox(vec2(c.x + 0.22, c.y - 1.16) * vec2(1.0 + 0.5 * max(0.0, c.y - 0.95), 1.0), vec2(1.06, 0.23), 0.1), 0.045 - abs(c.x + 0.2)));
        // Its shadow on the road.
        colour *= 1.0 - 0.62 * exp(-c.y * c.y * 34.0) * (1.0 - smoothstep(1.7, 2.35, abs(c.x)));
        vec3 paint = pick < 0.16 ? vec3(0.42, 0.05, 0.05) : pick < 0.32 ? vec3(0.06, 0.12, 0.26) : pick < 0.48 ? vec3(0.62, 0.62, 0.60) : pick < 0.64 ? vec3(0.55, 0.36, 0.05) : vec3(0.05, 0.12, 0.09);
        // Bright along its shoulder where it faces the sky, dark below the sills; doors, a chrome strip and bumpers.
        paint *= lit * (0.42 + 1.05 * smoothstep(0.42, 0.93, c.y) - 0.35 * smoothstep(0.36, 0.0, abs(c.y - 0.62)) * 0.6) + 0.012;
        paint += low * 0.20 * day * exp(-pow((c.y - 0.9) * 14.0, 2.0));
        paint *= 1.0 - 0.55 * (1.0 - smoothstep(0.008, 0.008 + aa, min(min(abs(c.x + 0.2), abs(c.x - 0.86)), abs(c.x + 1.12)))) * step(0.42, c.y) * step(c.y, 0.96);
        paint = mix(paint, vec3(0.62, 0.65, 0.70) * lit + low * 0.08 * day, max(1.0 - smoothstep(0.012, 0.012 + aa, abs(c.y - 0.70)), step(1.93, abs(c.x)) * (1.0 - smoothstep(0.05, 0.05 + aa, abs(c.y - 0.48)))));
        paint *= mix(1.0, 0.25, 1.0 - smoothstep(0.38, 0.38 + aa, min(length(c - vec2(-1.36, 0.36)), length(c - vec2(1.36, 0.36)))));
        paint = mix(paint, vec3(0.78, 0.82, 0.90) * lit, snow * smoothstep(1.36, 1.44, c.y));
        paint = mix(paint, low * mix(0.05, 0.45, day) + 0.01, pane);
        colour = mix(colour, mix(paint, air, haze * 0.7), body);
        colour = mix(colour, vec3(0.012) + lit * 0.02 + vec3(0.25) * lit * (1.0 - smoothstep(0.15, 0.15 + aa, min(length(c - vec2(-1.36, 0.34)), length(c - vec2(1.36, 0.34))))), wheels);
        // Its lamps, and their glare after dark.
        float head = length((c - vec2(2.1, 0.72)) * vec2(1.0, 1.2));
        float tail = length((c - vec2(-2.12, 0.74)) * vec2(1.3, 1.0));
        colour += vec3(1.0, 0.93, 0.78) * ((1.0 - smoothstep(0.08, 0.08 + aa, head)) * mix(2.2, 0.5, day) + lamps * (0.35 * exp(-head * head * 5.0) + 0.10 * exp(-head * 1.4)));
        colour += vec3(1.0, 0.07, 0.03) * ((1.0 - smoothstep(0.08, 0.08 + aa, tail)) * mix(1.4, 0.3, day) + lamps * 0.35 * exp(-tail * tail * 6.0));
        float throw_ = c.x - 2.1;
        colour += vec3(1.0, 0.9, 0.7) * lamps * 0.12 * step(0.0, throw_) * exp(-throw_ * 0.5) * (1.0 - smoothstep(0.0, 0.22, abs(c.y - 0.2)));
    }
    // The kerb on this side.
    vec2 near = at.xy + slope * ${NEAR.toFixed(1)};
    vec2 bough = near;
    bough.x += 0.03 * smoothstep(2.0, 6.0, near.y) * sin(t * 1.1 + near.y) * (1.0 + 2.0 * abs(skyWeather.w));
    vec4 kerbside = texture2D(streetKerb, vec2(bough.x / ${NEAR_SPAN.toFixed(1)} + 0.5, near.y / ${NEAR_HIGH.toFixed(1)}));
    if (near.y > 0.0 && near.y < ${(NEAR_HIGH - 0.05).toFixed(2)}) {
        colour = mix(colour, kerbside.rgb * (lit + vec3(0.10, 0.06, 0.03) * lamps), kerbside.a);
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
        if (skyWeather.x > 0.01) {
            vec2 q = vec2(p.x * 14.0, p.y * 0.9 + t * (7.0 + f));
            float h = streetHash(floor(q) + f * 11.0);
            float streak = step(1.0 - 0.32 * skyWeather.x, h) * (1.0 - smoothstep(0.02, 0.16, abs(fract(q.x) - 0.5))) * smoothstep(0.0, 0.5, fract(q.y));
            colour += (lit * 0.35 + vec3(0.10, 0.07, 0.04) * lamps) * streak * 0.5;
        }
    }
    return colour;
}`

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

// The doors' glass. The pictures are painted when the page is idle (a visitor
// starts out facing the other way); until then only the sky and road show.
export function createMuseumStreetGlass() {
    const glass = new THREE.MeshStandardMaterial({ color: '#0d1113', emissive: '#ffffff', emissiveIntensity: 1, roughness: 0.08, metalness: 0 })
    const uniforms = { streetDay: { value: BLANK() }, streetNight: { value: BLANK() }, streetKerb: { value: BLANK() } }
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
    glass.customProgramCacheKey = () => 'museum-street-glass-2'
    const idle = typeof window !== 'undefined' && window.requestIdleCallback ? callback => window.requestIdleCallback(callback, { timeout: 3000 }) : callback => setTimeout(callback, 60)
    // Paints the street; the function it returns lets go of everything.
    return { glass, open() {
        let live = true
        const { season, snow, festive } = museumSeason()
        const show = (name, element) => {
            uniforms[name].value.dispose()
            uniforms[name].value = picture(element)
        }
        let night = null
        const steps = [() => {
            const [day, lights] = paintHouses(snow, festive)
            night = lights
            show('streetDay', day)
        }, () => show('streetNight', night), () => show('streetKerb', paintKerb(season))]
        const next = () => {
            if (!live) return
            steps.shift()?.()
            if (steps.length) idle(next)
        }
        idle(next)
        return () => {
            live = false
            glass.dispose()
            Object.values(uniforms).forEach(uniform => uniform.value.dispose())
        }
    } }
}
