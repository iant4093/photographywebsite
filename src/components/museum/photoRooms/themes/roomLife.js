/* eslint-disable react-hooks/immutability -- Happening, daylight and light states are updated in place every frame. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { glowTexture } from '../kit'
import { museumHappeningAt, museumHappeningRandom, museumNow } from '../../../../utils/museumHappenings'
import { museumDaylight, museumSeason } from '../../../../utils/museumDaylight'
import { museumVisitorSpace } from '../../../../utils/museumVisitorMotion'

// What the Aurora, Starship, Drive-In and Rooftop rooms share to come alive:
// their happenings on the wall clock (so everyone in a room sees the same
// shuttle, the same downpour), the light outside by the visitor's own clock,
// and a handle on the room's own lights to ease them through the day.

export const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

// The season (for what the room is dressed in) is fixed when it is built.
export const useSeason = () => useMemo(() => museumSeason(), [])

// Development only: ?museum-happenings=a,b,c makes several of these rooms'
// happenings come round together every few seconds (as ?museum-happening
// does for one), to see how they look overlapping.
let forcedTogether = null
if (import.meta.env?.DEV && typeof window !== 'undefined') {
    const ids = new URLSearchParams(window.location.search).get('museum-happenings')
    if (ids) forcedTogether = new Set(ids.split(','))
}
function forcedOccurrence(happening, seconds) {
    const cycle = happening.seconds + 4
    const start = Math.floor(seconds / cycle) * cycle
    return seconds - start > happening.seconds ? null : { start, end: start + happening.seconds, roll: (start * 0.6180339887) % 1 }
}

// A room's happenings, kept current every frame while `active`: for each id a
// state { live, start, end, elapsed, progress, roll }. The wall clock is
// asked twice a second; in between, progress runs on from the start it gave.
export function useHappenings(world, list, active) {
    const key = useMemo(() => museumVisitorSpace(world), [world])
    const states = useMemo(() => Object.fromEntries(list.map(happening => [happening.id,
        { id: happening.id, seconds: happening.seconds, live: false, start: -1, end: -1, elapsed: 0, progress: 0, roll: 0, sounded: -1, cues: {} }])), [list])
    const next = useRef(0)
    useFrame(() => {
        const now = museumNow()
        const ask = active && now >= next.current
        if (ask) next.current = now + 0.5
        for (const happening of list) {
            const state = states[happening.id]
            if (!active) {
                state.live = false
                continue
            }
            if (ask) {
                const occurrence = forcedTogether?.has(happening.id) ? forcedOccurrence(happening, now) : museumHappeningAt(key, happening, now)
                if (occurrence) {
                    state.start = occurrence.start
                    state.end = occurrence.end
                    state.roll = occurrence.roll
                } else state.start = state.end = -1
            }
            state.live = state.start >= 0 && now >= state.start && now <= state.end
            state.elapsed = state.live ? now - state.start : 0
            state.progress = state.live ? Math.min(1, state.elapsed / Math.max(0.001, state.end - state.start)) : 0
        }
    })
    return states
}

// True once per occurrence, when it is seen to start (within half a second):
// for its one-shot sounds. A latecomer hears nothing.
export function happeningStarted(state) {
    if (!state.live || state.sounded === state.start) return false
    state.sounded = state.start
    return state.elapsed < 0.6
}

// True once per occurrence as it passes `at` seconds in (a thunderclap, a
// burst of fireworks); `name` keeps several cues apart.
export function happeningCue(state, name, at) {
    if (!state.live || state.elapsed < at || state.cues[name] === state.start) return false
    state.cues[name] = state.start
    return state.elapsed < at + 0.6
}

// A stable 0..1 detail of the occurrence under way (which side, which way).
export const happeningRandom = (state, salt) => museumHappeningRandom(state, salt)

// 0 → 1 → 0 over a happening: up over `rise` of it, down over the last `fall`.
export function swell(progress, rise = 0.15, fall = 0.2) {
    if (!(progress > 0 && progress < 1)) return 0
    return THREE.MathUtils.smoothstep(progress, 0, rise) * (1 - THREE.MathUtils.smoothstep(progress, 1 - fall, 1))
}

// The light outside, eased: asked of the clock every few seconds, and every
// colour and level glides to it over a few seconds, so nothing ever jumps.
// { strength, lamps, hour, top, horizon, sun (THREE.Color, linear) }.
export function useDaylight(active = true) {
    const state = useMemo(() => {
        const sky = museumDaylight()
        const colour = rgb => new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace)
        return {
            strength: sky.strength, lamps: sky.lamps, hour: sky.hour, phase: sky.phase,
            top: colour(sky.top), horizon: colour(sky.horizon), sun: colour(sky.sun),
            target: { strength: sky.strength, lamps: sky.lamps, top: colour(sky.top), horizon: colour(sky.horizon), sun: colour(sky.sun) },
            next: museumNow() + 3,
        }
    }, [])
    useFrame((_, delta) => {
        if (!active) return
        const now = museumNow()
        const { target } = state
        if (now >= state.next) {
            state.next = now + 3
            const sky = museumDaylight()
            state.hour = sky.hour
            state.phase = sky.phase
            target.strength = sky.strength
            target.lamps = sky.lamps
            target.top.setRGB(sky.top[0], sky.top[1], sky.top[2], THREE.SRGBColorSpace)
            target.horizon.setRGB(sky.horizon[0], sky.horizon[1], sky.horizon[2], THREE.SRGBColorSpace)
            target.sun.setRGB(sky.sun[0], sky.sun[1], sky.sun[2], THREE.SRGBColorSpace)
        }
        const ease = 1 - Math.exp(-Math.min(delta, 0.1) * 0.8)
        state.strength += (target.strength - state.strength) * ease
        state.lamps += (target.lamps - state.lamps) * ease
        state.top.lerp(target.top, ease)
        state.horizon.lerp(target.horizon, ease)
        state.sun.lerp(target.sun, ease)
    })
    return state
}

// The room's own lights (ThemeLights, beside the theme in the room's scene),
// with the levels and colours they were built with, found once the room is
// in its scene: { ambient, hemisphere, directional, spots, points, base }.
export function useRoomLights(anchor) {
    const found = useRef(null)
    const tries = useRef(0)
    useFrame(() => {
        if (found.current || !anchor.current || tries.current > 120) return
        tries.current += 1
        let root = anchor.current
        while (root.parent && !root.isScene) root = root.parent
        if (!root.isScene) return
        const lights = { ambient: null, hemisphere: null, directional: null, spots: [], points: [] }
        root.traverse(object => {
            if (!object.isLight) return
            if (object.isAmbientLight) lights.ambient ??= object
            else if (object.isHemisphereLight) lights.hemisphere ??= object
            else if (object.isDirectionalLight) lights.directional ??= object
            else if (object.isSpotLight) lights.spots.push(object)
            else if (object.isPointLight) lights.points.push(object)
        })
        if (!lights.ambient) return
        const remember = light => light && { intensity: light.intensity, color: light.color.clone(), ground: light.groundColor?.clone() ?? null }
        lights.base = {
            ambient: remember(lights.ambient), hemisphere: remember(lights.hemisphere), directional: remember(lights.directional),
            spots: lights.spots.map(remember), points: lights.points.map(remember),
        }
        found.current = lights
    })
    return found
}

// The kit's SkyDome uniforms inside `holder` (a group around it), once built.
export function findSkyUniforms(holder) {
    let uniforms = null
    holder?.traverse(object => { if (!uniforms && object.material?.uniforms?.horizon && object.material.uniforms.stars) uniforms = object.material.uniforms })
    return uniforms
}

// Eases a mixed colour into `target` from `from` → `to` by t (no allocation).
export const mixColour = (target, from, to, t) => target.copy(from).lerp(to, t)

// A glow sprite material whose opacity is set every frame (starts unlit).
export function useGlowMaterial(color, softness = 1.6) {
    const material = useMemo(() => new THREE.SpriteMaterial({ map: glowTexture(softness), color, transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false, fog: false }), [color, softness])
    useEffect(() => () => material.dispose(), [material])
    return material
}
