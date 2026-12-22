import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, seeded } from '../kit'

// The Island Lair's cave (see LairTheme): rock surfaces with ledges, knobs
// and shaded crevices, lava cracks glowing through the walls, and
// stalactites grown from the ceiling's own surface.

// Smooth 2D value noise, 0..1.
function valueNoise(seed) {
    const hash = (x, y) => {
        const h = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453
        return h - Math.floor(h)
    }
    return (x, y) => {
        const ix = Math.floor(x)
        const iy = Math.floor(y)
        const fx = x - ix
        const fy = y - iy
        const sx = fx * fx * (3 - 2 * fx)
        const sy = fy * fy * (3 - 2 * fy)
        const a = hash(ix, iy)
        const b = hash(ix + 1, iy)
        const c = hash(ix, iy + 1)
        const d = hash(ix + 1, iy + 1)
        return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
    }
}

// How far a rock surface stands out at plane point (x, y): broad swells,
// ridged knobs and slabs, and bedding ledges stepping across it.
export function rockPush(seed, depth = 0.9) {
    const random = seeded(seed)
    const waves = Array.from({ length: 9 }, (_, index) => [random() * 6, random() * 6, 0.25 + index * 0.4, random() * 10])
    const noise = valueNoise(seed)
    return (x, y) => {
        let push = 0
        for (const [a, b, frequency, phase] of waves) push += Math.sin(x * frequency * (0.5 + a / 6) + phase) * Math.cos(y * frequency * (0.4 + b / 6) - phase) / (1 + frequency)
        let ridge = 0
        let amplitude = 0.2
        let frequency = 0.8
        for (let octave = 0; octave < 3; octave += 1) {
            ridge += (1 - Math.abs(noise(x * frequency + octave * 17, y * frequency * 1.4) * 2 - 1)) * amplitude
            frequency *= 2.2
            amplitude *= 0.42
        }
        const bed = y * 0.9 + noise(x * 0.25 + 40, y * 0.25) * 3
        const ledge = THREE.MathUtils.smoothstep(bed - Math.floor(bed), 0.7, 0.95) * 0.12
        return push * depth + (ridge - 0.17) * depth * 0.9 + ledge
    }
}

// A rock surface: a plane pushed in and out, `perMetre` rows a metre, with
// vertex colours darkening the hollows and lifting the proud edges.
export function rockSurface(width, height, seed, depth = 0.9, perMetre = 4) {
    const geometry = new THREE.PlaneGeometry(width, height, Math.round(width * perMetre), Math.round(height * perMetre))
    const push = rockPush(seed, depth)
    const tint = valueNoise(seed + 5)
    const position = geometry.getAttribute('position')
    const colours = new Float32Array(position.count * 3)
    const values = new Float32Array(position.count)
    for (let index = 0; index < position.count; index += 1) values[index] = push(position.getX(index), position.getY(index))
    // Hollows against the surface round them (a coarse ambient occlusion).
    const columns = Math.round(width * perMetre) + 1
    for (let index = 0; index < position.count; index += 1) {
        let around = 0
        let count = 0
        for (const step of [-2, 2, -2 * columns, 2 * columns]) {
            const other = index + step
            if (other < 0 || other >= position.count || (Math.abs(step) === 2 && Math.floor(other / columns) !== Math.floor(index / columns))) continue
            around += values[other]
            count += 1
        }
        const cavity = values[index] - around / Math.max(1, count)
        const shade = THREE.MathUtils.clamp(0.82 + cavity * 2.4 + (values[index] - 0.1) * 0.25, 0.38, 1.2)
        const warm = tint(position.getX(index) * 0.35, position.getY(index) * 0.35)
        colours.set([shade * (0.92 + warm * 0.16), shade * (0.96 + warm * 0.04), shade * (1.04 - warm * 0.12)], index * 3)
        position.setZ(index, values[index])
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    geometry.computeVertexNormals()
    return geometry
}

// Cooled crust split into plates, the cracks between them glowing where
// lava still runs: hottest at the foot of the wall, fading as they climb,
// some cracks gone cold and dark, finer crazing between the big ones.
export const CRACKS = /* glsl */`
float lairCrack(vec2 p) {
vec2 cell = floor(p);
vec2 f = fract(p);
float nearest = 8.0;
float second = 8.0;
for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
vec2 o = vec2(float(x), float(y));
vec2 h = vec2(kitHash(vec3(cell + o, 1.7)), kitHash(vec3(cell + o, 9.3)));
float d = length(o + 0.15 + 0.7 * h - f);
if (d < nearest) { second = nearest; nearest = d; } else if (d < second) second = d;
}
return second - nearest;
}
`

// The cave wall material: `material` gains the glowing cracks, its emissive
// colour and intensity still setting how hot they run.
export function lavaCrackMaterial(material) {
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vLairRock;')
            .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vec4 lairWorld = modelMatrix * vec4(transformed, 1.0);
vec3 lairAcross = normalize((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
vLairRock = vec3(dot(lairWorld.xyz, lairAcross), lairWorld.y, 0.0);`)
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vLairRock;\n${GLSL_NOISE}\n${CRACKS}`)
            .replace('#include <color_fragment>', `#include <color_fragment>
vec2 lairQ = vLairRock.xy * vec2(0.5, 0.3);
lairQ += 0.75 * vec2(kitNoise(vec3(lairQ * 1.2, 1.0)), kitNoise(vec3(lairQ * 1.2, 4.0))) + 0.25 * vec2(kitNoise(vec3(lairQ * 4.0, 6.0)), kitNoise(vec3(lairQ * 4.0, 9.0)));
float lairWidth = 0.008 + 0.045 * pow(kitNoise(vec3(lairQ * 1.7, 8.0)), 1.5);
float lairEdge = lairCrack(lairQ);
float lairFine = lairCrack(lairQ * 2.7 + 7.0);
float lairCore = 1.0 - smoothstep(0.0, lairWidth, lairEdge);
float lairHalo = 1.0 - smoothstep(0.0, 0.03 + lairWidth * 4.0, lairEdge);
float lairCraze = 1.0 - smoothstep(0.0, lairWidth * 0.45, lairFine);
float lairLive = smoothstep(0.4, 0.68, kitNoise(vec3(lairQ * 0.5, 3.0)));
float lairHeat = 1.0 - smoothstep(0.0, 3.5 + 3.5 * kitNoise(vec3(lairQ * 0.8, 2.0)), vLairRock.y);
// The fissures themselves are dark, open seams in the rock.
diffuseColor.rgb *= 1.0 - 0.8 * max(lairCore, lairCraze * 0.6) - 0.2 * lairHalo;`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float lairGlow = (lairCore * 1.1 + lairHalo * lairHalo * 0.22 + lairCraze * 0.3 * lairHeat) * lairLive * lairHeat;
// The trench's light rakes up the rock: ledges and undersides turned to it
// glow, their far sides stay dark, dying away with height and wavering.
vec3 lairFace = inverseTransformDirection(normal, viewMatrix);
float lairRake = pow(clamp(0.42 - 0.75 * lairFace.y, 0.0, 1.0), 1.7);
float lairFoot = (1.0 - smoothstep(-0.4, 7.5, vLairRock.y)) * (0.55 + 0.45 * kitNoise(vec3(vLairRock.xy * 0.45, emissive.g * 3.0)));
totalEmissiveRadiance = emissive * lairGlow + emissive.r * vec3(1.0, 0.3, 0.075) * mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.4))), 0.6) * lairRake * lairFoot * lairFoot * 13.0
+ vec3(1.0, 0.72, 0.32) * dot(emissive, vec3(0.33)) * lairCore * lairLive * lairHeat * lairHeat * 1.2;`)
    }
    material.customProgramCacheKey = () => 'lair-lava-cracks-2'
    return material
}

// A stalactite one unit long, hanging from its root at y 0: a broad drape
// where it leaves the rock, a ringed, lumpy body and a drip at the tip.
// `twin` adds a smaller one grown alongside.
export function stalactiteGeometry(seed, twin = false) {
    const random = seeded(seed)
    const build = (length, spin) => {
        const profile = []
        const rings = 16
        for (let row = rings; row >= 0; row -= 1) {
            const t = row / rings
            const body = 0.2 * (1 - t) ** 1.15 + 0.8 * (1 - t) ** 9
            const ring = 1 + 0.09 * Math.sin(t * 23 + spin * 5) + 0.05 * Math.sin(t * 51 + spin)
            const drip = t > 0.92 ? 0.025 * Math.sin((t - 0.92) / 0.08 * Math.PI) : 0
            profile.push(new THREE.Vector2(Math.max(0.002, body * ring + drip), -t * length))
        }
        const geometry = new THREE.LatheGeometry(profile, 9)
        const position = geometry.getAttribute('position')
        for (let index = 0; index < position.count; index += 1) {
            const x = position.getX(index)
            const z = position.getZ(index)
            const angle = Math.atan2(z, x)
            const lump = 1 + 0.16 * Math.sin(angle * 2 + spin) + 0.08 * Math.sin(angle * 5 + position.getY(index) * 9 + spin)
            position.setXYZ(index, x * lump, position.getY(index), z * lump)
        }
        return geometry
    }
    const main = build(1, random() * 6)
    if (twin) main.copy(mergeGeometries([main, build(0.45 + random() * 0.2, random() * 6).scale(0.6, 1, 0.6).translate(0.24, 0, 0.12)]))
    main.computeVertexNormals()
    // Darker and damp at the root, paler mineral toward the drip.
    const position = main.getAttribute('position')
    const colours = new Float32Array(position.count * 3)
    for (let index = 0; index < position.count; index += 1) {
        const shade = 0.7 + 0.55 * Math.min(1, -position.getY(index))
        colours.set([shade * 1.04, shade, shade * 0.95], index * 3)
    }
    main.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    return main
}
