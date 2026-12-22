import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { glowTexture, paintedTexture, reliefMaps, seeded, signTexture, speckle } from '../kit'
import { Breaker } from './RooftopProps'
import { NEON, usePowered } from './RooftopPower'
import { NeonSign } from './DriveInRooftopMotion'
import { GlowPoints, GlowSprites, Merged, MergedInstances } from './DriveInRooftopMerged'
import { prebuilt, prebuildWhenIdle } from './roomPrebuild'
import { detailed } from './roomSurfaces'
import { shrubCards, sprigTexture, treeMaterial } from './treeCards'
import { SEASON, crownFor, fallenClumps, paleTexture, shedBy } from './forestSeasons'
import { museumPhotoTheme } from '../../../../utils/museumPhotoRooms'
import { bar, bladesGeometry, box, cylinder, dishGeometry, lathe, metal, metricBox, partsBuilder, plateGeometry, rod, roundedBox,
    sphere, torus, transform, tube } from './DriveInRooftopParts'

// The Neon Rooftop's built pieces, modelled part by part: the access hut,
// the LIVE sign, the lounge furniture, the garden, the crates, the water
// tower and the parapets. Each merges into a few meshes per material.

// ----------------------------------------------------------------- textures

// Red-brown brick in stretcher bond, a metre square per tile.
const brickTexture = () => paintedTexture('roof-brick2', 512, (context, size, random) => {
    context.fillStyle = '#6e6a66'
    context.fillRect(0, 0, size, size)
    const courses = 12
    const across = 4
    const ch = size / courses
    const bw = size / across
    for (let row = 0; row < courses; row += 1) {
        const offset = row % 2 ? bw / 2 : 0
        for (let col = -1; col <= across; col += 1) {
            const x = col * bw + offset
            const tone = random()
            const r = 112 + tone * 46
            context.fillStyle = `rgb(${r},${58 + tone * 26 + random() * 10},${44 + tone * 16})`
            context.fillRect(x + 3, row * ch + 3, bw - 6, ch - 6)
            // Fired texture and a darker header now and then.
            for (let fleck = 0; fleck < 26; fleck += 1) {
                context.fillStyle = random() < 0.5 ? 'rgba(40,20,14,0.25)' : 'rgba(200,140,110,0.18)'
                context.fillRect(x + 3 + random() * (bw - 8), row * ch + 3 + random() * (ch - 8), 2, 2)
            }
            if (random() < 0.12) {
                context.fillStyle = 'rgba(30,16,12,0.35)'
                context.fillRect(x + 3, row * ch + 3, bw - 6, ch - 6)
            }
        }
    }
    // Rain streaks and efflorescence.
    for (let index = 0; index < 40; index += 1) {
        context.fillStyle = `rgba(20,18,20,${0.05 + random() * 0.08})`
        context.fillRect(random() * size, 0, 2 + random() * 6, size)
    }
    for (let index = 0; index < 18; index += 1) {
        const [x, y, radius] = [random() * size, random() * size, 14 + random() * 40]
        const bloom = context.createRadialGradient(x, y, 0, x, y, radius)
        bloom.addColorStop(0, 'rgba(230,226,220,0.14)')
        bloom.addColorStop(1, 'rgba(230,226,220,0)')
        context.fillStyle = bloom
        context.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }
})

// Rough-sawn timber boards running along u, a metre per tile.
const boardsTexture = () => paintedTexture('roof-boards', 512, (context, size, random) => {
    const boards = 5
    const h = size / boards
    for (let board = 0; board < boards; board += 1) {
        context.fillStyle = ['#9a7652', '#8c6a48', '#a47e58', '#83623f'][Math.floor(random() * 4)]
        context.fillRect(0, board * h, size, h)
        for (let line = 0; line < 22; line += 1) {
            context.strokeStyle = `rgba(${random() < 0.5 ? '60,40,24' : '180,150,110'},${0.15 + random() * 0.2})`
            context.lineWidth = 0.6 + random() * 1.2
            const y = board * h + 3 + random() * (h - 6)
            context.beginPath(); context.moveTo(0, y)
            for (let x = 0; x <= size; x += 32) context.lineTo(x, y + Math.sin(x * 0.03 + line) * 1.4)
            context.stroke()
        }
        context.fillStyle = 'rgba(20,12,6,0.85)'
        context.fillRect(0, board * h, size, 3)
        // Nail heads at the battens.
        context.fillStyle = 'rgba(30,30,32,0.9)'
        for (const x of [24, size / 2, size - 24]) for (const y of [h * 0.3, h * 0.7]) context.fillRect(x, board * h + y, 4, 4)
    }
}, { repeat: [1, 1] })

const fabricTexture = () => paintedTexture('roof-fabric', 128, (context, size, random) => {
    speckle(context, size, random, { base: '#b0b0b0', flecks: ['#a2a2a2', '#bcbcbc', '#9a9a9a'], count: 2400, flecksSize: [0.6, 1.4] })
    context.fillStyle = 'rgba(0,0,0,0.08)'
    for (let x = 0; x < size; x += 4) context.fillRect(x, 0, 1, size)
    for (let y = 0; y < size; y += 4) context.fillRect(0, y, size, 1)
}, { repeat: [3, 3], color: false })


// --------------------------------------------------------------- LIVE sign

// A box sign standing on the right parapet's cap: a dark backer on two
// posts bolted to the coping, its neon face toward the roof, with a ballast
// box and a conduit dropping over the far side. In its own frame x runs
// along the parapet, +z out over the roof.
const LIVE_LETTERS = { lines: [{ text: 'LIVE', height: 0.5, colour: '#ff2d92' }], border: { width: 2.36, height: 0.76, colour: '#38d6ff' }, tube: 0.031, stand: 0.06, faults: [1], seed: 4 }
export function LiveSign({ position, grid, env }) {
    const materials = useMemo(() => ({
        backer: metal('#17131c', 0.45, 0.6, env),
        trim: metal('#8a8f96', 0.3, 0.9, env),
        dark: metal('#2a2c30', 0.6, 0.5, env),
    }), [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        const cap = 1.16
        add.add('backer', plateGeometry(2.6, 0.92, 0.1, 0.05, 0.012), [0, 1.96, -0.05])
        // A bright metal edge round the face.
        for (const y of [1.5, 2.42]) add.add('trim', box(2.62, 0.025, 0.03), [0, y, -0.005])
        for (const x of [-1.3, 1.3]) add.add('trim', box(0.025, 0.94, 0.03), [x, 1.96, -0.005])
        for (const x of [-0.9, 0.9]) {
            add.add('dark', box(0.05, 1.32, 0.05), [x, cap + 0.66, -0.14])
            add.add('dark', box(0.14, 0.012, 0.08), [x, cap + 0.006, -0.14])
            for (const [bx, bz] of [[-0.045, -0.025], [0.045, -0.025], [-0.045, 0.025], [0.045, 0.025]]) add.add('trim', cylinder(0.008, 0.008, 0.014, 6), [x + bx, cap + 0.016, -0.14 + bz])
            // Clamps holding the backer to the post.
            for (const y of [1.62, 2.3]) add.add('dark', box(0.09, 0.06, 0.06), [x, y, -0.11])
        }
        // The ballast box for the neon and its conduit over the coping.
        add.add('dark', roundedBox(0.24, 0.13, 0.09, 0.012), [-0.42, cap + 0.065, -0.15])
        add.add('trim', tube([[-0.3, cap + 0.07, -0.15], [-0.1, cap + 0.02, -0.17], [0.3, cap + 0.02, -0.19], [0.36, cap + 0.025, -0.28], [0.37, cap - 0.02, -0.31], [0.37, cap - 0.3, -0.31]], 0.011, 20), [0, 0, 0])
        add.add('trim', tube([[-0.42, cap + 0.13, -0.15], [-0.42, 1.36, -0.13], [-0.42, 1.48, -0.1]], 0.009, 8), [0, 0, 0])
        return add.build()
    }, [])
    const [x, y, z] = position
    const glow = useMemo(() => [{ order: NEON.live, position: [x - 0.55, y, z], color: '#ff3d9a', size: 4, opacity: 0.5 }], [x, y, z])
    return <group name="live-sign">
        <Merged parts={parts} materials={materials} position={[x, 0, z]} rotation={[0, -Math.PI / 2, 0]} />
        <NeonSign sign={LIVE_LETTERS} position={[x - 0.004, y, z]} rotation={[0, -Math.PI / 2, 0]} grid={grid} order={NEON.live} spill={0.7} />
        <GlowSprites grid={grid} items={glow} />
    </group>
}

// -------------------------------------------------------------- access hut

const doorLabel = () => signTexture('roof-door-label', 256, 160, (context, width, height) => {
    context.fillStyle = '#e9e4d6'
    context.fillRect(0, 0, width, height)
    context.strokeStyle = '#1a1a1a'
    context.lineWidth = 6
    context.strokeRect(6, 6, width - 12, height - 12)
    context.fillStyle = '#c8261c'
    context.fillRect(14, 14, width - 28, 44)
    context.fillStyle = '#ffffff'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.font = 'bold 30px "Trebuchet MS", sans-serif'
    context.fillText('ROOF ACCESS', width / 2, 37)
    context.fillStyle = '#1a1a1a'
    context.font = 'bold 24px "Trebuchet MS", sans-serif'
    context.fillText('KEEP DOOR', width / 2, 88)
    context.fillText('CLOSED', width / 2, 120)
})

// The stair hut: brick on a concrete curb under a slab roof with flashing,
// a steel door in a frame with its lamp, closer and kick plate, the breaker
// with its conduits, a louvred vent, a downpipe, and on the roof the NOODLES
// sign on its rack, an antenna mast with an aircraft light and a dish.
const NOODLE_LETTERS = { lines: [{ text: 'NOODLES', height: 0.37, colour: '#ff9a1e' }], border: { width: 2.5, height: 0.78, colour: '#ff4a2a' }, tube: 0.026, stand: 0.055, faults: [3], seed: 9 }
const mastHeight = 7
const mast = [-0.6, -0.6]
const signZ = -0.3
export function AccessHut({ obstacle, grid, scope, active, env }) {
    const [x, , z] = obstacle.position
    const [width, , depth] = obstacle.size
    const hx = width / 2
    // The door lamp's and the sign's halos, on the hut's circuit.
    const glows = useMemo(() => [{ order: NEON.hut, position: [hx + 0.3, 2.45, 0.4], color: '#ffd590', size: 2, opacity: 0.6 },
        { order: NEON.hut, position: [hx + 0.2, 3.68, signZ], color: '#ffa020', size: 4.2, opacity: 0.22 }], [hx])
    const hz = depth / 2
    const materials = useMemo(() => {
        const map = brickTexture()
        return {
            brick: new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.5, roughness: [0.97, 0.84] }), color: '#d8c6bc', vertexColors: true }),
            concrete: detailed('concrete', { color: '#77777a', roughness: 0.95, vertexColors: true }),
            steel: metal('#4a4f55', 0.38, 0.8, env),
            door: metal('#56707a', 0.42, 0.5, env, { detail: { chips: 0.14, rust: 0.3 } }),
            bright: metal('#b9bec4', 0.22, 1, env),
            dark: metal('#202226', 0.6, 0.4, env),
            label: new THREE.MeshStandardMaterial({ map: doorLabel(), roughness: 0.6 }),
        }
    }, [env])
    const doorLamp = useRef(null)
    const lampLit = useMemo(() => new THREE.Color('#ffe6b0'), [])
    usePowered(grid, NEON.hut, level => {
        doorLamp.current?.color.copy(lampLit).multiplyScalar(0.08 + 0.92 * level)
    })
    const beacon = useRef(null)
    useFrame(({ clock }) => {
        if (beacon.current) beacon.current.material.opacity = Math.sin(clock.elapsedTime * 3.1) > 0.3 ? 1 : 0.08
    })
    const parts = useMemo(() => {
        const add = partsBuilder()
        const roof = 3.1
        add.add('concrete', box(width + 0.12, 0.18, depth + 0.12), [0, 0.09, 0])
        add.add('brick', metricBox(width, 2.82, depth), [0, 0.18 + 1.41, 0])
        add.add('concrete', box(width + 0.2, 0.1, depth + 0.2), [0, 3.05, 0])
        for (const side of [-1, 1]) {
            add.add('steel', box(0.02, 0.08, depth + 0.24), [side * (hx + 0.11), 3.07, 0])
            add.add('steel', box(width + 0.24, 0.08, 0.02), [0, 3.07, side * (hz + 0.11)])
        }
        // The door on the +x face, centred at z 0.4.
        const dz = 0.4
        for (const side of [-1, 1]) add.add('steel', box(0.06, 2.13, 0.06), [hx + 0.03, 1.245, dz + side * 0.56])
        add.add('steel', box(0.06, 0.06, 1.18), [hx + 0.03, 2.34, dz])
        add.add('door', roundedBox(0.04, 2.08, 1.04, 0.01), [hx + 0.02, 1.24, dz])
        // Two raised panels pressed into the leaf.
        for (const y of [0.78, 1.72]) add.add('door', roundedBox(0.012, 0.74, 0.78, 0.005), [hx + 0.044, y, dz])
        add.add('bright', box(0.004, 0.25, 0.96), [hx + 0.042, 0.34, dz])
        add.add('bright', cylinder(0.03, 0.03, 0.02, 12), [hx + 0.05, 1.08, dz - 0.4], [0, 0, Math.PI / 2])
        add.add('bright', roundedBox(0.022, 0.022, 0.13, 0.008), [hx + 0.07, 1.08, dz - 0.35])
        for (const y of [0.45, 1.25, 2.05]) add.add('bright', cylinder(0.013, 0.013, 0.1, 8), [hx + 0.05, y, dz + 0.52])
        add.add('dark', roundedBox(0.06, 0.06, 0.3, 0.01), [hx + 0.07, 2.2, dz + 0.3])
        add.add('dark', bar([hx + 0.08, 2.2, dz + 0.16], [hx + 0.11, 2.27, dz - 0.05], 0.018), [0, 0, 0])
        add.add('concrete', box(0.28, 0.17, 1.3), [hx + 0.2, 0.085, dz])
        // Its lamp, over the door.
        add.add('dark', roundedBox(0.14, 0.16, 0.3, 0.02), [hx + 0.07, 2.6, dz])
        // A louvred vent high on the +z face.
        add.add('dark', box(0.6, 0.4, 0.01), [-0.8, 2.35, hz + 0.005])
        for (const y of [-0.21, 0.21]) add.add('steel', box(0.66, 0.04, 0.05), [-0.8, 2.35 + y, hz + 0.025])
        for (const xx of [-0.31, 0.31]) add.add('steel', box(0.04, 0.46, 0.05), [-0.8 + xx, 2.35, hz + 0.025])
        for (let slat = 0; slat < 6; slat += 1) add.add('steel', box(0.58, 0.012, 0.07), [-0.8, 2.18 + slat * 0.065, hz + 0.03], [0.65, 0, 0])
        // A downpipe from a scupper at the +x, +z corner.
        add.add('steel', box(0.16, 0.1, 0.16), [hx - 0.25, 2.98, hz + 0.1])
        add.add('steel', cylinder(0.04, 0.04, 2.7, 10), [hx - 0.25, 1.6, hz + 0.1])
        add.add('steel', tube([[hx - 0.25, 0.3, hz + 0.1], [hx - 0.25, 0.12, hz + 0.12], [hx - 0.25, 0.06, hz + 0.3]], 0.04, 8, 10), [0, 0, 0])
        for (const y of [0.8, 1.8, 2.6]) add.add('dark', box(0.1, 0.03, 0.1), [hx - 0.25, y, hz + 0.06])
        // Conduits from the breaker: down into the roof and up to the sign.
        const bz = -0.95
        add.add('steel', cylinder(0.016, 0.016, 1.04, 8), [hx + 0.075, 0.52, bz])
        add.add('steel', cylinder(0.016, 0.016, 1.22, 8), [hx + 0.075, 2.27, bz])
        add.add('steel', roundedBox(0.06, 0.1, 0.07, 0.01), [hx + 0.075, 2.92, bz])
        for (const y of [0.4, 2.2]) add.add('dark', box(0.05, 0.03, 0.06), [hx + 0.05, y, bz])
        // The NOODLES sign's rack on the roof, the backer facing +x.
        for (const side of [-1, 1]) {
            const pz = signZ + side * 1.0
            add.add('dark', box(0.05, 1.05, 0.05), [hx - 0.38, roof + 0.525, pz])
            add.add('dark', box(0.14, 0.012, 0.14), [hx - 0.38, roof + 0.006, pz])
            add.add('dark', bar([hx - 0.38, roof + 0.85, pz], [hx - 1.05, roof + 0.02, pz], 0.035), [0, 0, 0])
            add.add('dark', box(0.12, 0.012, 0.1), [hx - 1.05, roof + 0.006, pz])
            for (const y of [3.3, 4.0]) add.add('dark', box(0.06, 0.08, 0.09), [hx - 0.34, y, pz])
        }
        add.add('dark', plateGeometry(2.7, 0.95, 0.08, 0.05, 0.01), [hx - 0.28, 3.68, signZ], [0, Math.PI / 2, 0])
        for (const y of [3.205, 4.155]) add.add('bright', box(0.03, 0.025, 2.72), [hx - 0.24, y, signZ])
        // Antenna mast: three legs laced with struts, on a base plate.
        add.add('steel', box(0.6, 0.02, 0.6), [mast[0], roof + 0.01, mast[1]])
        for (let side = 0; side < 3; side += 1) {
            const angle = side / 3 * Math.PI * 2
            add.add('steel', cylinder(0.025, 0.03, mastHeight, 6), [Math.cos(angle) * 0.2 + mast[0], roof + mastHeight / 2, Math.sin(angle) * 0.2 + mast[1]])
        }
        for (let level = 0; level < 10; level += 1) {
            const y0 = roof + 0.1 + level * (mastHeight - 0.2) / 10
            for (let side = 0; side < 3; side += 1) {
                const a = side / 3 * Math.PI * 2
                const b = (side + 1) / 3 * Math.PI * 2
                const from = [Math.cos(a) * 0.2 + mast[0], y0, Math.sin(a) * 0.2 + mast[1]]
                const to = [Math.cos(b) * 0.2 + mast[0], y0 + (mastHeight - 0.2) / 10, Math.sin(b) * 0.2 + mast[1]]
                add.add('steel', rod(from, to, 0.01, 4), [0, 0, 0])
            }
        }
        add.add('steel', cylinder(0.012, 0.02, 1.6, 5), [mast[0], roof + mastHeight + 0.8, mast[1]])
        add.add('dark', cylinder(0.05, 0.06, 0.1, 10), [mast[0], roof + mastHeight + 1.6, mast[1]])
        return add.build()
    }, [width, depth, hx, hz])
    const dish = useMemo(() => {
        const add = partsBuilder()
        add.add('steel', box(0.4, 0.02, 0.4), [0, 0.01, 0])
        add.add('steel', cylinder(0.05, 0.07, 0.7, 8), [0, 0.35, 0])
        // The bowl, concave side up, tilted toward the southern sky (+z).
        const tilt = 0.9
        const normal = [0, Math.cos(tilt), Math.sin(tilt)]
        add.add('bright', dishGeometry(0.41, 0.09), [0, 0.72, 0], [tilt, 0, 0])
                add.add('steel', rod([0, 0.7, 0], [0, 0.72 + 0.34 * normal[1], 0.34 * normal[2]], 0.012), [0, 0, 0])
        add.add('dark', roundedBox(0.08, 0.08, 0.12, 0.015), [0, 0.72 + 0.37 * normal[1], 0.37 * normal[2]], [tilt, 0, 0])
        return add.build()
    }, [])
    return <group name="access-hut" position={[x, 0, z]}>
        <Merged parts={parts} materials={materials} />
        <mesh position={[hx + 0.052, 1.48, 0.4]} rotation={[0, Math.PI / 2, 0]} material={materials.label}><planeGeometry args={[0.32, 0.2]} /></mesh>
        {/* The door lamp's lens, under its housing. */}
        <mesh position={[hx + 0.08, 2.515, 0.4]}><boxGeometry args={[0.1, 0.012, 0.24]} />
            <meshBasicMaterial ref={doorLamp} color="#ffe6b0" toneMapped={false} /></mesh>
        <NeonSign sign={NOODLE_LETTERS} position={[hx - 0.235, 3.68, signZ]} rotation={[0, Math.PI / 2, 0]} grid={grid} order={NEON.hut} spill={0.42} />
        <GlowSprites grid={grid} items={glows} />
        {/* The roof's breaker, beside the door. */}
        <Breaker grid={grid} position={[hx, 1.35, -0.95]} rotationY={Math.PI / 2} world={[x + hx + 0.12, 1.35, z - 0.95]}
            scope={scope} active={active} />
        <mesh position={[mast[0], 3.1 + mastHeight + 1.7, mast[1]]}><sphereGeometry args={[0.07, 10, 8]} /><meshBasicMaterial color="#ff2a1a" toneMapped={false} /></mesh>
        <sprite ref={beacon} position={[mast[0], 3.1 + mastHeight + 1.7, mast[1]]} scale={[2.2, 2.2, 1]}>
            <spriteMaterial map={glowTexture(1.2)} color="#ff2a1a" transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} fog={false} />
        </sprite>
        <Merged name="hut-dish" parts={dish} materials={materials} position={[-1.15, 3.1, 0.85]} rotation={[0, 0.7, 0]} />
    </group>
}

// ------------------------------------------------------------------- HVAC

// The parts of a rooftop unit that do not shake with the fan: angle-iron
// corners, a service panel and its rating plate, a disconnect with conduit
// to the roof, refrigerant lines into a roof jack, and the fan guard.
const ratingPlate = () => signTexture('roof-hvac-plate', 256, 128, (context, width, height) => {
    context.fillStyle = '#d9d6cc'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#1d3d6e'
    context.fillRect(0, 0, width, 30)
    context.fillStyle = '#ffffff'
    context.font = 'bold 22px "Trebuchet MS", sans-serif'
    context.fillText('ROOFTOP UNIT', 12, 22)
    context.fillStyle = '#2a2a2a'
    context.font = '15px "Trebuchet MS", sans-serif'
    ;['MODEL  RTU-48C', 'VOLTS  208-230 / 3PH', 'REFRIG  R-454B', 'SERIAL  0742-1187'].forEach((line, index) => context.fillText(line, 12, 52 + index * 20))
})

const hvacParts = (width, depth, radius) => prebuilt(`roof-hvac:${width}:${depth}:${radius}`, () => buildHvacParts(width, depth, radius))
function buildHvacParts(width, depth, radius) {
    const add = partsBuilder()
    const hx = width / 2
    const hz = depth / 2
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        add.add('frame', box(0.07, 1.44, 0.012), [sx * (hx + 0.006) - sx * 0.029, 0.82, sz * (hz + 0.012)])
        add.add('frame', box(0.012, 1.44, 0.07), [sx * (hx + 0.012), 0.82, sz * (hz + 0.006) - sz * 0.029])
    }
    // Service panel with screws on the +x end.
    add.add('frame', roundedBox(0.02, 0.62, Math.min(0.9, depth - 0.4), 0.008), [hx + 0.012, 0.8, 0])
    for (const sy of [-1, 1]) for (const sz of [-1, 1]) add.add('bright', cylinder(0.012, 0.012, 0.01, 6), [hx + 0.025, 0.8 + sy * 0.27, sz * (Math.min(0.9, depth - 0.4) / 2 - 0.05)], [0, 0, Math.PI / 2])
    add.add('frame', roundedBox(0.03, 0.04, 0.14, 0.01), [hx + 0.03, 0.8, 0])
    // Disconnect on the +z side and its conduit to the roof.
    add.add('grey', roundedBox(0.26, 0.32, 0.12, 0.015), [-hx + 0.45, 1.0, hz + 0.075])
    add.add('dark', box(0.04, 0.12, 0.04), [-hx + 0.58, 1.0, hz + 0.15])
    add.add('grey', tube([[-hx + 0.45, 0.84, hz + 0.08], [-hx + 0.45, 0.3, hz + 0.08], [-hx + 0.45, 0.08, hz + 0.12], [-hx + 0.45, 0.04, hz + 0.4]], 0.014, 16), [0, 0, 0])
    add.add('dark', cylinder(0.07, 0.09, 0.12, 10), [-hx + 0.45, 0.06, hz + 0.45])
    // Refrigerant lines from the -x end down into a roof jack.
    for (const [offset, r] of [[-0.15, 0.03], [0.05, 0.016]]) {
        add.add(r > 0.02 ? 'dark' : 'copper', tube([[-hx - 0.01, 0.55, offset], [-hx - 0.12, 0.5, offset], [-hx - 0.18, 0.2, offset], [-hx - 0.3, 0.08, offset], [-hx - 0.6, 0.08, offset * 0.4]], r, 20), [0, 0, 0])
    }
    add.add('grey', cylinder(0.12, 0.15, 0.22, 12), [-hx - 0.68, 0.11, -0.04])
    add.add('grey', cylinder(0.14, 0.14, 0.03, 12), [-hx - 0.68, 0.235, -0.04])
    // Fan guard over the shroud: rings and spokes.
    for (const fraction of [0.32, 0.62, 0.94]) add.add('frame', torus(radius * fraction, 0.007, 4, 32), [0, 1.71, 0], [Math.PI / 2, 0, 0])
    for (let spoke = 0; spoke < 6; spoke += 1) {
        const angle = spoke / 6 * Math.PI * 2
        add.add('frame', rod([Math.cos(angle) * 0.13, 1.71, Math.sin(angle) * 0.13], [Math.cos(angle) * (radius + 0.05), 1.71, Math.sin(angle) * (radius + 0.05)], 0.007, 4), [0, 0, 0])
    }
    add.add('frame', torus(0.13, 0.009, 4, 16), [0, 1.71, 0], [Math.PI / 2, 0, 0])
    // A status lamp housing on the +x end.
    add.add('dark', roundedBox(0.03, 0.08, 0.08, 0.01), [hx + 0.015, 1.25, hz - 0.3])
    return add.build()
}

export function HvacDetails({ width, depth, radius, env }) {
    const parts = useMemo(() => hvacParts(width, depth, radius), [width, depth, radius])
    const materials = useMemo(() => ({
        // Galvanised casing, copper refrigerant lines going green at the joints.
        frame: metal('#8c9196', 0.35, 0.85, env, { kind: 'galvanised' }),
        bright: metal('#c9ced3', 0.2, 1, env),
        grey: metal('#6b7076', 0.45, 0.6, env),
        dark: detailed('rubber', { color: '#16171a', roughness: 0.8, vertexColors: true }),
        copper: metal('#b8734a', 0.3, 0.9, env, { kind: 'bronze', detail: { stain: ['#3f7a5e', 0.35] } }),
        plate: new THREE.MeshStandardMaterial({ map: ratingPlate(), roughness: 0.5 }),
    }), [env])
    return <group>
        <Merged parts={parts} materials={materials} />
        <mesh position={[width / 2 + 0.024, 1.0, 0]} rotation={[0, Math.PI / 2, 0]} material={materials.plate}><planeGeometry args={[0.3, 0.15]} /></mesh>
    </group>
}

// -------------------------------------------------------------- water tower

// A timber tank on a steel stand: legs on concrete piers, X-bracing, a
// platform with a railing, hoops round the staves, an outflow pipe with its
// valve, a ladder on stand-offs and a finial on the conical roof.
export function WaterTower({ position, env, wood }) {
    const materials = useMemo(() => ({
        // A painted steel stand bleeding rust at its joints, rusted hoops, a weathered steel cone.
        steel: metal('#6c7278', 0.42, 0.6, env, { kind: 'paint', detail: { stain: ['#7a4426', 0.45] } }),
        rust: metal('#7c5640', 0.7, 0.4, env, { kind: 'rust' }),
        concrete: detailed('concrete', { color: '#6c6c70', roughness: 0.95, vertexColors: true }),
        wood,
        roof: metal('#6d747b', 0.5, 0.6, env, { kind: 'rust', detail: { stain: ['#5a3a26', 0.4] } }),
    }), [env, wood])
    const parts = useMemo(() => {
        const add = partsBuilder()
        const legs = [[-1, -1], [1, -1], [-1, 1], [1, 1]]
        for (const [dx, dz] of legs) {
            add.add('concrete', box(0.42, 0.22, 0.42), [dx * 1.3, 0.11, dz * 1.3])
            add.add('steel', box(0.24, 0.02, 0.24), [dx * 1.3, 0.23, dz * 1.3])
            add.add('steel', cylinder(0.08, 0.09, 4.6, 10), [dx * 1.3, 0.24 + 2.3, dz * 1.3])
        }
        // X-bracing rods on each side, in two tiers, and a ring girt between.
        for (let side = 0; side < 4; side += 1) {
            const a = legs[[0, 1, 3, 2][side]]
            const b = legs[[1, 3, 2, 0][side]]
            for (const [y0, y1] of [[0.5, 2.6], [2.6, 4.7]]) {
                add.add('steel', rod([a[0] * 1.3, y0, a[1] * 1.3], [b[0] * 1.3, y1, b[1] * 1.3], 0.022, 6), [0, 0, 0])
                add.add('steel', rod([b[0] * 1.3, y0, b[1] * 1.3], [a[0] * 1.3, y1, a[1] * 1.3], 0.022, 6), [0, 0, 0])
            }
            add.add('steel', bar([a[0] * 1.3, 2.6, a[1] * 1.3], [b[0] * 1.3, 2.6, b[1] * 1.3], 0.07), [0, 0, 0])
        }
        // Platform, beams and a railing.
        add.add('steel', cylinder(2.0, 2.0, 0.12, 32), [0, 4.86, 0])
        for (const angle of [0, Math.PI / 2]) add.add('steel', box(4.0, 0.16, 0.12), [0, 4.72, 0], [0, angle, 0])
        for (let post = 0; post < 12; post += 1) {
            const angle = post / 12 * Math.PI * 2 + Math.PI / 12
            add.add('steel', cylinder(0.015, 0.015, 0.95, 5), [Math.cos(angle) * 1.97, 5.4, Math.sin(angle) * 1.97])
        }
        add.add('steel', torus(1.97, 0.018, 4, 48), [0, 5.88, 0], [Math.PI / 2, 0, 0])
        add.add('steel', torus(1.97, 0.012, 4, 48), [0, 5.4, 0], [Math.PI / 2, 0, 0])
        // Tank and roof.
        add.add('wood', cylinder(1.8, 1.9, 3.4, 40), [0, 6.62, 0])
        for (let hoop = 0; hoop < 7; hoop += 1) {
            const y = 5.08 + hoop * 0.5
            const r = 1.9 - (y - 4.92) / 3.4 * 0.1 + 0.015
            add.add('rust', torus(r, 0.02, 5, 48), [0, y, 0], [Math.PI / 2, 0, 0])
        }
        add.add('roof', cylinder(0.02, 2.06, 0.95, 40), [0, 8.79, 0])
        add.add('roof', cylinder(2.08, 2.08, 0.06, 40, true), [0, 8.33, 0])
        add.add('steel', cylinder(0.03, 0.05, 0.3, 8), [0, 9.35, 0])
        add.add('steel', sphere(0.07, 10, 8), [0, 9.52, 0])
        add.add('roof', roundedBox(0.45, 0.08, 0.4, 0.02), [0, 8.62, 1.4], [-0.45, 0, 0])
        // Outflow pipe with a flange and a valve wheel.
        add.add('rust', cylinder(0.1, 0.1, 4.72, 12), [0, 2.4, 0])
        for (const y of [0.06, 4.7]) add.add('rust', cylinder(0.17, 0.17, 0.05, 12), [0, y, 0])
        add.add('rust', cylinder(0.14, 0.14, 0.18, 12), [0, 1.3, 0])
        add.add('steel', rod([0, 1.3, 0], [0.32, 1.3, 0], 0.02), [0, 0, 0])
        add.add('steel', torus(0.12, 0.012, 5, 16), [0.33, 1.3, 0], [0, Math.PI / 2, 0])
        // The ladder up the +z side on stand-offs, from the roof to the tank's top.
        const lz = 2.14
        for (const dx of [-0.22, 0.22]) add.add('steel', box(0.045, 8.4, 0.03), [dx, 4.2, lz])
        for (let rung = 0; rung < 27; rung += 1) add.add('steel', cylinder(0.014, 0.014, 0.44, 5), [0, 0.3 + rung * 0.3, lz], [0, 0, Math.PI / 2])
        for (const y of [1.6, 3.6, 5.6, 7.6]) {
            const reach = y > 4.9 ? 1.9 - (y - 4.92) / 3.4 * 0.1 : 1.3
            for (const dx of [-0.22, 0.22]) add.add('steel', box(0.03, 0.03, lz - reach), [dx, y, (lz + reach) / 2])
        }
        return add.build()
    }, [])
    return <Merged name="water-tower" parts={parts} materials={materials} position={[position[0], 0, position[2]]} />
}

// ------------------------------------------------------------------ lounge

// A slatted teak sun lounger with a padded mattress and back, its back end
// raised; in its own frame the foot is at -z, the head at +z.
const STRIPE = new THREE.Color(7.5, 3.4, 1.9)
const loungerParts = () => prebuilt('roof-lounger', buildLoungerParts)
function buildLoungerParts() {
    const add = partsBuilder()
    for (const side of [-1, 1]) {
        add.add('wood', roundedBox(0.05, 0.07, 1.96, 0.015), [side * 0.32, 0.3, 0])
        for (const lz of [-0.88, 0.62]) add.add('wood', roundedBox(0.055, 0.3, 0.055, 0.012), [side * 0.32, 0.15, lz])
        add.add('metal', cylinder(0.07, 0.07, 0.035, 14), [side * 0.36, 0.07, 0.88], [0, 0, Math.PI / 2])
        add.add('wood', roundedBox(0.05, 0.05, 0.08, 0.012), [side * 0.32, 0.12, 0.88])
    }
    for (const lz of [-0.9, 0.0, 0.88]) add.add('wood', roundedBox(0.6, 0.05, 0.05, 0.012), [0, 0.28, lz])
    // (Plain slats: the mattress lies on them.)
    for (let slat = 0; slat < 12; slat += 1) add.add('wood', box(0.6, 0.022, 0.07), [0, 0.34, -0.92 + slat * 0.1])
    // The raised back: slats on a tilted frame, propped on a stay.
    const tilt = -0.9
    const pivot = [0, 0.35, 0.3]
    const along = [0, Math.sin(-tilt), Math.cos(-tilt)]
    const normal = [0, Math.cos(-tilt), -Math.sin(-tilt)]
    for (let slat = 0; slat < 6; slat += 1) {
        const d = 0.06 + slat * 0.11
        add.add('wood', box(0.6, 0.022, 0.07), [0, pivot[1] + along[1] * d, pivot[2] + along[2] * d], [tilt, 0, 0])
    }
    for (const side of [-1, 1]) add.add('wood', roundedBox(0.04, 0.04, 0.7, 0.012), [side * 0.28, pivot[1] + along[1] * 0.35 - normal[1] * 0.03, pivot[2] + along[2] * 0.35 - normal[2] * 0.03], [tilt, 0, 0])
    add.add('metal', rod([-0.26, 0.31, 0.78], [-0.26, pivot[1] + along[1] * 0.45 - normal[1] * 0.04, pivot[2] + along[2] * 0.45 - normal[2] * 0.04], 0.012), [0, 0, 0])
    add.add('metal', rod([0.26, 0.31, 0.78], [0.26, pivot[1] + along[1] * 0.45 - normal[1] * 0.04, pivot[2] + along[2] * 0.45 - normal[2] * 0.04], 0.012), [0, 0, 0])
    // Mattress and back cushion, with a fold where they meet.
    add.add('cushion', roundedBox(0.62, 0.08, 1.24, 0.035, 2), [0, 0.392, -0.32])
    // Cream stripes woven across, and a towel left over the foot.
    for (let stripe = 0; stripe < 6; stripe += 1) add.add('cushion', box(0.606, 0.004, 0.05), [0, 0.4325, -0.84 + stripe * 0.2], [0, 0, 0], 1, STRIPE)
    for (let stripe = 0; stripe < 3; stripe += 1) {
        const d = 0.14 + stripe * 0.17
        add.add('cushion', box(0.606, 0.004, 0.05), [0, pivot[1] + along[1] * d + normal[1] * 0.0965, pivot[2] + along[2] * d + normal[2] * 0.0965], [tilt, 0, 0], 1, STRIPE)
    }
    const back = 0.36
    add.add('cushion', roundedBox(0.62, 0.08, 0.66, 0.035, 2), [0, pivot[1] + along[1] * back + normal[1] * 0.055, pivot[2] + along[2] * back + normal[2] * 0.055], [tilt, 0, 0])
    add.add('cushion', roundedBox(0.4, 0.1, 0.2, 0.05, 2), [0, pivot[1] + along[1] * 0.58 + normal[1] * 0.13, pivot[2] + along[2] * 0.58 + normal[2] * 0.13], [tilt, 0, 0])
    return add.build()
}

const tableParts = () => prebuilt('roof-table', buildTableParts)
function buildTableParts() {
    const add = partsBuilder()
    for (let slat = 0; slat < 6; slat += 1) add.add('wood', roundedBox(1.1, 0.03, 0.105, 0.01), [0, 0.455, -0.29 + slat * 0.116])
    for (const side of [-1, 1]) {
        add.add('metal', box(1.02, 0.05, 0.025), [0, 0.42, side * 0.3])
        add.add('metal', box(0.025, 0.05, 0.6), [side * 0.5, 0.42, 0])
        for (const lz of [-1, 1]) add.add('metal', box(0.035, 0.42, 0.035), [side * 0.49, 0.21, lz * 0.29])
    }
    // The lantern's cage (its glass glows from the theme), two glasses and a bottle.
    add.add('metal', cylinder(0.1, 0.1, 0.025, 14), [0, 0.483, 0])
    add.add('metal', cylinder(0.06, 0.1, 0.05, 14), [0, 0.745, 0])
    for (let post = 0; post < 4; post += 1) {
        const angle = post / 4 * Math.PI * 2 + Math.PI / 4
        add.add('metal', cylinder(0.008, 0.008, 0.25, 4), [Math.cos(angle) * 0.09, 0.61, Math.sin(angle) * 0.09])
    }
    add.add('metal', torus(0.05, 0.006, 4, 14, Math.PI), [0, 0.77, 0])
    for (const [gx, gz] of [[-0.32, 0.12], [0.3, -0.1]]) add.add('glass', lathe('tumbler', [[0, 0], [0.032, 0], [0.036, 0.1], [0.033, 0.1], [0.029, 0.006], [0, 0.006]], 14), [gx, 0.47, gz])
    add.add('bottle', lathe('bottle', [[0, 0], [0.036, 0], [0.037, 0.17], [0.03, 0.21], [0.013, 0.25], [0.013, 0.3], [0, 0.3]], 14), [0.36, 0.47, 0.17])
    return add.build()
}

const planterParts = seed => prebuilt(`roof-planter:${seed}`, () => buildPlanterParts(seed))
function buildPlanterParts(seed) {
    const add = partsBuilder()
    add.add('pot', lathe('planter', [[0, 0.02], [0.3, 0.0], [0.33, 0.04], [0.4, 0.6], [0.43, 0.62], [0.43, 0.67], [0.385, 0.67], [0.37, 0.62], [0, 0.62]], 28), [0, 0, 0])
    add.add('soil', cylinder(0.37, 0.37, 0.02, 20), [0, 0.63, 0])
    // A clipped ball on a short stem, over a skirt of grasses (at the end of the year a fir: RooftopWinter).
    if (!SEASON.festive) add.add('shrub', shrubCards(seed, [[0, 0.62, 0, 0.34], [0.1, 0.2, 0.06, 0.2], [-0.12, 0.18, -0.05, 0.18]], { trunk: [0.035, 0.4] }), [0, 0.62, 0])
    add.add('leaves', bladesGeometry(seed + 1, { count: 22, height: 0.55, width: 0.03, lean: 0.7, spread: 0.2 }), [0, 0.62, 0], [0, 0, 0], 1, '#3e6a34')
    return add.build()
}

// The lounge's furniture: loungers facing the billboard, a slatted table
// set with a lantern and drinks, round planters and an outdoor rug.
export function LoungeFurniture({ chairs, table, planters, env }) {
    const materials = useMemo(() => {
        const fabric = fabricTexture()
        return {
            wood: new THREE.MeshStandardMaterial({ map: boardsTexture(), color: '#b39a7c', ...reliefMaps(boardsTexture(), { strength: 1.6, roughness: [0.7, 0.45] }),
                envMap: env, envMapIntensity: 0.6, vertexColors: true }),
            cushion: new THREE.MeshStandardMaterial({ color: '#2e5d73', roughness: 0.9, roughnessMap: fabric, bumpMap: fabric, bumpScale: 0.6, vertexColors: true }),
            metal: metal('#222326', 0.35, 0.6, env),
            glass: new THREE.MeshStandardMaterial({ color: '#c8d8e0', roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.35, envMap: env, depthWrite: false, vertexColors: true }),
            bottle: new THREE.MeshStandardMaterial({ color: '#2f5a2a', roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.75, envMap: env, vertexColors: true }),
            // Fibre-cement planters, potting mix, leaves.
            pot: detailed('concrete', { color: '#4b4d52', roughness: 0.85, metalness: 0.05, envMap: env, envMapIntensity: 0.4, vertexColors: true }, { tile: 0.7 }),
            soil: detailed('soil', { color: '#1e1712', roughness: 1, vertexColors: true }),
            leaves: detailed('leaf', { color: '#ffffff', roughness: 0.6, vertexColors: true, side: THREE.DoubleSide }),
            shrub: treeMaterial(sprigPicture(), { color: new THREE.Color(...SHRUBS[SEASON.season]) }),
        }
    }, [env])
    const lounger = useMemo(() => loungerParts(), [])
    const tableSet = useMemo(() => tableParts(), [])
    const planterSet = useMemo(() => planterParts(11), [])
    const chairItems = useMemo(() => chairs.map(([x, z]) => ({ position: [x, 0, z], rotation: [0, Math.atan2(-x, -27.6 - z) + Math.PI, 0] })), [chairs])
    const planterItems = useMemo(() => planters.map(([x, z], index) => ({ position: [x, 0, z], rotation: [0, index * 1.7, 0] })), [planters])
    const rug = useMemo(() => signTexture('roof-rug', 256, 192, (context, width, height) => {
        context.fillStyle = '#2c3a44'
        context.fillRect(0, 0, width, height)
        context.strokeStyle = '#c9b48a'
        context.lineWidth = 8
        context.strokeRect(12, 12, width - 24, height - 24)
        context.lineWidth = 3
        context.strokeRect(26, 26, width - 52, height - 52)
        context.strokeStyle = 'rgba(201,180,138,0.3)'
        context.lineWidth = 2
        for (let x = 36; x < width - 30; x += 16) for (let y = 36; y < height - 30; y += 16) {
            context.beginPath(); context.moveTo(x, y - 4); context.lineTo(x + 4, y); context.lineTo(x, y + 4); context.lineTo(x - 4, y); context.closePath(); context.stroke()
        }
        const random = seeded(3)
        for (let index = 0; index < 1400; index += 1) {
            context.fillStyle = `rgba(0,0,0,${random() * 0.18})`
            context.fillRect(random() * width, random() * height, 2, 2)
        }
    }), [])
    return <group name="lounge-furniture">
        <MergedInstances name="loungers" parts={lounger} materials={materials} items={chairItems} />
        <Merged name="lounge-table" parts={tableSet} materials={materials} position={[table[0], 0, table[1]]} />
        <MergedInstances name="planters" parts={planterSet} materials={materials} items={planterItems} />
        <mesh name="lounge-rug" position={[table[0], 0.006, table[1] + 0.6]} rotation={[-Math.PI / 2, 0, 0]} userData={{ noClip: true }}>
            <planeGeometry args={[3.3, 2.5]} />
            <meshStandardMaterial map={rug} roughness={0.95} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-4} />
        </mesh>
    </group>
}

// The string-light poles: a steel pole on a bolted base with an eye at the top.
export function LoungePoles({ poles, env }) {
    const materials = useMemo(() => ({ metal: metal('#565b61', 0.35, 0.6, env) }), [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        add.add('metal', cylinder(0.05, 0.06, 2.85, 10), [0, 1.45, 0])
        add.add('metal', cylinder(0.13, 0.15, 0.03, 12), [0, 0.015, 0])
        add.add('metal', cylinder(0.065, 0.065, 0.06, 10), [0, 0.06, 0])
        add.add('metal', sphere(0.06, 10, 8), [0, 2.9, 0])
        add.add('metal', torus(0.035, 0.008, 4, 10), [0, 2.8, 0], [0, 0, 0])
        return add.build()
    }, [])
    const items = useMemo(() => poles.map(([x, z]) => ({ position: [x, 0, z] })), [poles])
    return <MergedInstances name="lounge-poles" parts={parts} materials={materials} items={items} />
}


// ---------------------------------------------------- skylight curb, vents

const membraneTexture = () => paintedTexture('roof-membrane', 256, (context, size, random) => speckle(context, size, random, {
    base: '#7a7c80', flecks: ['#6c6e72', '#86888c', '#5e6064', '#909296'], blotches: [['rgba(30,30,36,0.3)', 16, 50], ['rgba(140,140,150,0.12)', 10, 30]], count: 7000,
}), { repeat: [2, 1] })

// The skylight's curb, as built: an upstand wrapped in roofing membrane with
// a cant at its foot, a galvanised cap flashing with a drip edge, and a
// screwed counter-flashing band. `w` and `d` are its half sizes, `h` its height.
export function SkylightCurb({ w, d, h, env }) {
    const materials = useMemo(() => {
        const map = membraneTexture()
        return {
            membrane: new THREE.MeshStandardMaterial({ map, ...reliefMaps(map, { strength: 1.2, roughness: [0.96, 0.85] }), vertexColors: true }),
            flashing: metal('#a4a9ae', 0.48, 0.75, env, { envMapIntensity: 0.7, kind: 'galvanised' }),
        }
    }, [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        add.add('membrane', roundedBox(w * 2, h - 0.02, d * 2, 0.02, 2), [0, (h - 0.02) / 2, 0])
        for (const [length, x, z, turn] of [[w * 2, 0, d, 0], [w * 2, 0, -d, 0], [d * 2, w, 0, Math.PI / 2], [d * 2, -w, 0, Math.PI / 2]]) {
            const out = [Math.sign(x) || 0, Math.sign(z) || 0]
            add.add('membrane', box(length + 0.1, 0.07, 0.07), [x + out[0] * 0.005, 0.0, z + out[1] * 0.005], [Math.PI / 4, turn, 0, 'YXZ'])
            add.add('flashing', box(length + 0.08, 0.025, 0.1), [x - out[0] * 0.02, h - 0.008, z - out[1] * 0.02], [0, turn, 0])
            add.add('flashing', box(length + 0.08, 0.07, 0.012), [x + out[0] * 0.026, h - 0.045, z + out[1] * 0.026], [0, turn, 0])
            add.add('flashing', box(length + 0.02, 0.06, 0.008), [x + out[0] * 0.012, h * 0.55, z + out[1] * 0.012], [0, turn, 0])
            for (let step = -2; step <= 2; step += 1) {
                const along = step / 2.4 * length / 2
                add.add('flashing', cylinder(0.008, 0.008, 0.01, 6), [x + out[0] * 0.018 + (turn ? 0 : along), h * 0.55, z + out[1] * 0.018 + (turn ? along : 0)], [Math.PI / 2, turn, 0, 'YXZ'])
            }
        }
        return add.build()
    }, [w, d, h])
    return <Merged name="skylight-curb" parts={parts} materials={materials} />
}

// A mushroom roof vent: a bolted base flange, a stem with a weld bead, the
// insect screen under a domed, rim-rolled cap. Grimy toward the base.
const ventParts = () => prebuilt('roof-vent', buildVentParts)
function buildVentParts() {
    const add = partsBuilder()
    add.add('steel', roundedBox(0.56, 0.025, 0.56, 0.008), [0, 0.0125, 0], [0, 0, 0], 1, '#6a6c70')
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add.add('steel', cylinder(0.014, 0.014, 0.018, 6), [x * 0.23, 0.033, z * 0.23], [0, 0, 0], 1, '#4a4c50')
    add.add('steel', lathe('vent-stem', [[0.24, 0], [0.24, 0.02], [0.19, 0.05], [0.165, 0.09], [0.16, 0.6], [0.165, 0.68], [0.17, 0.7]], 20), [0, 0.025, 0], [0, 0, 0], 1, '#9a9ea2')
    add.add('steel', torus(0.163, 0.008, 5, 24), [0, 0.38, 0], [Math.PI / 2, 0, 0], 1, '#8a8e92')
    add.add('screen', cylinder(0.2, 0.2, 0.11, 20, true), [0, 0.775, 0])
    add.add('steel', lathe('vent-mushroom', [[0.15, 0], [0.44, 0.02], [0.45, 0.045], [0.43, 0.065], [0.36, 0.13], [0.22, 0.2], [0.08, 0.23], [0, 0.235]], 28), [0, 0.8, 0], [0, 0, 0], 1, '#b4b8bc')
    return add.build()
}

export function RoofVents({ positions, env }) {
    const materials = useMemo(() => ({
        steel: metal('#ffffff', 0.5, 0.7, env, { envMapIntensity: 0.7, kind: 'galvanised' }),
        screen: detailed('paint', { color: '#1a1b1e', roughness: 0.8, side: THREE.DoubleSide, vertexColors: true }),
    }), [env])
    const parts = useMemo(() => ventParts(), [])
    const items = useMemo(() => positions.map(([x, z], index) => ({ position: [x, 0, z], rotation: [0, index * 1.3, 0] })), [positions])
    return <MergedInstances name="roof-vents" parts={parts} materials={materials} items={items} />
}

// ------------------------------------------------------------------ crates

// A shipping crate: boarded sides inside a frame of battens, a stencil on
// its face. Built 1 m to a side and scaled per crate.
const crateParts = () => prebuilt('roof-crate', buildCrateParts)
function buildCrateParts() {
    const add = partsBuilder()
    add.add('boards', metricBox(0.96, 0.96, 0.96), [0, 0, 0])
    const e = 0.5 - 0.04
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
        add.add('battens', roundedBox(1.0, 0.08, 0.08, 0.012), [0, a * e, b * e])
        add.add('battens', roundedBox(0.08, 1.0, 0.08, 0.012), [a * e, 0, b * e])
        add.add('battens', roundedBox(0.08, 0.08, 1.0, 0.012), [a * e, b * e, 0])
    }
    // A diagonal brace across the front and back.
    for (const side of [-1, 1]) add.add('battens', bar([-0.42, -0.42, side * 0.5], [0.42, 0.42, side * 0.5], 0.08, 0.04), [0, 0, 0])
    // Two steel straps round the middle, crimped at the top, and nail heads
    // where battens cross.
    for (const x of [-0.24, 0.24]) {
        for (const y of [-0.506, 0.506]) add.add('strap', box(0.035, 0.012, 1.064), [x, y, 0])
        for (const z of [-0.526, 0.526]) add.add('strap', box(0.035, 1.024, 0.012), [x, 0, z])
        add.add('strap', box(0.05, 0.02, 0.06), [x, 0.512, 0.15])
    }
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) {
        add.add('strap', cylinder(0.009, 0.009, 0.006, 4), [a * 0.46, b * 0.46, c * 0.503], [Math.PI / 2, 0, 0])
        add.add('strap', cylinder(0.009, 0.009, 0.006, 4), [c * 0.503, a * 0.46, b * 0.36], [0, 0, Math.PI / 2])
    }
    // A shipping label on the -x face, clear of the battens.
    add.add('paper', box(0.004, 0.17, 0.24), [-0.483, 0.12, 0.05])
    return add.build()
}

const shippingLabel = () => signTexture('roof-crate-label', 128, 96, (context, width, height) => {
    context.fillStyle = '#e8e0cc'
    context.fillRect(0, 0, width, height)
    context.fillStyle = '#2a2622'
    context.font = 'bold 14px "Courier New", monospace'
    context.fillText('PIER 9 FREIGHT', 8, 18)
    context.fillRect(8, 24, width - 16, 2)
    context.font = '11px "Courier New", monospace'
    context.fillText('TO: ROOF / BLDG 4', 8, 40)
    context.fillText('LOT 2217-B  32 KG', 8, 54)
    for (let x = 10; x < width - 10; x += 3) context.fillRect(x, 64, (x * 7) % 3 === 0 ? 2 : 1, 22)
    context.fillStyle = 'rgba(120,90,50,0.25)'
    context.beginPath(); context.arc(width * 0.8, height * 0.7, 18, 0, Math.PI * 2); context.fill()
})

// The crates' boards, sun-greyed and stained: the timber boards with a
// silver weathering wash, water marks and darker end grain at the edges.
const crateBoards = () => paintedTexture('roof-crate-boards', 512, (context, size, random) => {
    context.drawImage(boardsTexture().userData.canvas, 0, 0)
    context.fillStyle = 'rgba(150,150,145,0.28)'
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 26; index += 1) {
        const gradient = context.createRadialGradient(0, 0, 0, 0, 0, 1)
        gradient.addColorStop(0, `rgba(40,30,20,${0.12 + random() * 0.15})`)
        gradient.addColorStop(1, 'rgba(40,30,20,0)')
        context.save()
        context.translate(random() * size, random() * size)
        context.scale(20 + random() * 50, 30 + random() * 90)
        context.fillStyle = gradient
        context.fillRect(-1, -1, 2, 2)
        context.restore()
    }
    const edge = context.createLinearGradient(0, 0, size, 0)
    edge.addColorStop(0, 'rgba(30,20,12,0.35)')
    edge.addColorStop(0.08, 'rgba(30,20,12,0)')
    edge.addColorStop(0.92, 'rgba(30,20,12,0)')
    edge.addColorStop(1, 'rgba(30,20,12,0.35)')
    context.fillStyle = edge
    context.fillRect(0, 0, size, size)
})

const crateStencil = () => signTexture('roof-crate-stencil', 256, 128, (context, width, height) => {
    context.clearRect(0, 0, width, height)
    context.fillStyle = 'rgba(24,20,16,0.82)'
    context.font = 'bold 40px "Courier New", monospace'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('FRAGILE', width / 2, 42)
    // This-way-up arrows.
    for (const x of [width / 2 - 30, width / 2 + 30]) {
        context.fillRect(x - 5, 76, 10, 34)
        context.beginPath(); context.moveTo(x - 16, 80); context.lineTo(x, 64); context.lineTo(x + 16, 80); context.fill()
    }
})

const palletParts = () => prebuilt('roof-pallet', buildPalletParts)
function buildPalletParts() {
    const add = partsBuilder()
    for (let board = 0; board < 7; board += 1) add.add('battens', box(1.2, 0.022, 0.1), [0, 0.149, -0.45 + board * 0.15])
    for (const z of [-0.45, 0, 0.45]) {
        add.add('battens', box(1.2, 0.022, 0.1), [0, 0.011, z])
        for (const x of [-0.55, 0, 0.55]) add.add('boards', box(0.1, 0.095, 0.1), [x, 0.07, z])
    }
    for (const x of [-0.55, 0, 0.55]) add.add('battens', box(0.1, 0.022, 1.0), [x, 0.128, 0])
    return add.build()
}

const CRATES = [
    { position: [10.6, 0.4, -1.5], scale: [0.9, 0.8, 0.9], rotation: [0, 0.1, 0], label: true },
    { position: [11.62, 0.4, -1.62], scale: [0.9, 0.8, 0.9], rotation: [0, -0.06, 0] },
    { position: [11.1, 1.15, -1.55], scale: [0.8, 0.7, 0.8], rotation: [0, 0.3, 0], label: true },
    // The long crate rides on the pallet.
    { position: [10.25, 0.16 + 0.35, -2.72], scale: [1.1, 0.7, 0.7], rotation: [0, -0.2, 0], label: true },
]
const PALLET = { position: [10.2, 0, -2.7], rotation: [0, -0.2, 0] }

export function Crates({ env }) {
    const materials = useMemo(() => {
        const map = crateBoards()
        return {
            boards: new THREE.MeshStandardMaterial({ map, color: '#c8b498', ...reliefMaps(map, { strength: 2, roughness: [0.98, 0.86] }), vertexColors: true }),
            battens: new THREE.MeshStandardMaterial({ map, color: '#a8906e', ...reliefMaps(map, { strength: 1.4, roughness: [0.97, 0.88] }), vertexColors: true }),
            strap: metal('#4a4c50', 0.55, 0.7, env, { envMapIntensity: 0.5 }),
            paper: new THREE.MeshStandardMaterial({ map: shippingLabel(), roughness: 0.95 }),
            label: new THREE.MeshStandardMaterial({ map: crateStencil(), transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
        }
    }, [env])
    const crate = useMemo(() => crateParts(), [])
    const pallet = useMemo(() => palletParts(), [])
    const items = useMemo(() => CRATES.map(({ position, scale, rotation }) => ({ position, scale, rotation })), [])
    return <group name="crates">
        <MergedInstances name="crate-boxes" parts={crate} materials={materials} items={items} />
        <MergedInstances name="pallet" parts={pallet} materials={materials} items={[PALLET]} />
        {CRATES.filter(crate => crate.label).map(({ position, scale, rotation }) => <group key={position.join()} position={position} rotation={rotation} scale={scale}>
            {/* On the face toward the roof (+x), inside the battens. */}
            <mesh material={materials.label} position={[0.481, 0, 0]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[0.64, 0.32]} /></mesh>
        </group>)}
    </group>
}

// ------------------------------------------------------------------ garden

// Raised timber beds of grasses and shrubs with capped rims, solar stake
// lights, and a slatted bench on steel ends, in the front-left corner.
// (Planters and beds flower in spring, turn in autumn and are rimed in winter;
// what they and the street trees shed lies along the parapets.)
const turned = SEASON.leaves || SEASON.snow
const sprigPicture = () => turned ? paleTexture('roof-sprig', sprigTexture(), { keep: 0.1 }) : sprigTexture(SEASON.blossom)
const SHRUBS = { spring: [1.5, 1.35, 1.35], summer: [1, 1, 1], autumn: [0.62, 0.13, 0.025], winter: [0.5, 0.56, 0.64] }
const bedTint = index => turned ? new THREE.Color(crownFor(index * 2 + 3)[0]).multiplyScalar(0.55) : SEASON.blossom ? '#ffffff' : undefined
function roofLitter() {
    const random = seeded(88)
    return fallenClumps(Array.from({ length: 420 }, (_, index) => {
        const off = random() ** 2.2
        const side = index % 5
        const along = random()
        // Down both sides, across both ends, and some anywhere.
        const [x, z] = side < 2 ? [(side ? 1 : -1) * (12.7 - off * 3), -along * 30] : side < 4 ? [(along - 0.5) * 25, side === 2 ? -29.7 + off * 3 : -0.4 - off * 3] : [(along - 0.5) * 24, -random() * 29]
        return { x, z, y: 0.02 + (index % 6) * 0.003, size: 0.22 + random() * 0.42, turn: random() * 6, colour: shedBy(index) }
    }))
}
const BEDS = [[-11, -1.4, 2.3, 0.9], [-8.4, -1.4, 2.3, 0.9], [-12.2, -4.0, 0.9, 0.9]]
const gardenParts = () => prebuilt('roof-garden', () => {
    const add = partsBuilder()
    const random = seeded(27)
    const stakes = []
    BEDS.forEach(([x, z, w, d], bed) => {
        add.add('boards', metricBox(w, 0.6, d), [x, 0.3, z])
        // A cap rail round the rim, mitred at the corners.
        add.add('cap', box(w + 0.06, 0.04, 0.09), [x, 0.62, z - d / 2])
        add.add('cap', box(w + 0.06, 0.04, 0.09), [x, 0.62, z + d / 2])
        add.add('cap', box(0.09, 0.04, d - 0.03), [x - w / 2, 0.62, z])
        add.add('cap', box(0.09, 0.04, d - 0.03), [x + w / 2, 0.62, z])
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) add.add('cap', box(0.07, 0.6, 0.07), [x + sx * (w / 2 + 0.005), 0.3, z + sz * (d / 2 + 0.005)])
        add.add('soil', box(w - 0.08, 0.03, d - 0.08), [x, 0.6, z])
        const tufts = Math.round(w * 6)
        for (let index = 0; index < tufts; index += 1) {
            add.add('leaves', bladesGeometry(40 + (index % 5), { count: 14, height: 0.45, width: 0.025, lean: 0.6, spread: 0.06 }),
                [x + (random() - 0.5) * (w - 0.3), 0.61, z + (random() - 0.5) * (d - 0.3)], [0, random() * 6, 0], 0.8 + random() * 0.5,
                SEASON.leaves ? (random() < 0.5 ? '#8a5a1c' : '#a87828') : SEASON.snow ? (random() < 0.5 ? '#9a8a68' : '#b8b4a8') : random() < 0.5 ? '#2c5222' : '#41622a')
        }
        const shrubs = bed === 2 ? (SEASON.festive ? 0 : 1) : Math.max(1, Math.round(w))
        for (let index = 0; index < shrubs; index += 1) {
            const tall = bed === 2
            // A three-tier topiary in the square bed; loose rounded shrubs in the long ones.
            const mounds = tall ? [[0, 0.5, 0, 0.3], [0, 0.95, 0, 0.23], [0, 1.31, 0, 0.16]] : [[0, 0.2, 0, 0.28], [0.24, 0.13, 0.05, 0.2], [-0.22, 0.14, -0.06, 0.22]]
            add.add('shrub', shrubCards(60 + bed * 3 + index, mounds, { ...(tall ? { trunk: [0.03, 1.2] } : {}), tint: bedTint(bed * 2 + index) }),
                [x + (shrubs > 1 ? (index - (shrubs - 1) / 2) * (w / shrubs) : 0), 0.61, z + (random() - 0.5) * 0.1], [0, random() * 6, 0])
        }
        if (bed < 2) {
            for (let index = 0; index < 2; index += 1) {
                const sx = x - w / 2 + (index + 0.5) * w / 2 + 0.2
                const sz = z + d / 2 - 0.16
                stakes.push([sx, sz])
                add.add('metal', cylinder(0.008, 0.008, 0.3, 5), [sx, 0.75, sz])
                add.add('metal', cylinder(0.035, 0.03, 0.03, 10), [sx, 0.93, sz])
                add.add('light', cylinder(0.028, 0.028, 0.05, 10), [sx, 0.89, sz])
            }
        }
    })
    if (SEASON.leaves || SEASON.blossom) add.add('shrub', roofLitter())
    // The bench: three seat slats and two back slats on steel ends.
    const [bx, bz] = [-9.7, -2.9]
    for (let slat = 0; slat < 3; slat += 1) add.add('cap', roundedBox(1.6, 0.035, 0.12, 0.012), [bx, 0.44, bz - 0.14 + slat * 0.14])
    for (let slat = 0; slat < 2; slat += 1) add.add('cap', roundedBox(1.6, 0.1, 0.03, 0.012), [bx, 0.62 + slat * 0.14, bz + 0.22], [-0.12, 0, 0])
    for (const side of [-1, 1]) {
        const ex = bx + side * 0.7
        add.add('metal', bar([ex, 0, bz - 0.18], [ex, 0.42, bz - 0.16], 0.04, 0.02), [0, 0, 0])
        add.add('metal', bar([ex, 0, bz + 0.2], [ex, 0.85, bz + 0.26], 0.04, 0.02), [0, 0, 0])
        add.add('metal', box(0.02, 0.03, 0.44), [ex, 0.41, bz + 0.02])
        add.add('metal', roundedBox(0.04, 0.03, 0.38, 0.01), [ex, 0.62, bz + 0.0])
        add.add('metal', bar([ex, 0.62, bz - 0.17], [ex, 0.43, bz - 0.17], 0.02), [0, 0, 0])
    }
    return { parts: add.build(), stakes }
})
export function GardenCorner({ env }) {
    const materials = useMemo(() => {
        const map = boardsTexture()
        return {
            boards: new THREE.MeshStandardMaterial({ map, color: '#86776a', ...reliefMaps(map, { strength: 1.4, roughness: [0.9, 0.7] }), vertexColors: true }),
            cap: new THREE.MeshStandardMaterial({ map, color: '#a8937c', roughness: 0.7, envMap: env, envMapIntensity: 0.4, vertexColors: true }),
            soil: detailed('soil', { color: '#1e1712', roughness: 1, vertexColors: true }),
            leaves: detailed('leaf', { color: '#ffffff', roughness: 0.6, vertexColors: true, side: THREE.DoubleSide }),
            shrub: treeMaterial(sprigPicture()),
            metal: metal('#50565d', 0.4, 0.6, env),
            light: new THREE.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false, vertexColors: true }),
        }
    }, [env])
    const { parts, stakes } = useMemo(() => gardenParts(), [])
    return <group name="garden">
        <Merged parts={parts} materials={materials} />
        <GlowPoints items={stakes.map(([x, z]) => ({ position: [x, 0.9, z], color: '#ffc27a' }))} size={0.6} opacity={0.75} />
    </group>
}

// ---------------------------------------------------------------- parapets

// The parapet round the roof: concrete walls meeting at the corners, a
// metal coping with drip edges and joint covers, and scuppers at the foot.
export function Parapets({ half, length, concrete, cap }) {
    const parts = useMemo(() => {
        const add = partsBuilder()
        const outer = half + 0.8
        // Front and back run the full width; the sides fit between them.
        for (const z of [0.55, -length - 0.55]) {
            add.add('concrete', box(outer * 2, 1.1, 0.4), [0, 0.55, z])
            add.add('cap', box(outer * 2 + 0.1, 0.05, 0.5), [0, 1.135, z])
            for (const side of [-1, 1]) add.add('cap', box(outer * 2 + 0.1, 0.08, 0.015), [0, 1.085, z + side * 0.25])
        }
        for (const x of [-half - 0.6, half + 0.6]) {
            add.add('concrete', box(0.4, 1.1, length + 0.7), [x, 0.55, -length / 2])
            add.add('cap', box(0.5, 0.05, length + 0.6), [x, 1.135, -length / 2])
            for (const side of [-1, 1]) add.add('cap', box(0.015, 0.08, length + 0.6), [x + side * 0.25, 1.085, -length / 2])
        }
        // Joint covers every 3 m along the coping.
        for (let along = -half + 1; along < half; along += 3) for (const z of [0.55, -length - 0.55]) add.add('cap', box(0.08, 0.012, 0.52), [along, 1.166, z])
        for (let along = -3.5; along > -length; along -= 3) for (const x of [-half - 0.6, half + 0.6]) add.add('cap', box(0.52, 0.012, 0.08), [x, 1.166, along])
        // Scuppers through the side walls with a drain grate before each.
        for (const z of [-7.5, -20.5]) for (const side of [-1, 1]) {
            add.add('drain', box(0.42, 0.16, 0.36), [side * (half + 0.6), 0.1, z])
            add.add('drain', cylinder(0.16, 0.18, 0.02, 14), [side * (half + 0.2), 0.01, z])
        }
        return add.build()
    }, [half, length])
    const materials = useMemo(() => ({ concrete, cap, drain: detailed('iron', { color: '#141416', roughness: 0.6, metalness: 0.5, vertexColors: true }) }),
        [concrete, cap])
    return <Merged name="parapets" parts={parts} materials={materials} />
}

// ------------------------------------------------------------- billboard

// What holds the billboard's catwalk up and gets a fitter onto it: brackets
// under the deck, a fascia, grating marks, base plates on concrete pads,
// and a ladder from the roof to the deck's front edge.
export function BillboardExtras({ legHeight, frameW, env }) {
    const materials = useMemo(() => ({
        steel: metal('#747a81', 0.36, 0.7, env),
        concrete: detailed('concrete', { color: '#6c6c70', roughness: 0.95, vertexColors: true }),
        dark: detailed('rubber', { color: '#16171a', roughness: 0.7, vertexColors: true }),
    }), [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        const deck = legHeight - 0.15
        for (let x = -6; x <= 6; x += 2) add.add('steel', bar([x, legHeight - 0.42, 0.36], [x, deck - 0.04, 1.42], 0.05, 0.03), [0, 0, 0])
        add.add('steel', box(frameW, 0.1, 0.03), [0, deck - 0.06, 1.5])
        for (let x = -frameW / 2 + 0.3; x < frameW / 2; x += 0.3) add.add('dark', box(0.02, 0.004, 1.16), [x, deck + 0.032, 0.9])
        for (const x of [-4.5, 4.5]) {
            add.add('concrete', box(0.9, 0.12, 0.9), [x, 0.06, 0.2])
            add.add('steel', box(0.7, 0.025, 0.7), [x, 0.132, 0.2])
            for (const [bx, bz] of [[-0.28, -0.28], [0.28, -0.28], [-0.28, 0.28], [0.28, 0.28]]) add.add('steel', cylinder(0.02, 0.02, 0.04, 6), [x + bx, 0.15, 0.2 + bz])
        }
        // The ladder, braced back to the deck at the top.
        const lx = 3.0
        for (const dx of [-0.22, 0.22]) {
            add.add('steel', box(0.045, deck + 0.02, 0.03), [lx + dx, deck / 2, 1.62])
            add.add('steel', box(0.04, 0.03, 0.14), [lx + dx, deck - 0.05, 1.54])
            add.add('steel', box(0.08, 0.01, 0.08), [lx + dx, 0.005, 1.62])
        }
        for (let y = 0.3; y < deck - 0.1; y += 0.3) add.add('steel', cylinder(0.014, 0.014, 0.44, 5), [lx, y, 1.62], [0, 0, Math.PI / 2])
        return add.build()
    }, [legHeight, frameW])
    return <Merged name="billboard-extras" parts={parts} materials={materials} />
}

// ------------------------------------------------------------------- dish

// A big dish on a non-penetrating roof mount: a steel sled weighed down with
// concrete blocks, a mast, the bowl on its yoke with an elevation strut, and
// the feed arm holding the LNB at the focus; a cable runs off to the duct.
export function SatelliteDish({ position, rotationY, env }) {
    const materials = useMemo(() => ({
        concrete: detailed('concrete', { color: '#7d7b77', roughness: 0.95, vertexColors: true }),
        steel: metal('#5d636a', 0.4, 0.8, env),
        bowl: metal('#c9ccd0', 0.42, 0.55, env, { detail: { chips: 0, rust: 0.3, grime: 0.45 } }),
        rib: metal('#6d7278', 0.5, 0.6, env),
        dark: metal('#1b1c1f', 0.6, 0.3, env),
    }), [env])
    const parts = useMemo(() => {
        const add = partsBuilder()
        const random = seeded(41)
        // The sled and its ballast.
        for (const side of [-1, 1]) add.add('steel', box(1.2, 0.06, 0.08), [0, 0.03, side * 0.5])
        for (const side of [-1, 1]) add.add('steel', box(0.08, 0.06, 1.08), [side * 0.56, 0.03, 0])
        for (const [x, z] of [[-0.36, -0.5], [0, -0.5], [0.36, -0.5], [-0.36, 0.5], [0.36, 0.5]]) {
            const tone = 0.85 + random() * 0.25
            add.add('concrete', roundedBox(0.32, 0.14, 0.2, 0.015), [x + (random() - 0.5) * 0.03, 0.13, z], [0, (random() - 0.5) * 0.08, 0], 1, new THREE.Color(tone, tone, tone * 0.97))
        }
        // Mast with diagonal braces to the sled.
        add.add('steel', cylinder(0.045, 0.05, 1.3, 12), [0, 0.71, 0])
        add.add('steel', box(0.2, 0.02, 0.2), [0, 0.07, 0])
        for (const [x, z] of [[0.52, 0], [-0.52, 0], [0, 0.46], [0, -0.46]]) add.add('steel', rod([x, 0.07, z], [0, 0.9, 0], 0.014, 6), [0, 0, 0])
        // Yoke, bowl, rib and strut.
        const tilt = 0.75
        const centre = [0, 1.45, 0.05]
        const up = [0, Math.cos(tilt), Math.sin(tilt)]
        add.add('steel', roundedBox(0.16, 0.18, 0.16, 0.02), [0, 1.37, 0])
        add.add('bowl', dishGeometry(0.62, 0.15, 0.014, 32), centre, [tilt, 0, 0])
        // Pressed from eight petals: a rib along each seam, two stiffening rings and a rolled rim.
        const bowl = add.within(transform(centre, [tilt, 0, 0]))
        for (let petal = 0; petal < 8; petal += 1) for (let step = 0; step < 4; step += 1) {
            const at = share => {
                const r = 0.06 + share * 0.55
                return [Math.cos(petal * Math.PI / 4) * r, 0.15 * (r / 0.62) ** 2 + 0.017, Math.sin(petal * Math.PI / 4) * r]
            }
            bowl.add('rib', bar(at(step / 4), at((step + 1) / 4), 0.012, 0.012), [0, 0, 0])
        }
        for (const r of [0.22, 0.42, 0.625]) bowl.add('rib', torus(r, r > 0.6 ? 0.014 : 0.006, 3, 24), [0, 0.15 * (r / 0.62) ** 2 + 0.016, 0], [Math.PI / 2, 0, 0])
        add.add('steel', torus(0.1, 0.02, 6, 16), [centre[0], centre[1] - 0.02 * up[1], centre[2] - 0.02 * up[2]], [tilt - Math.PI / 2, 0, 0])
        add.add('steel', rod([0, 1.05, 0.03], [0, centre[1] + 0.3 * Math.sin(tilt) - 0.03, centre[2] - 0.3 * Math.cos(tilt)], 0.016, 6), [0, 0, 0])
        // Feed arm from the bowl's lower lip up to the LNB at the focus.
        const focus = [centre[0] + up[0] * 0.66, centre[1] + up[1] * 0.66, centre[2] + up[2] * 0.66]
        const lip = [0, centre[1] - 0.62 * Math.sin(tilt) + 0.15 * up[1], centre[2] + 0.62 * Math.cos(tilt) + 0.15 * up[2]]
        add.add('steel', rod(lip, focus, 0.014, 6), [0, 0, 0])
        add.add('dark', roundedBox(0.09, 0.09, 0.16, 0.02), focus, [tilt - Math.PI / 2, 0, 0])
        add.add('dark', cylinder(0.035, 0.05, 0.07, 12), [focus[0] - up[0] * 0.1, focus[1] - up[1] * 0.1, focus[2] - up[2] * 0.1], [tilt, 0, 0])
        // Coax down the arm and mast, off across the roof.
        add.add('dark', tube([lip, [0, 1.15, 0.12], [0.05, 0.7, 0.07], [0.06, 0.06, 0.04], [-0.5, 0.015, -0.35], [-1.15, 0.015, -0.6]], 0.008, 32, 5), [0, 0, 0])
        return add.build()
    }, [])
    return <Merged name="satellite-dish" parts={parts} materials={materials} position={position} rotation={[0, rotationY, 0]} />
}

// The heavier furniture and plant, built in idle time once this code has
// loaded, ahead of the visit (the units' sizes as the room lays them out).
prebuildWhenIdle([gardenParts, loungerParts, tableParts, () => planterParts(11), crateParts, palletParts, ventParts,
    ...museumPhotoTheme('rooftop').obstacles.slice(1, 3).map(({ size: [width, , depth] }) => () => hvacParts(width, depth, Math.min(width, depth) * 0.38))])
