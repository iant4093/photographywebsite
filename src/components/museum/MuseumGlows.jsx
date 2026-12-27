import { earlyEffect } from './museumOneEffect'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'

// Camera-facing additive halos stand in for bloom around practical lights:
// one draw per fixture family, no post-processing pass. Each quad is pulled
// toward the viewer (and shrunk to keep its apparent size) so the glow
// overlays its own lamp instead of being cut by brass, shades or the vault.
// Additive blending needs no sorting, and the falloff reaches zero before
// the quad edge, so there is never a visible disc. Distance fades follow the
// hall fog. Lamps carry more of the room at night (lampGain, which also
// carries the rare flicker), and a fitting brightens a little as the visitor
// comes into its part of the hall or wing.
const GLOW_VERTEX = `
    attribute vec4 glowCenter;
    attribute float glowStrength;
    uniform vec4 museumVisitor;
    uniform float lampGain;
    varying vec2 vOffset;
    varying float vStrength;
    void main() {
        vec4 view = viewMatrix * vec4(glowCenter.xyz, 1.0);
        float viewDistance = length(view.xyz);
        float pull = min(glowCenter.w * 0.8, max(0.0, viewDistance - 0.4));
        float shrink = (viewDistance - pull) / viewDistance;
        view.xyz *= shrink;
        view.xy += position.xy * glowCenter.w * shrink;
        gl_Position = projectionMatrix * view;
        vOffset = position.xy;
        float near = 1.0 - smoothstep(2.5, 8.0, distance(glowCenter.xz, museumVisitor.xz));
        vStrength = glowStrength * lampGain * (1.0 + 0.22 * near)
            * smoothstep(0.8, 2.5, viewDistance) * (1.0 - smoothstep(24.0, 60.0, viewDistance));
    }
`
const GLOW_FRAGMENT = `
    uniform float lampWarmth;
    varying vec2 vOffset;
    varying float vStrength;
    void main() {
        float radius = dot(vOffset, vOffset);
        float glow = exp(-radius * 4.5) * (1.0 - smoothstep(0.55, 1.0, radius));
        vec3 color = mix(vec3(1.0, 0.8, 0.54), vec3(1.0, 0.7, 0.4), lampWarmth);
        gl_FragColor = vec4(color, glow * vStrength * 0.32);
    }
`
// Built directly (a JSX `uniforms` prop would copy the shared uniforms); one
// material and program for every family of glows.
const GLOW_MATERIAL = earlyEffect(new THREE.ShaderMaterial({
    uniforms: {
        museumVisitor: MUSEUM_AMBIENT_UNIFORMS.museumVisitor,
        lampGain: MUSEUM_SKY_UNIFORMS.lampGain,
        lampWarmth: MUSEUM_SKY_UNIFORMS.lampWarmth,
    },
    vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
}))

// glows: [{ position: [x, y, z], radius, strength }] in world space.
export default function MuseumGlows({ glows }) {
    const geometry = useMemo(() => {
        // Own quad buffers: disposing this geometry must not free another's.
        const quad = new THREE.PlaneGeometry(2, 2)
        const next = new THREE.InstancedBufferGeometry()
        next.index = quad.index
        next.setAttribute('position', quad.getAttribute('position'))
        next.setAttribute('glowCenter', new THREE.InstancedBufferAttribute(
            Float32Array.from(glows.flatMap(glow => [...glow.position, glow.radius])), 4,
        ))
        next.setAttribute('glowStrength', new THREE.InstancedBufferAttribute(
            Float32Array.from(glows.map(glow => glow.strength)), 1,
        ))
        next.instanceCount = glows.length
        // Quads are placed in the shader, so bound the halo centers directly.
        // The margin covers the halo radius plus its pull toward the camera.
        if (glows.length) {
            const bounds = new THREE.Box3().setFromPoints(glows.map(glow => new THREE.Vector3(...glow.position)))
            next.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere())
            next.boundingSphere.radius += 2 * Math.max(...glows.map(glow => glow.radius))
        }
        return next
    }, [glows])
    useEffect(() => () => geometry.dispose(), [geometry])
    if (!glows.length) return null
    return (
        <mesh geometry={geometry} material={GLOW_MATERIAL} renderOrder={6} />
    )
}
