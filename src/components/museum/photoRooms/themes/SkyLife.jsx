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
// navigation lights, a field of wind-blown snow, a downpour, what falls by the
// season and a loop that plays while a happening is under way.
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
varying float vAlpha; varying float vSeed;
void main() {
    vec3 span = high - low;
    float pace = 0.7 + 0.6 * seed.w;
    vec3 p = seed.xyz * span + wind * time * pace;
    p.x += sin(time * 0.9 + seed.y * 30.0) * 0.4 * gust;
    // Eddies: neighbours swirl together as the wind tumbles over the ground, dipping and lifting in gusts.
    float eddy = time * 1.3 + p.x * 0.35;
    p += vec3(sin(eddy + p.y * 0.8) * 0.55, sin(eddy * 1.3 + p.z * 0.55) * 0.5, cos(eddy + p.y * 0.6) * 0.6) * (0.5 + 0.5 * gust);
    p = low + mod(p, span);
    vec3 edge = min(p - low, high - p);
    vAlpha = smoothstep(0.0, 1.5, edge.x) * smoothstep(0.0, 1.5, edge.z) * smoothstep(0.0, 0.8, edge.y);
    // A weather front: only the side of the room it has reached.
    vAlpha *= smoothstep(front + frontSoft, front - frontSoft, p.x * side);
    vSeed = seed.w;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = size * pixelRatio * (0.6 + 0.8 * fract(seed.w * 13.0)) * (240.0 / max(-mv.z, 0.5));
}`

const DRIFT_FRAGMENT = /* glsl */`
uniform vec3 colour; uniform vec3 colourB; uniform float opacity;
varying float vAlpha; varying float vSeed;
void main() {
    vec2 c = gl_PointCoord - 0.5;
    float a = pow(max(0.0, 1.0 - length(c) * 2.0), 1.6);
    gl_FragColor = vec4(mix(colour, colourB, vSeed), a * vAlpha * opacity);
    #include <colorspace_fragment>
}`

// Weather blowing through a box: `wind` is its velocity (m/s, y < 0 falls).
// `control.level` (0..1) is its strength, `control.front` the x its leading
// edge has reached (a downpour sweeping across; `control.side` -1 sweeps the
// other way, from +x), `control.gust` the sway.
export function DriftField({ control, count, low, high, wind, size = 0.08, color = '#ffffff', colorB = null, additive = false,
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
            uniforms: {
                time: { value: 0 }, low: { value: new THREE.Vector3(...values.slice(0, 3)) }, high: { value: new THREE.Vector3(...values.slice(3, 6)) },
                wind: { value: new THREE.Vector3(...values.slice(6, 9)) }, size: { value: size }, colour: { value: new THREE.Color(color) },
                colourB: { value: new THREE.Color(colorB ?? color) }, opacity: { value: 0 }, front: { value: 1e4 }, frontSoft: { value: frontSoft }, side: { value: 1 }, gust: { value: 1 },
                pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) },
            },
            vertexShader: DRIFT_VERTEX, fragmentShader: DRIFT_FRAGMENT,
            transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        })
    }, [key, size, color, colorB, additive, frontSoft])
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

// ------------------------------------------------------------------- rain

// A downpour: every drop a thin ribbon drawn along the way it is falling, so
// the whole rain leans over together when a gust leans on it, and a third of
// them breaking on the floor in a small crown of water. Drops near `neon`
// ([x, z, colour] twice) carry its light. One draw; `control` as DriftField's.
const RAIN_VERTEX = /* glsl */`
attribute vec4 seed;
uniform vec3 low; uniform vec3 high; uniform vec3 fallen; uniform vec3 velocity; uniform float level; uniform float front; uniform float side; uniform float time;
uniform vec4 neonA; uniform vec4 neonB; uniform vec3 neonColourA; uniform vec3 neonColourB; uniform vec3 colour;
varying vec2 vUv; varying float vAlpha; varying vec3 vColour; varying float vCrown; varying float vToss;
void main() {
    vToss = seed.x * 7.0 + seed.z * 3.0;
    vec3 span = high - low;
    float crown = step(0.68, seed.w);
    float heft = fract(seed.w * 17.3);
    vec3 p;
    vec3 corner;
    vUv = uv; vCrown = crown;
    float shown = step(fract(seed.w * 7.13 + seed.x), level);
    if (crown < 0.5) {
        p = low + mod(seed.xyz * span + fallen * (0.86 + 0.28 * heft), span);
        vec3 along = normalize(velocity);
        vec3 toEye = normalize(cameraPosition - p);
        vec3 across = normalize(cross(along, toEye));
        float far = length(cameraPosition - p);
        // Never thinner than a pixel or so, but fainter instead.
        float wide = max(0.0055 + 0.004 * heft, far * 0.0011);
        corner = across * position.x * 2.0 * wide + along * position.y * (0.55 + 0.75 * heft);
        vAlpha = shown * (0.3 + 0.45 * heft) * smoothstep(0.5, 1.6, far) * mix(1.0, 0.5, smoothstep(6.0, 26.0, far));
    } else {
        // Where one lands, and lands again somewhere else.
        float beat = time * (2.4 + heft) + seed.y * 31.0;
        float age = fract(beat);
        vec2 at = fract(seed.xz + floor(beat) * vec2(0.618, 0.367));
        p = vec3(low.x + at.x * span.x, low.y + 0.012, low.z + at.y * span.z);
        vec3 toEye = cameraPosition - p; toEye.y = 0.0; toEye = normalize(toEye);
        vec3 across = vec3(toEye.z, 0.0, -toEye.x);
        corner = across * position.x * (0.13 + 0.08 * heft) + vec3(0.0, (position.y + 0.5) * (0.11 + 0.08 * heft), 0.0);
        vCrown = 1.0 + age;
        vAlpha = shown * (1.0 - age * age) * 1.1 * smoothstep(20.0, 8.0, length(cameraPosition - p));
    }
    vAlpha *= smoothstep(0.0, 3.0, front - p.x * side);
    vColour = colour + neonColourA * exp(-dot(p.xz - neonA.xy, p.xz - neonA.xy) * 0.02) + neonColourB * exp(-dot(p.xz - neonB.xy, p.xz - neonB.xy) * 0.02);
    gl_Position = projectionMatrix * viewMatrix * vec4(p + corner, 1.0);
}`
const RAIN_FRAGMENT = /* glsl */`
varying vec2 vUv; varying float vAlpha; varying vec3 vColour; varying float vCrown; varying float vToss;
void main() {
    vec2 c = vUv * 2.0 - 1.0;
    // A bright head and a long thinning tail; or a crown: beads thrown up and out, falling back.
    float drop = (1.0 - c.x * c.x) * smoothstep(1.0, -0.75, c.y) * smoothstep(-1.0, -0.86, c.y);
    float crown = 0.0;
    float age = vCrown - 1.0;
    if (vCrown > 0.5) for (int i = 0; i < 5; i++) {
        // Each bead thrown its own way, its own height.
        float toss = fract(sin(vToss * 12.9898 + float(i) * 78.233) * 43758.5453);
        float k = (float(i) - 2.0) * 0.42 + (toss - 0.5) * 0.5;
        vec2 bead = vec2(k * (0.15 + 0.8 * age), 0.05 + (1.2 + 2.4 * fract(toss * 7.7)) * age * (1.0 - age));
        crown += smoothstep(0.05 + 0.07 * toss, 0.02, length(vec2(c.x, vUv.y * 1.2) - bead)) * 0.8;
    }
    float a = (vCrown > 0.5 ? min(1.0, crown) : drop) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColour, a);
    #include <colorspace_fragment>
}`
export function Rainfall({ control, count, low, high, wind = [2.4, -17, 0.8], color = '#b4c6e2', opacity = 1, neon, seed = 72 }) {
    const { geometry, material } = useMemo(() => {
        const random = seeded(seed)
        const plane = new THREE.PlaneGeometry(1, 1)
        const drops = new THREE.InstancedBufferGeometry()
        drops.index = plane.index
        drops.setAttribute('position', plane.getAttribute('position'))
        drops.setAttribute('uv', plane.getAttribute('uv'))
        drops.setAttribute('seed', new THREE.InstancedBufferAttribute(new Float32Array(count * 4).map(() => random()), 4))
        drops.instanceCount = count
        const [[ax, az, first], [bx, bz, second]] = neon
        return { geometry: drops, material: new THREE.ShaderMaterial({
            uniforms: { low: { value: new THREE.Vector3(...low) }, high: { value: new THREE.Vector3(...high) }, fallen: { value: new THREE.Vector3() }, velocity: { value: new THREE.Vector3(...wind) },
                level: { value: 0 }, front: { value: 1e4 }, side: { value: 1 }, time: { value: 0 }, colour: { value: new THREE.Color(color) },
                neonA: { value: new THREE.Vector4(ax, az, 0, 0) }, neonB: { value: new THREE.Vector4(bx, bz, 0, 0) }, neonColourA: { value: new THREE.Color(first) }, neonColourB: { value: new THREE.Color(second) } },
            vertexShader: RAIN_VERTEX, fragmentShader: RAIN_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
        }) }
        // Built once per mount: a room's rain never changes its numbers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const mesh = useRef(null)
    useFrame(({ clock }, delta) => {
        const { uniforms } = material
        const level = control.level ?? 0
        if (mesh.current) mesh.current.visible = level > 0.002
        if (level <= 0.002) return
        const t = clock.elapsedTime
        // Gusts: the wind leans on it, eases, and leans again, never quite in time. (How far it has
        // fallen is added up, so a change of wind bends the rain and never makes it jump.)
        const gust = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 0.7)) + 0.55 * Math.max(0, Math.sin(t * 0.43 + 1.3)) ** 3 + 0.12 * Math.sin(t * 2.9)
        uniforms.velocity.value.set(wind[0] * gust * (control.side ?? 1), wind[1], wind[2] * gust)
        uniforms.fallen.value.addScaledVector(uniforms.velocity.value, Math.min(delta, 0.1))
        uniforms.time.value = t
        uniforms.level.value = level * opacity
        uniforms.front.value = control.front ?? 1e4
        uniforms.side.value = control.side ?? 1
    })
    return <mesh ref={mesh} name="rain" geometry={geometry} material={material} frustumCulled={false} renderOrder={5} visible={false} />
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
        {season.snow && <Particles kind="snow" wind={1.4} count={count * 4} low={low} high={high} size={0.17} speed={0.42} additive={false} color="#eef4ff" opacity={0.85} seed={seed} />}
    </group>
}
