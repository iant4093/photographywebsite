/* eslint-disable react-hooks/immutability -- What passes is moved in place every frame. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { glowTexture } from '../kit'
import { playMuseumSound } from '../../museumSound'
import { assemble, cylinder } from './auroraStarshipParts'
import { prefersReducedMotion, swell } from './roomLife'
import { useMoments } from './roomMoments'

// The bridge's small moments (roomMoments): three patrol craft go by the
// windows, a handful of meteors cross ahead, the drive core clears its throat,
// or the stations run a sweep of their own accord.
const KINDS = ['patrol', 'meteors', 'pulse', 'sweep']
const CALM = ['meteors', 'pulse', 'sweep']

function craftGeometry() {
    return assemble([
        [new THREE.ConeGeometry(0.42, 3.4, 8).rotateX(-Math.PI / 2).scale(1, 0.6, 1), { p: [0, 0, -0.6], c: '#a9b4c0' }],
        [new THREE.BoxGeometry(3.4, 0.07, 1.0), { p: [0, 0, 0.8], c: '#5d6875' }], [new THREE.BoxGeometry(0.9, 0.08, 1.02), { p: [0, 0.03, 0.8], c: '#b8541c' }],
        ...[-1, 1].flatMap(side => [[new THREE.BoxGeometry(0.07, 0.8, 0.8), { p: [side * 1.7, 0.2, 1.0], r: [0, 0, side * -0.3], c: '#39424e' }], [cylinder(0.19, 0.23, 1.1, 8).rotateX(Math.PI / 2), { p: [side * 0.55, 0, 1.2], c: '#2b323b' }]]),
    ])
}
const CRAFT = 3
const METEORS = 8

// `life` ({ pulse, sweep }) is read by the core, the light strips and the stations.
export function StarshipMoments({ world, active, drive, life, metal }) {
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const moment = useMoments(world, reduced ? CALM : KINDS, active)
    const { craft, streak, flame, trail } = useMemo(() => ({
        craft: craftGeometry(), streak: new THREE.PlaneGeometry(1, 1),
        flame: new THREE.MeshBasicMaterial({ map: glowTexture(1.3), color: '#7fd0ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false, side: THREE.DoubleSide }),
        trail: new THREE.MeshBasicMaterial({ map: glowTexture(1.3), color: '#ffe2b8', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false, side: THREE.DoubleSide }),
    }), [])
    useEffect(() => () => { for (const item of [craft, streak, flame, trail]) item.dispose() }, [craft, streak, flame, trail])
    const [fleet, flames, meteors] = [useRef(null), useRef(null), useRef(null)]
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), at: new THREE.Vector3(), turn: new THREE.Quaternion(), euler: new THREE.Euler(), size: new THREE.Vector3(), told: 0 }), [])
    useFrame(({ camera }) => {
        const { matrix, at, turn, euler, size } = work
        // Nothing goes by in hyperspace.
        const clear = drive.current.warp < 0.05
        const patrol = clear ? moment.is('patrol') : null
        fleet.current.visible = flames.current.visible = Boolean(patrol)
        const now = moment.now
        const first = now && now.start !== work.told
        if (first) work.told = now.start
        if (patrol) {
            const side = patrol.roll < 0.5 ? 1 : -1
            for (let index = 0; index < CRAFT; index += 1) {
                // Up from astern past the windows and away ahead, the wingmen a little behind and above.
                const t = patrol.elapsed / 6.5 - index * 0.055
                const u = Math.min(1.2, Math.max(-0.1, t))
                at.set(side * (25 - 7 * u + (index ? (index === 1 ? 4 : -3.4) : 0)), 9.5 + 3 * u + (index ? 1.2 : 0) + 0.25 * Math.sin(patrol.elapsed * 2 + index), 46 - 210 * u)
                turn.setFromEuler(euler.set(-0.02, side * 0.03, side * (0.16 + 0.1 * Math.sin(patrol.elapsed * 1.7 + index * 2))))
                fleet.current.setMatrixAt(index, matrix.compose(at, turn, size.setScalar(1.7)))
                at.z += 3.4
                flames.current.setMatrixAt(index, matrix.compose(at, camera.quaternion, size.setScalar(3.4)))
            }
            fleet.current.instanceMatrix.needsUpdate = flames.current.instanceMatrix.needsUpdate = true
            if (first) playMuseumSound('whoosh', { at: [side * 7, 4, -4], volume: 0.45, reach: 30 })
        }
        const shower = clear ? moment.is('meteors') : null
        meteors.current.visible = Boolean(shower)
        if (shower) {
            const side = shower.roll < 0.5 ? 1 : -1
            for (let index = 0; index < METEORS; index += 1) {
                const own = (shower.roll * 91 + index * 0.618) % 1
                const t = (shower.elapsed - index * 0.75 - own * 0.5) / (1.1 + own * 0.6) * (reduced ? 0.6 : 1)
                const lit = t > 0 && t < 1 ? Math.sin(Math.PI * t) : 0
                // Down across the sky beside the photo, each on its own line.
                at.set(side * (44 + own * 46 - 34 * t), 46 - own * 14 - 26 * t, -118 + own * 30)
                turn.setFromEuler(euler.set(0, 0, side * 0.65))
                meteors.current.setMatrixAt(index, matrix.compose(at, turn, size.set((9 + own * 11) * lit + 0.001, 0.55 * lit + 0.001, 1)))
            }
            meteors.current.instanceMatrix.needsUpdate = true
        }
        const pulse = moment.is('pulse')
        // Three beats, each weaker, like something large turning over.
        life.pulse = pulse ? [0.4, 2.0, 3.4].reduce((sum, beat, index) => sum + (pulse.elapsed > beat ? (1 - index * 0.28) * Math.min(1, (pulse.elapsed - beat) * 7) * Math.exp(-(pulse.elapsed - beat) * 2.1) : 0), 0) * swell(pulse.progress, 0.02, 0.2) : 0
        if (pulse && first) playMuseumSound('room-swell', { at: [0, 4, 0], volume: 0.35, reach: 30 })
        const sweep = moment.is('sweep')
        life.sweep = sweep ? sweep.start : 0
        life.sweepRoll = sweep ? sweep.roll : 0
    })
    return <group>
        <instancedMesh ref={fleet} args={[craft, metal, CRAFT]} visible={false} frustumCulled={false} />
        <instancedMesh ref={flames} args={[streak, flame, CRAFT]} visible={false} frustumCulled={false} renderOrder={4} />
        <instancedMesh ref={meteors} args={[streak, trail, METEORS]} visible={false} frustumCulled={false} renderOrder={-3} />
    </group>
}
