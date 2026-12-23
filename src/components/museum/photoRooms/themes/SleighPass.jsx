/* eslint-disable react-hooks/immutability -- The sleigh's glows fade in place as it passes. */
import { useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { playMuseumSound } from '../../museumSound'
import { useGlowMaterial } from './roomLife'

// Ring the sled's bells at the end of the year and something answers: far off,
// a sleigh and its eight go by across the aurora, a red light at their head.
const LASTS = 11
const FROM = new THREE.Vector3(-74, 25, -74)
const OVER = new THREE.Vector3(4, 47, -92)
const TO = new THREE.Vector3(84, 27, -66)

function team() {
    const parts = []
    const limb = (from, to, thick) => {
        const way = new THREE.Vector3(...to).sub(new THREE.Vector3(...from))
        parts.push(new THREE.CylinderGeometry(thick, thick, way.length(), 4).translate(0, way.length() / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize())).translate(...from).toNonIndexed())
    }
    const ball = (x, y, z, sx, sy, sz) => parts.push(new THREE.IcosahedronGeometry(1, 1).scale(sx, sy, sz).translate(x, y, z))
    // They run toward +x, two by two.
    for (let pair = 0; pair < 4; pair += 1) for (const side of [-0.45, 0.45]) {
        const x = 2.6 + pair * 1.75
        const lift = 0.12 * (pair % 2 ? 1 : -1)
        ball(x, lift, side, 0.55, 0.23, 0.2)
        limb([x + 0.42, lift + 0.1, side], [x + 0.72, lift + 0.52, side], 0.09)
        ball(x + 0.86, lift + 0.58, side, 0.2, 0.1, 0.09)
        for (const antler of [-0.1, 0.1]) { limb([x + 0.74, lift + 0.62, side + antler], [x + 0.6, lift + 1.0, side + antler * 2.4], 0.022); limb([x + 0.67, lift + 0.82, side + antler * 1.7], [x + 0.84, lift + 1.0, side + antler * 2.2], 0.018) }
        for (const [foot, kick] of [[0.4, 0.42], [0.3, 0.2], [-0.4, -0.45], [-0.34, -0.22]]) limb([x + foot, lift - 0.1, side + (kick > 0 ? 0.07 : -0.07)], [x + foot + kick, lift - 0.55, side], 0.035)
        limb([x - 0.5, lift + 0.05, side], [x - 1.4, 0, side * 0.6], 0.014)
    }
    // The sleigh: a curled runner each side, the tub, a high back, the sack and its driver.
    for (const side of [-0.42, 0.42]) { limb([-1.2, -0.62, side], [1.0, -0.62, side], 0.04); limb([1.0, -0.62, side], [1.35, -0.2, side], 0.04); for (const post of [-0.7, 0.5]) limb([post, -0.62, side], [post, -0.2, side], 0.03) }
    parts.push(new THREE.BoxGeometry(1.7, 0.5, 0.8).translate(-0.1, 0, 0).toNonIndexed(), new THREE.BoxGeometry(0.14, 0.95, 0.8).rotateZ(0.2).translate(-0.98, 0.3, 0).toNonIndexed(), new THREE.BoxGeometry(0.12, 0.55, 0.8).rotateZ(-0.4).translate(0.86, 0.22, 0).toNonIndexed())
    ball(-0.55, 0.55, 0, 0.42, 0.5, 0.38)
    ball(0.15, 0.5, 0, 0.26, 0.42, 0.26)
    ball(0.17, 1.0, 0, 0.17, 0.18, 0.17)
    parts.push(new THREE.ConeGeometry(0.16, 0.4, 7).rotateZ(0.7).translate(0.05, 1.25, 0).toNonIndexed())
    parts.forEach(part => { for (const name of Object.keys(part.attributes)) if (name !== 'position') part.deleteAttribute(name) })
    const merged = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    return merged
}

export function SleighPass({ ref }) {
    const group = useRef(null)
    const age = useRef(1e3)
    const cue = useRef(0)
    const shape = useMemo(() => team(), [])
    const dark = useMemo(() => new THREE.MeshBasicMaterial({ color: '#0a1420', transparent: true, opacity: 0, fog: false, depthWrite: false, toneMapped: false }), [])
    const nose = useGlowMaterial('#ff3a2a', 1.3)
    const dust = useGlowMaterial('#ffe0a0', 1.8)
    const path = useMemo(() => ({ curve: new THREE.QuadraticBezierCurve3(FROM, OVER, TO), at: new THREE.Vector3(), way: new THREE.Vector3() }), [])
    useLayoutEffect(() => () => { shape.dispose(); dark.dispose() }, [shape, dark])
    useImperativeHandle(ref, () => ({ fire: () => { if (age.current > LASTS) { age.current = -1.4; cue.current = 0 } } }), [])
    useFrame((_, delta) => {
        if (!group.current || age.current > 100) return
        age.current += Math.min(delta, 0.05)
        const p = age.current / LASTS
        const shown = p > 0 && p < 1
        group.current.visible = shown
        if (p >= 1) { age.current = 1e3; return }
        if (!shown) return
        // Eased in and out of the distance, riding over swells of air.
        path.curve.getPoint(p, path.at)
        path.curve.getTangent(p, path.way)
        group.current.position.copy(path.at)
        group.current.position.y += Math.sin(age.current * 2.1) * 0.5
        group.current.rotation.set(0, Math.atan2(-path.way.z, path.way.x), Math.atan2(path.way.y, Math.hypot(path.way.x, path.way.z)) + 0.05 * Math.sin(age.current * 2.1 + 1.2))
        const fade = THREE.MathUtils.smoothstep(p, 0, 0.14) * (1 - THREE.MathUtils.smoothstep(p, 0.84, 1))
        dark.opacity = 0.96 * fade
        nose.opacity = fade * (0.8 + 0.2 * Math.sin(age.current * 9))
        dust.opacity = fade * 0.5
        // Its bells, faint, three times as it goes.
        if (cue.current < 3 && p > 0.12 + cue.current * 0.24) { cue.current += 1; playMuseumSound('jingle', { at: [path.at.x, path.at.y, path.at.z], reach: 220, volume: 0.35 }) }
    })
    return <group ref={group} visible={false} scale={1.25}>
        <mesh geometry={shape} material={dark} renderOrder={-2} frustumCulled={false} />
        <sprite material={nose} position={[9.1, 0.6, 0]} scale={[2.6, 2.6, 1]} renderOrder={-1} />
        {[0, 1, 2, 3, 4].map(step => <sprite key={step} material={dust} position={[-2.2 - step * 1.9, -0.3 - step * 0.12, 0]} scale={[2.8 - step * 0.35, 0.9 - step * 0.12, 1]} renderOrder={-3} />)}
    </group>
}
