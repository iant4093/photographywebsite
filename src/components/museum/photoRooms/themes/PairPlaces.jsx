/* eslint-disable react-refresh/only-export-components -- Where the places are belongs beside their light. */
import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { glowTexture } from '../kit'
import { RoomPaint } from './roomPaint'
import { createPair, stepPair } from './roomPair'

// The two places in each room (see roomPair.js): either side of the lair's
// seal, of the octopus in the reef's mosaic, and of the starship's holotable.
export const PAIRS = { lair: [[-2.55, -8], [2.55, -8]], reef: [[-1.9, -13.4], [1.9, -13.4]], starship: [[-2.6, -9.4], [2.6, -9.4]] }

// A light on the floor at each: barely there, till somebody stands on one;
// then the other beats, asking for company. `pair` carries the charge to
// whatever the room does with it; `onFull` runs as it fills.
export function PairPlaces({ room, pair, color, active, onFull }) {
    const places = PAIRS[room]
    const materials = useMemo(() => places.map(() => new RoomPaint({ map: glowTexture(1.3), color, transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false, fog: false })), [places, color])
    useEffect(() => () => materials.forEach(material => material.dispose()), [materials])
    useFrame(({ clock, camera }, delta) => {
        if (!active) return
        const t = clock.elapsedTime
        const dt = Math.min(delta, 0.05)
        if (stepPair(pair, places, camera.position, dt, t)) onFull?.()
        materials.forEach((material, index) => {
            const calling = pair.alone === 1 - index ? 0.35 + 0.35 * Math.sin(t * 4.4) : 0
            const goal = 0.1 + (pair.alone === index ? 0.4 : 0) + calling + 0.6 * pair.charge
            material.opacity += (goal - material.opacity) * (1 - Math.exp(-dt * 7))
        })
    })
    return <group userData={{ dynamic: true }}>
        {places.map(([x, z], index) => <mesh key={index} material={materials[index]} position={[x, 0.021, z]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}><planeGeometry args={[1.7, 1.7]} /></mesh>)}
    </group>
}
export { createPair }
