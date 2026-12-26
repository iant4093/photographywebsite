/* eslint-disable react-hooks/immutability -- The light eases to a new photo in place. */
import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { glowTexture } from '../kit'
import { RoomPaint } from './roomPaint'
import { lightOfPhoto } from './roomPhotoLight'

// The photo's light on the floor before it: as wide as the picture, in its
// own hue, and as strong as the picture is bright (roomPhotoLight.js).
export function PhotoLight({ photo, width, z, deep = 7, y = 0.017, most = 0.45 }) {
    const material = useMemo(() => new RoomPaint({ map: glowTexture(1.3), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }), [])
    const goal = useMemo(() => ({ color: new THREE.Color(), opacity: 0 }), [])
    useEffect(() => () => material.dispose(), [material])
    useFrame((_, delta) => {
        lightOfPhoto(goal, photo?.tint, most)
        const ease = 1 - Math.exp(-Math.min(delta, 0.1) * 3)
        material.color.lerp(goal.color, ease)
        material.opacity += (goal.opacity - material.opacity) * ease
    })
    return <mesh material={material} position={[0, y, z]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2} userData={{ dynamic: true }}><planeGeometry args={[width + 3.5, deep]} /></mesh>
}
