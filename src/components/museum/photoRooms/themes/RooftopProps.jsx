/* eslint-disable react-hooks/immutability -- The breaker, splashes and spray animate their three.js objects and uniforms in place. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { glowTexture, seeded, signTexture } from '../kit'
import { useMuseumProp } from '../../useMuseumProp'
import { playMuseumSound } from '../../museumSound'
import { fireMuseumFlash } from '../../museumEffects'
import { POWER, POWER_SECONDS, mainsLive, neonLevel, seconds, usePowered } from './RooftopPower'

// Things to do on the Neon Rooftop: flip the breaker by the hut door (the
// roof's neon goes out sign by sign and stutters back), stomp in a puddle,
// and kick an HVAC unit's fan (in RooftopTheme.jsx, with the spray here).
//
// No three.js lights: neon dims through its own materials, flashes are
// additive sprites sharing the room's glow program, and the splash and spray
// shaders are drawn from the start (discarding while idle) so the room's
// warm-up compiles them with everything else.

// A glow sprite (as kit's Glow) on the breaker's circuit.
export function PoweredGlow({ grid, order, position, color = '#ffffff', size = 1, opacity = 1, softness = 1.6 }) {
    const material = useMemo(() => new THREE.SpriteMaterial({ map: glowTexture(softness), color, transparent: true, opacity, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false, fog: false }), [color, opacity, softness])
    useLayoutEffect(() => () => material.dispose(), [material])
    usePowered(grid, order, level => { material.opacity = opacity * level })
    return <sprite material={material} position={position} scale={[size, size, 1]} renderOrder={4} />
}

// Many small halos (bulbs, lamps) in one draw; with a `grid`, on the breaker's circuit.
export function GlowPoints({ items, size = 0.6, opacity = 1, grid = null, order = 0 }) {
    const geometry = useMemo(() => {
        const positions = new Float32Array(items.length * 3)
        const colours = new Float32Array(items.length * 3)
        const colour = new THREE.Color()
        items.forEach((item, index) => {
            positions.set(item.position, index * 3)
            colour.set(item.color ?? '#ffffff').toArray(colours, index * 3)
        })
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        result.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        return result
    }, [items])
    const material = useMemo(() => new THREE.PointsMaterial({ size, map: glowTexture(1.4), vertexColors: true, transparent: true, opacity,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true }), [size, opacity])
    useLayoutEffect(() => () => geometry.dispose(), [geometry])
    usePowered(grid, order, level => { material.opacity = opacity * level })
    return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />
}

// ----------------------------------------------------------------- breaker

const breakerLabel = () => signTexture('roof-breaker-label', 256, 128, (context, width, height) => {
    context.fillStyle = '#f2c230'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#16140f'
    context.fillRect(8, 8, width - 16, 6)
    context.fillRect(8, height - 14, width - 16, 6)
    // A lightning bolt and what it switches.
    context.beginPath()
    context.moveTo(52, 22); context.lineTo(30, 70); context.lineTo(48, 70); context.lineTo(36, 108); context.lineTo(74, 54); context.lineTo(54, 54); context.lineTo(68, 22)
    context.fill()
    context.font = 'bold 34px "Trebuchet MS", sans-serif'
    context.textBaseline = 'middle'
    context.fillText('ROOF', 92, 46)
    context.fillText('NEON', 92, 86)
})

// The breaker box on the hut wall, and the circuit it drives: every frame
// while it cycles it tells each powered part how lit to be, and keeps
// `grid.live` (the fans and the hum) up to date.
export function Breaker({ grid, position, rotationY, world, scope, active }) {
    const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#5d6268', metalness: 0.7, roughness: 0.42 }), [])
    const knob = useMemo(() => new THREE.MeshStandardMaterial({ color: '#c8261c', roughness: 0.35 }), [])
    const lamp = useMemo(() => new THREE.MeshBasicMaterial({ color: '#45ff74', toneMapped: false }), [])
    const halo = useMemo(() => new THREE.SpriteMaterial({ map: glowTexture(1.6), color: '#45ff74', transparent: true, opacity: 0.7, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false, fog: false }), [])
    useLayoutEffect(() => () => { steel.dispose(); knob.dispose(); lamp.dispose(); halo.dispose() }, [steel, knob, lamp, halo])
    const lever = useRef(null)
    const last = useRef(Infinity)
    // Just in front of the lever's slot, out from the wall (the box faces +x).
    const spark = useMemo(() => [world[0] + 0.12, world[1] - 0.08, world[2]], [world])
    useMuseumProp({
        id: 'rooftop-breaker', scope, active, radius: 0.35, position: world,
        label: 'Flip the breaker',
        onUse: () => {
            // A press mid-cycle is ignored: the power is already on its way back.
            if (seconds() - grid.flipped < POWER_SECONDS) return false
            grid.flipped = seconds()
            grid.settled = false
            last.current = 0
            playMuseumSound('click', { at: world })
            playMuseumSound('power-down', { at: world, volume: 0.8 })
            // A blue-white spark as the contacts part.
            fireMuseumFlash(spark, { size: 0.9, color: '#bfe2ff' })
        },
    })
    const red = useMemo(() => new THREE.Color('#ff3a24'), [])
    const green = useMemo(() => new THREE.Color('#45ff74'), [])
    useFrame(() => {
        const t = seconds() - grid.flipped
        const running = t >= 0 && t < POWER_SECONDS
        if (!running && grid.settled) return
        grid.settled = !running
        // The lever drops at once and goes back up just before the power does.
        const throwBack = POWER.restore - 0.2
        if (last.current < throwBack && t >= throwBack) {
            playMuseumSound('click', { at: world })
            fireMuseumFlash(spark, { size: 0.7, color: '#bfe2ff' })
        }
        if (last.current < POWER.restore && t >= POWER.restore) playMuseumSound('power-up', { at: world, volume: 0.8 })
        last.current = t
        const down = running ? Math.min(1, t / 0.08) * Math.min(1, Math.max(0, (throwBack + 0.1 - t) / 0.1)) : 0
        if (lever.current) lever.current.rotation.x = -0.75 + 1.5 * down
        grid.live = running ? mainsLive(t) : true
        lamp.color.copy(grid.live ? green : red)
        halo.color.copy(lamp.color)
        for (const channel of grid.channels) channel.apply(running ? neonLevel(channel.order, t) : 1)
    })
    return <group position={position} rotation={[0, rotationY, 0]}>
        <mesh material={steel} position={[0, 0, 0.06]}><boxGeometry args={[0.46, 0.62, 0.12]} /></mesh>
        <mesh position={[0, 0.17, 0.122]}><planeGeometry args={[0.3, 0.15]} /><meshStandardMaterial map={breakerLabel()} roughness={0.6} /></mesh>
        <mesh position={[0, -0.08, 0.125]}><boxGeometry args={[0.07, 0.24, 0.01]} /><meshStandardMaterial color="#17181a" roughness={0.8} /></mesh>
        {/* The handle swings about a pivot in the slot: up is on. */}
        <group ref={lever} position={[0, -0.08, 0.13]} rotation={[-0.75, 0, 0]}>
            <mesh material={steel} position={[0, 0, 0.09]}><boxGeometry args={[0.035, 0.035, 0.18]} /></mesh>
            <mesh material={knob} position={[0, 0, 0.19]}><sphereGeometry args={[0.032, 12, 8]} /></mesh>
        </group>
        <mesh material={lamp} position={[0.16, -0.23, 0.125]}><sphereGeometry args={[0.018, 10, 8]} /></mesh>
        <sprite material={halo} position={[0.16, -0.23, 0.16]} scale={[0.22, 0.22, 1]} renderOrder={4} />
    </group>
}

// ----------------------------------------------------------- spray, rings

const SPRAY_VERTEX = /* glsl */`
uniform float age; uniform float spread; uniform float lift; uniform float size; uniform float scale; uniform float floorY;
attribute vec3 seed; varying float vFade;
void main() {
    float t = age - seed.z * 0.08;
    float angle = seed.x * 6.2831853;
    vec3 velocity = vec3(cos(angle), 0.0, sin(angle)) * spread * (0.35 + 0.65 * seed.y) + vec3(0.0, lift * (0.45 + 0.55 * fract(seed.y * 7.31)), 0.0);
    vec3 p = position + velocity * t - vec3(0.0, 4.9 * t * t, 0.0);
    vFade = 1.0 - clamp(t / 0.95, 0.0, 1.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = size * scale / -mv.z;
    // Not thrown yet, landed or done: nothing to draw.
    if (t < 0.0 || t > 0.95 || p.y < floorY) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; }
}`
const SPRAY_FRAGMENT = /* glsl */`
uniform vec3 colour; varying float vFade;
void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    gl_FragColor = vec4(colour, (1.0 - d * d) * vFade * 0.85);
}`

// Droplets thrown from a point (a stomped puddle, a kicked fan) and falling
// back to the roof. `startRef.current` is when; the owner places the group.
export function Spray({ startRef, count = 36, radius = 0.2, spread = 1, lift = 2.4, size = 0.04, floorY = 0, color = '#cfe0ff', seed = 1 }) {
    const geometry = useMemo(() => {
        const random = seeded(seed)
        const positions = new Float32Array(count * 3)
        const seeds = new Float32Array(count * 3)
        for (let index = 0; index < count; index += 1) {
            const angle = random() * Math.PI * 2
            const r = radius * Math.sqrt(random())
            positions.set([Math.cos(angle) * r, 0, Math.sin(angle) * r], index * 3)
            seeds.set([angle / (Math.PI * 2), random(), random()], index * 3)
        }
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        result.setAttribute('seed', new THREE.BufferAttribute(seeds, 3))
        return result
    }, [count, radius, seed])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { age: { value: 99 }, spread: { value: spread }, lift: { value: lift }, size: { value: size }, scale: { value: 400 },
            floorY: { value: floorY }, colour: { value: new THREE.Color(color) } },
        vertexShader: SPRAY_VERTEX, fragmentShader: SPRAY_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    }), [spread, lift, size, floorY, color])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    useFrame(({ gl }) => {
        material.uniforms.age.value = Math.min(99, seconds() - startRef.current)
        material.uniforms.scale.value = gl.domElement.height / 2
    })
    return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
}

const RINGS_FRAGMENT = /* glsl */`
uniform float age; varying vec2 vUv;
void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (age > 1.6 || r > 1.0) discard;
    // Thin rings racing out, each a little slower and fainter than the last.
    float total = 0.0;
    for (int k = 0; k < 4; k++) {
        float t = age - float(k) * 0.11;
        if (t < 0.0) continue;
        float radius = 0.05 + t * (0.95 - float(k) * 0.12);
        total += smoothstep(0.035, 0.0, abs(r - radius)) * max(0.0, 1.0 - t / 1.2) * (1.0 - float(k) * 0.18);
    }
    // The neon the puddle mirrors, thrown about for a moment.
    float flash = max(0.0, 1.0 - age / 0.35);
    vec3 colour = vec3(0.8, 0.86, 1.0) * total * 0.65 + vec3(1.0, 0.42, 0.78) * flash * flash * smoothstep(1.0, 0.1, r) * 0.5;
    gl_FragColor = vec4(colour * smoothstep(1.0, 0.75, r), 1.0);
}`

const STOMP_LABEL = 'Stomp in the puddle'

// Every puddle can be stomped in: rings race out across it, water jumps up
// and the neon it mirrors flashes. One splash at a time, moved to the
// puddle that was stomped.
export function PuddleSplash({ puddles, scope, active }) {
    const group = useRef(null)
    const rings = useRef(null)
    const started = useRef(-Infinity)
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { age: { value: 99 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: RINGS_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -10,
    }), [])
    useLayoutEffect(() => () => material.dispose(), [material])
    const stomp = puddle => {
        if (seconds() - started.current < 0.45) return false
        started.current = seconds()
        group.current?.position.set(puddle.x, 0, puddle.z)
        group.current?.rotation.set(0, puddle.angle, 0)
        rings.current?.scale.set(puddle.rx * 1.8, puddle.rz * 1.8, 1)
        playMuseumSound('splash', { at: [puddle.x, 0.1, puddle.z] })
    }
    useFrame(() => { material.uniforms.age.value = Math.min(99, seconds() - started.current) })
    const first = puddles[0]
    return <group ref={group} position={[first.x, 0, first.z]}>
        {puddles.map((puddle, index) => <PuddleProp key={index} index={index} puddle={puddle} scope={scope} active={active} onStomp={stomp} />)}
        <mesh ref={rings} material={material} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[first.rx * 1.8, first.rz * 1.8, 1]} renderOrder={4}>
            <planeGeometry args={[1, 1]} />
        </mesh>
        <Spray startRef={started} count={56} radius={0.25} spread={1.0} lift={2.8} size={0.065} floorY={-0.02} seed={23} />
    </group>
}

function PuddleProp({ index, puddle, scope, active, onStomp }) {
    useMuseumProp({
        id: `rooftop-puddle-${index}`, scope, active, radius: Math.min(1.1, (puddle.rx + puddle.rz) / 3), position: [puddle.x, 0.05, puddle.z],
        label: STOMP_LABEL,
        onUse: () => onStomp(puddle),
    })
    return null
}
