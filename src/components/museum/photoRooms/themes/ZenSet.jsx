/* eslint-disable react-hooks/immutability -- Shader uniforms are animated in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, Glow, paintedTexture, rockGeometry, seeded } from '../kit'
import { playMuseumSound } from '../../museumSound'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { asset, bake, compose } from './forestZenGeometry'
import { WATER_Y, koiGeometry, koiMaterial } from './zenShapes'
import { detailed } from './roomSurfaces'
import { shrubCards, sprigTexture } from './treeCards'
import { ZEN_AIR, windyFoliage } from './forestFoliage'
import { SEASON, paleTexture } from './forestSeasons'
import { prebuildWhenIdle } from './roomPrebuild'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'

// The Moon Garden's water features and planting: the tsukubai (a hollowed
// stone basin fed by a bamboo pipe, a ladle across it), the shishi-odoshi
// that tips and knocks, cloud-pruned azaleas and the koi.

// --------------------------------------------------------------- tsukubai

// The pipe: from the post's top, out over the bowl, its end just past the lip.
const pipeFrom = [0.95, 0.8]
const pipeTo = [0.24, 0.74]

// The bowl's water, clear to its mossy stone floor: rings running out from
// where the pipe's thread of water lands (and back off the rim), the bamboo
// and the sky lying on it, and something from the trees afloat, turning.
const BASIN = /* glsl */`
uniform float time; uniform vec3 skyLow; uniform vec3 skyHigh; uniform vec3 grove; uniform float daylight; uniform vec3 moonDir; uniform vec3 afloat; uniform float leafy;
varying vec2 vAt; varying vec3 vWorld;
${GLSL_NOISE}
float surface(vec2 at) {
    float d = length(at - vec2(0.25, 0.0));
    float back = 0.62 - length(at);
    return sin(d * 95.0 - time * 13.0) * exp(-d * 6.5) * 0.0034 + sin(back * 70.0 - time * 9.0) * 0.0006
        + (kitNoise(vec3(at * 14.0, time * 0.9)) - 0.5) * 0.004;
}
void main() {
    vec2 at = vAt * 0.3;
    float h = surface(at);
    vec3 normal = normalize(vec3((h - surface(at + vec2(0.004, 0.0))) / 0.004, 1.0, -(h - surface(at + vec2(0.0, 0.004))) / 0.004));
    vec3 view = normalize(cameraPosition - vWorld);
    float light = 0.16 + 0.95 * daylight;
    // The floor of the bowl, bent by the surface: pale stone, moss creeping down from the rim, the light netted on it.
    vec2 bed = at - vec2(view.x, -view.z) / max(view.y, 0.3) * 0.09 + vec2(normal.x, -normal.z) * 0.05;
    float deep = smoothstep(0.3, 0.05, length(bed));
    float grain = kitNoise(vec3(bed * 40.0, 2.0));
    vec3 stone = mix(vec3(0.2, 0.25, 0.1), vec3(0.4, 0.47, 0.42), smoothstep(0.25, 0.6, deep + (grain - 0.5) * 0.5)) * (0.7 + 0.5 * grain);
    float net = 1.0 - abs(kitNoise(vec3(bed * 24.0 + normal.xz * 0.6, time * 0.5)) * 2.0 - 1.0);
    vec3 body = stone * mix(vec3(0.3, 0.52, 0.46), vec3(0.75, 0.85, 0.8), smoothstep(0.05, 0.3, length(bed))) * light * (0.55 + 0.75 * pow(net, 6.0) * (0.3 + daylight));
    vec3 bounce = reflect(-view, normal); bounce.y = abs(bounce.y);
    float angle = atan(bounce.x, bounce.z);
    vec3 mirrored = mix(grove * (0.5 + 0.8 * kitNoise(vec3(angle * 30.0, bounce.y * 2.0, 3.0))), mix(skyLow, skyHigh, bounce.y), smoothstep(0.36, 0.5, bounce.y));
    mirrored += vec3(0.85, 0.9, 1.0) * pow(max(dot(bounce, moonDir), 0.0), 220.0) * 2.0;
    float fresnel = 0.06 + 0.94 * pow(1.0 - clamp(dot(view, normal), 0.0, 1.0), 4.0);
    vec3 colour = mix(body, mirrored, clamp(fresnel * 1.2 + 0.1, 0.0, 1.0));
    colour += (skyHigh + 0.25 * daylight) * smoothstep(0.12, 0.5, length(normal.xz)) * 0.55;
    // Where the thread lands: a little boil of white.
    float boil = smoothstep(0.036, 0.008, length(at - vec2(0.25, 0.0)) + (kitNoise(vec3(at * 90.0, time * 5.0)) - 0.5) * 0.02);
    colour = mix(colour, vec3(0.75, 0.85, 0.95) * (0.3 + 0.8 * daylight), boil * 0.75);
    // Afloat: three of them, pushed round the bowl by the current, each with its own shadow on the floor.
    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float round0 = time * (0.05 + 0.012 * fi) + fi * 2.3;
        vec2 c = vec2(cos(round0), sin(round0)) * (0.13 + 0.045 * fi) + vec2(-0.03, 0.0);
        float spin = fi * 2.0 + time * 0.13 + 0.4 * sin(time * 0.4 + fi);
        mat2 turned = mat2(cos(spin), -sin(spin), sin(spin), cos(spin));
        vec2 q = turned * (at - c) / (0.036 + 0.01 * leafy);
        vec2 s = turned * (bed - c * 0.92) / 0.04;
        float a = atan(q.x, q.y);
        float petal = 1.0 - length(q * vec2(1.35, 1.0)) - 0.25 * smoothstep(0.25, 0.0, abs(q.x)) * step(0.55, q.y);
        float maple = (0.42 + 0.58 * pow(abs(cos(a * 2.5)), 1.6)) * (1.0 - 0.3 * abs(a) / 3.14) - length(q);
        float shape = mix(petal, maple, leafy);
        colour *= 1.0 - 0.4 * smoothstep(1.0, 0.3, length(s)) * step(shape, 0.0);
        colour = mix(colour, afloat * (0.8 + 0.35 * fract(fi * 0.62)) * (0.2 + 0.9 * daylight) * (0.86 + 0.2 * smoothstep(0.08, 0.0, abs(q.x))), smoothstep(0.0, 0.06, shape));
    }
    // Wet stone closing in at the rim.
    colour *= mix(0.4, 1.0, smoothstep(1.0, 0.88, length(vAt)));
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`
const AFLOAT = { spring: ['#ffc2d6', 0], summer: ['#ffd0de', 0], autumn: ['#e0301c', 1], winter: ['#c02a20', 1] }

export function Tsukubai({ obstacle, active, bamboo, garden }) {
    const [x, , z] = obstacle.position
    useMuseumSoundEmitter('water', [x + 0.24, 0.5, z], { reach: 8, active })
    const water = useMemo(() => {
        const [colour, leafy] = AFLOAT[SEASON.season]
        return new THREE.ShaderMaterial({
            uniforms: { time: { value: 0 }, skyLow: { value: new THREE.Color(0.05, 0.07, 0.16) }, skyHigh: { value: new THREE.Color(0.12, 0.14, 0.28) }, grove: { value: new THREE.Color('#243c18') },
                daylight: { value: 0 }, moonDir: { value: new THREE.Vector3(0, 1, 0) }, afloat: { value: new THREE.Color(colour) }, leafy: { value: leafy } },
            vertexShader: 'varying vec2 vAt; varying vec3 vWorld; void main(){ vAt = uv * 2.0 - 1.0; vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }',
            fragmentShader: BASIN, fog: false,
        })
    }, [])
    useFrame(({ clock }) => {
        const { uniforms } = water
        uniforms.time.value = clock.elapsedTime
        // The pond's sky and hour are the basin's too.
        const pond = garden?.water?.uniforms
        if (!pond) return
        uniforms.skyLow.value.copy(pond.skyLow.value); uniforms.skyHigh.value.copy(pond.skyHigh.value); uniforms.grove.value.copy(pond.grove.value)
        uniforms.moonDir.value.copy(pond.moonDir.value)
        uniforms.daylight.value = pond.daylight.value
    })
    const fall = useMemo(() => new THREE.MeshBasicMaterial({ color: '#cfe0ff', transparent: true, opacity: 0.5, depthWrite: false }), [])
    const dark = useMemo(() => detailed('stone', { color: '#16120c', roughness: 0.9 }, { tile: 0.4, stain: ['#2a3418', 0.4] }), [])
    useLayoutEffect(() => () => { water.dispose(); fall.dispose(); dark.dispose() }, [water, fall, dark])
    const pipeLength = Math.hypot(pipeFrom[0] - pipeTo[0], pipeFrom[1] - pipeTo[1])
    const pipeTilt = Math.atan2(pipeFrom[1] - pipeTo[1], pipeFrom[0] - pipeTo[0])
    // The kakei (a bamboo post and pipe) and the hishaku (its cup resting on
    // the lip, the handle across the bowl), each material in one mesh.
    const { cane, ends } = useMemo(() => {
        const ladle = compose([-0.37, 0.48, 0.1], [0, -0.35, 0])
        const pipe = [0, 0, Math.PI / 2 + pipeTilt]
        return {
            cane: bake([[new THREE.CylinderGeometry(0.05, 0.055, 0.86, 12), [pipeFrom[0], 0.43, 0]],
                [new THREE.CylinderGeometry(0.032, 0.032, pipeLength, 12, 1, true), [(pipeFrom[0] + pipeTo[0]) / 2, (pipeFrom[1] + pipeTo[1]) / 2, 0], pipe],
                ...[0.3, 0.62].map(t => [new THREE.CylinderGeometry(0.037, 0.037, 0.02, 12), [THREE.MathUtils.lerp(pipeTo[0], pipeFrom[0], t), THREE.MathUtils.lerp(pipeTo[1], pipeFrom[1], t), 0], pipe]),
                [new THREE.CylinderGeometry(0.042, 0.04, 0.07, 14, 1, true), [0, 0.036, 0], undefined, undefined, ladle],
                [new THREE.CircleGeometry(0.04, 14), [0, 0.002, 0], [-Math.PI / 2, 0, 0], undefined, ladle],
                [new THREE.CylinderGeometry(0.009, 0.009, 0.62, 6), [0.36, 0.012, 0], [0, 0, Math.PI / 2 - 0.025], undefined, ladle]]),
            ends: bake([[new THREE.CircleGeometry(0.048, 12), [pipeFrom[0], 0.862, 0], [-Math.PI / 2, 0, 0]],
                [new THREE.CircleGeometry(0.03, 12), [pipeTo[0] + 0.001, pipeTo[1], 0], [0, -Math.PI / 2, 0]],
                [new THREE.CircleGeometry(0.038, 14), [0, 0.066, 0], [-Math.PI / 2, 0, 0], undefined, ladle]]),
        }
    }, [pipeLength, pipeTilt])
    useLayoutEffect(() => () => { cane.dispose(); ends.dispose() }, [cane, ends])
    return <group name="basin" position={[x, 0, z]}>
        <mesh material={water} position={[0, 0.43, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.3, 28]} /></mesh>
        <mesh geometry={cane} material={bamboo} />
        <mesh geometry={ends} material={dark} />
        <mesh material={fall} position={[pipeTo[0] + 0.02, (pipeTo[1] - 0.02 + 0.43) / 2, 0]}><cylinderGeometry args={[0.007, 0.011, pipeTo[1] - 0.02 - 0.43, 6, 1, true]} /></mesh>
        <Glow position={[pipeTo[0], 0.47, 0]} color="#9fb8ff" size={0.35} opacity={0.35} />
    </group>
}

// ---------------------------------------------------------- shishi-odoshi

// Shishi-odoshi: a bamboo rocker that slowly fills from a spout, tips to
// empty, and swings back to knock on its stone (with that hollow knock, in
// time with the strike, and a little rebound off the stone).
const SHISHI_CYCLE = 6
// The moment in the cycle the swing back first reaches the stone:
// 0.87 + (pi / 2) / 60, where |cos| below first touches zero.
const SHISHI_KNOCK = 0.87 + Math.PI / 120
const SHISHI_POUR = 0.84
const PIVOT_Y = 0.46
const REST = 0.32
const TUBE_R = 0.045
const CLOSED_Z = 0.5
const MOUTH_Z = -0.38

// The rocker: a hollow bamboo tube, its mouth cut on a slant, a node closing the far end.
function rockerGeometry() {
    const length = CLOSED_Z - MOUTH_Z
    const slant = (geometry, inner) => {
        geometry.rotateX(Math.PI / 2).translate(0, 0, (CLOSED_Z + MOUTH_Z) / 2)
        const position = geometry.getAttribute('position')
        for (let index = 0; index < position.count; index += 1) {
            const z = position.getZ(index)
            if (z < MOUTH_Z + 0.001) position.setZ(index, z + 0.09 * (1 - position.getY(index) / (inner ? TUBE_R * 0.82 : TUBE_R)) * 0.5)
        }
        geometry.computeVertexNormals()
        return geometry
    }
    const outer = slant(new THREE.CylinderGeometry(TUBE_R, TUBE_R, length, 14, 1, true), false)
    const inner = slant(new THREE.CylinderGeometry(TUBE_R * 0.82, TUBE_R * 0.82, length - 0.02, 14, 1, true), true)
    const index = inner.index.array
    for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]]
    inner.computeVertexNormals()
    return { outer, inner, length }
}

export function ShishiOdoshi({ obstacle, active, bamboo, stoneMaterial }) {
    const [x, , z] = obstacle.position
    const rocker = useRef(null)
    const last = useRef(null)
    const { tube, stone, stoneScale, fixed } = useMemo(() => {
        const tube = rockerGeometry()
        // The rocker's node and band go with its tube; posts, pin and spout are one mesh.
        tube.outer = bake([[tube.outer, [0, 0, 0]], [new THREE.CircleGeometry(TUBE_R, 14), [0, 0, CLOSED_Z]],
            [new THREE.TorusGeometry(TUBE_R, 0.004, 5, 14), [0, 0, (CLOSED_Z + MOUTH_Z) / 2 + 0.12], [Math.PI / 2, 0, 0]]])
        const fixed = {
            cane: bake([...[-1, 1].map(side => [new THREE.CylinderGeometry(0.03, 0.032, 0.56, 10), [side * 0.085, 0.28, 0]]),
                [new THREE.CylinderGeometry(0.008, 0.008, 0.23, 6), [0, PIVOT_Y, 0], [0, 0, Math.PI / 2]],
                [new THREE.CylinderGeometry(0.045, 0.05, 1.0, 12), [0, 0.5, -0.72]],
                [new THREE.CylinderGeometry(0.022, 0.022, 0.3, 10, 1, true), [0, 0.9, -0.58], [Math.PI / 2 - 0.55, 0, 0]]]),
            ends: bake([...[-1, 1].map(side => [new THREE.CircleGeometry(0.028, 10), [side * 0.085, 0.561, 0], [-Math.PI / 2, 0, 0]]),
                [new THREE.CircleGeometry(0.042, 12), [0, 1.001, -0.72], [-Math.PI / 2, 0, 0]]]),
        }
        const stone = rockGeometry(222, 1, 2, 0.6)
        stone.computeBoundingBox()
        // The stone's top meets the tube's underside where it rests.
        const restBottom = PIVOT_Y - CLOSED_Z * 0.96 * Math.sin(REST) - TUBE_R / Math.cos(REST)
        const stoneScale = [0.2, (restBottom - 0.02) / stone.boundingBox.max.y, 0.18]
        return { tube, stone, stoneScale, fixed }
    }, [])
    const dark = useMemo(() => detailed('stone', { color: '#2a2216', roughness: 0.9, side: THREE.DoubleSide }, { tile: 0.4, stain: ['#2a3418', 0.4] }), [])
    const fall = useMemo(() => new THREE.MeshBasicMaterial({ color: '#cfe0ff', transparent: true, opacity: 0.5, depthWrite: false }), [])
    useLayoutEffect(() => () => { tube.outer.dispose(); tube.inner.dispose(); stone.dispose(); fixed.cane.dispose(); fixed.ends.dispose(); dark.dispose(); fall.dispose() }, [tube, stone, fixed, dark, fall])
    useFrame(({ clock }) => {
        if (!rocker.current) return
        const now = clock.elapsedTime
        const p = (now % SHISHI_CYCLE) / SHISHI_CYCLE
        let angle
        if (p < 0.82) angle = REST - 0.26 * (p / 0.82) ** 2
        else if (p < 0.87) angle = THREE.MathUtils.lerp(REST - 0.26, -0.5, THREE.MathUtils.smoothstep(p, 0.82, 0.87))
        else angle = REST - 0.82 * Math.exp(-(p - 0.87) * 40) * Math.abs(Math.cos((p - 0.87) * 60))
        rocker.current.rotation.x = angle
        const previous = last.current
        last.current = now
        if (!active || previous === null || now - previous > 0.5) return
        const cycle = Math.floor(now / SHISHI_CYCLE) * SHISHI_CYCLE
        const at = moment => previous < cycle + moment * SHISHI_CYCLE && now >= cycle + moment * SHISHI_CYCLE
        if (at(SHISHI_POUR)) playMuseumSound('splash', { at: [x, 0.3, z - 0.4], volume: 0.16, reach: 10 })
        if (at(SHISHI_KNOCK)) playMuseumSound('bamboo', { at: [x, 0.3, z + 0.5], volume: 1, reach: 22, wet: 0.5 })
    })
    // The spout's end sits over the mouth while it fills.
    const mouthY = PIVOT_Y - MOUTH_Z * Math.sin(REST) + 0.05
    return <group name="shishi-odoshi" position={[x, 0, z]}>
        <mesh geometry={stone} material={stoneMaterial} position={[0, 0.02, CLOSED_Z * Math.cos(REST) - 0.02]} scale={stoneScale} />
        <mesh geometry={fixed.cane} material={bamboo} />
        <mesh geometry={fixed.ends} material={dark} />
        <group ref={rocker} position={[0, PIVOT_Y, 0]}>
            <mesh geometry={tube.outer} material={bamboo} />
            <mesh geometry={tube.inner} material={dark} />
        </group>
        <mesh material={fall} position={[0, (0.82 + mouthY) / 2, -0.47]}><cylinderGeometry args={[0.005, 0.008, 0.82 - mouthY, 6, 1, true]} /></mesh>
    </group>
}

// ----------------------------------------------------------------- azaleas

// Built once per theme (first in idle time, below)
// and kept, so stepping into the garden does not wait on it.
const azaleaSets = new Map()

function zenAzaleas(theme) {
    if (!azaleaSets.has(theme.id)) azaleaSets.set(theme.id, buildAzaleas(theme))
    return azaleaSets.get(theme.id)
}

function buildAzaleas(theme) {
    const random = seeded(1717)
    const parts = theme.obstacles.slice(16, 22).map(({ position: [x, , z], size: [w, , d] }, index) => {
        asset(`azalea-${index}`)
        // Three to five rounded clouds, the biggest in the middle, inside the footprint.
        const mounds = Array.from({ length: 3 + Math.floor(random() * 3) }, (_, cloud) => {
            const r = cloud ? 0.24 + random() * 0.1 : 0.42
            const angle = cloud * 2.4 + random()
            const reach = cloud ? (w / 2 - r) * (0.6 + random() * 0.4) : 0
            return [Math.cos(angle) * reach, r * (cloud ? 0.55 : 0.62), Math.sin(angle) * reach * (d / w), r]
        })
        return shrubCards(1717 + index, mounds, { tint: index % 2 ? '#ffffff' : '#eef0e2' }).translate(x, 0, z)
    })
    if (!parts.length) return null
    const merged = mergeGeometries(parts, false)
    parts.forEach(part => part.dispose())
    return merged
}

// In full flower in spring, a few late blooms in summer, bronze in autumn, rimed in winter.
const AZALEA_LIGHT = { spring: [1, 0.95, 0.95], summer: [0.42, 0.56, 1.25], autumn: [2.6, 0.72, 0.5], winter: [4.6, 2.3, 9] }
// (By summer the hydrangeas are out instead: the same heads of flower, blue.)
const azaleaPicture = () => SEASON.blossom ? bloomTexture() : SEASON.season === 'summer' ? paleTexture('zen-hydrangea', bloomTexture()) : sprigTexture()
const bloomTexture = () => paintedTexture('zen-azalea-bloom', 512, (context, size, random) => {
    context.drawImage(sprigTexture(true).userData.canvas, 0, 0)
    for (let index = 0; index < 150; index += 1) {
        const angle = random() * Math.PI * 2
        const r = Math.sqrt(random()) * 0.42 * size
        const s = 13 + random() * 9
        context.save()
        context.translate(size / 2 + Math.cos(angle) * r, size * 0.45 + Math.sin(angle) * r * 0.9)
        context.rotate(random() * 6)
        for (let petal = 0; petal < 5; petal += 1) {
            context.rotate(Math.PI * 2 / 5)
            context.fillStyle = ['#e8488c', '#f06aa4', '#f890bc', '#d8387c'][Math.floor(index / 38)]
            context.beginPath(); context.ellipse(0, -s * 0.55, s * 0.34, s * 0.58, 0, 0, Math.PI * 2); context.fill()
        }
        context.fillStyle = '#a81e58'
        context.beginPath(); context.arc(0, 0, s * 0.18, 0, Math.PI * 2); context.fill()
        context.restore()
    }
})

export function Azaleas({ theme }) {
    const geometry = useMemo(() => zenAzaleas(theme), [theme])
    const material = useMemo(() => windyFoliage(azaleaPicture(), { air: ZEN_AIR, bend: [0.05, 1.3, 0.02], through: 0.5 }, { color: new THREE.Color(...AZALEA_LIGHT[SEASON.season]) }), [])
    useLayoutEffect(() => () => material.dispose(), [material])
    return geometry && <mesh name="azaleas" geometry={geometry} material={material} />
}

// --------------------------------------------------------------------- koi

// Koi circling under the water. Food on the surface draws them: they race
// over, nose up to it, and drift back to their rounds when it is gone. Each
// eases toward where it should be, turns to face the way it is going, and
// steers round the bridge's piers.
const KOI_DEPTH = WATER_Y - 0.1
export function Koi({ center, radius, bounds, feed, piers = [] }) {
    const fish = useMemo(() => Array.from({ length: 6 }, (_, index) => koiGeometry(index, index * 3.7 + 1)), [])
    // One program for all of them, each its own beat.
    const materials = useMemo(() => fish.map(() => koiMaterial({ emissive: '#ffffff', emissiveIntensity: 0.05 })), [fish])
    useLayoutEffect(() => () => { fish.forEach(body => body.dispose()); materials.forEach(material => material.dispose()) }, [fish, materials])
    const refs = useRef([])
    const motion = useMemo(() => fish.map((_, index) => ({ x: 0, z: 0, heading: 0, placed: false, beat: index * 2, pace: 0, turn: 0 })), [fish])
    useFrame(({ clock }, delta) => {
        const dt = Math.min(delta, 0.05)
        const now = clock.elapsedTime
        const age = now - feed.start
        const pull = THREE.MathUtils.smoothstep(age, 0.2, 1.8) * (1 - THREE.MathUtils.smoothstep(age, 7.2, 10.5))
        const follow = 1 - Math.exp(-dt * 5)
        refs.current.forEach((koi, index) => {
            if (!koi) return
            // A few strong strokes, then a long glide: its place on the round runs ahead and lags.
            const t = now * (0.2 + index * 0.03) + 0.42 * Math.sin(now * (0.47 + index * 0.05) + index * 2.3) + index * 1.3
            const dir = index % 2 ? 1 : -1
            let x = center[0] + Math.cos(t * dir) * radius[0] * (0.55 + 0.1 * index)
            let z = center[1] + Math.sin(t * dir) * radius[1] * (0.55 + 0.08 * index)
            if (pull > 0) {
                // Milling round the food, each at its own distance.
                const a = index * Math.PI * 0.4 + now * 0.55 * dir
                const r = 0.38 + 0.12 * index
                x = THREE.MathUtils.lerp(x, feed.x + Math.cos(a) * r, pull)
                z = THREE.MathUtils.lerp(z, feed.z + Math.sin(a) * r, pull)
            }
            // Kept inside the water, and round the piers.
            const out = Math.hypot((x - center[0]) / bounds[0], (z - center[1]) / bounds[1])
            if (out > 1) {
                x = center[0] + (x - center[0]) / out
                z = center[1] + (z - center[1]) / out
            }
            for (const [px, pz] of piers) {
                const dx = x - px
                const dz = z - pz
                const d = Math.hypot(dx, dz)
                if (d < 0.42 && d > 1e-4) { x = px + dx / d * 0.42; z = pz + dz / d * 0.42 }
            }
            const state = motion[index]
            if (!state.placed) Object.assign(state, { x, z, placed: true })
            const vx = x - state.x
            const vz = z - state.z
            state.x += vx * follow
            state.z += vz * follow
            if (Math.hypot(vx, vz) > 0.002) {
                const turn = Math.atan2(-vx, -vz) - state.heading
                const eased = Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 4.5)
                state.heading += eased
                state.turn += (THREE.MathUtils.clamp(eased / Math.max(dt, 1e-3) * 0.55, -1, 1) - state.turn) * Math.min(1, dt * 5)
            }
            // The tail beats as hard as it is going.
            const speed = Math.hypot(vx, vz) * follow / Math.max(dt, 1e-3)
            state.pace += (speed - state.pace) * Math.min(1, dt * 4)
            const hard = THREE.MathUtils.clamp(0.16 + state.pace * 1.5, 0, 1)
            state.beat += dt * (2.6 + 13 * hard)
            materials[index].userData.swim.value.set(state.beat, hard, state.turn)
            // Deeper on their rounds, up under the surface (mouths at it) when fed.
            koi.position.set(state.x, KOI_DEPTH - 0.035 * (1 - pull) * (0.5 + 0.5 * Math.sin(now * 0.23 + index * 1.9)) + 0.075 * pull + 0.01 * Math.sin(now * 0.7 + index), state.z)
            // Leaning into its turns, nose up when it feeds.
            koi.rotation.set(0.3 * pull, state.heading, 0.35 * state.turn, 'YXZ')
        })
    })
    return <group name="koi">
        {fish.map((body, index) => <mesh key={index} ref={element => { refs.current[index] = element }} geometry={body} material={materials[index]} />)}
    </group>
}

// Warmed in idle time (this module is fetched ahead, on the approach).
prebuildWhenIdle([() => zenAzaleas(museumPhotoTheme('zen'))])
