/* eslint-disable react-hooks/immutability -- The shuttle, the comet, the passing world and the bridge's lights animate in place. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, surfaceDetail } from '../kit'
import { playMuseumSound } from '../../museumSound'
import { SHUTTLE, SHUTTLE_HOLD, shuttlePosition } from './starshipParts'
import { happeningCue, happeningStarted, prefersReducedMotion, swell, useGlowMaterial, useRoomLights, useSeason } from './roomLife'
import './roomSounds'

// The Observation Deck comes alive (space has no time of day): a shuttle
// draws up beside the windows, holds station on its thrusters and peels
// away; a comet crawls across the great window; the ship chimes an
// announcement and the bridge lights dip while it speaks; and, rarely, an ice
// world slides past, close enough to fill the glass, with the nebula behind
// it glowing brighter. `life` carries the lights' dip and the nebula's glow
// to the theme's own bridge lights and sky.

// ------------------------------------------------------------------ the shuttle

// Its flight (beside the side windows, above the crew stations' floating
// displays) is shared with the asteroid field, which keeps clear of it.

// A small shuttle, nose toward +z: a flattened, tapering hull with a glass
// canopy, swept wings, a tail fin, two engine nacelles and a livery band;
// parts sharing a material are merged, so it draws in a handful of calls.
function shuttleParts() {
    const flat = geometry => (geometry.index ? geometry.toNonIndexed() : geometry)
    const swept = (points, depth) => {
        const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
        return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false })
    }
    const profile = [[0, -3.0], [0.7, -3.0], [0.95, -2.4], [1.05, -1], [1.0, 0.6], [0.86, 1.6], [0.56, 2.5], [0.22, 3.1], [0, 3.28]]
    const fuselage = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 18).rotateX(Math.PI / 2).scale(1.15, 0.72, 1)
    const wing = side => swept([[0.85 * side, 0.9], [3.7 * side, -1.3], [3.7 * side, -2.05], [0.85 * side, -2.45]], 0.12)
        .rotateX(Math.PI / 2).translate(0, -0.12, 0)
    const fin = swept([[-1.5, 0.45], [-2.95, 0.45], [-3.25, 2.0], [-2.65, 2.0]], 0.1).rotateY(-Math.PI / 2).translate(0.05, 0, 0)
    const hull = mergeGeometries([fuselage, wing(1), wing(-1), fin].map(flat))
    const nacelle = x => new THREE.CylinderGeometry(0.36, 0.42, 2.3, 16).rotateX(Math.PI / 2).translate(x, -0.32, -1.75)
    const nacelles = mergeGeometries([nacelle(1.75), nacelle(-1.75)].map(flat))
    const nozzle = x => new THREE.CircleGeometry(0.3, 16).rotateY(Math.PI).translate(x, -0.32, -2.91)
    const nozzles = mergeGeometries([nozzle(1.75), nozzle(-1.75)].map(flat))
    const plume = new THREE.ConeGeometry(0.3, 2.6, 12, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -1.3)
    const canopy = new THREE.SphereGeometry(0.62, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1.6).translate(0, 0.42, 1.55)
    const band = new THREE.CylinderGeometry(1.03, 1.03, 0.28, 18, 1, true).rotateX(Math.PI / 2).scale(1.15, 0.72, 1).translate(0, 0, -0.2)
    const panes = []
    for (const side of [-1, 1]) for (let index = 0; index < 5; index += 1) panes.push(flat(new THREE.BoxGeometry(0.03, 0.15, 0.2).translate(side * 1.17, 0.12, -1.25 + index * 0.38)))
    const windows = mergeGeometries(panes)
    return { hull, nacelles, nozzles, plume, canopy, band, windows }
}

function Shuttle({ state, reduced }) {
    const parts = useMemo(() => shuttleParts(), [])
    const materials = useMemo(() => ({
        // Weathered hull plating and dark alloy (the detail flies with the shuttle).
        hull: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#c8cfd8', metalness: 0.55, roughness: 0.45, emissive: '#1c2533', emissiveIntensity: 0.6, fog: false }),
            'paintedMetal', { local: true, scale: 3, rust: 0, chips: 0.3, grime: 0.5, grimeColor: '#3a3a3c', chipColor: '#8a9098' }),
        dark: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#2a3038', metalness: 0.7, roughness: 0.35, fog: false }), 'anodised', { local: true, scale: 4 }),
        glass: new THREE.MeshStandardMaterial({ color: '#0d1826', metalness: 0.9, roughness: 0.1, emissive: '#3a7aa8', emissiveIntensity: 0.5, fog: false }),
        windows: new THREE.MeshBasicMaterial({ color: '#ffe2a8', toneMapped: false, fog: false }),
        band: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#e0762c', metalness: 0.3, roughness: 0.5, emissive: '#3a1a08', emissiveIntensity: 0.6, fog: false }),
            'paintedMetal', { local: true, scale: 3, rust: 0, chips: 0.4, grime: 0.4, grimeColor: '#3a3a3c', chipColor: '#8a9098' }),
        nozzle: new THREE.MeshBasicMaterial({ color: '#8fd0ff', toneMapped: false, fog: false }),
        plume: new THREE.MeshBasicMaterial({ color: '#5aa8ff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
            toneMapped: false, fog: false, side: THREE.DoubleSide }),
    }), [])
    useEffect(() => () => {
        Object.values(parts).forEach(geometry => geometry.dispose())
        Object.values(materials).forEach(material => material.dispose())
    }, [parts, materials])
    const glows = {
        engine: useGlowMaterial('#6ab8ff', 1.3),
        red: useGlowMaterial('#ff3a2a', 1.4),
        green: useGlowMaterial('#3aff7a', 1.4),
        strobe: useGlowMaterial('#ffffff', 1.4),
        puff: useGlowMaterial('#e8f4ff', 2.2),
        cockpit: useGlowMaterial('#bfe8ff', 1.6),
        beacon: useGlowMaterial('#ff4a2a', 1.4),
    }
    const root = useRef(null)
    // At the end of December its nose is lit, very red.
    const season = useSeason()
    const puffs = useRef([])
    const scratch = useMemo(() => ({ hold: new THREE.Vector3() }), [])
    useFrame(({ clock }) => {
        const target = root.current
        if (!target) return
        if (!state.live) {
            if (target.visible) target.visible = false
            return
        }
        target.visible = true
        // Which side of the ship it comes up on.
        const side = state.roll < 0.5 ? 1 : -1
        scratch.hold.set(SHUTTLE_HOLD.x * side, SHUTTLE_HOLD.y, SHUTTLE_HOLD.z)
        const t = state.elapsed
        const time = clock.elapsedTime
        // Gliding up from astern and braking, holding station beside the
        // windows on its thrusters, then away ahead, accelerating and banking off.
        shuttlePosition(t, state.seconds, side, target.position)
        let engine
        let bank = 0
        if (t < SHUTTLE.arrive) engine = 0.25 + 0.5 * (1 - (1 - (1 - t / SHUTTLE.arrive) ** 3))
        else if (t < SHUTTLE.leave) engine = 0.2
        else {
            const u = Math.min(1, (t - SHUTTLE.leave) / (state.seconds - SHUTTLE.leave))
            engine = 0.5 + 0.8 * Math.min(1, u * 3)
            bank = -side * 0.35 * Math.sin(Math.min(1, u * 2) * Math.PI / 2)
        }
        target.rotation.set(0, Math.PI, bank)
        const fade = swell(state.progress, 0.05, 0.08)
        glows.engine.opacity = Math.min(1, engine) * fade
        materials.plume.opacity = Math.min(0.55, engine * 0.45) * fade
        materials.nozzle.color.setScalar(0.6 + 0.4 * Math.min(1, engine))
        glows.cockpit.opacity = 0.55 * fade
        // Running lights: steady port red and starboard green, a double white
        // strobe on the wingtips and tail, a slow red beacon on the spine.
        glows.red.opacity = 0.95 * fade
        glows.green.opacity = 0.95 * fade
        const flash = (time % 1.6) < 0.07 || (time % 1.6 > 0.22 && time % 1.6 < 0.29)
        glows.strobe.opacity = (reduced ? 0.35 : flash ? 1 : 0) * fade
        glows.beacon.opacity = (reduced ? 0.5 : 0.15 + 0.85 * Math.max(0, Math.sin(time * 4.2)) ** 2) * fade
        // Puffs from the thrusters as it brakes, trims and sets off.
        const puffing = (t > SHUTTLE.arrive - 3 && t < SHUTTLE.arrive + 1) || (t > SHUTTLE.leave - 1 && t < SHUTTLE.leave + 1.5)
            || (t > SHUTTLE.arrive && t < SHUTTLE.leave && Math.sin((t - SHUTTLE.arrive) * 1.3) > 0.93)
        glows.puff.opacity = puffing && !reduced ? (0.35 + 0.35 * Math.sin(time * 23)) * fade : 0
        for (const puff of puffs.current) if (puff) puff.scale.setScalar(1 + 0.4 * Math.sin(time * 17 + puff.position.x))
        const at = [scratch.hold.x * 0.5, 3, scratch.hold.z]
        if (happeningStarted(state)) playMuseumSound('room-thrusters', { at, reach: 30, volume: 0.8 })
        if (happeningCue(state, 'dock', SHUTTLE.arrive - 2.5)) playMuseumSound('room-thrusters', { at, reach: 30 })
        if (happeningCue(state, 'leave', SHUTTLE.leave - 0.8)) playMuseumSound('room-thrusters', { at, reach: 30 })
    })
    // Built nose toward +z; turned (rotation y = pi) to fly toward -z.
    return <group ref={root} visible={false} scale={1.35}>
        <mesh geometry={parts.hull} material={materials.hull} />
        <mesh geometry={parts.nacelles} material={materials.dark} />
        <mesh geometry={parts.band} material={materials.band} />
        <mesh geometry={parts.canopy} material={materials.glass} />
        <mesh geometry={parts.windows} material={materials.windows} />
        <mesh geometry={parts.nozzles} material={materials.nozzle} />
        {[-1.75, 1.75].map(x => <mesh key={`p${x}`} geometry={parts.plume} material={materials.plume} position={[x, -0.32, -2.92]} renderOrder={5} />)}
        {[-1.75, 1.75].map(x => <sprite key={x} material={glows.engine} position={[x, -0.32, -3.1]} scale={[2.2, 2.2, 1]} renderOrder={4} />)}
        <sprite material={glows.cockpit} position={[0, 0.5, 1.8]} scale={[1.6, 1.6, 1]} renderOrder={4} />
        {season.festive && <><sprite material={glows.red} position={[0, 0.02, 3.42]} scale={[2.6, 2.6, 1]} renderOrder={4} /><sprite material={glows.red} position={[0, 0.02, 3.42]} scale={[1.1, 1.1, 1]} renderOrder={4} /></>}
        <sprite material={glows.red} position={[3.7, -0.12, -1.7]} scale={[1.2, 1.2, 1]} renderOrder={4} />
        <sprite material={glows.green} position={[-3.7, -0.12, -1.7]} scale={[1.2, 1.2, 1]} renderOrder={4} />
        {[[3.7, -0.1, -2.05], [-3.7, -0.1, -2.05], [0, 2.05, -3.0]].map((position, index) => <sprite key={`s${index}`} material={glows.strobe}
            position={position} scale={[1.8, 1.8, 1]} renderOrder={4} />)}
        <sprite material={glows.beacon} position={[0, 0.78, -0.6]} scale={[1.3, 1.3, 1]} renderOrder={4} />
        {[[1.0, 0.05, 2.3], [-1.0, 0.05, 2.3], [1.15, 0, -1.2], [-1.15, 0, -1.2]].map((position, index) => <sprite key={index}
            ref={element => { puffs.current[index] = element }} material={glows.puff} position={position} scale={[1.1, 1.1, 1]} renderOrder={4} />)}
    </group>
}

// ------------------------------------------------------------------ a comet

const TAIL_FRAGMENT = /* glsl */`
uniform float opacity; uniform float time; varying vec2 vUv;
${GLSL_NOISE}
void main() {
    // u: 0 at the head, 1 at the tail's end; v across it.
    float u = vUv.x;
    float across = abs(vUv.y - 0.5) * 2.0;
    float width = mix(0.18, 1.0, pow(u, 0.6));
    float body = smoothstep(width, 0.0, across) * pow(1.0 - u, 1.4);
    float streaks = 0.7 + 0.3 * kitNoise(vec3(u * 6.0 - time * 0.05, vUv.y * 18.0, 0.0));
    vec3 colour = mix(vec3(0.75, 0.9, 1.0), vec3(0.35, 0.55, 1.0), u);
    gl_FragColor = vec4(colour, body * streaks * opacity * 0.9);
}`

function Comet({ state }) {
    // The contact light on the console under the photo, that beeps as it is sighted.
    const contact = useGlowMaterial('#ffb347', 1.4)
    const lamp = useRef(null)
    const root = useRef(null)
    const head = useGlowMaterial('#e8f6ff', 1.6)
    const coma = useGlowMaterial('#9fd0ff', 2.4)
    const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0), [])
    const tail = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { opacity: { value: 0 }, time: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: TAIL_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    }), [])
    useEffect(() => () => { geometry.dispose(); tail.dispose() }, [geometry, tail])
    useFrame(({ clock, camera }) => {
        const target = root.current
        if (!target) return
        const calling = state.live && state.elapsed < 14
        lamp.current.visible = calling
        if (calling) contact.opacity = 0.25 + 0.75 * Math.max(0, Math.sin(state.elapsed * 6.3)) * (1 - state.elapsed / 14)
        if (!state.live) {
            if (target.visible) target.visible = false
            return
        }
        target.visible = true
        // A slow crawl past the tall side windows (the photo fills the great
        // one), from ahead to astern, high up; always turned to the viewer.
        const direction = state.roll < 0.5 ? 1 : -1
        const p = state.progress
        target.position.set(direction * 130, 34 + 12 * Math.sin(p * Math.PI), -130 + 190 * p)
        target.quaternion.copy(camera.quaternion)
        const fade = swell(p, 0.15, 0.15)
        head.opacity = 0.95 * fade
        coma.opacity = 0.35 * fade
        tail.uniforms.opacity.value = fade
        tail.uniforms.time.value = clock.elapsedTime
        // The tail streams away from the sun, up and ahead of its path.
        target.rotateZ(direction > 0 ? 0.5 : Math.PI - 0.5)
        if (happeningStarted(state)) playMuseumSound('beeps', { at: [0, 2.4, -16.5], reach: 14, volume: 0.5 })
    })
    return <><sprite ref={lamp} material={contact} position={[0.6, 1.2, -16.55]} scale={[0.7, 0.7, 1]} visible={false} renderOrder={4} /><group ref={root} visible={false}>
        <mesh geometry={geometry} material={tail} scale={[70, 9, 1]} renderOrder={-4} />
        <mesh geometry={geometry} material={tail} scale={[45, 4, 1]} rotation={[0, 0, 0.12]} renderOrder={-4} />
        <sprite material={coma} scale={[16, 16, 1]} renderOrder={-3} />
        <sprite material={head} scale={[4.5, 4.5, 1]} renderOrder={-3} />
    </group></>
}

// ------------------------------------------------------------------ an announcement

// A chime, then the bridge lights dip while the ship speaks, the deck strips
// glow amber, and everything comes back up. It also has the room's own
// lights in hand, so it carries hyperspace's light through the bridge.
const WARP_BLUE = new THREE.Color('#3f74ff')
const AMBER = new THREE.Color('#ff9a3a')

// `sun`: phones have no shadow map, so the hull would let the full sun in; they get less of it.
function Announcement({ state, life, anchor, drive, reduced, sun }) {
    const lights = useRoomLights(anchor)
    useFrame(({ clock }) => {
        if (!state.live) {
            life.lights = 1
            life.amber = 0
            life.voice = 0
        } else {
            if (happeningStarted(state)) playMuseumSound('room-ship-chime', { at: [0, 6, -9], reach: 40 })
            if (happeningCue(state, 'after', 8.5)) playMuseumSound('room-ship-chime', { at: [0, 6, -9], reach: 40, volume: 0.5 })
            const t = state.elapsed
            const dip = THREE.MathUtils.smoothstep(t, 1.2, 2.4) * (1 - THREE.MathUtils.smoothstep(t, 7, 9))
            life.lights = 1 - 0.78 * dip
            life.amber = dip * (0.6 + 0.4 * Math.sin(t * 3.2) ** 2)
            // Words and the gaps between them.
            life.voice = reduced ? 0.3 * dip : dip * (0.25 + 0.75 * Math.abs(Math.sin(t * 7.1) * Math.sin(t * 2.3 + 0.6)))
        }
        const room = lights.current
        if (!room) return
        for (let index = 0; index < 2; index += 1) {
            const light = room.points[index]
            if (light && room.base.points[index]) light.intensity = room.base.points[index].intensity * life.lights * (1 - 0.45 * drive.current.warp)
        }
        // In hyperspace the light at the windows is the tunnel's: blue, and
        // beating as it streams by; each jump floods the bridge for a moment.
        const { warp, flash } = drive.current
        const beat = reduced ? 0.6 : 0.6 + 0.4 * Math.sin(clock.elapsedTime * 9) * Math.sin(clock.elapsedTime * 3.7)
        const { directional, hemisphere, base } = room
        if (directional) {
            directional.color.copy(base.directional.color).lerp(WARP_BLUE, warp)
            directional.intensity = base.directional.intensity * sun * (1 + warp * (3.4 * beat - 0.6) + 2.5 * flash)
        }
        if (hemisphere) {
            hemisphere.color.copy(base.hemisphere.color).lerp(WARP_BLUE, 0.8 * warp)
            hemisphere.intensity = base.hemisphere.intensity * (0.35 + 0.65 * life.lights + 0.7 * warp * beat + 1.4 * flash)
        }
        for (let index = 2; index < 4; index += 1) {
            const light = room.points[index]
            const was = room.base.points[index]
            if (!light || !was) continue
            light.color.copy(was.color).lerp(AMBER, Math.min(1, life.amber * 1.4)).lerp(WARP_BLUE, 0.7 * warp)
            light.intensity = was.intensity * (1 + 1.2 * life.amber + 4 * warp * beat)
        }
        // The spot over the holotable takes its colour.
        const spot = room.spots[0]
        if (spot) spot.color.copy(room.base.spots[0].color).lerp(AMBER, Math.min(1, life.amber * 1.4))
    })
    return null
}

// ------------------------------------------------------------------ a world slides past

const WORLD_FRAGMENT = /* glsl */`
uniform float time; uniform vec3 sunDirection; varying vec3 vNormalWorld; varying vec3 vLocal;
${GLSL_NOISE}
void main() {
    vec3 p = normalize(vLocal);
    // Dark seas under plates of blue ice, the ice split by long rust-stained cracks.
    float land = kitFbm(p * 2.3 + 4.0);
    float grain = kitFbm(p * 11.0 + land * 3.0);
    float ice = smoothstep(0.44, 0.54, land + (grain - 0.5) * 0.25);
    vec3 colour = mix(vec3(0.004, 0.03, 0.085), vec3(0.16, 0.34, 0.46) * (0.55 + 0.9 * grain), ice);
    float crack = min(abs(kitNoise(p * 7.0 + grain) - 0.5), abs(kitNoise(p * 13.0 + 7.0) - 0.5) * 1.4);
    colour = mix(colour, vec3(0.3, 0.1, 0.035), smoothstep(0.035, 0.004, crack) * ice * 0.85);
    // Snow at the poles, ragged at its edge.
    colour = mix(colour, vec3(0.62, 0.7, 0.78), smoothstep(0.7, 0.84, abs(p.y) + (grain - 0.5) * 0.3));
    // Weather: bands of cloud drawn into long curls, their shadow a little to one side.
    vec3 wind = p + 0.16 * vec3(kitNoise(p * 3.0 + time * 0.01), 0.0, kitNoise(p * 3.0 + 8.0));
    float cloud = smoothstep(0.5, 0.74, kitFbm(vec3(wind.x * 3.0 + time * 0.012, wind.y * 7.5, wind.z * 3.0)));
    colour = mix(colour, vec3(0.6, 0.68, 0.76), cloud * 0.85);
    float day = dot(normalize(vNormalWorld), sunDirection);
    float light = smoothstep(-0.03, 0.85, day);
    colour *= 0.008 + 0.8 * light;
    // Sunset round the terminator, and lights on the ice in the dark.
    colour += vec3(0.55, 0.16, 0.05) * smoothstep(0.16, 0.0, abs(day - 0.03)) * (0.12 + 0.3 * cloud);
    colour += vec3(1.0, 0.62, 0.25) * smoothstep(0.02, -0.12, day) * ice * step(0.84, kitNoise(p * 60.0)) * smoothstep(0.5, 0.7, kitNoise(p * 8.0)) * 0.9;
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`
const RIM_FRAGMENT = /* glsl */`
varying vec3 vNormalView; uniform vec3 colour; uniform float opacity;
void main() { float rim = pow(1.0 - abs(vNormalView.z), 3.0); gl_FragColor = vec4(colour * rim * 1.5, rim * opacity); }`

function PassingWorld({ state, life }) {
    const root = useRef(null)
    const inner = useRef(null)
    const sunDirection = useMemo(() => new THREE.Vector3(0.8, 0.3, 0.5).normalize(), [])
    const surface = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, sunDirection: { value: sunDirection } },
        vertexShader: 'varying vec3 vNormalWorld; varying vec3 vLocal; void main(){ vLocal = position; vNormalWorld = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: WORLD_FRAGMENT, fog: false,
    }), [sunDirection])
    const rim = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { colour: { value: new THREE.Color('#9fd8ff') }, opacity: { value: 1 } },
        vertexShader: 'varying vec3 vNormalView; void main(){ vNormalView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: RIM_FRAGMENT, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, fog: false,
    }), [])
    const sphere = useMemo(() => new THREE.SphereGeometry(44, 64, 48), [])
    useEffect(() => () => { surface.dispose(); rim.dispose(); sphere.dispose() }, [surface, rim, sphere])
    useFrame(({ clock }) => {
        const target = root.current
        life.nebula = state.live ? swell(state.progress, 0.25, 0.3) : 0
        if (!target) return
        if (!state.live) {
            if (target.visible) target.visible = false
            return
        }
        target.visible = true
        const p = state.progress
        // Lit from astern and a little to the ship's side: night lies across part
        // of it, and the terminator creeps over as it goes by.
        sunDirection.set(-(state.roll < 0.5 ? 1 : -1) * 0.42, 0.34, 0.84).normalize()
        // Ahead to astern past the side windows (the photo fills the great one), slowly turning.
        const side = state.roll < 0.5 ? 1 : -1
        // Within the camera's reach (220 m).
        target.position.set(side * 130, -8 + 8 * Math.sin(p * Math.PI), -125 + 200 * THREE.MathUtils.smoothstep(p, 0, 1))
        if (inner.current) inner.current.rotation.y = clock.elapsedTime * 0.018
        // Swelling out of the distance as it comes on, dwindling as it goes.
        target.scale.setScalar(Math.max(0.02, THREE.MathUtils.smoothstep(p, 0, 0.18) * (1 - THREE.MathUtils.smoothstep(p, 0.82, 1))))
        surface.uniforms.time.value = clock.elapsedTime
        if (happeningStarted(state)) playMuseumSound('room-swell', { at: [0, 3, -18], reach: 40 })
        if (happeningCue(state, 'middle', state.seconds * 0.45)) playMuseumSound('room-swell', { at: [0, 3, -18], reach: 40, volume: 0.8 })
    })
    return <group ref={root} visible={false} rotation={[0.2, 0, 0.1]}>
        <group ref={inner}><mesh geometry={sphere} material={surface} renderOrder={-7} /></group>
        <mesh geometry={sphere} material={rim} scale={1.05} renderOrder={-6} />
    </group>
}

// ------------------------------------------------------------------ all of it

export default function StarshipLife({ states, life, anchor, drive, quality }) {
    const reduced = useMemo(() => prefersReducedMotion(), [])
    return <group>
        <Shuttle state={states['starship-shuttle']} reduced={reduced} />
        <Comet state={states['starship-comet']} />
        <Announcement state={states['starship-announce']} life={life} anchor={anchor} drive={drive} reduced={reduced} sun={quality === 'high' ? 1 : 0.35} />
        <PassingWorld state={states['starship-flyby']} life={life} />
    </group>
}
