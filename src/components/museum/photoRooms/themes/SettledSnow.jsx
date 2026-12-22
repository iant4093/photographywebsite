import { useLayoutEffect, useMemo } from 'react'
import { snowMaterial } from './snowDrifts'

// Snow lying in a room in winter (forestDrifts.js, zenDrifts.js), in one draw.
export function SettledSnow({ shape }) {
    const material = useMemo(() => snowMaterial(), [])
    useLayoutEffect(() => () => material.dispose(), [material])
    return <mesh name="snow" geometry={shape} material={material} dispose={null} />
}
