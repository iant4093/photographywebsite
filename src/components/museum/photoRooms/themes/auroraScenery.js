import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { paintedTexture, seeded } from '../kit'
import { createAir } from './forestFoliage'

// Natural ground pieces for the Aurora Tundra: weathered boulders with snow
// lying on their tops (one smooth mesh, the snow blended in per vertex), and
// snowdrifts whose skirts meet the ground tangentially instead of in a step.

const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
}

// A boulder about two units across, resting on y = 0 with its foot sunk a
// little: lumpy, split by a few flat fracture faces, darker in its hollows
// and at its foot, with lichen on the rock and (for `snow` > 0) a pillow of
// snow on whatever faces up. Carries `color` and a `snow` weight (0..1).
export function boulderGeometry(seed, { detail = 9, snow = 1, squash = 0.62, cuts = 7 } = {}) {
    const random = seeded(seed)
    let geometry = new THREE.IcosahedronGeometry(1, detail)
    geometry.deleteAttribute('normal')
    geometry.deleteAttribute('uv')
    geometry = mergeVertices(geometry)
    const position = geometry.getAttribute('position')
    const o = Array.from({ length: 12 }, () => random() * 10)
    const planes = Array.from({ length: cuts }, () => [new THREE.Vector3(random() - 0.5, random() * 0.9 - 0.15, random() - 0.5).normalize(), 0.5 + random() * 0.28])
    const p = new THREE.Vector3()
    const d = new THREE.Vector3()
    const hollow = new Float32Array(position.count)
    const wave = (a, b, c, k, i) => Math.sin(a * k + o[i]) * Math.sin(b * k * 1.13 + o[i + 1]) * Math.sin(c * k * 0.91 + o[i + 2])
    for (let index = 0; index < position.count; index += 1) {
        d.fromBufferAttribute(position, index).normalize()
        const bump = 0.22 * wave(d.x, d.y, d.z, 1.7, 0) + 0.11 * wave(d.y, d.z, d.x, 4.2, 3) + 0.05 * wave(d.z, d.x, d.y, 11, 6) + 0.02 * wave(d.x, d.z, d.y, 27, 9)
        p.copy(d).multiplyScalar(1 + bump)
        // Fracture faces: the rock is shaved flat where it crosses a plane.
        for (const [n, k] of planes) {
            const over = p.dot(n) - k
            if (over > 0) p.addScaledVector(n, -over * 0.96)
        }
        hollow[index] = bump
        p.y = (p.y < 0 ? p.y * 0.42 : p.y * squash) + 0.04
        position.setXYZ(index, p.x, p.y, p.z)
    }
    geometry.computeVertexNormals()
    geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox
    const normal = geometry.getAttribute('normal')
    const n = new THREE.Vector3()
    const weights = new Float32Array(position.count)
    const colours = new Float32Array(position.count * 3)
    const [dark, light, lichen, frost, quartz] = ['#76808f', '#f0f4fa', '#b9c488', '#ffffff', '#e8e2d6'].map(hex => new THREE.Color(hex))
    // Bedding: tilted bands of warmer and cooler stone, a few pale quartz veins.
    const strata = ['#b48d62', '#5f6974', '#cdb994', '#4a4d55', '#9a6f4e', '#7f8a96', '#bfa07a'].map(hex => new THREE.Color(hex))
    const bed = new THREE.Vector3(random() - 0.5, 2.2, random() - 0.5).normalize()
    const vein = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize()
    const colour = new THREE.Color()
    const band = new THREE.Color()
    for (let index = 0; index < position.count; index += 1) {
        p.fromBufferAttribute(position, index)
        n.fromBufferAttribute(normal, index)
        const h = (p.y - min.y) / (max.y - min.y)
        const angle = Math.atan2(p.z, p.x)
        const lie = n.y + 0.4 * (h - 0.55) + 0.12 * Math.sin(angle * 3 + o[0]) + 0.06 * Math.sin(angle * 8 + o[1])
        const s = snow * smooth(0.74, 0.86, lie) * smooth(0.5, 0.7, h)
        weights[index] = s
        // The snow pillow: thicker toward the crown, rounded at its lip.
        p.addScaledVector(n, s * (0.05 + 0.05 * h))
        position.setXYZ(index, p.x, p.y, p.z)
        colour.copy(dark).lerp(light, THREE.MathUtils.clamp(0.5 + hollow[index] * 2.4 + (random() - 0.5) * 0.18, 0, 1))
        const layer = p.dot(bed) * 3.4 + 0.6 * Math.sin(p.x * 3 + o[5]) * Math.sin(p.z * 2.6 + o[6])
        const k = ((Math.floor(layer) % strata.length) + strata.length) % strata.length
        band.copy(strata[k]).lerp(strata[(k + 1) % strata.length], THREE.MathUtils.smoothstep(layer - Math.floor(layer), 0.75, 1))
        colour.multiply(band).multiplyScalar(1.75)
        if (Math.abs(Math.sin(p.dot(vein) * 9 + o[7])) < 0.06) colour.lerp(quartz, 0.55)
        const patch = Math.sin(p.x * 7 + o[2]) * Math.sin(p.z * 6 + o[3]) * Math.sin(p.y * 8 + o[4])
        if (patch > 0.35 && n.y > -0.2) colour.lerp(lichen, Math.min(0.55, (patch - 0.35) * 2))
        // Hoarfrost creeping down from the snow's edge, shadow at the foot.
        colour.lerp(frost, snow * smooth(0.6, 0.74, lie) * 0.35)
        colour.multiplyScalar(0.6 + 0.4 * smooth(0, 0.3, h))
        colours.set([colour.r, colour.g, colour.b], index * 3)
    }
    geometry.computeVertexNormals()
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    geometry.setAttribute('snow', new THREE.BufferAttribute(weights, 1))
    return withPlanarUV(geometry, 0.8)
}

// UVs projected on a tilted plane, `scale` repeats a unit (no seam to show).
function withPlanarUV(geometry, scale) {
    const position = geometry.getAttribute('position')
    const uv = new Float32Array(position.count * 2)
    for (let index = 0; index < position.count; index += 1) {
        uv[index * 2] = (position.getX(index) + position.getZ(index) * 0.35) * scale
        uv[index * 2 + 1] = (position.getY(index) - position.getZ(index) * 0.6) * scale
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    geometry.computeBoundingSphere()
    return geometry
}

// Rock that turns to snow where its geometry's `snow` weight says so.
export function snowRockMaterial(parameters) {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, ...parameters })
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float snow;\nvarying float vSnow;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSnow = snow;')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying float vSnow;')
            .replace('#include <color_fragment>', `#include <color_fragment>
                float snowGrain = dot(diffuseColor.rgb, vec3(0.333));
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.77, 0.86) * (0.9 + 0.25 * snowGrain), vSnow);`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.78, vSnow);')
            // The night's fill takes the stone's own colour, so its bands show in shadow.
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(vColor.rgb * 2.2, vec3(1.0), vSnow);')
    }
    material.customProgramCacheKey = () => 'tundra-snow-rock2'
    return material
}

// A snowdrift one unit in radius and height: a bell whose foot runs out flat
// into the snowfield, its outline and crest wavering.
export function driftGeometry(seed = 1, segments = 22) {
    const random = seeded(seed)
    const o = [random() * 6, random() * 6, random() * 6]
    const profile = Array.from({ length: 10 }, (_, k) => {
        const r = Math.max(0.001, 1 - k / 9)
        return new THREE.Vector2(r, (1 - r * r) ** 2)
    })
    let geometry = new THREE.LatheGeometry(profile, segments)
    geometry.deleteAttribute('normal')
    geometry.deleteAttribute('uv')
    geometry = mergeVertices(geometry)
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index)
        const z = position.getZ(index)
        const a = Math.atan2(z, x)
        const f = 1 + 0.1 * Math.sin(a * 3 + o[0]) + 0.05 * Math.sin(a * 7 + o[1])
        position.setXYZ(index, x * f, position.getY(index) * (1 + 0.18 * Math.sin(a * 2 + o[2])) - 0.004, z * f)
    }
    geometry.computeVertexNormals()
    return withPlanarUV(geometry, 0.5)
}

// The tundra's air: barely a breath, so laden boughs only nod (forestFoliage's wind).
export const TUNDRA_AIR = createAir([18, 17, -20])

// One bough of a snow-laden spruce, trunk end at the left: dark blue-green
// needles hanging from every twig, and snow lying along the tops of them in
// thick, soft-edged loads, blue in its own shade. (The bottom strip is bark, as
// treeCards' firs expect.)
export const ladenBoughTexture = () => paintedTexture('tundra-laden-bough-3', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    const strip = size * 0.09
    const height = size - strip - size * 0.02
    const middle = height / 2
    const twigs = []
    for (let index = 0; index < 34; index += 1) {
        const t = 0.02 + index / 34 * 0.93
        const reach = middle * 0.95 * Math.min(1, 0.55 + t * 2.2) * (1 - t) ** 0.62
        for (const side of [-1, 1]) {
            const x = t * size
            const length = reach * (0.82 + random() * 0.24)
            twigs.push([x, middle, x + length * 0.62, middle + side * length, side])
        }
    }
    const needles = ['#1b3a34', '#254b41', '#16302c', '#30594c', '#3d6a58']
    context.lineCap = 'round'
    const along = ([x0, y0, x1, y1], k) => [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k]
    for (const twig of [...twigs, [0, middle, size * 0.985, middle, 0]]) {
        const [x0, y0, x1, y1] = twig
        const length = Math.hypot(x1 - x0, y1 - y0)
        const angle = Math.atan2(y1 - y0, x1 - x0)
        context.strokeStyle = '#33271f'
        context.lineWidth = 2.5
        context.beginPath(); context.moveTo(x0, y0); context.lineTo(x1, y1); context.stroke()
        for (let d = 0; d < length; d += 2.6) for (const side of [-1, 1]) {
            const [x, y] = along(twig, d / length)
            const turn = angle + side * (0.55 + random() * 0.5)
            const l = 13 + random() * 9
            context.strokeStyle = needles[Math.floor(random() * needles.length)]
            context.lineWidth = 1.6 + random() * 1.1
            context.beginPath(); context.moveTo(x, y); context.lineTo(x + Math.cos(turn) * l, y + Math.sin(turn) * l); context.stroke()
        }
    }
    // Snow: loads strung along the twigs, their shaded undersides first, then the lit tops, some twigs shaken bare.
    const loads = []
    for (const twig of [...twigs, [0, middle, size * 0.97, middle, 0]]) {
        const length = Math.hypot(twig[2] - twig[0], twig[3] - twig[1])
        // Thick along the bough's spine, thinning out so the twig ends hang dark below it.
        const laden = twig[4] ? 0.5 + random() * 0.32 : 1
        for (let d = 3; d < length * 0.97; d += 5) {
            if (d / length > laden || random() < 0.12 + 0.35 * d / length) continue
            const [x, y] = along(twig, d / length)
            loads.push([x + (random() - 0.5) * 4, y + (random() - 0.5) * 4, 6.5 + random() * 6 * (1 - 0.5 * d / length), Math.atan2(twig[3] - twig[1], twig[2] - twig[0])])
        }
    }
    for (const [dx, dy, grow, colour] of [[2.5, 3, 1.12, 'rgb(118,146,186)'], [1, 1, 1, 'rgb(196,214,236)'], [-1.6, -1.8, 0.72, 'rgb(246,250,255)']]) {
        context.fillStyle = colour
        for (const [x, y, r, angle] of loads) {
            context.beginPath(); context.ellipse(x + dx, y + dy, r * 1.25 * grow, r * 0.72 * grow, angle, 0, Math.PI * 2); context.fill()
        }
    }
    // Bark with snow driven into it.
    context.fillStyle = '#4a3c32'
    context.fillRect(0, size - strip, size, strip)
    for (let index = 0; index < 120; index += 1) {
        context.fillStyle = ['#372b23', '#5c4c40', '#2b211b', '#6f5f52', '#b9c6d6'][Math.floor(random() * 4.4)]
        context.fillRect(random() * size, size - strip + 1, 1 + random() * 5, strip)
    }
})

// The canvas lit from within, as brightly as its `glow` says.
export function glowingCanvas(material) {
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying float vGlow;')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGlow;')
    }
    material.customProgramCacheKey = () => 'tundra-tent-glow'
    return material
}
