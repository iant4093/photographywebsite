import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { seeded, useTime } from '../kit'
import { devicePixels, pointMaterial } from './pointLooks'

const WAYS = { dust: 0, snow: 1, rain: 1, ember: 2, firefly: 3 }
// Motes in a box (kit.jsx has the same for the rooms indoors, a shader for each kind).
export function Motes({ kind = 'dust', count = 200, low, high, size = 0.08, speed = 1, color = '#ffffff', colorB = null, opacity = 1, additive = true, seed = 3, wind = 0 }) {
    const geometry = useMemo(() => {
        const random = seeded(seed)
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        result.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(count * 4).map(() => random()), 4))
        return result
    }, [count, seed])
    // Keyed by value: the box comes as a fresh array with every render.
    const box = [...low, ...high].join(',')
    const material = useMemo(() => {
        const at = box.split(',').map(Number)
        return pointMaterial('motes', {
            time: { value: 0 }, low: { value: new THREE.Vector3(...at.slice(0, 3)) }, high: { value: new THREE.Vector3(...at.slice(3)) }, size: { value: size }, speed: { value: speed },
            way: { value: WAYS[kind] }, streak: { value: kind === 'rain' ? 1 : 0 }, carried: { value: wind }, pixelRatio: { value: devicePixels() },
            colour: { value: new THREE.Color(color) }, colourB: { value: new THREE.Color(colorB ?? color) }, opacity: { value: opacity },
        }, { blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending })
    }, [kind, box, size, speed, color, colorB, opacity, additive, wind])
    useTime([material])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
}
