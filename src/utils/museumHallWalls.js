import * as THREE from 'three'
import { layeredIndex, museumEveryOther } from './museumLayers'
import { MUSEUM_DIMENSIONS, MUSEUM_PORTAL } from './museumLayout'
import { boundGeometry, joinGeometries, placePoints, turnNormals } from './museumPlainGeometry'
import { sampleBakedWallIrradiance } from './museumSupport'

// The hall's side walls and its far end as two pieces, one draw each: the
// damask (every panel between the doorways and the wall over each arch) and
// the plaster behind it. They used to be five draws to every doorway, most of
// what the hall had to send, though all of it wears the same two materials.

const { hallHalfWidth, hallHeight, hallWallThickness, baySpacing, doorwayWidth, wallSurfaceGap, lobbyFrontZ } = MUSEUM_DIMENSIONS
const RADIUS = doorwayWidth / 2
const PIER = baySpacing / 2 - RADIUS

// The stretches of wall from the front doors to the far end: { side, z (its
// middle), length, arch (whether a doorway is cut through it) }.
export function museumHallStretches(layout) {
    const bays = Math.max(1, Math.ceil(layout.rooms.length / 2))
    const middle = index => MUSEUM_DIMENSIONS.firstBayZ - index * baySpacing
    const first = middle(0) + baySpacing / 2
    const last = middle(bays - 1) - baySpacing / 2
    const doors = new Set(layout.rooms.map(room => `${room.side}:${room.bay}`))
    return [-1, 1].flatMap(side => [
        { side, z: (lobbyFrontZ + first) / 2, length: lobbyFrontZ - first, arch: false },
        ...Array.from({ length: bays }, (_, index) => ({ side, z: middle(index), length: baySpacing, arch: doors.has(`${side}:${index}`) })),
        ...(last - layout.hallBackZ > 0 ? [{ side, z: (last + layout.hallBackZ) / 2, length: last - layout.hallBackZ, arch: false }] : []),
    ])
}

// The wall over a doorway, the same over every one; plainer from far down the hall.
function spandrel(plain = false) {
    const steps = plain ? 10 : 24
    const shape = new THREE.Shape()
    shape.moveTo(-RADIUS, MUSEUM_PORTAL.springHeight)
    for (let segment = 0; segment <= steps; segment += 1) {
        const angle = Math.PI - ((Math.PI * segment) / steps)
        shape.lineTo(Math.cos(angle) * RADIUS, MUSEUM_PORTAL.springHeight + (Math.sin(angle) * MUSEUM_PORTAL.rise))
    }
    shape.lineTo(RADIUS, hallHeight)
    shape.lineTo(-RADIUS, hallHeight)
    shape.closePath()
    return new THREE.ExtrudeGeometry(shape, { depth: hallWallThickness, bevelEnabled: !plain, bevelSegments: 2, bevelSize: 0.025, bevelThickness: 0.02, steps: 1, curveSegments: 24 })
}

// Corners and the foot of a wall are a little in shade. (What the wallpaper's
// occlusion picture does in the rooms, laid from edge to edge of each panel;
// here one picture runs on over them all.)
const smooth = t => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x) }
function shade(u, v) {
    const edge = 1 - 0.17 * (1 - smooth(Math.min(u, 1 - u, v, 1 - v) / 0.22))
    const upright = 1 - 0.12 * (1 - v) ** 2.2 - 0.03 * v ** 3.2
    return 1 - 0.36 * (1 - edge * upright)
}

// A papered panel with the lamps' light painted into it. Its texture runs in
// `tile`s, counted along the hall, so that one picture does for every panel.
function panel({ width, height, middle, back, phase, fixtures, tile, tint = [1, 1, 1] }) {
    const columns = Math.max(12, Math.min(46, Math.ceil(width / 1.15)))
    const rows = 12
    const geometry = new THREE.PlaneGeometry(width, height, columns, rows)
    const at = geometry.attributes.position.array
    const uv = geometry.attributes.uv.array
    const colours = new Float32Array(at.length)
    for (let corner = 0, to = 0; corner < at.length; corner += 3, to += 2) {
        const light = sampleBakedWallIrradiance({ horizontal: at[corner], vertical: at[corner + 1], width, height, mode: 'hall', phase, fixtures })
        const dim = shade(at[corner] / width + 0.5, at[corner + 1] / height + 0.5)
        for (let tone = 0; tone < 3; tone += 1) colours[corner + tone] = light[tone] * tint[tone] * dim
        uv[to] = (middle + (back ? -1 : 1) * at[corner]) / tile + phase
        uv[to + 1] = (at[corner + 1] + height / 2) / tile + phase * 0.37
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    return { geometry, near: geometry.index.array, far: museumEveryOther(geometry, columns + 1, rows + 1).index.array }
}

const turned = (side, x, y, z) => new THREE.Matrix4().makeRotationY(-side * Math.PI / 2).setPosition(x, y, z)

// `sconces`: { side, z }; `end`: { width, height, z, fixtures, tint } of the far
// wall; `reach`: how far off the plainer copies start. Returns { geometry, show }.
export function createMuseumHallDamask({ stretches, sconces, end, tile, reach }) {
    const pieces = []
    const spans = []
    let corners = 0
    const add = (span, parts, matrix) => {
        const runs = { near: [], far: [] }
        for (const { geometry, near, far } of parts) {
            for (const [name, run] of [['near', near], ['far', far]]) if (run) runs[name].push(run.map ? Uint32Array.from(run, corner => corner + corners) : run)
            placePoints(geometry.attributes.position.array, 0, geometry.attributes.position.array.length, matrix.elements)
            turnNormals(geometry.attributes.normal.array, 0, geometry.attributes.normal.array.length, matrix)
            corners += geometry.attributes.position.count
            geometry.setIndex(null)
            pieces.push([geometry])
        }
        const one = list => { const all = new Uint32Array(list.reduce((sum, run) => sum + run.length, 0)); list.reduce((at, run) => { all.set(run, at); return at + run.length }, 0); return all }
        spans.push({ ...span, near: one(runs.near), far: one(runs.far) })
    }
    const face = side => side * (hallHalfWidth - (hallWallThickness / 2 + wallSurfaceGap))
    const paper = (side, z, width) => panel({ width, height: hallHeight, middle: z, back: side < 0, phase: (Math.abs(z) % 7.9) / 7.9, tile,
        fixtures: sconces.filter(sconce => sconce.side === side && Math.abs(sconce.z - z) <= width / 2 + 0.4).map(sconce => side * (sconce.z - z)) })
    // The arch's own corners, unlit by any lamp: papered in its own metres.
    const arched = (z, plain) => {
        const geometry = spandrel(plain)
        const count = geometry.attributes.position.count
        const uv = geometry.attributes.uv.array
        for (let at = 0; at < uv.length; at += 2) {
            uv[at] = (uv[at] + z) / tile
            uv[at + 1] /= tile
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(shade(0, 1)), 3))
        const run = Uint32Array.from({ length: count }, (_, corner) => corner)
        return { geometry, [plain ? 'far' : 'near']: run }
    }
    for (const { side, z, length, arch } of stretches) {
        const span = { x: side * hallHalfWidth, z, rx: 0.3, rz: length / 2 }
        if (!arch) {
            add(span, [paper(side, z, length)], turned(side, face(side), hallHeight / 2, z))
            continue
        }
        for (const way of [-1, 1]) {
            const middle = z + way * (RADIUS + PIER / 2)
            add({ ...span, z: middle, rz: PIER / 2 }, [paper(side, middle, PIER)], turned(side, face(side), hallHeight / 2, middle))
        }
        add({ ...span, rz: RADIUS }, [arched(z, false), arched(z, true)], turned(side, side * (hallHalfWidth + hallWallThickness / 2), 0, z))
    }
    if (end) {
        add({ x: 0, z: end.z, rx: end.width / 2, rz: 0.2 }, [panel({ ...end, middle: end.z, back: false, phase: 0, tile })],
            new THREE.Matrix4().makeTranslation(0, hallHeight / 2, end.z))
    }
    const geometry = boundGeometry(joinGeometries(pieces))
    // No skylight's pool falls on it: said for each corner, as in the rooms, to share their shader.
    geometry.setAttribute('skylightPool', new THREE.BufferAttribute(new Float32Array(corners), 1))
    return { geometry, show: layeredIndex(geometry, spans, reach) }
}

export function createMuseumHallPlaster(stretches, backZ) {
    const block = new THREE.BoxGeometry()
    const parts = stretches.flatMap(({ side, z, length, arch }) => (arch
        ? [-1, 1].map(way => [side * hallHalfWidth, z + way * (RADIUS + PIER / 2), hallWallThickness, PIER]) : [[side * hallHalfWidth, z, hallWallThickness, length]]))
    parts.push([0, backZ, hallHalfWidth * 2, 0.24])
    return boundGeometry(joinGeometries(parts.map(([x, z, wide, deep]) => [block, new THREE.Matrix4().makeScale(wide, hallHeight, deep).setPosition(x, hallHeight / 2, z)])))
}
