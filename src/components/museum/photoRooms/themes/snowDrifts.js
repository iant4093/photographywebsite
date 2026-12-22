import * as THREE from 'three'
import { surfaceDetail } from '../kit'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const { clamp, lerp, smoothstep } = THREE.MathUtils

// Every snow shape says how thick it lies (its colour's alpha): it thins to
// slush at its edge instead of ending like a sheet of paper. Its slopes are
// drawn out: snow throws so much light about that its shape would all but
// vanish, so those turned from the sun go blue. Wind has combed its top into
// fine ripples.
const SNOW_PARS = 'uniform vec2 snowSun;'
const SNOW_EDGE = /* glsl */`#include <color_fragment>
{
    float snowThin = diffuseColor.a;
    float snowCrumbs = (surfaceDetailNoise * 0.3 + surfaceBroad * 0.7 - 0.5) * 0.8 * smoothstep(0.0, 0.2, snowThin) * (1.0 - smoothstep(0.7, 1.0, snowThin));
    diffuseColor.a = smoothstep(0.08, 0.8, snowThin + snowCrumbs);
    if (diffuseColor.a < 0.004) discard;
    // Thin snow is wet: greyer than what lies deep.
    diffuseColor.rgb *= mix(vec3(0.62, 0.68, 0.76), vec3(1.0), smoothstep(0.35, 0.95, diffuseColor.a));
    float snowUp = smoothstep(0.5, 0.95, surfaceN.y);
    vec2 snowWind = vSurfacePos.xz * mat2(0.83, 0.56, -0.56, 0.83);
    float snowBent = snowWind.x * 17.0 + surfaceBroad * 13.0 + sin(snowWind.y * 2.3 + surfaceBroad * 5.0) * 1.6;
    float snowRipple = sin(snowBent + 0.55 * sin(snowBent)) * snowUp * surfaceMid * smoothstep(0.35, 0.62, surfaceBroad);
    surfaceHeight += snowRipple * 1.1;
    float snowFacing = dot(surfaceN.xz, snowSun) * 2.6 + snowRipple * 0.12;
    diffuseColor.rgb *= mix(vec3(0.52, 0.66, 0.93), vec3(1.07, 1.03, 0.98), smoothstep(-0.5, 0.4, snowFacing));
}`

// Wind-packed: soft tone over it, a grainy crust and the odd glinting crystal.
// Its colour is painted on (snowGeometry, snowField): blue in the hollows.
// `sun`: where the light comes from, [x, z]. It writes depth though its edge is
// see-through: what lies under it (the floor's painted shade, the feet of
// things) must stay under it.
// `solid`: for snow too deep to see through (snowField's `userData.deep`): drawn
// first and as it is, so nothing under it is worked out for nothing. (Its odd
// blending is only so that three gives it the same shader.)
export function snowMaterial({ sun = [-1, -1], color = '#ccd7e8', solid = false } = {}) {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.92, emissive: '#2a3448', emissiveIntensity: 0.16,
        vertexColors: true, transparent: !solid, depthWrite: true, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -2,
        ...(solid ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor } : {}) })
    const bearing = { value: new THREE.Vector2(...sun).normalize() }
    material.defaultAttributeValues = { color: [1, 1, 1, 1] }
    material.onBeforeCompile = shader => {
        shader.uniforms.snowSun = bearing
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${SNOW_PARS}`).replace('#include <color_fragment>', SNOW_EDGE)
    }
    material.customProgramCacheKey = () => 'museum-snow'
    return surfaceDetail(material, 'snow', { scale: 7, mottle: 0.3, bump: 1, sparkle: 0.22 })
}

// Smooth noise over the ground, 0 to 1: metres in, whatever the scale asked for.
const hash = (x, z) => {
    const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453
    return s - Math.floor(s)
}
export function groundNoise(x, z) {
    const [ix, iz] = [Math.floor(x), Math.floor(z)]
    const [fx, fz] = [x - ix, z - iz]
    const [u, v] = [fx * fx * (3 - 2 * fx), fz * fz * (3 - 2 * fz)]
    return lerp(lerp(hash(ix, iz), hash(ix + 1, iz), u), lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v)
}

// How far (x, z) is from a line of [x, z] points.
export function awayFrom(x, z, points) {
    let nearest = Infinity
    for (let index = 0; index < points.length - 1; index += 1) {
        const [ax, az] = points[index]
        const [dx, dz] = [points[index + 1][0] - ax, points[index + 1][1] - az]
        const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1)
        nearest = Math.min(nearest, Math.hypot(x - ax - dx * t, z - az - dz * t))
    }
    return nearest
}

// How far (x, z) is outside a turned box ({ position, size, rotationY }); 0 inside.
export function outsideBox(x, z, { position, size, rotationY = 0 }) {
    const [dx, dz] = [x - position[0], z - position[2]]
    const [c, s] = [Math.cos(rotationY), Math.sin(rotationY)]
    return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - size[0] / 2), Math.max(0, Math.abs(dx * s + dz * c) - size[2] / 2))
}

// White on the crests, blue in the hollows: what a snowfield's shape is read by.
const tint = (colours, index, hollow, alpha) => {
    const deep = clamp(hollow, 0, 1)
    colours.set([255 * lerp(1, 0.68, deep), 255 * lerp(1, 0.78, deep), 255 * lerp(1, 0.96, deep), 255 * clamp(alpha, 0, 1)], index * 4)
}

// A field of snow lying over a floor: `depth(x, z)` is how thick it is there
// in metres, bare ground at 0. One mesh, without the squares that hold none.
export function snowField({ low: [x0, z0], high: [x1, z1], step = 0.25, base = 0.006, depth }) {
    const columns = Math.round((x1 - x0) / step)
    const rows = Math.round((z1 - z0) / step)
    const across = columns + 1
    const heights = new Float32Array(across * (rows + 1))
    const position = new Float32Array(heights.length * 3)
    const colours = new Uint8ClampedArray(heights.length * 4)
    for (let row = 0; row <= rows; row += 1) for (let column = 0; column <= columns; column += 1) {
        const at = row * across + column
        const [x, z] = [x0 + column * step, z0 + row * step]
        heights[at] = Math.max(0, depth(x, z))
        position.set([x, base + heights[at], z], at * 3)
    }
    const height = (row, column) => heights[clamp(row, 0, rows) * across + clamp(column, 0, columns)]
    for (let row = 0; row <= rows; row += 1) for (let column = 0; column <= columns; column += 1) {
        const at = row * across + column
        const round = (height(row - 2, column) + height(row + 2, column) + height(row, column - 2) + height(row, column + 2)) / 4
        tint(colours, at, 0.14 + (round - heights[at]) * 14, smoothstep(heights[at], 0, 0.075))
    }
    // Squares that hide the ground wholly, and those it shows through.
    const index = []
    const deep = []
    for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
        const a = row * across + column
        if (heights[a] + heights[a + 1] + heights[a + across] + heights[a + across + 1] <= 0) continue
        const covers = [a, a + 1, a + across, a + across + 1].every(corner => colours[corner * 4 + 3] === 255)
        ;(covers ? deep : index).push(a, a + across, a + 1, a + 1, a + across, a + across + 1)
    }
    const field = new THREE.BufferGeometry()
    field.setAttribute('position', new THREE.BufferAttribute(position, 3))
    field.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(colours.buffer), 4, true))
    field.setIndex([...index, ...deep])
    field.computeVertexNormals()
    if (deep.length) {
        const cover = new THREE.BufferGeometry()
        for (const [name, attribute] of Object.entries(field.attributes)) cover.setAttribute(name, attribute)
        cover.setIndex(deep)
        field.setIndex(index)
        field.userData.deep = cover
    }
    return field
}

// Snow lying on a shape: a copy of whatever of it faces up, raised by how level
// it is there and crumbling away where it turns steep. `steep` is the upward
// lean it starts to stay at and the one it lies full at; `keep` picks the places.
export function snowOver(geometry, { steep = [0.35, 0.8], thick = 0.06, keep = null } = {}) {
    const [position, normal, index] = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.index]
    // One lean for each point, however many faces with their own meet there: the sheet must not tear.
    const points = new Map()
    const pointOf = Array.from({ length: position.count }, (_, at) => {
        const key = `${Math.round(position.getX(at) * 500)},${Math.round(position.getY(at) * 500)},${Math.round(position.getZ(at) * 500)}`
        const point = points.get(key) ?? { at, up: 0, count: 0, slot: -1 }
        point.up += normal.getY(at)
        point.count += 1
        points.set(key, point)
        return point
    })
    const [positions, colours, indices] = [[], [], []]
    const total = index ? index.count : position.count
    for (let face = 0; face < total; face += 3) {
        const corners = [0, 1, 2].map(corner => pointOf[index ? index.getX(face + corner) : face + corner])
        if (corners.every(({ up, count }) => up / count < steep[0])) continue
        if (corners[0] === corners[1] || corners[1] === corners[2] || corners[0] === corners[2]) continue
        if (keep && !keep(position.getX(corners[0].at), position.getY(corners[0].at), position.getZ(corners[0].at))) continue
        for (const point of corners) {
            if (point.slot < 0) {
                const [x, y, z] = [position.getX(point.at), position.getY(point.at), position.getZ(point.at)]
                const lying = smoothstep(point.up / point.count, ...steep)
                point.slot = positions.length / 3
                positions.push(x, y + 0.004 + thick * lying * (0.6 + 0.8 * groundNoise(x * 3.1 + y * 2, z * 3.1)), z)
                colours.push(255 - 60 * (1 - lying), 255 - 40 * (1 - lying), 255, 255 * lying)
            }
            indices.push(point.slot)
        }
    }
    const result = new THREE.BufferGeometry()
    result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3))
    result.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(colours), 4, true))
    result.setIndex(indices)
    result.computeVertexNormals()
    return result
}

// One mesh of many snow shapes (and things painted in vertex colours that stand in it).
export function mergeSnow(parts) {
    const ready = parts.map(part => {
        const { count } = part.getAttribute('position')
        if (!part.index) part.setIndex(Array.from({ length: count }, (_, index) => index))
        if (!part.getAttribute('normal')) part.computeVertexNormals()
        for (const name of Object.keys(part.attributes)) if (!['position', 'normal', 'color'].includes(name)) part.deleteAttribute(name)
        const painted = part.getAttribute('color')
        if (!painted || painted.itemSize !== 4 || !painted.normalized) {
            const colours = new Uint8Array(count * 4).fill(255)
            if (painted) for (let index = 0; index < count; index += 1) for (let channel = 0; channel < 3; channel += 1) colours[index * 4 + channel] = clamp(painted.getComponent(index, channel), 0, 1) * 255
            part.setAttribute('color', new THREE.BufferAttribute(colours, 4, true))
        }
        return part
    })
    const merged = mergeGeometries(ready)
    ready.forEach(part => part.dispose())
    return merged
}

// Snow lying where it settled. Each drift is a mound with soft shoulders and an
// uneven crest, thin or gone where the wind has scoured it: one mesh for all.
// `grain` is how far apart its points are, in metres.
export function snowGeometry(drifts) {
    return mergeSnow(drifts.map(({ position: [x, y, z], turn = 0, scale: [w, h, d], pool = false, grain = 0.28 }, number) => {
        const columns = Math.min(90, Math.max(7, Math.round(w / grain)))
        const rows = Math.min(90, Math.max(7, Math.round(d / grain)))
        const geometry = new THREE.PlaneGeometry(1, 1, columns, rows).rotateX(-Math.PI / 2)
        const at = geometry.getAttribute('position')
        const colours = new Uint8ClampedArray(at.count * 4)
        for (let index = 0; index < at.count; index += 1) {
            const [u, v] = [at.getX(index), at.getZ(index)]
            const [px, pz] = [x + u * w, z + v * d]
            const wave = 0.5 + 0.25 * Math.sin(px * 2.9 + number * 2.1 + Math.sin(pz * 1.3)) + 0.25 * Math.sin(pz * 3.4 + number + Math.sin(px * 2.7) * 1.4)
            const [edgeU, edgeV] = [1 - (Math.abs(u) * 2) ** 5, 1 - (Math.abs(v) * 2) ** 5]
            const lift = h * (0.5 + 1.1 * wave) * Math.max(0, edgeU * edgeV) ** 0.4
            // The rims wander in and out instead of running dead straight.
            const ragged = 1 - 0.1 * (1 - wave)
            if (pool) {
                // A shallow pool of it: the square drawn into a round with a wandering shore,
                // its rim thinning out over the ground.
                const reach = Math.max(Math.abs(u), Math.abs(v)) * 2
                const way = Math.atan2(v, u)
                const shore = reach * (0.8 + 0.16 * Math.sin(way * 3 + number * 2) + 0.09 * Math.sin(way * 7 + number))
                at.setXYZ(index, Math.cos(way) * shore * w / 2, h * (1 - reach ** 3.2) * (0.65 + 0.7 * wave) + 0.004, Math.sin(way) * shore * d / 2)
                tint(colours, index, 0.75 - wave * 0.9 + reach ** 4 * 0.4, 1 - smoothstep(reach, 0.74, 1))
                continue
            }
            at.setXYZ(index, u * w * (w < d ? ragged : 1), lift - 0.004, v * d * (d <= w ? ragged : 1))
            tint(colours, index, 0.7 - wave * 0.9, 1)
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(colours.buffer), 4, true))
        geometry.computeVertexNormals()
        return geometry.rotateY(turn).translate(x, y, z)
    }))
}
