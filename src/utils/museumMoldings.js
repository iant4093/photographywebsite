import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MUSEUM_DIMENSIONS, MUSEUM_PORTAL, MUSEUM_VAULT, museumDoorAssemblyPose, museumVaultHeightAt, museumRoomRibXs } from './museumLayout'
import { createMuseumArchBand } from './museumArchitecture'
import { createMuseumRoundedBox } from './museumPlainGeometry'
import { ALBUM_ARCH_DEPTH, ALBUM_DOOR_HALF_WIDTH, ALBUM_HANG_HEIGHT } from './museumAlbumWing'

// Procedural architectural joinery. Every moulding is a 2D cross-section
// swept along a path, so one profile reads correctly at any run length and
// one instanced draw covers every run of it in a room, hall or album wing.
//
// A profile is a polyline of [p, w] points: p is the projection from the
// surface it is fixed to and w runs across the moulding (height for a wall
// moulding). It starts and ends on the surface (p = 0) and is ordered so the
// solid lies to the right when walking from the first point to the last.
// Each point may carry a tone, the vertex colour for the segment it starts;
// the instance colour multiplies it, so one draw carries shaded fillets,
// darker plinths and brass inlays.

const DEG = Math.PI / 180
const SMOOTH_ANGLE = 38 * DEG

export function profileArc(centerP, centerW, radius, fromDegrees, toDegrees, segments, tone) {
    return Array.from({ length: segments + 1 }, (_, index) => {
        const angle = (fromDegrees + ((toDegrees - fromDegrees) * index / segments)) * DEG
        return [centerP + Math.cos(angle) * radius, centerW + Math.sin(angle) * radius, tone]
    })
}

function normalizeProfile(points) {
    const result = []
    let tone = 1
    for (const point of points.flat(0)) {
        const [p, w, nextTone] = point
        if (nextTone !== undefined) tone = nextTone
        const previous = result.at(-1)
        if (previous && Math.abs(previous.p - p) < 1e-6 && Math.abs(previous.w - w) < 1e-6) {
            previous.tone = tone
            continue
        }
        result.push({ p, w, tone })
    }
    return result
}

// Splits a profile into runs that share vertices (and so smooth normals):
// a run breaks at a crease or a change of tone.
function profileRuns(profile) {
    const runs = []
    let run = [profile[0]]
    for (let index = 1; index < profile.length; index += 1) {
        run.push(profile[index])
        const next = profile[index + 1]
        if (!next) break
        const a = profile[index - 1]
        const b = profile[index]
        const angleA = Math.atan2(b.w - a.w, b.p - a.p)
        const angleB = Math.atan2(next.w - b.w, next.p - b.p)
        let turn = Math.abs(angleB - angleA)
        if (turn > Math.PI) turn = (Math.PI * 2) - turn
        if (turn > SMOOTH_ANGLE || Math.abs(next.tone - b.tone) > 1e-6 || Math.abs(b.tone - a.tone) > 1e-6) {
            runs.push(run)
            run = [b]
        }
    }
    if (run.length > 1) runs.push(run)
    return runs
}

function sampleAt(sample, point) {
    return [
        sample.position[0] + (sample.w[0] * point.w) + (sample.p[0] * point.p),
        sample.position[1] + (sample.w[1] * point.w) + (sample.p[1] * point.p),
        sample.position[2] + (sample.w[2] * point.w) + (sample.p[2] * point.p),
    ]
}

function toneColor(tone) {
    return Array.isArray(tone) ? tone : [tone, tone, tone]
}

// pieces: arrays of samples { position, w, p } (w and p need not be unit,
// which lets a mitred corner sample land on the bisector). Pieces are
// separated so normals never average around a hard corner.
export function sweepMoldingProfile(points, pieces, { caps = true } = {}) {
    const profile = normalizeProfile(points)
    const runs = profileRuns(profile)
    const positions = []
    const colors = []
    const indices = []
    let base = 0
    for (const samples of pieces) {
        for (const run of runs) {
            for (const sample of samples) {
                for (const point of run) {
                    positions.push(...sampleAt(sample, point))
                }
            }
            for (let index = 0; index < run.length; index += 1) {
                // The colour of the segment leaving a vertex, except the last.
                const color = toneColor(run[Math.min(index, run.length - 2)].tone)
                for (let sample = 0; sample < samples.length; sample += 1) {
                    const offset = (base + (sample * run.length) + index) * 3
                    colors[offset] = color[0]
                    colors[offset + 1] = color[1]
                    colors[offset + 2] = color[2]
                }
            }
            for (let sample = 0; sample < samples.length - 1; sample += 1) {
                for (let index = 0; index < run.length - 1; index += 1) {
                    const a = base + (sample * run.length) + index
                    const b = a + run.length
                    const c = b + 1
                    const d = a + 1
                    indices.push(a, b, c, a, c, d)
                }
            }
            base += samples.length * run.length
        }
    }
    let geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    if (caps) {
        const first = pieces[0][0]
        const last = pieces.at(-1).at(-1)
        const contour = profile.map(point => new THREE.Vector2(point.w, point.p))
        const triangles = THREE.ShapeUtils.triangulateShape(contour, [])
        const capParts = [geometry]
        for (const [sample, outward] of [[first, -1], [last, 1]]) {
            const capPositions = []
            const capColors = []
            const tangent = new THREE.Vector3(...sample.w).cross(new THREE.Vector3(...sample.p)).normalize().multiplyScalar(outward)
            const color = toneColor(profile[0].tone)
            for (const [i, j, k] of triangles) {
                const vertices = [i, j, k].map(index => new THREE.Vector3(...sampleAt(sample, profile[index])))
                const normal = new THREE.Vector3().subVectors(vertices[1], vertices[0])
                    .cross(new THREE.Vector3().subVectors(vertices[2], vertices[0]))
                if (normal.dot(tangent) < 0) vertices.reverse()
                for (const vertex of vertices) {
                    capPositions.push(vertex.x, vertex.y, vertex.z)
                    capColors.push(...color)
                }
            }
            const cap = new THREE.BufferGeometry()
            cap.setAttribute('position', new THREE.Float32BufferAttribute(capPositions, 3))
            cap.setAttribute('color', new THREE.Float32BufferAttribute(capColors, 3))
            cap.computeVertexNormals()
            capParts.push(cap)
        }
        geometry = mergeGeometries(capParts.map(part => (part.index ? part.toNonIndexed() : part)), false)
        capParts.forEach(part => part.dispose())
    }
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
}

// A unit-length run along local X (-0.5..0.5); w is local Y and p local Z.
// Instances scale X to the run length: profile normals are unaffected.
export function straightMoldingGeometry(points, { caps = true } = {}) {
    const piece = [-0.5, 0.5].map(x => ({ position: [x, 0, 0], w: [0, 1, 0], p: [0, 0, 1] }))
    return sweepMoldingProfile(points, [piece], { caps })
}

// A moulding returned around the three exposed faces of a pier of the given
// half-width and projection, mitred at both front corners. Local X runs
// along the wall, Y is height and Z points away from the wall.
export function wrappedMoldingGeometry(points, halfWidth, projection) {
    // Travelling left return → front → right return with W = +Y keeps
    // T × W = P (outward) on every piece. Corner samples use the unnormalised
    // bisector so every profile offset lands exactly on the mitre.
    const corner = side => ({ position: [side * halfWidth, 0, projection], w: [0, 1, 0], p: [side, 0, 1] })
    const pieces = [
        [{ position: [-halfWidth, 0, 0], w: [0, 1, 0], p: [-1, 0, 0] }, corner(-1)],
        [corner(-1), corner(1)],
        [corner(1), { position: [halfWidth, 0, 0], w: [0, 1, 0], p: [1, 0, 0] }],
    ]
    return sweepMoldingProfile(points, pieces, { caps: false })
}

// The common arch used by every museum doorway: x = (r + w)cosθ,
// y = spring + (rise + w)sinθ, with optional vertical jambs to the floor.
export function archMoldingPieces({ radius, rise, springY, jambBottomY = null, segments = 40, startAngle = 180, endAngle = 0 }) {
    const samples = []
    const P = [0, 0, 1]
    if (jambBottomY !== null && startAngle === 180) {
        samples.push({ position: [-radius, jambBottomY, 0], w: [-1, 0, 0], p: P })
    }
    for (let index = 0; index <= segments; index += 1) {
        const angle = (startAngle + ((endAngle - startAngle) * index / segments)) * DEG
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        // w grows radially in the same parametrisation as createMuseumArchBand.
        samples.push({ position: [radius * cos, springY + (rise * sin), 0], w: [cos, (rise / radius) * sin, 0], p: P })
    }
    if (jambBottomY !== null && endAngle === 0) {
        samples.push({ position: [radius, jambBottomY, 0], w: [1, 0, 0], p: P })
    }
    return [samples]
}

// ---------------------------------------------------------------- profiles

const SHADE = 0.8
const DEEP = 0.68

// Skirting, flat wainscot field and dado rail in one section. The rail top is
// 0.792 m: below every plaque, picture-light wash and frame in the museum.
export const BASE_PROFILE_TOP = 0.792
export const BASE_PROFILE_DEPTH = 0.076
export const BASE_FIELD_DEPTH = 0.016
export const BASE_FIELD = Object.freeze({ bottom: 0.228, top: 0.69 })
export const SKIRTING_TOP = 0.228
const SKIRTING_POINTS = [
    [0, 0, 0.62],
    [0.046, 0],
    [0.046, 0.17, 0.66],
    ...profileArc(0.03, 0.17, 0.016, 0, 90, 3, 0.72).slice(1),
    [0.03, 0.2, SHADE * 0.72],
    ...profileArc(0.03, 0.212, 0.012, -90, -180, 3, 0.6).slice(1),
    [0.018, 0.222, 0.66],
    [BASE_FIELD_DEPTH, SKIRTING_TOP],
]
const SKIRTING_PROFILE = [...SKIRTING_POINTS, [0, SKIRTING_TOP, 0.66]]
const BASE_PROFILE = [
    ...SKIRTING_POINTS,
    [BASE_FIELD_DEPTH, SKIRTING_TOP, 0.9],
    [BASE_FIELD_DEPTH, BASE_FIELD.top, 0.84],
    ...profileArc(0.036, BASE_FIELD.top, 0.02, 180, 90, 3, 0.84).slice(1),
    [0.05, 0.712, 1.02],
    ...profileArc(0.05, 0.738, 0.026, -90, 90, 6, 1.04).slice(1),
    [0.042, 0.77, SHADE],
    [0.042, 0.78, 0.95],
    ...profileArc(0.042, BASE_PROFILE_TOP, 0.012, -90, -180, 2, SHADE).slice(1),
    [0, BASE_PROFILE_TOP, SHADE],
]

// Raised bolection mould framing each wainscot panel.
export const PANEL_MOULD_WIDTH = 0.05
const PANEL_MOULD_PROFILE = [
    [0, 0, SHADE],
    ...profileArc(0, 0.016, 0.016, -90, 0, 3, 0.9).slice(1),
    [0.022, 0.022, 1.06],
    ...profileArc(0.012, 0.032, 0.014, -30, 90, 4, 1.06).slice(1),
    [0.008, 0.046, SHADE],
    [0.004, PANEL_MOULD_WIDTH, SHADE],
    [0, PANEL_MOULD_WIDTH, SHADE],
]

// Room crown: architrave bead and fascia, ogee, deep cove and a corona
// ledge carrying the existing cove light. Heights are relative to the top.
export const ROOM_CROWN = Object.freeze({ top: 5.94, height: 0.38, depth: 0.178 })
const ROOM_CROWN_PROFILE = [
    [0, -0.38, SHADE],
    ...profileArc(0, -0.366, 0.014, -90, 90, 4, 1.04).slice(1),
    [0.008, -0.352, 0.96],
    [0.022, -0.346, 0.96],
    [0.022, -0.28, SHADE],
    ...profileArc(0.022, -0.262, 0.018, -90, 0, 3, 0.94).slice(1),
    ...profileArc(0.058, -0.244, 0.018, 180, 90, 3, 0.86).slice(1),
    [0.064, -0.226, 1.02],
    [0.064, -0.218, SHADE],
    ...profileArc(0.15, -0.218, 0.086, 180, 90, 6, 0.9).slice(1),
    [0.156, -0.132, 1],
    [0.17, -0.12, 1.02],
    [0.17, -0.032, 1.04],
    ...profileArc(0.17, -0.02, 0.012, -90, 90, 3, 1.06).slice(1),
    [0.158, -0.008, 1.0],
    [0.158, 0, 1.0],
    [0, 0, 1.0],
]

// Hall entablature at the vault impost. It sits above every door sign
// (top 5.86 m) and dies into the vault behind its cymatium.
export const HALL_CORNICE = Object.freeze({ bottom: 5.9, top: 6.38, depth: 0.322 })
const HALL_CORNICE_PROFILE = [
    [0, 0, SHADE],
    [0.026, 0],
    [0.026, 0.062, 0.98],
    [0.034, 0.068],
    [0.034, 0.1, 1.02],
    ...profileArc(0.034, 0.112, 0.012, -90, 90, 3, 1.04).slice(1),
    [0.03, 0.124, 0.9],
    [0.03, 0.198, 0.9],
    ...profileArc(0.03, 0.198, 0.04, -90, 0, 4, 1.02).map(([p, w, tone]) => [p, w + 0.04, tone]).slice(1),
    [0.078, 0.244, SHADE],
    [0.09, 0.248, 0.86],
    [0.09, 0.27, 0.86],
    [0.2, 0.27, DEEP],
    [0.214, 0.276, 1.0],
    [0.214, 0.346, 1.04],
    [0.222, 0.352, 1.0],
    ...profileArc(0.222, 0.4, 0.048, -90, 0, 4, 1.04).slice(1),
    ...profileArc(0.318, 0.4, 0.048, 180, 90, 4, 0.94).slice(1),
    [0.322, 0.452, 1.0],
    [0.322, 0.47, 1.0],
    [0, 0.48, 1.0],
]

// Pilaster parts, wrapped around a shaft of half-width 0.25 and 0.06 m
// projection. The shaft stays inside the 0.07 m camera-height envelope;
// only the plinth (below 0.45 m) and capital (above 5.5 m) step further.
export const HALL_PILASTER = Object.freeze({ halfWidth: 0.25, projection: 0.06, capitalBottom: 5.5 })
const PILASTER_SHAFT_PROFILE = [[0, 0.44, 1.0], [0, HALL_PILASTER.capitalBottom, 1.0]]
const PILASTER_BASE_PROFILE = [
    [0, 0, 0.66],
    [0.06, 0],
    [0.06, 0.26],
    [0.052, 0.27, 0.76],
    ...profileArc(0.03, 0.3, 0.03, -90, 90, 5, 1.0).slice(1),
    [0.016, 0.334, SHADE],
    ...profileArc(0.016, 0.352, 0.018, -90, 90, 4, 1.02).slice(1),
    [0.008, 0.376, SHADE],
    ...profileArc(0.008, 0.396, 0.02, -90, -180, 3, 0.9).slice(1),
    [0, 0.44, 0.9],
]
const PILASTER_CAPITAL_PROFILE = [
    [0, 5.5, SHADE],
    ...profileArc(0, 5.514, 0.014, -90, 90, 4, 1.04).slice(1),
    [0.006, 5.53, 0.94],
    [0.006, 5.66, 0.94],
    ...profileArc(0.006, 5.72, 0.06, -90, 0, 5, 1.02).map(([p, w, tone]) => [p, w, tone]).slice(1),
    [0.066, 5.73, 0.9],
    [0.074, 5.74],
    [0.074, 5.81, 1.04],
    [0.082, 5.816],
    [0.082, 5.9, 1.0],
    [0, 5.9, 1.0],
]

// Transverse arch bands and coffer ribs under the hall vault. p points
// toward the vault axis; w runs along the hall.
const HALL_RIB_PROFILE = [
    [0, -0.25, SHADE],
    [0.03, -0.25],
    ...profileArc(0.03, -0.215, 0.035, -90, 0, 3, 0.92).map(([p, w, tone]) => [p, w, tone]).slice(1),
    [0.065, -0.2, 0.96],
    [0.1, -0.19],
    [0.13, -0.17, 1.0],
    [0.13, 0.17, 0.96],
    [0.1, 0.19],
    [0.065, 0.2, 0.92],
    ...profileArc(0.03, 0.215, 0.035, 0, 90, 3, SHADE).slice(1),
    [0, 0.25, SHADE],
]
const COFFER_RIB_PROFILE = [
    [0, -0.09, SHADE],
    ...profileArc(0, -0.07, 0.02, -90, 0, 2, 0.86).slice(1),
    [0.035, -0.06, 0.96],
    [0.07, -0.05],
    [0.075, -0.04, 1.0],
    [0.075, 0.04, 0.96],
    [0.07, 0.05],
    [0.035, 0.06, 0.86],
    ...profileArc(0, 0.07, 0.02, 0, 90, 2, SHADE).slice(1),
    [0, 0.09, SHADE],
]

// Archivolt: stepped fasciae and an ogee nosing outside a doorway band.
const ARCHIVOLT_PROFILE = [
    [0, 0, SHADE],
    [0.012, 0],
    [0.018, 0.012, 1.0],
    [0.018, 0.04, 0.92],
    [0.03, 0.046],
    [0.03, 0.075, 1.02],
    ...profileArc(0.03, 0.09, 0.015, -90, 0, 2, 1.02).slice(1),
    ...profileArc(0.075, 0.105, 0.03, 180, 90, 3, 0.9).slice(1),
    [0.075, 0.135, SHADE],
    [0, 0.135, SHADE],
]

// Doorcase architrave (a flat casing with a back band and bead).
export const DOORCASE = Object.freeze({ width: 0.26, depth: 0.084 })
const DOORCASE_PROFILE = [
    [0, 0, SHADE],
    ...profileArc(0.008, 0.008, 0.008, 180, 90, 2, 1.04).slice(1),
    [0.02, 0.016, 1.0],
    [0.024, 0.06, 0.94],
    [0.034, 0.066],
    [0.036, 0.15, 1.0],
    [0.05, 0.16],
    [0.052, 0.2, 1.02],
    [0.066, 0.208],
    ...profileArc(0.066, 0.226, 0.018, -90, 0, 2, 1.04).slice(1),
    [0.072, DOORCASE.width - 0.012],
    [0.06, DOORCASE.width, SHADE],
    [0, DOORCASE.width, SHADE],
]

// Album wing crown, relative to the ceiling (w = 0).
export const ALBUM_CROWN = Object.freeze({ height: 0.46, depth: 0.2 })
const ALBUM_CROWN_PROFILE = [
    [0, -0.46, SHADE],
    ...profileArc(0, -0.448, 0.012, -90, 90, 3, 1.04).slice(1),
    [0.018, -0.436, 0.96],
    [0.018, -0.35, 0.96],
    [0.03, -0.344],
    [0.03, -0.3, 1.02],
    ...profileArc(0.03, -0.27, 0.03, -90, 0, 3, 1.0).slice(1),
    [0.07, -0.24, SHADE],
    ...profileArc(0.17, -0.24, 0.1, 180, 90, 6, 0.86).slice(1),
    [0.17, -0.13, 1.0],
    [0.2, -0.12, 1.04],
    [0.2, -0.05, 1.04],
    ...profileArc(0.2, -0.035, 0.015, -90, 90, 3, 1.0).slice(1),
    [0.18, -0.016, 0.92],
    [0.18, 0, 0.92],
    [0, 0, 0.92],
]

// -------------------------------------------------------------- geometries

const geometryCache = new Map()
function cached(key, build) {
    let geometry = geometryCache.get(key)
    if (!geometry) {
        geometry = build()
        geometryCache.set(key, geometry)
    }
    return geometry
}

// Plain versions of the mouldings overhead, for down the hall: every third line
// of the profile, and half the steps round.
const PLAIN_MOLDINGS = {
    hallRib: () => createVaultRibGeometry(thinned(HALL_RIB_PROFILE), 12),
    vaultCofferRib: () => createVaultRibGeometry(thinned(COFFER_RIB_PROFILE), 9),
    hallArchivolt: () => createHallArchivoltGeometry(true),
    rosette: () => turnedGeometry([[-0.01, ROSETTE.radius, SHADE], [0.05, 0.1, 1], [ROSETTE.drop, 0, 1.06]], 0, 6),
    vaultMedallion: () => createVaultMedallionGeometry(true),
    pilaster: () => createPilasterGeometry(true),
    flatMedallion: () => createFlatMedallionGeometry(true),
    albumArchivolt: () => createAlbumArchivoltGeometry(true),
    base: () => straightMoldingGeometry(simplified(BASE_PROFILE)),
    roomCrown: () => straightMoldingGeometry(simplified(ROOM_CROWN_PROFILE)),
    albumCrown: () => straightMoldingGeometry(simplified(ALBUM_CROWN_PROFILE)),
    hallCornice: () => straightMoldingGeometry(simplified(HALL_CORNICE_PROFILE)),
    panel: () => straightMoldingGeometry(simplified(PANEL_MOULD_PROFILE)),
    raised: () => createBlockGeometry(),
    portalStone: () => toned(createMuseumArchBand(0, MUSEUM_PORTAL.bandWidth, MUSEUM_PORTAL.depth, 14)),
}
// A profile without the points that stand less than a few millimetres off the
// line between those either side: its flats and steps stay where they are.
function simplified(profile, tolerance = 0.007) {
    if (profile.length < 3) return profile
    const [[p0, w0], [p1, w1]] = [profile[0], profile.at(-1)]
    const length = Math.hypot(p1 - p0, w1 - w0) || 1
    let [farthest, at] = [0, 0]
    profile.forEach(([p, w], index) => {
        const off = Math.abs((p - p0) * (w1 - w0) - (w - w0) * (p1 - p0)) / length
        if (off > farthest) [farthest, at] = [off, index]
    })
    return farthest < tolerance ? [profile[0], profile.at(-1)] : [...simplified(profile.slice(0, at + 1), tolerance), ...simplified(profile.slice(at), tolerance).slice(1)]
}
const thinned = profile => profile.filter((_, index) => index % 3 === 0 || index === profile.length - 1)
export const museumPlainMolding = name => (PLAIN_MOLDINGS[name] ? `${name}*` : null)

export function museumMoldingGeometry(name) {
    if (name.endsWith('*')) return cached(name, PLAIN_MOLDINGS[name.slice(0, -1)])
    switch (name) {
    case 'base': return cached(name, () => straightMoldingGeometry(BASE_PROFILE))
    case 'skirting': return cached(name, () => straightMoldingGeometry(SKIRTING_PROFILE))
    case 'panel': return cached(name, () => straightMoldingGeometry(PANEL_MOULD_PROFILE))
    case 'roomCrown': return cached(name, () => straightMoldingGeometry(ROOM_CROWN_PROFILE))
    case 'hallCornice': return cached(name, () => straightMoldingGeometry(HALL_CORNICE_PROFILE))
    case 'albumCrown': return cached(name, () => straightMoldingGeometry(ALBUM_CROWN_PROFILE))
    case 'doorcase': return cached(name, () => straightMoldingGeometry(DOORCASE_PROFILE))
    case 'cofferRib': return cached(name, () => straightMoldingGeometry(COFFER_RIB_PROFILE))
    case 'pilaster': return cached(name, () => createPilasterGeometry())
    case 'hallRib': return cached(name, () => createVaultRibGeometry(HALL_RIB_PROFILE, 24))
    case 'vaultCofferRib': return cached(name, () => createVaultRibGeometry(COFFER_RIB_PROFILE, 17))
    case 'hallArchivolt': return cached(name, () => createHallArchivoltGeometry())
    case 'albumArchivolt': return cached(name, () => createAlbumArchivoltGeometry())
    case 'rosette': return cached(name, () => createRosetteGeometry())
    case 'vaultMedallion': return cached(name, () => createVaultMedallionGeometry())
    case 'flatMedallion': return cached(name, () => createFlatMedallionGeometry())
    case 'block': return cached(name, () => createBlockGeometry())
    case 'raised': return cached(name, () => toned(createMuseumRoundedBox(1, 1, 1, 2, 0.045)))
    case 'portalStone': return cached(name, () => toned(createMuseumArchBand(0, MUSEUM_PORTAL.bandWidth, MUSEUM_PORTAL.depth)))
    default: throw new Error(`Unknown moulding ${name}`)
    }
}

function createPilasterGeometry(plain = false) {
    const { halfWidth, projection } = HALL_PILASTER
    const parts = [PILASTER_SHAFT_PROFILE, PILASTER_BASE_PROFILE, PILASTER_CAPITAL_PROFILE]
        .map(profile => wrappedMoldingGeometry(plain ? simplified(profile) : profile, halfWidth, projection))
    const geometry = mergeGeometries(parts.map(part => part.toNonIndexed()), false)
    parts.forEach(part => part.dispose())
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
}

// Arch-band ribs under the vault: the vault circle, offset into the hall by
// the profile projection, between the two cornice tops. Local Z is the hall
// axis; instances translate along it.
export const HALL_VAULT_SPRING = (() => {
    const y = HALL_CORNICE.top
    const x = Math.sqrt((MUSEUM_VAULT.radius ** 2) - ((y - MUSEUM_VAULT.centerY) ** 2))
    return Object.freeze({ x, y, angle: Math.acos(x / MUSEUM_VAULT.radius) })
})()

export const VAULT_SEAT = 0.006

function createVaultRibGeometry(profile, segments = 36) {
    const samples = []
    const start = Math.PI - HALL_VAULT_SPRING.angle
    const end = HALL_VAULT_SPRING.angle
    for (let index = 0; index <= segments; index += 1) {
        const angle = start + ((end - start) * index / segments)
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        // Travelling left to right: T × W = P with W = +Z and P inward.
        // Seated 6 mm behind the faceted vault so no sliver can open.
        const radius = MUSEUM_VAULT.radius + VAULT_SEAT
        samples.push({
            position: [radius * cos, MUSEUM_VAULT.centerY + (radius * sin), 0],
            w: [0, 0, 1],
            p: [-cos, -sin, 0],
        })
    }
    return sweepMoldingProfile(profile, [samples])
}


// ---------------------------------------------------------------- doorways

// The hall archivolt is a moulded outer edge on the face of the existing
// doorway band (radially inside it, so the crown stays below the sign) with
// a keystone. Local frame matches museumDoorAssemblyPose().trim.
export const HALL_ARCHIVOLT = Object.freeze({
    radiusOffset: 0.25,
    keystoneHalfAngle: 6,
    // Barely above the band and only 4.5 cm proud of it: the sign's surround
    // starts 9 cm higher and its gilt frame stands 0.29 m off the wall, so
    // the keystone never reads as touching it, even from below.
    keystoneTop: MUSEUM_PORTAL.springHeight + MUSEUM_PORTAL.rise + MUSEUM_PORTAL.bandWidth + 0.012,
    keystoneInner: -0.06,
    keystoneDepth: MUSEUM_PORTAL.depth + 0.045,
})

function boxFaces(corners, tone = 1) {
    const faces = [[4, 5, 6, 7], [1, 0, 3, 2], [0, 4, 7, 3], [5, 1, 2, 6], [3, 7, 6, 2], [0, 1, 5, 4]]
    const positions = []
    for (const face of faces) {
        const [a, b, c, d] = face.map(index => corners[index])
        positions.push(...a, ...b, ...c, ...a, ...c, ...d)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(positions.length).fill(tone), 3))
    geometry.computeVertexNormals()
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
}

function createKeystone({ radius, rise, springY, inner, outer, halfAngle, depth, faceDepth }) {
    // A tapered voussoir with radial sides and a level top; its face stands
    // proud of the band it locks.
    const point = (angle, offset, z) => [
        (radius + offset) * Math.cos(angle * DEG),
        springY + ((rise + offset) * Math.sin(angle * DEG)),
        z,
    ]
    const a0 = 90 + halfAngle
    const a1 = 90 - halfAngle
    const back = faceDepth - depth
    const corners = [
        point(a0, inner, back), point(a1, inner, back), point(a1, outer, back), point(a0, outer, back),
        point(a0, inner, faceDepth), point(a1, inner, faceDepth), point(a1, outer, faceDepth), point(a0, outer, faceDepth),
    ]
    const topY = springY + rise + outer
    for (const index of [2, 3, 6, 7]) corners[index][1] = topY
    return boxFaces(corners, 1.06)
}

function createBlock(width, height, depth, x, y, z, tone = 1) {
    const corners = []
    for (const [dx, dy, dz] of [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]) {
        corners.push([x + (dx * width / 2), y + (dy * height / 2), z + (dz * depth / 2)])
    }
    return boxFaces(corners, tone)
}

function mergeParts(parts) {
    const geometry = mergeGeometries(parts.map(part => (part.index ? part.toNonIndexed() : part)), false)
    parts.forEach(part => part.dispose())
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
}

function createHallArchivoltGeometry(plain = false) {
    const radius = MUSEUM_DIMENSIONS.doorwayWidth / 2
    const offset = HALL_ARCHIVOLT.radiusOffset
    const band = sweepMoldingProfile(plain ? thinned(ARCHIVOLT_PROFILE) : ARCHIVOLT_PROFILE, archMoldingPieces({
        radius: radius + offset,
        rise: MUSEUM_PORTAL.rise + offset,
        springY: MUSEUM_PORTAL.springHeight,
        segments: plain ? 14 : 34,
    }))
    band.translate(0, 0, MUSEUM_PORTAL.depth)
    const keystone = createKeystone({
        radius,
        rise: MUSEUM_PORTAL.rise,
        springY: MUSEUM_PORTAL.springHeight,
        inner: HALL_ARCHIVOLT.keystoneInner,
        outer: HALL_ARCHIVOLT.keystoneTop - MUSEUM_PORTAL.springHeight - MUSEUM_PORTAL.rise,
        halfAngle: HALL_ARCHIVOLT.keystoneHalfAngle,
        depth: HALL_ARCHIVOLT.keystoneDepth,
        faceDepth: HALL_ARCHIVOLT.keystoneDepth,
    })
    return mergeParts([band, keystone])
}

// Album arches: an archivolt on each face, keystone, impost blocks at the
// spring and plinth blocks at the foot. Local origin at the wall centre.
export const ALBUM_ARCH = Object.freeze({
    springY: 2.95,
    surroundRadius: ALBUM_DOOR_HALF_WIDTH + 0.17,
    wallFace: 0.12,
    keystoneTop: 2.95 + ALBUM_DOOR_HALF_WIDTH + 0.4,
    blockInner: ALBUM_DOOR_HALF_WIDTH + 0.005,
    blockWidth: 0.29,
    plinthHeight: 0.3,
})

function createAlbumArchivoltGeometry(plain = false) {
    const radius = ALBUM_ARCH.surroundRadius - 0.03
    const parts = []
    const blockX = ALBUM_ARCH.blockInner + (ALBUM_ARCH.blockWidth / 2)
    for (const face of [1, -1]) {
        const faceParts = [
            sweepMoldingProfile(plain ? thinned(ARCHIVOLT_PROFILE) : ARCHIVOLT_PROFILE, archMoldingPieces({
                radius,
                rise: radius,
                springY: ALBUM_ARCH.springY,
                jambBottomY: ALBUM_ARCH.plinthHeight,
                segments: plain ? 14 : 40,
            })).translate(0, 0, ALBUM_ARCH.wallFace),
            createKeystone({
                radius: ALBUM_DOOR_HALF_WIDTH,
                rise: ALBUM_DOOR_HALF_WIDTH,
                springY: ALBUM_ARCH.springY,
                inner: -0.03,
                outer: ALBUM_ARCH.keystoneTop - ALBUM_ARCH.springY - ALBUM_DOOR_HALF_WIDTH,
                halfAngle: 7,
                depth: 0.16,
                faceDepth: (ALBUM_ARCH_DEPTH / 2) + 0.05,
            }),
            ...[-1, 1].flatMap(side => [
                createBlock(ALBUM_ARCH.blockWidth, ALBUM_ARCH.plinthHeight, 0.11, side * blockX, ALBUM_ARCH.plinthHeight / 2, ALBUM_ARCH.wallFace + 0.055, 0.78),
                createBlock(ALBUM_ARCH.blockWidth, 0.11, 0.09, side * blockX, ALBUM_ARCH.springY - 0.055, ALBUM_ARCH.wallFace + 0.045, 1.04),
            ]),
        ]
        for (const part of faceParts) {
            if (face < 0) part.rotateY(Math.PI)
            parts.push(part)
        }
    }
    return mergeParts(parts)
}

// Doorway joinery framing an album arch on one face (wall face at z, facing
// +z or -z): a pilaster either side on a plinth with a capital, carrying a
// frieze and cornice that the keystone rises to meet. Clear of the arch's
// surround (x ±1.82), the walk reveal (nothing below head height stands
// more than 0.105 m off the 0.12 m wall face) and the crown above.
export const ALBUM_ARCH_PILASTER = Object.freeze({ x: 2.04, width: 0.32, projection: 0.07, top: 4.86, entablature: 5.0 })

function albumArchFrontispiece(z, face) {
    const { x, width, projection, top, entablature } = ALBUM_ARCH_PILASTER
    const piece = (px, y0, y1, w, depth, color) => ({ position: [px, (y0 + y1) / 2, z + face * depth / 2], rotationY: 0, size: [w, y1 - y0, depth], color })
    return [
        ...[-1, 1].flatMap(side => [
            piece(side * x, 0, 0.34, width + 0.1, projection + 0.035, '#a59680'),
            piece(side * x, 0.34, 0.4, width + 0.05, projection + 0.018, '#beb09a'),
            piece(side * x, 0.4, top, width, projection, '#c3b69f'),
            piece(side * x, top - 0.04, top + 0.03, width + 0.06, projection + 0.022, '#d2a45a'),
            piece(side * x, top + 0.03, entablature, width + 0.12, projection + 0.035, '#cfc2ac'),
        ]),
        piece(0, entablature, entablature + 0.15, (2 * x) + width + 0.16, 0.07, '#b3a58f'),
        piece(0, entablature + 0.15, entablature + 0.2, (2 * x) + width + 0.3, 0.11, '#cdbfa8'),
        piece(0, entablature + 0.2, entablature + 0.27, (2 * x) + width + 0.4, 0.14, '#d8cbb5'),
    ]
}

// Another part's shape as a moulding: no texture, and evenly toned.
function toned(source) {
    const geometry = source.index ? source.toNonIndexed() : source
    geometry.deleteAttribute('uv')
    geometry.clearGroups()
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 3).fill(1), 3))
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
}

function createBlockGeometry() {
    return createBlock(1, 1, 1, 0, 0, 0, 1)
}

// A turned ceiling ornament: the profile ([drop below the ceiling, radial
// offset from innerRadius]) swept around the local Y axis, faces down.
function turnedGeometry(points, innerRadius, segments) {
    const samples = []
    for (let index = 0; index <= segments; index += 1) {
        // Counter-clockwise seen from above: faces point down (tested).
        const angle = Math.PI * 2 * index / segments
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        samples.push({ position: [innerRadius * cos, 0, innerRadius * sin], w: [cos, 0, sin], p: [0, -1, 0] })
    }
    const geometry = sweepMoldingProfile(points, [samples], { caps: false })
    // The centre of a closed rosette is a pole: give its vertices the axis.
    const normals = geometry.getAttribute('normal')
    for (let index = 0; index < normals.count; index += 1) {
        if (Math.hypot(normals.getX(index), normals.getY(index), normals.getZ(index)) < 0.5) normals.setXYZ(index, 0, -1, 0)
    }
    return geometry
}

// Ceiling rosette for a vault coffer, hanging down from y = 0. Its rim is
// seated into the faceted vault.
export const ROSETTE = Object.freeze({ radius: 0.2, drop: 0.08 })
function createRosetteGeometry() {
    // From the rim (seated 1 cm into the vault) to the centre boss.
    return turnedGeometry([
        [-0.01, ROSETTE.radius, SHADE], [0.012, ROSETTE.radius, 0.95], [0.036, 0.13, 0.9],
        [0.068, 0.06, 1.05], [ROSETTE.drop, 0, 1.06],
    ], 0, 9)
}

// Ceiling medallion around a fixture canopy: a turned ring whose clear
// centre is wider than every canopy and housing it surrounds. y = 0 is the
// ceiling.
export const MEDALLION = Object.freeze({ inner: 0.34, outer: 0.74, depth: 0.05 })
function medallionProfile() {
    // [drop, radial offset from the inner edge]: from the outer rim at the
    // ceiling, over the turned rings, back up the inner edge.
    const span = MEDALLION.outer - MEDALLION.inner
    return [
        [-0.004, span, SHADE], [0.012, span, 0.9], [0.022, span - 0.04, 1.02], [0.026, span - 0.08, 0.92],
        [0.036, span - 0.14, 1.04], [0.044, span - 0.18, 1.04], [0.036, span - 0.26, 0.88], [0.05, span - 0.31, 1.06],
        [0.046, span - 0.36, 1.0], [0.03, 0, SHADE], [-0.004, 0, SHADE],
    ]
}

function createFlatMedallionGeometry(plain = false) {
    return turnedGeometry(plain ? thinned(medallionProfile()) : medallionProfile(), MEDALLION.inner, plain ? 14 : 32)
}

// The vault medallion follows the barrel: each vertex drops by the vault's
// fall at its x, so the ring seats without a gap. Local origin at the crown.
function createVaultMedallionGeometry(plain = false) {
    const geometry = createFlatMedallionGeometry(plain)
    const positions = geometry.getAttribute('position')
    const crown = museumVaultHeightAt(0)
    for (let index = 0; index < positions.count; index += 1) {
        const x = positions.getX(index)
        positions.setY(index, positions.getY(index) + VAULT_SEAT + museumVaultHeightAt(x) - crown)
    }
    geometry.computeVertexNormals()
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
}

// ------------------------------------------------------- placement helpers

// A wall is described by its finished surface. u runs along it, y is
// height and out is distance from the surface toward the visitor. Instances
// of the shared unit mouldings use rotationY (local +Z → the wall normal)
// and roll about that normal (for vertical members).
export function museumMoldingWall({ originX = 0, originZ = 0, normal }) {
    const [nx, nz] = normal
    const rotationY = Math.atan2(nx, nz)
    const alongX = Math.cos(rotationY)
    const alongZ = -Math.sin(rotationY)
    return {
        normal,
        rotationY,
        along: [alongX, alongZ],
        point(u, y, out = 0) {
            return [originX + (alongX * u) + (nx * out), y, originZ + (alongZ * u) + (nz * out)]
        },
        place({ u, y, length = 1, roll = 0, out = 0, size }) {
            return { position: this.point(u, y, out), rotationY, roll, length, ...(size ? { size } : {}) }
        },
    }
}

export function intervalsWithout(start, end, blocked, minimum = 0.05) {
    const sorted = blocked.map(([a, b]) => [Math.min(a, b), Math.max(a, b)]).sort((a, b) => a[0] - b[0])
    const result = []
    let cursor = start
    for (const [a, b] of sorted) {
        if (b <= cursor) continue
        if (a >= end) break
        if (a - cursor > minimum) result.push([cursor, Math.min(a, end)])
        cursor = Math.max(cursor, b)
    }
    if (end - cursor > minimum) result.push([cursor, end])
    return result
}

export function panelSeries([start, end], targetLength = 1.45, gap = 0.16) {
    const span = end - start
    if (span < 0.6) return []
    const count = Math.max(1, Math.round((span - gap) / (targetLength + gap)))
    const length = (span - (gap * (count + 1))) / count
    return Array.from({ length: count }, (_, index) => {
        const a = start + gap + (index * (length + gap))
        return [a, a + length]
    })
}

// Four bolection pieces per wainscot panel; a and b are wall u values.
// The walnut inside one of those frames: a veneered board, standing just proud of the field.
function panelVeneer(wall, a, b) {
    const [bottom, top] = [BASE_FIELD.bottom + 0.06, BASE_FIELD.top - 0.06]
    return wall.place({ u: (a + b) / 2, y: (bottom + top) / 2, out: BASE_FIELD_DEPTH + 0.004, size: [Math.abs(b - a) - 0.03, top - bottom - 0.03, 1] })
}

function panelFrameRuns(wall, a, b, bottom = BASE_FIELD.bottom + 0.06, top = BASE_FIELD.top - 0.06) {
    const height = top - bottom
    const middle = bottom + (height / 2)
    const out = BASE_FIELD_DEPTH
    return [
        wall.place({ u: (a + b) / 2, y: bottom, length: b - a, out }),
        wall.place({ u: (a + b) / 2, y: top, length: b - a, roll: Math.PI, out }),
        wall.place({ u: a, y: middle, length: height, roll: -Math.PI / 2, out }),
        wall.place({ u: b, y: middle, length: height, roll: Math.PI / 2, out }),
    ]
}

// Salon thresholds used by RoomSalonBays: between benches, or half a span
// beyond the last bench, so piers never sit on a bench's axis.
export function museumRoomSalonXs(room) {
    return room.benches.map((bench, index) => {
        const nextBench = room.benches[index + 1]
        const previousBench = room.benches[index - 1]
        if (nextBench) return (bench.position[0] + nextBench.position[0]) / 2
        if (previousBench) return bench.position[0] + ((bench.position[0] - previousBench.position[0]) / 2)
        return bench.position[0]
    })
}

// Room joinery clears: salon piers (0.48 m bases), stone rib piers (0.2 m)
// and the wall-end piers (0.22 m).
const SALON_PIER_CLEARANCE = 0.32
const RIB_PIER_CLEARANCE = 0.16
const END_PIER_CLEARANCE = 0.2

export const MUSEUM_DOORCASE = Object.freeze({
    // Clear of the curtain (±2.41 m), its rod (top 4.28 m) and the returns.
    halfOpening: (MUSEUM_DIMENSIONS.doorwayWidth / 2) + 0.16,
    headBottom: 4.36,
    plinthHeight: 0.34,
})

const OVERDOOR_DEPTH = 0.045
const ENTRANCE_PANEL_ROWS = [[1.12, 3.92], [4.2, 5.3]]

export function museumRoomMoldingLayout(room) {
    const surfaceOffset = (MUSEUM_DIMENSIONS.roomWallThickness / 2) + MUSEUM_DIMENSIONS.wallSurfaceGap
    const outerSurfaceX = room.outerX - (room.side * surfaceOffset)
    const sideSurface = (room.width / 2) - surfaceOffset
    // The room side of the hall's doorway wall.
    const entranceSurfaceX = room.side * (MUSEUM_DIMENSIONS.hallHalfWidth + (MUSEUM_DIMENSIONS.hallWallThickness / 2))
    const runStart = Math.min(entranceSurfaceX, outerSurfaceX)
    const runEnd = Math.max(entranceSurfaceX, outerSurfaceX)
    const runCenter = (runStart + runEnd) / 2
    const ribXs = museumRoomRibXs(room)
    const salonXs = museumRoomSalonXs(room)
    const pierBlocks = [
        ...ribXs.map(x => [x - RIB_PIER_CLEARANCE, x + RIB_PIER_CLEARANCE]),
        ...salonXs.map(x => [x - SALON_PIER_CLEARANCE, x + SALON_PIER_CLEARANCE]),
        ...[room.innerX + (room.side * 0.22), room.outerX - (room.side * 0.19)].map(x => [x - END_PIER_CLEARANCE, x + END_PIER_CLEARANCE]),
    ]
    const base = []
    const crown = []
    const panels = []
    const veneers = []
    const doorcase = []
    const blocks = []
    const overdoor = []

    for (const direction of [-1, 1]) {
        const wall = museumMoldingWall({ originX: runCenter, originZ: room.centerZ + (direction * sideSurface), normal: [0, -direction] })
        const toU = x => (x - runCenter) * wall.along[0]
        base.push(wall.place({ u: 0, y: 0, length: runEnd - runStart }))
        crown.push(wall.place({ u: 0, y: ROOM_CROWN.top, length: runEnd - runStart }))
        for (const interval of intervalsWithout(runStart, runEnd, pierBlocks)) {
            for (const [a, b] of panelSeries(interval)) {
                const [ua, ub] = [toU(a), toU(b)].sort((p, q) => p - q)
                panels.push(...panelFrameRuns(wall, ua, ub))
                veneers.push(panelVeneer(wall, ua, ub))
            }
        }
    }

    {
        const wall = museumMoldingWall({ originX: outerSurfaceX, originZ: room.centerZ, normal: [-room.side, 0] })
        base.push(wall.place({ u: 0, y: 0, length: sideSurface * 2 }))
        for (const [a, b] of panelSeries([-sideSurface + 0.2, sideSurface - 0.2])) {
            panels.push(...panelFrameRuns(wall, a, b))
            veneers.push(panelVeneer(wall, a, b))
        }
        crown.push(wall.place({ u: 0, y: ROOM_CROWN.top, length: sideSurface * 2 }))
    }

    {
        const wall = museumMoldingWall({ originX: entranceSurfaceX, originZ: room.centerZ, normal: [room.side, 0] })
        crown.push(wall.place({ u: 0, y: ROOM_CROWN.top, length: sideSurface * 2 }))
        const { halfOpening, headBottom, plinthHeight } = MUSEUM_DOORCASE
        const outer = halfOpening + DOORCASE.width
        const segment = sideSurface - outer
        if (segment > 0.1) {
            for (const direction of [-1, 1]) base.push(wall.place({ u: direction * (outer + (segment / 2)), y: 0, length: segment }))
        }
        const blockCenter = halfOpening + (DOORCASE.width / 2)
        const blockWidth = DOORCASE.width + 0.024
        for (const direction of [-1, 1]) {
            // Jambs stand on plinth blocks; the casing widens away from the
            // opening (roll about the wall normal).
            doorcase.push(wall.place({
                u: direction * halfOpening,
                y: (plinthHeight + headBottom) / 2,
                length: headBottom - plinthHeight,
                roll: direction > 0 ? -Math.PI / 2 : Math.PI / 2,
            }))
            const plinthDepth = DOORCASE.depth + 0.02
            blocks.push(wall.place({ u: direction * blockCenter, y: plinthHeight / 2, out: plinthDepth / 2, size: [blockWidth, plinthHeight, plinthDepth] }))
            const cornerDepth = DOORCASE.depth + 0.012
            blocks.push(wall.place({ u: direction * blockCenter, y: headBottom + (DOORCASE.width / 2), out: cornerDepth / 2, size: [blockWidth, DOORCASE.width + 0.012, cornerDepth] }))
        }
        doorcase.push(wall.place({ u: 0, y: headBottom, length: halfOpening * 2 }))
        // Frieze and cornice cap over the head.
        const capBottom = headBottom + DOORCASE.width + 0.006
        blocks.push(wall.place({ u: 0, y: capBottom + 0.06, out: 0.025, size: [(outer * 2) + 0.06, 0.12, 0.05] }))
        blocks.push(wall.place({ u: 0, y: capBottom + 0.15, out: 0.05, size: [(outer * 2) + 0.2, 0.06, 0.1] }))
        // Overdoor panel: plaster over the arched spandrel between the cap
        // and the crown (the spandrel's bevel stands 2 cm proud of the wall),
        // with a raised panel mould.
        const overdoorBottom = capBottom + 0.18
        const overdoorTop = ROOM_CROWN.top - ROOM_CROWN.height
        if (overdoorTop - overdoorBottom > 0.3) {
            const halfWidth = (MUSEUM_DIMENSIONS.doorwayWidth / 2) + 0.1
            overdoor.push(wall.place({ u: 0, y: (overdoorBottom + overdoorTop) / 2, out: OVERDOOR_DEPTH / 2, size: [halfWidth * 2, overdoorTop - overdoorBottom, OVERDOOR_DEPTH] }))
            const panelWall = { place: piece => wall.place({ ...piece, out: (piece.out || 0) + OVERDOOR_DEPTH - BASE_FIELD_DEPTH }) }
            panels.push(...panelFrameRuns(panelWall, -halfWidth + 0.16, halfWidth - 0.16, overdoorBottom + 0.12, overdoorTop - 0.12))
        }
        // Boiserie either side of the doorcase: a tall panel over the
        // wainscot and a short frieze panel under the crown, each with a
        // faintly raised, warmer field, so the plaster wall a visitor faces
        // on the way out is not one blank expanse.
        const flatWall = { place: piece => wall.place({ ...piece, out: (piece.out || 0) - BASE_FIELD_DEPTH }) }
        for (const [a, b] of panelSeries([outer + 0.1, sideSurface - 0.1], 1.7, 0.22)) {
            for (const direction of [-1, 1]) {
                const [ua, ub] = [direction * a, direction * b].sort((p, q) => p - q)
                for (const [bottom, top] of ENTRANCE_PANEL_ROWS) {
                    panels.push(...panelFrameRuns(flatWall, ua, ub, bottom, top))
                    overdoor.push({ ...wall.place({ u: (ua + ub) / 2, y: (bottom + top) / 2, out: 0.004,
                        size: [ub - ua - 0.07, top - bottom - 0.07, 0.008] }), color: '#c9b89f' })
                }
            }
        }
    }

    return { base, crown, panels, veneers, doorcase, blocks, overdoor, entranceSurfaceX, outerSurfaceX, sideSurface }
}

// Underside of the coffer inset panel (5.98 ± 0.0125).
export const ROOM_MEDALLION_Y = 5.98 - 0.0125

// Every visible fixture gets one, unless a hanging salon rib (0.36 m) or
// stone rib (0.2 m) passes within reach. Where a ring crosses the strip
// between two coffer insets it simply stands 2 cm clear of the surround.
export function museumRoomMedallions(room, fixtureXs) {
    const beams = [...museumRoomSalonXs(room), ...museumRoomRibXs(room)]
    return fixtureXs
        .filter(x => beams.every(beam => Math.abs(x - beam) > MEDALLION.outer + 0.2))
        .map(x => ({ position: [x, ROOM_MEDALLION_Y, room.centerZ], rotationY: 0 }))
}

// ------------------------------------------------------------------ hall

export const HALL_WALL_SURFACE = MUSEUM_DIMENSIONS.hallHalfWidth - (MUSEUM_DIMENSIONS.hallWallThickness / 2) - MUSEUM_DIMENSIONS.wallSurfaceGap
export const HALL_FRONT_RIB_Z = MUSEUM_DIMENSIONS.lobbyFrontZ - 0.3
// LobbyEntrance: a 0.28 m wall centred on z 13.96 m.
export const HALL_ENTRANCE_WALL_Z = 13.96 - 0.14
// The terminal wall's full-height pilasters stand 0.24 m wide at x ±4.64.
export const HALL_TERMINAL_PILASTER_INNER = MUSEUM_DIMENSIONS.hallHalfWidth - 0.16 - 0.12

export function museumHallBayBoundaries(layout) {
    const bayCount = Math.max(1, Math.ceil(layout.rooms.length / 2))
    return Array.from({ length: bayCount + 1 }, (_, index) => (
        MUSEUM_DIMENSIONS.firstBayZ + (MUSEUM_DIMENSIONS.baySpacing / 2) - (index * MUSEUM_DIMENSIONS.baySpacing)
    )).filter(z => z > layout.hallBackZ + 0.6)
}

export function museumHallChandelierZs(layout) {
    const bayCount = Math.max(1, Math.ceil(layout.rooms.length / 2))
    return [7, ...Array.from({ length: bayCount }, (_, index) => MUSEUM_DIMENSIONS.firstBayZ - (index * MUSEUM_DIMENSIONS.baySpacing))]
        .filter(z => z > layout.hallBackZ)
}

// Coffer rows along the vault: every chandelier sits centred in its coffer;
// the remaining spans divide near the pitch.
export function museumVaultCofferRibZs(layout, chandelierZs = museumHallChandelierZs(layout), pitch = 3.3) {
    const main = [...new Set([HALL_FRONT_RIB_Z, ...museumHallBayBoundaries(layout), layout.hallBackZ + 0.3])].sort((a, b) => b - a)
    const coffer = []
    for (let index = 0; index < main.length - 1; index += 1) {
        const top = main[index]
        const bottom = main[index + 1]
        const centers = chandelierZs.filter(z => z < top && z > bottom)
        const fixed = centers.flatMap(z => [z + (pitch / 2), z - (pitch / 2)]).filter(z => z < top - 0.8 && z > bottom + 0.8)
        const marks = [top, ...fixed, bottom].sort((a, b) => b - a)
        for (let mark = 0; mark < marks.length - 1; mark += 1) {
            const from = marks[mark]
            const to = marks[mark + 1]
            if (centers.some(z => z < from && z > to)) continue
            const count = Math.max(1, Math.round((from - to) / pitch))
            for (let step = 1; step < count; step += 1) coffer.push(from - ((from - to) * step / count))
        }
        coffer.push(...fixed)
    }
    return { main, coffer: [...new Set(coffer.map(z => Number(z.toFixed(4))))].sort((a, b) => b - a) }
}

// Coffer columns between the cornice tops; the centre one is on the crown.
export const VAULT_COFFER_COLUMNS = 5
const VAULT_COFFER_START = HALL_VAULT_SPRING.angle + (5 * DEG)

export function museumVaultColumnAngles(columns = VAULT_COFFER_COLUMNS) {
    const step = (Math.PI - (2 * VAULT_COFFER_START)) / columns
    return Array.from({ length: columns - 1 }, (_, index) => VAULT_COFFER_START + (step * (index + 1)))
}

export function museumVaultRosettes(ribs, chandelierZs, columns = VAULT_COFFER_COLUMNS) {
    const zs = [...ribs.main, ...ribs.coffer].sort((a, b) => b - a)
    const step = (Math.PI - (2 * VAULT_COFFER_START)) / columns
    const rosettes = []
    for (let index = 0; index < zs.length - 1; index += 1) {
        if (zs[index] - zs[index + 1] < 1.2) continue
        const z = (zs[index] + zs[index + 1]) / 2
        const hasChandelier = chandelierZs.some(value => value < zs[index] && value > zs[index + 1])
        for (let column = 0; column < columns; column += 1) {
            if (hasChandelier && column === Math.floor(columns / 2)) continue
            rosettes.push({ angle: VAULT_COFFER_START + (step * (column + 0.5)), z, depth: zs[index] - zs[index + 1] })
        }
    }
    return rosettes
}

// Instance matrix for something fixed to the vault at angle (from +x) and
// hall z: local Y follows the vault's circumferential direction, local Z
// points toward the axis (into the hall) and local X runs along the hall.
export function museumVaultPose(angle, z, length = 1, seat = 0) {
    const radius = MUSEUM_VAULT.radius + seat
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const matrix = new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(-sin, cos, 0),
        new THREE.Vector3(-cos, -sin, 0),
    )
    matrix.scale(new THREE.Vector3(length, 1, 1))
    matrix.setPosition(radius * cos, MUSEUM_VAULT.centerY + (radius * sin), z)
    return matrix
}

export function museumHallMoldingLayout(layout) {
    const chandelierZs = museumHallChandelierZs(layout)
    const boundaries = museumHallBayBoundaries(layout)
    const backFaceZ = layout.hallBackZ + 0.12
    const frontZ = MUSEUM_DIMENSIONS.lobbyFrontZ
    const bayCount = Math.max(1, Math.ceil(layout.rooms.length / 2))
    const pilasters = []
    const cornice = []
    const skirting = []
    const base = []
    const panels = []
    const veneers = []
    const archivolts = []
    const roomAt = new Map(layout.rooms.map(room => [`${room.bay}:${room.side}`, room]))
    const lobbyEnd = boundaries[0] ?? (MUSEUM_DIMENSIONS.firstBayZ + (MUSEUM_DIMENSIONS.baySpacing / 2))
    const tailStart = MUSEUM_DIMENSIONS.firstBayZ - ((bayCount - 1) * MUSEUM_DIMENSIONS.baySpacing) - (MUSEUM_DIMENSIONS.baySpacing / 2)
    const plinthHalf = HALL_PILASTER.halfWidth + 0.07
    for (const side of [-1, 1]) {
        const wall = museumMoldingWall({ originX: side * HALL_WALL_SURFACE, originZ: 0, normal: [-side, 0] })
        const toU = z => z * wall.along[1]
        const runZ = (a, b, y, list, extra = {}) => {
            const [ua, ub] = [toU(a), toU(b)].sort((p, q) => p - q)
            list.push(wall.place({ u: (ua + ub) / 2, y, length: ub - ua, ...extra }))
        }
        runZ(frontZ, backFaceZ, HALL_CORNICE.bottom, cornice)
        for (const z of boundaries) pilasters.push(wall.place({ u: toU(z), y: 0 }))
        // Lobby and tail walls: full wainscot base with panels.
        const plain = [[frontZ, lobbyEnd + plinthHalf + 0.01]]
        if (tailStart - backFaceZ > 0.4) plain.push([tailStart - plinthHalf - 0.01, backFaceZ])
        for (const [a, b] of plain) {
            runZ(a, b, 0, base)
            for (const [pa, pb] of panelSeries([b, a].sort((p, q) => p - q), 1.5)) {
                const [ua, ub] = [toU(pa), toU(pb)].sort((p, q) => p - q)
                panels.push(...panelFrameRuns(wall, ua, ub))
                veneers.push(panelVeneer(wall, ua, ub))
            }
        }
        // Door bays: skirting under the existing raised panels, stopping at
        // the door piers' plinths and the pilaster plinths.
        for (let bay = 0; bay < bayCount; bay += 1) {
            const centerZ = MUSEUM_DIMENSIONS.firstBayZ - (bay * MUSEUM_DIMENSIONS.baySpacing)
            const room = roomAt.get(`${bay}:${side}`)
            const halfBay = MUSEUM_DIMENSIONS.baySpacing / 2
            const edge = halfBay - plinthHalf - 0.01
            if (room) {
                const pier = (MUSEUM_DIMENSIONS.doorwayWidth / 2) + MUSEUM_PORTAL.bandWidth / 2 + (MUSEUM_PORTAL.pierSections[0].width / 2) + 0.01
                runZ(centerZ + edge, centerZ + pier, 0, skirting)
                runZ(centerZ - pier, centerZ - edge, 0, skirting)
                archivolts.push({ ...museumMoldingWall({ originX: side * (HALL_WALL_SURFACE - 0.02), originZ: centerZ, normal: [-side, 0] }).place({ u: 0, y: 0 }) })
            } else {
                // FarDoorWall's slab occupies 0.07 m from z ±7.83 m.
                runZ(centerZ + edge, centerZ - edge, 0, skirting)
            }
        }
    }
    // Across the terminal wall, between its pilasters (inner faces 4.52 m).
    const terminal = museumMoldingWall({ originX: 0, originZ: layout.hallBackZ + 0.135, normal: [0, 1] })
    cornice.push(terminal.place({ u: 0, y: HALL_CORNICE.bottom, length: 2 * HALL_TERMINAL_PILASTER_INNER }))
    // Across the lobby's entrance wall (inner face 13.82 m), above its title.
    const entrance = museumMoldingWall({ originX: 0, originZ: HALL_ENTRANCE_WALL_Z, normal: [0, -1] })
    cornice.push(entrance.place({ u: 0, y: HALL_CORNICE.bottom, length: 2 * HALL_WALL_SURFACE }))
    const ribs = museumVaultCofferRibZs(layout, chandelierZs)
    const vaultRibs = ribs.main.map(z => ({ matrix: new THREE.Matrix4().makeTranslation(0, 0, z) }))
    const cofferRibs = ribs.coffer.map(z => ({ matrix: new THREE.Matrix4().makeTranslation(0, 0, z) }))
    const longitudinalStart = ribs.main[0]
    const longitudinalEnd = ribs.main.at(-1)
    const longitudinal = museumVaultColumnAngles().map(angle => ({
        matrix: museumVaultPose(angle, (longitudinalStart + longitudinalEnd) / 2, longitudinalStart - longitudinalEnd, VAULT_SEAT),
    }))
    const rosettes = museumVaultRosettes(ribs, chandelierZs).map(({ angle, z }) => {
        // The lathe's axis is local Y; point it at the vault axis.
        const matrix = new THREE.Matrix4().makeBasis(
            new THREE.Vector3(Math.sin(angle), -Math.cos(angle), 0),
            new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0),
            new THREE.Vector3(0, 0, 1),
        )
        matrix.setPosition(MUSEUM_VAULT.radius * Math.cos(angle), MUSEUM_VAULT.centerY + (MUSEUM_VAULT.radius * Math.sin(angle)), z)
        return { matrix }
    })
    const medallions = chandelierZs.map(z => ({ position: [0, museumVaultHeightAt(0), z], rotationY: 0 }))
    return { pilasters, cornice, skirting, base, panels, veneers, archivolts, vaultRibs, cofferRibs, longitudinal, rosettes, medallions, ribs, chandelierZs }
}

// The stone, the piers and the raised panels round every doorway into a room,
// and the field its name stands on: drawn with the hall's mouldings, in one go.
export function museumHallDoorways(layout) {
    const { hallHalfWidth, hallWallThickness, baySpacing, doorwayWidth } = MUSEUM_DIMENSIONS
    const radius = doorwayWidth / 2
    const half = baySpacing / 2
    const wide = half - radius - 0.7
    const [raised, blocks, stone, veneers] = [[], [], [], []]
    const place = (pose, position, size) => new THREE.Matrix4().makeRotationY(pose.rotationY).setPosition(...pose.at)
        .multiply(new THREE.Matrix4().makeScale(...size).setPosition(...position))
    for (const room of layout.rooms) {
        const { side, centerZ } = room
        const { rotationY, trim, sign } = museumDoorAssemblyPose(side, centerZ)
        const face = side * (hallHalfWidth - hallWallThickness / 2 - 0.045)
        for (const way of [-1, 1]) {
            const z = centerZ + way * (radius + half) / 2
            raised.push({ position: [face, 1.42, z], size: [0.075, 1.72, wide - 0.16], color: '#8f806d' },
                { position: [face - side * 0.046, 1.42, z], size: [0.08, 1.42, wide - 0.46], color: '#b9aa95' },
                { position: [face, 0.39, z], size: [0.11, 0.2, wide + 0.02], color: '#6f5f4e' })
            veneers.push({ position: [face - side * 0.082, 1.42, z], size: [0.034, 1.22, wide - 0.68], slab: true })
            for (const { y, width, height, depth, color } of MUSEUM_PORTAL.pierSections) {
                blocks.push({ matrix: place({ rotationY, at: trim }, [way * (radius + MUSEUM_PORTAL.bandWidth / 2), y, depth / 2], [width, height, depth]), color })
            }
        }
        stone.push({ position: trim, rotationY, color: '#b8aa96' })
        raised.push({ matrix: place({ rotationY, at: sign }, [0, 0, 0.05], [3.04, 0.68, 0.06]), color: '#181411' })
    }
    return { raised, blocks, stone, veneers }
}

// --------------------------------------------------------------- album wing

// A coffer beam under a flat ceiling: local X along the beam, local Z down.
export const ALBUM_BEAM_SCALE = 1.6
// How far under the crown an album wing's picture rail runs; a painted frieze fills the space.
export const ALBUM_RAIL_DROP = 0.82
// A bay's coffered ceiling: three columns and an odd number of rows, so the
// chandelier and its medallion sit in the centre coffer.
export function museumAlbumCoffers(bay, height, hasPrevious, last) {
    const ceilingFront = bay.front - (hasPrevious ? 0.12 : 0)
    const ceilingBack = bay.back + (last ? 0 : 0.12)
    const rows = Math.max(3, (Math.round((ceilingFront - ceilingBack) / 3) | 1))
    const rowLength = (ceilingFront - ceilingBack) / rows
    const columnWidth = (bay.width - (2 * ALBUM_CROWN.depth)) / 3
    const fields = []
    for (let row = 0; row < rows; row += 1) {
        for (const column of [-1, 0, 1]) {
            fields.push({ position: [column * bay.width / 3, height - 0.012, ceilingFront - ((row + 0.5) * rowLength)],
                rotationY: 0, size: [columnWidth - 0.42, 0.024, rowLength - 0.42], color: '#9a8d78' })
        }
    }
    return { ceilingFront, ceilingBack, rows, rowLength, fields }
}

function ceilingBeamMatrix(direction, x, y, z, length) {
    const along = new THREE.Vector3(...direction)
    const down = new THREE.Vector3(0, -1, 0)
    const across = new THREE.Vector3().crossVectors(down, along)
    const matrix = new THREE.Matrix4().makeBasis(along, across, down)
    matrix.scale(new THREE.Vector3(length, ALBUM_BEAM_SCALE, ALBUM_BEAM_SCALE))
    matrix.setPosition(x, y, z)
    return matrix
}

export function museumAlbumMoldingLayout(wing, bays = wing.bays) {
    const base = []
    const crown = []
    const panels = []
    const veneers = []
    const arches = []
    const medallions = []
    const beams = []
    const blocks = []
    const height = wing.height
    for (const bay of bays) {
        const index = wing.bays.indexOf(bay)
        const previous = wing.bays[index - 1]
        const last = index === wing.bays.length - 1
        const half = bay.width / 2
        const front = bay.front - (previous ? 0.12 : 0)
        const back = bay.back + (last ? 0 : 0.12)
        const center = (front + back) / 2
        for (const side of [-1, 1]) {
            const wall = museumMoldingWall({ originX: side * half, originZ: center, normal: [-side, 0] })
            base.push(wall.place({ u: 0, y: 0, length: front - back }))
            crown.push(wall.place({ u: 0, y: height, length: front - back }))
            const toU = z => (z - center) * wall.along[1]
            for (const [a, b] of panelSeries([back + 0.16, front - 0.16], 1.3)) {
                const [ua, ub] = [toU(a), toU(b)].sort((p, q) => p - q)
                panels.push(...panelFrameRuns(wall, ua, ub))
                veneers.push(panelVeneer(wall, ua, ub))
            }
            // A walnut picture rail between the frames' lights and the crown.
            blocks.push({ ...wall.place({ u: 0, y: height - ALBUM_CROWN.height - ALBUM_RAIL_DROP, out: 0.016, size: [front - back, 0.05, 0.032] }), color: '#4f3d2e' })
        }
        for (const [z, facing, isArch] of [[front, -1, Boolean(previous)], [back, 1, !last]]) {
            const wall = museumMoldingWall({ originX: 0, originZ: z, normal: [0, facing] })
            crown.push(wall.place({ u: 0, y: height, length: bay.width }))
            if (isArch) {
                const outer = ALBUM_ARCH.blockInner + ALBUM_ARCH.blockWidth + 0.005
                const segment = half - outer
                if (segment > 0.1) {
                    for (const direction of [-1, 1]) base.push(wall.place({ u: direction * (outer + (segment / 2)), y: 0, length: segment }))
                }
                for (const [a, b] of panelSeries([outer + 0.08, half - 0.1], 1.3)) for (const direction of [-1, 1]) {
                    const [from, to] = [direction * a, direction * b].sort((left, right) => left - right)
                    panels.push(...panelFrameRuns(wall, from, to))
                    veneers.push(panelVeneer(wall, from, to))
                }
            } else {
                base.push(wall.place({ u: 0, y: 0, length: bay.width }))
                for (const [a, b] of panelSeries([-half + 0.16, half - 0.16], 1.3)) {
                    panels.push(...panelFrameRuns(wall, a, b))
                    veneers.push(panelVeneer(wall, a, b))
                }
            }
        }
        if (previous) {
            arches.push({ position: [0, 0, bay.front], rotationY: 0 })
            for (const face of [1, -1]) blocks.push(...albumArchFrontispiece(bay.front + face * ALBUM_ARCH.wallFace, face))
        }
        medallions.push({ position: [0, height, center], rotationY: 0 })
        const { ceilingFront, ceilingBack, rows, rowLength, fields } = museumAlbumCoffers(bay, height, Boolean(previous), last)
        for (let row = 1; row < rows; row += 1) {
            beams.push({ matrix: ceilingBeamMatrix([1, 0, 0], 0, height, ceilingFront - (row * rowLength), bay.width - (2 * ALBUM_CROWN.depth)) })
        }
        for (const direction of [-1, 1]) {
            beams.push({ matrix: ceilingBeamMatrix([0, 0, 1], direction * bay.width / 6, height, center, ceilingFront - ceilingBack - (2 * ALBUM_CROWN.depth)) })
        }
        // A sunk, lighter field in every coffer between the beams (the
        // centre one carries the chandelier's medallion over it).
        blocks.push(...fields)
    }
    return { base, crown, panels, veneers, arches, medallions, beams, blocks }
}

// Lowest photo plaque in an album: the tallest print (1.88 m) hangs centred
// at ALBUM_HANG_HEIGHT with a 0.29 m plaque 0.45 m below it.
export const ALBUM_PLAQUE_BOTTOM = ALBUM_HANG_HEIGHT - (1.88 / 2) - 0.45 - (0.29 / 2)

// ------------------------------------------------------------- instances

const scratch = {
    position: new THREE.Vector3(),
    scale: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    euler: new THREE.Euler(0, 0, 0, 'YXZ'),
}

export function museumMoldingMatrix(item, target = new THREE.Matrix4()) {
    if (item.matrix) return target.copy(item.matrix)
    scratch.euler.set(0, item.rotationY || 0, item.roll || 0, 'YXZ')
    scratch.quaternion.setFromEuler(scratch.euler)
    if (item.size) scratch.scale.set(...item.size)
    else scratch.scale.set(item.length ?? 1, 1, 1)
    return target.compose(scratch.position.set(...item.position), scratch.quaternion, scratch.scale)
}

// World-space bounds of every instance of a moulding (for tests and checks).
export function museumMoldingBounds(name, items) {
    const geometry = museumMoldingGeometry(name)
    const matrix = new THREE.Matrix4()
    return items.map(item => geometry.boundingBox.clone().applyMatrix4(museumMoldingMatrix(item, matrix)))
}
