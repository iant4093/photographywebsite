import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Shape and paint helpers shared by the Lair's and the Reef's builders.

// One geometry from placed parts ([geometry, position, rotation, scale]),
// each made non-indexed with position, normal and uv only, so any mix of
// three's geometries merges.
export function mergeParts(parts) {
    const matrix = new THREE.Matrix4()
    const pieces = parts.map(([geometry, position = [0, 0, 0], rotation = [0, 0, 0], scale = 1]) => {
        const piece = geometry.index ? geometry.toNonIndexed() : geometry.clone()
        geometry.dispose()
        if (!piece.getAttribute('normal')) piece.computeVertexNormals()
        if (!piece.getAttribute('uv')) piece.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(piece.getAttribute('position').count * 2), 2))
        for (const name of Object.keys(piece.attributes)) if (!['position', 'normal', 'uv'].includes(name)) piece.deleteAttribute(name)
        piece.applyMatrix4(matrix.compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
            new THREE.Vector3(...(Array.isArray(scale) ? scale : [scale, scale, scale]))))
        return piece
    })
    const merged = mergeGeometries(pieces, false)
    pieces.forEach(piece => piece.dispose())
    return merged
}

// A tube along points (a bent rod or a cable).
export const rod = (points, radius, segments = 24, sides = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), segments, radius, sides)
export const lathe = (profile, segments = 24) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments)

// Draw a path nine times, offset by the tile, so it wraps seamlessly.
export function wrapped(context, size, draw) {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
        context.save()
        context.translate(dx, dy)
        draw()
        context.restore()
    }
}

// One step of a lamp hanging on its rod, a damped pendulum both ways, under
// an outside push ({ x, z }); `lamp` ({ x, z, speedX, speedZ, stiffness }) is moved in place.
export function swingLamp(lamp, push, dt) {
    lamp.speedX += (-lamp.stiffness * lamp.x - 0.16 * lamp.speedX + push.x) * dt
    lamp.speedZ += (-lamp.stiffness * lamp.z - 0.16 * lamp.speedZ + push.z) * dt
    lamp.x = THREE.MathUtils.clamp(lamp.x + lamp.speedX * dt, -0.32, 0.32)
    lamp.z = THREE.MathUtils.clamp(lamp.z + lamp.speedZ * dt, -0.32, 0.32)
}

// A white dot for the map of a plain material that joins the room late (the
// season's things): the rest were given one before anything compiled
// (sharePrograms.js), so with it they are drawn by the same shader.
let dot = null
export function whiteDot() {
    if (!dot) {
        dot = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
        dot.colorSpace = THREE.SRGBColorSpace
        dot.needsUpdate = true
    }
    return dot
}
