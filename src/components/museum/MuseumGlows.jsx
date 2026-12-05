import { useEffect, useMemo } from 'react'
import * as THREE from 'three'

// Camera-facing additive halos stand in for bloom around practical lights:
// one draw per fixture family, no post-processing pass. Each quad is pulled
// toward the viewer (and shrunk to keep its apparent size) so the glow
// overlays its own lamp instead of being cut by brass, shades or the vault.
// Additive blending needs no sorting, and the falloff reaches zero before
// the quad edge, so there is never a visible disc. Distance fades follow the
// hall fog.
const GLOW_VERTEX = `
    attribute vec4 glowCenter;
    attribute float glowStrength;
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
        vStrength = glowStrength * smoothstep(0.8, 2.5, viewDistance) * (1.0 - smoothstep(24.0, 60.0, viewDistance));
    }
`
const GLOW_FRAGMENT = `
    varying vec2 vOffset;
    varying float vStrength;
    void main() {
        float radius = dot(vOffset, vOffset);
        float glow = exp(-radius * 4.5) * (1.0 - smoothstep(0.55, 1.0, radius));
        gl_FragColor = vec4(1.0, 0.78, 0.5, glow * vStrength * 0.32);
    }
`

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
        <mesh geometry={geometry} renderOrder={6}>
            <shaderMaterial
                vertexShader={GLOW_VERTEX} fragmentShader={GLOW_FRAGMENT}
                transparent depthWrite={false} blending={THREE.AdditiveBlending}
            />
        </mesh>
    )
}
