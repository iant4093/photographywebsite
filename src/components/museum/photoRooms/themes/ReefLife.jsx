/* eslint-disable react-hooks/immutability -- Lights, uniforms, fog and instance matrices are written in place every frame. */
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Particles } from '../kit'
import { FISH, swimmerLight, whaleGeometry } from './ReefCreatures'
import { pose } from './ReefSwim'
import { useSwimmers } from './ReefSwimmerSet'
import { playMuseumSound } from '../../museumSound'
import {
    findMaterials, happeningMarks, occurrenceRandom, prefersReducedMotion, setLight, skyUniforms, smooth, swell, tintFog,
    useDaylight, useHappenings, useRoomLights,
} from './roomAmbience'
import './roomAmbienceSounds'

// Out past the glass of the Reef Dome: a whale glides by in the blue, a
// bait ball of silver fish whirls up by the glass, the sun breaks through
// the surface now and then, and once in a long while the water lights up
// with glowing plankton. The light from above follows the visitor's day.

const HAPPENINGS = [
    { id: 'reef-whale', every: 360, seconds: 30 },
    { id: 'reef-swirl', every: 240, seconds: 20 },
    { id: 'reef-sunburst', every: 300, seconds: 25 },
    { id: 'reef-glow', every: 3600, seconds: 40 },
]

// ------------------------------------------------------------------ whale

const WHALE_MARKS = [{ at: 2, volume: 0.9 }, { at: 15, volume: 0.7 }]

function Whale({ life, active }) {
    const mesh = useSwimmers('whale', whaleGeometry, 1)
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), at: new THREE.Vector3(), face: new THREE.Vector3() }), [])
    const marks = useRef({})
    useFrame(({ clock }) => {
        const now = life.get('reef-whale')
        mesh.visible = Boolean(now)
        if (!now) {
            happeningMarks(null, marks.current)
            return
        }
        // Across the far side of the dome, beyond the photo, one way or the other.
        const dir = now.roll < 0.5 ? 1 : -1
        const t = now.progress
        const x = dir * (-44 + 88 * t)
        const z = -31 - 3 * Math.sin(Math.PI * t)
        const beat = clock.elapsedTime * 0.95
        const y = 11.5 + 1.6 * Math.sin(t * 5) + 1.5 * occurrenceRandom(now, 1) - 0.35 * Math.sin(beat - 0.6)
        // It rolls a little toward the dome in passing, one flipper lifted, and its whole back is in the stroke.
        pose(work.matrix, work.at.set(x, y, z), work.face.set(dir, 0.09 * Math.cos(t * 5), -0.107 * Math.cos(Math.PI * t)), dir * (0.1 + 0.28 * Math.sin(Math.PI * t)), 1.2)
        mesh.setMatrixAt(0, work.matrix)
        mesh.instanceMatrix.needsUpdate = true
        mesh.userData.swim.setXYZW(0, beat, 0, 1, 0)
        mesh.userData.swim.needsUpdate = true
        if (!active) return
        happeningMarks(now, marks.current, WHALE_MARKS, mark => playMuseumSound('whale-song', { at: [x * 0.5, y, z * 0.6], volume: mark.volume, reach: 60, wet: 0.75 }))
    })
    return <primitive object={mesh} />
}

// ------------------------------------------------------------- bait ball

// A tight school of small silver fish gathering by the glass, whirling in a
// column and scattering again.
const SWIRL_SPOTS = [[-12.6, -17], [12.8, -16]]
const SWIRL_FISH = 140

function Swirl({ life, active }) {
    const mesh = useSwimmers('fusilier', FISH.fusilier, SWIRL_FISH)
    const fish = useMemo(() => {
        let state = 9
        const random = () => {
            state = (state * 16807) % 2147483647
            return state / 2147483647
        }
        return Array.from({ length: SWIRL_FISH }, () => ({ height: random(), radius: 0.55 + random() * 0.45, phase: random() * Math.PI * 2, speed: 0.8 + random() * 0.5,
            scatter: [random() - 0.5, random() - 0.5, random() - 0.5] }))
    }, [])
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), position: new THREE.Vector3(), ahead: new THREE.Vector3(),
        face: new THREE.Vector3() }), [])
    const marks = useRef({})
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        const target = mesh
        const now = life.get('reef-swirl')
        target.visible = Boolean(now)
        if (!now) {
            happeningMarks(null, marks.current)
            return
        }
        const [cx, cz] = SWIRL_SPOTS[Math.floor(now.roll * SWIRL_SPOTS.length) % SWIRL_SPOTS.length]
        const e = now.elapsed
        // Gathered (0 → 1 → 0): spread wide and drifting in, a tight column, then scattering.
        const gather = smooth(0, 4, e) * (1 - smooth(15.5, 20, e))
        const spin = clock.elapsedTime * (reduced ? 0.5 : 1)
        const { matrix, position, ahead, face } = work
        const swim = mesh.userData.swim
        fish.forEach((item, index) => {
            const angle = spin * item.speed * 1.4 + item.phase
            const r = 2.6 * item.radius * (0.6 + 0.4 * Math.sin(item.height * 9 + spin * 0.3))
            const loop = (a, out) => out.set(cx + Math.cos(a) * r, 1.2 + item.height * 7 + Math.sin(a * 2 + item.phase) * 0.25, cz + Math.sin(a) * r)
            loop(angle, position)
            loop(angle + 0.05, ahead)
            // Spread out away from the glass (never inside it), and small
            // while dispersed, so the school gathers out of the blue and
            // melts back into it instead of popping in and out.
            const spread = 1 - gather
            const outward = Math.sign(cx) * (Math.abs(item.scatter[0]) + 0.15)
            position.x += outward * spread * 16
            position.y += item.scatter[1] * spread * 5
            position.z += item.scatter[2] * spread * 14
            ahead.x += outward * spread * 16
            ahead.y += item.scatter[1] * spread * 5
            ahead.z += item.scatter[2] * spread * 14
            const size = Math.max(0.001, 0.62 * smooth(0.05, 0.6, gather))
            // All banked inward to the ball's heart, bodies bent to its curve.
            pose(matrix, position, face.copy(ahead).sub(position), 0.5 * gather, size)
            swim.setXYZW(index, spin * (11 + 5 * item.speed) + item.phase * 7, 1 + 0.5 * (1 - gather), 1, 0.35 * gather)
            target.setMatrixAt(index, matrix)
        })
        target.instanceMatrix.needsUpdate = true
        swim.needsUpdate = true
        if (!active) return
        happeningMarks(now, marks.current, SWIRL_MARKS, mark => playMuseumSound(mark.sound, { at: [cx, 3, cz], volume: mark.volume, reach: 30 }))
    })
    return <primitive object={mesh} />
}
const SWIRL_MARKS = [{ at: 1, sound: 'school-rush', volume: 0.9 }, { at: 2.5, sound: 'bubbles', volume: 0.4 }, { at: 6.5, sound: 'school-rush', volume: 0.7 },
    { at: 12, sound: 'school-rush', volume: 0.7 }, { at: 15.6, sound: 'whoosh', volume: 0.18 }, { at: 16, sound: 'bubbles', volume: 0.35 }]

// ------------------------------------------------------------------ room

const NIGHT_WATER = new THREE.Color('#062030')
// Water outside the dome (x ±12.5, z -26.5..2.5, 9.6 high): a close band
// hugging the glass either side and beyond, where the twinkles read, and
// a sparser spread further out. [low, high, count, size].
const PLANKTON = [
    [[-17, 0.3, -24], [-14, 6.5, 0], 230, 0.34], [[14, 0.3, -24], [17, 6.5, 0], 230, 0.34], [[-9, 0.3, -31], [9, 6.5, -28.2], 170, 0.34],
    [[-26, 0.5, -40], [26, 13, -30], 260, 0.5],
]

// `sand` is the caustic sand (its `userData.light` scales the caustics and
// `userData.tide` turns them to glowing plankton); the refs are groups round
// the sky and the light beams from the surface.
export function ReefLife({ world, visible, quality, sand, skyRef, raysRef, theme }) {
    const anchor = useRef(null)
    const life = useHappenings(world, HAPPENINGS, visible)
    const sky = useDaylight(visible)
    const lights = useRoomLights(anchor)
    const found = useRef(null)
    const sparkles = useRef(null)
    const marks = useRef({})
    const work = useMemo(() => ({ fog: new THREE.Color(), top: new THREE.Color(theme.sky.top), bottom: new THREE.Color(theme.sky.bottom), baseFog: new THREE.Color(theme.fog.color) }), [theme])
    useFrame(({ scene }) => {
        if (!found.current) {
            if (!skyRef.current || !raysRef.current) return
            found.current = {
                dome: skyUniforms(skyRef.current),
                rays: findMaterials(raysRef.current, material => material.uniforms?.opacity).map(material => [material, material.uniforms.opacity.value]),
                sparkle: findMaterials(sparkles.current, material => material.uniforms?.opacity),
            }
        }
        const { dome, rays, sparkle } = found.current
        // Night above the water dims what comes down from the surface.
        const day = 0.3 + 0.7 * (1 - sky.night)
        const burst = life.get('reef-sunburst')
        const sun = burst ? swell(burst.progress, 0.25, 0.35) * (0.85 + 0.15 * Math.sin(burst.elapsed * 1.9)) : 0
        const tide = life.get('reef-glow')
        const glow = tide ? swell(tide.progress, 0.15, 0.2) : 0
        if (dome) {
            dome.water.value = day * (1 + 0.9 * sun) * (1 - 0.5 * glow)
            dome.top.value.copy(work.top).multiplyScalar(0.55 + 0.45 * day)
            dome.bottom.value.copy(work.bottom).multiplyScalar(0.5 + 0.5 * day).lerp(NIGHT_WATER, 0.4 * glow)
        }
        for (const [material, base] of rays) material.uniforms.opacity.value = base * day * (1 + 2.2 * sun) * (1 - 0.7 * glow)
        swimmerLight.light.value = day * (1 + 0.6 * sun) * (1 - 0.6 * glow)
        swimmerLight.tide.value = glow
        if (sand.userData.light) {
            sand.userData.light.value = day * (1 + 1.6 * sun) * (1 - 0.6 * glow)
            sand.userData.tide.value = glow
        }
        for (const material of sparkle) material.uniforms.opacity.value = glow
        sparkles.current.visible = glow > 0.01
        if (visible) tintFog(scene, work.fog.copy(work.baseFog).multiplyScalar(0.55 + 0.45 * day).lerp(NIGHT_WATER, 0.5 * glow))
        if (visible && (burst || tide)) {
            happeningMarks(burst, marks.current.burst ??= {}, [{ at: 0.6 }], () => playMuseumSound('shimmer', { volume: 0.7 }))
            happeningMarks(tide, marks.current.tide ??= {}, TIDE_MARKS, mark => playMuseumSound('twinkle', { volume: mark.volume }))
        }
        if (!lights.ready) return
        setLight(lights.spots[1], day * (1 + 0.9 * sun) * (1 - 0.6 * glow))
        // By night the dome's own lamps carry the room.
        setLight(lights.hemi, (0.5 + 0.5 * day) * (1 + 0.25 * sun) * (1 - 0.35 * glow))
        setLight(lights.ambient, (0.6 + 0.4 * day) * (1 - 0.3 * glow))
        setLight(lights.sun, day * (1 + 0.6 * sun) * (1 - 0.5 * glow))
    })
    return <group ref={anchor}>
        <Whale life={life} active={visible} />
        <Swirl life={life} active={visible} />
        {/* Glowing plankton in the water all round the dome, never inside
            the glass (shown only in a glow tide). */}
        <group ref={sparkles} visible={false}>
            {PLANKTON.map(([low, high, count, size], index) => <Particles key={index} kind="firefly" count={Math.round(count * (quality === 'high' ? 1 : 0.4))}
                low={low} high={high} size={size} speed={0.35} color="#5af4ff" colorB="#8affc0" opacity={0} seed={88 + index} />)}
        </group>
    </group>
}
const TIDE_MARKS = [{ at: 1, volume: 0.8 }, { at: 9, volume: 0.6 }, { at: 18, volume: 0.6 }, { at: 27, volume: 0.5 }]
