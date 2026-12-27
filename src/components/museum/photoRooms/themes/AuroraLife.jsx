/* eslint-disable react-hooks/immutability -- The sky, the room's lights, the flurry, the fox and the meteors animate in place. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { seeded, surfaceDetail } from '../kit'
import { playMuseumSound } from '../../museumSound'
import { findSkyUniforms, happeningCue, happeningStarted, prefersReducedMotion, swell, useDaylight, useHappenings, useRoomLights } from './roomLife'
import { DriftField, HappeningLoop } from './SkyLife'
import { AURORA_FOX_PATH } from './auroraStarshipParts'
import { createAnimal, foxShapes, poseFox } from './forestAnimals'
import { prebuildWhenIdle, prebuilt } from './roomPrebuild'
import { usePuffs } from './roomAmbience'
import { haloMaterial } from './pointLooks'
import { filmMaterial, filmPlane, flatMaterial } from './filmLooks'
import { withNormals } from './shaderFamily'
import { ALPENGLOW, lowSun } from './lowSun'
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
// Dawn and dusk: rose over a violet sky, on snow that keeps its blue shade.
const ROSE = { top: new THREE.Color('#27306e'), bottom: new THREE.Color('#5a5488'), horizon: new THREE.Color('#d98a98'), light: new THREE.Color('#ff9c86'), shade: new THREE.Color('#7f8fe0') }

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
        const rose = lowSun(daylight.strength)
        ALPENGLOW.value = rose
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
            for (const key of ['top', 'bottom', 'horizon']) uniforms[key].value.lerp(ROSE[key], rose * 0.85)
            uniforms.stars.value = 1 - 0.6 * twilight
        }
        if (happeningStarted(surge)) playMuseumSound('room-shimmer', { at: [0, 30, -40], reach: 200, volume: 0.9 })
        const room = lights.current
        if (!room) return
        const { base } = room
        room.ambient.intensity = base.ambient.intensity * (1 + 0.7 * twilight)
        if (room.hemisphere) {
            room.hemisphere.intensity = base.hemisphere.intensity * (1 + 0.9 * twilight)
            room.hemisphere.color.copy(base.hemisphere.color).lerp(TWILIGHT_SKY, twilight * 0.7).lerp(ROSE.shade, rose * 0.6)
        }
        // The lamps burn as they did, but the snow round them is light already. (The first is the fire's own.)
        for (let index = 1; index < room.points.length; index += 1) room.points[index].intensity = base.points[index].intensity * (1 - 0.62 * twilight)
        if (room.directional) {
            room.directional.intensity = base.directional.intensity * (1 + 0.95 * twilight + 0.3 * rose)
            room.directional.color.copy(base.directional.color).lerp(ROSE.light, rose * 0.85)
        }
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
        <DriftField control={control} count={quality === 'high' ? 3200 : 1200} low={[-20, 0, -30]} high={[20, 9, 3]} wind={[4.5, -1.3, 1.2]} size={0.11}
            color="#ffffff" colorB="#d8ecff" opacity={0.95} seed={91} />
        {/* Spindrift: snow lifted off the crust, skating low over the ground. */}
        <DriftField control={control} count={quality === 'high' ? 900 : 300} low={[-20, 0.02, -31]} high={[20, 0.7, 3]} wind={[6, 0, 1.5]} size={0.05}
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

const FOX_SCALE = 1.35
const foxParts = () => foxShapes('arctic')
prebuildWhenIdle([() => prebuilt('tundra-fox', foxParts)])

// While it waits it hears something under the snow: head cocked one way and
// the other, a crouch, then a leap high and a dive nose first; it comes up,
// shakes itself, and goes on.
const POUNCE = { listen: 0.3, crouch: 1.35, leap: 1.75, land: 2.45, up: 3.05 }
const between = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b)

function Fox({ state }) {
    // Winter-white fur, a little blue in the shade so it shows against the snow.
    const fur = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, emissive: '#1c2636', emissiveIntensity: 0.3 }), 'wool',
        { local: true, scale: 30, mottle: 0.12, pits: 0.2, grain: 0.2, grime: 0, bump: 0.35 }), [])
    const fox = useMemo(() => createAnimal(prebuilt('tundra-fox', foxParts), fur), [fur])
    useEffect(() => () => fur.dispose(), [fur])
    const curve = useMemo(() => new THREE.CatmullRomCurve3(FOX_PATH.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal'), [])
    const length = useMemo(() => curve.getLength(), [curve])
    const work = useMemo(() => ({ ahead: new THREE.Vector3(), start: null, strides: 0, last: 0, yaw: 0, pace: 0 }), [])
    const puff = usePuffs({ count: 60, color: '#d4e2f2', colorB: '#ffffff', size: 0.3, opacity: 0.85, emit: 0.18, life: 1.1, drift: [0, 0.55, 0], spread: [0.5, 0.25, 0.5], lift: -0.9, grow: 1.4, seed: 47 })
    useFrame(({ clock }, delta) => {
        const { group, trunk, head } = fox
        if (!state.live) {
            if (group.visible) group.visible = false
            puff.userData.setAge(-1)
            return
        }
        group.visible = true
        if (happeningStarted(state)) playMuseumSound('room-howl', { at: [-70, 8, -90], reach: 260 })
        const dt = Math.min(delta, 0.05)
        // Trots, stops on the rise for a look at the camp, trots on.
        const total = state.seconds
        const pauseStart = FOX_PAUSE.at * total
        const moving = total - FOX_PAUSE.seconds
        const t = state.elapsed
        const travelled = t < pauseStart ? t : t < pauseStart + FOX_PAUSE.seconds ? pauseStart : t - FOX_PAUSE.seconds
        const u = Math.min(1, travelled / moving)
        const p = t - pauseStart
        const { position } = group
        curve.getPointAt(u, position)
        curve.getPointAt(Math.min(1, u + 0.005), work.ahead)
        const dx = work.ahead.x - position.x
        const dz = work.ahead.z - position.z
        if (dx * dx + dz * dz > 1e-8) work.yaw = Math.atan2(dx, dz)
        if (work.start !== state.start) Object.assign(work, { start: state.start, last: u, pace: 0 })
        // Strides follow the ground covered, so its feet stay where they land.
        const step = Math.abs(u - work.last) * length
        work.last = u
        work.strides += step / (0.62 * FOX_SCALE)
        work.pace += (step / Math.max(dt, 1e-3) - work.pace) * Math.min(1, dt * 7)
        const paused = p > 0 && p < FOX_PAUSE.seconds
        // The leap carries it on a little; it gives that back over its next few strides.
        const leap = paused ? THREE.MathUtils.clamp((p - POUNCE.leap) / (POUNCE.land - POUNCE.leap), 0, 1) : 0
        const ahead = 0.85 * (p < 0 ? 0 : paused ? leap : 1 - between(FOX_PAUSE.seconds, FOX_PAUSE.seconds + 3.5, p))
        position.x += Math.sin(work.yaw) * ahead
        position.z += Math.cos(work.yaw) * ahead
        const dive = paused ? leap * (1 - between(POUNCE.up, POUNCE.up + 0.35, p)) : 0
        const crouch = paused ? between(POUNCE.crouch - 0.35, POUNCE.crouch, p) * (1 - between(POUNCE.leap, POUNCE.leap + 0.1, p)) : 0
        const shake = paused ? between(3.35, 3.45, p) * (1 - between(3.7, 3.95, p)) : 0
        position.y = Math.sin(Math.PI * leap) * 0.62 - 0.1 * (leap >= 1 ? dive : 0)
        group.rotation.set(0, work.yaw, 0)
        const listening = paused ? between(0, POUNCE.listen, p) * (1 - between(POUNCE.leap - 0.1, POUNCE.leap, p)) : 0
        poseFox(fox, { t: clock.elapsedTime, dt, strides: work.strides, amount: between(0.05, 0.6, work.pace) * (paused ? 0 : 1), run: 1, stride: 0.62,
            look: listening * 0.5 * Math.sin(p * 2.6), sniff: 0.45 * listening * between(0.5, 1, p) })
        // Up off its haunches, over, and down on its nose.
        if (leap > 0 && leap < 1) trunk.rotation.x += -0.75 * Math.cos(Math.PI * leap) + 0.25 * leap
        else trunk.rotation.x += 0.95 * dive
        trunk.rotation.z += 0.16 * Math.sin(p * 46) * shake
        trunk.position.y += 0.1 * dive - 0.07 * crouch
        head.rotation.z = listening * 0.42 * Math.sin(p * 3.4) + 0.3 * Math.sin(p * 46 + 1) * shake
        // Snow thrown up where it goes in.
        puff.material.uniforms.origin.value.set(position.x + Math.sin(work.yaw) * 0.45, 0.06, position.z + Math.cos(work.yaw) * 0.45)
        puff.userData.setAge(paused ? p - POUNCE.land + 0.05 : -1)
    })
    return <>
        <primitive object={fox.group} name="fox" visible={false} scale={FOX_SCALE} />
        <primitive object={puff} />
    </>
}

// ------------------------------------------------------------------ a meteor shower

const METEORS = 10
const SHOWER = 44
// The shower's radiant: high in the north-east, above the mountains.
const RADIANT = { yaw: -0.5, elevation: 0.95 }

function MeteorShower({ state, reduced }) {
    const geometry = useMemo(() => filmPlane().translate(-0.5, 0, 0), [])
    const materials = useMemo(() => Array.from({ length: METEORS }, () => filmMaterial('streak', { opacity: { value: 0 } }, { blending: THREE.AdditiveBlending })), [])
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
        return { geometry: result, wire: withNormals(lines) }
    }, [])
    const material = useMemo(() => haloMaterial(0.85, 0.95), [])
    const cord = useMemo(() => flatMaterial('#0b0805', 1, { solid: true }), [])
    // Weathered spruce poles.
    const pole = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#3a2c20', roughness: 0.9 }), 'wood', { scale: 8 }), [])
    useEffect(() => () => { geometry.dispose(); wire.dispose(); material.dispose(); cord.dispose(); pole.dispose() }, [geometry, wire, material, cord, pole])
    useFrame(({ clock }) => { material.opacity = 0.8 + 0.15 * Math.sin(clock.elapsedTime * 0.9) })
    return <group>
        <points geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />
        <lineSegments geometry={wire} material={cord} />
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
