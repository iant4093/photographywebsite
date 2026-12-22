import { useLayoutEffect, useMemo } from 'react'
import { Instances } from '../kit'
import { boughTexture, treeMaterial } from './treeCards'
import { snowMaterial } from './snowDrifts'
import { FestiveLights } from './FestiveLights'
import { BoughSnow } from './BoughSnow'
import { SnowTracks } from './SnowTracks'

// A room's winter, from the pieces its own file shapes ({ lying, field, solid,
// prints, fir, firs, lights }, each built once): the snow over its ground, the
// snow and the things standing in it, the tracks, and the lights and fir trees
// of the year's end (`needles` makes the firs' material, where the room has a
// kind of its own already).
export function WinterGround({ winter, light, visible, level = null, needles = null, tone }) {
    const { lying, field, solid, prints, fir, firs, lights, shed } = winter
    const bearing = useMemo(() => [light[0], light[2]], [light])
    const snow = useMemo(() => snowMaterial({ sun: bearing, color: tone }), [bearing, tone])
    const deep = useMemo(() => snowMaterial({ sun: bearing, color: tone, solid: true }), [bearing, tone])
    const boughs = useMemo(() => fir ? needles?.() ?? treeMaterial(boughTexture(true), { color: '#93b8a2' }) : null, [fir, needles])
    useLayoutEffect(() => () => { snow.dispose(); deep.dispose(); boughs?.dispose() }, [snow, deep, boughs])
    return <group name="winter-ground">
        {field?.().userData.deep && <mesh name="snow-deep" geometry={field().userData.deep} material={deep} renderOrder={-1} dispose={null} />}
        {field && <mesh name="snow" geometry={field()} material={snow} renderOrder={0.5} dispose={null} />}
        {solid && <mesh name="snow-lying" geometry={solid()} material={snow} dispose={null} />}
        <SnowTracks old={prints?.() ?? null} light={bearing} heightAt={lying} visible={visible} />
        {fir && <Instances geometry={fir()} material={boughs} items={firs} />}
        {shed && <BoughSnow from={shed} />}
        {lights && <FestiveLights items={lights()} level={level} visible={visible} />}
    </group>
}
