import { useLayoutEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Instances } from '../kit'
import { dressedBough } from './forestSeasons'
import { treeMaterial } from './treeCards'
import { snowMaterial } from './snowDrifts'
import { FestiveLights } from './FestiveLights'
import { usePhotoWash } from './photoWash'
import { BoughSnow } from './BoughSnow'
import { SnowTracks } from './SnowTracks'

// A room's winter, from the pieces its own file shapes ({ lying, field, solid,
// prints, fir, firs, lights }, each built once): the snow over its ground, the
// snow and the things standing in it, the tracks, and the lights and fir trees
// of the year's end (`needles` makes the firs' material, where the room has a
// kind of its own already).
export function WinterGround({ photo, screen, winter, light, visible, level = null, needles = null, tone, dim = null }) {
    const { lying, field, solid, framed, prints, fir, firs, lights, shed } = winter
    const bearing = useMemo(() => [light[0], light[2]], [light])
    const wash = usePhotoWash(photo, screen)
    const snow = useMemo(() => snowMaterial({ sun: bearing, color: tone, photo: wash }), [bearing, tone, wash])
    const deep = useMemo(() => snowMaterial({ sun: bearing, color: tone, solid: true, photo: wash }), [bearing, tone, wash])
    // Broad daylight would wash a white room out: `dim()` is how much of its own white it keeps.
    const white = useMemo(() => new THREE.Color(tone), [tone])
    useFrame(() => {
        if (!dim || !visible) return
        snow.color.copy(white).multiplyScalar(dim())
        deep.color.copy(snow.color)
    })
    const boughs = useMemo(() => fir ? needles?.() ?? treeMaterial(dressedBough(), { color: '#c4dccb' }) : null, [fir, needles])
    useLayoutEffect(() => () => { snow.dispose(); deep.dispose(); boughs?.dispose() }, [snow, deep, boughs])
    return <group name="winter-ground">
        {field?.().userData.deep && <mesh name="snow-deep" geometry={field().userData.deep} material={deep} renderOrder={-1} dispose={null} />}
        {field && <mesh name="snow" geometry={field()} material={snow} renderOrder={0.5} dispose={null} />}
        {solid && <mesh name="snow-lying" geometry={solid()} material={snow} dispose={null} />}
        {framed && <mesh name="snow-framed" geometry={framed()} material={snow} dispose={null} />}
        <SnowTracks old={prints?.() ?? null} light={bearing} heightAt={lying} visible={visible} />
        {fir && <Instances geometry={fir()} material={boughs} items={firs} />}
        {shed && <BoughSnow from={shed} />}
        {lights && <FestiveLights items={lights()} level={level} visible={visible} />}
    </group>
}
