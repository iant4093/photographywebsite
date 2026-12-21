/* eslint-disable react-hooks/immutability -- Shader uniforms and animation state are written in place every frame. */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { glowTexture, seeded } from '../kit'
import { prebuildWhenIdle, prebuilt } from './roomPrebuild'
import { useMuseumProp } from '../../useMuseumProp'
import { createMuseumEmitter, playMuseumSound } from '../../museumSound'
import { birdhouseAt } from './forestShapes'
import { bake } from './forestZenGeometry'
import { detailed } from './roomSurfaces'

// Things to do in Firefly Glade: ring the shrine's bell (and fireflies rise
// from the flowers), knock on the birdhouse (a robin pops out and flies off
// into the oaks), and skip stones down the stream. Plus the stream's babble,
// heard from wherever you stand along it.
//
// Everything animates through refs in useFrame against the R3F clock; the
// meshes are mounted from the start (hidden until needed) so the room's
// shader warm-up compiles them with everything else.

const STREAM_X = -15.2

// A rate limit for a prop's action (a re-press mid-animation is ignored).
function useCooldown(seconds) {
    const last = useRef(-Infinity)
    return () => {
        const now = performance.now() / 1000
        if (now - last.current < seconds) return false
        last.current = now
        return true
    }
}

// Runs `fire` for every timeline mark crossed since the last frame.
function crossed(marks, from, to, fire) {
    for (const mark of marks) if (from < mark.at && to >= mark.at) fire(mark)
}

// A soft additive glow sprite whose opacity the caller animates.
function Flare({ ref, position, color, size = 1, softness = 1.6, additive = true }) {
    return <sprite ref={ref} position={position} scale={[size, size, 1]} renderOrder={6} visible={false}>
        <spriteMaterial map={glowTexture(softness)} color={color} transparent opacity={0} depthWrite={false}
            blending={additive ? THREE.AdditiveBlending : THREE.NormalBlending} toneMapped={false} fog={false} />
    </sprite>
}

function setFlare(sprite, opacity) {
    if (!sprite) return
    sprite.visible = opacity > 0.004
    sprite.material.opacity = opacity
}

const smooth = (edge0, edge1, value) => THREE.MathUtils.smoothstep(value, edge0, edge1)

// ------------------------------------------------------------ shrine bell

// Fireflies lifting out of the flower bed and drifting up past the shrine.
// Positions are worked out on the GPU from each point's seed and the burst's
// age, so a burst costs one uniform write a frame.
const RISE_VERTEX = /* glsl */`
attribute vec4 seed;
uniform float age; uniform float size; uniform float pixelRatio; uniform vec3 origin; uniform vec3 spread;
varying float vAlpha; varying float vSeed;
void main() {
float t = age - seed.w * 1.8;
float k = max(t, 0.0);
float life = 6.5 + seed.y * 3.5;
vec3 p = origin + vec3((seed.x - 0.5) * spread.x, seed.z * spread.y, (seed.y - 0.5) * spread.z);
p.y += k * (0.32 + 0.4 * seed.z);
p.x += sin(k * (0.9 + seed.y) + seed.x * 30.0) * 0.45 * min(k, 1.0);
p.z += cos(k * (0.8 + seed.x) + seed.z * 40.0) * 0.35 * min(k, 1.0);
float blink = 0.55 + 0.45 * sin(k * (4.0 + seed.w * 4.0) + seed.x * 50.0);
vAlpha = smoothstep(0.0, 0.7, t) * (1.0 - smoothstep(life - 2.5, life, t)) * blink;
vSeed = seed.w;
vec4 mv = modelViewMatrix * vec4(p, 1.0);
gl_Position = projectionMatrix * mv;
gl_PointSize = vAlpha > 0.002 ? size * pixelRatio * (0.7 + 0.6 * seed.x) * (240.0 / max(-mv.z, 0.5)) : 0.0;
}`

const RISE_FRAGMENT = /* glsl */`
uniform vec3 colour; uniform vec3 colourB;
varying float vAlpha; varying float vSeed;
void main() {
// A hot core in a soft halo, so they read against the sunlit trees.
float r = length(gl_PointCoord - 0.5) * 2.0;
float a = pow(max(0.0, 1.0 - r), 2.2) + 0.9 * smoothstep(0.32, 0.0, r);
gl_FragColor = vec4(mix(colour, colourB, vSeed), a * vAlpha);
#include <colorspace_fragment>
}`

const RISE_LIFE = 12

function useFireflyBursts(origin, spread, count) {
    const [ox, oy, oz] = origin
    const [sx, sy, sz] = spread
    const geometry = useMemo(() => {
        const random = seeded(61)
        const seeds = new Float32Array(count * 4)
        for (let index = 0; index < seeds.length; index += 1) seeds[index] = random()
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        result.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
        return result
    }, [count])
    // Two bursts, so a second ring sends up its own swarm instead of
    // snapping the first back to the ground. One program serves both.
    const materials = useMemo(() => [0, 1].map(() => new THREE.ShaderMaterial({
        uniforms: {
            age: { value: RISE_LIFE }, size: { value: 0.24 }, origin: { value: new THREE.Vector3(ox, oy, oz) }, spread: { value: new THREE.Vector3(sx, sy, sz) },
            colour: { value: new THREE.Color('#f2ff9a') }, colourB: { value: new THREE.Color('#ffe27a') },
            pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) },
        },
        vertexShader: RISE_VERTEX, fragmentShader: RISE_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })), [ox, oy, oz, sx, sy, sz])
    useLayoutEffect(() => () => { geometry.dispose(); materials.forEach(material => material.dispose()) }, [geometry, materials])
    const starts = useRef([-Infinity, -Infinity])
    useFrame(({ clock }) => {
        materials.forEach((material, index) => { material.uniforms.age.value = Math.min(RISE_LIFE, clock.elapsedTime - starts.current[index]) })
    })
    const release = now => {
        const older = starts.current[0] <= starts.current[1] ? 0 : 1
        starts.current[older] = now
    }
    const points = materials.map((material, index) => <points key={index} geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />)
    return { points, release }
}

// The bell rope: three cords (hemp, faded red, white) twisted round one
// another, one merged, vertex-coloured mesh hanging from y = -0.3 to -1.6.
class Helix extends THREE.Curve {
    constructor(phase, radius = 0.012, pitch = 0.075, top = -0.3, bottom = -1.6) {
        super()
        Object.assign(this, { phase, radius, pitch, top, bottom })
    }

    getPoint(t, target = new THREE.Vector3()) {
        const y = THREE.MathUtils.lerp(this.top, this.bottom, t)
        const a = this.phase + (y / this.pitch) * Math.PI * 2
        return target.set(Math.cos(a) * this.radius, y, Math.sin(a) * this.radius)
    }
}

function ropeGeometry() {
    const strands = ['#b89c70', '#8a3a2c', '#a88c62'].map((colour, index) => {
        const geometry = new THREE.TubeGeometry(new Helix(index * Math.PI * 2 / 3), 150, 0.0125, 6, false).toNonIndexed()
        const count = geometry.getAttribute('position').count
        const tone = new THREE.Color(colour)
        const colors = new Float32Array(count * 3)
        const position = geometry.getAttribute('position')
        for (let vertex = 0; vertex < count; vertex += 1) {
            // Darker in the grooves between the cords.
            const out = Math.hypot(position.getX(vertex), position.getZ(vertex)) / 0.0245
            const k = 0.55 + 0.45 * Math.min(1, out)
            colors.set([tone.r * k, tone.g * k, tone.b * k], vertex * 3)
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
        return geometry
    })
    // The tassel at its foot and the pin it hangs from go with it (one mesh).
    for (const [geometry, y, colour] of [[new THREE.ConeGeometry(0.06, 0.18, 10), -1.67, '#a8201a'], [new THREE.CylinderGeometry(0.032, 0.032, 0.05, 10), -1.57, '#a8201a'],
        [new THREE.CylinderGeometry(0.006, 0.006, 0.04, 5), -0.02, '#2a2018']]) {
        const piece = geometry.translate(0, y, 0).toNonIndexed()
        geometry.dispose()
        const tone = new THREE.Color(colour)
        piece.setAttribute('color', new THREE.BufferAttribute(new Float32Array(piece.getAttribute('position').count * 3).map((_, index) => tone.toArray()[index % 3]), 3))
        strands.push(piece)
    }
    const merged = mergeGeometries(strands, false)
    strands.forEach(item => item.dispose())
    return merged
}

// A suzu: a hollow bronze ball with a slit across its underside ending in
// round holes, a raised belt round its middle and a loop on top (the dark
// inside shows through the slit). Patina settles in the belt and the slit.
const BELL_R = 0.11
function suzuGeometry() {
    const shell = new THREE.SphereGeometry(BELL_R, 44, 26).toNonIndexed()
    const position = shell.getAttribute('position')
    const ends = [1, -1].map(side => new THREE.Vector3(0, -0.035, side * Math.sqrt(BELL_R ** 2 - 0.035 ** 2)))
    const keep = []
    const a = new THREE.Vector3()
    const b = new THREE.Vector3()
    const c = new THREE.Vector3()
    for (let index = 0; index < position.count; index += 3) {
        a.fromBufferAttribute(position, index); b.fromBufferAttribute(position, index + 1); c.fromBufferAttribute(position, index + 2)
        const mid = a.add(b).add(c).divideScalar(3)
        if ((mid.y < -0.035 && Math.abs(mid.x) < 0.0085) || ends.some(end => end.distanceTo(mid) < 0.017)) continue
        keep.push(index, index + 1, index + 2)
    }
    const filter = name => {
        const source = shell.getAttribute(name)
        const out = new Float32Array(keep.length * source.itemSize)
        keep.forEach((from, to) => { for (let k = 0; k < source.itemSize; k += 1) out[to * source.itemSize + k] = source.array[from * source.itemSize + k] })
        return new THREE.BufferAttribute(out, source.itemSize)
    }
    const body = new THREE.BufferGeometry()
    for (const name of ['position', 'normal', 'uv']) body.setAttribute(name, filter(name))
    shell.dispose()
    const parts = [body,
        ...[-0.011, 0.011].map(y => new THREE.TorusGeometry(BELL_R + 0.001, 0.0035, 6, 44).rotateX(Math.PI / 2).translate(0, y, 0).toNonIndexed()),
        new THREE.CylinderGeometry(0.018, 0.026, 0.026, 14).translate(0, BELL_R - 0.002, 0).toNonIndexed(),
        new THREE.TorusGeometry(0.022, 0.0065, 8, 16).translate(0, BELL_R + 0.03, 0).toNonIndexed()]
    for (const item of parts) item.deleteAttribute('uv')
    const merged = mergeGeometries(parts, false)
    parts.forEach(item => item.dispose())
    const where = merged.getAttribute('position')
    const colors = new Float32Array(where.count * 3)
    const tone = new THREE.Color()
    const patina = new THREE.Color('#6f9c86')
    for (let index = 0; index < where.count; index += 1) {
        const x = where.getX(index)
        const y = where.getY(index)
        const z = where.getZ(index)
        const crust = THREE.MathUtils.clamp(0.55 * Math.exp(-((Math.abs(y) - 0.016) ** 2) * 9000) + (y < -0.03 ? 0.5 * Math.exp(-x * x * 4000) : 0) + 0.15 * Math.sin(x * 90 + z * 70) * Math.sin(y * 60), 0, 0.7)
        tone.set('#ffffff').multiplyScalar(0.72 + 0.28 * THREE.MathUtils.smoothstep(y, -BELL_R, BELL_R * 0.6)).lerp(patina, crust)
        colors.set([tone.r, tone.g, tone.b], index * 3)
    }
    merged.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return merged
}

prebuildWhenIdle([() => prebuilt('forest-suzu', suzuGeometry), () => prebuilt('forest-bell-rope', ropeGeometry)])

// A bronze suzu hung from an iron bracket on the shrine's right post, with a
// braided rope to shake it by. Ringing it swings the bell, flashes it gold,
// warms the shrine and sends fireflies up out of the flowers.
export function ShrineBell({ screen, scope, active }) {
    const [sx, , sz] = screen.position
    const postX = sx + screen.width / 2 + 0.5
    const postZ = sz - 0.12
    const pivot = useMemo(() => [postX, 2.8, postZ + 0.46], [postX, postZ])
    const bellAt = useMemo(() => [pivot[0], pivot[1] - 0.2, pivot[2]], [pivot])
    const swing = useRef(null)
    const bell = useRef(null)
    const flare = useRef(null)
    const warmth = useRef(null)
    const motion = useRef({ angle: 0, velocity: 0, roll: 0, rollVelocity: 0, flash: 0, warm: 0 })
    const { points, release } = useFireflyBursts([sx, 0.25, sz + 1.7], [screen.width + 2.6, 0.8, 2.6], 72)
    const get = useThree(state => state.get)
    const ready = useCooldown(1.4)
    const materials = useMemo(() => ({
        // Cast bronze with verdigris in its hollows, a forged iron bracket, a hemp rope.
        bronze: detailed('bronze', { color: '#c08a36', metalness: 0.8, roughness: 0.34, emissive: '#ffb040', emissiveIntensity: 0, vertexColors: true }, { tile: 0.3, local: true }),
        hollow: detailed('iron', { color: '#120c06', roughness: 0.9 }, { tile: 0.3, local: true }),
        iron: detailed('iron', { color: '#2a2018', metalness: 0.5, roughness: 0.5 }),
        rope: detailed('cloth', { vertexColors: true, roughness: 0.95 }, { tile: 0.12, local: true }),
    }), [])
    const suzu = prebuilt('forest-suzu', suzuGeometry)
    const rope = prebuilt('forest-bell-rope', ropeGeometry)
    // The bracket: an arm out of the post, a curved forged knee under it and a scrolled tip.
    const bracket = useMemo(() => bake([[new THREE.BoxGeometry(0.035, 0.035, 0.46), [pivot[0], pivot[1] + 0.02, postZ + 0.25]],
        [new THREE.TorusGeometry(0.2, 0.011, 6, 14, Math.PI / 2), [pivot[0], pivot[1] - 0.2, postZ + 0.22], [0, Math.PI / 2, 0]],
        [new THREE.TorusGeometry(0.03, 0.008, 6, 12, Math.PI * 1.4), [pivot[0], pivot[1] + 0.055, postZ + 0.48], [0, Math.PI / 2, 0]]]), [pivot, postZ])
    useLayoutEffect(() => () => bracket.dispose(), [bracket])
    useLayoutEffect(() => () => Object.values(materials).forEach(material => material.dispose()), [materials])
    useMuseumProp({
        id: 'forest-shrine-bell', scope, active, radius: 0.45,
        position: [pivot[0], 1.75, pivot[2]],
        label: 'Ring the shrine bell',
        onUse: () => {
            if (!ready()) return false
            const state = motion.current
            // A tug on the rope: the bell swings out toward the visitor.
            state.velocity += 1.9
            state.rollVelocity += (Math.random() - 0.5) * 1.2
            state.flash = 1
            state.warm = 1
            playMuseumSound('temple-bell', { at: bellAt, volume: 0.9 })
            playMuseumSound('jingle', { at: bellAt, volume: 0.35 })
            release(get().clock.elapsedTime)
        },
    })
    useFrame((_, delta) => {
        const dt = Math.min(delta, 0.05)
        const state = motion.current
        // A damped pendulum, so a ring mid-swing adds to the motion.
        state.velocity += (-17 * state.angle - 1.5 * state.velocity) * dt
        state.angle += state.velocity * dt
        state.rollVelocity += (-22 * state.roll - 2 * state.rollVelocity) * dt
        state.roll += state.rollVelocity * dt
        state.flash = Math.max(0, state.flash - dt * 1.6)
        state.warm = Math.max(0, state.warm - dt * 0.45)
        if (swing.current) {
            swing.current.rotation.x = state.angle
            swing.current.rotation.z = state.roll
        }
        if (bell.current) bell.current.rotation.x = -state.angle * 0.35
        materials.bronze.emissiveIntensity = state.flash * 1.4
        setFlare(flare.current, state.flash ** 1.5 * 0.9)
        setFlare(warmth.current, state.warm ** 2 * 0.5)
    })
    return <group>
        <mesh material={materials.iron} geometry={bracket} />
        <group ref={swing} position={pivot}>
            <group ref={bell} position={[0, -0.2, 0]}>
                <mesh material={materials.bronze} geometry={suzu} />
                <mesh material={materials.hollow}><sphereGeometry args={[BELL_R - 0.008, 16, 10]} /></mesh>
            </group>
            <mesh material={materials.rope} geometry={rope} />
            <Flare ref={flare} position={[0, -0.2, 0.02]} color="#ffcf6a" size={1.5} />
        </group>
        {/* The whole shrine warming for a few seconds after a ring. */}
        <Flare ref={warmth} position={[sx, 3.1, sz - 0.5]} color="#ffc070" size={13} softness={2.2} />
        {points}
    </group>
}

// -------------------------------------------------------------- birdhouse

// A robin, built facing +z (Object3D.lookAt points +z at the target).
function Robin({ ref, wings, materials }) {
    return <group ref={ref} visible={false} scale={1.4}>
        <mesh material={materials.back} scale={[0.032, 0.03, 0.052]}><sphereGeometry args={[1, 12, 9]} /></mesh>
        <mesh material={materials.breast} position={[0, -0.008, 0.02]} scale={[0.027, 0.025, 0.032]}><sphereGeometry args={[1, 12, 9]} /></mesh>
        <mesh material={materials.back} position={[0, 0.026, 0.046]}><sphereGeometry args={[0.024, 12, 9]} /></mesh>
        <mesh material={materials.breast} position={[0, 0.016, 0.056]} scale={[0.017, 0.014, 0.012]}><sphereGeometry args={[1, 10, 8]} /></mesh>
        <mesh material={materials.beak} position={[0, 0.023, 0.075]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[0.006, 0.02, 6]} /></mesh>
        {[-1, 1].map(side => <mesh key={side} material={materials.eye} position={[side * 0.017, 0.032, 0.058]}><sphereGeometry args={[0.0045, 6, 5]} /></mesh>)}
        <mesh material={materials.back} position={[0, 0.01, -0.065]} rotation={[-0.35, 0, 0]}><boxGeometry args={[0.032, 0.006, 0.04]} /></mesh>
        {[-1, 1].map((side, index) => <group key={side} ref={element => { wings.current[index] = element }} position={[side * 0.026, 0.014, 0.002]}>
            <mesh material={materials.wing} position={[side * 0.026, 0, -0.006]}><boxGeometry args={[0.052, 0.005, 0.046]} /></mesh>
        </group>)}
    </group>
}

const KNOCKS = [{ at: 0 }, { at: 0.17 }]
const BIRD_MARKS = [{ at: 0.75, sound: 'chirp', volume: 0.7 }, { at: 2.35, sound: 'whoosh', volume: 0.22 }, { at: 2.5, sound: 'chirp', volume: 0.45 }]
// Bird timeline (seconds after the knock).
const PEEK = 0.5
const PERCH = 1.05
const TAKE_OFF = 2.35
const FLIGHT = 2.7
const HOME_AGAIN = 11

const bezier = (out, a, b, c, d, t) => {
    const u = 1 - t
    for (let axis = 0; axis < 3; axis += 1) out[axis] = u * u * u * a[axis] + 3 * u * u * t * b[axis] + 3 * u * t * t * c[axis] + t * t * t * d[axis]
    return out
}

// Knock on the birdhouse by the bench: a robin peeks out, hops onto the
// perch, looks about, and flies off into the oak across the path. Knock
// while it is away and nobody answers; it comes home after a while.
export function Birdhouse({ bench, scope, active }) {
    const house = useMemo(() => birdhouseAt(bench), [bench])
    const path = useMemo(() => {
        const [hx, hy, hz] = house
        // The perch peg sticks out under the hole on the house's -x face
        // (far enough that the robin's tail clears the wall).
        const perch = [hx - 0.275, hy - 0.035, hz]
        return {
            inside: [hx + 0.02, hy, hz], hole: [hx - 0.19, hy + 0.01, hz], perch,
            flight: [perch, [perch[0] - 1.3, perch[1] + 0.5, perch[2] - 0.2], [hx + 1.6, hy + 2.3, hz - 2.0], [7.3, 6.8, -11.2]],
        }
    }, [house])
    const bird = useRef(null)
    const wings = useRef([])
    const get = useThree(state => state.get)
    const timeline = useRef({ knock: -Infinity, bird: -Infinity, lastKnock: Infinity, lastBird: Infinity })
    const ready = useCooldown(0.6)
    const materials = useMemo(() => ({
        // Feathers (the beak and the glossy eye stay plain: too small to show more).
        back: detailed('fur', { color: '#6a4a30', roughness: 0.85 }, { tile: 0.04 }),
        wing: detailed('fur', { color: '#4e3522', roughness: 0.85 }, { tile: 0.04 }),
        breast: detailed('fur', { color: '#e0662a', roughness: 0.8 }, { tile: 0.04 }),
        beak: new THREE.MeshStandardMaterial({ color: '#d8a040', roughness: 0.6 }),
        eye: new THREE.MeshStandardMaterial({ color: '#0a0806', roughness: 0.3 }),
    }), [])
    useLayoutEffect(() => () => Object.values(materials).forEach(material => material.dispose()), [materials])
    const work = useMemo(() => ({ at: [0, 0, 0], ahead: [0, 0, 0], look: new THREE.Vector3() }), [])
    useMuseumProp({
        id: 'forest-birdhouse', scope, active, radius: 0.32, position: house,
        label: 'Knock on the birdhouse',
        onUse: () => {
            if (!ready()) return false
            const now = get().clock.elapsedTime
            const state = timeline.current
            state.knock = now
            state.lastKnock = -1
            // Only a bird at home answers.
            if (now - state.bird > HOME_AGAIN) {
                state.bird = now
                state.lastBird = -1
            }
        },
    })
    useFrame(({ clock }) => {
        const state = timeline.current
        const now = clock.elapsedTime
        const knockAge = now - state.knock
        crossed(KNOCKS, state.lastKnock, knockAge, () => playMuseumSound('knock', { at: house, volume: 0.9, wet: 0.15 }))
        state.lastKnock = knockAge
        const age = now - state.bird
        crossed(BIRD_MARKS, state.lastBird, age, mark => playMuseumSound(mark.sound, { at: house, volume: mark.volume }))
        state.lastBird = age
        const robin = bird.current
        if (!robin) return
        const gone = age < PEEK || age > TAKE_OFF + FLIGHT + 0.3
        robin.visible = !gone
        if (gone) return
        const { at, ahead, look } = work
        let flap = 0
        let scale = 1.4
        if (age < PERCH) {
            // Peek out of the hole, then hop down onto the perch.
            const out = smooth(PEEK, PEEK + 0.25, age)
            const hop = smooth(PEEK + 0.32, PERCH, age)
            for (let axis = 0; axis < 3; axis += 1) at[axis] = THREE.MathUtils.lerp(THREE.MathUtils.lerp(path.inside[axis], path.hole[axis], out), path.perch[axis], hop)
            at[1] += Math.sin(hop * Math.PI) * 0.06
            flap = hop > 0 && hop < 1 ? 0.6 * Math.abs(Math.sin(age * 40)) : 0
            robin.position.set(...at)
            look.set(at[0] - 1, at[1], at[2] + Math.sin(age * 3) * 0.1)
            robin.lookAt(look)
        } else if (age < TAKE_OFF) {
            // A look round from the perch, bobbing its tail.
            robin.position.set(...path.perch)
            robin.position.y += Math.abs(Math.sin(age * 5)) * 0.008
            look.set(path.perch[0] - 1, path.perch[1], path.perch[2] + Math.sin((age - PERCH) * 4.5) * 0.9)
            robin.lookAt(look)
        } else {
            const t = Math.min(1, (age - TAKE_OFF) / FLIGHT)
            const eased = t * t * (1.6 - 0.6 * t)
            bezier(at, ...path.flight, eased)
            bezier(ahead, ...path.flight, Math.min(1, eased + 0.02))
            robin.position.set(...at)
            look.set(ahead[0] + (ahead[0] - at[0]) * 4, ahead[1] + (ahead[1] - at[1]) * 4, ahead[2] + (ahead[2] - at[2]) * 4)
            if (eased < 0.999) robin.lookAt(look)
            flap = 0.25 + 0.95 * Math.abs(Math.sin(age * 30))
            // Into the leaves and gone.
            scale = 1.4 * (1 - smooth(0.88, 1, t))
        }
        robin.scale.setScalar(Math.max(scale, 0.001))
        wings.current.forEach((wing, index) => { if (wing) wing.rotation.z = (index ? 1 : -1) * (0.1 - flap) })
    })
    return <Robin ref={bird} wings={wings} materials={materials} />
}

// ---------------------------------------------------------- stone skipping

const SKIP_SPOTS = [-1.5, -4.5, -7.5, -10.5, -13.5, -16.5, -19.5, -22.5, -25.5, -28.5]
const HOPS = [1.35, 1.05, 0.8, 0.6, 0.45, 0.32]

function SkipSpot({ z, scope, active, onUse }) {
    useMuseumProp({ id: `forest-skip-${z}`, scope, active, radius: 1.25, position: [STREAM_X + 0.2, 0.45, z], label: 'Skip a stone',
        onUse: event => onUse(event, z) })
    return null
}

// `ripples` is the stream shader's ring buffer of (x, z, start time, strength).
// Skip a stone from the bank: it skims down the stream at an angle, a
// splash and a ring on the water at every touch, and sinks with a plop.
export function StoneSkipping({ scope, active, ripples }) {
    const stone = useRef(null)
    const splashes = useRef([])
    const get = useThree(state => state.get)
    const throwState = useRef({ start: -Infinity, segments: [], last: Infinity, end: -Infinity, ring: 0, splash: 0, flashes: [0, 0, 0] })
    const geometry = useMemo(() => new THREE.SphereGeometry(0.045, 10, 6).scale(1, 0.38, 0.85), [])
    const material = useMemo(() => detailed('stone', { color: '#8a867a', roughness: 0.7 }, { tile: 0.12, local: true, stain: ['#6a685e', 0.3] }), [])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const work = useMemo(() => ({ forward: new THREE.Vector3(), right: new THREE.Vector3() }), [])
    // Thrown by this visitor from their hand, or by someone else from the
    // bank beside the spot they used (`spotZ`).
    const skip = ({ remote = false } = {}, spotZ = 0) => {
        const state = throwState.current
        const { camera, clock } = get()
        const now = clock.elapsedTime
        if (now < state.end + 0.3) return false
        const { forward, right } = work
        if (remote) forward.set(-0.9, -0.2, -0.4).normalize()
        else camera.getWorldDirection(forward)
        right.set(-forward.z, 0, forward.x).normalize()
        const thrower = remote ? [STREAM_X + 1.6, 1.6, spotZ] : camera.position.toArray()
        // Down the stream the way the visitor is facing (into the glade when
        // they face straight across).
        const along = forward.z > 0.3 ? 1 : -1
        const hand = [thrower[0] + right.x * 0.2, thrower[1] - 0.45, thrower[2] + right.z * 0.2]
        const count = 3 + Math.floor(Math.random() * 4)
        const segments = []
        let from = hand
        let time = now + 0.12
        let z = THREE.MathUtils.clamp(thrower[2], -38, 1) + along * 0.9
        for (let index = 0; index <= count; index += 1) {
            const across = index / count
            const to = [STREAM_X + 0.95 - across * 1.75 + (Math.random() - 0.5) * 0.12, 0.04, z]
            const length = Math.hypot(to[0] - from[0], to[2] - from[2])
            const duration = index === 0 ? 0.34 : 0.16 + Math.sqrt(length) * 0.2
            segments.push({ from, to, t0: time, t1: time + duration, height: index === 0 ? 0.18 : length * 0.16, last: index === count })
            from = to
            time += duration
            z += along * HOPS[Math.min(index, HOPS.length - 1)] * (0.85 + Math.random() * 0.3)
        }
        state.start = now
        state.segments = segments
        state.end = time
        playMuseumSound('whoosh', { at: hand, volume: 0.18 })
    }
    useFrame(({ clock }, delta) => {
        const state = throwState.current
        const now = clock.elapsedTime
        const dt = Math.min(delta, 0.05)
        const target = stone.current
        let flying = false
        for (const segment of state.segments) {
            // A touch: ring, splash, and a skip (or the final plop).
            if (state.last < segment.t1 && now >= segment.t1) {
                const [x, , z] = segment.to
                const ripple = ripples[state.ring]
                ripple.set(x, z, segment.t1, segment.last ? 1.4 : 0.9)
                state.ring = (state.ring + 1) % ripples.length
                const flash = state.splash
                state.splash = (state.splash + 1) % state.flashes.length
                state.flashes[flash] = segment.last ? 1 : 0.7
                const sprite = splashes.current[flash]
                if (sprite) {
                    sprite.position.set(x, 0.1, z)
                    sprite.scale.setScalar(segment.last ? 0.55 : 0.32)
                }
                if (segment.last) playMuseumSound('splash', { at: segment.to, volume: 0.45 })
                else playMuseumSound('plip', { at: segment.to, volume: 0.7, wet: 0.2 })
            }
            if (now >= segment.t0 && now < segment.t1 && target) {
                const u = (now - segment.t0) / (segment.t1 - segment.t0)
                target.position.set(
                    THREE.MathUtils.lerp(segment.from[0], segment.to[0], u),
                    THREE.MathUtils.lerp(segment.from[1], segment.to[1], u) + segment.height * 4 * u * (1 - u),
                    THREE.MathUtils.lerp(segment.from[2], segment.to[2], u))
                target.rotation.y += dt * 30
                flying = true
            }
        }
        state.last = now
        if (target) target.visible = flying
        state.flashes.forEach((value, index) => {
            state.flashes[index] = Math.max(0, value - dt * 3.2)
            setFlare(splashes.current[index], state.flashes[index] ** 2 * 0.8)
        })
    })
    return <group>
        {/* One prop per stretch of bank; whichever the visitor faces is offered. */}
        {SKIP_SPOTS.map(z => <SkipSpot key={z} z={z} scope={scope} active={active} onUse={skip} />)}
        <mesh ref={stone} geometry={geometry} material={material} visible={false} />
        {[0, 1, 2].map(index => <Flare key={index} ref={element => { splashes.current[index] = element }} color="#e8f0ff" size={0.32} />)}
    </group>
}

// ---------------------------------------------------------- stream sound

// The stream's babble as a line, not a point: the sound sits at the bank
// level with the visitor, so it is as loud anywhere along the water.
export function StreamSound({ active }) {
    const emitter = useRef(null)
    useEffect(() => {
        if (!active) return undefined
        const next = createMuseumEmitter('water', [STREAM_X + 0.6, 0.15, -10], 11)
        emitter.current = next
        return () => {
            next.stop()
            if (emitter.current === next) emitter.current = null
        }
    }, [active])
    const tick = useRef(0)
    useFrame(({ camera }) => {
        tick.current = (tick.current + 1) % 6
        const live = emitter.current
        if (tick.current || !live) return
        live.position[2] = THREE.MathUtils.clamp(camera.position.z, -41, 3)
        live.update()
    })
    return null
}
