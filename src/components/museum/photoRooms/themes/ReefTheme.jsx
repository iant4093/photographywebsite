/* eslint-disable react-hooks/immutability -- Fish, rays, turtles, jellies, swaying coral and the chest's lid animate their three.js objects in place. */
import { lazy, Suspense, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Glow, glowTexture, GLSL_NOISE, InstanceColors, Instances, paintedTexture, Particles, PhotoScreen, reliefMaps, rockGeometry, stoneSurface, seeded, SkyDome, speckle, surfaceDetail } from '../kit'
import { useMuseumProp } from '../../useMuseumProp'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { playMuseumSound } from '../../museumSound'
import { fireMuseumFlash } from '../../museumEffects'
import { ReefLife } from './ReefLife'
import { crabGeometry, FISH, mantaGeometry, sharkGeometry, turtleGeometry, whaleGeometry } from './ReefCreatures'
import { pose } from './ReefSwim'
import { reefGuests, useSwimmers } from './ReefSwimmerSet'
import { createPair, PairPlaces } from './PairPlaces'
import { PhotoLight } from './PhotoLight'
import { ReefSwimmers } from './ReefSwimmers'
import { StaticBatch } from './LairReefBatch'
import { likelyRoomQuality, prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { prefersReducedMotion, useDaylight, useSeason } from './roomAmbience'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { bake, boulderGeometry, driftsGeometry, giantKelpGeometry, limb, liveRockGeometry, pebbleGeometry, rubbleGardenGeometry, seagrassGeometry, shellShardGeometry } from './ReefGarden'
import { pinnacleGeometry, wreckGeometry, wreckMatrix } from './ReefDeep'
import { COIN_SECONDS, COINS, FEED_SECONDS, slideCoin, stepTankFish, tankFish } from './ReefTouch'
import { octopusMosaicTexture } from './ReefMosaic'
import { anchorParts, bellJarGeometry, benchParts, cabinetParts, chestParts, chimneyGeometry, crateParts, helmetParts, hoardParts, hoseGeometry, scallopGeometry, tripodGeometry } from './ReefShapes'

// Reef Dome: a glass dome on the sea floor, ribbed and riveted in old brass.
// Kelp and coral sway outside, fish school around the glass, a turtle and
// jellyfish drift past, and the photo hangs in a riveted brass frame.

const SKY = { top: '#03243a', bottom: '#0b5268', horizon: '#0f6c80' }
const DOME = { z: -12, rx: 12.5, ry: 9.6, rz: 14.5 }
const C = hex => new THREE.Color(hex)

// Surface detail (kit surfaceDetail) for the vertex-coloured coral: polyp
// pits, chalky mottling and a pale bleached crust in patches.
const CORAL = { scale: 14, mottle: 0.35, pits: 0.6, grime: 0.3, grimeColor: '#e8dcd0', bump: 0.8 }
// Wood that has spent years under water: grain, salt bloom and dark rot.
const SEA_WOOD = { scale: 3, grime: 0.5, grimeColor: '#1a1a14', mottle: 0.35, pits: 0.3 }

// ----------------------------------------------------------------- textures


// Sand: tone patches, grains and shell grit (its ripples are shaped in the shader).
const sandTexture = () => paintedTexture('reef-sand-2', 1024, (context, size, random) => {
    speckle(context, size, random, { base: '#c8b98f', flecks: ['#c8b98f'], count: 0,
        blotches: [['rgba(90,110,100,0.07)', 24, 150], ['rgba(235,225,190,0.08)', 20, 130]] })
    const flecks = ['#bdae84', '#d4c79f', '#b0a176', '#ded3b2', '#a09166', '#e8dfc4']
    for (let index = 0; index < 30000; index += 1) {
        context.fillStyle = flecks[Math.floor(random() * flecks.length)]
        const s = 0.6 + random() * 1.6
        context.fillRect(random() * size, random() * size, s, s)
    }
}, { repeat: [26, 26] })

// Old brass: warm metal, darker grime in streaks, green verdigris and scratches.
const brassTexture = (repeat = [1, 1]) => paintedTexture('reef-brass', 512, (context, size, random) => {
    speckle(context, size, random, { base: '#b08a4a', flecks: ['#c39a58', '#9a763c', '#d2aa66', '#8a6a34'], count: 9000,
        blotches: [['rgba(60,40,15,0.2)', 20, 70], ['rgba(70,160,135,0.2)', 12, 45], ['rgba(240,210,150,0.25)', 16, 60]] })
    for (let index = 0; index < 90; index += 1) {
        context.strokeStyle = `rgba(${random() < 0.5 ? '40,28,10' : '240,215,160'},${0.1 + random() * 0.2})`
        context.lineWidth = 0.6 + random() * 1.2
        const x = random() * size
        const y = random() * size
        const angle = random() * Math.PI
        const length = 10 + random() * 60
        context.beginPath()
        context.moveTo(x, y)
        context.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length)
        context.stroke()
    }
}, { repeat })

// Brain coral's maze of ridges: a dozen ripples of one width laid across each
// other in every direction, which settles into winding walls and valleys.
const brainTexture = () => paintedTexture('reef-brain-maze-2', 256, (context, size, random) => {
    const waves = []
    for (let index = 0; index < 13; index += 1) {
        const angle = index / 13 * Math.PI
        // Whole ripples across the tile, so it repeats without a seam.
        waves.push([Math.round(Math.cos(angle) * 17), Math.round(Math.sin(angle) * 17), random() * Math.PI * 2])
    }
    const picture = context.createImageData(size, size)
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
        let sum = 0
        for (const [kx, ky, phase] of waves) sum += Math.cos((kx * x + ky * y) / size * Math.PI * 2 + phase)
        const wall = Math.min(1, Math.max(0, sum / 3.6 + 0.72))
        const lit = 0.62 + 0.38 * wall * wall * (3 - 2 * wall) + (random() - 0.5) * 0.05
        picture.data.set([250 * lit, 238 * lit ** 1.12, 218 * lit ** 1.25, 255], (y * size + x) * 4)
    }
    context.putImageData(picture, 0, 0)
}, { repeat: [3, 2] })

// A sea fan's lattice, drawn white on transparent so instances can tint it.
const fanTexture = () => paintedTexture('reef-fan', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    context.strokeStyle = '#ffffff'
    context.lineCap = 'round'
    const tips = []
    const branch = (x, y, angle, length, width, depth) => {
        const nx = x + Math.cos(angle) * length
        const ny = y - Math.sin(angle) * length
        context.lineWidth = width
        context.beginPath()
        context.moveTo(x, y)
        context.quadraticCurveTo((x + nx) / 2 + (random() - 0.5) * 10, (y + ny) / 2, nx, ny)
        context.stroke()
        if (depth === 0 || ny < size * 0.06) { tips.push([nx, ny]); return }
        for (const turn of [-0.35, 0.35]) branch(nx, ny, angle + turn + (random() - 0.5) * 0.3, length * (0.78 + random() * 0.1), width * 0.7, depth - 1)
    }
    branch(size / 2, size, Math.PI / 2, size * 0.2, 12, 6)
    // Fine cross-links make the net.
    context.lineWidth = 1.4
    for (let index = 0; index < 500; index += 1) {
        const [ax, ay] = tips[Math.floor(random() * tips.length)]
        const t = random()
        const x = size / 2 + (ax - size / 2) * t
        const y = size + (ay - size) * t
        context.beginPath()
        context.moveTo(x, y)
        context.lineTo(x + (random() - 0.5) * 30, y + (random() - 0.5) * 30)
        context.stroke()
    }
}, { repeat: [1, 1] })

// Sea-soaked teak: four planks of warm, grainy wood, silvered and greened
// where the water has worked at it, dark seams and a row of copper nails.
const woodTexture = () => paintedTexture('reef-wood-2', 512, (context, size, random) => {
    const plank = size / 4
    for (let row = 0; row < 4; row += 1) {
        const y0 = row * plank
        context.fillStyle = ['#8a6240', '#7a5434', '#94693f', '#80583a'][row]
        context.fillRect(0, y0, size, plank)
        for (let grain = 0; grain < 46; grain += 1) {
            context.strokeStyle = `rgba(${random() < 0.55 ? '45,28,14' : '170,130,85'},${0.15 + random() * 0.3})`
            context.lineWidth = 0.6 + random() * 1.6
            const y = y0 + 4 + random() * (plank - 8)
            const phase = random() * 6
            context.beginPath()
            context.moveTo(0, y)
            for (let x = 0; x <= size; x += 16) context.lineTo(x, y + Math.sin(x * 0.018 + phase) * 2.2 + Math.sin(x * 0.07 + grain) * 0.6)
            context.stroke()
        }
        // A knot or two.
        for (let knot = 0; knot < 1 + Math.floor(random() * 2); knot += 1) {
            const x = random() * size
            const y = y0 + plank * (0.3 + random() * 0.4)
            for (let ring = 6; ring > 0; ring -= 1) {
                context.strokeStyle = `rgba(50,30,14,${0.12 + ring * 0.04})`
                context.lineWidth = 1
                context.beginPath(); context.ellipse(x, y, ring * 3.2, ring * 1.4, 0, 0, Math.PI * 2); context.stroke()
            }
        }
    }
    // Weathering: silvered, green-tinged patches and darker water stains.
    speckleBlotches(context, size, random, [['rgba(170,175,160,0.18)', 18, 70], ['rgba(70,110,90,0.16)', 12, 50], ['rgba(30,20,10,0.2)', 14, 60]])
    for (let row = 0; row <= 4; row += 1) {
        context.fillStyle = 'rgba(18,12,6,0.9)'
        context.fillRect(0, row * plank - 2.5, size, 5)
        context.fillStyle = 'rgba(255,230,190,0.12)'
        context.fillRect(0, row * plank + 2.5, size, 1.5)
        // Copper nails at the plank ends, gone green.
        if (row < 4) for (const x of [14, size - 14]) for (const dy of [0.3, 0.7]) {
            context.fillStyle = '#3a6a58'
            context.beginPath(); context.arc(x, row * plank + plank * dy, 3.2, 0, Math.PI * 2); context.fill()
            context.fillStyle = 'rgba(200,240,220,0.4)'
            context.beginPath(); context.arc(x - 0.8, row * plank + plank * dy - 0.8, 1.2, 0, Math.PI * 2); context.fill()
        }
    }
}, { repeat: [1, 1] })

function speckleBlotches(context, size, random, blotches) {
    for (const [colour, number, radius] of blotches) for (let index = 0; index < number; index += 1) {
        const x = random() * size
        const y = random() * size
        const r = radius * (0.4 + random())
        const gradient = context.createRadialGradient(x, y, 0, x, y, r)
        gradient.addColorStop(0, colour)
        gradient.addColorStop(1, 'rgba(0,0,0,0)')
        context.fillStyle = gradient
        context.fillRect(x - r, y - r, 2 * r, 2 * r)
    }
}

// --------------------------------------------------------------- geometries

// Kelp: three tapered, ruffled fronds that twist as they rise, olive at the
// holdfast fading to gold at the tips. One unit tall.
function kelpGeometry() {
    const fronds = []
    for (let frond = 0; frond < 3; frond += 1) {
        const rows = 16
        const positions = []
        const uvs = []
        const colours = []
        const indices = []
        const turn = frond / 3 * Math.PI * 2
        const lean = 0.08 + frond * 0.03
        for (let row = 0; row <= rows; row += 1) {
            const t = row / rows
            const width = 0.03 + 0.14 * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.7
            const twist = turn + t * 1.6
            const cx = Math.cos(turn) * lean * t + Math.sin(t * 4 + frond) * 0.04
            const cz = Math.sin(turn) * lean * t
            const colour = C('#3e5a1e').lerp(C('#b9a63e'), t ** 1.4)
            // Each row: an edge, the midrib folded a little forward, the other edge.
            for (const side of [-1, 0, 1]) {
                const ruffle = side ? Math.sin(t * 40 + side + frond) * 0.025 * t : 0
                const fold = side ? 0 : width * 0.35
                positions.push(cx + Math.cos(twist) * width * side - Math.sin(twist) * fold, t, cz + Math.sin(twist) * width * side + Math.cos(twist) * fold + ruffle)
                uvs.push((side + 1) / 2, t)
                const shade = side ? colour.clone().multiplyScalar(1.12) : colour.clone().lerp(C('#6a5a1a'), 0.35)
                colours.push(shade.r, shade.g, shade.b)
            }
            if (row < rows) {
                const i = row * 3
                indices.push(i, i + 1, i + 3, i + 1, i + 4, i + 3, i + 1, i + 2, i + 4, i + 2, i + 5, i + 4)
            }
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
        geometry.setIndex(indices)
        geometry.computeVertexNormals()
        fronds.push(geometry.toNonIndexed())
    }
    return mergeGeometries(fronds, false)
}

// Staghorn coral: a few levels of forking branches, pale at the tips.
function staghornGeometry(seed, sides = 5) {
    const random = seeded(seed)
    const parts = []
    const grow = (from, direction, length, radius, depth) => {
        const to = from.clone().addScaledVector(direction, length)
        parts.push([limb(from, to, radius, radius * 0.72, sides), p => C('#ffffff').multiplyScalar(0.55 + 0.45 * Math.min(1, p.y / 0.9))])
        if (depth === 0) return
        for (let child = 0; child < 2 + (random() < 0.4 ? 1 : 0); child += 1) {
            const next = direction.clone().applyAxisAngle(new THREE.Vector3(random() - 0.5, 0, random() - 0.5).normalize(), 0.35 + random() * 0.45)
            next.y = Math.max(0.3, next.y)
            grow(to, next.normalize(), length * (0.68 + random() * 0.15), radius * 0.72, depth - 1)
        }
    }
    for (let trunk = 0; trunk < 3; trunk += 1) {
        const angle = trunk / 3 * Math.PI * 2 + random()
        grow(new THREE.Vector3(Math.cos(angle) * 0.06, 0, Math.sin(angle) * 0.06), new THREE.Vector3(Math.cos(angle) * 0.4, 1, Math.sin(angle) * 0.4).normalize(), 0.32, 0.05, 3)
    }
    return bake(parts)
}

// Tube coral: a clump of open pipes with bright mouths.
function tubeGeometry(seed) {
    const random = seeded(seed)
    const parts = []
    for (let tube = 0; tube < 9; tube += 1) {
        const angle = random() * Math.PI * 2
        const r = random() * 0.22
        const h = 0.25 + random() * 0.5
        const radius = 0.04 + random() * 0.035
        const x = Math.cos(angle) * r
        const z = Math.sin(angle) * r
        parts.push([new THREE.CylinderGeometry(radius, radius * 0.8, h, 8, 1, true).translate(x, h / 2, z), p => C('#ffffff').multiplyScalar(0.45 + 0.4 * p.y / h)])
        parts.push([new THREE.TorusGeometry(radius, radius * 0.25, 4, 8).rotateX(Math.PI / 2).translate(x, h, z), C('#fff3b0')])
        parts.push([new THREE.CircleGeometry(radius * 0.95, 8).rotateX(-Math.PI / 2).translate(x, h - 0.03, z), C('#3a1a10')])
    }
    return bake(parts)
}

// Anemone: a squat column crowned with tentacles that tip outward.
function anemoneGeometry() {
    const parts = [[new THREE.CylinderGeometry(0.16, 0.2, 0.16, 12).translate(0, 0.08, 0), C('#7a2a3a')]]
    const tentacles = 44
    for (let index = 0; index < tentacles; index += 1) {
        const angle = index * 2.39996
        const ring = Math.sqrt((index + 0.5) / tentacles)
        const base = new THREE.Vector3(Math.cos(angle) * 0.14 * ring, 0.15, Math.sin(angle) * 0.14 * ring)
        const tip = base.clone().add(new THREE.Vector3(Math.cos(angle) * 0.22 * ring, 0.28 + 0.1 * (1 - ring), Math.sin(angle) * 0.22 * ring))
        parts.push([limb(base, tip, 0.018, 0, 4), p => C('#ffffff').multiplyScalar(0.55 + 0.6 * Math.min(1, (p.y - 0.15) / 0.3))])
    }
    return bake(parts)
}

// A sea urchin: a dark ball bristling with spines.
function urchinGeometry() {
    const parts = [[new THREE.IcosahedronGeometry(0.12, 1).scale(1, 0.75, 1), C('#2a1430')]]
    const direction = new THREE.Vector3()
    for (let index = 0; index < 40; index += 1) {
        const y = 1 - (index + 0.5) / 40 * 1.4
        const r = Math.sqrt(Math.max(0, 1 - y * y))
        const angle = index * 2.39996
        direction.set(Math.cos(angle) * r, y, Math.sin(angle) * r).normalize()
        parts.push([limb(direction.clone().multiplyScalar(0.08), direction.clone().multiplyScalar(0.3), 0.012, 0, 3), C('#3a1a44')])
    }
    return bake(parts)
}

// ---------------------------------------------------------------- materials

// A standard material that sways in the current, rooted at each instance's
// origin and bending more toward the tip. One shared program for kelp, sea
// fans and anemones; `amount` and `speed` are per material.
function swayMaterial(parameters, { amount = 0.18, speed = 0.8 } = {}) {
    const material = new THREE.MeshStandardMaterial(parameters)
    material.onBeforeCompile = shader => {
        shader.uniforms.time = { value: 0 }
        shader.uniforms.swayAmount = { value: amount }
        shader.uniforms.swaySpeed = { value: speed }
        material.userData.shader = shader
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float time; uniform float swayAmount; uniform float swaySpeed;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
vec3 swayRoot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
float swayHeight = max(position.y, 0.0);
// (However strong the current, a blade is only so long: it bows, it does not lie down.)
float swayBend = min(swayHeight * swayHeight * swayAmount, swayHeight * 0.36);
// One current through all of it: a long swell rolling across the sea floor, so a
// whole bed leans over together, the next a moment later, and all lift back in
// the slack. Its tops follow after their roots; each has a flutter of its own.
float swell = time * 0.62 - dot(swayRoot.xz, vec2(0.086, 0.05)) - position.y * 0.1;
float swayPush = 0.55 + 1.05 * (sin(swell) + 0.35 * sin(swell * 2.3 + 0.8)) * (0.75 + 0.25 * sin(time * 0.11));
vec3 swayWay = normalize(transpose(mat3(instanceMatrix)) * vec3(0.86, 0.0, 0.5));
float swayTime = time * swaySpeed * 1.6 + swayRoot.x * 1.3 + swayRoot.z * 1.7;
transformed += swayWay * swayPush * swayBend;
transformed.x += sin(swayTime + position.y * 2.2) * swayBend * 0.22;
transformed.z += sin(swayTime * 0.8 + position.y * 1.7 + 1.3) * swayBend * 0.18;
transformed.y -= 0.35 * abs(swayPush) * swayBend;`)
    }
    material.customProgramCacheKey = () => 'reef-sway-2'
    return material
}

// (With reduced motion the current and the light on the sand run at a third of their pace: calm, not still.)
function useShaderTime(materials) {
    const pace = useMemo(() => (prefersReducedMotion() ? 0.33 : 1), [])
    useFrame(({ clock }) => {
        for (const material of materials) if (material.userData.shader) material.userData.shader.uniforms.time.value = clock.elapsedTime * pace
    })
}

// Sunlight caustics rippling over the sand, added to its emissive light: two
// drifting cellular webs (the bright seams between Voronoi cells), warped by
// noise so the cells stay organic, and patchy where the surface is calmer.
const CAUSTICS = /* glsl */`
float reefCausticWeb(vec2 p, float t) {
vec2 cell = floor(p);
vec2 f = fract(p);
float nearest = 8.0;
float second = 8.0;
for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
vec2 o = vec2(float(x), float(y));
vec2 h = vec2(kitHash(vec3(cell + o, 3.1)), kitHash(vec3(cell + o, 7.7)));
float d = length(o + 0.5 + 0.38 * sin(t + 6.2831 * h) - f);
if (d < nearest) { second = nearest; nearest = d; } else if (d < second) second = d;
}
return second - nearest;
}
// How the light drifts and where it is calm come from the corners of the mesh; the second, finer web only shows near by.
float reefCaustics(vec2 world, float t, vec2 drift, float calm, float away) {
vec2 p = world * 0.42 + drift;
float a = exp(-reefCausticWeb(p, t * 0.9) * 11.0);
float b = away < 15.0 ? exp(-reefCausticWeb(p * 1.37 + 3.7, -t * 0.7) * 13.0) * smoothstep(15.0, 11.0, away) : 0.0;
return (a * 0.75 + b * 0.45 + a * b * 1.4) * (0.35 + 0.65 * calm);
}
`
// The sea floor: a mesh close-set in and about the dome (what is worked out at
// its corners must bend smoothly there) and opening out into the haze.
function seabedGeometry(count) {
    const geometry = new THREE.PlaneGeometry(2, 2, count, count)
    const position = geometry.getAttribute('position')
    const spread = u => Math.sign(u) * (17 * Math.abs(u) + 63 * Math.abs(u) ** 5)
    for (let index = 0; index < position.count; index += 1) position.setXY(index, spread(position.getX(index)), spread(position.getY(index)))
    // (The texture as it lay on the plain 160 m square.)
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < uv.count; index += 1) uv.setXY(index, position.getX(index) / 160 + 0.5, position.getY(index) / 160 + 0.5)
    return geometry
}

function causticSand() {
    const map = sandTexture()
    const material = new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.6, roughness: [0.94, 0.88] }), emissive: '#ffffff', emissiveIntensity: 1 })
    // ReefLife: how strong the sun's caustics are (the time of day, a sunburst)
    // and how far they have turned to glowing plankton.
    material.userData.light = { value: 1 }
    material.userData.tide = { value: 0 }
    material.onBeforeCompile = shader => {
        shader.uniforms.time = { value: 0 }
        shader.uniforms.causticLight = material.userData.light
        shader.uniforms.causticTide = material.userData.tide
        material.userData.shader = shader
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vCausticWorld; varying vec4 vSandSlow; varying vec4 vSandLight; uniform float time;\n${GLSL_NOISE}`)
            .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
vCausticWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
// All that changes slowly over the sand, a few to the metre: its patches and drifts, which way the ripples run and how high, and how the light above it wanders.
vec2 sandAt = vCausticWorld.xz;
vSandSlow = vec4(kitNoise(vec3(sandAt * 0.16, 2.0)) * 0.6 + kitNoise(vec3(sandAt * 0.9, 5.0)) * 0.4,
smoothstep(0.34, 0.66, kitNoise(vec3(sandAt * vec2(0.13, 0.2) + 3.0, 8.0)) * 0.7 + kitNoise(vec3(sandAt * 0.45, 9.0)) * 0.3),
kitNoise(vec3(sandAt * 0.11, 7.0)), smoothstep(0.25, 0.65, kitNoise(vec3(sandAt * 0.3, 3.0))));
vSandLight = vec4(0.45 * vec2(kitNoise(vec3(sandAt * 0.252, time * 0.25)), kitNoise(vec3(sandAt * 0.252 + 5.2, time * 0.25))), smoothstep(0.25, 0.8, kitNoise(vec3(sandAt * 0.08, time * 0.05))), 0.0);`)
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nuniform float time;\nuniform float causticLight;\nuniform float causticTide;\nvarying vec3 vCausticWorld; varying vec4 vSandSlow; varying vec4 vSandLight;\n${GLSL_NOISE}\n${CAUSTICS}`)
            .replace('#include <color_fragment>', `#include <color_fragment>
// Broad patches of darker, wetter sand and paler drifts, so the floor never reads flat.
float sandPatch = vSandSlow.x;
float sandDune = vSandSlow.y;
diffuseColor.rgb *= (0.3 + 0.34 * sandPatch) * mix(vec3(0.8, 0.54, 0.33), vec3(1.62, 1.08, 0.56), sandDune);
// Fine dark silt and crushed shell gathered in the troughs.
diffuseColor.rgb *= 1.0 - 0.35 * smoothstep(0.55, 0.8, kitNoise(vec3(vCausticWorld.xz * 3.1, 6.0))) * (1.0 - sandDune);
// Wave ripples: skewed ridges (a steep lee face) about 20 cm apart,
// bending and breaking up across the floor, raised as a normal so
// they catch the light; flattened where the current is slack.
vec2 rippleAt = vCausticWorld.xz;
vec2 rippleDir = normalize(vec2(0.32, 1.0) + 0.35 * vec2(vSandSlow.z - 0.5, 0.0));
float ripplePhase = dot(rippleAt, rippleDir) * 31.0 + kitNoise(vec3(rippleAt * 0.6, 1.0)) * 9.0 + kitNoise(vec3(rippleAt * 2.2, 4.0)) * 1.6;
float rippleFade = 1.0 - smoothstep(0.6, 2.2, fwidth(ripplePhase));
float rippleAmount = (0.35 + 0.65 * vSandSlow.w) * rippleFade;
float rippleHeight = sin(ripplePhase) + 0.3 * sin(2.0 * ripplePhase);
vec2 rippleSlope = rippleDir * (cos(ripplePhase) + 0.6 * cos(2.0 * ripplePhase)) * 0.42 * rippleAmount;
diffuseColor.rgb *= 1.0 + 0.16 * rippleHeight * rippleAmount;
// The sand goes dark under the glowing tide.
diffuseColor.rgb *= 1.0 - 0.72 * causticTide;`)
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize(normal + (viewMatrix * vec4(-rippleSlope.x, 0.0, -rippleSlope.y, 0.0)).xyz);`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float fade = 1.0 - smoothstep(18.0, 40.0, length(vCausticWorld.xz - vec2(0.0, -12.0)));
float caustic = fade * causticLight > 0.0 ? reefCaustics(vCausticWorld.xz, time, vSandLight.xy, vSandLight.z, vViewPosition.z) : 0.0;
caustic *= 0.7 + 0.3 * rippleHeight * rippleAmount;
totalEmissiveRadiance = vec3(0.45, 0.85, 0.9) * caustic * 0.5 * fade * causticLight + vec3(0.02, 0.05, 0.06);
// The tide: waves of blue light rolling in over the sand, full of sparks.
if (causticTide > 0.0) {
float planktonWave = pow(kitNoise(vec3(vCausticWorld.xz * 0.35 + vec2(time * 0.25, 0.0), time * 0.15)), 2.0);
float planktonSpark = smoothstep(0.72, 0.92, kitNoise(vec3(vCausticWorld.xz * 14.0, time * 0.9)));
float plankton = planktonWave * (1.5 * pow(kitNoise(vec3(vCausticWorld.xz * 2.6, time * 0.4)), 2.0) + 2.6 * planktonSpark);
// Its leading edges break like surf, in bright threads.
float planktonEdge = abs(kitNoise(vec3(vCausticWorld.xz * 0.3 + vec2(time * 0.16, time * 0.05), time * 0.06)) - 0.5);
plankton += smoothstep(0.022, 0.0, planktonEdge) * (0.25 + 0.9 * kitNoise(vec3(vCausticWorld.xz * 5.0, time * 0.7)));
// Whoever walks there stirs it: light wells up underfoot and runs out in rings.
float planktonNear = length(vCausticWorld.xz - cameraPosition.xz);
float planktonRing = smoothstep(0.32, 0.0, abs(planktonNear - mod(time * 1.3, 5.2)));
plankton += exp(-planktonNear * planktonNear * 0.28) * (0.5 + 1.6 * planktonSpark) + planktonRing * exp(-planktonNear * 0.42) * 1.5;
totalEmissiveRadiance += mix(vec3(0.0, 0.1, 0.75), vec3(0.05, 0.62, 1.0), min(plankton * 0.8, 1.0)) * plankton * causticTide * 1.15;
}`)
    }
    material.customProgramCacheKey = () => 'reef-caustics-web-9'
    return material
}

// --------------------------------------------------------------------- dome

// Glass: a fresnel rim, soft vertical streaks of reflected light and a
// faint shimmer of caustics running over it.
// (Nothing here changes faster than the dome's own mesh: only the panes' edges
// and the fresnel are worked out at each pixel.)
const GLASS = /* glsl */`
varying vec3 vNormalView; varying vec3 vView; varying vec4 vPane;
void main() {
float away = 1.0 - abs(dot(normalize(vNormalView), normalize(vView)));
float rim = away * away * sqrt(away);
float pane = abs(fract(vPane.x) - 0.5) * 2.0;
float sheen = (smoothstep(0.42, 0.5, pane) * smoothstep(0.62, 0.52, pane) + 0.5 * smoothstep(0.66, 0.69, pane) * smoothstep(0.75, 0.71, pane)) * vPane.y;
float salt = smoothstep(0.8, 1.0, 1.0 - pane) * 0.5;
vec3 colour = vec3(0.6, 0.95, 1.0) * (0.07 + rim * 0.9) + vec3(0.8, 0.95, 1.0) * (vPane.w * 0.1 + sheen * 0.85 + salt * 0.22) + vec3(0.5, 0.9, 1.0) * vPane.z * 0.08;
gl_FragColor = vec4(colour, 0.09 + rim * 0.4 + sheen * 0.1);
}`
const GLASS_VERTEX = /* glsl */`
uniform float time;
varying vec3 vNormalView; varying vec3 vView; varying vec4 vPane;
${GLSL_NOISE}
void main() {
vec4 mv = modelViewMatrix * vec4(position, 1.0);
vView = -mv.xyz; vNormalView = normalMatrix * normal;
vec3 at = (modelMatrix * vec4(position, 1.0)).xyz;
vec3 r = reflect(-normalize(vView), normalize(vNormalView));
// Which pane (from the sphere's own turn, so none is torn at its seam); its sheen; the shimmer; the streaks.
vPane = vec4(uv.x * 20.0 + 0.5, smoothstep(0.6, 2.2, at.y) * smoothstep(8.6, 5.0, at.y) * (0.6 + 0.4 * kitNoise(at * 0.7)),
smoothstep(0.62, 0.9, kitNoise(vec3(at.xz * 0.5 + at.y * 0.3, time * 0.4))), smoothstep(0.55, 1.0, sin(r.x * 9.0 + r.y * 2.0) * 0.5 + 0.5) * smoothstep(-0.2, 0.6, r.y));
gl_Position = projectionMatrix * mv;
}`

function domePoint(theta, phi) {
    // theta around the vertical axis, phi from the horizon up.
    return new THREE.Vector3(Math.cos(phi) * Math.cos(theta) * DOME.rx, Math.sin(phi) * DOME.ry, DOME.z + Math.cos(phi) * Math.sin(theta) * DOME.rz)
}

function Dome() {
    const glass = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 } },
        vertexShader: GLASS_VERTEX,
        fragmentShader: GLASS, transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending, fog: false,
    }), [])
    useFrame(({ clock }) => { glass.uniforms.time.value = clock.elapsedTime })
    const brass = useMemo(() => {
        const map = brassTexture([10, 1])
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.6, roughness: [0.55, 0.3] }), metalness: 0.5, color: '#f0d8a0',
            emissive: '#4a3414', emissiveIntensity: 0.45 })
    }, [])
    const footing = useMemo(() => {
        const map = brassTexture([24, 1])
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 2, roughness: [0.6, 0.35] }), metalness: 0.45, color: '#c0a880',
            emissive: '#3a2a12', emissiveIntensity: 0.4 })
    }, [])
    // Brass rivet heads, tarnished and greening in the damp.
    const rivetMaterial = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#e8c07a', metalness: 0.6, roughness: 0.3, emissive: '#4a3414', emissiveIntensity: 0.5 }),
        'seaworn', { scale: 12, chips: 0.2, rust: 0.2, chipColor: '#6a9a84', chipMetal: 0.2 }), [])
    // Ribs, rings and the footing are built in world space so their sections stay round.
    const { ribs, rings, base, rivets } = useMemo(() => {
        const ribs = []
        const rivets = []
        for (let index = 0; index < 10; index += 1) {
            const theta = (index / 10) * Math.PI
            const points = []
            for (let step = 0; step <= 40; step += 1) {
                const phi = (step / 40) * Math.PI
                points.push(new THREE.Vector3(Math.cos(phi) * Math.cos(theta) * DOME.rx, Math.sin(phi) * DOME.ry, DOME.z + Math.cos(phi) * Math.sin(theta) * DOME.rz))
            }
            ribs.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 96, 0.13, 8))
            for (let step = 1; step < 36; step += 1) {
                const phi = (step / 36) * Math.PI
                const p = new THREE.Vector3(Math.cos(phi) * Math.cos(theta) * DOME.rx, Math.sin(phi) * DOME.ry, DOME.z + Math.cos(phi) * Math.sin(theta) * DOME.rz)
                const inward = new THREE.Vector3(-p.x, -p.y * 0.3, DOME.z - p.z).normalize()
                rivets.push({ position: p.addScaledVector(inward, 0.12).toArray() })
            }
        }
        const rings = []
        for (const height of [0.35, 0.7]) {
            const phi = Math.asin(height)
            const points = Array.from({ length: 96 }, (_, step) => domePoint(step / 96 * Math.PI * 2, phi))
            rings.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 192, 0.1, 8, true))
            for (let step = 0; step < 72; step += 1) {
                const p = domePoint(step / 72 * Math.PI * 2, phi)
                const inward = new THREE.Vector3(-p.x, 0, DOME.z - p.z).normalize()
                rivets.push({ position: p.addScaledVector(inward, 0.1).toArray() })
            }
        }
        // The crown the ribs meet in: a brass collar and boss turned in steps, ringed with
        // rivets, over an inner ring with a many-pointed star between.
        const crown = new THREE.LatheGeometry([[1.62, 0.12], [1.72, -0.05], [1.62, -0.2], [1.42, -0.22], [1.36, -0.1], [1.4, 0.12]].reverse().map(([x, y]) => new THREE.Vector2(x, y)), 48)
        const boss = new THREE.LatheGeometry([[0.95, 0.1], [0.95, -0.2], [0.8, -0.32], [0.62, -0.28], [0.56, -0.42], [0.36, -0.52], [0.2, -0.48], [0.14, -0.62], [0.05, -0.74], [0.001, -0.76]].reverse().map(([x, y]) => new THREE.Vector2(x, y)), 32)
        const star = mergeGeometries(Array.from({ length: 20 }, (_, index) => new THREE.ConeGeometry(index % 2 ? 0.09 : 0.14, index % 2 ? 0.62 : 0.86, 4).rotateZ(-Math.PI / 2).translate(index % 2 ? 1.1 : 1.2, -0.3, 0).rotateY((index + 0.5) / 20 * Math.PI * 2)))
        for (const piece of [crown, boss, star]) rings.push(piece.translate(0, DOME.ry - 0.14, DOME.z))
        for (let step = 0; step < 20; step += 1) rivets.push({ position: [Math.cos(step / 20 * Math.PI * 2) * 1.52, DOME.ry - 0.35, DOME.z + Math.sin(step / 20 * Math.PI * 2) * 1.52], scale: 1.6 })
        const base = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 96 }, (_, step) => domePoint(step / 96 * Math.PI * 2, 0)), true), 192, 0.38, 10, true)
        return { ribs, rings, base, rivets }
    }, [])
    const rivet = useMemo(() => new THREE.SphereGeometry(0.045, 5, 3), [])
    return <group>
        <mesh material={glass} position={[0, 0, DOME.z]} scale={[DOME.rx, DOME.ry, DOME.rz]}>
            <sphereGeometry args={[1, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
        {[...ribs, ...rings].map((geometry, index) => <mesh key={index} geometry={geometry} material={brass} />)}
        <group scale={[1, 0.6, 1]}><mesh geometry={base} material={footing} /></group>
        <Instances geometry={rivet} material={rivetMaterial} items={rivets} />
    </group>
}

// Brass-ringed porthole lamps around the dome's foot.
function PortholeLamps({ angles }) {
    const lamps = useMemo(() => angles.map(theta => {
        const p = domePoint(theta, 0.16)
        const inward = new THREE.Vector3(-p.x, 0, DOME.z - p.z).normalize()
        return { position: p.addScaledVector(inward, 0.25).toArray(), yaw: Math.atan2(inward.x, inward.z), theta }
    }), [angles])
    const brass = useMemo(() => new THREE.MeshStandardMaterial({ map: brassTexture(), metalness: 0.5, roughness: 0.35, emissive: '#4a3414', emissiveIntensity: 0.45 }), [])
    const lens = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffd59a', toneMapped: false }), [])
    return <group>
        {lamps.map(({ position, yaw, theta }) => <group key={theta} position={position} rotation={[0, yaw, 0]}>
            <mesh material={brass}><torusGeometry args={[0.24, 0.06, 8, 20]} /></mesh>
            <mesh material={lens} position={[0, 0, 0.01]}><circleGeometry args={[0.2, 20]} /></mesh>
            <mesh material={brass} position={[0, 0, -0.06]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.32, 0.36, 0.1, 20]} /></mesh>
            {/* A ship's bulkhead lamp: a guard of three bowed bars over the glass. */}
            {[0, 1, 2].map(bar => <mesh key={bar} material={brass} rotation={[Math.PI / 2, bar * Math.PI / 3 + 0.26, 0]} scale={[1, 0.7, 1]}><torusGeometry args={[0.23, 0.018, 5, 12, Math.PI]} /></mesh>)}
            <Glow position={[0, 0, 0.3]} color="#ffbe78" size={2.2} opacity={0.55} />
            <Glow position={[0, -0.6, 0.9]} color="#ff9a5a" size={4} opacity={0.18} />
        </group>)}
    </group>
}

// ---------------------------------------------------------------- sea life

// Giant kelp in three stands (low, middling and tall), a forest round the dome.
const KELP_HEIGHTS = [4.5, 7.5, 11]
const kelpForest = index => prebuilt(`reef-kelp:${index}`, () => giantKelpGeometry(5 + index * 7, KELP_HEIGHTS[index]))

function Kelp({ quality }) {
    const geometries = useMemo(() => KELP_HEIGHTS.map((_, index) => kelpForest(index)), [])
    const material = useMemo(() => swayMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide, emissive: '#26380e', emissiveIntensity: 0.7 },
        { amount: 0.012, speed: 0.8 }), [])
    useShaderTime([material])
    useLayoutEffect(() => () => material.dispose(), [material])
    const items = useMemo(() => {
        const random = seeded(14)
        const items = [[], [], []]
        for (let index = 0; index < (quality === 'high' ? 54 : 26); index += 1) {
            const angle = random() * Math.PI * 2
            const radius = 18 + random() ** 0.8 * 20
            const tone = 0.75 + random() * 0.5
            // (Not behind the photo's frame, nor lost in the haze: counted, so the rest stand where they did.)
            const list = items[Math.min(2, Math.floor(random() * 3.2))]
            const lost = radius > 34 || (Math.sin(angle) < -0.94 && Math.abs(Math.cos(angle) * radius) < 5)
            ;(lost ? [] : list).push({ position: [Math.cos(angle) * radius, 0, -12 + Math.sin(angle) * radius * 1.1], rotation: [0, random() * 6, 0],
                scale: 0.7 + random() * 0.55, color: new THREE.Color(tone * (0.85 + random() * 0.35), tone, tone * 0.85) })
        }
        return items
    }, [quality])
    return <group>{geometries.map((geometry, index) => <Instances key={index} geometry={geometry} material={material} items={items[index]} />)}</group>
}

// Coral gardens around the dome, plus the two planters inside it.
// Where a coral planted at (x, z) meets a planter's rock: the height of
// its surface there, or null off its top (too steep, or past its edge).
function planterSurface(planters) {
    const raycaster = new THREE.Raycaster()
    const meshes = planters.map(({ geometry, position, rotationY, scale }) => {
        const mesh = new THREE.Mesh(geometry)
        mesh.position.set(...position)
        mesh.rotation.set(0, rotationY, 0)
        mesh.scale.set(...scale)
        mesh.updateMatrixWorld(true)
        return mesh
    })
    const down = new THREE.Vector3(0, -1, 0)
    const from = new THREE.Vector3()
    return (x, z) => {
        raycaster.set(from.set(x, 5, z), down)
        const hit = raycaster.intersectObjects(meshes, false)[0]
        if (!hit || hit.face.normal.clone().transformDirection(hit.object.matrixWorld).y < 0.75) return null
        return hit.point.y
    }
}

function Corals({ quality, planters }) {
    const sets = useMemo(() => {
        const random = seeded(33)
        const sets = { brain: [], staghorn: [[], []], fan: [], tube: [], anemone: [], urchin: [] }
        const warm = ['#ff7a6a', '#ffb347', '#c45ab3', '#ff5a8a', '#7fd8c8', '#f2e15a', '#ff8fd0', '#a0e0ff']
        const pick = list => list[Math.floor(random() * list.length)]
        const place = (x, z, y = 0, small = false) => {
            const kind = small ? random() * 0.77 : random()
            const colour = new THREE.Color(pick(warm))
            let list
            let item
            if (kind < 0.22) [list, item] = [sets.brain, { position: [x, y + 0.05, z], rotation: [0, random() * 6, 0], scale: [0.35 + random() * 0.6, 0.3 + random() * 0.4, 0.35 + random() * 0.6], color: colour.clone().lerp(C('#f0e0c0'), 0.4) }]
            else if (kind < 0.47) [list, item] = [sets.staghorn[Math.floor(random() * 2)], { position: [x, y, z], rotation: [0, random() * 6, 0], scale: 0.7 + random() * 1.1, color: colour }]
            else if (kind < 0.62) [list, item] = [sets.fan, { position: [x, y, z], rotation: [0, random() * 6, 0], scale: [0.9 + random() * 0.9, 0.9 + random() * 1.1, 1], color: colour }]
            else if (kind < 0.77) [list, item] = [sets.tube, { position: [x, y, z], rotation: [0, random() * 6, 0], scale: (0.5 + random() * 0.6) * (y ? 0.7 : 1), color: colour }]
            else if (kind < 0.92) [list, item] = [sets.anemone, { position: [x, y, z], rotation: [0, random() * 6, 0], scale: 0.9 + random() * 1.2, color: new THREE.Color(pick(['#ff8fd0', '#ffb347', '#b0ffea', '#ff6a5a'])) }]
            else [list, item] = [sets.urchin, { position: [x, y + 0.05, z], rotation: [0, random() * 6, 0], scale: 0.8 + random() * 0.6 }]
            // A planter's garden is kept to its own scale.
            if (small) item.scale = Array.isArray(item.scale) ? item.scale.map(value => value * 0.6) : item.scale * 0.6
            list.push(item)
        }
        const count = quality === 'high' ? 324 : 126
        let reef = [0, 0]
        for (let index = 0; index < count; index += 1) {
            // Most of it crowds onto reefs of its own, all round the glass, a few strays between.
            if (index % 9 === 0) {
                const angle = (index / count + random() * 0.03) * Math.PI * 2 * 5
                const radius = 1.16 + random() ** 1.8 * 0.6
                reef = [Math.cos(angle) * DOME.rx * radius, DOME.z + Math.sin(angle) * DOME.rz * radius]
            }
            const [turn, away] = [random() * Math.PI * 2, index % 9 < 7 ? 0.25 + random() * 1.1 : 1.6 + random() * 2.4]
            const [x, z] = [reef[0] + Math.cos(turn) * away, reef[1] + Math.sin(turn) * away]
            // Outside the glass.
            if ((x / DOME.rx) ** 2 + ((z - DOME.z) / DOME.rz) ** 2 > 1.13) place(x, z)
        }
        // Nothing where the photo's frame always stands in the way.
        const hidden = ({ position: [x, , z] }) => z < -25.8 && Math.abs(x) < 3.2
        for (const kind of ['brain', 'fan', 'tube', 'anemone', 'urchin']) sets[kind] = sets[kind].filter(item => !hidden(item))
        // Far out, three-sided branches do; nobody can count them.
        const near = ({ position: [x, , z] }) => (x / DOME.rx) ** 2 + ((z - DOME.z) / DOME.rz) ** 2 < 2.0
        sets.staghorn = sets.staghorn.map(items => items.filter(item => !hidden(item)))
        sets.farStaghorn = sets.staghorn.flat().filter(item => !near(item))
        sets.staghorn = sets.staghorn.map(items => items.filter(near))
        // Planters inside: a little garden on each, every piece set down on
        // the rock's surface where it is flat enough to hold it.
        const surface = planterSurface(planters)
        const taken = []
        planters.forEach(({ position: [px, , pz], size: [w, , d], rotationY }) => {
            for (let index = 0, placed = 0; index < 120 && placed < 15; index += 1) {
                const lx = (random() - 0.5) * w * 0.7
                const lz = (random() - 0.5) * d * 0.7
                const c = Math.cos(rotationY)
                const s = Math.sin(rotationY)
                const x = px + lx * c + lz * s
                const z = pz - lx * s + lz * c
                const y = surface(x, z)
                // Each piece on its own patch of rock, not grown into its neighbour.
                if (y === null || taken.some(([tx, tz]) => Math.hypot(x - tx, z - tz) < 0.34)) continue
                taken.push([x, z])
                place(x, z, y - 0.02, true)
                placed += 1
            }
        })
        return sets
    }, [quality, planters])
    const geometries = useMemo(() => ({
        brain: rockGeometry(81, 1, 3, 0.8), staghorn: [staghornGeometry(5), staghornGeometry(9)], farStaghorn: staghornGeometry(5, 3), tube: tubeGeometry(3), anemone: anemoneGeometry(), urchin: urchinGeometry(),
        fan: new THREE.PlaneGeometry(1.4, 1.3, 6, 6).translate(0, 0.65, 0),
    }), [])
    const materials = useMemo(() => {
        const brain = brainTexture()
        const fan = fanTexture()
        return {
            brain: new THREE.MeshStandardMaterial({ map: brain, ...reliefMaps(brain, { strength: 2.2, roughness: [0.9, 0.6] }) }),
            // Coral: polyp pits and a chalky, mottled skin.
            solid: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, emissive: '#1a1020', emissiveIntensity: 0.3 }), 'stone', CORAL),
            fan: swayMaterial({ map: fan, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.7 }, { amount: 0.3, speed: 0.6 }),
            anemone: swayMaterial({ vertexColors: true, roughness: 0.5, emissive: '#2a0a20', emissiveIntensity: 0.6 }, { amount: 1.7, speed: 1.4 }),
        }
    }, [])
    useShaderTime([materials.fan, materials.anemone])
    return <group>
        <Instances geometry={geometries.brain} material={materials.brain} items={sets.brain} />
        {sets.staghorn.map((items, index) => <Instances key={index} geometry={geometries.staghorn[index]} material={materials.solid} items={items} />)}
        <Instances geometry={geometries.farStaghorn} material={materials.solid} items={sets.farStaghorn} />
        <Instances geometry={geometries.tube} material={materials.solid} items={sets.tube} />
        <Instances geometry={geometries.urchin} material={materials.solid} items={sets.urchin} />
        <Instances geometry={geometries.fan} material={materials.fan} items={sets.fan} />
        <Instances geometry={geometries.anemone} material={materials.anemone} items={sets.anemone} />
    </group>
}

// The reef going on into the haze: three ridgelines, each fainter, with coral
// heads and sea fans along their crests. One ring, drawn in the water's colour of the hour.
const RIDGES = /* glsl */`
uniform vec3 fogColor;
uniform sampler2D crests;
varying vec3 vAt; varying float vAround;
void main() {
    // The three crests' heights here, and how the light falls on them, from a table drawn up once (ridgeTable).
    vec4 crest = texture2D(crests, vec2(vAround, 0.5));
    if (vAt.y > max(crest.x, max(crest.y, crest.z))) discard;
    float depth = vAt.y < crest.x ? 0.0 : vAt.y < crest.y ? 1.0 : 2.0;
    float top = depth < 0.5 ? crest.x : depth < 1.5 ? crest.y : crest.z;
    float light = 0.82 + 0.5 * fract(crest.w * (3.0 + depth)) * smoothstep(5.0, 0.0, top - vAt.y);
    // Nearer ridges are darker; all of them sink into the haze at the sand.
    vec3 tone = mix(fogColor * (0.2 + 0.1 * depth) * light, fogColor * 0.62, 0.7 * smoothstep(3.0, -0.5, vAt.y));
    // (Softened at the crest into the water behind it.)
    gl_FragColor = vec4(mix(tone, fogColor * 0.75, smoothstep(0.3, 0.0, top - vAt.y) * 0.12), 1.0);
    #include <colorspace_fragment>
}`
const ridgeNoise = (() => {
    const fract = v => v - Math.floor(v)
    const hash = (x, y, z) => { const [a, b, c] = [x, y, z].map(v => fract(v * 0.3183099 + 0.1) * 17); return fract(a * b * c * (a + b + c)) }
    return (x, y, z) => {
        const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)]
        const [u, v, w] = [x - i, y - j, z - k].map(f => f * f * (3 - 2 * f))
        const mix = THREE.MathUtils.lerp
        return mix(mix(mix(hash(i, j, k), hash(i + 1, j, k), u), mix(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v),
            mix(mix(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), mix(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w)
    }
})()
// Round the horizon once, in steps of a hand's breadth: brain corals and
// boulders swell from each crest; fans and branches stand on it.
const RIDGE_STEPS = 2048
function ridgeTable() {
    const data = new Uint16Array(RIDGE_STEPS * 4)
    for (let step = 0; step < RIDGE_STEPS; step += 1) {
        const around = step / RIDGE_STEPS * Math.PI * 2
        for (let depth = 0; depth < 3; depth += 1) {
            const k = 3.2 + depth * 1.3
            const [x, y, z] = [Math.cos(around) * k + depth * 11, Math.sin(around) * k + depth * 11, depth * 0.7 * k + depth * 11]
            const at = scale => ridgeNoise(x * scale, y * scale, z * scale)
            data[step * 4 + depth] = THREE.DataUtils.toHalfFloat(1 + depth * 1.9 + at(1) * (4.2 + depth * 1.6) + at(3.7) * 1.3 + at(13) ** 2 * 1.1 + at(34) ** 3 * 0.9)
        }
        data[step * 4 + 3] = THREE.DataUtils.toHalfFloat(ridgeNoise(Math.cos(around) * 19, Math.sin(around) * 19, 5))
    }
    const texture = new THREE.DataTexture(data, RIDGE_STEPS, 1, THREE.RGBAFormat, THREE.HalfFloatType)
    texture.wrapS = THREE.RepeatWrapping
    texture.magFilter = texture.minFilter = THREE.LinearFilter
    texture.needsUpdate = true
    return texture
}
// What passes over them, on a band of its own no taller than it needs.
const PASSERS = /* glsl */`
uniform vec3 fogColor; uniform float time;
varying vec3 vAt; varying float vAround;
${GLSL_NOISE}
// How far round from an angle this is, in metres along the ring.
float ridgeAlong(float around, float at) { float turn = around - at; return (turn - 6.28318 * floor(turn / 6.28318 + 0.5)) * 50.0; }
void main() {
    float around = vAround * 6.28318;
    vec3 colour = vec3(0.0); float fade = 0.0;
    // Above them in the haze: the whale whose far-off call is heard, on its long way round, and shoals like drifting smoke.
    vec2 w = vec2(ridgeAlong(around, 2.2 + time * 0.011), vAt.y - 12.0 - 0.7 * sin(time * 0.13)) / 1.35;
    if (abs(w.x) < 9.0 && abs(w.y) < 3.0) {
        w.y -= 0.35 * sin(time * 0.7 + w.x * 0.35) * smoothstep(1.0, -8.0, w.x);
        float girth = w.x > 0.0 ? sqrt(max(0.0, 1.0 - pow(w.x / 5.2, 2.0))) : pow(max(0.0, 1.0 + w.x / 8.0), 1.3);
        float whale = smoothstep(0.25, -0.1, abs(w.y) - 1.25 * girth) * step(-7.4, w.x);
        whale = max(whale, smoothstep(0.2, 0.0, abs(w.x + 7.6 - 0.35 * abs(w.y)) - 0.35) * step(abs(w.y), 1.25));
        whale = max(whale, smoothstep(0.15, 0.0, abs(w.x - 1.5 + (w.y + 1.0) * -0.9) - 0.4) * step(w.y, -0.8) * step(-2.3, w.y));
        colour = mix(colour, fogColor * 0.16, whale * (1.0 - fade));
        fade = max(fade, whale * 0.8);
    }
    for (int shoal = 0; shoal < 3; shoal += 1) {
        float k = float(shoal);
        vec2 s = vec2(ridgeAlong(around, k * 2.0 + 0.6 + time * (0.02 + 0.009 * k) * (k == 1.0 ? -1.0 : 1.0)), vAt.y - 8.5 - k * 1.6 - 0.8 * sin(time * 0.17 + k));
        float body = 1.0 - length(s * vec2(0.13, 0.42) * (1.0 + 0.35 * sin(time * 0.4 + s.x * 0.5 + k)));
        if (body <= 0.0) continue;
        vec2 cell = s * vec2(2.2, 4.4) - vec2(0.0, sin(s.x * 0.8 + time)); vec2 f = fract(cell) - 0.5;
        float speck = step(0.45, kitHash(vec3(floor(cell), k))) * smoothstep(0.42, 0.2, length(f * vec2(1.0, 1.9)));
        float seen = speck * smoothstep(0.0, 0.4, body) * 0.75;
        colour = mix(colour, fogColor * 3.4 + vec3(0.02, 0.05, 0.05), seen * (1.0 - fade));
        fade = max(fade, seen);
    }
    if (fade < 0.02) discard;
    gl_FragColor = vec4(colour, fade);
    #include <colorspace_fragment>
}`
const RING_VERTEX = 'varying vec3 vAt; varying float vAround; attribute float around; void main(){ vAt = position; vAround = around; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
function ringGeometry(low, high) {
    const geometry = new THREE.CylinderGeometry(50, 50, high - low, 96, 1, true).translate(0, (low + high) / 2, 0)
    const position = geometry.getAttribute('position')
    // (Counted on past the seam, or the last pane would run the whole way back.)
    const turns = new Float32Array(position.count)
    for (let index = 0; index < position.count; index += 1) turns[index] = 0.25 - (index % 97) / 96
    geometry.setAttribute('around', new THREE.BufferAttribute(turns, 1))
    return geometry
}
function FarReef() {
    const { ridges, passers, ridgeRing, passerRing, crests } = useMemo(() => {
        const crests = prebuilt('reef-ridges', ridgeTable)
        const fog = () => THREE.UniformsUtils.clone(THREE.UniformsLib.fog)
        return { crests, ridgeRing: ringGeometry(-0.2, 13.5), passerRing: ringGeometry(6.4, 15.8),
            // Solid, so the water beyond them is never worked out.
            ridges: new THREE.ShaderMaterial({ uniforms: { ...fog(), crests: { value: crests } }, fog: true, side: THREE.BackSide, toneMapped: false, vertexShader: RING_VERTEX, fragmentShader: RIDGES }),
            passers: new THREE.ShaderMaterial({ uniforms: { ...fog(), time: { value: 0 } }, fog: true, transparent: true, depthWrite: false, side: THREE.BackSide, toneMapped: false, vertexShader: RING_VERTEX, fragmentShader: PASSERS }) }
    }, [])
    useLayoutEffect(() => () => { for (const item of [ridges, passers, ridgeRing, passerRing]) item.dispose() }, [ridges, passers, ridgeRing, passerRing, crests])
    useFrame(({ clock }) => { passers.uniforms.time.value = clock.elapsedTime })
    return <group position={[0, 0, -12]}>
        <mesh name="far-reef" geometry={ridgeRing} material={ridges} renderOrder={2} />
        <mesh geometry={passerRing} material={passers} renderOrder={-5} />
    </group>
}

// Boulders outside the dome, crusted with barnacles.
function Boulders({ quality }) {
    // Coloured by the stone's own vertex paint; the rock texture only roughens its surface.
    const material = useMemo(() => stoneSurface(new THREE.MeshStandardMaterial({ color: '#d8d4c8', roughness: 0.9,
        vertexColors: true, emissive: '#123a3a', emissiveIntensity: 0.3 }), { scale: 1.3, bump: 1.4, moss: 0.55, mossColor: '#4f7a5a' }), [])
    const barnacleMaterial = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), 'stone', { scale: 30, pits: 0.5, grime: 0.2 }), [])
    const shapes = useMemo(() => [prebuilt('reef-boulder:0', () => boulderGeometry(141)), prebuilt('reef-boulder:1', () => boulderGeometry(147))], [])
    const barnacle = useMemo(() => bake([[new THREE.CylinderGeometry(0.025, 0.06, 0.07, 7, 1, true).translate(0, 0.035, 0), C('#d8d0c0')],
        [new THREE.CircleGeometry(0.024, 7).rotateX(-Math.PI / 2).translate(0, 0.06, 0), C('#3a3430')]]), [])
    const { rocks, barnacles } = useMemo(() => {
        const random = seeded(61)
        const rocks = [[], []]
        const barnacles = []
        const matrix = new THREE.Matrix4()
        const count = quality === 'high' ? 16 : 8
        for (let index = 0; index < count; index += 1) {
            const angle = index / count * Math.PI * 2 + random() * 0.3
            const s = 1 + random() * 1.6
            // Out from the dome's foot by the rock's own reach and more,
            // so none pushes through the glass.
            const away = s * 1.4 + 0.6 + random() * 5
            const rim = new THREE.Vector2(Math.cos(angle) * DOME.rx, Math.sin(angle) * DOME.rz)
            const out = rim.clone().normalize().multiplyScalar(away).add(rim)
            const item = { position: [out.x, 0.1, DOME.z + out.y], rotation: [0, random() * 6, 0], scale: [s * 1.3, s, s] }
            const variant = index % 2
            rocks[variant].push(item)
            matrix.compose(new THREE.Vector3(...item.position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...item.rotation)), new THREE.Vector3(...item.scale))
            const position = shapes[variant].getAttribute('position')
            const normal = shapes[variant].getAttribute('normal')
            for (let b = 0; b < 26; b += 1) {
                const vertex = Math.floor(random() * position.count)
                if (normal.getY(vertex) < 0.1) continue
                const p = new THREE.Vector3().fromBufferAttribute(position, vertex).applyMatrix4(matrix)
                const n = new THREE.Vector3().fromBufferAttribute(normal, vertex)
                barnacles.push({ position: p.toArray(), rotation: new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n)).toArray().slice(0, 3),
                    scale: 0.8 + random() * 1.4 })
            }
        }
        return { rocks, barnacles }
    }, [quality, shapes])
    return <group>
        {rocks.map((items, index) => <Instances key={index} geometry={shapes[index]} material={material} items={items} />)}
        <Instances geometry={barnacle} material={barnacleMaterial} items={barnacles} />
        <Deep material={material} quality={quality} />
    </group>
}

// The wreck, the arch and the pinnacles out in the blue (ReefDeep.js), in the boulders' stone.
const deepWreck = () => prebuilt('reef-deep:wreck', wreckGeometry)
// (On a phone, half the growth on them: at that size it cannot be told.)
const deepRocks = () => prebuilt('reef-deep:rocks', () => pinnacleGeometry(likelyRoomQuality() === 'high' ? 1 : 0.4))
// Something still burns in the wreck's cabin and hold: cold green light through the broken planks.
const WRECK_LIGHTS = [[-5.4, 3.2, 1.2, 5], [0.2, 1.6, 1.8, 6.5], [-7.6, 3.6, 0, 3.4]]
// The top of the foremast still standing, where her lamp hangs.
const MASTHEAD = new THREE.Vector3(4.55, 12.0, 0.9).applyMatrix4(wreckMatrix())
function Deep({ material, quality }) {
    const day = useDaylight()
    const season = useSeason()
    const lights = useMemo(() => WRECK_LIGHTS.map(([x, y, z, size]) => ({ position: new THREE.Vector3(x, y, z).applyMatrix4(wreckMatrix()), size })), [])
    const group = useRef(null)
    const signal = useRef(null)
    useFrame(({ clock }) => {
        const t = clock.elapsedTime
        // Each guttering in its own time.
        group.current?.children.forEach((sprite, index) => { sprite.material.opacity = 0.5 + 0.35 * day.night + 0.16 * Math.sin(t * (0.7 + index * 0.31) + index * 2) + 0.08 * Math.sin(t * (2.9 + index)) })
        // (And its lamp, when it has something to say.)
        const lamp = signal.current
        lamp.visible = reefGuests.signal > 0.01
        lamp.material.opacity = reefGuests.signal
    })
    return <group userData={{ dynamic: true }}>
        <mesh geometry={deepWreck()} material={material} dispose={null} />
        <mesh geometry={deepRocks()} material={material} dispose={null} />
        {/* Air still finding its way out of her hold, in a thin, wandering string. */}
        <Particles kind="bubble" count={quality === 'high' ? 46 : 18} low={[lights[1].position.x - 0.5, 1.5, lights[1].position.z - 0.5]} high={[lights[1].position.x + 0.5, 17, lights[1].position.z + 0.5]}
            size={0.24} speed={1.1} color="#c8fff0" opacity={0.75} seed={91} />
        {season.festive && <Suspense fallback={null}><WreckLights /></Suspense>}
        <sprite ref={signal} position={MASTHEAD} scale={[11, 11, 1]} visible={false} renderOrder={4}><spriteMaterial map={glowTexture(1.6)} color="#fff0c0" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} fog={false} /></sprite>
        <group ref={group}>{lights.map(({ position, size }, index) => <Glow key={index} position={position} color="#5dffc0" size={size} opacity={0.5} />)}</group>
    </group>
}

// Shafts of daylight slanting down from the surface, kept to the sides of the
// view: all in one draw, and only the near skin of each. ReefLife sets how strong.
const RAYS = [[-8, -6, 1.6], [8.5, -9, 1.8], [-8.5, -17, 1.5], [9, -19, 1.4], [-17, -10, 3], [17, -16, 3], [-14, -28, 2.6], [15, 2, 2.4]]
function GodRays() {
    const { geometry, material } = useMemo(() => ({
        geometry: mergeGeometries(RAYS.map(([x, z, r]) => {
            const [from, to] = [new THREE.Vector3(x + 3, 24, z - 4), new THREE.Vector3(x, 0, z)]
            const way = to.clone().sub(from)
            return new THREE.CylinderGeometry(r, r * 0.35, way.length(), 20, 1, true)
                .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize())).translate((from.x + to.x) / 2, 12, (from.z + to.z) / 2)
        })),
        material: new THREE.ShaderMaterial({
            uniforms: { opacity: { value: 0.12 }, time: { value: 0 } },
            vertexShader: `uniform float time; varying vec3 vNormalView; varying vec3 vView; varying float vAlong; varying float vBreath;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = -mv.xyz; vNormalView = normalMatrix * normal; vAlong = uv.y;
vBreath = 0.8 + 0.2 * sin(time * 0.5 + position.x * 0.7 + position.z) ; gl_Position = projectionMatrix * mv; }`,
            fragmentShader: `uniform float opacity; varying vec3 vNormalView; varying vec3 vView; varying float vAlong; varying float vBreath;
void main() { float edge = abs(dot(normalize(vNormalView), normalize(vView)));
gl_FragColor = vec4(0.52, 0.92, 1.0, edge * sqrt(edge) * smoothstep(0.0, 0.15, vAlong) * (0.35 + 0.65 * vAlong) * vBreath * opacity); }`,
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
        }),
    }), [])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    useFrame(({ clock }) => { material.uniforms.time.value = clock.elapsedTime })
    return <mesh geometry={geometry} material={material} renderOrder={6} />
}

// Volcanic vents outside the glass, each sending up a column of bubbles.
function Vents({ quality }) {
    const vents = useMemo(() => [[-11, -22], [12, -4], [-13, -3], [10, -25]].map(([x, z], index) => ({ x, z, index, scale: 0.8 + (index % 3) * 0.15 })), [])
    const material = useMemo(() => stoneSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9,
        emissive: '#2a1206', emissiveIntensity: 0.4 }), { scale: 2.6, bump: 1.6, light: '#f4e8d4', dark: '#6a5a4c' }), [])
    // Lumpy mineral chimneys, a little different each: dark sulphide stacks
    // banded in rust and ochre, crusted pale round the hot lip.
    const chimneys = useMemo(() => [1, 2].map(seed => bake([[chimneyGeometry(seed), point => {
        const band = 0.5 + 0.5 * Math.sin(point.y * 17 + seed * 2 + Math.sin(Math.atan2(point.z, point.x) * 3) * 0.8)
        return C('#5a5652').lerp(C(band > 0.6 ? '#c06a2c' : '#d8b058'), THREE.MathUtils.smoothstep(point.y, 0.1, 0.8) * 0.85 * band)
            .lerp(C('#f2ecd8'), THREE.MathUtils.smoothstep(point.y, 0.85, 1.2) * 0.85).multiplyScalar(1.8)
    }]])), [])
    useLayoutEffect(() => () => chimneys.forEach(geometry => geometry.dispose()), [chimneys])
    return <group>
        {vents.map(({ x, z, index, scale }) => <group key={index}>
            <mesh geometry={chimneys[index % 2]} material={material} position={[x, 0, z]} rotation={[0, index * 1.7, 0]} scale={scale} />
            <Glow position={[x, 1.25 * scale, z]} color="#ffb070" size={0.9} opacity={0.25} />
            <Particles kind="bubble" count={quality === 'high' ? 50 : 22} low={[x - 0.15, 1.2 * scale, z - 0.15]} high={[x + 0.15, 16, z + 0.15]} size={0.14} speed={1.6}
                color="#d8fbff" opacity={0.75} seed={20 + index} />
        </group>)}
    </group>
}

// Far overhead, against the brightest of the water: the underside of a rowing
// boat, riding the swell, its oars dipping now and then to hold it there and
// a line let down from the bow.
function BoatAbove() {
    const { hull, oar, dark } = useMemo(() => {
        const hull = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)
        const position = hull.getAttribute('position')
        for (let index = 0; index < position.count; index += 1) {
            const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
            // Fine at the bow, cut square at the stern, a keel down the middle.
            const fore = z > 0 ? 1 - 0.5 * z * z : 1
            position.setXYZ(index, x * 1.0 * fore, y * 0.62 - 0.12 * Math.exp(-((x / 0.09) ** 2)), Math.max(z, -0.72) * 3.0)
        }
        const oar = mergeGeometries([new THREE.CylinderGeometry(0.035, 0.035, 2.6, 6).rotateZ(Math.PI / 2).translate(1.3, 0, 0), new THREE.BoxGeometry(0.8, 0.03, 0.24).translate(2.8, 0, 0)])
        return { hull, oar, dark: new THREE.MeshBasicMaterial({ color: '#0c3440', fog: false, side: THREE.DoubleSide }) }
    }, [])
    useLayoutEffect(() => () => { hull.dispose(); oar.dispose(); dark.dispose() }, [hull, oar, dark])
    const line = useMemo(() => new THREE.CylinderGeometry(0.014, 0.014, 5.5, 4).translate(0.12, -2.8, 2.5), [])
    useLayoutEffect(() => () => line.dispose(), [line])
    const boat = useRef(null)
    const oars = useRef([])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const sky = useDaylight()
    useFrame(({ clock }) => {
        if (!boat.current) return
        const t = clock.elapsedTime * (reduced ? 0.3 : 1)
        // A slow round over the open panes, outside the crown the ribs meet in, bow first.
        const round = 4.1 + t * 0.03
        boat.current.position.set(Math.cos(round) * 9.5, 20 + 0.22 * Math.sin(t * 0.8), -12 + Math.sin(round) * 10)
        boat.current.rotation.set(0.05 * Math.sin(t * 0.8 + 0.7), Math.atan2(-Math.sin(round) * 9.5, Math.cos(round) * 10), 0.07 * Math.sin(t * 0.63))
        // Two or three strokes, then a rest: catch, long pull, feather back.
        const working = THREE.MathUtils.smoothstep(Math.sin(t * 0.55 + 1), -0.9, -0.6)
        const stroke = t * 2.1
        const swing = 0.5 * Math.sin(stroke) * working
        const dip = (0.1 + 0.14 * Math.cos(stroke)) * working
        oars.current.forEach((oar, index) => oar?.rotation.set(0, index ? Math.PI + swing : -swing, -dip, 'YXZ'))
        dark.color.setRGB(0.012, 0.05, 0.065).multiplyScalar(1.35 - 1.1 * sky.night)
    })
    return <group ref={boat} name="reef-boat">
        <mesh geometry={hull} material={dark} />
        <mesh geometry={line} material={dark} />
        {[0, 1].map(index => <group key={index} ref={element => { oars.current[index] = element }} position={[index ? -0.85 : 0.85, 0.05, -0.1]}><mesh geometry={oar} material={dark} /></group>)}
    </group>
}

// Fetched only for the end of December (ReefFestive.jsx).
const HelmetHat = lazy(() => import('./ReefFestive').then(module => ({ default: module.HelmetHat })))
const WreckLights = lazy(() => import('./ReefFestive').then(module => ({ default: module.WreckLights })))

// ------------------------------------------------------------- bursts

const seconds = () => performance.now() / 1000

// Points released on demand: bubbles from the helmet, glints off the gold,
// flakes of fish food. Each leaves its spot after its own short delay and
// rises (or sinks), wobbling, for `life` seconds. One shared program for
// every burst in the room; between bursts each draws nothing.
const BURST_VERTEX = /* glsl */`
attribute vec4 seed;
uniform float age; uniform float spread; uniform float rise; uniform float life; uniform float size; uniform float pixelRatio; uniform float shape;
uniform vec3 scatter;
varying float vAlpha;
void main() {
float t = age - seed.w * spread;
float alive = step(0.0, t) * step(t, life);
vec3 p = (seed.xyz - 0.5) * scatter;
p.y += t * rise * (0.75 + 0.5 * seed.y);
p.x += sin(t * 5.0 + seed.x * 30.0) * 0.035 * min(t, 1.0);
p.z += cos(t * 4.3 + seed.z * 30.0) * 0.035 * min(t, 1.0);
vAlpha = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(life * 0.65, life, t));
// Glints twinkle as they drift.
if (shape > 1.5) vAlpha *= 0.35 + 0.65 * pow(0.5 + 0.5 * sin(t * 16.0 + seed.w * 60.0), 3.0);
vec4 mv = modelViewMatrix * vec4(p, 1.0);
gl_Position = projectionMatrix * mv;
gl_PointSize = alive * size * pixelRatio * (0.55 + 0.9 * seed.x) * (240.0 / max(-mv.z, 0.5));
}`

const BURST_FRAGMENT = /* glsl */`
uniform vec3 colour; uniform float opacity; uniform float shape;
varying float vAlpha;
void main() {
vec2 c = gl_PointCoord - 0.5;
float r = length(c);
float a;
if (shape < 0.5) a = smoothstep(0.5, 0.2, r);
else if (shape < 1.5) a = smoothstep(0.5, 0.42, r) * (0.25 + 0.75 * smoothstep(0.3, 0.45, r));
else a = pow(max(0.0, 1.0 - r * 2.0), 2.5) + (smoothstep(0.05, 0.0, abs(c.x)) + smoothstep(0.05, 0.0, abs(c.y))) * smoothstep(0.5, 0.05, r) * 0.8;
gl_FragColor = vec4(colour, a * vAlpha * opacity);
#include <colorspace_fragment>
}`

const SHAPES = { dot: 0, bubble: 1, glint: 2 }

// `burst` is a plain { start } a prop sets to release the points (seconds()).
function Burst({ burst, position = [0, 0, 0], count = 24, scatter = [0.1, 0.05, 0.1], rise = 0.8, life = 3, spread = 1, size = 0.08,
    color = '#e4fbff', opacity = 0.85, shape = 'bubble', additive = true, seed = 1 }) {
    const geometry = useMemo(() => {
        const random = seeded(seed)
        const seeds = new Float32Array(count * 4)
        for (let index = 0; index < seeds.length; index += 1) seeds[index] = random()
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        result.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
        return result
    }, [count, seed])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: {
            age: { value: 1e4 }, spread: { value: spread }, rise: { value: rise }, life: { value: life }, size: { value: size },
            shape: { value: SHAPES[shape] }, scatter: { value: new THREE.Vector3(...scatter) }, colour: { value: new THREE.Color(color) },
            opacity: { value: opacity }, pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) },
        },
        vertexShader: BURST_VERTEX, fragmentShader: BURST_FRAGMENT,
        transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Built once per burst; its look never changes.
    }), [])
    useFrame(() => { material.uniforms.age.value = seconds() - burst.start })
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    return <points geometry={geometry} material={material} position={position} frustumCulled={false} renderOrder={7} />
}

// Every burst's whole run, so a prop knows when it may release another
// without cutting the last one short.
const burstSeconds = ({ spread = 1, life = 3 }) => spread + life

// ------------------------------------------------------------- inside dome

function Bench({ obstacle, wood, brass }) {
    const [x, , z] = obstacle.position
    const length = obstacle.size[0] - 0.1
    const parts = useMemo(() => benchParts(length), [length])
    useLayoutEffect(() => () => { parts.slats.dispose(); parts.frame.dispose() }, [parts])
    return <group position={[x, 0, z]} rotation={[0, obstacle.rotationY, 0]}>
        <mesh geometry={parts.slats} material={wood} />
        <mesh geometry={parts.frame} material={brass} />
    </group>
}

const LID_OPEN = -1.9
const CHEST_BUBBLES = { count: 22, scatter: [0.7, 0.05, 0.35], rise: 0.7, life: 2.6, spread: 0.5, size: 0.07, seed: 5 }
const CHEST_GLINTS = { count: 30, scatter: [0.8, 0.3, 0.4], rise: 0.15, life: 1.8, spread: 0.8, size: 0.16, color: '#ffe08a', opacity: 1, shape: 'glint', seed: 9 }

// The treasure chest stands open; close it and the lid drops shut with a
// thud and a puff of bubbles, open it and it swings back on its hinge in a
// flare of gold, glints and bubbles. Re-asked mid-swing, the lid simply
// turns round from wherever it is.
function TreasureChest({ obstacle, wood, brass, scope, active, shine }) {
    const [x, , z] = obstacle.position
    // Coins strewn over the heap inside (kept within the shut lid's hollow,
    // and off the hinge's sweep) and spilled flat on the sand in front.
    const coins = useMemo(() => {
        const random = seeded(17)
        return Array.from({ length: 60 }, (_, index) => {
            const angle = random() * Math.PI * 2
            const r = Math.sqrt(random())
            if (index < 30) {
                const x = (random() - 0.5) * 0.8
                const z = -0.16 + random() * 0.36
                const top = 0.54 + 0.075 * Math.sqrt(Math.max(0, 1 - (x / 0.46) ** 2 - ((z - 0.02) / 0.27) ** 2))
                return { position: [x, top + 0.004, z], rotation: [(random() - 0.5) * 0.5, random() * 6, (random() - 0.5) * 0.5] }
            }
            const tilt = random() * 0.25
            return { position: [Math.cos(angle) * (0.55 + r * 0.4), 0.006 + Math.sin(tilt) * 0.05, 0.35 + Math.abs(Math.sin(angle)) * r * 0.4], rotation: [tilt, random() * 6, 0] }
        })
    }, [])
    const parts = useMemo(() => chestParts(), [])
    const lidWood = useMemo(() => {
        const material = wood.clone()
        material.side = THREE.DoubleSide
        return material
    }, [wood])
    const heap = useMemo(() => new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.46, 0.075, 0.27), [])
    useLayoutEffect(() => () => { Object.values(parts).forEach(geometry => geometry.dispose()); heap.dispose(); lidWood.dispose() }, [parts, heap, lidWood])
    const coin = useMemo(() => new THREE.CylinderGeometry(0.05, 0.05, 0.012, 12), [])
    // Old gold: rubbed bright on the high spots, dull and dark in the worn ones.
    const gold = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#ffc648', metalness: 1, roughness: 0.4, envMapIntensity: 0.55, emissive: '#7a4a00', emissiveIntensity: 0.28 }),
        'anodised', { scale: 20, mottle: 0.3, grime: 0.35, grimeColor: '#4a3010', chips: 0 }), [])
    // What else is in it: a crown, a goblet and a dish, ropes of pearls and cut stones.
    const hoard = useMemo(() => hoardParts(), [])
    const jewels = useMemo(() => ({
        pearls: new THREE.MeshStandardMaterial({ color: '#fff4e6', metalness: 0.1, roughness: 0.22, emissive: '#5a4a40', emissiveIntensity: 0.6 }),
        rubies: new THREE.MeshStandardMaterial({ color: '#e0142c', metalness: 0.2, roughness: 0.08, emissive: '#a00818', emissiveIntensity: 0.7 }),
        emeralds: new THREE.MeshStandardMaterial({ color: '#10c878', metalness: 0.2, roughness: 0.08, emissive: '#046a3a', emissiveIntensity: 0.7 }),
    }), [])
    useLayoutEffect(() => () => { Object.values(hoard).forEach(geometry => geometry.dispose()); Object.values(jewels).forEach(material => material.dispose()) }, [hoard, jewels])
    const [open, setOpen] = useState(true)
    const lid = useRef(null)
    const glow = useRef(null)
    const motion = useRef({ angle: LID_OPEN, speed: 0, target: LID_OPEN, shut: false, flare: 0, last: -10 })
    const bubbles = useMemo(() => ({ start: -100 }), [])
    const glints = useMemo(() => ({ start: -100 }), [])
    // Coins shaken loose as it opens.
    const loose = useRef(null)
    const spill = useMemo(() => ({ start: -100, out: false, at: new THREE.Vector3(), euler: new THREE.Euler(), turn: new THREE.Quaternion(), size: new THREE.Vector3(), matrix: new THREE.Matrix4() }), [])
    const sound = useMemo(() => [x, 0.6, z], [x, z])
    useMuseumProp({
        id: 'reef-chest', scope, active, radius: 0.55, position: [x, 0.6, z],
        label: open ? 'Close the chest' : 'Open the chest',
        // Shared: 1 open, 0 shut.
        onUse: ({ state: wanted, restore = false } = {}) => {
            const state = motion.current
            const now = seconds()
            const told = wanted !== undefined
            if (told && (wanted === 1) === (state.target === LID_OPEN)) return false
            if (!told && now - state.last < 0.5) return false
            state.last = now
            const opening = state.target !== LID_OPEN
            state.target = opening ? LID_OPEN : 0
            setOpen(opening)
            if (restore) {
                // Found that way on arrival: already there, without a sound.
                state.angle = state.target
                state.speed = 0
                state.shut = !opening
                return false
            }
            state.shut = false
            playMuseumSound('creak', { at: sound, volume: 0.55 })
            if (!opening) return 0
            state.flare = 1
            glints.start = now + 0.2
            spill.start = now
            if (now - bubbles.start > burstSeconds(CHEST_BUBBLES)) bubbles.start = now + 0.25
            playMuseumSound('sparkle', { at: sound })
            playMuseumSound('bubbles', { at: sound, volume: 0.6 })
            fireMuseumFlash([x, 0.85, z], { delay: 0.2, size: 1.5 })
            return 1
        },
    })
    useFrame((_, delta) => {
        if (!lid.current || !glow.current) return
        const state = motion.current
        const dt = Math.min(delta, 0.05)
        if (state.target === 0) {
            // Shutting: the lid falls on its hinge, lands, and bounces once.
            if (!state.shut) {
                state.speed += 18 * dt
                state.angle += state.speed * dt
                if (state.angle >= 0) {
                    state.angle = 0
                    state.speed = -state.speed * 0.18
                    if (state.speed < -0.4) {
                        playMuseumSound('thud', { at: sound, volume: 0.8 })
                        if (seconds() - bubbles.start > burstSeconds(CHEST_BUBBLES)) bubbles.start = seconds()
                    } else {
                        state.shut = true
                        state.speed = 0
                    }
                }
            }
        } else {
            // Opening: a spring back past upright, settling against its stop.
            state.speed += (40 * (state.target - state.angle) - 5.5 * state.speed) * dt
            state.angle += state.speed * dt
        }
        lid.current.rotation.x = state.angle
        state.flare = Math.max(0, state.flare - dt * 1.4)
        const openness = THREE.MathUtils.clamp(state.angle / LID_OPEN, 0, 1)
        glow.current.material.opacity = 0.04 + 0.13 * openness + 0.5 * state.flare
        glow.current.scale.setScalar(2.2 + 1.4 * state.flare)
        const since = seconds() - spill.start
        if (loose.current && (since < COIN_SECONDS + 1 || spill.out)) {
            spill.out = since < COIN_SECONDS
            loose.current.visible = spill.out
            for (let index = 0; index < COINS; index += 1) {
                spill.size.setScalar(slideCoin(index, since, spill.at, spill.euler))
                loose.current.setMatrixAt(index, spill.matrix.compose(spill.at, spill.turn.setFromEuler(spill.euler), spill.size))
            }
            loose.current.instanceMatrix.needsUpdate = true
        }
        // The gold's own light (a room light, set in ReefLife) is shut in with it.
        shine.value = openness * (1 + 1.6 * state.flare)
    })
    return <group position={[x, 0, z]} rotation={[0, 0.5, 0]}>
        <mesh geometry={parts.body} material={wood} />
        <mesh geometry={parts.metal} material={brass} />
        {/* The lid, a hollow barrel on its hinge along the back edge; it starts thrown back. */}
        <group ref={lid} position={[0, 0.54, -0.3]} rotation={[LID_OPEN, 0, 0]} userData={{ dynamic: true }}>
            <mesh geometry={parts.lidWood} material={lidWood} />
            <mesh geometry={parts.lidMetal} material={brass} />
        </group>
        <mesh geometry={heap} material={gold} position={[0, 0.54, 0.02]} />
        <Instances geometry={coin} material={gold} items={coins} />
        <instancedMesh ref={loose} args={[coin, gold, COINS]} visible={false} frustumCulled={false} userData={{ dynamic: true }} />
        <mesh geometry={hoard.gold} material={gold} />
        {Object.entries(jewels).map(([name, material]) => <mesh key={name} geometry={hoard[name]} material={material} />)}
        <sprite ref={glow} position={[0, 0.75, 0]} scale={[2.2, 2.2, 1]} renderOrder={4} userData={{ dynamic: true }}>
            <spriteMaterial map={glowTexture()} color="#ffd36a" transparent opacity={0.17} depthWrite={false}
                blending={THREE.AdditiveBlending} toneMapped={false} fog={false} />
        </sprite>
        <Burst burst={bubbles} position={[0, 0.62, 0]} {...CHEST_BUBBLES} />
        <Burst burst={glints} position={[0, 0.72, 0]} {...CHEST_GLINTS} />
    </group>
}

const HELMET_BUBBLES = { count: 34, scatter: [0.06, 0.04, 0.06], rise: 0.85, life: 3.2, spread: 1.8, size: 0.075, seed: 3 }

// The diving helmet on its crate: tap it and it rings, rocks on its collar,
// its ports flare, and a stream of bubbles rises from its air valve.
function DivingHelmet({ obstacle, wood, brass, scope, active }) {
    const [x, , z] = obstacle.position
    const parts = useMemo(() => ({ ...helmetParts(), crate: crateParts(0.8), hose: hoseGeometry() }), [])
    // Waterlogged battens: grain, salt and dark rot.
    const batten = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#3a2614', roughness: 0.85 }), 'wood', SEA_WOOD), [])
    useLayoutEffect(() => () => {
        parts.brass.dispose(); parts.glass.dispose(); parts.crate.boards.dispose(); parts.crate.battens.dispose(); parts.hose.dispose(); batten.dispose()
    }, [parts, batten])
    const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1a3038', metalness: 0.3, roughness: 0.05, emissive: '#2a6a7a', emissiveIntensity: 0.4 }), [])
    const season = useSeason()
    const head = useRef(null)
    const tenant = useRef(null)
    const pupils = useRef(null)
    const lids = useMemo(() => {
        const pair = (w, h) => mergeGeometries([-1, 1].map(side => new THREE.CircleGeometry(1, 18).scale(w, h, 1).rotateZ(side * -0.18).translate(side * 0.046, 0, 0)))
        return { eye: pair(0.034, 0.027), pupil: pair(0.019, 0.0085), glow: new THREE.MeshBasicMaterial({ color: '#ffd23c', toneMapped: false }), dark: new THREE.MeshBasicMaterial({ color: '#100a06' }) }
    }, [])
    useLayoutEffect(() => () => Object.values(lids).forEach(item => item.dispose()), [lids])
    const tap = useRef(-10)
    const bubbles = useMemo(() => ({ start: -100 }), [])
    const sound = useMemo(() => [x, 1.2, z], [x, z])
    useMuseumProp({
        id: 'reef-helmet', scope, active, radius: 0.45, position: [x, 1.2, z],
        label: 'Tap the helmet',
        onUse: () => {
            const now = seconds()
            if (now - tap.current < 0.4) return false
            tap.current = now
            playMuseumSound('temple-bell', { at: sound, volume: 0.4 })
            // A new stream only once the last has risen away.
            if (now - bubbles.start < burstSeconds(HELMET_BUBBLES) - 0.8) return
            bubbles.start = now + 0.15
            playMuseumSound('bubbles', { at: sound, volume: 0.8 })
        },
    })
    useFrame(() => {
        if (!head.current) return
        const age = seconds() - tap.current
        const ring = age < 3 ? Math.exp(-age * 2.6) : 0
        // Knocked back on its collar, and rocking to rest: heavy, so slow.
        const rock = age < 6 ? Math.exp(-age * 1.25) : 0
        head.current.rotation.z = Math.sin(age * 8.4) * 0.13 * rock
        head.current.rotation.x = -Math.sin(age * 7.1) * 0.1 * rock
        glass.emissiveIntensity = 0.4 + 2.2 * ring
        // Somebody lives in there: woken, it opens its eyes, looks one way and the other, blinks, and goes back to sleep.
        const awake = THREE.MathUtils.smoothstep(age, 0.7, 0.95) * (1 - THREE.MathUtils.smoothstep(age, 5.0, 5.7))
        const blink = 1 - Math.max(0, 1 - Math.abs(age - 3.1) / 0.11) - Math.max(0, 1 - Math.abs(age - 3.42) / 0.11)
        const look = THREE.MathUtils.smoothstep(age, 1.4, 1.6) - 2 * THREE.MathUtils.smoothstep(age, 2.2, 2.45) + THREE.MathUtils.smoothstep(age, 3.6, 3.9)
        tenant.current.visible = awake > 0.01
        tenant.current.scale.y = Math.max(0.05, awake * blink)
        pupils.current.position.x = 0.011 * look
    })
    return <group position={[x, 0, z]} rotation={[0, -0.6, 0]}>
        <mesh geometry={parts.crate.boards} material={wood} />
        <mesh geometry={parts.crate.battens} material={batten} />
        {/* Its air hose, coiled on the sand behind and run up over the crate. */}
        <mesh geometry={parts.hose} material={batten} />
        {/* The helmet rocks about its corselet, sat on the crate. */}
        <group ref={head} position={[0, 0.8, 0]} userData={{ dynamic: true }}>
            <mesh geometry={parts.brass} material={brass} />
            <mesh geometry={parts.glass} material={glass} />
            <group ref={tenant} position={[0, 0.478, 0.298]} visible={false}>
                <mesh geometry={lids.eye} material={lids.glow} />
                <mesh ref={pupils} geometry={lids.pupil} material={lids.dark} position={[0, 0, 0.003]} />
            </group>
            {season.festive && <Suspense fallback={null}><HelmetHat /></Suspense>}
        </group>
        <Burst burst={bubbles} position={[0, 1.64, -0.04]} {...HELMET_BUBBLES} />
    </group>
}

// The photo in a riveted brass frame with corner bosses, flanked by pipes
// and valve wheels, on a riveted plinth.
const PLAIN = {}

function BrassFrame({ screen, photo, portal, brass, dark }) {
    const [x, y, z] = screen.position
    const { width, height } = screen
    // The plinth is as wide as ever under a tall photo: a visitor is stopped at its face.
    const plinth = Math.max(width, 7.6)
    const rivets = useMemo(() => {
        const items = []
        const w = width / 2 + 0.3
        const h = height / 2 + 0.3
        for (let i = 0; i <= 16; i += 1) {
            const t = i / 16
            items.push({ position: [-w + t * 2 * w, h, 0.1] }, { position: [-w + t * 2 * w, -h, 0.1] })
        }
        for (let i = 1; i < 10; i += 1) {
            const t = i / 10
            items.push({ position: [-w, -h + t * 2 * h, 0.1] }, { position: [w, -h + t * 2 * h, 0.1] })
        }
        return items
    }, [width, height])
    const rivet = useMemo(() => new THREE.SphereGeometry(0.045, 8, 6), [])
    const w = width / 2 + 0.4
    const h = height / 2 + 0.4
    const baseHeight = y - height / 2 - 0.4
    // The plinth (its front just behind the frame's corner bosses): riveted
    // along its top and foot, strapped at the seams.
    const plinthRivets = useMemo(() => {
        const items = []
        const half = (plinth + 1.2) / 2
        for (let along = -half + 0.12; along <= half - 0.11; along += 0.3) for (const at of [0.16, baseHeight - 0.1]) items.push({ position: [x + along, at, z - 0.015], scale: 0.7 })
        for (const along of [-half / 2, 0, half / 2]) for (let at = 0.28; at < baseHeight - 0.2; at += 0.2) items.push({ position: [x + along, at, z - 0.005], scale: 0.7 })
        return items
    }, [plinth, baseHeight, x, z])
    const plinthTrim = useMemo(() => mergeGeometries([new THREE.BoxGeometry(plinth + 1.26, 0.1, 0.82).translate(x, 0.05, z - 0.41),
        ...[-0.5, 0, 0.5].map(k => new THREE.BoxGeometry(0.1, baseHeight - 0.1, 0.012).translate(x + k * (plinth + 1.2) / 2, baseHeight / 2, z - 0.015))]), [plinth, baseHeight, x, z])
    useLayoutEffect(() => () => plinthTrim.dispose(), [plinthTrim])
    return <group>
        <group position={[x, y, z]}>
            <mesh material={brass} position={[0, 0, -0.05]}><boxGeometry args={[width + 0.8, height + 0.8, 0.18]} /></mesh>
            <mesh material={dark} position={[0, 0, 0.045]}><boxGeometry args={[width + 0.2, height + 0.2, 0.02]} /></mesh>
            <group position={[0, 0, 0.06]}>
                <PhotoScreen photo={photo} width={width} height={height} portal={portal} effect={PLAIN} />
            </group>
            <Instances geometry={rivet} material={brass} items={rivets} />
            {[[-w, -h], [w, -h], [w, h], [-w, h]].map(([cx, cy]) => <mesh key={`${cx},${cy}`} material={brass} position={[cx, cy, 0.06]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.22, 0.22, 0.12, 16]} />
            </mesh>)}
            {/* Pipes down each side to the floor, with a valve wheel and a gauge. */}
            {[-1, 1].map(side => <group key={side} position={[side * (w + 0.35), 0, -0.1]}>
                <mesh material={brass} position={[0, -y / 2 + h / 2, 0]}><cylinderGeometry args={[0.07, 0.07, y + h, 10]} /></mesh>
                <mesh material={brass} position={[0, h, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.07, 0.07, 0.4, 10]} /></mesh>
                <mesh material={brass} position={[0, -0.4, 0.14]}><torusGeometry args={[0.16, 0.022, 6, 18]} /></mesh>
                <mesh material={brass} position={[0, -0.4, 0.1]}><cylinderGeometry args={[0.03, 0.03, 0.12, 8]} /></mesh>
                <mesh material={brass} position={[0, 0.5, 0.1]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.13, 0.13, 0.06, 18]} /></mesh>
                <mesh position={[0, 0.5, 0.135]}><circleGeometry args={[0.105, 18]} /><meshBasicMaterial color="#f2ead0" toneMapped={false} /></mesh>
            </group>)}
            <group userData={{ dynamic: true }}><Glow position={[0, 0, -0.6]} color={photo?.tint ?? '#9ff0ff'} size={Math.max(width, height) * 2.2} opacity={0.18} /></group>
        </group>
        <mesh material={dark} position={[x, baseHeight / 2, z - 0.41]}><boxGeometry args={[plinth + 1.2, baseHeight, 0.78]} /></mesh>
        <mesh material={brass} position={[x, baseHeight + 0.02, z - 0.41]}><boxGeometry args={[plinth + 1.3, 0.06, 0.8]} /></mesh>
        <mesh geometry={plinthTrim} material={brass} />
        <Instances geometry={rivet} material={brass} items={plinthRivets} />
    </group>
}

// Mounds of live rock for the coral gardens inside the dome.
function Planters({ planters }) {
    const material = useMemo(() => stoneSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88,
        color: '#f4ece4', emissive: '#1a2a28', emissiveIntensity: 0.45 }), { scale: 2.8, bump: 1.4 }), [])
    return <group>
        {planters.map(({ geometry, position, rotationY, scale }, index) => <mesh key={index} geometry={geometry} material={material}
            position={position} rotation={[0, rotationY, 0]} scale={scale} />)}
    </group>
}

// Shells, starfish and pebbles strewn over the sand inside.
function FloorScatter({ quality, theme }) {
    const { shells, stars, pebbles, shards } = useMemo(() => {
        const random = seeded(51)
        const shells = []
        const stars = []
        for (let index = 0; index < (quality === 'high' ? 90 : 40); index += 1) {
            const angle = random() * Math.PI * 2
            const r = Math.sqrt(random()) * 0.92
            const x = Math.cos(angle) * DOME.rx * r
            const z = DOME.z + Math.sin(angle) * DOME.rz * r
            if (Math.abs(x) < 1.5 && z > -19) continue
            // Not under the furniture, the planters or the photo's plinth.
            if (theme.obstacles.some(({ position: [ox, , oz], size: [w, , d], rotationY = 0, shade }) => {
                if (shade === false) return false
                const c = Math.cos(rotationY)
                const s = Math.sin(rotationY)
                const lx = (x - ox) * c - (z - oz) * s
                const lz = (x - ox) * s + (z - oz) * c
                return Math.abs(lx) < w / 2 + 0.2 && Math.abs(lz) < d / 2 + 0.2
            })) continue
            const list = index % 4 ? shells : stars
            list.push({ position: [x, 0, z], rotation: [0, random() * 6, 0], scale: 0.6 + random() * 0.8,
                color: new THREE.Color(['#f2d6c0', '#e8b890', '#fff0e0', '#ff8a6a', '#ffb050', '#c0a080'][Math.floor(random() * 6)]) })
        }
        // Pebbles and broken shell: scattered thin over the floor, gathered
        // thicker round the planters and in a band in from the glass.
        const pebbles = []
        const shards = []
        const stones = ['#8a8478', '#6a655c', '#a49a88', '#4a4844', '#b8ac94', '#7a6a58']
        const shellTones = ['#f4e8dc', '#e8c8b0', '#fff4ea', '#d8b49a', '#f0d0d8']
        const free = (x, z, margin) => !theme.obstacles.some(({ position: [ox, , oz], size: [w, , d], rotationY = 0, shade }) => {
            if (shade === false) return false
            const c = Math.cos(rotationY)
            const s = Math.sin(rotationY)
            const lx = (x - ox) * c - (z - oz) * s
            const lz = (x - ox) * s + (z - oz) * c
            return Math.abs(lx) < w / 2 + margin && Math.abs(lz) < d / 2 + margin
        })
        const centres = [...theme.obstacles.slice(0, 2).map(({ position: [x, , z], size: [w] }) => [x, z, w * 0.75]),
            ...Array.from({ length: 10 }, (_, index) => { const a = index / 10 * Math.PI * 2 + 0.3; return [Math.cos(a) * DOME.rx * 0.76, DOME.z + Math.sin(a) * DOME.rz * 0.76, 1.0] })]
        for (let index = 0; index < (quality === 'high' ? 520 : 220); index += 1) {
            let x
            let z
            if (index % 3) {
                const [cx, cz, reach] = centres[Math.floor(random() * centres.length)]
                const a = random() * Math.PI * 2
                const r = reach * (0.55 + random() * 0.7)
                x = cx + Math.cos(a) * r
                z = cz + Math.sin(a) * r
            } else {
                const a = random() * Math.PI * 2
                const r = Math.sqrt(random()) * 0.94
                x = Math.cos(a) * DOME.rx * r
                z = DOME.z + Math.sin(a) * DOME.rz * r
            }
            // Short of the sand drifts and rubble gardens at the glass's foot.
            if (((x / DOME.rx) ** 2 + ((z - DOME.z) / DOME.rz) ** 2) > 0.68 || (Math.abs(x) < 1.2 && z > -19.4) || !free(x, z, 0.12)) continue
            if (random() < 0.62) {
                const size = 0.015 + random() ** 2 * 0.065
                pebbles.push({ position: [x, size * 0.12, z], rotation: [0, random() * 6, 0], scale: [size * (1 + random() * 0.5), size, size],
                    color: new THREE.Color(stones[Math.floor(random() * stones.length)]).multiplyScalar(0.85 + random() * 0.3) })
            } else {
                const size = 0.018 + random() * 0.03
                shards.push({ position: [x, 0.004, z], rotation: [random() < 0.3 ? Math.PI : 0, random() * 6, 0], scale: size,
                    color: new THREE.Color(shellTones[Math.floor(random() * shellTones.length)]) })
            }
        }
        return { shells, stars, pebbles, shards }
    }, [quality, theme])
    const pebble = useMemo(() => pebbleGeometry(), [])
    const shard = useMemo(() => shellShardGeometry(), [])
    const grit = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ roughness: 0.85 }), 'stone', { scale: 25, sparkle: 0.3 }), [])
    useLayoutEffect(() => () => { pebble.dispose(); shard.dispose(); grit.dispose() }, [pebble, shard, grit])
    const shell = useMemo(() => scallopGeometry(), [])
    const star = useMemo(() => {
        const shape = new THREE.Shape()
        for (let index = 0; index <= 10; index += 1) {
            const angle = index / 10 * Math.PI * 2
            const r = index % 2 ? 0.035 : 0.12
            if (index) shape.lineTo(Math.cos(angle) * r, Math.sin(angle) * r)
            else shape.moveTo(Math.cos(angle) * r, Math.sin(angle) * r)
        }
        return new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 1 }).rotateX(-Math.PI / 2)
    }, [])
    // Shells and starfish: chalky, finely pitted, sun-bleached in patches.
    const material = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }), 'stone',
        { scale: 30, pits: 0.4, grime: 0.15, grimeColor: '#6a5a4a', bump: 0.4 }), [])
    useLayoutEffect(() => () => { shell.dispose(); star.dispose(); material.dispose() }, [shell, star, material])
    return <group>
        <Instances geometry={shell} material={material} items={shells} />
        <Instances geometry={star} material={material} items={stars} />
        <Instances geometry={pebble} material={grit} items={pebbles} />
        <Instances geometry={shard} material={material} items={shards} />
    </group>
}

// Beds of sea grass on the sand inside the glass, in loose patches clear of
// the furniture, the walkway and the compass. Soft: a visitor wades through.
function SeaGrass({ quality, theme }) {
    // Full tufts where a visitor wades; thinner ones beyond the glass.
    const [geometry, thin] = useMemo(() => [prebuilt('reef-seagrass', () => seagrassGeometry(7)), prebuilt('reef-seagrass-thin', () => seagrassGeometry(11, 5))], [])
    const material = useMemo(() => swayMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide, emissive: '#0c2410', emissiveIntensity: 0.45 },
        { amount: 1.15, speed: 1.0 }), [])
    useShaderTime([material])
    useLayoutEffect(() => () => material.dispose(), [material])
    const [items, beyond] = useMemo(() => {
        const random = seeded(64)
        const items = []
        const beyond = []
        const clear = (x, z) => {
            if (((x / DOME.rx) ** 2 + ((z - DOME.z) / DOME.rz) ** 2) > 0.8) return false
            if (Math.abs(x) < 1.5 && z > -19.6) return false
            if (Math.hypot(x, z + 6.6) < 2 || (z > -3 && Math.abs(x) < 3.2)) return false
            return !theme.obstacles.some(({ position: [ox, , oz], size: [w, , d], rotationY = 0 }) => {
                const c = Math.cos(rotationY)
                const s = Math.sin(rotationY)
                const lx = (x - ox) * c - (z - oz) * s
                const lz = (x - ox) * s + (z - oz) * c
                return Math.abs(lx) < w / 2 + 0.35 && Math.abs(lz) < d / 2 + 0.35
            })
        }
        for (let patch = 0; patch < (quality === 'high' ? 14 : 8); patch += 1) {
            const angle = random() * Math.PI * 2
            const r = 0.35 + random() * 0.45
            const cx = Math.cos(angle) * DOME.rx * r
            const cz = DOME.z + Math.sin(angle) * DOME.rz * r
            for (let tuft = 0; tuft < 6; tuft += 1) {
                const x = cx + (random() - 0.5) * 1.4
                const z = cz + (random() - 0.5) * 1.4
                if (!clear(x, z)) continue
                const size = 0.7 + random() * 0.7
                const tone = 0.8 + random() * 0.35
                items.push({ position: [x, 0, z], rotation: [0, random() * 6, 0], scale: [size, size * (0.8 + random() * 0.5), size], color: new THREE.Color(tone, tone, tone * 0.9) })
            }
        }
        // Meadows of it outside, among the boulders.
        for (let patch = 0; patch < (quality === 'high' ? 34 : 12); patch += 1) {
            const angle = random() * Math.PI * 2
            const reach = 1.12 + random() * 0.75
            const [cx, cz] = [Math.cos(angle) * DOME.rx * reach, DOME.z + Math.sin(angle) * DOME.rz * reach]
            for (let tuft = 0; tuft < 7; tuft += 1) {
                const [x, z] = [cx + (random() - 0.5) * 2.4, cz + (random() - 0.5) * 2.4]
                if ((x / DOME.rx) ** 2 + ((z - DOME.z) / DOME.rz) ** 2 < 1.12) continue
                const size = 0.8 + random() * 0.9
                const tone = 0.7 + random() * 0.45
                beyond.push({ position: [x, 0, z], rotation: [0, random() * 6, 0], scale: [size, size * (0.9 + random() * 0.7), size], color: new THREE.Color(tone * 0.9, tone, tone * 0.95) })
            }
        }
        return [items, beyond]
    }, [quality, theme])
    return <group userData={{ soft: true }}><Instances geometry={geometry} material={material} items={items} /><Instances geometry={thin} material={material} items={beyond} /></group>
}

// A rope coil: a flat spiral of rope.
function ropeGeometry() {
    const points = []
    for (let step = 0; step <= 160; step += 1) {
        const t = step / 160
        const angle = t * Math.PI * 2 * 4.5
        const r = 0.08 + t * 0.26
        points.push(new THREE.Vector3(Math.cos(angle) * r, 0.035 + (t > 0.85 ? (t - 0.85) * 0.5 : 0), Math.sin(angle) * r))
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 320, 0.032, 6)
}

const TANK_FLAKES = { count: 64, scatter: [0.86, 0.03, 0.26], rise: -0.07, life: 4.5, spread: 1.1, size: 0.045, color: '#e8a24a', opacity: 0.95,
    shape: 'dot', additive: false, seed: 11 }

// Set dressing inside the dome: a little aquarium on a cabinet, a brass
// periscope, rope coils, coral and shell clusters along the glass, rippled
// sand drifts at its foot, and the airlock hatch behind the way out.
function DomeDetails({ theme, quality, brass, wood, sand, room, active }) {
    // Obstacles 11 tank, 12 periscope.
    const [tank, scope] = [theme.obstacles[11], theme.obstacles[12]]
    const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#cfefff', transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.1, depthWrite: false }), [])
    const water = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a9ab8', transparent: true, opacity: 0.09, roughness: 0.1, emissive: '#0e5a70', emissiveIntensity: 0.3,
        depthWrite: false }), [])
    const backdrop = useMemo(() => new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, map: paintedTexture('reef-tank-back', 256, (context, size, random) => {
        const deep = context.createLinearGradient(0, 0, 0, size)
        deep.addColorStop(0, '#2f9fc4'); deep.addColorStop(0.35, '#13638f'); deep.addColorStop(1, '#0a2f52')
        context.fillStyle = deep
        context.fillRect(0, 0, size, size)
        for (let index = 0; index < 9; index += 1) {
            const x = random() * size
            const ray = context.createLinearGradient(0, 0, 0, size)
            ray.addColorStop(0, 'rgba(190,240,255,0.3)'); ray.addColorStop(0.8, 'rgba(190,240,255,0)')
            context.fillStyle = ray
            context.beginPath(); context.moveTo(x, 0); context.lineTo(x + 8 + random() * 14, 0); context.lineTo(x + 30, size); context.lineTo(x - 12, size); context.fill()
        }
        // Painted rocks and weed along its foot.
        for (let index = 0; index < 26; index += 1) {
            context.fillStyle = ['#0b2a3c', '#123c46', '#1c4a44'][index % 3]
            context.beginPath(); context.ellipse(random() * size, size, 10 + random() * 26, 14 + random() * 50, 0, 0, Math.PI * 2); context.fill()
        }
    }) }), [])
    // Hemp rope: twisted fibres, salt-stained.
    const rope = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#b49a6a', roughness: 0.95 }), 'wool', { scale: 30, grain: 0.7, grime: 0.3, grimeColor: '#5a4a30' }), [])
    // Gunmetal fittings, salt-crusted and pitted.
    const dark = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#0e1a1e', metalness: 0.4, roughness: 0.15, emissive: '#0a3040', emissiveIntensity: 0.5 }), 'seaworn',
        { chipColor: '#5a6a66' }), [])
    // Sand in the bottom of the tank.
    const tankSand = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#d8c89c', roughness: 0.9 }), 'stone', { scale: 30, pits: 0.3, sparkle: 0.4, bump: 0.3 }), [])
    const coil = useMemo(() => ropeGeometry(), [])
    // Two blue tangs, two flame anthias and a Moorish idol.
    const tangs = useSwimmers('tang', FISH.tang, 2)
    const flames = useSwimmers('anthias', FISH.anthias, 2)
    const idol = useSwimmers('idol', FISH.idol, 1)
    const fish = useMemo(() => [[tangs, 0, 0.3], [flames, 0, 0.4], [tangs, 1, 0.27], [idol, 0, 0.36], [flames, 1, 0.36]], [tangs, flames, idol])
    const shoal = useMemo(() => tankFish(5), [])
    // The cabinet, a rock and swaying weed in the tank, and the periscope's tripod.
    const furniture = useMemo(() => ({ cabinet: cabinetParts(), tripod: tripodGeometry(1.1, 0.42), stone: rockGeometry(7, 1, 1, 0.7) }), [])
    const weed = useMemo(() => swayMaterial({ color: '#4a8a3a', roughness: 0.6, side: THREE.DoubleSide, emissive: '#10300c', emissiveIntensity: 0.6 }, { amount: 0.6, speed: 1.1 }), [])
    const weedGeometry = useMemo(() => kelpGeometry(), [])
    const weeds = useMemo(() => [[-0.42, -0.1, 0.32], [-0.3, 0.08, 0.24], [0.4, 0.06, 0.28], [0.12, -0.12, 0.2], [-0.05, 0.1, 0.16]].map(([x, z, h], index) => ({
        position: [x, 0.8, z], rotation: [0, index * 1.3, 0], scale: [0.13, h * 1.35, 0.13] })), [])
    useShaderTime([weed])
    useLayoutEffect(() => () => {
        furniture.cabinet.wood.dispose(); furniture.cabinet.metal.dispose(); furniture.tripod.dispose()
        furniture.stone.dispose(); weed.dispose(); weedGeometry.dispose()
    }, [furniture, weed, weedGeometry])
    const scratch = useMemo(() => ({ matrix: new THREE.Matrix4(), ahead: new THREE.Vector3() }), [])
    const lamp = useRef({ opacity: 0 })
    // Feeding time: flakes drift down from the surface and the fish dart up
    // to snap at them, nibbling, then go back to their rounds.
    const feed = useMemo(() => ({ start: -100, nibbled: true }), [])
    const flakes = useMemo(() => ({ start: -100 }), [])
    const tankAt = useMemo(() => [tank.position[0], 1.1, tank.position[2]], [tank])
    useMuseumProp({
        id: 'reef-aquarium', scope: room, active, radius: 0.6, position: tankAt,
        label: 'Feed the fish',
        onUse: () => {
            const now = seconds()
            if (now - feed.start < 2.5) return false
            feed.start = now
            feed.nibbled = false
            flakes.start = now
            playMuseumSound('splash', { at: tankAt, volume: 0.25 })
        },
    })
    useFrame(({ clock }, delta) => {
        const t = clock.elapsedTime
        const dt = Math.min(delta, 0.05)
        const { matrix, ahead } = scratch
        const age = seconds() - feed.start
        if (!feed.nibbled && age > 1.1) {
            feed.nibbled = true
            playMuseumSound('pop', { at: tankAt, volume: 0.55 })
        }
        // The lamp in the lid comes up for the meal and dies down after it.
        lamp.current.opacity = 0.05 + 0.1 * THREE.MathUtils.smoothstep(age, 0, 0.5) * (1 - THREE.MathUtils.smoothstep(age, FEED_SECONDS - 2, FEED_SECONDS + 1))
        for (const one of shoal) {
            stepTankFish(one, t, dt, age)
            const speed = one.move.length()
            // (Held level when it hangs still, so it never flips over.)
            ahead.copy(one.move).setY(one.move.y * 0.7)
            if (speed < 0.03) ahead.set(Math.sin(one.index * 2.4), 0, 0.4)
            const [mesh, place, size] = fish[one.index]
            pose(matrix, one.at, ahead, one.turn * -0.16, size)
            mesh.setMatrixAt(place, matrix)
            mesh.userData.swim.setXYZW(place, one.beat, 0.8 + 0.5 * Math.min(1, speed), 1, one.turn * -0.3)
        }
        for (const [mesh] of fish) mesh.instanceMatrix.needsUpdate = mesh.userData.swim.needsUpdate = true
    })
    // Coral, anemones and shells clustered along the inside of the glass, and
    // rippled sand drifted against its foot.
    const { clusters, drifts } = useMemo(() => {
        const random = seeded(77)
        const avoid = theme.obstacles.map(({ position: [x, , z], size: [w, , d] }) => [x, z, Math.hypot(w, d) / 2 + 0.5])
        const clusters = []
        const drifts = []
        for (let index = 0; index < (quality === 'high' ? 60 : 28); index += 1) {
            const angle = random() * Math.PI * 2
            const r = 0.84 + random() * 0.1
            const x = Math.cos(angle) * DOME.rx * r
            const z = DOME.z + Math.sin(angle) * DOME.rz * r
            if (z > -2.5 && Math.abs(x) < 3) continue
            if (avoid.some(([ax, az, radius]) => Math.hypot(x - ax, z - az) < radius)) continue
            // Each little garden on its own patch of sand, never grown into the next.
            if (clusters.some(({ position: [cx, , cz] }) => Math.hypot(x - cx, z - cz) < 0.95)) continue
            clusters.push({ position: [x, 0, z], rotation: [0, random() * 6, 0], scale: 0.8 + random() * 0.6,
                color: new THREE.Color().setScalar(0.8 + random() * 0.3) })
        }
        for (let index = 0; index < 40; index += 1) {
            const angle = index / 40 * Math.PI * 2 + random() * 0.08
            drifts.push({ position: [Math.cos(angle) * DOME.rx * 0.965, 0, DOME.z + Math.sin(angle) * DOME.rz * 0.965], rotation: [0, -angle, 0],
                scale: [0.35 + random() * 0.25, 0.08 + random() * 0.06, 1.2 + random() * 0.8] })
        }
        return { clusters, drifts }
    }, [theme, quality])
    // Two rubble gardens, alternated along the glass.
    const gardens = useMemo(() => [prebuilt('reef-rubble:0', () => rubbleGardenGeometry(11)), prebuilt('reef-rubble:1', () => rubbleGardenGeometry(29, '#f0a050', '#a8b4e0'))], [])
    const gardenItems = useMemo(() => [clusters.filter((_, index) => index % 2 === 0), clusters.filter((_, index) => index % 2 === 1)], [clusters])
    const clumpRock = useMemo(() => stoneSurface(new THREE.MeshStandardMaterial({ color: '#d8ccbc', roughness: 0.9, emissive: '#1a2a28', emissiveIntensity: 0.4 }),
        { scale: 2.4, bump: 1.3, moss: 0.4, mossColor: '#5a7a5c' }), [])
    useLayoutEffect(() => () => clumpRock.dispose(), [clumpRock])
    const clumpMaterial = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, emissive: '#10181a', emissiveIntensity: 0.35 }), 'stone', CORAL), [])
    const mounds = useMemo(() => driftsGeometry(drifts), [drifts])
    useLayoutEffect(() => () => mounds.dispose(), [mounds])
    return <group>
        {gardens.map((geometry, index) => <Instances key={index} geometry={geometry} material={clumpMaterial} items={gardenItems[index]} />)}
        <mesh geometry={mounds} material={sand} />
        {/* Aquarium on a cabinet, facing the room. */}
        <group position={[tank.position[0], 0, tank.position[2]]} rotation={[0, tank.rotationY, 0]}>
            <mesh geometry={furniture.cabinet.wood} material={wood} />
            <mesh geometry={furniture.cabinet.metal} material={brass} />
            <Instances geometry={weedGeometry} material={weed} items={weeds} />
            <mesh geometry={furniture.stone} material={clumpRock} position={[0.28, 0.8, -0.06]} scale={[0.12, 0.09, 0.08]} />
            <mesh material={brass} position={[0, 0.72, 0]}><boxGeometry args={[1.34, 0.04, 0.64]} /></mesh>
            <mesh material={water} position={[0, 1.0, 0]}><boxGeometry args={[1.18, 0.5, 0.46]} /></mesh>
            <mesh material={glass} position={[0, 1.03, 0]}><boxGeometry args={[1.22, 0.58, 0.5]} /></mesh>
            <mesh material={tankSand} position={[0, 0.77, 0]}><boxGeometry args={[1.18, 0.06, 0.46]} /></mesh>
            {[[-0.61, -0.25], [0.61, -0.25], [-0.61, 0.25], [0.61, 0.25]].map(([x, z]) => <mesh key={`${x},${z}`} material={brass} position={[x, 1.03, z]}>
                <boxGeometry args={[0.035, 0.6, 0.035]} />
            </mesh>)}
            <mesh material={brass} position={[0, 1.33, 0]}><boxGeometry args={[1.26, 0.04, 0.54]} /></mesh>
            <primitive object={tangs} /><primitive object={flames} /><primitive object={idol} />
            {/* A painted back to the tank, deep blue, for the fish to show against. */}
            <mesh material={backdrop} position={[0, 1.02, -0.236]}><planeGeometry args={[1.18, 0.56]} /></mesh>
            <Burst burst={flakes} position={[0, 1.22, 0]} {...TANK_FLAKES} />
            <mesh position={[0, 1.302, 0]} rotation={[Math.PI / 2, 0, 0]}><planeGeometry args={[1.0, 0.07]} /><meshBasicMaterial color="#fff2cc" toneMapped={false} /></mesh>
            <sprite position={[0, 1.16, 0]} scale={[1.9, 1.1, 1]} renderOrder={4} userData={{ dynamic: true }}>
                <spriteMaterial ref={lamp} map={glowTexture()} color="#ffe6a8" transparent opacity={0.16} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} fog={false} />
            </sprite>
        </group>
        {/* A brass periscope on its tripod, angled up through the glass. */}
        <group position={[scope.position[0], 0, scope.position[2]]} rotation={[0, 0.7, 0]}>
            <mesh geometry={furniture.tripod} material={brass} />
            <group position={[0, 1.15, 0]} rotation={[-0.55, 0, 0]}>
                <mesh material={brass} position={[0, 0.3, 0]}><cylinderGeometry args={[0.07, 0.055, 1.3, 14]} /></mesh>
                <mesh material={brass} position={[0, 0.98, 0]}><cylinderGeometry args={[0.095, 0.075, 0.12, 14]} /></mesh>
                <mesh material={dark} position={[0, 1.045, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.085, 14]} /></mesh>
                <mesh material={brass} position={[0, -0.38, 0.05]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.04, 0.045, 0.16, 10]} /></mesh>
                {[-1, 1].map(side => <mesh key={side} material={brass} position={[side * 0.11, -0.2, 0]} rotation={[0, 0, Math.PI / 2]}>
                    <cylinderGeometry args={[0.018, 0.018, 0.12, 6]} />
                </mesh>)}
            </group>
        </group>
        {/* Rope coils by the diving helmet and the chest. */}
        {[[5.9, -4.2, 1], [-3.8, -18.6, 0.8], [6.3, -6.6, 0.7]].map(([x, z, k]) => <mesh key={x} geometry={coil} material={rope} position={[x, 0, z]} scale={[k, k, k]} />)}
        {/* The airlock hatch in the glass behind the way out. */}
        <group position={[0, 2.7, 1.75]} rotation={[0, Math.PI, 0]}>
            <mesh material={brass}><torusGeometry args={[1.25, 0.14, 10, 40]} /></mesh>
            <mesh material={dark} position={[0, 0, 0.04]}><circleGeometry args={[1.2, 40]} /></mesh>
            <mesh material={brass} position={[0, 0, 0.2]}><torusGeometry args={[0.45, 0.04, 8, 24]} /></mesh>
            {[0, 1, 2].map(spoke => <mesh key={spoke} material={brass} position={[0, 0, 0.2]} rotation={[0, 0, spoke * Math.PI / 3]}>
                <boxGeometry args={[0.9, 0.04, 0.04]} />
            </mesh>)}
            {Array.from({ length: 16 }, (_, index) => <mesh key={index} material={brass}
                position={[Math.cos(index / 16 * Math.PI * 2) * 1.25, Math.sin(index / 16 * Math.PI * 2) * 1.25, 0.14]}>
                <sphereGeometry args={[0.05, 6, 4]} />
            </mesh>)}
        </group>
    </group>
}

// A mosaic compass rose set into the sand: teal and brass tiles on transparent.
const compassTexture = () => paintedTexture('reef-compass', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    const c = size / 2
    const ring = (r0, r1, colours, count) => {
        for (let index = 0; index < count; index += 1) {
            const a0 = index / count * Math.PI * 2
            const a1 = (index + 0.9) / count * Math.PI * 2
            context.fillStyle = colours[Math.floor(random() * colours.length)]
            context.beginPath()
            context.arc(c, c, r1, a0, a1)
            context.arc(c, c, r0, a1, a0, true)
            context.closePath()
            context.fill()
        }
    }
    ring(size * 0.44, size * 0.49, ['#b08a4a', '#c39a58', '#9a763c'], 72)
    ring(size * 0.36, size * 0.43, ['#1f6f78', '#2a8a8a', '#18585f', '#3a9c94'], 96)
    ring(size * 0.33, size * 0.355, ['#e8dcc0', '#d8ccb0'], 60)
    ring(0, size * 0.33, ['#e2d6ba', '#d6caa8', '#eadfc6'], 40)
    const star = (radius, width, rotation, colour) => {
        context.fillStyle = colour
        for (let point = 0; point < 4; point += 1) {
            const a = rotation + point * Math.PI / 2
            context.beginPath()
            context.moveTo(c + Math.cos(a) * radius, c + Math.sin(a) * radius)
            context.lineTo(c + Math.cos(a + Math.PI / 2) * width, c + Math.sin(a + Math.PI / 2) * width)
            context.lineTo(c, c)
            context.lineTo(c + Math.cos(a - Math.PI / 2) * width, c + Math.sin(a - Math.PI / 2) * width)
            context.closePath()
            context.fill()
        }
    }
    star(size * 0.25, size * 0.05, Math.PI / 4, '#2a8a8a')
    star(size * 0.32, size * 0.06, 0, '#b08a4a')
    context.fillStyle = '#3a2a14'
    context.font = '700 34px Georgia, serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    for (const [letter, a] of [['N', -Math.PI / 2], ['E', 0], ['S', Math.PI / 2], ['W', Math.PI]]) context.fillText(letter, c + Math.cos(a) * size * 0.395, c + Math.sin(a) * size * 0.395)
}, { repeat: [1, 1] })

// By the entrance: the compass rose underfoot, a brass pedestal with a
// coral under a glass bell jar, and an old anchor with its chain in the sand.
// Two standing on the octopus (PairPlaces) wake it: light runs out along its
// arms and back, and every fish about the dome comes to see.
function WokenOctopus({ active }) {
    const pair = useMemo(() => createPair(), [])
    const light = useMemo(() => new THREE.MeshBasicMaterial({ map: octopusMosaicTexture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }), [])
    useLayoutEffect(() => () => { light.dispose(); reefGuests.pair = 0 }, [light])
    const glow = useRef(null)
    const bubbles = useMemo(() => ({ start: -100 }), [])
    useFrame(({ clock }) => {
        const { charge } = pair
        reefGuests.pair = charge
        glow.current.visible = charge > 0.01
        light.opacity = charge * (0.17 + 0.15 * Math.sin(clock.elapsedTime * 2.6))
        glow.current.scale.setScalar(1 + 0.03 * charge * Math.sin(clock.elapsedTime * 2.6 + 1))
    })
    return <group userData={{ dynamic: true }}>
        <PairPlaces room="reef" pair={pair} color="#5fe8ff" active={active} onFull={() => {
            bubbles.start = seconds()
            playMuseumSound('sparkle', { at: [0, 0.3, -14.9] })
            playMuseumSound('bubbles', { at: [0, 0.3, -14.9], volume: 0.8 })
        }} />
        <mesh ref={glow} material={light} position={[0, 0.024, -14.9]} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={3}><circleGeometry args={[3.5, 48]} /></mesh>
        <Burst burst={bubbles} position={[0, 0.1, -14.9]} count={90} scatter={[5.4, 0.1, 5.4]} rise={1.5} life={4.5} spread={2.2} size={0.11} seed={14} />
    </group>
}

function EntranceDetails({ theme, brass, active }) {
    // Obstacles 13 pedestal, 14 anchor.
    const [pedestal, anchor] = [theme.obstacles[13], theme.obstacles[14]]
    const compass = useMemo(() => new THREE.MeshStandardMaterial({ map: compassTexture(), alphaTest: 0.5, roughness: 0.4, metalness: 0.15,
        polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -2 }), [])
    const mosaic = useMemo(() => new THREE.MeshStandardMaterial({ map: octopusMosaicTexture(), alphaTest: 0.5, roughness: 0.68, metalness: 0,
        polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -2 }), []) // (Steeper than the pools of light on the floor (MuseumDecals), it cut through them.)
    const jar = useMemo(() => new THREE.MeshStandardMaterial({ color: '#dff6ff', transparent: true, opacity: 0.18, roughness: 0.05, depthWrite: false }), [])
    const coral = useMemo(() => staghornGeometry(13), [])
    const coralMaterial = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, color: '#ff7a8a', roughness: 0.6, emissive: '#3a0a14', emissiveIntensity: 0.4 }), 'stone', CORAL), [])
    // The anchor and chain: rust over old iron, flaking, salt-crusted.
    const iron = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#4a3a30', roughness: 0.8, metalness: 0.5, emissive: '#1a1410', emissiveIntensity: 0.3 }), 'seaworn',
        { rustColor: '#7a3a18', chipColor: '#9a8a78', rust: 0.6 }), [])
    // The chain from the ring, curling away over the sand (clear of the
    // periscope), its links alternately lying flat and standing on edge.
    const links = useMemo(() => {
        const items = []
        let x = 0.92
        let z = 0
        for (let index = 0; index < 9; index += 1) {
            const angle = 0.4 + index * 0.16
            x += Math.cos(angle) * 0.07
            z += Math.sin(angle) * 0.07
            items.push({ position: [x, index % 2 ? 0.078 : 0.018, z], rotation: [index % 2 ? 0 : Math.PI / 2, -angle, Math.PI / 2, 'YXZ'] })
            x += Math.cos(angle) * 0.07
            z += Math.sin(angle) * 0.07
        }
        return items
    }, [])
    const link = useMemo(() => new THREE.TorusGeometry(0.06, 0.018, 6, 14).scale(1, 1.5, 1), [])
    const anchorGeometry = useMemo(() => anchorParts(), [])
    const jarGeometry = useMemo(() => bellJarGeometry(0.24, 0.42), [])
    // A turned brass pedestal: stepped foot, a fluted column with a collar, and a moulded top.
    const pedestalGeometry = useMemo(() => new THREE.LatheGeometry([[0.001, 0], [0.34, 0], [0.34, 0.04], [0.3, 0.06], [0.3, 0.1], [0.2, 0.13], [0.14, 0.18],
        [0.11, 0.24], [0.1, 0.5], [0.13, 0.53], [0.13, 0.57], [0.1, 0.6], [0.11, 0.8], [0.16, 0.85], [0.24, 0.88], [0.28, 0.9], [0.28, 0.95], [0.001, 0.95]]
        .map(([r, y]) => new THREE.Vector2(r, y)), 32), [])
    useLayoutEffect(() => () => { link.dispose(); anchorGeometry.dispose(); jarGeometry.dispose(); pedestalGeometry.dispose(); coral.dispose() }, [link, anchorGeometry, jarGeometry, pedestalGeometry, coral])
    return <group>
        <mesh material={compass} position={[0, 0.009, -6.6]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[1.5, 48]} /></mesh>
        {/* The great mosaic, before the photo. */}
        <mesh material={mosaic} position={[0, 0.009, -14.9]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[3.5, 48]} /></mesh>
        <WokenOctopus active={active} />
        <group position={[pedestal.position[0], 0, pedestal.position[2]]}>
            <mesh geometry={pedestalGeometry} material={brass} />
            {/* A sprig of coral under a glass bell jar, small enough to stand inside it. */}
            <mesh geometry={coral} material={coralMaterial} position={[0, 0.95, 0]} scale={0.26} />
            <mesh geometry={jarGeometry} material={jar} position={[0, 0.95, 0]} />
            <mesh material={brass} position={[0, 1.39, 0]}><sphereGeometry args={[0.035, 10, 8]} /></mesh>
        </group>
        <group position={[anchor.position[0], 0, anchor.position[2]]} rotation={[0, anchor.rotationY, 0]}>
            <mesh geometry={anchorGeometry} material={iron} />
            <Instances geometry={link} material={iron} items={links} />
        </group>
    </group>
}

export default function ReefTheme({ world, theme, photo, quality, visible }) {
    // The two vents nearest the glass, bubbling away outside.
    useMuseumSoundEmitter('water', [12, 0.5, -4], { reach: 9, active: visible })
    useMuseumSoundEmitter('water', [-11, 0.5, -22], { reach: 9, active: visible })
    const sand = useMemo(() => causticSand(), [])
    const seabed = useMemo(() => prebuilt(`reef-seabed:${quality}`, () => seabedGeometry(quality === 'high' ? 84 : 56)), [quality])
    // How brightly the open chest shines, for ReefLife.
    const shine = useMemo(() => ({ value: 1 }), [])
    // Groups round the sky and the surface's light beams, for ReefLife.
    const skyRef = useRef(null)
    const raysRef = useRef(null)
    useShaderTime([sand])
    const brass = useMemo(() => {
        const map = brassTexture()
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.8, roughness: [0.55, 0.28] }), metalness: 0.5, color: '#f6e0b0',
            emissive: '#4a3414', emissiveIntensity: 0.45 })
    }, [])
    const dark = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#1d2a30', metalness: 0.6, roughness: 0.5 }), 'seaworn', { chipColor: '#6a7a76' }), [])
    const wood = useMemo(() => {
        const map = woodTexture()
        return new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 2.4, roughness: [0.9, 0.7] }) })
    }, [])
    // Obstacles: 0-1 planters, 2 photo, 3 chest, 4 helmet, 5-6 benches, 7-10 the dome's corners.
    // The planters' rock mounds, shared by the rocks and the corals set on them.
    const planters = useMemo(() => theme.obstacles.slice(0, 2).map((obstacle, index) => ({ ...obstacle,
        geometry: prebuilt(`reef-live-rock:${index}`, () => liveRockGeometry(90 + index, obstacle.size[0], obstacle.size[2])),
        position: [obstacle.position[0], 0, obstacle.position[2]], scale: [1, 1, 1] })), [theme])
    const lampAngles = useMemo(() => [0.35, 0.95, 2.2, 2.8, 3.6, 4.0, 5.4, 5.85], [])
    return <group>
        <group ref={skyRef}><SkyDome top={SKY.top} bottom={SKY.bottom} horizon={SKY.horizon} water={1} /></group>
        <mesh renderOrder={1} material={sand} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -12]} geometry={seabed} />
        {/* What stands still, drawn in a handful of batches. */}
        <StaticBatch>
            <Dome />
            <PortholeLamps angles={lampAngles} />
            <Vents quality={quality} />
            <Planters planters={planters} />
            <DomeDetails theme={theme} quality={quality} brass={brass} wood={wood} sand={sand} room={world} active={visible} />
            <EntranceDetails theme={theme} brass={brass} active={visible} />
            <TreasureChest obstacle={theme.obstacles[3]} wood={wood} brass={brass} scope={world} active={visible} shine={shine} />
            <DivingHelmet obstacle={theme.obstacles[4]} wood={wood} brass={brass} scope={world} active={visible} />
            <Bench obstacle={theme.obstacles[5]} wood={wood} brass={brass} />
            <Bench obstacle={theme.obstacles[6]} wood={wood} brass={brass} />
            <BrassFrame screen={world.screen} photo={photo} portal={world.print} brass={brass} dark={dark} />
        </StaticBatch>
        <PhotoLight photo={photo} width={world.screen.width} z={-18.4} y={0.022} deep={5.5} />
        <FarReef />
        <BoatAbove />
        <Kelp quality={quality} />
        <Boulders quality={quality} />
        <Corals quality={quality} planters={planters} />
        <ReefSwimmers quality={quality} />
        <FloorScatter quality={quality} theme={theme} />
        <SeaGrass quality={quality} theme={theme} />
        {/* God rays slanting down from the surface, kept to the sides of the view. */}
        <group ref={raysRef}>
            <GodRays />
        </group>
        <Particles kind="dust" count={quality === 'high' ? 300 : 120} low={[-25, 0.5, -38]} high={[25, 14, 14]} size={0.05} speed={0.3}
            color="#bfefff" opacity={0.5} seed={13} />
        <ReefLife world={world} visible={visible} quality={quality} sand={sand} skyRef={skyRef} raysRef={raysRef} theme={theme} shine={shine} />
    </group>
}

// The heavy ground cover, built in idle time once the theme has loaded.
prebuildWhenIdle([
    ...Object.keys(FISH).map(kind => () => prebuilt(`reef-swimmer:${kind}`, FISH[kind])), () => prebuilt('reef-swimmer:manta', mantaGeometry),
    () => prebuilt('reef-swimmer:turtle', turtleGeometry), () => prebuilt('reef-swimmer:shark', sharkGeometry),
    () => prebuilt('reef-swimmer:whale', whaleGeometry), () => prebuilt('reef-swimmer:crab', crabGeometry),
    () => prebuilt('reef-seagrass', () => seagrassGeometry(7)), () => prebuilt('reef-seagrass-thin', () => seagrassGeometry(11, 5)),
    ...KELP_HEIGHTS.map((_, index) => () => kelpForest(index)),
    () => prebuilt('reef-ridges', ridgeTable), () => prebuilt(`reef-seabed:${likelyRoomQuality()}`, () => seabedGeometry(likelyRoomQuality() === 'high' ? 84 : 56)),
    () => prebuilt('reef-boulder:0', () => boulderGeometry(141)), deepWreck, deepRocks,
    () => prebuilt('reef-boulder:1', () => boulderGeometry(147)),
    () => prebuilt('reef-rubble:0', () => rubbleGardenGeometry(11)),
    () => prebuilt('reef-rubble:1', () => rubbleGardenGeometry(29, '#f0a050', '#a8b4e0')),
    ...[0, 1].map(index => () => {
        const theme = museumPhotoTheme('reef')
        const obstacle = theme?.obstacles[index]
        if (obstacle) prebuilt(`reef-live-rock:${index}`, () => liveRockGeometry(90 + index, obstacle.size[0], obstacle.size[2]))
    }),
])
