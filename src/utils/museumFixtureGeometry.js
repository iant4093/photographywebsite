import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { createMuseumRoundedBox } from './museumPlainGeometry'
import { MUSEUM_ARTWORK_SURFACES, MUSEUM_DIMENSIONS, MUSEUM_FRAME_SIZE } from './museumLayout'
import { museumFrameCarving, museumFrameProfile } from './museumFrameStyles'

// Shared, procedurally built fixture geometry. Every builder runs once per
// module (or once per distinct size) and is then instanced, so a room or album
// bay never triangulates mouldings, lamps or plaques while the visitor moves.

const SMOOTH_PROFILE_ANGLE = Math.cos(THREE.MathUtils.degToRad(50))

function paint(geometry, color) {
    const tint = new THREE.Color(color)
    const count = geometry.getAttribute('position').count
    const colors = new Float32Array(count * 3)
    for (let index = 0; index < count; index += 1) {
        colors[index * 3] = tint.r
        colors[index * 3 + 1] = tint.g
        colors[index * 3 + 2] = tint.b
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geometry
}

// Bring every part to the same non-indexed attribute layout before merging.
function normalizeParts(parts) {
    return parts.map(part => {
        let geometry = part.index ? part.toNonIndexed() : part
        if (geometry !== part) part.dispose()
        if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
        if (!geometry.getAttribute('uv')) {
            geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2))
        }
        if (!geometry.getAttribute('color')) paint(geometry, '#ffffff')
        for (const name of Object.keys(geometry.attributes)) {
            if (!['position', 'normal', 'uv', 'color'].includes(name)) geometry.deleteAttribute(name)
        }
        geometry.morphAttributes = {}
        return geometry
    })
}

export function mergeFixtureParts(parts) {
    const normalized = normalizeParts(parts)
    const geometry = mergeGeometries(normalized, false)
    normalized.forEach(part => part.dispose())
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
}

// Sweeps a 2D moulding profile around a rectangle with true 45-degree mitres.
// Profile points are { out, h, color }: `out` is the outward offset from the
// rectangle's half extents, `h` the height along +z. A segment uses the color
// of its first point. Curved runs get smooth normals; sharp steps stay crisp.
export function sweepRectangleProfile({ halfWidth, halfHeight, points }) {
    const sides = [
        { o: [0, 1], t: [1, 0], h: halfHeight, ht: halfWidth },
        { o: [1, 0], t: [0, -1], h: halfWidth, ht: halfHeight },
        { o: [0, -1], t: [-1, 0], h: halfHeight, ht: halfWidth },
        { o: [-1, 0], t: [0, 1], h: halfWidth, ht: halfHeight },
    ]
    const segmentNormals = []
    const lengths = [0]
    for (let index = 0; index < points.length - 1; index += 1) {
        const dOut = points[index + 1].out - points[index].out
        const dH = points[index + 1].h - points[index].h
        const length = Math.hypot(dOut, dH) || 1
        segmentNormals.push([dH / length, -dOut / length])
        lengths.push(lengths[index] + length)
    }
    const vertexNormal = (segment, end) => {
        const own = segmentNormals[segment]
        const neighbor = segmentNormals[end ? segment + 1 : segment - 1]
        if (!neighbor || own[0] * neighbor[0] + own[1] * neighbor[1] < SMOOTH_PROFILE_ANGLE) return own
        const x = own[0] + neighbor[0]
        const y = own[1] + neighbor[1]
        const length = Math.hypot(x, y) || 1
        return [x / length, y / length]
    }
    const positions = []
    const normals = []
    const uvs = []
    const colors = []
    const tint = new THREE.Color()
    for (const side of sides) {
        const vertex = (pointIndex, along, normal2) => {
            const point = points[pointIndex]
            const reach = side.h + point.out
            const span = side.ht + point.out
            positions.push(side.o[0] * reach + side.t[0] * along * span, side.o[1] * reach + side.t[1] * along * span, point.h)
            normals.push(side.o[0] * normal2[0], side.o[1] * normal2[0], normal2[1])
            uvs.push(along * span, lengths[pointIndex])
        }
        for (let segment = 0; segment < points.length - 1; segment += 1) {
            const startNormal = vertexNormal(segment, false)
            const endNormal = vertexNormal(segment, true)
            const quad = [[segment, -1, startNormal], [segment, 1, startNormal], [segment + 1, 1, endNormal], [segment + 1, -1, endNormal]]
            // Wind each triangle so its geometric normal agrees with the
            // analytic profile normal on either orientation of the profile.
            const corner = ([pointIndex, along]) => {
                const point = points[pointIndex]
                return new THREE.Vector3(
                    side.o[0] * (side.h + point.out) + side.t[0] * along * (side.ht + point.out),
                    side.o[1] * (side.h + point.out) + side.t[1] * along * (side.ht + point.out),
                    point.h,
                )
            }
            const [a, b, c] = [quad[0], quad[1], quad[2]].map(corner)
            const face = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a))
            const expected = new THREE.Vector3(side.o[0] * segmentNormals[segment][0], side.o[1] * segmentNormals[segment][0], segmentNormals[segment][1])
            const order = face.dot(expected) >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]
            tint.set(points[segment].color || '#ffffff')
            for (const index of order) {
                vertex(quad[index][0], quad[index][1], quad[index][2])
                colors.push(tint.r, tint.g, tint.b)
            }
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    return geometry
}

// Profile helper: author mouldings as inset `d` from the outer edge.
function inset(halfWidth, halfHeight, rows) {
    return { halfWidth, halfHeight, points: rows.map(([d, h, color]) => ({ out: -d, h, color })) }
}

// A carved scallop shell as a smooth height field: a scalloped fan whose
// ribs follow the lobes and swell toward the hinge, with a skirt down to
// `back` so the carving seats into the moulding below without a gap at
// grazing angles. Opens toward +y; the hinge is at the origin.
export function createShellOrnament({ radius, top, back, dome, rib, lobes = 5, samples = 15, rings = 3, spread = 1.2 }) {
    const lobeAt = s => Math.abs(Math.sin(lobes * Math.PI * s))
    const outline = s => radius * (0.76 + 0.24 * Math.sqrt(lobeAt(s)))
    const height = (fraction, s) => top + dome * (1 - fraction * fraction) + rib * fraction * (lobeAt(s) - 0.5)
    const positions = [0, 0, height(0, 0.5)]
    const index = []
    const grid = (ring, sample) => 1 + ring * samples + sample
    for (let ring = 1; ring <= rings; ring += 1) {
        const fraction = ring / rings
        for (let sample = 0; sample < samples; sample += 1) {
            const s = sample / (samples - 1)
            const angle = -spread + s * spread * 2
            const r = outline(s) * fraction
            positions.push(Math.sin(angle) * r, Math.cos(angle) * r, height(fraction, s))
        }
    }
    for (let sample = 0; sample < samples - 1; sample += 1) {
        index.push(0, grid(0, sample + 1), grid(0, sample))
        for (let ring = 0; ring < rings - 1; ring += 1) {
            const a = grid(ring, sample)
            const b = grid(ring, sample + 1)
            const c = grid(ring + 1, sample + 1)
            const d = grid(ring + 1, sample)
            index.push(a, c, d, a, b, c)
        }
    }
    const cap = new THREE.BufferGeometry()
    cap.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    cap.setIndex(index)
    cap.computeVertexNormals()
    // Skirt: the scalloped rim and both radial edges drop to the back plane.
    const rim = [0]
    for (let sample = 0; sample < samples; sample += 1) rim.push(grid(rings - 1, sample))
    for (let ring = rings - 2; ring >= 0; ring -= 1) rim.push(grid(ring, samples - 1))
    const leftEdge = []
    for (let ring = 0; ring < rings - 1; ring += 1) leftEdge.push(grid(ring, 0))
    const loop = [...leftEdge, ...rim.slice(1)]
    const skirt = []
    const point = vertex => [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]]
    const loopPoints = [point(0), ...loop.map(point)]
    for (let indexInLoop = 0; indexInLoop < loopPoints.length; indexInLoop += 1) {
        const a = loopPoints[indexInLoop]
        const b = loopPoints[(indexInLoop + 1) % loopPoints.length]
        // Outward normal of a counter-clockwise loop (seen from +z) is (dy, -dx).
        skirt.push(...a, ...[a[0], a[1], back], ...b, ...b, ...[a[0], a[1], back], ...[b[0], b[1], back])
    }
    const wall = new THREE.BufferGeometry()
    wall.setAttribute('position', new THREE.Float32BufferAttribute(skirt, 3))
    wall.computeVertexNormals()
    // Keep the skirt facing outward whatever the loop's orientation.
    const centroid = loopPoints.reduce((sum, [x, y]) => [sum[0] + x / loopPoints.length, sum[1] + y / loopPoints.length], [0, 0])
    const wallPositions = wall.getAttribute('position')
    const wallNormals = wall.getAttribute('normal')
    const midX = (wallPositions.getX(0) + wallPositions.getX(2)) / 2 - centroid[0]
    const midY = (wallPositions.getY(0) + wallPositions.getY(2)) / 2 - centroid[1]
    if (wallNormals.getX(0) * midX + wallNormals.getY(0) * midY < 0) {
        for (let vertex = 0; vertex < wallPositions.count; vertex += 3) {
            const x = wallPositions.getX(vertex + 1)
            const y = wallPositions.getY(vertex + 1)
            const z = wallPositions.getZ(vertex + 1)
            wallPositions.setXYZ(vertex + 1, wallPositions.getX(vertex + 2), wallPositions.getY(vertex + 2), wallPositions.getZ(vertex + 2))
            wallPositions.setXYZ(vertex + 2, x, y, z)
        }
        wall.computeVertexNormals()
    }
    const parts = normalizeParts([cap, wall])
    const geometry = mergeGeometries(parts, false)
    parts.forEach(part => part.dispose())
    return geometry
}

export const MUSEUM_GALLERY_FRAME = Object.freeze({
    halfWidth: MUSEUM_FRAME_SIZE[0] / 2,
    halfHeight: MUSEUM_FRAME_SIZE[1] / 2,
    back: -0.04,
    // The fillet's inner wall frames a 2.72 x 1.82 m sight opening: clear of
    // the 2.70 x 1.80 glazing and the 2.66 x 1.76 photograph by a centimetre.
    sight: [1.36, 0.91],
    // The mount floor sits exactly on the former inner lip plane, under the
    // photograph's edge, so the print never shows a gap to the backing.
    floor: [1.32, 0.87],
    floorZ: MUSEUM_ARTWORK_SURFACES.lip + MUSEUM_ARTWORK_SURFACES.lipDepth / 2,
    maxZ: 0.215,
})

const GILT = { light: '#d7b071', body: '#b48a50', shade: '#82602f', deep: '#5d4223' }

// Gilt moulding, linen liner and slip in one sweep: outer bead, cove, carved
// torus, ogee and a sight-edge fillet. Values are insets from the outer edge.
const GALLERY_FRAME_GILT_ROWS = [
    [0.000, -0.040, GILT.shade], [0.000, 0.090, GILT.body], [0.006, 0.104, GILT.light], [0.014, 0.111, GILT.body],
    [0.022, 0.104, GILT.deep], [0.025, 0.108, GILT.shade], [0.032, 0.104, GILT.deep], [0.042, 0.100, GILT.deep],
    [0.052, 0.106, GILT.shade], [0.062, 0.126, GILT.body], [0.072, 0.152, GILT.light], [0.084, 0.174, GILT.light],
    [0.098, 0.186, GILT.body], [0.112, 0.184, GILT.body], [0.124, 0.172, GILT.shade], [0.132, 0.158, GILT.deep],
    [0.140, 0.150, GILT.deep], [0.146, 0.150, GILT.shade], [0.150, 0.158, GILT.light], [0.155, 0.161, GILT.body],
    [0.160, 0.155, GILT.shade], [0.160, 0.148],
]
const GALLERY_FRAME_FILLET_ROWS = [
    [0.220, 0.168, GILT.shade], [0.224, 0.180, GILT.body], [0.232, 0.190, GILT.light], [0.242, 0.194, GILT.light],
    [0.252, 0.191, GILT.body], [0.258, 0.184, GILT.shade], [0.260, MUSEUM_GALLERY_FRAME.floorZ],
]
const LINEN = '#e4dac7'

// `style`: museumFrameStyles.js; 0 is the carved gilt authored here.
const GALLERY_RELIEF = Object.freeze({ wide: 0.16, back: -0.04, low: 0.085, high: 0.196 })
export function createMuseumGalleryFrameGeometry(style = 0) {
    const { halfWidth, halfHeight, floorZ } = MUSEUM_GALLERY_FRAME
    const gilt = [
        sweepRectangleProfile(inset(halfWidth, halfHeight, style ? museumFrameProfile(style, GALLERY_RELIEF) : GALLERY_FRAME_GILT_ROWS)),
        sweepRectangleProfile(inset(halfWidth, halfHeight, GALLERY_FRAME_FILLET_ROWS)),
    ]
    if (style) for (const [part, color] of museumFrameCarving(style, halfWidth, halfHeight, GALLERY_RELIEF, createShellOrnament)) gilt.push(paint(part, color))
    else {
        // Corner shells sit on the torus and open toward the outer corner. Their
        // skirt drops to 8.6 cm, below every moulding surface they cover.
        const shell = createShellOrnament({ radius: 0.115, top: 0.15, back: 0.086, dome: 0.05, rib: 0.016, spread: 1 })
        for (const [x, y] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
            const corner = shell.clone()
            corner.rotateZ(Math.atan2(-x, y))
            corner.translate(x * (halfWidth - 0.135), y * (halfHeight - 0.135), 0)
            gilt.push(paint(corner, GILT.body))
        }
        shell.dispose()
    }
    const liner = [
        // Linen liner sloping up to the slip, then the mount floor under the
        // print edge. One sweep, so the joins are exact.
        sweepRectangleProfile(inset(halfWidth, halfHeight, [
            [0.160, 0.148, LINEN], [0.166, 0.150, LINEN], [0.216, 0.166, LINEN], [0.220, 0.168],
        ])),
        sweepRectangleProfile(inset(halfWidth, halfHeight, [
            [0.260, floorZ, '#ddd2bd'], [0.300, floorZ],
        ])),
        // The window mount: its board stands a little forward and is cut back at a
        // slant, showing its white core, to meet the photograph's edge exactly.
        sweepRectangleProfile(inset(halfWidth, halfHeight, [
            [0.260, 0.1872, '#ddd2bd'], [0.281, 0.1872, '#fffaf0'], [0.290, MUSEUM_ARTWORK_SURFACES.base],
        ])),
    ]
    const giltGeometry = mergeFixtureParts(gilt)
    giltGeometry.userData.museumFixture = 'frame-gilt'
    return { gilt: giltGeometry, liner }
}

// Backing board, linen liner and the wall label's body share one matte draw.
export function createMuseumGalleryMountGeometry(liner) {
    const backing = createMuseumRoundedBox(3.42, 2.52, MUSEUM_ARTWORK_SURFACES.backingDepth, 2, 0.02)
        .translate(0, -0.025, MUSEUM_ARTWORK_SURFACES.backing)
    const plaque = createMuseumPlaqueMountParts()
    const geometry = mergeFixtureParts([...liner, paint(backing, '#392b20'), ...plaque])
    geometry.userData.museumFixture = 'frame-mount'
    return geometry
}

export const MUSEUM_PLAQUE = Object.freeze({
    // Tall enough that a title, a date line and a caption all have room.
    size: [1.72, 0.45],
    // A dark spacer holds the label board 9 mm off the wallpaper: a shadow
    // reveal reads as a mounted label instead of a decal on the wall.
    wall: MUSEUM_ARTWORK_SURFACES.plaqueBacking - MUSEUM_ARTWORK_SURFACES.plaqueBackingDepth / 2,
    boardBack: -0.113,
    // 4 mm below the printed face keeps the two depth-separable down the
    // length of an archive-scale room.
    boardFront: -0.109,
    spacer: [1.5, 0.28],
})

export function createMuseumPlaqueMountParts() {
    const [width, height] = MUSEUM_PLAQUE.size
    const y = MUSEUM_ARTWORK_SURFACES.plaqueY
    const depth = MUSEUM_PLAQUE.boardFront - MUSEUM_PLAQUE.boardBack
    const chamfer = 0.006
    const shape = new THREE.Shape()
    shape.moveTo(-width / 2 + chamfer, -height / 2 + chamfer)
    shape.lineTo(width / 2 - chamfer, -height / 2 + chamfer)
    shape.lineTo(width / 2 - chamfer, height / 2 - chamfer)
    shape.lineTo(-width / 2 + chamfer, height / 2 - chamfer)
    shape.closePath()
    // Bevels take 1.5 mm off each face; the flat core makes up the rest.
    const bevelThickness = Math.min(0.0015, depth / 3)
    const board = new THREE.ExtrudeGeometry(shape, {
        depth: depth - bevelThickness * 2, bevelEnabled: true, bevelThickness, bevelSize: chamfer, bevelSegments: 1,
    }).translate(0, y, MUSEUM_PLAQUE.boardBack + bevelThickness)
    const spacerDepth = MUSEUM_PLAQUE.boardBack - MUSEUM_PLAQUE.wall
    const spacer = new THREE.BoxGeometry(MUSEUM_PLAQUE.spacer[0], MUSEUM_PLAQUE.spacer[1], spacerDepth)
        .translate(0, y, MUSEUM_PLAQUE.wall + spacerDepth / 2)
    return [paint(board, '#4a3624'), paint(spacer, '#17110d')]
}

// Brass gallery picture light: two wall rosettes, swan-neck arms and a
// cylindrical hood with turned end caps. The emitting strip is separate.
export const MUSEUM_PICTURE_LIGHT = Object.freeze({
    hood: { y: 1.33, z: 0.51, radius: 0.075, thickness: 0.007, length: 2.08 },
    // Shell spans from the front lip (330 degrees) over the top to the back
    // (190 degrees); the opening faces down toward the photograph.
    shellFrom: -Math.PI / 6,
    shellTo: Math.PI * 190 / 180,
    armX: 0.62,
    rosette: { y: 1.62, radius: 0.055, depth: 0.026 },
    armRadius: 0.011,
})

function lathe(rows, segments) {
    return new THREE.LatheGeometry(rows.map(([radius, y]) => new THREE.Vector2(radius, y)), segments)
}

export function createMuseumPictureLightGeometry() {
    const { hood, rosette, armX, armRadius, shellFrom, shellTo } = MUSEUM_PICTURE_LIGHT
    const wall = -(MUSEUM_DIMENSIONS.artworkWallOffset - MUSEUM_DIMENSIONS.roomWallThickness / 2 - MUSEUM_DIMENSIONS.wallSurfaceGap)
    const parts = []
    // Shell cross-section in (z, y) around the hood axis, extruded along x.
    const shape = new THREE.Shape()
    const steps = 10
    const outer = []
    const inner = []
    for (let index = 0; index <= steps; index += 1) {
        const angle = shellFrom + (shellTo - shellFrom) * index / steps
        outer.push([Math.cos(angle) * hood.radius, Math.sin(angle) * hood.radius])
        inner.push([Math.cos(angle) * (hood.radius - hood.thickness), Math.sin(angle) * (hood.radius - hood.thickness)])
    }
    // Shape x maps to -z after the rotation below.
    shape.moveTo(-outer[0][0], outer[0][1])
    outer.slice(1).forEach(([z, y]) => shape.lineTo(-z, y))
    inner.reverse().forEach(([z, y]) => shape.lineTo(-z, y))
    shape.closePath()
    const shell = new THREE.ExtrudeGeometry(shape, { depth: hood.length, bevelEnabled: false, curveSegments: 1 })
    shell.rotateY(Math.PI / 2).translate(-hood.length / 2, hood.y, hood.z)
    parts.push(paint(shell, '#b08752'))
    // A rolled bead stiffens the front lip of the hood.
    const lipAngle = shellFrom
    parts.push(paint(new THREE.CylinderGeometry(0.0065, 0.0065, hood.length, 6, 1, true)
        .rotateZ(Math.PI / 2)
        .translate(0, hood.y + Math.sin(lipAngle) * hood.radius, hood.z + Math.cos(lipAngle) * hood.radius), '#d2ad6c'))
    // Turned end caps with finials close both ends of the hood.
    const cap = lathe([[0, 0], [hood.radius + 0.004, 0], [hood.radius + 0.004, 0.008], [0.03, 0.016], [0.022, 0.032], [0, 0.046]], 10)
    for (const direction of [-1, 1]) {
        parts.push(paint(cap.clone().rotateZ(-direction * Math.PI / 2).translate(direction * hood.length / 2, hood.y, hood.z), '#9c7443'))
    }
    cap.dispose()
    const plate = lathe([[0, 0.001], [rosette.radius, 0.001], [rosette.radius + 0.003, 0.008], [0.03, 0.018], [0.018, rosette.depth], [0, rosette.depth]], 10)
    // Arms leave the rosette level, then sweep down onto the hood's back.
    const armEndAngle = Math.PI * 0.66
    const armEnd = new THREE.Vector3(0, hood.y + Math.sin(armEndAngle) * (hood.radius - 0.004), hood.z + Math.cos(armEndAngle) * (hood.radius - 0.004))
    const knuckle = lathe([[0, -0.018], [0.019, -0.008], [0.019, 0.008], [0, 0.018]], 6)
    for (const x of [-armX, armX]) {
        parts.push(paint(plate.clone().rotateX(Math.PI / 2).translate(x, rosette.y, wall), '#7e5a31'))
        const curve = new THREE.CubicBezierCurve3(
            new THREE.Vector3(x, rosette.y, wall + rosette.depth - 0.004),
            new THREE.Vector3(x, rosette.y, wall + 0.24),
            new THREE.Vector3(x, armEnd.y + 0.12, armEnd.z - 0.14),
            new THREE.Vector3(x, armEnd.y, armEnd.z),
        )
        parts.push(paint(new THREE.TubeGeometry(curve, 7, armRadius, 5, false), '#a57d47'))
        parts.push(paint(knuckle.clone().rotateZ(Math.PI / 2).translate(x, armEnd.y, armEnd.z), '#c09658'))
    }
    plate.dispose()
    knuckle.dispose()
    const brass = mergeFixtureParts(parts)
    // The warm strip faces out of the hood opening, inside the shell.
    const openAngle = (shellTo + shellFrom + Math.PI * 2) / 2
    const diffuser = new THREE.BoxGeometry(hood.length - 0.05, 0.008, 0.052)
        .rotateX(-(openAngle - Math.PI * 1.5))
        .translate(0, hood.y + Math.sin(openAngle) * hood.radius * 0.62, hood.z + Math.cos(openAngle) * hood.radius * 0.62)
    diffuser.computeBoundingSphere()
    brass.userData.museumFixture = 'picture-light'
    diffuser.userData.museumFixture = 'picture-light-strip'
    return { brass, diffuser }
}

// Recessed gallery downlight: a stepped bronze trim ring and a ribbed brass
// reflector bell. Local frames match the former cylinders (housing centred
// on the fixture height, reflector 7.5 cm below it) so placement is unchanged.
export function createMuseumCeilingFixtureGeometry() {
    const housing = lathe([
        [0.24, -0.07], [0.29, -0.068], [0.305, -0.058], [0.31, -0.045], [0.302, -0.035],
        [0.31, -0.025], [0.31, 0.04], [0.29, 0.058], [0.25, 0.066], [0, 0.07],
    ], 16)
    const reflector = lathe([
        [0.17, -0.07], [0.2, -0.066], [0.2, -0.055], [0.196, -0.05], [0.208, -0.035], [0.204, -0.03],
        [0.22, -0.012], [0.216, -0.007], [0.232, 0.012], [0.228, 0.017], [0.243, 0.035], [0.245, 0.055], [0, 0.055],
    ], 16)
    housing.userData.museumFixture = 'ceiling-fixture'
    reflector.userData.museumFixture = 'ceiling-fixture'
    return { housing, reflector }
}

// Gilt sign frame over each gallery doorway: the same moulding language as
// the picture frames, sized to the 3.24 x 0.86 m sign with its dark field
// filling the 3.04 x 0.68 m sight opening. The back seats on the surround.
export function createMuseumSignFrameGeometry() {
    const halfWidth = 1.62
    const halfHeight = 0.43
    const parts = [sweepRectangleProfile(inset(halfWidth, halfHeight, [
        [0.000, -0.09, GILT.shade], [0.000, 0.03, GILT.body], [0.006, 0.044, GILT.light], [0.013, 0.05, GILT.body],
        [0.02, 0.044, GILT.deep], [0.028, 0.046, GILT.shade], [0.038, 0.066, GILT.body], [0.05, 0.088, GILT.light],
        [0.062, 0.096, GILT.light], [0.074, 0.092, GILT.body], [0.084, 0.082, GILT.shade], [0.092, 0.084, GILT.light],
        [0.097, 0.088, GILT.body], [0.1, 0.084, GILT.shade], [0.1, 0.081],
    ]))]
    const shell = createShellOrnament({ radius: 0.06, top: 0.07, back: 0.02, dome: 0.03, rib: 0.01, spread: 1 })
    for (const [x, y] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
        parts.push(paint(shell.clone().rotateZ(Math.atan2(-x, y)).translate(x * (halfWidth - 0.07), y * (halfHeight - 0.07), 0), GILT.body))
    }
    shell.dispose()
    const geometry = mergeFixtureParts(parts)
    geometry.userData.museumFixture = 'sign-frame'
    return geometry
}
