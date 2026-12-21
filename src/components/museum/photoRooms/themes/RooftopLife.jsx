/* eslint-disable react-hooks/immutability -- The sky, the room's lights, the weather and the visitors from the sky animate in place. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { glowTexture } from '../kit'
import { playMuseumSound } from '../../museumSound'
import { findSkyUniforms, happeningCue, happeningStarted, prefersReducedMotion, swell, useDaylight, useGlowMaterial, useHappenings, useRoomLights } from './roomLife'
import { DriftField, HappeningLoop, SkyFlyer } from './SkyLife'
import { box, cylinder, lathe, partsBuilder, sphere } from './DriveInRooftopParts'
import './roomSounds'
import { detailed } from './surfaceDetail'

// The Neon Rooftop comes alive: the sky follows the visitor's clock (morning
// haze over the towers, a sunset, the neon night), a downpour sweeps across
// the roof now and then (with thunder, some nights), planes cross the
// skyline, pigeons drop onto the parapet, a siren wails streets away, and,
// rarely, a helicopter's searchlight sweeps the roof. By the season: autumn
// leaves blow across, winter dusts the ledges with snow, and at the end of
// the year strings of coloured bulbs line the parapets.

const HAPPENINGS = [
    { id: 'rooftop-downpour', every: 300, seconds: 50 },
    { id: 'rooftop-plane', every: 170, seconds: 36 },
    { id: 'rooftop-pigeons', every: 280, seconds: 46 },
    { id: 'rooftop-siren', every: 360, seconds: 26 },
    { id: 'rooftop-helicopter', every: 3600, seconds: 70 },
]

const NIGHT = { top: new THREE.Color('#05030c'), bottom: new THREE.Color('#2c1238'), horizon: new THREE.Color('#5a2a5a') }
const STORM = new THREE.Color('#3a3f4c')
const NEON_SKY = new THREE.Color('#ff4fb4')
const FLASH = new THREE.Color('#c8ccff')

// ------------------------------------------------------------------ sky and light

// The sky dome and the room's lights by the time of day, darkened under a
// downpour and lit up by its lightning. `life` carries the levels to the
// city, the ripples and the roof: { day, rain, flash }.
function RooftopSky({ sky, anchor, life, downpour, visible }) {
    const daylight = useDaylight(visible)
    const lights = useRoomLights(anchor)
    const found = useRef(null)
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const scratch = useMemo(() => ({ top: new THREE.Color(), bottom: new THREE.Color(), horizon: new THREE.Color(), colour: new THREE.Color() }), [])
    useFrame(() => {
        if (!visible) return
        found.current ??= findSkyUniforms(sky.current)
        // Day: 0 at night, through the sunset, to 1 in full daylight.
        const day = THREE.MathUtils.smoothstep(daylight.strength, 0.02, 0.6)
        const glow = THREE.MathUtils.smoothstep(daylight.strength, 0.02, 0.25)
        life.day = day
        // The downpour's weight, and its lightning: a double flicker on some nights.
        const rain = downpour.live ? swell(downpour.progress, 0.2, 0.3) : 0
        life.rain = rain
        let flash = 0
        if (downpour.live && downpour.roll > 0.45 && !reduced) {
            for (const at of [0.36, 0.68]) {
                const t = downpour.elapsed - at * downpour.seconds
                if (t > 0 && t < 1.2) flash = Math.max(flash, t < 0.08 ? 1 : t < 0.2 ? 0.25 : t < 0.3 ? 0.75 : Math.max(0, 0.75 * (1 - (t - 0.3) / 0.9)))
            }
        }
        if (downpour.live && downpour.roll > 0.45) {
            if (happeningCue(downpour, 'thunder-a', 0.36 * downpour.seconds + 1.4)) playMuseumSound('room-thunder', { at: [-40, 30, -60], reach: 220, volume: 0.9 })
            if (happeningCue(downpour, 'thunder-b', 0.68 * downpour.seconds + 2.2)) playMuseumSound('room-thunder', { at: [50, 30, -40], reach: 220, volume: 0.6 })
        }
        life.flash = flash
        scratch.top.copy(NIGHT.top).lerp(daylight.top, glow)
        scratch.horizon.copy(NIGHT.horizon).lerp(daylight.horizon, glow)
        scratch.bottom.copy(NIGHT.bottom).lerp(daylight.horizon, glow).multiplyScalar(0.85)
        life.top.copy(scratch.top)
        life.horizon.copy(scratch.horizon)
        const uniforms = found.current
        if (uniforms) {
            // Grey and lower under the rain; white for an instant in a flash.
            for (const key of ['top', 'horizon', 'bottom']) {
                scratch[key].lerp(scratch.colour.copy(STORM).multiplyScalar(0.25 + 0.75 * day), rain * (0.35 + 0.35 * day))
                uniforms[key].value.copy(scratch[key]).lerp(FLASH, flash * 0.35)
            }
            uniforms.stars.value = 0.15 * (1 - glow) * (1 - rain)
        }
        const room = lights.current
        if (!room) return
        const { base } = room
        room.ambient.intensity = base.ambient.intensity * (1 + 2.4 * day) * (1 - 0.3 * rain * day)
        room.ambient.color.copy(base.ambient.color).lerp(daylight.sun, day * 0.7)
        if (room.hemisphere) {
            room.hemisphere.intensity = base.hemisphere.intensity * (1 + 1.6 * day) + 2.5 * flash
            room.hemisphere.color.copy(base.hemisphere.color).lerp(scratch.colour.copy(daylight.top).lerp(daylight.sun, 0.5), Math.max(day, flash))
        }
        if (room.directional) {
            room.directional.intensity = base.directional.intensity + 1.5 * day * (1 - 0.6 * rain)
            room.directional.color.copy(base.directional.color).lerp(daylight.sun, day)
        }
    })
    return null
}

// ------------------------------------------------------------------ the downpour

function Downpour({ state, life, quality, winter, visible }) {
    const control = useMemo(() => ({ level: 0, front: 1e4, gust: 1, on: false }), [])
    const side = useRef(1)
    useFrame(() => {
        if (!state.live) {
            control.level = 0
            control.on = false
            return
        }
        // It sweeps across the roof from one side, sets in, and clears.
        side.current = state.roll < 0.5 ? 1 : -1
        const p = state.progress
        control.front = -18 + 36 * THREE.MathUtils.smoothstep(p, 0, 0.3)
        control.level = (0.25 + 0.75 * THREE.MathUtils.smoothstep(p, 0, 0.12)) * (1 - THREE.MathUtils.smoothstep(p, 0.72, 1)) * (0.5 + 0.5 * (1 - life.day * 0.3))
        control.side = side.current
        control.on = p > 0.04 && p < 0.9
    })
    const high = quality === 'high'
    return <group>
        {winter
            ? <DriftField control={control} count={high ? 4200 : 1500} low={[-15, 0, -32]} high={[15, 12, 2]} wind={[3.6, -2.4, 0.8]} size={0.17}
                color="#ffffff" opacity={1} seed={71} frontSoft={4} />
            : <DriftField control={control} count={high ? 2000 : 700} low={[-15, 0, -32]} high={[15, 14, 2]} wind={[1.6, -15, 0]} size={0.7}
                shape="streak" color="#b4c6e2" opacity={0.55} seed={72} frontSoft={4} />}
        <HappeningLoop control={control} kind={winter ? 'room-gust' : 'room-downpour'} position={[0, 2, -14]} reach={40} visible={visible} />
    </group>
}

// ------------------------------------------------------------------ pigeons

// Where they settle along the right parapet's cap, and where they come from.
const PERCHES = [[13.62, 1.225, -4.3], [13.6, 1.225, -5.05], [13.64, 1.225, -6.2]]

// A rock dove, modelled in four pieces (body with neck, tail and legs; the
// head; each wing), coloured per vertex: blue-grey back, the green-violet
// sheen of the neck, two black wing bars and a dark tail band.
function pigeonParts() {
    const body = partsBuilder()
    const torso = lathe('pigeon-torso', [[0, -0.2], [0.03, -0.17], [0.065, -0.11], [0.092, -0.03], [0.1, 0.04], [0.092, 0.1], [0.065, 0.14], [0.03, 0.165], [0, 0.17]], 14)
    body.add('bird', torso, [0, 0, 0], [-Math.PI / 2, 0, 0], [1, 1, 0.92], '#8f97a4')
    body.add('bird', sphere(0.07, 10, 8), [0, -0.025, -0.07], [0, 0, 0], [1, 0.8, 1.1], '#a2a8b3')
    body.add('bird', cylinder(0.042, 0.06, 0.11, 12), [0, 0.07, -0.125], [-0.5, 0, 0], 1, '#58706a')
    body.add('bird', cylinder(0.058, 0.062, 0.03, 12), [0, 0.035, -0.105], [-0.5, 0, 0], 1, '#6a5a7e')
    // The tail: a fan of feathers widening to a rounded end, its dark band at the tip.
    const fan = new THREE.Shape()
    fan.moveTo(-0.026, 0)
    fan.lineTo(-0.05, 0.12)
    fan.quadraticCurveTo(0, 0.16, 0.05, 0.12)
    fan.lineTo(0.026, 0)
    fan.lineTo(-0.026, 0)
    const tail = new THREE.ExtrudeGeometry(fan, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1, curveSegments: 8 })
        .rotateX(Math.PI / 2).translate(0, 0.004, 0)
    const band = tail.getAttribute('position')
    tail.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: band.count }, (_, index) => band.getZ(index) > 0.105
        ? [0.33, 0.35, 0.4] : [1, 1, 1]).flat(), 3))
    body.add('bird', tail, [0, 0.022, 0.15], [0.15, 0, 0], 1, '#7d8591')
    tail.dispose()
    for (const x of [-0.03, 0.03]) {
        body.add('bird', cylinder(0.006, 0.006, 0.07, 5), [x, -0.1, 0.01], [0, 0, 0], 1, '#c26c64')
        for (const turn of [-0.5, 0, 0.5]) body.add('bird', box(0.007, 0.006, 0.035), [x + Math.sin(turn) * 0.014, -0.133, 0.01 - Math.cos(turn) * 0.014], [0, turn, 0], 1, '#b4605a')
    }
    const head = partsBuilder()
    head.add('bird', sphere(0.055, 14, 10), [0, 0, 0], [0, 0, 0], [0.92, 1, 1.1], '#626c7b')
    head.add('bird', cylinder(0.003, 0.014, 0.046, 6), [0, -0.01, -0.074], [-Math.PI / 2, 0, 0], 1, '#2c2a2a')
    head.add('bird', sphere(0.013, 6, 5), [0, 0.002, -0.05], [0, 0, 0], [1.1, 0.7, 1], '#d6d2c8')
    for (const x of [-0.036, 0.036]) {
        head.add('bird', sphere(0.011, 8, 6), [x, 0.014, -0.026], [0, 0, 0], 1, '#e07a28')
        head.add('bird', sphere(0.005, 6, 4), [x * 1.12, 0.015, -0.029], [0, 0, 0], 1, '#141212')
    }
    // A wing from its root (x = 0) to the tip, feathers tapering, two bars.
    // Its trailing edge is notched into the primaries' tips.
    const outline = new THREE.Shape()
    outline.moveTo(0, -0.06)
    outline.quadraticCurveTo(0.1, -0.07, 0.24, 0.0)
    for (const [x, z] of [[0.215, 0.035], [0.205, 0.024], [0.185, 0.05], [0.172, 0.038], [0.15, 0.058], [0.138, 0.047]]) outline.lineTo(x, z)
    outline.quadraticCurveTo(0.06, 0.062, 0, 0.05)
    outline.lineTo(0, -0.06)
    const blade = new THREE.ExtrudeGeometry(outline, { depth: 0.01, bevelEnabled: false, curveSegments: 6 }).rotateX(Math.PI / 2).translate(0, 0.005, 0)
    const wing = partsBuilder()
    wing.add('bird', blade, [0, 0, 0], [0, 0, 0], 1, '#959dab')
    // The bars and the darker primaries, painted on (barely proud of the feathers).
    for (const z of [0.012, 0.034]) wing.add('bird', box(0.1, 0.0108, 0.012), [0.06, 0, z], [0, 0, 0], 1, '#23262c')
    wing.add('bird', box(0.07, 0.0106, 0.06), [0.19, 0, 0.0], [0, -0.3, 0], 1, '#4a4f58')
    blade.dispose()
    // The wing arches: up over its middle and drooping to the tip, bars and all.
    const arched = wing.build().bird
    const at = arched.getAttribute('position')
    for (let index = 0; index < at.count; index += 1) {
        const u = at.getX(index) / 0.24
        at.setY(index, at.getY(index) + 0.016 * Math.sin(Math.PI * Math.min(1, u * 1.4)) - 0.03 * u * u)
    }
    arched.computeVertexNormals()
    return { body: body.build().bird, head: head.build().bird, wing: arched }
}

// A repeatable coin toss for slot `at` of a perched bird's fidgeting.
function coin(salt, at, start) {
    const value = Math.sin((Math.floor(at) + salt * 7.13 + start * 0.37) * 12.9898) * 43758.5453
    return value - Math.floor(value)
}

function Pigeon({ index, state, parts, materials }) {
    const root = useRef(null)
    const head = useRef(null)
    const pose = useRef(null)
    const wings = useRef([])
    const curve = useMemo(() => {
        const perch = new THREE.Vector3(...PERCHES[index])
        const from = new THREE.Vector3(34 + index * 3, 10 + index, -16 - index * 4)
        const away = new THREE.Vector3(30 + index * 2, 13 + index, 8 + index * 5)
        return {
            in: new THREE.QuadraticBezierCurve3(from, new THREE.Vector3(18, 5 + index, -9), perch),
            out: new THREE.QuadraticBezierCurve3(perch.clone(), new THREE.Vector3(17, 3, -2), away),
            perch,
        }
    }, [index])
    const scratch = useMemo(() => ({ ahead: new THREE.Vector3() }), [])
    useFrame(({ clock }) => {
        const target = root.current
        if (!target) return
        if (!state.live) {
            if (target.visible) target.visible = false
            return
        }
        target.visible = true
        const t = state.elapsed - index * 0.5
        const arrive = 4.6
        const leave = state.seconds - 5 + index * 0.3
        let flying = 0
        if (t < arrive) {
            const u = THREE.MathUtils.smoothstep(Math.max(0, t) / arrive, 0, 1)
            curve.in.getPoint(u, target.position)
            curve.in.getPoint(Math.min(1, u + 0.02), scratch.ahead)
            flying = 1 - THREE.MathUtils.smoothstep(t, arrive - 0.5, arrive)
            target.visible = t > 0
        } else if (t > leave) {
            const u = Math.min(1, (t - leave) / 4.2)
            curve.out.getPoint(u * u, target.position)
            curve.out.getPoint(Math.min(1, u * u + 0.02), scratch.ahead)
            flying = 1
        } else target.position.copy(curve.perch)
        if (flying > 0) {
            const dx = scratch.ahead.x - target.position.x
            const dz = scratch.ahead.z - target.position.z
            if (dx * dx + dz * dz > 1e-6) target.rotation.y = Math.atan2(-dx, -dz)
            target.rotation.x = 0
        } else {
            // Perched: turns now and then, bobs and pecks at the cap.
            const turn = coin(index, (t - arrive) / 3.2, state.start)
            target.rotation.y = THREE.MathUtils.damp(target.rotation.y, -Math.PI / 2 + (turn - 0.5) * 2.4, 4, 0.016)
        }
        const flap = Math.sin(clock.elapsedTime * 28 + index) * 0.9 * flying
        for (const [side, wing] of wings.current.entries()) {
            if (!wing) continue
            const lift = 0.15 + flap - (1 - flying) * 0.25
            wing.rotation.z = side ? Math.PI - lift : lift
            // Folded back along the body when perched: rolled up on edge
            // against the flank (order YXZ: roll about the wing's own length,
            // then swept back), the tips meeting over the tail.
            wing.rotation.order = 'YXZ'
            wing.rotation.x = 1.05 * (1 - flying)
            wing.rotation.y = (side ? 1 : -1) * (Math.PI / 2 + 0.1) * (1 - flying)
            wing.scale.x = 0.74 + 0.26 * flying
        }
        // Perched, the body rides tilted, breast up; level in flight.
        if (pose.current) pose.current.rotation.x = 0.28 * (1 - flying)
        if (head.current) {
            const peck = flying ? 0 : Math.max(0, Math.sin((t - arrive) * 2.6 + index * 2)) ** 8 * (coin(index + 3, (t - arrive) / 2.4, state.start) > 0.5 ? 1 : 0)
            const bob = flying ? 0 : Math.sin((t - arrive) * 5 + index) * 0.008
            head.current.position.set(0, 0.1 - peck * 0.08 + bob, -0.15 - peck * 0.05)
        }
    })
    return <group ref={root} visible={false}>
        <group ref={pose} position={[0, 0.133, 0]}>
            <mesh geometry={parts.body} material={materials.bird} />
            <group ref={head} position={[0, 0.1, -0.15]}>
                <mesh geometry={parts.head} material={materials.bird} />
            </group>
            {[0, 1].map(side => <mesh key={side} ref={element => { wings.current[side] = element }} geometry={parts.wing} material={materials.bird}
                position={[side ? -0.07 : 0.07, 0.03, 0.0]} />)}
        </group>
    </group>
}

function Pigeons({ state }) {
    const parts = useMemo(() => pigeonParts(), [])
    const materials = useMemo(() => ({ bird: detailed('fur', { vertexColors: true, roughness: 0.78, metalness: 0.05 }, { tile: 0.04 }) }), [])
    useEffect(() => () => {
        Object.values(parts).forEach(geometry => geometry.dispose())
        Object.values(materials).forEach(material => material.dispose())
    }, [parts, materials])
    useFrame(() => {
        if (!state.live) return
        const at = PERCHES[1]
        if (happeningStarted(state) || happeningCue(state, 'land', 4.3)) playMuseumSound('room-wings', { at, reach: 24, volume: 0.8 })
        if (happeningCue(state, 'coo', 11)) playMuseumSound('room-coo', { at, reach: 14 })
        if (happeningCue(state, 'coo-2', 24)) playMuseumSound('room-coo', { at, reach: 14, volume: 0.7 })
        if (happeningCue(state, 'leave', state.seconds - 5)) playMuseumSound('room-wings', { at, reach: 24 })
    })
    return <group>
        {PERCHES.map((_, index) => <Pigeon key={index} index={index} state={state} parts={parts} materials={materials} />)}
    </group>
}

// ------------------------------------------------------------------ the city's noises

// A siren streets away: red and blue light washing up a street canyon, and
// the traffic swelling below.
// Washing up the face of a neighbouring tower from the street below it
// (HOTEL, BAR 24H, RAMEN, ARCADE), just above the parapet's line.
const STREETS = [[-27, 3, -14, 0], [29, 3, -32, 0], [-24, 3, -52, 1], [28, 3, -50, 1]]
function Siren({ state }) {
    const group = useRef(null)
    const red = useGlowMaterial('#ff2a3a', 2.2)
    const blue = useGlowMaterial('#2a6aff', 2.2)
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        const target = group.current
        if (!target) return
        if (!state.live) {
            if (target.visible) target.visible = false
            return
        }
        target.visible = true
        const [x, y, z, along] = STREETS[Math.floor(state.roll * STREETS.length) % STREETS.length]
        const p = state.progress
        // Drifting along the street as the vehicle passes.
        target.position.set(x + along * (p - 0.5) * 12, y, z + (1 - along) * (p - 0.5) * 12)
        const fade = swell(p, 0.15, 0.25)
        const t = clock.elapsedTime
        const alternate = reduced ? 0.5 : (Math.sin(t * 9) > 0 ? 1 : 0)
        red.opacity = fade * (reduced ? 0.35 : 0.2 + 0.6 * alternate)
        blue.opacity = fade * (reduced ? 0.35 : 0.2 + 0.6 * (1 - alternate))
        if (happeningStarted(state)) playMuseumSound('room-traffic', { at: [x, 0, z], reach: 160, volume: 0.9 })
        if (happeningCue(state, 'siren', 5)) playMuseumSound('room-siren', { at: [x, 0, z], reach: 160 })
        if (happeningCue(state, 'siren-2', 12.5)) playMuseumSound('room-siren', { at: [x, 0, z], reach: 160, volume: 0.7 })
    })
    return <group ref={group} visible={false}>
        <sprite material={red} position={[-2, 0, 0]} scale={[28, 28, 1]} renderOrder={4} />
        <sprite material={blue} position={[2, 0, 0]} scale={[28, 28, 1]} renderOrder={4} />
    </group>
}

// A jet crossing the skyline, heard as a far-off roar.
// Within the camera's reach (220 m) end to end.
const PLANE_PATHS = [[[-130, 74, -95], [125, 68, -80]], [[125, 80, -50], [-115, 84, -110]], [[-110, 64, 30], [95, 70, -125]]]
function Plane({ state, life }) {
    const daylight = useMemo(() => ({ strength: 0 }), [])
    useFrame(() => {
        daylight.strength = life.day
        if (!state.live) return
        for (const [index, at] of ROARS.entries()) {
            if (!happeningCue(state, `roar-${index}`, at)) continue
            const [from, to] = PLANE_PATHS[Math.floor(state.roll * PLANE_PATHS.length) % PLANE_PATHS.length]
            const p = state.progress
            playMuseumSound('room-plane', { at: [from[0] + (to[0] - from[0]) * p, from[1] + (to[1] - from[1]) * p, from[2] + (to[2] - from[2]) * p], reach: 260, volume: 0.8 })
        }
    })
    return <SkyFlyer state={state} paths={PLANE_PATHS} size={1.6} daylight={daylight} />
}
const ROARS = [3, 10, 17, 24]

// ------------------------------------------------------------------ the helicopter

const BEAM_VERTEX = `varying vec2 vUv; varying vec3 vNormalView; varying vec3 vView;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz); vNormalView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`
const BEAM_FRAGMENT = `uniform vec3 colour; uniform float opacity; varying vec2 vUv; varying vec3 vNormalView; varying vec3 vView;
void main(){ float edge = pow(abs(dot(vNormalView, vView)), 1.4); float along = 0.25 + 0.75 * (1.0 - vUv.y);
gl_FragColor = vec4(colour, edge * along * opacity); }`

const HELI = { from: [-110, 30, -80], to: [100, 26, 30] }
const HELI_PATHS = [[HELI.from, HELI.to]]
const ROTORS = [0, 6, 12, 18, 24, 30, 36, 42, 48, 54, 60]
function Helicopter({ state, life, reduced }) {
    const beam = useRef(null)
    const pool = useRef(null)
    const cone = useMemo(() => new THREE.CylinderGeometry(0.25, 3.2, 1, 24, 1, true).translate(0, -0.5, 0), [])
    const beamMaterial = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { colour: { value: new THREE.Color('#e8f0ff') }, opacity: { value: 0 } },
        vertexShader: BEAM_VERTEX, fragmentShader: BEAM_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    }), [])
    const poolMaterial = useMemo(() => new THREE.MeshBasicMaterial({ map: glowTexture(1.1), color: '#eef4ff', transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }), [])
    useEffect(() => () => { cone.dispose(); beamMaterial.dispose(); poolMaterial.dispose() }, [cone, beamMaterial, poolMaterial])
    const scratch = useMemo(() => ({ craft: new THREE.Vector3(), aim: new THREE.Vector3(), direction: new THREE.Vector3(), up: new THREE.Vector3(0, -1, 0) }), [])
    const daylight = useMemo(() => ({ strength: 0 }), [])
    useFrame(({ clock }) => {
        daylight.strength = life.day
        const on = state.live
        if (beam.current) beam.current.visible = on
        if (pool.current) pool.current.visible = on
        if (!on) return
        const p = state.progress
        const travel = p + Math.sin(p * Math.PI * 2) * -0.12
        scratch.craft.set(HELI.from[0] + (HELI.to[0] - HELI.from[0]) * travel, HELI.from[1] + (HELI.to[1] - HELI.from[1]) * travel,
            HELI.from[2] + (HELI.to[2] - HELI.from[2]) * travel)
        // The searchlight wanders over the roof while the craft is near.
        const t = clock.elapsedTime * (reduced ? 0.25 : 0.5)
        scratch.aim.set(Math.sin(t * 0.8) * 9, 0.03, -15 + Math.cos(t * 0.61) * 11)
        const near = THREE.MathUtils.smoothstep(p, 0.18, 0.35) * (1 - THREE.MathUtils.smoothstep(p, 0.65, 0.82))
        scratch.direction.subVectors(scratch.aim, scratch.craft)
        const length = scratch.direction.length()
        scratch.direction.divideScalar(length)
        if (beam.current) {
            beam.current.position.copy(scratch.craft)
            beam.current.quaternion.setFromUnitVectors(scratch.up, scratch.direction)
            beam.current.scale.set(1, length, 1)
        }
        beamMaterial.uniforms.opacity.value = 0.22 * near * (1 - 0.7 * life.day)
        if (pool.current) pool.current.position.set(scratch.aim.x, 0.04, scratch.aim.z)
        poolMaterial.opacity = 0.55 * near * (1 - 0.6 * life.day)
        for (const [index, at] of ROTORS.entries()) {
            if (happeningCue(state, `rotor-${index}`, at)) playMuseumSound('room-helicopter', { at: [scratch.craft.x, scratch.craft.y, scratch.craft.z], reach: 150 })
        }
    })
    return <group>
        <SkyFlyer state={state} paths={HELI_PATHS} kind="helicopter" size={1.1} daylight={daylight} reduced={reduced} />
        <mesh ref={beam} geometry={cone} material={beamMaterial} visible={false} frustumCulled={false} renderOrder={6} />
        <mesh ref={pool} material={poolMaterial} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={3}><circleGeometry args={[3.4, 32]} /></mesh>
    </group>
}

// ------------------------------------------------------------------ the seasons

// Snow settled along the parapet caps, the hut's roof and the units' lids.
function SnowDusting({ half, length, hut, hvacs }) {
    const material = useMemo(() => new THREE.MeshStandardMaterial({ color: '#eef3fb', roughness: 0.95, emissive: '#2a3448', emissiveIntensity: 0.25 }), [])
    const unit = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    useEffect(() => () => { material.dispose(); unit.dispose() }, [material, unit])
    const items = useMemo(() => {
        const result = [
            { position: [0, 1.2, 0.55], scale: [half * 2 + 1.1, 0.07, 0.42] },
            { position: [0, 1.2, -length - 0.55], scale: [half * 2 + 1.1, 0.07, 0.42] },
            { position: [-half - 0.6, 1.2, -15], scale: [0.42, 0.07, length + 1.1] },
            { position: [half + 0.6, 1.2, -15], scale: [0.42, 0.07, length + 1.1] },
            { position: [hut.position[0], 3.14, hut.position[2]], scale: [hut.size[0] + 0.1, 0.09, hut.size[2] + 0.1] },
        ]
        // On the units' lids, round the fan's shroud (never across it: the fan turns there).
        for (const unitObstacle of hvacs) {
            const [px, , pz] = unitObstacle.position
            const [w, , d] = unitObstacle.size
            const turn = unitObstacle.rotationY
            const clear = Math.min(w, d) * 0.38 + 0.1
            const at = (lx, lz) => [px + Math.cos(turn) * lx + Math.sin(turn) * lz, 1.585, pz - Math.sin(turn) * lx + Math.cos(turn) * lz]
            for (const side of [-1, 1]) {
                if (d / 2 - clear > 0.08) result.push({ position: at(0, side * (clear + d / 2) / 2), rotation: [0, turn, 0], scale: [w * 0.96, 0.05, d / 2 - clear - 0.02] })
                if (w / 2 - clear > 0.08) result.push({ position: at(side * (clear + w / 2) / 2, 0), rotation: [0, turn, 0], scale: [w / 2 - clear - 0.02, 0.05, d * 0.94] })
            }
        }
        return result
    }, [half, length, hut, hvacs])
    return items.map(({ position, rotation, scale }, index) => <mesh key={index} geometry={unit} material={material} position={position} rotation={rotation} scale={scale} />)
}

// Strings of coloured bulbs along both side parapets, for the end of the year.
function FestiveStrings({ half, length }) {
    const { geometry, wire } = useMemo(() => {
        const colours = ['#ff3a3a', '#3aff6a', '#ffd23a', '#4a8aff', '#ffffff']
        const positions = []
        const colourList = []
        const segments = []
        const colour = new THREE.Color()
        let count = 0
        for (const side of [-1, 1]) {
            const x = side * (half + 0.55)
            for (let span = 0; span < 7; span += 1) {
                const z0 = -1 - span * (length - 2) / 7
                const z1 = -1 - (span + 1) * (length - 2) / 7
                let previous = null
                for (let step = 0; step <= 10; step += 1) {
                    const t = step / 10
                    const point = [x, 1.75 - Math.sin(Math.PI * t) * 0.32, z0 + (z1 - z0) * t]
                    if (previous) segments.push(...previous, ...point)
                    previous = point
                    if (step % 2 === 1) {
                        positions.push(point[0], point[1] - 0.06, point[2])
                        colour.set(colours[count % colours.length]).toArray(colourList, colourList.length)
                        count += 1
                    }
                }
            }
        }
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        result.setAttribute('color', new THREE.Float32BufferAttribute(colourList, 3))
        const lines = new THREE.BufferGeometry()
        lines.setAttribute('position', new THREE.Float32BufferAttribute(segments, 3))
        return { geometry: result, wire: lines }
    }, [half, length])
    const material = useMemo(() => new THREE.PointsMaterial({ size: 0.75, map: glowTexture(1.4), vertexColors: true, transparent: true, opacity: 0.9,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), [])
    useEffect(() => () => { geometry.dispose(); wire.dispose(); material.dispose() }, [geometry, wire, material])
    useFrame(({ clock }) => { material.opacity = 0.75 + 0.15 * Math.sin(clock.elapsedTime * 1.3) })
    return <group>
        <points geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />
        <lineSegments geometry={wire}><lineBasicMaterial color="#0d0c0e" /></lineSegments>
    </group>
}

// Autumn: leaves blowing across the roof from the city's trees.
function Leaves({ life, quality }) {
    const control = useMemo(() => ({ level: 1, gust: 1 }), [])
    useFrame(({ clock }) => {
        control.level = 0.55 + 0.45 * life.day
        control.gust = 1 + 0.6 * Math.sin(clock.elapsedTime * 0.21)
    })
    return <DriftField control={control} count={quality === 'high' ? 90 : 40} low={[-15, 0.05, -31]} high={[15, 3.5, 1]} wind={[2.2, -0.3, -0.5]} size={0.9}
        shape="leaf" color="#b9581f" colorB="#d8a03a" opacity={0.85} seed={73} />
}

// ------------------------------------------------------------------ all of it

export default function RooftopLife({ world, theme, visible, quality, sky, anchor, life, season }) {
    const states = useHappenings(world, HAPPENINGS, visible)
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const half = theme.width / 2
    return <group>
        <RooftopSky sky={sky} anchor={anchor} life={life} downpour={states['rooftop-downpour']} visible={visible} />
        <Downpour state={states['rooftop-downpour']} life={life} quality={quality} winter={season.snow} visible={visible} />
        <Plane state={states['rooftop-plane']} life={life} />
        <Pigeons state={states['rooftop-pigeons']} />
        <Siren state={states['rooftop-siren']} />
        <Helicopter state={states['rooftop-helicopter']} life={life} reduced={reduced} />
        {season.snow && <SnowDusting half={half} length={theme.length} hut={theme.obstacles[3]} hvacs={[theme.obstacles[1], theme.obstacles[2]]} />}
        {season.festive && <FestiveStrings half={half} length={theme.length} />}
        {season.leaves && <Leaves life={life} quality={quality} />}
    </group>
}
