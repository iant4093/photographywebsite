import * as THREE from 'three'
import { SEASON } from './forestSeasons'

// Shapes shared by Firefly Glade's set pieces, trees and props.

export const SUN_SIDE = new THREE.Vector3(0.55, 0.35, -0.82).normalize()
// What gathers on everything that lies still: moss, or in winter snow (blown against the same side).
// (Far past white: it is multiplied into dark bark.)
export const MOSS = SEASON.snow ? new THREE.Color(5, 5.6, 6.2) : new THREE.Color('#7f9a3c')

// Bark tinted mossy low on the trunk and on the side away from the sun.
export const mossy = (low, high = 0.55) => (color, point, normal) => {
    const away = 0.5 - 0.5 * (normal.x * SUN_SIDE.x + normal.z * SUN_SIDE.z)
    const amount = THREE.MathUtils.smoothstep(low - point.y, 0, low) * (0.35 + 0.65 * away) + Math.max(0, normal.y) * high
    color.lerp(MOSS, THREE.MathUtils.clamp(amount * (0.75 + 0.5 * Math.sin(point.x * 3.1 + point.z * 2.3)), 0, 0.85))
}

// A trunk: tapering, with buttress roots, bark ridges and a gentle lean.
export function trunkGeometry(random, radius, height, lean, segments = 14, rows = 10, flare = 1) {
    const geometry = new THREE.CylinderGeometry(radius * 0.52, radius, height, segments, rows, true)
    geometry.translate(0, height / 2 - 0.15, 0)
    const position = geometry.getAttribute('position')
    const phase = random() * 6
    const roots = 4 + Math.floor(random() * 3)
    for (let index = 0; index < position.count; index += 1) {
        let x = position.getX(index)
        const y = position.getY(index)
        let z = position.getZ(index)
        const angle = Math.atan2(z, x)
        let grow = 1 + 0.07 * Math.sin(angle * 3 + y * 1.1 + phase) + 0.025 * Math.sin(angle * 11 + y * 4 + phase)
        grow += flare * Math.pow(Math.max(0, 1 - y / 1.5), 2.4) * (0.35 + 0.9 * Math.max(0, Math.sin(angle * roots + phase)))
        x *= grow
        z *= grow
        const bend = Math.max(0, y) ** 2 / height
        position.setXYZ(index, x + lean[0] * bend, y, z + lean[1] * bend)
    }
    geometry.computeVertexNormals()
    return barkUV(geometry, radius * 0.8, height)
}

// The bark texture repeats 3 x 2.2 times per unit of UV; lay a cylinder's
// UVs out so one tile spans about BARK_TILE metres both ways (a whole number
// of tiles round, so the seam matches) instead of stretching up the trunk.
export const BARK_TILE = 1.35
export function barkUV(geometry, radius, length, axis = 'y') {
    const position = geometry.getAttribute('position')
    const uv = geometry.getAttribute('uv')
    const around = Math.max(1, Math.round(Math.PI * 2 * radius / BARK_TILE)) / 3
    for (let index = 0; index < uv.count; index += 1) {
        const along = axis === 'y' ? position.getY(index) : position.getX(index)
        uv.setXY(index, uv.getX(index) * around, (along + length) / (BARK_TILE * 2.2))
    }
    return geometry
}

// UVs in metres along a part's own axes, the grain running along its
// longest side (so every board, long or short, shows wood at one scale).
export function woodUV(geometry, tile = 0.9) {
    geometry.computeBoundingBox()
    const size = geometry.boundingBox.getSize(new THREE.Vector3()).toArray()
    const long = size.indexOf(Math.max(...size))
    const position = geometry.getAttribute('position')
    const normal = geometry.getAttribute('normal')
    const uv = new Float32Array(position.count * 2)
    const p = [0, 0, 0]
    for (let index = 0; index < position.count; index += 1) {
        p[0] = position.getX(index); p[1] = position.getY(index); p[2] = position.getZ(index)
        const nx = Math.abs(normal.getX(index))
        const ny = Math.abs(normal.getY(index))
        const nz = Math.abs(normal.getZ(index))
        const facing = nx >= ny && nx >= nz ? 0 : ny >= nz ? 1 : 2
        // The other two axes: along the grain (the longest, if it is one of them) and across.
        const first = facing === 0 ? 1 : 0
        const second = facing === 2 ? 1 : 2
        const along = long !== facing ? long : first
        const across = along === first ? second : first
        uv[index * 2] = p[along] / tile
        uv[index * 2 + 1] = p[across] / tile + facing * 0.37
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    return geometry
}

// Where the birdhouse stands, beside the bench's far end (used by the knock prop too).
export function birdhouseAt(bench) {
    const [x, , z] = bench.position
    return [x + 0.24, 2.42, z - 0.95]
}

