/* eslint-disable react-hooks/immutability -- Lights, uniforms, fog and the shared ambience are written in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Particles } from '../kit'
import { prebuildWhenIdle, prebuilt } from './roomPrebuild'
import { playMuseumSound } from '../../museumSound'
import {
    bodyGeometry, findMaterials, happeningMarks, occurrenceRandom, prefersReducedMotion, setFlare, setLight, skyUniforms, smooth, swell,
    tintFog, useDaylight, useHappenings, useNightShade, usePuffs, useRoomLights, useSeason,
} from './roomAmbience'
import { Flare } from './roomAmbienceParts'
import { detailed } from './surfaceDetail'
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

// A red fox, built facing +z with its feet at the origin: one merged body,
// and a head, a tail and four legs that move.
const RUSSET = new THREE.Color('#c4602a')
const CREAM = new THREE.Color('#efe4d4')
function foxParts() {
    const sphere = (w = 14, h = 10) => new THREE.SphereGeometry(1, w, h)
    const russet = '#c4602a'
    // Russet on top, darker along the spine, cream underneath.
    const coat = (colour, x, y) => colour.copy(RUSSET).multiplyScalar(1 - 0.18 * THREE.MathUtils.smoothstep(y, 0.42, 0.47))
        .lerp(CREAM, THREE.MathUtils.smoothstep(0.32 - y, 0, 0.05))
    const tail = []
    for (let index = 0; index <= 12; index += 1) {
        const t = index / 12
        tail.push(new THREE.Vector2(0.002 + 0.085 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.08)), 0.7) * (1 - 0.25 * t), t * 0.48))
    }
    return {
        body: bodyGeometry([
            [new THREE.CapsuleGeometry(0.1, 0.34, 6, 14).rotateX(Math.PI / 2), coat, [0, 0.37, -0.01], [0, 0, 0], [1, 1.08, 1]],
            [sphere(), (colour, x, y, z) => colour.copy(z > 0.24 ? CREAM : RUSSET), [0, 0.38, 0.19], [0, 0, 0], [0.095, 0.115, 0.1]],
            [new THREE.CylinderGeometry(0.055, 0.08, 0.2, 12), (colour, x, y, z) => colour.copy(z > 0.3 && y < 0.47 ? CREAM : RUSSET), [0, 0.44, 0.27], [0.75, 0, 0]],
            // Shoulders and haunches over the legs.
            ...[-1, 1].flatMap(side => [[sphere(), coat, [side * 0.055, 0.35, 0.16], [0, 0, 0], [0.055, 0.075, 0.07]],
                [sphere(), coat, [side * 0.058, 0.37, -0.17], [0, 0, 0], [0.06, 0.09, 0.09]]]),
        ]),
        head: bodyGeometry([
            [sphere(), russet, [0, 0, 0], [0, 0, 0], [0.078, 0.072, 0.085]],
            [sphere(), '#f2ebe0', [0, -0.028, 0.035], [0, 0, 0], [0.072, 0.045, 0.07]],
            [new THREE.ConeGeometry(0.04, 0.13, 12).rotateX(Math.PI / 2), (colour, x, y) => colour.set(y < -0.022 ? '#f2ebe0' : russet), [0, -0.018, 0.12]],
            [sphere(8, 6), '#120c0a', [0, -0.012, 0.186], [0, 0, 0], 0.013],
            // Ears: russet fronts, black backs and tips.
            ...[-1, 1].map(side => [new THREE.ConeGeometry(0.036, 0.1, 8).scale(1, 1, 0.5), (colour, x, y, z) => colour.set(y > 0.11 || z < -0.02 ? '#20140e' : russet),
                [side * 0.048, 0.085, -0.01], [-0.1, 0, -side * 0.25]]),
            ...[-1, 1].map(side => [sphere(8, 6), '#2a1606', [side * 0.04, 0.018, 0.07], [0, 0, 0], 0.012]),
            ...[-1, 1].map(side => [sphere(8, 6), '#e0a030', [side * 0.043, 0.02, 0.066], [0, 0, 0], 0.009]),
        ]),
        // The brush: russet, a white tip.
        tail: bodyGeometry([[new THREE.LatheGeometry(tail, 12).rotateX(-Math.PI / 2), (colour, x, y, z) => colour.copy(z < -0.38 ? CREAM : RUSSET).multiplyScalar(z < -0.38 ? 1 : 0.92 + 0.1 * Math.sin(z * 40)),
            [0, 0, 0.02]]]),
        leg: bodyGeometry([
            [new THREE.CylinderGeometry(0.024, 0.015, 0.29, 7).translate(0, -0.145, 0), (colour, x, y) => colour.set(y < -0.13 ? '#1e140e' : russet)],
            [sphere(8, 6), '#1e140e', [0, -0.298, 0.01], [0, 0, 0], [0.021, 0.014, 0.03]],
        ]),
    }
}

// A doe, built facing +z with its feet at the origin.
function deerParts() {
    const sphere = () => new THREE.SphereGeometry(1, 16, 12)
    const coat = (colour, x, y) => colour.set('#9a6a42').multiplyScalar(1 - 0.12 * THREE.MathUtils.smoothstep(y, 1.12, 1.22))
        .lerp(new THREE.Color('#e2d2b6'), THREE.MathUtils.smoothstep(0.9 - y, 0, 0.12))
    return {
        body: bodyGeometry([
            [new THREE.CapsuleGeometry(0.2, 0.6, 8, 16).rotateX(Math.PI / 2), coat, [0, 1.0, 0], [0, 0, 0], [1, 1.12, 1]],
            [sphere(), coat, [0, 0.99, 0.34], [0, 0, 0], [0.19, 0.25, 0.2]],
            [sphere(), coat, [0, 1.04, -0.36], [0, 0, 0], [0.2, 0.23, 0.2]],
            // Haunches and shoulders, the white rump and the tail.
            ...[-1, 1].flatMap(side => [[sphere(), coat, [side * 0.09, 0.98, -0.34], [0, 0, 0], [0.11, 0.2, 0.16]], [sphere(), coat, [side * 0.09, 0.98, 0.32], [0, 0, 0], [0.1, 0.18, 0.13]]]),
            [sphere(), '#f4efe6', [0, 1.04, -0.53], [0.4, 0, 0], [0.09, 0.12, 0.05]],
            [sphere(), (colour, x, y) => colour.set(y > 1.12 ? '#6a4a30' : '#f4efe6'), [0, 1.1, -0.57], [0.5, 0, 0], [0.04, 0.08, 0.03]],
        ]),
        // Neck and head on one pivot at the shoulders, so it can lower to graze.
        head: bodyGeometry([
            [new THREE.CylinderGeometry(0.07, 0.11, 0.5, 12).translate(0, 0.25, 0), (colour, x, y, z) => colour.set(z > 0.12 && y < 0.3 ? '#c8b496' : '#946440'), [0, 0, 0], [0.78, 0, 0]],
            [sphere(), '#946440', [0, 0.4, 0.38], [0.35, 0, 0], [0.085, 0.09, 0.12]],
            [new THREE.CylinderGeometry(0.035, 0.06, 0.16, 12).rotateX(Math.PI / 2), (colour, x, y) => colour.set(y < 0.33 ? '#e8dcc8' : '#8a5c3a'), [0, 0.355, 0.5], [0.35, 0, 0]],
            [sphere(), '#1a120c', [0, 0.33, 0.575], [0, 0, 0], [0.032, 0.026, 0.02]],
            // Big oval ears, pale inside.
            ...[-1, 1].map(side => [sphere(), (colour, x, y, z) => colour.set(z > 0.32 ? '#c8a888' : '#8a5c3a'), [side * 0.1, 0.5, 0.32], [0.2, side * 0.5, side * 0.9], [0.03, 0.09, 0.05]]),
            ...[-1, 1].map(side => [sphere(), '#100a06', [side * 0.065, 0.43, 0.45], [0, 0, 0], 0.017]),
        ]),
        leg: bodyGeometry([
            [new THREE.CylinderGeometry(0.05, 0.03, 0.42, 8).translate(0, -0.21, 0), '#8a5e3c'],
            [new THREE.CylinderGeometry(0.03, 0.02, 0.42, 7).translate(0, -0.62, 0), (colour, x, y) => colour.set(y < -0.7 ? '#6a4a32' : '#8a5e3c')],
            [sphere(), '#8a5e3c', [0, -0.42, 0], [0, 0, 0], 0.031],
            [new THREE.CylinderGeometry(0.018, 0.026, 0.05, 8), '#1e1610', [0, -0.835, 0.006]],
        ]),
    }
}

// Built in idle time once this module has loaded, kept for later visits.
prebuildWhenIdle([() => prebuilt('forest-fox', foxParts), () => prebuilt('forest-deer', deerParts)])

// Fur: fine fibre and uneven tone over the coat's vertex colours.
const animalMaterial = () => detailed('fur', { vertexColors: true, roughness: 0.85 })

// A four-legged gait: diagonal pairs swing together (a trot); `amount` 0 stands.
function swingLegs(legs, phase, amount, reach = 0.5) {
    legs.forEach((leg, index) => {
        if (!leg) return
        const pair = index === 0 || index === 3 ? 0 : Math.PI
        leg.rotation.x = Math.sin(phase + pair) * reach * amount
    })
}

// Turn `object` (yaw) a little way toward `angle`.
function easeYaw(object, angle, rate) {
    const turn = Math.atan2(Math.sin(angle - object.rotation.y), Math.cos(angle - object.rotation.y))
    object.rotation.y += turn * rate
}

// The fox's crossings: lanes through the gaps between the oaks, clear of
// the fallen log, the boulders and the stump. It slips out of the reeds on
// the stream's near bank (never wading through it) or the far trees.
const FOX_LANES = [-11.95, -19.5]
const FOX_ENDS = [-13.55, 17.5]
const FOX_MARKS = [{ at: 0.4, sound: 'rustle', volume: 0.5 }, { at: 10.2, sound: 'fox-yip', volume: 0.8 }, { at: 21, sound: 'rustle', volume: 0.4 }]

function Fox({ life, active }) {
    const fox = useRef(null)
    const head = useRef(null)
    const tail = useRef(null)
    const legs = useRef([])
    const parts = prebuilt('forest-fox', foxParts)
    const material = useMemo(() => animalMaterial(), [])
    useLayoutEffect(() => () => material.dispose(), [material])
    const marks = useRef({})
    useFrame(({ camera, clock }, delta) => {
        const group = fox.current
        if (!group) return
        const now = life.get('forest-fox')
        group.visible = Boolean(now)
        if (!now) {
            happeningMarks(null, marks.current)
            return
        }
        const dir = occurrenceRandom(now, 1) < 0.5 ? 1 : -1
        const z = FOX_LANES[Math.floor(now.roll * FOX_LANES.length) % FOX_LANES.length]
        const middle = pathX(z) - dir * 0.2
        const e = now.elapsed
        // Out of the trees to the path, a pause to look at whoever is there, and on.
        const first = smooth(0, 8, e)
        const second = smooth(14, 22, e)
        const from = dir > 0 ? FOX_ENDS[0] : FOX_ENDS[1]
        const to = dir > 0 ? FOX_ENDS[1] : FOX_ENDS[0]
        const x = THREE.MathUtils.lerp(from, middle, first) + (to - middle) * second
        const moving = e < 8 || e > 14 ? 1 - smooth(7, 8, e) * (1 - smooth(14, 15, e)) : 0
        const phase = e * 19
        group.position.set(x, Math.abs(Math.sin(phase)) * 0.025 * moving, z)
        group.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2
        swingLegs(legs.current, phase, moving, 0.55)
        // Head: forward while trotting; turned to the visitor while it stands.
        if (head.current) {
            stand.set(camera.position.x - x, 0, camera.position.z - z)
            const toward = Math.atan2(stand.x, stand.z) - group.rotation.y
            const look = THREE.MathUtils.clamp(Math.atan2(Math.sin(toward), Math.cos(toward)), -1.3, 1.3)
            const watching = smooth(8.6, 9.6, e) * (1 - smooth(12.8, 13.8, e))
            head.current.rotation.y += (look * watching - head.current.rotation.y) * Math.min(1, delta * 5)
            head.current.rotation.x = -0.12 * watching + 0.05 * moving * Math.sin(phase * 2)
        }
        if (tail.current) tail.current.rotation.set(-0.35 + 0.08 * Math.sin(clock.elapsedTime * 3), 0.25 * Math.sin(clock.elapsedTime * (moving ? 9.5 : 2.2)), 0)
        if (!active) return
        happeningMarks(now, marks.current, FOX_MARKS, mark => playMuseumSound(mark.sound, { at: [x, 0.4, z], volume: mark.volume, reach: 26 }))
    })
    return <group ref={fox} name="fox" visible={false} scale={1.15}>
        <mesh geometry={parts.body} material={material} />
        <group ref={head} position={[0, 0.47, 0.33]}><mesh geometry={parts.head} material={material} /></group>
        <group ref={tail} position={[0, 0.36, -0.26]}><mesh geometry={parts.tail} material={material} /></group>
        {[[-0.065, 0.17], [0.065, 0.17], [-0.065, -0.17], [0.065, -0.17]].map(([lx, lz], index) => <group key={index}
            ref={element => { legs.current[index] = element }} position={[lx, 0.31, lz]}>
            <mesh geometry={parts.leg} material={material} />
        </group>)}
    </group>
}

// Where the deer comes out of the trees (from deep in, to the meadow's edge).
const DEER_SPOTS = [[[7.2, -37.5], [6.4, -26.2]], [[-12.2, -34], [-8.6, -25.4]]]
const DEER_MARKS = [{ at: 1.2, sound: 'twig-snap', volume: 0.5 }, { at: 17.1, sound: 'twig-snap', volume: 0.7 }, { at: 25.5, sound: 'rustle', volume: 0.5 }]

function Deer({ life, active }) {
    const deer = useRef(null)
    const head = useRef(null)
    const legs = useRef([])
    const parts = prebuilt('forest-deer', deerParts)
    const material = useMemo(() => animalMaterial(), [])
    useLayoutEffect(() => () => material.dispose(), [material])
    const marks = useRef({})
    useFrame(({ camera }, delta) => {
        const group = deer.current
        if (!group) return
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
        const inward = smooth(0, 7, e)
        const outward = smooth(25.5, 30, e)
        const step = smooth(11, 12.2, e) * 0.35
        const x = THREE.MathUtils.lerp(fx, tx, inward + step / 10) + (fx - tx) * outward
        const z = THREE.MathUtils.lerp(fz, tz, inward + step / 10) + (fz - tz) * outward
        group.position.set(x, 0, z)
        const heading = Math.atan2(tx - fx, tz - fz)
        const facing = e < 23 ? heading : heading + Math.PI * smooth(23, 25.5, e)
        easeYaw(group, facing, Math.min(1, delta * 4))
        if (!group.userData.placed || group.userData.start !== now.start) {
            group.rotation.y = facing
            group.userData.placed = true
            group.userData.start = now.start
        }
        const moving = Math.max(1 - smooth(6, 7, e), smooth(11, 11.3, e) * (1 - smooth(12, 12.3, e)), smooth(23, 23.5, e))
        swingLegs(legs.current, e * (e > 25 ? 11 : 7.5), moving, 0.38)
        if (head.current) {
            const graze = smooth(6.5, 8, e) * (1 - smooth(16.6, 17.4, e))
            stand.set(camera.position.x - x, 0, camera.position.z - z)
            const toward = Math.atan2(stand.x, stand.z) - group.rotation.y
            const watching = smooth(17.4, 18.4, e) * (1 - smooth(22.4, 23.2, e))
            const look = THREE.MathUtils.clamp(Math.atan2(Math.sin(toward), Math.cos(toward)), -1.1, 1.1) * watching
            head.current.rotation.x = 1.75 * graze - 0.1 * watching + (graze > 0.9 ? 0.06 * Math.sin(e * 2.3) : 0)
            head.current.rotation.y += (look - head.current.rotation.y) * Math.min(1, delta * 4)
        }
        if (!active) return
        happeningMarks(now, marks.current, DEER_MARKS, mark => playMuseumSound(mark.sound, { at: [x, 0.6, z], volume: mark.volume, reach: 30 }))
    })
    return <group ref={deer} name="deer" visible={false}>
        <mesh geometry={parts.body} material={material} />
        <group ref={head} position={[0, 1.12, 0.42]}><mesh geometry={parts.head} material={material} /></group>
        {[[-0.11, 0.34], [0.11, 0.34], [-0.11, -0.36], [0.11, -0.36]].map(([lx, lz], index) => <group key={index}
            ref={element => { legs.current[index] = element }} position={[lx, 0.86, lz]}>
            <mesh geometry={parts.leg} material={material} />
        </group>)}
    </group>
}

// An owl gliding across the clearing from one oak to another, at night.
const OWL_FROM = new THREE.Vector3(-10.2, 6.4, -18)
const OWL_TO = new THREE.Vector3(9.6, 6.8, -21)
const OWL_MARKS = [{ at: 0.4, volume: 0.7, at3: OWL_FROM }, { at: 10.4, volume: 0.55, at3: OWL_TO }]

function Owl({ life, active, sky }) {
    const owl = useRef(null)
    const wings = useRef([])
    const eyes = useRef([])
    const { body, wing, material } = useMemo(() => {
        const sphere = () => new THREE.SphereGeometry(1, 12, 10)
        const shape = new THREE.Shape()
        shape.moveTo(0, 0.08)
        shape.quadraticCurveTo(0.35, 0.12, 0.62, -0.02)
        shape.quadraticCurveTo(0.4, -0.12, 0, -0.1)
        return {
            body: bodyGeometry([
                [sphere(), '#6a5038', [0, 0, 0], [0.4, 0, 0], [0.14, 0.12, 0.22]],
                [sphere(), '#7a6046', [0, 0.06, 0.18], [0, 0, 0], [0.11, 0.1, 0.1]],
                [sphere(), '#d8c8a8', [0, 0.05, 0.26], [0, 0, 0], [0.08, 0.07, 0.03]],
                [new THREE.ConeGeometry(0.06, 0.14, 6).rotateX(-Math.PI / 2), '#5a4430', [0, -0.02, -0.26]],
            ]),
            wing: bodyGeometry([[new THREE.ShapeGeometry(shape, 8).rotateX(-Math.PI / 2), '#5e4632']]),
            material: detailed('fur', { vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }, { tile: 0.04 }),
        }
    }, [])
    useLayoutEffect(() => () => { body.dispose(); wing.dispose(); material.dispose() }, [body, wing, material])
    const marks = useRef({})
    const work = useMemo(() => ({ ahead: new THREE.Vector3(), point: new THREE.Vector3() }), [])
    // Up across the gap in the canopy, so it crosses the night sky as a silhouette.
    const at = (t, target) => target.lerpVectors(OWL_FROM, OWL_TO, t).setY(THREE.MathUtils.lerp(OWL_FROM.y, OWL_TO.y, t) + Math.sin(Math.PI * t) * 2.8)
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
        if (t < 0.995 && t > 0.005) group.lookAt(work.ahead.x, work.point.y, work.ahead.z)
        else group.rotation.set(0, e < 6 ? 2.2 : -1.2, 0)
        const flying = smooth(2.6, 3.2, e) * (1 - smooth(9.3, 9.8, e))
        const flap = flying * (0.25 + 0.55 * Math.max(0, Math.sin(clock.elapsedTime * 5)) * (1 - smooth(4.5, 6, e) * (1 - smooth(8, 8.6, e)) * 0.8))
        const folded = 1 - flying
        wings.current.forEach((item, index) => {
            if (!item) return
            const side = index ? -1 : 1
            item.rotation.z = side * (flap - 0.1)
            item.scale.set(side * (1 - folded * 0.75), 1, 1)
        })
        // Eye-shine: two small amber points, brightest while it sits and looks.
        eyes.current.forEach(eye => setFlare(eye, 0.85 * (1 - flying * 0.5)))
        if (!active) return
        happeningMarks(now, marks.current, OWL_MARKS, mark => playMuseumSound('owl-hoot', { at: mark.at3.toArray(), volume: mark.volume, reach: 40, wet: 0.55 }))
    })
    return <group ref={owl} name="owl" visible={false} scale={1.4}>
        <mesh geometry={body} material={material} />
        {[0, 1].map(index => <group key={index} ref={element => { wings.current[index] = element }} position={[index ? -0.1 : 0.1, 0.04, 0]}>
            <mesh geometry={wing} material={material} />
        </group>)}
        {[-1, 1].map((side, index) => <Flare key={side} ref={element => { eyes.current[index] = element }} position={[side * 0.045, 0.08, 0.3]} color="#ffd860" size={0.24} />)}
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
            <Particles kind="rain" count={900} low={[-16, 0, -32]} high={[16, 13, 2]} size={0.24} speed={7} color="#d4e0ec" opacity={0.42} seed={77} />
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
function Breeze({ life, active, ambience, season }) {
    const colours = season.leaves ? ['#d8782a', '#b84a22'] : season.blossom ? ['#f8d4e0', '#ffffff'] : season.snow ? ['#b0a074', '#8a7a52'] : ['#8aa040', '#c0a040']
    const leaves = usePuffs({ count: 120, color: colours[0], colorB: colours[1], size: 0.36, opacity: 0.95, emit: 3.5, life: 6.5, drift: [16, -0.5, 0],
        spread: [3, 1.6, 7], lift: -0.06, grow: 0, seed: 31, petal: true })
    const marks = useRef({})
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(() => {
        const now = reduced ? null : life.get('forest-breeze')
        if (!now) {
            ambience.gust = 0
            leaves.userData.setAge(-1)
            happeningMarks(null, marks.current)
            return
        }
        const dir = now.roll < 0.5 ? 1 : -1
        const e = now.elapsed
        ambience.dir = dir
        ambience.front = -26 + 52 * smooth(0.5, 10, e)
        ambience.gust = swell(now.progress, 0.2, 0.3)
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

const DESIGN = {
    fog: new THREE.Color('#c79f74'), dayFog: new THREE.Color('#aeb8b0'), nightFog: new THREE.Color('#0b0f1c'),
    moon: new THREE.Color('#8aa4ff'), white: new THREE.Color('#ffffff'), nightSky: new THREE.Color('#9ab0e8'),
    treelineNight: new THREE.Color('#1c2436'), treelineDay: new THREE.Color('#e0e4dc'), canopy: new THREE.Color('#5c6a48'),
}

// Sky, fog, lights and glows by the visitor's clock. The glade was designed
// at golden hour: dusk keeps that look, day is brighter and whiter, night is
// moonlit with stars, a dark treeline and more fireflies.
function Daylight({ sky, visible, skyRef, sunRef, firefliesRef, dustRef, treelineRef, streamRef }) {
    const anchor = useRef(null)
    const lights = useRoomLights(anchor)
    const found = useRef(null)
    const work = useMemo(() => ({ colour: new THREE.Color(), sun: new THREE.Vector3(), tint: new THREE.Color() }), [])
    useFrame(({ scene }) => {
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
        for (const [material, base] of beams) {
            material.uniforms.opacity.value = base * (1 - night) * (0.55 + 0.45 * golden + 0.2 * day)
            material.uniforms.colour.value.copy(sky.sun).lerp(DESIGN.white, 0.35)
        }
        for (const [material, base] of glare) {
            material.opacity = base * (1 - night) * (0.35 + 0.65 * golden)
            material.color.copy(sky.sun)
        }
        for (const material of flies) material.uniforms.opacity.value = 0.25 + 0.75 * Math.max(golden, night)
        for (const [material, base] of dust) material.uniforms.opacity.value = base * (1 - 0.75 * night)
        for (const material of treeline) material.color.copy(DESIGN.white).lerp(DESIGN.treelineDay, day).lerp(DESIGN.treelineNight, night)
        if (water) {
            water.uniforms.skyColour.value.copy(sky.top).lerp(DESIGN.canopy, 0.6).multiplyScalar(0.55)
            water.uniforms.sunColour.value.copy(sky.sun).lerp(DESIGN.moon, night).multiplyScalar(1 - 0.6 * night)
        }
        if (visible) {
            colour.copy(DESIGN.fog).lerp(DESIGN.dayFog, day).lerp(tint.copy(sky.horizon).multiplyScalar(0.8), golden * (1 - day) * 0.25).lerp(DESIGN.nightFog, night)
            tintFog(scene, colour)
        }
        if (!lights.ready) return
        // Brighter and whiter by day; moonlit at night, the shrine's lanterns carrying it.
        setLight(lights.ambient, 1 + 0.5 * day - 0.55 * night, night > 0 ? DESIGN.moon : sky.sun, night > 0 ? night * 0.6 : day * 0.5)
        setLight(lights.hemi, 1 + 0.55 * day - 0.6 * night, night > 0 ? DESIGN.nightSky : DESIGN.white, night > 0 ? night * 0.7 : day * 0.45)
        setLight(lights.sun, 1 + 0.25 * day - 0.85 * night, night > 0 ? DESIGN.moon : sky.sun, night > 0 ? night : 0.6)
        setLight(lights.points[0], 1 - 0.1 * day - 0.88 * night, night > 0 ? DESIGN.moon : sky.sun, night > 0 ? night : 0.5)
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
        return <Particles kind="petal" count={Math.round(220 * many)} low={[-13, 0.1, -32]} high={[13, 10, -2]} size={0.15} speed={0.3}
            color="#e07a2a" colorB="#b8401e" additive={false} seed={91} />
    }
    if (season.blossom) {
        return <Particles kind="petal" count={Math.round(150 * many)} low={[-13, 0.1, -32]} high={[13, 9, -2]} size={0.1} speed={0.22}
            color="#fbe0ea" colorB="#ffffff" additive={false} seed={92} />
    }
    if (season.snow) {
        // Not additive, so the flakes still show white against a bright day sky.
        return <Particles kind="snow" count={Math.round(600 * many)} low={[-15, 0, -34]} high={[15, 12, 2]} size={0.19} speed={0.45} additive={false}
            color="#f4f8ff" opacity={0.85} seed={93} />
    }
    return null
}

// ------------------------------------------------------------------ room

// The refs are groups round the theme's sky, sun shafts and glare, particles,
// treeline and stream; `ambience` ({ gust, front, dir }) bends its grass and
// canopy. The theme reads `ambience.night` for the extra fireflies.
export function ForestLife({ world, visible, quality, ambience, skyRef, sunRef, firefliesRef, dustRef, treelineRef, streamRef, leavesRef }) {
    const life = useHappenings(world, HAPPENINGS, visible)
    const sky = useDaylight(visible)
    const season = useSeason()
    const nightFlies = useRef(null)
    const nightMaterial = useRef(null)
    useFrame(() => {
        ambience.night = sky.night
        nightMaterial.current ??= findMaterials(nightFlies.current, item => item.uniforms?.opacity)[0] ?? null
        if (!nightMaterial.current) return
        nightMaterial.current.uniforms.opacity.value = sky.night
        nightFlies.current.visible = sky.night > 0.02
    })
    return <group>
        <Daylight sky={sky} visible={visible} skyRef={skyRef} sunRef={sunRef} firefliesRef={firefliesRef} dustRef={dustRef} treelineRef={treelineRef}
            streamRef={streamRef} />
        <Seasons season={season} quality={quality} sky={sky} leavesRef={leavesRef} />
        <group ref={nightFlies}>
            <Particles kind="firefly" count={quality === 'high' ? 140 : 50} low={[-13, 0.2, -32]} high={[13, 3.4, -2]} size={0.13} speed={0.5}
                color="#d8ff6a" colorB="#fff08a" seed={94} />
        </group>
        <Fox life={life} active={visible} />
        <Deer life={life} active={visible} />
        <Owl life={life} active={visible} sky={sky} />
        <Breeze life={life} active={visible} ambience={ambience} season={season} />
        <Meteors life={life} sky={sky} />
        <Rain life={life} sky={sky} active={visible} />
    </group>
}
