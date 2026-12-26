import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { museumTouch } from '../../utils/museumLayers'
import { museumDuskReach, museumIsBehind } from '../../utils/museumHallReach'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { MUSEUM_SKY_STATE } from '../../utils/museumGallerySky'
import { museumChandelierSway } from '../../utils/museumChandeliers'
import { museumVaultHeightAt } from '../../utils/museumLayout'
import { museumHallWallDressing, museumRoomWallDressing } from '../../utils/museumRoomDressing'
import { compose, garlandMaterials, hangGarlands, hangSwags, merged, tinted } from './museumGarlands'
import { GARLAND_MATERIAL } from './museumFestiveLights'
import MuseumGlows from './MuseumGlows'

// The hall and its rooms dressed for the season (museumGarlands.js): round
// every doorway, along the walls, and at the end of the year with lights in
// them and paper stars glowing down the middle of the hall.

export function Hung({ name = 'museum-garlands', look, build, lit = true, hall = false }) {
    const group = useRef(null)
    const { green, trim, glow } = useMemo(() => build(), [build])
    const box = useMemo(() => {
        const all = new THREE.Box3()
        for (const { geometry } of [green, trim]) all.union(new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position')))
        return all
    }, [green, trim])
    const materials = garlandMaterials(look)
    useEffect(() => () => { green.geometry.dispose(); trim.geometry.dispose(); glow.dispose() }, [green, trim, glow])
    useFrame(({ camera }) => {
        group.current.visible = !museumIsBehind(camera, box)
        if (!group.current.visible) return
        const dusk = hall ? museumDuskReach(camera) : null
        green.show(camera.position, false, dusk)
        trim.show(camera.position, false, dusk)
    })
    return <group ref={group} name={name}>
        <mesh geometry={green.geometry} material={materials.green} />
        <mesh geometry={trim.geometry} material={materials.trim} />
        {lit && look === 'festive' && <points geometry={glow} material={GARLAND_MATERIAL} renderOrder={6} />}
    </group>
}

const none = () => ({ swag: [], knot: [], arch: [], wreath: [] })

export function MuseumRoomGarlands({ room, look }) {
    const build = useMemo(() => {
        const { swags, wreaths } = museumRoomWallDressing(room)
        const all = none()
        // Out of the festive season only the wall with the room's name is dressed.
        for (const { from, to, facing } of look === 'festive' ? swags : swags.slice(2)) hangSwags(all, from, to, facing)
        for (const { position, facing } of wreaths) all.wreath.push(compose(position, [0, facing, 0], 0.86))
        return () => hangGarlands(look, all, museumTouch())
    }, [look, room])
    return <Hung look={look} build={build} />
}

// Along both walls of an album bay, from its picture rail.
export function MuseumWingGarlands({ bay, height, look }) {
    const build = useMemo(() => {
        const all = none()
        const x = bay.width / 2 - 0.06
        for (const side of [-1, 1]) hangSwags(all, [side * x, height - 0.02, bay.front - 0.4], [side * x, 0, bay.back + 0.4], -side * Math.PI / 2)
        return () => hangGarlands(look, all, museumTouch())
    }, [bay, height, look])
    return <Hung look={look} build={build} />
}

// A many-pointed paper star: a long point out of each face and corner of a ball.
const STAR_GEOMETRY = (() => {
    const parts = []
    const up = new THREE.Vector3(0, 1, 0)
    for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
        const kind = Math.abs(x) + Math.abs(y) + Math.abs(z)
        if (!kind) continue
        const way = new THREE.Vector3(x, y, z).normalize()
        const long = kind === 1 ? 0.62 : kind === 2 ? 0.5 : 0.4
        const point = new THREE.ConeGeometry(0.135, long, kind === 3 ? 3 : 4, 2).translate(0, 0.17 + long / 2, 0).toNonIndexed()
        point.computeVertexNormals()
        const turned = tinted(point, '#ffffff', new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, way)))
        // Lit from the middle: bright at the root, amber out along the paper, each face its own shade.
        const [at, normal, colours] = [turned.getAttribute('position'), turned.getAttribute('normal'), turned.getAttribute('color')]
        for (let index = 0; index < at.count; index += 1) {
            const out = Math.min(1, Math.max(0, (Math.hypot(at.getX(index), at.getY(index), at.getZ(index)) - 0.2) / 0.55))
            const face = 0.74 + 0.26 * Math.sin(normal.getX(index) * 5 + normal.getY(index) * 3 + normal.getZ(index) * 7)
            colours.setXYZ(index, (1.05 - 0.35 * out) * face, (0.66 - 0.44 * out) * face, (0.24 - 0.2 * out) * face)
        }
        parts.push(turned)
    }
    return merged(parts)
})()
const STAR_MATERIAL = new THREE.MeshBasicMaterial({ vertexColors: true })
const CORD = new THREE.CylinderGeometry(0.008, 0.008, 1, 5).translate(0, 0.5, 0)
const CORD_MATERIAL = new THREE.MeshBasicMaterial({ color: '#3a2c1a' })
const SWAY = [0, 0]
const MATRIX = new THREE.Matrix4()
const TURN = new THREE.Euler()
const STRETCH = new THREE.Vector3()
const HANG = new THREE.Vector3()

function PaperStars({ at }) {
    const stars = useRef(null)
    const cords = useRef(null)
    const top = museumVaultHeightAt(0)
    const glows = useMemo(() => at.map(position => ({ position, radius: 1.5, strength: 0.6 })), [at])
    useFrame(() => {
        if (!stars.current) return
        const time = MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime.value
        // They brighten with the other lamps, and hang from the vault on a long cord, each turning a little as it swings.
        STAR_MATERIAL.color.setScalar(0.95 * MUSEUM_SKY_STATE.lamps)
        at.forEach(([x, y, z], index) => {
            museumChandelierSway(time * 0.8, index + 2, 0.15, SWAY)
            const drop = top - y
            HANG.set(x + SWAY[1] * drop, y, z - SWAY[0] * drop)
            stars.current.setMatrixAt(index, MATRIX.makeRotationFromEuler(TURN.set(SWAY[0], index * 0.6 + 0.5 * Math.sin(time * 0.16 + index * 1.7), SWAY[1])).setPosition(HANG))
            cords.current.setMatrixAt(index, MATRIX.makeRotationFromEuler(TURN.set(SWAY[0], 0, SWAY[1])).scale(STRETCH.set(1, drop, 1)).setPosition(HANG))
        })
        stars.current.instanceMatrix.needsUpdate = cords.current.instanceMatrix.needsUpdate = true
    })
    return <>
        <instancedMesh ref={stars} args={[STAR_GEOMETRY, STAR_MATERIAL, at.length]} frustumCulled={false} />
        <instancedMesh ref={cords} args={[CORD, CORD_MATERIAL, at.length]} frustumCulled={false} />
        <MuseumGlows glows={glows} />
    </>
}

export function MuseumHallGarlands({ layout, look }) {
    const [build, stars] = useMemo(() => {
        const { arches, swags, stars } = museumHallWallDressing(layout)
        const all = none()
        for (const { position, facing } of arches) all.arch.push(compose(position, [0, facing, 0]))
        if (look === 'festive') for (const { from, to, facing } of swags) hangSwags(all, from, to, facing)
        return [() => hangGarlands(look, all, museumTouch()), stars]
    }, [layout, look])
    return <>
        <Hung look={look} build={build} hall />
        {look === 'festive' && <PaperStars at={stars} />}
    </>
}
