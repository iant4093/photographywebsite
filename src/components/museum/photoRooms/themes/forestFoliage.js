import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, paintedTexture, seeded } from '../kit'
import { ROOM_GUST, roomWindUniform } from './roomWind'
import { leafClumpTexture, treeMaterial } from './treeCards'

// Everything green in Firefly Glade (and the Moon Garden's trees and bamboo) shares one program: cut-out cards (as the
// other outdoor rooms' trees) that lean before the same wind and let the sun
// through. The wind is a field over the whole glade: gusts are patches a few
// metres across that travel downwind, so grass, ferns and crowns bow one
// after another as each passes, then spring back.

// What the air of a room is doing, shared by every plant in it (and written once a frame).
//   wind: a passing breeze's strength, where its front is along x, which way it runs, and the everyday wind.
export const createAir = sunPosition => ({
    time: { value: 0 },
    wind: { value: new THREE.Vector4(0, -100, 1, 1) },
    sunGlow: { value: new THREE.Color('#ffd9a0') },
    sunWay: { value: new THREE.Vector3(...sunPosition).normalize() },
})
export const FOREST_AIR = createAir([16, 21, -22])
export const ZEN_AIR = createAir([15, 17, -16])

// How far a plant leans at `at` (world, metres). Also used by the falling leaves.
export const WIND_GLSL = /* glsl */`
${ROOM_GUST}
uniform float time; uniform vec4 wind;
const vec2 WIND_WAY = vec2(0.87, 0.49);
float windPush(vec3 at) {
    float along = dot(at.xz, WIND_WAY);
    float gust = smoothstep(0.44, 0.78, kitNoise(vec3(along * 0.17 - time * 0.62, dot(at.xz, vec2(-WIND_WAY.y, WIND_WAY.x)) * 0.1, time * 0.07)));
    float front = at.x * wind.z - wind.y;
    // (The patches ride on the broad front that crosses the whole room: roomWind.js.)
    gust = gust * 0.45 + roomGust(at.xz, museumAmbientTime) * 0.75;
    return wind.w * (0.14 + 0.86 * gust) + wind.x * exp(-front * front * 0.02) * 1.5;
}`

const VERTEX = /* glsl */`
{
#ifdef USE_INSTANCING
    vec3 stands = instanceMatrix[3].xyz;
    vec3 at = (instanceMatrix * vec4(position, 1.0)).xyz;
#else
    // Several plants in one mesh, already where they stand: a metre of it sways as one.
    vec3 at = position;
    vec3 stands = floor(position + 0.5);
#endif
    float seed = fract(sin(dot(stands.xz, vec2(12.9898, 78.233))) * 43758.5453);
    float push = windPush(stands);
    float lift = pow(max(at.y, 0.0), foliageBend.y) * foliageBend.x;
    // Leaning with the gust, swaying at the plant's own pace, and shivering where the wind is strong.
    float sway = sin(time * (1.3 + seed * 0.9) + seed * 6.28) * (0.22 + 0.3 * push);
    float shiver = sin(time * (7.0 + seed * 4.0) + dot(position, vec3(5.0, 3.0, 4.0))) * push * foliageBend.z;
    vec2 lean = (WIND_WAY * (push + sway) + vec2(-WIND_WAY.y, WIND_WAY.x) * sway * 0.6) * lift + shiver;
    vec3 moved = vec3(lean.x, -dot(lean, lean) / max(at.y, 0.25) * 0.5, lean.y);
#ifdef USE_INSTANCING
    // From the room's axes back into the instance's own.
    transformed += moved * mat3(instanceMatrix) / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz));
#else
    transformed += moved;
#endif
}`

const FRAGMENT = /* glsl */`
{
    // Sun through the leaf: a glow all round, strongest looking into the light.
    float into = max(dot(-normalize(vViewPosition), normalize((viewMatrix * vec4(sunWay, 0.0)).xyz)), 0.0);
    totalEmissiveRadiance += diffuseColor.rgb * sunGlow * foliageThrough * (0.3 + 0.9 * into * into) + sunGlow * vec3(0.9, 1.0, 0.8) * foliageHaze;
}`

// `bend`: how far a plant leans in a full gust at one metre up (metres), how
// that grows with height, and how much its leaves shiver. `through`: how much
// sun it lets pass. `haze`: lit air between the visitor and far-off trees.
export function windyFoliage(map, { bend = [0.2, 1.4, 0.01], through = 0.6, haze = 0, air = FOREST_AIR } = {}, parameters = {}) {
    const material = treeMaterial(map, parameters, { wind: false })
    const cards = material.onBeforeCompile
    const uniforms = { museumAmbientTime: roomWindUniform, time: air.time, wind: air.wind, sunGlow: air.sunGlow, sunWay: air.sunWay,
        foliageBend: { value: new THREE.Vector3(...bend) }, foliageThrough: { value: through }, foliageHaze: { value: haze } }
    material.onBeforeCompile = shader => {
        cards(shader)
        Object.assign(shader.uniforms, uniforms)
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${GLSL_NOISE}\n${WIND_GLSL}\nuniform vec3 foliageBend;`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX}`)
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform vec3 sunGlow; uniform vec3 sunWay; uniform float foliageThrough; uniform float foliageHaze;')
            .replace('#include <alphatest_fragment>', `
{
    // A card seen edge-on is a hard stroke, not a spray of leaves: it thins out instead.
    vec3 cardFacing = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
    diffuseColor.a *= smoothstep(0.08, 0.34, abs(dot(cardFacing, normalize(vViewPosition))));
}
#include <alphatest_fragment>`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAGMENT}`)
    }
    material.customProgramCacheKey = () => 'forest-foliage'
    return material
}

// ------------------------------------------------------------- pictures

// A stand of meadow grass: fine blades fanning up from one line, paler to
// the tip, with straw and seed heads among them.
export const meadowTexture = () => paintedTexture('forest-meadow-2', 1024, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    const tones = [[46, 66, 26], [62, 88, 32], [82, 112, 42], [104, 134, 52], [128, 152, 66], [150, 146, 84]]
    const blade = (foot, tall, lean, wide, [r, g, b]) => {
        const tip = Math.min(size - 8, Math.max(8, foot + lean))
        const shade = context.createLinearGradient(0, size, 0, size - tall)
        shade.addColorStop(0, `rgb(${r * 0.5},${g * 0.5},${b * 0.45})`)
        shade.addColorStop(0.45, `rgb(${r},${g},${b})`)
        shade.addColorStop(1, `rgb(${Math.min(255, r * 1.4)},${Math.min(255, g * 1.28)},${b * 1.15})`)
        context.fillStyle = shade
        context.beginPath()
        context.moveTo(foot - wide, size)
        context.quadraticCurveTo(foot - wide * 0.7 + lean * 0.12, size - tall * 0.62, tip, size - tall)
        context.quadraticCurveTo(foot + wide * 0.9 + lean * 0.12, size - tall * 0.58, foot + wide, size)
        context.fill()
        return tip
    }
    for (let index = 0; index < 210; index += 1) {
        const late = index / 210
        const foot = size * (0.5 + (random() - 0.5) * 0.84)
        const tall = size * (0.3 + random() * 0.62) * (1 - Math.abs(foot / size - 0.5) * 0.5)
        const lean = (foot / size - 0.5) * size * 0.3 + (random() - 0.5) * size * 0.4
        const tip = blade(foot, tall, lean, 4 + random() * 6, tones[Math.min(tones.length - 1, Math.floor(late * 3 + random() * 2.8))])
        if (random() < 0.09 && tall > size * 0.55) {
            // A seed head on a stalk stout enough to carry it.
            context.strokeStyle = 'rgb(158,146,88)'
            context.lineWidth = 4
            context.beginPath(); context.moveTo(foot, size); context.quadraticCurveTo(foot + lean * 0.12, size - tall * 0.6, tip, Math.max(8, size - tall)); context.stroke()
            context.fillStyle = 'rgb(176,156,98)'
            for (let grain = 0; grain < 12; grain += 1) {
                const side = grain % 2 ? 1 : -1
                context.beginPath(); context.ellipse(tip + side * 5, Math.max(8, size - tall + grain * 6), 3.6, 7.5, side * 0.5, 0, Math.PI * 2); context.fill()
            }
        }
    }
})

// One flat green, for stems (they share the leaves' program, which wants a picture).
export const stemTexture = () => paintedTexture('forest-stem', 16, context => { context.fillStyle = '#5f7f34'; context.fillRect(0, 0, 16, 16) })

export { leafClumpTexture as crownTexture }

// -------------------------------------------------------------- shapes

const tinted = (geometry, shade) => {
    const position = geometry.getAttribute('position')
    const colours = new Float32Array(position.count * 3)
    const point = new THREE.Vector3()
    for (let index = 0; index < position.count; index += 1) colours.fill(shade(point.fromBufferAttribute(position, index)), index * 3, index * 3 + 3)
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    return geometry
}
const joined = parts => {
    const merged = mergeGeometries(parts.map(part => part.toNonIndexed()), false)
    parts.forEach(part => part.dispose())
    return merged
}

// A unit ball of leaf cards, shaded as one soft mass: dark at its heart and
// underneath, lit where it swells. Crowns, bushes and ivy are made of these.
export function leafBall(seed, cards = 34) {
    const random = seeded(seed)
    const point = new THREE.Vector3()
    const facing = new THREE.Vector3()
    const turn = new THREE.Quaternion()
    const forward = new THREE.Vector3(0, 0, 1)
    return joined(Array.from({ length: cards }, (_, index) => {
        const v = 1 - (index + 0.5) / cards * 1.86
        const ring = Math.sqrt(Math.max(0, 1 - v * v))
        const angle = index * 2.39996 + random() * 0.5
        const reach = index % 4 ? 0.74 + random() * 0.2 : 0.4 + random() * 0.15
        point.set(Math.cos(angle) * ring, v * 0.84, Math.sin(angle) * ring).multiplyScalar(reach)
        const size = 0.72 + random() * 0.42
        const card = new THREE.PlaneGeometry(size, size)
        // Above the picture's strip of bark.
        const uv = card.getAttribute('uv')
        for (let corner = 0; corner < 4; corner += 1) uv.setY(corner, 0.11 + uv.getY(corner) * 0.88)
        facing.copy(point).normalize().add(new THREE.Vector3(random() - 0.5, random() - 0.35, random() - 0.5).multiplyScalar(1.3)).normalize()
        card.rotateZ(random() * 6.28).applyQuaternion(turn.setFromUnitVectors(forward, facing)).translate(point.x, point.y, point.z)
        const position = card.getAttribute('position')
        const normal = card.getAttribute('normal')
        for (let corner = 0; corner < 4; corner += 1) {
            facing.fromBufferAttribute(position, corner).normalize()
            normal.setXYZ(corner, facing.x, facing.y + 0.3, facing.z)
        }
        return tinted(card, p => (0.38 + 0.62 * Math.min(1, p.length() / 0.95)) * (0.6 + 0.4 * Math.min(1, Math.max(0, p.y * 0.8 + 0.62))))
    }))
}

// Crossed cards of meadow grass, a unit tall and rooted at the ground.
// `splay`: each card its own way out from the root, for tufts that stand alone
// (on snow, looked down on, crossed ones are a cross), leaning over the middle.
export function meadowTuft(seed, cards = 3, splay = 0) {
    const random = seeded(seed)
    return joined(Array.from({ length: cards }, (_, turn) => {
        const card = new THREE.PlaneGeometry(1, 1, 1, 2).translate(0, 0.5, 0)
        const position = card.getAttribute('position')
        const uv = card.getAttribute('uv')
        const bow = (random() - 0.5) * 0.5
        for (let index = 0; index < position.count; index += 1) {
            position.setZ(index, position.getY(index) ** 2 * bow + (turn - (cards - 1) / 2) * 0.12)
            uv.setXY(index, 0.02 + uv.getX(index) * 0.96, 0.004 + uv.getY(index) * 0.98)
        }
        if (splay) card.scale(0.6, 1, 1).rotateX(splay * (0.6 + 0.8 * random())).translate(0, 0, -0.2).rotateY(turn * Math.PI * 2 / cards + random() * 0.7)
        else card.rotateY(turn * Math.PI / cards + random() * 0.6)
        const normal = card.getAttribute('normal')
        for (let index = 0; index < normal.count; index += 1) normal.setXYZ(index, 0, 1, 0)
        return tinted(card, p => 0.42 + 0.62 * p.y)
    }))
}
