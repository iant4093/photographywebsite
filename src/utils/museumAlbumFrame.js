import * as THREE from 'three'
import { ALBUM_FRAME_BORDER } from './museumAlbumWing'
import { museumFrameCarving, museumFrameProfile } from './museumFrameStyles'
import { createShellOrnament, mergeFixtureParts, sweepRectangleProfile } from './museumFixtureGeometry'

// Gilt moulding profile as insets from the frame's outer edge: back edge,
// bead, cove, torus, ogee and sight bead, then a linen liner sloping down to
// a gilt slip that meets the print edge exactly. The back sits on the wall.
const GILT = { light: '#d7b071', body: '#b48a50', shade: '#82602f', deep: '#5d4223' }
// (Pale enough to stay linen under the leaf's own shine: the frame is one material.)
const LINEN = '#fff6e4'
const ALBUM_FRAME_ROWS = [
    [0.000, -0.054, GILT.shade], [0.000, 0.050, GILT.body], [0.006, 0.062, GILT.light], [0.012, 0.066, GILT.body],
    [0.018, 0.062, GILT.deep], [0.026, 0.058, GILT.deep], [0.036, 0.060, GILT.shade], [0.046, 0.072, GILT.body],
    [0.058, 0.084, GILT.light], [0.070, 0.088, GILT.light], [0.082, 0.084, GILT.body], [0.092, 0.074, GILT.shade],
    [0.100, 0.068, GILT.deep], [0.106, 0.072, GILT.light], [0.110, 0.074, GILT.body], [0.114, 0.070, GILT.shade],
    [0.114, 0.064, LINEN], [0.120, 0.066, LINEN], [0.160, 0.060, GILT.shade], [0.163, 0.066, GILT.light],
    [0.167, 0.067, GILT.body], [0.170, 0.062, GILT.shade], [0.170, 0.052],
]

const LINER_ROW = ALBUM_FRAME_ROWS.findIndex(row => row[2] === LINEN)

const SHELL = createShellOrnament({ radius: 0.075, top: 0.07, back: 0.0, dome: 0.03, rib: 0.012, spread: 1 })

function lathe(rows, segments) {
    return new THREE.LatheGeometry(rows.map(([radius, y]) => new THREE.Vector2(radius, y)), segments)
}

function tint(geometry, color) {
    const value = new THREE.Color(color)
    const count = geometry.getAttribute('position').count
    const colors = new Float32Array(count * 3)
    for (let index = 0; index < count; index += 1) colors.set([value.r, value.g, value.b], index * 3)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geometry
}

// (Styles 1-3: museumFrameStyles.js. Their back sits on the wall and they meet the same liner.)
const ALBUM_RELIEF = Object.freeze({ wide: 0.114, back: -0.054, low: 0.046, high: 0.09 })
function buildAlbumFrameGeometry(width, height, style) {
    const border = ALBUM_FRAME_BORDER / 2
    const halfWidth = width / 2 + border
    const halfHeight = height / 2 + border
    const parts = [sweepRectangleProfile({
        halfWidth, halfHeight,
        points: (style ? [...museumFrameProfile(style, ALBUM_RELIEF), ...ALBUM_FRAME_ROWS.slice(LINER_ROW)] : ALBUM_FRAME_ROWS).map(([d, z, color]) => ({ out: -d, h: z, color })),
    })]
    if (style) for (const [part, color] of museumFrameCarving(style, halfWidth, halfHeight, ALBUM_RELIEF, createShellOrnament)) parts.push(tint(part, color))
    else for (const [x, y] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
        parts.push(tint(SHELL.clone().rotateZ(Math.atan2(-x, y)).translate(x * (halfWidth - 0.09), y * (halfHeight - 0.09), 0), GILT.body))
    }

    // Brass picture light: wall rosette, swan-neck arm, a hood with turned
    // end caps and its warm strip, all sharing the frame draw.
    const wallZ = -0.054
    const lightY = height / 2 + 0.38
    const hoodZ = 0.21
    const hoodRadius = 0.045
    const hoodLength = Math.min(width, 1.1)
    const shape = new THREE.Shape()
    const from = -Math.PI / 6
    const to = Math.PI * 190 / 180
    const outer = []
    const inner = []
    for (let index = 0; index <= 8; index += 1) {
        const angle = from + (to - from) * index / 8
        outer.push([Math.cos(angle) * hoodRadius, Math.sin(angle) * hoodRadius])
        inner.push([Math.cos(angle) * (hoodRadius - 0.005), Math.sin(angle) * (hoodRadius - 0.005)])
    }
    shape.moveTo(-outer[0][0], outer[0][1])
    outer.slice(1).forEach(([z, y]) => shape.lineTo(-z, y))
    inner.reverse().forEach(([z, y]) => shape.lineTo(-z, y))
    shape.closePath()
    parts.push(tint(new THREE.ExtrudeGeometry(shape, { depth: hoodLength, bevelEnabled: false, curveSegments: 1 })
        .rotateY(Math.PI / 2).translate(-hoodLength / 2, lightY, hoodZ), '#c69f60'))
    const cap = lathe([[0, 0], [hoodRadius + 0.003, 0], [hoodRadius + 0.003, 0.006], [0.02, 0.012], [0.014, 0.022], [0, 0.03]], 10)
    for (const direction of [-1, 1]) {
        parts.push(tint(cap.clone().rotateZ(-direction * Math.PI / 2).translate(direction * hoodLength / 2, lightY, hoodZ), '#9c7443'))
    }
    cap.dispose()
    const rosetteY = lightY + 0.1
    parts.push(tint(lathe([[0, 0.001], [0.045, 0.001], [0.048, 0.007], [0.026, 0.016], [0.016, 0.022], [0, 0.022]], 10)
        .rotateX(Math.PI / 2).translate(0, rosetteY, wallZ), '#7e5a31'))
    const armEndAngle = Math.PI * 0.62
    const armEnd = new THREE.Vector3(0, lightY + Math.sin(armEndAngle) * (hoodRadius - 0.003), hoodZ + Math.cos(armEndAngle) * (hoodRadius - 0.003))
    parts.push(tint(new THREE.TubeGeometry(new THREE.CubicBezierCurve3(
        new THREE.Vector3(0, rosetteY, wallZ + 0.018), new THREE.Vector3(0, rosetteY, wallZ + 0.14),
        new THREE.Vector3(0, armEnd.y + 0.06, armEnd.z - 0.08), armEnd,
    ), 8, 0.009, 5, false), '#a57d47'))
    const openAngle = (from + to + Math.PI * 2) / 2
    parts.push(tint(new THREE.BoxGeometry(hoodLength - 0.04, 0.006, 0.03)
        .rotateX(-(openAngle - Math.PI * 1.5))
        .translate(0, lightY + Math.sin(openAngle) * hoodRadius * 0.6, hoodZ + Math.cos(openAngle) * hoodRadius * 0.6), '#ffe0aa'))
    const geometry = mergeFixtureParts(parts)
    geometry.computeBoundingSphere()
    geometry.userData.museumFixture = 'album-frame'
    return geometry
}

// Prints share a handful of aspect ratios, so frames are cached by size and
// shared across bays instead of being rebuilt for every print mount.
const frameCache = new Map()
const FRAME_CACHE_LIMIT = 48

export function albumFrameGeometry(width, height, style = 0) {
    const key = `${width.toFixed(3)}x${height.toFixed(3)}:${style}`
    const cached = frameCache.get(key)
    if (cached) {
        frameCache.delete(key)
        frameCache.set(key, cached)
        return cached
    }
    const geometry = buildAlbumFrameGeometry(width, height, style)
    frameCache.set(key, geometry)
    if (frameCache.size > FRAME_CACHE_LIMIT) {
        const [oldestKey, oldest] = frameCache.entries().next().value
        frameCache.delete(oldestKey)
        // Three re-uploads a disposed geometry if a mounted print still uses it.
        oldest.dispose()
    }
    return geometry
}

export function albumPhotoPlaque(image) {
    const exif = image?.exif || {}
    return [exif.focalLength, exif.focalRatio, exif.shutterSpeed, exif.iso].filter(Boolean).join(' · ')
}
