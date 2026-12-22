/* eslint-disable react-hooks/immutability -- Lights, uniforms, fog and the garden's shared state are written in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Particles } from '../kit'
import { ZEN_AIR } from './forestFoliage'
import { FallingLeaves } from './ForestAir'
import { playMuseumSound } from '../../museumSound'
import {
    bodyGeometry, findMaterials, happeningMarks, occurrenceRandom, prefersReducedMotion, setFlare, setLight, skyUniforms, smooth, swell,
    tintFog, useDaylight, useHappenings, useNightShade, usePuffs, useRoomLights, useSeason,
} from './roomAmbience'
import { Flare } from './roomAmbienceParts'
import './roomAmbienceSounds'
import { prebuildWhenIdle, prebuilt } from './roomPrebuild'
import { WATER_Y, koiGeometry, koiMaterial, pondBedY } from './zenShapes'
import { detailed } from './roomSurfaces'
import { bead, bendLeg, skin, whole } from './forestAnimals'

// The Moon Garden through the day and the year, and its visitors: a heron
// dropping in to fish at the pond, a breeze that rings the wind chime and
// ripples the water, a koi leaping, and (rarely) sky lanterns rising from
// behind the pavilion. By day it is a quiet morning or afternoon garden;
// after dark, the moon and the lanterns carry it as it was designed.

const HAPPENINGS = [
    { id: 'zen-heron', every: 330, seconds: 30 },
    { id: 'zen-breeze', every: 200, seconds: 12 },
    { id: 'zen-koi', every: 260, seconds: 8 },
    { id: 'zen-skylanterns', every: 3600, seconds: 42 },
]

const POND = { x: -6.5, z: -11.5, rx: 3.1, rz: 2.5 }

// ------------------------------------------------------------------ heron

// A grey heron, built facing +z with its feet at the origin: a slim body, a
// neck in two lengths that folds to an S, wings in two lengths (arm and hand)
// ending in dark fingers, and jointed legs.
function heronParts() {
    const grey = new THREE.Color('#8b97a3')
    const slate = new THREE.Color('#353c46')
    const white = new THREE.Color('#eef0ee')
    const horn = '#d9a53a'
    const streak = (x, y, z) => 0.5 + 0.5 * Math.sin(x * 90 + Math.sin(z * 40) * 2) * Math.sin(z * 26 + y * 30)
    const body = whole([
        skin([[0, 0.735, -0.4, 0.012, 0.01, 0.01], [0, 0.78, -0.31, 0.055, 0.03, 0.026], [0, 0.835, -0.18, 0.095, 0.07, 0.075], [0, 0.89, -0.02, 0.115, 0.1, 0.115], [0, 0.95, 0.12, 0.1, 0.09, 0.115], [0, 1.02, 0.21, 0.062, 0.062, 0.08], [0, 1.07, 0.25, 0.035, 0.035, 0.04]],
            (colour, x, y, z) => {
                const under = smooth(0.02, -0.06, y - (0.93 + z * 0.4))
                colour.copy(grey).lerp(white, under).multiplyScalar(0.86 + 0.2 * streak(x, y, z)).lerp(slate, smooth(-0.2, -0.36, z) * 0.7 + under * smooth(0.02, 0, Math.abs(Math.abs(x) - 0.045)) * 0.6)
            }, { radial: 16, steps: 5 }),
    ])
    const throat = (colour, x, y, z) => colour.copy(white).lerp(grey, smooth(0.0, -0.05, z) * 0.55).lerp(slate, smooth(0.014, 0.006, Math.abs(x)) * smooth(0, 0.02, z) * (0.5 + 0.5 * Math.sin(y * 95)))
    return {
        body,
        // The lower neck from the shoulders, the upper neck and head on its end.
        neck: skin([[0, -0.03, -0.03, 0.045, 0.05, 0.05], [0, 0.05, 0.03, 0.036, 0.038, 0.038], [0, 0.15, 0.045, 0.028, 0.03, 0.03], [0, 0.25, 0.01, 0.025, 0.026, 0.026], [0, 0.275, 0.0, 0.02, 0.02, 0.02]], throat, { radial: 12, steps: 4 }),
        head: whole([
            skin([[0, -0.02, 0.0, 0.021, 0.021, 0.021], [0, 0.06, -0.012, 0.024, 0.025, 0.025], [0, 0.16, 0.0, 0.022, 0.024, 0.024], [0, 0.225, 0.02, 0.024, 0.026, 0.026], [0, 0.25, 0.03, 0.02, 0.02, 0.02]], throat, { radial: 12, steps: 4 }),
            skin([[0, 0.245, -0.03, 0.01, 0.012, 0.012], [0, 0.25, 0.0, 0.03, 0.03, 0.03], [0, 0.25, 0.045, 0.034, 0.032, 0.032], [0, 0.243, 0.09, 0.023, 0.021, 0.022], [0, 0.239, 0.11, 0.014, 0.013, 0.014]],
                (colour, x, y, z) => colour.copy(white).lerp(slate, smooth(0.017, 0.022, y - 0.245 - Math.max(0, z - 0.06) * 0.2) * smooth(0.012, 0.02, Math.abs(x)) + smooth(0.0, -0.025, z) * 0.9), { radial: 14, steps: 4 }),
            // The dagger of its bill, and two black plumes trailing off the nape.
            skin([[0, 0.239, 0.1, 0.0125, 0.012, 0.012], [0, 0.236, 0.17, 0.009, 0.009, 0.009], [0, 0.232, 0.245, 0.0012, 0.0012, 0.0012]], colour => colour.set(horn), { radial: 8, steps: 2 }),
            ...[-1, 1].map(side => skin([[side * 0.012, 0.262, -0.012, 0.005, 0.004, 0.004], [side * 0.015, 0.25, -0.07, 0.005, 0.003, 0.003], [side * 0.018, 0.215, -0.13, 0.001, 0.001, 0.001]], colour => colour.copy(slate).multiplyScalar(0.4), { radial: 5, steps: 3 })),
            ...[-1, 1].map(side => bead([side * 0.0285, 0.255, 0.063], 0.0075, '#f0c030')),
            ...[-1, 1].map(side => bead([side * 0.0325, 0.256, 0.065], 0.0042, '#0a0806')),
        ]),
        thigh: skin([[0, 0.06, 0, 0.03, 0.04, 0.05], [0, -0.03, 0, 0.022, 0.028, 0.03], [0, -0.13, 0, 0.0095, 0.01, 0.01], [0, -0.39, 0, 0.0085, 0.0085, 0.0085], [0, -0.41, 0, 0.0115, 0.0115, 0.0115], [0, -0.425, 0, 0.008, 0.008, 0.008]],
            (colour, x, y) => colour.set('#8d7f4c').lerp(white, smooth(-0.12, -0.05, y)), { radial: 8, steps: 2 }),
        shin: whole([
            skin([[0, 0.01, 0, 0.009, 0.009, 0.009], [0, -0.38, 0, 0.0075, 0.0075, 0.0075], [0, -0.41, 0, 0.009, 0.009, 0.009]], colour => colour.set('#8d7f4c'), { radial: 7, steps: 1 }),
            ...[-0.5, 0, 0.5, Math.PI].map(turn => skin([[0, -0.41, 0, 0.006, 0.005, 0.005], [Math.sin(turn) * 0.05, -0.412, Math.cos(turn) * 0.05, 0.005, 0.004, 0.004], [Math.sin(turn) * 0.095, -0.414, Math.cos(turn) * 0.095, 0.0015, 0.0015, 0.0015]], colour => colour.set('#7a6d40'), { radial: 5, steps: 1 })),
        ]),
        // Wings lie along +x, chord along z; the arm carries the secondaries, the hand the dark primaries.
        arm: feathered(0.46, 0.3, 0.27, grey, slate, 7, 0),
        hand: feathered(0.5, 0.27, 0.05, slate, slate, 8, 0.75),
    }
}

// A stretch of wing: overlapping feathers fanned back from a leading edge,
// “sweep” swinging the outer ones round to point along the wing.
function feathered(length, root, tip, near, far, count, sweep) {
    const parts = []
    const tone = new THREE.Color()
    const quill = (at, angle, reach, width, drop, colour) => {
        const blade = new THREE.PlaneGeometry(width, reach, 2, 4).rotateX(-Math.PI / 2).translate(0, 0, -reach / 2)
        const position = blade.getAttribute('position')
        for (let index = 0; index < position.count; index += 1) {
            const back = -position.getZ(index) / reach
            position.setX(index, position.getX(index) * (1 - 0.75 * Math.max(0, back - 0.75) / 0.25))
            position.setY(index, 0.02 * Math.sin(Math.PI * back) - 0.012 * Math.abs(position.getX(index)) / width - drop)
        }
        blade.rotateY(angle).translate(at, 0, 0.05)
        parts.push([blade, (out, x, y, z) => out.copy(colour).multiplyScalar(0.8 + 0.35 * (0.5 + 0.5 * Math.sin(x * 60 + z * 12)))])
    }
    for (let index = 0; index < count; index += 1) {
        const t = index / (count - 1)
        tone.copy(near).lerp(far, t * 0.8)
        quill(t * length, -sweep * t * 1.5, THREE.MathUtils.lerp(root, sweep ? root * 1.25 : tip * 1.05, t), length / count * 1.9, 0.004 * index, tone.clone().lerp(far, 0.45))
        // Coverts: a paler, shorter row over their roots.
        quill(t * length * 0.92, -sweep * t, root * 0.5, length / count * 1.9, -0.012 + 0.002 * index, tone.clone().lerp(WING_PALE, sweep ? 0.12 : 0.35))
    }
    // The leading edge, rounded.
    parts.push([new THREE.CylinderGeometry(0.02 - 0.008 * (sweep ? 1 : 0), 0.026 - 0.008 * (sweep ? 1 : 0), length, 7).rotateZ(-Math.PI / 2).translate(length / 2, 0, 0.055), `#${near.clone().lerp(WING_PALE, 0.25).getHexString()}`])
    return bodyGeometry(parts)
}
const WING_PALE = new THREE.Color('#a9b3bd')

// It wades in the shallows near the bank, its feet on the sunken pond's bed.
const HERON_LAND = new THREE.Vector3(-5.2, 0, -9.6)
const bedAt = (x, z) => pondBedY(x, z, POND.x, POND.z, POND.rx, POND.rz)
HERON_LAND.y = bedAt(HERON_LAND.x, HERON_LAND.z)
// It comes from far off over the bamboo on the left, clear of the bridge, and
// leaves the way it faces: out over the path and the cherry tree.
const HERON_FROM = new THREE.Vector3(-36, 14, 6)
const HERON_AWAY = new THREE.Vector3(36, 18, -20)
const HERON_MARKS = [{ at: 1.5, sound: 'heron-call', volume: 0.8 }, { at: 5.4, sound: 'wingbeats', volume: 0.7 }, { at: 13.1, sound: 'plip', volume: 0.9 },
    { at: 22.2, sound: 'wingbeats', volume: 0.8 }, { at: 22.8, sound: 'heron-call', volume: 0.6 }]

function Heron({ life, active, garden }) {
    const heron = useRef(null)
    const trunk = useRef(null)
    const neck = useRef(null)
    const head = useRef(null)
    const legs = useRef([])
    const wings = useRef([])
    const parts = prebuilt('zen-heron', heronParts)
    const material = useMemo(() => detailed('fur', { vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }, { tile: 0.04, mottle: 0.15, bump: 0.25 }), [])
    useLayoutEffect(() => () => material.dispose(), [material])
    const work = useMemo(() => ({ point: new THREE.Vector3(), ahead: new THREE.Vector3(), control: new THREE.Vector3(), bank: 0, yaw: null, start: null, beat: 0 }), [])
    const marks = useRef({})
    // A bezier glide between two points, with a control point lifted above.
    const glide = (from, to, lift, t, target) => {
        work.control.lerpVectors(from, to, 0.5).setY(Math.max(from.y, to.y) + lift)
        const u = 1 - t
        return target.set(
            u * u * from.x + 2 * u * t * work.control.x + t * t * to.x,
            u * u * from.y + 2 * u * t * work.control.y + t * t * to.y,
            u * u * from.z + 2 * u * t * work.control.z + t * t * to.z)
    }
    useFrame(({ clock }, delta) => {
        const group = heron.current
        if (!group) return
        const now = life.get('zen-heron')
        group.visible = Boolean(now)
        if (!now) {
            happeningMarks(null, marks.current)
            return
        }
        const e = now.elapsed
        const { point, ahead } = work
        let flying = 0
        if (e < 6.4) {
            // In over the fence, gliding down to the pond's edge.
            const t = smooth(0, 6.4, e)
            glide(HERON_FROM, HERON_LAND, -1.5, t, point)
            glide(HERON_FROM, HERON_LAND, -1.5, Math.min(1, t + 0.02), ahead)
            flying = 1 - smooth(5.6, 6.4, e)
        } else if (e > 22.4) {
            const t = smooth(22.4, 30, e)
            glide(HERON_LAND, HERON_AWAY, 1, t, point)
            glide(HERON_LAND, HERON_AWAY, 1, Math.min(1, t + 0.02), ahead)
            flying = smooth(22.4, 23, e)
        } else {
            // Wading: a slow step now and then along the edge.
            const wade = smooth(9, 11, e) * 0.25 + smooth(16, 18.5, e) * 0.3
            point.copy(HERON_LAND)
            point.x += wade * 0.6
            point.z -= wade * 0.4
            point.y = bedAt(point.x, point.z)
            ahead.set(point.x + 0.6, point.y, point.z - 0.4)
        }
        group.position.copy(point)
        const dt = Math.min(delta, 0.05)
        if (Math.hypot(point.x - ahead.x, point.z - ahead.z) > 1e-3) {
            // Turning round to its new way, never snapping, and banking into it.
            const yaw = Math.atan2(ahead.x - point.x, ahead.z - point.z)
            if (work.yaw === null || work.start !== now.start) work.yaw = yaw
            work.start = now.start
            const turn = Math.atan2(Math.sin(yaw - work.yaw), Math.cos(yaw - work.yaw)) * Math.min(1, dt * 3.5)
            work.yaw += turn
            work.bank += (THREE.MathUtils.clamp(turn / Math.max(dt, 1e-3) * 0.5, -0.5, 0.5) - work.bank) * Math.min(1, dt * 3)
            group.rotation.set(0, work.yaw, work.bank * -flying)
        }
        // Flaring: just before it lands it rears back and beats hard.
        const flare = smooth(4.7, 5.7, e) * (1 - smooth(6.1, 6.6, e))
        const leaving = smooth(22, 22.4, e) * (1 - smooth(22.9, 23.8, e))
        // A crouch before the spring, and a slow breath while it waits.
        const crouch = smooth(21.4, 22.1, e) * (1 - smooth(22.3, 22.7, e))
        const strike = smooth(12.75, 12.98, e) * (1 - smooth(13.15, 14.1, e))
        const wading = 1 - flying
        const beatSpeed = 4.6 + 3.2 * Math.max(flare, leaving)
        work.beat += dt * beatSpeed
        const beat = Math.sin(work.beat)
        const late = Math.sin(work.beat - 0.9)
        // Long glides between the beats on the way down.
        const effort = e < 6.4 ? 0.35 + 0.65 * Math.max(flare, smooth(-0.2, 0.5, Math.sin(e * 1.7))) : 1
        if (trunk.current) {
            trunk.current.rotation.x = flying * 0.38 - 0.75 * flare + 0.42 * strike - 0.12 * crouch
            trunk.current.position.y = -0.09 * crouch - 0.05 * strike - flying * 0.035 * beat * effort + wading * 0.004 * Math.sin(clock.elapsedTime * 1.6)
        }
        // Legs: feet planted, one lifted high and set down slowly on each step; trailing behind in flight.
        legs.current.forEach((leg, index) => {
            if (!leg?.thigh || !leg.shin) return
            const step = index ? smooth(9, 11, e) : smooth(16, 18.5, e)
            const lift = Math.sin(Math.PI * step)
            const drop = trunk.current?.position.y ?? 0
            bendLeg(leg.thigh, leg.shin, [0.42, 0.41], (index ? 0.05 : -0.05) + 0.16 * lift, -0.82 - drop + 0.26 * lift, -1)
            leg.thigh.rotation.x = THREE.MathUtils.lerp(leg.thigh.rotation.x - (trunk.current?.rotation.x ?? 0), 1.2 - 1.0 * flare, flying)
            leg.shin.rotation.x = THREE.MathUtils.lerp(leg.shin.rotation.x, 0.12, flying)
        })
        // Wings: the arm leads, the hand follows late and folds on the way up; shut flat along its back while it stands.
        const spread = flying * flying * (3 - 2 * flying)
        wings.current.forEach((wing, index) => {
            if (!wing?.arm || !wing.hand) return
            const side = index ? -1 : 1
            const rise = 0.12 + 0.62 * beat * effort + 0.2 * flare
            wing.arm.scale.set(side, 1, 1)
            wing.arm.rotation.set(0.12 * late * effort * spread - 0.3 * flare, side * THREE.MathUtils.lerp(1.36, 0.08, spread), side * THREE.MathUtils.lerp(-0.16, rise, spread), 'YXZ')
            wing.hand.rotation.set(0, THREE.MathUtils.lerp(2.5, 0.12 + 0.3 * Math.max(0, beat) * effort, spread), THREE.MathUtils.lerp(0.1, -0.1 + 0.42 * late * effort - 0.12, spread), 'YXZ')
        })
        // The neck: folded into its shoulders in flight, an S while it watches (leaning a little further over the
        // water before it strikes), then straight as a spear.
        if (neck.current && head.current) {
            const aim = smooth(11.6, 12.7, e) * (1 - smooth(13.6, 15, e))
            const tuck = Math.max(flying * (1 - flare * 0.5), 0)
            const watch = Math.sin(e * 0.7) * 0.05 * wading
            neck.current.rotation.x = -0.25 + 0.35 * aim + 1.15 * strike - 0.95 * tuck + watch
            head.current.rotation.x = 0.3 + 0.25 * aim - 0.3 * strike + 1.75 * tuck - (flying * 0.38 - 0.75 * flare) * 0.6
            head.current.rotation.y = wading * (1 - aim) * 0.55 * Math.sin(e * 0.55) * (1 - strike)
        }
        if (!active) return
        happeningMarks(now, marks.current, HERON_MARKS, mark => {
            playMuseumSound(mark.sound, { at: [point.x, point.y + 1, point.z], volume: mark.volume, reach: 40 })
            // The strike leaves rings on the pond.
            if (mark.sound === 'plip') garden.drop(point.x, point.z + 0.45, clock.elapsedTime, 1)
        })
    })
    const legAt = index => element => { (legs.current[index] ??= {}).thigh = element }
    const shinAt = index => element => { (legs.current[index] ??= {}).shin = element }
    const armAt = index => element => { (wings.current[index] ??= {}).arm = element }
    const handAt = index => element => { (wings.current[index] ??= {}).hand = element }
    return <group ref={heron} name="heron" visible={false}>
        <group ref={trunk}>
            <mesh geometry={parts.body} material={material} />
            <group ref={neck} position={[0, 1.04, 0.225]}>
                <mesh geometry={parts.neck} material={material} />
                <group ref={head} position={[0, 0.26, 0.005]}><mesh geometry={parts.head} material={material} /></group>
            </group>
            {[-1, 1].map((side, index) => <group key={side} ref={legAt(index)} position={[side * 0.05, 0.82, -0.02]}>
                <mesh geometry={parts.thigh} material={material} />
                <group ref={shinAt(index)} position={[0, -0.42, 0]}><mesh geometry={parts.shin} material={material} /></group>
            </group>)}
            {[0, 1].map(index => <group key={index} ref={armAt(index)} position={[index ? -0.075 : 0.075, 0.99, 0.1]}>
                <mesh geometry={parts.arm} material={material} />
                <group ref={handAt(index)} position={[0.45, 0, 0.02]}><mesh geometry={parts.hand} material={material} /></group>
            </group>)}
        </group>
    </group>
}

// Built in idle time once this module has loaded, kept for later visits.
prebuildWhenIdle([() => prebuilt('zen-heron', heronParts)])

// ------------------------------------------------------------------- koi

// A koi leaping clear of the water and back in, with spray and rings.
const KOI_MARKS = [{ at: 1.9, sound: 'plip', volume: 0.7 }, { at: 3.05, sound: 'splash', volume: 0.35 }, { at: 5.4, sound: 'plip', volume: 0.5 }]

function KoiLeap({ life, active, garden }) {
    const koi = useRef(null)
    const body = useMemo(() => koiGeometry(0, 9.1), [])
    const material = useMemo(() => koiMaterial({ emissive: '#ffffff', emissiveIntensity: 0.05 }), [])
    useLayoutEffect(() => () => { body.dispose(); material.dispose() }, [body, material])
    const spray = usePuffs({ count: 40, color: '#dfe8ff', size: 0.09, opacity: 0.85, emit: 0.15, life: 0.9, drift: [0, 0.5, 0], spread: [0.25, 0.1, 0.25],
        lift: -2.2, grow: 0, seed: 41, additive: true })
    const marks = useRef({})
    const work = useMemo(() => ({ from: new THREE.Vector3(), to: new THREE.Vector3() }), [])
    useFrame(({ clock }) => {
        const group = koi.current
        if (!group) return
        const now = life.get('zen-koi')
        if (!now) {
            group.visible = false
            spray.userData.setAge(-1)
            happeningMarks(null, marks.current)
            return
        }
        // Where: somewhere in the open water either side of the bridge.
        const side = occurrenceRandom(now, 1) < 0.5 ? -1 : 1
        const a = (occurrenceRandom(now, 2) - 0.5) * 2.2
        const { from, to } = work
        from.set(POND.x + Math.sin(a) * POND.rx * 0.45, WATER_Y, POND.z + side * POND.rz * 0.55)
        const heading = occurrenceRandom(now, 3) * Math.PI * 2
        to.set(from.x + Math.cos(heading) * 1.1, WATER_Y, from.z + Math.sin(heading) * 0.5)
        const t = (now.elapsed - 1.9) / 1.15
        group.visible = t > 0 && t < 1
        if (group.visible) {
            group.position.lerpVectors(from, to, t)
            group.position.y = WATER_Y + Math.sin(Math.PI * t) * 0.62
            group.rotation.set(Math.cos(Math.PI * t) * 0.95, Math.atan2(to.x - from.x, to.z - from.z) + Math.PI, 0.5 * Math.sin(t * 5), 'YXZ')
            // Thrashing as it leaves the water, arched over the top.
            material.userData.swim.value.set(clock.elapsedTime * 26, 1.1 - 0.5 * Math.sin(Math.PI * t), 0.9 * Math.sin(Math.PI * t))
        }
        spray.material.uniforms.origin.value.copy(now.elapsed < 2.6 ? from : to)
        spray.userData.setAge(now.elapsed < 2.6 ? now.elapsed - 1.9 : now.elapsed - 3.05)
        if (!active) return
        happeningMarks(now, marks.current, KOI_MARKS, mark => {
            const at = mark.at < 2.6 ? from : to
            playMuseumSound(mark.sound, { at: at.toArray(), volume: mark.volume, reach: 18 })
            garden.drop(at.x, at.z, clock.elapsedTime, mark.at > 5 ? 0.5 : 1)
        })
    })
    return <>
        <group ref={koi} visible={false}>
            <mesh geometry={body} material={material} scale={1.15} />
        </group>
        <primitive object={spray} />
    </>
}

// ---------------------------------------------------------------- breeze

// A breeze through the garden: it rings the wind chime under the eaves,
// ripples the pond, tosses the bamboo and carries a drift of petals.
const CHIME = [-4.15, 5.06, -21.95]
const BREEZE_MARKS = [{ at: 0.2, sound: 'wind-gust', volume: 0.55, at3: [8, 3, -12] }, { at: 1.6, sound: 'chime', volume: 0.9, at3: CHIME },
    { at: 3, sound: 'rustle', volume: 0.6, at3: [10, 3, -14] }, { at: 4.8, sound: 'chime', volume: 0.6, at3: CHIME }]

function Breeze({ life, active, garden, season }) {
    const chime = useRef(null)
    const colours = season.leaves ? ['#d8341e', '#ff8a3a'] : ['#f6c3d5', '#ffffff']
    const petals = usePuffs({ count: 80, color: colours[0], colorB: colours[1], size: 0.16, opacity: 0.95, emit: 4, life: 7, drift: [-15, -0.4, -2],
        spread: [2.5, 1.4, 4], lift: -0.04, grow: 0, seed: 51, petal: true })
    useLayoutEffect(() => { petals.material.uniforms.origin.value.set(7.5, 3.6, -10) }, [petals])
    const marks = useRef({})
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        const now = life.get('zen-breeze')
        const gust = now && !reduced ? swell(now.progress, 0.18, 0.35) : 0
        garden.breeze = gust
        // Every plant and falling petal reads the garden's air: a gust runs in from the right.
        ZEN_AIR.time.value = clock.elapsedTime
        ZEN_AIR.wind.value.set(gust, now ? -18 + 36 * smooth(0.6, 9, now.elapsed) : -100, -1, reduced ? 0.25 : 0.8)
        // The chime swings gently always, and dances in the breeze.
        if (chime.current) {
            const t = clock.elapsedTime
            chime.current.rotation.z = 0.04 * Math.sin(t * 1.3) + gust * 0.35 * Math.sin(t * 4.1)
            chime.current.rotation.x = 0.03 * Math.sin(t * 0.9) + gust * 0.22 * Math.sin(t * 3.3 + 1)
        }
        petals.userData.setAge(now && !reduced ? now.elapsed - 1 : -1)
        if (!now || !active) {
            happeningMarks(null, marks.current)
            return
        }
        happeningMarks(now, marks.current, BREEZE_MARKS, mark => playMuseumSound(mark.sound, { at: mark.at3, volume: mark.volume, reach: 30, wet: 0.45 }))
    })
    const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#cfe4ff', roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.75, emissive: '#3a5a7a',
        emissiveIntensity: 0.4, side: THREE.DoubleSide }), [])
    const paper = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f2e8d0', roughness: 0.9, side: THREE.DoubleSide, emissive: '#3a3020', emissiveIntensity: 0.5 }), [])
    useLayoutEffect(() => () => { glass.dispose(); paper.dispose() }, [glass, paper])
    return <>
        {/* Furin: a glass bell with a paper strip, hung from the eaves. */}
        <group ref={chime} position={CHIME}>
            <mesh material={paper} position={[0, -0.1, 0]}><cylinderGeometry args={[0.003, 0.003, 0.2, 3]} /></mesh>
            <mesh material={glass} position={[0, -0.24, 0]}><sphereGeometry args={[0.075, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55]} /></mesh>
            <mesh material={paper} position={[0, -0.47, 0]}><planeGeometry args={[0.07, 0.3]} /></mesh>
        </group>
        <primitive object={petals} />
    </>
}

// ------------------------------------------------------------ sky lanterns

// Paper lanterns released from behind the pavilion, rising slowly toward
// the moon and drifting apart until they are sparks.
const SKY_LANTERNS = 9

function SkyLanterns({ life, active }) {
    const lanterns = useRef([])
    const glows = useRef([])
    const paper = useMemo(() => {
        const points = []
        for (let index = 0; index <= 10; index += 1) {
            const t = index / 10
            points.push(new THREE.Vector2(0.17 + 0.07 * Math.sin(Math.PI * t * 0.9), t * 0.46 - 0.23))
        }
        return new THREE.LatheGeometry(points, 16)
    }, [])
    const materials = useMemo(() => Array.from({ length: SKY_LANTERNS }, () => new THREE.MeshBasicMaterial({ color: '#ffb468', transparent: true, opacity: 0,
        toneMapped: false, side: THREE.DoubleSide, depthWrite: false })), [])
    useLayoutEffect(() => () => { paper.dispose(); materials.forEach(material => material.dispose()) }, [paper, materials])
    const marks = useRef({})
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        const now = life.get('zen-skylanterns')
        lanterns.current.forEach((lantern, index) => {
            if (!lantern) return
            if (!now) {
                lantern.visible = false
                setFlare(glows.current[index], 0)
                return
            }
            const r = salt => occurrenceRandom(now, index * 5 + salt)
            const age = now.elapsed - 1.5 - index * 1.1 - r(1) * 1.2
            lantern.visible = age > 0
            if (!lantern.visible) {
                setFlare(glows.current[index], 0)
                return
            }
            const rise = age * (0.38 + 0.14 * r(2)) + age * age * 0.005
            const x = (r(3) - 0.5) * 8 + Math.sin(age * 0.4 + index) * 0.4 + age * (r(4) - 0.5) * 0.6
            // From the gap between the pavilion's back eave and the fence, clear of both.
            const z = -28.0 - age * (0.25 + 0.2 * r(5))
            lantern.position.set(x, 4.4 + rise, z)
            lantern.rotation.z = Math.sin(age * 0.7 + index) * 0.06
            const flicker = reduced ? 1 : 0.9 + 0.1 * Math.sin(clock.elapsedTime * (7 + index) + index)
            const fade = smooth(0, 2, age) * (1 - smooth(now.seconds - 8, now.seconds, now.elapsed))
            materials[index].opacity = 0.92 * fade
            materials[index].color.setRGB(1, 0.62 + 0.1 * flicker, 0.33)
            setFlare(glows.current[index], 0.8 * fade * flicker)
        })
        if (!now || !active) {
            happeningMarks(null, marks.current)
            return
        }
        happeningMarks(now, marks.current, LANTERN_MARKS, mark => playMuseumSound(mark.sound, { at: [0, 4, -27], volume: mark.volume, reach: 40, wet: 0.5 }))
    })
    return <group>
        {materials.map((material, index) => <group key={index} ref={element => { lanterns.current[index] = element }} visible={false} scale={1.25}>
            <mesh geometry={paper} material={material} />
            <Flare ref={element => { glows.current[index] = element }} position={[0, -0.12, 0]} color="#ffa64a" size={2.2} />
        </group>)}
    </group>
}
const LANTERN_MARKS = [{ at: 1.8, sound: 'lantern-rise', volume: 0.8 }, { at: 4, sound: 'temple-bell', volume: 0.35 }, { at: 12, sound: 'lantern-rise', volume: 0.5 }]

// ----------------------------------------------------------- the season

// Late December: little lanterns floating on the pond. Spring and autumn:
// petals or maple leaves drifting across the whole garden.
const FLOATING = 5
// One toro nagashi: four paper sides glowing from the candle inside, on a wooden float with corner posts.
function floatingLantern() {
    const paper = (colour, x, y) => colour.setRGB(1, 0.86, 0.6).lerp(PAPER_EDGE, smooth(0.035, 0.11, Math.abs(y - 0.075)) * 0.85)
    return bodyGeometry([
        ...[0, 1, 2, 3].map(side => [new THREE.PlaneGeometry(0.15, 0.17, 1, 6).translate(0, 0.095, 0.076).rotateY(side * Math.PI / 2), paper]),
        ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => [new THREE.BoxGeometry(0.013, 0.19, 0.013), '#4a2a14', [a * 0.078, 0.095, b * 0.078]]),
        [new THREE.BoxGeometry(0.21, 0.024, 0.21), '#6a4022', [0, 0, 0]],
    ])
}
const PAPER_EDGE = new THREE.Color('#d8641e')

function FloatingLanterns() {
    const mesh = useRef(null)
    const glows = useRef([])
    const geometry = useMemo(() => floatingLantern(), [])
    const material = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide }), [])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    const work = useMemo(() => ({ matrix: new THREE.Matrix4(), at: new THREE.Vector3(), turn: new THREE.Euler(), quaternion: new THREE.Quaternion(), one: new THREE.Vector3(1.15, 1.15, 1.15) }), [])
    useFrame(({ clock }) => {
        if (!mesh.current) return
        const t = clock.elapsedTime
        const { matrix, at, turn, quaternion, one } = work
        for (let index = 0; index < FLOATING; index += 1) {
            const a = t * 0.04 * (index % 2 ? 1 : -1) + index * 1.26
            at.set(POND.x + Math.cos(a) * POND.rx * (0.45 + 0.08 * (index % 3)), WATER_Y + 0.012 + 0.007 * Math.sin(t * 1.3 + index), POND.z + Math.sin(a) * POND.rz * (0.5 + 0.06 * (index % 2)))
            // Riding the swell, turning idly.
            turn.set(0.05 * Math.sin(t * 1.1 + index * 2), a * 1.6 + 0.3 * Math.sin(t * 0.21 + index), 0.05 * Math.sin(t * 1.4 + index * 1.3))
            mesh.current.setMatrixAt(index, matrix.compose(at, quaternion.setFromEuler(turn), one))
            const glow = glows.current[index]
            if (!glow) continue
            glow.position.set(at.x, at.y + 0.12, at.z)
            setFlare(glow, 0.5 + 0.05 * Math.sin(t * 8.1 + index * 2) + 0.04 * Math.sin(t * 13.7 + index))
        }
        mesh.current.instanceMatrix.needsUpdate = true
    })
    return <group>
        <instancedMesh ref={mesh} args={[geometry, material, FLOATING]} frustumCulled={false} />
        {Array.from({ length: FLOATING }, (_, index) => <Flare key={index} ref={element => { glows.current[index] = element }} color="#ffb060" size={1.3} />)}
    </group>
}

function Seasons({ season, quality, sky, fallingRef }) {
    const many = quality === 'high' ? 1 : 0.45
    // Petals, leaves and flakes are unlit: dimmed after dark like the rest of the garden.
    const holder = useRef(null)
    useNightShade(holder, sky, 0.5)
    useNightShade(fallingRef, sky, 0.5)
    return <group ref={holder}>
        {season.festive && <FloatingLanterns />}
        {season.blossom && <FallingLeaves air={ZEN_AIR} shape="petal" count={Math.round(170 * many)} low={[-11, 0, -27]} high={[11, 6, -3]} size={0.06} fall={0.5} rest={8}
            color="#fbd8e4" colorB="#ffffff" seed={61} />}
        {season.leaves && <FallingLeaves air={ZEN_AIR} shape="maple" count={Math.round(140 * many)} low={[-11, 0, -27]} high={[11, 6, -3]} size={0.09} fall={0.6} rest={12}
            color="#d8341e" colorB="#ff9a3a" seed={62} />}
        {season.snow && <Particles kind="snow" count={Math.round(380 * many)} low={[-12, 0, -28]} high={[12, 9, -1]} size={0.17} speed={0.3} additive={false}
            color="#f4f8ff" opacity={0.7} seed={63} />}
    </group>
}

// ------------------------------------------------------- time of day

const DESIGN = {
    top: new THREE.Color('#0a1230'), bottom: new THREE.Color('#33375e'), horizon: new THREE.Color('#4b4a72'),
    fog: new THREE.Color('#1d2240'), dayFog: new THREE.Color('#9aa8bc'), white: new THREE.Color('#ffffff'), daySky: new THREE.Color('#c8dcff'),
    shoji: new THREE.Color('#d8a868'), shojiDay: new THREE.Color('#b8ab98'), chochinDay: new THREE.Color('#a89c94'),
    pondLow: new THREE.Color(0.05, 0.07, 0.16), pondHigh: new THREE.Color(0.12, 0.14, 0.28), moon: new THREE.Color('#d8e2ff'),
    grove: new THREE.Color('#3c5a26'), moonGlow: new THREE.Color(0.05, 0.06, 0.1), mist: new THREE.Color('#5a6ca8').multiplyScalar(0.5),
}

// The sky, fog, lights, lanterns and pond by the visitor's clock. Night is
// the garden as designed; by day the lanterns burn low, the sky is blue and
// the sun stands behind the gate.
function Daylight({ sky, visible, garden, skyRef, glowsRef, firefliesRef, mistRef, paper }) {
    const anchor = useRef(null)
    const lights = useRoomLights(anchor)
    const found = useRef(null)
    const colour = useMemo(() => new THREE.Color(), [])
    useFrame(({ scene }) => {
        if (!found.current) {
            if (!skyRef.current || !glowsRef.current) return
            found.current = {
                dome: skyUniforms(skyRef.current),
                glows: findMaterials(glowsRef.current, material => material.isSpriteMaterial).map(material => [material, material.opacity]),
                flies: findMaterials(firefliesRef.current, material => material.uniforms?.opacity),
            }
        }
        const { dome, glows, flies } = found.current
        const { night } = sky
        const day = 1 - night
        // How strongly the lanterns carry the garden (low by day).
        const lamps = 0.28 + 0.72 * smooth(0.15, 0.85, sky.lamps)
        garden.lampLevel = lamps
        if (dome) {
            dome.top.value.copy(DESIGN.top).lerp(sky.top, day)
            dome.horizon.value.copy(DESIGN.horizon).lerp(sky.horizon, day)
            dome.bottom.value.copy(DESIGN.bottom).lerp(colour.copy(sky.horizon).multiplyScalar(0.85), day)
            dome.stars.value = 0.6 * night
            dome.sunOn.value = day > 0.3 ? 1 : 0
            // The moon by night only (its disc would glare in a day sky).
            dome.moonOn.value = night > 0.2 ? 1 : 0
            dome.sun.value.set(0.55, 0.18 + 0.5 * sky.strength, 0.62).normalize()
            dome.sunColor.value.copy(sky.sun)
        }
        for (const [material, base] of glows) material.opacity = base * (0.35 + 0.65 * lamps)
        for (const material of flies) material.uniforms.opacity.value = night
        // The sun behind the gate lights leaves through by day; the moon, faintly, by night.
        ZEN_AIR.sunGlow.value.copy(sky.sun).multiplyScalar(day * (0.5 + 0.3 * sky.golden)).lerp(DESIGN.moonGlow, night)
        if (mistRef.current) {
            const { colour: tone, opacity } = mistRef.current.material.uniforms
            tone.value.copy(sky.horizon).lerp(DESIGN.white, 0.4).lerp(DESIGN.mist, night)
            opacity.value = 0.14 + 0.2 * night + 0.12 * sky.golden
        }
        const pond = garden.water
        if (pond) {
            pond.uniforms.skyLow.value.copy(DESIGN.pondLow).lerp(colour.copy(sky.horizon).multiplyScalar(0.7), day)
            pond.uniforms.skyHigh.value.copy(DESIGN.pondHigh).lerp(colour.copy(sky.top).multiplyScalar(0.7), day)
            pond.uniforms.moonColour.value.copy(DESIGN.moon).multiplyScalar(0.25 + 0.75 * night)
            pond.uniforms.breeze.value = garden.breeze ?? 0
            pond.uniforms.daylight.value = day * (0.35 + 0.65 * sky.strength)
            pond.uniforms.sunColour.value.copy(sky.sun)
            pond.uniforms.grove.value.copy(DESIGN.grove).multiplyScalar(0.12 + 0.88 * day * (0.4 + 0.6 * sky.strength))
        }
        paper.shoji.color.copy(DESIGN.shoji).lerp(DESIGN.shojiDay, day * 0.8)
        paper.chochin.color.copy(DESIGN.white).lerp(DESIGN.chochinDay, day * 0.7)
        if (visible) tintFog(scene, colour.copy(DESIGN.fog).lerp(DESIGN.dayFog, day).lerp(sky.horizon, sky.golden * 0.35))
        if (!lights.ready) return
        // By day the sun carries it, and the lamps only warm their own corners (the sand is pale: more would burn it out).
        setLight(lights.ambient, 1 + 0.9 * day, sky.sun, day * 0.6)
        setLight(lights.hemi, 1 + 0.9 * day, DESIGN.daySky, day * 0.8)
        setLight(lights.sun, 1 + 1.35 * day, sky.sun, day)
        setLight(lights.spots[0], (0.55 + 0.45 * lamps) * (1 - 0.75 * day * sky.strength))
        setLight(lights.spots[1], (0.4 + 0.6 * lamps) * (1 - 0.8 * day * sky.strength))
        setLight(lights.points[2], (0.5 + 0.5 * lamps) * (1 - 0.65 * day * sky.strength))
    })
    return <group ref={anchor} />
}

// ------------------------------------------------------------------ room

// The refs are groups round the theme's sky, its lantern glows and its
// fireflies; `paper` the shoji and
// chochin materials. `garden` is the theme's shared
// state (ZenProps reads `lampLevel`, the pond's water (`water`) is tinted here).
export function ZenLife({ world, visible, quality, garden, paper, skyRef, glowsRef, firefliesRef, fallingRef, mistRef }) {
    const life = useHappenings(world, HAPPENINGS, visible)
    const sky = useDaylight(visible)
    const season = useSeason()
    return <group>
        <Daylight sky={sky} visible={visible} garden={garden} skyRef={skyRef} glowsRef={glowsRef} firefliesRef={firefliesRef} mistRef={mistRef} paper={paper} />
        <Seasons season={season} quality={quality} sky={sky} fallingRef={fallingRef} />
        <Heron life={life} active={visible} garden={garden} />
        <KoiLeap life={life} active={visible} garden={garden} />
        <Breeze life={life} active={visible} garden={garden} season={season} />
        <SkyLanterns life={life} active={visible} />
    </group>
}
