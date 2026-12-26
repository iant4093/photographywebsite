import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { swimmerMaterial } from './ReefCreatures'
import { prebuilt } from './roomPrebuild'

// What the schools keep clear of ({ x, y, z, reach }): the shark, the passing whale.
export const reefThreats = []
// How far a pair of visitors has woken the octopus (ReefTheme), 0 to 1;
// when the schools were last startled, and the wreck's lamp signalling (ReefLife's moments).
export const reefGuests = { pair: 0, startle: 0, signal: 0 }

// A set of one animal: an instanced mesh with the `swim` each one is drawn with.
export function useSwimmers(name, build, count) {
    const mesh = useMemo(() => {
        // The body is shared between visits; only the instances are this room's.
        const body = prebuilt(`reef-swimmer:${name}`, build)
        const geometry = new THREE.BufferGeometry()
        for (const key of Object.keys(body.attributes)) geometry.setAttribute(key, body.attributes[key])
        const swim = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4)
        swim.setUsage(THREE.DynamicDrawUsage)
        geometry.setAttribute('swim', swim)
        const result = new THREE.InstancedMesh(geometry, swimmerMaterial(), count)
        result.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        // (A colour each, as the weeds have: one shader for all, reefMoves.js.)
        result.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3)
        result.frustumCulled = false
        result.name = `reef-${name}`
        result.userData.swim = swim
        return result
    }, [name, build, count])
    useEffect(() => () => { mesh.geometry.dispose(); mesh.dispose() }, [mesh])
    return mesh
}
