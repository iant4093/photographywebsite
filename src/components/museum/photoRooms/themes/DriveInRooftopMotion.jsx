/* eslint-disable react-hooks/immutability -- Wind, neon, moths and reflections animate their uniforms in place every frame. */
import { useLayoutEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { GLSL_NOISE, seeded } from '../kit'
import { NEON_GLSL, neonGeometry } from './DriveInRooftopNeon'
import { prefersReducedMotion } from './roomLife'
import { ROOM_GUST, roomWindUniform } from './roomWind'

// What moves in both the Starlight Drive-In and the Neon Rooftop: strings of
// bulbs and bunting swinging in the wind, neon tubes that hum and stutter,
// moths about a lamp, and wet ground that mirrors the screen. All unlit
// shaders that move their own vertices: nothing is written per frame but a clock.

// ------------------------------------------------------------ light strings

// A strand swings as a pendulum about the line between its ends, in gusts
// that travel; each bulb hangs from it with a swing of its own, and pennants
// flap. `swing`: how far below that line, the strand's phase, and the way
// across it (x, z); `hang`: how far below the wire, and a phase.
const SWAY = /* glsl */`
${ROOM_GUST}
attribute vec4 swing; attribute vec3 hang;
uniform float time; uniform float wind;
vec3 swayed(vec3 p) {
    float gust = 0.16 + 0.95 * roomGust(p.xz, museumAmbientTime);
    float angle = wind * gust * (0.2 + 0.24 * sin(time * 1.55 + swing.y) + 0.07 * sin(time * 3.7 + swing.y * 2.3 + swing.x * 6.0));
    p.xz += swing.zw * sin(angle) * swing.x;
    p.y += (1.0 - cos(angle)) * swing.x;
    float own = angle * 0.8 + wind * gust * (0.3 * sin(time * 3.1 + hang.y) + 0.14 * sin(time * 5.3 + hang.y * 1.7));
    // Cloth ripples down its length.
    own += hang.z * wind * (0.3 * gust + (0.16 + 0.3 * gust) * sin(time * 6.5 + hang.y - hang.x * 9.0));
    p.xz += swing.zw * sin(own) * hang.x;
    p.y += (1.0 - cos(own)) * hang.x;
    return p;
}`

const catenary = (a, b, sag, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * sag, a[2] + (b[2] - a[2]) * t]

// `strands`: { from, to, sag, bulbs (count), colours, flags (count), size }.
function stringGeometry(strands) {
    const random = seeded(13)
    const mesh = { position: [], normal: [], color: [], swing: [], hang: [], index: [] }
    const points = { position: [], color: [], swing: [], hang: [] }
    const tint = new THREE.Color()
    const dark = [0.012, 0.011, 0.01]
    const vertex = (into, position, colour, swing, hang, normal) => {
        into.position.push(...position)
        into.color.push(...colour)
        into.swing.push(...swing)
        into.hang.push(...hang)
        if (normal) into.normal.push(...normal)
        return into.position.length / 3 - 1
    }
    // Small bulbs a long way up need fewer corners.
    const balls = [new THREE.SphereGeometry(1, 9, 6), new THREE.SphereGeometry(1, 6, 4)]
    strands.forEach(({ from, to, sag, bulbs = 0, colours = ['#ffd9a0'], flags = 0, size = 0.05 }) => {
        const bulb = balls[size < 0.04 ? 1 : 0]
        const [ballAt, ballOut] = [bulb.getAttribute('position'), bulb.getAttribute('normal')]
        const phase = random() * 40
        const run = Math.hypot(to[0] - from[0], to[2] - from[2]) || 1
        const across = [-(to[2] - from[2]) / run, (to[0] - from[0]) / run]
        const swingAt = t => [Math.sin(Math.PI * t) * sag, phase, ...across]
        // The wire: a thin three-sided tube.
        const steps = Math.max(8, Math.round(run / 0.45))
        let before = null
        for (let step = 0; step <= steps; step += 1) {
            const t = step / steps
            const [x, y, z] = catenary(from, to, sag, t)
            const ring = [0, 1, 2].map(side => {
                const angle = side / 3 * Math.PI * 2
                const out = [across[0] * Math.cos(angle), Math.sin(angle), across[1] * Math.cos(angle)]
                return vertex(mesh, [x + out[0] * 0.009, y + out[1] * 0.009, z + out[2] * 0.009], [...dark, 0], swingAt(t), [0, 0, 0], out)
            })
            if (before) for (let side = 0; side < 3; side += 1) {
                const next = (side + 1) % 3
                mesh.index.push(before[side], before[next], ring[side], before[next], ring[next], ring[side])
            }
            before = ring
        }
        for (let at = 0; at < bulbs; at += 1) {
            const t = (at + 0.5) / bulbs
            const [x, y, z] = catenary(from, to, sag, t)
            const own = random() * 40
            tint.set(colours[at % colours.length])
            // A socket, then the bulb: a drop of glass, bright all through.
            const socket = [0, 1].map(level => Array.from({ length: 5 }, (_, side) => {
                const angle = side / 5 * Math.PI * 2
                const r = size * (level ? 0.42 : 0.3)
                return vertex(mesh, [x + Math.cos(angle) * r, y - level * size * 1.1, z + Math.sin(angle) * r], [0.03, 0.028, 0.025, 0], swingAt(t), [level * size * 1.1, own, 0], [Math.cos(angle), 0, Math.sin(angle)])
            }))
            for (let side = 0; side < 5; side += 1) {
                const next = (side + 1) % 5
                mesh.index.push(socket[0][side], socket[0][next], socket[1][side], socket[0][next], socket[1][next], socket[1][side])
            }
            const first = mesh.position.length / 3
            const drop = size * 2.1
            for (let corner = 0; corner < ballAt.count; corner += 1) {
                const [bx, by, bz] = [ballAt.getX(corner), ballAt.getY(corner), ballAt.getZ(corner)]
                const taper = 1 - 0.28 * Math.max(0, by)
                vertex(mesh, [x + bx * size * taper, y - drop + by * size * 1.35, z + bz * size * taper], [tint.r, tint.g, tint.b, 1], swingAt(t), [drop - by * size, own, 0],
                    [ballOut.getX(corner), ballOut.getY(corner), ballOut.getZ(corner)])
            }
            for (let corner = 0; corner < bulb.index.count; corner += 1) mesh.index.push(first + bulb.index.getX(corner))
            vertex(points, [x, y - drop, z], [tint.r, tint.g, tint.b, size], swingAt(t), [drop, own, 0])
        }
        for (let at = 0; at < flags; at += 1) {
            // (No pennant right at either end, where the line is tied off.)
            const t = (at + 1) / (flags + 1)
            const wide = 0.17 / run
            const own = random() * 40
            tint.set(['#d8322c', '#f3efe4', '#2f6fbf', '#f2c230', '#2f9c95'][at % 5])
            const colour = [tint.r, tint.g, tint.b, 0.5]
            const rows = 4
            let above = null
            for (let row = 0; row <= rows; row += 1) {
                const v = row / rows
                const pair = [-1, 1].map(side => {
                    const [x, y, z] = catenary(from, to, sag, t + side * wide * (1 - v))
                    return vertex(mesh, [x, y - v * 0.36, z], colour, swingAt(t), [v * 0.36, own, 1], [across[0], 0, across[1]])
                })
                if (above) mesh.index.push(above[0], pair[0], above[1], above[1], pair[0], pair[1])
                above = pair
            }
        }
    })
    balls.forEach(ball => ball.dispose())
    const build = (from, sizes) => {
        const geometry = new THREE.BufferGeometry()
        for (const [name, size] of sizes) geometry.setAttribute(name, new THREE.Float32BufferAttribute(from[name], size))
        return geometry
    }
    const strings = build(mesh, [['position', 3], ['normal', 3], ['color', 4], ['swing', 4], ['hang', 3]])
    strings.setIndex(mesh.index)
    return { strings, halos: build(points, [['position', 3], ['color', 4], ['swing', 4], ['hang', 3]]) }
}

// `light` (a THREE.Color, changed in place) is how lit cloth is; with a
// `grid`, the bulbs are on the breaker's circuit.
export function LightStrings({ strands, name, halo = 0.75, opacity = 0.8, wind = 1, light = null, grid = null, order = 0 }) {
    const { strings, halos } = useMemo(() => stringGeometry(strands), [strands])
    const materials = useMemo(() => {
        const calm = prefersReducedMotion()
        const uniforms = { museumAmbientTime: roomWindUniform, time: { value: 0 }, wind: { value: calm ? 0 : wind }, level: { value: 1 }, light: { value: light ?? new THREE.Color(0.4, 0.4, 0.45) }, scale: { value: 400 }, halo: { value: halo }, opacity: { value: opacity } }
        return {
            uniforms,
            string: new THREE.ShaderMaterial({
                uniforms, side: THREE.DoubleSide, toneMapped: false,
                vertexShader: /* glsl */`attribute vec4 color; varying vec4 vColour; varying float vFacing; varying float vShade; ${SWAY}
                void main() {
                    vec4 mv = modelViewMatrix * vec4(swayed(position), 1.0);
                    vec3 n = normalize(normalMatrix * normal);
                    vFacing = abs(dot(n, normalize(-mv.xyz)));
                    vShade = 0.75 + 0.45 * sin(time * 6.5 + hang.y - hang.x * 9.0) * hang.z;
                    vColour = color;
                    gl_Position = projectionMatrix * mv;
                }`,
                fragmentShader: /* glsl */`uniform float level; uniform vec3 light; varying vec4 vColour; varying float vFacing; varying float vShade;
                void main() {
                    // alpha: 0 wire, 0.5 cloth, 1 glass.
                    vec3 colour = vColour.a < 0.25 ? vColour.rgb : vColour.a < 0.75 ? vColour.rgb * light * vShade
                        : mix(vColour.rgb * 0.75, mix(vColour.rgb, vec3(1.0, 0.97, 0.9), 0.75) * 1.25, vFacing * vFacing) * (0.07 + 0.93 * level);
                    gl_FragColor = vec4(colour, 1.0);
                    #include <colorspace_fragment>
                }`,
            }),
            halo: new THREE.ShaderMaterial({
                uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
                vertexShader: /* glsl */`attribute vec4 color; uniform float scale; uniform float halo; varying vec3 vColour; ${SWAY}
                void main() {
                    vec4 mv = modelViewMatrix * vec4(swayed(position), 1.0);
                    vColour = color.rgb;
                    gl_Position = projectionMatrix * mv;
                    gl_PointSize = halo * scale / max(0.4, -mv.z);
                }`,
                fragmentShader: /* glsl */`uniform float level; uniform float opacity; varying vec3 vColour;
                void main() {
                    float a = pow(max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), 1.7);
                    gl_FragColor = vec4(vColour, a * opacity * level);
                    #include <colorspace_fragment>
                }`,
            }),
        }
    }, [halo, opacity, wind, light])
    useLayoutEffect(() => () => { strings.dispose(); halos.dispose() }, [strings, halos])
    useLayoutEffect(() => () => { materials.string.dispose(); materials.halo.dispose() }, [materials])
    useLayoutEffect(() => {
        if (!grid) return undefined
        const channel = { order, apply: level => { materials.uniforms.level.value = level } }
        grid.channels.add(channel)
        return () => { grid.channels.delete(channel) }
    }, [grid, order, materials])
    useFrame(({ clock, gl }) => {
        materials.uniforms.time.value = clock.elapsedTime
        materials.uniforms.scale.value = gl.domElement.height / 2
    })
    return <group name={name}>
        <mesh geometry={strings} material={materials.string} frustumCulled={false} />
        {halos.getAttribute('position').count > 0 && <points geometry={halos} material={materials.halo} frustumCulled={false} renderOrder={4} />}
    </group>
}

// --------------------------------------------------------------------- neon

// A sign of bent tubes (see neonGeometry) lying in its own xy plane, facing +z.
export function NeonSign({ sign, position, rotation, grid = null, order = 0, spill = 0.55 }) {
    const { tubes, halos } = useMemo(() => neonGeometry(sign), [sign])
    const materials = useMemo(() => {
        const uniforms = { time: { value: 0 }, level: { value: 1 }, calm: { value: prefersReducedMotion() ? 1 : 0 }, spill: { value: spill } }
        return {
            uniforms,
            tube: new THREE.ShaderMaterial({
                uniforms, toneMapped: false, vertexColors: true,
                vertexShader: /* glsl */`attribute vec2 cell; uniform float time; uniform float calm; uniform float level; varying vec3 vColour; varying float vLevel; varying vec3 vNormalView; varying vec3 vView; ${NEON_GLSL}
                void main() {
                    vColour = color; vLevel = neonLevel(time, cell.x, cell.y, calm) * level;
                    vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz); vNormalView = normalize(normalMatrix * normal);
                    gl_Position = projectionMatrix * mv;
                }`,
                fragmentShader: /* glsl */`varying vec3 vColour; varying float vLevel; varying vec3 vNormalView; varying vec3 vView;
                void main() {
                    float facing = clamp(dot(normalize(vNormalView), normalize(vView)), 0.0, 1.0);
                    // Burning gas: white-hot down the middle, its own colour toward the glass.
                    vec3 lit = mix(vColour * 1.15, vec3(1.0, 0.97, 0.98), smoothstep(0.45, 0.95, facing) * 0.85);
                    // Out: coated grey glass with a glint along its edge.
                    vec3 glass = mix(vec3(0.05, 0.05, 0.06) + vColour * 0.07, vec3(0.32, 0.33, 0.38), pow(1.0 - facing, 3.0) * 0.6);
                    gl_FragColor = vec4(mix(glass, lit, vLevel), 1.0);
                    #include <colorspace_fragment>
                }`,
            }),
            halo: new THREE.ShaderMaterial({
                uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, vertexColors: true,
                polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
                vertexShader: /* glsl */`attribute vec2 cell; attribute vec2 corner; uniform float time; uniform float calm; uniform float level; varying vec3 vColour; varying float vLevel; varying vec2 vCorner; ${NEON_GLSL}
                void main() {
                    vColour = color; vCorner = corner; vLevel = neonLevel(time, cell.x, cell.y, calm) * level;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }`,
                fragmentShader: /* glsl */`uniform float spill; varying vec3 vColour; varying float vLevel; varying vec2 vCorner;
                void main() {
                    vec2 fall = max(vec2(0.0), 1.0 - vCorner * vCorner);
                    gl_FragColor = vec4(vColour, fall.x * fall.x * fall.y * fall.y * vLevel * spill);
                    #include <colorspace_fragment>
                }`,
            }),
        }
    }, [spill])
    useLayoutEffect(() => () => { tubes.dispose(); halos.dispose() }, [tubes, halos])
    useLayoutEffect(() => () => { materials.tube.dispose(); materials.halo.dispose() }, [materials])
    useLayoutEffect(() => {
        if (!grid) return undefined
        const channel = { order, apply: level => { materials.uniforms.level.value = level } }
        grid.channels.add(channel)
        return () => { grid.channels.delete(channel) }
    }, [grid, order, materials])
    useFrame(({ clock }) => { materials.uniforms.time.value = clock.elapsedTime })
    return <group position={position} rotation={rotation}>
        <mesh geometry={halos} material={materials.halo} renderOrder={2} />
        <mesh geometry={tubes} material={materials.tube} />
    </group>
}

// -------------------------------------------------------------------- moths

// Moths blundering round each lamp: tight, jerky loops in close, a few wide
// sweeps out and back, wings flickering.
export function Moths({ lamps, each = 9 }) {
    const geometry = useMemo(() => {
        const random = seeded(77)
        const position = []
        const seed = []
        for (const lamp of lamps) for (let moth = 0; moth < each; moth += 1) {
            position.push(...lamp)
            seed.push(random(), random(), random(), random())
        }
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
        result.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 4))
        return result
    }, [lamps, each])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, scale: { value: 400 } }, transparent: true, depthWrite: false,
        vertexShader: /* glsl */`attribute vec4 seed; uniform float time; uniform float scale; varying float vWing; varying float vLit;
        void main() {
            float t = time * (1.1 + seed.w * 0.9);
            float a = t * (2.2 + seed.x * 1.6) * (seed.y > 0.5 ? 1.0 : -1.0) + seed.z * 40.0 + 0.9 * sin(t * 3.7 + seed.x * 30.0);
            float far = 0.22 + 0.34 * seed.y + 0.9 * pow(0.5 + 0.5 * sin(t * 0.43 + seed.x * 50.0), 6.0);
            vec3 p = position + vec3(cos(a) * far, -0.12 - 0.3 * seed.z + 0.22 * sin(t * 2.9 + seed.z * 20.0) + 0.05 * sin(t * 11.0 + seed.y * 9.0), sin(a) * far);
            vWing = abs(sin(time * 31.0 + seed.x * 60.0));
            vLit = 1.0 / (1.0 + far * far * 2.2);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = 0.12 * scale / max(0.6, -mv.z) + 1.0;
        }`,
        fragmentShader: /* glsl */`varying float vWing; varying float vLit;
        void main() {
            // Two wings that close to a sliver.
            vec2 p = (gl_PointCoord - 0.5) * 2.0;
            p.x = abs(p.x) / (0.25 + 0.75 * vWing);
            float wing = 1.0 - smoothstep(0.75, 1.0, length((p - vec2(0.42, -0.08)) * vec2(1.5, 1.7 + p.x)));
            float body = 1.0 - smoothstep(0.6, 1.0, length(p * vec2(5.0, 1.5)));
            float a = max(wing, body);
            if (a < 0.05) discard;
            gl_FragColor = vec4(mix(vec3(0.95, 0.86, 0.7), vec3(0.4, 0.33, 0.26), body) * (0.35 + 0.8 * vLit), a);
            #include <colorspace_fragment>
        }`,
    }), [])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    useFrame(({ clock, gl }) => {
        material.uniforms.time.value = clock.elapsedTime * (REDUCED ? 0.3 : 1)
        material.uniforms.scale.value = gl.domElement.height / 2
    })
    return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
}
const REDUCED = prefersReducedMotion()

// --------------------------------------------------------------- wet ground

// What standing water and damp ground mirror: for every point of the floor
// the view is bounced and followed to the picture (a rectangle facing +z)
// and to a few lit signs, so reflections sit where they should and slide as
// the visitor walks. Clear in the puddles, drawn out and broken on damp
// ground between them, shivering in the wind and jumping under the rain.
// `screen`: { position, width, height }; `signs`: up to four of { position,
// width, height, axis ('x' faces along x, 'z' along z), colour }.
// `state`: { level, rain, sky, signs } read every frame (the picture's light, how
// hard it rains, the sky's colour and each sign's light).
const SIGNS = 4
const MIRROR_FRAGMENT = /* glsl */`
uniform sampler2D map; uniform float time; uniform float level; uniform float rain; uniform float damp; uniform vec3 sky; uniform vec3 screen; uniform vec2 half_; uniform vec3 edgeA; uniform vec3 edgeB;
uniform vec4 puddles[PUDDLES]; uniform float turns[PUDDLES];
uniform vec4 signAt[${SIGNS}]; uniform vec2 signHalf[${SIGNS}]; uniform vec3 signColour[${SIGNS}];
varying vec3 vWorld;
${GLSL_NOISE}
float inside(vec2 p, vec2 h, float soft) { vec2 d = smoothstep(h + soft, h - soft, abs(p)); return d.x * d.y; }
void main() {
    float away0 = distance(vWorld, cameraPosition);
    if (away0 > 60.0) discard;
    // How wet: standing water in the puddles, patches of damp elsewhere.
    float pool = 0.0;
    for (int index = 0; index < PUDDLES; index++) {
        vec2 d = vWorld.xz - puddles[index].xy;
        float c = cos(turns[index]); float s = sin(turns[index]);
        d = vec2(c * d.x - s * d.y, s * d.x + c * d.y) / puddles[index].zw;
        // Well clear of this one.
        if (dot(d, d) > 1.2) continue;
        float r = length(d) + 0.1 * sin(atan(d.y, d.x) * 3.0 + float(index) * 2.0);
        pool = max(pool, 1.0 - smoothstep(0.62, 0.98, r));
    }
    float patches = smoothstep(0.3, 0.75, kitNoise(vec3(vWorld.xz * 0.42, 3.0)) * 0.7 + kitNoise(vec3(vWorld.xz * 1.9, 8.0)) * 0.3);
    float grain = away0 < 14.0 ? kitNoise(vec3(vWorld.xz * 26.0, 1.0)) : 0.5;
    float wet = max(pool, damp * (0.25 + 0.75 * patches) * (0.45 + 0.75 * grain) * (1.0 + rain));
    vec3 view = vWorld - cameraPosition;
    float away = length(view);
    view /= away;
    // Damp ground looked down on gives back next to nothing: leave it before the dear part.
    if (wet * (0.06 + 0.94 * pow(1.0 + view.y, 4.0)) < 0.014) discard;
    // The water's skin: slow ripples, livelier in rain; damp ground is rougher.
    vec2 wave = vec2(kitNoise(vec3(vWorld.xz * 3.1, time * 0.7)), kitNoise(vec3(vWorld.zx * 3.1 + 7.0, time * 0.7))) - 0.5;
    // (The finest ripples only show on standing water, or in rain.)
    if (pool > 0.0 || rain > 0.25) wave += (vec2(kitNoise(vec3(vWorld.xz * 11.0, time * 2.6)), kitNoise(vec3(vWorld.zx * 11.0 + 3.0, time * 2.6))) - 0.5) * (0.25 + 2.2 * rain);
    wave *= mix(0.05, 0.022, pool);
    vec3 n = normalize(vec3(wave.x, 1.0, wave.y));
    vec3 ray = reflect(view, n);
    float fresnel = 0.06 + 0.94 * pow(1.0 - clamp(-dot(view, n), 0.0, 1.0), 4.0);
    float rough = mix(0.16, 0.012, pool);
    vec3 light = vec3(0.0);
    if (ray.z < -0.001 && vWorld.z > screen.z + 0.3) {
        float reach = (screen.z - vWorld.z) / ray.z;
        vec2 hit = (vWorld + ray * reach).xy - screen.xy;
        float soft = rough * reach + 0.05;
        // Rough water draws the picture out up and down: a few taps along that streak.
        vec3 seen = vec3(0.0);
        float lod = clamp(log2(soft / half_.y * 420.0), 0.0, 7.0);
        for (int tap = 0; tap < 5; tap++) {
            vec2 at = hit + vec2(0.0, (float(tap) - 2.0) * soft * 0.7);
            vec2 uv = clamp(at / half_ * 0.5 + 0.5, 0.01, 0.99);
            seen += textureLod(map, uv, lod).rgb * inside(at, half_, soft);
        }
        light += seen / 5.0 * level;
        // The tubes round it.
        // Each a line of light, spread thinner the rougher the water.
        vec2 rim = abs(hit) - half_ - 0.28;
        float wide = 0.1 + soft * 0.75;
        vec2 line = exp(-rim * rim / (wide * wide)) * smoothstep(vec2(wide * 1.5), vec2(0.0), rim.yx) * (0.1 + 0.05 / wide) * 1.5;
        light += (edgeB * line.x + edgeA * line.y) * level;
    }
    for (int index = 0; index < ${SIGNS}; index++) {
        vec4 sign_ = signAt[index];
        if (signHalf[index].x <= 0.0) continue;
        bool alongX = abs(sign_.w) > 1.5;
        float gap = alongX ? sign_.x - vWorld.x : sign_.z - vWorld.z;
        float speed = alongX ? ray.x : ray.z;
        float reach = gap / (abs(speed) < 1e-4 ? 1e-4 : speed);
        if (reach < 0.0) continue;
        vec3 hit = vWorld + ray * reach - sign_.xyz;
        vec2 p = alongX ? hit.zy : hit.xy;
        float soft = rough * reach + 0.12;
        vec2 q = p / (signHalf[index] + soft);
        light += signColour[index] * exp(-dot(q, q) * 1.6) * signHalf[index].y / (signHalf[index].y + soft * 0.6);
    }
    light *= fresnel * wet * (0.9 + 0.1 * grain) * mix(1.0, 0.7, pool);
    // Standing water holds the sky, brokenly, however steeply it is looked into.
    // (Dark straight down, brighter toward its far side, and streaked by the ripples.)
    // (Under a bright sky the streaks would read as marble.)
    float streaks = 0.5;
    if (pool > 0.0) streaks = smoothstep(0.3, 0.8, kitNoise(vec3(vWorld.xz * vec2(1.3, 5.5) + wave * 30.0, time * 0.25)));
    float skin = mix(0.55 + 0.9 * streaks, 0.94 + 0.12 * streaks, smoothstep(0.03, 0.2, dot(sky, vec3(0.33))));
    light += sky * pool * pool * (0.14 + 0.86 * fresnel) * skin;
    light /= 1.0 + 0.45 * max(light.r, max(light.g, light.b));
    gl_FragColor = vec4(light * smoothstep(60.0, 30.0, away), 1.0);
    #include <colorspace_fragment>
}`
export function WetMirror({ area, puddles, screen, photo, signs = [], edges = ['#000000', '#000000'], damp = 0.3, state, strength = 1 }) {
    const material = useMemo(() => new THREE.ShaderMaterial({
        defines: { PUDDLES: puddles.length },
        uniforms: {
            map: { value: null }, time: { value: 0 }, level: { value: 1 }, rain: { value: 0 }, damp: { value: damp }, sky: { value: new THREE.Color(0, 0, 0) },
            screen: { value: new THREE.Vector3(...screen.position) }, half_: { value: new THREE.Vector2(screen.width / 2, screen.height / 2) },
            edgeA: { value: new THREE.Color(edges[0]) }, edgeB: { value: new THREE.Color(edges[1]) },
            puddles: { value: puddles.map(({ x, z, rx, rz }) => new THREE.Vector4(x, z, rx, rz)) }, turns: { value: puddles.map(({ angle }) => angle) },
            signAt: { value: Array.from({ length: SIGNS }, (_, index) => signs[index] ? new THREE.Vector4(...signs[index].position, signs[index].axis === 'x' ? 2 : 1) : new THREE.Vector4()) },
            signHalf: { value: Array.from({ length: SIGNS }, (_, index) => signs[index] ? new THREE.Vector2(signs[index].width / 2, signs[index].height / 2) : new THREE.Vector2()) },
            signColour: { value: Array.from({ length: SIGNS }, (_, index) => new THREE.Color(signs[index]?.colour ?? '#000000').multiplyScalar(signs[index]?.power ?? 1)) },
        },
        vertexShader: 'varying vec3 vWorld; void main(){ vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }',
        fragmentShader: MIRROR_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -9,
    }), [puddles, screen, signs, edges, damp])
    const base = useMemo(() => material.uniforms.signColour.value.map(colour => colour.clone()), [material])
    useLayoutEffect(() => () => material.dispose(), [material])
    material.uniforms.map.value = photo?.texture ?? null
    useFrame(({ clock }) => {
        const { uniforms } = material
        uniforms.time.value = REDUCED ? 0 : clock.elapsedTime
        uniforms.level.value = (state.level ?? 1) * strength
        uniforms.rain.value = state.rain ?? 0
        if (state.sky) uniforms.sky.value.copy(state.sky)
        if (state.signs) uniforms.signColour.value.forEach((colour, index) => colour.copy(base[index]).multiplyScalar(state.signs[index] ?? 1))
    })
    const [x, z, width, length] = area
    return <mesh name="wet-mirror" material={material} position={[x, 0.024, z]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
        <planeGeometry args={[width, length]} />
    </mesh>
}
