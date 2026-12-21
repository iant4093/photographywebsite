import { useEffect, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'
import { museumWheelchairThrust, museumWheelTurnOffset } from '../../utils/museumWheelchairs'
import { mergeMuseumPlacedParts } from './museumHallFinish'
import { museumWheelchairFlameMaterial, museumWheelchairMaterials } from './museumWheelchairMaterials'
import { ARMREST, ARMRESTS, CASTERS, FLAME, FOOTPLATES, FRAME, HANDLES, LEGS, NOZZLE_EXIT, NOZZLE_GLOW, PACK_METAL, PACK_PAINTED,
    REAR_WHEEL_AT, REAR_WHEELS, ROCKETS, SEAT, SHOES, SIDES } from './museumWheelchairModel'

// The rider's denim and shoe leather: the gallery's shared finish, in the
// chair's own frame so the weave rides along.
const CLOTHING = applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#4a5a72', roughness: 0.88 }), 'cloth', { local: true })
const SHOE_MATERIAL = applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#5a3b28', roughness: 0.55 }), 'leather', { local: true })

function Wheel({ side, wheelRef, materials }) {
    const wheel = REAR_WHEELS[side]
    return <group position={REAR_WHEEL_AT(side)} rotation={[0, Math.PI / 2, 0]}>
        <group ref={wheelRef}>
            <mesh geometry={wheel.tyre} material={materials.rubber} />
            <mesh geometry={wheel.metal} material={materials.metal} />
        </group>
    </group>
}

// Boost rockets: a twin-booster pack behind the seat back. It lights only
// while the chair runs faster than its normal top speed. Unlit additive
// flames, nozzle glow and sparks keep the scene's light count (and so its
// shaders) unchanged; one flame material per chair follows its thrust.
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
const SPARK = new THREE.PointsMaterial({ color: '#ffb347', size: 0.05, map: SPARK_DOT, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true })
const SPARKS = 14
const LAYERS = ['haze', 'plume', 'core', 'diamonds']

function MuseumWheelchairRockets({ thrust }) {
    const flames = useRef([])
    const glow = useRef(null)
    const sparks = useRef(null)
    const [flame] = useState(museumWheelchairFlameMaterial)
    const state = useRef({ level: 0, time: 0, flame: null, ages: Float32Array.from({ length: SPARKS * 2 }, (_, i) => i / (SPARKS * 2)) })
    useEffect(() => {
        state.current.flame = flame
        return () => flame.dispose()
    }, [flame])
    useFrame((_, frameDelta) => {
        const delta = Math.min(frameDelta, 0.05)
        const motion = state.current
        const target = thrust?.current ?? 0
        motion.level = THREE.MathUtils.damp(motion.level, target, target > motion.level ? 14 : 9, delta)
        if (motion.level < 0.02 && target === 0) motion.level = 0
        motion.time += delta
        const level = motion.level
        const lit = level > 0
        if (glow.current) glow.current.visible = lit
        if (motion.flame) {
            motion.flame.uniforms.opacity.value = Math.min(1, level * 1.5)
            motion.flame.uniforms.time.value = motion.time % 100
        }
        const exit = NOZZLE_EXIT.radius
        flames.current.forEach((group, index) => {
            if (!group) return
            group.visible = lit
            if (!lit) return
            const t = motion.time * 31 + index * 2.1
            const flicker = 0.84 + 0.09 * Math.sin(t) + 0.07 * Math.sin(t * 2.7 + 1.3)
            const shimmer = 1 + 0.06 * Math.sin(t * 1.9 + 0.7) + 0.04 * Math.sin(t * 4.3)
            const length = (0.26 + 0.52 * level) * flicker
            const [haze, plume, core, diamonds] = group.children
            const width = exit * (0.9 + 0.3 * level)
            haze.scale.set(width * shimmer, width * (2 - shimmer), length * 1.2)
            plume.scale.set(width, width, length)
            core.scale.set(width * 0.8, width * 0.8, length * (0.42 + 0.06 * Math.sin(t * 1.3)))
            diamonds.scale.set(width * 0.75, width * 0.75, length * (0.95 + 0.05 * Math.sin(t * 3.1)))
        })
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
            const spread = 0.03 + 0.12 * age
            const seed = i * 12.9898
            position.setXYZ(i, x + Math.sin(seed + age * 9) * spread, y + Math.cos(seed * 1.7 + age * 7) * spread * 0.8 + 0.06 * age,
                z + 0.05 + age * (0.35 + 0.6 * level))
        }
        position.needsUpdate = true
        SPARK.opacity = Math.min(1, level * 1.2)
    })
    return <group>
        <mesh ref={glow} name="rocket-glow" geometry={NOZZLE_GLOW} material={flame} visible={false} renderOrder={2} />
        {ROCKETS.map((position, index) => <group key={index} ref={element => { flames.current[index] = element }}
            name="rocket-flame" position={position} visible={false}>
            {LAYERS.map((layer, order) => <mesh key={layer} geometry={FLAME[layer]} material={flame} renderOrder={2 + order} />)}
        </group>)}
        <points ref={sparks} material={SPARK} visible={false} frustumCulled={false}>
            <bufferGeometry>
                <bufferAttribute attach="attributes-position" args={[new Float32Array(SPARKS * 2 * 3), 3]} />
            </bufferGeometry>
        </points>
    </group>
}

// Everything that never moves relative to the chair, one draw per material:
// the casters swivel with the chassis but do not roll.
const CHASSIS = [
    ['metal', [[FRAME], [PACK_METAL], ...CASTERS('metal')]],
    ['upholstery', [[SEAT], ...ARMRESTS.map(position => [ARMREST, position])]],
    ['rubber', [[HANDLES], [FOOTPLATES], ...CASTERS('tyre')]],
    ['pack', [[PACK_PAINTED]]],
].map(([material, parts]) => [material, mergeMuseumPlacedParts(parts)])

export function MuseumWheelchairChassis({ leftWheel, rightWheel, thrust = null }) {
    // Painted on first use, then shared by every chair.
    const materials = museumWheelchairMaterials()
    return <group dispose={null}>
        <MuseumWheelchairRockets thrust={thrust} />
        {CHASSIS.map(([material, geometry]) => <mesh key={material} geometry={geometry} material={materials[material]} />)}
        {SIDES.map(side => <Wheel key={side} side={side} materials={materials} wheelRef={side < 0 ? leftWheel : rightWheel} />)}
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
