/* eslint-disable react-hooks/immutability -- Lights, uniforms, fog and instance matrices are written in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Particles, surfaceDetail } from '../kit'
import { playMuseumSound } from '../../museumSound'
import {
    bodyGeometry, findMaterials, happeningMarks, occurrenceRandom, prefersReducedMotion, setLight, skyUniforms, smooth, swell, tintFog,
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

// A great whale, 14 m long, built nose along +z: a long body, a broad tail
// fluke on a hinge and two long flippers.
function whaleParts() {
    const profile = [[0.01, -7], [0.5, -6.2], [0.9, -4.5], [1.6, -2], [1.95, 0.5], [1.9, 3], [1.6, 5.2], [1.1, 6.6], [0.5, 7.2], [0.01, 7.4]]
    const body = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 24).rotateX(Math.PI / 2)
    const fluke = new THREE.Shape()
    fluke.moveTo(0, 0.4)
    fluke.quadraticCurveTo(1.6, 0.3, 2.6, -1.1)
    fluke.quadraticCurveTo(1.2, -0.7, 0, -0.9)
    fluke.quadraticCurveTo(-1.2, -0.7, -2.6, -1.1)
    fluke.quadraticCurveTo(-1.6, 0.3, 0, 0.4)
    const flipper = new THREE.Shape()
    flipper.moveTo(0, 0.5)
    flipper.quadraticCurveTo(1.8, 0.2, 3.6, -1.4)
    flipper.quadraticCurveTo(1.6, -0.6, 0, -0.5)
    const shade = (colour, x, y) => colour.set('#1e2c38').lerp(new THREE.Color('#5a6c78'), THREE.MathUtils.smoothstep(-y, 0.2, 1.4))
    return {
        body: bodyGeometry([[body, shade, [0, 0, 0], [0, 0, 0], [1, 0.82, 1]]]),
        fluke: bodyGeometry([[new THREE.ShapeGeometry(fluke, 10).rotateX(-Math.PI / 2), '#22303c']]),
        flipper: bodyGeometry([[new THREE.ShapeGeometry(flipper, 8).rotateX(-Math.PI / 2), '#2a3844']]),
    }
}

const WHALE_MARKS = [{ at: 2, volume: 0.9 }, { at: 15, volume: 0.7 }]

function Whale({ life, active }) {
    const whale = useRef(null)
    const fluke = useRef(null)
    const flippers = useRef([])
    const parts = useMemo(() => whaleParts(), [])
    // Grey-blue skin: mottled, scarred and barnacled in patches (local: it swims).
    const material = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), 'stone',
        { local: true, scale: 1.5, mottle: 0.4, pits: 0.35, grime: 0.35, grimeColor: '#d0d8dc', bump: 0.3 }), [])
    useLayoutEffect(() => () => { Object.values(parts).forEach(geometry => geometry.dispose()); material.dispose() }, [parts, material])
    const marks = useRef({})
    useFrame(({ clock }) => {
        const group = whale.current
        if (!group) return
        const now = life.get('reef-whale')
        group.visible = Boolean(now)
        if (!now) {
            happeningMarks(null, marks.current)
            return
        }
        // Across the far side of the dome, beyond the photo, one way or the other.
        const dir = now.roll < 0.5 ? 1 : -1
        const t = now.progress
        const x = dir * (-44 + 88 * t)
        const z = -31 - 3 * Math.sin(Math.PI * t)
        const y = 12 + 1.2 * Math.sin(t * 5) + 1.5 * occurrenceRandom(now, 1)
        group.position.set(x, y, z)
        group.rotation.set(0.05 * Math.cos(t * 5), dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0.04 * Math.sin(t * 3))
        const stroke = Math.sin(clock.elapsedTime * 0.9)
        if (fluke.current) fluke.current.rotation.x = stroke * 0.35
        group.position.y += stroke * 0.25
        flippers.current.forEach((flipper, index) => { if (flipper) flipper.rotation.z = (index ? -1 : 1) * (0.25 + 0.12 * Math.sin(clock.elapsedTime * 0.6)) })
        if (!active) return
        happeningMarks(now, marks.current, WHALE_MARKS, mark => playMuseumSound('whale-song', { at: [x * 0.5, y, z * 0.6], volume: mark.volume, reach: 60, wet: 0.75 }))
    })
    return <group ref={whale} visible={false} scale={1.2}>
        <mesh geometry={parts.body} material={material} />
        <group ref={fluke} position={[0, 0, -6.8]}><mesh geometry={parts.fluke} material={material} /></group>
        {[1, -1].map((side, index) => <group key={side} ref={element => { flippers.current[index] = element }} position={[side * 1.5, -0.7, 3]}
            scale={[side, 1, 1]}>
            <mesh geometry={parts.flipper} material={material} />
        </group>)}
    </group>
}

// ------------------------------------------------------------- bait ball

// A tight school of small silver fish gathering by the glass, whirling in a
// column and scattering again.
const SWIRL_SPOTS = [[-12.6, -17], [12.8, -16]]
const SWIRL_FISH = 140

function Swirl({ life, active }) {
    const mesh = useRef(null)
    const geometry = useMemo(() => bodyGeometry([
        [new THREE.SphereGeometry(1, 8, 6), (colour, x, y) => colour.set(y > 0.03 ? '#4e6676' : '#c8d6de'), [0, 0, 0], [0, 0, 0], [0.04, 0.07, 0.2]],
        [new THREE.ConeGeometry(0.06, 0.11, 4).rotateX(-Math.PI / 2), '#90a4b0', [0, 0, -0.24]],
    ]), [])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.3, emissive: '#2a4a5a', emissiveIntensity: 0.45 }), [])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const fish = useMemo(() => {
        let state = 9
        const random = () => {
            state = (state * 16807) % 2147483647
            return state / 2147483647
        }
        return Array.from({ length: SWIRL_FISH }, () => ({ height: random(), radius: 0.55 + random() * 0.45, phase: random() * Math.PI * 2, speed: 0.8 + random() * 0.5,
            scatter: [random() - 0.5, random() - 0.5, random() - 0.5] }))
    }, [])
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), position: new THREE.Vector3(), ahead: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0),
        scale: new THREE.Vector3() }), [])
    const marks = useRef({})
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        const target = mesh.current
        if (!target) return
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
        const { matrix, position, ahead, up, scale } = work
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
            matrix.lookAt(ahead, position, up)
            const size = Math.max(0.001, smooth(0.05, 0.6, gather))
            matrix.scale(scale.set(size, size, size))
            matrix.setPosition(position)
            target.setMatrixAt(index, matrix)
        })
        target.instanceMatrix.needsUpdate = true
        if (!active) return
        happeningMarks(now, marks.current, SWIRL_MARKS, mark => playMuseumSound(mark.sound, { at: [cx, 3, cz], volume: mark.volume, reach: 30 }))
    })
    return <instancedMesh ref={mesh} args={[geometry, material, SWIRL_FISH]} visible={false} frustumCulled={false} />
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
