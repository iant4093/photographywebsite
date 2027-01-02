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

// Great blocks a few metres across, each standing out by its own amount and
// leaning its own way, with a tight crease where one meets the next.
function blockNoise(seed) {
    const roll = (x, y, salt) => {
        const h = Math.sin(x * 127.1 + y * 311.7 + seed * 41.3 + salt * 19.19) * 43758.5453
        return h - Math.floor(h)
    }
    return (x, y) => {
        const [u, v] = [x / 3.6, y / 2.5]
        const [ix, iy] = [Math.floor(u), Math.floor(v)]
        let [near, next, value, other] = [9, 9, 0, 0]
        for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
            const [cx, cy] = [ix + dx, iy + dy]
            const [px, py] = [cx + 0.15 + 0.7 * roll(cx, cy, 1), cy + 0.15 + 0.7 * roll(cx, cy, 2)]
            const away = Math.hypot(px - u, py - v)
            if (away >= next) continue
            const stands = (roll(cx, cy, 3) - 0.5) * 1.5 + (roll(cx, cy, 4) - 0.5) * 1.1 * (u - px) + (0.15 - roll(cx, cy, 5)) * 1.1 * (v - py)
            if (away < near) [next, other, near, value] = [near, value, away, stands]
            else [next, other] = [away, stands]
        }
        const crease = THREE.MathUtils.smoothstep(next - near, 0, 0.16)
        return THREE.MathUtils.lerp((value + other) / 2, value, crease) - 0.16 * (1 - crease)
    }
}

// How far a rock surface stands out at plane point (x, y): a few great
// leaning blocks over broad swells, ridged knobs, and bedding ledges stepping across.
export function rockPush(seed, depth = 0.9) {
    const random = seeded(seed)
    const waves = Array.from({ length: 9 }, (_, index) => [random() * 6, random() * 6, 0.25 + index * 0.4, random() * 10])
    const noise = valueNoise(seed)
    const blocks = blockNoise(seed)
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
        const stands = (push * 0.6 + blocks(x, y) * 0.62 + (ridge - 0.17) * 0.55) * depth + ledge
        // Never so far out as to bury the pipes and trusses.
        const most = 0.85 * depth
        return stands > most ? most + (stands - most) * 0.2 : stands
    }
}

// A rock surface: a plane pushed in and out, `perMetre` rows a metre, with
// vertex colours darkening the hollows and lifting the proud edges.
// (In parts, for roomPrebuild.)
const POINTS = 1000
export function* rockSurface(width, height, seed, depth = 0.9, perMetre = 4) {
    const geometry = new THREE.PlaneGeometry(width, height, Math.round(width * perMetre), Math.round(height * perMetre))
    const push = rockPush(seed, depth)
    const tint = valueNoise(seed + 5)
    const position = geometry.getAttribute('position')
    const colours = new Float32Array(position.count * 3)
    const values = new Float32Array(position.count)
    for (let index = 0; index < position.count; index += 1) {
        if (index % POINTS === 0) yield
        values[index] = push(position.getX(index), position.getY(index))
    }
    // Hollows against the surface round them (a coarse ambient occlusion).
    const columns = Math.round(width * perMetre) + 1
    for (let index = 0; index < position.count; index += 1) {
        if (index % POINTS === 0) yield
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
    yield
    geometry.computeVertexNormals()
    return geometry
}

// The rock's own skin, in both the walls' and the roof's materials: most of
// it great calm slabs, broken into chips only along bands and in patches,
// with a dark cleft where one gives way to the other. Projected along
// whichever way the rock faces, so nothing stretches down a steep side.
// `at` is the fragment's place in the room.
// (Whatever changes slowly across the rock is worked out at its vertices, a
// few to the metre, and only the fine grain at every pixel.)
export function rockSkin(shader, at) {
    shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vRockLow;\n${shader.vertexShader.includes('float kitNoise') ? '' : GLSL_NOISE}`)
        .replace('// rock-low', `vRockLow = vec3(kitNoise(${at} * vec3(0.17, 0.5, 0.17) + 3.0) * 0.62 + kitNoise(${at} * vec3(0.55, 1.1, 0.55) + 20.0) * 0.38, kitNoise(${at} * 1.7), kitNoise(${at} * 0.9 + 7.0));`)
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRockLow;')
        .replace('#include <map_fragment>', `vec3 rockAt = ${at};
vec3 rockFace = inverseTransformDirection(normalize(vNormal), viewMatrix);
float rockBand = vRockLow.x;
float rockChips = smoothstep(0.575, 0.6, rockBand);
float rockCleft = smoothstep(0.045, 0.0, abs(rockBand - 0.585));
vec3 rockWay = abs(rockFace) + 0.16 * (vRockLow.y - 0.5);
vec2 rockUv = rockWay.y > max(rockWay.x, rockWay.z) ? rockAt.xz : rockWay.x > rockWay.z ? rockAt.zy : rockAt.xy;
rockUv *= rockChips > 0.5 ? 0.16 : 0.05;
vec3 rockTone = texture2D(map, rockUv).rgb;
// The slabs are quiet: an even tone, weathered in broad stains, with a fine tooth.
float rockGrain = kitNoise(rockAt * 5.0);
float rockStain = vRockLow.z * 0.6 + rockGrain * 0.25 + (vViewPosition.z < 9.0 ? kitNoise(rockAt * 23.0) : 0.5) * 0.15;
rockTone = mix(mix(rockTone, vec3(0.052, 0.042, 0.037), 0.62) * (0.45 + 1.1 * rockStain), rockTone, rockChips);
diffuseColor.rgb *= rockTone * (1.0 - 0.8 * rockCleft);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * texture2D(roughnessMap, rockUv).g;')
        .replace('#include <normal_fragment_maps>', `vec3 rockBump = texture2D(normalMap, rockUv).xyz * 2.0 - 1.0;
rockBump.xy *= normalScale * mix(0.7, 1.0, rockChips);
normal = normalize(getTangentFrame(-vViewPosition, normal, rockUv) * rockBump);`)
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
            .replace('#include <common>', `#include <common>\nvarying vec3 vLairRock;\nvarying vec3 vLairWorld;\nvarying vec4 vLairSlow;\nvarying vec4 vLairSlower;\nuniform vec3 emissive;\n${GLSL_NOISE}`)
            .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vec4 lairWorld = modelMatrix * vec4(transformed, 1.0);
vec3 lairAcross = normalize((modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
vLairWorld = lairWorld.xyz;
vLairRock = vec3(dot(lairWorld.xyz, lairAcross), lairWorld.y, 0.0);
// How the seams wander, how wide they gape, where they run hot and how far up.
vec2 lairSlow = vLairRock.xy * vec2(0.5, 0.3);
vec2 lairDrift = 0.75 * vec2(kitNoise(vec3(lairSlow * 1.2, 1.0)), kitNoise(vec3(lairSlow * 1.2, 4.0)));
vLairSlow = vec4(lairDrift, 0.008 + 0.045 * pow(kitNoise(vec3((lairSlow + lairDrift) * 1.7, 8.0)), 1.5), kitNoise(vec3((lairSlow + lairDrift) * 0.5, 3.0)));
vLairSlower = vec4(3.5 + 3.5 * kitNoise(vec3((lairSlow + lairDrift) * 0.8, 2.0)), 1.5 * kitNoise(vec3(vLairRock.xy * vec2(0.22, 0.5), 11.0)),
kitNoise(vec3(vLairRock.xy * vec2(1.3, 1.9), 14.0)), kitNoise(vec3(vLairRock.xy * 0.45, emissive.g * 3.0)));
// rock-low`)
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vLairRock;\nvarying vec3 vLairWorld;\nvarying vec4 vLairSlow;\nvarying vec4 vLairSlower;\n${GLSL_NOISE}\n${CRACKS}`)
            .replace('#include <color_fragment>', `#include <color_fragment>
vec2 lairQ = vLairRock.xy * vec2(0.5, 0.3);
lairQ += vLairSlow.xy;
lairQ += 0.25 * vec2(kitNoise(vec3(lairQ * 4.0, 6.0)), kitNoise(vec3(lairQ * 4.0, 9.0)));
float lairWidth = vLairSlow.z;
float lairEdge = lairCrack(lairQ);
// (The fine crazing only shows by its glow, low down.)
float lairFine = vLairRock.y < vLairSlower.x ? lairCrack(lairQ * 2.7 + 7.0) : 1.0;
float lairCore = 1.0 - smoothstep(0.0, lairWidth, lairEdge);
float lairHalo = 1.0 - smoothstep(0.0, 0.03 + lairWidth * 4.0, lairEdge);
float lairCraze = 1.0 - smoothstep(0.0, lairWidth * 0.45, lairFine);
float lairLive = smoothstep(0.4, 0.68, vLairSlow.w);
float lairHeat = 1.0 - smoothstep(0.0, vLairSlower.x, vLairRock.y);
// Old flows in the cut rock, tilted and kinked: black basalt, rust-red
// cinder and pale ash, with sulphur crusted just over the lava.
float lairBed = vLairRock.y * 1.15 + vLairRock.x * 0.1 + vLairSlower.y + 0.22 * rockGrain;
float lairLayer = kitHash(vec3(floor(lairBed), 3.0, 5.0));
float lairSeam = smoothstep(0.0, 0.1, fract(lairBed)) * smoothstep(1.0, 0.93, fract(lairBed));
vec3 lairStone = lairLayer < 0.42 ? vec3(0.62, 0.6, 0.64) : lairLayer < 0.72 ? vec3(1.5, 0.72, 0.5) : vec3(1.9, 1.55, 1.2);
diffuseColor.rgb *= mix(vec3(1.0), lairStone, 0.45 + 0.4 * rockChips) * (0.6 + 0.4 * lairSeam);
float lairSulphur = smoothstep(0.52, 0.72, vLairSlower.z * 0.6 + rockGrain * 0.4) * smoothstep(2.4, 0.6, vLairRock.y);
diffuseColor.rgb = mix(diffuseColor.rgb, dot(diffuseColor.rgb, vec3(0.5)) * vec3(1.5, 1.15, 0.2) + vec3(0.012, 0.009, 0.0), lairSulphur);
// The fissures themselves are dark, open seams in the rock.
diffuseColor.rgb *= 1.0 - 0.8 * max(lairCore, lairCraze * 0.6) - 0.2 * lairHalo;`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float lairGlow = (lairCore * 1.1 + lairHalo * lairHalo * 0.22 + lairCraze * 0.3 * lairHeat) * lairLive * lairHeat;
// The trench's light rakes up the rock: ledges and undersides turned to it
// glow, their far sides stay dark, dying away with height and wavering.
vec3 lairFace = inverseTransformDirection(normal, viewMatrix);
float lairRake = pow(clamp(0.42 - 0.75 * lairFace.y, 0.0, 1.0), 1.7);
float lairFoot = (1.0 - smoothstep(-0.4, 7.5, vLairRock.y)) * (0.55 + 0.45 * vLairSlower.w);
totalEmissiveRadiance = emissive * lairGlow + emissive.r * vec3(1.0, 0.3, 0.075) * mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.4))), 0.6) * lairRake * lairFoot * lairFoot * 13.0
+ vec3(1.0, 0.72, 0.32) * dot(emissive, vec3(0.33)) * lairCore * lairLive * lairHeat * lairHeat * 1.2;`)
        rockSkin(shader, 'vLairWorld')
    }
    material.customProgramCacheKey = () => 'lair-lava-cracks-5'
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

// ------------------------------------------------------------------- vent

// The old volcano's throat: a shaft up through the roof over the torpedo,
// between two trusses, open to the sky.
export const VENT = { x: -4.6, z: -6.5, radius: 2.15, top: 16.5 }

// The ceiling with the throat's mouth taken out of it (the ceiling's plane,
// before it is laid flat: its y is the room's z + 13).
export function openVent(geometry) {
    const position = geometry.getAttribute('position')
    const index = geometry.index.array
    const kept = []
    for (let at = 0; at < index.length; at += 3) {
        let x = 0
        let y = 0
        for (let corner = 0; corner < 3; corner += 1) {
            x += position.getX(index[at + corner]) / 3
            y += position.getY(index[at + corner]) / 3
        }
        if (Math.hypot(x - VENT.x, y - VENT.z - 13) > VENT.radius + 0.25) kept.push(index[at], index[at + 1], index[at + 2])
    }
    geometry.setIndex(kept)
    return geometry
}

// The throat itself, in room space: a thick, broken lip hanging out of the
// ceiling (`roof(x, z)` is its height), then fluted walls narrowing upward.
export function ventGeometry(roof) {
    const around = 72
    const noise = valueNoise(83)
    // [radius against the mouth's, height above the roof, how rough]: out of the rock, under the lip, up the throat.
    const rows = [[1.5, 0.25, 0.1], [1.32, -0.12, 0.35], [1.14, -0.42, 0.5], [0.98, -0.34, 0.5], [0.93, 0.05, 0.4], [0.96, 0.5, 0.5], [1.02, 1.1, 0.7], [0.94, 1.8, 0.8], [1.0, 2.6, 0.8], [0.86, 3.5, 0.8], [0.9, 4.5, 0.7], [0.74, 5.6, 0.6], [0.7, 7.2, 0.4]]
    const positions = []
    const colours = []
    const uvs = []
    for (const [reach, up, rough] of rows) {
        for (let step = 0; step <= around; step += 1) {
            const turn = (step % around) / around * Math.PI * 2
            const [c, s] = [Math.cos(turn), Math.sin(turn)]
            const lump = noise(c * 2.2 + 9 + up * 0.5, s * 2.2 + 9 - up * 0.7) - 0.5
            // Flutes where gas once scoured the rock, kinked from ledge to ledge.
            const flute = Math.abs(Math.sin(turn * 5.5 + noise(up * 0.9, 3) * 3)) - 0.5
            const r = VENT.radius * reach + (lump * 1.1 + flute * 0.3) * rough
            const [x, z] = [VENT.x + c * r, VENT.z + s * r]
            positions.push(x, roof(x, z) + up + lump * rough * 0.5, z)
            const shade = 0.72 + lump * 0.7 + flute * 0.35
            colours.push(shade, shade * 0.98, shade * 0.96)
            uvs.push(step / around * 0.7, up * 0.08)
        }
    }
    const index = []
    for (let row = 0; row < rows.length - 1; row += 1) for (let step = 0; step < around; step += 1) {
        const a = row * (around + 1) + step
        index.push(a, a + 1, a + around + 1, a + 1, a + around + 2, a + around + 1)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(positions.length), 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    geometry.setIndex(index)
    geometry.computeVertexNormals()
    return geometry
}
