import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { seeded } from '../kit'
import { ROOM_GUST, roomWindUniform } from './roomWind'

// Snow shaken off the trees: as a gust goes by, each of the `from` places
// ([x, y, z]) lets go of a puff of it that hangs, thins and blows away downwind. Worked out
// wholly in the shader from when it was let go, so it costs one small draw.
export function BoughSnow({ from, each = 18, color = '#f0f5ff', opacity = 0.9 }) {
    const geometry = useMemo(() => {
        const random = seeded(88)
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.Float32BufferAttribute(from.flatMap(at => Array.from({ length: each }, () => at)).flat(), 3))
        result.setAttribute('seed', new THREE.Float32BufferAttribute(Array.from({ length: from.length * each * 4 }, random), 4))
        return result
    }, [from, each])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { museumAmbientTime: roomWindUniform, colour: { value: new THREE.Color(color) }, opacity: { value: opacity }, pixels: { value: 400 } },
        vertexShader: /* glsl */`attribute vec4 seed; uniform float pixels; varying float vAlpha; varying float vGrain; ${ROOM_GUST}
            void main() {
                float life = 4.2 + seed.y * 2.0;
                float age = fract(museumAmbientTime / life + seed.w) * life;
                float gust = roomGust(position.xz, museumAmbientTime - age);
                vec3 at = position + (seed.xyz - 0.5) * vec3(2.6, 0.9, 2.6);
                vGrain = step(0.36, seed.z);
                at.y -= age * 0.28 + age * age * mix(0.07, 0.2, vGrain);
                at.xz += vec2(0.87, 0.49) * age * (0.35 + 1.25 * gust) * (0.55 + 0.7 * seed.x);
                at.xz += 0.18 * vec2(sin(age * 2.3 + seed.x * 40.0), cos(age * 1.9 + seed.z * 40.0));
                vAlpha = smoothstep(0.35, 0.8, gust) * smoothstep(0.0, 0.3, age) * (1.0 - smoothstep(life * 0.45, life * 0.95, age)) * smoothstep(0.0, 0.5, at.y);
                vec4 mv = modelViewMatrix * vec4(at, 1.0);
                gl_Position = vAlpha > 0.004 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
                gl_PointSize = min(mix(180.0, 11.0, vGrain), mix(0.7 + age * 0.45, 0.07 + 0.08 * seed.x, vGrain) * pixels * projectionMatrix[1][1] / max(0.5, -mv.z));
            }`,
        fragmentShader: /* glsl */`uniform vec3 colour; uniform float opacity; varying float vAlpha; varying float vGrain;
            void main() {
                float r = length(gl_PointCoord - 0.5) * 2.0;
                gl_FragColor = vec4(colour, vAlpha * opacity * mix(0.5 * pow(max(0.0, 1.0 - r), 1.5), smoothstep(1.0, 0.5, r) * 1.7, vGrain));
                #include <colorspace_fragment>
            }`,
        transparent: true, depthWrite: false, fog: false, toneMapped: false,
    }), [color, opacity])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    return <points name="bough-snow" geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
}
