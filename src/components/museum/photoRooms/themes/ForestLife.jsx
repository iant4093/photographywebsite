/* eslint-disable react-hooks/immutability -- Lights, uniforms, fog and the shared ambience are written in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Particles } from '../kit'
import { FOREST_AIR } from './forestFoliage'
import { SEASON } from './forestSeasons'
import { FallingLeaves } from './ForestAir'
import { prebuildWhenIdle, prebuilt } from './roomPrebuild'
import { playMuseumSound } from '../../museumSound'
import {
    findMaterials, happeningMarks, occurrenceRandom, prefersReducedMotion, setFlare, setLight, skyUniforms, smooth, swell,
    tintFog, useDaylight, useHappenings, useNightShade, usePuffs, useRoomLights, useSeason,
} from './roomAmbience'
import { Flare } from './roomAmbienceParts'
import { detailed } from './roomSurfaces'
import { bead, createAnimal, doeShapes, feathered, foxShapes, poseDoe, poseFox, skin, whole } from './forestAnimals'
import './roomAmbienceSounds'

// Firefly Glade through the day and the year, and what wanders through it:
// a fox crossing the path, a deer at the edge of the trees, a breeze running
// through the grass, an owl at night, and (rarely) a meteor shower overhead
// at night or a rainbow after a sun-shower by day.

const HAPPENINGS = [
    { id: 'forest-fox', every: 300, seconds: 22 },
    { id: 'forest-deer', every: 420, seconds: 30 },
    { id: 'forest-breeze', every: 180, seconds: 12 },
    { id: 'forest-owl', every: 240, seconds: 12 },
    { id: 'forest-meteors', every: 3600, seconds: 22 },
    { id: 'forest-rainbow', every: 3600, seconds: 34 },
]

// The path's centre line (as ForestTheme's).
const pathX = z => {
    const settle = THREE.MathUtils.smoothstep(-z, 25, 28.5)
    return (0.62 * Math.sin(z * 0.19 + 0.4) + 0.24 * Math.sin(z * 0.47 + 1.3)) * (1 - settle)
}

// ------------------------------------------------------------- animals

const stand = new THREE.Vector3()

// Built in idle time once this module has loaded, kept for later visits.
const foxParts = () => foxShapes('red')
prebuildWhenIdle([() => prebuilt('forest-fox', foxParts), () => prebuilt('forest-doe', doeShapes), () => prebuilt('forest-owl', () => owlParts())])

// Fur: fine fibre and uneven tone over the coat's vertex colours.
const animalMaterial = () => detailed('fur', { vertexColors: true, roughness: 0.9 }, { mottle: 0.2, pits: 0.2, grain: 0.2, bump: 0.35 })

function useAnimal(key, build) {
    const material = useMemo(() => animalMaterial(), [])
    const animal = useMemo(() => createAnimal(prebuilt(key, build), material), [key, build, material])
    useLayoutEffect(() => () => material.dispose(), [material])
    return animal
}

// The visitor's direction from (x, z), as a turn of a head on a body facing `yaw`.
function towardVisitor(camera, x, z, yaw, most) {
    stand.set(camera.position.x - x, 0, camera.position.z - z)
    const turn = Math.atan2(stand.x, stand.z) - yaw
    return THREE.MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -most, most)
}

// The fox's crossings: lanes through the gaps between the oaks, clear of
// the fallen log, the boulders and the stump. It slips out of the reeds on
// the stream's near bank (never wading through it) or the far trees.
const FOX_LANES = [-11.95, -19.5]
const FOX_ENDS = [-13.55, 17.5]
const FOX_MARKS = [{ at: 0.4, sound: 'rustle', volume: 0.5 }, { at: 10.2, sound: 'fox-yip', volume: 0.8 }, { at: 21, sound: 'rustle', volume: 0.4 }]
const FOX_SCALE = 1.25
// It never goes dead straight: its line wanders a little either side of the lane.
const foxWeave = x => 0.28 * Math.sin(x * 0.55)

function Fox({ life, active }) {
    const fox = useAnimal('forest-fox', foxParts)
    const marks = useRef({})
    const gone = useMemo(() => ({ start: null, x: 0, strides: 0, pace: 0 }), [])
    useFrame(({ camera, clock }, delta) => {
        const { group } = fox
        const now = life.get('forest-fox')
        group.visible = Boolean(now)
        if (!now) {
            happeningMarks(null, marks.current)
            return
        }
        const dir = occurrenceRandom(now, 1) < 0.5 ? 1 : -1
        const lane = FOX_LANES[Math.floor(now.roll * FOX_LANES.length) % FOX_LANES.length]
        const middle = pathX(lane) - dir * 0.2
        const e = now.elapsed
        // Out of the trees to the path, a pause to look at whoever is there, a sniff at the path, and on.
        const from = dir > 0 ? FOX_ENDS[0] : FOX_ENDS[1]
        const to = dir > 0 ? FOX_ENDS[1] : FOX_ENDS[0]
        const x = THREE.MathUtils.lerp(from, middle, smooth(0, 8, e)) + (to - middle) * smooth(14, 22, e)
        const z = lane + foxWeave(x)
        const dt = Math.min(delta, 0.05)
        if (gone.start !== now.start) Object.assign(gone, { start: now.start, x, pace: 0 })
        // Strides follow the ground covered, so its feet stay where they land.
        const step = Math.abs(x - gone.x)
        gone.x = x
        gone.strides += step / (0.62 * FOX_SCALE)
        gone.pace += (step / Math.max(dt, 1e-3) - gone.pace) * Math.min(1, dt * 8)
        const amount = smooth(0.05, 0.6, gone.pace)
        group.position.set(x, 0, z)
        group.rotation.y = Math.atan2(dir, dir * 0.154 * Math.cos(x * 0.55))
        const watching = smooth(8.2, 8.8, e) * (1 - smooth(11, 11.6, e)) + smooth(13, 13.4, e) * (1 - smooth(14, 14.6, e)) * 0.7
        poseFox(fox, { t: clock.elapsedTime, dt, strides: gone.strides, amount, run: gone.pace > 0.75 ? 1 : 0, stride: 0.62,
            look: towardVisitor(camera, x, z, group.rotation.y, 1.25) * watching, sniff: smooth(11.3, 11.9, e) * (1 - smooth(12.8, 13.3, e)) })
        if (!active) return
        happeningMarks(now, marks.current, FOX_MARKS, mark => playMuseumSound(mark.sound, { at: [x, 0.4, z], volume: mark.volume, reach: 26 }))
    })
    return <primitive object={fox.group} name="fox" visible={false} scale={FOX_SCALE} />
}

// Where the deer comes out of the trees (from deep in, to the meadow's edge).
const DEER_SPOTS = [[[7.2, -37.5], [6.4, -26.2]], [[-12.2, -34], [-8.6, -25.4]]]
const DEER_MARKS = [{ at: 1.2, sound: 'twig-snap', volume: 0.5 }, { at: 17.1, sound: 'twig-snap', volume: 0.7 }, { at: 25.5, sound: 'rustle', volume: 0.5 }]

function Deer({ life, active }) {
    const doe = useAnimal('forest-doe', doeShapes)
    const marks = useRef({})
    const gone = useMemo(() => ({ start: null, x: 0, z: 0, strides: 0, pace: 0 }), [])
    useFrame(({ camera, clock }, delta) => {
        const { group } = doe
        const now = life.get('forest-deer')
        group.visible = Boolean(now)
        if (!now) {
            happeningMarks(null, marks.current)
            return
        }
        const [[fx, fz], [tx, tz]] = DEER_SPOTS[Math.floor(now.roll * DEER_SPOTS.length) % DEER_SPOTS.length]
        const e = now.elapsed
        // In (0-7), grazing with a step (7-17), head up to look (17-23),
        // turning (23-25.5) and away (25.5-30).
        const inward = smooth(0, 7, e) + smooth(11, 12.6, e) * 0.035
        const outward = smooth(25.2, 30, e)
        const x = THREE.MathUtils.lerp(fx, tx, inward) + (fx - tx) * outward
        const z = THREE.MathUtils.lerp(fz, tz, inward) + (fz - tz) * outward
        const heading = Math.atan2(tx - fx, tz - fz)
        const facing = heading + Math.PI * smooth(23, 25.4, e)
        const dt = Math.min(delta, 0.05)
        if (gone.start !== now.start) {
            Object.assign(gone, { start: now.start, x, z, pace: 0 })
            group.rotation.y = facing
        }
        // Strides follow the ground covered; turning on the spot takes small steps too.
        const step = Math.hypot(x - gone.x, z - gone.z)
        const turned = Math.abs(facing - group.rotation.y)
        gone.x = x
        gone.z = z
        group.position.set(x, 0, z)
        group.rotation.y = facing
        gone.strides += (step + turned * 0.35) / 1.15
        gone.pace += ((step + turned * 0.35) / Math.max(dt, 1e-3) - gone.pace) * Math.min(1, dt * 6)
        const watching = smooth(17.4, 18.2, e) * (1 - smooth(22.4, 23.2, e))
        poseDoe(doe, { t: clock.elapsedTime, dt, strides: gone.strides, amount: smooth(0.04, 0.5, gone.pace), run: e > 25.4 ? 1 : 0, stride: 1.15,
            graze: smooth(6.8, 7.4, e) * (1 - smooth(16.8, 17, e)), alert: Math.max(watching, smooth(23, 24, e)), look: towardVisitor(camera, x, z, facing, 1.3) * watching })
        if (!active) return
        happeningMarks(now, marks.current, DEER_MARKS, mark => playMuseumSound(mark.sound, { at: [x, 0.6, z], volume: mark.volume, reach: 30 }))
    })
    return <primitive object={doe.group} name="deer" visible={false} />
}

// An owl gliding across the clearing from one oak to another, at night.
const OWL_FROM = new THREE.Vector3(-10.2, 6.4, -18)
const OWL_TO = new THREE.Vector3(9.6, 6.8, -21)
const OWL_MARKS = [{ at: 0.4, volume: 0.7, at3: OWL_FROM }, { at: 10.4, volume: 0.55, at3: OWL_TO }]

// A tawny owl facing +z: a stout body, a round head with pale face discs, and
// broad wings in two lengths.
function owlParts() {
    const brown = new THREE.Color('#7a5a3c')
    const dark = new THREE.Color('#4a3524')
    const pale = new THREE.Color('#b8a47e')
    const barred = (colour, x, y, z) => colour.copy(brown).lerp(pale, smooth(0.02, -0.07, y) * 0.8).lerp(dark, 0.55 * smooth(0.2, 0.8, Math.sin(z * 70 + Math.sin(x * 60) * 1.4)))
    return {
        body: skin([[0, 0.0, -0.34, 0.05, 0.008, 0.008], [0, 0.0, -0.24, 0.07, 0.02, 0.02], [0, 0, -0.14, 0.09, 0.06, 0.07], [0, 0, 0, 0.12, 0.1, 0.115], [0, 0.01, 0.11, 0.115, 0.1, 0.11], [0, 0.02, 0.17, 0.08, 0.075, 0.08]], barred, { radial: 14, steps: 4 }),
        head: whole([
            skin([[0, 0, -0.06, 0.05, 0.05, 0.05], [0, 0.01, 0, 0.1, 0.095, 0.09], [0, 0.005, 0.06, 0.098, 0.09, 0.09], [0, 0, 0.1, 0.06, 0.056, 0.056], [0, 0, 0.112, 0.02, 0.02, 0.02]], (colour, x, y, z) => barred(colour, x, 0.05, z), { radial: 16, steps: 4 }),
            ...[-1, 1].flatMap(side => [bead([side * 0.043, 0.008, 0.088], [0.044, 0.05, 0.022], '#e6d6b4', [0, side * 0.42, 0]), bead([side * 0.043, 0.014, 0.107], [0.017, 0.017, 0.009], '#120c08', [0, side * 0.3, 0])]),
            bead([0, -0.012, 0.118], [0.009, 0.02, 0.012], '#c9a24a'),
        ]),
        arm: feathered(0.26, 0.23, 0.22, brown, dark, 6, 0, pale),
        hand: feathered(0.28, 0.2, 0.06, brown, dark, 7, 0.6, pale),
    }
}

function Owl({ life, active, sky }) {
    const owl = useRef(null)
    const head = useRef(null)
    const wings = useRef([])
    const eyes = useRef([])
    const parts = prebuilt('forest-owl', owlParts)
    const material = useMemo(() => detailed('fur', { vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }, { tile: 0.04, bump: 0.25 }), [])
    useLayoutEffect(() => () => material.dispose(), [material])
    const marks = useRef({})
    const work = useMemo(() => ({ ahead: new THREE.Vector3(), point: new THREE.Vector3() }), [])
    // Up across the gap in the canopy, over the crowns, so it crosses the night sky.
    const at = (t, target) => target.lerpVectors(OWL_FROM, OWL_TO, t).setY(THREE.MathUtils.lerp(OWL_FROM.y, OWL_TO.y, t) + Math.sin(Math.PI * t) * 5.2)
    useFrame(({ clock }) => {
        const group = owl.current
        if (!group) return
        const now = sky.night > 0.5 ? life.get('forest-owl') : null
        group.visible = Boolean(now)
        if (!now) {
            happeningMarks(null, marks.current)
            return
        }
        const e = now.elapsed
        const t = smooth(3, 9.5, e)
        at(t, work.point)
        at(Math.min(1, t + 0.01), work.ahead)
        group.position.copy(work.point)
        const flying = smooth(2.6, 3.2, e) * (1 - smooth(9.3, 9.8, e))
        if (t < 0.995 && t > 0.005) group.lookAt(work.ahead)
        else group.rotation.set(0, e < 6 ? 2.2 : -1.2, 0)
        // Silent, deep beats with long glides between them.
        const beatAt = clock.elapsedTime * 6.4
        const effort = Math.max(1 - smooth(4.2, 4.8, e), smooth(0.1, 0.6, Math.sin(e * 1.9)) * 0.8, smooth(8.4, 8.9, e))
        const beat = Math.sin(beatAt) * effort
        const late = Math.sin(beatAt - 0.9) * effort
        group.position.y -= 0.05 * beat * flying
        wings.current.forEach((wing, index) => {
            if (!wing?.arm || !wing.hand) return
            const side = index ? -1 : 1
            wing.arm.scale.set(side, 1, 1)
            wing.arm.rotation.set(0.1 * late * flying, side * THREE.MathUtils.lerp(1.4, 0.05, flying), side * THREE.MathUtils.lerp(-0.2, 0.1 + 0.6 * beat, flying), 'YXZ')
            wing.hand.rotation.set(0, THREE.MathUtils.lerp(2.4, 0.1 + 0.25 * Math.max(0, beat), flying), THREE.MathUtils.lerp(0, 0.4 * late - 0.08, flying), 'YXZ')
        })
        // Perched, its head swivels in quick turns and long looks, as only an owl's does.
        if (head.current) {
            const turn = Math.sin(e * 1.1) * 1.3
            head.current.rotation.y = (Math.round(turn * 1.5) / 1.5 * 0.6 + turn * 0.4) * (1 - flying)
        }
        // Eye-shine: two small amber points, brightest while it sits and looks.
        eyes.current.forEach(eye => setFlare(eye, 0.7 * (1 - flying * 0.6)))
        if (!active) return
        happeningMarks(now, marks.current, OWL_MARKS, mark => playMuseumSound('owl-hoot', { at: mark.at3.toArray(), volume: mark.volume, reach: 40, wet: 0.55 }))
    })
    const armAt = index => element => { (wings.current[index] ??= {}).arm = element }
    const handAt = index => element => { (wings.current[index] ??= {}).hand = element }
    return <group ref={owl} name="owl" visible={false} scale={1.5}>
        <mesh geometry={parts.body} material={material} />
        <group ref={head} position={[0, 0.06, 0.2]}>
            <mesh geometry={parts.head} material={material} />
            {[-1, 1].map((side, index) => <Flare key={side} ref={element => { eyes.current[index] = element }} position={[side * 0.043, 0.014, 0.125]} color="#ffc850" size={0.16} />)}
        </group>
        {[0, 1].map(index => <group key={index} ref={armAt(index)} position={[index ? -0.09 : 0.09, 0.05, 0.05]}>
            <mesh geometry={parts.arm} material={material} />
            <group ref={handAt(index)} position={[0.25, 0, 0.01]}><mesh geometry={parts.hand} material={material} /></group>
        </group>)}
    </group>
}

// ------------------------------------------------------------------ sky

// Meteors streaking through the canopy gap: thin glowing quads laid along
// their path and turned to face the visitor.
const METEOR_FRAGMENT = /* glsl */`
uniform float opacity; varying vec2 vUv;
void main() {
float along = vUv.x;
float core = exp(-pow((vUv.y - 0.5) * 7.0, 2.0));
float a = pow(along, 2.6) * core * opacity;
gl_FragColor = vec4(mix(vec3(0.6, 0.75, 1.0), vec3(1.0, 0.97, 0.9), along) * (1.0 + 2.0 * smoothstep(0.92, 1.0, along)), a);
}`

const METEORS = 6

function Meteors({ life, sky }) {
    const group = useRef(null)
    const meshes = useRef([])
    const geometry = useMemo(() => new THREE.PlaneGeometry(1, 1).translate(-0.5, 0, 0), [])
    const materials = useMemo(() => Array.from({ length: METEORS }, () => new THREE.ShaderMaterial({
        uniforms: { opacity: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: METEOR_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
    })), [])
    useLayoutEffect(() => () => { geometry.dispose(); materials.forEach(material => material.dispose()) }, [geometry, materials])
    const work = useMemo(() => ({ head: new THREE.Vector3(), dir: new THREE.Vector3(), toCamera: new THREE.Vector3(), side: new THREE.Vector3(),
        along: new THREE.Vector3() }), [])
    const marks = useRef({})
    useFrame(({ camera }) => {
        const now = sky.night > 0.55 ? life.get('forest-meteors') : null
        if (group.current) group.current.visible = Boolean(now)
        if (!now) {
            happeningMarks(null, marks.current)
            return
        }
        happeningMarks(now, marks.current, [{ at: 1 }], () => playMuseumSound('shimmer', { volume: 0.35 }))
        const { head, dir, toCamera, side, along } = work
        meshes.current.forEach((mesh, index) => {
            if (!mesh) return
            const r = salt => occurrenceRandom(now, index * 7 + salt)
            const start = 0.5 + index * 3.1 + r(1) * 1.6
            const length = 0.7 + r(2) * 0.6
            const t = (now.elapsed - start) / length
            mesh.visible = t > 0 && t < 1
            if (!mesh.visible) return
            // Somewhere in the gap ahead, falling down and sideways.
            const azimuth = (r(3) - 0.5) * 0.7
            const elevation = 0.25 + r(4) * 0.18
            const slant = (r(5) < 0.5 ? -1 : 1) * (0.5 + r(6) * 0.4)
            const distance = 120
            head.set(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation)).multiplyScalar(distance)
            dir.set(slant, -0.4, 0.05).normalize()
            head.addScaledVector(dir, (t - 0.5) * 30).add(camera.position)
            toCamera.subVectors(camera.position, head).normalize()
            side.crossVectors(dir, toCamera).normalize()
            const streak = 18 * Math.min(1, t * 2.2)
            along.copy(dir).multiplyScalar(streak)
            side.multiplyScalar(0.5)
            mesh.matrix.makeBasis(along, side, toCamera).setPosition(head)
            mesh.matrixWorldNeedsUpdate = true
            materials[index].uniforms.opacity.value = Math.sin(Math.PI * t) * (0.8 + 0.6 * r(7))
        })
    })
    return <group ref={group} visible={false}>
        {materials.map((material, index) => <mesh key={index} ref={element => { meshes.current[index] = element }} geometry={geometry} material={material}
            matrixAutoUpdate={false} frustumCulled={false} renderOrder={-4} />)}
    </group>
}

// A rainbow over the far trees after a passing sun-shower.
const RAINBOW_FRAGMENT = /* glsl */`
uniform float opacity; varying vec3 vLocal;
vec3 band(float x) {
return clamp(vec3(abs(x * 6.0 - 3.0) - 1.0, 2.0 - abs(x * 6.0 - 2.0), 2.0 - abs(x * 6.0 - 4.0)), 0.0, 1.0);
}
void main() {
float r = length(vLocal.xy);
float x = clamp((r - 0.9) / 0.1, 0.0, 1.0);
float edge = smoothstep(0.0, 0.18, x) * smoothstep(1.0, 0.82, x);
float foot = smoothstep(-0.05, 0.35, vLocal.y);
gl_FragColor = vec4(band(x) * edge * foot * opacity, 1.0);
}`

function Rain({ life, sky, active }) {
    const rain = useRef(null)
    const bow = useRef(null)
    const rainMaterial = useRef(null)
    const bowMaterial = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { opacity: { value: 0 } },
        vertexShader: 'varying vec3 vLocal; void main(){ vLocal = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: RAINBOW_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
    }), [])
    useLayoutEffect(() => () => bowMaterial.dispose(), [bowMaterial])
    const marks = useRef({})
    useFrame(() => {
        if (!rainMaterial.current) rainMaterial.current = findMaterials(rain.current, material => material.uniforms?.opacity)[0] ?? null
        const now = sky.strength > 0.25 ? life.get('forest-rainbow') : null
        const e = now?.elapsed ?? -1
        const shower = now ? smooth(0, 3, e) * (1 - smooth(11, 15, e)) : 0
        const bowLevel = now ? smooth(9, 15, e) * (1 - smooth(28, 34, e)) : 0
        if (rain.current) rain.current.visible = shower > 0.01
        if (rainMaterial.current) rainMaterial.current.uniforms.opacity.value = 0.75 * shower
        if (bow.current) bow.current.visible = bowLevel > 0.01
        bowMaterial.uniforms.opacity.value = 0.26 * bowLevel
        if (!now || !active) {
            happeningMarks(null, marks.current)
            return
        }
        happeningMarks(now, marks.current, RAIN_MARKS, mark => playMuseumSound(mark.sound, { volume: mark.volume }))
    })
    return <>
        <group ref={rain} visible={false}>
            <Particles kind="rain" wind={0.7} count={900} low={[-16, 0, -28]} high={[16, 13, 2]} size={0.24} speed={7} color="#d4e0ec" opacity={0.42} seed={77} />
        </group>
        <mesh ref={bow} material={bowMaterial} position={[-34, -22, -138]} rotation={[0, 0.24, 0]} scale={96} visible={false} renderOrder={-5} frustumCulled={false}>
            <ringGeometry args={[0.9, 1, 128, 1, 0, Math.PI]} />
        </mesh>
    </>
}
const RAIN_MARKS = [{ at: 0.2, sound: 'rain-patter', volume: 0.7 }, { at: 5.6, sound: 'rain-patter', volume: 0.8 }, { at: 10.4, sound: 'rain-patter', volume: 0.45 },
    { at: 15, sound: 'shimmer', volume: 0.5 }]

// --------------------------------------------------------------- breeze

// A gust running across the clearing: the grass bows in a wave, the canopy
// tosses, and a scatter of leaves blows through.
function Breeze({ life, active, season }) {
    const colours = season.leaves ? ['#d8782a', '#b84a22'] : season.blossom ? ['#f8d4e0', '#ffffff'] : season.snow ? ['#b0a074', '#8a7a52'] : ['#8aa040', '#c0a040']
    const leaves = usePuffs({ count: 120, color: colours[0], colorB: colours[1], size: 0.36, opacity: 0.95, emit: 3.5, life: 6.5, drift: [16, -0.5, 0],
        spread: [3, 1.6, 7], lift: -0.06, grow: 0, seed: 31, petal: true })
    const marks = useRef({})
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        const now = reduced ? null : life.get('forest-breeze')
        const wind = FOREST_AIR.wind.value
        FOREST_AIR.time.value = clock.elapsedTime
        wind.w = reduced ? 0.25 : 1
        if (!now) {
            wind.x = 0
            leaves.userData.setAge(-1)
            happeningMarks(null, marks.current)
            return
        }
        const dir = now.roll < 0.5 ? 1 : -1
        const e = now.elapsed
        wind.set(swell(now.progress, 0.2, 0.3), -26 + 52 * smooth(0.5, 10, e), dir, 1)
        leaves.material.uniforms.origin.value.set(-dir * 13, 4.5, -15)
        leaves.material.uniforms.drift.value.set(dir * 17, -0.6, 0)
        leaves.userData.setAge(e - 2)
        if (!active) return
        happeningMarks(now, marks.current, BREEZE_MARKS, mark => playMuseumSound(mark.sound, { at: [dir * mark.x, 3, -14], volume: mark.volume, reach: 40 }))
    })
    return <primitive object={leaves} />
}
const BREEZE_MARKS = [{ at: 0.3, x: -12, sound: 'wind-gust', volume: 1 }, { at: 3.4, x: 6, sound: 'wind-gust', volume: 0.7 }, { at: 4.2, x: 2, sound: 'rustle', volume: 0.6 }]

// ------------------------------------------------------- time of day

const SUN_WAY = new THREE.Vector3(16, 21, -22).normalize()
// Under snow the shade is blue however low the sun: its gold stays on what it strikes.
const SNOWY = SEASON.snow
const DESIGN = {
    fog: new THREE.Color(SNOWY ? '#a9a6c6' : '#c79f74'), dayFog: new THREE.Color(SNOWY ? '#b4c2d6' : '#aeb8b0'), shade: new THREE.Color('#8fb0f0'), matte: new THREE.Color(SNOWY ? '#b9c6ea' : '#ffffff'), nightFog: new THREE.Color(SNOWY ? '#1b2744' : '#0b0f1c'),
    moon: new THREE.Color('#8aa4ff'), white: new THREE.Color('#ffffff'), nightSky: new THREE.Color('#9ab0e8'),
    treelineNight: new THREE.Color(SNOWY ? '#43557e' : '#1c2436'), treelineDay: new THREE.Color('#e0e4dc'), canopy: new THREE.Color('#5c6a48'), mirrored: new THREE.Color('#1c2e18'),
    dayMist: new THREE.Color('#eef4ee'), nightMist: new THREE.Color('#5a78b8'), moonWay: new THREE.Vector3(-0.32, 0.5, -0.8).normalize(),
}

// Sky, fog, lights and glows by the visitor's clock. The glade was designed
// at golden hour: dusk keeps that look, day is brighter and whiter, night is
// moonlit with stars, a dark treeline and more fireflies.
function Daylight({ sky, visible, quality, skyRef, sunRef, firefliesRef, dustRef, treelineRef, streamRef, mistRef }) {
    const anchor = useRef(null)
    const lights = useRoomLights(anchor)
    const found = useRef(null)
    const work = useMemo(() => ({ colour: new THREE.Color(), sun: new THREE.Vector3(), tint: new THREE.Color() }), [])
    useFrame(({ scene, clock }) => {
        if (!found.current) {
            const sun = sunRef.current
            if (!skyRef.current || !sun) return
            found.current = {
                sky: skyUniforms(skyRef.current),
                beams: findMaterials(sun, material => material.uniforms?.colour && material.uniforms.opacity).map(material => [material, material.uniforms.opacity.value]),
                glare: findMaterials(sun, material => material.isSpriteMaterial).map(material => [material, material.opacity]),
                flies: findMaterials(firefliesRef.current, material => material.uniforms?.opacity),
                dust: findMaterials(dustRef.current, material => material.uniforms?.opacity).map(material => [material, material.uniforms.opacity.value]),
                treeline: findMaterials(treelineRef.current, material => material.isMeshBasicMaterial),
                water: findMaterials(streamRef.current, material => material.uniforms?.skyColour)[0] ?? null,
            }
        }
        const { sky: dome, beams, glare, flies, dust, treeline, water } = found.current
        const { strength, night, golden } = sky
        const day = smooth(0.6, 0.95, strength)
        const { colour, tint } = work
        if (dome) {
            dome.top.value.copy(sky.top)
            dome.horizon.value.copy(sky.horizon)
            dome.bottom.value.copy(sky.horizon).multiplyScalar(0.8)
            dome.stars.value = 0.75 * night
            dome.moonOn.value = night > 0.3 ? 1 : 0
            dome.sunOn.value = night < 0.6 ? 1 : 0
            // The sun climbs with the day, staying in the same quarter.
            const lift = 0.16 + 0.5 * day
            dome.sun.value.set(0.55 * Math.cos(lift), Math.sin(lift), -0.82 * Math.cos(lift)).normalize()
            dome.sunColor.value.copy(sky.sun)
        }
        // Shafts come and go as leaves and thin cloud cross them, each in its own time; the moon sends fainter, bluer ones.
        beams.forEach(([material, base], index) => {
            const t = clock.elapsedTime * 0.16 + index * 2.4
            const open = 0.62 + 0.3 * Math.sin(t) + 0.12 * Math.sin(t * 3.7 + index)
            material.uniforms.opacity.value = base * open * ((1 - night) * (0.75 + 0.35 * golden) + 0.3 * night)
            material.uniforms.colour.value.copy(sky.sun).lerp(DESIGN.white, 0.25).lerp(DESIGN.moon, night)
        })
        // Leaves lit through by the sun, or barely by the moon.
        FOREST_AIR.sunGlow.value.copy(sky.sun).lerp(DESIGN.moon, night).multiplyScalar(((1 - night) * (0.75 + 0.55 * golden) + 0.06 * night) * (SNOWY ? 0.35 : 1))
        FOREST_AIR.sunWay.value.copy(night > 0.5 ? DESIGN.moonWay : SUN_WAY)
        if (mistRef.current) {
            const { colour: tone, opacity } = mistRef.current.material.uniforms
            tone.value.copy(sky.horizon).lerp(DESIGN.dayMist, SNOWY ? 0.75 : 0.35 + 0.4 * day).multiplyScalar(1 - 0.3 * golden).lerp(DESIGN.nightMist, night).multiplyScalar(1 - 0.72 * night)
            opacity.value = 0.55 - 0.2 * day + 0.12 * night
        }
        for (const [material, base] of glare) {
            material.opacity = base * (1 - night) * (0.35 + 0.65 * golden)
            material.color.copy(sky.sun)
        }
        for (const material of flies) material.uniforms.opacity.value = Math.max(0.55 * golden * (1 - day), night)
        for (const [material, base] of dust) material.uniforms.opacity.value = base * (1 - 0.75 * night)
        for (const material of treeline) material.color.copy(DESIGN.matte).lerp(DESIGN.treelineDay, day).lerp(DESIGN.treelineNight, night)
        if (water) {
            water.uniforms.skyColour.value.copy(sky.top).lerp(DESIGN.canopy, 0.6).multiplyScalar(0.55)
            water.uniforms.lightLevel.value = (0.45 + 0.55 * day + 0.2 * golden) * (1 - 0.8 * night)
            water.uniforms.canopyColour.value.copy(DESIGN.mirrored).lerp(tint.copy(sky.horizon), 0.05 + 0.08 * golden).multiplyScalar(1 - 0.75 * night)
            water.uniforms.sunColour.value.copy(sky.sun).lerp(DESIGN.moon, night).multiplyScalar(1 - 0.6 * night)
        }
        if (visible) {
            colour.copy(DESIGN.fog).lerp(DESIGN.dayFog, day).lerp(tint.copy(sky.horizon).multiplyScalar(0.8), golden * (1 - day) * 0.25).lerp(DESIGN.nightFog, night)
            tintFog(scene, colour)
        }
        if (!lights.ready) return
        // Brighter and whiter by day; moonlit at night, the shrine's lanterns carrying it.
        // (Snow throws the moonlight back up: a winter's night is blue, not black.)
        setLight(lights.ambient, 1 + 1.6 * day + (SNOWY ? 0.35 : -0.35) * night, night > 0 ? DESIGN.moon : SNOWY ? DESIGN.shade : sky.sun, night > 0 ? night * 0.6 : SNOWY ? 0.9 : day * 0.5)
        setLight(lights.hemi, 1 + 1.5 * day + (SNOWY ? 0.3 : -0.4) * night, night > 0 ? DESIGN.nightSky : SNOWY ? DESIGN.shade : DESIGN.white, night > 0 ? night * 0.7 : SNOWY ? 0.85 : day * 0.45)
        // Phones draw no shade under the trees: in full sun all that snow would burn out.
        const shaded = SNOWY && quality !== 'high' ? 0.52 : 1
        setLight(lights.sun, (1 + 0.35 * day - (SNOWY ? 0.15 : 0.58) * night) * shaded, night > 0 ? DESIGN.moon : sky.sun, night > 0 ? night : 0.6)
        setLight(lights.points[0], (1 - 0.1 * day - 0.88 * night) * shaded, night > 0 ? DESIGN.moon : sky.sun, night > 0 ? night : 0.5)
        for (const index of [1, 2, 3]) setLight(lights.points[index], 1 - 0.2 * day + 0.45 * night)
    })
    return <group ref={anchor} />
}

// ------------------------------------------------------------ seasons

// What the year brings: autumn leaves falling thick, spring blossom drifting
// down, winter's light snow. The canopy's tint is set by the theme.
function Seasons({ season, quality, sky, leavesRef }) {
    const many = quality === 'high' ? 1 : 0.4
    const holder = useRef(null)
    useNightShade(holder, sky)
    // The theme's own drifting leaves too.
    useNightShade(leavesRef, sky)
    return <group ref={holder}>{seasonal(season, many)}</group>
}

function seasonal(season, many) {
    if (season.leaves) {
        return <FallingLeaves count={Math.round(260 * many)} low={[-13, 0, -28]} high={[13, 11, -2]} size={0.16} fall={0.85} rest={12} color="#e07a2a" colorB="#b8401e" seed={91} />
    }
    if (season.blossom) {
        return <FallingLeaves count={Math.round(200 * many)} low={[-13, 0, -28]} high={[13, 9, -2]} size={0.075} fall={0.55} rest={8} color="#fbe0ea" colorB="#ffffff" shape="petal" seed={92} />
    }
    if (season.snow) {
        // Not additive, so the flakes still show white against a bright day sky.
        return <Particles kind="snow" wind={1.4} count={Math.round(600 * many)} low={[-15, 0, -28]} high={[15, 12, 2]} size={0.19} speed={0.45} additive={false}
            color="#f4f8ff" opacity={0.85} seed={93} />
    }
    return null
}

// ------------------------------------------------------------------ room

// The refs are groups round the theme's sky, sun shafts and glare, particles,
// treeline, stream and mist. The wind itself is FOREST_AIR, which every plant reads.
export function ForestLife({ world, visible, quality, skyRef, sunRef, firefliesRef, dustRef, treelineRef, streamRef, leavesRef, mistRef }) {
    const life = useHappenings(world, HAPPENINGS, visible)
    const sky = useDaylight(visible)
    const season = useSeason()
    return <group>
        <Daylight sky={sky} visible={visible} quality={quality} skyRef={skyRef} sunRef={sunRef} firefliesRef={firefliesRef} dustRef={dustRef} treelineRef={treelineRef}
            streamRef={streamRef} mistRef={mistRef} />
        <Seasons season={season} quality={quality} sky={sky} leavesRef={leavesRef} />
        <Fox life={life} active={visible} />
        <Deer life={life} active={visible} />
        <Owl life={life} active={visible} sky={sky} />
        <Breeze life={life} active={visible} season={season} />
        <Meteors life={life} sky={sky} />
        <Rain life={life} sky={sky} active={visible} />
    </group>
}
