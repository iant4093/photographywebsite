import * as THREE from 'three'
import { blurredLayer, paintedTexture } from '../kit'

// Surface detail for materials that were one flat colour: painted steel,
// galvanised ducts, chrome, concrete, rubber, vinyl, cast iron, bronze,
// stone, cloth. Most of their meshes are merged parts, boxes and lathes whose
// UVs are stretched or empty, so the detail is projected three ways in the
// mesh's own space (per instance for instanced and batched meshes) from one
// shared, mipmapped 512 px texture, and only uniforms differ between kinds:
// every detailed material with the same base features shares one program.
//
// The texture's channels, each tiling, 0.5 = no change:
//   R  grain: pores, pits and mottling at the millimetre-to-centimetre scale;
//   G  runs and scratches: vertical rain streaks (along +v, so down the
//      walls) and short bright scratches;
//   B  blotches: big soft stains and patches (grime, rust, patina, lichen).
// A material mixes them into its albedo, roughness, a bump and a "stain"
// colour (rust, verdigris, dust) that also eats into its metalness.

const LAYER_SIZE = 512

// One channel's pattern, painted grey on a layer of its own.
function channelLayer(size, paint) {
    const layer = document.createElement('canvas')
    layer.width = layer.height = size
    const context = layer.getContext('2d')
    context.fillStyle = '#808080'
    context.fillRect(0, 0, size, size)
    paint(context)
    return layer
}

const grey = (value, alpha) => `rgba(${value},${value},${value},${alpha})`

// Strokes and dots wrapped at the tile's edges, so the pattern tiles.
function wrappedDot(context, size, x, y, r) {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
        if (x + dx < -r || x + dx > size + r || y + dy < -r || y + dy > size + r) continue
        context.beginPath(); context.arc(x + dx, y + dy, r, 0, Math.PI * 2); context.fill()
    }
}

function paintGrain(context, size, random) {
    // Soft mottling a few centimetres across, then pores and grit.
    blurredLayer(context, size, 6, layer => {
        for (let index = 0; index < 260; index += 1) {
            layer.fillStyle = grey(random() < 0.5 ? 60 : 200, 0.18 + random() * 0.2)
            wrappedDot(layer, size, random() * size, random() * size, 6 + random() * 18)
        }
    })
    let colour = null
    for (let index = 0; index < 5200; index += 1) {
        const dark = random() < 0.55
        const next = dark ? grey(40, 0.5) : grey(225, 0.4)
        if (next !== colour) context.fillStyle = colour = next
        const s = 0.8 + random() * (dark ? 2.2 : 1.4)
        context.fillRect(random() * size, random() * size, s, s)
    }
    // A few pits with a lit lip.
    for (let index = 0; index < 90; index += 1) {
        const x = random() * size
        const y = random() * size
        const r = 1.2 + random() * 2.6
        context.fillStyle = grey(200, 0.5)
        wrappedDot(context, size, x + 0.8, y + 0.8, r)
        context.fillStyle = grey(20, 0.75)
        wrappedDot(context, size, x, y, r * 0.8)
    }
}

function paintRuns(context, size, random) {
    // Rain runs: thin darker streaks down the tile, fading out (wrapped top to bottom).
    for (let index = 0; index < 150; index += 1) {
        const x = random() * size
        const y = random() * size
        const length = 40 + random() * 220
        const width = 1 + random() * 5
        const dark = random() < 0.75
        const alpha = 0.12 + random() * 0.28
        for (const dy of [-size, 0, size]) for (const dx of [-size, 0, size]) {
            const top = y + dy
            if (top > size || top + length < 0 || x + dx < -width || x + dx > size + width) continue
            const gradient = context.createLinearGradient(0, top, 0, top + length)
            gradient.addColorStop(0, grey(dark ? 30 : 220, alpha))
            gradient.addColorStop(1, grey(dark ? 30 : 220, 0))
            context.fillStyle = gradient
            context.fillRect(x + dx - width / 2, top, width, length)
        }
    }
    // Scratches: short, bright, in loose families of directions.
    context.lineCap = 'round'
    for (let index = 0; index < 220; index += 1) {
        const x = random() * size
        const y = random() * size
        const angle = (random() < 0.5 ? 0.3 : 2.1) + (random() - 0.5) * 0.7
        const length = 6 + random() * 40
        context.strokeStyle = grey(random() < 0.8 ? 240 : 25, 0.35 + random() * 0.4)
        context.lineWidth = 0.6 + random() * 0.9
        for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
            const sx = x + dx
            const sy = y + dy
            if (sx < -length || sx > size + length || sy < -length || sy > size + length) continue
            context.beginPath(); context.moveTo(sx, sy); context.lineTo(sx + Math.cos(angle) * length, sy + Math.sin(angle) * length); context.stroke()
        }
    }
}

function paintBlotches(context, size, random) {
    // Cloudy, multi-scale noise (a few octaves of soft dots): a band of it
    // gives stains with ragged, organic edges rather than spots.
    for (const [blur, count, low, high, alpha] of [[26, 90, 24, 80, 0.45], [9, 280, 6, 24, 0.3], [2.5, 700, 1.5, 6, 0.22]]) {
        blurredLayer(context, size, blur, layer => {
            for (let index = 0; index < count; index += 1) {
                layer.fillStyle = grey(random() < 0.5 ? 20 : 235, alpha * (0.6 + random() * 0.6))
                wrappedDot(layer, size, random() * size, random() * size, low + random() * (high - low))
            }
        })
    }
}

export const detailTexture = () => paintedTexture('surface-detail', LAYER_SIZE, (context, size, random) => {
    if (!context) return
    context.fillStyle = '#000000'
    context.fillRect(0, 0, size, size)
    context.globalCompositeOperation = 'lighter'
    for (const [paint, channel] of [[paintGrain, '#ff0000'], [paintRuns, '#00ff00'], [paintBlotches, '#0000ff']]) {
        const layer = channelLayer(size, layerContext => paint(layerContext, size, random))
        const layerContext = layer.getContext('2d')
        layerContext.globalCompositeOperation = 'multiply'
        layerContext.fillStyle = channel
        layerContext.fillRect(0, 0, size, size)
        context.drawImage(layer, 0, 0)
    }
    context.globalCompositeOperation = 'source-over'
}, { color: false, seed: 4093 })

// Kinds. tile: metres per repeat of the texture. albedo/rough/bump: how much
// each channel (R grain, G runs, B blotches) darkens or lightens the colour,
// roughens it and raises it. stain: a colour laid where `stainMix` of the
// channels passes `band`, with `stainRough` added roughness and `metalLoss`
// of the metalness gone (rust and patina are not metal).
export const SURFACES = {
    // Enamelled or painted steel: a little orange peel, runs of grime, worn chips.
    paint: { tile: 1.4, albedo: [0.14, 0.34, 0.24], rough: [0.06, 0.08, 0.14], bump: [0.5, 0.3, 0], bumpScale: 0.6,
        stain: ['#4a3a2e', 0.35], stainMix: [0.2, 0.3, 0.5], band: [0.58, 0.76], stainRough: 0.3, metalLoss: 0.6 },
    // Hot-dip galvanised ducts and flashing: spangle mottling, white rust, rain runs.
    galvanised: { tile: 0.9, albedo: [0.45, 0.16, 0.2], rough: [0.3, 0.1, 0.2], bump: [0.3, 0.1, 0], bumpScale: 0.35,
        stain: ['#c8c6bc', 0.45], stainMix: [0.25, 0.15, 0.6], band: [0.56, 0.74], stainRough: 0.35, metalLoss: 0.6 },
    // Stainless and brushed steel: fine long scratches, fingerprints in the roughness.
    steel: { tile: 0.7, albedo: [0.06, 0.14, 0.06], rough: [0.06, 0.2, 0.12], bump: [0.15, 0.35, 0], bumpScale: 0.25,
        stain: ['#6a6660', 0.15], stainMix: [0, 0.2, 0.8], band: [0.66, 0.82], stainRough: 0.2, metalLoss: 0.2 },
    // Chrome: clean, only smudges and the odd scratch in its gloss.
    chrome: { tile: 0.6, albedo: [0.02, 0.06, 0.04], rough: [0.03, 0.1, 0.1], bump: [0.05, 0.2, 0], bumpScale: 0.12,
        stain: ['#888888', 0], stainMix: [0, 0, 1], band: [0.9, 1], stainRough: 0, metalLoss: 0 },
    // Rusted steel: blistered, orange-brown in patches, flaking.
    rust: { tile: 0.8, albedo: [0.3, 0.25, 0.35], rough: [0.2, 0.1, 0.2], bump: [1.1, 0.4, 0.4], bumpScale: 1,
        stain: ['#7a3a1a', 0.75], stainMix: [0.35, 0.15, 0.5], band: [0.45, 0.68], stainRough: 0.35, metalLoss: 0.9 },
    // Cast iron (bolts, brackets, kettles, lantern frames): pitted, a bloom of rust.
    iron: { tile: 0.5, albedo: [0.28, 0.12, 0.2], rough: [0.2, 0.1, 0.15], bump: [1, 0.2, 0.2], bumpScale: 0.9,
        stain: ['#5a3420', 0.5], stainMix: [0.3, 0.1, 0.6], band: [0.55, 0.74], stainRough: 0.25, metalLoss: 0.8 },
    // Bronze and brass: dark in the hollows, verdigris creeping in patches.
    bronze: { tile: 0.6, albedo: [0.2, 0.18, 0.15], rough: [0.15, 0.1, 0.2], bump: [0.6, 0.2, 0.2], bumpScale: 0.6,
        stain: ['#4f8a72', 0.65], stainMix: [0.25, 0.25, 0.5], band: [0.55, 0.72], stainRough: 0.35, metalLoss: 0.9 },
    // Cast concrete: pores, form marks, rain runs from the top, damp stains.
    concrete: { tile: 1.6, albedo: [0.3, 0.3, 0.3], rough: [0.06, 0.04, 0.06], bump: [1.2, 0.25, 0.2], bumpScale: 1,
        stain: ['#3e3d38', 0.3], stainMix: [0.1, 0.4, 0.5], band: [0.56, 0.75], stainRough: 0, metalLoss: 0 },
    // Rough stone (footings, lanterns): grain, lichen in pale patches.
    stone: { tile: 1.1, albedo: [0.4, 0.15, 0.3], rough: [0.08, 0.04, 0.06], bump: [1.4, 0.2, 0.3], bumpScale: 1.1,
        stain: ['#a4ab7a', 0.5], stainMix: [0.2, 0, 0.8], band: [0.58, 0.76], stainRough: 0, metalLoss: 0 },
    // Rubber and black plastic: fine grain, dusty where it is not handled.
    rubber: { tile: 0.5, albedo: [0.3, 0.1, 0.2], rough: [0.12, 0.05, 0.1], bump: [0.6, 0.1, 0], bumpScale: 0.45,
        stain: ['#4a4743', 0.35], stainMix: [0.2, 0, 0.8], band: [0.6, 0.8], stainRough: 0.1, metalLoss: 0 },
    // Moulded plastic and enamel: smooth, a few scuffs.
    plastic: { tile: 0.8, albedo: [0.06, 0.12, 0.12], rough: [0.06, 0.14, 0.1], bump: [0.25, 0.2, 0], bumpScale: 0.25,
        stain: ['#6b6258', 0.15], stainMix: [0, 0.2, 0.8], band: [0.68, 0.84], stainRough: 0.15, metalLoss: 0 },
    // Vinyl upholstery: pebbled grain, a sheen worn into it.
    vinyl: { tile: 0.25, albedo: [0.2, 0.06, 0.18], rough: [0.2, 0.06, 0.16], bump: [1, 0, 0], bumpScale: 0.55,
        stain: ['#2a2420', 0.2], stainMix: [0, 0.2, 0.8], band: [0.64, 0.82], stainRough: -0.15, metalLoss: 0 },
    // Cloth, rope and paper: fibre and weave, uneven dye.
    cloth: { tile: 0.3, albedo: [0.3, 0.14, 0.2], rough: [0.06, 0.02, 0.04], bump: [0.9, 0.3, 0], bumpScale: 0.6,
        stain: ['#5a5040', 0.2], stainMix: [0.1, 0.1, 0.8], band: [0.64, 0.84], stainRough: 0, metalLoss: 0 },
    // Soil and potting mix: crumbs and damp patches.
    soil: { tile: 0.35, albedo: [0.7, 0.1, 0.4], rough: [0.1, 0, 0.1], bump: [1.6, 0, 0.3], bumpScale: 1.2,
        stain: ['#0e0a07', 0.5], stainMix: [0.2, 0, 0.8], band: [0.6, 0.8], stainRough: -0.3, metalLoss: 0 },
    // Living leaves and stems: veining and a waxy sheen that varies.
    leaf: { tile: 0.18, albedo: [0.25, 0.3, 0.3], rough: [0.1, 0.12, 0.1], bump: [0.3, 0.6, 0], bumpScale: 0.4,
        stain: ['#8a8a3a', 0.25], stainMix: [0.2, 0, 0.8], band: [0.64, 0.82], stainRough: 0.1, metalLoss: 0 },
    // Fur and feathers: fine fibre, darker roots, uneven tone.
    fur: { tile: 0.08, albedo: [0.3, 0.3, 0.2], rough: [0.05, 0.05, 0.05], bump: [0.6, 0.6, 0], bumpScale: 0.5,
        stain: ['#2a2018', 0.15], stainMix: [0.2, 0.3, 0.5], band: [0.62, 0.82], stainRough: 0, metalLoss: 0 },
    // Mushroom caps and stems: soft, finely flecked, bruised in patches.
    fungus: { tile: 0.1, albedo: [0.25, 0.1, 0.3], rough: [0.1, 0.05, 0.1], bump: [0.5, 0.2, 0], bumpScale: 0.35,
        stain: ['#8a6a46', 0.3], stainMix: [0.2, 0, 0.8], band: [0.62, 0.82], stainRough: 0.1, metalLoss: 0 },
    // Painted timber and boards with no grain texture of their own.
    timber: { tile: 0.9, albedo: [0.2, 0.3, 0.25], rough: [0.08, 0.1, 0.1], bump: [0.5, 0.6, 0], bumpScale: 0.6,
        stain: ['#3a2c20', 0.3], stainMix: [0.1, 0.4, 0.5], band: [0.62, 0.8], stainRough: 0.15, metalLoss: 0 },
}

const VERTEX_PARS = /* glsl */`
varying vec3 vDetailPos;
varying vec3 vDetailNormal;`

// Instanced and batched meshes: in each instance's placed space, so copies
// differ and a scaled-up unit shape keeps the texture's metre scale.
const VERTEX = /* glsl */`
vec4 detailPlaced = vec4(transformed, 1.0);
vec3 detailNormal = normal;
#ifdef USE_BATCHING
    detailPlaced = batchingMatrix * detailPlaced;
    detailNormal = mat3(batchingMatrix) * detailNormal;
#endif
#ifdef USE_INSTANCING
    detailPlaced = instanceMatrix * detailPlaced;
    detailNormal = mat3(instanceMatrix) * detailNormal;
#endif
vDetailPos = detailPlaced.xyz;
vDetailNormal = detailNormal;`

const FRAGMENT_PARS = /* glsl */`
uniform sampler2D detailMap;
uniform vec4 detailAlbedo;
uniform vec4 detailRough;
uniform vec4 detailBump;
uniform vec4 detailStain;
uniform vec4 detailStainMix;
uniform vec2 detailBand;
varying vec3 vDetailPos;
varying vec3 vDetailNormal;
vec3 detailSample(vec3 p, vec3 n) {
    vec3 w = abs(n);
    w = w * w;
    w = w * w;
    w /= max(w.x + w.y + w.z, 1e-4);
    return texture2D(detailMap, p.zy).rgb * w.x + texture2D(detailMap, p.xz).rgb * w.y + texture2D(detailMap, p.xy).rgb * w.z;
}`

const COLOR = /* glsl */`
vec3 detailSampled = detailSample(vDetailPos / detailAlbedo.w, normalize(vDetailNormal));
vec3 detailCentred = detailSampled - 0.5;
float detailStained = detailStain.a * smoothstep(detailBand.x, detailBand.y, dot(detailSampled, detailStainMix.rgb));
diffuseColor.rgb *= max(0.0, 1.0 + dot(detailCentred, detailAlbedo.rgb));
diffuseColor.rgb = mix(diffuseColor.rgb, detailStain.rgb, detailStained);`

const ROUGHNESS = /* glsl */`
roughnessFactor = clamp(roughnessFactor + dot(detailCentred, detailRough.rgb) + detailStained * detailRough.a, 0.03, 1.0);`

const METALNESS = /* glsl */`
metalnessFactor *= 1.0 - detailStained * detailStainMix.a;`

// A bump from the screen-space change in height (no extra samples), as
// three's perturbNormalArb (normalised surface derivatives, so the strength
// does not depend on distance).
const NORMAL = /* glsl */`
{
    float detailHeight = dot(detailSampled, detailBump.rgb) - detailStained * 0.4 * detailBump.w;
    vec2 detailSlope = vec2(dFdx(detailHeight), dFdy(detailHeight)) * detailBump.w;
    vec3 detailSigmaX = normalize(dFdx(-vViewPosition));
    vec3 detailSigmaY = normalize(dFdy(-vViewPosition));
    vec3 detailR1 = cross(detailSigmaY, normal);
    vec3 detailR2 = cross(normal, detailSigmaX);
    float detailDet = dot(detailSigmaX, detailR1) * faceDirection;
    vec3 detailGrad = sign(detailDet) * (detailSlope.x * detailR1 + detailSlope.y * detailR2);
    normal = normalize(abs(detailDet) * normal - detailGrad);
}`

const linear = hex => new THREE.Color(hex)

// The uniforms for a kind (with any of its numbers overridden).
export function surfaceUniforms(kind, overrides = {}) {
    const preset = { ...SURFACES[kind], ...overrides }
    if (!SURFACES[kind]) throw new Error(`Unknown surface kind: ${kind}`)
    const [stainColour, stainAmount] = preset.stain
    const stain = linear(stainColour)
    return {
        detailMap: { value: typeof document === 'undefined' ? null : detailTexture() },
        detailAlbedo: { value: new THREE.Vector4(...preset.albedo, preset.tile) },
        detailRough: { value: new THREE.Vector4(...preset.rough, preset.stainRough) },
        detailBump: { value: new THREE.Vector4(...preset.bump, preset.bumpScale) },
        detailStain: { value: new THREE.Vector4(stain.r, stain.g, stain.b, stainAmount) },
        detailStainMix: { value: new THREE.Vector4(...preset.stainMix, preset.metalLoss) },
        detailBand: { value: new THREE.Vector2(...preset.band) },
    }
}

// Gives a MeshStandardMaterial (or Physical) the detail of `kind`. Returns it.
export function surfaceDetail(material, kind, overrides = {}) {
    const uniforms = surfaceUniforms(kind, overrides)
    material.userData.surfaceDetail = { kind, uniforms }
    material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms)
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>${VERTEX_PARS}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX}`)
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>${FRAGMENT_PARS}`)
            .replace('#include <color_fragment>', `#include <color_fragment>${COLOR}`)
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>${ROUGHNESS}`)
            .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>${METALNESS}`)
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${NORMAL}`)
    }
    material.customProgramCacheKey = () => 'surface-detail-1'
    return material
}

// A new MeshStandardMaterial with `kind`'s detail.
export const detailed = (kind, parameters, overrides) => surfaceDetail(new THREE.MeshStandardMaterial(parameters), kind, overrides)

// Paper with long fibres and a few inclusions, for lanterns lit from inside
// (white, so a material's colour gives the paper's tint).
export const paperFibreTexture = () => paintedTexture('surface-paper-fibre', 256, (context, size, random) => {
    if (!context) return
    context.fillStyle = '#f4efe4'
    context.fillRect(0, 0, size, size)
    // Cloudy thickness: thicker paper glows a little less.
    blurredLayer(context, size, 8, layer => {
        for (let index = 0; index < 60; index += 1) {
            layer.fillStyle = `rgba(${random() < 0.5 ? '190,180,160' : '255,255,250'},${0.25 + random() * 0.3})`
            wrappedDot(layer, size, random() * size, random() * size, 8 + random() * 26)
        }
    })
    context.lineCap = 'round'
    for (let index = 0; index < 420; index += 1) {
        const x = random() * size
        const y = random() * size
        const angle = random() * Math.PI
        const length = 6 + random() * 30
        context.strokeStyle = random() < 0.7 ? `rgba(150,136,110,${0.15 + random() * 0.25})` : `rgba(255,255,255,${0.3 + random() * 0.3})`
        context.lineWidth = 0.5 + random() * 0.8
        context.beginPath()
        context.moveTo(x, y)
        context.quadraticCurveTo(x + Math.cos(angle) * length * 0.5 + (random() - 0.5) * 6, y + Math.sin(angle) * length * 0.5 + (random() - 0.5) * 6,
            x + Math.cos(angle) * length, y + Math.sin(angle) * length)
        context.stroke()
    }
    for (let index = 0; index < 40; index += 1) {
        context.fillStyle = `rgba(110,90,60,${0.2 + random() * 0.3})`
        wrappedDot(context, size, random() * size, random() * size, 0.6 + random() * 1.4)
    }
}, { repeat: [2, 1] })
