/* eslint-disable react-hooks/immutability -- The cat's pose is written in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { glowTexture, seeded, InstanceColors } from '../kit'
import { RoomPaint } from './roomPaint'
import { bodyGeometry, prefersReducedMotion } from './roomAmbience'
import { alarmLevel } from './LairSilo'

// Every lair has one: a long-haired white cat, sat bolt upright in the
// command chair. It breathes, its tail has a mind of its own, and it watches
// whoever comes in. Spin the chair and it rides round, and is giddy after.

const FUR = new THREE.Color('#e7dfd3')
const SHADE = new THREE.Color('#b3a698')
const PINK = '#dc9690'

// One smooth shape from several, each [geometry, position, rotation, scale].
function flesh(parts) {
    const matrix = new THREE.Matrix4()
    const turn = new THREE.Quaternion()
    const euler = new THREE.Euler()
    return mergeGeometries(parts.map(([geometry, at, rotation = [0, 0, 0], scale = [1, 1, 1]]) => {
        const piece = geometry.index ? geometry.toNonIndexed() : geometry
        for (const name of Object.keys(piece.attributes)) if (!['position', 'normal'].includes(name)) piece.deleteAttribute(name)
        return piece.applyMatrix4(matrix.compose(new THREE.Vector3(...at), turn.setFromEuler(euler.set(...rotation)), new THREE.Vector3(...scale)))
    }))
}
const ball = (r, across = 14, down = 10) => new THREE.SphereGeometry(r, across, down)

// Long hair over a shape: locks rooted all over it, lying the way `comb`
// says (`comb(point, normal, out)`), each a sliver narrowing to a tip that
// stands off the body, so nowhere does the animal end in a clean line.
// `long(point)`: how long the hair is there, 0 for none. Shade gathers at the roots.
function furred(shape, { locks, long, comb, seed, low = 0, high = 0.3 }) {
    const random = seeded(seed)
    const [at, normals] = [shape.getAttribute('position'), shape.getAttribute('normal')]
    const [a, b, c, n, p, way, side, tip] = Array.from({ length: 8 }, () => new THREE.Vector3())
    const areas = []
    let total = 0
    for (let k = 0; k < at.count; k += 3) {
        a.fromBufferAttribute(at, k); b.fromBufferAttribute(at, k + 1).sub(a); c.fromBufferAttribute(at, k + 2).sub(a)
        total += b.cross(c).length()
        areas.push(total)
    }
    const [positions, facing, colours] = [[], [], []]
    const shade = new THREE.Color()
    let tone = 1
    const put = (point, normal, dark) => {
        positions.push(point.x, point.y, point.z)
        facing.push(normal.x, normal.y, normal.z)
        const up = THREE.MathUtils.smoothstep(point.y, low, high)
        shade.copy(SHADE).lerp(FUR, Math.min(1, (0.25 + 0.75 * up) * (1 - 1.6 * dark)))
        colours.push(shade.r * tone, shade.g * tone, shade.b * tone)
    }
    for (let k = 0; k < at.count; k += 1) put(p.fromBufferAttribute(at, k), n.fromBufferAttribute(normals, k), 0.3)
    for (let lock = 0; lock < locks; lock += 1) {
        const pick = random() * total
        let [from, to] = [0, areas.length - 1]
        while (from < to) { const middle = (from + to) >> 1; if (areas[middle] < pick) from = middle + 1; else to = middle }
        let [u, v] = [random(), random()]
        if (u + v > 1) { u = 1 - u; v = 1 - v }
        const k = from * 3
        a.fromBufferAttribute(at, k); b.fromBufferAttribute(at, k + 1); c.fromBufferAttribute(at, k + 2)
        p.copy(a).addScaledVector(b.sub(a), u).addScaledVector(c.sub(a), v)
        n.fromBufferAttribute(normals, k)
        const length = long(p) * (0.65 + random() * 0.7)
        // No two locks quite the same white, or a lit chest goes blank.
        tone = 0.72 + 0.4 * random()
        if (length <= 0) continue
        comb(p, n, way)
        way.addScaledVector(n, -way.dot(n)).normalize().addScaledVector(n, 0.24 + random() * 0.3).normalize()
        side.crossVectors(way, n).normalize().multiplyScalar(length * (0.12 + random() * 0.08))
        tip.copy(p).addScaledVector(way, length).addScaledVector(side, (random() - 0.5) * 1.6)
        // (Lit as the body under it is, so the coat reads as one soft thing.)
        const [left, right] = [p.clone().sub(side), p.clone().add(side)]
        for (const points of [[left, right], [right, left]]) { put(points[0], n, 0.24); put(points[1], n, 0.24); put(tip, n, -0.12) }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(facing, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    return geometry
}

function catParts() {
    // Sat up: a pear of a body, broad haunches, straight front legs close together.
    const trunk = new THREE.LatheGeometry(new THREE.SplineCurve([[0.001, 0], [0.1, 0.004], [0.128, 0.05], [0.12, 0.12], [0.094, 0.2], [0.076, 0.27], [0.062, 0.33], [0.001, 0.375]].map(([r, y]) => new THREE.Vector2(r, y))).getPoints(15), 18)
    const lean = trunk.getAttribute('position')
    for (let index = 0; index < lean.count; index += 1) {
        const y = lean.getY(index)
        // The back slopes up to the shoulders; the chest is carried forward.
        lean.setZ(index, lean.getZ(index) * 1.12 - 0.045 + 0.27 * y - 0.12 * y * y)
    }
    trunk.computeVertexNormals()
    const body = furred(flesh([
        [trunk, [0, 0, 0]],
        ...[-1, 1].flatMap(side => [
            [ball(0.074), [side * 0.088, 0.072, -0.005], [0.25, 0, side * 0.12], [0.8, 1, 1.25]],
            [ball(0.03, 10, 7), [side * 0.108, 0.02, 0.078], [0, side * 0.25, 0], [0.95, 0.68, 1.5]],
            [new THREE.CapsuleGeometry(0.0265, 0.15, 3, 9), [side * 0.036, 0.1, 0.088], [-0.06, 0, side * -0.03]],
            [ball(0.031, 10, 7), [side * 0.039, 0.019, 0.106], [0, side * 0.1, 0], [1, 0.64, 1.3]],
        ]),
    ]), { locks: 1500, seed: 5, high: 0.2,
        // Bare paws; a deep bib down the chest, and breeches.
        long: p => (p.y < 0.035 ? 0 : p.y < 0.15 && p.z > 0.06 ? 0.018 : 0.034 + 0.034 * THREE.MathUtils.smoothstep(p.y, 0.17, 0.3)),
        comb: (p, n, out) => out.set(p.x * 1.5, -1, p.z > 0.02 ? 0.12 : -0.35) })
    // The head, about where it sits on the neck: a round skull, full cheeks, a short muzzle and a chin.
    const skull = flesh([
        [ball(0.072, 18, 13), [0, 0.052, 0], [0, 0, 0], [1.08, 0.93, 0.95]],
        ...[-1, 1].flatMap(side => [[ball(0.04, 12, 9), [side * 0.04, 0.026, 0.026], [0, side * 0.5, 0], [1.05, 0.9, 0.95]], [ball(0.021, 12, 8), [side * 0.0135, 0.0235, 0.066], [0, side * 0.2, 0], [1.05, 0.82, 1]]]),
        [ball(0.0165, 10, 7), [0, 0.008, 0.061], [0, 0, 0], [1.1, 0.7, 0.95]],
        // The bridge of the nose, up between the eyes.
        [ball(0.016, 10, 8), [0, 0.049, 0.064], [-0.35, 0, 0], [0.8, 1.5, 0.8]],
    ])
    const head = furred(skull, { locks: 620, seed: 9, low: -0.05, high: 0.05,
        // Long on the cheeks and under the jaw, plush on the crown, none about the face.
        long: p => (p.z > 0.052 ? 0 : p.z > 0.03 && p.y > 0.015 ? 0.008 : 0.016 + 0.026 * THREE.MathUtils.smoothstep(Math.abs(p.x), 0.035, 0.075) + (p.y < 0.01 ? 0.014 : 0)),
        comb: (p, n, out) => out.set(p.x * 14, p.y > 0.06 ? 0.4 : -0.9, -0.8) })
    const features = bodyGeometry([
        // Dark rims make almonds of the eyes; a nose leather and the line under it, down to a small mouth.
        ...[-1, 1].map(side => [new THREE.SphereGeometry(0.0158, 14, 8).scale(1.2, 0.86, 0.42), '#6e5a54', [side * 0.0312, 0.0558, 0.0592], [-0.06, side * 0.42, side * 0.26]]),
        // Heavy upper lids: it has seen better henchmen.
        ...[-1, 1].map(side => [new THREE.SphereGeometry(0.0172, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(1.16, 0.95, 0.62), '#efe7da', [side * 0.0312, 0.0572, 0.0592], [0.42, side * 0.42, side * 0.3]]),
        [new THREE.SphereGeometry(0.0072, 10, 7).scale(1.25, 0.8, 0.8), PINK, [0, 0.0365, 0.0845]],
        [new THREE.BoxGeometry(0.0016, 0.009, 0.002), '#8a5a56', [0, 0.0285, 0.0862]],
        ...[-1, 1].map(side => [new THREE.TorusGeometry(0.0068, 0.0009, 4, 8, Math.PI), '#8a5a56', [side * 0.0066, 0.0245, 0.0852], [0, side * 0.25, Math.PI]]),
        // Whiskers.
        ...[-1, 1].flatMap(side => [0, 1, 2].map(k => [new THREE.ConeGeometry(0.0007, 0.075, 3).translate(0, 0.0375, 0), '#ffffff', [side * 0.026, 0.026 - k * 0.0045, 0.074], [0.12 - k * 0.1, 0, side * -(1.42 + k * 0.12)]])),
    ])
    // An ear: a soft, round-tipped cup set wide on the head, pink inside, tufted at the root.
    const cup = new THREE.SphereGeometry(0.036, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56)
    const shape = cup.getAttribute('position')
    for (let index = 0; index < shape.count; index += 1) {
        const up = (shape.getY(index) + 0.007) / 0.043
        const narrow = 1 - 0.42 * Math.max(0, up) ** 1.3
        const z = shape.getZ(index)
        shape.setXYZ(index, shape.getX(index) * narrow * 0.98, up * 0.058 - 0.006, z > 0 ? z * 0.1 - 0.004 * (1 - up) : z * 0.5 * narrow)
    }
    cup.computeVertexNormals()
    const lining = new THREE.CircleGeometry(0.0215, 14)
    const inner = lining.getAttribute('position')
    for (let index = 0; index < inner.count; index += 1) inner.setXYZ(index, inner.getX(index) * (1 - 0.3 * Math.max(0, inner.getY(index) / 0.0215)), inner.getY(index) * 1.05 + 0.019, 0.0072)
    const ear = mergeGeometries([
        furred(flesh([[cup, [0, 0, 0]]]), { locks: 90, seed: 3, low: -0.05, high: 0.02, long: p => (p.y < 0.03 && p.z > 0 ? 0.02 : 0.009), comb: (p, n, out) => out.set(p.x * 3, 1, 0) }),
        bodyGeometry([[lining, PINK]]),
    ])
    const eye = new THREE.SphereGeometry(0.0138, 16, 10).scale(1.12, 0.82, 0.46)
    const pupil = new THREE.SphereGeometry(0.0074, 12, 8).scale(0.4, 1.2, 0.3)
    // A joint of the tail: a short tapering sleeve with its hair laid toward the tip.
    const tuft = furred(flesh([[new THREE.CylinderGeometry(0.72, 1, 1.5, 9, 1, true), [0, 0, 0]]]), { locks: 46, seed: 8, low: -9, high: -8, long: () => 1.35, comb: (p, n, out) => out.set(0, 1, 0) })
    return { body, head: mergeGeometries([head, features]), ear, eye, pupil, tuft }
}

const TAIL = 15
const UP = new THREE.Vector3(0, 1, 0)
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle))
const nudge = (from, to, k) => from + (to - from) * k

// `spin` is the chair's own ({ start, angle, to }), `since` its clock.
export function LairCat({ spin, alarm, since, rest, spinSeconds }) {
    const parts = useMemo(() => catParts(), [])
    const materials = useMemo(() => ({
        coat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, emissive: '#5a4a44', emissiveIntensity: 0.3 }),
        eye: new RoomPaint({ color: '#8fbf52', toneMapped: false }),
        pupil: new RoomPaint({ color: '#0a0c06' }),
        shadow: new RoomPaint({ map: glowTexture(0.8), color: '#0a0202', transparent: true, opacity: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    }), [])
    useLayoutEffect(() => () => { for (const item of [...Object.values(parts), ...Object.values(materials)]) item.dispose() }, [parts, materials])
    const [torso, head, tail] = [useRef(null), useRef(null), useRef(null)]
    const ears = useRef([])
    const eyes = useRef([])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const state = useMemo(() => ({ yaw: 0, pitch: 0, goalYaw: 0, goalPitch: 0, look: 0, lids: 1, blink: 3, ear: 0, flick: 2, swish: 0, swing: 0, at: new THREE.Vector3(), matrix: new THREE.Matrix4(), scale: new THREE.Vector3(), turn: new THREE.Quaternion(), along: new THREE.Vector3(), last: new THREE.Vector3() }), [])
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
            ear.rotation.set(-0.75 * Math.max(alert, turning), side * (0.3 + 0.5 * alert), -side * (0.36 + 0.5 * alert) + flick)
        })
        // The tail, over the edge of the seat: a wave let down it from the root, the tip curling after.
        state.swing = nudge(state.swing, 0.45 + 0.55 * Math.sin(t * 0.41) ** 2 + 1.1 * alert + 0.8 * turning, 1 - Math.exp(-dt * 2))
        state.swish += dt * (1.3 + 2.6 * alert) * (reduced ? 0.4 : 1)
        let [x, y, z, lean] = [0.07, 0.038, -0.07, 1.25]
        state.last.set(x - 0.03, y, z)
        for (let index = 0; index < TAIL; index += 1) {
            const k = index / (TAIL - 1)
            const wave = Math.sin(state.swish * 2 - k * 3.4) * state.swing * k
            // Out along the cushion, over its edge, down, and up again at the tip.
            lean += (index < 5 ? 0.02 : index < 8 ? 0.42 : -0.36 - 0.12 * state.swing * Math.sin(state.swish * 2 - 4))
            x += Math.sin(lean) * 0.034
            y += Math.cos(lean) * 0.034 * (index < 5 ? 0.2 : 1)
            z += (0.03 * (1 - k) + 0.05 * wave)
            // A plume: slim at the root, full past the middle, drawn out to a point.
            const r = 0.017 + 0.021 * Math.sin(Math.PI * (0.12 + 0.86 * k ** 0.85)) ** 1.1 - 0.012 * k ** 6
            state.at.set(x, y, z)
            state.along.copy(state.at).sub(state.last).normalize()
            state.last.copy(state.at)
            tail.current.setMatrixAt(index, state.matrix.compose(state.at, state.turn.setFromUnitVectors(UP, state.along), state.scale.set(r, 0.036, r)))
        }
        tail.current.instanceMatrix.needsUpdate = true
    })
    return <group position={rest} name="lair-cat">
        {/* Where it presses into the cushion no light gets. */}
        <mesh material={materials.shadow} position={[0.02, 0.0075, 0.01]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[0.56, 0.5]} /></mesh>
        <mesh ref={torso} geometry={parts.body} material={materials.coat} />
        <group ref={head} position={[0, 0.335, 0.025]}>
            <mesh geometry={parts.head} material={materials.coat} />
            {[-1, 1].map((side, index) => <group key={side} ref={element => { if (element) ears.current[index] = element }} position={[side * 0.045, 0.1, -0.004]}><mesh geometry={parts.ear} material={materials.coat} /></group>)}
            {[-1, 1].map((side, index) => <group key={side} ref={element => { eyes.current[index] = element }} position={[side * 0.0322, 0.0565, 0.0612]} rotation={[-0.06, side * 0.42, side * 0.2]}>
                <mesh geometry={parts.eye} material={materials.eye} /><mesh geometry={parts.pupil} material={materials.pupil} position={[0, 0, 0.0058]} rotation={[0, 0, side * -0.2]} />
            </group>)}
        </group>
        <instancedMesh ref={tail} args={[parts.tuft, materials.coat, TAIL]} frustumCulled={false}><InstanceColors count={TAIL} /></instancedMesh>
    </group>
}
