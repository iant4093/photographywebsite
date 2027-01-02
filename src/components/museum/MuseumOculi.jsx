import { earlyEffect } from './museumOneEffect'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'
import { museumDuskReach, museumStretch } from '../../utils/museumHallReach'
import { museumVaultHeightAt } from '../../utils/museumLayout'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'
import { useWorldFrame } from './useWorldFrame'

// Round windows in the crown of the hall's vault, between the chandeliers. By
// day each lets a shaft of sky down on to the carpet, its glazing bars drawn
// in the light on the floor; after dark there are stars in it.

const RADIUS = 0.98
const CROWN = museumVaultHeightAt(RADIUS) - 0.035
// How far the light has leant by the time it reaches the floor.
const LEAN = [0.5, -1.15]
const uniforms = { skyLight: MUSEUM_SKY_UNIFORMS.skyLight, skyWeather: MUSEUM_SKY_UNIFORMS.skyWeather, skyTop: MUSEUM_SKY_UNIFORMS.skyTop, skyHorizon: MUSEUM_SKY_UNIFORMS.skyHorizon, museumAmbientTime: MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime }
const SHARED = /* glsl */`
    uniform vec4 skyLight; uniform vec4 skyWeather; uniform vec3 skyTop; uniform vec3 skyHorizon; uniform float museumAmbientTime;
    varying vec2 vAt; varying float vDown; varying float vSeed; varying vec3 vNormalV; varying vec3 vView;
    float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 43.7); }
    float noise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
    float clouds(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3 + 3.0) * 0.15; }
    // The glazing: eight bars, an inner ring and the hub. 1 where light gets by; p runs to 1 at the rim.
    float glazing(vec2 p, float soft) {
        float r = length(p);
        float turn = atan(p.y, p.x) * 1.27324;
        float bar = abs(fract(turn + 0.5) - 0.5) / 1.27324 * r;
        return smoothstep(0.016 - soft * 0.4, 0.022 + soft, bar) * smoothstep(0.014 - soft * 0.4, 0.022 + soft, abs(r - 0.46)) * smoothstep(0.13 - soft, 0.14 + soft, r) * (1.0 - smoothstep(0.98 - soft, 1.0 + soft, r));
    }
    float day() { return smoothstep(0.03, 0.6, skyLight.x) * (1.0 - 0.5 * max(skyWeather.x, skyWeather.z)); }`
const VERTEX = `attribute vec2 at; attribute float down; attribute float seed; varying vec2 vAt; varying float vDown; varying float vSeed; varying vec3 vNormalV; varying vec3 vView;
    void main() { vAt = at; vDown = down; vSeed = seed; vec4 view = modelViewMatrix * vec4(position, 1.0); vNormalV = normalMatrix * normal; vView = -view.xyz; gl_Position = projectionMatrix * view; }`
const material = (fragment, options) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: SHARED + fragment, ...options })
const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }
const GLASS = earlyEffect(material(`void main() {
    float light = day();
    float cover = max(skyWeather.x, skyWeather.z);
    float cloud = smoothstep(0.42 - 0.3 * cover, 0.75, clouds(vAt * 1.3 + vec2(museumAmbientTime * 0.012 + vSeed * 9.0, vSeed * 5.0)));
    vec3 sky = mix(skyTop, skyHorizon, 0.25 + 0.2 * vAt.y) * mix(0.5, 1.15, light);
    sky = mix(sky, vec3(0.97, 0.98, 1.0) * mix(0.10, 1.0, light), cloud * 0.8);
    vec2 cell = floor(vAt * 17.0 + vSeed * 31.0);
    vec2 spot = fract(vAt * 17.0 + vSeed * 31.0) - 0.5;
    sky += (1.0 - light) * (1.0 - cloud) * step(0.93, hash(cell)) * smoothstep(0.16, 0.02, length(spot)) * (0.6 + 0.4 * sin(museumAmbientTime * 1.7 + hash(cell + 3.0) * 40.0));
    // Snow banked round the rim, lit through.
    float bank = skyWeather.y * smoothstep(0.62, 0.95, length(vAt) + 0.22 * (noise(vAt * 5.0 + vSeed * 11.0) - 0.5));
    sky = mix(sky, mix(vec3(0.20, 0.23, 0.32), vec3(0.90, 0.94, 1.0), light), bank * 0.9);
    gl_FragColor = vec4(mix(vec3(0.16, 0.12, 0.08) * (0.4 + light), sky, glazing(vAt, fwidth(vAt.x) + 0.004)), 1.0);
}`, {}))
const SHAFT = earlyEffect(material(`void main() {
    float light = day() + 0.10 * (1.0 - smoothstep(0.03, 0.3, skyLight.x)) * (1.0 - skyWeather.z);
    float facing = abs(dot(normalize(vNormalV), normalize(vView)));
    float streaks = 0.78 + 0.22 * sin(atan(vAt.y, vAt.x) * 8.0) * sin(atan(vAt.y, vAt.x) * 3.0 + vSeed * 6.0 + museumAmbientTime * 0.05);
    vec3 tone = mix(vec3(0.88, 0.94, 1.0), skyHorizon, 0.45);
    gl_FragColor = vec4(tone * light * 0.2 * facing * facing * streaks * smoothstep(0.0, 0.05, vDown) * pow(1.0 - vDown, 0.8), 1.0);
}`, { ...additive, side: THREE.DoubleSide }))
const POOL = earlyEffect(material(`void main() {
    float light = day() + 0.09 * (1.0 - smoothstep(0.03, 0.3, skyLight.x)) * (1.0 - skyWeather.z);
    float drift = 0.86 + 0.28 * (clouds(vec2(museumAmbientTime * 0.02 + vSeed * 9.0, 2.0)) - 0.35);
    vec3 tone = mix(vec3(0.95, 0.97, 1.0), skyHorizon, 0.4);
    gl_FragColor = vec4(tone * light * drift * 0.62 * glazing(vAt * 1.0, 0.07) * (1.0 - 0.25 * dot(vAt, vAt)), 1.0);
}`, additive))
const STONE = applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#d2c4aa', roughness: 0.74 }), 'plaster')

function build(places) {
    const lots = { glass: [], shaft: [], pool: [], ring: [] }
    places.forEach(([x, , z], index) => {
        const put = (lot, geometry, measure) => {
            const position = geometry.getAttribute('position')
            const [at, down] = [new Float32Array(position.count * 2), new Float32Array(position.count)]
            for (let vertex = 0; vertex < position.count; vertex += 1) {
                const [u, v, fall] = measure(position.getX(vertex), position.getY(vertex), position.getZ(vertex))
                at.set([u, v], vertex * 2)
                down[vertex] = fall
            }
            geometry.setAttribute('at', new THREE.BufferAttribute(at, 2))
            geometry.setAttribute('down', new THREE.BufferAttribute(down, 1))
            geometry.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(position.count).fill((index * 0.618 + 0.13) % 1), 1))
            lots[lot].push(geometry.translate(x, 0, z))
        }
        put('glass', new THREE.CircleGeometry(RADIUS, 40).rotateX(Math.PI / 2).translate(0, CROWN, 0), (px, _, pz) => [px / RADIUS, pz / RADIUS, 0])
        // Wider as it falls, and leaning.
        const shaft = new THREE.CylinderGeometry(RADIUS * 0.95, RADIUS * 1.5, CROWN - 0.1, 32, 5, true).translate(0, CROWN / 2, 0)
        const points = shaft.getAttribute('position')
        for (let vertex = 0; vertex < points.count; vertex += 1) { const fall = 1 - points.getY(vertex) / CROWN; points.setXYZ(vertex, points.getX(vertex) + LEAN[0] * fall, points.getY(vertex), points.getZ(vertex) + LEAN[1] * fall) }
        put('shaft', shaft, (px, py, pz) => { const fall = 1 - py / CROWN; return [px - LEAN[0] * fall, pz - LEAN[1] * fall, fall] })
        const reach = RADIUS * 1.62
        put('pool', new THREE.PlaneGeometry(reach * 2, reach * 2).rotateX(-Math.PI / 2).translate(LEAN[0], 0.052, LEAN[1]), (px, _, pz) => [(px - LEAN[0]) / RADIUS / 1.5, (pz - LEAN[1]) / RADIUS / 1.5, 0])
        lots.ring.push(new THREE.LatheGeometry([[RADIUS - 0.03, 0.03], [RADIUS - 0.03, -0.03], [RADIUS + 0.03, -0.055], [RADIUS + 0.09, -0.03], [RADIUS + 0.15, -0.045], [RADIUS + 0.21, -0.012], [RADIUS + 0.24, 0.06]].map(([r, y]) => new THREE.Vector2(r, y)), 36).translate(x, CROWN, z))
    })
    return Object.fromEntries(Object.entries(lots).map(([name, list]) => { const all = mergeGeometries(list); list.forEach(part => part.dispose()); return [name, all] }))
}

export default function MuseumOculi({ places }) {
    const made = useMemo(() => build(places), [places])
    // (Their stone fades with the hall; the light in them does not.)
    const stretch = useMemo(() => museumStretch(made.ring, 2), [made])
    useWorldFrame(({ camera }) => { const { along, reach } = museumDuskReach(camera); stretch(along, reach) })
    useEffect(() => () => Object.values(made).forEach(geometry => geometry.dispose()), [made])
    return <group name="museum-oculi">
        <mesh geometry={made.glass} material={GLASS} />
        <mesh geometry={made.ring} material={STONE} />
        <mesh geometry={made.shaft} material={SHAFT} renderOrder={7} />
        <mesh geometry={made.pool} material={POOL} renderOrder={3} />
    </group>
}
