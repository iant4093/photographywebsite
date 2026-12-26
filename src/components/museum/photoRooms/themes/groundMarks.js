import * as THREE from 'three'
import { lookMaterial, shaderFamily } from './shaderFamily'

// What lies on a floor as a stain over the floor's own light: twice what is
// there times this, so 0.5 leaves it be. Lit in their own right, marks would
// cost as much again as the floor, all over the room.
const LOOKS = {
    // A floor's stains, seams and painted lines.
    marks: {
        vertex: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragment: `uniform sampler2D map; uniform vec3 base; varying vec2 vUv;
            void main() { vec4 mark = texture2D(map, vUv); gl_FragColor = vec4(0.5 * (1.0 - mark.a + mark.rgb / base), 1.0); }`,
    },
    // Prints in snow, shaded by the way the light lies (winterTracks.js).
    prints: {
        vertex: /* glsl */`attribute vec4 track; uniform vec2 sun; varying vec2 vUv; varying vec2 vSun; varying float vStrength;
            void main() {
                vUv = uv;
                // The light, in the print's own axes (track: cos, sin, mirrored, strength).
                vSun = vec2((sun.x * track.x - sun.y * track.y) * track.z, -(sun.x * track.y + sun.y * track.x));
                vStrength = track.w;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                vStrength *= 1.0 - smoothstep(20.0, 34.0, gl_Position.w);
            }`,
        fragment: /* glsl */`uniform sampler2D map; varying vec2 vUv; varying vec2 vSun; varying float vStrength;
            void main() {
                vec4 press = texture2D(map, vUv);
                float slope = dot(press.xy * 2.0 - 1.0, vSun);
                float shade = slope * (slope > 0.0 ? 0.2 : 0.34) - press.z * 0.15;
                gl_FragColor = vec4(0.5 + (vec3(shade) + vec3(-0.035, -0.005, 0.045) * press.z) * vStrength, 1.0);
            }`,
    },
}
export const STAIN_LOOKS = shaderFamily(LOOKS)
export const stainMaterial = (look, uniforms, settings) => lookMaterial(STAIN_LOOKS, look, { uniforms,
    blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, ...settings })

// `base` is the colour of the floor they were painted for (as the eye has it).
export const marksMaterial = (map, base = [0.4, 0.385, 0.355], units = -4) => stainMaterial('marks', { map: { value: map }, base: { value: new THREE.Vector3(...base) } },
    { polygonOffsetFactor: -1, polygonOffsetUnits: units })
