import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Neon lettering as bent glass: each letter a few strokes of tube on
// stand-offs, drawn from a single-line alphabet, with a soft pool of its light
// on the board behind. (The component that lights it is in DriveInRooftopMotion.jsx.)

const arc = (cx, cy, rx, ry, from, to, steps = 9) => Array.from({ length: steps + 1 }, (_, step) => {
    const angle = (from + (to - from) * step / steps) * Math.PI / 180
    return [cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry]
})
// Strokes in a unit cell (x across, y up); widths against the height.
const GLYPHS = {
    A: [0.72, [[0, 0], [0.5, 1], [1, 0]], [[0.2, 0.38], [0.8, 0.38]]],
    B: [0.62, [[0, 0.52], [0, 1], [0.5, 1], ...arc(0.5, 0.76, 0.42, 0.24, 90, -90), [0, 0.52], [0, 0], [0.5, 0], ...arc(0.5, 0.26, 0.5, 0.26, -90, 90)]],
    C: [0.68, arc(0.52, 0.5, 0.52, 0.5, 50, 310, 14)],
    D: [0.68, [[0, 0], [0, 1], [0.4, 1], ...arc(0.4, 0.5, 0.6, 0.5, 90, -90, 12), [0, 0]]],
    E: [0.56, [[0.98, 1], [0, 1], [0, 0], [0.98, 0]], [[0.08, 0.52], [0.8, 0.52]]],
    G: [0.72, [...arc(0.52, 0.5, 0.52, 0.5, 50, 335, 15), [1, 0.46], [0.62, 0.46]]],
    H: [0.66, [[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0.08, 0.52], [0.92, 0.52]]],
    I: [0.16, [[0.5, 0], [0.5, 1]]],
    K: [0.64, [[0, 0], [0, 1]], [[0.95, 1], [0.08, 0.45], [1, 0]]],
    L: [0.54, [[0, 1], [0, 0], [1, 0]]],
    M: [0.82, [[0, 0], [0, 1], [0.5, 0.34], [1, 1], [1, 0]]],
    N: [0.68, [[0, 0], [0, 1], [1, 0], [1, 1]]],
    O: [0.76, arc(0.5, 0.5, 0.5, 0.5, 96, 444, 17)],
    R: [0.64, [[0, 0], [0, 1], [0.5, 1], ...arc(0.5, 0.75, 0.46, 0.25, 90, -90), [0.06, 0.5]], [[0.44, 0.44], [1, 0]]],
    S: [0.62, [...arc(0.5, 0.75, 0.48, 0.25, 35, 270, 10), ...arc(0.5, 0.25, 0.5, 0.25, 90, -145, 10)]],
    T: [0.64, [[0, 1], [1, 1]], [[0.5, 0.93], [0.5, 0]]],
    V: [0.68, [[0, 1], [0.5, 0], [1, 1]]],
    Y: [0.66, [[0, 1], [0.5, 0.48], [1, 1]], [[0.5, 0.42], [0.5, 0]]],
    2: [0.6, [...arc(0.5, 0.72, 0.48, 0.28, 165, -35, 10), [0, 0], [1, 0]]],
    4: [0.64, [[0.74, 0], [0.74, 1], [0, 0.3], [1, 0.3]]],
    '-': [0.4, [[0, 0.5], [1, 0.5]]],
}
const GAP = 0.24
const SPACE = 0.42
export const neonWidth = text => [...text].reduce((sum, letter) => sum + (GLYPHS[letter]?.[0] ?? SPACE) + GAP, -GAP)

// A glass tube along a flat line of points, at `depth`: sharp corners are
// bent round a small radius, as a glass bender would, and the ends closed.
function bentTube(path, radius, depth, sides = 6) {
    const line = path.filter((point, at) => !at || Math.hypot(point[0] - path[at - 1][0], point[1] - path[at - 1][1]) > 1e-4)
    const points = []
    line.forEach((point, at) => {
        const [before, after] = [line[at - 1], line[at + 1]]
        if (!before || !after) { points.push(point); return }
        const into = [point[0] - before[0], point[1] - before[1]]
        const out = [after[0] - point[0], after[1] - point[1]]
        const [a, b] = [Math.hypot(...into), Math.hypot(...out)]
        if ((into[0] * out[0] + into[1] * out[1]) / (a * b) > 0.8) { points.push(point); return }
        const bend = Math.min(a * 0.4, b * 0.4, radius * 2.6)
        const [from, to] = [[point[0] - into[0] / a * bend, point[1] - into[1] / a * bend], [point[0] + out[0] / b * bend, point[1] + out[1] / b * bend]]
        for (let step = 0; step <= 3; step += 1) {
            const t = step / 3
            points.push([0, 1].map(axis => (1 - t) ** 2 * from[axis] + 2 * (1 - t) * t * point[axis] + t * t * to[axis]))
        }
    })
    const position = []
    const normal = []
    const index = []
    points.forEach((point, at) => {
        const [before, after] = [points[Math.max(0, at - 1)], points[Math.min(points.length - 1, at + 1)]]
        const run = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1
        const across = [-(after[1] - before[1]) / run, (after[0] - before[0]) / run]
        const end = at === 0 || at === points.length - 1 ? 0.55 : 1
        for (let side = 0; side < sides; side += 1) {
            const angle = side / sides * Math.PI * 2
            const [c, s] = [Math.cos(angle), Math.sin(angle)]
            normal.push(across[0] * c, across[1] * c, s)
            position.push(point[0] + across[0] * c * radius * end, point[1] + across[1] * c * radius * end, depth + s * radius * end)
        }
        if (!at) return
        for (let side = 0; side < sides; side += 1) {
            const next = (side + 1) % sides
            const [a, b, c, d_] = [(at - 1) * sides + side, (at - 1) * sides + next, at * sides + side, at * sides + next]
            index.push(a, b, c, b, d_, c)
        }
    })
    const tube = new THREE.BufferGeometry()
    tube.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    tube.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
    tube.setIndex(index)
    return tube
}

// A sign's tubes and its halos' cards. `lines` are { text, x, y, height,
// colour } (centred at x, y) or, `vertical`, stacked letters; `border`
// adds a tube round the edge ({ width, height, colour }). `faults` names the
// letters (by place in the sign) that are on their way out. `runs` are bare
// lengths of tube ({ points, colour, fault }).
export function neonGeometry({ lines = [], runs = [], border = null, tube = 0.018, stand = 0.05, faults = [], seed = 1 }) {
    const parts = []
    const halo = { position: [], corner: [], colour: [], cell: [], index: [] }
    const tint = new THREE.Color()
    let number = 0
    const cellOf = at => [((at + 1) * 0.6180339 + seed * 0.317) % 1, faults.includes(at) ? 0.8 : 0.035]
    const bend = (points, colour, cell, radius = tube) => {
        const part = bentTube(points, radius, stand)
        const count = part.getAttribute('position').count
        tint.set(colour)
        part.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [tint.r, tint.g, tint.b]).flat(), 3))
        part.setAttribute('cell', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => cell).flat(), 2))
        parts.push(part)
    }
    const card = (x, y, width, height, colour, cell) => {
        tint.set(colour)
        const first = halo.position.length / 3
        for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            halo.position.push(x + cx * width / 2, y + cy * height / 2, stand * 0.12)
            halo.corner.push(cx, cy)
            halo.colour.push(tint.r, tint.g, tint.b)
            halo.cell.push(...cell)
        }
        halo.index.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
    for (const { text, x = 0, y = 0, height, colour, vertical = false, pitch = 1.3 } of lines) {
        const letters = [...text]
        let pen = x - neonWidth(text) * height / 2
        letters.forEach((letter, at) => {
            const glyph = GLYPHS[letter]
            if (!glyph) { pen += (SPACE + GAP) * height; return }
            const [wide, ...strokes] = glyph
            const left = vertical ? x - wide * height / 2 : pen
            const foot = vertical ? y + ((letters.length - 1) / 2 - at) * height * pitch - height / 2 : y - height / 2
            const cell = cellOf(number)
            for (const stroke of strokes) bend(stroke.map(([sx, sy]) => [left + sx * wide * height, foot + sy * height]), colour, cell)
            card(left + wide * height / 2, foot + height / 2, (wide + 1.1) * height, height * 2.1, colour, cell)
            pen += (wide + GAP) * height
            number += 1
        })
    }
    runs.forEach(({ points, colour, fault }, at) => {
        const cell = [((at + 1) * 0.6180339 + seed * 0.317) % 1, fault ? 0.5 : 0.02]
        bend(points, colour, cell)
        const [[ax, ay], [bx, by]] = [points[0], points.at(-1)]
        card((ax + bx) / 2, (ay + by) / 2, Math.abs(bx - ax) + 0.9, Math.abs(by - ay) + 0.9, colour, cell)
    })
    if (border) {
        const [w, h] = [border.width / 2, border.height / 2]
        const r = Math.min(w, h) * 0.14
        const cell = [0.37, 0.02]
        const corner = (cx, cy, from) => arc(cx, cy, r, r, from, from + 90, 4)
        bend([[0.02, h], ...corner(-w + r, h - r, 90), ...corner(-w + r, -h + r, 180), ...corner(w - r, -h + r, 270), ...corner(w - r, h - r, 0), [0.06, h]], border.colour, cell, tube * 0.8)
        card(0, h, border.width * 1.05, border.height * 0.5, border.colour, cell)
        card(0, -h, border.width * 1.05, border.height * 0.5, border.colour, cell)
    }
    const tubes = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    const halos = new THREE.BufferGeometry()
    for (const [name, size] of [['position', 3], ['corner', 2], ['colour', 3], ['cell', 2]]) halos.setAttribute(name === 'colour' ? 'color' : name, new THREE.Float32BufferAttribute(halo[name], size))
    halos.setIndex(halo.index)
    return { tubes, halos }
}

// How lit a tube is: a mains hum, and now and then a letter that drops out,
// buzzes and catches again. The same sum in the shaders and here (for the
// painted script signs). `fault` is how often a spell goes wrong.
export const NEON_GLSL = /* glsl */`
float neonToss(float at) { return fract(sin(at * 12.9898) * 43758.5453); }
float neonLevel(float time, float seed, float fault, float calm) {
    float lap = time / (5.0 + seed * 6.0) + seed * 17.0;
    float spell = floor(lap);
    float into = (lap - spell) * (5.0 + seed * 6.0);
    float bad = step(1.0 - fault, neonToss(spell + floor(seed * 911.0))) * (1.0 - calm);
    float long_ = 0.5 + 2.2 * neonToss(spell + 3.0);
    float catching = into < long_ ? step(0.35 + 0.4 * (1.0 - into / long_), neonToss(floor(time * 19.0) + floor(seed * 97.0))) : 1.0;
    return mix(1.0, mix(0.07, 1.0, catching), bad) * (1.0 - (1.0 - calm) * (0.035 + 0.035 * sin(time * 43.0 + seed * 40.0)));
}`
const toss = at => {
    const value = Math.sin(at * 12.9898) * 43758.5453
    return value - Math.floor(value)
}
export function neonLevelAt(time, seed, fault = 0.035) {
    const long = 5 + seed * 6
    const lap = time / long + seed * 17
    const spell = Math.floor(lap)
    const into = (lap - spell) * long
    if (toss(spell + Math.floor(seed * 911)) < 1 - fault) return 1
    const lasts = 0.5 + 2.2 * toss(spell + 3)
    return into >= lasts || toss(Math.floor(time * 19) + Math.floor(seed * 97)) >= 0.35 + 0.4 * (1 - into / lasts) ? 1 : 0.07
}
