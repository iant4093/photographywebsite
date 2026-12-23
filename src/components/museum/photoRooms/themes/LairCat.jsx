/* eslint-disable react-hooks/immutability -- The cat's pose is written in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { bodyGeometry, prefersReducedMotion } from './roomAmbience'
import { alarmLevel } from './LairSilo'

// Every lair has one: a long-haired white cat, sat bolt upright in the
// command chair. It breathes, its tail has a mind of its own, and it watches
// whoever comes in. Spin the chair and it rides round, and is giddy after.

const FUR = '#f3efe6'
const SHADE = '#c9c0b4'

// Tufts: a ball pulled out into locks that hang down and back.
function fluff(r, sx, sy, sz, seed, detail = 3) {
    const ball = new THREE.IcosahedronGeometry(r, detail)
    const position = ball.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const [x, y, z] = [position.getX(index) / r, position.getY(index) / r, position.getZ(index) / r]
        const turn = Math.atan2(z, x)
        const lock = Math.max(0, Math.sin(turn * 7 + seed + y * 3) * Math.sin(y * 8 + turn * 3 + seed))
        const out = 1 + 0.13 * lock * (1 - Math.abs(y) * 0.4)
        position.setXYZ(index, x * r * sx * out, y * r * sy - 0.05 * r * lock, z * r * sz * out)
    }
    ball.computeVertexNormals()
    return ball
}
const fur = low => (colour, x, y) => colour.set(SHADE).lerp(new THREE.Color(FUR), THREE.MathUtils.smoothstep(y, low, low + 0.12))

function catParts() {
    const body = bodyGeometry([
        [fluff(0.13, 1.08, 1.05, 1.12, 1), fur(0.0), [0, 0.11, -0.03]],
        [fluff(0.105, 1.02, 1.35, 0.95, 4), fur(0.06), [0, 0.2, 0.015]],
        // The ruff, haunches and two neat front paws.
        [fluff(0.09, 1.1, 0.95, 0.85, 7), fur(0.14), [0, 0.29, 0.04]],
        [fluff(0.075, 0.9, 0.95, 1.25, 9, 2), fur(-0.02), [-0.1, 0.07, 0.01]], [fluff(0.075, 0.9, 0.95, 1.25, 11, 2), fur(-0.02), [0.1, 0.07, 0.01]],
        ...[-1, 1].flatMap(side => [[new THREE.CapsuleGeometry(0.027, 0.15, 3, 10), fur(-0.04), [side * 0.042, 0.1, 0.1], [0.08, 0, 0]], [new THREE.SphereGeometry(0.034, 10, 8).scale(1, 0.62, 1.25), fur(-0.1), [side * 0.042, 0.018, 0.122]]]),
        // A collar of black velvet, studded.
        [new THREE.TorusGeometry(0.068, 0.012, 6, 24).rotateX(1.35), '#17121a', [0, 0.335, 0.03]],
        ...Array.from({ length: 9 }, (_, k) => [new THREE.OctahedronGeometry(0.009), '#dff4ff', [Math.sin((k - 4) * 0.36) * 0.08, 0.332 - Math.cos((k - 4) * 0.36) * 0.018, 0.03 + Math.cos((k - 4) * 0.36) * 0.078]]),
    ])
    // The head, about where it sits on the neck.
    const head = bodyGeometry([
        [fluff(0.078, 1.12, 0.94, 0.96, 3), fur(-0.06), [0, 0.05, 0]],
        ...[-1, 1].flatMap(side => [
            [fluff(0.036, 1.15, 0.95, 0.8, 5 + side, 2), fur(-0.02), [side * 0.05, 0.022, 0.04]],
            [new THREE.SphereGeometry(0.02, 10, 8), fur(-0.02), [side * 0.014, 0.024, 0.074]],
            // Set in dark sockets, so the eyes tell across the room.
            [new THREE.SphereGeometry(0.0205, 12, 8).scale(1.1, 0.92, 0.4), '#3a3034', [side * 0.032, 0.061, 0.0655], [0, side * 0.32, 0]],
        ]),
        [new THREE.SphereGeometry(0.0085, 8, 6).scale(1.3, 0.8, 0.8), '#d98a8a', [0, 0.037, 0.09]],
    ])
    const ear = bodyGeometry([
        [new THREE.ConeGeometry(0.03, 0.058, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.5), FUR, [0, 0.026, 0]],
        [new THREE.ConeGeometry(0.018, 0.04, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.4), '#e0a8a0', [0, 0.02, 0.008]],
    ])
    const eye = new THREE.SphereGeometry(0.0165, 14, 8).scale(1, 0.95, 0.45)
    const pupil = new THREE.SphereGeometry(0.0085, 10, 8).scale(0.42, 1.35, 0.3)
    return { body, head, ear, eye, pupil, tuft: fluffTail() }
}
const fluffTail = () => bodyGeometry([[fluff(1, 1, 1.25, 1, 2, 2), (colour, x, y) => colour.set(FUR).multiplyScalar(0.86 + 0.12 * y)]])

const TAIL = 13
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle))
const nudge = (from, to, k) => from + (to - from) * k

// `spin` is the chair's own ({ start, angle, to }), `since` its clock.
export function LairCat({ spin, alarm, since, rest, spinSeconds }) {
    const parts = useMemo(() => catParts(), [])
    const materials = useMemo(() => ({
        coat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, emissive: '#5a4a44', emissiveIntensity: 0.22 }),
        eye: new THREE.MeshBasicMaterial({ color: '#9be84a', toneMapped: false }),
        pupil: new THREE.MeshBasicMaterial({ color: '#0a0c06' }),
    }), [])
    useLayoutEffect(() => () => { for (const item of [...Object.values(parts), ...Object.values(materials)]) item.dispose() }, [parts, materials])
    const [torso, head, tail] = [useRef(null), useRef(null), useRef(null)]
    const ears = useRef([])
    const eyes = useRef([])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const state = useMemo(() => ({ yaw: 0, pitch: 0, goalYaw: 0, goalPitch: 0, look: 0, lids: 1, blink: 3, ear: 0, flick: 2, swish: 0, swing: 0, at: new THREE.Vector3(), matrix: new THREE.Matrix4(), scale: new THREE.Vector3(), turn: new THREE.Quaternion() }), [])
    useFrame(({ clock, camera }, delta) => {
        if (!head.current) return
        const t = clock.elapsedTime
        const dt = Math.min(delta, 0.05)
        const alert = alarmLevel(alarm)
        const riding = since() - spin.current.start
        const turning = riding >= 0 && riding < spinSeconds ? 1 - riding / spinSeconds : 0
        const giddy = riding > spinSeconds * 0.55 && riding < spinSeconds + 3 ? Math.exp(-Math.max(0, riding - spinSeconds * 0.8) * 1.1) : 0
        // Glances, held a while: mostly at whoever is there, now and then off at nothing.
        if (t > state.look) {
            const pick = Math.abs(Math.sin(t * 12.9898) * 43758.5453) % 1
            state.look = t + 0.9 + 2.6 * pick
            const away = pick > 0.78 && !alert
            head.current.parent.worldToLocal(state.at.copy(camera.position))
            const distance = Math.hypot(state.at.x, state.at.z)
            state.goalYaw = away ? (pick - 0.89) * 9 : THREE.MathUtils.clamp(Math.atan2(state.at.x, state.at.z), -1.25, 1.25)
            state.goalPitch = away ? -0.15 : THREE.MathUtils.clamp(-(state.at.y - 0.35) / Math.max(1, distance), -0.5, 0.25)
        }
        const quick = 1 - Math.exp(-dt * (alert ? 11 : 5))
        state.yaw = nudge(state.yaw, wrap(state.goalYaw), quick)
        state.pitch = nudge(state.pitch, state.goalPitch, quick)
        head.current.rotation.set(state.pitch + 0.16 * giddy * Math.sin(riding * 6), state.yaw - 0.35 * turning, 0.05 * Math.sin(t * 0.5) + 0.24 * giddy * Math.cos(riding * 6))
        // Breath: chest first, the ruff after it; quicker with the klaxon.
        const breath = Math.sin(t * (1.9 + 2.4 * alert))
        torso.current.scale.set(1 + 0.022 * breath, 1 + 0.012 * breath, 1 + 0.03 * breath)
        torso.current.rotation.z = 0.12 * turning + 0.05 * giddy * Math.sin(riding * 6)
        head.current.position.y = 0.335 + 0.004 * breath - 0.03 * turning
        // Lids: slow blinks at rest, screwed shut on the way round, wide in an alarm.
        if (t > state.blink) state.blink = t + 2.4 + 3.4 * (Math.abs(Math.sin(t * 7.77)))
        const closing = Math.max(0, 1 - Math.abs(state.blink - t - 0.16) / 0.16)
        const open = turning > 0.12 ? 0.1 : Math.max(0.06, (1.0 + 0.3 * alert - 0.34 * (1 - alert) * (0.5 + 0.5 * Math.sin(t * 0.23))) * (1 - closing))
        state.lids = nudge(state.lids, open, 1 - Math.exp(-dt * 24))
        for (const eye of eyes.current) if (eye) eye.scale.set(1, state.lids, 1)
        // Ears: one flicks now and then; both flat back in an alarm.
        if (t > state.flick) { state.flick = t + 1.8 + 4 * Math.abs(Math.sin(t * 3.3)); state.ear = 1; state.which = Math.sin(t * 9) > 0 ? 0 : 1 }
        state.ear *= Math.exp(-dt * 7)
        ears.current.forEach((ear, index) => {
            const side = index ? 1 : -1
            const flick = index === state.which ? state.ear * Math.sin(t * 38) * 0.35 : 0
            ear.rotation.set(-0.75 * Math.max(alert, turning), side * (0.25 + 0.5 * alert), -side * (0.26 + 0.55 * alert) + flick)
        })
        // The tail, over the edge of the seat: a wave let down it from the root, the tip curling after.
        state.swing = nudge(state.swing, 0.45 + 0.55 * Math.sin(t * 0.41) ** 2 + 1.1 * alert + 0.8 * turning, 1 - Math.exp(-dt * 2))
        state.swish += dt * (1.3 + 2.6 * alert) * (reduced ? 0.4 : 1)
        let [x, y, z, lean] = [0.1, 0.05, -0.02, 1.25]
        for (let index = 0; index < TAIL; index += 1) {
            const k = index / (TAIL - 1)
            const wave = Math.sin(state.swish * 2 - k * 3.4) * state.swing * k
            // Out along the cushion, over its edge, down, and up again at the tip.
            lean += (index < 5 ? 0.02 : index < 8 ? 0.42 : -0.36 - 0.12 * state.swing * Math.sin(state.swish * 2 - 4))
            x += Math.sin(lean) * 0.036
            y += Math.cos(lean) * 0.036 * (index < 5 ? 0.2 : 1)
            z += (0.03 * (1 - k) + 0.05 * wave)
            const r = 0.026 + 0.017 * Math.sin(Math.PI * Math.min(1, 0.18 + k * 0.72))
            tail.current.setMatrixAt(index, state.matrix.compose(state.at.set(x, y, z), state.turn.identity(), state.scale.setScalar(r)))
        }
        tail.current.instanceMatrix.needsUpdate = true
    })
    return <group position={rest} name="lair-cat">
        <mesh ref={torso} geometry={parts.body} material={materials.coat} />
        <group ref={head} position={[0, 0.335, 0.025]}>
            <mesh geometry={parts.head} material={materials.coat} />
            {[-1, 1].map((side, index) => <group key={side} ref={element => { if (element) ears.current[index] = element }} position={[side * 0.05, 0.105, -0.005]}><mesh geometry={parts.ear} material={materials.coat} /></group>)}
            {[-1, 1].map((side, index) => <group key={side} ref={element => { eyes.current[index] = element }} position={[side * 0.033, 0.061, 0.069]} rotation={[0, side * 0.32, 0]}>
                <mesh geometry={parts.eye} material={materials.eye} /><mesh geometry={parts.pupil} material={materials.pupil} position={[0, 0, 0.0065]} />
            </group>)}
        </group>
        <instancedMesh ref={tail} args={[parts.tuft, materials.coat, TAIL]} frustumCulled={false} />
    </group>
}
