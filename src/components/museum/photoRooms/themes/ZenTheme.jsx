/* eslint-disable react-hooks/immutability -- Shader uniforms are animated in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, Glow, Instances, Particles, PhotoScreen, SkyDome, paintedTexture, reliefMaps, rockGeometry, seeded, speckle, useTime } from '../kit'
import { playMuseumSound } from '../../museumSound'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { KoiFood, ZenLanterns } from './ZenProps'
import { ZenLife } from './ZenLife'
import { useSeason } from './roomAmbience'

// Moon Garden: a raked-sand garden under a full moon. Stone lanterns light
// the stepping stones, a red bridge arches over the koi pond, bamboo rustles
// behind the fence, and the photo glows on a shoji screen inside a
// lantern-lit pavilion.

const SKY = { top: '#0a1230', bottom: '#33375e', horizon: '#4b4a72', moon: [0.3, 0.5, -0.81] }
const MOON = new THREE.Vector3(...SKY.moon).normalize()
const LANTERN_GLOW = '#ffb259'
// The pavilion's roof and beams sit above this, so nothing crosses the photo's top edge.
const ROOF_Y = 5.25

// --------------------------------------------------------------- helpers

const scratch = { color: new THREE.Color(), point: new THREE.Vector3(), normal: new THREE.Vector3() }

// A piece of a merged mesh: placed by `matrix`, coloured per vertex in world
// space (`shade(color, point, normal)`), non-indexed.
function part(geometry, matrix, color = '#ffffff', shade = null) {
    const result = geometry.index ? geometry.toNonIndexed() : geometry.clone()
    geometry.dispose()
    if (matrix) result.applyMatrix4(matrix)
    const position = result.getAttribute('position')
    const normal = result.getAttribute('normal')
    const colors = new Float32Array(position.count * 3)
    const base = new THREE.Color(color)
    for (let index = 0; index < position.count; index += 1) {
        scratch.color.copy(base)
        if (shade) shade(scratch.color, scratch.point.fromBufferAttribute(position, index), scratch.normal.fromBufferAttribute(normal, index))
        colors[index * 3] = scratch.color.r
        colors[index * 3 + 1] = scratch.color.g
        colors[index * 3 + 2] = scratch.color.b
    }
    result.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return result
}

function merge(parts) {
    const geometry = mergeGeometries(parts, false)
    parts.forEach(item => item.dispose())
    return geometry
}

const compose = (position, rotation = [0, 0, 0], scale = 1) => new THREE.Matrix4().compose(new THREE.Vector3(...position),
    rotation instanceof THREE.Quaternion ? rotation : new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...(Array.isArray(scale) ? scale : [scale, scale, scale])))

const pick = (random, list) => list[Math.floor(random() * list.length)]

const MOSS = new THREE.Color('#4f6a2a')
// Moss on the tops of stones, patchy.
const mossTop = (amount = 1) => (color, point, normal) => {
    const moss = THREE.MathUtils.smoothstep(normal.y, 0.35, 0.85) * (0.6 + 0.4 * Math.sin(point.x * 6.1 + point.z * 4.7)) * amount
    color.lerp(MOSS, THREE.MathUtils.clamp(moss, 0, 0.85))
}
const MOSS_TOP = mossTop
const SNOW = new THREE.Color('#f2f5fa')
// In winter, a dusting of snow where the moss would be (a little on everything that faces up).
const snowTop = (amount = 1) => (color, point, normal) => {
    const snow = THREE.MathUtils.smoothstep(normal.y, 0.45, 0.9) * (0.75 + 0.25 * Math.sin(point.x * 7.3 + point.z * 5.1)) * Math.max(0.55, amount)
    color.lerp(SNOW, THREE.MathUtils.clamp(snow, 0, 0.9))
}

// -------------------------------------------------------------- textures

const sandTexture = () => paintedTexture('zen-sand-2', 1024, (context, size, random) => speckle(context, size, random, {
    base: '#c4c0b4', flecks: ['#b2ad9f', '#d6d2c6', '#a19c8e', '#e4e0d4', '#8f8a7e'],
    blotches: [['rgba(150,146,134,0.1)', 40, 110], ['rgba(220,216,204,0.1)', 40, 110]], count: 90000, flecksSize: [0.6, 2],
}), { repeat: [8, 9] })

const stoneTexture = () => paintedTexture('zen-granite', 512, (context, size, random) => {
    speckle(context, size, random, {
        base: '#a9a69e', flecks: ['#928f88', '#bebbb2', '#78756f', '#cfccc2', '#86837c'],
        blotches: [['rgba(60,60,58,0.4)', 30, 60], ['rgba(170,168,160,0.35)', 30, 50], ['rgba(110,130,80,0.3)', 14, 30]], count: 26000,
    })
    for (let index = 0; index < 30; index += 1) {
        context.strokeStyle = 'rgba(40,40,38,0.55)'
        context.lineWidth = 1 + random()
        let x = random() * size
        let y = random() * size
        context.beginPath(); context.moveTo(x, y)
        for (let step = 0; step < 6; step += 1) { x += (random() - 0.5) * 40; y += (random() - 0.5) * 40; context.lineTo(x, y) }
        context.stroke()
    }
}, { repeat: [2, 2] })

const mossTexture = () => paintedTexture('zen-moss', 512, (context, size, random) => speckle(context, size, random, {
    base: '#3f5a22', flecks: ['#4f6e2a', '#2e4418', '#5f7e34', '#6c8a3a', '#34481c'],
    blotches: [['rgba(90,120,50,0.25)', 40, 40], ['rgba(30,44,16,0.25)', 40, 30]], count: 40000, flecksSize: [1, 3],
}), { repeat: [3, 3] })

const earthTexture = () => paintedTexture('zen-earth', 512, (context, size, random) => speckle(context, size, random, {
    base: '#262c1a', flecks: ['#323a20', '#1c2012', '#3a4224', '#2a2416'],
    blotches: [['rgba(60,80,34,0.5)', 30, 70], ['rgba(20,18,12,0.5)', 30, 60]], count: 20000, flecksSize: [1, 3],
}), { repeat: [60, 60] })

// Aged cedar: fine straight grain with darker streaks.
const woodTexture = () => paintedTexture('zen-wood-2', 512, (context, size, random) => {
    context.fillStyle = '#8a6448'
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 320; index += 1) {
        context.strokeStyle = pick(random, ['rgba(60,38,24,0.5)', 'rgba(140,104,76,0.45)', 'rgba(44,26,16,0.45)', 'rgba(110,80,56,0.4)'])
        context.lineWidth = 0.8 + random() * 2.4
        const y = random() * size
        context.beginPath(); context.moveTo(0, y)
        for (let x = 0; x <= size; x += 32) context.lineTo(x, y + Math.sin(x * 0.012 + y * 0.1) * 3)
        context.stroke()
    }
    for (let index = 0; index < 6; index += 1) {
        const x = random() * size
        const y = random() * size
        context.fillStyle = 'rgba(40,24,14,0.6)'
        context.beginPath(); context.ellipse(x, y, 9 + random() * 6, 3 + random() * 2, 0, 0, Math.PI * 2); context.fill()
    }
})

// Deck boards: grain across, a dark seam between boards.
const deckTexture = () => paintedTexture('zen-deck', 512, (context, size, random) => {
    context.drawImage(woodTexture().userData.canvas, 0, 0)
    for (let y = 0; y < size; y += size / 8) {
        context.fillStyle = 'rgba(20,12,8,0.8)'
        context.fillRect(0, y, size, 3)
        context.fillStyle = `rgba(${random() < 0.5 ? '255,230,200' : '30,20,12'},0.08)`
        context.fillRect(0, y + 3, size, size / 8 - 3)
    }
}, { repeat: [3, 1.4] })

// Kawara roof tiles: rounded columns in overlapping courses.
const tileTexture = () => paintedTexture('zen-tiles', 512, context => {
    const columns = 6
    const rows = 8
    const w = 512 / columns
    const h = 512 / rows
    for (let column = 0; column < columns; column += 1) {
        const gradient = context.createLinearGradient(column * w, 0, (column + 1) * w, 0)
        gradient.addColorStop(0, '#24282e')
        gradient.addColorStop(0.3, '#6a7280')
        gradient.addColorStop(0.55, '#8a92a0')
        gradient.addColorStop(0.85, '#3a4048')
        gradient.addColorStop(1, '#14161a')
        context.fillStyle = gradient
        context.fillRect(column * w, 0, w, 512)
    }
    for (let row = 0; row < rows; row += 1) {
        const shade = context.createLinearGradient(0, row * h, 0, (row + 1) * h)
        shade.addColorStop(0, 'rgba(0,0,0,0)')
        shade.addColorStop(0.8, 'rgba(0,0,0,0.25)')
        shade.addColorStop(1, 'rgba(0,0,0,0.75)')
        context.fillStyle = shade
        context.fillRect(0, row * h, 512, h)
    }
}, { repeat: [6, 2] })

// Shoji paper with its kumiko lattice, glowing from within.
const shojiTexture = () => paintedTexture('zen-shoji', 512, (context, size, random) => {
    const glow = context.createRadialGradient(size / 2, size / 2, 20, size / 2, size / 2, size * 0.75)
    glow.addColorStop(0, '#fff0d0')
    glow.addColorStop(1, '#e8c890')
    context.fillStyle = glow
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 900; index += 1) {
        context.strokeStyle = 'rgba(200,170,120,0.18)'
        context.lineWidth = 0.6
        const x = random() * size
        const y = random() * size
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + (random() - 0.5) * 30, y + (random() - 0.5) * 30); context.stroke()
    }
    context.fillStyle = '#2a1a10'
    for (let column = 0; column <= 4; column += 1) context.fillRect(column * size / 4 - 4, 0, 8, size)
    for (let row = 0; row <= 6; row += 1) context.fillRect(0, row * size / 6 - 4, size, 8)
})

// Chochin: red paper over bamboo ribs, black caps (u around, v up).
const chochinTexture = () => paintedTexture('zen-chochin', 512, context => {
    const body = context.createLinearGradient(0, 0, 512, 0)
    body.addColorStop(0, '#c83a24')
    body.addColorStop(0.25, '#ff7a4a')
    body.addColorStop(0.5, '#c83a24')
    body.addColorStop(0.75, '#ff7a4a')
    body.addColorStop(1, '#c83a24')
    context.fillStyle = body
    context.fillRect(0, 0, 512, 512)
    context.fillStyle = 'rgba(70,14,8,0.6)'
    for (let y = 40; y < 470; y += 22) context.fillRect(0, y, 512, 3)
    context.fillStyle = '#140c08'
    context.fillRect(0, 0, 512, 40)
    context.fillRect(0, 472, 512, 40)
    // A pale mon on each side.
    for (const x of [128, 384]) {
        context.fillStyle = 'rgba(255,236,200,0.85)'
        context.beginPath(); context.arc(x, 256, 70, 0, Math.PI * 2); context.fill()
        context.fillStyle = '#c83a24'
        for (let petal = 0; petal < 5; petal += 1) {
            const a = petal / 5 * Math.PI * 2
            context.beginPath(); context.arc(x + Math.cos(a) * 30, 256 + Math.sin(a) * 30, 20, 0, Math.PI * 2); context.fill()
        }
    }
})

// Green bamboo with a node at each tile (u around, v up the stalk).
const bambooTexture = (key, repeat, light) => paintedTexture(key, 256, (context, size, random) => {
    context.fillStyle = light ? '#c8b880' : '#7a9a44'
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 120; index += 1) {
        context.fillStyle = `rgba(${light ? '120,100,60' : '40,70,20'},${0.15 + random() * 0.2})`
        context.fillRect(random() * size, 0, 1 + random() * 2, size)
    }
    context.fillStyle = light ? '#7a6a40' : '#3a5420'
    context.fillRect(0, size * 0.48, size, 7)
    context.fillStyle = light ? '#e8d8a0' : '#a8c060'
    context.fillRect(0, size * 0.48 - 4, size, 4)
    const shade = context.createLinearGradient(0, size * 0.5, 0, size * 0.7)
    shade.addColorStop(0, 'rgba(0,0,0,0.25)')
    shade.addColorStop(1, 'rgba(0,0,0,0)')
    context.fillStyle = shade
    context.fillRect(0, size * 0.5, size, size * 0.2)
}, { repeat })

// Sprays of long narrow bamboo leaves.
const bambooLeafTexture = () => paintedTexture('zen-bamboo-leaves', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    for (let spray = 0; spray < 9; spray += 1) {
        const x = 60 + random() * (size - 120)
        const y = 60 + random() * (size - 120)
        for (let index = 0; index < 7; index += 1) {
            const angle = Math.PI * 0.35 + (random() - 0.5) * 1.8 + (index % 2 ? 0 : Math.PI)
            const length = 70 + random() * 70
            context.save()
            context.translate(x, y)
            context.rotate(angle)
            context.fillStyle = pick(random, ['#3f6a26', '#4f7a2e', '#5a8434', '#35581e'])
            context.beginPath()
            context.moveTo(0, 0)
            context.quadraticCurveTo(length * 0.4, -9, length, 0)
            context.quadraticCurveTo(length * 0.4, 9, 0, 0)
            context.fill()
            context.restore()
        }
    }
})

// Little five-pointed maple leaves, pale so instance colours give the red.
const mapleTexture = () => paintedTexture('zen-maple', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    context.strokeStyle = '#3a2418'
    context.lineWidth = 2
    for (let index = 0; index < 8; index += 1) {
        const angle = random() * Math.PI * 2
        context.beginPath(); context.moveTo(size / 2, size / 2); context.lineTo(size / 2 + Math.cos(angle) * size * 0.4, size / 2 + Math.sin(angle) * size * 0.4); context.stroke()
    }
    for (let index = 0; index < 340; index += 1) {
        const r = Math.sqrt(random()) * size * 0.42
        const a = random() * Math.PI * 2
        const s = 10 + random() * 9
        const tone = 190 + random() * 65
        context.save()
        context.translate(size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r)
        context.rotate(random() * Math.PI * 2)
        context.fillStyle = `rgb(${tone},${tone * (0.75 + random() * 0.2)},${tone * 0.7})`
        context.beginPath()
        for (let point = 0; point < 10; point += 1) {
            const t = point / 10 * Math.PI * 2
            const reach = point % 2 ? s * 0.42 : s
            context.lineTo(Math.cos(t) * reach, Math.sin(t) * reach)
        }
        context.fill()
        context.restore()
    }
})

const blossomTexture = () => paintedTexture('zen-blossom-2', 512, (context, size, random) => {
    context.clearRect(0, 0, size, size)
    context.strokeStyle = '#3a2620'
    context.lineWidth = 2
    for (let index = 0; index < 7; index += 1) {
        const angle = random() * Math.PI * 2
        context.beginPath(); context.moveTo(size / 2, size / 2); context.lineTo(size / 2 + Math.cos(angle) * size * 0.38, size / 2 + Math.sin(angle) * size * 0.38); context.stroke()
    }
    const pinks = ['#f7c6d6', '#f2a7c0', '#fbe0ea', '#e98bab', '#ffffff', '#f8d2de']
    for (let index = 0; index < 420; index += 1) {
        const r = Math.sqrt(random()) * size * 0.42
        const a = random() * Math.PI * 2
        const x = size / 2 + Math.cos(a) * r
        const y = size / 2 + Math.sin(a) * r
        const s = 5 + random() * 5
        context.fillStyle = pick(random, pinks)
        for (let petal = 0; petal < 5; petal += 1) {
            const t = petal / 5 * Math.PI * 2
            context.beginPath(); context.arc(x + Math.cos(t) * s * 0.6, y + Math.sin(t) * s * 0.6, s * 0.55, 0, Math.PI * 2); context.fill()
        }
        context.fillStyle = '#c04a6a'
        context.beginPath(); context.arc(x, y, 1.6, 0, Math.PI * 2); context.fill()
    }
})

const padTexture = () => paintedTexture('zen-lilypad', 256, context => {
    const c = 128
    const fill = context.createRadialGradient(c, c, 10, c, c, 128)
    fill.addColorStop(0, '#4a7a30')
    fill.addColorStop(1, '#2a4a1c')
    context.fillStyle = fill
    context.fillRect(0, 0, 256, 256)
    context.strokeStyle = 'rgba(140,180,90,0.45)'
    context.lineWidth = 2
    for (let index = 0; index < 18; index += 1) {
        const a = index / 18 * Math.PI * 2
        context.beginPath(); context.moveTo(c, c); context.lineTo(c + Math.cos(a) * 128, c + Math.sin(a) * 128); context.stroke()
    }
})

// ------------------------------------------------------------- materials

const MATERIALS = {
    get stone() {
        return this._stone ??= new THREE.MeshStandardMaterial({ map: stoneTexture(), ...reliefMaps(stoneTexture(), { strength: 3, roughness: [0.95, 0.65] }), vertexColors: true })
    },
    get pebble() { return this._pebble ??= new THREE.MeshStandardMaterial({ map: stoneTexture(), ...reliefMaps(stoneTexture(), { strength: 3, roughness: [0.8, 0.4] }) }) },
    get moss() { return this._moss ??= new THREE.MeshStandardMaterial({ map: mossTexture(), ...reliefMaps(mossTexture(), { strength: 3.5, roughness: [1, 0.85] }), color: '#c4d4ac' }) },
    get wood() {
        return this._wood ??= new THREE.MeshStandardMaterial({ map: woodTexture(), ...reliefMaps(woodTexture(), { strength: 2.2, roughness: [0.85, 0.6] }), vertexColors: true })
    },
    get deck() { return this._deck ??= new THREE.MeshStandardMaterial({ map: deckTexture(), ...reliefMaps(deckTexture(), { strength: 2.4, roughness: [0.8, 0.5] }), color: '#b08a6a' }) },
    get lacquer() {
        return this._lacquer ??= new THREE.MeshStandardMaterial({ map: woodTexture(), ...reliefMaps(woodTexture(), { strength: 1.2, roughness: [0.5, 0.32] }), vertexColors: true })
    },
    get tiles() { return this._tiles ??= new THREE.MeshStandardMaterial({ map: tileTexture(), ...reliefMaps(tileTexture(), { strength: 3, roughness: [0.7, 0.35] }), metalness: 0.25, side: THREE.DoubleSide }) },
    get shoji() { return this._shoji ??= new THREE.MeshBasicMaterial({ map: shojiTexture(), color: '#d8a868', toneMapped: false }) },
    get chochin() { return this._chochin ??= new THREE.MeshBasicMaterial({ map: chochinTexture(), toneMapped: false }) },
    get bark() { return this._bark ??= new THREE.MeshStandardMaterial({ map: woodTexture(), ...reliefMaps(woodTexture(), { strength: 3 }), color: '#6a5a52', roughness: 0.9 }) },
    get blossom() {
        return this._blossom ??= swaying(new THREE.MeshStandardMaterial({ map: blossomTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7,
            emissive: '#3a1a22', emissiveIntensity: 0.45 }), 0.04)
    },
    get maple() {
        return this._maple ??= swaying(new THREE.MeshStandardMaterial({ map: mapleTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7,
            emissive: '#2a0806', emissiveIntensity: 0.5 }), 0.04)
    },
    get stalk() { return this._stalk ??= new THREE.MeshStandardMaterial({ map: bambooTexture('zen-bamboo-stalk', [1, 7], false), roughness: 0.45 }) },
    get bambooLeaves() { return this._bambooLeaves ??= swaying(new THREE.MeshStandardMaterial({ map: bambooLeafTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6 }), 0.08) },
    get fence() { return this._fence ??= new THREE.MeshStandardMaterial({ map: bambooTexture('zen-bamboo-fence', [1, 2], true), roughness: 0.5, color: '#b0a088' }) },
    get rail() { return this._rail ??= new THREE.MeshStandardMaterial({ map: bambooTexture('zen-bamboo-rail', [8, 1], true), roughness: 0.5, vertexColors: true, color: '#b0a088' }) },
    get pad() { return this._pad ??= new THREE.MeshStandardMaterial({ map: padTexture(), roughness: 0.35, side: THREE.DoubleSide }) },
    get lotus() { return this._lotus ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: '#5a2040', emissiveIntensity: 0.5, side: THREE.DoubleSide }) },
    get iron() { return this._iron ??= new THREE.MeshStandardMaterial({ color: '#1a1410', roughness: 0.7, metalness: 0.4 }) },
}

// Foliage stirring in a night breeze: tips move, roots stay.
function swaying(material, amount) {
    material.onBeforeCompile = shader => {
        shader.uniforms.time = { value: 0 }
        shader.uniforms.swayAmount = { value: amount }
        material.userData.shader = shader
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float time;\nuniform float swayAmount;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                #ifdef USE_INSTANCING
                    vec3 swayRoot = instanceMatrix[3].xyz;
                    float swayPhase = swayRoot.x * 0.37 + swayRoot.z * 0.29;
                    float swayLift = max(position.y, 0.0) + 0.5;
                    transformed.x += sin(time * 1.2 + swayPhase) * swayAmount * swayLift;
                    transformed.z += cos(time * 1.0 + swayPhase * 1.3) * swayAmount * 0.7 * swayLift;
                #endif`)
    }
    // One program for all the swaying foliage here (the amount is a uniform).
    material.customProgramCacheKey = () => 'zen-sway'
    return material
}

function useShaderTime(materials) {
    useFrame(({ clock }) => {
        for (const material of materials) {
            const uniform = material.userData.shader?.uniforms.time
            if (uniform) uniform.value = clock.elapsedTime
        }
    })
}

// ------------------------------------------------------------------ sand

// Raked sand: straight furrows across the garden that turn into rings round
// every stone, lantern, the basin and the pond. The furrows are computed per
// pixel from world position, so they stay crisp, and fade into plain grain
// where they would shimmer in the distance.
function sandMaterial(rings) {
    const texture = sandTexture()
    const material = new THREE.MeshStandardMaterial({ map: texture, ...reliefMaps(texture, { strength: 1.3, roughness: [0.95, 0.88] }) })
    material.onBeforeCompile = shader => {
        shader.uniforms.rakeRings = { value: rings.map(([x, z, rx, rz]) => new THREE.Vector4(x, z, rx, rz)) }
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vRakeWorld;')
            .replace('#include <project_vertex>', '#include <project_vertex>\nvRakeWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
varying vec3 vRakeWorld;
uniform vec4 rakeRings[${rings.length}];
vec2 rakeGrad;
float rakeHeight;
void rake() {
    vec2 p = vRakeWorld.xz;
    float d = 1e3;
    vec2 away = vec2(0.0, 1.0);
    for (int i = 0; i < ${rings.length}; i++) {
        vec4 r = rakeRings[i];
        vec2 q = (p - r.xy) / r.zw;
        float di = (length(q) - 1.0) * min(r.z, r.w);
        if (di < d) { d = di; away = normalize(q / r.zw + 1e-5); }
    }
    const float period = 0.13;
    float ring = smoothstep(1.45, 1.05, d);
    float phase = mix(p.y / period, max(d, 0.0) / period, ring);
    float fade = 1.0 - smoothstep(0.22, 0.55, fwidth(phase));
    // A flattened band where the rake turns from rings to lines.
    fade *= 1.0 - 0.6 * smoothstep(0.0, 0.5, ring) * smoothstep(1.0, 0.5, ring);
    rakeHeight = sin(phase * 6.2831853) * fade;
    rakeGrad = mix(vec2(0.0, 1.0), away, ring) * cos(phase * 6.2831853) * fade;
}`)
            .replace('#include <map_fragment>', `#include <map_fragment>
    rake();
    diffuseColor.rgb *= 1.0 + 0.13 * rakeHeight;`)
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    normal = normalize(normal + (viewMatrix * vec4(-rakeGrad.x * 0.6, 0.0, -rakeGrad.y * 0.6, 0.0)).xyz);`)
    }
    material.customProgramCacheKey = () => `zen-sand-${rings.length}`
    return material
}

// ------------------------------------------------------------------ stones

// Everything carved or found in stone, merged into one mesh: the rock
// groups, the stepping stones, the pond's rim, the four lanterns and the
// basin. Moss settles on the tops. (The lanterns' fires are ZenLanterns.)
function lanternParts(parts, x, z, random, top = mossTop) {
    const at = (geometry, y, rotation = [0, 0, 0], scale = 1) => parts.push(part(geometry, compose([x, y, z], rotation, scale), '#e0ddd4', top(0.7)))
    const turn = random() * 0.5
    at(new THREE.CylinderGeometry(0.42, 0.48, 0.22, 6), 0.11, [0, turn, 0])
    at(new THREE.CylinderGeometry(0.3, 0.36, 0.1, 6), 0.27, [0, turn, 0])
    at(new THREE.CylinderGeometry(0.11, 0.13, 0.75, 10), 0.69)
    at(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 10), 0.75)
    at(new THREE.CylinderGeometry(0.36, 0.24, 0.16, 6), 1.14, [0, turn, 0])
    for (let corner = 0; corner < 6; corner += 1) {
        const a = turn + corner * Math.PI / 3 + Math.PI / 6
        parts.push(part(new THREE.BoxGeometry(0.06, 0.36, 0.06), compose([x + Math.cos(a) * 0.21, 1.4, z - Math.sin(a) * 0.21], [0, a, 0]), '#e0ddd4'))
    }
    at(new THREE.CylinderGeometry(0.26, 0.26, 0.05, 6), 1.6, [0, turn, 0])
    // Kasa: a hexagonal roof whose corners curl up.
    const roof = new THREE.CylinderGeometry(0.06, 0.58, 0.28, 6, 2)
    const position = roof.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const r = Math.hypot(position.getX(index), position.getZ(index))
        if (r > 0.5) position.setY(index, position.getY(index) + 0.07)
    }
    roof.computeVertexNormals()
    at(roof, 1.76, [0, turn, 0])
    at(new THREE.CylinderGeometry(0.55, 0.5, 0.05, 6), 1.64, [0, turn, 0])
    for (let corner = 0; corner < 6; corner += 1) {
        const a = turn + corner * Math.PI / 3
        parts.push(part(new THREE.SphereGeometry(0.05, 8, 6), compose([x + Math.cos(a) * 0.57, 1.72, z - Math.sin(a) * 0.57]), '#e0ddd4', top(0.5)))
    }
    at(new THREE.CylinderGeometry(0.07, 0.1, 0.08, 8), 1.93)
    at(new THREE.SphereGeometry(0.1, 12, 10), 2.04, [0, 0, 0], [1, 0.95, 1])
    at(new THREE.ConeGeometry(0.05, 0.1, 10), 2.16)
}

// A soft dome of moss with a gently lobed edge (no hard facets at the rim).
function mossMound(seed) {
    const random = seeded(seed)
    const phases = [random() * 6, random() * 6, random() * 6]
    const geometry = new THREE.SphereGeometry(1, 28, 7, 0, Math.PI * 2, 0, Math.PI / 2)
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index)
        const z = position.getZ(index)
        const a = Math.atan2(z, x)
        const lobe = 1 + 0.12 * Math.sin(a * 3 + phases[0]) + 0.07 * Math.sin(a * 5 + phases[1]) + 0.04 * Math.sin(a * 9 + phases[2])
        position.setXYZ(index, x * lobe, position.getY(index), z * lobe)
    }
    geometry.computeVertexNormals()
    return geometry
}

function Stones({ theme, winter }) {
    const { stones, moss } = useMemo(() => {
        const mossTop = winter ? snowTop : MOSS_TOP
        const random = seeded(909)
        const parts = []
        const mossParts = []
        const obstacles = theme.obstacles
        // Rock groups: a main stone and two companions, sitting in moss.
        const groups = [obstacles[6], obstacles[7], obstacles[15]].filter(Boolean)
        groups.forEach(({ position: [x, , z], size: [w, , d], rotationY }, index) => {
            parts.push(part(rockGeometry(40 + index, 1, 4, 0.9), compose([x, 0.1, z], [0, rotationY, 0], [w * 0.5, 0.95 + index * 0.15, d * 0.5]), '#d8d4cc', mossTop(0.8)))
            for (let extra = 0; extra < 2; extra += 1) {
                const a = rotationY + extra * 2.6 + random()
                const s = 0.25 + random() * 0.25
                parts.push(part(rockGeometry(50 + index * 4 + extra, 1, 3), compose([x + Math.cos(a) * w * 0.6, 0.02, z - Math.sin(a) * d * 0.6], [0, random() * 6, 0], [s * 1.3, s, s]),
                    '#d8d4cc', mossTop(0.8)))
            }
            mossParts.push(part(mossMound(60 + index), compose([x, -0.03, z], [0, rotationY, 0], [w * 0.7, 0.22, d * 0.7])))
        })
        // Stepping stones up the middle to the pavilion's steps.
        for (let index = 0; index < 15; index += 1) {
            const s = 0.42 + random() * 0.14
            parts.push(part(rockGeometry(70 + index, 1, 2, 0.3), compose([Math.sin(index * 0.7) * 0.6, 0.0, -3.0 - index * 1.27], [0, random() * 3, 0], [s, 0.09, s * 0.85]),
                '#ffffff', mossTop(0.08)))
        }
        // The pond's rim of stones.
        const pond = obstacles[0]
        const [px, , pz] = pond.position
        const [pw, , pd] = pond.size
        for (let index = 0; index < 40; index += 1) {
            const a = (index / 40) * Math.PI * 2
            const s = 0.28 + random() * 0.18
            parts.push(part(rockGeometry(100 + index, 1, 2), compose([px + Math.cos(a) * pw * 0.52, 0.02, pz + Math.sin(a) * pd * 0.52], [0, random() * 6, 0], [s * 1.3, s * 0.55, s]),
                '#c8c4bc', mossTop(1)))
        }
        mossParts.push(part(new THREE.RingGeometry(1, 1.12, 48, 1).rotateX(-Math.PI / 2), compose([px, 0.012, pz], [0, 0, 0], [pw * 0.5, 1, pd * 0.5])))
        // Stone lanterns, with moss at their feet.
        obstacles.slice(2, 6).forEach(({ position: [x, , z] }, index) => {
            lanternParts(parts, x, z, random, mossTop)
            mossParts.push(part(mossMound(131 + index), compose([x, -0.03, z], [0, random() * 6, 0], [0.72, 0.16, 0.68])))
        })
        // Tsukubai: a low basin among three stones.
        const basin = obstacles[12]
        if (basin) {
            const [bx, , bz] = basin.position
            const bowl = new THREE.CylinderGeometry(0.42, 0.5, 0.48, 18, 2)
            parts.push(part(bowl, compose([bx, 0.24, bz]), '#d0ccc4', mossTop(0.5)))
            for (const [dx, dz, s] of [[-0.75, 0.35, 0.36], [0.55, 0.55, 0.28], [0.1, -0.7, 0.3]]) {
                parts.push(part(rockGeometry(150 + Math.round(dx * 10), 1, 3), compose([bx + dx, 0.02, bz + dz], [0, random() * 6, 0], [s * 1.3, s, s]), '#d0ccc4', mossTop(0.9)))
            }
            mossParts.push(part(mossMound(160), compose([bx, -0.03, bz], [0, 0, 0], [1.1, 0.2, 0.95])))
        }
        // Flagstones under the entrance, edged with long kerb stones.
        const rows = [[-0.15, 0.85], [-1.05, 0.75], [-1.85, 0.7]]
        for (const [z0, depth] of rows) {
            let x = -2.0
            while (x < 1.95) {
                const w = Math.min(0.7 + random() * 0.6, 2.0 - x)
                parts.push(part(new THREE.BoxGeometry(w - 0.07, 0.06, depth - 0.07), compose([x + w / 2, 0.03, z0 - depth / 2], [0, (random() - 0.5) * 0.03, 0]),
                    pick(random, ['#e8e4dc', '#d8d4cc', '#f0ece4', '#cfcac2'])))
                x += w
            }
        }
        for (const side of [-1, 1]) parts.push(part(new THREE.BoxGeometry(0.2, 0.12, 2.75), compose([side * 2.12, 0.06, -1.25]), '#c8c4bc', mossTop(0.3)))
        for (const side of [-1, 1]) parts.push(part(new THREE.BoxGeometry(1.55, 0.12, 0.2), compose([side * 1.37, 0.06, -2.7]), '#c8c4bc', mossTop(0.3)))
        return { stones: merge(parts), moss: merge(mossParts) }
    }, [theme, winter])
    return <group>
        <mesh geometry={stones} material={MATERIALS.stone} />
        <mesh geometry={moss} material={MATERIALS.moss} />
    </group>
}

// A trickle of water from a bamboo spout into the basin.
function Tsukubai({ obstacle, active }) {
    const [x, , z] = obstacle.position
    useMuseumSoundEmitter('water', [x + 0.24, 0.5, z], { reach: 8, active })
    const water = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0a1424', roughness: 0.05, metalness: 0.6 }), [])
    return <group position={[x, 0, z]}>
        <mesh material={water} position={[0, 0.47, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.32, 24]} /></mesh>
        <mesh material={MATERIALS.fence} position={[0.95, 0.42, 0]}><cylinderGeometry args={[0.05, 0.05, 0.84, 10]} /></mesh>
        <mesh material={MATERIALS.fence} position={[0.6, 0.78, 0]} rotation={[0, 0, Math.PI / 2 - 0.12]}><cylinderGeometry args={[0.035, 0.035, 0.75, 10]} /></mesh>
        <mesh position={[0.24, 0.62, 0]}><cylinderGeometry args={[0.008, 0.012, 0.28, 6]} />
            <meshBasicMaterial color="#cfe0ff" transparent opacity={0.55} depthWrite={false} /></mesh>
        <Glow position={[0.24, 0.5, 0]} color="#9fb8ff" size={0.4} opacity={0.4} />
        {/* The ladle resting across the bowl. */}
        <mesh material={MATERIALS.fence} position={[-0.05, 0.5, 0.05]} rotation={[0, 0.6, Math.PI / 2]}><cylinderGeometry args={[0.012, 0.012, 0.8, 6]} /></mesh>
        <mesh material={MATERIALS.fence} position={[0.27, 0.53, -0.18]}><cylinderGeometry args={[0.06, 0.05, 0.09, 12]} /></mesh>
    </group>
}

// -------------------------------------------------------------------- pond

const POND = /* glsl */`
uniform float time; uniform vec3 moonColour; uniform vec3 moonDir; uniform vec3 warmColour; uniform vec4 warm[4]; uniform vec4 drops[6];
uniform vec3 skyLow; uniform vec3 skyHigh; uniform float breeze;
varying vec2 vUv; varying vec3 vWorld;
${GLSL_NOISE}
void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    vec3 view = normalize(cameraPosition - vWorld);
    float fresnel = pow(1.0 - clamp(view.y, 0.0, 1.0), 4.0);
    // Rings where koi touch the surface.
    float rings = 0.0;
    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float t = fract(time * 0.16 + fi * 0.37);
        vec2 c = vec2(sin(fi * 2.1 + floor(time * 0.16 + fi * 0.37) * 1.7), cos(fi * 1.7 + floor(time * 0.16 + fi * 0.37) * 2.3)) * 0.5;
        float d = length(p - c) - t * 0.8;
        rings += sin(d * 70.0) * exp(-abs(d) * 22.0) * (1.0 - t);
    }
    // Rings where food lands and koi take it (world space, from KoiFood).
    float fed = 0.0;
    for (int i = 0; i < 6; i++) {
        float age = time - drops[i].z;
        if (age < 0.0 || age > 2.4) continue;
        float d = length(vWorld.xz - drops[i].xy) - age * 0.42;
        fed += drops[i].w * sin(d * 60.0) * exp(-abs(d) * 16.0) * (1.0 - age / 2.4);
    }
    rings += fed * 3.0;
    float n = kitFbm(vec3(vWorld.xz * 1.3, time * 0.18));
    // A breeze (ZenLife): cat's paws of ripples skating across the water.
    float paws = breeze * (kitNoise(vec3(vWorld.x * 5.0 - time * 3.0, vWorld.z * 7.0, time * 1.3)) - 0.5) * smoothstep(0.3, 0.7, kitNoise(vec3(vWorld.xz * 0.9 - vec2(time * 0.8, 0.0), time * 0.2)));
    vec3 normal = normalize(vec3((n - 0.5) * 0.3 + rings * 0.05 + paws * 0.9, 1.0, (kitNoise(vec3(vWorld.xz * 2.6, time * 0.4)) - 0.5) * 0.3 + rings * 0.05 + paws * 0.6));
    vec3 reflected = reflect(-view, normal);
    vec3 deep = vec3(0.006, 0.016, 0.03);
    vec3 sky = mix(skyLow, skyHigh, clamp(reflected.y, 0.0, 1.0));
    vec3 colour = mix(deep, sky, clamp(0.25 + fresnel * 0.75, 0.0, 1.0));
    float facing = max(dot(reflected, moonDir), 0.0);
    colour += moonColour * (pow(facing, 400.0) * 3.0 + pow(facing, 30.0) * 0.5 * step(0.55, kitNoise(vec3(vWorld.xz * 16.0, time * 1.4))) + pow(facing, 5.0) * 0.08);
    // Lantern light trembling on the water nearest to them.
    for (int i = 0; i < 4; i++) {
        float d = length(vWorld.xz - warm[i].xy);
        colour += warmColour * warm[i].z * exp(-d * 0.9) * (0.6 + 0.6 * kitNoise(vec3(vWorld.xz * 6.0, time)));
    }
    colour += vec3(0.32, 0.36, 0.5) * max(fed, 0.0) * 0.35;
    colour *= mix(0.45, 1.0, smoothstep(1.0, 0.75, r));
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`

// The lanterns whose light trembles on the water (warm[0] and warm[1]); the
// bridge's two (warm[2], warm[3]) never go out.
const POND_LANTERNS = [[0, 0.35], [2, 0.3]]

function Pond({ obstacle, garden }) {
    const [x, , z] = obstacle.position
    const [width, , depth] = obstacle.size
    const water = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, moonColour: { value: new THREE.Color('#d8e2ff') }, moonDir: { value: MOON.clone() },
            warmColour: { value: new THREE.Color('#ff9a4a') },
            warm: { value: [[-3.2, -9.2, 0.35], [-3.2, -14.2, 0.3], [-2.4, -10.5, 0.25], [-10.6, -10.5, 0.25]].map(([a, b, c]) => new THREE.Vector4(a, b, c, 0)) },
            drops: { value: garden.drops }, skyLow: { value: new THREE.Color(0.05, 0.07, 0.16) }, skyHigh: { value: new THREE.Color(0.12, 0.14, 0.28) },
            breeze: { value: 0 } },
        vertexShader: 'varying vec2 vUv; varying vec3 vWorld; void main(){ vUv = uv; vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: POND, fog: false,
    }), [garden])
    useTime([water])
    // ZenLife tints its sky by the time of day and ruffles it in a breeze.
    useLayoutEffect(() => {
        garden.water = water
        return () => { if (garden.water === water) garden.water = null }
    }, [garden, water])
    useFrame(() => {
        POND_LANTERNS.forEach(([lantern, strength], index) => { water.uniforms.warm.value[index].z = strength * garden.lanterns[lantern] })
    })
    const { pads, flowers } = useMemo(() => {
        const random = seeded(4)
        const items = []
        const blooms = []
        for (let index = 0; index < 16; index += 1) {
            const a = random() * Math.PI * 2
            const r = 0.35 + random() * 0.55
            const position = [x + Math.cos(a) * r * width * 0.45, 0.045, z + Math.sin(a) * r * depth * 0.42]
            if (Math.abs(position[2] - z) < 1.1) continue
            const s = 0.22 + random() * 0.22
            items.push({ position, rotation: [0, random() * 6, 0], scale: s, color: pick(random, ['#ffffff', '#d8f0c0', '#c0d8a8']) })
            if (random() < 0.4) blooms.push({ position: [position[0], 0.06, position[2]], rotation: [0, random() * 6, 0], scale: 0.8 + random() * 0.5 })
        }
        return { pads: items, flowers: blooms }
    }, [x, z, width, depth])
    const geometries = useMemo(() => {
        const petals = []
        for (let ring = 0; ring < 2; ring += 1) for (let index = 0; index < 7; index += 1) {
            const a = index / 7 * Math.PI * 2 + ring * 0.45
            const petal = new THREE.SphereGeometry(0.06, 8, 6).scale(0.55, 0.35, 1)
            petals.push(part(petal, compose([Math.cos(a) * 0.05 * (1 - ring * 0.4), 0.04 + ring * 0.03, -Math.sin(a) * 0.05 * (1 - ring * 0.4)], [0.9 - ring * 0.4, a + Math.PI / 2, 0]),
                ring ? '#ffe0ec' : '#f08ab0'))
        }
        petals.push(part(new THREE.SphereGeometry(0.025, 8, 6), compose([0, 0.06, 0]), '#ffd040'))
        return {
            pad: new THREE.CircleGeometry(1, 24, 0.3, Math.PI * 2 - 0.3).rotateX(-Math.PI / 2),
            lotus: merge(petals),
        }
    }, [])
    return <group>
        <mesh material={water} position={[x, 0.03, z]} rotation={[-Math.PI / 2, 0, 0]} scale={[width / 2, depth / 2, 1]}>
            <circleGeometry args={[1, 64]} />
        </mesh>
        <Instances geometry={geometries.pad} material={MATERIALS.pad} items={pads} />
        <Instances geometry={geometries.lotus} material={MATERIALS.lotus} items={flowers} />
        <Koi center={[x, z]} radius={[width * 0.3, depth * 0.28]} bounds={[width * 0.4, depth * 0.38]} feed={garden.feed} />
    </group>
}

// Koi circling the pond. Food on the water draws them: they race over, nose
// round it, and drift back to their rounds when it is gone. Each fish eases
// toward where it should be and turns to face the way it is going.
function Koi({ center, radius, bounds, feed }) {
    const fish = useMemo(() => {
        const body = new THREE.SphereGeometry(0.1, 12, 8).scale(1, 0.6, 3)
        const tail = new THREE.ConeGeometry(0.09, 0.2, 4).rotateX(-Math.PI / 2).translate(0, 0, 0.36)
        return { body, tail }
    }, [])
    const colours = useMemo(() => ['#ff7a2a', '#f4f0e8', '#ff9a3a', '#e8532a', '#fff3e0'].map(colour => new THREE.MeshStandardMaterial({ color: colour, roughness: 0.4,
        emissive: colour, emissiveIntensity: 0.08 })), [])
    const refs = useRef([])
    const motion = useMemo(() => colours.map(() => ({ x: 0, z: 0, heading: 0, placed: false })), [colours])
    useFrame(({ clock }, delta) => {
        const dt = Math.min(delta, 0.05)
        const now = clock.elapsedTime
        const age = now - feed.start
        const pull = THREE.MathUtils.smoothstep(age, 0.2, 1.8) * (1 - THREE.MathUtils.smoothstep(age, 7.2, 10.5))
        const follow = 1 - Math.exp(-dt * 5)
        refs.current.forEach((koi, index) => {
            if (!koi) return
            const t = now * (0.25 + index * 0.04) + index * 1.3
            const dir = index % 2 ? 1 : -1
            let x = center[0] + Math.cos(t * dir) * radius[0] * (0.6 + 0.12 * index)
            let z = center[1] + Math.sin(t * dir) * radius[1] * (0.6 + 0.1 * index)
            if (pull > 0) {
                // Milling round the food, each at its own distance so the
                // fish (60 cm long) don't swim through each other.
                const a = index * Math.PI * 0.4 + now * 0.55 * dir
                const r = 0.38 + 0.12 * index
                x = THREE.MathUtils.lerp(x, feed.x + Math.cos(a) * r, pull)
                z = THREE.MathUtils.lerp(z, feed.z + Math.sin(a) * r, pull)
                // Kept inside the water when the food lands near the rim.
                const out = Math.hypot((x - center[0]) / bounds[0], (z - center[1]) / bounds[1])
                if (out > 1) {
                    x = center[0] + (x - center[0]) / out
                    z = center[1] + (z - center[1]) / out
                }
            }
            const fish = motion[index]
            if (!fish.placed) Object.assign(fish, { x, z, placed: true })
            const vx = x - fish.x
            const vz = z - fish.z
            fish.x += vx * follow
            fish.z += vz * follow
            if (Math.hypot(vx, vz) > 0.002) {
                const turn = Math.atan2(-vx, -vz) - fish.heading
                fish.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 7)
            }
            koi.position.set(fish.x, 0.012 * pull, fish.z)
            koi.rotation.y = fish.heading
            koi.children[1].rotation.y = Math.sin(now * (6 + 7 * pull) + index) * 0.4
        })
    })
    return colours.map((material, index) => <group key={index} ref={element => { refs.current[index] = element }}>
        <mesh geometry={fish.body} material={material} />
        <mesh geometry={fish.tail} material={material} />
    </group>)
}

// ------------------------------------------------------------------ bridge

// A taiko-bashi: a red lacquered drum bridge arching over the pond, with
// railings, bronze giboshi on the end posts and a lantern at each end.
function Bridge({ obstacle }) {
    const [cx, , cz] = obstacle.position
    const length = obstacle.size[0] - 0.2
    const geometry = useMemo(() => {
        const red = []
        const planks = []
        const steps = 28
        const rise = 1.25
        const arch = u => 0.18 + rise * Math.sin(Math.PI * u) ** 0.85
        const point = u => [cx - length / 2 + u * length, arch(u)]
        const slope = u => Math.atan2(arch(u + 0.01) - arch(u - 0.01), length * 0.02)
        for (let index = 0; index < steps; index += 1) {
            const u = (index + 0.5) / steps
            const [x, y] = point(u)
            const tilt = slope(u)
            const segment = length / steps / Math.cos(tilt)
            planks.push(part(new THREE.BoxGeometry(segment * 0.94, 0.07, 1.5), compose([x, y, cz], [0, 0, tilt]), '#ffffff'))
            for (const side of [-1, 1]) {
                // Side beams below the deck, and top and middle rails.
                red.push(part(new THREE.BoxGeometry(segment + 0.02, 0.22, 0.1), compose([x, y - 0.12, cz + side * 0.78], [0, 0, tilt]), '#c0341e'))
                red.push(part(new THREE.BoxGeometry(segment + 0.02, 0.07, 0.08), compose([x, y + 0.86, cz + side * 0.74], [0, 0, tilt]), '#c0341e'))
                red.push(part(new THREE.BoxGeometry(segment + 0.02, 0.05, 0.05), compose([x, y + 0.45, cz + side * 0.74], [0, 0, tilt]), '#c0341e'))
            }
        }
        for (let index = 0; index <= 7; index += 1) {
            const u = index / 7 * 0.98 + 0.01
            const [x, y] = point(u)
            for (const side of [-1, 1]) {
                const end = index === 0 || index === 7
                red.push(part(new THREE.BoxGeometry(end ? 0.14 : 0.09, end ? 1.15 : 0.95, end ? 0.14 : 0.09), compose([x, y + (end ? 0.5 : 0.42), cz + side * 0.74]), '#c0341e'))
                if (end) {
                    red.push(part(new THREE.SphereGeometry(0.09, 12, 8), compose([x, y + 1.14, cz + side * 0.74], [0, 0, 0], [1, 1.1, 1]), '#b89040'))
                    red.push(part(new THREE.ConeGeometry(0.05, 0.14, 10), compose([x, y + 1.26, cz + side * 0.74]), '#b89040'))
                }
            }
        }
        // Piers standing in the water.
        for (const u of [0.22, 0.5, 0.78]) {
            const [x, y] = point(u)
            for (const side of [-1, 1]) red.push(part(new THREE.CylinderGeometry(0.08, 0.09, y + 0.3, 10), compose([x, (y - 0.3) / 2, cz + side * 0.6]), '#3a2418'))
        }
        return { red: merge(red), planks: merge(planks), ends: [point(0.005), point(0.995)] }
    }, [cx, cz, length])
    return <group>
        <mesh geometry={geometry.red} material={MATERIALS.lacquer} />
        <mesh geometry={geometry.planks} material={MATERIALS.wood} />
        {geometry.ends.map(([x], index) => <group key={index} position={[x + (index ? -0.1 : 0.1), 0, cz + 1.0]}>
            <mesh material={MATERIALS.wood} position={[0, 0.6, 0]}><boxGeometry args={[0.1, 1.2, 0.1]} /></mesh>
            <mesh material={MATERIALS.iron} position={[0, 1.4, 0]}><boxGeometry args={[0.26, 0.04, 0.26]} /></mesh>
            <mesh material={MATERIALS.shoji} position={[0, 1.27, 0]}><boxGeometry args={[0.22, 0.24, 0.22]} /></mesh>
            <mesh material={MATERIALS.iron} position={[0, 1.15, 0]}><boxGeometry args={[0.26, 0.03, 0.26]} /></mesh>
            <Glow position={[0, 1.27, 0]} color={LANTERN_GLOW} size={2} opacity={0.6} />
        </group>)}
    </group>
}

// ------------------------------------------------------------------- trees

// A gnarled ornamental tree: a curving trunk, arching limbs and a canopy of
// cards. Returns its wood (merged parts) and canopy cards.
function gnarled(random, [x, z], { height, spread, limbs, cards, colours, wood, foliage }) {
    const lean = random() * Math.PI * 2
    const trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(Math.cos(lean) * 0.3, height * 0.35, Math.sin(lean) * 0.3),
        new THREE.Vector3(-Math.cos(lean) * 0.2, height * 0.65, -Math.sin(lean) * 0.15), new THREE.Vector3(Math.cos(lean) * 0.35, height, Math.sin(lean) * 0.2),
    ])
    wood.push(part(new THREE.TubeGeometry(trunkCurve, 24, 0.22, 10), compose([x, 0, z]), '#ffffff'))
    const centres = []
    for (let index = 0; index < limbs; index += 1) {
        const start = trunkCurve.getPoint(0.45 + index * 0.5 / limbs)
        const angle = index * 2.4 + random()
        const end = start.clone().add(new THREE.Vector3(Math.cos(angle) * spread, 0.7 + random() * 0.9, Math.sin(angle) * spread))
        const middle = start.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 0.45, 0))
        wood.push(part(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(start, middle, end), 12, 0.075, 6), compose([x, 0, z]), '#ffffff'))
        centres.push(end)
    }
    centres.push(trunkCurve.getPoint(1).add(new THREE.Vector3(0, 0.4, 0)))
    const lit = new THREE.Color('#ffffff')
    for (let index = 0; index < cards; index += 1) {
        const c = centres[index % centres.length]
        const offset = new THREE.Vector3(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1).normalize().multiplyScalar(Math.cbrt(random()) * spread * 0.62)
        const colour = new THREE.Color(pick(random, colours)).lerp(lit, Math.max(0, offset.y / spread) * 0.25)
        foliage.push({ position: [x + c.x + offset.x, c.y + offset.y * 0.55, z + c.z + offset.z], rotation: [random() * 3, random() * 3, random() * 3],
            scale: 0.8 + random() * 0.7, color: colour })
    }
}

function Trees({ theme, quality }) {
    const { wood, blossom, maple } = useMemo(() => {
        const random = seeded(15)
        const woodParts = []
        const blossomCards = []
        const mapleCards = []
        const many = quality === 'high' ? 1 : 0.55
        const sakura = theme.obstacles[1].position
        gnarled(random, [sakura[0], sakura[2]], { height: 3.7, spread: 2.3, limbs: 6, cards: Math.round(460 * many),
            colours: ['#ffffff', '#ffe8f0', '#f8d0e0'], wood: woodParts, foliage: blossomCards })
        for (const obstacle of theme.obstacles.slice(13, 15)) {
            gnarled(random, [obstacle.position[0], obstacle.position[2]], { height: 3.1, spread: 2.1, limbs: 5, cards: Math.round(380 * many),
                colours: ['#e0302a', '#c81e24', '#f0582a', '#a01820', '#ff7a30'], wood: woodParts, foliage: mapleCards })
        }
        return { wood: merge(woodParts), blossom: blossomCards, maple: mapleCards }
    }, [theme, quality])
    const card = useMemo(() => new THREE.PlaneGeometry(1, 1), [])
    useShaderTime([MATERIALS.blossom, MATERIALS.maple])
    const [sx, , sz] = theme.obstacles[1].position
    return <group>
        <mesh geometry={wood} material={MATERIALS.bark} />
        <Instances geometry={card} material={MATERIALS.blossom} items={blossom} />
        <Instances geometry={card} material={MATERIALS.maple} items={maple} />
        <Particles kind="petal" count={quality === 'high' ? 150 : 60} low={[sx - 3.5, 0.1, sz - 3.5]} high={[sx + 5, 5, sz + 3.5]} size={0.09} speed={0.35}
            color="#f6c3d5" colorB="#ffffff" additive={false} seed={3} />
        {theme.obstacles.slice(13, 15).map(({ position: [x, , z] }, index) => <Particles key={index} kind="petal" count={quality === 'high' ? 40 : 16}
            low={[x - 3, 0.1, z - 3]} high={[x + 3, 4.2, z + 3]} size={0.1} speed={0.3} color="#d8341e" colorB="#ff8a3a" additive={false} seed={31 + index} />)}
    </group>
}

// --------------------------------------------------------- fence & bamboo

function Bamboo({ theme, quality }) {
    const { poles, rails, stalks, leaves, pebbles } = useMemo(() => {
        const random = seeded(61)
        const half = theme.width / 2 + 0.3
        const back = -theme.length - 0.3
        const front = 0.9
        const poleItems = []
        for (let z = front; z > back; z -= 0.15) for (const side of [-1, 1]) poleItems.push({ position: [side * half, 0.95, z], scale: [1, 1.9 + random() * 0.12, 1] })
        for (let x = -half; x < half; x += 0.15) poleItems.push({ position: [x, 0.95, back], scale: [1, 1.9 + random() * 0.12, 1] })
        // The front run, behind the way out.
        for (let x = -half; x < half; x += 0.15) if (Math.abs(x) > 1.6) poleItems.push({ position: [x, 0.95, front], scale: [1, 1.9 + random() * 0.12, 1] })
        // Three rails along each run, lashed to the poles with black cord.
        const railParts = []
        for (const y of [0.35, 1.0, 1.65]) {
            for (const side of [-1, 1]) {
                const run = front - back
                railParts.push(part(new THREE.CylinderGeometry(0.04, 0.04, run, 8).rotateX(Math.PI / 2), compose([side * (half + 0.09), y, (front + back) / 2]), '#ffffff'))
                for (let z = 0; z > back; z -= 1.2) railParts.push(part(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 8).rotateX(Math.PI / 2).rotateY(Math.PI / 2), compose([side * (half + 0.1), y, z]), '#1a1410'))
            }
            railParts.push(part(new THREE.CylinderGeometry(0.04, 0.04, half * 2, 8).rotateZ(Math.PI / 2), compose([0, y, back + 0.09]), '#ffffff'))
            for (const side of [-1, 1]) railParts.push(part(new THREE.CylinderGeometry(0.04, 0.04, half - 1.55, 8).rotateZ(Math.PI / 2), compose([side * (half + 1.55) / 2, y, front - 0.09]), '#ffffff'))
            for (let x = -half; x < half; x += 1.2) railParts.push(part(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 8), compose([x, y, back + 0.1], [Math.PI / 2, 0, 0]), '#1a1410'))
        }
        // A grove of tall bamboo behind the fence.
        const stalkItems = []
        const leafItems = []
        const count = quality === 'high' ? 170 : 80
        const greens = ['#9ab868', '#b8c878', '#88a858', '#c0c080', '#a8b870']
        for (let index = 0; index < count; index += 1) {
            let x
            let z
            const where = random()
            if (where < 0.42) { x = (random() - 0.5) * 36; z = back - 0.6 - random() * 6 } else if (where < 0.58) {
                x = (random() - 0.5) * 36
                z = front + 0.6 + random() * 5
            } else {
                const side = where < 0.79 ? -1 : 1
                x = side * (half + 0.6 + random() * 5)
                z = 5 - random() * 36
            }
            const h = 6 + random() * 5
            const r = 0.05 + random() * 0.05
            const tilt = [(random() - 0.5) * 0.08, 0, (random() - 0.5) * 0.08]
            stalkItems.push({ position: [x, h / 2, z], rotation: tilt, scale: [r / 0.06, h, r / 0.06], color: pick(random, greens) })
            for (let leaf = 0; leaf < (quality === 'high' ? 9 : 5); leaf += 1) {
                const y = h * (0.45 + random() * 0.55)
                const a = random() * Math.PI * 2
                leafItems.push({ position: [x + Math.cos(a) * 0.5 + tilt[2] * y, y, z + Math.sin(a) * 0.5 - tilt[0] * y], rotation: [random() * 3, random() * 3, random() * 3],
                    scale: 1.3 + random() * 0.9, color: pick(random, ['#ffffff', '#d8e8c0', '#b8c8a0']) })
            }
        }
        // A border of dark river stones where the sand meets the fence.
        const pebbleItems = []
        for (let index = 0; index < (quality === 'high' ? 900 : 380); index += 1) {
            const s = 0.05 + random() * 0.07
            const edge = random()
            const position = edge < 0.7
                ? [(random() < 0.5 ? -1 : 1) * (half - 0.25 - random() * 0.45), s * 0.3, 0.3 - random() * (-back)]
                : [(random() - 0.5) * half * 2, s * 0.3, back + 0.25 + random() * 0.45]
            if (position[2] > -1.4 && Math.abs(position[0]) < 2) continue
            pebbleItems.push({ position, rotation: [0, random() * 6, 0], scale: [s * 1.3, s * 0.7, s], color: pick(random, ['#5a5a5e', '#46464c', '#6a6a70', '#3a3a3e']) })
        }
        // Gravel round the pavilion's plinth (not across its steps).
        for (let index = 0; index < (quality === 'high' ? 520 : 240); index += 1) {
            const s = 0.04 + random() * 0.05
            const t = random()
            let position
            if (t < 0.6) position = [(random() < 0.5 ? -1 : 1) * (5.2 + random() * 0.45), s * 0.3, -21.9 - random() * 5.2]
            else if (t < 0.8) position = [(random() - 0.5) * 11, s * 0.3, -26.9 - random() * 0.45]
            else {
                position = [(random() < 0.5 ? -1 : 1) * (1.5 + random() * 3.7), s * 0.3, -21.85 - random() * 0.4]
            }
            pebbleItems.push({ position, rotation: [0, random() * 6, 0], scale: [s * 1.3, s * 0.7, s], color: pick(random, ['#6a6a70', '#58585e', '#7a7a80', '#4a4a50']) })
        }
        return { poles: poleItems, rails: merge(railParts), stalks: stalkItems, leaves: leafItems, pebbles: pebbleItems }
    }, [theme, quality])
    const geometries = useMemo(() => ({
        pole: new THREE.CylinderGeometry(0.06, 0.065, 1, 8),
        stalk: new THREE.CylinderGeometry(0.06, 0.06, 1, 8, 1, true),
        leaf: new THREE.PlaneGeometry(1.2, 1.2),
        pebble: rockGeometry(21, 1, 1, 0.6),
    }), [])
    useShaderTime([MATERIALS.bambooLeaves])
    return <group>
        <Instances geometry={geometries.pole} material={MATERIALS.fence} items={poles} />
        <mesh geometry={rails} material={MATERIALS.rail} />
        <Instances geometry={geometries.stalk} material={MATERIALS.stalk} items={stalks} />
        <Instances geometry={geometries.leaf} material={MATERIALS.bambooLeaves} items={leaves} />
        <Instances geometry={geometries.pebble} material={MATERIALS.pebble} items={pebbles} />
    </group>
}

// ---------------------------------------------------------------- pavilion

// A hipped roof whose ridge runs across and whose eaves sweep up at the
// corners, concave like a temple roof. Tiles run down the slope.
function roofGeometry() {
    const geometry = new THREE.PlaneGeometry(12, 6.4, 48, 24)
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index) / 6
        const z = position.getY(index) / 3.2
        const hip = Math.max(0, Math.abs(x) - 0.4) / 0.6
        const ridge = 1 - Math.max(hip, Math.abs(z))
        const corner = Math.pow(Math.abs(x) * Math.abs(z), 3) * 0.8
        position.setZ(index, Math.pow(Math.max(ridge, 0), 1.5) * 2.0 + corner + (1 - Math.abs(z)) * 0.05)
    }
    geometry.rotateX(-Math.PI / 2)
    geometry.computeVertexNormals()
    return geometry
}

function Pavilion({ screen, photo, portal }) {
    const { frame, roof, stone } = useMemo(() => {
        const parts = []
        const stoneParts = []
        const posts = [[-4.5, -26.2], [-1.5, -26.2], [1.5, -26.2], [4.5, -26.2], [-4.5, -22.6], [4.5, -22.6]]
        for (const [x, z] of posts) {
            parts.push(part(new THREE.CylinderGeometry(0.15, 0.16, ROOF_Y - 0.45, 12), compose([x, 0.45 + (ROOF_Y - 0.45) / 2, z]), '#7a3020'))
            parts.push(part(new THREE.BoxGeometry(0.42, 0.22, 0.42), compose([x, ROOF_Y - 0.25, z]), '#5a2418'))
            stoneParts.push(part(new THREE.CylinderGeometry(0.24, 0.3, 0.3, 8), compose([x, 0.55, z]), '#d0ccc4'))
        }
        // Beams: the front one above the photo, back and sides lower.
        parts.push(part(new THREE.BoxGeometry(9.5, 0.26, 0.24), compose([0, ROOF_Y - 0.03, -22.6]), '#5a2418'))
        parts.push(part(new THREE.BoxGeometry(9.5, 0.26, 0.24), compose([0, ROOF_Y - 0.03, -26.2]), '#5a2418'))
        parts.push(part(new THREE.BoxGeometry(9.5, 0.16, 0.16), compose([0, 4.2, -26.2]), '#5a2418'))
        for (const side of [-1, 1]) {
            parts.push(part(new THREE.BoxGeometry(0.24, 0.26, 3.8), compose([side * 4.5, ROOF_Y - 0.03, -24.4]), '#5a2418'))
            parts.push(part(new THREE.BoxGeometry(0.16, 0.16, 3.6), compose([side * 4.5, 4.2, -24.4]), '#5a2418'))
        }
        // Rafter ends under the eaves, front and back.
        for (let x = -5.6; x <= 5.6; x += 0.32) for (const [z, dir] of [[-21.7, 1], [-27.3, -1]]) {
            parts.push(part(new THREE.BoxGeometry(0.08, 0.1, 1.4), compose([x, ROOF_Y + 0.08, z - dir * 0.3], [dir * -0.18, 0, 0]), '#4a2014'))
        }
        // Fascia along the eaves.
        for (const z of [-21.32, -27.68]) parts.push(part(new THREE.BoxGeometry(12, 0.16, 0.08), compose([0, ROOF_Y + 0.1, z]), '#3a1810'))
        // Stone plinth and steps.
        stoneParts.push(part(new THREE.BoxGeometry(10.2, 0.32, 4.6), compose([0, 0.16, -24.5]), '#c8c4bc', mossTop(0.15)))
        stoneParts.push(part(new THREE.BoxGeometry(2.6, 0.14, 0.4), compose([0, 0.07, -22.0]), '#d0ccc4'))
        stoneParts.push(part(new THREE.BoxGeometry(2.6, 0.28, 0.32), compose([0, 0.14, -22.3]), '#d0ccc4'))
        return { frame: merge(parts), roof: roofGeometry(), stone: merge(stoneParts) }
    }, [])
    // Ridge cap with onigawara at the ends.
    const ridge = useMemo(() => {
        const tile = [new THREE.BoxGeometry(5.2, 0.24, 0.34).translate(0, ROOF_Y + 2.12, -24.5)]
        for (const side of [-1, 1]) {
            tile.push(new THREE.BoxGeometry(0.3, 0.55, 0.42).translate(side * 2.7, ROOF_Y + 2.25, -24.5))
            tile.push(new THREE.CylinderGeometry(0.08, 0.12, 0.4, 8).rotateZ(side * -0.6).translate(side * 2.9, ROOF_Y + 2.5, -24.5))
        }
        return mergeGeometries(tile.map(item => item.toNonIndexed()), false)
    }, [])
    const [x, y, z] = screen.position
    const { width, height } = screen
    const bars = useMemo(() => {
        // Kumiko lattice round the photo.
        const items = []
        const outerW = width + 1.4
        const outerH = height + 1.2
        for (let i = 0; i <= 8; i += 1) {
            const xx = -outerW / 2 + (i / 8) * outerW
            if (Math.abs(xx) > width / 2 + 0.05) items.push({ position: [xx, 0, 0.03], scale: [1, outerH, 1] })
        }
        for (let j = 0; j <= 6; j += 1) {
            const yy = -outerH / 2 + (j / 6) * outerH
            if (Math.abs(yy) > height / 2 + 0.05) items.push({ position: [0, yy, 0.03], rotation: [0, 0, Math.PI / 2], scale: [1, outerW, 1] })
        }
        return items
    }, [width, height])
    const bar = useMemo(() => new THREE.BoxGeometry(0.04, 1, 0.04), [])
    const lantern = useMemo(() => {
        const points = []
        for (let index = 0; index <= 16; index += 1) {
            const t = index / 16
            points.push(new THREE.Vector2(0.06 + Math.sin(Math.PI * t) * 0.28, (t - 0.5) * 0.8))
        }
        return new THREE.LatheGeometry(points, 24)
    }, [])
    const dark = MATERIALS.iron
    return <group>
        <mesh geometry={stone} material={MATERIALS.stone} />
        <mesh material={MATERIALS.deck} position={[0, 0.39, -24.5]}><boxGeometry args={[9.6, 0.14, 4.2]} /></mesh>
        <mesh geometry={frame} material={MATERIALS.lacquer} />
        <mesh geometry={roof} material={MATERIALS.tiles} position={[0, ROOF_Y + 0.15, -24.5]} />
        <mesh geometry={roof} position={[0, ROOF_Y + 0.02, -24.5]}><meshStandardMaterial color="#2a1a12" roughness={0.9} side={THREE.DoubleSide} /></mesh>
        <mesh geometry={ridge} material={MATERIALS.tiles} />
        {/* Glowing shoji along the back and sides. */}
        <mesh material={MATERIALS.shoji} position={[0, 2.3, -26.12]}><planeGeometry args={[8.8, 3.7]} /></mesh>
        {[-1, 1].map(side => <mesh key={side} material={MATERIALS.shoji} position={[side * 4.42, 2.3, -24.4]} rotation={[0, -side * Math.PI / 2, 0]}>
            <planeGeometry args={[3.4, 3.7]} />
        </mesh>)}
        {/* The photo on a shoji screen: paper glowing round it, lattice over it. */}
        <group position={[x, y, z]}>
            <mesh material={MATERIALS.shoji} position={[0, 0, -0.04]}><planeGeometry args={[width + 1.4, height + 1.2]} /></mesh>
            <PhotoScreen photo={photo} width={width} height={height} portal={portal} effect={{ brightness: 1.0, vignette: 0.08 }} />
            <Instances geometry={bar} material={dark} items={bars} />
            <mesh material={dark} position={[0, 0, -0.06]}><boxGeometry args={[width + 1.6, height + 1.4, 0.06]} /></mesh>
            <Glow position={[0, 0, -0.5]} color="#ffd9a0" size={Math.max(width, height) * 2.2} opacity={0.22} />
        </group>
        {/* Chochin hanging from the eaves, outside the photo's frame. */}
        {[[-4.8, -22.2], [4.8, -22.2], [-4.8, -26.6], [4.8, -26.6]].map(([px, pz]) => <group key={`${px},${pz}`} position={[px, 3.7, pz]}>
            <mesh material={dark} position={[0, 0.95, 0]}><cylinderGeometry args={[0.01, 0.01, 1.1, 4]} /></mesh>
            <mesh geometry={lantern} material={MATERIALS.chochin} />
            <mesh material={dark} position={[0, 0.42, 0]}><cylinderGeometry args={[0.1, 0.1, 0.06, 12]} /></mesh>
            <mesh material={dark} position={[0, -0.42, 0]}><cylinderGeometry args={[0.1, 0.1, 0.06, 12]} /></mesh>
            <Glow color="#ff7a4a" size={2.6} opacity={0.65} />
            <Glow color="#ff8a4a" size={7} opacity={0.1} softness={2.4} />
        </group>)}
    </group>
}

// ------------------------------------------------------------- set pieces

// Clipped azaleas: dense little leaves with clusters of blossom.
const azaleaTexture = () => paintedTexture('zen-azalea', 512, (context, size, random) => {
    context.fillStyle = '#24381a'
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 5200; index += 1) {
        const x = random() * size
        const y = random() * size
        context.save()
        context.translate(x, y)
        context.rotate(random() * Math.PI * 2)
        context.fillStyle = pick(random, ['#2e4a20', '#3a5a28', '#466a30', '#203414', '#52763a'])
        context.beginPath(); context.ellipse(0, 0, 5 + random() * 3, 2.2 + random(), 0, 0, Math.PI * 2); context.fill()
        context.restore()
    }
    for (let cluster = 0; cluster < 70; cluster += 1) {
        const cx = random() * size
        const cy = random() * size
        const colour = pick(random, ['#e8508a', '#f07aa8', '#d8306a', '#f8c0d8'])
        for (let bloom = 0; bloom < 6; bloom += 1) {
            const x = cx + (random() - 0.5) * 22
            const y = cy + (random() - 0.5) * 22
            context.fillStyle = colour
            for (let petal = 0; petal < 5; petal += 1) {
                const a = petal / 5 * Math.PI * 2
                context.beginPath(); context.arc(x + Math.cos(a) * 3.2, y + Math.sin(a) * 3.2, 3, 0, Math.PI * 2); context.fill()
            }
        }
    }
})

function Azaleas({ theme }) {
    const geometry = useMemo(() => {
        const parts = theme.obstacles.slice(16, 22).map(({ position: [x, , z] }, index) =>
            part(rockGeometry(200 + index, 1, 3, 0.95), compose([x, 0.3, z], [0, index * 1.3, 0], [0.72, 0.62, 0.6]), index % 2 ? '#ffffff' : '#e8ece0'))
        return parts.length ? merge(parts) : null
    }, [theme])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ map: azaleaTexture(), ...reliefMaps(azaleaTexture(), { strength: 3.5, roughness: [0.95, 0.75] }),
        vertexColors: true }), [])
    return geometry && <mesh geometry={geometry} material={material} />
}

// A roofed wooden gate in the front fence, behind the way out.
function Gate() {
    const z = 0.9
    const frame = useMemo(() => {
        const parts = []
        for (const side of [-1, 1]) {
            parts.push(part(new THREE.BoxGeometry(0.18, 2.7, 0.18), compose([side * 1.5, 1.35, z]), '#4a2014'))
            parts.push(part(new THREE.CylinderGeometry(0.16, 0.2, 0.2, 8), compose([side * 1.5, 0.1, z]), '#9a968e'))
        }
        parts.push(part(new THREE.BoxGeometry(3.6, 0.2, 0.22), compose([0, 2.5, z]), '#4a2014'))
        parts.push(part(new THREE.BoxGeometry(3.2, 0.12, 0.16), compose([0, 2.12, z]), '#4a2014'))
        // Two closed doors of vertical boards with cross battens.
        for (const side of [-1, 1]) {
            for (let board = 0; board < 6; board += 1) {
                parts.push(part(new THREE.BoxGeometry(0.22, 1.95, 0.05), compose([side * (0.13 + board * 0.23), 1.03, z], [0, 0, 0]), board % 2 ? '#a07a5c' : '#946e52'))
            }
            for (const y of [0.45, 1.6]) parts.push(part(new THREE.BoxGeometry(1.35, 0.1, 0.05), compose([side * 0.72, y, z - 0.05]), '#6a4a34'))
        }
        return merge(parts)
    }, [])
    return <group>
        <mesh geometry={frame} material={MATERIALS.lacquer} />
        {[-1, 1].map(side => <mesh key={side} material={MATERIALS.tiles} position={[0, 2.82, z + side * 0.36]} rotation={[-Math.PI / 2 + side * 0.62, 0, 0]}>
            <planeGeometry args={[4.2, 0.95]} />
        </mesh>)}
        <mesh material={MATERIALS.tiles} position={[0, 3.12, z]}><boxGeometry args={[4.0, 0.14, 0.18]} /></mesh>
    </group>
}

// Shishi-odoshi: a bamboo rocker that slowly fills from a spout, tips to
// empty, and swings back to knock on its stone (with that hollow knock, in
// time with the strike, and a little rebound off the stone).
const SHISHI_CYCLE = 6
// The moment in the cycle the swing back first reaches the stone:
// 0.87 + (pi / 2) / 60, where |cos| below first touches zero.
const SHISHI_KNOCK = 0.87 + Math.PI / 120
const SHISHI_POUR = 0.84

function ShishiOdoshi({ obstacle, active }) {
    const [x, , z] = obstacle.position
    const rocker = useRef(null)
    const last = useRef(null)
    const stone = useMemo(() => rockGeometry(222, 1, 2, 0.6), [])
    useFrame(({ clock }) => {
        if (!rocker.current) return
        const now = clock.elapsedTime
        const p = (now % SHISHI_CYCLE) / SHISHI_CYCLE
        let angle
        if (p < 0.82) angle = 0.32 - 0.26 * (p / 0.82) ** 2
        else if (p < 0.87) angle = THREE.MathUtils.lerp(0.06, -0.5, THREE.MathUtils.smoothstep(p, 0.82, 0.87))
        else angle = 0.32 - 0.82 * Math.exp(-(p - 0.87) * 40) * Math.abs(Math.cos((p - 0.87) * 60))
        rocker.current.rotation.x = angle
        // Sounds on the frame that crosses each moment (none after a long
        // gap, such as coming back to the room).
        const previous = last.current
        last.current = now
        if (!active || previous === null || now - previous > 0.5) return
        const cycle = Math.floor(now / SHISHI_CYCLE) * SHISHI_CYCLE
        const at = moment => previous < cycle + moment * SHISHI_CYCLE && now >= cycle + moment * SHISHI_CYCLE
        if (at(SHISHI_POUR)) playMuseumSound('splash', { at: [x, 0.3, z - 0.4], volume: 0.16, reach: 10 })
        if (at(SHISHI_KNOCK)) playMuseumSound('bamboo', { at: [x, 0.3, z + 0.5], volume: 1, reach: 22, wet: 0.5 })
    })
    return <group position={[x, 0, z]}>
        <mesh geometry={stone} material={MATERIALS.pebble} position={[0, 0.02, 0.5]} scale={[0.22, 0.4, 0.2]} />
        {[-1, 1].map(side => <mesh key={side} material={MATERIALS.fence} position={[side * 0.12, 0.27, 0]}><cylinderGeometry args={[0.035, 0.035, 0.54, 8]} /></mesh>)}
        <mesh material={MATERIALS.fence} position={[0, 0.46, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.012, 0.012, 0.3, 6]} /></mesh>
        <group ref={rocker} position={[0, 0.46, 0]}>
            <mesh material={MATERIALS.fence} position={[0, 0, 0.08]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.045, 0.045, 0.9, 10]} /></mesh>
        </group>
        <mesh material={MATERIALS.fence} position={[0, 0.55, -0.62]}><cylinderGeometry args={[0.05, 0.05, 1.1, 10]} /></mesh>
        <mesh material={MATERIALS.fence} position={[0, 0.98, -0.48]} rotation={[Math.PI / 2 - 0.25, 0, 0]}><cylinderGeometry args={[0.025, 0.025, 0.3, 8]} /></mesh>
        <mesh position={[0, 0.78, -0.37]}><cylinderGeometry args={[0.006, 0.009, 0.32, 6]} />
            <meshBasicMaterial color="#cfe0ff" transparent opacity={0.5} depthWrite={false} /></mesh>
    </group>
}

// ------------------------------------------------------------------- theme

// The garden's shared, mutable state: how lit each stone lantern is, where
// the koi were last fed, and rings on the pond (x, z, start time, strength).
function createGarden() {
    const drops = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -100, 0))
    let next = 0
    return {
        lanterns: [1, 1, 1, 1],
        // How much the lanterns carry the garden (low by day) and the breeze, from ZenLife.
        lampLevel: 1,
        breeze: 0,
        water: null,
        feed: { x: 0, z: 0, start: -100 },
        drops,
        drop(x, z, start, strength) {
            drops[next].set(x, z, start, strength)
            next = (next + 1) % drops.length
        },
    }
}

// What ZenLife restyles by the time of day and stirs in a breeze.
const PAPER = { get shoji() { return MATERIALS.shoji }, get chochin() { return MATERIALS.chochin } }
const SWAYING = () => [MATERIALS.blossom, MATERIALS.maple, MATERIALS.bambooLeaves]

export default function ZenTheme({ world, theme, photo, quality, visible }) {
    const obstacles = theme.obstacles
    const season = useSeason()
    const swaying = useMemo(() => SWAYING(), [])
    const skyRef = useRef(null)
    const glowsRef = useRef(null)
    const firefliesRef = useRef(null)
    useLayoutEffect(() => { MATERIALS.moss.color.set(season.snow ? '#e4e8e4' : '#c4d4ac') }, [season])
    const pond = obstacles[0]
    const garden = useMemo(() => createGarden(), [])
    const lanterns = useMemo(() => obstacles.slice(2, 6), [obstacles])
    const sand = useMemo(() => {
        const rings = [
            ...[6, 7, 15].filter(index => obstacles[index]).map(index => {
                const { position: [x, , z], size: [w, , d] } = obstacles[index]
                return [x, z, w * 0.62 + 0.25, d * 0.62 + 0.25]
            }),
            [pond.position[0], pond.position[2], pond.size[0] * 0.52 + 0.4, pond.size[2] * 0.52 + 0.4],
            ...obstacles.slice(2, 6).map(({ position: [x, , z] }) => [x, z, 0.7, 0.7]),
            ...(obstacles[12] ? [[obstacles[12].position[0], obstacles[12].position[2], 1.1, 1.0]] : []),
            ...obstacles.slice(13, 15).map(({ position: [x, , z] }) => [x, z, 0.6, 0.6]),
            ...obstacles.slice(16, 22).map(({ position: [x, , z] }) => [x, z, 0.75, 0.65]),
        ]
        return sandMaterial(rings)
    }, [obstacles, pond])
    const earth = useMemo(() => new THREE.MeshStandardMaterial({ map: earthTexture(), roughness: 1 }), [])
    return <group>
        <group ref={skyRef}><SkyDome top={SKY.top} bottom={SKY.bottom} horizon={SKY.horizon} stars={0.6} moon={SKY.moon} /></group>
        <mesh material={sand} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -14]}><planeGeometry args={[theme.width + 1, theme.length + 1]} /></mesh>
        <mesh material={earth} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, -14]}><planeGeometry args={[300, 300]} /></mesh>
        <Stones theme={theme} winter={season.snow} />
        <ZenLanterns lanterns={lanterns} scope={world} active={visible} garden={garden} />
        {obstacles[12] && <Tsukubai obstacle={obstacles[12]} active={visible} />}
        {obstacles[22] && <ShishiOdoshi obstacle={obstacles[22]} active={visible} />}
        <Azaleas theme={theme} />
        <Gate />
        <mesh material={MATERIALS.pebble} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, -1.25]}><planeGeometry args={[4.1, 2.75]} /></mesh>
        <Pond obstacle={pond} garden={garden} />
        <KoiFood pond={pond} scope={world} active={visible} garden={garden} />
        <group ref={glowsRef}>
            {obstacles[11] && <Bridge obstacle={obstacles[11]} />}
            <Pavilion screen={world.screen} photo={photo} portal={world.print} />
        </group>
        <Trees theme={theme} quality={quality} />
        <Bamboo theme={theme} quality={quality} />
        {/* The moon's halo low in the sky, and a breath of mist over the pond. */}
        <Glow position={[pond.position[0], 0.5, pond.position[2]]} color="#8aa0d8" size={9} opacity={0.08} softness={2.5} />
        <group ref={firefliesRef}>
            <Particles kind="firefly" count={quality === 'high' ? 60 : 30} low={[-11, 0.3, -27]} high={[11, 2.5, -3]} size={0.1} speed={0.5} color="#ffe08a" seed={13} />
        </group>
        <Particles kind="dust" count={quality === 'high' ? 160 : 60} low={[-11, 0.3, -27]} high={[11, 5, -3]} size={0.025} speed={0.2}
            color="#c8d4ff" opacity={0.45} seed={14} />
        <ZenLife world={world} visible={visible} quality={quality} garden={garden} paper={PAPER} swaying={swaying} skyRef={skyRef} glowsRef={glowsRef}
            firefliesRef={firefliesRef} />
    </group>
}
