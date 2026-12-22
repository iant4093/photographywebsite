import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { MUSEUM_SKY_STATE, MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'
import { createMuseumChandelierGeometry, museumChandelierGlows, museumChandelierSway } from '../../utils/museumChandeliers'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import MuseumGlows from './MuseumGlows'

// One reusable fixture geometry per surface, four draws for the whole hall.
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

const SWAY = [0, 0]
const MATRIX = new THREE.Matrix4()
const TURN = new THREE.Euler()
// Hangs one fitting from its hook, leaning by SWAY (times `loose` for the
// crystal, which swings a beat behind and further than its frame).
function hang(mesh, index, x, y, z, loose) {
    MATRIX.makeRotationFromEuler(TURN.set(SWAY[0] * loose, 0, SWAY[1] * loose)).setPosition(x, y, z)
    mesh?.setMatrixAt(index, MATRIX)
}

export default function MuseumChandeliers({ positions, ceilingY, materials }) {
    const glows = useMemo(() => museumChandelierGlows(positions, ceilingY), [ceilingY, positions])
    const brass = useRef(null)
    const opal = useRef(null)
    const light = useRef(null)
    const crystal = useRef(null)
    // How stirred the air is under each one, settling slowly.
    const stirs = useMemo(() => new Float32Array(positions.length), [positions])
    useFrame((_, delta) => {
        glowLike(opal.current, OPAL)
        glowLike(light.current, LIGHT)
        const { museumAmbientTime, museumAmbientMotion, museumVisitor } = MUSEUM_AMBIENT_UNIFORMS
        if (!museumAmbientMotion.value || !crystal.current) return
        const time = museumAmbientTime.value
        const visitor = museumVisitor.value
        positions.forEach(([x, z], index) => {
            const near = Math.max(0, 1 - Math.hypot(visitor.x - x, visitor.z - z) / 4) * visitor.w
            const step = Math.min(delta, 0.05)
            stirs[index] += (near - stirs[index]) * (1 - Math.exp(-step * (near > stirs[index] ? 1.4 : 0.35)))
            museumChandelierSway(time, index, stirs[index], SWAY)
            for (const mesh of [brass.current, opal.current, light.current]) hang(mesh, index, x, ceilingY, z, 1)
            museumChandelierSway(time - 0.35, index, stirs[index], SWAY)
            hang(crystal.current, index, x, ceilingY, z, 1.9)
        })
        for (const mesh of [brass.current, opal.current, light.current, crystal.current]) if (mesh) mesh.instanceMatrix.needsUpdate = true
    })

    useLayoutEffect(() => {
        const matrix = new THREE.Matrix4()
        positions.forEach(([x, z], index) => {
            matrix.makeTranslation(x, ceilingY, z)
            for (const mesh of [brass.current, opal.current, light.current, crystal.current]) mesh?.setMatrixAt(index, matrix)
        })
        for (const mesh of [brass.current, opal.current, light.current, crystal.current]) {
            if (!mesh) continue
            mesh.instanceMatrix.needsUpdate = true
            mesh.computeBoundingSphere()
        }
    }, [ceilingY, positions])

    if (!positions.length) return null
    return (
        <group>
            <instancedMesh ref={brass} args={[GEOMETRY.brass, undefined, positions.length]}>
                <meshStandardMaterial {...materials.brass} color="#ac8751" metalness={0.82} roughness={0.34} />
            </instancedMesh>
            <instancedMesh ref={opal} args={[GEOMETRY.opal, undefined, positions.length]}>
                <meshStandardMaterial {...materials.ceramic} color="#ece3d1" roughness={0.42} emissive="#ffe2b3" emissiveIntensity={0.84} />
            </instancedMesh>
            <instancedMesh ref={light} args={[GEOMETRY.light, undefined, positions.length]}>
                <meshStandardMaterial color="#fff2d5" roughness={0.55} emissive="#ffdc99" emissiveIntensity={1.5} side={THREE.DoubleSide} />
            </instancedMesh>
            {/* Set up exactly like the bowls' light, so it shares their shader:
                near-mirror facets with a touch of the lamps' warmth in them. */}
            <instancedMesh ref={crystal} args={[GEOMETRY.crystal, undefined, positions.length]}>
                <meshStandardMaterial color="#fff6e6" roughness={0.04} metalness={0.55} emissive="#ffdca6" emissiveIntensity={0.34} side={THREE.DoubleSide} />
            </instancedMesh>
            <MuseumGlows glows={glows} />
        </group>
    )
}
