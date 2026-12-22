import * as THREE from 'three'
import { GLSL_NOISE } from '../kit'

// The light in the rocket's silo: the lamps' pools on the shaft wall, the
// glow of the fire pit, and (LairLife) the exhaust of a test burn; and the
// record of the alarm that both the deck and the silo answer to.

// Seconds the alarm sounds and fades over.
export const ALARM_SECONDS = 6.2

// `start` is when the red button was last pressed; `drill` (0..1) is the
// alert the rocket's countdown raises by itself.
export const createAlarm = () => ({ start: -100, calmed: true, drill: 0 })

// How loud the alarm is right now, 0 to 1.
export function alarmLevel(alarm, now = performance.now() / 1000) {
    const age = now - alarm.start
    const pressed = age < 0 || age > ALARM_SECONDS ? 0 : Math.min(1, age / 0.2) * (1 - THREE.MathUtils.smoothstep(age, ALARM_SECONDS - 1.8, ALARM_SECONDS))
    return Math.max(pressed, alarm.drill)
}

export const SHAFT_LAMPS = { rows: [-8, -3, 3, 9, 14.5], around: 18 }

const AT = 'varying vec3 vAt; varying float vFacing; void main(){ vAt = position; vFacing = abs((normalMatrix * normal).z); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'

// Laid over the shaft's concrete: under and over every lamp a fan of light,
// the pit's red creeping up from below, and with the burn the whole wall ablaze.
export const shaftLightMaterial = () => new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, burn: { value: 0 }, warn: { value: 0 } },
    vertexShader: AT,
    fragmentShader: /* glsl */`uniform float time; uniform float burn; uniform float warn; varying vec3 vAt; varying float vFacing;
${GLSL_NOISE}
float row(float dx, float dy) { float wide = 0.12 + 0.62 * abs(dy); return exp(-dx * dx / (wide * wide)) * exp(-abs(dy) * 0.62) * smoothstep(0.0, 0.25, abs(dy)); }
void main() {
    float around = atan(vAt.z, vAt.x) / 6.28318 * ${SHAFT_LAMPS.around}.0;
    float dx = (fract(around + 0.5) - 0.5) * 1.75;
    float light = ${SHAFT_LAMPS.rows.map(y => `row(dx, vAt.y - ${y.toFixed(1)})`).join(' + ')};
    // Old concrete: stained, streaked, dark in the pour seams.
    float wear = 0.45 + 0.75 * kitNoise(vec3(around * 1.6, vAt.y * 0.35, 1.0)) * (0.6 + 0.6 * kitNoise(vec3(around * 7.0, vAt.y * 1.8, 5.0)));
    wear *= 1.0 - 0.6 * smoothstep(0.05, 0.0, abs(fract(vAt.y / 1.5) - 0.5) * 1.5);
    vec3 colour = vec3(1.0, 0.56, 0.24) * light * 0.5;
    colour += vec3(1.0, 0.24, 0.05) * smoothstep(3.0, -12.0, vAt.y) * 0.55;
    colour += vec3(1.0, 0.06, 0.03) * warn * 0.42;
    float roil = kitFbm(vec3(around * 0.9, vAt.y * 0.3 - time * 3.0, time * 0.7));
    colour += mix(vec3(1.0, 0.16, 0.02), vec3(1.0, 0.5, 0.14), smoothstep(8.0, -6.0, vAt.y) * roil * 1.4) * burn * smoothstep(17.0, -4.0, vAt.y) * (0.18 + 0.85 * roil);
    gl_FragColor = vec4(colour * wear, 1.0);
    #include <colorspace_fragment>
}`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, fog: false, toneMapped: false,
})

// A flared sleeve of fire round the rocket, from the pit up past the deck.
export const EXHAUST = { low: -13, high: 7 }
export function exhaustGeometry() {
    const height = EXHAUST.high - EXHAUST.low
    return new THREE.CylinderGeometry(2.9, 1.7, height, 40, 1, true).translate(0, EXHAUST.low + height / 2, 0)
}

// `reach` is how far up it the fire climbs (0..1); tongues tear off its top.
export const exhaustMaterial = () => new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, burn: { value: 0 }, reach: { value: 0 } },
    vertexShader: AT,
    fragmentShader: /* glsl */`uniform float time; uniform float burn; uniform float reach; varying vec3 vAt; varying float vFacing;
${GLSL_NOISE}
void main() {
    float h = (vAt.y - ${EXHAUST.low.toFixed(1)}) / ${(EXHAUST.high - EXHAUST.low).toFixed(1)};
    vec2 ring = normalize(vAt.xz);
    float lick = kitFbm(vec3(ring * 2.6, vAt.y * 0.34 - time * 4.6));
    float fine = kitFbm(vec3(ring * 6.5 + 4.0, vAt.y * 0.8 - time * 8.0));
    float heat = reach * 1.25 - h + (lick - 0.5) * 1.1 + (fine - 0.5) * 0.45;
    float body = smoothstep(0.0, 0.42, heat) * smoothstep(0.05, 0.55, vFacing);
    vec3 colour = mix(vec3(0.8, 0.07, 0.005), vec3(1.0, 0.34, 0.03), smoothstep(0.05, 0.4, heat));
    colour = mix(colour, vec3(1.0, 0.78, 0.36), smoothstep(0.45, 1.1, heat));
    gl_FragColor = vec4(colour * body * burn, 1.0);
    #include <colorspace_fragment>
}`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false,
})
