import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { MUSEUM_SKY_STATE, MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'
import { createMuseumChandelierGeometry, museumChandelierGlows } from '../../utils/museumChandeliers'
import MuseumGlows from './MuseumGlows'
import { museumFinish } from '../../utils/museumGalleryFinish'

// Tarnish and turning lines over the brushed-brass map.
const CHANDELIER_BRASS = museumFinish('brass')

// One reusable fixture geometry per surface, three draws for the whole hall.
// These module-owned geometries survive room visibility changes and are never
// rebuilt or uploaded while the visitor moves through the museum.
const GEOMETRY = createMuseumChandelierGeometry()
// The bowls' glow: a little warmer and brighter at night (and late December),
// dimmed with the rare flicker. Colours eased in place, no allocations.
const OPAL = { intensity: 0.84, color: new THREE.Color('#ffe2b3'), warm: new THREE.Color('#ffcf94') }
const LIGHT = { intensity: 1.5, color: new THREE.Color('#ffdc99'), warm: new THREE.Color('#ffc479') }
function glowLike(mesh, look) {
    const material = mesh?.material
    if (!material) return
    material.emissiveIntensity = look.intensity * MUSEUM_SKY_STATE.lamps
    material.emissive.copy(look.color).lerp(look.warm, MUSEUM_SKY_UNIFORMS.lampWarmth.value * 0.6)
}

export default function MuseumChandeliers({ positions, ceilingY, materials }) {
    const glows = useMemo(() => museumChandelierGlows(positions, ceilingY), [ceilingY, positions])
    const brass = useRef(null)
    const opal = useRef(null)
    const light = useRef(null)
    useFrame(() => {
        glowLike(opal.current, OPAL)
        glowLike(light.current, LIGHT)
    })

    useLayoutEffect(() => {
        const matrix = new THREE.Matrix4()
        positions.forEach(([x, z], index) => {
            matrix.makeTranslation(x, ceilingY, z)
            for (const mesh of [brass.current, opal.current, light.current]) mesh?.setMatrixAt(index, matrix)
        })
        for (const mesh of [brass.current, opal.current, light.current]) {
            if (!mesh) continue
            mesh.instanceMatrix.needsUpdate = true
            mesh.computeBoundingSphere()
        }
    }, [ceilingY, positions])

    if (!positions.length) return null
    return (
        <group>
            <instancedMesh ref={brass} args={[GEOMETRY.brass, undefined, positions.length]}>
                <meshStandardMaterial {...materials.brass} color="#ac8751" metalness={0.82} roughness={0.34} {...CHANDELIER_BRASS} />
            </instancedMesh>
            <instancedMesh ref={opal} args={[GEOMETRY.opal, undefined, positions.length]}>
                <meshStandardMaterial {...materials.ceramic} color="#ece3d1" roughness={0.42} emissive="#ffe2b3" emissiveIntensity={0.84} />
            </instancedMesh>
            <instancedMesh ref={light} args={[GEOMETRY.light, undefined, positions.length]}>
                <meshStandardMaterial color="#fff2d5" roughness={0.55} emissive="#ffdc99" emissiveIntensity={1.5} side={THREE.DoubleSide} />
            </instancedMesh>
            <MuseumGlows glows={glows} />
        </group>
    )
}
