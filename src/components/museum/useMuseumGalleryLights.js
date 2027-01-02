import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { MUSEUM_SKY_STATE } from '../../utils/museumGallerySky'
import { useWorldFrame } from './useWorldFrame'

// The gallery's base lights follow the time of day: brighter and cooler by
// day, a little darker and warmer at night when the lamps carry the room.
// Only intensities and colours change, never the light count or shadows.
// `base`: { ambient, ambientColor, sky, ground, hemisphere, directional, directionalColor }.
// Returns the refs to hang on the three lights.
export function useMuseumDaylightRig(base) {
    const ambient = useRef(null)
    const hemisphere = useRef(null)
    const directional = useRef(null)
    const colors = useMemo(() => ({
        ambient: new THREE.Color(base.ambientColor),
        sky: new THREE.Color(base.sky),
        ground: new THREE.Color(base.ground),
        directional: new THREE.Color(base.directionalColor),
    }), [base.ambientColor, base.sky, base.ground, base.directionalColor])
    useWorldFrame(() => {
        const state = MUSEUM_SKY_STATE
        const flicker = state.flicker ?? 1
        const fill = ambient.current
        const sky = hemisphere.current
        const key = directional.current
        if (fill) {
            fill.intensity = base.ambient * state.ambient * (0.8 + 0.2 * flicker)
            fill.color.copy(colors.ambient).multiply(state.ambientTint)
        }
        if (sky) {
            sky.intensity = base.hemisphere * state.hemisphere * (0.85 + 0.15 * flicker)
            sky.color.copy(colors.sky).multiply(state.hemisphereTint)
            sky.groundColor.copy(colors.ground)
        }
        if (key) {
            // A cloud over the sun dims the daylight key a little.
            key.intensity = base.directional * state.directional * (1 - 0.15 * (state.cloud ?? 0))
            key.color.copy(colors.directional).multiply(state.directionalTint)
        }
    })
    return { ambient, hemisphere, directional }
}

// A room's ceiling light: carries more of the room at night, stutters with
// the flicker, and comes up a little while the visitor is in its room.
// Returns the light's ref.
export function useMuseumLampLight(intensity, roomId) {
    const light = useRef(null)
    useWorldFrame(() => {
        const lamp = light.current
        if (!lamp) return
        const presence = MUSEUM_SKY_STATE.presence.get(roomId) ?? 0
        lamp.intensity = intensity * MUSEUM_SKY_STATE.lamps * (0.86 + 0.2 * presence)
    })
    return light
}
