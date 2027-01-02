import * as THREE from 'three'
import { seeded } from '../kit'
import { SEASON } from './forestSeasons'

// The end of the year outdoors: lights and baubles for a tree, and the things
// painted in vertex colours that stand in a room's snow and are drawn with it
// (snowDrifts.js mergeSnow): snowmen, wreaths, presents.

export const BULBS = ['#ff4a3a', '#ffc23a', '#3ad86a', '#4a9aff', '#ff7ad0']
const WARM = ['#ffd48a', '#ffc070', '#ffe2ae']

// Lights wound up a fir (treeCards' firGeometry, `height` tall, its foot at
// `at`), baubles between them and a star on top. For FestiveLights.
export function dressedTree({ at: [x, y, z], height, spread = 0.36, turns = 7, seed = 1, colours = WARM, baubles = 26, bulb = 0.3, star = 0.62, gap = 0.3, gold = '#ffd76a' }) {
    const random = seeded(seed * 97 + 5)
    const items = []
    const reach = f => (spread * (1 - f) ** 0.86 + 0.028) * height
    const point = (f, angle, out) => [x + Math.cos(angle) * reach(f) * out, y + (0.085 + f * 0.86 + 0.02 * (1 - out)) * height - reach(f) * 0.16, z + Math.sin(angle) * reach(f) * out]
    // Evenly along the string, not by the turn: as many to the metre at the foot as at the top.
    let angle = random() * 6
    let f = 0.03
    let count = 0
    while (f < 0.95) {
        items.push({ position: point(f + (random() - 0.5) * 0.02, angle, 0.98 + random() * 0.1), color: colours[count % colours.length], size: bulb * (0.85 + random() * 0.35), sway: 0.3 + f * f * height * 0.22 })
        const step = gap / Math.max(0.12, reach(f))
        angle += step
        f += step / (Math.PI * 2 * turns)
        count += 1
    }
    for (let index = 0; index < baubles; index += 1) {
        const up = 0.04 + 0.84 * (1 - Math.sqrt(1 - (index + 0.5) / baubles))
        items.push({ position: point(up, index * 2.39996 + random() * 0.5, 1.0), kind: 'bauble', color: ['#d8202a', '#e8b13a', '#c8d4e4', '#b01a24', '#2a8a4a'][index % 5], size: height * 0.034 * (0.85 + random() * 0.4), sway: 0.3 + up * up * height * 0.22 })
    }
    if (star) items.push({ position: [x, y + height * 1.02, z], kind: 'star', color: gold, size: star, sway: 0.3 + height * 0.22 })
    return items
}

// The same tree on a plain winter's evening: only warm lights, till the end of the year comes.
export const winterTree = options => dressedTree(SEASON.festive ? options : { ...options, colours: undefined, baubles: 0, star: 0 })

// Bulbs wound round a post or a leg from [x, y, z] up to `top`, `radius` out.
export function woundLights({ at: [x, y, z], top, radius, turns, colours = BULBS, gap = 0.3, bulb = 0.3, taper = 1 }) {
    const count = Math.max(4, Math.round(Math.hypot(Math.PI * 2 * radius * turns, top - y) / gap))
    return Array.from({ length: count }, (_, index) => {
        const t = index / (count - 1)
        const out = radius * (1 + (taper - 1) * t)
        return { position: [x + Math.cos(t * turns * Math.PI * 2) * out, y + (top - y) * t, z + Math.sin(t * turns * Math.PI * 2) * out], color: colours[index % colours.length], size: bulb }
    })
}

// Bulbs along a line of points, hung in swags of `sag`.
export function strungLights(points, { gap = 0.3, sag = 0, colours = BULBS, bulb = 0.3 } = {}) {
    const items = []
    let number = 0
    for (let index = 0; index < points.length - 1; index += 1) {
        const [from, to] = [points[index], points[index + 1]]
        const count = Math.max(2, Math.round(Math.hypot(...from.map((value, axis) => to[axis] - value)) / gap))
        for (let step = 0; step < count; step += 1) {
            const t = step / count
            items.push({ position: [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t - sag * 4 * t * (1 - t), from[2] + (to[2] - from[2]) * t], color: colours[number % colours.length], size: bulb, sway: sag * 14 * t * (1 - t) })
            number += 1
        }
    }
    return items
}

const KIND = { light: 0, bauble: 1, star: 2 }
export function festiveGeometry(items) {
    const geometry = new THREE.BufferGeometry()
    const colour = new THREE.Color()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(items.flatMap(item => item.position), 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(items.flatMap(item => colour.set(item.color ?? '#ffd48a').toArray()), 3))
    geometry.setAttribute('bulb', new THREE.Float32BufferAttribute(items.flatMap((item, index) => [item.size ?? 0.3, KIND[item.kind ?? 'light'], (index * 0.618) % 1, item.sway ?? 0]), 4))
    geometry.computeBoundingSphere()
    geometry.boundingSphere.radius += 1
    return geometry
}

// ------------------------------------------------------------ things in the snow

const paint = new THREE.Color()
export const painted = (geometry, colour, shade = null) => {
    const position = geometry.getAttribute('position')
    const colours = new Float32Array(position.count * 3)
    paint.set(colour)
    for (let index = 0; index < position.count; index += 1) {
        const tone = shade ? shade(position.getX(index), position.getY(index), position.getZ(index)) : 1
        colours.set([paint.r * tone, paint.g * tone, paint.b * tone], index * 3)
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    return geometry
}
export const standing = (parts, { position, turn = 0, scale = 1 }) => parts.map(part => part.scale(scale, scale, scale).rotateY(turn).translate(...position))

// A snowman 1.5 m tall at `scale` 1, looking toward +z.
export function snowman({ scarf = '#c81e2a', hat = '#26262c', ...place }) {
    const ball = (radius, y, squash = 0.92) => {
        const geometry = new THREE.IcosahedronGeometry(radius, 3)
        const at = geometry.getAttribute('position')
        for (let index = 0; index < at.count; index += 1) {
            const [px, py, pz] = [at.getX(index), at.getY(index), at.getZ(index)]
            const lump = 1 + 0.035 * Math.sin(px * 13 / radius * 0.4 + y * 9) * Math.sin(py * 5 / radius) + 0.02 * Math.sin(pz * 9 / radius + y)
            at.setXYZ(index, px * lump, Math.max(py * squash * lump, -radius * 0.72), pz * lump)
        }
        geometry.computeVertexNormals()
        return painted(geometry.translate(0, y, 0), '#ffffff', (_, py) => 0.86 + 0.14 * THREE.MathUtils.smoothstep(py - y, -radius, radius * 0.4))
    }
    const stick = (from, to, thick) => {
        const way = new THREE.Vector3(...to).sub(new THREE.Vector3(...from))
        return painted(new THREE.CylinderGeometry(thick * 0.6, thick, way.length(), 6).translate(0, way.length() / 2, 0)
            .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize())).translate(...from), '#4a3222')
    }
    const coal = (x, y, z, size) => painted(new THREE.IcosahedronGeometry(size, 1).translate(x, y, z), '#1a1a1e')
    return standing([
        ball(0.42, 0.32), ball(0.3, 0.87), ball(0.215, 1.27),
        painted(new THREE.ConeGeometry(0.036, 0.26, 10).rotateX(Math.PI / 2).translate(0, 1.27, 0.32), '#ff7a1a'),
        coal(-0.075, 1.335, 0.195, 0.026), coal(0.075, 1.335, 0.195, 0.026),
        ...[-2, -1, 0, 1, 2].map(tooth => coal(tooth * 0.036, 1.175 + tooth * tooth * 0.008, 0.196 - Math.abs(tooth) * 0.006, 0.014)),
        coal(0, 1.0, 0.262, 0.024), coal(0, 0.88, 0.3, 0.024), coal(0, 0.76, 0.275, 0.024),
        painted(new THREE.TorusGeometry(0.185, 0.052, 10, 26).rotateX(Math.PI / 2).scale(1, 1.1, 1).translate(0, 1.1, 0), scarf, (x, _, z) => 0.8 + 0.35 * Math.sign(Math.sin(Math.atan2(z, x) * 11))),
        painted(new THREE.BoxGeometry(0.1, 0.4, 0.035, 1, 10, 1).rotateZ(0.14).rotateX(-0.2).translate(0.13, 0.9, 0.29), scarf, (_, y) => 0.8 + 0.35 * Math.sign(Math.sin(y * 50))),
        painted(new THREE.CylinderGeometry(0.225, 0.235, 0.03, 24).translate(0, 1.445, 0), hat), painted(new THREE.CylinderGeometry(0.145, 0.155, 0.23, 24).translate(0, 1.565, 0), hat),
        painted(new THREE.CylinderGeometry(0.159, 0.161, 0.05, 24).translate(0, 1.485, 0), scarf),
        painted(new THREE.SphereGeometry(0.14, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1).translate(0, 1.675, 0), '#ffffff'),
        stick([0.24, 0.95, 0], [0.62, 1.22, 0.06], 0.018), stick([0.5, 1.13, 0.04], [0.6, 1.08, 0.12], 0.01), stick([0.53, 1.155, 0.045], [0.57, 1.3, 0.04], 0.01),
        stick([-0.24, 0.95, 0], [-0.6, 1.08, 0.1], 0.018), stick([-0.49, 1.04, 0.07], [-0.56, 1.18, 0.05], 0.01), stick([-0.52, 1.05, 0.08], [-0.6, 0.99, 0.15], 0.01),
    ], place)
}

// A fir wreath with a red bow, `radius` across its middle, facing +z.
export function wreath({ radius = 0.34, thick = 0.095, ...place }) {
    const random = seeded(31)
    const parts = []
    const spikes = []
    const up = new THREE.Vector3(0, 1, 0)
    for (let index = 0; index < 230; index += 1) {
        const angle = index / 230 * Math.PI * 2 + random() * 0.05
        const round = random() * Math.PI * 1.3 - 0.2
        const out = new THREE.Vector3(Math.cos(angle) * Math.cos(round), Math.sin(angle) * Math.cos(round), Math.max(0.1, Math.sin(round))).normalize()
        const lean = new THREE.Vector3(-Math.sin(angle), Math.cos(angle), 0).multiplyScalar(0.8)
        const spike = new THREE.ConeGeometry(0.017, thick * 1.5, 4, 1, true).translate(0, thick * 0.6, 0)
            .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, out.clone().add(lean).normalize()))
            .translate(Math.cos(angle) * radius, Math.sin(angle) * radius, 0)
        spikes.push(painted(spike, ['#1f6a34', '#2f8a44', '#174f28', '#cfe2dc'][index % 9 === 0 ? 3 : index % 3]))
    }
    parts.push(...spikes, painted(new THREE.TorusGeometry(radius, thick * 0.55, 6, 26), '#17452a'))
    for (let berry = 0; berry < 12; berry += 1) {
        const angle = berry / 12 * Math.PI * 2 + 0.2
        parts.push(painted(new THREE.IcosahedronGeometry(0.026, 1).translate(Math.cos(angle) * radius * (berry % 2 ? 1.06 : 0.95), Math.sin(angle) * radius * (berry % 2 ? 1.06 : 0.95), thick * 0.95), '#e0202a'))
    }
    for (const side of [-1, 1]) {
        parts.push(painted(new THREE.TorusGeometry(0.075, 0.026, 6, 14).scale(1.3, 0.8, 1).rotateZ(side * 0.35).translate(side * 0.1, -radius + 0.02, thick * 1.1), '#d01a28'),
            painted(new THREE.BoxGeometry(0.055, 0.24, 0.015).rotateZ(side * 0.3).translate(side * 0.05, -radius - 0.13, thick * 1.05), '#b81522'))
    }
    parts.push(painted(new THREE.IcosahedronGeometry(0.036, 1).translate(0, -radius + 0.01, thick * 1.25), '#b01420'))
    return standing(parts, place)
}

// A present with a ribbon and a bow, dusted with snow on top.
export function present({ size: [w, h, d], paper = '#b8202c', ribbon = '#f0d9a0', ...place }) {
    const bar = 0.16 * Math.min(w, d)
    return standing([
        painted(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), paper),
        painted(new THREE.BoxGeometry(bar, h + 0.012, d + 0.012).translate(0, h / 2, 0), ribbon), painted(new THREE.BoxGeometry(w + 0.012, h + 0.01, bar).translate(0, h / 2, 0), ribbon),
        ...[0.6, -0.6].map(lean => painted(new THREE.TorusGeometry(bar * 0.85, bar * 0.24, 6, 12).rotateZ(Math.PI / 2 * 0).translate(Math.sign(lean) * bar * 0.8, h + bar * 0.55, 0).rotateY(lean), ribbon)),
    ], place)
}

// Wreaths and presents come out at the end of the year; the snowmen stay till the thaw.
export const atYearsEnd = (build, place) => SEASON.festive ? build(place) : []
// One after the other, for what is built in parts (roomPrebuild).
export function* oneByOne(build, places) {
    const made = []
    for (const place of places) {
        made.push(...build(place))
        yield
    }
    return made
}
