import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useTime } from '../kit'
import { film, filmMaterial } from './filmLooks'

// A soft cone of light with dust turning in it (a sunbeam, a projector's beam),
// `from` its narrow end `to` its wide one. `melt`: how much of its far end
// fades away (0 to 1), for one seen from inside or against the sky. As kit.jsx
// has it for the rooms indoors, in the shader the outdoor rooms have already.
export function Shaft({ from, to, radiusFrom = 0.05, radiusTo = 2, color = '#fff2d8', opacity = 0.12, melt = 0 }) {
    const { geometry, position, quaternion } = useMemo(() => {
        const a = new THREE.Vector3(...from)
        const b = new THREE.Vector3(...to)
        const direction = b.clone().sub(a)
        return {
            geometry: film(new THREE.CylinderGeometry(radiusTo, radiusFrom, direction.length(), 32, 1, true)),
            position: a.add(b).multiplyScalar(0.5),
            quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()),
        }
    }, [from, to, radiusFrom, radiusTo])
    const material = useMemo(() => filmMaterial('shaft', { colour: { value: new THREE.Color(color) }, opacity: { value: opacity }, time: { value: 0 }, melt: { value: melt } },
        { blending: THREE.AdditiveBlending }), [color, opacity, melt])
    useTime([material])
    useLayoutEffect(() => () => geometry.dispose(), [geometry])
    useLayoutEffect(() => () => material.dispose(), [material])
    return <mesh geometry={geometry} material={material} position={position} quaternion={quaternion} renderOrder={6} />
}
