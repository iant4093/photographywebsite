/* eslint-disable react-hooks/immutability -- The sky, the room's lights, the flurry, the fox and the meteors animate in place. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { glowTexture, seeded, surfaceDetail } from '../kit'
import { playMuseumSound } from '../../museumSound'
import { findSkyUniforms, happeningCue, happeningStarted, prefersReducedMotion, swell, useDaylight, useHappenings, useRoomLights } from './roomLife'
import { DriftField, HappeningLoop } from './SkyLife'
import { AURORA_FOX_PATH } from './auroraStarshipParts'
import './roomSounds'

// The Aurora Tundra comes alive. It is always night here, but the visitor's
// clock moves it between the blue hour (by day, and at dusk and dawn) and
// deep night, when the curtains burn brightest. Now and then the aurora
// surges and ripples, a flurry of snow blows across the camp, or a far howl
// carries over the plain and an arctic fox trots across the snow; rarely, a
// meteor shower falls. At the end of the year bulbs hang between the tent
// and the igloo.

const HAPPENINGS = [
    { id: 'aurora-surge', every: 240, seconds: 42 },
    { id: 'aurora-flurry', every: 300, seconds: 32 },
    { id: 'aurora-fox', every: 330, seconds: 38 },
    { id: 'aurora-meteors', every: 3600, seconds: 50 },
]

// ------------------------------------------------------------------ sky and light

const NIGHT = { top: new THREE.Color('#020814'), bottom: new THREE.Color('#0f2a3e'), horizon: new THREE.Color('#1d4258') }
const BLUE_HOUR = { top: new THREE.Color('#13285a'), bottom: new THREE.Color('#2c4d78'), horizon: new THREE.Color('#9a86b4') }
const TWILIGHT_SKY = new THREE.Color('#9ab8e8')

// Hours from 1 a.m., either way round the clock.
const fromSmallHours = hour => Math.abs(((hour - 1 + 36) % 24) - 12)

function AuroraNight({ sky, holder, anchor, surge, visible }) {
    const daylight = useDaylight(visible)
    const lights = useRoomLights(anchor)
    const found = useRef(null)
    useFrame(() => {
        if (!visible) return
        found.current ??= findSkyUniforms(holder.current)
        const twilight = THREE.MathUtils.smoothstep(daylight.strength, 0.01, 0.45)
        // Strongest in the small hours, faint in the blue hour.
        const late = 1 - THREE.MathUtils.smoothstep(12 - fromSmallHours(daylight.hour), 0, 5)
        const state = sky.current
        state.level = 0.45 + (1 - twilight) * (0.38 + 0.17 * late)
        state.surge = surge.live ? swell(surge.progress, 0.25, 0.35) : 0
        const uniforms = found.current
        if (uniforms) {
            uniforms.top.value.copy(NIGHT.top).lerp(BLUE_HOUR.top, twilight)
            uniforms.bottom.value.copy(NIGHT.bottom).lerp(BLUE_HOUR.bottom, twilight)
            uniforms.horizon.value.copy(NIGHT.horizon).lerp(BLUE_HOUR.horizon, twilight)
            uniforms.stars.value = 1 - 0.6 * twilight
        }
        if (happeningStarted(surge)) playMuseumSound('room-shimmer', { at: [0, 30, -40], reach: 200, volume: 0.9 })
        const room = lights.current
        if (!room) return
        const { base } = room
        room.ambient.intensity = base.ambient.intensity * (1 + 1.1 * twilight)
        if (room.hemisphere) {
            room.hemisphere.intensity = base.hemisphere.intensity * (1 + 0.9 * twilight)
            room.hemisphere.color.copy(base.hemisphere.color).lerp(TWILIGHT_SKY, twilight * 0.7)
        }
        if (room.directional) room.directional.intensity = base.directional.intensity * (1 + 1.6 * twilight)
    })
    return null
}

// ------------------------------------------------------------------ a flurry

function Flurry({ state, quality, visible }) {
    const control = useMemo(() => ({ level: 0, gust: 1, on: false }), [])
    useFrame(({ clock }) => {
        control.level = state.live ? swell(state.progress, 0.2, 0.3) : 0
        control.gust = 1.5 + Math.sin(clock.elapsedTime * 0.7)
        control.on = state.live && state.progress > 0.05 && state.progress < 0.85
    })
    return <group>
        <DriftField control={control} count={quality === 'high' ? 3200 : 1200} low={[-20, 0, -40]} high={[20, 9, 3]} wind={[4.5, -1.3, 1.2]} size={0.11}
            color="#ffffff" colorB="#d8ecff" opacity={0.95} seed={91} />
        {/* Spindrift: snow lifted off the crust, skating low over the ground. */}
        <DriftField control={control} count={quality === 'high' ? 900 : 300} low={[-20, 0.02, -40]} high={[20, 0.7, 3]} wind={[6, 0, 1.5]} size={0.05}
            color="#eef8ff" opacity={0.8} seed={92} />
        <HappeningLoop control={control} kind="room-gust" position={[0, 2, -12]} reach={40} visible={visible} />
    </group>
}

// ------------------------------------------------------------------ the fox

// Its path across the plain (from behind the camp's left to the far right),
// with a pause on a rise to look at the fire. It keeps clear of the
// boulders, the sled, the igloo, the tripod and the lake's gear.
const FOX_PATH = AURORA_FOX_PATH
const FOX_PAUSE = { at: 0.42, seconds: 4 }

// A winter fox, nose toward +z: a lathed body and head, a long muzzle,
// pointed ears, slim legs with dark paws and a big brush of a tail.
function foxParts() {
    const lathe = (profile, segments = 12) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments)
    const body = lathe([[0, -0.3], [0.07, -0.27], [0.12, -0.16], [0.135, 0], [0.13, 0.14], [0.11, 0.24], [0.06, 0.3], [0, 0.31]], 14).rotateX(Math.PI / 2).scale(1, 1.05, 1)
    const head = new THREE.SphereGeometry(0.1, 14, 10).scale(1.05, 0.9, 1)
    const snout = lathe([[0, 0], [0.055, 0.0], [0.045, 0.07], [0.025, 0.14], [0, 0.155]], 10).rotateX(Math.PI / 2)
    const ear = new THREE.ConeGeometry(0.038, 0.1, 4).scale(1, 1, 0.45)
    const tail = lathe([[0, 0], [0.04, 0.02], [0.085, 0.12], [0.095, 0.26], [0.07, 0.38], [0.03, 0.45], [0, 0.47]], 12).rotateX(-Math.PI / 2)
    const leg = new THREE.CylinderGeometry(0.022, 0.016, 0.26, 6).translate(0, -0.13, 0)
    const paw = new THREE.SphereGeometry(0.024, 8, 6).scale(1, 0.6, 1.4).translate(0, -0.26, 0.01)
    return { body, head, snout, ear, tail, leg, paw }
}

function Fox({ state }) {
    const parts = useMemo(() => foxParts(), [])
    // Winter-white, a little cream and grey so it shows against the snow.
    // Thick fur in soft clumps (it trots, so the detail is in its own space); nose and eyes glossy.
    const fur = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#d9d4c8', roughness: 0.9, emissive: '#262c38', emissiveIntensity: 0.3 }), 'wool',
        { local: true, scale: 22, grimeColor: '#8a8478', grime: 0.3 }), [])
    const dark = useMemo(() => new THREE.MeshStandardMaterial({ color: '#202428', roughness: 0.6 }), [])
    useEffect(() => () => {
        Object.values(parts).forEach(geometry => geometry.dispose())
        fur.dispose()
        dark.dispose()
    }, [parts, fur, dark])
    const curve = useMemo(() => new THREE.CatmullRomCurve3(FOX_PATH.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal'), [])
    const root = useRef(null)
    const head = useRef(null)
    const tail = useRef(null)
    const legs = useRef([])
    const ahead = useMemo(() => new THREE.Vector3(), [])
    useFrame(() => {
        const target = root.current
        if (!target) return
        if (!state.live) {
            if (target.visible) target.visible = false
            return
        }
        target.visible = true
        if (happeningStarted(state)) playMuseumSound('room-howl', { at: [-70, 8, -90], reach: 260 })
        // Trots, stops on the rise for a look at the camp, trots on.
        const total = state.seconds
        const pauseStart = FOX_PAUSE.at * total
        const moving = total - FOX_PAUSE.seconds
        const t = state.elapsed
        const travelled = t < pauseStart ? t : t < pauseStart + FOX_PAUSE.seconds ? pauseStart : t - FOX_PAUSE.seconds
        const u = Math.min(1, travelled / moving)
        const paused = t >= pauseStart && t < pauseStart + FOX_PAUSE.seconds
        curve.getPointAt(u, target.position)
        curve.getPointAt(Math.min(1, u + 0.005), ahead)
        const dx = ahead.x - target.position.x
        const dz = ahead.z - target.position.z
        if (dx * dx + dz * dz > 1e-8) target.rotation.y = Math.atan2(dx, dz)
        const gait = paused ? 0 : t * 13
        const bob = paused ? 0 : Math.abs(Math.sin(gait)) * 0.03
        target.position.y = bob
        legs.current.forEach((leg, index) => {
            if (leg) leg.rotation.x = Math.sin(gait + (index === 0 || index === 3 ? 0 : Math.PI)) * 0.6
        })
        if (head.current) {
            // On the rise it turns its head toward the fire.
            const look = paused ? Math.sin(Math.min(1, (t - pauseStart) / 0.8) * Math.PI / 2) * 0.9 * (1 - Math.max(0, (t - pauseStart - FOX_PAUSE.seconds + 0.8) / 0.8)) : 0
            head.current.rotation.y = look
            head.current.position.y = 0.36 + (paused ? 0.03 : Math.sin(gait * 2) * 0.01)
        }
        if (tail.current) tail.current.rotation.y = Math.sin(t * (paused ? 1.5 : 6)) * 0.2
    })
    return <group ref={root} visible={false} scale={1.35}>
        <mesh geometry={parts.body} material={fur} position={[0, 0.3, 0]} />
        <group ref={head} position={[0, 0.36, 0.34]}>
            <mesh geometry={parts.head} material={fur} />
            <mesh geometry={parts.snout} material={fur} position={[0, -0.03, 0.06]} />
            {[-1, 1].map(side => <mesh key={side} geometry={parts.ear} material={fur} position={[side * 0.05, 0.1, -0.02]} rotation={[-0.15, 0, -side * 0.25]} />)}
            <mesh material={dark} position={[0, -0.025, 0.215]}><sphereGeometry args={[0.016, 6, 5]} /></mesh>
            {[-1, 1].map(side => <mesh key={`eye${side}`} material={dark} position={[side * 0.045, 0.02, 0.085]}><sphereGeometry args={[0.011, 6, 5]} /></mesh>)}
        </group>
        <group ref={tail} position={[0, 0.34, -0.3]}>
            <mesh geometry={parts.tail} material={fur} rotation={[0.55, 0, 0]} />
        </group>
        {[[-0.065, 0.19], [0.065, 0.19], [-0.065, -0.19], [0.065, -0.19]].map(([x, z], index) => <group key={index} ref={element => { legs.current[index] = element }}
            position={[x, 0.27, z]}>
            <mesh geometry={parts.leg} material={fur} />
            <mesh geometry={parts.paw} material={dark} />
        </group>)}
    </group>
}

// ------------------------------------------------------------------ a meteor shower

const STREAK_FRAGMENT = /* glsl */`
uniform float opacity; varying vec2 vUv;
void main() {
    float across = abs(vUv.y - 0.5) * 2.0;
    float a = pow(vUv.x, 2.2) * smoothstep(mix(0.12, 1.0, vUv.x), 0.0, across);
    a += smoothstep(0.94, 1.0, vUv.x) * smoothstep(1.0, 0.0, across) * 0.8;
    gl_FragColor = vec4(vec3(0.85, 0.95, 1.0) * 1.8, a * opacity);
}`
const METEORS = 10
const SHOWER = 44
// The shower's radiant: high in the north-east, above the mountains.
const RADIANT = { yaw: -0.5, elevation: 0.95 }

function MeteorShower({ state, reduced }) {
    const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1).translate(-0.5, 0, 0), [])
    const materials = useMemo(() => Array.from({ length: METEORS }, () => new THREE.ShaderMaterial({
        uniforms: { opacity: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: STREAK_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    })), [])
    useEffect(() => () => { geometry.dispose(); materials.forEach(material => material.dispose()) }, [geometry, materials])
    const meshes = useRef([])
    const plan = useRef({ start: -1, meteors: [] })
    const scratch = useMemo(() => ({ start: new THREE.Vector3(), end: new THREE.Vector3(), x: new THREE.Vector3(), y: new THREE.Vector3(),
        z: new THREE.Vector3(), basis: new THREE.Matrix4() }), [])
    const towards = (target, origin, yaw, elevation) => target.set(-Math.sin(yaw) * Math.cos(elevation), Math.sin(elevation), -Math.cos(yaw) * Math.cos(elevation))
        .multiplyScalar(95).add(origin)
    useFrame(({ camera }) => {
        const running = state.live
        if (!running) {
            for (const mesh of meshes.current) if (mesh) mesh.visible = false
            return
        }
        const shower = plan.current
        if (shower.start !== state.start) {
            // This shower's meteors: when, and where they fall from the radiant.
            const random = seeded(Math.floor(state.start) % 100000 + 11)
            shower.start = state.start
            shower.meteors = Array.from({ length: SHOWER }, (_, index) => ({
                at: index === 0 ? 3 : 4 + random() * (state.seconds - 8),
                angle: random() * Math.PI * 2, from: 0.05 + random() * 0.2, length: 0.18 + random() * 0.22,
                duration: index === 0 ? 1.6 : 0.6 + random() * 0.5, bright: index === 0 ? 1.6 : 0.5 + random() * 0.5,
            }))
        }
        if (happeningCue(state, 'fireball', 3)) playMuseumSound('sparkle', { at: [0, 60, -60], reach: 200, volume: 0.7 })
        const t = state.elapsed
        for (let slot = 0; slot < METEORS; slot += 1) {
            const mesh = meshes.current[slot]
            if (!mesh) continue
            let meteor = null
            for (let index = slot; index < SHOWER; index += METEORS) {
                const candidate = shower.meteors[index]
                if (t >= candidate.at && t < candidate.at + candidate.duration) meteor = candidate
            }
            mesh.visible = Boolean(meteor) && !(reduced && meteor !== shower.meteors[0])
            if (!mesh.visible) continue
            // Out from the radiant along its angle, high over the mountains.
            const p = (t - meteor.at) / meteor.duration
            const yawFrom = RADIANT.yaw + Math.cos(meteor.angle) * meteor.from
            const elevationFrom = RADIANT.elevation + Math.sin(meteor.angle) * meteor.from * 0.7
            const yawTo = RADIANT.yaw + Math.cos(meteor.angle) * (meteor.from + meteor.length)
            const elevationTo = Math.max(0.25, RADIANT.elevation + Math.sin(meteor.angle) * (meteor.from + meteor.length) * 0.7)
            towards(scratch.start, camera.position, yawFrom, elevationFrom)
            towards(scratch.end, camera.position, yawTo, elevationTo)
            scratch.x.subVectors(scratch.end, scratch.start).normalize()
            scratch.z.subVectors(camera.position, scratch.start).normalize()
            scratch.y.crossVectors(scratch.z, scratch.x).normalize()
            scratch.z.crossVectors(scratch.x, scratch.y)
            mesh.quaternion.setFromRotationMatrix(scratch.basis.makeBasis(scratch.x, scratch.y, scratch.z))
            mesh.position.lerpVectors(scratch.start, scratch.end, p)
            const glow = Math.sin(Math.PI * p)
            mesh.scale.set(0.5 + (meteor === shower.meteors[0] ? 22 : 12) * glow ** 0.7, meteor === shower.meteors[0] ? 0.9 : 0.5, 1)
            materials[slot].uniforms.opacity.value = Math.min(1, glow ** 0.6 * meteor.bright)
        }
    })
    return materials.map((material, slot) => <mesh key={slot} ref={element => { meshes.current[slot] = element }} geometry={geometry} material={material}
        visible={false} frustumCulled={false} renderOrder={-4} />)
}

// ------------------------------------------------------------------ the season

// Bulbs strung from the tent to the igloo, for the end of the year.
function FestiveBulbs() {
    const { geometry, wire } = useMemo(() => {
        const colours = ['#ff4a4a', '#ffd25a', '#4aff8a', '#5aa8ff', '#ff8ad8']
        const positions = []
        const colourList = []
        const segments = []
        const colour = new THREE.Color()
        let count = 0
        // The tent's ridge pole, a pole between, and a stick on the igloo's top.
        const hang = [[-12.39, 2.3, -19.76], [-11.4, 2.25, -17.2], [-9.72, 2.55, -15.15]]
        for (let span = 0; span < hang.length - 1; span += 1) {
            const [a, b] = [hang[span], hang[span + 1]]
            let previous = null
            for (let step = 0; step <= 12; step += 1) {
                const t = step / 12
                const point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * 0.35, a[2] + (b[2] - a[2]) * t]
                if (previous) segments.push(...previous, ...point)
                previous = point
                if (step % 2 === 1) {
                    positions.push(point[0], point[1] - 0.05, point[2])
                    colour.set(colours[count % colours.length]).toArray(colourList, colourList.length)
                    count += 1
                }
            }
        }
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        result.setAttribute('color', new THREE.Float32BufferAttribute(colourList, 3))
        const lines = new THREE.BufferGeometry()
        lines.setAttribute('position', new THREE.Float32BufferAttribute(segments, 3))
        return { geometry: result, wire: lines }
    }, [])
    const material = useMemo(() => new THREE.PointsMaterial({ size: 0.85, map: glowTexture(1.4), vertexColors: true, transparent: true, opacity: 0.95,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), [])
    // Weathered spruce poles.
    const pole = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#3a2c20', roughness: 0.9 }), 'wood', { scale: 8 }), [])
    useEffect(() => () => { geometry.dispose(); wire.dispose(); material.dispose(); pole.dispose() }, [geometry, wire, material, pole])
    useFrame(({ clock }) => { material.opacity = 0.8 + 0.15 * Math.sin(clock.elapsedTime * 0.9) })
    return <group>
        <points geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />
        <lineSegments geometry={wire}><lineBasicMaterial color="#1a1612" /></lineSegments>
        {/* A pole between the tent and the igloo, and a stick pushed into the igloo's top. */}
        <mesh material={pole} position={[-11.4, 1.15, -17.2]}><cylinderGeometry args={[0.035, 0.045, 2.3, 8]} /></mesh>
        <mesh material={pole} position={[-9.72, 2.33, -15.15]}><cylinderGeometry args={[0.02, 0.025, 0.5, 6]} /></mesh>
    </group>
}

// ------------------------------------------------------------------ all of it

export default function AuroraLife({ world, visible, quality, sky, holder, anchor, season }) {
    const states = useHappenings(world, HAPPENINGS, visible)
    const reduced = useMemo(() => prefersReducedMotion(), [])
    return <group>
        <AuroraNight sky={sky} holder={holder} anchor={anchor} surge={states['aurora-surge']} visible={visible} />
        <Flurry state={states['aurora-flurry']} quality={quality} visible={visible} />
        <Fox state={states['aurora-fox']} />
        <MeteorShower state={states['aurora-meteors']} reduced={reduced} />
        {season.festive && <FestiveBulbs />}
    </group>
}
