import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MUSEUM_CAT, museumCatAt, museumCatRoute, museumCatSchedule } from '../../utils/museumCat'
import { registerMuseumProp, relayMuseumProp } from '../../utils/museumProps'
import { playMuseumSound } from './museumSound'

// The gallery cat: a tuxedo cat that walks the hall on its own schedule
// (museumCat.js), sits, washes and naps, watches visitors who come close,
// steps out of their way, and purrs when petted. A smooth lathed body and a
// shaped head painted with vertex colours (white bib, blaze and socks), big
// eyes with a glint, ears, whiskers and a jointed tail: a few dozen small
// meshes sharing a handful of materials; no lights, no textures but its
// shadow.

const POSES = {
    walk: { pitch: 0, low: 0, rear: 0, head: 0.08, tail: 1, curl: 0, eyes: 1, groom: 0 },
    sit: { pitch: -0.62, low: 0, rear: 1, head: -0.12, tail: 0, curl: 1, eyes: 1, groom: 0 },
    groom: { pitch: -0.62, low: 0, rear: 1, head: 0.5, tail: 0, curl: 1, eyes: 0.35, groom: 1 },
    loaf: { pitch: 0, low: 1, rear: 0, head: 0.06, tail: 0, curl: 1, eyes: 0.08, groom: 0 },
    petted: { pitch: -0.62, low: 0, rear: 1, head: -0.25, tail: 0.25, curl: 0.75, eyes: 0.15, groom: 0 },
}
const KEYS = Object.keys(POSES.walk)
const TAIL_SEGMENTS = 7
const TAIL_STEP = 0.054
const LEG_LENGTH = 0.2
const PET_SECONDS = 5
// Extra clock speed after a pet: back on the shared schedule in about 8 s.
const CATCH_UP = 0.6
const FUR = new THREE.Color('#3a342e')
const WHITE = new THREE.Color('#ece4d6')

const smooth = (edge0, edge1, x) => {
    const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1)
    return t * t * (3 - 2 * t)
}

// Fur colour per vertex: `whiteness(x, y, z)` is 0 for black fur, 1 for white.
function paint(geometry, whiteness) {
    const position = geometry.attributes.position
    const colors = new Float32Array(position.count * 3)
    const color = new THREE.Color()
    for (let index = 0; index < position.count; index += 1) {
        const amount = whiteness(position.getX(index), position.getY(index), position.getZ(index), index)
        color.copy(FUR).lerp(WHITE, THREE.MathUtils.clamp(amount, 0, 1)).toArray(colors, index * 3)
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geometry
}

const profile = (points, divisions) => new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(divisions)

// Body: lathed round the spine (+z forward from the hips), a round rump, a
// slimmer waist and a deep chest, a little narrower than it is tall; white
// bib and belly.
function bodyGeometry() {
    const geometry = new THREE.LatheGeometry(profile([
        [0, -0.13], [0.052, -0.122], [0.086, -0.1], [0.105, -0.06], [0.11, -0.01], [0.104, 0.06],
        [0.096, 0.14], [0.1, 0.22], [0.104, 0.28], [0.097, 0.34], [0.074, 0.385], [0.038, 0.41], [0, 0.418],
    ], 30), 18)
    geometry.rotateX(Math.PI / 2)
    geometry.deleteAttribute('uv')
    geometry.deleteAttribute('normal')
    const merged = mergeVertices(geometry)
    const position = merged.attributes.position
    for (let index = 0; index < position.count; index += 1) {
        const y = position.getY(index)
        const z = position.getZ(index)
        // The belly tucks up towards the hind legs; the chest is deeper.
        const under = y < 0 ? 1 - 0.2 * Math.exp(-(((z - 0.06) / 0.1) ** 2)) + 0.06 * Math.exp(-(((z - 0.27) / 0.08) ** 2)) : 1
        position.setXYZ(index, position.getX(index) * 0.86, y * 0.92 * under, z)
    }
    merged.computeVertexNormals()
    return paint(merged, (x, y, z) => {
        const chest = smooth(0.25, 0.33, z) * (1 - smooth(-0.02, 0.03, y + 0.75 * Math.abs(x)))
        const belly = smooth(0.0, 0.12, z) * (1 - smooth(-0.088, -0.07, y))
        return Math.max(chest, belly)
    })
}

// Head: a sphere with full cheeks, a flatter brow and face, and a white
// blaze running up between the eyes from the muzzle and chin.
function headGeometry() {
    let geometry = new THREE.SphereGeometry(1, 28, 20)
    geometry.deleteAttribute('uv')
    geometry = mergeVertices(geometry)
    const position = geometry.attributes.position
    const whiteness = new Float32Array(position.count)
    for (let index = 0; index < position.count; index += 1) {
        const nx = position.getX(index)
        const ny = position.getY(index)
        const nz = position.getZ(index)
        const front = smooth(0.12, 0.4, nz)
        const blaze = 1 - smooth(-0.05, 0.05, ny - (0.14 - 1.3 * Math.abs(nx)))
        const chin = (1 - smooth(-0.62, -0.5, ny)) * smooth(-0.45, -0.1, nz)
        whiteness[index] = Math.max(front * blaze, chin)
        const cheek = 1 + 0.16 * Math.exp(-(((ny + 0.28) / 0.36) ** 2))
        position.setXYZ(index,
            nx * 0.09 * cheek,
            ny * 0.077 * (ny > 0 ? 0.9 : 1),
            nz * 0.08 * (nz > 0 ? 0.88 : 1))
    }
    geometry.computeVertexNormals()
    return paint(geometry, (x, y, z, index) => whiteness[index])
}

// Legs hang from their hip or shoulder; white socks at the foot.
function legGeometry(top, sock) {
    const geometry = new THREE.LatheGeometry(profile([
        [0.019, -LEG_LENGTH], [0.0185, -0.15], [0.021, -0.1], top === 'rear' ? [0.026, -0.05] : [0.025, -0.05], [0.028, 0.01],
    ], 10), 10)
    return paint(geometry, (x, y) => 1 - smooth(sock - 0.012, sock + 0.012, y))
}

// A triangular ear, flat at the front; `inner` is where a smaller copy sits
// just proud of that face, for the pink inside.
const EAR = { radius: 0.042, height: 0.078, inner: 0.66 }
function earGeometry() {
    const geometry = new THREE.ConeGeometry(EAR.radius, EAR.height, 3, 1).rotateY(Math.PI).toNonIndexed()
    geometry.computeVertexNormals()
    return geometry
}
function innerEarOffset() {
    const { radius, height, inner } = EAR
    const normal = new THREE.Vector3(0, radius / 2, height).normalize()
    const y = -(1 - inner) * height * 0.22
    const apexY = inner * height / 2 + y
    // Its front face parallel to the outer one, 1.5 mm in front of it.
    const z = (0.0015 - (apexY - height / 2) * normal.y) / normal.z
    return [0, y, z]
}

function whiskerGeometry() {
    const points = []
    for (const side of [-1, 1]) {
        for (const [rise, droop] of [[0.006, 0.012], [0, -0.004], [-0.006, -0.02]]) {
            points.push(side * 0.026, -0.028 + rise, 0.08)
            points.push(side * 0.105, -0.024 + droop, 0.058)
        }
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
}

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
    const kit = useMemo(() => {
        const tail = new THREE.CapsuleGeometry(0.02, 0.04, 4, 8).rotateX(Math.PI / 2).translate(0, 0, -TAIL_STEP / 2)
        return {
            coat: new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.74 }),
            fur: new THREE.MeshStandardMaterial({ color: FUR, roughness: 0.72 }),
            white: new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.85 }),
            pink: new THREE.MeshStandardMaterial({ color: '#c98a84', roughness: 0.6 }),
            eye: new THREE.MeshStandardMaterial({ color: '#c8c055', roughness: 0.2, emissive: '#3a3610', emissiveIntensity: 0.6 }),
            pupil: new THREE.MeshStandardMaterial({ color: '#0b0a08', roughness: 0.15 }),
            glint: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
            whisker: new THREE.LineBasicMaterial({ color: '#f4efe4', transparent: true, opacity: 0.65 }),
            sphere: new THREE.SphereGeometry(1, 18, 12),
            body: bodyGeometry(),
            head: headGeometry(),
            frontLeg: legGeometry('front', -0.152),
            rearLeg: legGeometry('rear', -0.168),
            ear: earGeometry(),
            whiskers: whiskerGeometry(),
            tail,
            shadow: shadowTexture(),
            heart: heartTexture(),
        }
    }, [])
    useEffect(() => () => {
        for (const value of Object.values(kit)) value.dispose?.()
    }, [kit])
    return kit
}

const INNER_EAR = innerEarOffset()

function Ball({ kit, material, position, scale, ...props }) {
    return <mesh geometry={kit.sphere} material={kit[material]} position={position} scale={scale} {...props} />
}

// Index 0, 1: front legs (left, right); 2, 3: hind legs, with a haunch.
function Leg({ kit, side, front, onRef, onPaw }) {
    const index = (front ? 0 : 2) + (side > 0 ? 1 : 0)
    return (
        <group ref={group => onRef(index, group)} position={front ? [side * 0.05, -0.005, 0.3] : [side * 0.056, 0, 0.0]}>
            <mesh geometry={front ? kit.frontLeg : kit.rearLeg} material={kit.coat} />
            {!front && <Ball kit={kit} material="fur" position={[side * 0.014, -0.04, -0.004]} scale={[0.046, 0.085, 0.074]} />}
            <Ball kit={kit} material="white" position={[0, -LEG_LENGTH, 0.009]} scale={[0.025, 0.015, 0.031]}
                ref={paw => onPaw(index, paw)} />
        </group>
    )
}

function Ear({ kit, side }) {
    return (
        <group position={[side * 0.05, 0.058, -0.012]} rotation={[-0.12, side * 0.2, -side * 0.36]} scale={[1, 1, 0.8]}>
            <mesh geometry={kit.ear} material={kit.fur} />
            <mesh geometry={kit.ear} material={kit.pink} position={INNER_EAR} scale={EAR.inner} />
        </group>
    )
}

// An eye on the face: a gold iris, a slit pupil and a glint. Its group is
// what blinks (scaled in y).
function Eye({ kit, side, onRef }) {
    return (
        <group ref={eye => onRef(side > 0 ? 1 : 0, eye)} position={[side * 0.036, 0.013, 0.066]} rotation={[-0.08, side * 0.42, 0]}>
            <Ball kit={kit} material="eye" scale={[0.0165, 0.016, 0.009]} />
            <Ball kit={kit} material="pupil" position={[0, 0, 0.0045]} scale={[0.0052, 0.0128, 0.0055]} />
            <Ball kit={kit} material="glint" position={[0.0045, 0.0055, 0.0085]} scale={0.0032} />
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
    const paws = useRef([])
    const tail = useRef([])
    const tailRoot = useRef(null)
    const shadow = useRef(null)
    const hearts = useRef([])
    // `hold`: the cat's own clock is wall time, held back while it is petted
    // and then caught up again, so every visitor soon sees it in the same place.
    const state = useRef({
        pose: { ...POSES.walk }, heading: 0, offsetX: 0, offsetZ: 0, phase: 0, hold: 0,
        petted: 0, lastMeow: -Infinity, near: false, look: 0, hearts: [],
    })
    const live = useRef({ position: [0, 0.3, 0] })
    const setLeg = (index, group) => { legs.current[index] = group }
    const setPaw = (index, paw) => { paws.current[index] = paw }
    const setEye = (index, eye) => { eyes.current[index] = eye }
    const setTail = (index, group) => { tail.current[index] = group }

    useEffect(() => {
        if (!active) return undefined
        const spot = live.current.position
        const pet = () => {
            const cat = state.current
            if (cat.petted > 1.5) return false
            cat.petted = PET_SECONDS
            playMuseumSound('purr', { at: spot })
            if (Math.random() < 0.35) window.setTimeout(() => playMuseumSound('meow', { at: spot }), 900)
            cat.hearts = [0, 0.35, 0.7].map((delay, index) => ({ age: -delay, side: (index - 1) * 0.08 }))
            return true
        }
        return registerMuseumProp({
            id: 'prop:gallery-cat',
            scope: layout,
            position: spot,
            radius: 0.35,
            label: 'Pet the cat',
            // Petted by anyone, the cat purrs for everyone.
            use: () => { if (pet()) relayMuseumProp(layout, 'prop:gallery-cat') },
            receive: pet,
        })
    }, [active, layout])

    useFrame((frame, frameDelta) => {
        if (!active || !root.current) return
        const delta = Math.min(frameDelta, 0.05)
        const cat = state.current
        if (cat.petted > 0) {
            cat.petted = Math.max(0, cat.petted - delta)
            cat.hold += delta
        } else if (cat.hold > 0) {
            // Trot a little faster (or rest a little less) until back on time.
            cat.hold = Math.max(0, cat.hold - delta * CATCH_UP)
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
        // Sitting settles the rump onto the floor.
        body.current.position.y = 0.215 - pose.low * 0.105 - pose.rear * 0.085 + Math.abs(Math.sin(cat.phase)) * 0.008 * walking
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
            // Front legs straighten to reach the floor from the raised chest.
            leg.scale.y = 1 - pose.low * 0.35 + (front ? pose.rear * 0.43 : -pose.rear * 0.3)
            const paw = paws.current[index]
            if (paw) paw.scale.y = 0.015 / leg.scale.y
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
        for (const eye of eyes.current) if (eye) eye.scale.y = Math.max(0.08, pose.eyes * blink)

        // Tail: raised with a hooked tip and swaying when walking; at rest it
        // drops to the floor and curls round the cat's side.
        tailRoot.current.position.y = 0.035 * (1 - pose.curl)
        tailRoot.current.rotation.x = -pose.pitch + 0.8 * pose.tail - 1.0 * pose.curl
        tail.current.forEach((segment, index) => {
            if (!segment) return
            const k = index / TAIL_SEGMENTS
            const sway = Math.sin(time * (cat.petted ? 1.4 : 2.2) - index * 0.6) * (0.12 + 0.12 * k)
            segment.rotation.x = pose.tail * (0.05 - 0.45 * k * k) + pose.curl * (index === 0 ? 0.3 : index === 1 ? 0.7 : 0)
            segment.rotation.y = sway * (0.5 + walking) + pose.curl * (index >= 2 ? 0.36 : 0)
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
                <group ref={body} position={[0, 0.215, -0.16]}>
                    <mesh geometry={kit.body} material={kit.coat} />
                    <group ref={head} position={[0, 0.122, 0.395]} scale={1.07}>
                        <mesh geometry={kit.head} material={kit.coat} />
                        {[-1, 1].map(side => (
                            <Ball key={side} kit={kit} material="white" position={[side * 0.016, -0.03, 0.068]} scale={[0.02, 0.016, 0.02]} />
                        ))}
                        <Ball kit={kit} material="white" position={[0, -0.046, 0.062]} scale={[0.017, 0.011, 0.016]} />
                        <Ball kit={kit} material="pink" position={[0, -0.015, 0.085]} scale={[0.0105, 0.0072, 0.007]} />
                        <lineSegments geometry={kit.whiskers} material={kit.whisker} />
                        {[-1, 1].map(side => <Ear key={side} kit={kit} side={side} />)}
                        {[-1, 1].map(side => <Eye key={side} kit={kit} side={side} onRef={setEye} />)}
                    </group>
                    {[-1, 1].map(side => <Leg key={`f${side}`} kit={kit} side={side} front onRef={setLeg} onPaw={setPaw} />)}
                    {[-1, 1].map(side => <Leg key={`r${side}`} kit={kit} side={side} onRef={setLeg} onPaw={setPaw} />)}
                    <group ref={tailRoot} position={[0, 0.035, -0.105]}>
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
        <group ref={segment => onRef(index, segment)} position={[0, 0, index ? -TAIL_STEP : 0]}>
            <mesh geometry={kit.tail} material={tip ? kit.white : kit.fur} scale={[1 - index * 0.065, 1 - index * 0.065, 1]} />
            <TailChain kit={kit} onRef={onRef} index={index + 1} />
        </group>
    )
}
