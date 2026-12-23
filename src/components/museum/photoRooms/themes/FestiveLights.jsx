/* eslint-disable react-hooks/immutability -- The bulbs' clock runs in place every frame. */
import { useLayoutEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { prefersReducedMotion, useDaylight } from './roomLife'
import { ROOM_GUST, roomWindUniform } from './roomWind'
import { festiveGeometry } from './winterFestive'

// A room's lights for the end of the year, with the baubles and stars among
// them, in one draw (winterFestive.js makes the `items`). Every bulb breathes
// in its own time, and now and then a wave of brightness climbs the strings.
// By day they pale (or by `level()`, 0 to 1, in a room with its own hours).
export function FestiveLights({ items, level = null, visible = true }) {
    const daylight = useDaylight(visible)
    const geometry = useMemo(() => festiveGeometry(items), [items])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { museumAmbientTime: roomWindUniform, time: { value: 0 }, scale: { value: 400 }, level: { value: 1 }, calm: { value: prefersReducedMotion() ? 1 : 0 } },
        vertexShader: /* glsl */`attribute vec3 color; attribute vec4 bulb; ${ROOM_GUST} uniform float time; uniform float scale; uniform float calm; varying vec3 vColour; varying float vKind; varying float vBright; varying float vSmall;
            void main() {
                // Swinging with whatever they hang on as a gust goes by.
                float gust = roomGust(position.xz, museumAmbientTime);
                vec3 hung = position;
                hung.xz += vec2(0.87, 0.49) * bulb.w * gust * (0.055 + 0.06 * sin(time * 1.9 + position.x * 0.55 + position.z * 0.4)) * (1.0 - calm);
                vec4 mv = modelViewMatrix * vec4(hung, 1.0);
                gl_Position = projectionMatrix * mv;
                // A glow is no card to be sliced by the post it hangs on: tested as if it hung a little nearer.
                if (bulb.y < 0.5 || bulb.y > 1.5) {
                    vec4 front = projectionMatrix * vec4(mv.xy, min(-0.1, mv.z + bulb.x * 0.42), 1.0);
                    gl_Position.z = front.z / front.w * gl_Position.w;
                }
                float size = bulb.x * scale * projectionMatrix[1][1] / max(0.4, -mv.z);
                gl_PointSize = max(size, 2.0);
                float breath = 0.72 + 0.28 * sin(time * (0.7 + bulb.z * 1.3) + bulb.z * 43.0);
                float wave = pow(max(0.0, sin(position.y * 1.5 + position.x * 0.35 + position.z * 0.22 - time * 1.15)), 10.0);
                vBright = mix(breath + wave * 0.9, 0.9, calm);
                vSmall = min(1.0, size / 2.0);
                vColour = color; vKind = bulb.y;
            }`,
        // One over: a bauble hides what is behind it, a glow only adds to it.
        fragmentShader: /* glsl */`uniform float level; varying vec3 vColour; varying float vKind; varying float vBright; varying float vSmall;
            void main() {
                vec2 p = (gl_PointCoord - 0.5) * 2.0; p.y = -p.y;
                float r = length(p);
                vec4 seen;
                // Their power gone (a breaker flipped) only dark glass is left.
                float on = smoothstep(0.0, 0.22, level);
                if (vKind < 0.5) {
                    float core = smoothstep(0.17, 0.08, r);
                    float halo = pow(max(0.0, 1.0 - r), 3.4);
                    seen = vec4(vColour * halo * 0.75 * vBright * level * level + mix(vColour, vec3(1.0), 0.55) * core * (0.55 + 0.6 * vBright) * (0.06 + 0.94 * on), core * 0.9) * vSmall;
                } else if (vKind < 1.5) {
                    float edge = smoothstep(1.0, 0.9, r);
                    vec3 n = vec3(p, sqrt(max(0.0, 1.0 - r * r)));
                    float shade = 0.2 + 0.55 * max(0.0, dot(n, normalize(vec3(-0.4, 0.7, 0.6))));
                    float shine = pow(max(0.0, dot(n, normalize(vec3(-0.35, 0.5, 0.8)))), 60.0) + 0.5 * pow(max(0.0, dot(n, normalize(vec3(0.5, -0.45, 0.7)))), 30.0) * vBright;
                    seen = vec4(vColour * shade + vColour * pow(1.0 - n.z, 2.0) * 0.35 + vec3(1.0, 0.95, 0.85) * shine * 0.8, 1.0) * edge;
                } else {
                    // Five points, drawn from the middle, in a wide soft glow.
                    float a = atan(p.x, p.y);
                    float fold = abs(mod(a + 0.6283, 1.2566) - 0.6283);
                    float point = 0.46 * 0.42 / (0.46 * sin(fold) + 0.42 * 0.34 * cos(fold)) * 0.32;
                    float star = smoothstep(point + 0.03, point - 0.02, r);
                    float facet = 0.8 + 0.35 * sign(mod(a + 0.6283, 1.2566) - 0.6283) * 0.5;
                    seen = vec4(mix(vColour, vec3(1.0, 0.96, 0.85), 0.35) * star * facet * (0.2 + 1.05 * on) + vColour * pow(max(0.0, 1.0 - r), 2.2) * (0.5 + 0.25 * vBright) * on, star);
                }
                if (seen.r + seen.g + seen.b < 0.004) discard;
                gl_FragColor = seen;
                gl_FragColor.rgb = sRGBTransferOETF(vec4(min(gl_FragColor.rgb, 1.0), 1.0)).rgb;
            }`,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, transparent: true, depthWrite: false, toneMapped: false, fog: false,
    }), [])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    useFrame(({ clock, gl }) => {
        material.uniforms.time.value = clock.elapsedTime
        material.uniforms.scale.value = gl.domElement.height / 2
        material.uniforms.level.value = level ? level() : 1 - 0.6 * daylight.strength
    })
    return <points name="festive-lights" geometry={geometry} material={material} renderOrder={4} />
}
