import * as THREE from 'three'
import { mergeFixtureParts, sweepRectangleProfile } from './museumFixtureGeometry'

// Upholstered gallery bench in bench-local metres: origin at the collider
// centre (0.42 m above the floor), long axis along z. Every part stays inside
// the [width x depth] collider footprint. The top's crowns peak exactly at the
// reading-prop surface (58 % of the collider height), so books rest on them.
export function museumBenchForm(size) {
    const [width, height, depth] = size
    const top = height * 0.58
    return {
        width, depth, height, top,
        floor: -height,
        // Feet stand on the 4.9 cm salon rug rather than sinking through it.
        foot: -height + 0.05,
        apron: { bottom: 0.03, top: 0.12, inset: 0.025 },
        cushion: { bottom: 0.12, inset: 0.005, edge: 0.04 },
        leg: { x: width / 2 - 0.075, z: depth / 2 - 0.075, radius: 0.05 },
        stretcherY: -0.22,
    }
}

const PIPING = 0.009
// The deck rolls down this far over its last 12 cm to meet the crowned edge,
// so the cushion reads plump instead of a flat slab.
const ROLL = 0.012

function circleProfile(out, h, radius, color, segments = 8) {
    return Array.from({ length: segments + 1 }, (_, index) => {
        const angle = Math.PI * 2 * index / segments
        // Counter-clockwise in (out, h): the sweep's normals then face outward.
        return { out: out + Math.cos(angle) * radius, h: h + Math.sin(angle) * radius, color }
    })
}

// Rectangular sweep authored in the XY plane with +z up, laid onto the floor.
function planSweep(halfWidth, halfDepth, points) {
    return sweepRectangleProfile({ halfWidth, halfHeight: halfDepth, points }).rotateX(-Math.PI / 2)
}

// A centred diamond lattice: buttons where (i + j) is even, at most 30 x 34 cm
// apart, kept 10 cm inside the rolled edge.
function tuftLattice(halfX, halfZ) {
    const mx = Math.max(1, Math.floor((halfX - 0.1) / 0.3))
    const mz = Math.max(1, Math.floor((halfZ - 0.1) / 0.34))
    const ax = Math.min(0.3, (halfX - 0.1) / mx)
    const az = Math.min(0.34, (halfZ - 0.1) / mz)
    const buttons = []
    for (let i = -mx; i <= mx; i += 1) {
        for (let j = -mz; j <= mz; j += 1) {
            if (Math.abs(i + j) % 2) continue
            buttons.push([i * ax, j * az])
        }
    }
    return { buttons, ax, az, originX: 0, originZ: 0 }
}

export function museumBenchTufts(size) {
    const form = museumBenchForm(size)
    const halfX = form.width / 2 - form.cushion.inset - form.cushion.edge
    const halfZ = form.depth / 2 - form.cushion.inset - form.cushion.edge
    return { ...tuftLattice(halfX, halfZ), halfX, halfZ, depth: 0.036, radius: 0.075 }
}

function tuftedTop(form, tufts) {
    const { halfX, halfZ } = tufts
    // Fine enough for a button's dimple and the folds between to hold a shadow.
    const step = 0.036
    const nx = Math.max(4, Math.ceil(halfX * 2 / step))
    const nz = Math.max(4, Math.ceil(halfZ * 2 / step))
    const positions = []
    const colors = []
    const uvs = []
    const surface = (x, z) => {
        // Dimples at the buttons and shallow pleats along the diamond lattice;
        // both fade to zero at the rolled edge so the seam with the sides is exact.
        let dimple = 0
        for (const [bx, bz] of tufts.buttons) {
            const d2 = ((x - bx) ** 2 + (z - bz) ** 2) / (tufts.radius ** 2)
            if (d2 < 4) dimple = Math.max(dimple, Math.exp(-d2 * 1.6))
        }
        const p = (x - tufts.originX) / tufts.ax
        const q = (z - tufts.originZ) / tufts.az
        const lineA = Math.abs(((p - q) / 2) - Math.round((p - q) / 2))
        const lineB = Math.abs(((p + q) / 2) - Math.round((p + q) / 2))
        const pleat = Math.exp(-((Math.min(lineA, lineB) / 0.055) ** 2))
        const inside = Math.min(halfX - Math.abs(x), halfZ - Math.abs(z))
        const edge = Math.min(1, inside / 0.08)
        const crown = (1 - Math.min(1, inside / 0.12)) ** 2
        const fall = Math.max(dimple, pleat * 0.42) * edge
        return { y: form.top - tufts.depth * fall - ROLL * crown, shade: 1 - fall * 0.46 - crown * 0.06 }
    }
    for (let ix = 0; ix <= nx; ix += 1) {
        for (let iz = 0; iz <= nz; iz += 1) {
            const x = -halfX + (halfX * 2) * ix / nx
            const z = -halfZ + (halfZ * 2) * iz / nz
            const { y, shade } = surface(x, z)
            positions.push(x, y, z)
            colors.push(shade, shade, shade)
            uvs.push(x, z)
        }
    }
    const index = []
    for (let ix = 0; ix < nx; ix += 1) {
        for (let iz = 0; iz < nz; iz += 1) {
            const a = ix * (nz + 1) + iz
            const b = a + nz + 1
            index.push(a, a + 1, b, b, a + 1, b + 1)
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setIndex(index)
    geometry.computeVertexNormals()
    return { geometry, surface }
}

function lathe(rows, segments) {
    return new THREE.LatheGeometry(rows.map(([radius, y]) => new THREE.Vector2(radius, y)), segments)
}

function shade(geometry, value) {
    const count = geometry.getAttribute('position').count
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(value), 3))
    return geometry
}

const benchCache = new Map()

export function createMuseumBenchGeometry(size) {
    const key = size.join(':')
    if (benchCache.has(key)) return benchCache.get(key)
    const form = museumBenchForm(size)
    const tufts = museumBenchTufts(size)
    const upholstery = []
    const wood = []
    const brass = []

    // Box cushion: a rolled crown edge, straight boxing and a tucked base,
    // with piping at both seams. The tufted deck closes the top exactly.
    const cushionHalfX = form.width / 2 - form.cushion.inset
    const cushionHalfZ = form.depth / 2 - form.cushion.inset
    const { bottom } = form.cushion
    upholstery.push(shade(planSweep(cushionHalfX, cushionHalfZ, [
        { out: -0.012, h: bottom }, { out: -0.002, h: bottom + 0.008 }, { out: 0, h: bottom + 0.02 },
        { out: 0.004, h: (bottom + form.top) / 2 - 0.01 }, { out: 0, h: form.top - 0.04 },
        { out: -0.005, h: form.top - ROLL - 0.018 }, { out: -0.015, h: form.top - ROLL - 0.007 },
        { out: -0.027, h: form.top - ROLL - 0.002 }, { out: -form.cushion.edge, h: form.top - ROLL },
    ]), 0.94))
    // A gold cord round the crown, and gilt nails along the foot of the boxing.
    brass.push(shade(planSweep(cushionHalfX, cushionHalfZ, circleProfile(-0.005, form.top - ROLL - 0.02, PIPING * 1.1, undefined, 6)), 1))
    const nail = new THREE.ConeGeometry(0.0125, 0.007, 6, 1, true)
    for (const [half, reach, turn] of [[cushionHalfZ, cushionHalfX, 0], [cushionHalfX, cushionHalfZ, Math.PI / 2]]) {
        const count = Math.round(half * 2 / 0.062)
        for (let index = 0; index < count; index += 1) for (const side of [-1, 1]) {
            brass.push(shade(nail.clone().rotateZ(-side * Math.PI / 2).translate(side * (reach + 0.001), bottom + 0.04, ((index + 0.5) / count - 0.5) * half * 2).rotateY(turn), 1.15))
        }
    }
    nail.dispose()
    upholstery.push(shade(planSweep(cushionHalfX, cushionHalfZ, circleProfile(-0.005, bottom + 0.014, PIPING)), 0.78))
    const deck = tuftedTop(form, tufts)
    upholstery.push(deck.geometry)
    const button = lathe([[0, -0.006], [0.019, -0.003], [0.015, 0.006], [0, 0.009]], 5)
    for (const [x, z] of tufts.buttons) {
        upholstery.push(shade(button.clone().translate(x, deck.surface(x, z).y, z), 0.5))
    }
    button.dispose()

    // Walnut apron with a lamb's-tongue bottom bead, closed underneath.
    const apronHalfX = form.width / 2 - form.apron.inset
    const apronHalfZ = form.depth / 2 - form.apron.inset
    const { apron } = form
    wood.push(shade(planSweep(apronHalfX, apronHalfZ, [
        { out: -0.03, h: apron.bottom }, { out: -0.012, h: apron.bottom }, { out: -0.004, h: apron.bottom + 0.006 },
        { out: 0, h: apron.bottom + 0.016 }, { out: -0.006, h: apron.bottom + 0.026 }, { out: -0.006, h: apron.bottom + 0.03 },
        { out: -0.002, h: apron.bottom + 0.034 }, { out: -0.002, h: apron.top - 0.012 }, { out: 0, h: apron.top - 0.008 },
        { out: 0, h: apron.top }, { out: -0.03, h: apron.top },
    ]), 1))
    wood.push(shade(new THREE.PlaneGeometry((apronHalfX - 0.03) * 2, (apronHalfZ - 0.03) * 2)
        .rotateX(Math.PI / 2).translate(0, apron.bottom, 0), 0.45))

    // Turned legs: square-shouldered collar, vase, taper and a bead above the
    // brass sabot. H-stretchers tie the legs together below the seat.
    const footTop = form.foot + 0.04
    // Gilt roundels where the apron meets each leg, and at the middle of every side.
    const { x: roundX, z: roundZ } = form.leg
    const roundel = new THREE.CylinderGeometry(0.015, 0.024, 0.006, 10)
    for (const side of [-1, 1]) {
        for (const z of [-roundZ, 0, roundZ]) brass.push(shade(roundel.clone().rotateZ(-side * Math.PI / 2).translate(side * (apronHalfX + 0.001), 0.082, z), 1.1))
        for (const x of [-roundX, 0, roundX]) brass.push(shade(roundel.clone().rotateX(side * Math.PI / 2).translate(x, 0.082, side * (apronHalfZ + 0.001)), 1.1))
    }
    roundel.dispose()
    const legRows = [
        [0, footTop], [0.03, footTop], [0.034, footTop + 0.012], [0.029, footTop + 0.022],
        [0.026, -0.2], [0.03, -0.15], [0.042, -0.11], [0.046, -0.08], [0.036, -0.055],
        [0.033, -0.045], [0.044, -0.035], [0.048, -0.02], [0.048, apron.bottom - 0.004],
        [0.04, apron.bottom], [0, apron.bottom],
    ]
    const leg = lathe(legRows, 10)
    const sabot = lathe([[0, form.foot], [0.032, form.foot], [0.034, form.foot + 0.006], [0.031, footTop - 0.006], [0.032, footTop]], 10)
    const { x: legX, z: legZ } = form.leg
    for (const x of [-legX, legX]) {
        for (const z of [-legZ, legZ]) {
            wood.push(shade(leg.clone().translate(x, 0, z), 1))
            brass.push(shade(sabot.clone().translate(x, 0, z), 1))
        }
    }
    leg.dispose()
    sabot.dispose()
    const rail = (length) => lathe([
        [0.016, -length / 2], [0.019, -length / 2 + 0.03], [0.015, -length / 2 + 0.05],
        [0.017, 0], [0.015, length / 2 - 0.05], [0.019, length / 2 - 0.03], [0.016, length / 2],
    ], 8)
    for (const x of [-legX, legX]) {
        wood.push(shade(rail(legZ * 2).rotateX(Math.PI / 2).translate(x, form.stretcherY, 0), 0.92))
    }
    wood.push(shade(rail(legX * 2).rotateZ(Math.PI / 2).translate(0, form.stretcherY, 0), 0.92))

    const result = {
        upholstery: mergeFixtureParts(upholstery),
        wood: mergeFixtureParts(wood),
        brass: mergeFixtureParts(brass),
    }
    for (const geometry of Object.values(result)) geometry.userData.museumFixture = 'bench'
    benchCache.set(key, result)
    return result
}
