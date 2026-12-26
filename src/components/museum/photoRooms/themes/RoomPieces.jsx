import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Instances, seeded, useTime } from '../kit'

// Repeated pieces and specks of dust for the lair, the reef and the starship,
// as the kit has them, but by fewer shaders (see roomPaint.js).

// Every repeated piece carries a colour, white if it was given none: those
// with and those without would be two programs.
const painted = new WeakMap()
function withColours(items) {
    if (!painted.has(items)) painted.set(items, items.map(item => (item.color ? item : { ...item, color: '#ffffff' })))
    return painted.get(items)
}
export const Pieces = ({ items, ...rest }) => <Instances {...rest} items={withColours(items)} />

// A thing made of light on the holotable: a repeated piece, if only of one, as its asteroids are.
export const Hologram = ({ geometry, material, children, ...rest }) => <instancedMesh args={[geometry, material, 1]} {...rest}>{children}</instancedMesh>

const KINDS = { firefly: [0, 0], snow: [1, 0], ember: [2, 0], bubble: [2, 1], dust: [3, 0] }
const VERTEX = /* glsl */`
attribute vec4 seed;
uniform float time; uniform vec3 low; uniform vec3 high; uniform float size; uniform float speed; uniform float pixelRatio; uniform vec2 kind;
varying float vAlpha; varying float vSeed;
void main() {
    vec3 span = high - low;
    vec3 p = low + seed.xyz * span;
    float t = time * speed * (0.6 + 0.8 * seed.w);
    vSeed = seed.w;
    if (kind.x < 0.5) {
        p += vec3(sin(t * 0.7 + seed.x * 40.0), 0.6 * sin(t * 0.9 + seed.y * 30.0), cos(t * 0.6 + seed.z * 50.0)) * 0.9;
        vAlpha = pow(0.5 + 0.5 * sin(time * (1.2 + seed.w * 2.0) + seed.x * 80.0), 4.0);
    } else if (kind.x < 1.5) {
        p.y = high.y - mod(t + seed.y * span.y, span.y);
        p.x += sin(t * 0.8 + seed.x * 30.0) * 0.6;
        p.z += cos(t * 0.6 + seed.z * 30.0) * 0.4;
        vAlpha = smoothstep(low.y, low.y + 0.6, p.y);
    } else if (kind.x < 2.5) {
        p.y = low.y + mod(t + seed.y * span.y, span.y);
        p.x += sin(t * 1.3 + seed.x * 30.0) * 0.25;
        p.z += cos(t * 1.1 + seed.z * 30.0) * 0.25;
        float life = (p.y - low.y) / span.y;
        vAlpha = smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.55, 1.0, life));
    } else {
        p += vec3(sin(t * 0.21 + seed.x * 20.0), sin(t * 0.17 + seed.y * 20.0) * 0.5, cos(t * 0.19 + seed.z * 20.0)) * 0.7;
        vAlpha = 0.5 + 0.5 * sin(t + seed.w * 40.0);
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = size * pixelRatio * (0.6 + 0.8 * fract(seed.w * 13.0)) * (240.0 / max(-mv.z, 0.5));
}`
const FRAGMENT = /* glsl */`
uniform vec3 colour; uniform vec3 colourB; uniform float opacity; uniform vec2 kind;
varying float vAlpha; varying float vSeed;
void main() {
    float r = length(gl_PointCoord - 0.5);
    float a = kind.y > 0.5 ? smoothstep(0.5, 0.42, r) * (0.25 + 0.75 * smoothstep(0.3, 0.45, r)) : pow(max(0.0, 1.0 - r * 2.0), 1.8);
    gl_FragColor = vec4(mix(colour, colourB, vSeed), a * vAlpha * opacity);
    #include <colorspace_fragment>
}`

// The kit's Particles, to the letter, with the kind a number: one program for all of a room's.
export function Specks({ kind = 'dust', count = 200, low, high, size = 0.08, speed = 1, color = '#ffffff', colorB = null, opacity = 1, additive = true, seed = 3 }) {
    const geometry = useMemo(() => {
        const random = seeded(seed)
        const seeds = new Float32Array(count * 4)
        for (let index = 0; index < seeds.length; index += 1) seeds[index] = random()
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        result.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
        return result
    }, [count, seed])
    // (Keyed by value: the box comes as fresh lists on every render.)
    const [lowKey, highKey] = [low.join(','), high.join(',')]
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: {
            time: { value: 0 }, low: { value: new THREE.Vector3(...lowKey.split(',').map(Number)) }, high: { value: new THREE.Vector3(...highKey.split(',').map(Number)) },
            size: { value: size }, speed: { value: speed }, colour: { value: new THREE.Color(color) }, colourB: { value: new THREE.Color(colorB ?? color) }, opacity: { value: opacity },
            kind: { value: new THREE.Vector2(...KINDS[kind]) }, pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) },
        },
        vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false, toneMapped: false,
    }), [kind, lowKey, highKey, size, speed, color, colorB, opacity, additive])
    useTime([material])
    useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
}
