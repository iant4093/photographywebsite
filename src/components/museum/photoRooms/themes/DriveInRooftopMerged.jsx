import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import { transform } from './DriveInRooftopParts'

// Merged part sets (see DriveInRooftopParts.js) as meshes.

// Draws merged parts: one mesh per material key present in both.
export function Merged({ parts, materials, name, position, rotation, renderOrder = 0 }) {
    useLayoutEffect(() => () => Object.values(parts).forEach(geometry => geometry.dispose()), [parts])
    return <group name={name} position={position} rotation={rotation}>
        {Object.entries(parts).map(([key, geometry]) => materials[key]
            && <mesh key={key} geometry={geometry} material={materials[key]} renderOrder={materials[key].transparent ? Math.max(renderOrder, 2) : renderOrder} />)}
    </group>
}

// A merged part set placed many times (one InstancedMesh per material key).
export function MergedInstances({ parts, materials, items, name }) {
    useLayoutEffect(() => () => Object.values(parts).forEach(geometry => geometry.dispose()), [parts])
    const matrices = useMemo(() => items.map(({ position, rotation, scale }) => transform(position, rotation, scale)), [items])
    return <group name={name}>
        {Object.entries(parts).map(([key, geometry]) => materials[key]
            && <InstancedParts key={key} geometry={geometry} material={materials[key]} matrices={matrices} />)}
    </group>
}

function InstancedParts({ geometry, material, matrices }) {
    const mesh = useMemo(() => {
        const result = new THREE.InstancedMesh(geometry, material, matrices.length)
        matrices.forEach((matrix, index) => result.setMatrixAt(index, matrix))
        result.instanceMatrix.needsUpdate = true
        result.frustumCulled = false
        if (material.transparent) result.renderOrder = 2
        return result
    }, [geometry, material, matrices])
    useLayoutEffect(() => () => mesh.dispose(), [mesh])
    return <primitive object={mesh} />
}
