/* eslint-disable react-hooks/immutability -- The sky, the room's lights, the weather and the visitors from the sky animate in place. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { glowTexture } from '../kit'
import { playMuseumSound } from '../../museumSound'
import { findSkyUniforms, happeningCue, happeningStarted, prefersReducedMotion, swell, useDaylight, useGlowMaterial, useHappenings, useRoomLights } from './roomLife'
import { DriftField, HappeningLoop, Rainfall, SeasonFall, SkyFlyer } from './SkyLife'
import { LightStrings } from './DriveInRooftopMotion'
import { Pigeons } from './RooftopPigeons'
import './roomSounds'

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

// Its drops flash the billboard's pink and blue as they fall past.
const RAIN_NEON = [[-5, -25, '#ff5aa8'], [5, -25, '#4adcff']]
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
            ? <DriftField control={control} count={high ? 7500 : 2200} low={[-15, 0, -32]} high={[15, 12, 2]} wind={[3.6, -2.4, 0.8]} size={0.15}
                color="#ffffff" opacity={1} seed={71} frontSoft={4} />
            : <Rainfall control={control} count={high ? 6000 : 1800} low={[-15, 0, -31]} high={[15, 11, 1]} wind={[4.2, -17, 1.2]} color="#8ea2c4" neon={RAIN_NEON} />}
        <HappeningLoop control={control} kind={winter ? 'room-gust' : 'room-downpour'} position={[0, 2, -14]} reach={40} visible={visible} />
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

// Snow lying where it settled: along the parapet caps, on the hut's roof, the
// units' lids and the crates. Each drift is a mound with soft shoulders and an
// uneven crest, thin or gone where the wind has scoured it: one mesh for all.
function snowGeometry(drifts) {
    const parts = drifts.map(({ position: [x, y, z], turn = 0, scale: [w, h, d], pool = false }, number) => {
        const columns = Math.min(90, Math.max(7, Math.round(w / 0.28)))
        const rows = Math.min(90, Math.max(7, Math.round(d / 0.28)))
        const geometry = new THREE.PlaneGeometry(1, 1, columns, rows).rotateX(-Math.PI / 2)
        const at = geometry.getAttribute('position')
        for (let index = 0; index < at.count; index += 1) {
            const [u, v] = [at.getX(index), at.getZ(index)]
            const [px, pz] = [x + u * w, z + v * d]
            const wave = 0.5 + 0.25 * Math.sin(px * 2.9 + number * 2.1 + Math.sin(pz * 1.3)) + 0.25 * Math.sin(pz * 3.4 + number + Math.sin(px * 2.7) * 1.4)
            const [edgeU, edgeV] = [1 - (Math.abs(u) * 2) ** 5, 1 - (Math.abs(v) * 2) ** 5]
            const lift = h * (0.5 + 1.1 * wave) * Math.max(0, edgeU * edgeV) ** 0.4
            // The rims wander in and out instead of running dead straight.
            const ragged = 1 - 0.1 * (1 - wave)
            if (pool) {
                // A shallow pool of it: the square drawn into a round with a wandering shore.
                const reach = Math.max(Math.abs(u), Math.abs(v)) * 2
                const way = Math.atan2(v, u)
                const shore = reach * (0.8 + 0.16 * Math.sin(way * 3 + number * 2) + 0.09 * Math.sin(way * 7 + number))
                at.setXYZ(index, Math.cos(way) * shore * w / 2, h * (1 - reach ** 3) - 0.006, Math.sin(way) * shore * d / 2)
                continue
            }
            at.setXYZ(index, u * w * (w < d ? ragged : 1), lift - 0.004, v * d * (d <= w ? ragged : 1))
        }
        geometry.computeVertexNormals()
        return geometry.rotateY(turn).translate(x, y, z).toNonIndexed()
    })
    const merged = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    return merged
}
function SnowDusting({ half, length, hut, hvacs }) {
    const material = useMemo(() => new THREE.MeshStandardMaterial({ color: '#e6edf8', roughness: 0.92, emissive: '#2a3448', emissiveIntensity: 0.2 }), [])
    const geometry = useMemo(() => {
        const drifts = [
            { position: [0, 1.162, 0.55], scale: [half * 2 + 1.4, 0.1, 0.5] }, { position: [0, 1.162, -length - 0.55], scale: [half * 2 + 1.4, 0.1, 0.5] },
            ...[-1, 1].flatMap(side => [0, 1, 2].map(span => ({ position: [side * (half + 0.6), 1.162, -length / 6 - span * length / 3], scale: [0.5, 0.1, length / 3 + 0.3] }))),
            // Blown against the parapets' feet, and lying in shallow pools over the deck.
            ...[-1, 1].flatMap(side => [0, 1, 2].map(span => ({ position: [side * (half - 0.32), 0.005, -length / 6 - span * length / 3], scale: [1.1, 0.24, length / 3 + 0.3] }))),
            { position: [0, 0.005, -length + 0.34], scale: [half * 2 - 1.6, 0.22, 1.1] },
            ...[[-6.4, -8.6, 3.2, 1.7, 0.4], [4.4, -5.2, 2.6, 1.5, -0.3], [7.4, -17.6, 3.4, 1.9, 0.8], [-4.2, -21.8, 3.6, 1.8, -0.5], [3.4, -24.6, 2.4, 1.3, 0.2], [-10, -24.4, 2.8, 2, 1.1]]
                .map(([x, z, w, d, turn]) => ({ position: [x, 0.004, z], turn, scale: [w * 1.25, 0.05, d * 1.3], pool: true })),
            { position: [hut.position[0], 3.1, hut.position[2]], scale: [hut.size[0] + 0.14, 0.1, hut.size[2] + 0.14] },
            // On the crates (as RooftopSet stacks them).
            { position: [11.1, 1.52, -1.55], turn: 0.3, scale: [0.84, 0.13, 0.9] }, { position: [10.25, 0.87, -2.72], turn: -0.2, scale: [1.12, 0.13, 0.76] },
        ]
        // On the units' lids, round the fan's shroud (never across it: the fan turns there).
        for (const { position: [px, , pz], size: [w, , d], rotationY: turn } of hvacs) {
            const clear = Math.min(w, d) * 0.38 + 0.1
            const at = (lx, lz) => [px + Math.cos(turn) * lx + Math.sin(turn) * lz, 1.558, pz - Math.sin(turn) * lx + Math.cos(turn) * lz]
            for (const side of [-1, 1]) {
                if (d / 2 - clear > 0.08) drifts.push({ position: at(0, side * (clear + d / 2) / 2), turn, scale: [w * 0.98, 0.1, d / 2 - clear + 0.03] })
                if (w / 2 - clear > 0.08) drifts.push({ position: at(side * (clear + w / 2) / 2, 0), turn, scale: [w / 2 - clear + 0.03, 0.1, d * 0.98] })
            }
        }
        return snowGeometry(drifts)
    }, [half, length, hut, hvacs])
    useEffect(() => () => { material.dispose(); geometry.dispose() }, [material, geometry])
    return <mesh name="snow" geometry={geometry} material={material} />
}

// Strings of coloured bulbs along both side parapets, for the end of the year.
const FESTIVE = ['#ff3a3a', '#3aff6a', '#ffd23a', '#4a8aff', '#ffffff']
function FestiveStrings({ half, length }) {
    const strands = useMemo(() => [-1, 1].flatMap(side => Array.from({ length: 7 }, (_, span) => {
        const at = step => -1 - step * (length - 2) / 7
        return { from: [side * (half + 0.55), 1.75, at(span)], to: [side * (half + 0.55), 1.75, at(span + 1)], sag: 0.36, bulbs: 7, colours: FESTIVE.slice(span % 5).concat(FESTIVE.slice(0, span % 5)), size: 0.036 }
    })), [half, length])
    return <LightStrings name="festive-strings" strands={strands} halo={0.55} opacity={0.75} wind={1.3} />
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
        <Pigeons state={states['rooftop-pigeons']} quality={quality} />
        <Siren state={states['rooftop-siren']} />
        <Helicopter state={states['rooftop-helicopter']} life={life} reduced={reduced} />
        {season.snow && <SnowDusting half={half} length={theme.length} hut={theme.obstacles[3]} hvacs={[theme.obstacles[1], theme.obstacles[2]]} />}
        {season.festive && <FestiveStrings half={half} length={theme.length} />}
        <SeasonFall season={season} low={[-14, 0, -30]} high={[14, 8, 0]} count={quality === 'high' ? 220 : 90} wind={1.5} carry={3} level={() => 0.34 + 0.66 * life.day} />
    </group>
}
