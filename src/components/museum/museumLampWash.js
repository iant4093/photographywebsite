import { earlyEffect } from './museumOneEffect'
import * as THREE from 'three'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'

// Paintings hang at 2.65 m with their picture-light diffuser at 3.92 m,
// 0.52 m off the wall. The wash is the light that grazes the wallpaper
// around the frame: brightest just below the lamp, widening and falling off
// with distance, with only a short upward spill. Additive on the dark paper
// and depth-tested behind the frame, so it costs one small quad per picture.
export const WASH_SIZE = [5.2, 4.6]
export const WASH_BOTTOM_Y = 0.3
const PICTURE_LIGHT_WASH = Object.freeze({ lampY: 3.92, size: WASH_SIZE, bottomY: WASH_BOTTOM_Y })
// Picture lights carry more of the room at night and stutter with the rare
// flicker (lampGain). Walking up to a picture, its light warms and brightens
// a little, and settles again as the visitor moves on.
const WASH_UNIFORMS = {
    museumVisitor: MUSEUM_AMBIENT_UNIFORMS.museumVisitor,
    lampGain: MUSEUM_SKY_UNIFORMS.lampGain,
    lampWarmth: MUSEUM_SKY_UNIFORMS.lampWarmth,
}

// Built directly: a JSX `uniforms` prop would copy the shared uniforms.
const wash = (red, green, blue) => new THREE.ShaderMaterial({
    uniforms: { ...WASH_UNIFORMS, washTint: { value: new THREE.Color(red, green, blue) } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
    uniform vec4 museumVisitor;
    varying vec2 vUv;
    varying float vNear;
    void main() {
        vUv = uv;
        vec3 center = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vNear = 1.0 - smoothstep(1.4, 4.2, distance(center.xz, museumVisitor.xz));
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    }
`,
    fragmentShader: `
    uniform float lampGain;
    uniform float lampWarmth;
    uniform vec3 washTint;
    varying vec2 vUv;
    varying float vNear;
    void main() {
        float x = (vUv.x - 0.5) * ${WASH_SIZE[0].toFixed(2)};
        float y = ${WASH_BOTTOM_Y.toFixed(2)} + vUv.y * ${WASH_SIZE[1].toFixed(2)};
        float drop = ${PICTURE_LIGHT_WASH.lampY.toFixed(2)} - y;
        float below = max(drop, 0.0);
        float spread = 1.1 + below * 0.6;
        float cone = exp(-1.6 * (x / spread) * (x / spread));
        float falloff = drop >= 0.0
            ? 1.0 / (1.0 + below * below * 0.3)
            : exp(drop * 7.0) * 0.45;
        // Soft limits: the dado rail below and the quad edges.
        float limits = smoothstep(0.55, 1.2, y) * smoothstep(0.0, 0.12, 1.0 - vUv.y)
            * smoothstep(0.0, 0.1, vUv.x) * smoothstep(0.0, 0.1, 1.0 - vUv.x);
        vec3 color = mix(vec3(0.98, 0.74, 0.47), vec3(1.0, 0.66, 0.36), clamp(lampWarmth * 0.5 + vNear * 0.6, 0.0, 1.0));
        float gain = lampGain * (1.0 + 0.35 * vNear);
        gl_FragColor = vec4(color * washTint, cone * falloff * limits * 0.5 * gain);
    }
`,
})
export const WASH_MATERIAL = earlyEffect(wash(1, 1, 1), 'repeated')
// On the red damask away from the pictures: what the cloth gives back of the light.
export const DAMASK_WASH_MATERIAL = wash(0.8, 0.32, 0.25)
export const DYED_WASH_MATERIALS = { green: wash(0.3, 0.52, 0.34), blue: wash(0.26, 0.36, 0.6), plum: wash(0.55, 0.3, 0.42), teal: wash(0.26, 0.48, 0.5), ochre: wash(0.66, 0.46, 0.2), slate: wash(0.42, 0.46, 0.52), midnight: wash(0.3, 0.33, 0.62) }
