import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Glow, paintedTexture, reliefMaps, rockGeometry, seeded } from '../kit'
import { playMuseumSound } from '../../museumSound'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { asset, compose, merge, part } from './forestZenGeometry'
import { WATER_Y, koiGeometry } from './zenShapes'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'

// The Moon Garden's water features and planting: the tsukubai (a hollowed
// stone basin fed by a bamboo pipe, a ladle across it), the shishi-odoshi
// that tips and knocks, cloud-pruned azaleas and the koi.

// --------------------------------------------------------------- tsukubai

export function Tsukubai({ obstacle, active, bamboo }) {
    const [x, , z] = obstacle.position
    useMuseumSoundEmitter('water', [x + 0.24, 0.5, z], { reach: 8, active })
    const water = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0a1424', roughness: 0.04, metalness: 0.5, transparent: true, opacity: 0.92 }), [])
    const fall = useMemo(() => new THREE.MeshBasicMaterial({ color: '#cfe0ff', transparent: true, opacity: 0.5, depthWrite: false }), [])
    const dark = useMemo(() => new THREE.MeshStandardMaterial({ color: '#16120c', roughness: 0.9 }), [])
    useLayoutEffect(() => () => { water.dispose(); fall.dispose(); dark.dispose() }, [water, fall, dark])
    // The pipe: from the post's top, out over the bowl, its end just past the lip.
    const pipeFrom = [0.95, 0.8]
    const pipeTo = [0.24, 0.74]
    const pipeLength = Math.hypot(pipeFrom[0] - pipeTo[0], pipeFrom[1] - pipeTo[1])
    const pipeTilt = Math.atan2(pipeFrom[1] - pipeTo[1], pipeFrom[0] - pipeTo[0])
    return <group name="basin" position={[x, 0, z]}>
        <mesh material={water} position={[0, 0.43, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.3, 28]} /></mesh>
        {/* The kakei: a bamboo post and pipe, the water falling from its open end. */}
        <mesh material={bamboo} position={[pipeFrom[0], 0.43, 0]}><cylinderGeometry args={[0.05, 0.055, 0.86, 12]} /></mesh>
        <mesh material={dark} position={[pipeFrom[0], 0.862, 0]}><circleGeometry args={[0.048, 12]} /></mesh>
        <mesh material={bamboo} position={[(pipeFrom[0] + pipeTo[0]) / 2, (pipeFrom[1] + pipeTo[1]) / 2, 0]} rotation={[0, 0, Math.PI / 2 + pipeTilt]}>
            <cylinderGeometry args={[0.032, 0.032, pipeLength, 12, 1, true]} />
        </mesh>
        <mesh material={dark} position={[pipeTo[0] + 0.001, pipeTo[1], 0]} rotation={[0, -Math.PI / 2, 0]}><circleGeometry args={[0.03, 12]} /></mesh>
        {[0.3, 0.62].map(t => <mesh key={t} material={bamboo} position={[THREE.MathUtils.lerp(pipeTo[0], pipeFrom[0], t), THREE.MathUtils.lerp(pipeTo[1], pipeFrom[1], t), 0]}
            rotation={[0, 0, Math.PI / 2 + pipeTilt]}><cylinderGeometry args={[0.037, 0.037, 0.02, 12]} /></mesh>)}
        <mesh material={fall} position={[pipeTo[0] + 0.02, (pipeTo[1] - 0.02 + 0.43) / 2, 0]}><cylinderGeometry args={[0.007, 0.011, pipeTo[1] - 0.02 - 0.43, 6, 1, true]} /></mesh>
        <Glow position={[pipeTo[0], 0.47, 0]} color="#9fb8ff" size={0.35} opacity={0.35} />
        {/* The hishaku: its cup resting on the lip, the handle across the bowl. */}
        <group position={[-0.37, 0.48, 0.1]} rotation={[0, -0.35, 0]}>
            <mesh material={bamboo} position={[0, 0.036, 0]}><cylinderGeometry args={[0.042, 0.04, 0.07, 14, 1, true]} /></mesh>
            <mesh material={bamboo} position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.04, 14]} /></mesh>
            <mesh material={dark} position={[0, 0.066, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.038, 14]} /></mesh>
            <mesh material={bamboo} position={[0.36, 0.012, 0]} rotation={[0, 0, Math.PI / 2 - 0.025]}><cylinderGeometry args={[0.009, 0.009, 0.62, 6]} /></mesh>
        </group>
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
    const { tube, stone, stoneScale } = useMemo(() => {
        const tube = rockerGeometry()
        const stone = rockGeometry(222, 1, 2, 0.6)
        stone.computeBoundingBox()
        // The stone's top meets the tube's underside where it rests.
        const restBottom = PIVOT_Y - CLOSED_Z * 0.96 * Math.sin(REST) - TUBE_R / Math.cos(REST)
        const stoneScale = [0.2, (restBottom - 0.02) / stone.boundingBox.max.y, 0.18]
        return { tube, stone, stoneScale }
    }, [])
    const dark = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a2216', roughness: 0.9, side: THREE.DoubleSide }), [])
    const fall = useMemo(() => new THREE.MeshBasicMaterial({ color: '#cfe0ff', transparent: true, opacity: 0.5, depthWrite: false }), [])
    useLayoutEffect(() => () => { tube.outer.dispose(); tube.inner.dispose(); stone.dispose(); dark.dispose(); fall.dispose() }, [tube, stone, dark, fall])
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
        {/* Two posts with the pivot pin through them. */}
        {[-1, 1].map(side => <group key={side}>
            <mesh material={bamboo} position={[side * 0.085, 0.28, 0]}><cylinderGeometry args={[0.03, 0.032, 0.56, 10]} /></mesh>
            <mesh material={dark} position={[side * 0.085, 0.561, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.028, 10]} /></mesh>
        </group>)}
        <mesh material={bamboo} position={[0, PIVOT_Y, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.008, 0.008, 0.23, 6]} /></mesh>
        <group ref={rocker} position={[0, PIVOT_Y, 0]}>
            <mesh geometry={tube.outer} material={bamboo} />
            <mesh geometry={tube.inner} material={dark} />
            <mesh material={bamboo} position={[0, 0, CLOSED_Z]}><circleGeometry args={[TUBE_R, 14]} /></mesh>
            <mesh material={bamboo} position={[0, 0, (CLOSED_Z + MOUTH_Z) / 2 + 0.12]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[TUBE_R, 0.004, 5, 14]} /></mesh>
        </group>
        {/* The spout: a post behind, a short pipe angled down over the mouth. */}
        <mesh material={bamboo} position={[0, 0.5, -0.72]}><cylinderGeometry args={[0.045, 0.05, 1.0, 12]} /></mesh>
        <mesh material={dark} position={[0, 1.001, -0.72]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.042, 12]} /></mesh>
        <mesh material={bamboo} position={[0, 0.9, -0.58]} rotation={[Math.PI / 2 - 0.55, 0, 0]}><cylinderGeometry args={[0.022, 0.022, 0.3, 10, 1, true]} /></mesh>
        <mesh material={fall} position={[0, (0.82 + mouthY) / 2, -0.47]}><cylinderGeometry args={[0.005, 0.008, 0.82 - mouthY, 6, 1, true]} /></mesh>
    </group>
}

// ----------------------------------------------------------------- azaleas

// Clipped azaleas: dense little leaves with clusters of blossom.
const azaleaTexture = () => paintedTexture('zen-azalea', 512, (context, size, random) => {
    context.fillStyle = '#24381a'
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 5200; index += 1) {
        const x = random() * size
        const y = random() * size
        context.save()
        context.translate(x, y)
        context.rotate(random() * Math.PI * 2)
        context.fillStyle = ['#2e4a20', '#3a5a28', '#466a30', '#203414', '#52763a'][Math.floor(random() * 5)]
        context.beginPath(); context.ellipse(0, 0, 5 + random() * 3, 2.2 + random(), 0, 0, Math.PI * 2); context.fill()
        context.restore()
    }
    for (let cluster = 0; cluster < 70; cluster += 1) {
        const cx = random() * size
        const cy = random() * size
        const colour = ['#e8508a', '#f07aa8', '#d8306a', '#f8c0d8'][Math.floor(random() * 4)]
        for (let bloom = 0; bloom < 6; bloom += 1) {
            const x = cx + (random() - 0.5) * 22
            const y = cy + (random() - 0.5) * 22
            context.fillStyle = colour
            for (let petal = 0; petal < 5; petal += 1) {
                const a = petal / 5 * Math.PI * 2
                context.beginPath(); context.arc(x + Math.cos(a) * 3.2, y + Math.sin(a) * 3.2, 3, 0, Math.PI * 2); context.fill()
            }
        }
    }
}, { repeat: [3, 2] })

// A cloud-pruned mound: a soft dome with a leafy, lumpy surface.
function cloudDome(random) {
    const geometry = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.62)
    const position = geometry.getAttribute('position')
    const phases = [random() * 6, random() * 6, random() * 6]
    for (let index = 0; index < position.count; index += 1) {
        const x = position.getX(index)
        const y = position.getY(index)
        const z = position.getZ(index)
        const k = 1 + 0.05 * Math.sin(x * 9 + phases[0]) * Math.sin(z * 8 + phases[1]) + 0.03 * Math.sin(y * 14 + phases[2] + x * 5)
        position.setXYZ(index, x * k, y * k - 0.3, z * k)
    }
    geometry.computeVertexNormals()
    return geometry
}

// Built once per theme (first in idle time, below)
// and kept, so stepping into the garden does not wait on it.
const azaleaSets = new Map()

function zenAzaleas(theme) {
    if (!azaleaSets.has(theme.id)) azaleaSets.set(theme.id, buildAzaleas(theme))
    return azaleaSets.get(theme.id)
}

function buildAzaleas(theme) {
    {
        const random = seeded(1717)
        const parts = []
        theme.obstacles.slice(16, 22).forEach(({ position: [x, , z], size: [w, , d] }, index) => {
            asset(`azalea-${index}`)
            // Three to five rounded clouds, the biggest in the middle, inside the footprint.
            const count = 3 + Math.floor(random() * 3)
            for (let cloud = 0; cloud < count; cloud += 1) {
                const main = cloud === 0
                const r = main ? 0.46 : 0.24 + random() * 0.12
                const a = cloud * 2.4 + random()
                const reach = main ? 0 : (w / 2 - r) * (0.6 + random() * 0.4)
                const at = [x + Math.cos(a) * reach, 0, z + Math.sin(a) * reach * (d / w)]
                const tint = new THREE.Color(index % 2 ? '#ffffff' : '#e8ece0').multiplyScalar(0.85 + random() * 0.2)
                parts.push(part(cloudDome(random), compose(at, [0, random() * 6, 0], [r * 1.05, r * (main ? 1.3 : 1.1), r]), tint,
                    (color, point, normal) => color.multiplyScalar(0.55 + 0.45 * Math.max(0, normal.y))))
            }
        })
        return parts.length ? merge(parts) : null
    }
}

export function Azaleas({ theme }) {
    const geometry = useMemo(() => zenAzaleas(theme), [theme])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ map: azaleaTexture(), ...reliefMaps(azaleaTexture(), { strength: 4, roughness: [0.95, 0.75] }), vertexColors: true }), [])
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
    const material = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, side: THREE.DoubleSide, emissive: '#ffffff', emissiveIntensity: 0.035 }), [])
    useLayoutEffect(() => () => { fish.forEach(({ body, tail }) => { body.dispose(); tail.dispose() }); material.dispose() }, [fish, material])
    const refs = useRef([])
    const tails = useRef([])
    const motion = useMemo(() => fish.map(() => ({ x: 0, z: 0, heading: 0, placed: false })), [fish])
    useFrame(({ clock }, delta) => {
        const dt = Math.min(delta, 0.05)
        const now = clock.elapsedTime
        const age = now - feed.start
        const pull = THREE.MathUtils.smoothstep(age, 0.2, 1.8) * (1 - THREE.MathUtils.smoothstep(age, 7.2, 10.5))
        const follow = 1 - Math.exp(-dt * 5)
        refs.current.forEach((koi, index) => {
            if (!koi) return
            const t = now * (0.22 + index * 0.035) + index * 1.3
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
                state.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 7)
            }
            // Deeper on their rounds, up under the surface (mouths at it) when fed.
            koi.position.set(state.x, KOI_DEPTH + 0.075 * pull + 0.01 * Math.sin(now * 0.7 + index), state.z)
            koi.rotation.y = state.heading
            const tail = tails.current[index]
            if (tail) tail.rotation.y = Math.sin(now * (6 + 7 * pull) + index) * 0.4
        })
    })
    return <group name="koi">
        {fish.map(({ body, tail }, index) => <group key={index} ref={element => { refs.current[index] = element }}>
            <mesh geometry={body} material={material} />
            <group ref={element => { tails.current[index] = element }} position={[0, 0, 0.27]}><mesh geometry={tail} material={material} /></group>
        </group>)}
    </group>
}

// Warm these while the visitor is still on the other side of the print:
// this module is fetched ahead, on the approach.
function whenIdle(callback) {
    if (typeof window === 'undefined') return
    if (window.requestIdleCallback) window.requestIdleCallback(callback, { timeout: 4000 })
    else window.setTimeout(callback, 300)
}

whenIdle(() => {
    const theme = museumPhotoTheme('zen')
    if (theme) zenAzaleas(theme)
})
