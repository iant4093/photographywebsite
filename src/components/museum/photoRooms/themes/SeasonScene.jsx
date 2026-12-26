import { useLayoutEffect, useMemo } from 'react'
import { Instances } from '../kit'
import { FestiveLights } from './FestiveLights'
import { usePhotoWash } from './photoWash'
import { SeasonCarpet } from './SeasonCarpet'
import { snowMaterial } from './snowDrifts'
import { treeMaterial } from './treeCards'

// A room in spring, summer or autumn, from the pieces seasonRooms.js shapes.
export function SeasonScene({ photo, screen, scene, light, visible, level = null, tone = '#ffffff' }) {
    const wash = usePhotoWash(photo, screen)
    const { carpets, things, tree, trees, leaves, lights } = scene
    const solid = useMemo(() => things ? snowMaterial({ sun: [light[0], light[2]], color: '#ffffff' }) : null, [things, light])
    const crown = useMemo(() => tree ? treeMaterial(leaves()) : null, [tree, leaves])
    useLayoutEffect(() => () => { solid?.dispose(); crown?.dispose() }, [solid, crown])
    return <group name="season-scene">
        {carpets.map(({ shape, picture, color = tone }, index) => <SeasonCarpet key={index} shape={shape} picture={picture} light={light} color={color} wash={wash} />)}
        {things && <mesh name="season-things" geometry={things()} material={solid} dispose={null} />}
        {tree && <Instances geometry={tree()} material={crown} items={trees} />}
        {lights && <FestiveLights items={lights()} level={level} visible={visible} />}
    </group>
}
