/* eslint-disable react-hooks/immutability -- Light panels and holograms animate in place. */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, Glow, glowTexture, Instances, LightBeam, Particles, PhotoScreen, paintedTexture, reliefMaps, seeded, signTexture, speckle, surfaceDetail, useTime } from '../kit'
import { useMuseumProp } from '../../useMuseumProp'
import { useMuseumSoundEmitter } from '../../useMuseumSoundEmitter'
import { playMuseumSound } from '../../museumSound'
import StarshipLife from './StarshipLife'
import { fitText } from './auroraStarshipParts'
import { Glows, useCooldown, useGlowSprite } from './auroraStarshipGlows'
import { benchGeometry, chairGeometries, consoleBody, consoleFittings, crateGeometry, crateLabels, emitterBase, extinguisherCabinet, helmetGeometry, holotableFittings, holotablePedestal, lockerGeometry, onFace, planterGeometry,
    deckPaint, pylonGeometry, shuttleClearance, stagePanels, toolChestGeometry } from './starshipParts'
import { asteroidGeometry, hologramMaterial, keyLampMaterial, keysTexture, passingTraffic, PLANET, RINGS, runwayMaterial, shipModel, SPACE, STATION_HOLO, STATION_SCREEN, tableMaterial, WORLD_VERTEX } from './starshipDisplays'
import { prefersReducedMotion, useHappenings, useSeason } from './roomLife'
import { prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { createPair, PairPlaces } from './PairPlaces'
import { PhotoLight } from './PhotoLight'
import { StarshipMoments } from './StarshipMoments'
import { bulkheadGeometry, cableTrayGeometry, CORE, coreGeometry, coreMaterial, greebleGeometry, hullLivery, NACELLE, nacelleGeometry, stationGeometry, ribGeometry } from './starshipHull'

// What happens on its own (StarshipLife.jsx).
const HAPPENINGS = [
    { id: 'starship-shuttle', every: 270, seconds: 42 },
    { id: 'starship-comet', every: 330, seconds: 50 },
    { id: 'starship-announce', every: 240, seconds: 12 },
    { id: 'starship-flyby', every: 3600, seconds: 70 },
]

// Observation Deck: the bridge of a starship. The photo hangs as a hologram
// before a great window onto a nebula and a ringed planet. The hull's ribs
// frame tall side windows onto an asteroid field; crew stations with chairs
// and floating displays line the walls.

const SKY = { top: '#02030a', bottom: '#070a1c', horizon: '#0d1030' }

// The hull's cross-section, one side (x > 0): the lower wall, the sloped
// window band, the cove and the ceiling's edge. Mirrored for the other side.
const LOWER = [7.7, 1.3]
const WINDOW_TOP = [6.7, 5.0]
const COVE_TOP = [5.2, 6.6]
const FRONT = -20.3
const BACK = 0.4
const RIBS = [-1.0, -3.6, -6.2, -8.8, -11.4, -14.0, -16.6, -19.2]
// Window bays between ribs ([from, to] along z); the rest are solid hull.
const WINDOWS = [[-3.6, -6.2], [-6.2, -8.8], [-11.4, -14.0], [-14.0, -16.6], [-16.6, -19.2], [-19.2, FRONT]]
const STATIONS = [-6.5, -13.2]

// ------------------------------------------------------------------ helpers

const UP = new THREE.Vector3(0, 1, 0)

// One geometry from many placed parts: { geometry, position, rotation, scale }
// or { geometry, from, to } for a beam stretched between two points.
function merge(parts) {
    const matrix = new THREE.Matrix4()
    const quaternion = new THREE.Quaternion()
    const euler = new THREE.Euler()
    const scale = new THREE.Vector3()
    const position = new THREE.Vector3()
    return mergeGeometries(parts.map(part => {
        if (part.from) {
            const a = new THREE.Vector3(...part.from)
            const b = new THREE.Vector3(...part.to)
            const direction = b.clone().sub(a)
            quaternion.setFromUnitVectors(UP, direction.clone().normalize())
            position.copy(a).add(b).multiplyScalar(0.5)
            scale.set(1, direction.length(), 1)
        } else {
            euler.set(...(part.rotation ?? [0, 0, 0]))
            quaternion.setFromEuler(euler)
            const s = part.scale ?? 1
            scale.set(...(Array.isArray(s) ? s : [s, s, s]))
            position.set(...(part.position ?? [0, 0, 0]))
        }
        return part.geometry.clone().applyMatrix4(matrix.compose(position, quaternion, scale))
    }))
}

// A flat quad through four corners, its UVs in metres / `tile`.
function quad(a, b, c, d, tile = 4) {
    const geometry = new THREE.BufferGeometry()
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    const ad = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2])
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...d], 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, ab / tile, 0, ab / tile, ad / tile, 0, ad / tile], 2))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    geometry.computeVertexNormals()
    return geometry
}

// A strip of the hull between two cross-section points, from z0 to z1.
const strip = (side, [x1, y1], [x2, y2], z0, z1) => quad([side * x1, y1, z0], [side * x1, y1, z1], [side * x2, y2, z1], [side * x2, y2, z0])

function scaleUV(geometry, u, v) {
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getX(index) * u, uv.getY(index) * v)
    return geometry
}

// ----------------------------------------------------------------- textures

// Hull plating, four metres a tile: a few great plates of one quiet grey,
// tight double seams between them, flush bolts, and one louvre and one access
// hatch to the tile. (Colour and lettering are set over it: see hullLivery.)
const hullTexture = () => paintedTexture('ship-hull-3', 1024, (context, size, random) => {
    speckle(context, size, random, { base: '#69727f', flecks: ['#6d7683', '#656e7a', '#717a87'], count: 9000,
        blotches: [['rgba(0,0,0,0.07)', 16, 160], ['rgba(255,255,255,0.03)', 14, 150]] })
    const plates = [[0, 0, 640, 452], [640, 0, 384, 452], [0, 452, 384, 572], [384, 452, 640, 572]]
    plates.forEach(([x, y, w, h], index) => {
        context.fillStyle = ['rgba(255,255,255,0.07)', 'rgba(0,0,0,0.1)', 'rgba(0,0,0,0.04)', 'rgba(255,255,255,0.03)'][index]
        context.fillRect(x, y, w, h)
        // Rolled a little hollow: lighter across the middle, dimmer at the foot.
        const roll = context.createLinearGradient(0, y, 0, y + h)
        roll.addColorStop(0, 'rgba(255,255,255,0.05)'); roll.addColorStop(0.5, 'rgba(255,255,255,0)'); roll.addColorStop(1, 'rgba(8,10,16,0.24)')
        context.fillStyle = roll
        context.fillRect(x, y, w, h)
        // The seam, and a step inside it.
        context.fillStyle = '#14171c'
        context.fillRect(x, y, w, 7); context.fillRect(x, y, 7, h)
        context.fillStyle = 'rgba(255,255,255,0.22)'
        context.fillRect(x + 7, y + 7, w - 7, 3); context.fillRect(x + 7, y + 7, 3, h - 7)
        context.strokeStyle = 'rgba(12,15,20,0.45)'
        context.lineWidth = 3
        context.strokeRect(x + 30, y + 30, w - 53, h - 53)
        for (const [bx, by] of [[x + 19, y + 19], [x + w - 12, y + 19], [x + 19, y + h - 12], [x + w - 12, y + h - 12], [x + w / 2, y + 19], [x + w / 2, y + h - 12]]) {
            context.fillStyle = 'rgba(0,0,0,0.5)'
            context.beginPath(); context.arc(bx + 1, by + 1, 5, 0, Math.PI * 2); context.fill()
            context.fillStyle = '#8f96a2'
            context.beginPath(); context.arc(bx, by, 4, 0, Math.PI * 2); context.fill()
        }
    })
    // The louvre, low in the tall plate.
    for (let row = 0; row < 6; row += 1) {
        context.fillStyle = '#0d0f13'
        context.fillRect(74, 806 + row * 24, 236, 12)
        context.fillStyle = 'rgba(255,255,255,0.13)'
        context.fillRect(74, 818 + row * 24, 236, 3)
    }
    // The hatch, round-cornered, with its two latches.
    context.fillStyle = 'rgba(0,0,0,0.13)'
    context.strokeStyle = '#1b1f26'
    context.lineWidth = 6
    context.beginPath(); context.roundRect(724, 116, 216, 216, 34); context.fill(); context.stroke()
    context.fillStyle = '#2b3038'
    context.fillRect(748, 206, 14, 40); context.fillRect(902, 206, 14, 40)
    // Streaks from the seams, and long fine scratches.
    for (let index = 0; index < 26; index += 1) {
        const [x, y, l] = [random() * size, [0, 452][index % 2] + 8, 40 + random() * 150]
        const run = context.createLinearGradient(0, y, 0, y + l)
        run.addColorStop(0, 'rgba(14,16,22,0.22)'); run.addColorStop(1, 'rgba(14,16,22,0)')
        context.fillStyle = run
        context.fillRect(x, y, 3 + random() * 8, l)
    }
    for (let index = 0; index < 90; index += 1) {
        const [x, y, angle, length] = [random() * size, random() * size, random() * Math.PI, 10 + random() * 70]
        context.strokeStyle = `rgba(230,235,245,${0.03 + random() * 0.07})`
        context.lineWidth = 1
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length); context.stroke()
    }
})

// Deck plates, a metre square: anti-slip studs, vent grilles and bolts.
const deckTexture = () => paintedTexture('ship-deck4', 1024, (context, size, random) => {
    speckle(context, size, random, { base: '#363d48', flecks: ['#3e4652', '#2f3540', '#48515e', '#282e37'], count: 22000,
        blotches: [['rgba(0,0,0,0.1)', 24, 100]] })
    const cell = size / 4
    for (let px = 0; px < 4; px += 1) for (let py = 0; py < 4; py += 1) {
        const x = px * cell
        const y = py * cell
        const kind = (px * 3 + py * 5 + Math.floor(random() * 2)) % 5
        // No two plates quite the same grey; one in five is a dark rubber tread.
        const tone = random()
        context.fillStyle = tone < 0.2 ? 'rgba(8,10,14,0.55)' : tone > 0.68 ? `rgba(168,182,200,${0.1 + random() * 0.14})` : `rgba(0,0,0,${random() * 0.16})`
        context.fillRect(x, y, cell, cell)
        if (kind === 0) {
            for (let row = 0; row < 7; row += 1) {
                context.fillStyle = '#0c0e12'
                context.fillRect(x + 30, y + 30 + row * 28, cell - 60, 12)
                context.fillStyle = 'rgba(255,255,255,0.1)'
                context.fillRect(x + 30, y + 42 + row * 28, cell - 60, 2)
            }
        } else if (kind < 3) {
            for (let gy = 22; gy < cell - 14; gy += 18) for (let gx = 22; gx < cell - 14; gx += 18) {
                context.fillStyle = 'rgba(0,0,0,0.45)'
                context.beginPath(); context.arc(x + gx + 1, y + gy + 1, 4, 0, Math.PI * 2); context.fill()
                context.fillStyle = '#4a525e'
                context.beginPath(); context.arc(x + gx, y + gy, 3.6, 0, Math.PI * 2); context.fill()
            }
        } else {
            // The smooth ones: a lift-out hatch, its corners cut, with a recessed ring at two ends, a stencilled number and the scuffs of years of boots.
            const [m, cut] = [26, 26]
            const outline = inset => { context.beginPath(); for (const [ox, oy] of [[cut, 0], [cell - 2 * m - cut, 0], [cell - 2 * m, cut], [cell - 2 * m, cell - 2 * m - cut], [cell - 2 * m - cut, cell - 2 * m], [cut, cell - 2 * m], [0, cell - 2 * m - cut], [0, cut]]) context.lineTo(x + m + inset + ox, y + m + inset + oy); context.closePath() }
            outline(2); context.strokeStyle = 'rgba(255,255,255,0.2)'; context.lineWidth = 3; context.stroke()
            outline(0); context.strokeStyle = '#0a0c0f'; context.lineWidth = 5; context.stroke()
            for (const ry of [y + 58, y + cell - 58]) {
                context.fillStyle = '#0c0f13'; context.beginPath(); context.ellipse(x + cell / 2, ry, 24, 11, 0, 0, Math.PI * 2); context.fill()
                context.strokeStyle = '#8b95a1'; context.lineWidth = 4; context.beginPath(); context.arc(x + cell / 2, ry - 2, 8, 0, Math.PI * 2); context.stroke()
            }
            context.save(); context.translate(x + cell / 2, y + cell / 2); context.fillStyle = 'rgba(206,216,228,0.5)'; context.font = 'bold 34px Arial, sans-serif'; context.textAlign = 'center'; context.textBaseline = 'middle'
            context.fillText(`${'ABCD'[px]}-${py + 1}${kind}`, 0, 0); context.restore()
            for (let scuff = 0; scuff < 26; scuff += 1) {
                const [sx, sy] = [x + 34 + random() * (cell - 68), y + 34 + random() * (cell - 68)]
                context.strokeStyle = `rgba(${random() < 0.5 ? '190,200,212' : '6,8,11'},${0.08 + random() * 0.16})`; context.lineWidth = 1 + random() * 5
                context.beginPath(); context.arc(sx, sy, 10 + random() * 26, random() * 6, 0.4 + random() * 6); context.stroke()
            }
        }
        context.fillStyle = '#0a0c0f'
        context.fillRect(x, y, cell, 5); context.fillRect(x, y, 5, cell)
        context.fillStyle = 'rgba(255,255,255,0.13)'
        context.fillRect(x + 5, y + 5, cell - 5, 2); context.fillRect(x + 5, y + 5, 2, cell - 5)
        for (const [bx, by] of [[x + 13, y + 13], [x + cell - 10, y + 13], [x + 13, y + cell - 10], [x + cell - 10, y + cell - 10]]) {
            context.fillStyle = '#7d8590'
            context.beginPath(); context.arc(bx, by, 4, 0, Math.PI * 2); context.fill()
        }
    }
    for (let index = 0; index < 220; index += 1) {
        const x = random() * size
        const y = random() * size
        const angle = random() * Math.PI
        const length = 8 + random() * 50
        context.strokeStyle = random() < 0.5 ? `rgba(220,230,240,${0.04 + random() * 0.08})` : `rgba(0,0,0,${0.1 + random() * 0.15})`
        context.lineWidth = 1
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length); context.stroke()
    }
})

const crateTexture = () => paintedTexture('ship-crate', 512, (context, size, random) => {
    speckle(context, size, random, { base: '#c8ccd0', flecks: ['#b8bcc2', '#d6dade', '#a9aeb5'], count: 5000,
        blotches: [['rgba(0,0,0,0.18)', 16, 60]] })
    // Ribbed frame round each face.
    context.fillStyle = '#7a7f86'
    context.fillRect(0, 0, size, 40); context.fillRect(0, size - 40, size, 40); context.fillRect(0, 0, 40, size); context.fillRect(size - 40, 0, 40, size)
    context.fillStyle = 'rgba(0,0,0,0.5)'
    context.fillRect(40, 40, size - 80, 4); context.fillRect(40, 40, 4, size - 80)
    context.fillStyle = 'rgba(255,255,255,0.3)'
    context.fillRect(40, size - 44, size - 80, 4); context.fillRect(size - 44, 40, 4, size - 80)
    // Hazard corner plates.
    for (const [x, y] of [[0, 0], [size - 70, 0], [0, size - 70], [size - 70, size - 70]]) {
        context.fillStyle = '#d4a017'
        context.fillRect(x, y, 70, 70)
        context.fillStyle = '#1a1a1a'
        for (let k = 0; k < 3; k += 1) { context.beginPath(); context.moveTo(x + k * 24, y); context.lineTo(x + k * 24 + 12, y); context.lineTo(x, y + k * 24 + 12); context.lineTo(x, y + k * 24); context.fill() }
    }
    // Pressed ribs across the panel, and scuffs.
    for (let y = 110; y < size - 100; y += 46) {
        context.fillStyle = 'rgba(0,0,0,0.22)'
        context.fillRect(60, y + 14, size - 120, 4)
        context.fillStyle = 'rgba(255,255,255,0.22)'
        context.fillRect(60, y, size - 120, 3)
    }
    for (let index = 0; index < 60; index += 1) {
        context.strokeStyle = `rgba(${random() < 0.5 ? '20,20,20' : '240,240,240'},${0.08 + random() * 0.12})`
        context.lineWidth = 1 + random() * 2
        const x = random() * size
        const y = random() * size
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + (random() - 0.5) * 50, y + (random() - 0.5) * 12); context.stroke()
    }
})

// A crate's shipping label, drawn in the canvas's top 512 x 323 (the
// label's proportions); the text is fitted inside its margins.
const crateLabelTexture = () => paintedTexture('ship-crate-label', 512, (context, size, random) => {
    const h = 323
    context.fillStyle = '#e9ebe6'
    context.fillRect(0, 0, size, h)
    context.fillStyle = '#c8961c'
    context.fillRect(0, 0, size, 40)
    context.fillStyle = '#16181c'
    fitText(context, 'CARGO', { x: 26, y: 92, width: size - 52, size: 84, weight: 800, family: 'Arial, sans-serif', align: 'left' })
    fitText(context, 'DECK 3  ·  BAY 07  ·  43-7A', { x: 26, y: 156, width: size - 52, size: 32, weight: 700, family: 'Arial, sans-serif', align: 'left' })
    fitText(context, 'NET 120 KG    HANDLE WITH CARE', { x: 26, y: 192, width: size - 52, size: 24, weight: 600, family: 'Arial, sans-serif', align: 'left' })
    for (let bar = 0; bar < 64; bar += 1) {
        if (random() < 0.35) continue
        context.fillRect(26 + bar * 7, 214, 3 + Math.floor(random() * 3), 88)
    }
    context.strokeStyle = '#16181c'
    context.lineWidth = 5
    context.strokeRect(3, 3, size - 6, h - 6)
}, { repeat: [1, 1] })

// ------------------------------------------------------------------ planet

const ATMOSPHERE = /* glsl */`
varying vec3 vNormalView; uniform vec3 colour;
void main() {
    float rim = pow(1.0 - abs(vNormalView.z), 3.0);
    gl_FragColor = vec4(colour * rim * 1.6, rim);
}`

function Planet({ drive }) {
    const root = useRef(null)
    useFrame(() => {
        if (!root.current) return
        // Shrunk about its own centre it reads as far off; it swells back on arrival.
        const scale = drive.current.planet
        root.current.visible = scale > 0.02
        root.current.scale.setScalar(Math.max(scale, 0.001))
    })
    // From ahead and to the right, so night lies across the limb nearest the ship.
    const sunDirection = useMemo(() => new THREE.Vector3(0.86, 0.38, 0.3).normalize(), [])
    // The small moon: dusty regolith, cratered (in its own space, as the planet turns).
    const moon = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#8e8f96', roughness: 1, fog: false }), 'stone',
        { local: true, scale: 0.9, mottle: 0.5, pits: 0.7, cracks: 0.3, grime: 0.4, bump: 1.2 }), [])
    const surface = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, sunDirection: { value: sunDirection } },
        vertexShader: 'varying vec3 vNormalWorld; varying vec3 vLocal; void main(){ vLocal = position; vNormalWorld = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: PLANET, fog: false,
    }), [sunDirection])
    const atmosphere = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { colour: { value: new THREE.Color('#ffb98a') } },
        vertexShader: 'varying vec3 vNormalView; void main(){ vNormalView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: ATMOSPHERE, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, fog: false,
    }), [])
    const ring = useMemo(() => new THREE.RingGeometry(46, 74, 128, 1), [])
    const ringMaterial = useMemo(() => new THREE.ShaderMaterial({
        vertexShader: 'varying vec2 vPosition; void main(){ vPosition = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: RINGS,
        transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false,
    }), [])
    const group = useRef(null)
    useTime([surface])
    useFrame((_, delta) => { if (group.current) group.current.rotation.y += Math.min(delta, 0.05) * 0.024 })
    return <group ref={root} position={[-38, -14, -125]} rotation={[0.25, 0, 0.32]}>
        <group ref={group}>
            <mesh material={surface}><sphereGeometry args={[36, 72, 48]} /></mesh>
        </group>
        <mesh material={atmosphere} scale={1.06}><sphereGeometry args={[36, 64, 48]} /></mesh>
        <mesh geometry={ring} material={ringMaterial} rotation={[Math.PI / 2 - 0.2, 0, 0]} />
        {/* A small moon. */}
        <mesh material={moon} position={[95, 32, 40]}><sphereGeometry args={[5, 32, 24]} /></mesh>
    </group>
}

// Rocks tumbling past the side windows.
function Asteroids({ quality, drive }) {
    const geometries = useMemo(() => [0, 1].map(index => prebuilt(`ship-asteroid:${index}`, () => asteroidGeometry(13 + index * 8, index ? 3 : 6))), [])
    // Pitted, dusty rock (in each rock's own space, as they turn).
    const material = useMemo(() => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#8a7f76', roughness: 0.95, fog: false }), 'stone',
        { local: true, scale: 2, mottle: 0.5, pits: 0.5, cracks: 0.25, bump: 1 }), [])
    const items = useMemo(() => {
        const random = seeded(61)
        const count = quality === 'high' ? 46 : 18
        // The field turns about the ship's axis, so keep each rock's distance
        // from it well away from the visiting shuttle's (StarshipLife) where their z meet.
        const path = shuttleClearance()
        // (Nor through the nacelles' ring.)
        const ring = Math.hypot(NACELLE.x, NACELLE.y)
        const clear = (x, y, z, s) => (z > NACELLE.stern + s * 1.3 || z < NACELLE.bow - s * 1.3 - 1 || Math.abs(Math.hypot(x, y) - ring) > s * 1.2 + 3) && path.every(([pz, pr]) => Math.abs(pz - z) > s * 1.2 + 6 || Math.abs(pr - Math.hypot(x, y)) > s * 1.2 + 6.5)
        const items = []
        for (let index = 0; items.length < count && index < count * 12; index += 1) {
            const side = index % 2 ? 1 : -1
            const distance = 18 + random() * 70
            const s = 0.4 + random() * random() * 5
            const position = [side * distance, -12 + random() * 40, 8 - random() * 90]
            const scale = [s, s * (0.6 + random() * 0.6), s * (0.7 + random() * 0.5)]
            // Each tumbles about an axis of its own, the small ones quicker.
            const axis = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize()
            if (clear(...position, s)) items.push({ position: new THREE.Vector3(...position), scale: new THREE.Vector3(...scale), axis, angle: random() * 6, speed: (random() < 0.5 ? -1 : 1) * (0.05 + random() * 0.22) / Math.sqrt(s) })
        }
        return items
    }, [quality])
    // The big ones finely modelled, the pebbles plainly.
    const kinds = useMemo(() => [items.filter(item => item.scale.x > 1.5), items.filter(item => item.scale.x <= 1.5)], [items])
    const meshes = useMemo(() => geometries.map((geometry, kind) => {
        const mesh = new THREE.InstancedMesh(geometry, material, kinds[kind].length)
        mesh.frustumCulled = false
        return mesh
    }), [geometries, material, kinds])
    useEffect(() => () => { meshes.forEach(mesh => mesh.dispose()); material.dispose() }, [meshes, material])
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), turn: new THREE.Quaternion() }), [])
    const group = useRef(null)
    const field = useRef(null)
    useFrame(({ clock }, delta) => {
        const { matrix, turn } = work
        kinds.forEach((list, kind) => list.forEach((item, index) => meshes[kind].setMatrixAt(index, matrix.compose(item.position, turn.setFromAxisAngle(item.axis, item.angle + clock.elapsedTime * item.speed), item.scale))))
        for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true
        if (group.current) group.current.rotation.z += delta * 0.004
        // In hyperspace the field whips past astern; on arrival it glides in from ahead.
        if (field.current) {
            field.current.position.z = drive.current.asteroids
            field.current.visible = drive.current.asteroids < 100
        }
    })
    return <group ref={field}>
        <group ref={group}>
            {meshes.map((mesh, index) => <primitive key={index} object={mesh} />)}
        </group>
    </group>
}

// Dust sliding past the glass and other ships' lights in the distance (gone in hyperspace).
function Passing({ quality, drive }) {
    const points = useMemo(() => passingTraffic(quality === 'high' ? 380 : 140), [quality])
    useEffect(() => () => { points.geometry.dispose(); points.material.dispose() }, [points])
    useFrame(({ clock }) => {
        const { time, travel, hide } = points.material.uniforms
        time.value = clock.elapsedTime
        travel.value = drive.current.travel
        hide.value = Math.min(1, drive.current.warp * 4)
    })
    return <primitive object={points} />
}

// The two lines of light down the deck; the beads on them run with the ship's own speed.
function Runway({ drive, life }) {
    const { cyan } = materials()
    const material = useMemo(() => runwayMaterial(cyan.color), [cyan])
    useEffect(() => () => material.dispose(), [material])
    useFrame((_, delta) => { material.uniforms.travel.value += Math.min(delta, 0.05) * (0.16 + 1.5 * Math.max(drive.current.warp, drive.current.rumble) + 0.7 * life.amber) })
    return [-2.1, 2.1].map(x => <mesh key={x} material={material} position={[x, 0.005, -8.6]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.05, 14.4]} />
    </mesh>)
}

// ---------------------------------------------------------------- hyperdrive

// Hyperspace: a long tube of streaking starlight round the ship, seen through
// the windows. Lanes of dashes race astern; `warp` stretches them from points
// into long streaks with bright heads, and tints the tube blue.
// How far the far end has wandered off, by the distance travelled (Hyperspace moves its bloom the same way).
const WIND = 'vec2(34.0 * sin(travel * 0.0021), 20.0 * sin(travel * 0.0033 + 1.0))'
const TUNNEL = /* glsl */`uniform float travel; uniform float warp; uniform float opacity; varying vec2 vUv; ${GLSL_NOISE}
// One depth of starlight: \`lanes\` round the tube, each star its own length, brightness and pace.
vec3 stars(float lanes, float pace, float thin, float seed) {
    float u = vUv.x * lanes; float lane = floor(u);
    float h = kitHash(vec3(lane, 1.3, seed)); float g = kitHash(vec3(lane, 2.9, seed));
    float q = (vUv.y * 220.0 - travel * pace * (0.6 + 0.8 * h)) / (18.0 + 34.0 * g) + h * 17.0;
    float f = fract(q); float star = kitHash(vec3(lane, floor(q), seed + 2.0));
    float len = mix(0.012, 0.35 + 0.6 * g, warp);
    float streak = smoothstep(1.0 - len, 1.0, f) * (1.0 - smoothstep(0.992, 1.0, f));
    float across = abs(fract(u) - 0.5 - 0.3 * (g - 0.5));
    // Each splits a little, blue before and gold behind, as it is drawn out.
    float body = smoothstep(thin * (0.35 + 0.65 * streak), 0.0, across);
    vec3 tint = mix(vec3(0.35, 0.55, 1.0), vec3(1.0, 0.86, 0.7), pow(streak, 5.0) * (0.4 + 0.6 * h));
    return tint * body * streak * streak * step(0.5, star) * (0.4 + 1.9 * star * star * star);
}
void main(){
    float far = smoothstep(0.0, 0.35, vUv.y);
    vec3 colour = stars(230.0, 1.0, 0.2, 3.0) * 1.6 + stars(610.0, 0.7, 0.3, 11.0) * 0.8 + stars(97.0, 1.5, 0.075, 23.0) * 2.4;
    // Folded space: sheets of blue and violet wrung round the tube.
    float a = vUv.x * 6.28318 + vUv.y * 2.2 - travel * 0.0011;
    float wisp = kitNoise(vec3(cos(a) * 2.4, sin(a) * 2.4, vUv.y * 5.0 - travel * 0.008)) * 0.6 + kitNoise(vec3(cos(a) * 7.0, sin(a) * 7.0, vUv.y * 13.0 - travel * 0.02)) * 0.4;
    colour += (mix(vec3(0.005, 0.02, 0.11), vec3(0.12, 0.3, 0.95), smoothstep(0.4, 0.85, wisp)) + vec3(0.34, 0.07, 0.5) * smoothstep(0.55, 0.9, 1.0 - wisp)) * warp;
    // Every so often a fold goes by: a hoop of light down the whole length of the tube, bright at its lip.
    float fold = fract(vUv.y * 0.8 - travel * 0.0024);
    colour *= 1.0 + 1.6 * exp(-fold * 9.0) * warp;
    colour += vec3(0.25, 0.5, 1.0) * exp(-fold * 60.0) * (0.35 + 0.65 * wisp) * warp;
    gl_FragColor = vec4(colour * far, opacity);
}`

function Hyperspace({ drive }) {
    const geometry = useMemo(() => new THREE.CylinderGeometry(26, 26, 220, 48, 1, true).rotateX(Math.PI / 2), [])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { travel: { value: 0 }, warp: { value: 0 }, opacity: { value: 0 } },
        // The way ahead winds, and the tube with it: hardly at all by the ship, far over at the end of it.
        vertexShader: `varying vec2 vUv; uniform float travel; uniform float warp; void main(){ vUv = uv; float ahead = clamp(0.5 - position.z / 220.0, 0.0, 1.0);
vec3 p = position; p.xy += ${WIND} * ahead * ahead * warp; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
        fragmentShader: TUNNEL, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide, fog: false,
    }), [])
    const glow = useGlowSprite('#9fd2ff', 1.3)
    useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const tube = useRef(null)
    const bloom = useRef(null)
    useFrame(() => {
        const state = drive.current
        const on = state.warp > 0.004
        if (tube.current) tube.current.visible = on
        material.uniforms.warp.value = state.warp
        material.uniforms.travel.value = state.travel
        material.uniforms.opacity.value = Math.min(1, state.warp * 6)
        // The point the ship is falling toward, and the flash of each jump.
        if (bloom.current) {
            bloom.current.visible = on || state.flash > 0
            glow.opacity = Math.min(1, 0.45 * state.warp + state.flash)
            bloom.current.scale.setScalar(70 + 150 * state.flash)
            const { travel } = state
            bloom.current.position.set(34 * Math.sin(travel * 0.0021) * state.warp, 3.4 + 20 * Math.sin(travel * 0.0033 + 1) * state.warp, -190)
        }
    })
    return <group>
        <mesh ref={tube} geometry={geometry} material={material} position={[0, 3, -100]} visible={false} frustumCulled={false} renderOrder={-6} />
        <sprite ref={bloom} material={glow} position={[0, 3.4, -190]} visible={false} renderOrder={-5} />
    </group>
}

// The sky dome, blue-shifted and starless while the ship is in hyperspace.
// Deep space, drawn by the ship itself (starshipDisplays' SPACE): laid out for what its windows look on to.
function SpaceDome() {
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { top: { value: new THREE.Color(SKY.top) }, bottom: { value: new THREE.Color(SKY.bottom) }, horizon: { value: new THREE.Color(SKY.horizon) }, time: { value: 0 }, stars: { value: 1 }, nebula: { value: 1 } },
        vertexShader: 'varying vec3 vDirection; void main(){ vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }',
        fragmentShader: SPACE, side: THREE.BackSide, depthWrite: false, fog: false,
    }), [])
    useTime([material])
    useEffect(() => () => material.dispose(), [material])
    const dome = useRef(null)
    useFrame(({ camera }) => dome.current?.position.copy(camera.position))
    return <mesh ref={dome} material={material} renderOrder={1000} frustumCulled={false}><sphereGeometry args={[175, 48, 24]} /></mesh>
}

function StarshipSky({ drive, life }) {
    const holder = useRef(null)
    const found = useRef(null)
    const blue = useMemo(() => ({ top: new THREE.Color('#06123a'), bottom: new THREE.Color('#0c2266'), horizon: new THREE.Color('#1a3c96') }), [])
    useFrame(() => {
        if (!found.current && holder.current) {
            holder.current.traverse(object => {
                const uniforms = object.material?.uniforms
                if (uniforms?.nebula) found.current = { uniforms, base: { top: uniforms.top.value.clone(), bottom: uniforms.bottom.value.clone(), horizon: uniforms.horizon.value.clone() } }
            })
        }
        if (!found.current) return
        const { uniforms, base } = found.current
        const warp = drive.current.warp
        for (const key of ['top', 'bottom', 'horizon']) uniforms[key].value.copy(base[key]).lerp(blue[key], warp * 0.85)
        uniforms.stars.value = 1 - 0.85 * warp
        // A passing world (StarshipLife): the nebula behind it glows brighter.
        uniforms.nebula.value = 1 + 0.7 * life.nebula
    })
    return <group ref={holder}>
        <SpaceDome />
    </group>
}

const SPOOL_SECONDS = 1.5
const CRUISE_SECONDS = 4.2
const ARRIVE_SECONDS = 2.6

// The hyperdrive throttle, low on the console under the photo (below the
// sight line to its lower edge). Push it: the drive spools up, the ship
// jumps, cruises a few seconds in hyperspace (or until it's pulled back) and
// drops out where it started. It runs the whole sequence into `drive`.
function HyperdriveThrottle({ screen, drive, scope, active }) {
    const { frame, cyan } = materials()
    const [label, setLabel] = useState('Engage hyperdrive')
    const [, , sz] = screen.position
    const at = [-1.1, 1.2, sz + 0.5]
    const lever = useRef(null)
    const knobGlow = useGlowSprite('#ffb347')
    const knob = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffb347', toneMapped: false }), [])
    useEffect(() => () => knob.dispose(), [knob])
    useMuseumProp({
        id: 'starship-hyperdrive', scope, active, radius: 0.4, position: at, label,
        onUse: () => {
            const state = drive.current
            if (state.phase === 'idle') {
                state.phase = 'spool'
                state.t = 0
                setLabel(null)
                playMuseumSound('click', { at })
                playMuseumSound('hyperdrive', { at })
            } else if (state.phase === 'cruise') state.dropEarly = true
        },
    })
    useFrame((_, delta) => {
        const step = Math.min(delta, 0.05)
        const state = drive.current
        state.t += step
        if (state.phase === 'spool') {
            const p = Math.min(1, state.t / SPOOL_SECONDS)
            state.warp = 0.1 * p * p
            state.rumble = 0.35 * p
            state.dim = p
            state.lever = Math.min(1, state.t / 0.35)
            if (p >= 1) {
                Object.assign(state, { phase: 'cruise', t: 0, kick: 1, flash: 1 })
                setLabel('Drop out of hyperspace')
            }
        } else if (state.phase === 'cruise') {
            state.warp = THREE.MathUtils.damp(state.warp, 1, 5, step)
            state.rumble = 0.14
            state.dim = THREE.MathUtils.damp(state.dim, 0.2, 3, step)
            state.planet = THREE.MathUtils.damp(state.planet, 0, 6, step)
            state.asteroids += step * (40 + 220 * state.warp)
            if (state.t >= CRUISE_SECONDS || (state.dropEarly && state.t > 0.6)) {
                Object.assign(state, { phase: 'arrive', t: 0, kick: 0.8, flash: 0.7, dropEarly: false, asteroids: -110 })
                setLabel(null)
                playMuseumSound('whoosh', { at })
                playMuseumSound('thud', { at, volume: 0.6 })
            }
        } else if (state.phase === 'arrive') {
            const p = Math.min(1, state.t / ARRIVE_SECONDS)
            const eased = 1 - (1 - p) ** 3
            state.warp = THREE.MathUtils.damp(state.warp, 0, 7, step)
            state.planet = 0.08 + 0.92 * eased
            state.asteroids = -110 * (1 - eased)
            state.rumble = 0.14 * (1 - p)
            state.dim = THREE.MathUtils.damp(state.dim, 0, 3, step)
            state.lever = 1 - Math.min(1, state.t / 0.5)
            if (p >= 1) {
                Object.assign(state, { phase: 'idle', warp: 0, planet: 1, asteroids: 0, rumble: 0, dim: 0, lever: 0 })
                setLabel('Engage hyperdrive')
            }
        }
        state.kick = Math.max(0, state.kick - step * 2.2)
        state.flash = Math.max(0, state.flash - step * 1.8)
        state.travel += step * (12 + 300 * state.warp)
        // Pulled back toward the visitor at rest, pushed forward to jump.
        if (lever.current) lever.current.rotation.x = 0.5 - state.lever
        knobGlow.opacity = 0.35 + 0.5 * state.lever
    })
    return <group position={[at[0], 1.116, at[2]]}>
        <mesh material={frame} position={[0, 0.02, 0]}><boxGeometry args={[0.3, 0.04, 0.34]} /></mesh>
        <mesh material={cyan} position={[0, 0.041, 0]}><boxGeometry args={[0.03, 0.004, 0.26]} /></mesh>
        <group ref={lever} position={[0, 0.04, 0]} rotation={[0.5, 0, 0]}>
            <mesh material={frame} position={[0, 0.07, 0]}><cylinderGeometry args={[0.011, 0.014, 0.14, 8]} /></mesh>
            <mesh material={knob} position={[0, 0.15, 0]}><sphereGeometry args={[0.028, 14, 10]} /></mesh>
            <sprite material={knobGlow} position={[0, 0.15, 0.02]} scale={[0.32, 0.32, 1]} renderOrder={6} />
        </group>
    </group>
}

// -------------------------------------------------------------------- hull

// Wear on painted machinery: mottled grime, rubbed bright patches, fine
// scratches and streaks run down from fixings (pale, so vertex colours lead).
const grimeTexture = () => paintedTexture('ship-grime', 256, (context, size, random) => {
    speckle(context, size, random, { base: '#f4f5f7', flecks: ['#e8eaed', '#fbfcfd', '#dde0e4'], count: 5000, flecksSize: [0.5, 1.6],
        blotches: [['rgba(70,60,48,0.16)', 18, 40], ['rgba(255,255,255,0.12)', 10, 30]] })
    for (let index = 0; index < 60; index += 1) {
        const [x, y, a, l] = [random() * size, random() * size, random() * Math.PI, 4 + random() * 22]
        context.strokeStyle = random() < 0.6 ? 'rgba(255,255,255,0.35)' : 'rgba(40,36,30,0.3)'
        context.lineWidth = 0.5 + random()
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); context.stroke()
    }
    for (let index = 0; index < 14; index += 1) {
        const [x, y, l] = [random() * size, random() * size, 20 + random() * 60]
        const streak = context.createLinearGradient(x, y, x, y + l)
        streak.addColorStop(0, 'rgba(60,50,40,0.22)'); streak.addColorStop(1, 'rgba(60,50,40,0)')
        context.fillStyle = streak
        context.fillRect(x - 1.5, y, 3, l)
    }
}, { repeat: [2, 2] })

// Kit surface detail for the ship's painted fittings: scuffed and grimy, small
// chips to bright alloy, never rusty.
const SHIP_WEAR = { rust: 0, chips: 0.3, grime: 0.4, grimeColor: '#3a3a3c', chipColor: '#a8aeb6', scale: 6 }

let shared = null
function materials() {
    if (shared) return shared
    const hull = hullTexture()
    const relief = reliefMaps(hull, { strength: 2.2, roughness: [0.62, 0.46] })
    const grime = grimeTexture()
    shared = {
        hull: new THREE.MeshStandardMaterial({ map: hull, ...relief, color: new THREE.Color(1.25, 1.32, 1.45), metalness: 0.3, side: THREE.DoubleSide }),
        hullDark: new THREE.MeshStandardMaterial({ map: hull, ...relief, color: new THREE.Color(0.82, 0.88, 1.0), metalness: 0.36, side: THREE.DoubleSide }),
        // Window frames, conduits and trims: dark anodised alloy, finely brushed, scuffed on the edges.
        frame: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#22272f', metalness: 0.8, roughness: 0.32 }), 'anodised', { chipColor: '#8a929e' }),
        // Ribs and wall machinery, coloured per vertex, under a film of wear.
        structure: new THREE.MeshStandardMaterial({ vertexColors: true, color: new THREE.Color(2.1, 2.2, 2.4), metalness: 0.4, map: grime, ...reliefMaps(grime, { strength: 0.35, roughness: [0.6, 0.4] }) }),
        // Painted and bare metal fittings, coloured per vertex.
        // (Worn as a well-kept ship's are: scuffs and grime, small chips, no rust.)
        fit: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55 }), 'paintedMetal', SHIP_WEAR),
        cyan: new THREE.MeshBasicMaterial({ color: '#57dcff', toneMapped: false }),
        amber: new THREE.MeshBasicMaterial({ color: '#ffb347', toneMapped: false }),
        red: new THREE.MeshBasicMaterial({ color: '#ff4a3a', toneMapped: false }),
        // A prismatic diffuser in a slim bezel, its edges a touch dimmer.
        panelLight: new THREE.MeshBasicMaterial({ color: '#dcecff', toneMapped: false, map: paintedTexture('ship-light-diffuser', 256, context => {
            const glow = context.createRadialGradient(128, 128, 20, 128, 128, 190)
            glow.addColorStop(0, '#ffffff'); glow.addColorStop(1, '#b8c2cc')
            context.fillStyle = glow
            context.fillRect(0, 0, 256, 256)
            context.strokeStyle = 'rgba(90,100,115,0.35)'
            context.lineWidth = 1.5
            for (let k = 16; k < 256; k += 16) {
                context.beginPath(); context.moveTo(k, 0); context.lineTo(k, 256); context.stroke()
                context.beginPath(); context.moveTo(0, k); context.lineTo(256, k); context.stroke()
            }
            context.strokeStyle = '#3a414a'
            context.lineWidth = 14
            context.strokeRect(0, 0, 256, 256)
        }) }),
    }
    return shared
}

// Ribs: I-beams following the cross-section, and one across the ceiling;
// with the machinery on the solid wall bays, one geometry, built ahead in idle time.
function shipStructure() {
    const segments = []
    const profile = side => [[side * LOWER[0], 0], [side * LOWER[0], LOWER[1]], [side * WINDOW_TOP[0], WINDOW_TOP[1]], [side * COVE_TOP[0], COVE_TOP[1]]]
    // Pulled in a little so they stand proud of the plating.
    const inset = point => [point[0] - Math.sign(point[0]) * 0.12, point[1]]
    for (const z of [...RIBS, FRONT + 0.1]) {
        for (const side of [-1, 1]) {
            const points = profile(side)
            for (let index = 0; index < points.length - 1; index += 1) segments.push([inset(points[index]), inset(points[index + 1]), z])
        }
        segments.push([[-COVE_TOP[0], COVE_TOP[1] - 0.12], [COVE_TOP[0], COVE_TOP[1] - 0.12], z])
    }
    const bays = [-1, 1].flatMap(side => [-2.3, -10.1].map(z => [side, z]))
    // The trays hang between the light panels and the middle strip.
    const trays = cableTrayGeometry([-1.35, 1.35], COVE_TOP[1] - 0.42, BACK - 0.35, FRONT + 0.45, RIBS, COVE_TOP[1] - 0.3)
    return mergeGeometries([ribGeometry(segments), greebleGeometry(bays, LOWER, WINDOW_TOP), trays, bulkheadGeometry(BACK - 0.01), hullLivery(LOWER, WINDOW_TOP, COVE_TOP, BACK, FRONT)], false)
}

function conduitGeometry() {
    const parts = []
    for (const side of [-1, 1]) {
        for (const [x, y, r] of [[7.55, 0.28, 0.07], [7.55, 0.5, 0.05], [7.5, 0.95, 0.04], [6.2, 5.55, 0.08], [5.95, 5.85, 0.06]]) {
            parts.push({ geometry: new THREE.CylinderGeometry(r, r, BACK - FRONT, 10, 1, true), position: [side * x, y, (BACK + FRONT) / 2], rotation: [Math.PI / 2, 0, 0] })
        }
        // Junction boxes on the lower wall, and clamps round the conduits between the ribs.
        for (let z = -0.4; z > FRONT; z -= 2.6) parts.push({ geometry: new THREE.BoxGeometry(0.16, 0.42, 0.5), position: [side * 7.58, 0.62, z] })
        for (let index = 0; index < RIBS.length - 2; index += 1) parts.push({ geometry: new THREE.BoxGeometry(1.1, 0.08, 2.0), position: [side * 2.7, COVE_TOP[1] - 0.02, (RIBS[index] + RIBS[index + 1]) / 2] })
        for (let z = -1.65; z > FRONT; z -= 1.3) {
            for (const [x, y, r] of [[7.55, 0.28, 0.07], [7.55, 0.5, 0.05], [6.2, 5.55, 0.08]]) {
                parts.push({ geometry: new THREE.TorusGeometry(r + 0.012, 0.014, 5, 14), position: [side * x, y, z] })
            }
        }
    }
    // The great window's header and mullions.
    parts.push({ geometry: new THREE.BoxGeometry(COVE_TOP[0] * 2, 0.5, 0.5), position: [0, COVE_TOP[1] - 0.25, FRONT] })
    for (const x of [-4.6, -1.75, 1.75, 4.6]) parts.push({ geometry: new THREE.BoxGeometry(0.2, COVE_TOP[1] - 0.9, 0.36), position: [x, (0.9 + COVE_TOP[1]) / 2, FRONT] })
    return merge(parts)
}

function lightStripGeometry() {
    const box = (size, position) => ({ geometry: new THREE.BoxGeometry(...size), position })
    const [length, middle] = [BACK - FRONT, (BACK + FRONT) / 2]
    const cyanParts = [-1, 1].flatMap(side => [box([0.05, 0.04, length - 0.4], [side * (LOWER[0] - 0.16), LOWER[1] - 0.02, middle]),
        box([0.05, 0.05, length - 0.4], [side * (WINDOW_TOP[0] - 0.2), WINDOW_TOP[1] - 0.04, middle]), box([0.03, 0.03, length - 0.4], [side * (LOWER[0] - 0.05), 0.1, middle]),
        box([0.05, 3.3, 0.04], [side * 1.9, 1.65, BACK - 0.15])])
    cyanParts.push(box([3.8, 0.05, 0.04], [0, 3.32, BACK - 0.15]), box([LOWER[0] * 2 - 1, 0.03, 0.03], [0, 0.92, FRONT + 0.26]))
    const redParts = [-1, 1].flatMap(side => RIBS.filter(z => STATIONS.every(station => Math.abs(z - station) > 2.3))
        .map(z => box([0.04, 0.08, 0.04], [side * (LOWER[0] - 0.3), 0.18, z + 0.2])))
    return { cyan: merge(cyanParts), red: merge(redParts), amber: new THREE.BoxGeometry(0.08, 0.03, length - 0.6).translate(0, COVE_TOP[1] - 0.05, middle) }
}

function Hull({ theme }) {
    const { hull, hullDark, frame, structure, cyan, amber, red, panelLight } = materials()
    const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#9cc8ff', transparent: true, opacity: 0.07, roughness: 0.04, metalness: 0.95, envMapIntensity: 0.4,
        depthWrite: false, side: THREE.DoubleSide }), [])
    const { solid, panes, ribs, ceiling } = useMemo(() => {
        const solidParts = []
        const paneParts = []
        for (const side of [-1, 1]) {
            solidParts.push(strip(side, [LOWER[0], 0], LOWER, BACK, FRONT))
            solidParts.push(strip(side, WINDOW_TOP, COVE_TOP, BACK, FRONT))
            // The window band: glass in the window bays, plating elsewhere.
            const cuts = [BACK, ...RIBS, FRONT]
            for (let index = 0; index < cuts.length - 1; index += 1) {
                const [z0, z1] = [cuts[index], cuts[index + 1]]
                const open = WINDOWS.some(([a, b]) => a === z0 && b === z1)
                ;(open ? paneParts : solidParts).push(strip(side, LOWER, WINDOW_TOP, z0, z1))
            }
        }
        const ceilingGeometry = quad([-COVE_TOP[0], COVE_TOP[1], BACK], [COVE_TOP[0], COVE_TOP[1], BACK], [COVE_TOP[0], COVE_TOP[1], FRONT], [-COVE_TOP[0], COVE_TOP[1], FRONT])
        const structure = prebuilt('ship-structure', shipStructure)
        // The bulkhead behind the entrance: the cross-section, filled.
        const shape = new THREE.Shape()
        const outline = [[-LOWER[0], 0], [LOWER[0], 0], [LOWER[0], LOWER[1]], WINDOW_TOP, COVE_TOP, [-COVE_TOP[0], COVE_TOP[1]], [-WINDOW_TOP[0], WINDOW_TOP[1]], [-LOWER[0], LOWER[1]]]
        shape.moveTo(...outline[0])
        for (const point of outline.slice(1)) shape.lineTo(...point)
        const plating = new THREE.ShapeGeometry(shape)
        scaleUV(plating, 0.15, 0.15).translate(0, 0, BACK - 0.01)
        // The ceiling, with the entrance door's leaves and the great window's sill.
        const dark = [ceilingGeometry, plating, ...[-1, 1].map(side => new THREE.BoxGeometry(1.8, 3.2, 0.1).translate(side * 0.92, 1.6, BACK - 0.09)),
            new THREE.BoxGeometry(LOWER[0] * 2, 0.9, 0.5).translate(0, 0.45, FRONT)]
        return { solid: mergeGeometries(solidParts), panes: mergeGeometries(paneParts), ribs: structure, ceiling: mergeGeometries(dark) }
    }, [])
    // Light panels set into the ceiling between the ribs; they breathe very slightly.
    const lightItems = useMemo(() => {
        const items = []
        // None in the last bay, which would show behind the hologram's top edge.
        for (let index = 0; index < RIBS.length - 2; index += 1) {
            const z = (RIBS[index] + RIBS[index + 1]) / 2
            for (const x of [-2.7, 2.7]) items.push({ position: [x, COVE_TOP[1] - 0.075, z], rotation: [Math.PI / 2, 0, 0] })
        }
        return items
    }, [])
    const glows = useMemo(() => lightItems.map(({ position: [x, y, z] }) => [[x, y - 0.25, z], 2.6]), [lightItems])
    const lightPanel = useMemo(() => new THREE.PlaneGeometry(0.9, 1.8), [])
    // Conduits low along the walls and high along the cove.
    const conduits = prebuilt('ship-conduits', conduitGeometry)
    // The light strips (along the top of the lower wall, under the cove, down the
    // ceiling, round the door and along the window sill) and the red running
    // lights on the ribs' feet, one geometry per colour.
    const lit = prebuilt('ship-light-strips', lightStripGeometry)
    return <group>
        <mesh geometry={solid} material={hull} />
        <mesh geometry={ceiling} material={hullDark} />
        <mesh geometry={panes} material={glass} renderOrder={2} />
        <mesh geometry={ribs} material={structure} />
        <mesh geometry={conduits} material={frame} />
        <Instances geometry={lightPanel} material={panelLight} items={lightItems} />
        <Glows items={glows} color="#bcdcff" opacity={0.16} />
        <mesh geometry={lit.cyan} material={cyan} />
        <mesh geometry={lit.red} material={red} />
        <mesh geometry={lit.amber} material={amber} />
        {/* The great window's glass, open to space. */}
        <mesh material={glass} position={[0, theme.height / 2, FRONT - 0.1]}>
            <planeGeometry args={[theme.width, theme.height]} />
        </mesh>
    </group>
}

// ---------------------------------------------------------------- stations

// The screens carry a per-screen `seed` (Stations).
const SCREEN_VERTEX = `attribute float seed; varying vec2 vUv; varying vec3 vWorld; varying float vSeed;
void main(){ vUv = uv; vSeed = seed; vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }`

// The scan over the floating displays: a line sweeps down each one, then a
// contact is marked, an amber ring pulsing somewhere on the readout.
const SCAN_OVERLAY = /* glsl */`uniform float scan; uniform vec3 origin; varying vec2 vUv; varying vec3 vWorld; ${GLSL_NOISE}
void main(){
    float t = scan - distance(vWorld.xz, origin.xz) * 0.06;
    float d = vUv.y - (1.0 - t / 0.9);
    float edge = smoothstep(0.0, 0.04, vUv.x) * smoothstep(1.0, 0.96, vUv.x);
    float sweep = (exp(-pow(d / 0.018, 2.0)) * 1.5 + step(0.0, d) * exp(-d * 5.0) * 0.3) * step(0.0, t) * (1.0 - smoothstep(0.9, 1.3, t));
    vec2 seed = floor(vWorld.xz * 0.5);
    vec2 contact = vec2(0.55 + 0.3 * kitHash(vec3(seed, 1.0)), 0.3 + 0.4 * kitHash(vec3(seed, 2.0)));
    float r = length((vUv - contact) * vec2(2.0, 1.0));
    float pulse = fract((t - 0.9) * 1.4);
    float ring = smoothstep(0.02, 0.0, abs(r - 0.04 - pulse * 0.16)) * (1.0 - pulse) + smoothstep(0.03, 0.018, r);
    float found = step(0.9, t) * (1.0 - smoothstep(2.6, 3.2, t));
    gl_FragColor = vec4(vec3(0.5, 0.95, 1.0) * sweep * edge + vec3(1.0, 0.62, 0.2) * ring * found * 1.6, 1.0);
}`

// A sensor ping: a ring racing out across the deck from the station.
const SCAN_PING = /* glsl */`uniform float scan; uniform vec3 origin; varying vec2 vUv; varying vec3 vWorld;
void main(){
    float r = distance(vWorld.xz, origin.xz);
    float front = scan * 10.0;
    float ring = exp(-pow((r - front) / 0.1, 2.0)) + step(r, front) * exp(-(front - r) * 0.9) * 0.18;
    float fade = (1.0 - smoothstep(1.0, 1.7, scan)) * smoothstep(0.3, 0.8, r);
    gl_FragColor = vec4(vec3(0.3, 0.85, 1.0) * ring * fade, 1.0);
}`

const SCAN_SECONDS = 3.2

// "Run a scan" at one crew station: the sweep starts there and spreads.
function ScanControl({ placement, scan, scope, active }) {
    const at = [placement.side * 6.1, 0.95, placement.z]
    useMuseumProp({
        id: `starship-scan-${placement.side}-${placement.z}`, scope, active, radius: 0.7, position: at,
        label: 'Run a scan',
        onUse: () => {
            const state = scan.current
            // One scan at a time; a press mid-sweep is ignored.
            if (state.age < 2.2) return false
            state.age = 0
            state.reported = false
            state.origin.set(...at)
            playMuseumSound('beeps', { at })
        },
    })
    return null
}

// Station parts in station space: +z points into the room, x along the wall.
const STATION_PLACEMENTS = [-1, 1].flatMap(side => STATIONS.map(z => ({ side, z, rotation: -side * Math.PI / 2 })))
// The desk's working surface: its run of keys repeats every 1.08 m, two runs in turn.
function deskSurface({ side, z }) {
    const plane = new THREE.PlaneGeometry(3.86, 0.54)
    const uv = plane.getAttribute('uv')
    const half = (side > 0) === (z === STATIONS[0]) ? 0 : 0.5
    for (let index = 0; index < uv.count; index += 1) uv.setXY(index, uv.getX(index) * 3.86 / 1.08 + half, uv.getY(index) * 0.5 + half)
    return plane
}
function stationParts() {
    const placements = STATION_PLACEMENTS
    const local = (placement, position, rotation = [0, 0, 0], scale = 1) => {
        const group = new THREE.Object3D()
        group.position.set(placement.side * 6.3, 0, placement.z)
        group.rotation.y = placement.rotation
        const child = new THREE.Object3D()
        child.position.set(...position)
        child.rotation.set(...rotation)
        child.scale.set(...(Array.isArray(scale) ? scale : [scale, scale, scale]))
        group.add(child)
        group.updateMatrixWorld(true)
        const worldPosition = new THREE.Vector3()
        const worldQuaternion = new THREE.Quaternion()
        child.matrixWorld.decompose(worldPosition, worldQuaternion, new THREE.Vector3())
        return { position: worldPosition.toArray(), rotation: new THREE.Euler().setFromQuaternion(worldQuaternion).toArray().slice(0, 3), scale }
    }
    const bases = []
    const fittings = []
    const desks = []
    const screens = []
    const holos = []
    const strips = []
    const chairs = []
    // A sculpted console (StarshipParts): its keyboard on the sloped desk,
    // two screens in bezels on the leaning housing, and a holo display
    // standing on the emitter bar along its top.
    const body = consoleBody()
    const fitting = consoleFittings()
    const [screenZ, screenY] = onFace(0.5, 0.024)
    for (const placement of placements) {
        bases.push({ geometry: body, ...local(placement, [0, 0, 0]) })
        fittings.push({ geometry: fitting, ...local(placement, [0, 0, 0]) })
        desks.push({ geometry: deskSurface(placement), ...local(placement, [0, 0.885, 0.294], [-Math.PI / 2 + 0.22, 0, 0]) })
        for (const x of [-1.0, 1.0]) {
            const plane = new THREE.PlaneGeometry(1.84, 0.64)
            plane.setAttribute('seed', new THREE.Float32BufferAttribute(new Float32Array(4).fill(screens.length * 5 + 2), 1))
            screens.push({ geometry: plane, ...local(placement, [x, screenY, screenZ], [-0.22, 0, 0]) })
        }
        holos.push({ geometry: new THREE.PlaneGeometry(2.2, 1.0), ...local(placement, [0, 2.44, -0.64], [-0.05, 0, 0]) })
        strips.push({ geometry: new THREE.BoxGeometry(3.98, 0.02, 0.02), ...local(placement, [0, 0.79, 0.595]) },
            { geometry: new THREE.BoxGeometry(3.98, 0.02, 0.02), ...local(placement, [0, 0.045, 0.39]) },
            { geometry: new THREE.BoxGeometry(2.3, 0.008, 0.03), ...local(placement, [0, 1.913, -0.76]) })
        for (const x of [-1.0, 1.0]) chairs.push({ position: [placement.side * 5.05, 0, placement.z + x], rotation: [0, -placement.side * Math.PI / 2 + x * 0.12 * placement.side, 0] })
    }
    const result = { bases: merge(bases), fittings: merge(fittings), desks: merge(desks), screens: merge(screens), holos: merge(holos), strips: merge(strips), chairs }
    body.dispose()
    fitting.dispose()
    return result
}

function Stations({ scope, active, drive, life }) {
    const { hull, cyan, fit } = materials()
    const scan = useRef({ age: 99, reported: true, origin: new THREE.Vector3() })
    const screen = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, scan: { value: 99 }, origin: { value: new THREE.Vector3() } },
        vertexShader: SCREEN_VERTEX, fragmentShader: STATION_SCREEN, fog: false, toneMapped: false,
    }), [])
    useTime([screen])
    const overlay = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { scan: screen.uniforms.scan, origin: screen.uniforms.origin },
        vertexShader: WORLD_VERTEX, fragmentShader: SCAN_OVERLAY,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false,
    }), [screen])
    const ping = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { scan: screen.uniforms.scan, origin: screen.uniforms.origin },
        vertexShader: WORLD_VERTEX, fragmentShader: SCAN_PING,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    }), [screen])
    const deck = useMemo(() => new THREE.PlaneGeometry(LOWER[0] * 2, BACK - FRONT).rotateX(-Math.PI / 2).translate(0, 0.02, (BACK + FRONT) / 2), [])
    useEffect(() => () => { for (const item of [screen, overlay, ping, deck]) item.dispose() }, [screen, overlay, ping, deck])
    const overlayMesh = useRef(null)
    const pingMesh = useRef(null)
    useFrame((_, delta) => {
        const state = scan.current
        // Now and then one of them runs a sweep by itself (StarshipMoments).
        if (life.sweep && life.sweep !== state.swept && state.age >= SCAN_SECONDS) {
            const { side, z } = STATION_PLACEMENTS[Math.floor(life.sweepRoll * STATION_PLACEMENTS.length)]
            state.age = 0
            state.reported = false
            state.origin.set(side * 5.6, 0.9, z)
        }
        state.swept = life.sweep
        if (state.age < SCAN_SECONDS) state.age += Math.min(delta, 0.05)
        const running = state.age < SCAN_SECONDS
        screen.uniforms.scan.value = running ? state.age : 99
        screen.uniforms.origin.value.copy(state.origin)
        if (overlayMesh.current) overlayMesh.current.visible = running
        if (pingMesh.current) pingMesh.current.visible = state.age < 1.8
        // The readout: a second chirp once the contacts are marked.
        if (!state.reported && state.age > 1.3) {
            state.reported = true
            playMuseumSound('beeps', { at: state.origin.toArray(), volume: 0.6 })
        }
    })
    const desk = useMemo(() => {
        const texture = keysTexture()
        return new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: '#ffffff', emissiveIntensity: 0.7, roughness: 0.62, metalness: 0 })
    }, [])
    const keys = useMemo(() => keyLampMaterial(desk.map), [desk])
    const cushion = useMemo(() => {
        // Woven upholstery: a fine twill read through the roughness.
        const weave = paintedTexture('ship-upholstery', 256, (context, size, random) => {
            speckle(context, size, random, { base: '#3a5878', flecks: ['#34506e', '#40618a', '#2e4864'], count: 6000, flecksSize: [0.5, 1.2] })
            context.globalAlpha = 0.12
            for (let k = -size; k < size * 2; k += 4) { context.strokeStyle = k % 8 ? '#000' : '#fff'; context.beginPath(); context.moveTo(k, 0); context.lineTo(k + size, size); context.stroke() }
            context.globalAlpha = 1
        }, { repeat: [6, 6] })
        return new THREE.MeshStandardMaterial({ map: weave, vertexColors: true, roughness: 0.85, metalness: 0 })
    }, [])
    const holo = useMemo(() => new THREE.ShaderMaterial({ uniforms: { time: screen.uniforms.time, level: { value: 0.9 } }, vertexShader: WORLD_VERTEX, fragmentShader: STATION_HOLO,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }), [screen])
    useEffect(() => () => { desk.dispose(); keys.dispose(); holo.dispose() }, [desk, keys, holo])
    useTime([keys])
    // Steady but for the odd dropped frame, and the dip as the drive takes the power.
    useFrame(({ clock }) => {
        const t = clock.elapsedTime
        holo.uniforms.level.value = (0.92 - (Math.sin(t * 0.7) * Math.sin(t * 1.9) > 0.93 ? 0.4 * (0.5 + 0.5 * Math.sin(t * 60)) : 0)) * (1 - 0.6 * drive.current.dim)
    })
    const placements = STATION_PLACEMENTS
    const parts = prebuilt('ship-stations', stationParts)
    return <group name="asset:stations">
        <mesh geometry={parts.bases} material={hull} />
        <mesh geometry={parts.fittings} material={fit} />
        <mesh geometry={parts.desks} material={desk} />
        <mesh geometry={parts.desks} material={keys} renderOrder={1} />
        <mesh geometry={parts.screens} material={screen} />
        <mesh geometry={parts.holos} material={holo} renderOrder={3} />
        <mesh ref={overlayMesh} geometry={parts.holos} material={overlay} renderOrder={4} visible={false} />
        <mesh ref={pingMesh} geometry={deck} material={ping} renderOrder={4} visible={false} />
        <mesh geometry={parts.strips} material={cyan} />
        <Chairs items={parts.chairs} frame={fit} cushion={cushion} drive={drive} />
        <Glows items={placements.map(({ side, z }) => [[side * 6.0, 2.4, z], 3.2])} color="#3fd8ff" opacity={0.12} />
        {placements.map(placement => <ScanControl key={`${placement.side}${placement.z}`} placement={placement} scan={scan} scope={scope} active={active} />)}
    </group>
}

// The crew chairs: those within a few metres of the eye drawn in full, the
// rest with one bevel step fewer (no visible difference at that distance).
const CHAIR_NEAR = 4.5
function Chairs({ items, frame, cushion, drive }) {
    const [near, far] = [prebuilt('ship-chair', chairGeometries), prebuilt('ship-chair-far', () => chairGeometries(true))]
    const holder = useRef(null)
    const meshes = useRef([])
    const matrices = useMemo(() => items.map(({ position, rotation }) => new THREE.Matrix4().compose(new THREE.Vector3(...position),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(1, 1, 1))), [items])
    // A jump swings them on their casters: each turns its own way, overshoots and settles.
    const swing = useMemo(() => items.map((_, index) => ({ angle: 0, speed: 0, side: index % 3 ? 1 : -1, loose: 0.7 + (index * 0.37) % 0.6 })), [items])
    const kicked = useRef(0)
    const swung = useMemo(() => ({ turn: new THREE.Matrix4(), matrix: new THREE.Matrix4() }), [])
    const shown = useRef(-1)
    const eye = useMemo(() => new THREE.Vector3(), [])
    useFrame(({ camera }, delta) => {
        if (!holder.current) return
        const { kick } = drive.current
        const jump = kick > kicked.current + 0.3
        kicked.current = kick
        let moving = false
        for (const chair of swing) {
            if (jump) chair.speed += chair.side * chair.loose * 3.2 * kick
            if (!chair.speed && !chair.angle) continue
            const dt = Math.min(delta, 0.04)
            chair.speed += (-11 * chair.angle - 1.5 * chair.speed) * dt
            chair.angle += chair.speed * dt
            if (Math.abs(chair.speed) + Math.abs(chair.angle) < 0.002) chair.speed = chair.angle = 0
            moving = true
        }
        holder.current.worldToLocal(eye.copy(camera.position))
        let mask = 0
        matrices.forEach((matrix, index) => { if (Math.hypot(eye.x - matrix.elements[12], eye.z - matrix.elements[14]) < CHAIR_NEAR) mask |= 1 << index })
        if (mask === shown.current && !moving) return
        shown.current = mask
        meshes.current.forEach((mesh, slot) => {
            let count = 0
            matrices.forEach((matrix, index) => { if (Boolean(mask & (1 << index)) === slot < 2) mesh.setMatrixAt(count++, swung.matrix.multiplyMatrices(matrix, swung.turn.makeRotationY(swing[index].angle))) })
            mesh.count = count
            mesh.visible = count > 0
            mesh.instanceMatrix.needsUpdate = true
        })
    })
    const parts = [[near.frame, frame], [near.cushion, cushion], [far.frame, frame], [far.cushion, cushion]]
    return <group ref={holder} name="each:chair">
        {parts.map(([geometry, material], slot) => <instancedMesh key={slot} ref={mesh => { meshes.current[slot] = mesh }} args={[geometry, material, items.length]}
            frustumCulled={false} visible={false} />)}
    </group>
}

// Cargo crates stacked by the entrance, clear of the wall's conduits and
// ribs; the small one sits square on the big one.
function Crates() {
    const { body, labels, material, label } = useMemo(() => {
        const texture = crateTexture()
        return {
            body: prebuilt('ship-crate', crateGeometry),
            labels: prebuilt('ship-crate-labels', crateLabels),
            material: new THREE.MeshStandardMaterial({ map: texture, ...reliefMaps(texture, { strength: 2.2, roughness: [0.8, 0.5] }), vertexColors: true, metalness: 0.35 }),
            label: new THREE.MeshStandardMaterial({ map: crateLabelTexture(), roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -1 }),
        }
    }, [])
    useEffect(() => () => { for (const item of [body, labels, material, label]) item.dispose() }, [body, labels, material, label])
    const items = useMemo(() => [-1, 1].flatMap(side => [
        { position: [side * 6.8, 0.55, -1.6], scale: 1.1, rotation: [0, 0.02 * side, 0], color: '#8c96a0' },
        { position: [side * 6.85, 0.5, -2.85], scale: 1.0, rotation: [0, -0.06 * side, 0], color: side > 0 ? '#c27a2c' : '#7d8a6a' },
        { position: [side * 6.78, 1.1 + 0.425 * 1.05, -1.65], scale: 0.85, rotation: [0, 0.12 * side, 0], color: '#a8b0b8' },
        { position: [side * 5.78, 0.4, -1.75], scale: 0.8, rotation: [0, -0.1 * side, 0], color: side > 0 ? '#7d8a6a' : '#c27a2c' },
    ]), [])
    const plain = useMemo(() => items.map(({ position, scale, rotation }) => ({ position, scale, rotation })), [items])
    return <group name="each:crate">
        <Instances geometry={body} material={material} items={items} />
        <Instances geometry={labels} material={label} items={plain} />
    </group>
}

// The holotable's other pictures: this ship, a tactical plot of the asteroid
// field outside, and the galaxy. Built once; only the one showing is drawn.
// Fetched only for the end of December.
const HologramHat = lazy(() => import('./StarshipFestive'))

function useHoloModels(quality) {
    return useMemo(() => {
        // A delta-winged ship like the crest's.
        const hull = shipModel()
        // Rocks scattered over the plot, and the sweep of its radar.
        const random = seeded(83)
        const rocks = Array.from({ length: 11 }, () => {
            const angle = random() * Math.PI * 2
            const r = 0.18 + random() * 0.46
            return { position: [Math.cos(angle) * r, -0.08 + random() * 0.2, Math.sin(angle) * r], scale: 0.4 + random() * 0.9, rotation: [random() * 6, random() * 6, 0] }
        })
        const rock = asteroidGeometry(5, 3).scale(0.07, 0.07, 0.07)
        const sweep = new THREE.CircleGeometry(0.66, 24, 0, 0.8).rotateX(-Math.PI / 2)
        const rings = [0.25, 0.45, 0.66].map(r => new THREE.RingGeometry(r - 0.006, r, 64).rotateX(-Math.PI / 2))
        // Two spiral arms of stars round a warm core.
        const count = quality === 'high' ? 1400 : 700
        const positions = new Float32Array(count * 3)
        const colours = new Float32Array(count * 3)
        const core = new THREE.Color('#ffe7c2')
        const arm = new THREE.Color('#7fe9ff')
        const colour = new THREE.Color()
        for (let index = 0; index < count; index += 1) {
            const along = 0.03 + 0.6 * random() ** 0.8
            const angle = (index % 2) * Math.PI + along * 6.2 + (random() - 0.5) * (0.7 + along)
            const r = along + (random() - 0.5) * 0.07
            positions.set([Math.cos(angle) * r, (random() - 0.5) * 0.07 * (1 - along), Math.sin(angle) * r], index * 3)
            colour.copy(core).lerp(arm, Math.min(1, along * 2.2))
            colours.set([colour.r, colour.g, colour.b], index * 3)
        }
        const galaxy = new THREE.BufferGeometry()
        galaxy.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        galaxy.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        return { hull, rocks, rock, sweep, rings, galaxy }
    }, [quality])
}

const HOLO_MODES = 4
const MORPH_SECONDS = 0.6

const HOLO_CYAN = new THREE.Color('#59e3ff')
const HOLO_AMBER = new THREE.Color('#ffa230')

function Holotable({ quality, scope, active, life }) {
    const { hullDark, cyan } = materials()
    const { pedestal, kick, fittings, lamps } = useMemo(() => ({
        ...prebuilt('ship-table-fittings', holotableFittings), pedestal: holotablePedestal(),
        kick: new THREE.LatheGeometry([new THREE.Vector2(1.625, 0.14), new THREE.Vector2(1.625, 0.17)], 6),
    }), [])
    useEffect(() => () => { pedestal.dispose(); kick.dispose() }, [pedestal, kick])
    const { holo, globe, table } = useMemo(() => ({ holo: hologramMaterial('#59e3ff'), globe: hologramMaterial('#59e3ff', true), table: tableMaterial() }), [])
    useEffect(() => () => { globe.dispose(); table.dispose() }, [globe, table])
    useTime([holo, globe, table])
    const ringMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: '#9ff0ff', transparent: true, opacity: 0.6, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), [])
    const sweepMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: '#59e3ff', transparent: true, opacity: 0.22, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), [])
    const contactMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffb347', wireframe: true, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), [])
    const starMaterial = useMemo(() => new THREE.PointsMaterial({ size: 0.035, map: glowTexture(1.6), vertexColors: true, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }), [])
    // The same stars seen from among them.
    const chartMaterial = useMemo(() => { const material = starMaterial.clone(); material.size = 0.13; material.opacity = 1; return material }, [starMaterial])
    useEffect(() => () => chartMaterial.dispose(), [chartMaterial])
    const models = useHoloModels(quality)
    const season = useSeason()
    const flashMaterial = useGlowSprite('#7fe9ff')
    useEffect(() => () => {
        for (const item of [holo, ringMaterial, sweepMaterial, contactMaterial, starMaterial]) item.dispose()
        for (const item of [models.hull, models.rock, models.sweep, models.galaxy, ...models.rings]) item.dispose()
    }, [holo, ringMaterial, sweepMaterial, contactMaterial, starMaterial, models])
    // With somebody either side of the table (PairPlaces) its stars come up out of it and fill the deck.
    const pair = useMemo(() => createPair(), [])
    const chart = useRef(null)
    const display = useRef(null)
    const modes = useRef([])
    const spinners = useRef([])
    const orbit = useRef(null)
    const radar = useRef(null)
    const contact = useRef(null)
    const flash = useRef(null)
    // `shown` is on the table; a change collapses it into the table and
    // raises `next` in its place over MORPH_SECONDS.
    const change = useRef({ shown: 0, next: 0, t: 1 })
    const ready = useCooldown(MORPH_SECONDS + 0.15)
    useMuseumProp({
        id: 'starship-holotable', scope, active, radius: 0.9, position: [0, 1.25, -9.4],
        label: 'Change the hologram',
        // Shared: which model is on the table.
        onUse: ({ state: wanted, restore = false } = {}) => {
            const state = change.current
            const told = Number.isInteger(wanted) && wanted < HOLO_MODES
            if (told && wanted === state.next) return false
            if (!told && !ready()) return false
            if (told) ready()
            state.next = told ? wanted : (state.next + 1) % HOLO_MODES
            if (restore) {
                state.shown = state.next
                state.t = 1
                return false
            }
            state.t = 0
            playMuseumSound('beeps', { at: [0, 1.2, -9.4] })
            return state.next
        },
    })
    useMuseumSoundEmitter('hum', [0, 1.0, -9.4], { reach: 9, active })
    useFrame(({ clock }, delta) => {
        if (!display.current) return
        const t = clock.elapsedTime
        const state = change.current
        state.t = Math.min(1, state.t + Math.min(delta, 0.05) / MORPH_SECONDS)
        if (state.t >= 0.5) state.shown = state.next
        // 1 when settled; dips to 0 (a flat disc on the table) mid-change.
        const height = state.t < 0.5 ? 1 - state.t * 2 : state.t * 2 - 1
        const eased = height * height * (3 - 2 * height)
        display.current.position.y = 1.24 + Math.sin(t * 1.1) * 0.03
        display.current.scale.set(1 + 0.3 * (1 - eased), Math.max(0.02, eased), 1 + 0.3 * (1 - eased))
        modes.current.forEach((group, index) => { if (group) group.visible = index === state.shown })
        const flicker = state.t < 1 ? 0.6 + 0.4 * Math.sin(t * 90) : 1
        holo.uniforms.opacity.value = globe.uniforms.opacity.value = 0.75 * flicker
        table.uniforms.busy.value = 1 - eased
        // While the ship speaks the table turns amber and draws its voice.
        const speaking = Math.min(1, life.amber * 1.5)
        table.uniforms.speaking.value = speaking
        table.uniforms.voice.value = life.voice
        holo.uniforms.colour.value.copy(HOLO_CYAN).lerp(HOLO_AMBER, speaking)
        globe.uniforms.colour.value.copy(holo.uniforms.colour.value)
        ringMaterial.opacity = 0.6 * flicker
        flashMaterial.opacity = 0.6 * (1 - eased) * (state.t < 1 ? 1 : 0)
        if (flash.current) flash.current.visible = state.t < 1
        const step = Math.min(delta, 0.05)
        const open = pair.charge * pair.charge * (3 - 2 * pair.charge)
        chart.current.visible = open > 0.01
        chart.current.scale.set(0.5 + 6.2 * open, 0.5 + 21 * open, 0.5 + 6.2 * open)
        chart.current.rotation.y += step * 0.16
        spinners.current.forEach((group, index) => { if (group) group.rotation.y += step * [0.35, 0.3, 0.12, 0.18][index] })
        if (orbit.current) orbit.current.rotation.z += step * 0.6
        if (radar.current) radar.current.rotation.y -= step * 2.2
        if (contact.current) contact.current.scale.setScalar(1 + 0.25 * Math.sin(t * 6))
    })
    // Kept below the sight line from the entrance to the screen's lower edge,
    // so the hologram never sits over the photograph.
    return <><PairPlaces room="starship" pair={pair} color="#59e3ff" active={active} onFull={() => playMuseumSound('sparkle', { at: [0, 1.4, -9.4] })} /><group name="asset:holotable" position={[0, 0, -9.4]}>
        <mesh geometry={pedestal} material={hullDark} />
        <mesh geometry={fittings} material={materials().structure} />
        <mesh geometry={lamps} material={cyan} />
        <mesh geometry={kick} material={cyan} />
        <mesh material={table} position={[0, 0.813, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[1.4, 6, Math.PI / 6]} /></mesh>
        <points ref={chart} geometry={models.galaxy} material={chartMaterial} position={[0, 1.75, 0]} rotation={[0.08, 0, 0.05]} visible={false} frustumCulled={false} />
        <LightBeam from={[0, 0.82, 0]} to={[0, 1.28, 0]} radiusFrom={0.95} radiusTo={0.7} color="#5fe4ff" opacity={0.2} />
        <group ref={display} position={[0, 1.24, 0]}>
            {/* The planet outside, its rings and a moon. */}
            <group ref={element => { modes.current[0] = element }} position={[0, season.festive ? -0.2 : 0, 0]} scale={season.festive ? 0.7 : 1}>{/* (In its hat it sits lower, still clear of the photograph.) */}
                <group ref={element => { spinners.current[0] = element }}>
                    <mesh material={globe}><sphereGeometry args={[0.32, 48, 32]} /></mesh>
                    {season.festive && <Suspense fallback={null}><HologramHat /></Suspense>}
                    <mesh material={ringMaterial} rotation={[1.3, 0.2, 0]}><ringGeometry args={[0.44, 0.47, 48]} /></mesh>
                    <group ref={orbit} rotation={[1.1, -0.4, 0]}>
                        <mesh material={ringMaterial}><ringGeometry args={[0.6, 0.615, 48]} /></mesh>
                        <mesh material={holo} position={[0.61, 0, 0]}><icosahedronGeometry args={[0.05, 3]} /></mesh>
                    </group>
                </group>
            </group>
            {/* This ship. */}
            <group ref={element => { modes.current[1] = element }} visible={false}>
                <group ref={element => { spinners.current[1] = element }} rotation={[0.25, 0, 0]} scale={1.25}>
                    <mesh geometry={models.hull} material={holo} />
                    {[-0.2, 0.2].map(x => <Glow key={x} position={[x, 0, 0.5]} color="#7fe9ff" size={0.24} opacity={0.8} />)}
                </group>
            </group>
            {/* The asteroid field as a plot: range rings, rocks, a radar sweep and one contact. */}
            <group ref={element => { modes.current[2] = element }} visible={false}>
                <group ref={element => { spinners.current[2] = element }}>
                    {models.rings.map((ring, index) => <mesh key={index} geometry={ring} material={ringMaterial} position={[0, -0.12, 0]} />)}
                    <group ref={radar} position={[0, -0.115, 0]}><mesh geometry={models.sweep} material={sweepMaterial} /></group>
                    <Instances geometry={models.rock} material={holo} items={models.rocks} />
                    <mesh ref={contact} material={contactMaterial} position={[0.34, 0.05, -0.28]}><octahedronGeometry args={[0.05, 0]} /></mesh>
                </group>
            </group>
            {/* The galaxy, seen at a slant. */}
            <group ref={element => { modes.current[3] = element }} visible={false} rotation={[0.45, 0, 0.1]}>
                <group ref={element => { spinners.current[3] = element }}>
                    <points geometry={models.galaxy} material={starMaterial} />
                    <Glow position={[0, 0, 0]} color="#ffdcae" size={0.55} opacity={0.75} />
                </group>
            </group>
        </group>
        <sprite ref={flash} material={flashMaterial} position={[0, 0.95, 0]} scale={[2.4, 1.2, 1]} visible={false} renderOrder={6} />
        <Particles kind="firefly" count={quality === 'high' ? 50 : 20} low={[-0.8, 0.9, -0.8]} high={[0.8, 1.45, 0.8]} size={0.03} speed={0.6}
            color="#9ff0ff" opacity={0.8} seed={19} />
        {/* (Kept low: from the door the photo begins a hand above it.) */}
        <Glow position={[0, 0.98, 0]} color="#3fd8ff" size={1.05} opacity={0.4} />
    </group></>
}

const PLAIN = {}

function HoloScreen({ screen, photo, portal, drive }) {
    const { hullDark, cyan } = materials()
    const edge = useMemo(() => new THREE.MeshBasicMaterial({ color: '#7fe9ff', toneMapped: false }), [])
    const [x, y, z] = screen.position
    const { width, height } = screen
    // The stage keeps its full width whatever hangs over it: a visitor is stopped at its face.
    const stage = Math.max(width, 8.4)
    const metal = materials().fit
    const { base, pylon, panels, tracks } = useMemo(() => ({ base: emitterBase(stage + 1.6), pylon: pylonGeometry(y + 1.2), panels: stagePanels(stage + 1.4),
        tracks: new THREE.PlaneGeometry(0.028, stage + 1.3).rotateZ(Math.PI / 2) }), [stage, y])
    useEffect(() => () => { for (const item of [base, pylon, panels, tracks, edge]) item.dispose() }, [base, pylon, panels, tracks, edge])
    // Light runs along the stage's face, faster when the drive is up.
    const track = useMemo(() => runwayMaterial(cyan.color), [cyan])
    useEffect(() => () => track.dispose(), [track])
    useFrame((_, delta) => { track.uniforms.travel.value += Math.min(delta, 0.05) * (0.22 + 1.2 * drive.current.warp) })
    return <group name="asset:photo-emitter" position={[x, 0, z]}>
        <group position={[0, y, 0]}>
            <PhotoScreen photo={photo} width={width} height={height} portal={portal}
                effect={PLAIN} />
            {[[0, height / 2 + 0.04, width + 0.1, 0.03], [0, -height / 2 - 0.04, width + 0.1, 0.03]].map(([ex, ey, ew, eh]) =>
                <mesh key={ey} material={edge} position={[ex, ey, 0.01]}><planeGeometry args={[ew, eh]} /></mesh>)}
            {/* The projector's bloom is behind the picture: the picture itself stands clear and solid. */}
            <Glow position={[0, 0, -0.35]} color={photo?.tint ?? '#7fe9ff'} size={Math.max(width, height) * 1.8} opacity={0.18} softness={2.2} />
        </group>
        {/* Emitter pylons either side. */}
        {[-1, 1].map(side => <group key={side} position={[side * (width / 2 + 0.6), 0, 0.3]}>
            <mesh geometry={pylon} material={metal} />
            <mesh material={edge} position={[-side * 0.19, y, 0]}><boxGeometry args={[0.02, height, 0.06]} /></mesh>
            <Glow position={[-side * 0.12, y, 0.1]} color="#5fe4ff" size={0.9} opacity={0.6} />
        </group>)}
        <mesh geometry={base} material={hullDark} />
        <mesh geometry={panels} material={metal} />
        {[0.2, 0.92].map(at => <mesh key={at} geometry={tracks} material={track} position={[0, at, 0.79]} />)}
        <mesh material={edge} position={[0, 1.124, 0.3]}><boxGeometry args={[stage + 1.4, 0.016, 0.04]} /></mesh>
        <mesh material={cyan} position={[0, 0.045, 0.63]}><boxGeometry args={[stage + 1.4, 0.02, 0.02]} /></mesh>
    </group>
}

// ------------------------------------------------- foreground and the way out

// Between the entrance and the holotable: the ship's crest inlaid in the
// deck, a sensor ring overhead, and lit floor grilles.
function Foreground() {
    const { frame, cyan, hullDark } = materials()
    const crest = useMemo(() => signTexture('ship-crest', 512, 512, (context, width) => {
        context.clearRect(0, 0, width, width)
        context.translate(width / 2, width / 2)
        context.strokeStyle = '#59e3ff'
        context.fillStyle = '#59e3ff'
        context.lineWidth = 10
        context.beginPath(); context.arc(0, 0, 220, 0, Math.PI * 2); context.stroke()
        context.lineWidth = 3
        context.beginPath(); context.arc(0, 0, 196, 0, Math.PI * 2); context.stroke()
        for (let index = 0; index < 24; index += 1) {
            const angle = index / 24 * Math.PI * 2
            context.fillRect(Math.cos(angle) * 206 - 3, Math.sin(angle) * 206 - 3, 6, 6)
        }
        // A delta-winged ship over a star.
        context.lineWidth = 8
        context.beginPath(); context.moveTo(0, -140); context.lineTo(110, 90); context.lineTo(0, 45); context.lineTo(-110, 90); context.closePath(); context.stroke()
        context.beginPath()
        for (let index = 0; index < 10; index += 1) {
            const r = index % 2 ? 14 : 36
            const angle = index / 10 * Math.PI * 2 - Math.PI / 2
            context.lineTo(Math.cos(angle) * r, Math.sin(angle) * r - 10)
        }
        context.closePath(); context.fill()
    }), [])
    const grille = useMemo(() => {
        const texture = paintedTexture('ship-grille-glow', 256, context => {
            context.fillStyle = '#000000'
            context.fillRect(0, 0, 256, 256)
            for (let y = 10; y < 246; y += 18) { context.fillStyle = '#3fd8ff'; context.fillRect(14, y, 228, 8) }
        })
        return new THREE.MeshStandardMaterial({ color: '#1a1f26', metalness: 0.1, roughness: 0.85, emissiveMap: texture, emissive: '#5fdcff', emissiveIntensity: 0.6 })
    }, [])
    const ring = useRef(null)
    // It swings to a bearing, listens a while, and swings to the next: heavy, so it starts slowly and overruns.
    const seek = useRef({ goal: 0.8, speed: 0, wait: 3, turn: 0 })
    useFrame((_, delta) => {
        if (!ring.current) return
        const state = seek.current
        const dt = Math.min(delta, 0.04)
        state.wait -= dt
        if (state.wait < 0) {
            state.turn += 1
            state.goal += (state.turn % 3 ? 1 : -1) * (0.7 + 1.1 * ((state.turn * 0.618) % 1))
            state.wait = 5 + 5 * ((state.turn * 0.414) % 1)
        }
        state.speed += THREE.MathUtils.clamp(3.2 * (state.goal - ring.current.rotation.y) - 2.1 * state.speed, -0.9, 0.9) * dt
        ring.current.rotation.y += state.speed * dt
    })
    const struts = useMemo(() => Array.from({ length: 4 }, (_, index) => {
        const angle = index * Math.PI / 2 + Math.PI / 4
        return { position: [Math.cos(angle) * 1.25, 6.24, Math.sin(angle) * 1.25] }
    }), [])
    const strut = useMemo(() => new THREE.CylinderGeometry(0.025, 0.025, 0.74, 8), [])
    return <group>
        <mesh position={[0, 0.012, -5.6]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[2.6, 2.6]} />
            <meshBasicMaterial map={crest} transparent opacity={0.55} toneMapped={false} depthWrite={false} blending={THREE.AdditiveBlending} /></mesh>
        {[-1, 1].flatMap(side => [-4.4, -15.2].map(z => <mesh key={`${side}${z}`} material={grille} position={[side * 3.6, 0.008, z]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.9, 1.6]} />
        </mesh>))}
        {/* The sensor ring, well above the line of sight to the screen. */}
        <group position={[0, 0, -5.6]}>
            <group ref={ring} position={[0, 5.85, 0]}>
                <mesh material={hullDark} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[1.25, 0.09, 8, 48]} /></mesh>
                <mesh material={cyan} position={[0, -0.09, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[1.25, 0.025, 6, 48]} /></mesh>
                {[0, 1, 2, 3, 4, 5].map(index => <mesh key={index} material={frame} position={[Math.cos(index * 1.047) * 1.25, -0.06, Math.sin(index * 1.047) * 1.25]}>
                    <boxGeometry args={[0.18, 0.14, 0.18]} />
                </mesh>)}
            </group>
            <Instances geometry={strut} material={frame} items={struts} />
            <Glow position={[0, 5.7, 0]} color="#59e3ff" size={2.8} opacity={0.12} />
        </group>
    </group>
}

// The drive's core glowing in the bulkhead: it idles, and as the drive spools
// up it runs faster and whiter, stutters at the jump and dips with the lights.
function DriveCore({ drive, life }) {
    const geometry = useMemo(() => prebuilt('ship-core', () => coreGeometry(BACK - 0.01)), [])
    const material = useMemo(() => coreMaterial(), [])
    useEffect(() => () => material.dispose(), [material])
    const glow = useGlowSprite('#38c8ff', 1.4)
    useFrame(({ clock }, delta) => {
        const state = drive.current
        const { flow, power, colour } = material.uniforms
        flow.value += Math.min(delta, 0.05) * (0.8 + 2.2 * state.rumble + 7 * state.warp + 5 * life.pulse)
        const breath = 1 + 0.07 * Math.sin(clock.elapsedTime * 1.1) + 0.04 * Math.sin(clock.elapsedTime * 2.7)
        power.value = (breath + 0.7 * state.rumble + 0.9 * state.warp + 2.4 * life.pulse) * (1 - 0.6 * state.kick) * (0.35 + 0.65 * life.lights)
        colour.value.copy(CORE_LIGHT).lerp(CORE_HOT, Math.min(1, state.warp + 0.8 * life.pulse)).lerp(AMBER_LIGHT, 0.7 * life.amber)
        glow.opacity = 0.34 * Math.min(2, power.value)
    })
    return <group>
        <mesh geometry={geometry} material={material} />
        {/* Its light on the bulkhead round it. */}
        <group>{[-1, 1].map(side => <sprite key={side} material={glow} position={[side * CORE.xs[1], (CORE.low + CORE.high) / 2, BACK - 0.6]} scale={[5.2, 5.6, 1]} renderOrder={4} />)}</group>
    </group>
}

// The post they are passing, turning slowly in the middle distance: slower
// than the rocks go by, quicker than the stars, and gone in hyperspace with the rest.
function Station({ drive }) {
    const { hull, lights } = useMemo(() => prebuilt('ship-station', stationGeometry), [])
    const post = useRef(null)
    useFrame(({ clock }, delta) => {
        const { asteroids } = drive.current
        post.current.visible = asteroids < 100
        post.current.position.z = -44 + 9 * Math.sin(clock.elapsedTime * 0.013) + asteroids * 0.6
        post.current.rotation.z += Math.min(delta, 0.05) * 0.055
    })
    return <group ref={post} position={[74, 17, -44]} rotation={[0.25, -0.75, 0]}>
        <mesh geometry={hull} material={materials().structure} />
        <mesh geometry={lights} material={materials().amber} />
    </group>
}

// The ship's nacelles outside the side windows, burning with the same plasma
// as the core: at idle a slow pulse runs aft, at the jump they blaze.
function Nacelles({ drive }) {
    const { hull, glow } = useMemo(() => prebuilt('ship-nacelles', nacelleGeometry), [])
    const burn = useMemo(() => new THREE.MeshBasicMaterial({ color: CORE_LIGHT.clone(), toneMapped: false, fog: false }), [])
    useEffect(() => () => burn.dispose(), [burn])
    const flare = useGlowSprite('#38a8ff', 1.4)
    useFrame(({ clock }) => {
        const state = drive.current
        const t = clock.elapsedTime
        const power = (0.92 + 0.14 * Math.sin(t * 1.1) + 0.05 * Math.sin(t * 2.7)) * (1 + 1.1 * state.rumble + 1.2 * state.warp) * (1 - 0.5 * state.kick)
        burn.color.copy(NACELLE_LIGHT).lerp(CORE_HOT, Math.min(1, state.warp)).multiplyScalar(power)
        flare.color.copy(CORE_LIGHT).lerp(CORE_HOT, Math.min(1, state.warp))
        flare.opacity = Math.min(1, 0.5 * power)
    })
    return <group>
        <mesh geometry={hull} material={materials().structure} />
        <mesh geometry={glow} material={burn} />
        {[-1, 1].flatMap(side => [[NACELLE.bow - 0.6, 5.5], [-9.5, 4.6], [NACELLE.stern + 0.5, 6]].map(([z, size]) =>
            <sprite key={`${side}${z}`} material={flare} position={[side * (NACELLE.x - 1.2), NACELLE.y, z]} scale={[size, size, 1]} renderOrder={3} />))}
    </group>
}

// Lockers either side of the entrance door, the deck's name above it, a
// door keypad, and red extinguisher cabinets on the lower walls.
function ExitWall() {
    const { frame, cyan } = materials()
    const sign = useMemo(() => signTexture('ship-deck-sign2', 1024, 140, (context, width, height) => {
        context.fillStyle = '#04080c'
        context.fillRect(0, 0, width, height)
        context.fillStyle = '#7fe9ff'
        fitText(context, 'OBSERVATION  DECK  ·  03', { x: width / 2, y: height / 2 - 4, width: width - 120, size: 74, weight: 600, family: 'Arial, sans-serif' })
        context.fillRect(60, height - 22, width - 120, 4)
    }), [])
    const parts = useMemo(() => ({ locker: prebuilt('ship-locker', lockerGeometry), cabinet: prebuilt('ship-cabinet', extinguisherCabinet), metal: materials().fit, bench: prebuilt('ship-bench', benchGeometry), planter: prebuilt('ship-planter', planterGeometry), helmet: prebuilt('ship-helmet', helmetGeometry),
        helmetPaint: new THREE.MeshStandardMaterial({ map: helmetPaintTexture(), roughness: 0.26, metalness: 0.05 }),
        helmetFit: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }), 'plastic', { scale: 12 }),
        // Gold-film visor: smudges and faint wipe marks in its sheen.
        visor: surfaceDetail(new THREE.MeshStandardMaterial({ color: '#c99a3e', roughness: 0.12, metalness: 1, envMapIntensity: 1.2 }), 'brushedMetal',
            { scale: 14, grime: 0.3, grimeColor: '#6a5a3a', roughness: [0.7, 2.4] }),
        lamp: new THREE.MeshBasicMaterial({ color: '#ffc6f2', toneMapped: false }),
        paint: (texture => new THREE.MeshStandardMaterial({ map: texture, ...reliefMaps(texture, { strength: 1.4, roughness: [0.62, 0.34] }), vertexColors: true, metalness: 0.4 }))(lockerPaintTexture()),
        leaf: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }),
        label: new THREE.MeshStandardMaterial({ map: lockerLabelTexture(), roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -1 }),
        labels: mergeGeometries([-1, 1].flatMap(side => [0, 1, 2, 3].map(index => {
            // Each nameplate shows its own cell of the label sheet (2 x 8).
            const cell = (side > 0 ? 4 : 0) + index
            const plane = new THREE.PlaneGeometry(0.22, 0.06).rotateY(Math.PI).translate(side * (2.55 + index * 0.62), 1.65, BACK - 0.557)
            const uv = plane.getAttribute('uv')
            for (let k = 0; k < uv.count; k += 1) uv.setXY(k, (cell % 2 + uv.getX(k)) / 2, 1 - (Math.floor(cell / 2) + 1 - uv.getY(k)) / 8)
            return plane
        }))),
        glass: new THREE.MeshStandardMaterial({ color: '#bfe2ff', transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.6, depthWrite: false }),
        keypad: new THREE.MeshBasicMaterial({ map: keypadTexture(), toneMapped: false }) }), [])
    useEffect(() => () => {
        for (const item of [parts.locker, parts.cabinet.frame, parts.cabinet.bottle, parts.cabinet.glass, parts.glass, parts.keypad, parts.helmetPaint, parts.helmetFit, parts.visor, parts.lamp,
            parts.paint, parts.leaf, parts.label, parts.labels]) item.dispose()
    }, [parts])
    // Painted steel, each a slightly different batch; one door is a newer replacement.
    const lockers = useMemo(() => [-1, 1].flatMap(side => [0, 1, 2, 3].map(index => ({ position: [side * (2.55 + index * 0.62), 1.1, BACK - 0.28],
        color: side > 0 && index === 2 ? '#a9bcd8' : ['#8f9aa8', '#96a0ad', '#8a95a3', '#939daa'][(index + (side > 0 ? 1 : 0)) % 4] }))), [])
    const leds = useMemo(() => lockers.map(item => ({ position: [item.position[0] + 0.19, 1.28, BACK - 0.567] })), [lockers])
    const led = useMemo(() => new THREE.PlaneGeometry(0.03, 0.05).rotateY(Math.PI), [])
    // Cabinets stand off the wall on brackets, clear of its conduits.
    const cabinets = useMemo(() => [-1, 1].flatMap(side => [-10.1, -17.6].map(z => ({ position: [side * 7.26, 0.9, z], rotation: [0, side > 0 ? 0 : Math.PI, 0] }))), [])
    return <group name="asset:exit-wall">
        <Instances geometry={parts.locker} material={parts.paint} items={lockers} />
        <mesh geometry={parts.labels} material={parts.label} />
        {/* A bench before the right-hand lockers, a helmet left on it; a planter by the left. */}
        <group name="asset:bench" position={[3.48, 0, BACK - 1.0]}>
            <mesh geometry={parts.bench} material={parts.metal} />
            <group position={[0.5, 0.6, 0]} rotation={[0, 0.4, 0]}>
                <mesh geometry={parts.helmet.shell} material={parts.helmetPaint} />
                <mesh geometry={parts.helmet.body} material={parts.helmetFit} />
                <mesh geometry={parts.helmet.visor} material={parts.visor} />
            </group>
        </group>
        <group name="asset:planter" position={[-5.0, 0, BACK - 0.9]}>
            <mesh geometry={parts.planter.pot} material={parts.metal} />
            <mesh geometry={parts.planter.leaves} material={parts.leaf} />
            <mesh geometry={parts.planter.lamp} material={parts.lamp} />
            <Glow position={[0, 1.15, 0]} color="#ff8ae6" size={1.3} opacity={0.22} />
        </group>
        <Instances geometry={led} material={cyan} items={leds} />
        <mesh material={frame} position={[0, 4.75, BACK - 0.12]}><boxGeometry args={[4.0, 0.62, 0.08]} /></mesh>
        <mesh position={[0, 4.75, BACK - 0.165]} rotation={[0, Math.PI, 0]}><planeGeometry args={[3.8, 0.52]} />
            <meshBasicMaterial map={sign} toneMapped={false} /></mesh>
        {/* The door's keypad, on the bulkhead beside its frame. */}
        <mesh material={frame} position={[2.15, 1.35, BACK - 0.03]}><boxGeometry args={[0.2, 0.3, 0.04]} /></mesh>
        <mesh material={parts.keypad} position={[2.15, 1.35, BACK - 0.051]} rotation={[0, Math.PI, 0]}><planeGeometry args={[0.16, 0.26]} /></mesh>
        {cabinets.map(({ position, rotation }) => <group key={`${position[0]}${position[2]}`} name={`asset:cabinet${position[0]}${position[2]}`} position={position} rotation={rotation}>
            <mesh geometry={parts.cabinet.frame} material={parts.metal} />
            <mesh geometry={parts.cabinet.bottle} material={parts.metal} />
            <mesh geometry={parts.cabinet.glass} material={parts.glass} renderOrder={2} />
        </group>)}
    </group>
}

// The flight helmet's paint, on its shell's sphere UVs (u round from +x
// via the back, the front at u 0.75; v down from the crown to the rim): a
// red crest band between black pinstripes from brow to nape, a swept red
// stripe round the sides, a dark rim, and the wearer's number.
const helmetPaintTexture = () => paintedTexture('ship-helmet-paint', 512, (context, size) => {
    context.fillStyle = '#e9ebee'
    context.fillRect(0, 0, size, size)
    for (let y = 0; y < size; y += 1) {
        const theta = Math.PI * 0.72 * (y + 0.5) / size
        const around = 2 * Math.PI * 0.15 * Math.max(Math.sin(theta), 0.02)
        for (const [half, colour] of [[0.042, '#16181c'], [0.032, '#b3261e']]) {
            const du = Math.min(0.5, half / around) * size
            context.fillStyle = colour
            for (const u of [0.25, 0.75]) context.fillRect(u * size - du, y, du * 2, 1)
        }
        if (theta > Math.PI * 0.64) { context.fillStyle = '#2a2d33'; context.fillRect(0, y, size, 1) }
    }
    // The side stripe rises from the brow toward the nape on each side.
    for (const [colour, width] of [['#16181c', 22], ['#b3261e', 12]]) {
        context.strokeStyle = colour
        context.lineWidth = width
        for (const [from, to] of [[0.62, 0.3], [0.88, 1.2], [-0.12, 0.2]]) {
            context.beginPath()
            for (let k = 0; k <= 24; k += 1) {
                const u = from + (to - from) * k / 24
                const y = size * (0.66 - 0.2 * k / 24)
                if (k) context.lineTo(u * size, y); else context.moveTo(u * size, y)
            }
            context.stroke()
        }
    }
    // The number on each side, drawn narrow so it reads square on the shell
    // (a pixel of u is 2.2 of v there).
    context.fillStyle = '#16181c'
    context.font = 'bold 56px Arial, sans-serif'
    context.textAlign = 'center'
    context.scale(1 / 2.2, 1)
    for (const u of [0.42, 0.08]) context.fillText('07', u * size * 2.2, size * 0.4)
}, { repeat: [1, 1] })

// Locker paint: a satin enamel with fine orange peel, scuffs and scratches
// to bare metal, chipped edges and grime gathered toward the foot.
const lockerPaintTexture = () => paintedTexture('ship-locker-paint', 512, (context, size, random) => {
    speckle(context, size, random, { base: '#c9ced5', flecks: ['#c3c8cf', '#cfd4da', '#bec4cb'], count: 14000, flecksSize: [0.5, 1.4],
        blotches: [['rgba(60,50,40,0.06)', 20, 70], ['rgba(255,255,255,0.05)', 14, 60]] })
    const grime = context.createLinearGradient(0, size * 0.6, 0, size)
    grime.addColorStop(0, 'rgba(40,36,30,0)')
    grime.addColorStop(1, 'rgba(40,36,30,0.32)')
    context.fillStyle = grime
    context.fillRect(0, 0, size, size)
    context.lineCap = 'round'
    for (let index = 0; index < 70; index += 1) {
        const [x, y, a, l] = [random() * size, random() * size, random() * Math.PI, 8 + random() * 40]
        context.strokeStyle = random() < 0.7 ? 'rgba(235,240,245,0.45)' : 'rgba(30,30,32,0.3)'
        context.lineWidth = 0.6 + random()
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); context.stroke()
    }
    // Chips along the edges, where doors and hands knock the paint off.
    for (let index = 0; index < 120; index += 1) {
        const along = random() * size
        const edge = Math.floor(random() * 4)
        const inset = random() ** 3 * 14
        const [x, y] = [[along, inset], [along, size - inset], [inset, along], [size - inset, along]][edge]
        context.fillStyle = random() < 0.6 ? 'rgba(225,230,236,0.7)' : 'rgba(70,60,50,0.5)'
        context.beginPath(); context.ellipse(x, y, 1 + random() * 4, 1 + random() * 2.5, random() * 3, 0, Math.PI * 2); context.fill()
    }
}, { repeat: [1, 1] })

// Locker nameplates, a sheet of eight: deck, number and a crew name.
const lockerLabelTexture = () => paintedTexture('ship-locker-labels', 512, context => {
    const names = ['IVERSEN', 'OKONJO', 'MARCHETTI', 'TALU', 'BRANDT', 'NAKASHIMA', 'QUILLON', 'ADEYEMI']
    context.fillStyle = '#e9edf0'
    context.fillRect(0, 0, 512, 512)
    names.forEach((name, cell) => {
        const [x, y] = [(cell % 2) * 256, Math.floor(cell / 2) * 64]
        context.fillStyle = '#1d6f8a'
        context.fillRect(x + 4, y + 4, 48, 56)
        context.fillStyle = '#ffffff'
        fitText(context, `0${cell + 1}`, { x: x + 28, y: y + 32, width: 40, size: 30, weight: 700, family: 'Arial, sans-serif' })
        context.fillStyle = '#1a1e24'
        fitText(context, name, { x: x + 152, y: y + 26, width: 184, size: 30, weight: 700, family: 'Arial, sans-serif' })
        context.fillStyle = '#5a636e'
        fitText(context, 'DECK 03 · CREW', { x: x + 152, y: y + 50, width: 184, size: 14, weight: 600, family: 'Arial, sans-serif' })
        context.strokeStyle = '#9aa3ad'
        context.lineWidth = 2
        context.strokeRect(x + 1, y + 1, 254, 62)
    })
}, { repeat: [1, 1] })

// A tool chest rolled up between the right-hand stations, a mug and a
// datapad left on it.
function ToolChest() {
    const parts = useMemo(() => {
        const { body, screen } = prebuilt('ship-tool-chest', toolChestGeometry)
        const display = paintedTexture('ship-datapad', 128, context => {
            context.fillStyle = '#06131c'
            context.fillRect(0, 0, 128, 128)
            context.fillStyle = '#3fc8f0'
            for (let row = 0; row < 9; row += 1) context.fillRect(10, 30 + row * 10, 30 + ((row * 37) % 70), 4)
            context.fillRect(10, 8, 108, 12)
            context.strokeStyle = '#ffb347'
            context.lineWidth = 3
            context.strokeRect(84, 34, 34, 34)
        })
        return { body, screen, display: new THREE.MeshBasicMaterial({ map: display, toneMapped: false, color: '#9aa8b4' }) }
    }, [])
    useEffect(() => () => { for (const item of Object.values(parts)) item.dispose() }, [parts])
    return <group name="asset:tool-chest" position={[6.95, 0, -9.4]}>
        <mesh geometry={parts.body} material={materials().fit} />
        <mesh geometry={parts.screen} material={parts.display} />
    </group>
}

// The door keypad: a lit screen over a grid of keys.
const keypadTexture = () => paintedTexture('ship-keypad', 256, context => {
    context.fillStyle = '#0a0e12'
    context.fillRect(0, 0, 256, 256)
    context.fillStyle = '#1b6d86'
    context.fillRect(28, 20, 200, 64)
    context.fillStyle = '#9ff0ff'
    fitText(context, 'DECK 03', { x: 128, y: 54, width: 180, size: 40, weight: 700, family: 'Arial, sans-serif' })
    for (let row = 0; row < 4; row += 1) for (let column = 0; column < 3; column += 1) {
        context.fillStyle = row === 3 && column === 2 ? '#3aff9a' : '#2a3440'
        context.fillRect(40 + column * 62, 104 + row * 36, 52, 28)
    }
}, { repeat: [1, 1] })

// The lockers' painted canvases are drawn in idle time ahead of a visit.
// So are the heavier props' shapes (kept for later visits, not disposed).
prebuildWhenIdle([grimeTexture, () => prebuilt('ship-asteroid:0', () => asteroidGeometry(13, 6)), () => prebuilt('ship-asteroid:1', () => asteroidGeometry(21, 3)), () => prebuilt('ship-conduits', conduitGeometry), () => prebuilt('ship-light-strips', lightStripGeometry), deckTexture, keysTexture, crateTexture, crateLabelTexture, () => prebuilt('ship-stations', stationParts), () => prebuilt('ship-crate', crateGeometry),
    () => prebuilt('ship-crate-labels', crateLabels), () => prebuilt('ship-locker', lockerGeometry), () => prebuilt('ship-cabinet', extinguisherCabinet),
    () => prebuilt('ship-tool-chest', toolChestGeometry), lockerPaintTexture, lockerLabelTexture, helmetPaintTexture, () => prebuilt('ship-structure', shipStructure), () => prebuilt('ship-table-fittings', holotableFittings), () => prebuilt('ship-station', stationGeometry), () => prebuilt('ship-nacelles', nacelleGeometry), () => prebuilt('ship-core', () => coreGeometry(BACK - 0.01)), () => prebuilt('ship-chair', chairGeometries), () => prebuilt('ship-chair-far', () => chairGeometries(true)),
    () => prebuilt('ship-bench', benchGeometry), () => prebuilt('ship-deck-paint', deckPaint), () => prebuilt('ship-planter', planterGeometry), () => prebuilt('ship-helmet', helmetGeometry)])

const PANEL_LIGHT = new THREE.Color('#dcecff')
const CYAN_LIGHT = new THREE.Color('#57dcff')
const AMBER_LIGHT = new THREE.Color('#ffb347')
const CORE_LIGHT = new THREE.Color('#1c9dff')
const NACELLE_LIGHT = new THREE.Color('#5cc4ff')
const CORE_HOT = new THREE.Color('#8f6bff')

export default function StarshipTheme({ world, theme, photo, quality, visible }) {
    // The hyperdrive's state, run by the throttle and read by everything it moves.
    const drive = useRef({ phase: 'idle', t: 0, warp: 0, travel: 0, flash: 0, kick: 0, rumble: 0, dim: 0, lever: 0, planet: 1, asteroids: 0, dropEarly: false })
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const interior = useRef(null)
    const shown = useRef(0)
    // The happenings (StarshipLife); `life` carries the lights' dip and the nebula's glow.
    const states = useHappenings(world, HAPPENINGS, visible)
    const life = useMemo(() => ({ lights: 1, amber: 0, voice: 0, nebula: 0, pulse: 0, sweep: 0, sweepRoll: 0 }), [])
    const anchor = useRef(null)
    useFrame(({ clock }, delta) => {
        const state = drive.current
        shown.current = visible ? shown.current + delta : 0
        const { panelLight, cyan: strip } = materials()
        // The bridge (not the visitor's view) shudders as the drive spools
        // up and kicks at each jump; the lights dip and flicker with it.
        // (Not in the first seconds: whatever moves then is taken for a mover and
        // left out of the room's shadow map, and the hull would let the sun through.)
        const shake = shown.current > 7 && !reduced ? Math.max(state.rumble, state.kick) : 0
        const t = clock.elapsedTime
        if (interior.current) {
            interior.current.position.set(shake * 0.012 * Math.sin(t * 37), shake * 0.008 * Math.sin(t * 53 + 1), 0)
            interior.current.rotation.z = shake * 0.0015 * Math.sin(t * 29)
        }
        const flicker = 1 - (reduced ? 0.15 : 0.45) * state.kick * (0.5 + 0.5 * Math.sin(t * 70))
        // An announcement (StarshipLife) dips the panels and turns the strips amber.
        panelLight.color.copy(PANEL_LIGHT).multiplyScalar((1 - 0.3 * state.dim) * flicker * life.lights * (1 - 0.35 * Math.min(1, life.pulse)))
        strip.color.copy(CYAN_LIGHT).lerp(AMBER_LIGHT, life.amber).multiplyScalar(1 + 0.8 * state.warp + 0.7 * life.pulse)
    })
    // The bridge's lights are shared materials: leave them as found.
    useEffect(() => () => {
        const { panelLight, cyan: strip } = materials()
        panelLight.color.copy(PANEL_LIGHT)
        strip.color.copy(CYAN_LIGHT)
    }, [])
    const floor = useMemo(() => {
        const texture = deckTexture()
        return new THREE.MeshStandardMaterial({ map: texture, ...reliefMaps(texture, { strength: 1.7, roughness: [0.7, 0.5] }), metalness: 0.3, color: '#b4bdca' })
    }, [])
    const plates = useMemo(() => scaleUV(new THREE.PlaneGeometry(LOWER[0] * 2, BACK - FRONT), LOWER[0] * 2 / 4, (BACK - FRONT) / 4), [])
    // Markings painted on the plates: the holotable's keep-clear ring, the crew's mats, the way in.
    const paint = useMemo(() => prebuilt('ship-deck-paint', deckPaint), [])
    return <group ref={anchor}>
        <StarshipSky drive={drive} life={life} />
        <StarshipLife states={states} life={life} anchor={anchor} drive={drive} quality={quality} />
        <StarshipMoments world={world} active={visible} drive={drive} life={life} metal={materials().structure} />
        <Planet drive={drive} />
        <Asteroids quality={quality} drive={drive} />
        <Passing quality={quality} drive={drive} />
        <Nacelles drive={drive} />
        <Station drive={drive} />
        <Hyperspace drive={drive} />
        <mesh geometry={plates} material={floor} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, (BACK + FRONT) / 2]} />
        <Runway drive={drive} life={life} />
        <PhotoLight photo={photo} width={world.screen.width} z={-14.6} deep={6} />
        <mesh geometry={paint} material={materials().structure} />
        <group ref={interior}>
            <Hull theme={theme} />
            <Stations scope={world} active={visible} drive={drive} life={life} />
            <Crates />
            <Foreground />
            <ExitWall />
            <DriveCore drive={drive} life={life} />
            <ToolChest />
            <Holotable quality={quality} scope={world} active={visible} life={life} />
            <HoloScreen screen={world.screen} photo={photo} portal={world.print} drive={drive} />
            <HyperdriveThrottle screen={world.screen} drive={drive} scope={world} active={visible} />
        </group>
        <Particles kind="dust" count={quality === 'high' ? 160 : 60} low={[-6, 0.4, -19]} high={[6, 6, -1.5]} size={0.025} speed={0.3}
            color="#bfe6ff" opacity={0.35} seed={9} />
    </group>
}
