/* eslint-disable react-hooks/immutability -- The bulbs are recoloured in place. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { InstanceColors, seeded, signTexture, surfaceDetail } from '../kit'
import { RoomPaint } from './roomPaint'
import { bodyGeometry, prefersReducedMotion } from './roomAmbience'
import { alarmLevel } from './LairSilo'
import { whiteDot } from './LairReefShapes'

// Late December in the lair (fetched only then): the henchmen have stood a
// little tree in an ammunition tin on the command desk, a rocket where the
// star should be and its lights wired to the alarm; and somebody has tied a
// bow round the torpedo, with a label.

// How far the boughs reach at a height.
const reach = y => 0.25 * (1 - (y - 0.24) / 0.42) ** 0.85 + 0.045
const COLOURS = ['#ffc870', '#ff5a3c', '#6aff9a', '#5aa8ff', '#fff0c0'].map(colour => new THREE.Color(colour))
const ALARM = new THREE.Color('#ff1a0c')

// A bough: a twig out from the trunk, drooping at its end, set all round
// with needles that lean toward the tip. Each needle is a blade seen from both sides.
function boughs() {
    const positions = []
    const colours = []
    const random = seeded(12)
    const colour = new THREE.Color()
    const [from, to, way, side, lift, tip, root] = Array.from({ length: 7 }, () => new THREE.Vector3())
    const blade = (a, b, wide, shade) => {
        for (const points of [[a, wide, b], [b, wide, a]]) for (const p of points) { positions.push(p.x, p.y, p.z); colours.push(shade.r, shade.g, shade.b) }
    }
    for (let whorl = 0; whorl < 14; whorl += 1) {
        const up = whorl / 13
        const y = 0.24 + 0.41 * up
        const reach = 0.25 * (1 - up) ** 0.85 + 0.045
        const count = Math.round(13 - 6 * up)
        for (let k = 0; k < count; k += 1) {
            const turn = (k + random() * 0.5) / count * Math.PI * 2 + whorl * 0.9
            const long = reach * (0.82 + random() * 0.3)
            from.set(0, y + 0.03, 0)
            to.set(Math.cos(turn) * long, y - 0.05 * (1 - up) + 0.05 * up, Math.sin(turn) * long)
            way.copy(to).sub(from).normalize()
            side.set(-way.z, 0, way.x).normalize()
            lift.crossVectors(side, way)
            const steps = Math.round(10 + long * 78)
            for (let step = 0; step < steps; step += 1) {
                const s = 0.14 + 0.88 * step / steps
                const round = step * 2.4
                root.copy(from).lerp(to, s).setY(from.y + (to.y - from.y) * s * s)
                const spread = 0.034 * (1.12 - 0.5 * s)
                tip.copy(root).addScaledVector(way, 0.024).addScaledVector(side, Math.cos(round) * spread).addScaledVector(lift, Math.sin(round) * spread * 0.75)
                // New growth at the ends is brighter; deep in by the trunk it is nearly black.
                colour.set('#0a3a1e').lerp(BRIGHT, s * 0.75 + random() * 0.25)
                blade(root.clone(), tip.clone(), root.clone().addScaledVector(way, 0.013), colour.clone())
            }
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    // Lit as the round of the tree, not blade by blade, or it would glitter.
    const normals = new Float32Array(positions.length)
    for (let index = 0; index < positions.length; index += 3) tip.set(positions[index], 0.12, positions[index + 2]).normalize().toArray(normals, index)
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
    return geometry
}
const BRIGHT = new THREE.Color('#4f9a4a')

function treeParts() {
    const solid = bodyGeometry([
        // The tin, its stencilled band, and the trunk wedged in it.
        [new THREE.BoxGeometry(0.24, 0.15, 0.17), '#56603e', [0, 0.075, 0]], [new THREE.BoxGeometry(0.245, 0.03, 0.175), '#d8b030', [0, 0.085, 0]],
        [new THREE.CylinderGeometry(0.006, 0.02, 0.56, 7), '#4a3020', [0, 0.42, 0]],
        // The rocket on top.
        [new THREE.CylinderGeometry(0.02, 0.024, 0.09, 12), '#e8e4da', [0, 0.735, 0]], [new THREE.ConeGeometry(0.02, 0.045, 12), '#d02a1c', [0, 0.8, 0]],
        ...[0, 1, 2].map(k => [new THREE.BoxGeometry(0.035, 0.04, 0.004).translate(0.028, 0, 0).rotateY(k * 2.094), '#d02a1c', [0, 0.705, 0]]),
    ])
    return mergeGeometries([solid, boughs()], false)
}

// Ribbon round the hull and a bow on top, about the torpedo's middle line (radius 0.34, along z).
function bowParts() {
    const red = (colour, x, y) => colour.set('#d3121f').multiplyScalar(0.75 + 0.5 * Math.max(0, y))
    const loop = side => {
        const geometry = new THREE.TorusGeometry(0.15, 0.05, 6, 20).scale(1.25, 0.72, 1.5)
        return [geometry, red, [side * 0.19, 0.44, 0.1], [0, 0, side * 0.32]]
    }
    const tail = side => [new THREE.BoxGeometry(0.09, 0.42, 0.012), red, [side * 0.2, 0.32, 0.24], [0.25, 0, side * 0.75]]
    return bodyGeometry([
        [new THREE.CylinderGeometry(0.352, 0.352, 0.13, 32, 1, true).rotateX(Math.PI / 2), red, [0, 0, 0.1]],
        loop(1), loop(-1), tail(1), tail(-1), [new THREE.SphereGeometry(0.075, 12, 8), red, [0, 0.41, 0.1]],
    ])
}

export default function LairFestive({ desk: [x, z, , turn], torpedo, alarm }) {
    const { tree, bow, bulb, paint, glow, label } = useMemo(() => ({
        tree: treeParts(), bow: bowParts(), bulb: new THREE.SphereGeometry(0.017, 8, 6),
        // (The gondola's own finish, so it is the same shader.)
        paint: surfaceDetail(new THREE.MeshStandardMaterial({ map: whiteDot(), vertexColors: true, metalness: 0.15, roughness: 0.5 }), 'paintedMetal', { local: true }),
        glow: new RoomPaint({ color: '#ffffff', toneMapped: false }),
        label: new RoomPaint({ color: '#b8b0a0', side: THREE.DoubleSide, map: signTexture('lair-gift-label', 256, 128, (context, width, height) => {
            context.fillStyle = '#f2e6c8'
            context.fillRect(0, 0, width, height)
            context.fillStyle = '#7a1414'
            context.textAlign = 'center'
            context.font = 'bold 28px Georgia, serif'
            context.fillText('TO: HEAD OFFICE', width / 2, 50)
            context.font = 'italic 24px Georgia, serif'
            context.fillText('do not shake', width / 2, 94)
        }) }),
    }), [])
    useLayoutEffect(() => () => { for (const item of [tree, bow, bulb, paint, glow, label]) item.dispose() }, [tree, bow, bulb, paint, glow, label])
    // Wound round the tree from the top, on the tips of its boughs.
    const lights = useMemo(() => Array.from({ length: 30 }, (_, index) => {
        const up = index / 29
        const angle = index * 1.27
        const y = 0.24 + 0.41 * up
        const r = reach(y) + 0.006
        return new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r)
    }), [])
    const mesh = useRef(null)
    const work = useMemo(() => ({ colour: new THREE.Color(), next: 0 }), [])
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useLayoutEffect(() => {
        const matrix = new THREE.Matrix4()
        lights.forEach((at, index) => { mesh.current.setMatrixAt(index, matrix.makeTranslation(at.x, at.y, at.z)); mesh.current.setColorAt(index, COLOURS[index % 5]) })
        mesh.current.instanceMatrix.needsUpdate = true
    }, [lights])
    useFrame(({ clock }) => {
        const t = clock.elapsedTime
        if (t < work.next) return
        work.next = t + 0.08
        const level = alarmLevel(alarm)
        lights.forEach((_, index) => {
            // A slow chase down the string; on red alert they all flash together.
            const own = reduced ? 1 : 0.35 + 0.85 * Math.max(0, Math.sin(t * 2.2 - index * 0.7)) ** 2
            const flash = reduced ? 0.8 : Math.sin(t * 13) > 0 ? 1.4 : 0.1
            work.colour.copy(COLOURS[index % 5]).multiplyScalar(own).lerp(ALARM, level).multiplyScalar(1 + level * (flash - 1))
            mesh.current.setColorAt(index, work.colour)
        })
        mesh.current.instanceColor.needsUpdate = true
    })
    return <group>
        {/* On the bridge of the desk to the right, clear of the photo and the beacon. */}
        <group position={[x, 0, z]} rotation={[0, turn, 0]}>
            <group position={[0.35, 1.262, -0.4]} rotation={[0, 0.3, 0]} scale={1.25}>
                <mesh geometry={tree} material={paint} />
                <instancedMesh ref={mesh} args={[bulb, glow, lights.length]} frustumCulled={false}><InstanceColors count={lights.length} /></instancedMesh>
            </group>
        </group>
        <group position={torpedo}>
            <mesh geometry={bow} material={paint} />
            <mesh material={label} position={[0.37, 0.12, 0.33]} rotation={[0.1, 1.45, 0.12]}><planeGeometry args={[0.3, 0.15]} /></mesh>
        </group>
    </group>
}
