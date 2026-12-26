import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Instances as Copies } from '../kit'
import { few, placed, placeOf } from './placedCopies'

// kit.jsx's Instances, for shapes that stay where they are put.
export function Instances({ geometry, material, items, castShadow = false }) {
    const bake = items.length > 0 && few(geometry, material, items.length)
    const shape = useMemo(() => {
        if (!bake) return null
        return placed(geometry, items.map(placeOf), { colours: items.some(item => item.color) ? items.map(item => new THREE.Color(item.color ?? '#ffffff')) : null, material })
    }, [bake, geometry, items, material])
    useLayoutEffect(() => () => shape?.dispose(), [shape])
    return shape ? <mesh geometry={shape} material={material} castShadow={castShadow} dispose={null} /> : <Copies geometry={geometry} material={material} items={items} castShadow={castShadow} />
}
