/* eslint-disable react-hooks/immutability -- The wind's clock runs in place every frame. */
import { useLayoutEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE } from '../kit'
import { prefersReducedMotion } from './roomLife'
import { ROOM_GUST, roomWindUniform } from './roomWind'

// Loose snow streaming low over the ground: long ropes of it that snake
// downwind, thicken as a gust goes by and die away. Two thin layers that rise
// and fall with the snow (`heightAt`), one draw.
export function Spindrift({ low: [x0, z0], high: [x1, z1], wind: [wx, wz], heightAt, color = '#eef5ff', opacity = 0.8 }) {
    const geometry = useMemo(() => {
        const layers = [0.05, 0.24].map(y => {
            const layer = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.round((x1 - x0) / 1.6), Math.round((z1 - z0) / 1.6)).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2)
            const at = layer.getAttribute('position')
            const uv = layer.getAttribute('uv')
            for (let index = 0; index < at.count; index += 1) {
                const [x, z] = [at.getX(index), at.getZ(index)]
                // Clear of the ridges between its own points.
                at.setY(index, y + Math.max(...[[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]].map(([dx, dz]) => heightAt(x + dx, z + dz) ?? 0)))
                uv.setX(index, y)
            }
            return layer
        })
        const merged = mergeGeometries(layers)
        layers.forEach(layer => layer.dispose())
        return merged
    }, [x0, z0, x1, z1, heightAt])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { museumAmbientTime: roomWindUniform, time: { value: 0 }, colour: { value: new THREE.Color(color) }, opacity: { value: opacity }, wind: { value: new THREE.Vector2(wx, wz) }, room: { value: new THREE.Vector4(x0, z0, x1, z1) } },
        vertexShader: 'varying vec3 vAt; void main() { vAt = vec3(position.x, uv.x, position.z); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */`uniform float time; uniform vec3 colour; uniform float opacity; uniform vec2 wind; uniform vec4 room; varying vec3 vAt;
            ${GLSL_NOISE}
            ${ROOM_GUST}
            void main() {
                float along = dot(vAt.xz, wind);
                float across = dot(vAt.xz, vec2(-wind.y, wind.x));
                float gust = smoothstep(0.42, 0.78, kitNoise(vec3(along * 0.07 - time * 0.42, across * 0.09, time * 0.05)) + 0.3 * roomGust(vAt.xz, museumAmbientTime) - 0.08);
                if (gust < 0.01) discard;
                // Ropes that waver from side to side as they run.
                float weave = across + 0.55 * sin(along * 0.5 - time * 2.1) + 0.9 * kitNoise(vec3(along * 0.22 - time * 0.9, across * 0.3, 3.0));
                float rope = kitNoise(vec3(along * 0.34 - time * 2.6, weave * 2.3, vAt.y * 9.0));
                float fine = kitNoise(vec3(along * 1.6 - time * 7.5, weave * 8.0, 7.0));
                vec2 inside = min(vAt.xz - room.xy, room.zw - vAt.xz);
                float a = smoothstep(0.48, 0.82, rope) * (0.45 + 0.75 * fine) * gust * smoothstep(0.0, 4.0, min(inside.x, inside.y)) * (vAt.y > 0.2 ? 0.45 : 1.0);
                gl_FragColor = vec4(colour, a * opacity * smoothstep(1.0, 3.0, length(cameraPosition - vAt)));
                #include <colorspace_fragment>
            }`,
        transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide,
    }), [color, opacity, wx, wz, x0, z0, x1, z1])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const pace = useMemo(() => prefersReducedMotion() ? 0.12 : 1, [])
    useFrame(({ clock }) => { material.uniforms.time.value = clock.elapsedTime * pace })
    return <mesh name="spindrift" geometry={geometry} material={material} renderOrder={3} />
}
