/* eslint-disable react-refresh/only-export-components -- Glow billboards and two small hooks shared by the Aurora Tundra and the Observation Deck. */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { glowTexture } from '../kit'

// Many kit Glow sprites of one colour in one draw: camera-facing quads,
// `items` being [[x, y, z], size]; they look exactly like the sprites.
const plane = new THREE.PlaneGeometry(1, 1)
export function Glows({ items, color = '#ffffff', opacity = 1, softness = 1.6 }) {
    const mesh = useRef(null)
    const material = useMemo(() => {
        const result = new THREE.MeshBasicMaterial({ map: glowTexture(softness), color, transparent: true, opacity, depthWrite: false,
            blending: THREE.AdditiveBlending, toneMapped: false, fog: false })
        result.onBeforeCompile = shader => {
            shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
                mvPosition.xy += position.xy * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
                gl_Position = projectionMatrix * mvPosition;`)
        }
        result.customProgramCacheKey = () => 'glow-billboards'
        return result
    }, [color, opacity, softness])
    useEffect(() => () => material.dispose(), [material])
    useLayoutEffect(() => {
        const matrix = new THREE.Matrix4()
        items.forEach(([[x, y, z], size], index) => mesh.current.setMatrixAt(index, matrix.makeScale(size, size, 1).setPosition(x, y, z)))
        mesh.current.instanceMatrix.needsUpdate = true
    }, [items])
    return <instancedMesh ref={mesh} args={[plane, material, items.length]} renderOrder={4} frustumCulled={false} />
}

// Uses of a prop closer together than `seconds` are ignored.
export function useCooldown(seconds) {
    const last = useRef(-Infinity)
    return () => {
        const now = performance.now() / 1000
        if (now - last.current < seconds) return false
        last.current = now
        return true
    }
}

// A glow sprite whose brightness is set every frame (a flash, a glint).
export function useGlowSprite(color, softness = 1.6) {
    const material = useMemo(() => new THREE.SpriteMaterial({ map: glowTexture(softness), color, transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false, fog: false }), [color, softness])
    useEffect(() => () => material.dispose(), [material])
    return material
}
