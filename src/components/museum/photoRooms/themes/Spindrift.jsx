/* eslint-disable react-hooks/immutability -- The wind's clock runs in place every frame. */
import { useLayoutEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { prefersReducedMotion } from './roomLife'
import { film, filmMaterial } from './filmLooks'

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
        return film(merged)
    }, [x0, z0, x1, z1, heightAt])
    const material = useMemo(() => filmMaterial('spindrift', { time: { value: 0 }, colour: { value: new THREE.Color(color) }, opacity: { value: opacity }, blow: { value: new THREE.Vector2(wx, wz) }, room: { value: new THREE.Vector4(x0, z0, x1, z1) } }), [color, opacity, wx, wz, x0, z0, x1, z1])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const pace = useMemo(() => prefersReducedMotion() ? 0.12 : 1, [])
    useFrame(({ clock }) => { material.uniforms.time.value = clock.elapsedTime * pace })
    return <mesh name="spindrift" geometry={geometry} material={material} renderOrder={3} />
}
