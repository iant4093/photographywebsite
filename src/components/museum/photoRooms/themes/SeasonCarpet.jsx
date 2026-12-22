import { useLayoutEffect, useMemo } from 'react'
import { snowMaterial } from './snowDrifts'

// Fallen leaves, petals or moss over a room's ground (seasonGround.js):
// `shape` is a snowField with a `cover`, `picture` what lies there.
export function SeasonCarpet({ shape, picture, light, color = '#ffffff' }) {
    const material = useMemo(() => snowMaterial({ sun: [light[0], light[2]], color, litter: picture() }), [light, color, picture])
    useLayoutEffect(() => () => material.dispose(), [material])
    return <mesh name="season-carpet" geometry={shape()} material={material} renderOrder={0.5} dispose={null} />
}
