import * as THREE from 'three'
import { seeded } from '../kit'

// While the lava surges (LairLife), the pressure finds a way out: one after
// another, jets burst from the trenches, climb, slow, and fall back as heavy
// drops, cooling from white-hot to dull red. One set of points, thrown in the
// vertex shader from the surge's own clock.

// [side, z, seconds into the surge, how high (m)]: never two alike, and clear of the columns and the silo.
export const JETS = [[1, -11.8, 1.2, 4.6], [-1, -5.0, 3.0, 3.6], [1, -4.6, 4.6, 4.0], [-1, -16.4, 5.4, 4.5], [1, -14.6, 7.2, 5.0], [-1, -4.2, 8.6, 4.8], [1, -10.4, 9.4, 3.4]]
export const JET_SECONDS = 2.6
export const GRAVITY = 7.4

export function lavaGeysers(drops) {
    const random = seeded(57)
    const count = JETS.length * drops
    const jet = new Float32Array(count * 4)
    const drop = new Float32Array(count * 4)
    for (let index = 0; index < count; index += 1) {
        const [side, z, start, high] = JETS[Math.floor(index / drops)]
        jet.set([side * 10.0, z, start, Math.sqrt(2 * GRAVITY * high)], index * 4)
        // When in the jet it leaves, which way it leans, how far, and how big.
        drop.set([(index % drops) / drops, random() * Math.PI * 2, random(), random()], index * 4)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
    geometry.setAttribute('jet', new THREE.BufferAttribute(jet, 4))
    geometry.setAttribute('drop', new THREE.BufferAttribute(drop, 4))
    const material = new THREE.ShaderMaterial({
        uniforms: { age: { value: -1 }, only: { value: -1 }, pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) } },
        vertexShader: /* glsl */`attribute vec4 jet; attribute vec4 drop; uniform float age; uniform float only; uniform float pixelRatio; varying float vHeat; varying float vSeed; varying vec2 vWay;
void main() {
    // It bursts out hard, throbs and dies away.
    float when = drop.x * ${JET_SECONDS.toFixed(1)};
    float t = age - jet.z - when;
    float push = smoothstep(0.0, 0.1, drop.x) * (1.0 - smoothstep(0.55, 1.0, drop.x) * 0.75) * (0.86 + 0.14 * sin(when * 13.0));
    float up = jet.w * push * (0.5 + 0.5 * sqrt(drop.w));
    vec2 lean = vec2(cos(drop.y), sin(drop.y)) * (0.1 + 1.25 * drop.z * drop.z) * (0.5 + 0.5 * push);
    vec3 speed = vec3(lean.x * 0.75, up - ${GRAVITY.toFixed(1)} * t, lean.y);
    vec3 at = vec3(jet.x + lean.x * 0.75 * t, -0.15 + up * t - ${(GRAVITY / 2).toFixed(2)} * t * t, jet.y + lean.y * t);
    // (only: the one jet of them all that is wanted, by when it starts.)
    float alive = step(0.0, t) * step(-0.25, at.y) * (only < 0.0 ? 1.0 : step(abs(jet.z - only), 0.01));
    float life = t * ${GRAVITY.toFixed(1)} / max(2.0 * up, 0.1);
    vHeat = 1.0 - life * (0.55 + 0.45 * drop.z);
    vSeed = drop.z;
    vec4 mv = modelViewMatrix * vec4(at, 1.0);
    // Drawn out along the way it flies.
    vec2 way = (modelViewMatrix * vec4(speed, 0.0)).xy;
    vWay = way / max(length(way), 0.001) * min(length(way) * 0.2, 0.86);
    gl_Position = alive > 0.5 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = (0.1 + 0.11 * drop.z * drop.w) * pixelRatio * 620.0 / max(-mv.z, 0.5);
}`,
        fragmentShader: /* glsl */`varying float vHeat; varying float vSeed; varying vec2 vWay;
void main() {
    vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, -2.0);
    float stretch = length(vWay);
    vec2 along = stretch > 0.01 ? vWay / stretch : vec2(0.0, 1.0);
    vec2 q = vec2(dot(p, along), dot(p, vec2(-along.y, along.x)) / (1.0 - 0.8 * stretch));
    // Torn gobs, no two the same, tumbling round.
    float round = atan(q.y, q.x) + vHeat * 5.0;
    float r = length(q) * (1.18 + 0.2 * sin(round * 2.0 + vSeed * 40.0) + 0.14 * sin(round * 5.0 + vSeed * 90.0));
    if (r > 1.0) discard;
    vec3 colour = mix(vec3(0.42, 0.03, 0.0), vec3(1.0, 0.3, 0.03), smoothstep(0.0, 0.5, vHeat));
    // A white-hot heart in a crusting, darker rim.
    colour = mix(colour, vec3(1.0, 0.93, 0.68), smoothstep(0.62, 1.0, vHeat) * smoothstep(0.7, 0.2, r));
    colour *= 1.0 - 0.6 * smoothstep(0.62, 0.95, r);
    gl_FragColor = vec4(colour, smoothstep(1.0, 0.82, r));
    #include <colorspace_fragment>
}`, transparent: true, depthWrite: false, fog: false, toneMapped: false,
    })
    const points = new THREE.Points(geometry, material)
    points.frustumCulled = false
    points.renderOrder = 6
    points.visible = false
    return points
}
