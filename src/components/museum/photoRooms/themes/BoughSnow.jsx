import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { seeded } from '../kit'
import { pointMaterial } from './pointLooks'

// Snow shaken off the trees: as a gust goes by, each of the `from` places
// ([x, y, z]) lets go of a puff of it that hangs, thins and blows away downwind. Worked out
// wholly in the shader from when it was let go, so it costs one small draw.
export function BoughSnow({ from, each = 18, color = '#f0f5ff', opacity = 0.9 }) {
    const geometry = useMemo(() => {
        const random = seeded(88)
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.Float32BufferAttribute(from.flatMap(at => Array.from({ length: each }, () => at)).flat(), 3))
        result.setAttribute('seed', new THREE.Float32BufferAttribute(Array.from({ length: from.length * each * 4 }, random), 4))
        return result
    }, [from, each])
    const material = useMemo(() => pointMaterial('bough', { colour: { value: new THREE.Color(color) }, opacity: { value: opacity }, pixels: { value: 400 } }), [color, opacity])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    return <points name="bough-snow" geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
}
