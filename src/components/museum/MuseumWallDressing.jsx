import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { MUSEUM_HALL_SIGHT } from '../../utils/museumHallReach'
import { museumEaselPrint } from '../../utils/museumExhibits'
import { museumRoomCharacter } from '../../utils/museumRoomCharacter'
import { museumHallWallDressing, museumRoomWallDressing, museumWingLamps } from '../../utils/museumRoomDressing'
import MuseumOculi from './MuseumOculi'
import { MuseumFrieze } from './MuseumAtmosphere'
import { DAMASK_WASH_MATERIAL, DYED_WASH_MATERIALS, WASH_MATERIAL } from './museumLampWash'
import { createMuseumTapestryGeometry, museumTapestryMaterial } from './museumTapestry'
import { useWorldFrame } from './useWorldFrame'

const QUAD = new THREE.PlaneGeometry(1, 1)
const UP = new THREE.Vector3(0, 1, 0)

const NONE = []
const easelPrints = displays => (displays ?? NONE).filter(({ kind }) => kind === 'print-easel').map(museumEaselPrint)
function Tapestries({ hangings, prints, sight = null }) {
    const { geometry, show } = useMemo(() => createMuseumTapestryGeometry(hangings, prints), [hangings, prints])
    useEffect(() => () => geometry.dispose(), [geometry])
    useWorldFrame(({ camera }) => { sight?.look(camera); show(camera.position, false, sight) })
    return <mesh name="museum-tapestries" geometry={geometry} material={museumTapestryMaterial()} receiveShadow />
}

// Lamplight on the wall round each fitting, down to the skirting and up to the
// crown (the picture lights' own wash, one way up and the other).
function LampWash({ lamps, material }) {
    const mesh = useRef(null)
    useLayoutEffect(() => {
        const matrix = new THREE.Matrix4()
        const [turn, flip, roll] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI)]
        lamps.forEach(({ position: [x, y, z], facing, reach = 1, up = 1 }, index) => {
            turn.setFromAxisAngle(UP, facing)
            const out = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing)).multiplyScalar(0.012)
            // The wash's lamp is 1.32 of its 4.6 m above its middle.
            mesh.current.setMatrixAt(index * 2, matrix.compose(new THREE.Vector3(x, y - 1.32, z).add(out), turn, new THREE.Vector3(3.6 * reach, 4.6, 1)))
            mesh.current.setMatrixAt(index * 2 + 1, matrix.compose(new THREE.Vector3(x, y + 0.72, z).add(out), flip.copy(turn).multiply(roll), new THREE.Vector3(3 * reach * up, 2.5 * up, 1)))
        })
        mesh.current.instanceMatrix.needsUpdate = true
        mesh.current.computeBoundingSphere()
    }, [lamps])
    return <instancedMesh ref={mesh} args={[QUAD, undefined, lamps.length * 2]} material={material} renderOrder={1} />
}

export function MuseumRoomWallDressing({ room, Sconces }) {
    const { sconces, tapestries, friezes } = useMemo(() => museumRoomWallDressing(room), [room])
    const character = museumRoomCharacter(room)
    const prints = useMemo(() => easelPrints(room.displays), [room.displays])
    const [damask, plaster] = useMemo(() => {
        const lamps = sconces.map(({ x, z, normal: [nx] }) => ({ position: [x, 3.82, z], facing: nx * Math.PI / 2, plaster: nx === room.side }))
        return [[...lamps.filter(lamp => !lamp.plaster), ...tapestries.map(({ position: [x, , z], facing }) => ({ position: [x, 4.3, z], facing, reach: 1.25, up: 0 }))], lamps.filter(lamp => lamp.plaster)]
    }, [room.side, sconces, tapestries])
    return <>
        <Sconces placements={sconces} />
        <LampWash lamps={damask} material={DYED_WASH_MATERIALS[character.dye] ?? DAMASK_WASH_MATERIAL} />
        <LampWash lamps={plaster} material={WASH_MATERIAL} />
        <MuseumFrieze friezes={friezes} theme={character.ceiling} />
        {tapestries.length + prints.length > 0 && <Tapestries hangings={tapestries} prints={prints} />}
    </>
}

export function MuseumHallWallDressing({ layout }) {
    const { tapestries, lamps, oculi } = useMemo(() => museumHallWallDressing(layout), [layout])
    const lit = useMemo(() => lamps.map(({ side, z }) => ({ position: [side * 4.622, 3.82, z], facing: -side * Math.PI / 2, reach: 0.9 })), [lamps])
    return <>
        <Tapestries hangings={tapestries} sight={MUSEUM_HALL_SIGHT} />
        <MuseumOculi places={oculi} />
        <LampWash lamps={lit} material={DAMASK_WASH_MATERIAL} />
    </>
}

export function MuseumWingWallDressing({ wing, bays, Sconces, sight }) {
    const sconces = useMemo(() => museumWingLamps(bays, wing), [bays, wing])
    const lamps = useMemo(() => [undefined, 'green', 'blue'].map(dye => [dye, sconces.filter(lamp => (lamp.dye ?? undefined) === dye)
        .map(({ x, z, normal: [, out], spread }) => ({ position: [x, 3.82, z], facing: out > 0 ? 0 : Math.PI, reach: 0.4 + 0.5 * spread }))]).filter(([, list]) => list.length), [sconces])
    const prints = useMemo(() => easelPrints(bays.flatMap(bay => bay.displays ?? NONE)), [bays])
    if (!sconces.length) return null
    return <>
        <Sconces placements={sconces} sight={sight} />
        {lamps.map(([dye, list]) => <LampWash key={`${dye}:${list.length}`} lamps={list} material={DYED_WASH_MATERIALS[dye] ?? DAMASK_WASH_MATERIAL} />)}
        {prints.length > 0 && <Tapestries hangings={NONE} prints={prints} />}
    </>
}
