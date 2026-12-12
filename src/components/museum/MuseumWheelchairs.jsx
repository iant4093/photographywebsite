import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MUSEUM_WHEELCHAIR_ARMREST, museumWheelchairThrust, museumWheelTurnOffset } from '../../utils/museumWheelchairs'
import { mergeMuseumPlacedParts } from './museumHallFinish'

const UPHOLSTERY = new THREE.MeshStandardMaterial({ color: '#263b43', roughness: 0.75 })
const METAL = new THREE.MeshStandardMaterial({ color: '#b4c2c6', metalness: 0.7, roughness: 0.3 })
const RUBBER = new THREE.MeshStandardMaterial({ color: '#171c20', roughness: 0.85 })
const CLOTHING = new THREE.MeshStandardMaterial({ color: '#54585b', roughness: 0.85 })
const SHOE_MATERIAL = new THREE.MeshStandardMaterial({ color: '#252a2b', roughness: 0.85 })

function boxes(parts) {
    const pieces = parts.map(([position, size]) => new THREE.BoxGeometry(...size).translate(...position))
    const geometry = mergeGeometries(pieces)
    pieces.forEach(piece => piece.dispose())
    return geometry
}

const SIDES = [-1, 1]
// Shared, merged geometry keeps the detailed chairs inexpensive to render.
const SEAT = boxes([
    [[0, 0.55, 0], [0.7, 0.11, 0.65]],
    [[0, 0.91, 0.3], [0.7, 0.64, 0.1]],
])
const { x: armrestX, y: armrestY, z: armrestZ,
    width: armrestWidth, height: armrestHeight, depth: armrestDepth } = MUSEUM_WHEELCHAIR_ARMREST
const ARMREST = new RoundedBoxGeometry(armrestWidth, armrestHeight, armrestDepth, 2, 0.017)
const FRAME = boxes([
    [[0, 0.34, 0], [0.86, 0.045, 0.05]],
    ...SIDES.flatMap(side => [
        [[side * 0.39, 0.6, -0.25], [0.035, 0.48, 0.035]],
        [[side * 0.38, 0.86, 0.316], [0.038, 0.61, 0.05]],
        [[side * 0.33, 0.35, -0.36], [0.04, 0.4, 0.045]],
        [[side * 0.22, 0.17, -0.59], [0.29, 0.035, 0.27]],
    ]),
])
// Place the grips outside the back panel so their sides never share its edge.
const HANDLES = boxes(SIDES.map(side => [[side * 0.38, 1.12, 0.434], [0.054, 0.05, 0.19]]))
const LEGS = boxes(SIDES.flatMap(side => [
    [[side * 0.17, 0.65, -0.18], [0.23, 0.17, 0.54]],
    [[side * 0.17, 0.43, -0.42], [0.18, 0.42, 0.17]],
]))
const SHOES = boxes(SIDES.map(side => [[side * 0.17, 0.25, -0.57], [0.2, 0.12, 0.29]]))
function wheelGeometry(radius) {
    const pieces = [
        new THREE.TorusGeometry(radius - 0.09, 0.014, 6, 24),
        new THREE.SphereGeometry(0.045, 8, 8),
        ...[0, Math.PI / 3, Math.PI * 2 / 3].map(angle =>
            new THREE.BoxGeometry(radius * 1.8, 0.012, 0.016).rotateZ(angle)),
    ]
    const metal = mergeGeometries(pieces)
    pieces.forEach(piece => piece.dispose())
    return { metal, tire: new THREE.TorusGeometry(radius - 0.035, 0.035, 8, 24) }
}
const REAR_WHEEL = wheelGeometry(0.36)
const CASTER = wheelGeometry(0.115)

function Wheel({ x, wheelRef }) {
    return <group position={[x, 0.36, 0.14]} rotation={[0, Math.PI / 2, 0]}>
        <group ref={wheelRef}>
            <mesh geometry={REAR_WHEEL.tire} material={RUBBER} />
            <mesh geometry={REAR_WHEEL.metal} material={METAL} />
        </group>
    </group>
}

// Boost rockets: two thrusters behind the seat back. They light only while
// the chair runs faster than its normal top speed. Unlit additive flames and
// sparks keep the scene's light count (and so its shaders) unchanged.
const ROCKET_BODY = new THREE.MeshStandardMaterial({ color: '#c23b2a', metalness: 0.45, roughness: 0.35 })
const ROCKET_TRIM = new THREE.MeshStandardMaterial({ color: '#2b2f33', metalness: 0.8, roughness: 0.3 })
const flame = color => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false, fog: false })
const FLAME_OUTER = flame('#ff6a14')
const FLAME_INNER = flame('#ffe7a3')
const SPARK_DOT = (() => {
    const size = 32
    const pixels = new Uint8Array(size * size * 4)
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
        const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2)
        const glow = Math.max(0, 1 - r) ** 1.6
        pixels.set([255, 255, 255, Math.round(255 * glow)], (y * size + x) * 4)
    }
    const texture = new THREE.DataTexture(pixels, size, size)
    texture.needsUpdate = true
    return texture
})()
const SPARK = new THREE.PointsMaterial({ color: '#ffb347', size: 0.06, map: SPARK_DOT, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true })
// Along +z (behind the chair): canister, fins, nozzle; flames grow from z = 0.
const ROCKET_CANISTER = new THREE.CylinderGeometry(0.055, 0.055, 0.34, 14).rotateX(Math.PI / 2)
const ROCKET_NOSE = new THREE.ConeGeometry(0.055, 0.11, 14).rotateX(-Math.PI / 2).translate(0, 0, -0.225)
const ROCKET_NOZZLE = new THREE.CylinderGeometry(0.04, 0.062, 0.07, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.2)
const ROCKET_FINS = boxes([0, Math.PI / 2, Math.PI, Math.PI * 1.5].map(angle =>
    [[Math.cos(angle) * 0.07, Math.sin(angle) * 0.07, 0.11], [Math.abs(Math.cos(angle)) * 0.03 + 0.008, Math.abs(Math.sin(angle)) * 0.03 + 0.008, 0.1]]))
const FLAME_CONE = new THREE.ConeGeometry(1, 1, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5)
// Set in far enough that the nozzles stay inside the chair's collision box
// (half depth 0.725 m), so nothing standing beside a parked chair meets them.
const ROCKETS = [[-0.22, 0.66, 0.47], [0.22, 0.66, 0.47]]
const SPARKS = 14

function MuseumWheelchairRockets({ thrust }) {
    const flames = useRef([])
    const sparks = useRef(null)
    const state = useRef({ level: 0, time: 0, ages: Float32Array.from({ length: SPARKS * 2 }, (_, i) => i / (SPARKS * 2)) })
    useFrame((_, frameDelta) => {
        const delta = Math.min(frameDelta, 0.05)
        const motion = state.current
        const target = thrust?.current ?? 0
        motion.level = THREE.MathUtils.damp(motion.level, target, target > motion.level ? 14 : 9, delta)
        if (motion.level < 0.02 && target === 0) motion.level = 0
        motion.time += delta
        const level = motion.level
        flames.current.forEach((group, index) => {
            if (!group) return
            group.visible = level > 0
            if (!group.visible) return
            const t = motion.time * 31 + index * 2.1
            const flicker = 0.82 + 0.1 * Math.sin(t) + 0.08 * Math.sin(t * 2.7 + 1.3)
            const length = (0.22 + 0.5 * level) * flicker
            group.children[0].scale.set(0.05 * (0.7 + 0.3 * level), 0.05 * (0.7 + 0.3 * level), length)
            group.children[1].scale.set(0.028, 0.028, length * 0.55)
        })
        FLAME_OUTER.opacity = 0.85
        FLAME_INNER.opacity = 0.95
        const points = sparks.current
        if (!points) return
        points.visible = level > 0.05
        if (!points.visible) return
        const position = points.geometry.attributes.position
        for (let i = 0; i < SPARKS * 2; i += 1) {
            motion.ages[i] += delta * (1.6 + 0.9 * ((i * 7) % 5) / 5)
            if (motion.ages[i] >= 1) motion.ages[i] -= 1
            const age = motion.ages[i]
            const [x, y, z] = ROCKETS[i % 2]
            const spread = 0.05 + 0.12 * age
            const seed = i * 12.9898
            position.setXYZ(i, x + Math.sin(seed + age * 9) * spread, y + Math.cos(seed * 1.7 + age * 7) * spread * 0.8 + 0.06 * age,
                z + 0.24 + age * (0.35 + 0.6 * level))
        }
        position.needsUpdate = true
        SPARK.opacity = Math.min(1, level * 1.2)
    })
    return <group>
        {ROCKETS.map(([x, y, z], index) => <group key={index} position={[x, y, z]}>
            <group ref={element => { flames.current[index] = element }} name="rocket-flame" position={[0, 0, 0.235]} visible={false}>
                <mesh geometry={FLAME_CONE} material={FLAME_OUTER} renderOrder={2} />
                <mesh geometry={FLAME_CONE} material={FLAME_INNER} renderOrder={3} />
            </group>
        </group>)}
        <points ref={sparks} material={SPARK} visible={false} frustumCulled={false}>
            <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[new Float32Array(SPARKS * 2 * 3), 3]} />
            </bufferGeometry>
        </points>
    </group>
}

// Rocket mounts tie the canisters to the back posts.
const ROCKET_MOUNTS = boxes(SIDES.map(side => [[side * 0.3, 0.66, 0.43], [0.16, 0.03, 0.04]]))
// Everything that never moves relative to the chair, one draw per material:
// the casters swivel with the chassis but do not roll.
const turned = [0, Math.PI / 2, 0]
const casters = part => SIDES.map(side => [CASTER[part], [side * 0.36, 0.115, -0.49], undefined, turned])
const rockets = (...geometries) => ROCKETS.flatMap(position => geometries.map(geometry => [geometry, position]))
const CHASSIS = [
    [METAL, [[ROCKET_MOUNTS], [FRAME], ...casters('metal')]],
    [UPHOLSTERY, [[SEAT], ...SIDES.map(side => [ARMREST, [side * armrestX, armrestY, armrestZ]])]],
    [RUBBER, [[HANDLES], ...casters('tire')]],
    [ROCKET_BODY, rockets(ROCKET_CANISTER, ROCKET_NOSE)],
    [ROCKET_TRIM, rockets(ROCKET_FINS, ROCKET_NOZZLE)],
].map(([material, parts]) => [material, mergeMuseumPlacedParts(parts)])

export function MuseumWheelchairChassis({ leftWheel, rightWheel, thrust = null }) {
    return <group dispose={null}>
        <MuseumWheelchairRockets thrust={thrust} />
        {CHASSIS.map(([material, geometry]) => <mesh key={material.uuid} geometry={geometry} material={material} />)}
        {SIDES.map(side => <Wheel key={side} x={side * 0.51} wheelRef={side < 0 ? leftWheel : rightWheel} />)}
    </group>
}

export function MuseumWheelchairLegs({ trousers = CLOTHING, shoes = SHOE_MATERIAL }) {
    return <group dispose={null}>
        <mesh geometry={LEGS} material={trousers} />
        <mesh geometry={SHOES} material={shoes} />
    </group>
}

function MuseumWheelchair({ chair, ride, world, visitorCollidersRef }) {
    const group = useRef(null)
    const leftWheel = useRef(null)
    const rightWheel = useRef(null)
    const rider = useRef(null)
    const thrust = useRef(0)
    const travel = useRef(null)
    useFrame((_, frameDelta) => {
        if (!group.current) return
        // The chair's own speed (it is driven elsewhere) lights the rockets.
        const last = travel.current
        const delta = Math.max(frameDelta, 1e-3)
        const speed = last ? Math.hypot(chair.position[0] - last[0], chair.position[2] - last[1]) / delta : 0
        travel.current = [chair.position[0], chair.position[2]]
        thrust.current = ride.current === chair.id && speed < 40 ? museumWheelchairThrust(speed) : 0
        group.current.position.set(...chair.position)
        group.current.rotation.y = chair.rotationY
        const turn = museumWheelTurnOffset(chair.turnAngle)
        leftWheel.current.rotation.z = chair.wheelAngle + turn
        rightWheel.current.rotation.z = chair.wheelAngle - turn
        const occupied = ride.current === chair.id
        rider.current.visible = occupied
        const visitorColliders = visitorCollidersRef?.current
        const riddenElsewhere = visitorColliders?.world === world && visitorColliders?.riddenChairIds?.has(chair.id)
        group.current.visible = occupied || !riddenElsewhere
    })
    return <group ref={group} name={chair.id} position={chair.position} rotation={[0, chair.rotationY, 0]} dispose={null}>
        <MuseumWheelchairChassis leftWheel={leftWheel} rightWheel={rightWheel} thrust={thrust} />
        {/* Armrests frame the level view; legs and footrests are visible below. */}
        <group ref={rider} visible={false}>
            <MuseumWheelchairLegs />
        </group>
    </group>
}

export default function MuseumWheelchairs({ chairs, ride, world, visitorCollidersRef }) {
    return chairs.map(chair => <MuseumWheelchair key={chair.id} chair={chair} ride={ride} world={world}
        visitorCollidersRef={visitorCollidersRef} />)
}
