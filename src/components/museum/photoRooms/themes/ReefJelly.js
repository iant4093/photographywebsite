import * as THREE from 'three'
import { GLSL_NOISE } from '../kit'

// Jellyfish (see ReefSwimmers), swum entirely on the GPU: the bell snaps
// shut from its crown to its rim, jets the animal up, then opens slowly while
// it sinks a little, the tentacles following a moment later.

// kind (0 bell, 1 tentacle, 2 frilled arm), how far along (0..1), angle round.
function jellyGeometry() {
    const jelly = []
    const across = []
    const index = []
    const sheet = (rows, columns, at) => {
        const base = jelly.length / 3
        for (let row = 0; row <= rows; row += 1) for (let column = 0; column <= columns; column += 1) {
            const [k, u, a, side] = at(row / rows, column / columns)
            jelly.push(k, u, a)
            across.push(side)
            if (row < rows && column < columns) {
                const i = base + row * (columns + 1) + column
                index.push(i, i + 1, i + columns + 1, i + 1, i + columns + 2, i + columns + 1)
            }
        }
    }
    sheet(18, 40, (u, v) => [0, u, v * Math.PI * 2, 0])
    for (let strand = 0; strand < 22; strand += 1) sheet(18, 1, (u, v) => [1, u, strand / 22 * Math.PI * 2, v * 2 - 1])
    for (let arm = 0; arm < 5; arm += 1) sheet(20, 3, (u, v) => [2, u, arm / 5 * Math.PI * 2 + 0.3, v * 2 - 1])
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(jelly.length), 3))
    geometry.setAttribute('jelly', new THREE.Float32BufferAttribute(jelly, 3))
    geometry.setAttribute('across', new THREE.Float32BufferAttribute(across, 1))
    geometry.setIndex(index)
    return geometry
}

const VERTEX = /* glsl */`
attribute vec3 jelly; attribute float across;
attribute vec4 home; attribute vec4 way; attribute vec3 tint; // where and how big; phase, seconds a beat, lean, drift
uniform float time;
varying vec3 vJelly; varying float vAcross; varying vec3 vView; varying vec3 vTint; varying float vBeat; varying float vFog;
// 0 open, 1 shut: closed in a fifth of the beat, the rest spent opening.
float shut(float c) { c = fract(c); return smoothstep(0.0, 0.2, c) * (1.0 - smoothstep(0.22, 0.92, c)); }
void main() {
    float beat = time / way.y + way.x;
    float c = fract(beat);
    float u = jelly.y; float a = jelly.z;
    float now = shut(beat - 0.07 * (jelly.x < 0.5 ? u : 1.0));
    float rim = 0.42 * (1.0 - 0.42 * shut(beat - 0.07));
    float low = -0.02 - 0.1 * now;
    vec3 p;
    if (jelly.x < 0.5) {
        float bend = u * 1.72;
        float r = 0.42 * sin(min(bend, 1.72)) * (1.0 - now * (0.08 + 0.34 * u * u)) * (1.0 + 0.02 * cos(a * 16.0) * u);
        p = vec3(cos(a) * r, 0.3 * cos(bend) * (1.0 + 0.32 * now) + 0.02 * cos(a * 16.0) * u * u, sin(a) * r);
    } else {
        float reach = jelly.x < 1.5 ? 1.5 + 0.8 * fract(sin(a * 17.0) * 43.0) : 1.05;
        float follow = shut(beat - 0.1 - 0.35 * u);
        float r = jelly.x < 1.5 ? mix(rim, 0.3, u) * (1.0 - 0.3 * follow * (1.0 - u)) : 0.07 + 0.05 * u;
        p = vec3(cos(a) * r, (jelly.x < 1.5 ? low : 0.12) - u * reach * (1.0 - 0.12 * follow), sin(a) * r);
        float sweep = u * u * (jelly.x < 1.5 ? 0.24 : 0.12);
        p.x += sweep * sin(time * 0.9 - u * 4.2 + a * 1.3 + way.x * 6.0);
        p.z += sweep * cos(time * 0.77 - u * 3.6 + a * 1.7 + way.x * 9.0);
        // A thread, or a frilled ribbon.
        float wide = jelly.x < 1.5 ? 0.007 * (1.0 - 0.6 * u) : 0.055 * (1.0 - 0.75 * u);
        vec3 side = vec3(-sin(a), 0.0, cos(a));
        if (jelly.x > 1.5) { side = normalize(side + 0.6 * vec3(sin(u * 23.0 + time), 0.0, cos(u * 19.0))); p += vec3(cos(a), 0.0, sin(a)) * across * 0.03 * sin(u * 42.0 - time * 1.4); }
        p += side * across * wide;
    }
    // Jetted up as it shuts, sinking back as it opens.
    p.y += 0.3 * (smoothstep(0.02, 0.4, c) - c);
    // It leans the way it is going, more as it jets.
    float lean = way.z * (0.7 + 0.5 * shut(beat - 0.15));
    float drift = time * 0.05 * way.w + way.x * 6.28;
    float yaw = drift + 1.57;
    p.xy = mat2(cos(lean), -sin(lean), sin(lean), cos(lean)) * p.xy;
    p.xz = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw)) * p.xz;
    vec3 at = home.xyz + vec3(sin(drift) * 1.1, sin(time * 0.13 + way.x * 20.0) * 0.9, cos(drift) * 1.1);
    vec4 mv = viewMatrix * vec4(at + p * home.w, 1.0);
    vJelly = jelly; vAcross = across; vView = mv.xyz; vTint = tint; vBeat = shut(beat - 0.07 * u);
    vFog = smoothstep(6.0, 40.0, -mv.z);
    gl_Position = projectionMatrix * mv;
}`

const FRAGMENT = /* glsl */`
uniform float time; uniform float light;
varying vec3 vJelly; varying float vAcross; varying vec3 vView; varying vec3 vTint; varying float vBeat; varying float vFog;
${GLSL_NOISE}
void main() {
    float u = vJelly.y; float a = vJelly.z;
    vec3 colour; float alpha;
    vec3 pale = mix(vTint, vec3(1.0), 0.55);
    if (vJelly.x < 0.5) {
        vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
        float edge = pow(1.0 - abs(dot(n, normalize(vView))), 1.6);
        // Canals running out to the rim, the clover of its organs, spots on the crown.
        float canal = pow(0.5 + 0.5 * cos(a * 16.0), 10.0) * smoothstep(0.32, 0.6, u);
        float clover = smoothstep(0.075, 0.0, abs(u - 0.3 - 0.11 * abs(cos(a * 2.0)))) ;
        float spots = smoothstep(0.62, 0.78, kitNoise(vec3(cos(a) * u * 9.0, sin(a) * u * 9.0, 3.0))) * smoothstep(0.9, 0.5, u);
        float hem = smoothstep(0.9, 0.98, u);
        colour = vTint * (0.34 + 0.5 * edge) + pale * (edge * 0.55 + canal * 0.3 + hem * 0.75 + clover * 0.7) + vTint * spots * 0.4;
        colour += pale * vBeat * 0.16;
        alpha = 0.2 + 0.5 * edge + 0.2 * canal + 0.45 * hem + 0.5 * clover + 0.16 * spots;
    } else if (vJelly.x < 1.5) {
        // Threads beaded with light.
        colour = mix(pale, vTint, u) * (0.75 + 0.5 * step(0.75, fract(u * 26.0)));
        alpha = 0.6 * (1.0 - u * u);
    } else {
        float frill = 0.55 + 0.45 * sin(u * 42.0 - time * 1.4 + vAcross * 3.0);
        colour = mix(pale, vTint * 0.9, abs(vAcross)) * (0.6 + 0.5 * frill);
        alpha = (0.62 - 0.35 * abs(vAcross)) * (1.0 - u);
    }
    // Lit from within: brighter against dark water.
    colour *= mix(1.25, 0.95, light);
    gl_FragColor = vec4(colour, alpha * (1.0 - 0.72 * vFog));
    #include <colorspace_fragment>
}`

// `items`: { at: [x, y, z], size, phase, beat, lean, drift, tint }.
export function jellyfish(items, light) {
    const geometry = jellyGeometry()
    const list = pick => new THREE.InstancedBufferAttribute(new Float32Array(items.flatMap(pick)), pick(items[0]).length)
    geometry.setAttribute('home', list(item => [...item.at, item.size]))
    geometry.setAttribute('way', list(item => [item.phase, item.beat, item.lean, item.drift]))
    geometry.setAttribute('tint', list(item => new THREE.Color(item.tint).toArray()))
    geometry.instanceCount = items.length
    const material = new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, light }, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = 6
    mesh.name = 'reef-jelly'
    return mesh
}
