/* eslint-disable react-hooks/immutability -- Lights, uniforms, fog and instance matrices are written in place every frame. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Specks } from './RoomPieces'
import { FAR_FISH, swimmerLight, whaleGeometry } from './ReefCreatures'
import { pose, WHALE_ROUTE } from './ReefSwim'
import { reefGuests, reefThreats, useSwimmers } from './ReefSwimmerSet'
import { playMuseumSound } from '../../museumSound'
import {
    findMaterials, happeningMarks, occurrenceRandom, prefersReducedMotion, setLight, skyUniforms, smooth, swell, tintFog,
    useDaylight, useHappenings, useRoomLights,
} from './roomAmbience'
import { useMoments } from './roomMoments'
import './roomAmbienceSounds'

// Out past the glass of the Reef Dome: a whale comes by close along the glass, a
// bait ball of silver fish whirls up by the glass, the sun breaks through
// the surface now and then, and once in a long while the water lights up
// with glowing plankton. The light from above follows the visitor's day.

const HAPPENINGS = [
    { id: 'reef-whale', every: 360, seconds: 30 },
    { id: 'reef-swirl', every: 240, seconds: 20 },
    { id: 'reef-sunburst', every: 300, seconds: 25 },
    { id: 'reef-glow', every: 3600, seconds: 40 },
]

// Its small moments (roomMoments), and the wreck's signal: [on, off] in seconds.
const MOMENTS = ['ray', 'bubbles', 'glimmer', 'signal']
const CALM_MOMENTS = ['ray', 'glimmer', 'signal']
const SIGNAL = [[0.4, 0.55], [0.85, 1.0], [1.3, 1.45], [2.0, 2.5], [2.8, 3.3], [3.6, 4.1], [4.7, 4.85], [5.15, 5.3], [5.6, 5.75]]

// ------------------------------------------------------------------ whale

const WHALE_MARKS = [{ at: 2, volume: 0.9 }, { at: 15, volume: 0.7 }]

function Whale({ life, active, passing }) {
    const mesh = useSwimmers('whale', whaleGeometry, 1)
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), at: new THREE.Vector3(), face: new THREE.Vector3(), x: 0, y: -99, z: 0, reach: 8.5 }), [])
    const marks = useRef({})
    // The schools part before it.
    useEffect(() => {
        reefThreats.push(work)
        return () => { reefThreats.splice(reefThreats.indexOf(work), 1) }
    }, [work])
    useFrame(({ clock }) => {
        const now = life.get('reef-whale')
        mesh.visible = Boolean(now)
        passing.near = 0
        if (!now) {
            work.y = -99
            happeningMarks(null, marks.current)
            return
        }
        // Down the left side of the dome or the right.
        const dir = now.roll < 0.5 ? 1 : -1
        const t = now.progress
        const { at, face } = work
        WHALE_ROUTE.getPoint(t, at)
        WHALE_ROUTE.getPoint(Math.min(1, t + 0.012), face).sub(at)
        if (t > 0.985) face.set(-15, 3.5, 16)
        at.x *= dir
        face.x *= dir
        const beat = clock.elapsedTime * 0.95
        at.y += 0.8 * occurrenceRandom(now, 1) - 0.35 * Math.sin(beat - 0.6)
        // It rolls its pale throat and an eye toward the dome in passing, its whole back in the stroke.
        const close = smooth(0.3, 0.5, t) * (1 - smooth(0.72, 0.9, t))
        pose(work.matrix, at, face, dir * (0.08 + 0.42 * close), 1.2)
        mesh.setMatrixAt(0, work.matrix)
        mesh.instanceMatrix.needsUpdate = true
        mesh.userData.swim.setXYZW(0, beat, 0, 1, 0)
        mesh.userData.swim.needsUpdate = true
        work.x = at.x; work.y = at.y; work.z = at.z
        passing.near = close
        if (!active) return
        happeningMarks(now, marks.current, WHALE_MARKS, mark => playMuseumSound('whale-song', { at: [at.x * 0.6, at.y, at.z * 0.8], volume: mark.volume, reach: 60, wet: 0.75 }))
    })
    return <primitive object={mesh} />
}

// ------------------------------------------------------------- bait ball

// A tight school of small silver fish gathering by the glass, whirling in a
// column and scattering again.
const SWIRL_SPOTS = [[-12.6, -17], [12.8, -16]]
const SWIRL_FISH = 140

function Swirl({ life, active, quality }) {
    // (A phone's is a third the size.)
    const count = quality === 'high' ? SWIRL_FISH : 44
    const mesh = useSwimmers('far-fusilier', FAR_FISH.fusilier, count)
    const fish = useMemo(() => {
        let state = 9
        const random = () => {
            state = (state * 16807) % 2147483647
            return state / 2147483647
        }
        return Array.from({ length: count }, () => ({ height: random(), radius: 0.55 + random() * 0.45, phase: random() * Math.PI * 2, speed: 0.8 + random() * 0.5,
            scatter: [random() - 0.5, random() - 0.5, random() - 0.5] }))
    }, [count])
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
export function ReefLife({ world, visible, quality, sand, skyRef, raysRef, theme, shine }) {
    const anchor = useRef(null)
    const life = useHappenings(world, HAPPENINGS, visible)
    const sky = useDaylight(visible)
    const lights = useRoomLights(anchor)
    const found = useRef(null)
    const sparkles = useRef(null)
    const rising = useRef(null)
    const told = useRef(0)
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const moment = useMoments(world, reduced ? CALM_MOMENTS : MOMENTS, visible)
    // How near the whale is: its bulk shades the dome.
    const passing = useMemo(() => ({ near: 0 }), [])
    const marks = useRef({})
    const work = useMemo(() => ({ fog: new THREE.Color(), top: new THREE.Color(theme.sky.top), bottom: new THREE.Color(theme.sky.bottom), horizon: null, baseFog: new THREE.Color(theme.fog.color) }), [theme])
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
        const shade = 1 - 0.4 * passing.near
        const day = (0.3 + 0.7 * (1 - sky.night)) * shade
        const burst = life.get('reef-sunburst')
        const ray = moment.is('ray')
        const sun = burst ? swell(burst.progress, 0.25, 0.35) * (0.85 + 0.15 * Math.sin(burst.elapsed * 1.9)) : ray ? 0.85 * swell(ray.progress, 0.3, 0.5) : 0
        // A pocket of gas lets go under the sand and frightens the shoals; somebody in the wreck shows a lamp.
        const gas = moment.is('bubbles')
        rising.current.visible = Boolean(gas)
        if (gas) rising.current.children.forEach(child => { child.material.uniforms.opacity.value = 0.9 * swell(gas.progress, 0.15, 0.4) })
        reefGuests.startle = gas && gas.elapsed > 1 ? gas.start : 0
        // And a faint tide of light runs over the sand, by day or night.
        const glimmer = moment.is('glimmer')
        const gleam = glimmer ? 0.62 * swell(glimmer.progress, 0.3, 0.45) : 0
        const lamp = moment.is('signal')
        // Three short, three long, three short.
        reefGuests.signal = lamp ? SIGNAL.reduce((lit, [from, to]) => Math.max(lit, THREE.MathUtils.smoothstep(lamp.elapsed, from, from + 0.07) * (1 - THREE.MathUtils.smoothstep(lamp.elapsed, to, to + 0.12))), 0) : 0
        const now = moment.now
        if (visible && now && now.start !== told.current) {
            told.current = now.start
            if (gas) playMuseumSound('bubbles', { at: [-6, 1, -22], volume: 0.9, reach: 26 })
            if (glimmer) playMuseumSound('twinkle', { volume: 0.4 })
            if (ray) playMuseumSound('shimmer', { volume: 0.35 })
        }
        const tide = life.get('reef-glow')
        const glow = tide ? swell(tide.progress, 0.15, 0.2) : 0
        const night = sky.night
        if (dome) {
            dome.water.value = 0.74 * day * (1 + 0.9 * sun) * (1 - 0.5 * glow)
            dome.top.value.copy(work.top).multiplyScalar(0.2 + 0.8 * day)
            work.horizon ??= dome.horizon.value.clone()
            dome.horizon.value.copy(work.horizon).multiplyScalar(0.24 + 0.76 * day).lerp(NIGHT_WATER, 0.5 * glow)
            dome.bottom.value.copy(work.bottom).multiplyScalar(0.22 + 0.78 * day).lerp(NIGHT_WATER, 0.4 * glow)
        }
        for (const [material, base] of rays) material.uniforms.opacity.value = base * day * (1 + 2.2 * sun) * (1 - 0.7 * glow)
        swimmerLight.light.value = day * (1 + 0.6 * sun) * (1 - 0.6 * glow)
        swimmerLight.tide.value = glow
        if (sand.userData.light) {
            sand.userData.light.value = day * (1 + 1.6 * sun) * (1 - 0.6 * glow)
            // Any night, a little of it stirs wherever a visitor treads.
            sand.userData.tide.value = Math.max(glow, 0.24 * night, gleam)
        }
        // A few sparks drift in the dark water every night.
        const drifting = Math.max(glow, 0.32 * night)
        for (const material of sparkle) material.uniforms.opacity.value = drifting
        sparkles.current.visible = drifting > 0.01
        if (visible) tintFog(scene, work.fog.copy(work.baseFog).multiplyScalar(0.24 + 0.76 * day).lerp(NIGHT_WATER, 0.5 * glow))
        if (visible && (burst || tide)) {
            happeningMarks(burst, marks.current.burst ??= {}, [{ at: 0.6 }], () => playMuseumSound('shimmer', { volume: 0.7 }))
            happeningMarks(tide, marks.current.tide ??= {}, TIDE_MARKS, mark => playMuseumSound('twinkle', { volume: mark.volume }))
        }
        if (!lights.ready) return
        setLight(lights.spots[1], day * (1 + 0.9 * sun) * (1 - 0.6 * glow))
        // The chest's gold (a desktop's third point light).
        setLight(lights.points[2], shine.value)
        // By night the dome's own lamps carry the room.
        setLight(lights.hemi, (0.32 + 0.68 * day) * (1 + 0.25 * sun) * (1 - 0.55 * glow))
        setLight(lights.ambient, (0.42 + 0.58 * day) * (1 - 0.4 * glow))
        setLight(lights.sun, day * (1 + 0.6 * sun) * (1 - 0.5 * glow))
    })
    return <group ref={anchor}>
        <Whale life={life} active={visible} passing={passing} />
        <Swirl life={life} active={visible} quality={quality} />
        {/* Glowing plankton in the water all round the dome, never inside
            the glass (all alight in a glow tide, a few by night). */}
        <group ref={rising} visible={false}>
            {[[-9.2, -26.6], [9.6, -26.2]].map(([x, z], index) => <Specks key={x} kind="bubble" count={quality === 'high' ? 240 : 80} low={[x - 2.2, 0, z - 1.2]} high={[x + 2.2, 13, z + 1.2]} size={0.75} speed={3.2} color="#dffaff" opacity={0} seed={71 + index} />)}
        </group>
        <group ref={sparkles} visible={false}>
            {PLANKTON.map(([low, high, count, size], index) => <Specks key={index} kind="firefly" count={Math.round(count * (quality === 'high' ? 1 : 0.4))}
                low={low} high={high} size={size} speed={0.35} color="#5af4ff" colorB="#8affc0" opacity={0} seed={88 + index} />)}
        </group>
    </group>
}
const TIDE_MARKS = [{ at: 1, volume: 0.8 }, { at: 9, volume: 0.6 }, { at: 18, volume: 0.6 }, { at: 27, volume: 0.5 }]
