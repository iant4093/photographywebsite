import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { MUSEUM_SKY_STATE, MUSEUM_SKY_UNIFORMS } from '../../utils/museumGallerySky'
import { museumTouch } from '../../utils/museumLayers'
import { createMuseumChandelierGeometry, createMuseumPlainChandelierGeometry, museumChandelierGlows, museumChandelierSway } from '../../utils/museumChandeliers'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import MuseumGlows from './MuseumGlows'
import { useWorldFrame } from './useWorldFrame'

// One reusable fixture geometry per surface, four draws for the whole hall, and three for the plain ones further off.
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

const PLAIN = createMuseumPlainChandelierGeometry()
const PARTS = ['brass', 'opal', 'light', 'crystal']

export default function MuseumChandeliers({ positions, ceilingY, materials, sight = null }) {
    const glows = useMemo(() => museumChandelierGlows(positions, ceilingY), [ceilingY, positions])
    const places = useMemo(() => positions.map(([x, z]) => ({ x, z, rx: 0.9, rz: 0.9, under: ceilingY - 1.9 })), [ceilingY, positions])
    const meshes = useRef({ near: {}, far: {} })
    // How stirred the air is under each one, settling slowly, and which are close enough to be drawn in full.
    const state = useRef({ stirs: [], close: [] })
    useWorldFrame(({ camera }, delta) => {
        const { near: here, far: there } = meshes.current
        if (!here.brass) return
        const { stirs, close } = state.current
        const reach = museumTouch() ? 2.6 : 17
        for (const set of [here, there]) { glowLike(set.opal, OPAL); glowLike(set.light, LIGHT) }
        const { museumAmbientTime, museumAmbientMotion, museumVisitor } = MUSEUM_AMBIENT_UNIFORMS
        const moving = museumAmbientMotion.value
        const time = museumAmbientTime.value
        const visitor = museumVisitor.value
        const step = Math.min(delta, 0.05)
        let [full, plain] = [0, 0]
        sight?.look(camera)
        for (let index = 0; index < positions.length; index += 1) {
            const [x, z] = positions[index]
            stirs[index] ??= 0
            close[index] ??= 0
            close[index] = Math.hypot(camera.position.x - x, camera.position.z - z) < reach + close[index] * 2 ? 1 : 0
            if (sight?.hides(places[index])) continue
            const under = Math.max(0, 1 - Math.hypot(visitor.x - x, visitor.z - z) / 4) * visitor.w
            stirs[index] += (under - stirs[index]) * (1 - Math.exp(-step * (under > stirs[index] ? 1.4 : 0.35)))
            if (moving) museumChandelierSway(time, index, stirs[index], SWAY)
            else SWAY.fill(0)
            const [set, slot] = close[index] ? [here, full] : [there, plain]
            hang(set.brass, slot, x, ceilingY, z, 1)
            hang(set.opal, slot, x, ceilingY, z, 1)
            hang(set.light, slot, x, ceilingY, z, 1)
            if (close[index]) {
                if (moving) museumChandelierSway(time - 0.35, index, stirs[index], SWAY)
                hang(here.crystal, slot, x, ceilingY, z, 1.9)
                full += 1
            } else plain += 1
        }
        for (const part of PARTS) for (const [set, count] of [[here, full], [there, plain]]) {
            const mesh = set[part]
            if (!mesh) continue
            mesh.count = count
            mesh.visible = count > 0
            mesh.instanceMatrix.needsUpdate = true
        }
    })

    useLayoutEffect(() => {
        const matrix = new THREE.Matrix4()
        for (const set of [meshes.current.near, meshes.current.far]) for (const mesh of Object.values(set)) {
            if (!mesh) continue
            // (Bounds that hold however they are shared out between the two sets.)
            mesh.count = positions.length
            positions.forEach(([x, z], index) => mesh.setMatrixAt(index, matrix.makeTranslation(x, ceilingY, z)))
            mesh.instanceMatrix.needsUpdate = true
            mesh.computeBoundingSphere()
        }
    }, [ceilingY, positions])

    if (!positions.length) return null
    const metal = <meshStandardMaterial {...materials.brass} color="#ac8751" metalness={0.82} roughness={0.34} />
    const bowl = <meshStandardMaterial {...materials.ceramic} color="#ece3d1" roughness={0.42} emissive="#ffe2b3" emissiveIntensity={0.84} />
    const lit = <meshStandardMaterial color="#fff2d5" roughness={0.55} emissive="#ffdc99" emissiveIntensity={1.5} side={THREE.DoubleSide} />
    return (
        <group>
            <instancedMesh ref={mesh => { meshes.current.near.brass = mesh }} args={[GEOMETRY.brass, undefined, positions.length]}>{metal}</instancedMesh>
            <instancedMesh ref={mesh => { meshes.current.near.opal = mesh }} args={[GEOMETRY.opal, undefined, positions.length]}>{bowl}</instancedMesh>
            <instancedMesh ref={mesh => { meshes.current.near.light = mesh }} args={[GEOMETRY.light, undefined, positions.length]}>{lit}</instancedMesh>
            {/* Set up exactly like the bowls' light, so it shares their shader:
                near-mirror facets with a touch of the lamps' warmth in them. */}
            <instancedMesh ref={mesh => { meshes.current.near.crystal = mesh }} args={[GEOMETRY.crystal, undefined, positions.length]}>
                <meshStandardMaterial color="#fff6e6" roughness={0.04} metalness={0.55} emissive="#ffdca6" emissiveIntensity={0.34} side={THREE.DoubleSide} />
            </instancedMesh>
            <instancedMesh ref={mesh => { meshes.current.far.brass = mesh }} args={[PLAIN.brass, undefined, positions.length]}>{metal}</instancedMesh>
            <instancedMesh ref={mesh => { meshes.current.far.opal = mesh }} args={[PLAIN.opal, undefined, positions.length]}>{bowl}</instancedMesh>
            <instancedMesh ref={mesh => { meshes.current.far.light = mesh }} args={[PLAIN.light, undefined, positions.length]}>{lit}</instancedMesh>
            <MuseumGlows glows={glows} />
        </group>
    )
}
