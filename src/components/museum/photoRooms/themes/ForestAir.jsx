import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { SEASON } from './forestSeasons'
import { GLSL_NOISE, seeded, useTime } from '../kit'
import { FOREST_AIR, WIND_GLSL } from './forestFoliage'
import { roomWindUniform } from './roomWind'

// What hangs and drifts in the air of the outdoor rooms: leaves and petals
// that tumble down and settle, ground mist, and fireflies. Each is one draw,
// worked out on the GPU from a seed per piece.

const seeds = (count, seed, size = 4) => {
    const random = seeded(seed)
    return new Float32Array(count * size).map(() => random())
}

const quads = (count, attributes) => {
    const plane = new THREE.PlaneGeometry(1, 1)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.index = plane.index
    geometry.setAttribute('position', plane.getAttribute('position'))
    geometry.setAttribute('uv', plane.getAttribute('uv'))
    for (const [name, array, size] of attributes) geometry.setAttribute(name, new THREE.InstancedBufferAttribute(array, size))
    geometry.instanceCount = count
    return geometry
}

function useDrawn(build) {
    // Built once per mount: a room's air never changes its numbers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const made = useMemo(() => build(), [])
    useLayoutEffect(() => () => { made.geometry.dispose(); made.material.dispose() }, [made])
    return made
}

// ------------------------------------------------------- falling leaves

// Each leaf lets go somewhere in the box, slips from side to side on the
// air (tilting into every slip, as a real one does), some of them spinning
// like keys instead, is carried off by a gust, then lies on the ground a
// while before its next fall.
const LEAF_VERTEX = /* glsl */`
attribute vec4 seed; attribute vec4 more;
uniform vec3 low; uniform vec3 high; uniform float size; uniform float fall; uniform float rest; uniform float carry; uniform vec3 sunWay;
varying vec2 vUv; varying float vSeed; varying float vLight; varying float vAlpha;
${GLSL_NOISE}
${WIND_GLSL}
mat3 about(vec3 a, float r) { float c = cos(r); float s = sin(r); float o = 1.0 - c;
    return mat3(o * a.x * a.x + c, o * a.x * a.y + a.z * s, o * a.z * a.x - a.y * s, o * a.x * a.y - a.z * s, o * a.y * a.y + c, o * a.y * a.z + a.x * s,
        o * a.z * a.x + a.y * s, o * a.y * a.z - a.x * s, o * a.z * a.z + c); }
void main() {
    vec3 span = high - low;
    float pace = fall * (0.7 + 0.6 * seed.w);
    float down = span.y * (0.55 + 0.45 * seed.y) / pace;
    float cycle = down + rest * (0.5 + more.x);
    float turns = time / cycle + more.y;
    float t = fract(turns) * cycle;
    // A new place each time round.
    vec2 place = fract(seed.xz + floor(turns) * vec2(0.618, 0.382));
    float air = min(t, down);
    float landed = smoothstep(down - 0.05, down + 0.25, t);
    float slip = air * (1.5 + more.z * 1.3) + seed.x * 40.0;
    float spinner = step(0.72, more.w);
    vec3 p = vec3(low.x + place.x * span.x, low.y + pace * (down - air), low.z + place.y * span.z);
    float wide = mix(0.42, 0.12, spinner) * min(1.0, air * 0.8);
    vec2 across = vec2(cos(seed.z * 6.28), sin(seed.z * 6.28));
    p.xz += across * sin(slip) * wide;
    // It rises a touch at the end of each slip, and drops through the middle.
    p.y += abs(sin(slip)) * 0.16 * (1.0 - landed) * (1.0 - spinner);
    p.xz += WIND_WAY * carry * (air * 0.16 + 0.55 * kitNoise(vec3(air * 0.35, seed.x * 9.0, seed.z * 9.0)) * min(air, 3.0));
    p.y = max(p.y, low.y);
    float tilt = cos(slip) * 0.85 * (1.0 - spinner) + spinner * 0.5;
    float roll = spinner * air * (9.0 + 5.0 * seed.x) + seed.y * 6.28 + sin(slip * 0.5) * 0.9 * (1.0 - spinner);
    float over = (1.0 - spinner) * sin(air * 0.7 + seed.x * 9.0) * 1.1;
    float lie = 1.0 - landed;
    mat3 pose = about(vec3(0.0, 1.0, 0.0), roll) * about(vec3(1.0, 0.0, 0.0), -1.5708 + (tilt + over) * lie + (seed.x - 0.5) * 0.25) ;
    vec3 card = vec3(position.xy, 0.0);
    // A little curl along its length.
    card.z = (card.y * card.y - 0.1) * 0.7;
    float grown = size * (0.65 + 0.7 * seed.y);
    vec3 normal2 = pose * normalize(vec3(0.0, -1.4 * position.y, 1.0));
    p += pose * card * grown;
    p.y += grown * 0.12 * landed + 0.012;
    vAlpha = smoothstep(0.0, 0.35, t) * (1.0 - smoothstep(cycle - 0.8, cycle, t));
    // Lit from the sun's side; with the sun behind, it glows through.
    vLight = 0.5 + 0.5 * abs(dot(normal2, sunWay)) + 0.25 * max(0.0, normal2.y);
    vUv = uv; vSeed = seed.w;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`

const LEAF_FRAGMENT = /* glsl */`
uniform vec3 colour; uniform vec3 colourB; uniform float shape;
varying vec2 vUv; varying float vSeed; varying float vLight; varying float vAlpha;
void main() {
    vec2 c = vUv * 2.0 - 1.0;
    float along = c.y * 0.5 + 0.5;
    float edge; float vein = 0.0;
    if (shape < 0.5) {
        // An oak-ish leaf: lobed sides, a stalk, a pale midrib.
        float half0 = 0.62 * sin(3.1416 * pow(clamp(along, 0.0, 1.0), 0.8)) * (0.86 + 0.16 * cos(along * 34.0));
        edge = max(half0 - abs(c.x), 0.045 * step(along, 0.2) - abs(c.x));
        vein = smoothstep(0.05, 0.0, abs(c.x)) + 0.5 * smoothstep(0.12, 0.0, abs(fract(along * 5.0 - abs(c.x) * 1.2) - 0.5) * 0.9);
    } else if (shape < 1.5) {
        // A cherry petal: narrow at its foot, broad and notched at the tip.
        float half0 = 0.7 * sin(3.1416 * pow(clamp(along, 0.0, 1.0), 1.5));
        edge = min(half0 - abs(c.x), 0.88 - along + abs(c.x) * 0.35);
        vein = 0.35 * smoothstep(0.5, 0.0, along);
    } else {
        // A maple leaf: five long points round the stalk.
        vec2 d = c - vec2(0.0, -0.25);
        float a = atan(d.x, d.y);
        float point = abs(fract(a / 1.05 + 0.5) - 0.5) * 2.0;
        edge = mix(0.98, 0.26, pow(point, 0.62)) * (1.0 - 0.28 * abs(a) / 3.14) * step(abs(a), 2.7) - length(d) * 0.9;
        edge = max(edge, 0.04 - abs(c.x) - step(-0.2, c.y));
        vein = smoothstep(0.16, 0.0, point) * 0.8;
    }
    if (edge < 0.0 || vAlpha < 0.02) discard;
    vec3 tone = mix(colour, colourB, vSeed) * (0.82 + 0.3 * vein) * vLight;
    gl_FragColor = vec4(tone, vAlpha);
    #include <colorspace_fragment>
}`

const SHAPES = { leaf: 0, petal: 1, maple: 2 }

// `fall`: metres a second; `rest`: seconds lying on the ground; `carry`: how far the wind takes them.
export function FallingLeaves({ count, low, high, size = 0.12, fall = 0.7, rest = 9, carry = 1, color, colorB = null, shape = 'leaf', seed = 41, air = FOREST_AIR }) {
    const { geometry, material } = useDrawn(() => ({
        geometry: quads(count, [['seed', seeds(count, seed), 4], ['more', seeds(count, seed + 1), 4]]),
        material: new THREE.ShaderMaterial({
            uniforms: { museumAmbientTime: roomWindUniform, time: air.time, wind: air.wind, sunWay: air.sunWay, low: { value: new THREE.Vector3(...low) }, high: { value: new THREE.Vector3(...high) },
                size: { value: size }, fall: { value: fall }, rest: { value: rest }, carry: { value: carry },
                colour: { value: new THREE.Color(color) }, colourB: { value: new THREE.Color(colorB ?? color) }, shape: { value: SHAPES[shape] ?? 0 } },
            vertexShader: LEAF_VERTEX, fragmentShader: LEAF_FRAGMENT, transparent: true, side: THREE.DoubleSide, depthWrite: false,
        }),
    }))
    return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
}

// ---------------------------------------------------------------- mist

// Banks of mist lying in the hollows: wide cards that turn to face the
// visitor, thin away as one walks into them, and roll slowly downwind.
const MIST_VERTEX = /* glsl */`
attribute vec4 place; attribute vec3 shape;
uniform float time;
varying vec2 vUv; varying vec3 vWorld; varying float vNear; varying float vSeed;
void main() {
    vec3 centre = place.xyz + vec3(sin(time * 0.05 + shape.z * 6.28) * 1.4, 0.0, cos(time * 0.04 + shape.z * 9.0) * 0.8);
    vec2 away = cameraPosition.xz - centre.xz;
    float far = length(away);
    vec2 ahead = away / max(far, 0.01);
    vec3 p = centre + vec3(ahead.y, 0.0, -ahead.x) * position.x * shape.x + vec3(0.0, (position.y + 0.5) * shape.y, 0.0);
    vNear = smoothstep(1.5, 7.0, far) * place.w;
    vUv = uv; vWorld = p; vSeed = shape.z;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`
const MIST_FRAGMENT = /* glsl */`
uniform float time; uniform vec3 colour; uniform float opacity;
varying vec2 vUv; varying vec3 vWorld; varying float vNear; varying float vSeed;
${GLSL_NOISE}
void main() {
    vec3 p = vec3((vUv.x + vSeed * 7.0) * 3.4 - time * 0.035, vUv.y * 2.2 - time * 0.02, time * 0.05 + vSeed * 20.0);
    float cloud = kitNoise(p) * 0.6 + kitNoise(p * 2.3 + 4.0) * 0.3 + kitNoise(p * 4.9) * 0.1;
    float sides = smoothstep(0.0, 0.42, vUv.x + (cloud - 0.5) * 0.3) * smoothstep(1.0, 0.58, vUv.x + (cloud - 0.5) * 0.3);
    // Thickest a hand above the ground; its top is torn.
    float height = smoothstep(0.0, 0.3, vUv.y) * (1.0 - smoothstep(0.2 + 0.6 * cloud, 0.55 + 0.45 * cloud, vUv.y));
    float a = sides * height * smoothstep(0.22, 0.7, cloud) * vNear * opacity;
    if (a < 0.004) discard;
    gl_FragColor = vec4(colour, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`

// `banks`: [x, y, z, strength, width, height].
export function GroundMist({ ref, banks, color = '#dfe4e0', opacity = 0.5, seed = 51 }) {
    const { geometry, material } = useDrawn(() => ({
        geometry: quads(banks.length, [['place', new Float32Array(banks.flatMap(bank => bank.slice(0, 4))), 4],
            ['shape', new Float32Array(banks.flatMap((bank, index) => [bank[4], bank[5], (index * 0.618 + seed * 0.37) % 1])), 3]]),
        material: new THREE.ShaderMaterial({
            uniforms: { time: { value: 0 }, colour: { value: new THREE.Color(color) }, opacity: { value: opacity } },
            vertexShader: MIST_VERTEX, fragmentShader: MIST_FRAGMENT, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
        }),
    }))
    useTime([material])
    return <mesh ref={ref} name="mist" geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />
}

// ----------------------------------------------------------- fireflies

// Fireflies wander a hand or two above the grass, dark between flashes.
// Each flash is a quick rise and a slow fade while its owner swoops upward,
// and they answer one another: the flashes run over the meadow in waves.
const FLY_VERTEX = /* glsl */`
attribute vec4 seed; attribute vec4 more;
uniform float time; uniform vec3 low; uniform vec3 high; uniform float size; uniform float pixelRatio;
varying float vGlow; varying float vSeed;
void main() {
    float beat = time / (3.6 + 0.5 * more.x) + more.y * 0.22;
    vec3 p = low + seed.xyz * (high - low);
    p.y = low.y + (high.y - low.y) * seed.y * seed.y;
    float t = time * (0.35 + 0.35 * seed.w);
    p += vec3(sin(t + seed.x * 40.0) * 1.5 + sin(t * 2.7 + seed.z * 30.0) * 0.35, sin(t * 1.9 + seed.y * 30.0) * 0.22, cos(t * 0.8 + seed.z * 50.0) * 1.5 + cos(t * 2.3 + seed.x * 20.0) * 0.35);
    float wave = fract(beat - (p.x * 0.045 + p.z * 0.03));
    float flash = smoothstep(0.0, 0.05, wave) * exp(-max(wave - 0.05, 0.0) * 4.2);
    float again = smoothstep(0.3, 0.34, wave) * exp(-max(wave - 0.34, 0.0) * 11.0) * step(0.45, more.z);
    p.y += (flash + again) * 0.14 * smoothstep(0.0, 0.3, wave);
    vGlow = 0.05 + flash + again * 0.8;
    vSeed = seed.w;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = min(size * pixelRatio * (0.7 + 0.6 * more.w) * (0.45 + 0.55 * vGlow) * (240.0 / max(-mv.z, 0.7)), 150.0);
}`
const FLY_FRAGMENT = /* glsl */`
uniform vec3 colour; uniform vec3 colourB; uniform vec3 heart; uniform float opacity;
varying float vGlow; varying float vSeed;
void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float core = smoothstep(0.12, 0.03, r);
    float halo = pow(1.0 - r, 3.2);
    vec3 light = mix(colour, colourB, vSeed) * halo * 0.75 + heart * core * 1.3;
    gl_FragColor = vec4(light * vGlow * opacity, 1.0);
    #include <colorspace_fragment>
}`

// In winter there are none: the same lights, small, pale and quick to go, are
// frost hanging in the air and catching the moon.
export function Fireflies({ count, low, high, size = 0.6, color = '#c8f03a', colorB = '#ffcf4a', seed = 61 }) {
    const frost = SEASON.snow
    const { geometry, material } = useDrawn(() => {
        const points = new THREE.BufferGeometry()
        points.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        points.setAttribute('seed', new THREE.BufferAttribute(seeds(count, seed), 4))
        points.setAttribute('more', new THREE.BufferAttribute(seeds(count, seed + 1), 4))
        return { geometry: points, material: new THREE.ShaderMaterial({
            uniforms: { time: { value: 0 }, low: { value: new THREE.Vector3(...low) }, high: { value: new THREE.Vector3(...high) }, size: { value: frost ? size * 0.42 : size },
                colour: { value: new THREE.Color(frost ? '#9cc4ff' : color) }, colourB: { value: new THREE.Color(frost ? '#e6f0ff' : colorB) },
                heart: { value: frost ? new THREE.Vector3(0.9, 0.96, 1) : new THREE.Vector3(1, 1, 0.72) }, opacity: { value: 1 },
                pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) } },
            vertexShader: FLY_VERTEX, fragmentShader: FLY_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
        }) }
    })
    useTime([material])
    return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={6} />
}
