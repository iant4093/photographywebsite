import { earlyEffect } from './museumOneEffect'
import * as THREE from 'three'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'
import { MUSEUM_DIMENSIONS } from '../../utils/museumLayout'

// Late December: strings of small warm lights swagged along the lobby walls
// under the cornice, gently twinkling. One additive point draw.
export const GARLAND = Object.freeze({ top: 5.78, sag: 0.36, spacing: 0.085, swags: 4, inset: 0.1 })

export function garlandPositions() {
    const wallX = MUSEUM_DIMENSIONS.hallHalfWidth - MUSEUM_DIMENSIONS.hallWallThickness / 2 - GARLAND.inset
    const front = MUSEUM_DIMENSIONS.lobbyFrontZ - 0.7
    const back = MUSEUM_DIMENSIONS.firstBayZ + MUSEUM_DIMENSIONS.baySpacing / 2 + 0.75
    const length = (front - back) / GARLAND.swags
    const points = []
    for (const side of [-1, 1]) {
        for (let swag = 0; swag < GARLAND.swags; swag += 1) {
            const count = Math.round(length / GARLAND.spacing)
            for (let index = 0; index < count; index += 1) {
                const s = index / count
                points.push(side * wallX, GARLAND.top - GARLAND.sag * Math.sin(Math.PI * s), front - (swag + s) * length)
            }
            // A short drop of lights where two swags meet.
            for (let index = 1; index <= 4; index += 1) {
                points.push(side * wallX, GARLAND.top - index * 0.09, front - swag * length)
            }
        }
    }
    return new Float32Array(points)
}

// Built directly so it shares the ambient clock and the lamps' gain.
export const GARLAND_MATERIAL = earlyEffect(new THREE.ShaderMaterial({
    uniforms: {
        museumAmbientTime: MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime,
        lampGain: MUSEUM_SKY_UNIFORMS.lampGain,
    },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
    uniform float museumAmbientTime;
    uniform float lampGain;
    varying float vGlow;
    varying float vTone;
    void main() {
        vec4 view = viewMatrix * modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        float seed = fract(sin(dot(position, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        vTone = seed;
        float twinkle = 0.7 + 0.3 * sin(museumAmbientTime * (0.6 + seed * 0.9) + seed * 40.0);
        float distance = -view.z;
        vGlow = twinkle * lampGain * (1.0 - smoothstep(30.0, 85.0, distance));
        gl_PointSize = clamp(120.0 / max(1.0, distance), 4.0, 22.0);
    }
`,
    fragmentShader: `
    varying float vGlow;
    varying float vTone;
    void main() {
        float radius = length(gl_PointCoord - 0.5) * 2.0;
        float core = 1.0 - smoothstep(0.0, 0.32, radius);
        float halo = exp(-radius * radius * 5.0) * (1.0 - smoothstep(0.7, 1.0, radius));
        vec3 warm = mix(vec3(1.0, 0.78, 0.46), vec3(1.0, 0.6, 0.3), step(0.62, vTone));
        gl_FragColor = vec4(warm, (core * 0.9 + halo * 0.35) * vGlow);
    }
`,
}), 'points')
