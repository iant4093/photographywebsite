import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { GLSL_NOISE } from '../kit'

// The northern lights as real curtains: long ribbons of light standing in the
// sky beyond the mountains, folding back on themselves as they drift. Where a
// fold turns edge-on it burns brighter, as it does in the sky; rays shiver
// along each ribbon, waves of brightness run down it, and it goes from a pink
// hem through green to violet as it climbs.

// [across, up, away] of each ribbon's middle, its height, how far it folds, its seed and its strength.
const RIBBONS = [
    { at: [0, 44, -112], height: 62, fold: 26, seed: 1.3, strength: 1 },
    { at: [-30, 62, -78], height: 70, fold: 30, seed: 5.1, strength: 0.8 },
    { at: [40, 78, -34], height: 66, fold: 24, seed: 9.7, strength: 0.55 },
    { at: [10, 52, 96], height: 56, fold: 26, seed: 13.9, strength: 0.75 },
]
const ACROSS = 150
const COLUMNS = 420
const ROWS = 5

function ribbons() {
    const positions = []
    const middles = []
    const shapes = []
    const indices = []
    RIBBONS.forEach(({ at, height, fold, seed, strength }) => {
        const first = positions.length / 3
        for (let row = 0; row <= ROWS; row += 1) for (let column = 0; column <= COLUMNS; column += 1) {
            positions.push(column / COLUMNS, row / ROWS, 0)
            middles.push(...at, height)
            shapes.push(fold, seed, strength)
        }
        for (let row = 0; row < ROWS; row += 1) for (let column = 0; column < COLUMNS; column += 1) {
            const a = first + row * (COLUMNS + 1) + column
            indices.push(a, a + 1, a + COLUMNS + 1, a + 1, a + COLUMNS + 2, a + COLUMNS + 1)
        }
    })
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('middle', new THREE.Float32BufferAttribute(middles, 4))
    geometry.setAttribute('shape', new THREE.Float32BufferAttribute(shapes, 3))
    geometry.setIndex(indices)
    return geometry
}

const VERTEX = /* glsl */`
attribute vec4 middle; attribute vec3 shape;
uniform float time;
varying vec2 vAt; varying float vSeed; varying float vStrength; varying float vEdge; varying float vBroad;
${GLSL_NOISE}
// Where the ribbon runs at u: slow broad bends, smaller folds that drift along it, and a quick ripple.
vec2 run(float u) {
    float s = shape.y;
    float swing = sin(u * 4.2 + time * 0.045 + s) + 0.55 * sin(u * 9.7 - time * 0.09 + s * 2.1) + 0.22 * sin(u * 23.0 + time * 0.21 + s * 3.7) + 0.07 * sin(u * 61.0 - time * 0.55 + s);
    // Folds: the ribbon doubles back where its along-line drift outruns it.
    float back = 0.05 * sin(u * 17.0 - time * 0.13 + s * 1.7) + 0.018 * sin(u * 43.0 + time * 0.3 + s);
    return vec2((u + back - 0.5) * 2.0 * ${ACROSS.toFixed(1)}, swing * shape.x);
}
void main() {
    float u = position.x;
    vec2 here = run(u);
    vec2 on = run(u + 0.002) - here;
    float s = shape.y;
    // Its lower hem rises and dips; its top leans away and reaches unevenly.
    float hem = 7.0 * sin(u * 5.0 + time * 0.06 + s) + 3.0 * sin(u * 14.0 - time * 0.12 + s);
    float tall = middle.w * (0.72 + 0.28 * sin(u * 7.3 + s * 4.0 + time * 0.08));
    vec3 p = vec3(middle.x + here.x, middle.y + hem + position.y * tall, middle.z + here.y - position.y * position.y * 16.0 * sign(-middle.z + 0.001));
    // Seen edge-on the sheet is deep, and bright.
    vec2 sight = normalize(p.xz);
    // How fast the ribbon runs across the view here, one being its even pace.
    // (Kept with its sign, and worked out per pixel: across a fold it passes
    // through nothing, smoothly however sharply the ribbon turns back.)
    vEdge = (sight.x * on.y - sight.y * on.x) / ${(0.002 * 2 * ACROSS).toFixed(2)};
    // (The broad rays are wide enough to be worked out a column at a time.)
    vBroad = kitNoise(vec3(u * 26.0 + s, time * 0.09, s));
    vAt = position.xy; vSeed = s; vStrength = shape.z;
    vec4 clip = projectionMatrix * viewMatrix * vec4(p + vec3(cameraPosition.x, 0.0, cameraPosition.z), 1.0);
    gl_Position = clip;
}`

const FRAGMENT = /* glsl */`
uniform float time; uniform float level; uniform float flare;
varying vec2 vAt; varying float vSeed; varying float vStrength; varying float vEdge; varying float vBroad;
${GLSL_NOISE}
void main() {
    float u = vAt.x; float v = vAt.y;
    // Light is thin right where the sheet turns away: without this a fold ends like cut paper.
    float facing = min(abs(vEdge), 1.0);
    float edge = 1.15 * smoothstep(0.0, 0.8, facing) / (0.42 + facing);
    // Rays: fine shivering ones inside broad ones, each its own height.
    float broad = vBroad;
    float rays = kitNoise(vec3(u * 120.0 + sin(time * 0.2 + u * 9.0) * 1.5, time * 0.35, vSeed + 3.0));
    float fine = kitNoise(vec3(u * 420.0, time * 0.9, vSeed + 8.0));
    float reach = 0.3 + 0.75 * broad * (0.55 + 0.45 * rays);
    // Brightest just above a crisp hem, fading up into the dark.
    float body = smoothstep(0.0, 0.045, v) * exp(-v / max(reach, 0.05) * 2.1);
    float light = body * (0.18 + 1.35 * rays * rays + 0.5 * fine * rays);
    // The hem burns: a thin bright line where the light stops.
    light += smoothstep(0.0, 0.02, v) * exp(-v * 26.0) * (0.35 + 0.8 * rays);
    // Waves of brightness running along it, faster while it flares.
    float wave = kitNoise(vec3(u * 7.0 - time * (0.13 + 0.2 * flare), time * 0.05, vSeed + 1.0));
    light *= 0.25 + 1.5 * smoothstep(0.3, 0.78, wave) + flare * 0.6 * smoothstep(0.45, 0.85, kitNoise(vec3(u * 17.0 - time * 0.9, time * 0.3, vSeed)));
    light *= smoothstep(0.0, 0.14, u) * smoothstep(1.0, 0.86, u) * (1.0 - smoothstep(0.8, 1.0, v));
    vec3 green = mix(vec3(0.1, 1.0, 0.46), vec3(0.12, 0.85, 0.72), broad);
    vec3 colour = mix(green, vec3(0.42, 0.2, 0.95), smoothstep(0.22, 0.75, v + 0.2 * (broad - 0.5)));
    colour = mix(vec3(1.0, 0.24, 0.52), colour, smoothstep(0.02, 0.085, v + 0.03 * rays - 0.02 * flare));
    // The brightest folds go toward white, never flat.
    float power = light * edge * vStrength * level * 0.62;
    colour = mix(colour, vec3(0.75, 1.0, 0.85), smoothstep(0.9, 2.2, power) * 0.5) * power / (1.0 + 0.32 * power);
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`

// `ref` is its mesh: the theme sets its material's `level`, `flare` and `time` each frame.
export function AuroraCurtains({ ref }) {
    const { geometry, material } = useMemo(() => ({
        geometry: ribbons(),
        material: new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, level: { value: 1 }, flare: { value: 0 } }, vertexShader: VERTEX, fragmentShader: FRAGMENT,
            transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }),
    }), [])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    return <mesh ref={ref} geometry={geometry} material={material} frustumCulled={false} renderOrder={-6} />
}
