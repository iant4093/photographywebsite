import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seeded } from '../kit'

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
                float rockGrain = dot(diffuseColor.rgb, vec3(0.333));
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.7, 0.77, 0.86) * (0.9 + 0.25 * rockGrain), vSnow);`)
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
