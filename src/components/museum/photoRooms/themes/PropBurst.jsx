/* eslint-disable react-hooks/immutability -- A burst runs on its own clock, in place. */
import { useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { seeded } from '../kit'
import { ROOM_GUST, roomWindUniform } from './roomWind'

// What flies when something is used: `ref.fire()` lets it go once from `at`.
//   sparks: bright flecks that leap, hang and twinkle out (bells, a match)
//   snow:   a puff knocked loose that bursts out and sifts down (leaves too: `color`)
//   smoke:  a wisp that climbs, curling, and thins away
//   drops:  a crown of water thrown up and falling back
// One shader for all four and one small draw each, worked out from its age;
// it is drawn from the start (nothing shows), so it is ready before its first use.
const KINDS = { sparks: 0, snow: 1, smoke: 2, drops: 3 }
const LASTS = { sparks: 2.4, snow: 2.6, smoke: 4.2, drops: 1.1 }

export function PropBurst({ ref, at, kind = 'sparks', count = 40, spread = [0.2, 0.1, 0.2], reach = 1, size = 1, color = '#ffd27a', colorB = null, opacity = 1 }) {
    const age = useRef(1e3)
    const geometry = useMemo(() => {
        const random = seeded(count * 7 + KINDS[kind])
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        result.setAttribute('seed', new THREE.Float32BufferAttribute(Array.from({ length: count * 4 }, random), 4))
        return result
    }, [count, kind])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { museumAmbientTime: roomWindUniform, age: { value: 1e3 }, kind: { value: KINDS[kind] }, lasts: { value: LASTS[kind] }, reach: { value: reach }, size: { value: size }, opacity: { value: opacity }, pixels: { value: 400 },
            spread: { value: new THREE.Vector3(...spread) }, colour: { value: new THREE.Color(color) }, colourB: { value: new THREE.Color(colorB ?? color) } },
        vertexShader: /* glsl */`attribute vec4 seed; uniform float age; uniform float kind; uniform float lasts; uniform float reach; uniform float size; uniform float pixels; uniform vec3 spread;
            varying float vAlpha; varying float vMix; ${ROOM_GUST}
            void main() {
                float wait = kind > 1.5 && kind < 2.5 ? seed.w * 0.42 : seed.w * 0.12;
                float t = age - wait * lasts;
                float life = lasts * (0.55 + 0.45 * seed.x) - wait * lasts * 0.5;
                float p = clamp(t / life, 0.0, 1.0);
                float turn = seed.y * 6.2832;
                vec3 out_ = vec3(cos(turn), 0.0, sin(turn));
                vec3 way = position + (seed.zxy - 0.5) * 2.0 * spread;
                float wide = 0.05;
                if (kind < 0.5) {
                    way += (out_ * (0.25 + 0.75 * seed.z) + vec3(0.0, 0.9 + 1.1 * seed.x, 0.0)) * reach * (1.0 - exp(-t * 2.6)) * 0.6 - vec3(0.0, 0.28 * t * t, 0.0);
                    wide = 0.055 * (0.6 + 0.8 * seed.x) * (0.55 + 0.45 * sin(t * (13.0 + 9.0 * seed.z) + seed.w * 30.0));
                } else if (kind < 1.5) {
                    way += (out_ * (0.35 + 0.65 * seed.z) + vec3(0.0, 0.2 + 0.9 * seed.x * seed.x, 0.0)) * reach * (1.0 - exp(-t * 3.4)) - vec3(0.0, 0.34 * t * t, 0.0);
                    wide = seed.z > 0.72 ? 0.3 + 0.5 * p : 0.035 + 0.045 * seed.x;
                } else if (kind < 2.5) {
                    way += vec3(sin(t * 1.7 + seed.w * 5.0) * 0.1 * t, t * (0.34 + 0.1 * seed.x) * reach, cos(t * 1.4 + seed.w * 5.0) * 0.08 * t);
                    wide = 0.07 + 0.2 * p;
                } else {
                    way += (out_ * (0.45 + 0.55 * seed.z) * t * 1.15 + vec3(0.0, (1.7 + 1.6 * seed.x) * t - 4.9 * t * t, 0.0)) * reach;
                    wide = 0.035 + 0.03 * seed.x;
                }
                way.xz += vec2(0.87, 0.49) * roomGust(vec2(0.0), museumAmbientTime) * t * t * 0.12 * (kind > 2.5 ? 0.0 : 1.0);
                vAlpha = t < 0.0 || p >= 1.0 ? 0.0 : smoothstep(0.0, 0.08, p) * (1.0 - smoothstep(0.55, 1.0, p)) * (kind > 0.5 && kind < 1.5 && wide > 0.25 ? 0.4 : 1.0);
                vMix = seed.w;
                vec4 mv = modelViewMatrix * vec4(way, 1.0);
                gl_Position = vAlpha > 0.003 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
                gl_PointSize = clamp(wide * size * pixels * projectionMatrix[1][1] / max(0.3, -mv.z), 1.5, 220.0);
            }`,
        fragmentShader: /* glsl */`uniform vec3 colour; uniform vec3 colourB; uniform float opacity; uniform float kind; varying float vAlpha; varying float vMix;
            void main() {
                float r = length(gl_PointCoord - 0.5) * 2.0;
                float a = kind < 0.5 ? pow(max(0.0, 1.0 - r), 1.6) * 1.6 : kind > 2.5 ? smoothstep(1.0, 0.4, r) : pow(max(0.0, 1.0 - r), 1.1);
                gl_FragColor = vec4(mix(colour, colourB, vMix) + (kind < 0.5 ? vec3(0.5) * smoothstep(0.4, 0.0, r) : vec3(0.0)), min(1.0, a * vAlpha * opacity));
                #include <colorspace_fragment>
            }`,
        transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: kind === 'sparks' ? THREE.AdditiveBlending : THREE.NormalBlending,
    }), [kind, reach, size, opacity, color, colorB, spread])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    useImperativeHandle(ref, () => ({ fire: () => { age.current = 0 } }), [])
    useFrame((_, delta) => {
        if (age.current > 20) return
        age.current += Math.min(delta, 0.05)
        material.uniforms.age.value = age.current
    })
    return <points geometry={geometry} material={material} position={at} frustumCulled={false} renderOrder={6} />
}
