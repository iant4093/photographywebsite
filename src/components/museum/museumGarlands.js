import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { boughTexture, leafClumpTexture, treeMaterial } from './photoRooms/themes/treeCards'
import { seeded } from './photoRooms/kit'

// Greenery to dress the museum with, for whichever season it is: fir with
// lights and baubles at the end of the year, turned leaves in autumn, blossom
// in spring. A length of it is made once and copied along the walls into one
// mesh, so a whole hall of garlands is a draw for the leaves and one for the
// ribbons, with materials every place shares.

export const compose = (position, rotation = [0, 0, 0], scale = 1) => new THREE.Matrix4().compose(new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), Array.isArray(scale) ? new THREE.Vector3(...scale) : new THREE.Vector3(scale, scale, scale))

export function tinted(geometry, colour, matrix) {
    const part = geometry.index ? geometry.toNonIndexed() : geometry.clone()
    if (matrix) part.applyMatrix4(matrix)
    const tone = new THREE.Color(colour)
    const count = part.getAttribute('position').count
    if (!part.getAttribute('uv')) part.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2))
    part.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => tone.toArray()).flat(), 3))
    geometry.dispose()
    return part
}

export const merged = parts => {
    const all = mergeGeometries(parts, false)
    parts.forEach(part => part.dispose())
    all.computeBoundingSphere()
    return all
}

// The same length of garland at each of `places`, as one geometry.
export function copied(entries) {
    const total = entries.reduce((sum, [geometry, places]) => sum + geometry.getAttribute('position').count * places.length, 0)
    const all = new THREE.BufferGeometry()
    const [position, normal, uv, color] = [3, 3, 2, 3].map(size => new Float32Array(total * size))
    const point = new THREE.Vector3()
    const turn = new THREE.Matrix3()
    let at = 0
    for (const [geometry, places] of entries) {
        const from = { position: geometry.getAttribute('position'), normal: geometry.getAttribute('normal'), uv: geometry.getAttribute('uv').array, color: geometry.getAttribute('color').array }
        const count = from.position.count
        for (const place of places) {
            turn.getNormalMatrix(place)
            for (let index = 0; index < count; index += 1) {
                point.fromBufferAttribute(from.position, index).applyMatrix4(place).toArray(position, (at + index) * 3)
                point.fromBufferAttribute(from.normal, index).applyMatrix3(turn).normalize().toArray(normal, (at + index) * 3)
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
    all.computeBoundingSphere()
    return all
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

// Sprigs laid along a line of points, each turned a little further round it.
export function evergreen(into, points, random, { size = 0.3, each = 0.1, outward = null, segments = 2, tones = null } = {}) {
    const [along, out, side, at] = Array.from({ length: 4 }, () => new THREE.Vector3())
    const basis = new THREE.Matrix4()
    const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)))
    const count = Math.round(curve.getLength() / each)
    for (let index = 0; index <= count; index += 1) {
        const t = index / count
        curve.getPointAt(t, at)
        curve.getTangentAt(t, along)
        for (let sprig = 0; sprig < 3; sprig += 1) {
            const card = new THREE.PlaneGeometry(size * (0.85 + random() * 0.4), size * 0.72, segments, 1).translate(size * 0.35, 0, 0)
            const uv = card.getAttribute('uv')
            for (let corner = 0; corner < uv.count; corner += 1) uv.setY(corner, 0.14 + uv.getY(corner) * 0.84)
            const turn = sprig * 2.1 + index * 0.9 + random() * 0.6
            side.crossVectors(along, outward ?? out.set(0, 0, -1)).normalize()
            const face = (outward ?? out.set(0, 0, -1)).clone().multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn))
            if (face.dot(outward ?? out) < -0.35) face.multiplyScalar(-1)
            const way = along.clone().multiplyScalar(index % 2 ? 1 : -1).addScaledVector(face, 0.55).normalize()
            const flat = new THREE.Vector3().crossVectors(face, way).normalize()
            basis.makeBasis(way, flat, new THREE.Vector3().crossVectors(way, flat))
            const shade = 0.75 + random() * 0.5
            const tone = tones ? new THREE.Color(...tones[Math.floor(random() * tones.length)]).multiplyScalar(shade) : new THREE.Color(shade, shade, shade)
            into.push(tinted(card, tone, basis.setPosition(at)))
        }
    }
    return curve
}

export const RED = '#a3161c'
export const GOLD = '#e0a93c'
export function bow(into, [x, y, z], size, turn = 0, colour = RED, [round, along] = [6, 16]) {
    const place = matrix => compose([x, y, z], [0, turn, 0], size).multiply(matrix)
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
const LOOKS = {
    festive: { map: () => boughTexture(false), color: [1.9, 2.15, 1.7], ribbon: RED, berries: [RED, GOLD, RED, '#e9e2d2'], lights: true, size: 0.3 },
    autumn: { map: leafClumpTexture, color: [1, 1, 1], ribbon: '#8c4a16', berries: ['#c8501a', '#e09a2c', '#7a1c14'], size: 0.34,
        tones: [[9, 1.5, 0.5], [7, 0.8, 0.4], [9.5, 3, 0.7], [5, 1.2, 0.6]] },
    // (Apple blossom: the same painted leaves, most of them turned to petals.)
    spring: { map: leafClumpTexture, color: [1, 1, 1], ribbon: '#f0e2c4', berries: [], size: 0.34,
        tones: [[24, 4.6, 30], [30, 8.5, 44], [17, 2.4, 19], [28, 7, 38], [1.9, 2.3, 1.5]] },
}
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
const berried = (curve, random, trim, { berries }, out, each = 0.42) => {
    const count = berries.length ? Math.round(curve.getLength() / each) : 0
    for (let index = 0; index < count; index += 1) {
        const at = curve.getPointAt((index + 0.5) / count)
        trim.push(tinted(new THREE.SphereGeometry(0.05 + random() * 0.018, 7, 5), berries[index % berries.length], compose([at.x + (random() - 0.5) * 0.1, at.y - 0.06, at.z + out * 0.12])))
    }
}

// Lengths of garland, facing +z with the wall at z = 0: a swag a metre wide
// (stretched to fit), an arch's worth, and a wreath a metre across.
// (There are a hundred bows down the hall: fewer sides than the lobby's.)
const LEAN = [4, 9]
const lengths = new Map()
export function garlandLengths(look) {
    if (lengths.has(look)) return lengths.get(look)
    const random = seeded(412)
    const style = LOOKS[look]
    const outward = new THREE.Vector3(0, 0, 1)
    const piece = make => {
        const [green, trim, lights] = [[], [], []]
        make(green, trim, lights)
        return { green: merged(green), trim: trim.length ? merged(trim) : null, lights: style.lights ? lights : [] }
    }
    const long = { size: style.size, segments: 1, tones: style.tones, outward }
    const made = {
        swag: piece((green, trim, lights) => {
            const line = Array.from({ length: 9 }, (_, step) => [(step / 8 - 0.5) * SWAG.width, -SWAG.sag * Math.sin(Math.PI * step / 8), 0.06])
            const curve = evergreen(green, line, random, { ...long, each: 0.105 })
            berried(curve, random, trim, style, 1)
            strung(curve, random, lights, 0.075, 1)
        }),
        knot: piece((green, trim, lights) => {
            evergreen(green, [[0, 0.02, 0.06], [0.01, -0.3, 0.07], [0, -0.62, 0.06]], random, { ...long, each: 0.1 })
            bow(trim, [0, 0, 0.2], 0.17, 0, style.ribbon, LEAN)
            for (let index = 0; index < 8; index += 1) lights.push((random() - 0.5) * 0.14, -0.1 - index * 0.07, 0.17)
        }),
        arch: piece((green, trim, lights) => {
            const [rx, ry] = ARCH.reach
            const line = [[-rx - 0.03, ARCH.foot, 0], ...Array.from({ length: 17 }, (_, step) => {
                const angle = Math.PI * (1 - step / 16)
                return [Math.cos(angle) * rx, ARCH.spring + Math.sin(angle) * ry, 0]
            }), [rx + 0.03, ARCH.foot, 0]]
            const curve = evergreen(green, line, random, { ...long, size: style.size * 1.05, each: 0.095 })
            berried(curve, random, trim, style, 1, 0.36)
            strung(curve, random, lights, 0.075, 1)
            for (const side of [-1, 1]) bow(trim, [side * rx, ARCH.spring + 0.02, 0.17], 0.18, 0, style.ribbon, LEAN)
        }),
        wreath: piece((green, trim, lights) => {
            const ring = Array.from({ length: 17 }, (_, step) => [Math.cos(step / 16 * Math.PI * 2) * 0.38, Math.sin(step / 16 * Math.PI * 2) * 0.38, 0.05])
            const curve = evergreen(green, ring, random, { ...long, size: 0.27, each: 0.055 })
            berried(curve, random, trim, style, 1, 0.16)
            strung(curve, random, lights, 0.06, 1)
            bow(trim, [0, -0.4, 0.18], 0.17, 0, style.ribbon)
        }),
    }
    lengths.set(look, made)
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

// Everything hung at `places` ({ swag, knot, arch, wreath }: matrices), a geometry a draw.
export function hangGarlands(look, places) {
    const made = garlandLengths(look)
    const each = part => Object.entries(places).filter(([name, list]) => list.length && made[name][part]).map(([name, list]) => [made[name][part], list])
    return { green: copied(each('green')), trim: copied(each('trim')), glow: copiedPoints(each('lights')) }
}
