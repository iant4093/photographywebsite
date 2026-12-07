import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { MUSEUM_CAT, museumCatAt, museumCatRoute, museumCatSchedule } from '../../utils/museumCat'
import { registerMuseumProp } from '../../utils/museumProps'
import { playMuseumSound } from './museumSound'

// The gallery cat: a tuxedo cat that walks the hall on its own schedule
// (museumCat.js), sits, washes and naps, watches visitors who come close,
// steps out of their way, and purrs when petted. Built from a few dozen
// small shapes sharing four materials; no lights, no textures but its shadow.

const POSES = {
    walk: { pitch: 0, low: 0, rear: 0, head: 0.08, tail: 1, eyes: 1, groom: 0 },
    sit: { pitch: -0.62, low: 0, rear: 1, head: -0.12, tail: 0, eyes: 1, groom: 0 },
    groom: { pitch: -0.62, low: 0, rear: 1, head: 0.5, tail: 0, eyes: 0.35, groom: 1 },
    loaf: { pitch: 0, low: 1, rear: 0, head: 0.3, tail: -0.2, eyes: 0.08, groom: 0 },
    petted: { pitch: -0.62, low: 0, rear: 1, head: -0.25, tail: 0.4, eyes: 0.15, groom: 0 },
}
const KEYS = Object.keys(POSES.walk)
const TAIL_SEGMENTS = 7
const PET_SECONDS = 5

function shadowTexture() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, 'rgba(0,0,0,0.75)')
    gradient.addColorStop(0.6, 'rgba(0,0,0,0.3)')
    gradient.addColorStop(1, 'rgba(0,0,0,0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 64, 64)
    return new THREE.CanvasTexture(canvas)
}

function heartTexture() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')
    context.fillStyle = '#ff8fa3'
    context.beginPath()
    context.moveTo(32, 54)
    context.bezierCurveTo(4, 34, 8, 8, 32, 20)
    context.bezierCurveTo(56, 8, 60, 34, 32, 54)
    context.fill()
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    return texture
}

function useCatKit() {
    const kit = useMemo(() => ({
        fur: new THREE.MeshStandardMaterial({ color: '#3a342e', roughness: 0.72 }),
        white: new THREE.MeshStandardMaterial({ color: '#ece4d6', roughness: 0.85 }),
        pink: new THREE.MeshStandardMaterial({ color: '#c98a84', roughness: 0.7 }),
        eye: new THREE.MeshStandardMaterial({ color: '#c8c055', roughness: 0.25, emissive: '#3a3610', emissiveIntensity: 0.6 }),
        sphere: new THREE.SphereGeometry(1, 18, 12),
        leg: new THREE.CylinderGeometry(0.021, 0.019, 0.2, 8).translate(0, -0.1, 0),
        ear: new THREE.ConeGeometry(0.034, 0.065, 4),
        tail: new THREE.CylinderGeometry(0.019, 0.02, 0.062, 8).rotateX(Math.PI / 2).translate(0, 0, -0.031),
        shadow: shadowTexture(),
        heart: heartTexture(),
    }), [])
    useEffect(() => () => {
        for (const value of Object.values(kit)) value.dispose?.()
    }, [kit])
    return kit
}

function Ball({ kit, material, position, scale, ...props }) {
    return <mesh geometry={kit.sphere} material={kit[material]} position={position} scale={scale} {...props} />
}

function Leg({ kit, side, front, onRef }) {
    return (
        <group ref={group => onRef((front ? 0 : 2) + (side > 0 ? 1 : 0), group)}
            position={front ? [side * 0.055, -0.03, 0.31] : [side * 0.062, -0.02, 0.02]}>
            <mesh geometry={kit.leg} material={kit.fur} />
            <Ball kit={kit} material="white" position={[0, -0.2, 0.012]} scale={[0.026, 0.017, 0.034]} />
        </group>
    )
}

export default function MuseumCat({ layout, active, visitor }) {
    const kit = useCatKit()
    const schedule = useMemo(() => museumCatSchedule(museumCatRoute(layout)), [layout])
    const root = useRef(null)
    const body = useRef(null)
    const head = useRef(null)
    const eyes = useRef([])
    const legs = useRef([])
    const tail = useRef([])
    const tailRoot = useRef(null)
    const shadow = useRef(null)
    const hearts = useRef([])
    // `hold`: the cat's own clock is wall time, held back while it is petted.
    const state = useRef({
        pose: { ...POSES.walk }, heading: 0, offsetX: 0, offsetZ: 0, phase: 0, hold: 0,
        petted: 0, lastMeow: -Infinity, near: false, look: 0, hearts: [],
    })
    const live = useRef({ position: [0, 0.3, 0] })
    const setLeg = (index, group) => { legs.current[index] = group }
    const setTail = (index, group) => { tail.current[index] = group }

    useEffect(() => {
        if (!active) return undefined
        const spot = live.current.position
        return registerMuseumProp({
            id: 'prop:gallery-cat',
            scope: layout,
            position: spot,
            radius: 0.35,
            label: 'Pet the cat',
            use: () => {
                const cat = state.current
                if (cat.petted > 1.5) return
                cat.petted = PET_SECONDS
                playMuseumSound('purr', { at: spot })
                if (Math.random() < 0.35) window.setTimeout(() => playMuseumSound('meow', { at: spot }), 900)
                cat.hearts = [0, 0.35, 0.7].map((delay, index) => ({ age: -delay, side: (index - 1) * 0.08 }))
            },
        })
    }, [active, layout])

    useFrame((frame, frameDelta) => {
        if (!active || !root.current) return
        const delta = Math.min(frameDelta, 0.05)
        const cat = state.current
        if (cat.petted > 0) {
            cat.petted = Math.max(0, cat.petted - delta)
            cat.hold += delta
        }
        const where = museumCatAt(schedule, Date.now() / 1000 - cat.hold)
        const camera = visitor?.current ?? frame.camera
        const toX = camera.position.x - (where.x + cat.offsetX)
        const toZ = camera.position.z - (where.z + cat.offsetZ)
        const distance = Math.hypot(toX, toZ)
        // Step aside from a visitor in the way; drift back afterwards.
        let aimX = 0
        let aimZ = 0
        if (distance < 0.95 && !cat.petted) {
            const push = (0.95 - distance) / Math.max(distance, 0.05)
            aimX = -toX * push
            aimZ = -toZ * push
        }
        const ease = 1 - Math.exp(-delta * 3)
        cat.offsetX += (THREE.MathUtils.clamp(aimX, -0.7, 0.7) - cat.offsetX) * ease
        cat.offsetZ += (THREE.MathUtils.clamp(aimZ, -0.7, 0.7) - cat.offsetZ) * ease
        const x = where.x + cat.offsetX
        const z = where.z + cat.offsetZ

        // Say hello, now and then, to someone who walks up.
        const near = distance < 1.7
        if (near && !cat.near && frame.clock.elapsedTime - cat.lastMeow > 40 && Math.random() < 0.4) {
            cat.lastMeow = frame.clock.elapsedTime
            playMuseumSound('meow', { at: [x, 0.3, z] })
        }
        cat.near = near

        const target = POSES[cat.petted ? 'petted' : where.pose]
        const blend = 1 - Math.exp(-delta * 4)
        for (const key of KEYS) cat.pose[key] += (target[key] - cat.pose[key]) * blend
        const pose = cat.pose
        const turn = Math.atan2(Math.sin(where.heading - cat.heading), Math.cos(where.heading - cat.heading))
        cat.heading += turn * (1 - Math.exp(-delta * 5))
        if (where.moving && !cat.petted) cat.phase += delta * MUSEUM_CAT.speed * 15
        const walking = 1 - Math.min(1, pose.rear + pose.low)
        const time = frame.clock.elapsedTime

        root.current.position.set(x, 0, z)
        root.current.rotation.y = cat.heading
        const spot = live.current.position
        spot[0] = x
        spot[1] = 0.28 - pose.low * 0.1
        spot[2] = z

        const breathe = 1 + Math.sin(time * (pose.low > 0.5 ? 1.6 : 2.6)) * 0.018
        body.current.position.y = 0.2 - pose.low * 0.105 + Math.abs(Math.sin(cat.phase)) * 0.008 * walking
        body.current.rotation.x = pose.pitch
        body.current.scale.set(breathe, breathe, 1)

        // Legs: diagonal pairs swing when walking; tuck under when sitting
        // or lying down.
        const swing = Math.sin(cat.phase) * 0.5 * walking
        legs.current.forEach((leg, index) => {
            if (!leg) return
            const front = index < 2
            const pair = index === 0 || index === 3 ? 1 : -1
            if (front) {
                leg.rotation.x = swing * pair - pose.pitch - pose.low * 1.35
            } else {
                leg.rotation.x = swing * pair - pose.rear * 1.15 - pose.low * 1.45
            }
            leg.scale.y = 1 - pose.low * 0.35 - (front ? 0 : pose.rear * 0.3)
        })

        // Head: watches a visitor close by while resting; washes when grooming.
        const resting = !where.moving || cat.petted
        const local = Math.atan2(toX, toZ) - cat.heading
        const lookTarget = resting && distance < 2.6 && pose.low < 0.5
            ? THREE.MathUtils.clamp(Math.atan2(Math.sin(local), Math.cos(local)), -1, 1) : 0
        cat.look += (lookTarget - cat.look) * (1 - Math.exp(-delta * 3))
        const wash = pose.groom * Math.sin(time * 5) * 0.18
        head.current.rotation.set(pose.head - pose.pitch * 0.85 + wash, cat.look + pose.groom * 0.35, pose.groom * 0.25)
        const blink = (time % 4.3) < 0.12 ? 0.1 : 1
        for (const eye of eyes.current) if (eye) eye.scale.y = 0.014 * Math.max(0.08, pose.eyes * blink)

        // Tail: up and swaying when walking, wrapped round on the floor at rest.
        tailRoot.current.rotation.x = -pose.pitch * 0.9 - 0.25 * pose.tail
        tail.current.forEach((segment, index) => {
            if (!segment) return
            const k = index / TAIL_SEGMENTS
            const sway = Math.sin(time * (cat.petted ? 1.4 : 2.2) - index * 0.6) * (0.12 + 0.12 * k)
            segment.rotation.x = -0.32 * pose.tail * (1 - k * 0.4) + (1 - Math.max(0, pose.tail)) * 0.06
            segment.rotation.y = sway * (0.5 + walking) + (1 - Math.max(0, pose.tail)) * 0.26
        })

        shadow.current.scale.set(0.42 + pose.low * 0.08, 0.7 - pose.rear * 0.12, 1)

        // Hearts rise and fade after a pet.
        hearts.current.forEach((sprite, index) => {
            const heart = cat.hearts[index]
            if (!sprite) return
            if (!heart) {
                sprite.visible = false
                return
            }
            heart.age += delta
            const t = heart.age / 1.6
            sprite.visible = heart.age > 0 && t < 1
            if (!sprite.visible) return
            sprite.position.set(x + heart.side, 0.5 + t * 0.45, z)
            sprite.material.opacity = Math.sin(Math.PI * t)
            sprite.scale.setScalar(0.1 + t * 0.05)
        })
        if (cat.hearts.length && cat.hearts.every(heart => heart.age > 1.6)) cat.hearts = []
    })

    if (!active) return null
    return (
        <>
            <group ref={root} name="museum-cat" scale={1.15}>
                <mesh ref={shadow} rotation-x={-Math.PI / 2} position={[0, 0.004, 0.02]} renderOrder={1}>
                    <planeGeometry args={[1, 1]} />
                    <meshBasicMaterial map={kit.shadow} transparent depthWrite={false} opacity={0.5} />
                </mesh>
                {/* Pivot at the hips, so sitting tips the front up. */}
                <group ref={body} position={[0, 0.2, -0.16]}>
                    <Ball kit={kit} material="fur" position={[0, 0.02, 0.15]} scale={[0.115, 0.11, 0.235]} />
                    <Ball kit={kit} material="fur" position={[0, 0.0, 0.0]} scale={[0.1, 0.1, 0.1]} />
                    <Ball kit={kit} material="white" position={[0, -0.005, 0.33]} scale={[0.075, 0.085, 0.07]} />
                    <group ref={head} position={[0, 0.11, 0.37]}>
                        <Ball kit={kit} material="fur" scale={[0.088, 0.078, 0.082]} />
                        <Ball kit={kit} material="white" position={[0, -0.032, 0.058]} scale={[0.05, 0.034, 0.04]} />
                        <Ball kit={kit} material="pink" position={[0, -0.014, 0.094]} scale={[0.011, 0.008, 0.008]} />
                        {[-1, 1].map(side => (
                            <group key={side} position={[side * 0.047, 0.062, -0.008]} rotation={[0, 0, -side * 0.28]}>
                                <mesh geometry={kit.ear} material={kit.fur} rotation={[0, Math.PI / 4, 0]} />
                                <mesh geometry={kit.ear} material={kit.pink} position={[0, -0.006, 0.006]} scale={0.6} rotation={[0, Math.PI / 4, 0]} />
                            </group>
                        ))}
                        {[-1, 1].map((side, index) => (
                            <mesh key={side} ref={eye => { eyes.current[index] = eye }} geometry={kit.sphere} material={kit.eye}
                                position={[side * 0.034, 0.012, 0.066]} scale={[0.0135, 0.014, 0.008]} />
                        ))}
                    </group>
                    {[-1, 1].map(side => <Leg key={`f${side}`} kit={kit} side={side} front onRef={setLeg} />)}
                    {[-1, 1].map(side => <Leg key={`r${side}`} kit={kit} side={side} onRef={setLeg} />)}
                    <Ball kit={kit} material="fur" position={[-0.07, -0.01, 0.02]} scale={[0.045, 0.075, 0.085]} />
                    <Ball kit={kit} material="fur" position={[0.07, -0.01, 0.02]} scale={[0.045, 0.075, 0.085]} />
                    <group ref={tailRoot} position={[0, 0.05, -0.08]}>
                        <TailChain kit={kit} onRef={setTail} index={0} />
                    </group>
                </group>
            </group>
            {[0, 1, 2].map(index => (
                <sprite key={index} ref={sprite => { hearts.current[index] = sprite }} visible={false} renderOrder={25}>
                    <spriteMaterial map={kit.heart} transparent depthWrite={false} toneMapped={false} />
                </sprite>
            ))}
        </>
    )
}

// Each tail segment hangs off the end of the one before.
function TailChain({ kit, onRef, index }) {
    if (index >= TAIL_SEGMENTS) return null
    const tip = index === TAIL_SEGMENTS - 1
    return (
        <group ref={segment => onRef(index, segment)} position={[0, 0, index ? -0.058 : 0]}>
            <mesh geometry={kit.tail} material={tip ? kit.white : kit.fur} scale={[1 - index * 0.07, 1 - index * 0.07, 1]} />
            <TailChain kit={kit} onRef={onRef} index={index + 1} />
        </group>
    )
}
