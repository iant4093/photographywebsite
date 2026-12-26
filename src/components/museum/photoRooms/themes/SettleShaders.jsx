import { useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { fewerShaders } from './fewerShaders'

// Last in an outdoor theme's own group: everything before it is in place by
// then, and nothing is drawn or compiled yet (a room rehearsed out of sight
// runs no effects, but it does put its pieces together).
export function SettleShaders() {
    const gl = useThree(state => state.gl)
    const settle = useMemo(() => theme => fewerShaders(theme, { exposure: gl.toneMapping === THREE.ACESFilmicToneMapping ? gl.toneMappingExposure : 0 }), [gl])
    return <group attach={settle} />
}
