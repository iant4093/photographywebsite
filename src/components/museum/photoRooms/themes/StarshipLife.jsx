/* eslint-disable react-hooks/immutability -- The shuttle, the comet, the passing world and the bridge's lights animate in place. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE } from '../kit'
import { playMuseumSound } from '../../museumSound'
import { happeningCue, happeningStarted, prefersReducedMotion, swell, useGlowMaterial, useRoomLights } from './roomLife'
import './roomSounds'

// The Observation Deck comes alive (space has no time of day): a shuttle
// draws up beside the windows, holds station on its thrusters and peels
// away; a comet crawls across the great window; the ship chimes an
// announcement and the bridge lights dip while it speaks; and, rarely, an ice
// world slides past, close enough to fill the glass, with the nebula behind
// it glowing brighter. `life` carries the lights' dip and the nebula's glow
// to the theme's own bridge lights and sky.

// ------------------------------------------------------------------ the shuttle

const SHUTTLE = { arrive: 13, leave: 29 }
const SHUTTLE_FROM = new THREE.Vector3(26, 7, 48)
// Beside the side windows, above the crew stations' floating displays.
const SHUTTLE_HOLD = new THREE.Vector3(17, 5.2, -7.2)
const SHUTTLE_AWAY = new THREE.Vector3(48, 16, -175)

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
        hull: new THREE.MeshStandardMaterial({ color: '#c8cfd8', metalness: 0.55, roughness: 0.45, emissive: '#1c2533', emissiveIntensity: 0.6, fog: false }),
        dark: new THREE.MeshStandardMaterial({ color: '#2a3038', metalness: 0.7, roughness: 0.35, fog: false }),
        glass: new THREE.MeshStandardMaterial({ color: '#0d1826', metalness: 0.9, roughness: 0.1, emissive: '#3a7aa8', emissiveIntensity: 0.5, fog: false }),
        windows: new THREE.MeshBasicMaterial({ color: '#ffe2a8', toneMapped: false, fog: false }),
        band: new THREE.MeshStandardMaterial({ color: '#e0762c', metalness: 0.3, roughness: 0.5, emissive: '#3a1a08', emissiveIntensity: 0.6, fog: false }),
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
    const puffs = useRef([])
    const scratch = useMemo(() => ({ ahead: new THREE.Vector3(), hold: new THREE.Vector3(), from: new THREE.Vector3(), away: new THREE.Vector3() }), [])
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
        scratch.from.set(SHUTTLE_FROM.x * side, SHUTTLE_FROM.y, SHUTTLE_FROM.z)
        scratch.hold.set(SHUTTLE_HOLD.x * side, SHUTTLE_HOLD.y, SHUTTLE_HOLD.z)
        scratch.away.set(SHUTTLE_AWAY.x * side, SHUTTLE_AWAY.y, SHUTTLE_AWAY.z)
        const t = state.elapsed
        const time = clock.elapsedTime
        let engine
        let bank = 0
        if (t < SHUTTLE.arrive) {
            // Gliding up from astern, braking into position.
            const u = 1 - (1 - t / SHUTTLE.arrive) ** 3
            target.position.lerpVectors(scratch.from, scratch.hold, u)
            engine = 0.25 + 0.5 * (1 - u)
        } else if (t < SHUTTLE.leave) {
            // Holding station beside the windows, nudged by its thrusters.
            const hold = t - SHUTTLE.arrive
            target.position.copy(scratch.hold)
            target.position.y += Math.sin(hold * 0.6) * 0.12
            target.position.x += Math.sin(hold * 0.37) * 0.15 * side
            engine = 0.2
        } else {
            // Away ahead, accelerating and banking off.
            const u = Math.min(1, (t - SHUTTLE.leave) / (state.seconds - SHUTTLE.leave))
            const eased = u * u * u
            target.position.lerpVectors(scratch.hold, scratch.away, eased)
            target.position.x += Math.sin(u * Math.PI) * 4 * side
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
    return <group ref={root} visible={false}>
        <mesh geometry={geometry} material={tail} scale={[70, 9, 1]} renderOrder={-4} />
        <mesh geometry={geometry} material={tail} scale={[45, 4, 1]} rotation={[0, 0, 0.12]} renderOrder={-4} />
        <sprite material={coma} scale={[16, 16, 1]} renderOrder={-3} />
        <sprite material={head} scale={[4.5, 4.5, 1]} renderOrder={-3} />
    </group>
}

// ------------------------------------------------------------------ an announcement

// A chime, then the bridge lights dip while the ship speaks, the deck strips
// glow amber, and everything comes back up.
function Announcement({ state, life, anchor }) {
    const lights = useRoomLights(anchor)
    useFrame(() => {
        if (!state.live) {
            life.lights = 1
            life.amber = 0
        } else {
            if (happeningStarted(state)) playMuseumSound('room-ship-chime', { at: [0, 6, -9], reach: 40 })
            if (happeningCue(state, 'after', 8.5)) playMuseumSound('room-ship-chime', { at: [0, 6, -9], reach: 40, volume: 0.5 })
            const t = state.elapsed
            const dip = THREE.MathUtils.smoothstep(t, 1.2, 2.4) * (1 - THREE.MathUtils.smoothstep(t, 7, 9))
            life.lights = 1 - 0.45 * dip
            life.amber = dip * (0.6 + 0.4 * Math.sin(t * 3.2) ** 2)
        }
        const room = lights.current
        if (!room) return
        for (let index = 0; index < 2; index += 1) {
            const light = room.points[index]
            if (light && room.base.points[index]) light.intensity = room.base.points[index].intensity * life.lights
        }
    })
    return null
}

// ------------------------------------------------------------------ a world slides past

const WORLD_FRAGMENT = /* glsl */`
uniform float time; uniform vec3 sunDirection; varying vec3 vNormalWorld; varying vec3 vLocal;
${GLSL_NOISE}
void main() {
    vec3 p = normalize(vLocal);
    float bands = kitFbm(vec3(p.x * 2.0, p.y * 9.0, p.z * 2.0) + vec3(time * 0.004, 0.0, 0.0));
    float storms = kitFbm(p * 5.0 + 9.0);
    vec3 colour = mix(vec3(0.16, 0.36, 0.56), vec3(0.55, 0.74, 0.86), bands);
    colour = mix(colour, vec3(0.08, 0.22, 0.42), smoothstep(0.62, 0.8, storms) * 0.7);
    // Polar caps.
    colour = mix(colour, vec3(0.86, 0.9, 0.95), smoothstep(0.82, 0.92, abs(p.y)));
    float light = max(dot(normalize(vNormalWorld), sunDirection), 0.0);
    colour *= 0.03 + 0.85 * light;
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
    const sphere = useMemo(() => new THREE.SphereGeometry(40, 64, 48), [])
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
        // Lit from the ship's side, so its day face shows through the glass.
        sunDirection.set(-(state.roll < 0.5 ? 1 : -1) * 0.75, 0.3, 0.55).normalize()
        // Ahead to astern past the side windows (the photo fills the great one), slowly turning.
        const side = state.roll < 0.5 ? 1 : -1
        // Within the camera's reach (220 m).
        target.position.set(side * 135, -8 + 8 * Math.sin(p * Math.PI), -125 + 200 * THREE.MathUtils.smoothstep(p, 0, 1))
        if (inner.current) inner.current.rotation.y = clock.elapsedTime * 0.01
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

export default function StarshipLife({ states, life, anchor }) {
    const reduced = useMemo(() => prefersReducedMotion(), [])
    return <group>
        <Shuttle state={states['starship-shuttle']} reduced={reduced} />
        <Comet state={states['starship-comet']} />
        <Announcement state={states['starship-announce']} life={life} anchor={anchor} />
        <PassingWorld state={states['starship-flyby']} life={life} />
    </group>
}
