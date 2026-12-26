/* eslint-disable react-hooks/immutability -- A burst runs on its own clock, in place. */
import { useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { seeded } from '../kit'
import { pointMaterial } from './pointLooks'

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
    const material = useMemo(() => pointMaterial('burst', { age: { value: 1e3 }, kind: { value: KINDS[kind] }, lasts: { value: LASTS[kind] }, reach: { value: reach }, size: { value: size }, opacity: { value: opacity }, pixels: { value: 400 },
            spread: { value: new THREE.Vector3(...spread) }, colour: { value: new THREE.Color(color) }, colourB: { value: new THREE.Color(colorB ?? color) } }, { blending: kind === 'sparks' ? THREE.AdditiveBlending : THREE.NormalBlending }), [kind, reach, size, opacity, color, colorB, spread])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    useImperativeHandle(ref, () => ({ fire: () => { age.current = 0 } }), [])
    useFrame((_, delta) => {
        if (age.current > 20) return
        age.current += Math.min(delta, 0.05)
        material.uniforms.age.value = age.current
    })
    return <points geometry={geometry} material={material} position={at} frustumCulled={false} renderOrder={6} />
}
