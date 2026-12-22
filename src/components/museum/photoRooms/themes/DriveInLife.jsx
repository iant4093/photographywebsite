/* eslint-disable react-hooks/immutability -- The sky, the room's lights, the fireworks and the projector's stumble animate in place. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { glowTexture, seeded } from '../kit'
import { playMuseumSound } from '../../museumSound'
import { findSkyUniforms, happeningCue, happeningStarted, prefersReducedMotion, swell, useDaylight, useGlowMaterial, useRoomLights } from './roomLife'
import { LightStrings } from './DriveInRooftopMotion'
import { SeasonFall, SkyFlyer } from './SkyLife'
import { snowGeometry, snowMaterial } from './snowDrifts'
import { DRIVE_IN_BUILDING, DRIVE_IN_GATE, DRIVE_IN_LAMPS, DRIVE_IN_TOWER } from '../../../../utils/museumDriveInLot'
import { flutter, inFrame } from './DriveInReel'
import './roomSounds'

// The Starlight Drive-In comes alive (with the late arrival in
// DriveInTheme.jsx): by day it is the hour before the show, the sky still
// glowing over the trees, then deep night; a plane blinks across the stars;
// the projector stumbles now and then; and, rarely, fireworks go up behind
// the screen. At the end of the year the snack bar wears coloured bulbs.

// ------------------------------------------------------------------ sky and light

const NIGHT = { top: new THREE.Color('#020612'), bottom: new THREE.Color('#1a2744'), horizon: new THREE.Color('#33405e') }
// The hour before the show: a deep blue sky with the sunset's last glow.
const DUSK = { top: new THREE.Color('#1c2c66'), bottom: new THREE.Color('#3a3452'), horizon: new THREE.Color('#d98a6e') }
const WARM = new THREE.Color('#ffb48a')

function DriveInSky({ sky, anchor, life, visible }) {
    const daylight = useDaylight(visible)
    const lights = useRoomLights(anchor)
    const found = useRef(null)
    useFrame(() => {
        if (!visible) return
        found.current ??= findSkyUniforms(sky.current)
        // Dusk at most: the screen must still read, so daylight stops at the hour before the show.
        const dusk = THREE.MathUtils.smoothstep(daylight.strength, 0.02, 0.4)
        life.dusk = dusk
        life.cloth.setRGB(0.34 + 0.4 * dusk, 0.33 + 0.33 * dusk, 0.4 + 0.3 * dusk)
        const uniforms = found.current
        if (uniforms) {
            uniforms.top.value.copy(NIGHT.top).lerp(DUSK.top, dusk)
            uniforms.bottom.value.copy(NIGHT.bottom).lerp(DUSK.bottom, dusk)
            uniforms.horizon.value.copy(NIGHT.horizon).lerp(DUSK.horizon, dusk)
            uniforms.stars.value = 1 - 0.75 * dusk
            // What the puddles hold: the sky some way up, as it is now.
            life.wet.sky.copy(uniforms.bottom.value).lerp(uniforms.top.value, 0.35).lerp(uniforms.horizon.value, 0.12 * dusk).multiplyScalar(0.7)
            // A burst of fireworks lights the sky a little.
            if (life.burst > 0) uniforms.horizon.value.lerp(life.burstColour, life.burst * 0.25)
        }
        const room = lights.current
        if (!room) return
        const { base } = room
        room.ambient.intensity = base.ambient.intensity * (1 + 0.8 * dusk)
        if (room.hemisphere) {
            room.hemisphere.intensity = base.hemisphere.intensity * (1 + 0.7 * dusk) + 0.8 * life.burst
            room.hemisphere.color.copy(base.hemisphere.color).lerp(life.burstColour, life.burst * 0.6)
        }
        if (room.directional) {
            room.directional.intensity = base.directional.intensity * (1 + 0.6 * dusk)
            room.directional.color.copy(base.directional.color).lerp(WARM, dusk * 0.7)
        }
    })
    return null
}

// ------------------------------------------------------------------ the projector stumbles

// The film slips in the gate: the picture flutters and jumps, drops out for
// a moment and catches again. Drives `life.hiccup` (how dark the picture is)
// and `life.jitter` (how far it is thrown) for the screen and the beam.
function ProjectorHiccup({ state, life, at, reduced }) {
    useFrame(({ clock }) => {
        if (!state.live) {
            life.hiccup = 0
            life.jitter = 0
            return
        }
        if (happeningStarted(state)) playMuseumSound('room-projector-hiccup', { at, reach: 26 })
        if (happeningCue(state, 'catch', 3.1)) playMuseumSound('click', { at, volume: 0.6 })
        const t = state.elapsed
        if (reduced) {
            life.hiccup = 0.6 * swell(state.progress, 0.2, 0.4)
            life.jitter = 0
            return
        }
        const f = flutter(clock.elapsedTime, 3)
        if (t < 2.2) {
            life.hiccup = f < 0.35 ? 0.75 : 0.1 * f
            life.jitter = (f - 0.5) * 0.09
        } else if (t < 3.1) {
            life.hiccup = 0.92
            life.jitter = 0
        } else {
            const back = Math.min(1, (t - 3.1) / 1.6)
            life.hiccup = (1 - back) * (0.5 + 0.3 * f)
            life.jitter = (1 - back) * (f - 0.5) * 0.03
        }
    })
    return null
}

// ------------------------------------------------------------------ fireworks

const SLOTS = 6
const SPARKS = 220
const RISE = 1.4
// Shell kinds: a peony (a full sphere of stars), a two-colour peony, a ring
// (a flat circle facing the lot) and a willow (slow gold stars that droop and
// trail). Some peonies crackle as they die: their stars glitter white.
const KINDS = { peony: 0, pair: 1, ring: 2, willow: 3 }
const BURN = [3.2, 3.2, 2.8, 4.8]
const SHELL_COLOURS = ['#ff4a5a', '#ffd25a', '#5ad2ff', '#c08aff', '#7aff9a', '#ff8a3a', '#ffffff', '#ff7ad0']

const FIREWORK_VERTEX = /* glsl */`
attribute vec4 spark;
uniform float time; uniform float pixelRatio;
uniform float starts[${SLOTS}]; uniform vec3 origins[${SLOTS}]; uniform vec3 colours[${SLOTS}]; uniform vec3 seconds[${SLOTS}];
uniform vec4 shapes[${SLOTS}];
varying vec3 vColour; varying float vAlpha;
void main() {
    int slot = int(position.x + 0.5);
    float start = starts[0]; vec3 origin = origins[0]; vec3 colour = colours[0]; vec3 second = seconds[0]; vec4 shape = shapes[0];
    for (int index = 1; index < ${SLOTS}; index++) if (index == slot) {
        start = starts[index]; origin = origins[index]; colour = colours[index]; second = seconds[index]; shape = shapes[index];
    }
    // shape: x kind, y size, z burn seconds, w crackle.
    float age = time - start;
    vec3 direction = normalize(spark.xyz - 0.5);
    if (shape.x > 1.5 && shape.x < 2.5) direction = normalize(vec3(direction.xy, direction.z * 0.06));
    bool willow = shape.x > 2.5;
    float speed = (willow ? 7.0 : 11.0 + 5.0 * spark.w) * shape.y * (shape.x > 1.5 && shape.x < 2.5 ? 1.15 : 1.0);
    float drag = willow ? 1.2 : 1.8;
    vec3 p = origin + direction * speed * (1.0 - exp(-age * drag)) / drag;
    p.y -= (willow ? 2.6 : 1.5) * age * age;
    float life = clamp(age / shape.z, 0.0, 1.0);
    float fade = willow ? (1.0 - life) : (1.0 - life) * (1.0 - life);
    vAlpha = step(0.0, age) * fade * (0.75 + 0.25 * sin(age * 30.0 + spark.w * 40.0));
    vec3 tint = shape.x > 0.5 && shape.x < 1.5 && spark.w > 0.5 ? second : colour;
    vColour = mix(vec3(1.0, 0.95, 0.85), tint, smoothstep(0.0, 0.3, age));
    // Crackle: late in its life the star glitters white.
    if (shape.w > 0.5 && life > 0.55) {
        float glitter = step(0.6, fract(sin((floor(age * 18.0) + spark.w * 91.0) * 12.9898) * 43758.5453));
        vColour = mix(vColour, vec3(1.2), glitter);
        vAlpha *= 0.4 + 1.2 * glitter;
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = willow ? 1.25 : 1.0;
    gl_PointSize = (age < 0.0 || age > shape.z) ? 0.0 : pixelRatio * size * (0.55 + 0.45 * spark.w) * (2.4 - life) * (560.0 / max(-mv.z, 1.0));
}`
const FIREWORK_FRAGMENT = /* glsl */`
varying vec3 vColour; varying float vAlpha;
void main() {
    float a = pow(max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), 1.6) * vAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColour * 1.6, a);
}`

// This show's shells, from its start time: a steady run of single shells,
// then a finale of six in quick succession.
function planShow(start, seconds, screenZ) {
    const random = seeded(Math.floor(start) % 100000 + 7)
    const kinds = [KINDS.peony, KINDS.pair, KINDS.ring, KINDS.peony, KINDS.willow, KINDS.pair, KINDS.peony, KINDS.ring, KINDS.willow]
    const shells = []
    const shell = (launch, kind) => {
        const colour = SHELL_COLOURS[Math.floor(random() * SHELL_COLOURS.length)]
        const second = SHELL_COLOURS[Math.floor(random() * SHELL_COLOURS.length)]
        shells.push({
            launch, kind, x: (random() - 0.5) * 28, y: 24 + random() * 12, z: screenZ - 8 - random() * 10,
            size: 0.95 + random() * 0.45, crackle: kind !== KINDS.willow && random() < 0.35,
            colour: new THREE.Color(kind === KINDS.willow ? '#ffc46a' : colour), second: new THREE.Color(second),
        })
    }
    const finale = seconds - 9.5
    // The run ends early enough that its last stars are out before the finale takes their slots.
    for (let launch = 1.5; launch < finale - 6.5; launch += 2.3 + random() * 1.2) shell(launch, kinds[Math.floor(random() * kinds.length)])
    for (let index = 0; index < SLOTS; index += 1) shell(finale + index * 0.3, [KINDS.peony, KINDS.pair, KINDS.ring, KINDS.willow, KINDS.pair, KINDS.peony][index])
    return shells
}

// A show over the screen: shells climb from behind it and burst in turn,
// each one washing the lot and the screen with its colour for a moment.
function Fireworks({ state, life, screen, reduced }) {
    const geometry = useMemo(() => {
        const random = seeded(808)
        const positions = new Float32Array(SLOTS * SPARKS * 3)
        const sparks = new Float32Array(SLOTS * SPARKS * 4)
        for (let index = 0; index < SLOTS * SPARKS; index += 1) {
            positions[index * 3] = Math.floor(index / SPARKS)
            // A direction on the sphere (as 0..1 per axis, re-centred in the shader).
            const theta = random() * Math.PI * 2
            const z = random() * 2 - 1
            const r = Math.sqrt(1 - z * z)
            sparks.set([0.5 + 0.5 * r * Math.cos(theta), 0.5 + 0.5 * z, 0.5 + 0.5 * r * Math.sin(theta), random()], index * 4)
        }
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        result.setAttribute('spark', new THREE.BufferAttribute(sparks, 4))
        return result
    }, [])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: {
            time: { value: 0 }, starts: { value: new Array(SLOTS).fill(-99) },
            origins: { value: Array.from({ length: SLOTS }, () => new THREE.Vector3()) },
            colours: { value: Array.from({ length: SLOTS }, () => new THREE.Color()) },
            seconds: { value: Array.from({ length: SLOTS }, () => new THREE.Color()) },
            shapes: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4(0, 1, 3, 0)) },
            pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) },
        },
        vertexShader: FIREWORK_VERTEX, fragmentShader: FIREWORK_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }), [])
    // The colour of the latest burst on the lot and the screen.
    const wash = useMemo(() => new THREE.MeshBasicMaterial({ map: glowTexture(1.1), color: '#ffffff', transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 }), [])
    useEffect(() => () => { geometry.dispose(); material.dispose(); wash.dispose() }, [geometry, material, wash])
    const show = useRef({ start: -1, shells: [] })
    const trails = useRef([])
    const flashes = useRef([])
    const lot = useRef(null)
    const trailMaterial = useGlowMaterial('#ffd8a0', 1.4)
    const screenGlow = useGlowMaterial('#ffffff', 2.6)
    const flashMaterials = [useGlowMaterial('#ffffff', 2.2), useGlowMaterial('#ffffff', 2.2), useGlowMaterial('#ffffff', 2.2),
        useGlowMaterial('#ffffff', 2.2), useGlowMaterial('#ffffff', 2.2), useGlowMaterial('#ffffff', 2.2)]
    const points = useRef(null)
    const glowSprite = useRef(null)
    const [, sy, sz] = screen.position
    useFrame(() => {
        const running = state.live
        if (points.current) points.current.visible = running
        life.burst = 0
        if (!running) {
            for (const sprite of trails.current) if (sprite) sprite.visible = false
            for (const sprite of flashes.current) if (sprite) sprite.visible = false
            if (lot.current) lot.current.visible = false
            if (glowSprite.current) glowSprite.current.visible = false
            return
        }
        const plan = show.current
        if (plan.start !== state.start) {
            plan.start = state.start
            plan.shells = planShow(state.start, state.seconds, sz)
        }
        const t = state.elapsed
        const { uniforms } = material
        uniforms.time.value = t
        for (let slot = 0; slot < SLOTS; slot += 1) {
            // The latest shell of this slot that has been launched.
            let shell = null
            let number = -1
            for (let index = slot; index < plan.shells.length; index += SLOTS) {
                if (plan.shells[index].launch <= t) {
                    shell = plan.shells[index]
                    number = index
                }
            }
            const trail = trails.current[slot]
            const flash = flashes.current[slot]
            if (!shell) {
                uniforms.starts.value[slot] = -99
                if (trail) trail.visible = false
                if (flash) flash.visible = false
                continue
            }
            const burst = shell.launch + RISE
            uniforms.starts.value[slot] = burst
            uniforms.origins.value[slot].set(shell.x, shell.y, shell.z)
            uniforms.colours.value[slot].copy(shell.colour)
            uniforms.seconds.value[slot].copy(shell.second)
            uniforms.shapes.value[slot].set(shell.kind, shell.size, BURN[shell.kind], shell.crackle ? 1 : 0)
            const climbing = t < burst
            if (trail) {
                trail.visible = climbing
                const u = Math.max(0, (t - shell.launch) / RISE)
                trail.position.set(shell.x + (1 - u) * 1.5, 6 + (shell.y - 6) * (1 - (1 - u) * (1 - u)), shell.z)
            }
            const since = t - burst
            if (flash) {
                flash.visible = since >= 0 && since < 0.9
                flashMaterials[slot].color.copy(shell.colour)
                flashMaterials[slot].opacity = since >= 0 ? (reduced ? 0.1 : 0.3) * Math.max(0, 1 - since / 0.9) ** 2 : 0
                flash.position.set(shell.x, shell.y, shell.z)
                flash.scale.setScalar(34 * shell.size)
            }
            if (since >= 0 && since < 1.6) {
                const level = (reduced ? 0.3 : 1) * Math.max(0, 1 - since / 1.6) ** 1.5 * shell.size
                if (level > life.burst) {
                    life.burst = level
                    life.burstColour.copy(shell.colour)
                }
            }
            const finale = number >= plan.shells.length - SLOTS
            const at = [shell.x, shell.y, shell.z]
            if (happeningCue(state, `launch-${number}`, shell.launch) && (!finale || number % 2 === 0)) playMuseumSound('room-firework-launch', { at: [shell.x, 8, shell.z], reach: 90 })
            if (happeningCue(state, `burst-${number}`, burst + 0.12)) playMuseumSound('room-firework', { at, reach: 140, volume: finale ? 0.7 : 0.9 })
        }
        // A soft wash of the burst's colour over the lot and across the screen.
        const level = Math.min(1, life.burst)
        if (lot.current) lot.current.visible = level > 0.01
        wash.color.copy(life.burstColour)
        wash.opacity = 0.16 * level
        if (glowSprite.current) glowSprite.current.visible = level > 0.01
        screenGlow.color.copy(life.burstColour)
        screenGlow.opacity = 0.22 * level
    })
    return <group>
        <points ref={points} geometry={geometry} material={material} frustumCulled={false} renderOrder={-2} visible={false} />
        {Array.from({ length: SLOTS }, (_, slot) => <sprite key={`t${slot}`} ref={element => { trails.current[slot] = element }} material={trailMaterial}
            scale={[1.4, 1.4, 1]} visible={false} renderOrder={4} />)}
        {flashMaterials.map((flash, slot) => <sprite key={`f${slot}`} ref={element => { flashes.current[slot] = element }} material={flash}
            scale={[30, 30, 1]} visible={false} renderOrder={-2} />)}
        <mesh ref={lot} material={wash} position={[0, 0.04, sz + 20]} rotation={[-Math.PI / 2, 0, 0]} visible={false} renderOrder={3}>
            <planeGeometry args={[44, 46]} />
        </mesh>
        <sprite ref={glowSprite} material={screenGlow} position={[0, sy + 3, sz + 1]} scale={[34, 22, 1]} visible={false} renderOrder={4} />
    </group>
}

// ------------------------------------------------------------------ the plane

// Within the camera's reach (220 m) end to end.
const PLANE_PATHS = [[[-125, 82, -90], [125, 78, -35]], [[115, 86, -100], [-125, 80, -20]], [[-100, 76, 25], [105, 84, -115]]]
const ROARS = [4, 12, 20, 28]
function Plane({ state }) {
    useFrame(() => {
        if (!state.live) return
        for (const [index, at] of ROARS.entries()) {
            if (!happeningCue(state, `roar-${index}`, at)) continue
            const [from, to] = PLANE_PATHS[Math.floor(state.roll * PLANE_PATHS.length) % PLANE_PATHS.length]
            const p = state.progress
            playMuseumSound('room-plane', { at: [from[0] + (to[0] - from[0]) * p, from[1] + (to[1] - from[1]) * p, from[2] + (to[2] - from[2]) * p], reach: 260, volume: 0.75 })
        }
    })
    return <SkyFlyer state={state} paths={PLANE_PATHS} size={1.6} />
}

// ------------------------------------------------------------------ the season

// Coloured bulbs along the snack bar's roof and awning, at the end of the year.
const FESTIVE = ['#ff3a3a', '#3aff6a', '#ffd23a', '#4a8aff', '#ff7ad8']
function FestiveBulbs({ stand }) {
    const strands = useMemo(() => [[[-3.65, 3.62, 2.52], [3.65, 3.62, 2.52], 0.08, 18],
        // Down the open end only: the other meets the projection tower.
        [[-3.65, 3.62, 2.52], [-3.65, 3.62, -2.45], 0.08, 12], [[-3.55, 2.27, 3.48], [3.55, 2.27, 3.48], 0.2, 16]]
        .map(([from, to, sag, bulbs]) => ({ from: inFrame(stand, from), to: inFrame(stand, to), sag, bulbs, colours: FESTIVE, size: 0.034 })), [stand])
    return <LightStrings name="festive-bulbs" strands={strands} halo={0.5} opacity={0.75} wind={0.8} />
}

// Winter: ploughed up along the fences and round the lamps, thin pools the
// plough missed, a cap on every roof, and the white country beyond the fence.
function LotSnow({ stand }) {
    const material = useMemo(() => snowMaterial(), [])
    const geometry = useMemo(() => {
        const { x: gate, half, fenceZ } = DRIVE_IN_GATE
        const { tower, restrooms, left, right } = DRIVE_IN_BUILDING
        const [roadLeft, roadRight] = [gate - half - 0.5, gate + half + 0.5]
        const span = (from, to, z, depth, height, grain) => ({ position: [(from + to) / 2, 0.006, z], scale: [to - from, height, depth], grain })
        const [boothX, , boothZ] = tower.position
        return snowGeometry([
            // Against the fences, inside: in lengths, so that the crest rises and falls.
            ...[-1, 1].flatMap(side => Array.from({ length: 6 }, (_, index) => ({ position: [side * 19.75, 0.006, -4.2 - index * 7.6], scale: [1.3 + 0.35 * Math.sin(index * 2.3 + side), 0.3, 8], grain: 0.3 }))),
            ...Array.from({ length: 5 }, (_, index) => span(-20 + index * 8, -11.8 + index * 8, -45.9, 1.5, 0.32, 0.3)),
            span(right + 0.4, 20.2, fenceZ - 0.7, 1.2, 0.26, 0.3),
            // Outside, all the way to the trees.
            ...[-1, 1].map(side => ({ position: [side * 27.6, -0.03, -23], scale: [14, 0.34, 62], grain: 0.8 })),
            span(-34, 34, -54, 14.6, 0.34, 0.8), span(-34, roadLeft - 0.4, 12, 22, 0.3, 0.8), span(roadRight + 0.4, left - 0.4, 12, 22, 0.3, 0.8),
            span(right + 0.4, 34, 12, 22, 0.3, 0.8),
            // Heaped round each lamp's foot, and what the plough missed.
            ...DRIVE_IN_LAMPS.map(([x, z], index) => ({ position: [x, 0.004, z], turn: index, scale: [2.1, 0.2, 1.7], pool: true })),
            ...[[-8.6, -8.4, 2.6, 1.5, 0.3], [6.2, -20.6, 3, 1.4, -0.4], [-11.4, -27.6, 2.8, 1.6, 0.9], [9.4, -34.4, 3.2, 1.7, 0.2], [-2.6, -39.2, 3.4, 1.6, -0.2], [15.6, -19.4, 2.4, 1.6, 1.2]]
                .map(([x, z, w, d, turn]) => ({ position: [x, 0.003, z], turn, scale: [w, 0.1, d], pool: true })),
            // The roofs.
            { position: [boothX, DRIVE_IN_TOWER.booth.roof, boothZ + 0.4 - DRIVE_IN_TOWER.booth.front + DRIVE_IN_TOWER.booth.depth / 2], scale: [DRIVE_IN_TOWER.booth.width, 0.13, DRIVE_IN_TOWER.booth.depth] },
            { position: [stand.position[0], 3.555, stand.position[2]], scale: [7.36, 0.13, 4.9] },
            { position: [restrooms.position[0], 3.555, restrooms.position[2]], scale: [5.34, 0.13, 4.94] },
        ])
    }, [stand])
    useEffect(() => () => { material.dispose(); geometry.dispose() }, [material, geometry])
    return <mesh name="snow" geometry={geometry} material={material} />
}

// ------------------------------------------------------------------ all of it

export default function DriveInLife({ states, visible, quality, sky, anchor, life, season, screen, booth, stand }) {
    const reduced = useMemo(() => prefersReducedMotion(), [])
    return <group>
        <DriveInSky sky={sky} anchor={anchor} life={life} visible={visible} />
        <ProjectorHiccup state={states['drive-in-hiccup']} life={life} at={booth} reduced={reduced} />
        <Fireworks state={states['drive-in-fireworks']} life={life} screen={screen} reduced={reduced} />
        <Plane state={states['drive-in-plane']} />
        <SeasonFall season={season} low={[-20, 0, -46]} high={[20, 9, -1]} count={quality === 'high' ? 240 : 90} wind={0.8} level={() => 0.4 + 0.35 * life.dusk} />
        {season.snow && <LotSnow stand={stand} />}
        {season.festive && <FestiveBulbs stand={stand} />}
    </group>
}
