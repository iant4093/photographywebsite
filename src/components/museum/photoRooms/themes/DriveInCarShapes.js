import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { box, partsBuilder, roundedBox } from './DriveInRooftopParts'
import { SEASON } from './forestSeasons'
import { prebuilt } from './roomPrebuild'

// The Starlight's 1950s cars, modelled in three styles: a finned sedan with a
// two-tone flash, a timber-sided wagon and an open convertible. Each style is
// a handful of shapes, one per finish, in the car's own frame: x across,
// z toward the tail, y up from the ground. Lengths along the car are written
// as `sx`, from the tail (0) to the nose (4.62): z = 2.31 - sx.
//
// The cabin is a real one: the shell is cut open at the belt line, with a tub
// of door cards and floor below it, benches, a dash and a wheel, so what
// shows through the glass has depth.

const { clamp, lerp, smoothstep: ease } = THREE.MathUtils
const zOf = sx => 2.31 - sx

export const CAR_STYLES = ['sedan', 'wagon', 'convertible']
export const WHEEL = { y: 0.385, x: 0.84, front: zOf(3.72), rear: zOf(0.92) }
const FINS = { sedan: 1.0, wagon: 0.94, convertible: 1.04 }
const HOUSES = {
    sedan: { rearBase: 1.15, rearRoof: 2.05, frontRoof: 3.0, frontBase: 3.55, rearRake: 0.3 },
    wagon: { rearBase: 0.12, rearRoof: 0.22, frontRoof: 3.0, frontBase: 3.55, rearRake: 0.02 },
}
const BELT = 0.98
const HEAD = 1.41
// Where the shell is open over the cabin, and half the opening's width.
const CABINS = { sedan: [1.3, 3.4], wagon: [0.24, 3.4], convertible: [1.12, 3.38] }
const OPENING = 0.745
export const FLOOR = 0.42

// ---------------------------------------------------------------- the body

// The side view of the body, up to the belt line.
function bodyProfile(fin) {
    const shape = new THREE.Shape()
    shape.moveTo(0, 0.38)
    shape.lineTo(0.04, 0.84)
    shape.lineTo(0.16, fin) // tail fin tip
    shape.quadraticCurveTo(0.5, 0.94, 1.0, 0.93)
    shape.lineTo(3.55, 0.94)
    shape.quadraticCurveTo(4.0, 0.93, 4.35, 0.86)
    shape.quadraticCurveTo(4.62, 0.82, 4.62, 0.62)
    shape.lineTo(4.58, 0.38)
    shape.lineTo(0, 0.38)
    return shape
}

// The body's top edge at a point along its length (the outline's highest crossing).
function profileTop(points, sx) {
    let top = 0
    for (let index = 1; index < points.length; index += 1) {
        const a = points[index - 1]
        const b = points[index]
        if ((a.x - sx) * (b.x - sx) > 0 || a.x === b.x) continue
        top = Math.max(top, a.y + (b.y - a.y) * (sx - a.x) / (b.x - a.x))
    }
    return top
}

// The shell, lofted from cross-sections along the car: flanks that swell to a
// waist and tuck in above it, arches cut over the wheels, a nose drawn in to
// the grille, a crowned hood with a raised centre, and fins standing at the
// edges of a lower deck.
const SHELL = { from: -0.09, to: 4.71, half: 0.932, sill: 0.36, arch: 0.43, wheels: [0.92, 3.72] }
const shells = new Map()
export function carShell(style) {
    if (shells.has(style)) return shells.get(style)
    const fin = FINS[style]
    const outline = bodyProfile(fin).getPoints(48)
    // The outline is a run of short straights: averaged along a hand's width, no facet shows in the paint.
    const TAPS = [-2, -1, 0, 1, 2]
    const edge = x => TAPS.reduce((sum, tap) => sum + profileTop(outline, clamp(x + tap * 0.035, 0.05, 4.61)), 0) / TAPS.length + 0.085
    const half = x => SHELL.half * (1 - 0.15 * ease(x, 4.05, SHELL.to) ** 2 - 0.06 * (1 - ease(x, SHELL.from, 0.55)) ** 2)
    // Down the middle: the boot lid below the fins, level at the cabin, the hood's low ridge.
    const middle = x => edge(x) - (fin - 0.86) * 0.62 * (1 - ease(x, 0.35, 1.25)) + 0.032 * ease(x, 3.5, 3.85) * (1 - ease(x, 4.2, 4.62))
    const top = (x, across) => {
        const e = Math.min(1, Math.abs(across) / half(x))
        const ridge = 0.02 * ease(x, 3.5, 3.85) * (1 - ease(x, 4.25, 4.6)) * (1 - ease(Math.abs(Math.abs(across) - 0.3), 0.02, 0.07))
        return lerp(middle(x), edge(x), ease(e, 0.6, 0.93)) + 0.022 * (1 - e * e) + ridge
    }
    const low = x => Math.max(SHELL.sill, ...SHELL.wheels.map(at => (Math.abs(x - at) < SHELL.arch ? SHELL.sill + Math.sqrt(SHELL.arch ** 2 - (x - at) ** 2) : 0)))
    const flank = (x, y) => {
        const t = clamp((y - 0.36) / Math.max(0.1, edge(x) - 0.36), 0, 1)
        const waist = t < 0.55 ? 1 - 0.05 * ((0.55 - t) / 0.55) ** 2 : 1 - 0.075 * ((t - 0.55) / 0.45) ** 2.4
        // The arches flare a little round the wheels.
        const flare = Math.max(...SHELL.wheels.map(at => 0.02 * (1 - ease(Math.abs(Math.hypot(x - at, y - 0.36) - 0.45), 0, 0.1))))
        return half(x) * waist + flare
    }
    const shell = { edge, half, top, low, flank }
    shells.set(style, shell)
    return shell
}

function shellGeometry(style) {
    const { edge, top, low, flank } = carShell(style)
    const [cabinRear, cabinFront] = CABINS[style]
    // Closer stations round the arches, where the lower edge turns fast, and one at either end of the cabin.
    const stations = Array.from({ length: 28 }, (_, index) => SHELL.from + (SHELL.to - SHELL.from) * index / 27)
    for (const at of SHELL.wheels) for (let step = 0; step <= 12; step += 1) stations.push(at - SHELL.arch * Math.cos(step / 12 * Math.PI) * 0.9995)
    stations.push(cabinRear, cabinFront)
    stations.sort((a, b) => a - b)
    const rows = 8
    const shares = [0.93, 0.86, 0.76, 0.62, 0.46, 0.36, 0.3, 0.24, 0.12, 0]
    const section = x => {
        const points = []
        const from = low(x)
        const shoulder = edge(x) - 0.05
        for (let row = 0; row <= rows; row += 1) {
            const y = from + (shoulder - from) * row / rows
            points.push([flank(x, y), y])
        }
        const reach = flank(x, shoulder)
        shares.forEach((share, index) => {
            // One line of points runs dead straight along the cabin's edge.
            const across = index === 1 ? Math.min(reach * 0.88, OPENING) : reach * share
            points.push([across, top(x, across)])
        })
        return points
    }
    const sections = stations.map(section)
    const count = sections[0].length
    const width = count * 2 - 1
    const position = []
    const index = []
    sections.forEach((points, station) => {
        const z = zOf(stations[station])
        for (let k = 0; k < width; k += 1) {
            const [x, y] = points[k < count ? k : width - 1 - k]
            position.push(k < count ? -x : x, y, z)
        }
    })
    const inner = rows + 2
    for (let station = 0; station < stations.length - 1; station += 1) {
        const open = stations[station] >= cabinRear - 1e-6 && stations[station + 1] <= cabinFront + 1e-6
        for (let k = 0; k < width - 1; k += 1) {
            if (open && k >= inner && k < width - 1 - inner) continue
            const a = station * width + k
            index.push(a, a + 1, a + width, a + 1, a + width + 1, a + width)
        }
    }
    const shell = new THREE.BufferGeometry()
    shell.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    shell.setIndex(index)
    shell.computeVertexNormals()
    // The stations bunch up round the arches: even their normals out along the car, so highlights run clean down the flank.
    const normal = shell.getAttribute('normal')
    const mean = new THREE.Vector3()
    const near = new THREE.Vector3()
    for (let pass = 0; pass < 3; pass += 1) {
        const before = normal.clone()
        for (let station = 1; station < stations.length - 1; station += 1) for (let k = 0; k < width; k += 1) {
            const at = station * width + k
            mean.fromBufferAttribute(before, at)
            for (const other of [at - width, at + width]) mean.add(near.fromBufferAttribute(before, other))
            normal.setXYZ(at, ...mean.normalize().toArray())
        }
    }
    // The flat of the tail and the nose, closed with fans of their own.
    const cap = (station, facing) => {
        const points = sections[station]
        const z = zOf(stations[station])
        const ring = Array.from({ length: width }, (_, k) => {
            const [x, y] = points[k < count ? k : width - 1 - k]
            return [k < count ? -x : x, y, z]
        })
        const heart = [0, (ring[0][1] + ring[count - 1][1]) / 2, z]
        const corners = []
        for (let k = 0; k < width; k += 1) {
            const next = ring[(k + 1) % width]
            corners.push(...(facing > 0 ? [heart, next, ring[k]] : [heart, ring[k], next]).flat())
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3))
        geometry.computeVertexNormals()
        return geometry
    }
    const merged = mergeGeometries([shell.toNonIndexed(), cap(0, 1), cap(stations.length - 1, -1)])
    shell.dispose()
    return merged
}

// ----------------------------------------------------------- shape helpers

// Flat faces, each turned to face `toward`.
function facets() {
    const position = []
    const uv = []
    const [ab, ac, normal, out] = Array.from({ length: 4 }, () => new THREE.Vector3())
    const api = {
        quad(a, b, c, d, toward) {
            ab.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
            ac.set(c[0] - a[0], c[1] - a[1], c[2] - a[2])
            const flip = normal.crossVectors(ab, ac).dot(out.set(...toward)) < 0
            const [p, q] = flip ? [d, b] : [b, d]
            for (const corner of [a, p, c, a, c, q]) {
                position.push(...corner)
                uv.push(corner[2], corner[1])
            }
            return api
        },
        build() {
            const geometry = new THREE.BufferGeometry()
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
            geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
            geometry.computeVertexNormals()
            return geometry
        },
    }
    return api
}

// A smooth sheet from a grid of points, `at(u, v)`, facing `toward` in the middle.
function sheet(columns, rows, at, toward) {
    const position = []
    const uv = []
    const index = []
    for (let row = 0; row <= rows; row += 1) for (let column = 0; column <= columns; column += 1) {
        const point = at(column / columns, row / rows)
        position.push(...point)
        uv.push(point[2], point[1])
    }
    const wide = columns + 1
    for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
        const a = row * wide + column
        index.push(a, a + 1, a + wide, a + 1, a + wide + 1, a + wide)
    }
    const build = () => {
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
        geometry.setIndex(index)
        geometry.computeVertexNormals()
        return geometry
    }
    const geometry = build()
    const middle = Math.floor(rows / 2) * wide + Math.floor(columns / 2)
    const normal = new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('normal'), middle)
    if (normal.dot(new THREE.Vector3(...toward)) >= 0) return geometry
    for (let at_ = 0; at_ < index.length; at_ += 3) [index[at_ + 1], index[at_ + 2]] = [index[at_ + 2], index[at_ + 1]]
    geometry.dispose()
    return build()
}

const pipe = (points, radius, segments = points.length + 2, radial = 4, closed = false) => new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)), closed, 'catmullrom', 0.3), segments, radius, radial, closed)

// A band laid on the flank between two lines (`low` and `high`, heights along
// the car), standing `out` proud of the paint.
function band(shell, side, from, to, low, high, out, steps = 26, rows = 2) {
    return sheet(steps, rows, (u, v) => {
        const sx = lerp(from, to, u)
        const y = lerp(low(sx), high(sx), v)
        return [side * (shell.flank(sx, y) + out), y, zOf(sx)]
    }, [side, 0, 0])
}
// A bright moulding along a line on the flank.
const moulding = (shell, side, from, to, line, radius = 0.013, steps = 16) => pipe(Array.from({ length: steps + 1 }, (_, step) => {
    const sx = lerp(from, to, step / steps)
    return [side * (shell.flank(sx, line(sx)) + 0.01), line(sx), zOf(sx)]
}), radius, steps)

// ---------------------------------------------------------- the glass house

// From the rear window's foot (rearBase) up to the roof (rearRoof..frontRoof),
// down the windscreen to the cowl (frontBase).
function greenhouse({ rearBase, rearRoof, frontRoof, frontBase, rearRake }) {
    const shape = new THREE.Shape()
    shape.moveTo(rearBase, BELT)
    shape.quadraticCurveTo(rearBase + rearRake, HEAD - 0.01, rearRoof, HEAD + 0.01)
    shape.lineTo(frontRoof, HEAD + 0.01)
    shape.quadraticCurveTo(frontRoof + 0.36, HEAD - 0.02, frontBase, BELT)
    shape.lineTo(rearBase, BELT)
    return shape
}
function glassGeometry(house) {
    const shape = greenhouse(house)
    const solid = new THREE.ExtrudeGeometry(shape, { depth: 1.46, bevelEnabled: true, curveSegments: 10, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 2 })
    solid.translate(-2.31, 0, -0.73).rotateY(Math.PI / 2)
    const flat = solid.index ? solid.toNonIndexed() : solid
    // Panes only: no lid under the roof, and no sheet across the cabin at the belt.
    const [position, normal, uv] = ['position', 'normal', 'uv'].map(name => flat.getAttribute(name))
    const kept = []
    for (let at = 0; at < position.count; at += 3) {
        const y = [0, 1, 2].map(corner => position.getY(at + corner))
        if (Math.min(...y) > HEAD - 0.012 || Math.max(...y) < BELT + 0.004) continue
        kept.push(at, at + 1, at + 2)
    }
    const result = new THREE.BufferGeometry()
    for (const [name, attribute, size] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2]]) {
        result.setAttribute(name, new THREE.Float32BufferAttribute(kept.flatMap(at => Array.from({ length: size }, (_, axis) => attribute.getComponent(at, axis))), size))
    }
    solid.dispose()
    return result
}

// The roof's height over the cabin: crowned across, rolled down at its edges and ends.
export const ROOF_HALF = 0.79
export function roofTop(style, x, z) {
    const house = HOUSES[style]
    const [rear, front] = [house.rearRoof - 0.1, house.frontRoof + 0.13]
    const along = clamp((2.31 - z - rear) / (front - rear), 0, 1) * 2 - 1
    const across = Math.min(1, Math.abs(x) / ROOF_HALF)
    const ribs = style === 'wagon' ? 0.006 * Math.cos(x * 28) * (1 - ease(across, 0.6, 0.85)) * (1 - ease(Math.abs(along), 0.7, 0.9)) : 0
    return HEAD - 0.012 + 0.1 * (1 - across ** 3.2) ** 0.7 * (1 - Math.abs(along) ** 9) ** 0.75 + 0.012 * (1 - along * along) + ribs
}
function roofGeometry(style) {
    const house = HOUSES[style]
    const [rear, front] = [house.rearRoof - 0.1, house.frontRoof + 0.13]
    // Points crowd toward the rolled edges.
    const crowd = t => Math.sin((t - 0.5) * Math.PI) * 0.5 + 0.5
    return sheet(16, 14, (u, v) => {
        const x = (crowd(u) * 2 - 1) * ROOF_HALF
        const z = zOf(lerp(rear, front, crowd(v)))
        return [x, roofTop(style, x, z), z]
    }, [0, 1, 0])
}

// ------------------------------------------------------------- the interior

// Door cards, floor and the walls fore and aft: a tub hung from the opening's edge.
function tub(style) {
    const { top } = carShell(style)
    const [rear, front] = CABINS[style]
    const faces = facets()
    const steps = 8
    // The wagon's load bed stands higher, over the back axle.
    const deck = sx => (style === 'wagon' && sx < 1.36 ? 0.84 : FLOOR)
    for (let step = 0; step < steps; step += 1) {
        const [a, b] = [lerp(rear, front, step / steps), lerp(rear, front, (step + 1) / steps)]
        for (const side of [-1, 1]) {
            faces.quad([side * OPENING, top(a, OPENING) + 0.001, zOf(a)], [side * OPENING, top(b, OPENING) + 0.001, zOf(b)],
                [side * 0.715, FLOOR, zOf(b)], [side * 0.715, FLOOR, zOf(a)], [-side, 0, 0])
        }
    }
    faces.quad([-0.72, FLOOR, zOf(rear)], [0.72, FLOOR, zOf(rear)], [0.72, FLOOR, zOf(front)], [-0.72, FLOOR, zOf(front)], [0, 1, 0])
    for (const [sx, facing] of [[rear, -1], [front, 1]]) for (let step = 0; step < 6; step += 1) {
        const [a, b] = [lerp(-OPENING, OPENING, step / 6), lerp(-OPENING, OPENING, (step + 1) / 6)]
        faces.quad([a, top(sx, a) + 0.001, zOf(sx)], [b, top(sx, b) + 0.001, zOf(sx)], [b, FLOOR, zOf(sx)], [a, FLOOR, zOf(sx)], [0, 0, facing])
    }
    if (style === 'wagon') {
        faces.quad([-0.72, deck(1), zOf(rear)], [0.72, deck(1), zOf(rear)], [0.72, deck(1), zOf(1.36)], [-0.72, deck(1), zOf(1.36)], [0, 1, 0])
        faces.quad([-0.72, deck(1), zOf(1.36)], [0.72, deck(1), zOf(1.36)], [0.72, FLOOR, zOf(1.36)], [-0.72, FLOOR, zOf(1.36)], [0, 0, -1])
    }
    return faces.build()
}

// Where the benches stand (z of the cushion's middle), and where folks sit on them.
export const BENCHES = [-0.12, 0.72]
export const SEATS = [[-0.36, -0.1], [0.36, -0.1], [-0.36, 0.74], [0.36, 0.74]]
// A bench in tuck-and-roll vinyl: upright rolls, the outer ones and a band
// down the middle in the main colour, the rest in the second, piped on top.
function bench(add, z) {
    const wide = 1.36
    const roll = u => 0.022 * Math.abs(Math.sin(u * Math.PI * 9)) ** 0.6
    for (const [key, from, to] of [['main', 0, 1 / 9], ['second', 1 / 9, 4 / 9], ['main', 4 / 9, 5 / 9], ['second', 5 / 9, 8 / 9], ['main', 8 / 9, 1]]) {
        const columns = Math.round((to - from) * 9) * 4
        add.add(key, sheet(columns, 4, (t, v) => {
            const u = lerp(from, to, t)
            // Over the cushion from its front edge, then up the back.
            const [py, pz] = [[0.6, -0.27], [0.735, -0.25], [0.725, 0.17], [0.92, 0.215], [1.12, 0.25]][Math.round(v * 4)]
            return [(u - 0.5) * wide, py + (v < 0.6 ? roll(u) : 0), z + pz - (v > 0.4 ? roll(u) : 0)]
        }, [0, 0.6, -1]))
    }
    add.add('main', roundedBox(1.38, 0.08, 0.17, 0.035), [0, 1.13, z + 0.31], [0.16, 0, 0])
    add.add('main', box(1.37, 0.6, 0.1), [0, 0.82, z + 0.31], [0.13, 0, 0])
    add.add('main', box(1.34, 0.24, 0.42), [0, 0.52, z - 0.02])
}

// Dash, wheel and column, pedals' shade, mirror and sun visors.
function cockpit(add, style) {
    const z = zOf(3.36)
    add.add('body', roundedBox(1.46, 0.15, 0.2, 0.05, 2), [0, 0.91, z + 0.09])
    add.add('main', roundedBox(1.47, 0.05, 0.27, 0.024, 2), [0, 1.0, z + 0.08])
    add.add('chrome', box(1.4, 0.022, 0.012), [0, 0.875, z + 0.193])
    // The instrument hood over its dial, the radio with two knobs, the glovebox latch.
    add.add('main', new THREE.CylinderGeometry(0.15, 0.15, 0.1, 18, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), [-0.37, 0.965, z + 0.17])
    add.add('dark', new THREE.CircleGeometry(0.125, 20, 0, Math.PI), [-0.37, 0.93, z + 0.2205])
    add.add('dial', new THREE.RingGeometry(0.082, 0.098, 20, 1, 0.25, Math.PI - 0.5), [-0.37, 0.935, z + 0.223])
    add.add('dial', box(0.012, 0.075, 0.003), [-0.35, 0.965, z + 0.223], [0, 0, -0.5])
    add.add('dark', box(0.24, 0.07, 0.01), [0.04, 0.92, z + 0.192])
    add.add('dial', box(0.15, 0.018, 0.004), [0.04, 0.93, z + 0.198])
    for (const side of [-1, 1]) add.add('chrome', new THREE.CylinderGeometry(0.015, 0.018, 0.025, 10), [0.04 + side * 0.15, 0.92, z + 0.2], [Math.PI / 2, 0, 0])
    add.add('chrome', box(0.05, 0.02, 0.01), [0.5, 0.95, z + 0.195])
    // The wheel: a thin rim, two spokes, a horn ring and its bright boss.
    const tilt = [-0.62, 0, 0]
    const hub = [-0.37, 1.0, z + 0.45]
    add.add('second', new THREE.TorusGeometry(0.182, 0.0125, 5, 24), hub, tilt)
    add.add('chrome', new THREE.TorusGeometry(0.105, 0.005, 3, 14, Math.PI * 1.1), hub, [tilt[0], 0, Math.PI * 0.95])
    add.add('second', box(0.35, 0.02, 0.014), hub, tilt)
    add.add('chrome', new THREE.SphereGeometry(0.032, 10, 8), hub, [0, 0, 0], [1, 1, 0.8])
    add.add('dark', new THREE.CylinderGeometry(0.02, 0.028, 0.34, 8), [-0.37, 0.89, z + 0.3], [Math.PI / 2 - 0.62, 0, 0])
    // The mirror on its stalk.
    if (style !== 'convertible') add.add('dark', roundedBox(0.22, 0.06, 0.025, 0.01), [0, 1.33, z + 0.24], [0.2, 0, 0])
    else add.add('chrome', roundedBox(0.2, 0.055, 0.025, 0.01), [0, 1.24, z + 0.2], [0.2, 0, 0])
}

// Door cards: a pleated panel in the second colour, a bright strip, an armrest, a window winder.
function doorCards(add, style) {
    const spans = style === 'convertible' ? [[1.75, 3.2]] : [[1.5, 2.15], [2.3, 3.2]]
    for (const side of [-1, 1]) for (const [from, to] of spans) {
        const [z, length] = [zOf((from + to) / 2), to - from]
        const lean = side * -0.045
        add.add('second', box(0.02, 0.2, length - 0.08), [side * 0.722, 0.72, z], [0, 0, lean])
        add.add('chrome', box(0.014, 0.014, length - 0.04), [side * 0.722, 0.84, z], [0, 0, lean])
        add.add('main', roundedBox(0.07, 0.05, 0.34, 0.022), [side * 0.69, 0.8, z + 0.1])
        add.add('chrome', new THREE.CylinderGeometry(0.008, 0.008, 0.09, 6), [side * 0.7, 0.74, z - length * 0.32], [0.9, 0, 0])
    }
}

// ----------------------------------------------------------------- the trim

const DOORS = { sedan: [1.38, 2.2, 3.25], wagon: [1.38, 2.2, 3.25], convertible: [1.6, 3.25] }

// The painted flash down each side, tapering to a dart at the front; its
// edges follow the bodywork over the wheel arch.
const FLASH = {
    sedan: { from: 0.06, to: 3.42, high: sx => 0.9 - 0.045 * sx, low: sx => 0.56 + 0.19 * ease(sx, 1.2, 3.42) ** 1.6 },
    convertible: { from: 1.42, to: 4.32, high: sx => 0.62 + 0.17 * ease(sx, 1.42, 4.3), low: sx => 0.62 - 0.17 * Math.sin(Math.PI * clamp((sx - 1.42) / 2.9, 0, 1)) ** 0.6 + 0.17 * ease(sx, 1.42, 4.3) },
}
const above = (shell, line, gap = 0.035) => sx => Math.max(line(sx), shell.low(sx) + gap)

function buildStyle(style) {
    const add = partsBuilder()
    const shell = carShell(style)
    const house = HOUSES[style]
    add.add('body', shellGeometry(style))
    // The dark of the arches and the floor pan, clear of the cabin.
    const [cabinRear] = CABINS[style]
    const boot = style === 'wagon' ? [0.1, 1.36, 0.83] : [0.02, cabinRear - 0.02, 0.86]
    add.add('dark', new THREE.BoxGeometry(1.36, 0.13, 4.5), [0, 0.335, 0])
    add.add('dark', new THREE.BoxGeometry(1.36, boot[2] - 0.3, boot[1] - boot[0]), [0, (boot[2] + 0.3) / 2, zOf((boot[0] + boot[1]) / 2)])
    add.add('dark', new THREE.BoxGeometry(1.36, 0.56, 1.14), [0, 0.58, zOf(3.99)])
    // (The arches cut a little into the cabin's length: boxed in, or the door cards' backs would show.)
    for (const side of [-1, 1]) for (const [from, to] of [[3.2, 3.45], [1.2, 1.42]]) add.add('dark', box(0.012, 0.5, to - from), [side * 0.752, 0.62, zOf((from + to) / 2)])

    // Inside.
    add.add('main', tub(style))
    for (const z of BENCHES) bench(add, z)
    cockpit(add, style)
    doorCards(add, style)

    if (house) {
        add.add('glass', glassGeometry(house))
        add.add('roof', roofGeometry(style))
        // The headlining, a finger under the skin.
        add.add('second', new THREE.PlaneGeometry(1.5, house.frontRoof - house.rearRoof + 0.02).rotateX(Math.PI / 2), [0, HEAD - 0.014, zOf((house.rearRoof + house.frontRoof) / 2)])
        for (const side of [-1, 1]) {
            const x = side * 0.752
            // Windscreen pillars curve with the glass; the slim post between the doors.
            const front = Array.from({ length: 7 }, (_, step) => {
                const t = step / 6
                return [x, (1 - t) ** 2 * (HEAD + 0.01) + 2 * (1 - t) * t * (HEAD - 0.02) + t * t * (BELT - 0.03),
                    zOf((1 - t) ** 2 * house.frontRoof + 2 * (1 - t) * t * (house.frontRoof + 0.36) + t * t * (house.frontBase + 0.01))]
            })
            add.add('roof', pipe(front, 0.03, 9, 6))
            add.add('roof', box(0.045, HEAD - BELT + 0.08, 0.075), [x, (HEAD + BELT) / 2 - 0.02, zOf(2.2)])
            // The vent window's bright bar, and the drip rail along the roof.
            add.add('chrome', pipe([[side * 0.766, BELT - 0.01, zOf(2.98)], [side * 0.766, HEAD - 0.02, zOf(2.86)]], 0.009, 2, 5))
            add.add('chrome', pipe([house.rearRoof - 0.06, house.rearRoof + 0.2, (house.rearRoof + house.frontRoof) / 2, house.frontRoof, house.frontRoof + 0.12]
                .map(sx => [side * (ROOF_HALF + 0.002), HEAD - 0.012, zOf(sx)]), 0.014, 6, 5))
            // A bright sill the length of the glass.
            add.add('chrome', pipe([house.rearBase + 0.04, 1.4, 2.4, 3.2, house.frontBase - 0.03].filter((sx, at, all) => !at || sx > all[at - 1])
                .map(sx => [side * 0.772, shell.top(sx, 0.772) + 0.012, zOf(sx)]), 0.012, 9, 4))
            // The rear quarter: a broad sweep of roof on the sedan, a plain post on the wagon.
            const quarter = new THREE.Shape()
            if (style === 'sedan') {
                quarter.moveTo(house.rearBase - 0.01, BELT - 0.03)
                quarter.quadraticCurveTo(house.rearBase + house.rearRake, HEAD - 0.01, house.rearRoof, HEAD + 0.01)
                quarter.lineTo(house.rearRoof + 0.16, HEAD + 0.01)
                quarter.quadraticCurveTo(house.rearRoof - 0.12, HEAD - 0.14, house.rearBase + 0.52, BELT - 0.03)
                quarter.lineTo(house.rearBase - 0.01, BELT - 0.03)
            } else {
                quarter.moveTo(house.rearBase - 0.01, BELT - 0.03)
                quarter.lineTo(house.rearRoof - 0.02, HEAD + 0.01)
                quarter.lineTo(house.rearRoof + 0.12, HEAD + 0.01)
                quarter.lineTo(house.rearBase + 0.12, BELT - 0.03)
                quarter.lineTo(house.rearBase - 0.01, BELT - 0.03)
            }
            const panel = new THREE.ExtrudeGeometry(quarter, { depth: 0.036, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1, curveSegments: 10 })
            panel.translate(-2.31, 0, -0.018).rotateY(Math.PI / 2)
            add.add('roof', panel, [x + side * 0.006, 0, 0])
        }
        if (style === 'wagon') {
            add.add('roof', box(0.045, HEAD - BELT + 0.08, 0.07), [0.752, (HEAD + BELT) / 2 - 0.02, zOf(1.34)])
            add.add('roof', roundedBox(0.045, HEAD - BELT + 0.08, 0.07, 0.012), [-0.752, (HEAD + BELT) / 2 - 0.02, zOf(1.34)])
        }
        // Wipers parked across the foot of the windscreen.
        for (const x of [-0.42, 0.22]) add.add('dark', pipe([[x, 1.0, zOf(3.56)], [x + 0.2, 1.035, zOf(3.545)], [x + 0.44, 1.02, zOf(3.55)]], 0.006, 6, 4))
    } else {
        // The open car's wrapped windscreen in its bright frame, and the hood folded behind the seats.
        const screen = (u, v) => {
            const x = (u * 2 - 1) * lerp(0.76, 0.66, v)
            return [x, lerp(0.975, 1.36, v), lerp(-1.2, -0.94, v) + 0.17 * (x / 0.76) ** 4]
        }
        add.add('glass', sheet(12, 3, screen, [0, 0.4, -1]))
        for (const v of [0, 1]) add.add('chrome', pipe(Array.from({ length: 13 }, (_, step) => screen(step / 12, v)), 0.015, 24, 6))
        for (const u of [0, 1]) add.add('chrome', pipe([0, 0.5, 1].map(v => screen(u, v)), 0.017, 6, 6))
        for (let fold = 0; fold < 3; fold += 1) add.add('second', new THREE.CapsuleGeometry(0.062, 1.24, 4, 10).rotateZ(Math.PI / 2), [0, 1.02 + (fold === 1 ? 0.05 : 0), 1.02 + fold * 0.085], [0, 0, 0], [1, 0.8, 1])
        for (const side of [-1, 1]) add.add('chrome', pipe([1.14, 1.7, 2.4, 3.36].map(sx => [side * OPENING, shell.top(sx, OPENING) + 0.012, zOf(sx)]), 0.012, 9, 4))
    }

    // Shut lines: door gaps down each flank, the lids' outlines along the curved top.
    for (const side of [-1, 1]) for (const sx of DOORS[style]) {
        const high = shell.edge(sx) - 0.06
        const points = Array.from({ length: 7 }, (_, step) => {
            const y = lerp(0.4, high, step / 6)
            return [side * (shell.flank(sx, y) + 0.0005), y, zOf(sx)]
        })
        add.add('seam', pipe([...points, [side * (OPENING + 0.02), shell.top(sx, OPENING) + 0.001, zOf(sx)]], 0.0045, 7, 3))
    }
    const lid = (from, to, half) => {
        // Round the outline once, its corners eased, in one continuous line lying on the curve.
        const round = Math.min(0.1, half / 3, (to - from) / 3)
        const [middle, long] = [(from + to) / 2, (to - from) / 2]
        const outline = Array.from({ length: 73 }, (_, step) => {
            const angle = step / 72 * Math.PI * 2
            const [c, d] = [Math.cos(angle), Math.sin(angle)]
            // A rounded rectangle, met by a ray from its middle.
            const straight = Math.min(half / Math.max(1e-6, Math.abs(c)), long / Math.max(1e-6, Math.abs(d)))
            let [x, along] = [c * straight, d * straight]
            const [ox, oy] = [Math.abs(x) - (half - round), Math.abs(along) - (long - round)]
            if (ox > 0 && oy > 0) {
                const pull = round / Math.hypot(ox, oy)
                if (pull < 1) [x, along] = [Math.sign(x) * (half - round + ox * pull), Math.sign(along) * (long - round + oy * pull)]
            }
            return [x, shell.top(middle + along, x) + 0.0028, zOf(middle + along)]
        })
        add.add('seam', pipe(outline.slice(0, -1), 0.0045, 96, 3, true))
    }
    if (style !== 'wagon') lid(0.24, style === 'convertible' ? 0.82 : 1.06, 0.66)
    lid(3.62, 4.34, 0.64)

    // The sides: the painted flash with bright edges, or the wagon's timber.
    for (const side of [-1, 1]) {
        if (style === 'wagon') {
            const [from, to] = [0.06, 3.22]
            const high = () => 0.87
            const low = above(shell, () => 0.47, 0.05)
            add.add('timber', band(shell, side, from, to, low, high, 0.012, 44, 3))
            // Pale ash rails and posts framing the panels.
            const post = sx => add.add('ash', pipe(Array.from({ length: 5 }, (_, step) => {
                const y = lerp(low(sx), high(sx), step / 4)
                return [side * (shell.flank(sx, y) + 0.014), y, zOf(sx)]
            }), 0.02, 4, 4))
            add.add('ash', moulding(shell, side, from, to, high, 0.022, 14))
            add.add('ash', moulding(shell, side, from, to, low, 0.022, 24))
            for (const sx of [from, 0.5, 1.36, 2.2, 2.72, to]) post(sx)
        } else {
            const { from, to, high, low } = FLASH[style]
            const under = above(shell, low)
            const over = sx => Math.max(high(sx), under(sx) + 0.004)
            add.add('flash', band(shell, side, from, to, under, over, 0.012, 44, 3))
            add.add('chrome', moulding(shell, side, from, to + 0.02, over, 0.0135, 20))
            add.add('chrome', moulding(shell, side, from, to + 0.02, under, 0.011, 26))
            // The spear runs on alone to the headlamp (or back along the fin).
            if (style === 'sedan') add.add('chrome', moulding(shell, side, to, 4.36, over, 0.0135, 8))
            else add.add('chrome', moulding(shell, side, 0.05, 1.42, sx => lerp(0.92, 0.63, ease(sx, 0.05, 1.42)) + (Math.max(0, shell.low(sx) + 0.035 - lerp(0.92, 0.63, ease(sx, 0.05, 1.42)))), 0.0135, 14))
        }
        // Rocker strip, the arch's bright lip, a strip along the fin's crest, handles.
        add.add('chrome', moulding(shell, side, 1.38, 3.27, () => 0.4, 0.016, 8))
        for (const at of SHELL.wheels) {
            add.add('chrome', pipe(Array.from({ length: 13 }, (_, step) => {
                const angle = Math.PI * (0.02 + 0.96 * step / 12)
                const [sx, y] = [at + Math.cos(angle) * (SHELL.arch + 0.008), SHELL.sill + Math.sin(angle) * (SHELL.arch + 0.008)]
                return [side * (shell.flank(sx, y) + 0.004), y, zOf(sx)]
            }), 0.012, 14, 4))
        }
        const crest = shell.half(0.5) * 0.9
        add.add('chrome', pipe([0.02, 0.16, 0.4, 0.75, 1.1].map(sx => [side * Math.min(crest, shell.half(sx) * 0.9), shell.top(sx, shell.half(sx) * 0.9) + 0.004, zOf(sx)]), 0.012, 8, 4))
        for (const sx of style === 'convertible' ? [1.82] : [1.56, 2.38]) {
            const x = side * (shell.flank(sx, 0.88) + 0.02)
            add.add('chrome', box(0.024, 0.024, 0.15), [x, 0.88, zOf(sx)])
            add.add('chrome', new THREE.SphereGeometry(0.017, 6, 4), [x - side * 0.008, 0.88, zOf(sx) - 0.055])
        }
        // A round mirror on its stalk, on the front wing.
        const [mx, mz] = [side * 0.82, zOf(3.5)]
        add.add('chrome', pipe([[mx, shell.top(3.5, 0.82), mz], [mx + side * 0.06, 1.07, mz], [mx + side * 0.09, 1.1, mz]], 0.009, 6, 5))
        add.add('chrome', new THREE.SphereGeometry(0.07, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2), [mx + side * 0.09, 1.12, mz], [0, 0, 0], [1, 1, 0.7])
        add.add('dark', new THREE.CircleGeometry(0.06, 14), [mx + side * 0.09, 1.12, mz + 0.003])
    }

    // The nose. Headlamps in hooded barrels, well proud of the grille between them.
    for (const side of [-1, 1]) {
        const x = side * 0.65
        add.add('body', new THREE.LatheGeometry([[0.13, 0], [0.146, -0.01], [0.148, -0.08], [0.14, -0.22], [0.105, -0.4], [0.03, -0.56]].map(([r, y]) => new THREE.Vector2(r, y)), 22).rotateX(-Math.PI / 2), [x, 0.775, -2.455])
        // The hood over the lamp.
        add.add('body', new THREE.CylinderGeometry(0.147, 0.15, 0.055, 18, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2), [x, 0.775, -2.472])
        add.add('chrome', new THREE.TorusGeometry(0.127, 0.02, 5, 20), [x, 0.775, -2.462])
        add.add('lens', new THREE.SphereGeometry(0.19, 18, 4, 0, Math.PI * 2, 0, 0.66).rotateX(-Math.PI / 2), [x, 0.775, -2.325])
        add.add('amber', new THREE.SphereGeometry(0.036, 10, 3, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2), [side * 0.7, 0.585, -2.43], [0, 0, 0], [1, 1, 0.6])
        add.add('chrome', new THREE.TorusGeometry(0.038, 0.008, 4, 12), [side * 0.7, 0.585, -2.43])
    }
    add.add('dark', box(1.02, 0.25, 0.05), [0, 0.625, -2.4])
    // A toothy grin: bright bars in a bright surround, bowed forward in the middle.
    const bow = x => -2.44 - 0.035 * (1 - (x / 0.52) ** 2)
    for (const y of [0.545, 0.585, 0.625, 0.665, 0.705]) add.add('chrome', pipe([-0.5, -0.25, 0, 0.25, 0.5].map(x => [x, y, bow(x)]), 0.0095, 6, 4))
    for (let tooth = -4; tooth <= 4; tooth += 1) add.add('chrome', box(0.022, 0.19, 0.03), [tooth * 0.105, 0.625, bow(tooth * 0.105) - 0.004])
    add.add('chrome', pipe([[-0.53, 0.52], [0, 0.5], [0.53, 0.52], [0.545, 0.63], [0.53, 0.745], [0, 0.765], [-0.53, 0.745], [-0.545, 0.63]].map(([x, y]) => [x, y, bow(x) - 0.002]), 0.018, 32, 5, true))
    // Hood: a bright centre strip to a rocket, and the winged V below it.
    add.add('chrome', pipe([3.7, 3.95, 4.2, 4.4].map(sx => [0, shell.top(sx, 0) + 0.004, zOf(sx)]), 0.009, 10, 5))
    add.add('chrome', new THREE.CapsuleGeometry(0.02, 0.2, 2, 8).rotateX(Math.PI / 2), [0, shell.top(4.2, 0) + 0.05, zOf(4.2)], [0.08, 0, 0])
    for (const side of [-1, 1]) add.add('chrome', box(0.11, 0.008, 0.05), [side * 0.055, shell.top(4.14, 0) + 0.052, zOf(4.12)], [0.08, side * -0.5, 0])
    for (const [z, y, size, facing] of [[-2.4, 0.83, 1, -1], [2.405, 0.8, 1.15, 1]]) {
        for (const side of [-1, 1]) add.add('chrome', box(0.16 * size, 0.022, 0.016), [side * 0.066 * size, y + 0.03, z + facing * 0.004], [0, 0, side * 0.55])
        add.add('crest', new THREE.CircleGeometry(0.022 * size, 12), [0, y + 0.055, z + facing * 0.008], [0, facing > 0 ? 0 : Math.PI, 0])
    }

    // The tail. Each fin ends in a stacked lamp in a bright shell; between them, a ribbed panel and the plate.
    const lampY = style === 'wagon' ? 0.78 : 0.84
    for (const side of [-1, 1]) {
        const x = side * 0.76
        add.add('chrome', new THREE.LatheGeometry([[0.098, 0], [0.104, 0.03], [0.088, 0.06], [0.082, 0.05]].map(([r, y]) => new THREE.Vector2(r, y)), 22).rotateX(Math.PI / 2), [x, lampY, 2.385])
        add.add('lamp', new THREE.SphereGeometry(0.084, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), [x, lampY, 2.425], [0, 0, 0], [1, 1, 0.95])
        // Its bulb, hot behind ribbed glass.
        add.add('bulb', new THREE.SphereGeometry(0.05, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), [x, lampY, 2.464], [0, 0, 0], [1, 1, 0.95])
        for (const r of [0.034, 0.066]) add.add('lampRib', new THREE.TorusGeometry(r, 0.0035, 3, 16), [x, lampY, 2.425 + Math.sqrt(0.084 ** 2 - r * r) * 0.95 + (r < 0.05 ? 0.006 : 0.001)])
        add.add('chrome', new THREE.LatheGeometry([[0.05, 0], [0.056, 0.02], [0.046, 0.035]].map(([r, y]) => new THREE.Vector2(r, y)), 18).rotateX(Math.PI / 2), [x, lampY - 0.17, 2.395])
        add.add('lens', new THREE.SphereGeometry(0.046, 12, 3, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), [x, lampY - 0.17, 2.41], [0, 0, 0], [1, 1, 0.5])
        add.add('chrome', new THREE.CylinderGeometry(0.036, 0.036, 0.26, 12, 1, true).rotateX(Math.PI / 2), [side * 0.56, 0.275, 2.33])
        add.add('dark', new THREE.CircleGeometry(0.034, 12), [side * 0.56, 0.275, 2.39])
    }
    if (style === 'wagon') {
        // The tailgate: timber too, with its frame and a bar to lift it by.
        add.add('timber', box(1.18, 0.34, 0.012), [0, 0.72, 2.404])
        for (const y of [0.55, 0.89]) add.add('ash', roundedBox(1.24, 0.035, 0.03, 0.01), [0, y, 2.41])
        for (const x of [-0.6, 0, 0.6]) add.add('ash', roundedBox(0.035, 0.34, 0.03, 0.01), [x, 0.72, 2.41])
        add.add('chrome', new THREE.CylinderGeometry(0.013, 0.013, 0.4, 8).rotateZ(Math.PI / 2), [0, 0.84, 2.445])
    } else {
        add.add('chrome', pipe([[-0.6, 0.57], [0.6, 0.57], [0.6, 0.72], [-0.6, 0.72]].map(([x, y]) => [x, y, 2.408]), 0.011, 28, 4, true))
        add.add('dark', box(1.18, 0.13, 0.01), [0, 0.645, 2.403])
        for (const y of [0.61, 0.645, 0.68]) add.add('chrome', box(1.16, 0.012, 0.012), [0, y, 2.41])
    }
    add.add('chrome', box(0.36, 0.19, 0.02), [0, 0.645, 2.415])

    // Bumpers wrapped round the corners, with bullets in front and uprights behind.
    const wrap = facing => [[-0.99, 1.86], [-0.985, 2.14], [-0.9, 2.36], [-0.6, 2.425], [0, 2.44], [0.6, 2.425], [0.9, 2.36], [0.985, 2.14], [0.99, 1.86]].map(([x, z]) => [x, 0, z * facing])
    for (const facing of [-1, 1]) {
        add.add('chrome', pipe(wrap(facing), 0.052, 22, 7), [0, 0.44, 0], [0, 0, 0], [1, 1.5, 1])
        add.add('chrome', pipe(wrap(facing), 0.02, 22, 4), [0, 0.505, facing * 0.03])
        for (const x of [-0.42, 0.42]) {
            if (facing < 0) add.add('chrome', new THREE.LatheGeometry([[0.085, 0], [0.083, 0.03], [0.062, 0.075], [0.03, 0.105], [0.0001, 0.115]].map(([r, y]) => new THREE.Vector2(r, y)), 18).rotateX(-Math.PI / 2), [x, 0.475, -2.44])
            else add.add('chrome', roundedBox(0.075, 0.22, 0.09, 0.03), [x, 0.48, 2.47])
        }
    }
    return add.build()
}

// ------------------------------------------------------------------- wheels

// One wheel, facing out along +x: a tyre with tread blocks and a ribbed
// shoulder, a flush white wall, the painted rim and a stepped hubcap with
// a three-bar spinner, so its turning shows.
function buildWheel() {
    const add = partsBuilder()
    const turned = (profile, segments = 26) => new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(r, x)), segments).rotateZ(-Math.PI / 2)
    add.add('tyre', turned([[0.24, -0.11], [0.32, -0.115], [0.362, -0.1], [0.38, -0.07], [0.385, 0], [0.38, 0.07], [0.362, 0.1], [0.322, 0.114], [0.24, 0.112]], 24))
    for (let block = 0; block < 16; block += 1) {
        const angle = block / 16 * Math.PI * 2
        add.add('tyre', box(0.13, 0.012, 0.045), [0, Math.cos(angle) * 0.381, Math.sin(angle) * 0.381], [angle, 0, 0])
    }
    add.add('white', turned([[0.327, 0.1125], [0.322, 0.1185], [0.29, 0.121], [0.25, 0.1195], [0.236, 0.113]], 24))
    add.add('rim', turned([[0.235, 0.112], [0.225, 0.1], [0.2, 0.085], [0.17, 0.09]], 18))
    // (Its profile from the lip in to the crown, so the faces point outward.)
    add.add('cap', turned([[0.2, 0.09], [0.206, 0.1], [0.192, 0.112], [0.165, 0.11], [0.15, 0.122], [0.12, 0.138], [0.085, 0.146], [0.0001, 0.15]], 18))
    add.add('rim', turned([[0.07, 0.146], [0.066, 0.158], [0.04, 0.166], [0.0001, 0.168]], 12))
    for (let bar = 0; bar < 3; bar += 1) {
        const angle = bar / 3 * Math.PI * 2
        add.add('bright', box(0.03, 0.12, 0.034), [0.153, Math.cos(angle) * 0.095, Math.sin(angle) * 0.095], [angle, 0, 0])
    }
    return add.build()
}

// ------------------------------------------------------------ on the roof

// A wagon's roof rack, and what travels on it.
function buildRack() {
    const add = partsBuilder()
    const [rear, front] = [0.55, 2.55]
    for (const side of [-1, 1]) {
        add.add('chrome', pipe([[side * 0.62, roofTop('wagon', 0.62, zOf(rear)), zOf(rear)], [side * 0.62, 1.565, zOf(rear + 0.08)], [side * 0.62, 1.575, zOf((rear + front) / 2)],
            [side * 0.62, 1.565, zOf(front - 0.08)], [side * 0.62, roofTop('wagon', 0.62, zOf(front)), zOf(front)]], 0.013, 24, 6))
    }
    for (let slat = 0; slat < 6; slat += 1) add.add('chrome', new THREE.CylinderGeometry(0.009, 0.009, 1.24, 6).rotateZ(Math.PI / 2), [0, 1.535, zOf(lerp(rear + 0.14, front - 0.14, slat / 5))])
    return add.build().chrome
}
function buildBoard() {
    const long = 2.5
    const add = partsBuilder()
    const outline = t => 0.27 * Math.sin(Math.PI * clamp(t, 0.0001, 0.9999)) ** 0.55 * (1 - 0.18 * ease(t, 0.5, 1))
    for (const face of [-1, 1]) add.add('deck', sheet(8, 22, (u, v) => {
        const x = (u * 2 - 1) * outline(v)
        return [x, face * 0.03 * (1 - (u * 2 - 1) ** 4) + 0.12 * ease(v, 0.62, 1) ** 2, (0.5 - v) * long]
    }, [0, face, 0]))
    add.add('stripe', sheet(2, 22, (u, v) => {
        const x = (u * 2 - 1) * outline(v) * 0.2
        return [x, 0.0315 + 0.12 * ease(v, 0.62, 1) ** 2, (0.5 - v) * long]
    }, [0, 1, 0]))
    add.add('stripe', roundedBox(0.012, 0.16, 0.15, 0.005), [0, -0.09, long * 0.42], [0.3, 0, 0])
    return add.build()
}
function buildCases() {
    const add = partsBuilder()
    for (const [key, w, h, d, x, y, z, turn] of [['tan', 0.62, 0.17, 0.42, -0.22, 1.63, 0.95, 0.06], ['red', 0.46, 0.15, 0.36, 0.34, 1.62, 0.62, -0.1], ['tan', 0.4, 0.13, 0.3, -0.2, 1.78, 0.92, 0.3]]) {
        add.add(key, roundedBox(w, h, d, 0.035, 2), [x, y, z], [0, turn, 0])
        for (const side of [-1, 1]) add.add('strap', roundedBox(0.035, h + 0.008, d + 0.008, 0.01), [x + Math.cos(turn) * side * w * 0.3, y, z - Math.sin(turn) * side * w * 0.3], [0, turn, 0])
        add.add('strap', roundedBox(0.12, 0.02, 0.025, 0.008), [x + Math.sin(turn) * d * 0.52, y + 0.01, z + Math.cos(turn) * d * 0.52], [0, turn, 0])
    }
    return add.build()
}
// A blanket thrown over the roof, hanging down one side in soft folds.
function buildBlanket() {
    const [z0, z1] = [-0.55, 0.42]
    return sheet(26, 16, (u, v) => {
        const z = lerp(z0, z1, v)
        const s = lerp(-0.55, 1.24, u)
        const fold = 0.014 * Math.sin(z * 21 + s * 2)
        if (s < 0.77) return [s, roofTop('sedan', s, z) + 0.012 + fold * 0.35 * ease(s, 0.3, 0.77), z]
        const down = s - 0.77
        return [0.8 + 0.03 * Math.sin(down * 5) + fold, roofTop('sedan', 0.77, z) + 0.01 - down * 0.93, z + 0.02 * Math.sin(down * 6)]
    }, [0, 1, 0])
}

// Snow that settled while they watched: a soft cap on the roof and
// a thinner one on the boot. The hood is still warm: it melted there.
const lying = (u, v) => Math.max(0, (1 - Math.abs(u * 2 - 1) ** 7) * (1 - Math.abs(v * 2 - 1) ** 7)) ** 0.5
const drifted = (x, sx, seed) => 0.72 + 0.16 * Math.sin(x * 5.3 + sx * 2.1 + seed) + 0.12 * Math.sin(sx * 7.7 - x * 3.1 + seed * 2)
function buildSnow(style, seed) {
    const shell = carShell(style)
    const parts = []
    // Between two points along the car and `half` either way across it: `height(sx, x)` is what it lies on, `deep(sx, x)` how much.
    const patch = (from, to, half, height, deep, columns, rows) => parts.push(sheet(columns, rows, (u, v) => {
        const sx = lerp(from, to, v)
        const x = (u * 2 - 1) * half * (0.96 + 0.04 * Math.sin(sx * 9 + seed))
        return [x, height(sx, x) - 0.012 + (deep(sx, x) + 0.012) * lying(u, v), zOf(sx)]
    }, [0, 1, 0]))
    if (HOUSES[style]) {
        const { rearRoof, frontRoof } = HOUSES[style]
        patch(rearRoof - 0.04, frontRoof + 0.07, 0.72, (sx, x) => roofTop(style, x, zOf(sx)), (sx, x) => 0.1 * drifted(x, sx, seed), 14, 18)
    }
    if (style !== 'wagon') patch(0.2, CABINS[style][0] - 0.2, 0.68, shell.top, (sx, x) => 0.075 * drifted(x, sx, seed + 2), 14, 10)
    const merged = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    return merged
}

// Built a style at a time, in idle time ahead of the visit (roomPrebuild.js).
const pieces = {
    ...Object.fromEntries(CAR_STYLES.map(style => [style, () => buildStyle(style)])),
    wheel: buildWheel, rack: buildRack, board: buildBoard, cases: buildCases, blanket: buildBlanket,
    ...Object.fromEntries(CAR_STYLES.map((style, index) => [`snow-${style}`, () => buildSnow(style, index * 1.7)])),
    antenna: () => new THREE.CylinderGeometry(0.003, 0.006, 0.95, 5).translate(0, 0.475, 0),
}
export const carPiece = name => prebuilt(`drivein-car:${name}`, pieces[name])
export const carPieceTasks = Object.keys(pieces).filter(name => SEASON.snow || !name.startsWith('snow-')).map(name => () => carPiece(name))
