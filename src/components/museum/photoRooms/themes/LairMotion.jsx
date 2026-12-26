import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Glow, LightBeam, surfaceDetail, InstanceColors } from '../kit'
import { bothSides } from './roomPaint'
import { bodyGeometry, prefersReducedMotion, setFlare, usePuffs } from './roomAmbience'
import { swingLamp } from './LairReefShapes'
import { Flare } from './roomAmbienceParts'
import { alarmLevel } from './LairSilo'

// The Island Lair's idle machinery (see LairTheme): lamps swinging on their
// rods whenever the mountain shifts, warning beacons turning at their own
// pace, and the fuelled rocket breathing out cold vapour.

// Under the first two trusses, out to the sides (the third carries the gondola).
const LAMPS = [-3.5, -9.5].flatMap(z => [-6, 6].map(x => [x, z]))
const PIVOT = 8.45

function HangingLamps({ quality, ambience, darkSteel, warm: rest }) {
    const warm = useMemo(() => rest.clone(), [rest])
    useEffect(() => () => warm.dispose(), [warm])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    // Green enamel shades, chipped and sooty; a cage over the lamp.
    const { shade, bulb, rod, paint } = useMemo(() => {
        const cage = Array.from({ length: 6 }, (_, index) => {
            const a = index / 6 * Math.PI * 2
            return [new THREE.TorusGeometry(0.5, 0.012, 4, 10, Math.PI / 2).rotateZ(-Math.PI / 2).rotateY(a), '#8a8c88', [0, -0.27, 0], [0, 0, 0], [1, 0.5, 1]]
        })
        return {
            // (Seen from below, up inside, as much as from without.)
            shade: bothSides(bodyGeometry([
                [new THREE.LatheGeometry([[0.13, 0.32], [0.17, 0.26], [0.2, 0.18], [0.34, 0.1], [0.56, -0.06], [0.7, -0.25], [0.72, -0.27]].map(([r, y]) => new THREE.Vector2(r, y)), 28),
                    (colour, x, y) => colour.set(y < -0.235 ? '#c9b27a' : '#3f5a48')],
                [new THREE.CylinderGeometry(0.2, 0.2, 0.2, 14), '#26282a', [0, 0.38, 0]],
                [new THREE.TorusGeometry(0.3, 0.012, 4, 24).rotateX(Math.PI / 2), '#8a8c88', [0, -0.47, 0]],
                ...cage,
            ])),
            bulb: new THREE.SphereGeometry(0.26, 16, 8).scale(1, 0.55, 1),
            rod: new THREE.CylinderGeometry(0.022, 0.022, 1.02, 6),
            paint: surfaceDetail(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.42 }), 'paintedMetal', { local: true, chipColor: '#8a8c88', rust: 0.25 }),
        }
    }, [])
    useEffect(() => () => { for (const item of [shade, bulb, rod, paint]) item.dispose() }, [shade, bulb, rod, paint])
    const meshes = useRef([])
    const beams = useRef([])
    const halos = useRef(null)
    // Each hangs on a rod of its own length, so each has its own beat.
    const lamps = useMemo(() => LAMPS.map(([x, z], index) => ({ at: new THREE.Vector3(x, PIVOT, z), x: 0.03 * (index % 2 ? 1 : -1), z: 0.02, speedX: 0, speedZ: 0, stiffness: 7.2 + index * 0.55, phase: index * 2.1 })), [])
    const work = useMemo(() => ({ push: { x: 0, z: 0 }, base: new THREE.Matrix4(), part: new THREE.Matrix4(), turn: new THREE.Quaternion(), euler: new THREE.Euler(), one: new THREE.Vector3(1, 1, 1), at: new THREE.Vector3() }), [])
    useFrame(({ clock }, delta) => {
        const t = clock.elapsedTime
        const dt = Math.min(delta, 0.04)
        const { push, base, part, turn, euler, one, at } = work
        // On red alert the bulbs gutter out and burn red, on the lights' own beat (LairLife).
        const alert = alarmLevel(ambience.alarm)
        const beat = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(t * 6.5)
        warm.color.copy(rest.color).lerp(BULB_RED, alert).multiplyScalar(1 - alert * (0.85 - 0.85 * beat))
        halos.current ??= beams.current.flatMap(group => group.children.map(({ material }) => [material, material.uniforms?.opacity.value ?? material.opacity, (material.uniforms?.colour.value ?? material.color)]).map(entry => [...entry, entry[2].clone()]))
        for (const [material, opacity, colour, own] of halos.current) {
            const level = opacity * (1 - alert * (0.8 - 1.6 * beat))
            if (material.uniforms) material.uniforms.opacity.value = level
            else material.opacity = level
            colour.copy(own).lerp(BULB_RED, alert)
        }
        // The mountain's own restlessness: faint always, shoving hard in a surge or a burn.
        const shake = (reduced ? 0.15 : 1) * (0.1 + 1.7 * ambience.surge + 1.1 * ambience.burn)
        lamps.forEach((lamp, index) => {
            push.x = shake * (Math.sin(t * 2.6 + lamp.phase) * Math.sin(t * 0.37 + lamp.phase) + 0.4 * Math.sin(t * 5.3 + lamp.phase * 3))
            push.z = shake * 0.8 * Math.sin(t * 2.2 + lamp.phase * 1.7) * Math.sin(t * 0.29 + lamp.phase * 2)
            swingLamp(lamp, push, dt)
            turn.setFromEuler(euler.set(lamp.x, 0, lamp.z))
            base.compose(at.copy(lamp.at), turn, one)
            meshes.current[0]?.setMatrixAt(index, part.copy(base).multiply(HANG.rod))
            meshes.current[1]?.setMatrixAt(index, part.copy(base).multiply(HANG.shade))
            meshes.current[2]?.setMatrixAt(index, part.copy(base).multiply(HANG.bulb))
            if (beams.current[index]) beams.current[index].quaternion.copy(turn)
        })
        for (const mesh of meshes.current) if (mesh) mesh.instanceMatrix.needsUpdate = true
    })
    return <group>
        {[[rod, darkSteel], [shade, paint], [bulb, warm]].map(([geometry, material], index) => <instancedMesh key={index} ref={element => { meshes.current[index] = element }}
            args={[geometry, material, LAMPS.length]} frustumCulled={false}><InstanceColors count={LAMPS.length} /></instancedMesh>)}
        {LAMPS.map(([x, z], index) => <group key={index} ref={element => { beams.current[index] = element }} position={[x, PIVOT, z]}>
            <Glow position={[0, -1.6, 0]} color="#ffb070" size={2.6} opacity={0.5} />
            <LightBeam from={LAMP_BEAM.from} to={LAMP_BEAM.to} radiusFrom={0.5} radiusTo={2.1} color="#ffc890" opacity={quality === 'high' ? 0.075 : 0.05} />
        </group>)}
    </group>
}
const BULB_RED = new THREE.Color('#ff2410')
const HANG = { rod: new THREE.Matrix4().makeTranslation(0, -0.45, 0), shade: new THREE.Matrix4().makeTranslation(0, -1.25, 0), bulb: new THREE.Matrix4().makeTranslation(0, -1.47, 0) }
const LAMP_BEAM = { from: [0, -1.5, 0], to: [0, -8.4, 0] }

// ---------------------------------------------------------------- beacons

// [x, y, z, colour, size, seconds a turn]: the catwalks' amber lamps and the gantry's red ones.
const BEACONS = [
    [-9.45, 7.05, -2, '#ffa424', 1.5, 2.3], [9.45, 7.05, -2, '#ffa424', 1.5, 2.7], [-9.45, 7.05, -20, '#ffa424', 1.5, 2.5], [9.45, 7.05, -20, '#ffa424', 1.5, 2.1],
    [-19.6, -4.2, -11.4, '#ff2a1a', 1.9, 3.1], [-19.6, 5.8, -11.4, '#ff2a1a', 1.9, 3.1], [-19.6, 13.8, -11.4, '#ff2a1a', 1.9, 3.1],
]

function Beacons() {
    const flares = useRef([])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        BEACONS.forEach(([, , , , size, turn], index) => {
            const flare = flares.current[index]
            if (!flare) return
            // A lens going round: dim from the side, a flash as it faces you.
            const facing = reduced ? 0.5 : Math.max(0, Math.cos(clock.elapsedTime / turn * Math.PI * 2 + index * 1.9)) ** 7
            setFlare(flare, 0.16 + 0.84 * facing)
            flare.scale.setScalar(size * (0.55 + 0.75 * facing))
        })
    })
    return BEACONS.map(([x, y, z, colour, size], index) => <Flare key={index} ref={element => { flares.current[index] = element }} position={[x, y, z]} color={colour} size={size} />)
}

// ----------------------------------------------------------------- vapour

// Fuelled and waiting: liquid oxygen boils off through the relief valves.
// Each valve sighs for a few seconds, pauses, and goes again, never together;
// the cloud rolls out, falls, and thins away down the shaft.
// [height, drift, every, for].
const VENTS = [[5.9, [2.4, -0.5, 1.5], 11.3, 5.2], [3.2, [2.6, -0.6, -1.7], 17.9, 6.4]]

function RocketVapour({ ambience }) {
    const upper = usePuffs({ count: 90, color: '#f1ece8', colorB: '#d8c4b4', size: 0.75, opacity: 0.42, emit: 4.6, life: 3.8, drift: VENTS[0][1], spread: [0.55, 0.3, 0.55], lift: -0.07, grow: 3.4, seed: 51 })
    const lower = usePuffs({ count: 90, color: '#f1ece8', colorB: '#d8c4b4', size: 0.75, opacity: 0.42, emit: 5.6, life: 4.2, drift: VENTS[1][1], spread: [0.6, 0.3, 0.6], lift: -0.08, grow: 3.4, seed: 52 })
    const all = useMemo(() => [upper, lower], [upper, lower])
    useEffect(() => { all.forEach((puffs, index) => puffs.material.uniforms.origin.value.set(-15.3, VENTS[index][0], index ? -12.1 : -10.7)) }, [all])
    useFrame(({ clock }) => {
        all.forEach((puffs, index) => puffs.userData.setAge(ambience.burn > 0.02 ? -1 : (clock.elapsedTime + index * 6.1) % VENTS[index][2]))
    })
    return <><primitive object={upper} /><primitive object={lower} /></>
}

// `ambience` ({ surge, burn }) is written by LairLife.
export function LairMotion({ quality, ambience, darkSteel, warm }) {
    return <group>
        <HangingLamps quality={quality} ambience={ambience} darkSteel={darkSteel} warm={warm} />
        <Beacons />
        <RocketVapour ambience={ambience} />
    </group>
}
