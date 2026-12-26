/* eslint-disable react-hooks/immutability -- The vent's light follows the day and the alarm in place. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Glow, LightBeam, glowTexture, paintedTexture, InstanceColors } from '../kit'
import { RoomPaint } from './roomPaint'
import { Specks } from './RoomPieces'
import { VENT } from './LairRock'
import { prefersReducedMotion, useDaylight, useSeason } from './roomAmbience'
import { alarmLevel } from './LairSilo'

// What comes down the volcano's throat (its rock is in LairRock): the hour's
// own sky far above, a cold shaft of daylight or moonlight standing on the
// torpedo, and in winter snow, which melts before it reaches the deck.

const clouds = () => paintedTexture('lair-vent-day', 256, (context, size, random) => {
    context.fillStyle = '#8fb6e0'
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 60; index += 1) {
        const [x, y, r] = [random() * size, size * (0.25 + random() * 0.5), 14 + random() * 40]
        const puff = context.createRadialGradient(x, y, 0, x, y, r)
        puff.addColorStop(0, 'rgba(255,255,255,0.4)'); puff.addColorStop(1, 'rgba(255,255,255,0)')
        context.fillStyle = puff
        context.fillRect(x - r, y - r, r * 2, r * 2)
    }
})
const stars = () => paintedTexture('lair-vent-night', 256, (context, size, random) => {
    const sky = context.createRadialGradient(size * 0.6, size * 0.4, 4, size / 2, size / 2, size * 0.6)
    sky.addColorStop(0, '#5a7fc0'); sky.addColorStop(0.35, '#22386e'); sky.addColorStop(1, '#0c1736')
    context.fillStyle = sky
    context.fillRect(0, 0, size, size)
    for (let index = 0; index < 90; index += 1) {
        context.fillStyle = `rgba(230,240,255,${0.3 + random() * 0.7})`
        context.beginPath(); context.arc(random() * size, random() * size, 0.5 + random() * random() * 1.8, 0, Math.PI * 2); context.fill()
    }
    context.fillStyle = '#f4f7ff'
    context.beginPath(); context.arc(size * 0.6, size * 0.4, 17, 0, Math.PI * 2); context.fill()
})

const [BY_DAY, BY_NIGHT] = [new THREE.Color('#141d2c'), new THREE.Color('#0a0d18')]
const LAVA_LIT = new THREE.Color('#f0b088')
const FLOCK = 7
const DAY = new THREE.Color('#dcebff')
const NIGHT = new THREE.Color('#86aaff')
const FROM = [VENT.x + 0.3, 13.5, VENT.z + 0.2]
const TO = [VENT.x - 0.4, 0, VENT.z - 0.3]

// `glow` ({ value: THREE.Color }) is the light on the throat's rock, read by the ceiling's material.
export function LairVent({ alarm, glow, quality, ambience }) {
    const day = useDaylight()
    const season = useSeason()
    const { sky, pool } = useMemo(() => ({
        sky: new RoomPaint({ map: day.night > 0.5 ? stars() : clouds(), fog: false, side: THREE.DoubleSide }),
        pool: new RoomPaint({ map: glowTexture(1.1), color: '#a8c6ff', transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    }), [day])
    useEffect(() => () => { sky.dispose(); pool.dispose() }, [sky, pool])
    // Birds by day, bats by night, wheeling in the mouth of it: one pair of wings each.
    const reduced = useMemo(() => prefersReducedMotion(), [])
    const flock = useRef(null)
    const { wings, dark } = useMemo(() => {
        const wings = new THREE.BufferGeometry()
        wings.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.17, 0.2, 0, 0.09, 0, 0, -0.03, 0.2, 0, 0.09, 0.5, 0, -0.13, 0.1, 0, 0.0, 0, 0, 0.17, -0.2, 0, 0.09, 0, 0, -0.03, -0.2, 0, 0.09, -0.5, 0, -0.13, -0.1, 0, 0.0, 0.035, 0, 0.0, -0.035, 0, 0.0, 0, 0, -0.2], 3))
        wings.computeVertexNormals()
        return { wings, dark: new RoomPaint({ side: THREE.DoubleSide, toneMapped: false, fog: false }) }
    }, [])
    useEffect(() => () => { wings.dispose(); dark.dispose() }, [wings, dark])
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), at: new THREE.Vector3(), turn: new THREE.Quaternion(), euler: new THREE.Euler(), size: new THREE.Vector3() }), [])
    useFrame(({ clock }) => {
        // Far: the sky itself slides over. Between: wings, no two on one round. Near: the falling snow.
        // (With reduced motion they soar slowly, and hardly beat.)
        const at = clock.elapsedTime * (reduced ? 0.35 : 1)
        // Now and then the whole flock drops into the room, wheels round the beam and goes up again (LairLife).
        const swoop = ambience.swoop
        // Black against the sky; down here the lava lights their undersides.
        dark.color.copy(day.night > 0.5 ? BY_NIGHT : BY_DAY).lerp(LAVA_LIT, swoop)
        sky.map.offset.set(at * 0.0035, at * 0.0012)
        for (let index = 0; index < FLOCK; index += 1) {
            const way = index % 2 ? 1 : -1
            const round = (at * (0.42 + index * 0.07) + 7 * swoop) * way + index * 2.1
            const r = THREE.MathUtils.lerp(0.85 + 0.35 * Math.sin(at * 0.31 + index * 1.7), 2.0 + 0.24 * index, swoop)
            const beat = Math.sin(at * (day.night > 0.5 ? 17 : 7) + index * 2.6) * (Math.sin(at * 0.5 + index) > 0.3 ? 0.25 : 1)
            work.at.set(VENT.x * (1 - swoop) + Math.cos(round) * r, THREE.MathUtils.lerp(11.4 + index * 0.5, 4.3 + index * 0.22, swoop) + 0.3 * Math.sin(at * 0.7 + index), THREE.MathUtils.lerp(VENT.z, -9, swoop) + Math.sin(round) * r)
            work.euler.set(0, -round + (index % 2 ? 0 : Math.PI), (0.35 + 0.5 * swoop) * (index % 2 ? 1 : -1))
            // Foreshortened as they beat: seen from right below, that is all a wingbeat is.
            const span = 0.8 + 0.5 * swoop
            work.size.set(span * (0.4 + 0.6 * Math.abs(beat)), span, span)
            flock.current.setMatrixAt(index, work.matrix.compose(work.at, work.turn.setFromEuler(work.euler), work.size))
        }
        flock.current.instanceMatrix.needsUpdate = true
        // Cloud or thin smoke crossing the sun, slowly and never quite twice the same.
        const t = clock.elapsedTime
        const veil = 0.86 + 0.09 * Math.sin(t * 0.31) + 0.05 * Math.sin(t * 0.83 + 1)
        const level = veil * (0.72 + 0.28 * day.strength) * (1 - 0.65 * alarmLevel(alarm))
        glow.value.copy(NIGHT).lerp(DAY, day.strength).multiplyScalar(level)
        pool.opacity = 0.34 * level
    })
    return <group userData={{ dynamic: true }}>
        <mesh material={sky} position={[VENT.x, VENT.top - 0.6, VENT.z]} rotation={[Math.PI / 2, 0, 0]}><circleGeometry args={[2.6, 28]} /></mesh>
        <instancedMesh ref={flock} args={[wings, dark, FLOCK]} frustumCulled={false}><InstanceColors count={FLOCK} /></instancedMesh>
        <LightBeam from={FROM} to={TO} radiusFrom={1.05} radiusTo={1.75} color={day.night > 0.5 ? '#7fa4ff' : '#c4dcff'} opacity={0.2} />
        <Glow position={[VENT.x, 10.6, VENT.z]} color="#9cc0ff" size={4.6} opacity={0.28} />
        <mesh material={pool} position={[TO[0], 0.014, TO[2]]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}><planeGeometry args={[5.2, 5.2]} /></mesh>
        <Specks kind={season.snow ? 'snow' : 'dust'} count={quality === 'high' ? 130 : 50} low={[VENT.x - 1.4, 1.6, VENT.z - 1.4]} high={[VENT.x + 1.2, 12, VENT.z + 1.2]}
            size={season.snow ? 0.075 : 0.045} speed={season.snow ? 0.55 : 0.4} color="#eaf2ff" opacity={0.85} seed={29} />
    </group>
}
