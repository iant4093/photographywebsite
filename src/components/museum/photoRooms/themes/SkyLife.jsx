/* eslint-disable react-hooks/immutability -- Fliers, drifting weather and their glows move in place every frame. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Particles, seeded } from '../kit'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { prefersReducedMotion, swell, useGlowMaterial } from './roomLife'
import { FallingLeaves } from './ForestAir'
import { createAir } from './forestFoliage'

// Parts the living rooms share: an aircraft crossing the sky with its
// navigation lights, a field of wind-blown weather (a flurry, a downpour,
// autumn leaves) and a loop that plays while a happening is under way.
// Everything is built once and drawn from the start (hidden or transparent
// while idle), so the room's warm-up compiles it with everything else.

// ------------------------------------------------------------------ fliers

const FLASH = (t, period, offset = 0) => {
    const phase = ((t + offset) % period + period) % period
    return phase < 0.06 ? 1 : 0
}

// An aircraft crossing the sky over a happening, along one of `paths`
// ([from, to] in room coordinates, picked by the occurrence), its body a dark silhouette (seen by day), with red and green
// wingtip lights, a white strobe and a red beacon. `kind` 'helicopter' adds
// a searchlight that sweeps `ground` ([x, z] centre, radius) and hovers.
// `state` is the happening's; `daylight` (optional) shows the body by day.
export function SkyFlyer({ state, paths, size = 1, kind = 'plane', daylight = null, reduced = false }) {
    const group = useRef(null)
    const materials = {
        red: useGlowMaterial('#ff3a2a', 1.4),
        green: useGlowMaterial('#3aff7a', 1.4),
        white: useGlowMaterial('#ffffff', 1.4),
        beacon: useGlowMaterial('#ff2a1a', 1.2),
    }
    const body = useMemo(() => new THREE.MeshBasicMaterial({ color: '#1b1d22', transparent: true, opacity: 0, fog: false, depthWrite: false }), [])
    useEffect(() => () => body.dispose(), [body])
    const parts = useMemo(() => {
        const fuselage = new THREE.CapsuleGeometry(0.45, 5.6, 4, 8).rotateX(Math.PI / 2)
        const wings = kind === 'plane' ? new THREE.BoxGeometry(9, 0.12, 1.4) : new THREE.BoxGeometry(8, 0.04, 0.3)
        // The craft flies toward +z: its tail is astern, at -z.
        const tail = kind === 'plane' ? new THREE.BoxGeometry(3, 0.1, 0.8).translate(0, 0, -2.7) : new THREE.BoxGeometry(0.2, 0.2, 4).translate(0, 0.2, -3)
        return { fuselage, wings, tail }
    }, [kind])
    useEffect(() => () => Object.values(parts).forEach(geometry => geometry.dispose()), [parts])
    const rotor = useRef(null)
    useFrame(({ clock }) => {
        const target = group.current
        if (!target) return
        if (!state.live) {
            if (target.visible) target.visible = false
            return
        }
        target.visible = true
        const [from, to] = paths[Math.floor(state.roll * paths.length) % paths.length]
        const heading = Math.atan2(to[0] - from[0], to[2] - from[2])
        const p = state.progress
        // A helicopter slows over the middle of its pass, to look about.
        const travel = kind === 'helicopter' ? p + Math.sin(p * Math.PI * 2) * -0.12 : p
        target.position.set(from[0] + (to[0] - from[0]) * travel, from[1] + (to[1] - from[1]) * travel, from[2] + (to[2] - from[2]) * travel)
        target.rotation.set(0, heading, kind === 'helicopter' ? 0 : Math.sin(p * 3) * 0.04)
        const fade = swell(p, 0.06, 0.06)
        const t = clock.elapsedTime
        materials.red.opacity = 0.9 * fade
        materials.green.opacity = 0.9 * fade
        materials.white.opacity = (reduced ? 0.4 : Math.max(FLASH(t, 1.3), FLASH(t, 1.3, -0.18))) * fade
        materials.beacon.opacity = (reduced ? 0.6 : 0.25 + 0.75 * Math.max(0, Math.sin(t * 6.3))) * fade
        body.opacity = (daylight ? 0.35 + 0.55 * Math.min(1, daylight.strength * 1.5) : 0.6) * fade
        if (rotor.current) rotor.current.rotation.y = t * 30
    })
    return <group ref={group} visible={false} scale={size}>
        <mesh geometry={parts.fuselage} material={body} renderOrder={-3} />
        {kind === 'plane' ? <mesh geometry={parts.wings} material={body} renderOrder={-3} />
            : <mesh ref={rotor} geometry={parts.wings} material={body} position={[0, 0.8, 0]} renderOrder={-3} />}
        <mesh geometry={parts.tail} material={body} renderOrder={-3} />
        {/* Port red on the left wingtip, starboard green on the right. */}
        <sprite material={materials.red} position={[kind === 'plane' ? 4.5 : 0.6, 0, 0]} scale={[2.6, 2.6, 1]} renderOrder={4} />
        <sprite material={materials.green} position={[kind === 'plane' ? -4.5 : -0.6, 0, 0]} scale={[2.6, 2.6, 1]} renderOrder={4} />
        <sprite material={materials.white} position={[0, 0.2, kind === 'plane' ? -3.2 : -5]} scale={[4.2, 4.2, 1]} renderOrder={4} />
        <sprite material={materials.beacon} position={[0, -0.6, 0]} scale={[3, 3, 1]} renderOrder={4} />
    </group>
}

// ------------------------------------------------------------------ weather

const DRIFT_VERTEX = /* glsl */`
attribute vec4 seed;
uniform float time; uniform vec3 low; uniform vec3 high; uniform vec3 wind; uniform float size; uniform float pixelRatio;
uniform float front; uniform float frontSoft; uniform float side; uniform float gust;
varying float vAlpha; varying float vSeed; varying float vSpin;
void main() {
    vec3 span = high - low;
    float pace = 0.7 + 0.6 * seed.w;
    vec3 p = seed.xyz * span + wind * time * pace;
    #if defined(FLUTTER)
        p.x += sin(time * (1.1 + seed.w) + seed.y * 40.0) * 0.8 * gust;
        p.y += sin(time * (1.7 + seed.x) + seed.z * 30.0) * 0.35;
    #else
        p.x += sin(time * 0.9 + seed.y * 30.0) * 0.4 * gust;
    #endif
    p = low + mod(p, span);
    vec3 edge = min(p - low, high - p);
    vAlpha = smoothstep(0.0, 1.5, edge.x) * smoothstep(0.0, 1.5, edge.z) * smoothstep(0.0, 0.8, edge.y);
    // A weather front: only the side of the room it has reached.
    vAlpha *= smoothstep(front + frontSoft, front - frontSoft, p.x * side);
    vSeed = seed.w;
    vSpin = time * (1.5 + 2.0 * seed.x) + seed.z * 20.0;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = size * pixelRatio * (0.6 + 0.8 * fract(seed.w * 13.0)) * (240.0 / max(-mv.z, 0.5));
}`

const DRIFT_FRAGMENT = /* glsl */`
uniform vec3 colour; uniform vec3 colourB; uniform float opacity;
varying float vAlpha; varying float vSeed; varying float vSpin;
void main() {
    vec2 c = gl_PointCoord - 0.5;
    #if defined(SHAPE_STREAK)
        float a = smoothstep(0.07, 0.0, abs(c.x)) * smoothstep(0.5, 0.05, abs(c.y));
    #elif defined(SHAPE_LEAF)
        float s = sin(vSpin); float k = cos(vSpin);
        vec2 q = vec2(k * c.x - s * c.y, s * c.x + k * c.y);
        q.x *= 1.0 + 1.2 * abs(sin(vSpin * 0.7));
        float a = smoothstep(0.3, 0.2, length(q * vec2(1.0, 1.9)));
    #else
        float a = pow(max(0.0, 1.0 - length(c) * 2.0), 1.6);
    #endif
    gl_FragColor = vec4(mix(colour, colourB, vSeed), a * vAlpha * opacity);
    #include <colorspace_fragment>
}`

const SHAPES = { dot: {}, streak: { SHAPE_STREAK: '' }, leaf: { SHAPE_LEAF: '', FLUTTER: '' } }

// Weather blowing through a box: `wind` is its velocity (m/s, y < 0 falls).
// `control.level` (0..1) is its strength, `control.front` the x its leading
// edge has reached (a downpour sweeping across; `control.side` -1 sweeps the
// other way, from +x), `control.gust` the sway.
export function DriftField({ control, count, low, high, wind, size = 0.08, color = '#ffffff', colorB = null, shape = 'dot', additive = false,
    opacity = 1, seed = 5, frontSoft = 3 }) {
    const geometry = useMemo(() => {
        const random = seeded(seed)
        const seeds = new Float32Array(count * 4)
        for (let index = 0; index < seeds.length; index += 1) seeds[index] = random()
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        result.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
        return result
    }, [count, seed])
    const key = [...low, ...high, ...wind].join(',')
    const material = useMemo(() => {
        const values = key.split(',').map(Number)
        return new THREE.ShaderMaterial({
            defines: SHAPES[shape] ?? {},
            uniforms: {
                time: { value: 0 }, low: { value: new THREE.Vector3(...values.slice(0, 3)) }, high: { value: new THREE.Vector3(...values.slice(3, 6)) },
                wind: { value: new THREE.Vector3(...values.slice(6, 9)) }, size: { value: size }, colour: { value: new THREE.Color(color) },
                colourB: { value: new THREE.Color(colorB ?? color) }, opacity: { value: 0 }, front: { value: 1e4 }, frontSoft: { value: frontSoft }, side: { value: 1 }, gust: { value: 1 },
                pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) },
            },
            vertexShader: DRIFT_VERTEX, fragmentShader: DRIFT_FRAGMENT,
            transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        })
    }, [key, shape, size, color, colorB, additive, frontSoft])
    useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const points = useRef(null)
    useFrame(({ clock }) => {
        const level = control.level ?? 0
        if (points.current) points.current.visible = level > 0.002
        if (level <= 0.002) return
        material.uniforms.time.value = clock.elapsedTime
        material.uniforms.opacity.value = opacity * level
        material.uniforms.front.value = control.front ?? 1e4
        material.uniforms.gust.value = control.gust ?? 1
        material.uniforms.side.value = control.side ?? 1
    })
    return <points ref={points} geometry={geometry} material={material} frustumCulled={false} renderOrder={5} visible={false} />
}

// ------------------------------------------------------------------- sound

// A loop at `position` while `control.on` is set (a downpour, a gust).
export function HappeningLoop({ control, kind, position, reach = 30, visible }) {
    const [on, setOn] = useState(false)
    useFrame(() => {
        const wanted = Boolean(control.on)
        if (wanted !== on) setOn(wanted)
    })
    useMuseumSoundEmitter(kind, position, { reach, active: visible && on })
    return null
}

// ------------------------------------------------------------------ what the year lets fall

// Leaves, blossom or snow on the air over an open-air room at night: they tumble down the wind and lie where they land
// for a while. `level` (0 to 1) is asked each frame how much light there is to see them by.
const FALLS = { autumn: ['maple', '#f0861e', '#d8361a', 0.13], spring: ['petal', '#ffc0d6', '#fff0f5', 0.085] }
export function SeasonFall({ season, low, high, count, wind = 1, carry = 1.6, level, seed = 77 }) {
    const holder = useRef(null)
    const air = useMemo(() => createAir([-8, 12, -10]), [])
    const calm = useMemo(() => prefersReducedMotion(), [])
    const tones = useRef(null)
    const fall = FALLS[season.season]
    useFrame(({ clock }) => {
        const t = clock.elapsedTime
        air.time.value = t
        air.wind.value.w = wind * (calm ? 0.25 : 1 + 0.45 * Math.sin(t * 0.23) + 0.25 * Math.sin(t * 0.61 + 1))
        const uniforms = holder.current?.children[0]?.material?.uniforms
        if (!uniforms) return
        const light = level()
        if (uniforms.colour?.value && uniforms.colourB?.value) {
            tones.current ??= [uniforms.colour.value.clone(), uniforms.colourB.value.clone()]
            uniforms.colour.value.copy(tones.current[0]).multiplyScalar(light)
            uniforms.colourB.value.copy(tones.current[1]).multiplyScalar(light)
        }
    })
    return <group ref={holder}>
        {fall && <FallingLeaves air={air} shape={fall[0]} count={count} low={low} high={high} size={fall[3]} fall={season.leaves ? 0.8 : 0.5} rest={11} carry={carry} color={fall[1]} colorB={fall[2]} seed={seed} />}
        {season.snow && <Particles kind="snow" count={count * 4} low={low} high={high} size={0.17} speed={0.42} additive={false} color="#eef4ff" opacity={0.85} seed={seed} />}
    </group>
}
