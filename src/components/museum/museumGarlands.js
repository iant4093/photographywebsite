import * as THREE from 'three'
import { boughTexture, leafClumpTexture, treeMaterial } from './photoRooms/themes/treeCards'
import { layeredIndex } from '../../utils/museumLayers'
import { boundGeometry, joinGeometries } from '../../utils/museumPlainGeometry'
import { seeded } from './photoRooms/kit'

// Greenery to dress the museum with, for whichever season it is: fir with
// lights and baubles at the end of the year, turned leaves in autumn, blossom
// in spring. A length of it is made once and copied along the walls into one
// mesh, so a whole hall of garlands is a draw for the leaves and one for the
// ribbons, with materials every place shares.

export const compose = (position, rotation = [0, 0, 0], scale = 1) => new THREE.Matrix4().compose(new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), Array.isArray(scale) ? new THREE.Vector3(...scale) : new THREE.Vector3(scale, scale, scale))

const TONE = new THREE.Color()
export function tinted(geometry, colour, matrix) {
    const part = joinGeometries([[geometry, matrix]])
    const count = part.getAttribute('position').count
    if (!part.getAttribute('uv')) part.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2))
    part.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
    fillTone(part.getAttribute('color').array, 0, count, TONE.set(colour))
    geometry.dispose()
    return part
}
function fillTone(array, first, count, { r, g, b }) {
    for (let at = first * 3; at < (first + count) * 3; at += 3) {
        array[at] = r
        array[at + 1] = g
        array[at + 2] = b
    }
}

export const merged = parts => {
    const all = joinGeometries(parts.map(part => [part]))
    parts.forEach(part => part.dispose())
    return boundGeometry(all)
}

// The same length of garland at each of `places`, as one geometry.
export function copied(entries) {
    const total = entries.reduce((sum, [geometry, places]) => sum + geometry.getAttribute('position').count * places.length, 0)
    const all = new THREE.BufferGeometry()
    const [position, normal, uv, color] = [3, 3, 2, 3].map(size => new Float32Array(total * size))
    const turn = new THREE.Matrix3()
    let at = 0
    for (const [geometry, places] of entries) {
        const from = { position: geometry.getAttribute('position').array, normal: geometry.getAttribute('normal').array, uv: geometry.getAttribute('uv').array, color: geometry.getAttribute('color').array }
        const count = from.position.length / 3
        for (const place of places) {
            // Written out: a hundred thousand corners go through here before the
            // hall is there, and three's vectors took five times as long over them,
            // a list made for each corner twice.
            const [m0, m1, m2, , m4, m5, m6, , m8, m9, m10, , m12, m13, m14] = place.elements
            const [n0, n1, n2, n3, n4, n5, n6, n7, n8] = turn.getNormalMatrix(place).elements
            for (let index = 0, to = at * 3; index < count * 3; index += 3, to += 3) {
                const px = from.position[index]
                const py = from.position[index + 1]
                const pz = from.position[index + 2]
                position[to] = m0 * px + m4 * py + m8 * pz + m12
                position[to + 1] = m1 * px + m5 * py + m9 * pz + m13
                position[to + 2] = m2 * px + m6 * py + m10 * pz + m14
                const nx = from.normal[index]
                const ny = from.normal[index + 1]
                const nz = from.normal[index + 2]
                const x = n0 * nx + n3 * ny + n6 * nz
                const y = n1 * nx + n4 * ny + n7 * nz
                const z = n2 * nx + n5 * ny + n8 * nz
                const long = Math.sqrt(x * x + y * y + z * z) || 1
                normal[to] = x / long
                normal[to + 1] = y / long
                normal[to + 2] = z / long
            }
            uv.set(from.uv, at * 2)
            color.set(from.color, at * 3)
            at += count
        }
    }
    all.setAttribute('position', new THREE.BufferAttribute(position, 3))
    all.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
    all.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    all.setAttribute('color', new THREE.BufferAttribute(color, 3))
    return boundGeometry(all)
}

// Lights ([x, y, z, x, y, z ...]) at each of `places`.
export function copiedPoints(entries) {
    const out = []
    const point = new THREE.Vector3()
    for (const [points, places] of entries) for (const place of places) for (let index = 0; index < points.length; index += 3) {
        point.fromArray(points, index).applyMatrix4(place)
        out.push(point.x, point.y, point.z)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
    geometry.computeBoundingSphere()
    return geometry
}

// Sprigs laid along a line of points, each turned a little further round it:
// all of them one piece.
export function evergreen(into, points, random, { size = 0.3, each = 0.1, outward = null, segments = 2, tones = null, cards = 3 } = {}) {
    const [along, side, at, face, way, flat, up] = Array.from({ length: 7 }, () => new THREE.Vector3())
    const front = outward ?? new THREE.Vector3(0, 0, -1)
    const tone = new THREE.Color()
    const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)))
    const count = Math.round(curve.getLength() / each)
    // A card is a strip of `segments` squares, two triangles to each: per corner, how far along and up it lies.
    const corners = Array.from({ length: segments }, (_, step) => [[step, 1], [step, 0], [step + 1, 1], [step, 0], [step + 1, 0], [step + 1, 1]]).flat()
        .map(([step, high]) => [step / segments, high])
    const total = (count + 1) * cards * corners.length
    const [position, normal, uv, color] = [3, 3, 2, 3].map(width => new Float32Array(total * width))
    let corner = 0
    for (let index = 0; index <= count; index += 1) {
        const t = index / count
        curve.getPointAt(t, at)
        curve.getTangentAt(t, along)
        side.crossVectors(along, front).normalize()
        for (let sprig = 0; sprig < cards; sprig += 1) {
            const long = size * (0.85 + random() * 0.4)
            const turn = sprig * (cards < 3 ? 1.3 : 2.1) + index * 0.9 + random() * 0.6
            face.copy(front).multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn))
            if (face.dot(front) < -0.35) face.multiplyScalar(-1)
            way.copy(along).multiplyScalar(index % 2 ? 1 : -1).addScaledVector(face, 0.55).normalize()
            flat.crossVectors(face, way).normalize()
            up.crossVectors(way, flat)
            const shade = 0.75 + random() * 0.5
            if (tones) tone.setRGB(...tones[Math.floor(random() * tones.length)]).multiplyScalar(shade)
            else tone.setRGB(shade, shade, shade)
            fillTone(color, corner, corners.length, tone)
            for (const [u, v] of corners) {
                const [x, y] = [(u - 0.5) * long + size * 0.35, (v - 0.5) * size * 0.72]
                position[corner * 3] = at.x + way.x * x + flat.x * y
                position[corner * 3 + 1] = at.y + way.y * x + flat.y * y
                position[corner * 3 + 2] = at.z + way.z * x + flat.z * y
                normal[corner * 3] = up.x
                normal[corner * 3 + 1] = up.y
                normal[corner * 3 + 2] = up.z
                uv[corner * 2] = u
                uv[corner * 2 + 1] = 0.14 + v * 0.84
                corner += 1
            }
        }
    }
    const all = new THREE.BufferGeometry()
    for (const [name, array, width] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['color', color, 3]]) all.setAttribute(name, new THREE.BufferAttribute(array, width))
    into.push(all)
    return curve
}

export const RED = '#a3161c'
export const GOLD = '#e0a93c'
export function bow(into, [x, y, z], size, turn = 0, colour = RED, [round, along] = [6, 16]) {
    const place = matrix => compose([x, y, z], [0, turn, 0], size).multiply(matrix)
    if (round < 4) {
        // Far down the hall: two loops and a tail, a few flat faces each.
        for (const side of [-1, 1]) into.push(tinted(new THREE.ConeGeometry(0.42, 1, 3, 1, true), colour, place(compose([side * 0.5, 0.12, 0], [0, 0, side * 1.45], [1, 1, 0.4]))))
        into.push(tinted(new THREE.ConeGeometry(0.42, 1.5, 3, 1, true), colour, place(compose([0, -0.7, 0], [0, 0, 0], [1, 1, 0.2]))))
        return
    }
    for (const side of [-1, 1]) {
        into.push(tinted(new THREE.TorusGeometry(0.5, 0.15, round, along), colour, place(compose([side * 0.55, 0.12, 0], [0, 0, side * 0.5], [1, 0.62, 0.8]))))
        into.push(tinted(new THREE.BoxGeometry(0.26, 1.5, 0.05), colour, place(compose([side * 0.32, -0.85, 0], [0, 0, side * 0.3]))))
    }
    into.push(tinted(new THREE.SphereGeometry(0.24, round + 2, round), colour, place(compose([0, 0.08, 0.06]))))
}

export function star(points = 5, outer = 0.15, inner = 0.062) {
    const shape = new THREE.Shape()
    for (let index = 0; index < points * 2; index += 1) {
        const angle = index / points * Math.PI + Math.PI / 2
        const r = index % 2 ? inner : outer
        shape[index ? 'lineTo' : 'moveTo'](Math.cos(angle) * r, Math.sin(angle) * r)
    }
    return new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.012, bevelSegments: 1 })
}

// What each season is dressed in. `tones` turn the painted green leaves.
const LEAVES = { map: leafClumpTexture, color: [1, 1, 1], size: 0.34 }
const LOOKS = {
    festive: { map: () => boughTexture(false), color: [1.9, 2.15, 1.7], ribbon: RED, berries: [RED, GOLD, RED, '#e9e2d2'], lights: true, size: 0.3 },
    // After the lights come down: fir under frost, with silver and pale blue.
    winter: { map: () => boughTexture(false), color: [1.9, 2.15, 1.9], ribbon: '#7fa6c8', berries: ['#e8eef4', '#9fb8ce', '#f6f8fb'], size: 0.3, tones: [[1, 1, 1.1], [1.7, 1.5, 2.4], [5.5, 3.6, 9], [1.1, 1.05, 1.3]] },
    autumn: { ...LEAVES, ribbon: '#8c4a16', berries: ['#c8501a', '#e09a2c', '#7a1c14'], tones: [[9, 1.5, 0.5], [7, 0.8, 0.4], [9.5, 3, 0.7], [5, 1.2, 0.6]] },
    // (Apple blossom: the same painted leaves, most of them turned to petals.)
    spring: { ...LEAVES, ribbon: '#f0e2c4', berries: [], tones: [[24, 4.6, 30], [30, 8.5, 44], [17, 2.4, 19], [28, 7, 38], [1.9, 2.3, 1.5]] },
    // Bay leaves, oranges and lemons.
    summer: { ...LEAVES, ribbon: '#f2e4c0', berries: ['#f08a1c', '#f5c832', '#ee7d18'], fruit: 1.35, tones: [[1.7, 2.2, 1.3], [1.2, 1.7, 1.0], [2.4, 2.7, 1.2]] },
}
export const garlandColours = look => LOOKS[look]
export const garlandSprigs = look => ({ size: LOOKS[look].size, tones: LOOKS[look].tones })

const materials = new Map()
let trimMaterial = null
export function garlandMaterials(look) {
    if (!materials.has(look)) {
        const { map, color } = LOOKS[look]
        materials.set(look, treeMaterial(map(), { roughness: 0.8, color: new THREE.Color(...color) }, { wind: false }))
    }
    trimMaterial ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.35 })
    return { green: materials.get(look), trim: trimMaterial }
}

const strung = (curve, random, lights, spacing, out, offset = 0.1) => {
    const count = Math.round(curve.getLength() / spacing)
    for (let index = 0; index < count; index += 1) {
        const at = curve.getPointAt(index / count)
        lights.push(at.x + (random() - 0.5) * 0.14, at.y + (random() - 0.5) * 0.14, at.z + out * (offset + random() * 0.05))
    }
}
const berried = (curve, random, trim, { berries, fruit = 1 }, out, each = 0.42, round = [6, 4]) => {
    const count = berries.length ? Math.round(curve.getLength() / each) : 0
    for (let index = 0; index < count; index += 1) {
        const at = curve.getPointAt((index + 0.5) / count)
        trim.push(tinted(new THREE.SphereGeometry((0.05 + random() * 0.018) * fruit, ...round), berries[index % berries.length], compose([at.x + (random() - 0.5) * 0.1, at.y - 0.06, at.z + out * 0.12])))
    }
}

// How much goes into a length: up close, on a phone, and far down the hall
// (fewer, larger sprigs, flat bows and berries with corners, which look the same from there).
const DETAIL = {
    near: { each: 1, cards: 3, size: 1, berries: 1, bow: [4, 9] },
    phone: { each: 1.5, cards: 2, size: 1.25, berries: 1.6, bow: [4, 6] },
    far: { each: 2.6, cards: 2, size: 1.6, berries: 1, round: [3, 2], bow: [3, 3] },
}
// From how far (m) nobody sees one give way to the other. Any nearer, a doorway's
// greenery changed all over, and had its baubles come, as somebody walked up to it.
const REACH = { near: 46, phone: 20 }
// Lengths of garland, facing +z with the wall at z = 0: a swag (stretched to
// fit), the drop where two meet, an arch's worth, and a wreath.
const lengths = new Map()
export function garlandLengths(look, detail = 'near') {
    const key = `${look}:${detail}`
    if (lengths.has(key)) return lengths.get(key)
    const random = seeded(412)
    const style = LOOKS[look]
    const { each, cards, size, berries, round, bow: sides } = DETAIL[detail]
    const outward = new THREE.Vector3(0, 0, 1)
    const piece = make => {
        const [green, trim, lights] = [[], [], []]
        make(green, trim, lights)
        return { green: merged(green), trim: trim.length ? merged(trim) : null, lights: style.lights && detail !== 'far' ? lights : [] }
    }
    const long = { size: style.size * size, segments: 1, tones: style.tones, outward, cards }
    const dot = (curve, trim, spacing) => { if (berries) berried(curve, random, trim, style, 1, spacing * berries, round) }
    const made = {
        swag: piece((green, trim, lights) => {
            const line = Array.from({ length: 9 }, (_, step) => [(step / 8 - 0.5) * SWAG.width, -SWAG.sag * Math.sin(Math.PI * step / 8), 0.06])
            const curve = evergreen(green, line, random, { ...long, each: 0.105 * each })
            dot(curve, trim, 0.42)
            strung(curve, random, lights, 0.075, 1)
        }),
        knot: piece((green, trim, lights) => {
            evergreen(green, [[0, 0.02, 0.06], [0.01, -0.3, 0.07], [0, -0.62, 0.06]], random, { ...long, each: 0.1 * each })
            bow(trim, [0, 0, 0.2], 0.17, 0, style.ribbon, sides)
            for (let index = 0; index < 8; index += 1) lights.push((random() - 0.5) * 0.14, -0.1 - index * 0.07, 0.17)
        }),
        arch: piece((green, trim, lights) => {
            const [rx, ry] = ARCH.reach
            const line = [[-rx - 0.03, ARCH.foot, 0], ...Array.from({ length: 17 }, (_, step) => {
                const angle = Math.PI * (1 - step / 16)
                return [Math.cos(angle) * rx, ARCH.spring + Math.sin(angle) * ry, 0]
            }), [rx + 0.03, ARCH.foot, 0]]
            const curve = evergreen(green, line, random, { ...long, size: long.size * 1.05, each: 0.095 * each })
            dot(curve, trim, 0.36)
            strung(curve, random, lights, 0.075, 1)
            for (const side of [-1, 1]) bow(trim, [side * rx, ARCH.spring + 0.02, 0.17], 0.18, 0, style.ribbon, sides)
        }),
        wreath: piece((green, trim, lights) => {
            const ring = Array.from({ length: 17 }, (_, step) => [Math.cos(step / 16 * Math.PI * 2) * 0.38, Math.sin(step / 16 * Math.PI * 2) * 0.38, 0.05])
            const curve = evergreen(green, ring, random, { ...long, size: 0.27 * size, each: 0.055 * each })
            dot(curve, trim, 0.16)
            strung(curve, random, lights, 0.06, 1)
            bow(trim, [0, -0.4, 0.18], 0.17, 0, style.ribbon, sides)
        }),
    }
    lengths.set(key, made)
    return made
}
export const SWAG = Object.freeze({ width: 2.9, sag: 0.36 })
// Just outside a gallery doorway's stone arch (MUSEUM_PORTAL).
export const ARCH = Object.freeze({ spring: 2.7, foot: 2.05, reach: [2.72, 1.95] })

// Swags end to end between two points along a wall, a knot at each joint.
export function hangSwags(places, [ax, ay, az], [bx, , bz], facing, nominal = SWAG.width) {
    const length = Math.hypot(bx - ax, bz - az)
    const count = Math.max(1, Math.round(length / nominal))
    for (let index = 0; index <= count; index += 1) {
        const at = t => [ax + (bx - ax) * t, ay, az + (bz - az) * t]
        places.knot.push(compose(at(index / count), [0, facing, 0]))
        if (index < count) places.swag.push(compose(at((index + 0.5) / count), [0, facing, 0], [length / count / SWAG.width, 1, 1]))
    }
}

// One geometry holding two versions of each stretch of decoration ({ x, z,
// near: [[geometry, places]], far: [...] }); `show(camera)` puts the full one
// on what is within reach and the plain one on the rest, by rewriting which
// vertices are drawn, and only when something changes sides.
export function layeredGeometry(stretches, reach) {
    const live = stretches.filter(({ near }) => near.length)
    const geometry = copied(live.flatMap(({ near, far }) => [...near, ...far]))
    const size = entries => entries.reduce((sum, [part, places]) => sum + part.getAttribute('position').count * places.length, 0)
    let at = 0
    const spans = live.map(({ x, z, near, far }) => {
        const span = { x, z, rx: 2, rz: 9, near: [at, size(near)], far: [at + size(near), size(far)] }
        at += span.near[1] + span.far[1]
        return span
    })
    const show = layeredIndex(geometry, spans, reach)
    return { geometry, show }
}

// Everything hung at `places` ({ swag, knot, arch, wreath }: matrices): leaves
// and trimmings, each a draw, and the lights.
const STRETCH = 9
export function hangGarlands(look, places, phone = false) {
    const [near, far] = [garlandLengths(look, phone ? 'phone' : 'near'), garlandLengths(look, 'far')]
    const stretches = new Map()
    for (const [name, list] of Object.entries(places)) for (const place of list) {
        const [x, z] = [place.elements[12], place.elements[14]].map(value => Math.round(value / STRETCH) * STRETCH)
        const key = `${x}:${z}`
        if (!stretches.has(key)) stretches.set(key, { x, z, hung: {} })
        ;(stretches.get(key).hung[name] ??= []).push(place)
    }
    const layers = part => layeredGeometry([...stretches.values()].map(({ x, z, hung }) => {
        const entries = made => Object.entries(hung).filter(([name]) => made[name][part]).map(([name, list]) => [made[name][part], list])
        return { x, z, near: entries(near), far: entries(far) }
    }), REACH[phone ? 'phone' : 'near'])
    const lights = Object.entries(places).filter(([, list]) => list.length).map(([name, list]) => [near[name].lights, list])
    return { green: layers('green'), trim: layers('trim'), glow: copiedPoints(lights) }
}
