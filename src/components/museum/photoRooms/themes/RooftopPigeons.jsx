import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { playMuseumSound } from '../../museumSound'
import { happeningCue, happeningStarted } from './roomLife'
import { headThrust, pigeonIdle } from './RooftopMotion'
import { box, cylinder, lathe, partsBuilder, sphere } from './DriveInRooftopParts'
import { detailed } from './roomSurfaces'

// A handful of pigeons drop onto the right parapet, strut about and leave.
// They come in fast and flare: bodies reared up, tails spread, wings beating
// hard against the air, a hop and a shuffle as their feet touch. Down, they
// walk as pigeons do, the head held still in the air while the body catches
// up, then thrust on; they peck, look about in quick turns, and settle their
// feathers. Off again, they crouch, leap and clatter away. Everything follows
// from the happening's clock, so every visitor sees the same birds.

const { clamp, damp, lerp, smoothstep: ease } = THREE.MathUtils

// Where each settles along the parapet's cap, and how long after the first it comes.
const PERCHES = [[13.62, 1.225, -4.3, 0], [13.56, 1.225, -5.35, 0.55], [13.64, 1.225, -6.5, 1.2], [13.58, 1.225, -7.5, 1.9], [13.66, 1.225, -3.2, 2.6]]
const ARRIVE = 4.2
const LEAVE = 5
// A rock dove, modelled in five pieces (body with neck and legs; the tail;
// the head; each wing), coloured per vertex: blue-grey back, the green-violet
// sheen of the neck, two black wing bars and a dark tail band.
function pigeonParts() {
    const body = partsBuilder()
    const torso = lathe('pigeon-torso', [[0, -0.2], [0.03, -0.17], [0.065, -0.11], [0.092, -0.03], [0.1, 0.04], [0.092, 0.1], [0.065, 0.14], [0.03, 0.165], [0, 0.17]], 14)
    body.add('bird', torso, [0, 0, 0], [-Math.PI / 2, 0, 0], [1, 1, 0.92], '#8f97a4')
    body.add('bird', sphere(0.07, 10, 8), [0, -0.025, -0.07], [0, 0, 0], [1, 0.8, 1.1], '#a2a8b3')
    body.add('bird', cylinder(0.042, 0.06, 0.11, 12), [0, 0.07, -0.125], [-0.5, 0, 0], 1, '#58706a')
    body.add('bird', cylinder(0.058, 0.062, 0.03, 12), [0, 0.035, -0.105], [-0.5, 0, 0], 1, '#6a5a7e')
    // The tail: a fan of feathers widening to a rounded end, its dark band at the tip.
    const fan = new THREE.Shape()
    fan.moveTo(-0.026, 0)
    fan.lineTo(-0.05, 0.12)
    fan.quadraticCurveTo(0, 0.16, 0.05, 0.12)
    fan.lineTo(0.026, 0)
    fan.lineTo(-0.026, 0)
    const tail = new THREE.ExtrudeGeometry(fan, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1, curveSegments: 8 })
        .rotateX(Math.PI / 2).translate(0, 0.004, 0)
    const band = tail.getAttribute('position')
    tail.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: band.count }, (_, index) => band.getZ(index) > 0.105
        ? [0.33, 0.35, 0.4] : [1, 1, 1]).flat(), 3))
    const fanned = partsBuilder()
    fanned.add('bird', tail, [0, 0, 0], [0, 0, 0], 1, '#7d8591')
    tail.dispose()
    for (const x of [-0.03, 0.03]) {
        body.add('bird', cylinder(0.006, 0.006, 0.07, 5), [x, -0.1, 0.01], [0, 0, 0], 1, '#c26c64')
        for (const turn of [-0.5, 0, 0.5]) body.add('bird', box(0.007, 0.006, 0.035), [x + Math.sin(turn) * 0.014, -0.133, 0.01 - Math.cos(turn) * 0.014], [0, turn, 0], 1, '#b4605a')
    }
    const head = partsBuilder()
    head.add('bird', sphere(0.055, 14, 10), [0, 0, 0], [0, 0, 0], [0.92, 1, 1.1], '#626c7b')
    head.add('bird', cylinder(0.003, 0.014, 0.046, 6), [0, -0.01, -0.074], [-Math.PI / 2, 0, 0], 1, '#2c2a2a')
    head.add('bird', sphere(0.013, 6, 5), [0, 0.002, -0.05], [0, 0, 0], [1.1, 0.7, 1], '#d6d2c8')
    for (const x of [-0.036, 0.036]) {
        head.add('bird', sphere(0.011, 8, 6), [x, 0.014, -0.026], [0, 0, 0], 1, '#e07a28')
        head.add('bird', sphere(0.005, 6, 4), [x * 1.12, 0.015, -0.029], [0, 0, 0], 1, '#141212')
    }
    // A wing from its root (x = 0) to the tip, feathers tapering, two bars.
    // Its trailing edge is notched into the primaries' tips.
    const outline = new THREE.Shape()
    outline.moveTo(0, -0.06)
    outline.quadraticCurveTo(0.1, -0.07, 0.24, 0.0)
    for (const [x, z] of [[0.215, 0.035], [0.205, 0.024], [0.185, 0.05], [0.172, 0.038], [0.15, 0.058], [0.138, 0.047]]) outline.lineTo(x, z)
    outline.quadraticCurveTo(0.06, 0.062, 0, 0.05)
    outline.lineTo(0, -0.06)
    const blade = new THREE.ExtrudeGeometry(outline, { depth: 0.01, bevelEnabled: false, curveSegments: 6 }).rotateX(Math.PI / 2).translate(0, 0.005, 0)
    const wing = partsBuilder()
    wing.add('bird', blade, [0, 0, 0], [0, 0, 0], 1, '#959dab')
    // The bars and the darker primaries, painted on (barely proud of the feathers).
    for (const z of [0.012, 0.034]) wing.add('bird', box(0.1, 0.0108, 0.012), [0.06, 0, z], [0, 0, 0], 1, '#23262c')
    wing.add('bird', box(0.07, 0.0106, 0.06), [0.19, 0, 0.0], [0, -0.3, 0], 1, '#4a4f58')
    blade.dispose()
    // The wing arches: up over its middle and drooping to the tip, bars and all.
    const arched = wing.build().bird
    const at = arched.getAttribute('position')
    for (let index = 0; index < at.count; index += 1) {
        const u = at.getX(index) / 0.24
        at.setY(index, at.getY(index) + 0.016 * Math.sin(Math.PI * Math.min(1, u * 1.4)) - 0.03 * u * u)
    }
    arched.computeVertexNormals()
    return { body: body.build().bird, tail: fanned.build().bird, head: head.build().bird, wing: arched }
}

function Pigeon({ index, state, parts, materials }) {
    const root = useRef(null)
    const pose = useRef(null)
    const head = useRef(null)
    const tail = useRef(null)
    const wings = useRef([])
    const paths = useMemo(() => {
        const perch = new THREE.Vector3(...PERCHES[index])
        const from = new THREE.Vector3(36 + index * 3, 11 + index * 1.4, -20 - index * 5)
        const away = new THREE.Vector3(32 + index * 2, 14 + index, 10 + index * 5)
        // In: swooping below the cap's height, then up onto it to lose speed.
        return {
            in: new THREE.CubicBezierCurve3(from, new THREE.Vector3(24, 5 + index * 0.6, -14 - index), perch.clone().add(new THREE.Vector3(3.2, 0.35, -1.6)), perch),
            out: new THREE.CubicBezierCurve3(perch.clone(), perch.clone().add(new THREE.Vector3(0.9, 1.5, 0.6)), new THREE.Vector3(19, 5, -1 + index), away),
            perch,
        }
    }, [index])
    const own = useRef({ yaw: 0, look: 0, idle: {}, bank: 0, last: 0 })
    const ahead = useMemo(() => new THREE.Vector3(), [])
    useFrame((_, delta) => {
        const target = root.current
        if (!target) return
        if (!state.live) {
            if (target.visible) target.visible = false
            return
        }
        const memory = own.current
        const late = PERCHES[index][3]
        const t = state.elapsed - late
        const leave = state.seconds - LEAVE + late * 0.3
        const step = Math.min(delta, 0.05)
        target.visible = t > 0
        if (t <= 0) return
        let fly = 0
        let flare = 0
        let beat = 0
        let crouch = 0
        let rear
        let spread = 0
        const { idle } = memory
        if (t < ARRIVE) {
            // Fast in, braking hard at the end.
            const u = 1 - (1 - t / ARRIVE) ** 1.9
            paths.in.getPoint(u, target.position)
            paths.in.getTangent(Math.min(0.995, u), ahead)
            flare = ease(t, ARRIVE - 1.15, ARRIVE - 0.45)
            fly = 1 - ease(t, ARRIVE - 0.06, ARRIVE + 0.02)
            const heading = Math.atan2(-ahead.x, -ahead.z)
            memory.bank = damp(memory.bank, clamp((memory.yaw - heading) * 9, -0.6, 0.6), 5, step)
            memory.yaw = heading
            // Glides between bursts on the way down; at the flare the wings row.
            beat = lerp(0.25 + 0.75 * ease(Math.sin(t * 2.6 + index), -0.2, 0.5), 1.25, flare)
            rear = lerp(-ahead.y * 0.5, 0.95, flare)
            spread = flare
            target.position.y += 0.12 * flare * Math.sin(Math.PI * clamp((t - ARRIVE + 0.6) / 0.6, 0, 1))
        } else if (t > leave) {
            const since = t - leave
            crouch = Math.sin(Math.PI * clamp(since / 0.24, 0, 1))
            const u = clamp((since - 0.16) / 4, 0, 1)
            const way = u * u * 0.55 + u * 0.45
            paths.out.getPoint(way, target.position)
            target.position.z += (memory.last || 0) * (1 - ease(u, 0, 0.1))
            paths.out.getTangent(Math.min(0.995, way), ahead)
            fly = ease(since, 0.13, 0.2)
            if (fly > 0) memory.yaw = turnToward(memory.yaw, Math.atan2(-ahead.x, -ahead.z), 9, step)
            memory.bank = damp(memory.bank, 0, 4, step)
            beat = lerp(1.35, 0.9, ease(since, 0.6, 2))
            rear = lerp(0.9, 0.12, ease(since, 0.3, 1.1))
            spread = 1 - ease(since, 0.3, 0.9)
        } else {
            const since = t - ARRIVE
            pigeonIdle(index, since, state.start, idle)
            target.position.copy(paths.perch)
            target.position.z += idle.along
            memory.last = idle.along
            // Touchdown: the legs give, and a couple of quick steps to catch its balance.
            const settle = Math.exp(-since * 5)
            crouch = settle * Math.max(0, Math.cos(since * 15)) + idle.ruffle * 0.25
            target.position.y += 0.022 * Math.abs(Math.sin(since * 13)) * settle
            const want = idle.walking ? (idle.way > 0 ? Math.PI : 0) + 0.12 * Math.sin(since * 2) : -Math.PI / 2 + idle.turn
            memory.yaw = turnToward(memory.yaw, want, idle.walking ? 9 : 5, step)
            memory.bank = damp(memory.bank, 0, 8, step)
            rear = lerp(0.28, 0.2, idle.walking ? 1 : 0) - 0.42 * idle.peck + 0.12 * idle.ruffle
            if (idle.walking) target.position.y += 0.006 * Math.abs(Math.sin(idle.stride / 0.075 * Math.PI))
        }
        target.rotation.set(0, memory.yaw, 0)
        if (pose.current) {
            pose.current.position.y = 0.133 - 0.035 * crouch
            pose.current.rotation.set(rear, 0, memory.bank * fly + (idle.walking && !fly ? 0.06 * Math.sin(idle.stride / 0.075 * Math.PI) : 0) + (idle.ruffle && !fly ? 0.12 * Math.sin(t * 38) * idle.ruffle : 0))
        }
        // The downstroke is quicker than the way back up.
        const phase = t * (flare > 0.5 ? 34 : 27) + index * 2
        const stroke = Math.sin(phase + 0.45 * Math.sin(phase)) * 0.95 * beat * fly
        for (const [side, wing] of wings.current.entries()) {
            if (!wing) continue
            const lift = 0.18 * fly + stroke - (1 - fly) * 0.1 + (fly ? 0 : idle.ruffle * 0.3)
            // Folded back along the body when perched: rolled up on edge
            // against the flank (order YXZ: roll about the wing's own length,
            // then swept back), the tips meeting over the tail.
            wing.rotation.order = 'YXZ'
            wing.rotation.z = side ? Math.PI - lift : lift
            wing.rotation.x = 1.05 * (1 - fly) - 0.5 * flare * fly * Math.cos(phase)
            wing.rotation.y = (side ? 1 : -1) * ((Math.PI / 2 + 0.1) * (1 - fly) - 0.25 * flare * fly)
            wing.scale.x = 0.74 + 0.26 * fly
        }
        if (tail.current) {
            tail.current.scale.x = 1 + 1.5 * spread
            tail.current.rotation.x = 0.15 - 0.55 * spread * fly
        }
        if (head.current) {
            const onFoot = 1 - fly
            memory.look = lerp(memory.look, onFoot && !idle.walking && !idle.peck ? idle.look : 0, 1 - Math.exp(-step * 24))
            const thrust = idle.walking ? headThrust(idle.stride) * onFoot : 0
            const peck = (idle.peck ?? 0) * onFoot
            head.current.position.set(0, 0.1 - peck * 0.075 - 0.02 * fly - 0.012 * crouch, -0.15 - thrust - peck * 0.045 - 0.02 * fly)
            // Level with the horizon whatever the body does.
            head.current.rotation.set(-rear * 0.85 - peck * 0.9, memory.look, 0)
        }
    })
    return <group ref={root} visible={false}>
        <group ref={pose} position={[0, 0.133, 0]}>
            <mesh geometry={parts.body} material={materials.bird} />
            <mesh ref={tail} geometry={parts.tail} material={materials.bird} position={[0, 0.022, 0.15]} />
            <group ref={head} position={[0, 0.1, -0.15]}><mesh geometry={parts.head} material={materials.bird} /></group>
            {[0, 1].map(side => <mesh key={side} ref={element => { wings.current[side] = element }} geometry={parts.wing} material={materials.bird}
                position={[side ? -0.07 : 0.07, 0.03, 0.0]} />)}
        </group>
    </group>
}

// Turns an angle toward another the short way round.
function turnToward(from, to, rate, step) {
    return from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * (1 - Math.exp(-rate * step))
}

export function Pigeons({ state, quality }) {
    const parts = useMemo(() => pigeonParts(), [])
    const materials = useMemo(() => ({ bird: detailed('fur', { vertexColors: true, roughness: 0.78, metalness: 0.05 }, { tile: 0.04 }) }), [])
    useEffect(() => () => {
        Object.values(parts).forEach(geometry => geometry.dispose())
        Object.values(materials).forEach(material => material.dispose())
    }, [parts, materials])
    useFrame(() => {
        if (!state.live) return
        const at = PERCHES[1]
        if (happeningStarted(state) || happeningCue(state, 'land', 3.9)) playMuseumSound('room-wings', { at, reach: 24, volume: 0.8 })
        if (happeningCue(state, 'coo', 11)) playMuseumSound('room-coo', { at, reach: 14 })
        if (happeningCue(state, 'coo-2', 24)) playMuseumSound('room-coo', { at, reach: 14, volume: 0.7 })
        if (happeningCue(state, 'leave', state.seconds - LEAVE)) playMuseumSound('room-wings', { at, reach: 24 })
    })
    return <group>
        {PERCHES.slice(0, quality === 'high' ? 5 : 3).map((_, index) => <Pigeon key={index} index={index} state={state} parts={parts} materials={materials} />)}
    </group>
}
