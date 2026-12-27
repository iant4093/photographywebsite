/* eslint-disable react-hooks/immutability -- Animals, their strokes and their state are moved in place every frame. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { seeded } from '../kit'
import { prefersReducedMotion } from './roomAmbience'
import { crabGeometry, FAR_FISH, mantaGeometry, sharkGeometry, swimmerLight, turtleGeometry } from './ReefCreatures'
import { jellyfish } from './ReefJelly'
import { reefGuests, reefThreats, useSwimmers } from './ReefSwimmerSet'
import { PINNACLES } from './ReefDeep'
import { clearOfGlass, CRABS, createSchool, GLASS, mantaPath, pose, schoolPath, stepSchool } from './ReefSwim'

// Everything alive outside the Reef Dome's glass, and the crabs on the sand
// within: schools of four kinds of fish, a reef shark they scatter from, a
// manta ray that sails over the dome, a turtle and jellyfish.

// ---------------------------------------------------------------- schools

const SCHOOLS = [
    { kind: 'anthias', count: 64, near: 1.36, sway: 0.1, height: 2.5, climb: 1.0, speed: 1.05, spread: [1.5, 0.8, 3.0], size: 0.8, seed: 0.4 },
    { kind: 'fusilier', count: 74, near: 1.52, sway: 0.16, height: 5.8, climb: 2.0, speed: -1.75, spread: [1.6, 1.0, 4.6], size: 1.05, seed: 1.9 },
    { kind: 'tang', count: 30, near: 1.38, sway: 0.1, height: 3.7, climb: 1.4, speed: -0.95, spread: [1.4, 1.0, 2.6], size: 1.0, seed: 3.3 },
    { kind: 'idol', count: 14, near: 1.33, sway: 0.06, height: 2.9, climb: 1.1, speed: 0.75, spread: [1.0, 0.8, 1.7], size: 1.25, seed: 4.6 },
    { kind: 'anthias', count: 40, near: 1.42, sway: 0.12, height: 4.6, climb: 1.4, speed: -1.0, spread: [1.3, 0.8, 2.6], size: 0.75, seed: 5.5 },
]

function School({ plan, threats, schools, share }) {
    const count = Math.max(6, Math.round(plan.count * share))
    const mesh = useSwimmers(`far-${plan.kind}`, FAR_FISH[plan.kind], count)
    const school = useMemo(() => createSchool({ ...plan, count }, seeded(Math.round(plan.seed * 100))), [plan, count])
    useEffect(() => {
        schools.push(school)
        return () => { schools.splice(schools.indexOf(school), 1) }
    }, [schools, school])
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), at: new THREE.Vector3(), face: new THREE.Vector3() }), [])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }, delta) => {
        const { matrix, at, face } = work
        // Startled all at once by something out there (ReefLife's moments).
        if (reefGuests.startle !== work.startled) { work.startled = reefGuests.startle; if (reefGuests.startle) school.next = 0 }
        stepSchool(school, clock.elapsedTime, Math.min(delta, 0.05), threats, reduced)
        const swim = mesh.userData.swim
        for (let index = 0; index < count; index += 1) {
            at.fromArray(school.at, index * 3)
            face.fromArray(school.face, index * 3)
            const turn = school.turn[index]
            const effort = Math.max(0, school.effort[index])
            mesh.setMatrixAt(index, pose(matrix, at, face, turn * -0.22, school.size[index]))
            swim.setXYZW(index, school.phase[index], 0.75 + 0.8 * effort + 0.12 * Math.abs(turn), 1, turn * -0.32)
        }
        mesh.instanceMatrix.needsUpdate = true
        swim.needsUpdate = true
    })
    return <primitive object={mesh} />
}

// ------------------------------------------------- round the pinnacles

// Reef fish at home on the pinnacles in view ahead: each keeps its own beat
// round the rock, dawdling on the lee side and darting past the open one.
const HOMES = [0, 1, 2]
function Homebodies({ share }) {
    const each = Math.max(6, Math.round(13 * share))
    const mesh = useSwimmers('far-anthias', FAR_FISH.anthias, each * HOMES.length)
    const fish = useMemo(() => {
        const random = seeded(47)
        return HOMES.flatMap(home => Array.from({ length: each }, () => ({ home: PINNACLES[home], u: random() * 6.28, way: random() < 0.8 ? 1 : -1, pace: 0.16 + random() * 0.16, away: 0.9 + random() * 2.1,
            height: 0.3 + random() * 0.65, bob: 0.3 + random() * 0.6, phase: random() * 6.28, size: 1.1 + random() * 0.7 })))
    }, [each])
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), at: new THREE.Vector3(), face: new THREE.Vector3() }), [])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }, delta) => {
        const { matrix, at, face } = work
        const t = clock.elapsedTime
        const dt = Math.min(delta, 0.05) * (reduced ? 0.4 : 1)
        const { swim } = mesh.userData
        for (let index = 0; index < fish.length; index += 1) {
            const one = fish[index]
            const [x, z, height, radius] = one.home
            const haste = 1 + 0.75 * Math.sin(one.u + one.phase * 0.3)
            one.u += one.way * one.pace * haste * dt
            const [c, s] = [Math.cos(one.u), Math.sin(one.u)]
            // Drawn in toward the narrower rock higher up.
            const r = radius * (1.75 - 0.75 * one.height) + one.away * (1 + 0.25 * Math.sin(one.u * 2 + one.phase))
            const rise = one.bob * Math.cos(one.u * 3 + one.phase)
            at.set(x + c * r, one.height * height + one.bob * Math.sin(one.u * 3 + one.phase) / 1.5, z + s * r)
            face.set(-s * one.way, 0.35 * rise * one.way, c * one.way)
            one.phase += dt * 0.02
            mesh.setMatrixAt(index, pose(matrix, at, face, one.way * 0.25 * haste, one.size))
            swim.setXYZW(index, t * (5 + 4 * haste) + index * 1.7, 0.7 + 0.4 * haste, 1, one.way * 0.25)
        }
        mesh.instanceMatrix.needsUpdate = true
        swim.needsUpdate = true
    })
    return <primitive object={mesh} />
}

// ---------------------------------------------------------- the big ones

const SHARK = { near: 1.5, sway: 0.13, height: 3.3, climb: 1.3, seed: 2.2 }
const TURTLE = { near: 1.4, sway: 0.09, height: 3.6, climb: 1.7, seed: 4.1 }

// A lone swimmer on its way along `path(u, out)` at `pace` radians a second, its
// heading eased and its bank taken from how hard it is turning.
function useCruiser(mesh, { path, pace, start, size, lean, reach }, stroke) {
    const state = useMemo(() => ({ u: start, at: new THREE.Vector3(), next: new THREE.Vector3(), face: new THREE.Vector3(0, 0, 1), pushed: new THREE.Vector3(), was: 0, turn: 0, matrix: new THREE.Matrix4(), first: true, x: 0, y: -99, z: 0, reach }), [start, reach])
    useFrame(({ clock }, delta) => {
        const dt = Math.min(delta, 0.05)
        const t = clock.elapsedTime
        const swim = stroke(t, dt, state)
        state.u += pace * swim.pace * dt
        path(state.u, state.at)
        path(state.u + Math.sign(pace) * 0.03, state.next)
        state.next.sub(state.at)
        if (swim.push) {
            // Off its beat after something: its way is what it swims plus how fast it is drawn aside.
            state.next.multiplyScalar(Math.abs(pace) * swim.pace / 0.03).addScaledVector(swim.push, 1 / Math.max(dt, 0.001)).addScaledVector(state.pushed, -1 / Math.max(dt, 0.001))
            state.pushed.copy(swim.push)
            state.at.add(swim.push)
        }
        state.next.normalize()
        const heading = Math.atan2(state.next.x, state.next.z)
        if (state.first) { state.face.copy(state.next); state.was = heading; state.first = false }
        const change = Math.atan2(Math.sin(heading - state.was), Math.cos(heading - state.was)) / Math.max(dt, 0.001)
        state.was = heading
        state.turn += (THREE.MathUtils.clamp(change, -1.5, 1.5) - state.turn) * (1 - Math.exp(-dt * 1.6))
        state.face.lerp(state.next, 1 - Math.exp(-dt * 3))
        state.at.y += swim.lift
        state.x = state.at.x; state.y = state.at.y; state.z = state.at.z
        mesh.setMatrixAt(0, pose(state.matrix, state.at, state.face, -state.turn * lean + (swim.roll ?? 0), size))
        mesh.instanceMatrix.needsUpdate = true
        mesh.userData.swim.setXYZW(0, swim.phase, swim.side, swim.up, -state.turn * swim.bend)
        mesh.userData.swim.needsUpdate = true
    })
    return state
}

// How a charge goes: drawn off its beat, through the school, and back (0 → 1 → 0).
const HUNT_SECONDS = 6.5
const lunge = p => (p > 0 && p < 1 ? THREE.MathUtils.smoothstep(p, 0, 0.42) * (1 - THREE.MathUtils.smoothstep(p, 0.5, 1)) : 0)

function Shark({ threats, schools }) {
    const mesh = useSwimmers('shark', sharkGeometry, 1)
    const swim = useMemo(() => ({ phase: 0, side: 1, up: 1, bend: 0.34, pace: 1, lift: 0, push: new THREE.Vector3() }), [])
    const hunt = useMemo(() => ({ prey: null, start: -99, next: 5, beat: new THREE.Vector3(), heart: new THREE.Vector3(), drive: 0 }), [])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    // Unhurried, until a school comes within reach: then it drives straight
    // through the heart of it and the fish fly apart.
    const state = useCruiser(mesh, { path: (u, out) => schoolPath(SHARK, u, out), pace: 0.075, start: 0.6, size: 1.45, lean: 0.9, reach: 4.9 }, (t, dt, at) => {
        schoolPath(SHARK, at.u, hunt.beat)
        if (!hunt.prey && !reduced && t > hunt.next) {
            let nearest = 9
            for (const school of schools) {
                const away = schoolPath(school, school.u, hunt.heart).distanceTo(hunt.beat)
                if (away < nearest) { nearest = away; hunt.prey = school }
            }
            if (hunt.prey) hunt.start = t
        }
        const p = (t - hunt.start) / HUNT_SECONDS
        if (hunt.prey) {
            schoolPath(hunt.prey, hunt.prey.u, swim.push).sub(hunt.beat).multiplyScalar(lunge(p)).add(hunt.beat)
            // Round the dome, never through it.
            clearOfGlass(swim.push).sub(hunt.beat)
            if (p >= 1) { hunt.prey = null; hunt.next = t + 9 + 9 * ((t * 3.7) % 1); swim.push.set(0, 0, 0) }
        }
        hunt.drive += ((hunt.prey && p < 0.6 ? 1 : 0) - hunt.drive) * (1 - Math.exp(-dt * 3.5))
        swim.pace = 0.85 + 0.9 * hunt.drive
        swim.side = 0.75 + 0.75 * hunt.drive
        swim.phase += dt * (2.6 + 7.5 * hunt.drive)
        return swim
    })
    useEffect(() => {
        threats.push(state)
        return () => { threats.splice(threats.indexOf(state), 1) }
    }, [threats, state])
    return <primitive object={mesh} />
}

function Manta() {
    const mesh = useSwimmers('manta', mantaGeometry, 1)
    const swim = useMemo(() => ({ phase: 0, side: 1, up: 1, bend: 0.05, pace: 1, lift: 0, power: 1 }), [])
    // Four or five slow beats, the last held in a long glide: up it comes on each downstroke.
    useCruiser(mesh, { path: mantaPath, pace: 0.085, start: 1.15, size: 1.2, lean: 1.5, reach: 0 }, (t, dt) => {
        const work = THREE.MathUtils.smoothstep(Math.sin(t * 0.27) + 0.35 * Math.sin(t * 0.11), -0.55, 0.1)
        swim.power += (work - swim.power) * (1 - Math.exp(-dt * 1.2))
        // Down faster than up.
        swim.phase += dt * 1.75 * (0.25 + 0.75 * swim.power) * (1 - 0.32 * Math.cos(swim.phase))
        swim.up = 0.12 + 0.78 * swim.power
        swim.pace = 0.8 + 0.35 * swim.power
        swim.lift = -0.16 * Math.sin(swim.phase - 0.5) * swim.power
        return swim
    })
    return <primitive object={mesh} />
}

function Turtle() {
    const mesh = useSwimmers('turtle', turtleGeometry, 1)
    const swim = useMemo(() => ({ phase: 0, side: 0.6, up: 1, bend: 0.12, pace: 1, lift: 0, power: 1, roll: 0 }), [])
    // It flies: a strong pull down, a slow recovery, a few strokes and then a coast with its flippers held.
    useCruiser(mesh, { path: (u, out) => schoolPath(TURTLE, u, out), pace: -0.047, start: 2.6, size: 1.05, lean: 1.3, reach: 0 }, (t, dt) => {
        const work = THREE.MathUtils.smoothstep(Math.sin(t * 0.41 + 1) + 0.4 * Math.sin(t * 0.17), -0.35, 0.25)
        swim.power += (work - swim.power) * (1 - Math.exp(-dt * 1.5))
        swim.phase += dt * 2.5 * (0.2 + 0.8 * swim.power) * (1 - 0.5 * Math.cos(swim.phase))
        swim.up = 0.2 + 0.85 * swim.power
        const pull = Math.max(0, -Math.cos(swim.phase))
        swim.pace += (0.65 + 1.0 * pull * swim.power - swim.pace) * (1 - Math.exp(-dt * 2))
        swim.lift = -0.05 * Math.sin(swim.phase) * swim.power
        swim.roll = 0.07 * Math.sin(t * 0.5)
        return swim
    })
    return <primitive object={mesh} />
}

// ------------------------------------------------------------- jellyfish

const JELLY_TINTS = ['#ff7ac8', '#b48cff', '#ffb27a', '#6fc8ff', '#ff8fa8']

function Jellyfish({ quality }) {
    const mesh = useMemo(() => {
        const random = seeded(93)
        const count = quality === 'high' ? 15 : 7
        return jellyfish(Array.from({ length: count }, (_, index) => {
            const angle = index / count * Math.PI * 2 + random() * 0.4
            const away = 1.3 + random() * 0.45
            const size = 0.8 + random() ** 2 * 1.5
            return { at: [Math.cos(angle) * GLASS.rx * away, 3.2 + random() * 6.5, GLASS.z + Math.sin(angle) * GLASS.rz * away], size, phase: random(), beat: 1.7 + size * 1.1 + random() * 0.7, lean: 0.12 + random() * 0.3,
                drift: random() < 0.5 ? -1 : 1, tint: JELLY_TINTS[Math.floor(random() * JELLY_TINTS.length)] }
        }), swimmerLight.light)
    }, [quality])
    useEffect(() => () => { mesh.geometry.dispose(); mesh.material.dispose() }, [mesh])
    useFrame(({ clock }) => { mesh.material.uniforms.time.value = clock.elapsedTime })
    return <primitive object={mesh} />
}

// ------------------------------------------------------------------ crabs

const between = (n, seed) => { const v = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return v - Math.floor(v) }

function Crabs({ quality }) {
    const count = quality === 'high' ? CRABS.length : 4
    const mesh = useSwimmers('crab', crabGeometry, count)
    const crabs = useMemo(() => CRABS.slice(0, count).map(([x, z, way, reach], index) => ({ x, z, way, reach, along: 0, goal: 0, wait: 1 + index * 0.7, step: 0, phase: 0, speed: 0, claws: 0, number: index })), [count])
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), turn: new THREE.Quaternion(), euler: new THREE.Euler(0, 0, 0, 'YXZ'), at: new THREE.Vector3(), scale: new THREE.Vector3(1.25, 1.25, 1.25) }), [])
    useFrame(({ clock, camera }, delta) => {
        const t = clock.elapsedTime
        const dt = Math.min(delta, 0.05)
        const { matrix, turn, euler, at, scale } = work
        const swim = mesh.userData.swim
        crabs.forEach((crab, index) => {
            const cos = Math.cos(crab.way)
            const sin = Math.sin(crab.way)
            const x = crab.x + cos * crab.along
            const z = crab.z + sin * crab.along
            const close = Math.hypot(camera.position.x - x, camera.position.z - z) < 1.9
            crab.wait -= dt * (close ? 6 : 1)
            // It stands a while, then scuttles sideways somewhere else, in a rush if crowded.
            if (crab.wait <= 0 && Math.abs(crab.goal - crab.along) < 0.02) {
                crab.step += 1
                const roll = between(crab.step, crab.number)
                crab.goal = close ? (crab.along > 0 ? -crab.reach : crab.reach) : (roll * 2 - 1) * crab.reach
                crab.wait = 2 + 7 * between(crab.step, crab.number + 9)
            }
            const left = crab.goal - crab.along
            const want = Math.abs(left) < 0.02 ? 0 : Math.sign(left) * Math.min(close ? 1.5 : 0.65, Math.abs(left) * 5 + 0.08)
            crab.speed += (want - crab.speed) * (1 - Math.exp(-dt * 14))
            crab.along += crab.speed * dt
            crab.phase += Math.abs(crab.speed) * dt * 42
            crab.claws += ((close ? 1 : 0) - crab.claws) * (1 - Math.exp(-dt * 5))
            const moving = Math.min(1, Math.abs(crab.speed) * 3)
            // Idle: it shifts its weight and picks at the sand.
            const pick = Math.max(0, Math.sin(t * 1.7 + index * 2.4)) ** 3 * (1 - moving)
            euler.set(-0.22 * crab.claws + 0.05 * pick, -crab.way, 0.05 * Math.sin(crab.phase * 0.5) * moving)
            matrix.compose(at.set(crab.x + cos * crab.along, 0.012 + 0.02 * crab.claws + 0.006 * Math.abs(Math.sin(crab.phase)) * moving, crab.z + sin * crab.along), turn.setFromEuler(euler), scale)
            mesh.setMatrixAt(index, matrix)
            swim.setXYZW(index, moving > 0.05 ? crab.phase : t * 3.2 + index, moving, 0.12 * pick + moving + 0.7 * crab.claws, 0)
        })
        mesh.instanceMatrix.needsUpdate = true
        swim.needsUpdate = true
    })
    return <primitive object={mesh} />
}

export function ReefSwimmers({ quality }) {
    const threats = reefThreats
    const schools = useMemo(() => [], [])
    // Whoever is in the dome: walk along the glass and the nearest fish shy off
    // it, the harder for a quick step; stand still a while and the curious ones come in to look.
    const visitor = useMemo(() => ({ x: 0, y: 1.6, z: 0, reach: 0, lure: 0, still: 0, was: new THREE.Vector3(0, -99, 0), pace: 0 }), [])
    useEffect(() => {
        threats.push(visitor)
        return () => { threats.splice(threats.indexOf(visitor), 1) }
    }, [threats, visitor])
    useFrame(({ camera }, delta) => {
        const dt = Math.max(0.001, Math.min(delta, 0.1))
        const stepped = Math.hypot(camera.position.x - visitor.was.x, camera.position.z - visitor.was.z) / dt
        visitor.was.copy(camera.position)
        // (Put down somewhere else is not a run.)
        const pace = stepped > 12 ? 0 : stepped
        visitor.pace += (pace - visitor.pace) * (1 - Math.exp(-dt * (pace > visitor.pace ? 9 : 1.4)))
        visitor.still = visitor.pace < 0.25 ? visitor.still + dt : 0
        visitor.x = camera.position.x; visitor.y = camera.position.y + 0.6; visitor.z = camera.position.z
        visitor.reach = visitor.pace > 0.3 ? 6.6 + 1.5 * Math.min(3.5, visitor.pace) : 0
        visitor.lure = Math.max(THREE.MathUtils.smoothstep(visitor.still, 2.5, 6), 1.9 * reefGuests.pair)
        if (reefGuests.pair > 0.2) visitor.reach = 0
    })
    const time = useRef(swimmerLight.time)
    useFrame(({ clock }) => { time.current.value = clock.elapsedTime })
    return <group>
        {SCHOOLS.map((plan, index) => <School key={index} plan={plan} threats={threats} schools={schools} share={quality === 'high' ? 1 : 0.4} />)}
        <Homebodies share={quality === 'high' ? 1 : 0.4} />
        <Shark threats={threats} schools={schools} />
        <Manta />
        <Turtle />
        <Jellyfish quality={quality} />
        <Crabs quality={quality} />
    </group>
}
