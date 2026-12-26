import * as THREE from 'three'
import { oneShader } from './roomShaders'

// Every kind of point the lair, the reef and the starship scatter about, as
// one shader: specks that hang, fall or rise for ever (as the kit's Particles
// do, their kind a number here), and bursts a prop lets go.

const SPECKS_VERTEX = /* glsl */`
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
const SPECKS_FRAGMENT = /* glsl */`
uniform vec3 colour; uniform vec3 colourB; uniform float opacity; uniform vec2 kind;
varying float vAlpha; varying float vSeed;
void main() {
    float r = length(gl_PointCoord - 0.5);
    float a = kind.y > 0.5 ? smoothstep(0.5, 0.42, r) * (0.25 + 0.75 * smoothstep(0.3, 0.45, r)) : pow(max(0.0, 1.0 - r * 2.0), 1.8);
    gl_FragColor = vec4(mix(colour, colourB, vSeed), a * vAlpha * opacity);
    #include <colorspace_fragment>
}`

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

const pointShader = oneShader({ specks: { vertex: SPECKS_VERTEX, fragment: SPECKS_FRAGMENT }, burst: { vertex: BURST_VERTEX, fragment: BURST_FRAGMENT } }, { libraries: [], culled: true })
const vector = list => ({ value: new THREE.Vector3(...list) })
const ratio = () => ({ value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) })
const drawn = additive => ({ transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending })

// How each moves (0 wanders, 1 falls, 2 rises, 3 drifts), and whether it is a ring (a bubble) or a soft dot.
const KINDS = { firefly: [0, 0], snow: [1, 0], ember: [2, 0], bubble: [2, 1], dust: [3, 0] }
export const specksMaterial = ({ kind, low, high, size, speed, color, colorB, opacity, additive }) => pointShader('specks', { ...drawn(additive), uniforms: {
    time: { value: 0 }, low: vector(low), high: vector(high), size: { value: size }, speed: { value: speed }, colour: { value: new THREE.Color(color) }, colourB: { value: new THREE.Color(colorB) },
    opacity: { value: opacity }, kind: { value: new THREE.Vector2(...KINDS[kind]) }, pixelRatio: ratio(),
} })

const SHAPES = { dot: 0, bubble: 1, glint: 2 }
export const burstMaterial = ({ spread, rise, life, size, shape, scatter, color, opacity, additive }) => pointShader('burst', { ...drawn(additive), uniforms: {
    age: { value: 1e4 }, spread: { value: spread }, rise: { value: rise }, life: { value: life }, size: { value: size }, shape: { value: SHAPES[shape] }, scatter: vector(scatter),
    colour: { value: new THREE.Color(color) }, opacity: { value: opacity }, pixelRatio: ratio(),
} })
