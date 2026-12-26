import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { MUSEUM_HALL_SIGHT } from '../../utils/museumHallReach'
import { useMuseumCrowd } from './useMuseumCrowd'
import { museumHallMoldingLayout, museumVaultRosettes } from '../../utils/museumMoldings'
import { createMuseumVaultPanelGeometry, museumVaultPainting } from './museumVaultPainting'

export default function MuseumVaultPaintings({ layout }) {
    const mesh = useRef(null)
    const panels = useMemo(() => {
        const { ribs, chandelierZs, rosettes } = museumHallMoldingLayout(layout)
        // As deep as its bay, less the ribs' own width.
        return museumVaultRosettes(ribs, chandelierZs).map(({ depth }, index) => rosettes[index].matrix.clone().scale(new THREE.Vector3(1, 1, depth - 0.34)))
    }, [layout])
    const geometry = useMemo(() => createMuseumVaultPanelGeometry(), [])
    useEffect(() => () => geometry.dispose(), [geometry])
    useLayoutEffect(() => {
        panels.forEach((matrix, index) => mesh.current.setMatrixAt(index, matrix))
        mesh.current.instanceMatrix.needsUpdate = true
        mesh.current.computeBoundingSphere()
    }, [panels])
    const places = useMemo(() => panels.map(({ elements }) => ({ x: elements[12], z: elements[14] })), [panels])
    useMuseumCrowd({ near: () => [mesh.current], places, made: panels, sight: MUSEUM_HALL_SIGHT })
    if (!panels.length) return null
    const map = museumVaultPainting()
    return <instancedMesh ref={mesh} name="museum-vault-paintings" args={[geometry, undefined, panels.length]}>
        <meshStandardMaterial map={map} emissiveMap={map} emissive="#ffe2b8" emissiveIntensity={0.16} roughness={0.7} side={THREE.DoubleSide} />
    </instancedMesh>
}
