/* eslint-disable react-hooks/immutability -- Lights, uniforms and the shared ambience are written in place every frame. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { playMuseumSound } from '../../museumSound'
import { InstanceColors, surfaceDetail } from '../kit'
import { RoomPaint } from './roomPaint'
import { Specks } from './RoomPieces'
import { CART, cartAlong, swingLoad } from './LairCart'
import { JETS, lavaGeysers } from './LairGeysers'
import { alarmLevel, exhaustGeometry, exhaustMaterial } from './LairSilo'
import { bodyGeometry, happeningMarks, prefersReducedMotion, setFlare, setLight, smooth, swell, useHappenings, usePuffs, useRoomLights, useSeason } from './roomAmbience'
import { Flare } from './roomAmbienceParts'
import { useMoments } from './roomMoments'
import './roomAmbienceSounds'

// The lair goes about its business: steam blows from a pipe joint, the lava
// heaves and glows hotter, a cargo gondola rides the roof truss, and once
// in a long while the rocket in the silo fires a test burn.

const HAPPENINGS = [
    { id: 'lair-steam', every: 150, seconds: 9 },
    { id: 'lair-surge', every: 240, seconds: 14 },
    { id: 'lair-cart', every: 210, seconds: 24 },
    { id: 'lair-launch-test', every: 3600, seconds: 32 },
]

// Its small moments (roomMoments). With reduced motion, the quiet ones.
const MOMENTS = ['tremor', 'steam', 'jet', 'flock']
const CALM_MOMENTS = ['steam', 'flock']

// The silo's rocket (see LairTheme's Silo) and its nozzle.
const SILO = { x: -16.6, z: -11.4, nozzle: -11 }

// ------------------------------------------------------------------ steam

// Pipe joints along the wall pipes (y 2.5), in view from the entrance; the
// left wall skips the silo's opening.
const JOINTS = [[-1, -16.8], [-1, -19.4], [1, -6.4], [1, -14.2], [1, -16.8], [1, -19.4]]

function Steam({ life, active, moment }) {
    // Soft and wispy: thin where it leaves the joint, spreading as it cools.
    const jet = usePuffs({ count: 120, color: '#e2d8d0', colorB: '#c4b8ae', size: 0.8, opacity: 0.5, emit: 3, life: 2.4,
        drift: [0, 0.9, 0], spread: [0.15, 0.15, 0.15], lift: 0.2, grow: 4.4, seed: 11 })
    const leak = usePuffs({ count: 60, color: '#d8ccc4', size: 1.4, opacity: 0.38, emit: 5, life: 3.6, drift: [0, 1.6, 0], spread: [0.25, 0.2, 0.25],
        lift: 0.1, grow: 2.6, seed: 12 })
    const marks = useRef({})
    useFrame(() => {
        const now = life.get('lair-steam') ?? moment.is('steam')
        if (!now) {
            jet.userData.setAge(-1)
            leak.userData.setAge(-1)
            happeningMarks(null, marks.current)
            return
        }
        const [side, z] = JOINTS[Math.floor(now.roll * JOINTS.length) % JOINTS.length]
        const at = [side * 10.5, 2.55, z]
        for (const puffs of [jet, leak]) puffs.material.uniforms.origin.value.set(...at)
        jet.material.uniforms.drift.value.set(-side * 2.8, 1.1, 0)
        leak.material.uniforms.drift.value.set(-side * 0.7, 1.6, 0)
        jet.userData.setAge(now.elapsed)
        leak.userData.setAge(now.elapsed - 1.8)
        if (!active) return
        happeningMarks(now, marks.current, STEAM_MARKS, mark => playMuseumSound('steam-hiss', { at, volume: mark.volume, reach: 18 }))
    })
    return <>
        <primitive object={jet} />
        <primitive object={leak} />
    </>
}
const STEAM_MARKS = [{ at: 0, volume: 0.9 }, { at: 3.2, volume: 0.45 }]

// --------------------------------------------------------------- gondola

// A cargo gondola riding under the roof truss's bottom chord across the
// cave (above the monitor wall's sight line; no lamps hang from this truss):
// out of the rock on the left, a pause mid-way with a gentle swing, and on
// into the rock on the right. An amber beacon turns.
const GONDOLA = { z: -15.5, rail: 8.16, from: -13, to: 13 }

function Gondola({ life, active, festive }) {
    // Sparks where the brake shoes bite, and again as the wheels scrabble off.
    const sparks = usePuffs({ count: 46, color: '#ffe0a0', colorB: '#ff7a20', size: 0.07, opacity: 1, additive: true, emit: 0.45, life: 0.8, drift: [1.3, -0.9, 0],
        spread: [0.35, 0.05, 0.16], lift: -0.9, grow: 0.3, seed: 31 })
    const load = useMemo(() => ({ angle: 0, speed: 0, start: 0 }), [])
    // At the end of December the load is presents (fetched with the rest of the season's things).
    const [gifts, setGifts] = useState(null)
    useEffect(() => {
        if (!festive) return undefined
        let here = true
        let made = null
        import('./LairParcels').then(({ parcels }) => { if (here) setGifts(made = parcels()) }, () => {})
        return () => { here = false; made?.dispose() }
    }, [festive])
    const trolley = useRef(null)
    const car = useRef(null)
    const beacon = useRef(null)
    const lamp = useRef(null)
    const { body, material, glass } = useMemo(() => {
        const box = (w, h, d) => new THREE.BoxGeometry(w, h, d)
        const wheel = () => new THREE.CylinderGeometry(0.1, 0.1, 0.06, 12)
        return {
            body: {
                trolley: bodyGeometry([
                    [box(0.9, 0.22, 0.34), '#3a3c41', [0, 0, 0]],
                    ...[-0.3, 0.3].flatMap(x => [-0.12, 0.12].map(z => [wheel(), '#18181a', [x, 0.12, z], [Math.PI / 2, 0, 0]])),
                    [box(0.05, 0.62, 0.05), '#26272b', [-0.3, -0.42, 0]],
                    [box(0.05, 0.62, 0.05), '#26272b', [0.3, -0.42, 0]],
                ]),
                car: bodyGeometry([
                    [box(1.3, 0.08, 0.9), '#26272b', [0, 0, 0]],
                    [box(1.24, 0.56, 0.84), '#56603e', [0, -0.34, 0]],
                    [box(1.26, 0.06, 0.86), '#2f3424', [0, -0.12, 0]],
                    [box(1.32, 0.1, 0.92), '#c0962c', [0, -0.66, 0]],
                    [box(0.6, 0.18, 0.02), '#d8c890', [0, -0.36, 0.43]],
                    [box(0.06, 0.14, 0.06), '#1c1c1e', [0.45, 0.1, 0]],
                ]),
            },
            // Painted steel, chipped and oily (the detail rides with the moving car).
            material: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.45, roughness: 0.5 }), 'paintedMetal', { local: true }),
            glass: new RoomPaint({ color: '#ffb02a', toneMapped: false }),
        }
    }, [])
    useLayoutEffect(() => () => { body.trolley.dispose(); body.car.dispose(); material.dispose(); glass.dispose() }, [body, material, glass])
    const marks = useRef({})
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }, delta) => {
        const group = trolley.current
        if (!group) return
        const now = life.get('lair-cart')
        group.visible = Boolean(now)
        if (!now) {
            sparks.userData.setAge(-1)
            happeningMarks(null, marks.current)
            return
        }
        // Hauled out to the middle, braked, and on (LairCart).
        const e = now.elapsed
        const span = GONDOLA.to - GONDOLA.from
        const x = GONDOLA.from + span * cartAlong(e)
        group.position.set(x, GONDOLA.rail, GONDOLA.z)
        // The car is thrown forward by the brake and left behind by the haul, and swings itself out.
        if (load.start !== now.start) { load.start = now.start; load.angle = load.speed = 0 }
        const dt = Math.min(delta, 0.04)
        const step = 1 / 60
        const acceleration = span * (cartAlong(e + step) - 2 * cartAlong(e) + cartAlong(e - step)) / step / step
        swingLoad(load, THREE.MathUtils.clamp(acceleration, -5, 5), dt)
        if (car.current) {
            car.current.rotation.z = (reduced ? 0.25 : 1) * load.angle
            // The motor's shudder, while it hauls.
            const hauling = (e > CART.away && e < CART.stop) || (e > CART.again && e < CART.gone)
            car.current.position.y = -0.72 + (hauling && !reduced ? 0.006 * Math.sin(clock.elapsedTime * 41) : 0)
        }
        const strike = e < CART.again ? e - CART.stop + 0.4 : e - CART.again
        sparks.material.uniforms.origin.value.set(x, GONDOLA.rail + 0.12, GONDOLA.z)
        sparks.material.uniforms.drift.value.x = e < CART.again ? 1.5 : -1.2
        sparks.userData.setAge(reduced ? -1 : strike)
        const turning = reduced ? 0.6 : 0.25 + 0.75 * Math.max(0, Math.sin(clock.elapsedTime * 5.5)) ** 3
        setFlare(beacon.current, 0.85 * turning)
        setFlare(lamp.current, 0.6)
        if (!active) return
        happeningMarks(now, marks.current, CART_MARKS, mark => playMuseumSound(mark.sound, { at: [x, GONDOLA.rail, GONDOLA.z], volume: mark.volume, reach: 22 }))
    })
    return <><primitive object={sparks} /><group ref={trolley} visible={false}>
        <mesh geometry={body.trolley} material={material} />
        <group ref={car} position={[0, -0.72, 0]}>
            <mesh geometry={body.car} material={material} />
            {gifts && <mesh geometry={gifts} material={material} />}
            <mesh material={glass} position={[0.45, 0.22, 0]}><cylinderGeometry args={[0.07, 0.07, 0.12, 10]} /></mesh>
            <mesh material={glass} position={[0, -0.36, 0.441]}><planeGeometry args={[0.5, 0.1]} /></mesh>
            <Flare ref={beacon} position={[0.45, 0.24, 0]} color="#ffa424" size={1.8} />
            <Flare ref={lamp} position={[0, -0.36, 0.6]} color="#ffd9a0" size={1} />
        </group>
    </group></>
}
const CART_MARKS = [
    { at: 0.4, sound: 'lift-clank', volume: 0.5 }, { at: 0.9, sound: 'lift-hum', volume: 0.9 }, { at: 5.8, sound: 'lift-hum', volume: 0.6 },
    { at: 9.3, sound: 'lift-clank', volume: 0.8 }, { at: 9.8, sound: 'creak', volume: 0.35 }, { at: 12.4, sound: 'beeps', volume: 0.3 }, { at: 13.4, sound: 'lift-hum', volume: 0.9 },
    { at: 18.3, sound: 'lift-hum', volume: 0.6 },
]

// ------------------------------------------------------------ test burn

// Countdown (the whole deck goes to red alert), ignition: fire boils up the
// shaft round the rocket and a wall of smoke and sparks rolls out over the
// rail; a long burn, then shutdown and the smoke thinning. `ambience.burn`
// lights the shaft and the lava light by the opening, `ambience.warn` is the
// countdown's red.
const BURN_ON = 4
const BURN_OFF = 26

function TestBurn({ life, active, ambience }) {
    const fire = useRef(null)
    const glows = useRef([])
    const warnings = useRef([])
    const smoke = usePuffs({ count: 240, color: '#b8642c', colorB: '#8a6a58', size: 2.8, opacity: 0.62, emit: 22, life: 9, drift: [0, 11, 0],
        spread: [3.8, 2.5, 3.8], lift: 0.025, grow: 1.6, seed: 21 })
    // What the ignition throws out through the opening, over the bridge.
    const blast = usePuffs({ count: 110, color: '#d08850', colorB: '#6e5a50', size: 1.5, opacity: 0.55, emit: 3.2, life: 5.5, drift: [4.6, 0.7, 0],
        spread: [0.8, 1.6, 3.6], lift: 0.06, grow: 2.6, seed: 23 })
    const sparks = usePuffs({ count: 160, color: '#ffb050', colorB: '#ff6a20', size: 0.09, opacity: 1, additive: true, emit: 21, life: 2.2, drift: [2.6, 3.6, 0],
        spread: [2.4, 2.4, 4.4], lift: -0.12, grow: 0.4, seed: 24 })
    useLayoutEffect(() => {
        smoke.material.uniforms.origin.value.set(SILO.x, -5, SILO.z)
        blast.material.uniforms.origin.value.set(-12.4, 1.0, SILO.z)
        sparks.material.uniforms.origin.value.set(-13.4, 0.4, SILO.z)
    }, [smoke, blast, sparks])
    const [geometry, material] = useMemo(() => [exhaustGeometry(), exhaustMaterial()], [])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const marks = useRef({})
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        const now = life.get('lair-launch-test')
        const t = clock.elapsedTime
        if (!now) {
            ambience.burn = ambience.warn = ambience.alarm.drill = 0
            if (fire.current) fire.current.visible = false
            glows.current.forEach(glow => setFlare(glow, 0))
            warnings.current.forEach(glow => setFlare(glow, 0))
            for (const puffs of [smoke, blast, sparks]) puffs.userData.setAge(-1)
            happeningMarks(null, marks.current)
            return
        }
        const e = now.elapsed
        const burn = smooth(BURN_ON, BURN_ON + 0.5, e) * (1 - smooth(BURN_OFF - 0.5, BURN_OFF + 1.5, e))
        const flicker = reduced ? 1 : 0.88 + 0.09 * Math.sin(t * 37) + 0.06 * Math.sin(t * 23.3 + 1)
        // It leaps up the shaft as it lights, then settles to a roar.
        const kick = burn * Math.exp(-Math.max(0, e - BURN_ON - 0.4) * 0.8)
        ambience.burn = burn * flicker * (1 + 0.5 * kick)
        ambience.alarm.drill = smooth(0, 0.4, e) * (1 - smooth(BURN_ON + 1.5, BURN_ON + 3, e))
        if (fire.current) fire.current.visible = burn > 0.005
        material.uniforms.time.value = reduced ? t * 0.35 : t
        material.uniforms.burn.value = burn
        material.uniforms.reach.value = burn * (0.7 + 0.3 * flicker) * (0.72 + 0.45 * kick)
        setFlare(glows.current[0], 0.95 * burn * flicker)
        setFlare(glows.current[1], 0.6 * burn * flicker)
        setFlare(glows.current[2], Math.min(1, (0.26 + 0.5 * kick) * burn))
        // The warning lights blink through the countdown and the burn.
        const blink = reduced ? 0.6 : (Math.sin(t * 6) > 0 ? 1 : 0.15)
        const warning = smooth(0, 0.5, e) * (1 - smooth(BURN_OFF + 1, BURN_OFF + 3, e)) * blink
        ambience.warn = warning * (1 - burn)
        warnings.current.forEach(glow => setFlare(glow, 0.9 * warning))
        smoke.userData.setAge(e - BURN_ON - 0.2)
        blast.userData.setAge(e - BURN_ON - 0.1)
        sparks.userData.setAge(reduced ? -1 : e - BURN_ON)
        if (!active) return
        happeningMarks(now, marks.current, BURN_MARKS, mark => playMuseumSound(mark.sound, { at: [SILO.x + 4, 0, SILO.z], volume: mark.volume, reach: 40, wet: 0.5 }))
    })
    return <group>
        <mesh ref={fire} geometry={geometry} material={material} position={[SILO.x, 0, SILO.z]} visible={false} renderOrder={4} />
        <Flare ref={element => { glows.current[0] = element }} position={[SILO.x, SILO.nozzle - 0.8, SILO.z]} color="#ffc070" size={11} />
        <Flare ref={element => { glows.current[1] = element }} position={[SILO.x, -4, SILO.z]} color="#ff7a2a" size={20} softness={2.2} />
        <Flare ref={element => { glows.current[2] = element }} position={[-12.2, 1.8, SILO.z]} color="#ff8030" size={13} softness={2.4} />
        {[-9.62, -13.18].map((z, index) => <Flare key={z} ref={element => { warnings.current[index] = element }} position={[-10.6, 6.6, z]} color="#ff2a1a" size={3.4} />)}
        <primitive object={smoke} />
        <primitive object={blast} />
        <primitive object={sparks} />
    </group>
}
const BURN_MARKS = [
    { at: 0.3, sound: 'beeps', volume: 0.5 }, { at: 1.3, sound: 'beeps', volume: 0.5 }, { at: 2.3, sound: 'beeps', volume: 0.5 },
    { at: 3.3, sound: 'klaxon', volume: 0.25 },
    { at: BURN_ON, sound: 'rocket-ignite', volume: 0.8 },
    { at: BURN_ON, sound: 'rocket-rumble', volume: 0.9 }, { at: BURN_ON + 5.6, sound: 'rocket-rumble', volume: 0.9 },
    { at: BURN_ON + 11.2, sound: 'rocket-rumble', volume: 0.9 }, { at: BURN_ON + 16.8, sound: 'rocket-rumble', volume: 0.7 },
    { at: BURN_OFF, sound: 'power-down', volume: 0.4 },
]

// ------------------------------------------------------------ the season

// Late December: strings of little coloured bulbs swagged along both catwalk
// railings, twinkling slowly (steady with reduced motion).
const BULB_COLOURS = ['#ffc870', '#ff5a3c', '#6aff9a', '#5aa8ff', '#fff0c0']

function FestiveLights() {
    const bulbs = useRef(null)
    const { wire, bulb, items } = useMemo(() => {
        const tubes = []
        const points = []
        for (const side of [-1, 1]) {
            for (let z = 0; z > -21.6; z -= 1.8) {
                const from = new THREE.Vector3(side * 9.47, 6.88, z)
                const to = new THREE.Vector3(side * 9.47, 6.88, z - 1.8)
                const curve = new THREE.QuadraticBezierCurve3(from, new THREE.Vector3(side * 9.47, 6.52, z - 0.9), to)
                tubes.push(new THREE.TubeGeometry(curve, 10, 0.008, 4))
                for (let index = 1; index <= 4; index += 1) points.push(curve.getPoint(index / 5).add(new THREE.Vector3(0, -0.05, 0)))
            }
        }
        return { wire: mergeGeometries(tubes, false), bulb: new THREE.SphereGeometry(0.045, 8, 6), items: points }
    }, [])
    const materials = useMemo(() => ({
        wire: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.7 }),
        bulb: new RoomPaint({ color: '#ffffff', toneMapped: false }),
    }), [])
    useLayoutEffect(() => () => { wire.dispose(); bulb.dispose(); materials.wire.dispose(); materials.bulb.dispose() }, [wire, bulb, materials])
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), colour: new THREE.Color(), base: BULB_COLOURS.map(colour => new THREE.Color(colour)), next: 0 }), [])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useLayoutEffect(() => {
        const mesh = bulbs.current
        if (!mesh) return
        items.forEach((point, index) => {
            mesh.setMatrixAt(index, work.matrix.makeTranslation(point.x, point.y, point.z))
            mesh.setColorAt(index, work.base[index % work.base.length])
        })
        mesh.instanceMatrix.needsUpdate = true
        mesh.instanceColor.needsUpdate = true
    }, [items, work])
    useFrame(({ clock }) => {
        const mesh = bulbs.current
        const t = clock.elapsedTime
        if (!mesh || reduced || t < work.next) return
        // A few times a second: each bulb breathes on its own slow phase.
        work.next = t + 0.2
        items.forEach((_, index) => {
            const glow = 0.55 + 0.45 * Math.max(0, Math.sin(t * 0.9 + index * 2.39))
            mesh.setColorAt(index, work.colour.copy(work.base[index % work.base.length]).multiplyScalar(glow))
        })
        mesh.instanceColor.needsUpdate = true
    })
    return <group>
        <mesh geometry={wire} material={materials.wire} />
        <instancedMesh ref={bulbs} args={[bulb, materials.bulb, items.length]} frustumCulled={false}>
            <InstanceColors count={items.length} />
        </instancedMesh>
    </group>
}

// ------------------------------------------------------------------ room

const ALERT = new THREE.Color('#ff1c0c')
const FIRE = new THREE.Color('#ff9a40')

// `ambience` ({ surge, burn, warn, alarm }) is read by the theme's lava, veins, silo and glows.
export function LairLife({ world, visible, ambience, quality }) {
    const anchor = useRef(null)
    const life = useHappenings(world, HAPPENINGS, visible)
    const lights = useRoomLights(anchor)
    const season = useSeason()
    const marks = useRef({})
    const jetMarks = useRef({})
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const moment = useMoments(world, reduced ? CALM_MOMENTS : MOMENTS, visible)
    const told = useRef(0)
    const dust = usePuffs({ count: 200, color: '#d8b898', colorB: '#8a6c56', size: 1.1, opacity: 0.7, emit: 3.4, life: 3.8, drift: [0, -5, 0], spread: [6, 0.3, 4], lift: 0.02, grow: 1.9, seed: 33 })
    useLayoutEffect(() => { dust.material.uniforms.origin.value.set(0, 8.3, -10) }, [dust])
    const geysers = useMemo(() => lavaGeysers(quality === 'high' ? 340 : 110), [quality])
    useLayoutEffect(() => () => { geysers.geometry.dispose(); geysers.material.dispose() }, [geysers])
    useFrame(({ clock }) => {
        const surge = life.get('lair-surge')
        // Two at the seal turn the keys together (PairPlaces), and the mountain answers.
        const { pair } = ambience
        const answer = pair.done || clock.elapsedTime - pair.since < 14 ? clock.elapsedTime - pair.since : -1
        const spit = moment.is('jet')
        const lone = spit ? JETS[Math.floor(spit.roll * JETS.length)] : null
        const throwing = surge ? surge.elapsed : answer >= 0 && answer < 14 ? answer : lone ? lone[2] + spit.elapsed - 0.3 : -1
        geysers.material.uniforms.only.value = lone && !surge && answer !== throwing ? lone[2] : -1
        // The mountain shivers: the lamps swing, the lava stirs and grit sifts down from the roof.
        const tremor = moment.is('tremor')
        dust.userData.setAge(tremor ? tremor.elapsed : -1)
        const bats = moment.is('flock')
        ambience.swoop = bats ? swell(bats.progress, 0.3, 0.35) : 0
        const now = moment.now
        if (visible && now && now.start !== told.current) {
            told.current = now.start
            if (tremor) playMuseumSound('rocket-rumble', { at: [0, 6, -9], volume: 0.22, reach: 40 })
            if (lone && !reduced) playMuseumSound('lava-surge', { at: [lone[0] * 10, 0.5, lone[1]], volume: 0.5, reach: 18 })
        }
        geysers.visible = throwing >= 0 && !reduced
        if (geysers.visible) geysers.material.uniforms.age.value = throwing
        ambience.surge = !surge && throwing >= 0 ? swell(throwing / 14, 0.12, 0.5) : surge ? swell(surge.progress, 0.25, 0.4) * (0.85 + 0.15 * Math.sin(surge.elapsed * 1.7)) : tremor ? 0.9 * swell(tremor.progress, 0.1, 0.6) : lone ? 0.45 * swell(spit.progress, 0.08, 0.6) : 0
        if (visible && surge) {
            happeningMarks(surge, marks.current, SURGE_MARKS, mark => {
                for (const side of [-1, 1]) playMuseumSound('lava-surge', { at: [side * 9.9, 0, mark.z], volume: mark.volume, reach: 16 })
            })
            if (!reduced) happeningMarks(surge, jetMarks.current, JET_MARKS, mark => playMuseumSound('lava-surge', { at: [mark.x, 0.5, mark.z], volume: 0.4, reach: 12 }))
        } else {
            happeningMarks(null, marks.current)
            happeningMarks(null, jetMarks.current)
        }
        if (!lights.ready) return
        // Red alert: the deck's own lamps fail to a glimmer and red light
        // throbs in their place, one side and then the other.
        const alert = alarmLevel(ambience.alarm)
        const beat = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(clock.elapsedTime * 6.5)
        setLight(lights.points[0], 1 + alert * (4.6 * beat - 0.8), ALERT, alert)
        setLight(lights.points[1], 1 + alert * (3.8 - 4.6 * beat), ALERT, alert)
        setLight(lights.spots[0], 1 + alert * (2 + 7 * beat), ALERT, alert)
        setLight(lights.spots[1], 1 - 0.8 * alert)
        setLight(lights.hemi, 1 - 0.3 * alert, ALERT, 0.85 * alert)
        setLight(lights.ambient, 1 - 0.25 * alert, ALERT, 0.5 * alert)
        // The lava under each rail (points 2 and 3, on desktops) heaves with
        // the surge; the left one, by the silo, flares with the test burn.
        setLight(lights.points[2], 1 + 1.4 * ambience.surge + 6 * ambience.burn, FIRE, 0.6 * Math.min(1, ambience.burn))
        setLight(lights.points[3], 1 + 1.4 * ambience.surge + 0.8 * ambience.burn)
    })
    return <group ref={anchor}>
        <primitive object={dust} />
        <Steam life={life} active={visible} moment={moment} />
        {/* What hisses softly all day: two joints that never quite seal. */}
        {LEAKS.map(([x, y, z], index) => <Specks key={index} kind="ember" count={quality === 'high' ? 22 : 10} low={[x - 0.06, y, z - 0.06]} high={[x + 0.06, y + 1.7, z + 0.06]} size={0.5} speed={0.75}
            color="#cfc4ba" opacity={0.17} additive={false} seed={61 + index} />)}
        <Gondola life={life} active={visible} festive={season.festive} />
        <TestBurn life={life} active={visible} ambience={ambience} />
        <primitive object={geysers} />
        {season.festive && <FestiveLights />}
    </group>
}
const LEAKS = [[10.45, 2.7, -11.6], [-10.45, 2.7, -5.2], [-10.45, 2.7, -18.0]]
const JET_MARKS = JETS.map(([side, z, at]) => ({ at, x: side * 10, z }))
const SURGE_MARKS = [{ at: 0.2, z: -8, volume: 0.9 }, { at: 6.5, z: -18, volume: 0.6 }]
