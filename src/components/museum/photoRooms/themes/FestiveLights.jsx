/* eslint-disable react-hooks/immutability -- The bulbs' clock runs in place every frame. */
import { useLayoutEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { prefersReducedMotion, useDaylight } from './roomLife'
import { pointMaterial } from './pointLooks'
import { festiveGeometry } from './winterFestive'

// A room's lights for the end of the year, with the baubles and stars among
// them, in one draw (winterFestive.js makes the `items`). Every bulb breathes
// in its own time, and now and then a wave of brightness climbs the strings.
// By day they pale (or by `level()`, 0 to 1, in a room with its own hours).
export function FestiveLights({ items, level = null, visible = true }) {
    const daylight = useDaylight(visible)
    const geometry = useMemo(() => festiveGeometry(items), [items])
    const material = useMemo(() => pointMaterial('festive', { time: { value: 0 }, scale: { value: 400 }, level: { value: 1 }, calm: { value: prefersReducedMotion() ? 1 : 0 } },
        // One over: a bauble hides what is behind it, a glow only adds to it.
        { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }), [])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    useFrame(({ clock, gl }) => {
        material.uniforms.time.value = clock.elapsedTime
        material.uniforms.scale.value = gl.domElement.height / 2
        material.uniforms.level.value = level ? level() : 1 - 0.6 * daylight.strength
    })
    return <points name="festive-lights" geometry={geometry} material={material} renderOrder={4} />
}
