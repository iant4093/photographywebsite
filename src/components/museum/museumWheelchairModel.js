// The wheelchair's shapes, in the chair's own frame (x across, y up, +z
// behind the seat), apart from the component so tests can measure them.
// Every part carries UVs at a real-world scale for the procedural textures
// in museumWheelchairMaterials: boxes are projected onto their faces (the
// grain running along each part's length), turned parts unroll around
// their axis, and the boost pack maps into its own painted atlas.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MUSEUM_WHEELCHAIR_ARMREST } from '../../utils/museumWheelchairs'

export const SIDES = [-1, 1]

// Metres of surface per texture repeat, per material.
const TILE = { fabric: 0.3, metal: 0.25 }

function merge(parts) {
    // Rounded boxes come unindexed: then all are.
    const mixed = parts.some(part => !part.index) && parts.some(part => part.index)
    const pieces = mixed ? parts.map(part => (part.index ? part.toNonIndexed() : part)) : parts
    if (mixed) parts.forEach(part => part.index && part.dispose())
    const geometry = mergeGeometries(pieces)
    pieces.forEach(piece => piece.dispose())
    return geometry
}

// Planar UVs from each face's dominant axis, `tile` metres to a repeat; with
// `size`, u runs along the longer side of each face (brushing and weave
// follow the part).
function planarUV(geometry, tile, size = null) {
    const position = geometry.attributes.position
    const normal = geometry.attributes.normal
    const uv = geometry.attributes.uv
    const point = new THREE.Vector3()
    for (let i = 0; i < position.count; i += 1) {
        const nx = Math.abs(normal.getX(i))
        const ny = Math.abs(normal.getY(i))
        const nz = Math.abs(normal.getZ(i))
        let [a, b] = nx >= ny && nx >= nz ? [2, 1] : ny >= nz ? [0, 2] : [0, 1]
        if (size && size[a] < size[b]) [a, b] = [b, a]
        point.fromBufferAttribute(position, i)
        uv.setXY(i, point.getComponent(a) / tile, point.getComponent(b) / tile)
    }
    return geometry
}

function box(position, size, tile) {
    return planarUV(new THREE.BoxGeometry(...size).translate(...position), tile, size)
}
function roundedBox(position, size, radius, tile) {
    return planarUV(new RoundedBoxGeometry(...size, 2, radius).translate(...position), tile, size)
}

// A cylinder along `axis` ('x', 'y' or 'z'), u around it, v along it.
function tube(radius, length, axis, position, { tile = TILE.metal, segments = 12 } = {}) {
    const geometry = new THREE.CylinderGeometry(radius, radius, length, segments)
    const uv = geometry.attributes.uv
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * 2 * Math.PI * radius / tile, uv.getY(i) * length / tile)
    if (axis === 'x') geometry.rotateZ(Math.PI / 2)
    if (axis === 'z') geometry.rotateX(Math.PI / 2)
    return geometry.translate(...position)
}

// A bent-tube frame member filling the same space as a bar of `size` would,
// so nothing that was measured against it moves: round (or oval, where the
// bar was deeper than wide), with softly closed ends.
function member(position, size) {
    const axis = size.indexOf(Math.max(...size))
    const [length, across, deep] = [size[axis], size[(axis + 1) % 3], size[(axis + 2) % 3]]
    const edge = Math.min(0.006, Math.min(across, deep) * 0.25)
    const half = length / 2
    const geometry = new THREE.LatheGeometry([[0, -half], [0.5 - edge / across, -half], [0.5, -half + edge], [0.5, half - edge], [0.5 - edge / across, half], [0, half]]
        .map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), 14)
    const uv = geometry.attributes.uv
    const position0 = geometry.attributes.position
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * Math.PI * (across + deep) / 2 / TILE.metal, position0.getY(i) / TILE.metal)
    // The lathe turns about y; stand it along the member's own axis.
    geometry.scale(...[[deep, 1, across], [across, 1, deep], [across, 1, deep]][axis])
    if (axis === 0) geometry.rotateZ(Math.PI / 2)
    if (axis === 2) geometry.rotateX(Math.PI / 2)
    return geometry.translate(...position)
}

// A cushion of soft upright channels side by side, within a box of `size`:
// `out` is the axis they puff toward.
function channels(position, size, count, out) {
    const width = size[0] / count
    return Array.from({ length: count }, (_, index) => {
        const geometry = new RoundedBoxGeometry(width * 0.995, size[1], size[2], 4, Math.min(width, size[out]) * 0.32)
        geometry.translate(position[0] - size[0] / 2 + width * (index + 0.5), position[1], position[2])
        return planarUV(geometry, TILE.fabric)
    })
}

// A turned part around +z: `profile` is [radius, z, v] points front to back
// (v as the texture should read there; null to spread v by arc length
// between the neighbouring set values). u runs `uScale` repeats around.
function lathe(profile, segments, uScale = 1) {
    const points = profile.map(([r, z]) => new THREE.Vector2(r, z))
    const lengths = points.map((point, i) => (i ? point.distanceTo(points[i - 1]) : 0))
    for (let i = 1; i < lengths.length; i += 1) lengths[i] += lengths[i - 1]
    const vs = profile.map(([, , v]) => v ?? null)
    for (let i = 0; i < vs.length; i += 1) {
        if (vs[i] !== null) continue
        const before = vs.slice(0, i).findLastIndex(v => v !== null)
        const after = i + vs.slice(i).findIndex(v => v !== null)
        const t = (lengths[i] - lengths[before]) / (lengths[after] - lengths[before])
        vs[i] = vs[before] + (vs[after] - vs[before]) * t
    }
    const geometry = new THREE.LatheGeometry(points, segments)
    const uv = geometry.attributes.uv
    for (let k = 0; k < uv.count; k += 1) uv.setXY(k, uv.getX(k) * uScale, vs[k % points.length])
    // Lathe turns around +y; its y becomes +z (and the u seam sits underneath).
    return geometry.rotateX(Math.PI / 2)
}

// ------------------------------------------------------------------ frame

const { x: armrestX, y: armrestY, z: armrestZ,
    width: armrestWidth, height: armrestHeight, depth: armrestDepth } = MUSEUM_WHEELCHAIR_ARMREST

export const SEAT = merge([
    // Quilted seat and back over a flat base, with a bolster along the top.
    ...channels([0, 0.555, 0], [0.7, 0.1, 0.65], 5, 1),
    roundedBox([0, 0.52, 0], [0.69, 0.05, 0.64], 0.012, TILE.fabric),
    ...channels([0, 0.875, 0.3], [0.7, 0.57, 0.1], 5, 2),
    roundedBox([0, 1.19, 0.3], [0.7, 0.08, 0.1], 0.036, TILE.fabric),
])
export const ARMREST = planarUV(new RoundedBoxGeometry(armrestWidth, armrestHeight, armrestDepth, 2, 0.017), TILE.fabric,
    [armrestWidth, armrestHeight, armrestDepth])
export const ARMRESTS = SIDES.map(side => [side * armrestX, armrestY, armrestZ])

export const FRAME = merge([
    // Cross brace under the seat, ending in the axle plates.
    member([0, 0.34, 0.2], [0.78, 0.045, 0.05]),
    ...SIDES.flatMap(side => [
        member([side * 0.39, 0.6, -0.25], [0.035, 0.48, 0.035]), // front post
        member([side * 0.38, 0.86, 0.316], [0.038, 0.61, 0.05]), // back post
        member([side * 0.33, 0.35, -0.36], [0.04, 0.4, 0.045]), // footrest hanger
        member([side * 0.375, 0.56, 0.03], [0.03, 0.03, 0.6]), // seat rail
        member([side * 0.39, 0.7075, 0.1], [0.03, 0.265, 0.03]), // armrest's back support
        box([side * 0.39, 0.455, 0.2], [0.012, 0.25, 0.24], TILE.metal), // axle plate
        tube(0.014, 0.09, 'x', [side * 0.435, 0.36, 0.14]), // axle
        member([side * 0.3, 0.168, -0.445], [0.03, 0.024, 0.15]), // footplate bar from the hanger
        // Caster: frame tube forward from the front post, stem housing, fork.
        member([side * 0.39, 0.375, -0.38], [0.034, 0.034, 0.26]),
        tube(0.022, 0.07, 'y', [side * 0.39, 0.325, -0.49]),
        tube(0.012, 0.05, 'y', [side * 0.39, 0.27, -0.49]),
        box([side * 0.39, 0.243, -0.49], [0.088, 0.016, 0.05], TILE.metal),
        ...[-1, 1].map(face => box([side * 0.39 + face * 0.04, 0.17, -0.49], [0.008, 0.13, 0.04], TILE.metal)),
        tube(0.007, 0.094, 'x', [side * 0.39, 0.115, -0.49]), // caster axle bolt
    ]),
])
// Rubber parts that take the plain bead band of the tyre texture (v near 0.5).
function grips(parts, tile) {
    const geometry = merge(parts.map(([position, size]) => roundedBox(position, size, Math.min(...size) * 0.42, tile)))
    const uv = geometry.attributes.uv
    for (let i = 0; i < uv.count; i += 1) uv.setY(i, 0.5 + 0.05 * Math.sin(uv.getY(i) * 7))
    return geometry
}
// Grips, outside the back panel so their sides never share its edge.
export const HANDLES = grips(SIDES.map(side => [[side * 0.38, 1.12, 0.434], [0.054, 0.05, 0.19]]), 0.05)
// Rubber-capped footplates, clear of the casters.
export const FOOTPLATES = grips(SIDES.map(side => [[side * 0.18, 0.17, -0.575], [0.22, 0.03, 0.25]]), 0.08)

// The rider's own legs, seen looking down in first person: thighs tapering to
// a bent knee, shins into a cuff, and shoes on a sole.
function limb(from, to, radiusFrom, radiusTo, flatten = 1) {
    const a = new THREE.Vector3(...from)
    const along = new THREE.Vector3(...to).sub(a)
    const length = along.length()
    const geometry = new THREE.CylinderGeometry(radiusTo, radiusFrom, length, 16, 5).translate(0, length / 2, 0)
    // Cloth folds: shallow rings that ride unevenly round the limb.
    const position = geometry.attributes.position
    for (let i = 0; i < position.count; i += 1) {
        const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)]
        if (Math.hypot(x, z) < 1e-6) continue
        const fold = 1 + 0.035 * Math.sin(y * 38 + Math.atan2(z, x) * 2)
        position.setXYZ(i, x * fold, y, z * fold)
    }
    geometry.scale(1, 1, flatten)
    geometry.computeVertexNormals()
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize()))
    return geometry.translate(a.x, a.y, a.z)
}
export const LEGS = merge(SIDES.flatMap(side => [
    limb([side * 0.165, 0.675, 0.09], [side * 0.172, 0.67, -0.37], 0.115, 0.086, 0.8),
    new THREE.SphereGeometry(0.087, 16, 10).scale(1, 0.95, 1).translate(side * 0.172, 0.665, -0.37),
    limb([side * 0.172, 0.665, -0.385], [side * 0.172, 0.27, -0.5], 0.084, 0.068),
]))
export const SHOES = merge(SIDES.flatMap(side => [
    roundedBox([side * 0.172, 0.24, -0.575], [0.115, 0.085, 0.27], 0.04, 1),
    roundedBox([side * 0.172, 0.275, -0.51], [0.1, 0.09, 0.12], 0.035, 1),
    roundedBox([side * 0.172, 0.197, -0.578], [0.125, 0.024, 0.285], 0.011, 1),
]))

// The rider's gloved hand and sleeve, seen in first person: the wrist at the
// origin, the hand pointing along -z with its back up, the fingers folded as
// over a rim or the end of an armrest. `side` puts the thumb inside.
function finger(base, lengths, angles, radius) {
    const at = new THREE.Vector3(...base)
    const step = new THREE.Vector3()
    let angle = 0
    return lengths.map((length, joint) => {
        angle += angles[joint]
        step.set(0, -Math.sin(angle), -Math.cos(angle))
        const thick = radius * (1 - 0.1 * joint)
        const part = new THREE.CapsuleGeometry(thick, length, 4, 10).rotateX(Math.PI / 2 - angle)
            .translate(...at.clone().addScaledVector(step, length / 2).toArray())
        at.addScaledVector(step, length)
        return part
    })
}
export const HANDS = Object.fromEntries(SIDES.map(side => [side, {
    glove: merge([
        roundedBox([0, -0.004, -0.052], [0.084, 0.034, 0.1], 0.0165, 1),
        // The heel of the hand, and the knuckles standing a little proud.
        roundedBox([side * 0.006, -0.012, -0.022], [0.07, 0.034, 0.05], 0.0165, 1),
        ...[-1.5, -0.5, 0.5, 1.5].flatMap(slot => finger([slot * 0.0205, 0.001 - Math.abs(slot) * 0.002, -0.098 + Math.abs(slot + side * 0.4) * 0.004],
            [0.036 - Math.abs(slot + side * 0.5) * 0.003, 0.025, 0.017], [0.32, 0.72, 0.6], 0.0106)),
        ...finger([0, 0, 0], [0.036, 0.028], [0.35, 0.35], 0.0118).map(part => part.rotateY(side * 0.72).translate(-side * 0.036, -0.012, -0.03)),
        // Cuff of the glove.
        limb([0, -0.002, 0.004], [0, 0.002, 0.04], 0.034, 0.037, 0.86),
    ]),
    sleeve: limb([0, 0.002, 0.028], [side * 0.012, 0.012, 0.32], 0.041, 0.058, 0.9),
}]))

// ----------------------------------------------------------------- wheels

// A tyre: u runs round the wheel (`treads` texture repeats), v round the
// tube with the tread at v = 0, sidewalls at 0.25 and 0.75, the bead at 0.5.
function tyre(radius, tube, treads) {
    const geometry = new THREE.TorusGeometry(radius, tube, 10, 48)
    const uv = geometry.attributes.uv
    for (let i = 0; i < uv.count; i += 1) uv.setX(i, uv.getX(i) * treads)
    return geometry
}
// A torus in the wheel's plane (around local z), u brushed round it.
function ring(radius, tube, segments = 48) {
    const geometry = new THREE.TorusGeometry(radius, tube, 6, segments)
    const uv = geometry.attributes.uv
    const around = Math.max(1, Math.round(2 * Math.PI * radius / TILE.metal))
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * around, uv.getY(i) * 0.2)
    return geometry
}

// The rear wheels: tyre, rim, six flat spokes, hub and a push-rim on
// standoffs. Local +z is outward for side +1 (the wheel group is turned a
// quarter round y), so the left wheel's push-rim sits at -z.
function rearWheel(side) {
    const out = side
    // Slim spokes laced in crossing pairs, from the hub's two flanges to the rim.
    const spokes = Array.from({ length: 20 }, (_, i) => {
        const lean = i % 2 ? 0.34 : -0.34
        return tube(0.0032, 0.25, 'x', [0.152, 0, 0], { segments: 5 }).rotateZ(lean * 0.35).translate(0, 0, (i % 4 < 2 ? 1 : -1) * 0.006).rotateZ(i * Math.PI / 10)
    })
    const standoffs = Array.from({ length: 6 }, (_, i) => {
        const angle = (i + 0.5) * Math.PI / 3
        return box([0.287, 0, out * 0.02], [0.008, 0.008, 0.024], TILE.metal).rotateZ(angle)
    })
    const metal = merge([
        ring(0.283, 0.014),
        ...spokes,
        tube(0.035, 0.06, 'z', [0, 0, 0]),
        tube(0.012, 0.075, 'z', [0, 0, 0]), // hub cap and axle nut
        ring(0.287, 0.0075).translate(0, 0, out * 0.031), // push-rim
        ...standoffs,
    ])
    return { metal, tyre: tyre(0.325, 0.035, 8) }
}
export const REAR_WHEELS = Object.fromEntries(SIDES.map(side => [side, rearWheel(side)]))
export const REAR_WHEEL_AT = side => [side * 0.51, 0.36, 0.14]

// The casters (fixed: they swivel with the chassis but do not roll), wheel
// plane across the chair, between their forks.
function caster() {
    const metal = merge([
        tube(0.03, 0.03, 'z', [0, 0, 0], { segments: 16 }),
        ...Array.from({ length: 4 }, (_, i) => box([0.045, 0, 0], [0.04, 0.012, 0.012], TILE.metal).rotateZ(i * Math.PI / 2)),
        ring(0.071, 0.01, 24),
    ])
    return { metal, tyre: tyre(0.093, 0.022, 3) }
}
const CASTER = caster()
export const CASTERS = part => SIDES.map(side => [CASTER[part], [side * 0.39, 0.115, -0.49], undefined, [0, Math.PI / 2, 0]])

// ------------------------------------------------------------- boost pack
//
// Two boosters bolted to a backplate that hangs on two rails clamped to
// the back posts, clear of the backrest (rear face z = 0.35), the push
// handles and the wheels. Their nozzles end inside the chair's collision
// box (half depth 0.725 m), so nothing standing beside a parked chair
// meets them. The pack's painted atlas (museumWheelchairMaterials) has
// the booster skin at v 0..0.6, the nozzle bell at 0.6..0.7, bare trim at
// 0.7..0.72 and the backplate's face at 0.72..1.

export const PACK = { plate: { width: 0.54, height: 0.32, depth: 0.025, y: 0.86, z: 0.3875 }, rails: [0.74, 0.98], railZ: 0.37 }
const BOOSTER_X = 0.14
const BOOSTER_Y = 0.86
export const BOOSTER_RADIUS = 0.052
// The bell: throat to exit, outer surface.
const BELL = { z0: 0.628, z1: 0.697, r0: 0.024, r1: 0.042, wall: 0.003 }
const bellRadius = t => BELL.r0 + (BELL.r1 - BELL.r0) * (1 - (1 - t) ** 2.4)
export const NOZZLE_EXIT = { z: BELL.z1 + 0.0015, radius: BELL.r1 - BELL.wall }
export const ROCKETS = SIDES.map(side => [side * BOOSTER_X, BOOSTER_Y, NOZZLE_EXIT.z])
const bellInnerZ = t => BELL.z0 + 0.002 + (BELL.z1 - BELL.z0 - 0.002) * t
const BELL_STEPS = [0, 0.12, 0.27, 0.45, 0.65, 0.83, 1]

// Nose first against the plate: flange, an ogive fairing (painted white),
// the body, a boat tail, then the bell.
const BOOSTER = lathe([
    [0, 0.392, 0], [0.04, 0.392, 0.004],
    [0.04, 0.398, 0.008], [0.058, 0.4, 0.016], [0.058, 0.408, 0.024], [0.036, 0.41, 0.03], // flange
    ...[0, 0.2, 0.4, 0.6, 0.8, 1].map(s => [0.036 + 0.016 * (1 - (1 - s) ** 2), 0.41 + 0.05 * s, 0.04 + 0.12 * s]),
    [BOOSTER_RADIUS, 0.595, 0.55],
    [0.0515, 0.601, null], [0.048, 0.607, null], [0.041, 0.612, null], [0.03, 0.615, 0.6], [0, 0.615, 0.6], // boat tail
], 28)
const NOZZLE = lathe([
    [0, 0.612, 0.6], [0.034, 0.612, 0.6], [0.034, 0.624, 0.612], [BELL.r0, BELL.z0, 0.62],
    ...BELL_STEPS.slice(1).map(t => [bellRadius(t), BELL.z0 + (BELL.z1 - BELL.z0) * t, t === 1 ? 0.7 : null]),
    [BELL.r1 - BELL.wall / 2, BELL.z1 + 0.0015, 0.703],
    ...BELL_STEPS.slice().reverse().map(t => [bellRadius(t) - BELL.wall, bellInnerZ(t),
        t === 1 ? 0.705 : t === 0 ? 0.718 : null]),
    [0, BELL.z0 + 0.006, 0.72],
], 24)
// Bands round each booster, braced to each other and to the backplate.
const strap = z => lathe([[0.0505, z - 0.008, 0], [0.0548, z - 0.0065, 0.03], [0.0548, z + 0.0065, 0.09], [0.0505, z + 0.008, 0.12]], 28, 2)

// UVs into a rectangle of the atlas: faces looking along z take the art in
// `face` ([u0, v0, u1, v1] over the box's x and y); every other face takes
// the bare trim band.
function atlasBox(geometry, face, trim = [0.05, 0.706, 0.95, 0.714]) {
    geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox
    const position = geometry.attributes.position
    const normal = geometry.attributes.normal
    const uv = geometry.attributes.uv
    for (let i = 0; i < position.count; i += 1) {
        const x = (position.getX(i) - min.x) / (max.x - min.x)
        const y = (position.getY(i) - min.y) / (max.y - min.y)
        const facing = Math.abs(normal.getZ(i)) > 0.7
        const [u0, v0, u1, v1] = facing ? face : trim
        uv.setXY(i, u0 + (u1 - u0) * x, v0 + (v1 - v0) * (facing ? y : 0.5))
    }
    return geometry
}

export const PACK_PAINTED = (() => {
    const { plate } = PACK
    const boosters = SIDES.flatMap(side => [BOOSTER, NOZZLE].map(part => part.clone().translate(side * BOOSTER_X, BOOSTER_Y, 0)))
    const backplate = atlasBox(new RoundedBoxGeometry(plate.width, plate.height, plate.depth, 2, 0.008)
        .translate(0, plate.y, plate.z), [0, 0.72, 1, 1])
    // A small intake pod between the boosters' tops, its grille in the atlas.
    const pod = atlasBox(new RoundedBoxGeometry(0.11, 0.05, 0.05, 2, 0.01).translate(0, 0.965, 0.42), [0.4, 0.9, 0.6, 0.97])
    return merge([...boosters, backplate, pod])
})()

export const PACK_METAL = merge([
    ...PACK.rails.map(y => tube(0.011, 0.79, 'x', [0, y, PACK.railZ])),
    ...SIDES.flatMap(side => PACK.rails.flatMap(y => [
        roundedBox([side * 0.38, y, 0.335], [0.056, 0.046, 0.11], 0.006, TILE.metal),
        tube(0.0075, 0.008, 'x', [side * 0.411, y, 0.305], { segments: 6 }),
        tube(0.0075, 0.008, 'x', [side * 0.411, y, 0.365], { segments: 6 }),
    ])),
    ...SIDES.flatMap(side => [0.48, 0.565].map(z => strap(z).translate(side * BOOSTER_X, BOOSTER_Y, 0))),
    box([0, BOOSTER_Y, 0.565], [0.19, 0.02, 0.024], TILE.metal), // brace
    box([0, BOOSTER_Y, 0.48], [0.012, 0.045, 0.17], TILE.metal), // keel to the plate
])

// ------------------------------------------------------------ boost flame
//
// Unlit additive shells, brightness baked into vertex colours (black is
// invisible), so one material per chair fades them all. Each is a solid of
// revolution along +z with unit base radius and unit length, scaled every
// frame.

function glowLathe(profile, colours, segments = 16) {
    const geometry = lathe(profile.map(([r, z]) => [r, z, 0]), segments)
    const colour = new Float32Array(geometry.attributes.position.count * 3)
    for (let k = 0; k < geometry.attributes.position.count; k += 1) colour.set(colours[k % profile.length], k * 3)
    geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3))
    geometry.deleteAttribute('uv')
    return geometry
}
const ramp = (stops, t) => {
    const i = Math.max(0, stops.findIndex(([at]) => at >= t) - 1)
    const [a, from] = stops[i]
    const [b, to] = stops[Math.min(stops.length - 1, i + 1)]
    const k = b > a ? Math.min(1, Math.max(0, (t - a) / (b - a))) : 0
    return from.map((value, c) => value + (to[c] - value) * k)
}
function plume(shape, stops, steps = 10) {
    const profile = Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps
        return [ramp(shape.map(([at, r]) => [at, [r]]), t)[0], t]
    })
    return glowLathe(profile, profile.map(([, t]) => ramp(stops, t)))
}

export const FLAME = {
    // A hot blue-white core with shock diamonds, a yellow-orange plume
    // and a faint red haze round it.
    core: plume([[0, 0.9], [0.3, 0.7], [0.7, 0.35], [1, 0]],
        [[0, [0.75, 0.88, 1]], [0.25, [0.95, 0.86, 0.6]], [0.6, [0.75, 0.42, 0.14]], [1, [0, 0, 0]]]),
    plume: plume([[0, 1.0], [0.18, 1.25], [0.45, 1.12], [0.8, 0.6], [1, 0]],
        [[0, [1, 0.66, 0.24]], [0.3, [1, 0.44, 0.1]], [0.7, [0.45, 0.12, 0.03]], [1, [0, 0, 0]]]),
    haze: plume([[0, 1.2], [0.3, 1.7], [0.6, 1.8], [0.9, 1.2], [1, 0]],
        [[0, [0.34, 0.12, 0.05]], [0.5, [0.2, 0.07, 0.025]], [1, [0, 0, 0]]]),
    // Shock diamonds: bright knots down the core.
    diamonds: merge([[0.2, 0.55, 0.7], [0.38, 0.45, 0.5], [0.55, 0.34, 0.32]].map(([z, r, k]) => {
        const geometry = new THREE.SphereGeometry(1, 12, 8).scale(r, r, 0.06).translate(0, 0, z)
        geometry.deleteAttribute('uv')
        const colour = new Float32Array(geometry.attributes.position.count * 3)
        for (let i = 0; i < geometry.attributes.position.count; i += 1) colour.set([k, k * 0.96, k * 0.85], i * 3)
        geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3))
        return geometry
    })),
}
// The nozzles' glow, in the chair's frame: the bell's hot inside (facing
// the axis, so it shows looking into the nozzle), a dull red heat on its
// outside and the bright exit.
export const NOZZLE_GLOW = (() => {
    const inside = glowLathe(BELL_STEPS.slice().reverse().map(t => [bellRadius(t) - BELL.wall - 0.0012, bellInnerZ(t)]),
        BELL_STEPS.slice().reverse().map(t => ramp([[0, [1, 0.85, 0.6]], [1, [0.75, 0.3, 0.08]]], t)), 20)
    const outside = glowLathe(BELL_STEPS.map(t => [bellRadius(t) + 0.0012, BELL.z0 + (BELL.z1 - BELL.z0) * t]),
        BELL_STEPS.map(t => ramp([[0, [0.45, 0.1, 0.02]], [0.8, [0.3, 0.07, 0.015]], [1, [0.5, 0.16, 0.04]]], t)), 20)
    const exit = new THREE.CircleGeometry(NOZZLE_EXIT.radius, 20).translate(0, 0, NOZZLE_EXIT.z - 0.004)
    exit.deleteAttribute('uv')
    const centre = new Float32Array(exit.attributes.position.count * 3)
    for (let i = 0; i < exit.attributes.position.count; i += 1) centre.set(i === 0 ? [1, 0.97, 0.9] : [0.9, 0.5, 0.18], i * 3)
    exit.setAttribute('color', new THREE.BufferAttribute(centre, 3))
    const parts = [inside, outside, exit]
    return merge(SIDES.flatMap(side => parts.map(part => part.clone().translate(side * BOOSTER_X, BOOSTER_Y, 0))))
})()

// ------------------------------------------------------- the chair far off
//
// The same chair from across a room: every outline where it was and the same
// textures at the same scale, in about a tenth of the triangles. Soft
// parts keep their swell (that is what the light shows), thin ones their width.

// A cushion of upright channels as one skin: a wave across, turned in at its ends.
function swell(position, size, count, out, face) {
    const along = 3 - out
    const across = [0, 0.13, 0.5, 0.87]
    // (Each pad has its own edges, so that the seams between them stay sharp.)
    const columns = Array.from({ length: count }, (_, i) => [...across, 1].map(t => [(i + t) / count, t % 1 === 0 ? 0.42 : t === 0.5 ? 1 : 0.9])).flat()
    const rows = [[0, 0.62], [0.07, 1], [0.93, 1], [1, 0.62]]
    const geometry = new THREE.PlaneGeometry(1, 1, columns.length - 1, rows.length - 1)
    const at = geometry.attributes.position
    const point = [0, 0, 0]
    for (let i = 0; i < at.count; i += 1) {
        const [u, puff] = columns[i % columns.length]
        const [v, end] = rows[Math.floor(i / columns.length)]
        point[0] = position[0] + (u - 0.5) * size[0]
        point[along] = position[along] + (v - 0.5) * size[along]
        point[out] = position[out] + face * size[out] / 2 * puff * end
        at.setXYZ(i, ...point)
    }
    // Rows run down the plane: turned round where that leaves it inside out.
    if ((out === 1) !== (face > 0)) geometry.index.array.forEach((_, i, all) => { if (i % 3 === 0) [all[i], all[i + 1]] = [all[i + 1], all[i]] })
    const { array } = geometry.index
    const seam = across.length + 1
    const pads = []
    for (let i = 0; i < array.length; i += 3) {
        const [low, high] = [0, 1, 2].reduce(([least, most], k) => [Math.min(least, array[i + k] % columns.length), Math.max(most, array[i + k] % columns.length)], [Infinity, -1])
        if (Math.floor(low / seam) === Math.floor(high / seam)) pads.push(array[i], array[i + 1], array[i + 2])
    }
    geometry.setIndex(pads)
    geometry.computeVertexNormals()
    return planarUV(geometry, TILE.fabric)
}
const bar = (position, size) => {
    const axis = size.indexOf(Math.max(...size))
    const [across, deep] = [size[(axis + 1) % 3], size[(axis + 2) % 3]]
    return tube((across + deep) / 4, size[axis], 'xyz'[axis], position, { segments: 5 })
}
const hoop = (radius, tube, around, sides, treads) => {
    const geometry = new THREE.TorusGeometry(radius, tube, sides, around)
    const uv = geometry.attributes.uv
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * treads, treads < 9 ? uv.getY(i) : uv.getY(i) * 0.2)
    return geometry
}
function plainWheel(side) {
    // Spokes thinner than a pixel: flat strips, seen from both faces.
    const spokes = Array.from({ length: 20 }, (_, i) => [0, Math.PI].map(turned => planarUV(new THREE.PlaneGeometry(0.25, 0.0064), TILE.metal)
        .rotateX(turned).translate(0.152, 0, 0).rotateZ((i % 2 ? 0.34 : -0.34) * 0.35).translate(0, 0, (i % 4 < 2 ? 1 : -1) * 0.006).rotateZ(i * Math.PI / 10))).flat()
    return {
        metal: merge([hoop(0.283, 0.014, 20, 3, 9), hoop(0.287, 0.0085, 20, 3, 9).translate(0, 0, side * 0.031),
            tube(0.035, 0.066, 'z', [0, 0, 0], { segments: 8 }), ...spokes]),
        tyre: hoop(0.325, 0.035, 22, 4, 8),
    }
}
const plainBooster = lathe([[0, 0.392, 0], [0.057, 0.4, 0.016], [0.036, 0.41, 0.04], [0.048, 0.435, 0.1], [BOOSTER_RADIUS, 0.46, 0.16],
    [BOOSTER_RADIUS, 0.595, 0.55], [0.03, 0.615, 0.6]], 8)
const plainNozzle = lathe([[0.034, 0.612, 0.6], [BELL.r0, BELL.z0, 0.62], [bellRadius(0.45), 0.66, 0.66], [BELL.r1, BELL.z1 + 0.0015, 0.7],
    [bellRadius(0.3) - BELL.wall, bellInnerZ(0.3), 0.715], [0, BELL.z0 + 0.006, 0.72]], 8)

export const PLAIN = {
    SEAT: merge([
        ...[1, -1].map(face => swell([0, 0.555, 0], [0.7, 0.1, 0.65], 5, 1, face)),
        box([0, 0.545, 0], [0.692, 0.05, 0.642], TILE.fabric),
        ...[1, -1].map(face => swell([0, 0.875, 0.3], [0.7, 0.57, 0.1], 5, 2, face)),
        box([0, 0.875, 0.3], [0.694, 0.56, 0.036], TILE.fabric),
        planarUV(new RoundedBoxGeometry(0.7, 0.08, 0.1, 1, 0.034).translate(0, 1.19, 0.3), TILE.fabric),
        ...ARMRESTS.map(position => box(position, [armrestWidth, armrestHeight, armrestDepth], TILE.fabric)),
    ]),
    FRAME: merge([
        bar([0, 0.34, 0.2], [0.78, 0.045, 0.05]),
        ...SIDES.flatMap(side => [
            bar([side * 0.39, 0.6, -0.25], [0.035, 0.48, 0.035]),
            bar([side * 0.38, 0.86, 0.316], [0.038, 0.61, 0.05]),
            bar([side * 0.33, 0.35, -0.36], [0.04, 0.4, 0.045]),
            bar([side * 0.375, 0.56, 0.03], [0.03, 0.03, 0.6]),
            bar([side * 0.39, 0.7075, 0.1], [0.03, 0.265, 0.03]),
            box([side * 0.39, 0.455, 0.2], [0.012, 0.25, 0.24], TILE.metal),
            bar([side * 0.39, 0.375, -0.38], [0.034, 0.034, 0.26]),
            box([side * 0.39, 0.29, -0.49], [0.036, 0.11, 0.036], TILE.metal),
            ...[-1, 1].map(face => box([side * 0.39 + face * 0.04, 0.178, -0.49], [0.008, 0.146, 0.04], TILE.metal)),
            // The caster is open between its spokes, or it reads as another wheel altogether.
            box([side * 0.39, 0.115, -0.49], [0.012, 0.148, 0.012], TILE.metal),
            box([side * 0.39, 0.115, -0.49], [0.012, 0.012, 0.148], TILE.metal),
            hoop(0.071, 0.01, 8, 3, 2).rotateY(Math.PI / 2).translate(side * 0.39, 0.115, -0.49),
            // The clamps that hold the boosters' rails.
            ...PACK.rails.map(y => box([side * 0.38, y, 0.335], [0.056, 0.046, 0.11], TILE.metal)),
        ]),
        ...PACK.rails.map(y => bar([0, y, PACK.railZ], [0.79, 0.022, 0.022])),
        ...SIDES.flatMap(side => [0.48, 0.565].map(z => lathe([[0.0548, z - 0.008, 0], [0.0548, z + 0.008, 0.1]], 10, 2).translate(side * BOOSTER_X, BOOSTER_Y, 0))),
        box([0, BOOSTER_Y, 0.565], [0.19, 0.02, 0.024], TILE.metal),
    ]),
    RUBBER: merge([
        ...SIDES.flatMap(side => [box([side * 0.38, 1.12, 0.434], [0.052, 0.048, 0.188], 0.05), box([side * 0.18, 0.17, -0.575], [0.218, 0.028, 0.248], 0.08)]
            .map(part => {
                const uv = part.attributes.uv
                for (let i = 0; i < uv.count; i += 1) uv.setY(i, 0.5 + 0.05 * Math.sin(uv.getY(i) * 7))
                return part
            })),
        ...SIDES.map(side => hoop(0.093, 0.022, 12, 4, 3).rotateY(Math.PI / 2).translate(side * 0.39, 0.115, -0.49)),
    ]),
    PACK: merge([
        ...SIDES.flatMap(side => [plainBooster, plainNozzle].map(part => part.clone().translate(side * BOOSTER_X, BOOSTER_Y, 0))),
        atlasBox(new THREE.BoxGeometry(PACK.plate.width, PACK.plate.height, PACK.plate.depth).translate(0, PACK.plate.y, PACK.plate.z), [0, 0.72, 1, 1]),
        atlasBox(new THREE.BoxGeometry(0.11, 0.05, 0.05).translate(0, 0.965, 0.42), [0.4, 0.9, 0.6, 0.97]),
    ]),
    WHEELS: Object.fromEntries(SIDES.map(side => [side, plainWheel(side)])),
}
