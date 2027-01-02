import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'
import { museumTouch } from '../../utils/museumLayers'
import { museumWheelchairThrust, museumWheelTurnOffset } from '../../utils/museumWheelchairs'
import { museumGroundHeight } from './museumAvatarDoorway'
import { mergeMuseumPlacedParts } from './museumHallFinish'
import { museumWheelchairFlameMaterial, museumWheelchairMaterials } from './museumWheelchairMaterials'
import { useOneShaderPage, wearOneShader } from './museumOneShader'
import { createMuseumRiderDrive, museumRiderView } from './museumRiderDrive'
import { useWorldFrame } from './useWorldFrame'
import { ARMREST, ARMRESTS, CASTERS, FLAME, FOOTPLATES, FRAME, HANDLES, HANDS, LEGS, NOZZLE_EXIT, NOZZLE_GLOW, PACK_METAL, PACK_PAINTED, PLAIN,
    REAR_WHEEL_AT, REAR_WHEELS, ROCKETS, SEAT, SHOES, SIDES } from './museumWheelchairModel'

// The rider's denim and shoe leather: the gallery's shared finish, in the
// chair's own frame so the weave rides along.
const CLOTHING = applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#4a5a72', roughness: 0.88 }), 'cloth', { local: true })
const SHOE_MATERIAL = applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#5a3b28', roughness: 0.55 }), 'leather', { local: true })

// Beyond this (m) a chair is drawn from its plain copy (museumWheelchairModel),
// and back to the full one a little nearer, so it never flickers between them.
const PLAIN_FROM = 6
// A phone shows a chair smaller, and has less to spare for it.
const PLAIN_FROM_TOUCH = 5
const PLAIN_SLACK = 0.8
const HERE = new THREE.Vector3()

function Wheel({ side, wheelRef, materials }) {
    const wheel = REAR_WHEELS[side]
    return <group position={REAR_WHEEL_AT(side)} rotation={[0, Math.PI / 2, 0]}>
        <group ref={wheelRef}>
            <mesh geometry={wheel.tyre} material={materials.rubber} userData={{ shapes: [wheel.tyre, PLAIN.WHEELS[side].tyre] }} />
            <mesh geometry={wheel.metal} material={materials.metal} userData={{ shapes: [wheel.metal, PLAIN.WHEELS[side].metal] }} />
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
const SPARK = wearOneShader(new THREE.PointsMaterial({ color: '#ffb347', size: 0.05, map: SPARK_DOT, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false, sizeAttenuation: true }), 'museum-sparks')
const SPARKS = 14
const LAYERS = ['haze', 'plume', 'core', 'diamonds']

function MuseumWheelchairRockets({ thrust }) {
    const flames = useRef([])
    const glow = useRef(null)
    const sparks = useRef(null)
    const [flame] = useState(museumWheelchairFlameMaterial)
    const state = useRef({ level: 0, kick: 0, time: 0, flame: null, ages: Float32Array.from({ length: SPARKS * 2 }, (_, i) => i / (SPARKS * 2)) })
    useEffect(() => {
        state.current.flame = flame
        return () => flame.dispose()
    }, [flame])
    useWorldFrame((_, frameDelta) => {
        const delta = Math.min(frameDelta, 0.05)
        const motion = state.current
        const target = thrust?.current ?? 0
        // Out, and everything put away: nothing to do.
        if (!target && motion.out) return
        motion.out = false
        // Lighting up they cough out a long flash of flame, then settle to a steady burn.
        if (motion.level < 0.03 && target > 0.03) motion.kick = 1
        motion.kick = THREE.MathUtils.damp(motion.kick, 0, 4.2, delta)
        motion.level = THREE.MathUtils.damp(motion.level, target, target > motion.level ? 14 : 9, delta)
        if (motion.level < 0.02 && target === 0) {
            motion.level = 0
            motion.out = true
        }
        motion.time += delta
        const level = motion.level
        const lit = level > 0
        if (glow.current) glow.current.visible = lit
        if (motion.flame) {
            motion.flame.uniforms.opacity.value = Math.min(1, level * 1.5 + motion.kick)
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
            const length = (0.26 + 0.52 * level) * flicker * (1 + 1.1 * motion.kick)
            const [haze, plume, core, diamonds] = group.children
            const width = exit * (0.9 + 0.3 * level) * (1 + 0.55 * motion.kick)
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
            const spread = 0.03 + (0.12 + 0.2 * motion.kick) * age
            const seed = i * 12.9898
            position.setXYZ(i, x + Math.sin(seed + age * 9) * spread, y + Math.cos(seed * 1.7 + age * 7) * spread * 0.8 + 0.06 * age,
                z + 0.05 + age * (0.35 + 0.6 * level + 0.7 * motion.kick))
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
const FAR_CHASSIS = { metal: PLAIN.FRAME, upholstery: PLAIN.SEAT, rubber: PLAIN.RUBBER, pack: PLAIN.PACK }
const CHASSIS_SHAPES = Object.fromEntries(CHASSIS.map(([material, geometry]) => [material, { shapes: [geometry, FAR_CHASSIS[material]] }]))

// The same meshes and materials with other shapes in them.
function reshape(object, plain) {
    const { shapes } = object.userData
    if (shapes) object.geometry = shapes[plain ? 1 : 0]
    for (const child of object.children) reshape(child, plain)
}

export function MuseumWheelchairChassis({ leftWheel, rightWheel, thrust = null }) {
    // Painted on first use, then shared by every chair.
    const materials = museumWheelchairMaterials()
    const chassis = useRef(null)
    const plain = useRef(false)
    useWorldFrame(({ camera }) => {
        // (Everybody carries one about, unseen, for when they ride.)
        if (!chassis.current.parent.visible) return
        const { elements } = chassis.current.matrixWorld
        const reach = (museumTouch() ? PLAIN_FROM_TOUCH : PLAIN_FROM) - (plain.current ? PLAIN_SLACK : 0)
        const far = HERE.set(elements[12], elements[13], elements[14]).distanceTo(camera.position) > reach
        if (far === plain.current) return
        plain.current = far
        reshape(chassis.current, far)
    })
    return <group ref={chassis} name="wheelchair-chassis" dispose={null}>
        <MuseumWheelchairRockets thrust={thrust} />
        {CHASSIS.map(([material, geometry]) => <mesh key={material} geometry={geometry} material={materials[material]} userData={CHASSIS_SHAPES[material]} />)}
        {SIDES.map(side => <Wheel key={side} side={side} materials={materials} wheelRef={side < 0 ? leftWheel : rightWheel} />)}
    </group>
}

export function MuseumWheelchairLegs({ trousers = CLOTHING, shoes = SHOE_MATERIAL }) {
    return <group dispose={null}>
        <mesh geometry={LEGS} material={trousers} />
        <mesh geometry={SHOES} material={shoes} />
    </group>
}

// The player's own hands in first person. They rest on the ends of the
// armrests, go down to the push-rims to drive and brake, and hold on tight
// when the rockets light. Looking ahead, the wheels are out of sight below the
// armrests, so the whole stroke is brought up and forward to where it can be
// seen; looking down at the wheels, the hands are on the rims themselves.
const REST = [0.392, 0.93, -0.47]
const RIM = [0.535, 0.45, -0.3]
const RIM_RADIUS = 0.38
const RAISED = [0.475, 0.665, -0.47]
function placeHand(hand, side, stroke, drive, time, raised) {
    const onRim = drive.rim
    const lerp = THREE.MathUtils.lerp
    const radius = lerp(RIM_RADIUS, 0.34, raised) + 0.15 * stroke.off
    const shake = drive.brace * 0.004
    const x = lerp(RIM[0], RAISED[0], raised)
    const y = lerp(RIM[1], RAISED[1], raised)
    const z = lerp(RIM[2], RAISED[2], raised)
    hand.position.set(
        side * lerp(REST[0], x + 0.03 * stroke.off, onRim) + shake * Math.sin(time * 67 + side),
        lerp(REST[1], y + radius * Math.cos(stroke.angle), onRim) + 0.07 * Math.sin(Math.PI * onRim) + shake * Math.sin(time * 83),
        lerp(REST[2] - 0.035 * drive.brace, z - radius * Math.sin(stroke.angle), onRim))
    // Down over the rim as it pushes; flat along the armrest otherwise.
    hand.rotation.set(
        lerp(-0.06 - 0.12 * drive.brace, -0.5 - 0.55 * stroke.angle + 0.35 * stroke.off, onRim),
        side * lerp(0.1, 0.2, onRim), side * lerp(-0.05, -0.35 + 0.25 * stroke.off, onRim))
}

function MuseumWheelchairHands({ drive }) {
    const hands = useRef([])
    useWorldFrame(({ clock, camera }) => {
        // Only while they show: the chair is parked most of the time.
        if (!hands.current[0]?.parent.visible) return
        // How far down the player is looking (the view is turned 'YXZ').
        const raised = 1 - THREE.MathUtils.smoothstep(-camera.rotation.x, 0.3, 0.75)
        for (let index = 0; index < SIDES.length; index += 1) {
            placeHand(hands.current[index], SIDES[index], drive.sides[index].stroke, drive, clock.elapsedTime, raised)
        }
    })
    return SIDES.map((side, index) => <group key={side} ref={element => { hands.current[index] = element }} rotation-order="YXZ">
        <mesh geometry={HANDS[side].glove} material={SHOE_MATERIAL} />
        <mesh geometry={HANDS[side].sleeve} material={CLOTHING} />
    </group>)
}

function MuseumWheelchair({ chair, ride, world, visitorCollidersRef }) {
    const group = useRef(null)
    const leftWheel = useRef(null)
    const rightWheel = useRef(null)
    const rider = useRef(null)
    const thrust = useRef(0)
    const travel = useRef(null)
    // What it stands on here (the hall's carpet is proud of the floor): only how
    // it is drawn, never where it is.
    const ground = useRef(null)
    const [drive] = useState(createMuseumRiderDrive)
    // The player moves a ridden chair after this component's frame. Stand it
    // where it is when the frame is drawn, not a frame behind: at full boost
    // that is a hand's length between the rider's eyes and the armrests.
    useLayoutEffect(() => {
        const holder = group.current
        holder.updateMatrixWorld = function (force) {
            this.position.set(chair.position[0], chair.position[1] + (ground.current ?? 0), chair.position[2])
            this.rotation.y = chair.rotationY
            THREE.Group.prototype.updateMatrixWorld.call(this, force)
        }
        return () => { delete holder.updateMatrixWorld }
    }, [chair])
    useWorldFrame((_, frameDelta) => {
        if (!group.current) return
        // The chair's own speed (it is driven elsewhere) lights the rockets
        // and moves the rider's hands.
        const delta = Math.max(frameDelta, 1e-3)
        const under = museumGroundHeight(world, chair.position[0], chair.position[2])
        ground.current = ground.current === null ? under : THREE.MathUtils.damp(ground.current, under, 11, delta)
        const last = travel.current ??= { x: chair.position[0], z: chair.position[2], yaw: chair.rotationY, speed: 0, turn: 0, acceleration: 0 }
        const dx = (chair.position[0] - last.x) / delta
        const dz = (chair.position[2] - last.z) / delta
        const moved = Math.hypot(dx, dz)
        const speed = moved < 40 ? moved : 0
        const riding = ride.current === chair.id
        thrust.current = riding ? museumWheelchairThrust(speed) : 0
        if (riding) {
            const before = last.speed
            const ahead = speed ? -(dx * Math.sin(chair.rotationY) + dz * Math.cos(chair.rotationY)) : 0
            const turned = Math.atan2(Math.sin(chair.rotationY - last.yaw), Math.cos(chair.rotationY - last.yaw)) / delta
            last.speed = THREE.MathUtils.damp(last.speed, ahead, 12, delta)
            last.turn = THREE.MathUtils.damp(last.turn, THREE.MathUtils.clamp(turned, -6, 6), 10, delta)
            last.acceleration = THREE.MathUtils.damp(last.acceleration, THREE.MathUtils.clamp((last.speed - before) / delta, -14, 14), 9, delta)
            drive.update(Math.min(delta, 0.1), last.speed, last.turn, last.acceleration)
        } else if (last.speed || drive.push) {
            last.speed = last.turn = last.acceleration = 0
            drive.reset()
        }
        last.x = chair.position[0]
        last.z = chair.position[2]
        last.yaw = chair.rotationY
        const turn = museumWheelTurnOffset(chair.turnAngle)
        leftWheel.current.rotation.z = chair.wheelAngle + turn
        rightWheel.current.rotation.z = chair.wheelAngle - turn
        const occupied = ride.current === chair.id
        rider.current.visible = occupied && !museumRiderView.selfShown
        // Knees swing out a touch in a turn.
        rider.current.rotation.z = THREE.MathUtils.clamp(-last.speed * last.turn * 0.003, -0.05, 0.05)
        const visitorColliders = visitorCollidersRef?.current
        const riddenElsewhere = visitorColliders?.world === world && visitorColliders?.riddenChairIds?.has(chair.id)
        group.current.visible = occupied || !riddenElsewhere
    })
    return <group ref={group} name={chair.id} position={chair.position} rotation={[0, chair.rotationY, 0]} dispose={null}>
        <MuseumWheelchairChassis leftWheel={leftWheel} rightWheel={rightWheel} thrust={thrust} />
        {/* Armrests and hands frame the level view; legs and footrests are visible below. */}
        <group ref={rider} visible={false}>
            <MuseumWheelchairLegs />
            <MuseumWheelchairHands drive={drive} />
        </group>
    </group>
}

export default function MuseumWheelchairs({ chairs, ride, world, visitorCollidersRef }) {
    useOneShaderPage()
    return chairs.map(chair => <MuseumWheelchair key={chair.id} chair={chair} ride={ride} world={world}
        visitorCollidersRef={visitorCollidersRef} />)
}
