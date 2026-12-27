import { earlyEffect } from './museumOneEffect'
import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'
import { MUSEUM_VAULT } from '../../utils/museumLayout'

// A stained glass fanlight under the vault at the far end of the hall: a sun
// rising behind a camera's iris. By day the sky outside lights it and throws
// its colours down on the carpet; after dark lamps behind it keep it glowing.

const SILL = 6.44
const CENTRE = MUSEUM_VAULT.centerY
const RADIUS = MUSEUM_VAULT.radius - 0.42
const HALF = Math.sqrt(RADIUS ** 2 - (SILL - CENTRE) ** 2)
const HIGH = CENTRE + RADIUS - SILL
const LIP = 0.17

const outline = grow => {
    const radius = RADIUS + grow
    const half = Math.acos((SILL - grow - CENTRE) / radius)
    return Array.from({ length: 41 }, (_, step) => {
        const angle = Math.PI / 2 + half * (1 - step / 20)
        return [Math.cos(angle) * radius, CENTRE + Math.sin(angle) * radius]
    })
}

const GLASS = (() => {
    const geometry = new THREE.ShapeGeometry(new THREE.Shape(outline(0).map(point => new THREE.Vector2(...point))))
    const [at, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
    for (let index = 0; index < at.count; index += 1) uv.setXY(index, at.getX(index) / HALF / 2 + 0.5, (at.getY(index) - SILL) / HIGH)
    return geometry
})()
const STONE = (() => {
    const shape = new THREE.Shape(outline(LIP).map(point => new THREE.Vector2(...point)))
    shape.holes.push(new THREE.Path(outline(0).map(point => new THREE.Vector2(...point))))
    const frame = new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.03, bevelSegments: 2, curveSegments: 1 })
    const sill = new THREE.BoxGeometry(HALF * 2 + 0.7, 0.09, 0.2).toNonIndexed().translate(0, SILL - LIP + 0.02, 0.09)
    return mergeGeometries([frame, sill])
})()
// A moulded plinth along the foot of the end wall.
const PLINTH = mergeGeometries([[0.3, 0.15, 0.1], [0.05, 0.315, 0.075], [0.09, 0.045, 0.13]].map(([high, y, deep]) => new THREE.BoxGeometry(9.26, high, deep).translate(0, y, deep / 2)))
const PLINTH_MATERIAL = applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#8d7c64', roughness: 0.74 }), 'plaster')
const STONE_MATERIAL = applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#c4b69f', roughness: 0.74 }), 'plaster')

// Sheets of light falling from the glass to the floor, one behind another.
const REACH = 7.5
const BEAMS = mergeGeometries(Array.from({ length: 4 }, (_, sheet) => {
    const plane = new THREE.PlaneGeometry(1, 1, 24, 6)
    const [at, uv] = [plane.getAttribute('position'), plane.getAttribute('uv')]
    const from = (sheet + 0.6) / 4
    for (let index = 0; index < at.count; index += 1) {
        const [u, down] = [uv.getX(index), 1 - uv.getY(index)]
        const wide = HALF * Math.sqrt(Math.max(0, 1 - from * 0.82))
        at.setXYZ(index, (u - 0.5) * 2 * wide * (1 - 0.14 * down), (SILL + from * HIGH) * (1 - down) + 0.05, 0.12 + down * (REACH - 1.4 + from * 1.6))
        uv.setXY(index, 0.5 + (u - 0.5) * wide / HALF, down * 0.98 + 0.01)
    }
    plane.setAttribute('sheet', new THREE.Float32BufferAttribute(new Float32Array(at.count).fill(from), 1))
    return plane
}))
const POOL = new THREE.PlaneGeometry(HALF * 1.72, 3.6).rotateX(-Math.PI / 2).translate(0, 0.045, REACH - 0.9)

function paintGlass() {
    const canvas = document.createElement('canvas')
    canvas.width = 2048
    canvas.height = 420
    const context = canvas.getContext('2d')
    const scale = canvas.width / (HALF * 2)
    let seed = 77
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
    const point = (angle, r) => [canvas.width / 2 + Math.cos(angle) * r * scale, canvas.height + 6 - Math.sin(angle) * r * scale]
    const lead = '#0b0907'
    context.fillStyle = '#132a52'
    context.fillRect(0, 0, canvas.width, canvas.height)
    // A pane between two angles and two radii, each a slightly different melt of its colour.
    const pane = (a0, a1, r0, r1, colour, width = 5) => {
        const tone = new THREE.Color(colour).offsetHSL((random() - 0.5) * 0.03, (random() - 0.5) * 0.12, (random() - 0.5) * 0.11)
        context.beginPath()
        for (let step = 0; step <= 6; step += 1) context[step ? 'lineTo' : 'moveTo'](...point(a0 + (a1 - a0) * step / 6, r1))
        for (let step = 6; step >= 0; step -= 1) context.lineTo(...point(a0 + (a1 - a0) * step / 6, r0))
        context.closePath()
        const [x, y] = point((a0 + a1) / 2, (r0 + r1) / 2)
        const melt = context.createRadialGradient(x, y, 4, x, y, Math.max(24, (r1 - r0) * scale * 0.75))
        melt.addColorStop(0, `#${tone.clone().offsetHSL(0, 0, 0.09).getHexString()}`)
        melt.addColorStop(1, `#${tone.clone().offsetHSL(0, 0.04, -0.09).getHexString()}`)
        context.fillStyle = melt
        context.fill()
        context.strokeStyle = lead
        context.lineWidth = width
        context.stroke()
    }
    const rays = 26
    const step = Math.PI / rays
    for (let ray = 0; ray < rays; ray += 1) {
        const [a, b] = [ray * step, (ray + 1) * step]
        const hot = ray % 2
        pane(a, b, 0.72, 1.06, hot ? '#ffd45c' : '#ff9a2e')
        pane(a, b, 1.06, 1.62, hot ? '#ffb02e' : '#e8501c')
        pane(a, b, 1.62, 2.2, hot ? '#f0662a' : '#b8203a')
        pane(a, (a + b) / 2, 2.2, 2.85, hot ? '#d8344c' : '#6a2f8c')
        pane((a + b) / 2, b, 2.2, 2.85, hot ? '#8a2f7c' : '#2f58b0')
        for (const [from, to, low, high] of [[a, (a + b) / 2, 2.85, 3.45], [(a + b) / 2, b, 2.85, 3.45], [a, (a + b) / 2, 3.45, 4.6], [(a + b) / 2, b, 3.45, 4.6]]) pane(from, to, low, high, random() < 0.5 ? '#1f4fae' : random() < 0.5 ? '#17807c' : '#2a78c8')
    }
    // The iris, half risen: seven blades about its bright middle.
    context.fillStyle = '#fff3c4'
    context.beginPath(); context.arc(...point(0, 0), 0.72 * scale, 0, Math.PI * 2); context.fill()
    for (let blade = 0; blade < 14; blade += 1) {
        const turn = blade / 14 * Math.PI * 2
        context.beginPath()
        context.moveTo(...point(turn, 0.72))
        for (let bend = 1; bend <= 5; bend += 1) context.lineTo(...point(turn + bend / 5 * 0.449, 0.72))
        context.lineTo(...point(turn + 1.15, 0.27))
        context.closePath()
        context.fillStyle = blade % 2 ? '#2f8f86' : '#1c5f74'
        context.fill()
        context.strokeStyle = lead
        context.lineWidth = 5
        context.stroke()
    }
    // Stars set in the blue, and a beaded border.
    for (const [x, y, r] of [[0.13, 0.62, 30], [0.23, 0.26, 24], [0.34, 0.13, 18], [0.66, 0.13, 18], [0.77, 0.26, 24], [0.87, 0.62, 30]]) {
        context.beginPath()
        for (let tip = 0; tip < 16; tip += 1) context[tip ? 'lineTo' : 'moveTo'](x * canvas.width + Math.cos(tip * Math.PI / 8) * r * (tip % 2 ? 0.4 : 1), y * canvas.height + Math.sin(tip * Math.PI / 8) * r * (tip % 2 ? 0.4 : 1))
        context.closePath()
        context.fillStyle = '#fff0a8'
        context.fill()
        context.lineWidth = 4
        context.stroke()
    }
    const texture = new THREE.CanvasTexture(canvas)
    texture.anisotropy = 8
    return texture
}

const LIGHT = /* glsl */`
    uniform sampler2D glass;
    uniform vec4 skyLight; uniform vec4 skyWeather; uniform vec3 skyHorizon; uniform float lampGain; uniform float museumAmbientTime;
    // The daylight on the far side (its colour, and how much), with clouds going over.
    vec3 outside() {
        float day = smoothstep(0.02, 0.7, skyLight.x) * (1.0 - 0.35 * max(skyWeather.x, skyWeather.z));
        return mix(vec3(1.0), skyHorizon * 1.15, 0.5) * day * (0.9 + 0.1 * sin(museumAmbientTime * 0.21) * sin(museumAmbientTime * 0.13));
    }`
const shared = () => ({ glass: { value: null }, skyLight: MUSEUM_SKY_UNIFORMS.skyLight, skyWeather: MUSEUM_SKY_UNIFORMS.skyWeather, skyHorizon: MUSEUM_SKY_UNIFORMS.skyHorizon,
    lampGain: MUSEUM_SKY_UNIFORMS.lampGain, museumAmbientTime: MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime })
const GLASS_MATERIAL = earlyEffect(new THREE.ShaderMaterial({
    uniforms: shared(),
    vertexShader: 'varying vec2 vUv; varying vec3 vAt; void main() { vUv = uv; vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; gl_Position = projectionMatrix * viewMatrix * at; }',
    fragmentShader: `${LIGHT}
    varying vec2 vUv; varying vec3 vAt;
    void main() {
        vec3 pane = texture2D(glass, vUv).rgb;
        // Old glass is never flat: it swims as you walk, and a glint runs across it.
        vec2 way = normalize(vAt - cameraPosition).xy;
        float swim = 0.9 + 0.16 * sin(vUv.x * 61.0 + way.x * 40.0 + 2.0 * sin(vUv.y * 23.0)) * sin(vUv.y * 31.0 + way.y * 30.0);
        float lamps = lampGain * (0.55 + 0.6 * exp(-pow(length((vUv - vec2(0.5, 0.1)) * vec2(2.6, 1.0)), 2.0) * 1.3));
        vec3 behind = outside() * 1.35 + vec3(1.0, 0.86, 0.66) * lamps * mix(1.0, 0.45, smoothstep(0.0, 0.6, skyLight.x));
        float glint = exp(-pow((fract(vUv.x * 0.5 + vUv.y * 0.1 - museumAmbientTime * 0.035) - 0.5) * 26.0, 2.0));
        gl_FragColor = vec4(pane * behind * swim + pane * glint * 0.35, 1.0);
    }`,
}))
const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }
const BEAM_MATERIAL = earlyEffect(new THREE.ShaderMaterial({
    ...additive, uniforms: shared(),
    vertexShader: 'attribute float sheet; varying vec2 vUv; varying float vSheet; void main() { vUv = uv; vSheet = sheet; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `${LIGHT}
    varying vec2 vUv; varying float vSheet;
    void main() {
        // The glass seen as broad washes of colour, however near you stand: never as stripes.
        vec3 tint = textureLod(glass, vec2(vUv.x, vSheet * 0.8 + 0.05), 6.0).rgb;
        float bars = 0.94 + 0.06 * sin(vUv.x * 9.0 + vSheet * 9.0 + 0.6 * sin(museumAmbientTime * 0.17 + vSheet * 4.0));
        float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(0.0, 0.12, 1.0 - vUv.x);
        float fade = (1.0 - vUv.y * 0.72) * smoothstep(0.0, 0.05, vUv.y) * smoothstep(0.0, 0.12, 1.0 - vUv.y);
        gl_FragColor = vec4(tint * (outside() * 0.115 + vec3(0.05, 0.04, 0.03) * lampGain) * bars * edge * fade, 1.0);
    }`,
}))
const POOL_MATERIAL = earlyEffect(new THREE.ShaderMaterial({
    ...additive, uniforms: shared(),
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `${LIGHT}
    varying vec2 vUv;
    void main() {
        vec3 tint = texture2D(glass, vec2(vUv.x, 1.0 - vUv.y), 2.4).rgb;
        vec2 p = (vUv - vec2(0.5, 1.0)) * vec2(2.0, 1.0);
        float inside = (1.0 - smoothstep(0.72, 1.0, length(p))) * smoothstep(0.0, 0.1, 1.0 - vUv.y);
        gl_FragColor = vec4(tint * tint * (outside() * 0.95 + vec3(0.16, 0.13, 0.10) * lampGain) * inside, 1.0);
    }`,
}))

// Painted once, for the hall and the ends of every album wing.
let painted = null
function useGlass() {
    useMemo(() => {
        painted ??= paintGlass()
        for (const material of [GLASS_MATERIAL, BEAM_MATERIAL, POOL_MATERIAL, DUST_MATERIAL]) material.uniforms.glass.value = painted
    }, [])
}

// Dust turning over in the coloured light.
const DUST = (() => {
    const count = 150
    const [at, seed] = [new Float32Array(count * 3), new Float32Array(count)]
    for (let index = 0; index < count; index += 1) {
        const [u, down, lift] = [(index * 0.61803) % 1, (index * 0.41421) % 1, (index * 0.73205) % 1]
        at.set([(u - 0.5) * 2 * HALF * 0.86, (SILL + lift * HIGH) * (1 - down) + 0.1, 0.3 + down * (REACH - 1.2)], index * 3)
        seed[index] = (index * 0.3247) % 1
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(at, 3))
    geometry.setAttribute('seed', new THREE.BufferAttribute(seed, 1))
    geometry.computeBoundingSphere()
    return geometry
})()
const DUST_MATERIAL = earlyEffect(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: shared(),
    vertexShader: `attribute float seed; uniform float museumAmbientTime; varying float vU; varying float vGlint;
    void main() {
        float t = museumAmbientTime * (0.05 + 0.05 * seed) + seed * 40.0;
        vec3 at = position + vec3(0.35 * sin(t * 1.7 + seed * 9.0), 0.30 * sin(t * 1.1 + seed * 21.0), 0.35 * cos(t * 1.3 + seed * 5.0));
        vU = position.x / ${(HALF * 2).toFixed(2)} + 0.5;
        vGlint = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(museumAmbientTime * (0.7 + seed) + seed * 60.0), 3.0);
        vec4 view = modelViewMatrix * vec4(at, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp((18.0 + 20.0 * seed) / max(1.0, -view.z), 1.5, 6.0);
        vGlint *= 1.0 - smoothstep(10.0, 26.0, -view.z);
    }`,
    fragmentShader: `${LIGHT}
    varying float vU; varying float vGlint;
    void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(mix(vec3(1.0), texture2D(glass, vec2(vU, 0.4), 4.0).rgb, 0.6) * (outside() + vec3(0.16) * lampGain) * vGlint * (1.0 - smoothstep(0.2, 1.0, d)) * 0.8, 1.0);
    }`,
}), 'points')

// The same sun, half a window's width, over the way out of an album wing; its
// colours fall on the floor in front.
const LUNETTE = 1.28
const HALF_ROUND = (() => {
    const ring = (radius, steps = 28) => Array.from({ length: steps + 1 }, (_, step) => new THREE.Vector2(Math.cos(step / steps * Math.PI) * radius, Math.sin(step / steps * Math.PI) * radius))
    const pane = new THREE.ShapeGeometry(new THREE.Shape(ring(LUNETTE)))
    const [at, uv] = [pane.getAttribute('position'), pane.getAttribute('uv')]
    for (let index = 0; index < at.count; index += 1) uv.setXY(index, at.getX(index) / HALF / 2 + 0.5, at.getY(index) / HIGH)
    const band = new THREE.ExtrudeGeometry(new THREE.Shape([...ring(LUNETTE + 0.16), ...ring(LUNETTE).reverse()]), { depth: 0.09, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.025, bevelSegments: 1 })
    const sill = new THREE.BoxGeometry(LUNETTE * 2 + 0.56, 0.1, 0.17).toNonIndexed().translate(0, -0.05, 0.07)
    const beams = mergeGeometries([0.3, 0.75].map(from => {
        const plane = new THREE.PlaneGeometry(1, 1, 12, 5)
        const [points, uvs] = [plane.getAttribute('position'), plane.getAttribute('uv')]
        const half = LUNETTE * Math.sqrt(1 - from * from * 0.8)
        for (let index = 0; index < points.count; index += 1) {
            const [u, down] = [uvs.getX(index), 1 - uvs.getY(index)]
            points.setXYZ(index, (u - 0.5) * 2 * half * (1 + 0.25 * down), from * LUNETTE - down * (from * LUNETTE + 3.6), 0.08 + down * (2.7 + from))
            uvs.setXY(index, u, down * 0.98 + 0.01)
        }
        plane.setAttribute('sheet', new THREE.Float32BufferAttribute(new Float32Array(points.count).fill(from), 1))
        return plane
    }))
    return { pane, stone: mergeGeometries([band, sill]), beams, pool: new THREE.PlaneGeometry(3.5, 2.5).rotateX(-Math.PI / 2).translate(0, 0, 3.1) }
})()
export function MuseumLunette({ y }) {
    useGlass()
    const foot = y - LUNETTE
    return <group name="museum-lunette">
        <mesh geometry={HALF_ROUND.pane} position={[0, foot, 0.025]} material={GLASS_MATERIAL} />
        <mesh geometry={HALF_ROUND.stone} position={[0, foot, 0]} material={STONE_MATERIAL} />
        <mesh geometry={HALF_ROUND.beams} position={[0, foot, 0]} material={BEAM_MATERIAL} renderOrder={7} />
        <mesh geometry={HALF_ROUND.pool} position={[0, 0.062, 0]} material={POOL_MATERIAL} renderOrder={3} />
    </group>
}

export default function MuseumHallWindow({ z }) {
    useGlass()
    return <group name="museum-hall-window" position={[0, 0, z]}>
        <mesh geometry={GLASS} position={[0, 0, 0.03]} material={GLASS_MATERIAL} />
        <mesh geometry={STONE} material={STONE_MATERIAL} />
        <mesh geometry={PLINTH} material={PLINTH_MATERIAL} />
        <mesh geometry={BEAMS} material={BEAM_MATERIAL} renderOrder={7} />
        <mesh geometry={POOL} material={POOL_MATERIAL} renderOrder={3} />
        <points geometry={DUST} material={DUST_MATERIAL} renderOrder={7} />
    </group>
}
