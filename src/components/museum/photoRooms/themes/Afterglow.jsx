/* eslint-disable react-hooks/immutability -- The sky's colours are set in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { filmMaterial, inside } from './filmLooks'
import { lowSun } from './lowSun'
import { useDaylight } from './roomLife'

// Redder than the light it sends: it is seen through all the air there is.
const EMBER = new THREE.Color('#ff5a22')

// Dawn and dusk in an open room's sky, over its own dome: fire along the
// horizon under the sun, thinning round and up; bars of cloud lit from
// beneath; and across from it the rose belt over the earth's shadow. Only
// where nothing stands before the sky, and not at all the rest of the day.
// `way`: toward the sun, [x, z]. `power(strength)`: how bright, if not by the hour alone.
export function Afterglow({ way, visible, tone = null, rose = '#e05a8a', power = lowSun }) {
    const daylight = useDaylight(visible)
    const mesh = useRef(null)
    const geometry = useMemo(() => inside(new THREE.CylinderGeometry(160, 160, 130, 40, 6, true).translate(0, 57, 0)), [])
    const [x, z] = way
    const material = useMemo(() => filmMaterial('afterglow', { time: { value: 0 }, level: { value: 0 }, sunWay: { value: new THREE.Vector3(x, 0, z).normalize() },
        colour: { value: new THREE.Color('#ff8a4a') }, colourB: { value: new THREE.Color(rose) } }), [x, z, rose])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const own = useMemo(() => tone && new THREE.Color(tone), [tone])
    useFrame(({ camera, clock }) => {
        const { time, level, colour } = material.uniforms
        level.value = power(daylight.strength)
        mesh.current.visible = visible && level.value > 0.01
        if (!mesh.current.visible) return
        mesh.current.position.copy(camera.position)
        time.value = clock.elapsedTime
        colour.value.copy(own ?? daylight.sun).lerp(EMBER, own ? 0 : 0.7)
    })
    return <mesh ref={mesh} name="afterglow" geometry={geometry} material={material} frustumCulled={false} renderOrder={-20} visible={false} />
}
