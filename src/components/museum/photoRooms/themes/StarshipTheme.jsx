/* eslint-disable react-hooks/immutability -- Light panels and holograms animate in place. */
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, Glow, Instances, LightBeam, Particles, PhotoScreen, SkyDome, paintedTexture, reliefMaps, rockGeometry, seeded, signTexture, speckle, useTime } from '../kit'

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

// Hull plating: a random subdivision into panels, with seams, bolts, vents,
// hatches and stencilled labels.
const hullTexture = () => paintedTexture('ship-hull', 1024, (context, size, random) => {
    speckle(context, size, random, { base: '#5d6470', flecks: ['#646b77', '#565d68', '#6b727e', '#4e545e'], count: 20000,
        blotches: [['rgba(0,0,0,0.1)', 30, 110], ['rgba(255,255,255,0.03)', 20, 90]] })
    const panels = []
    const split = (x, y, w, h, depth) => {
        if (depth > 3 || (w < 300 && h < 300 && random() < 0.45) || w < 110 || h < 110) { panels.push([x, y, w, h]); return }
        if (w > h) {
            const cut = Math.round(w * (0.3 + random() * 0.4) / 16) * 16
            split(x, y, cut, h, depth + 1); split(x + cut, y, w - cut, h, depth + 1)
        } else {
            const cut = Math.round(h * (0.3 + random() * 0.4) / 16) * 16
            split(x, y, w, cut, depth + 1); split(x, y + cut, w, h - cut, depth + 1)
        }
    }
    split(0, 0, size, size, 0)
    const labels = ['C-12', 'O2', 'PWR', 'B-07', 'COOLANT', 'DECK 3', 'AUX', '7A', 'GRAV']
    for (const [x, y, w, h] of panels) {
        const tone = -6 + random() * 10
        context.fillStyle = tone > 0 ? `rgba(255,255,255,${tone / 160})` : `rgba(0,0,0,${-tone / 90})`
        context.fillRect(x, y, w, h)
        // Grime settling at the foot of each panel.
        const grime = context.createLinearGradient(0, y + h * 0.6, 0, y + h)
        grime.addColorStop(0, 'rgba(10,12,16,0)'); grime.addColorStop(1, 'rgba(10,12,16,0.22)')
        context.fillStyle = grime
        context.fillRect(x, y + h * 0.6, w, h * 0.4)
        context.fillStyle = '#16191e'
        context.fillRect(x, y, w, 4); context.fillRect(x, y, 4, h)
        context.fillStyle = 'rgba(255,255,255,0.16)'
        context.fillRect(x + 4, y + 4, w - 4, 2); context.fillRect(x + 4, y + 4, 2, h - 4)
        for (const [bx, by] of [[x + 12, y + 12], [x + w - 12, y + 12], [x + 12, y + h - 12], [x + w - 12, y + h - 12]]) {
            context.fillStyle = 'rgba(0,0,0,0.5)'
            context.beginPath(); context.arc(bx + 1, by + 1, 4, 0, Math.PI * 2); context.fill()
            context.fillStyle = '#8f96a2'
            context.beginPath(); context.arc(bx, by, 3.5, 0, Math.PI * 2); context.fill()
        }
        const kind = random()
        if (kind < 0.22 && w > 140) {
            // Vent slots.
            const rows = Math.min(8, Math.floor((h - 50) / 18))
            for (let row = 0; row < rows; row += 1) {
                context.fillStyle = '#0d0f13'
                context.fillRect(x + 28, y + 28 + row * 18, w - 56, 8)
                context.fillStyle = 'rgba(255,255,255,0.1)'
                context.fillRect(x + 28, y + 36 + row * 18, w - 56, 2)
            }
        } else if (kind < 0.42) {
            // A recessed hatch with a label.
            const hw = Math.min(w - 50, 150)
            const hh = Math.min(h - 50, 90)
            const hx = x + (w - hw) / 2
            const hy = y + (h - hh) / 2
            context.fillStyle = 'rgba(0,0,0,0.35)'
            context.fillRect(hx, hy, hw, hh)
            context.fillStyle = 'rgba(255,255,255,0.1)'
            context.fillRect(hx + 3, hy + hh - 3, hw - 3, 3); context.fillRect(hx + hw - 3, hy + 3, 3, hh - 3)
            context.fillStyle = 'rgba(225,232,240,0.55)'
            context.font = 'bold 20px Arial, sans-serif'
            context.fillText(labels[Math.floor(random() * labels.length)], hx + 10, hy + 28)
        } else if (kind < 0.5 && w > 120) {
            // Hazard chevrons along the panel's foot.
            for (let k = 0; k < (w - 30) / 22; k += 1) {
                context.fillStyle = k % 2 ? '#1a1a1a' : '#c8961c'
                context.beginPath()
                const bx = x + 16 + k * 22
                context.moveTo(bx, y + h - 34); context.lineTo(bx + 22, y + h - 34); context.lineTo(bx + 12, y + h - 18); context.lineTo(bx - 10, y + h - 18)
                context.closePath(); context.fill()
            }
        }
    }
    // Fine scratches.
    for (let index = 0; index < 260; index += 1) {
        const x = random() * size
        const y = random() * size
        const angle = random() * Math.PI
        const length = 6 + random() * 40
        context.strokeStyle = `rgba(230,235,245,${0.04 + random() * 0.08})`
        context.lineWidth = 1
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length); context.stroke()
    }
})

// Deck plates, a metre square: anti-slip studs, vent grilles and bolts.
const deckTexture = () => paintedTexture('ship-deck2', 1024, (context, size, random) => {
    speckle(context, size, random, { base: '#2c323b', flecks: ['#323843', '#262b33', '#3a414c', '#20242b'], count: 22000,
        blotches: [['rgba(0,0,0,0.1)', 24, 100]] })
    const cell = size / 4
    for (let px = 0; px < 4; px += 1) for (let py = 0; py < 4; py += 1) {
        const x = px * cell
        const y = py * cell
        const kind = (px * 3 + py * 5 + Math.floor(random() * 2)) % 5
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
    context.fillStyle = 'rgba(20,22,26,0.85)'
    context.font = 'bold 44px Arial, sans-serif'
    context.fillText('CARGO', 90, 200)
    context.font = 'bold 30px Arial, sans-serif'
    context.fillText(`${Math.floor(random() * 90 + 10)}-${Math.floor(random() * 9)}A`, 90, 245)
    for (let bar = 0; bar < 34; bar += 1) {
        if (random() < 0.4) continue
        context.fillRect(90 + bar * 6, 300, 3 + Math.floor(random() * 2), 60)
    }
})

// Station desks: rows of backlit keys.
const keysTexture = () => paintedTexture('ship-keys', 512, (context, size, random) => {
    context.fillStyle = '#0f1318'
    context.fillRect(0, 0, size, size)
    const colours = ['#3fd8ff', '#3fd8ff', '#9ff0ff', '#ffb347', '#ff5a5a', '#6dff9a']
    for (let row = 0; row < 6; row += 1) {
        for (let column = 0; column < 20; column += 1) {
            if (random() < 0.3) continue
            context.fillStyle = colours[Math.floor(random() * colours.length)]
            context.globalAlpha = 0.35 + random() * 0.65
            context.fillRect(10 + column * 25, 30 + row * 78, 17, random() < 0.2 ? 40 : 14)
        }
    }
    context.globalAlpha = 1
})

// A floating display: thin cyan UI on black, shown additively.
function holoTexture(key, seed) {
    return signTexture(`ship-holo-${key}`, 512, 256, (context, width, height) => {
        const random = seeded(seed)
        context.fillStyle = '#000000'
        context.fillRect(0, 0, width, height)
        context.strokeStyle = '#59e3ff'
        context.fillStyle = '#59e3ff'
        context.lineWidth = 2
        // Corner brackets.
        for (const [x, y, dx, dy] of [[6, 6, 1, 1], [width - 6, 6, -1, 1], [6, height - 6, 1, -1], [width - 6, height - 6, -1, -1]]) {
            context.beginPath(); context.moveTo(x, y + dy * 26); context.lineTo(x, y); context.lineTo(x + dx * 26, y); context.stroke()
        }
        // A radial gauge, a bar chart and lines of readout.
        context.beginPath(); context.arc(90, 128, 62, 0, Math.PI * 2); context.stroke()
        context.lineWidth = 8
        context.beginPath(); context.arc(90, 128, 50, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (0.3 + random() * 0.6)); context.stroke()
        context.lineWidth = 2
        for (let bar = 0; bar < 9; bar += 1) {
            const h = 20 + random() * 90
            context.globalAlpha = 0.5 + random() * 0.5
            context.fillRect(190 + bar * 16, 200 - h, 10, h)
        }
        context.globalAlpha = 0.85
        for (let line = 0; line < 8; line += 1) context.fillRect(350, 40 + line * 22, 30 + random() * 120, 6)
        context.globalAlpha = 1
        context.beginPath()
        for (let x = 0; x < 150; x += 4) context.lineTo(190 + x, 224 + Math.sin(x * 0.15 + seed) * 8 * random())
        context.stroke()
    })
}

// ------------------------------------------------------------------ planet

const PLANET = /* glsl */`
uniform float time; uniform vec3 sunDirection; varying vec3 vNormalWorld; varying vec3 vLocal;
${GLSL_NOISE}
void main() {
    vec3 p = normalize(vLocal);
    float bands = sin(p.y * 22.0 + kitFbm(p * 3.0 + vec3(time * 0.01, 0.0, 0.0)) * 4.0);
    float storms = kitFbm(p * 7.0 + 3.0);
    vec3 colour = mix(vec3(0.55, 0.32, 0.22), vec3(0.95, 0.78, 0.55), 0.5 + 0.5 * bands);
    colour = mix(colour, vec3(0.75, 0.42, 0.3), smoothstep(0.6, 0.8, storms) * 0.6);
    float light = max(dot(normalize(vNormalWorld), sunDirection), 0.0);
    colour *= 0.04 + 1.1 * light;
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`

const ATMOSPHERE = /* glsl */`
varying vec3 vNormalView; uniform vec3 colour;
void main() {
    float rim = pow(1.0 - abs(vNormalView.z), 3.0);
    gl_FragColor = vec4(colour * rim * 1.6, rim);
}`

function Planet() {
    const sunDirection = useMemo(() => new THREE.Vector3(0.8, 0.3, 0.5).normalize(), [])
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
        fragmentShader: `varying vec2 vPosition; ${GLSL_NOISE}
            void main(){ float r = length(vPosition); float band = kitNoise(vec3(r * 0.9, 0.0, 0.0)) * kitNoise(vec3(r * 3.1, 1.0, 0.0));
            float a = smoothstep(46.0, 49.0, r) * (1.0 - smoothstep(70.0, 74.0, r)) * (0.25 + 0.75 * band);
            gl_FragColor = vec4(vec3(0.95, 0.82, 0.66) * 0.9, a * 0.8); }`,
        transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false,
    }), [])
    const group = useRef(null)
    useTime([surface])
    useFrame((_, delta) => { if (group.current) group.current.rotation.y += delta * 0.01 })
    return <group position={[-38, -14, -125]} rotation={[0.25, 0, 0.32]}>
        <group ref={group}>
            <mesh material={surface}><sphereGeometry args={[36, 96, 64]} /></mesh>
        </group>
        <mesh material={atmosphere} scale={1.06}><sphereGeometry args={[36, 64, 48]} /></mesh>
        <mesh geometry={ring} material={ringMaterial} rotation={[Math.PI / 2 - 0.2, 0, 0]} />
        {/* A small moon. */}
        <mesh position={[95, 32, 40]}><sphereGeometry args={[5, 32, 24]} /><meshStandardMaterial color="#8e8f96" roughness={1} fog={false} /></mesh>
    </group>
}

// Rocks tumbling past the side windows.
function Asteroids({ quality }) {
    const geometry = useMemo(() => rockGeometry(13, 1, 1, 0.9), [])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ color: '#6d6660', roughness: 0.95, flatShading: true, fog: false }), [])
    const items = useMemo(() => {
        const random = seeded(61)
        const count = quality === 'high' ? 46 : 18
        return Array.from({ length: count }, (_, index) => {
            const side = index % 2 ? 1 : -1
            const distance = 18 + random() * 70
            const s = 0.4 + random() * random() * 5
            return { position: [side * distance, -12 + random() * 40, 8 - random() * 90], scale: [s, s * (0.6 + random() * 0.6), s * (0.7 + random() * 0.5)],
                rotation: [random() * 6, random() * 6, random() * 6] }
        })
    }, [quality])
    const group = useRef(null)
    useFrame((_, delta) => { if (group.current) group.current.rotation.z += delta * 0.004 })
    return <group ref={group}>
        <Instances geometry={geometry} material={material} items={items} />
    </group>
}

// -------------------------------------------------------------------- hull

let shared = null
function materials() {
    if (shared) return shared
    const hull = hullTexture()
    const relief = reliefMaps(hull, { strength: 2.2, roughness: [0.62, 0.46] })
    shared = {
        hull: new THREE.MeshStandardMaterial({ map: hull, ...relief, color: '#c4ccd8', metalness: 0.35, side: THREE.DoubleSide }),
        hullDark: new THREE.MeshStandardMaterial({ map: hull, ...relief, color: '#6a7280', metalness: 0.5, side: THREE.DoubleSide }),
        frame: new THREE.MeshStandardMaterial({ color: '#22272f', metalness: 0.8, roughness: 0.32 }),
        cyan: new THREE.MeshBasicMaterial({ color: '#57dcff', toneMapped: false }),
        amber: new THREE.MeshBasicMaterial({ color: '#ffb347', toneMapped: false }),
        red: new THREE.MeshBasicMaterial({ color: '#ff4a3a', toneMapped: false }),
        panelLight: new THREE.MeshBasicMaterial({ color: '#dcecff', toneMapped: false }),
    }
    return shared
}

function Hull({ theme }) {
    const { hull, hullDark, frame, cyan, amber, red, panelLight } = materials()
    const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#9cc8ff', transparent: true, opacity: 0.07, roughness: 0.04, metalness: 0.95,
        depthWrite: false, side: THREE.DoubleSide }), [])
    const { solid, panes, ribs, ceiling, bulkhead } = useMemo(() => {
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
        // Ribs: beams following the cross-section, and one across the ceiling.
        const beam = new THREE.BoxGeometry(0.34, 1, 0.38)
        const ribParts = []
        const profile = side => [[side * LOWER[0], 0], [side * LOWER[0], LOWER[1]], [side * WINDOW_TOP[0], WINDOW_TOP[1]], [side * COVE_TOP[0], COVE_TOP[1]]]
        for (const z of [...RIBS, FRONT + 0.1]) {
            for (const side of [-1, 1]) {
                const points = profile(side)
                for (let index = 0; index < points.length - 1; index += 1) {
                    // Pulled in a little so they stand proud of the plating.
                    const inset = (point, amount) => [point[0] - Math.sign(point[0]) * amount, point[1]]
                    const a = inset(points[index], 0.12)
                    const b = inset(points[index + 1], 0.12)
                    ribParts.push({ geometry: beam, from: [a[0], a[1], z], to: [b[0], b[1], z] })
                }
            }
            ribParts.push({ geometry: beam, from: [-COVE_TOP[0], COVE_TOP[1] - 0.12, z], to: [COVE_TOP[0], COVE_TOP[1] - 0.12, z] })
        }
        // The bulkhead behind the entrance: the cross-section, filled.
        const shape = new THREE.Shape()
        const outline = [[-LOWER[0], 0], [LOWER[0], 0], [LOWER[0], LOWER[1]], WINDOW_TOP, COVE_TOP, [-COVE_TOP[0], COVE_TOP[1]], [-WINDOW_TOP[0], WINDOW_TOP[1]], [-LOWER[0], LOWER[1]]]
        shape.moveTo(...outline[0])
        for (const point of outline.slice(1)) shape.lineTo(...point)
        const bulkheadGeometry = new THREE.ShapeGeometry(shape)
        scaleUV(bulkheadGeometry, 0.25, 0.25)
        return { solid: mergeGeometries(solidParts), panes: mergeGeometries(paneParts), ribs: merge(ribParts), ceiling: ceilingGeometry, bulkhead: bulkheadGeometry }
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
    const lightFrames = useMemo(() => lightItems.map(item => ({ position: [item.position[0], COVE_TOP[1] - 0.02, item.position[2]] })), [lightItems])
    const lightPanel = useMemo(() => new THREE.PlaneGeometry(0.9, 1.8), [])
    const lightFrame = useMemo(() => new THREE.BoxGeometry(1.1, 0.08, 2.0), [])
    // Conduits low along the walls and high along the cove.
    const conduits = useMemo(() => {
        const parts = []
        for (const side of [-1, 1]) {
            for (const [x, y, r] of [[7.55, 0.28, 0.07], [7.55, 0.5, 0.05], [7.5, 0.95, 0.04], [6.2, 5.55, 0.08], [5.95, 5.85, 0.06]]) {
                parts.push({ geometry: new THREE.CylinderGeometry(r, r, BACK - FRONT, 10, 1, true), position: [side * x, y, (BACK + FRONT) / 2], rotation: [Math.PI / 2, 0, 0] })
            }
            // Junction boxes on the lower wall.
            for (let z = -0.4; z > FRONT; z -= 2.6) parts.push({ geometry: new THREE.BoxGeometry(0.16, 0.42, 0.5), position: [side * 7.58, 0.62, z] })
        }
        return merge(parts)
    }, [])
    // Greebles on the solid wall bays.
    const greebles = useMemo(() => {
        const random = seeded(71)
        const items = []
        const slope = Math.atan2(LOWER[0] - WINDOW_TOP[0], WINDOW_TOP[1] - LOWER[1])
        for (const side of [-1, 1]) {
            for (const [z0, z1] of [[-1.0, -3.6], [-8.8, -11.4]]) {
                for (let index = 0; index < 14; index += 1) {
                    const t = 0.1 + random() * 0.8
                    const y = LOWER[1] + (WINDOW_TOP[1] - LOWER[1]) * t
                    const x = LOWER[0] + (WINDOW_TOP[0] - LOWER[0]) * t - 0.08
                    const z = z0 + (z1 - z0) * (0.12 + random() * 0.76)
                    const s = [0.12 + random() * 0.2, 0.15 + random() * 0.6, 0.15 + random() * 0.7]
                    items.push({ position: [side * x, y, z], rotation: [0, 0, side * slope], scale: s })
                }
            }
        }
        return items
    }, [])
    const greeble = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const length = BACK - FRONT
    const middle = (BACK + FRONT) / 2
    return <group>
        <mesh geometry={solid} material={hull} />
        <mesh geometry={ceiling} material={hullDark} />
        <mesh geometry={panes} material={glass} renderOrder={2} />
        <mesh geometry={ribs} material={frame} />
        <mesh geometry={conduits} material={frame} />
        <Instances geometry={greeble} material={hullDark} items={greebles} />
        <mesh geometry={bulkhead} material={hull} position={[0, 0, BACK - 0.01]} />
        <Instances geometry={lightFrame} material={frame} items={lightFrames} />
        <Instances geometry={lightPanel} material={panelLight} items={lightItems} />
        {lightItems.map(({ position: [x, y, z] }) => <Glow key={`${x}${z}`} position={[x, y - 0.25, z]} color="#bcdcff" size={2.6} opacity={0.16} />)}
        {/* Light strips: along the top of the lower wall, under the cove and down the ceiling. */}
        {[-1, 1].map(side => <group key={side}>
            <mesh material={cyan} position={[side * (LOWER[0] - 0.16), LOWER[1] - 0.02, middle]}><boxGeometry args={[0.05, 0.04, length - 0.4]} /></mesh>
            <mesh material={cyan} position={[side * (WINDOW_TOP[0] - 0.2), WINDOW_TOP[1] - 0.04, middle]}><boxGeometry args={[0.05, 0.05, length - 0.4]} /></mesh>
            <mesh material={cyan} position={[side * (LOWER[0] - 0.05), 0.1, middle]}><boxGeometry args={[0.03, 0.03, length - 0.4]} /></mesh>
        </group>)}
        <mesh material={amber} position={[0, COVE_TOP[1] - 0.05, middle]}><boxGeometry args={[0.08, 0.03, length - 0.6]} /></mesh>
        {/* Red running lights on every rib's foot. */}
        {[-1, 1].flatMap(side => RIBS.map(z => <mesh key={`${side}${z}`} material={red} position={[side * (LOWER[0] - 0.3), 0.18, z + 0.2]}>
            <boxGeometry args={[0.04, 0.08, 0.04]} />
        </mesh>))}
        {/* The entrance door behind the way out. */}
        <group position={[0, 0, BACK - 0.05]}>
            {[-1, 1].map(side => <mesh key={side} material={hullDark} position={[side * 0.92, 1.6, -0.04]}><boxGeometry args={[1.8, 3.2, 0.1]} /></mesh>)}
            <mesh material={cyan} position={[0, 3.32, -0.1]}><boxGeometry args={[3.8, 0.05, 0.04]} /></mesh>
            {[-1, 1].map(side => <mesh key={`edge${side}`} material={cyan} position={[side * 1.9, 1.65, -0.1]}><boxGeometry args={[0.05, 3.3, 0.04]} /></mesh>)}
        </group>
        {/* The great window: sill, header and mullions, open to space. */}
        <group position={[0, 0, FRONT]}>
            <mesh material={hullDark} position={[0, 0.45, 0]}><boxGeometry args={[LOWER[0] * 2, 0.9, 0.5]} /></mesh>
            <mesh material={frame} position={[0, COVE_TOP[1] - 0.25, 0]}><boxGeometry args={[COVE_TOP[0] * 2, 0.5, 0.5]} /></mesh>
            {[-4.6, -1.75, 1.75, 4.6].map(x => <mesh key={x} material={frame} position={[x, (0.9 + COVE_TOP[1]) / 2, 0]}>
                <boxGeometry args={[0.2, COVE_TOP[1] - 0.9, 0.36]} />
            </mesh>)}
            <mesh material={cyan} position={[0, 0.92, 0.26]}><boxGeometry args={[LOWER[0] * 2 - 1, 0.03, 0.03]} /></mesh>
            <mesh material={glass} position={[0, theme.height / 2, -0.1]}>
                <planeGeometry args={[theme.width, theme.height]} />
            </mesh>
        </group>
    </group>
}

// ---------------------------------------------------------------- stations

const STATION_SCREEN = /* glsl */`uniform float time; uniform float variant; varying vec2 vUv; ${GLSL_NOISE}
void main(){
    vec2 g = vUv * vec2(6.0, 3.0);
    float cell = kitHash(vec3(floor(g), 2.0 + variant));
    float wave = smoothstep(0.03, 0.0, abs(fract(vUv.y * 3.0) - 0.5 - 0.3 * sin(vUv.x * 30.0 + time * 2.0 + cell * 6.0)));
    float bars = step(fract(g.y), 0.2 + 0.6 * kitNoise(vec3(floor(g.x * 3.0), time, cell))) * step(0.6, cell);
    vec3 c = vec3(0.02, 0.06, 0.1) + vec3(0.25, 0.85, 1.0) * (wave * 0.8 + bars * 0.4) + vec3(1.0, 0.6, 0.2) * step(0.97, cell) * 0.5;
    c *= 1.0 - 0.15 * sin(vUv.y * 400.0);
    c *= 1.0 - 0.5 * pow(length(vUv - 0.5) * 1.3, 3.0);
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
}`

// The chair, facing -z: frame parts and cushion parts as two geometries.
function chairGeometries() {
    const box = (w, h, d) => new THREE.BoxGeometry(w, h, d)
    return {
        frame: merge([
            { geometry: new THREE.CylinderGeometry(0.32, 0.36, 0.06, 20), position: [0, 0.03, 0] },
            { geometry: new THREE.CylinderGeometry(0.06, 0.07, 0.42, 12), position: [0, 0.27, 0] },
            { geometry: box(0.62, 0.05, 0.56), position: [0, 0.47, 0] },
            ...[-1, 1].map(side => ({ geometry: box(0.06, 0.06, 0.46), position: [side * 0.34, 0.74, -0.02] })),
            ...[-1, 1].map(side => ({ geometry: box(0.05, 0.24, 0.05), position: [side * 0.34, 0.6, 0.12] })),
            { geometry: box(0.5, 0.6, 0.05), position: [0, 0.96, 0.33], rotation: [-0.16, 0, 0] },
        ]),
        cushion: merge([
            { geometry: box(0.58, 0.12, 0.54), position: [0, 0.55, 0] },
            { geometry: box(0.54, 0.7, 0.1), position: [0, 0.98, 0.28], rotation: [-0.16, 0, 0] },
            { geometry: box(0.34, 0.2, 0.1), position: [0, 1.46, 0.36], rotation: [-0.16, 0, 0] },
        ]),
    }
}

function Stations() {
    const { hull, hullDark, frame, cyan } = materials()
    const screen = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, variant: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: STATION_SCREEN, fog: false, toneMapped: false,
    }), [])
    useTime([screen])
    const desk = useMemo(() => {
        const texture = keysTexture()
        return new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: '#ffffff', emissiveIntensity: 1.1, roughness: 0.3, metalness: 0.3 })
    }, [])
    const cushion = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1d2a3a', roughness: 0.55, metalness: 0.1 }), [])
    const holo = useMemo(() => new THREE.MeshBasicMaterial({ map: holoTexture('station', 5), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), [])
    useFrame(({ clock }) => { holo.opacity = 0.62 + 0.1 * Math.sin(clock.elapsedTime * 3.1) + 0.05 * Math.sin(clock.elapsedTime * 17.0) })
    // Station parts in station space: +z points into the room, x along the wall.
    const placements = useMemo(() => [-1, 1].flatMap(side => STATIONS.map(z => ({ side, z, rotation: -side * Math.PI / 2 }))), [])
    const parts = useMemo(() => {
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
        const pedestals = []
        const desks = []
        const screens = []
        const holos = []
        const strips = []
        const chairs = []
        for (const placement of placements) {
            bases.push({ geometry: new THREE.BoxGeometry(4.2, 0.82, 1.9), ...local(placement, [0, 0.41, -0.35]) })
            pedestals.push({ geometry: new THREE.BoxGeometry(4.2, 1.0, 0.36), ...local(placement, [0, 1.3, -1.12]) })
            desks.push({ geometry: new THREE.PlaneGeometry(4.0, 0.85), ...local(placement, [0, 0.86, 0.15], [-Math.PI / 2 + 0.35, 0, 0]) })
            for (const x of [-1.02, 1.02]) screens.push({ geometry: new THREE.PlaneGeometry(1.9, 0.78), ...local(placement, [x, 1.36, -0.93], [-0.22, 0, 0]) })
            holos.push({ geometry: new THREE.PlaneGeometry(2.2, 1.1), ...local(placement, [0, 2.45, -0.55], [-0.12, 0, 0]) })
            strips.push({ geometry: new THREE.BoxGeometry(4.0, 0.025, 0.025), ...local(placement, [0, 0.82, 0.6]) },
                { geometry: new THREE.BoxGeometry(4.0, 0.02, 0.02), ...local(placement, [0, 0.06, 0.61]) },
                { geometry: new THREE.BoxGeometry(2.4, 0.03, 0.06), ...local(placement, [0, 1.82, -1.0]) })
            for (const x of [-1.0, 1.0]) chairs.push({ position: [placement.side * 4.9, 0, placement.z + x], rotation: [0, -placement.side * Math.PI / 2 + x * 0.12 * placement.side, 0] })
        }
        return { bases: merge(bases), pedestals: merge(pedestals), desks: merge(desks), screens: merge(screens), holos: merge(holos), strips: merge(strips), chairs }
    }, [placements])
    const chair = useMemo(() => chairGeometries(), [])
    return <group>
        <mesh geometry={parts.bases} material={hull} />
        <mesh geometry={parts.pedestals} material={hullDark} />
        <mesh geometry={parts.desks} material={desk} />
        <mesh geometry={parts.screens} material={screen} />
        <mesh geometry={parts.holos} material={holo} renderOrder={3} />
        <mesh geometry={parts.strips} material={cyan} />
        <Instances geometry={chair.frame} material={frame} items={parts.chairs} />
        <Instances geometry={chair.cushion} material={cushion} items={parts.chairs} />
        {placements.map(({ side, z }) => <Glow key={`${side}${z}`} position={[side * 6.0, 2.4, z]} color="#3fd8ff" size={3.2} opacity={0.12} />)}
    </group>
}

function Crates() {
    const material = useMemo(() => {
        const texture = crateTexture()
        return new THREE.MeshStandardMaterial({ map: texture, ...reliefMaps(texture, { strength: 2.2, roughness: [0.8, 0.5] }), metalness: 0.35 })
    }, [])
    const geometry = useMemo(() => new THREE.BoxGeometry(1, 1, 1), [])
    const items = useMemo(() => [-1, 1].flatMap(side => [
        { position: [side * 6.95, 0.55, -1.55], scale: 1.1, rotation: [0, 0.05 * side, 0], color: '#8c96a0' },
        { position: [side * 6.95, 0.5, -2.85], scale: 1.0, rotation: [0, -0.08 * side, 0], color: side > 0 ? '#c27a2c' : '#7d8a6a' },
        { position: [side * 6.9, 1.5, -1.7], scale: 0.85, rotation: [0, 0.2 * side, 0], color: '#a8b0b8' },
        { position: [side * 5.95, 0.4, -1.75], scale: 0.8, rotation: [0, -0.15 * side, 0], color: side > 0 ? '#7d8a6a' : '#c27a2c' },
    ]), [])
    return <Instances geometry={geometry} material={material} items={items} />
}

function Holotable({ quality }) {
    const { hullDark, frame } = materials()
    const holo = useMemo(() => new THREE.MeshBasicMaterial({ color: '#59e3ff', wireframe: true, transparent: true, opacity: 0.55,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), [])
    const ringMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: '#9ff0ff', transparent: true, opacity: 0.6, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), [])
    const globe = useRef(null)
    const orbit = useRef(null)
    useFrame(({ clock }, delta) => {
        if (!globe.current) return
        globe.current.rotation.y += delta * 0.35
        globe.current.position.y = 1.24 + Math.sin(clock.elapsedTime * 1.1) * 0.03
        if (orbit.current) orbit.current.rotation.z += delta * 0.6
    })
    // Kept below the sight line from the entrance to the screen's lower edge,
    // so the hologram never sits over the photograph.
    return <group position={[0, 0, -9.4]}>
        <mesh material={hullDark} position={[0, 0.4, 0]}><cylinderGeometry args={[1.55, 1.75, 0.8, 6]} /></mesh>
        <mesh material={frame} position={[0, 0.06, 0]}><cylinderGeometry args={[1.85, 1.9, 0.12, 6]} /></mesh>
        <mesh position={[0, 0.81, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[1.0, 1.4, 6]} />
            <meshBasicMaterial color="#3ed3ff" toneMapped={false} /></mesh>
        <mesh position={[0, 0.812, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[1.0, 6]} />
            <meshBasicMaterial color="#082430" toneMapped={false} /></mesh>
        <LightBeam from={[0, 0.82, 0]} to={[0, 1.6, 0]} radiusFrom={0.95} radiusTo={0.6} color="#5fe4ff" opacity={0.2} />
        <group ref={globe} position={[0, 1.24, 0]}>
            <mesh material={holo}><icosahedronGeometry args={[0.32, 2]} /></mesh>
            <mesh material={ringMaterial} rotation={[1.3, 0.2, 0]}><ringGeometry args={[0.44, 0.47, 48]} /></mesh>
            <group ref={orbit} rotation={[1.1, -0.4, 0]}>
                <mesh material={ringMaterial}><ringGeometry args={[0.6, 0.615, 48]} /></mesh>
                <mesh material={holo} position={[0.61, 0, 0]}><icosahedronGeometry args={[0.05, 1]} /></mesh>
            </group>
        </group>
        <Particles kind="firefly" count={quality === 'high' ? 50 : 20} low={[-0.8, 0.9, -0.8]} high={[0.8, 1.45, 0.8]} size={0.03} speed={0.6}
            color="#9ff0ff" opacity={0.8} seed={19} />
        <Glow position={[0, 1.1, 0]} color="#3fd8ff" size={2.4} opacity={0.35} />
    </group>
}

function HoloScreen({ screen, photo, portal }) {
    const { hullDark, cyan } = materials()
    const edge = useMemo(() => new THREE.MeshBasicMaterial({ color: '#7fe9ff', toneMapped: false }), [])
    const [x, y, z] = screen.position
    const { width, height } = screen
    return <group position={[x, 0, z]}>
        <group position={[0, y, 0]}>
            <PhotoScreen photo={photo} width={width} height={height} portal={portal}
                effect={{ brightness: 1.08, scanlines: 0.08, hologram: 1, tint: '#e8fbff', flicker: 0.25 }} renderOrder={3} />
            {[[0, height / 2 + 0.04, width + 0.1, 0.03], [0, -height / 2 - 0.04, width + 0.1, 0.03]].map(([ex, ey, ew, eh]) =>
                <mesh key={ey} material={edge} position={[ex, ey, 0.01]}><planeGeometry args={[ew, eh]} /></mesh>)}
            <Glow position={[0, 0, 0.3]} color={photo?.tint ?? '#7fe9ff'} size={Math.max(width, height) * 1.8} opacity={0.18} softness={2.2} />
        </group>
        {/* Emitter pylons either side. */}
        {[-1, 1].map(side => <group key={side} position={[side * (width / 2 + 0.6), 0, 0.3]}>
            <mesh material={hullDark} position={[0, y / 2 + 0.6, 0]}><boxGeometry args={[0.36, y + 1.2, 0.36]} /></mesh>
            <mesh material={edge} position={[-side * 0.19, y, 0]}><boxGeometry args={[0.02, height, 0.06]} /></mesh>
            <Glow position={[-side * 0.2, y, 0.1]} color="#5fe4ff" size={1.6} opacity={0.6} />
        </group>)}
        <mesh material={hullDark} position={[0, 0.55, 0.3]}><boxGeometry args={[width + 1.6, 1.1, 0.9]} /></mesh>
        <mesh material={edge} position={[0, 1.11, 0.3]}><boxGeometry args={[width + 1.4, 0.02, 0.04]} /></mesh>
        <mesh material={cyan} position={[0, 0.08, 0.76]}><boxGeometry args={[width + 1.4, 0.02, 0.02]} /></mesh>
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
    useFrame((_, delta) => { if (ring.current) ring.current.rotation.y += delta * 0.15 })
    const struts = useMemo(() => Array.from({ length: 4 }, (_, index) => {
        const angle = index * Math.PI / 2 + Math.PI / 4
        return { position: [Math.cos(angle) * 1.25, 6.25, Math.sin(angle) * 1.25] }
    }), [])
    const strut = useMemo(() => new THREE.CylinderGeometry(0.025, 0.025, 0.6, 6), [])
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

// Lockers either side of the entrance door, the deck's name above it, and
// red extinguisher cabinets on the lower walls.
function ExitWall() {
    const { hull, frame, cyan } = materials()
    const extinguisher = useMemo(() => new THREE.MeshStandardMaterial({ color: '#a8241c', roughness: 0.45, metalness: 0.2, emissive: '#3a0604' }), [])
    const sign = useMemo(() => signTexture('ship-deck-sign', 512, 96, (context, width, height) => {
        context.fillStyle = '#04080c'
        context.fillRect(0, 0, width, height)
        context.fillStyle = '#7fe9ff'
        context.font = '600 40px Arial, sans-serif'
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.fillText('OBSERVATION  DECK  ·  03', width / 2, height / 2 + 2)
        context.fillRect(30, height - 16, width - 60, 3)
    }), [])
    const lockers = useMemo(() => [-1, 1].flatMap(side => [0, 1, 2, 3].map(index => ({ position: [side * (2.55 + index * 0.62), 1.1, BACK - 0.28] }))), [])
    const locker = useMemo(() => new THREE.BoxGeometry(0.58, 2.2, 0.5), [])
    const vents = useMemo(() => lockers.map(item => ({ position: [item.position[0], 1.9, BACK - 0.535] })), [lockers])
    const vent = useMemo(() => new THREE.PlaneGeometry(0.4, 0.2).rotateY(Math.PI), [])
    const leds = useMemo(() => lockers.map(item => ({ position: [item.position[0] + 0.2, 1.2, BACK - 0.535] })), [lockers])
    const led = useMemo(() => new THREE.PlaneGeometry(0.04, 0.08).rotateY(Math.PI), [])
    const cabinets = useMemo(() => [-1, 1].flatMap(side => [-10.1, -2.3].map(z => ({ position: [side * (LOWER[0] - 0.1), 0.75, z] }))), [])
    const cabinet = useMemo(() => new THREE.BoxGeometry(0.16, 0.5, 0.36), [])
    return <group>
        <Instances geometry={locker} material={hull} items={lockers} />
        <Instances geometry={vent} material={frame} items={vents} />
        <Instances geometry={led} material={cyan} items={leds} />
        <mesh material={frame} position={[0, 4.75, BACK - 0.06]}><boxGeometry args={[4.0, 0.62, 0.08]} /></mesh>
        <mesh position={[0, 4.75, BACK - 0.11]} rotation={[0, Math.PI, 0]}><planeGeometry args={[3.8, 0.52]} />
            <meshBasicMaterial map={sign} toneMapped={false} /></mesh>
        <Instances geometry={cabinet} material={extinguisher} items={cabinets} />
    </group>
}

export default function StarshipTheme({ world, theme, photo, quality }) {
    const floor = useMemo(() => {
        const texture = deckTexture()
        return new THREE.MeshStandardMaterial({ map: texture, ...reliefMaps(texture, { strength: 1.7, roughness: [0.58, 0.46] }), metalness: 0.5, color: '#c2cad6' })
    }, [])
    const plates = useMemo(() => scaleUV(new THREE.PlaneGeometry(LOWER[0] * 2, BACK - FRONT), LOWER[0] * 2 / 4, (BACK - FRONT) / 4), [])
    const { cyan } = materials()
    return <group>
        <SkyDome top={SKY.top} bottom={SKY.bottom} horizon={SKY.horizon} stars={1} nebula={1} />
        <Planet />
        <Asteroids quality={quality} />
        <mesh geometry={plates} material={floor} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, (BACK + FRONT) / 2]} />
        {/* Runway lights down the deck toward the screen. */}
        {[-2.1, 2.1].map(x => <mesh key={x} material={cyan} position={[x, 0.005, -8.6]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.04, 14.4]} />
        </mesh>)}
        <Hull theme={theme} />
        <Stations />
        <Crates />
        <Foreground />
        <ExitWall />
        <Holotable quality={quality} />
        <HoloScreen screen={world.screen} photo={photo} portal={world.print} />
        <Particles kind="dust" count={quality === 'high' ? 160 : 60} low={[-6, 0.4, -19]} high={[6, 6, -1.5]} size={0.025} speed={0.3}
            color="#bfe6ff" opacity={0.35} seed={9} />
    </group>
}
