/* eslint-disable react-hooks/immutability -- Lights, uniforms, fog and the garden's shared state are written in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { Particles } from '../kit'
import { playMuseumSound } from '../../museumSound'
import {
    bodyGeometry, findMaterials, happeningMarks, occurrenceRandom, prefersReducedMotion, setFlare, setLight, skyUniforms, smooth, swell,
    tintFog, useDaylight, useHappenings, useNightShade, usePuffs, useRoomLights, useSeason,
} from './roomAmbience'
import { Flare } from './roomAmbienceParts'
import './roomAmbienceSounds'
import { WATER_Y, koiGeometry, pondBedY } from './zenShapes'
import { detailed } from './surfaceDetail'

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

// A grey heron, built facing +z with its feet at the origin.
function heronParts() {
    const sphere = () => new THREE.SphereGeometry(1, 14, 10)
    const grey = '#727d8a'
    const neck = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.14, 0.06), new THREE.Vector3(0, 0.24, -0.01), new THREE.Vector3(0, 0.36, 0.05)])
    const wing = new THREE.Shape()
    wing.moveTo(0, 0.16)
    wing.quadraticCurveTo(0.45, 0.22, 0.86, 0.02)
    wing.lineTo(0.8, -0.12)
    wing.quadraticCurveTo(0.4, -0.2, 0, -0.16)
    return {
        body: bodyGeometry([
            [sphere(), (colour, x, y, z) => colour.set(y < 0.84 + z * 0.5 ? '#aab2bc' : grey), [0, 0.9, 0], [-0.55, 0, 0], [0.14, 0.15, 0.34]],
            [new THREE.ConeGeometry(0.09, 0.3, 8).rotateX(-Math.PI / 2 - 0.55), '#4e5864', [0, 0.74, -0.33]],
        ]),
        // Neck and head on one pivot at the shoulders.
        neck: bodyGeometry([
            [new THREE.TubeGeometry(neck, 12, 0.04, 6), '#d8dde4'],
            [sphere(), '#e8ecf0', [0, 0.38, 0.06], [0, 0, 0], [0.05, 0.05, 0.075]],
            [sphere(), '#1c1e22', [0, 0.405, 0.02], [0.3, 0, 0], [0.03, 0.02, 0.08]],
            [new THREE.ConeGeometry(0.02, 0.17, 6).rotateX(Math.PI / 2), '#d8b040', [0, 0.375, 0.2]],
        ]),
        leg: bodyGeometry([[new THREE.CylinderGeometry(0.012, 0.01, 0.82, 5).translate(0, -0.41, 0), '#8a7a4a'],
            [new THREE.BoxGeometry(0.03, 0.01, 0.14), '#8a7a4a', [0, -0.815, 0.04]]]),
        wing: bodyGeometry([[new THREE.ShapeGeometry(wing, 8).rotateX(-Math.PI / 2), (colour, x) => colour.set(x > 0.6 ? '#3c4048' : '#7a8490')]]),
    }
}

// It wades in the shallows near the bank, its feet on the sunken pond's bed.
const HERON_LAND = new THREE.Vector3(-5.2, 0, -9.6)
const bedAt = (x, z) => pondBedY(x, z, POND.x, POND.z, POND.rx, POND.rz)
HERON_LAND.y = bedAt(HERON_LAND.x, HERON_LAND.z)
// It comes from far off over the bamboo and leaves the same way, so it is
// already small when it appears and when it goes.
const HERON_FROM = new THREE.Vector3(-34, 15, -38)
const HERON_AWAY = new THREE.Vector3(-36, 18, -44)
const HERON_MARKS = [{ at: 1.5, sound: 'heron-call', volume: 0.8 }, { at: 5.4, sound: 'wingbeats', volume: 0.7 }, { at: 13.1, sound: 'plip', volume: 0.9 },
    { at: 22.2, sound: 'wingbeats', volume: 0.8 }, { at: 22.8, sound: 'heron-call', volume: 0.6 }]

function Heron({ life, active, garden }) {
    const heron = useRef(null)
    const neck = useRef(null)
    const legs = useRef([])
    const wings = useRef([])
    const parts = useMemo(() => heronParts(), [])
    const material = useMemo(() => detailed('fur', { vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }, { tile: 0.04 }), [])
    useLayoutEffect(() => () => { Object.values(parts).forEach(geometry => geometry.dispose()); material.dispose() }, [parts, material])
    const work = useMemo(() => ({ point: new THREE.Vector3(), ahead: new THREE.Vector3(), control: new THREE.Vector3(), struck: null }), [])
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
    useFrame(({ clock }) => {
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
        if (Math.hypot(point.x - ahead.x, point.z - ahead.z) > 1e-3) {
            const yaw = Math.atan2(ahead.x - point.x, ahead.z - point.z)
            group.rotation.y = yaw
        }
        // Legs trail in flight; a slow lifted step while wading.
        legs.current.forEach((leg, index) => {
            if (!leg) return
            const step = index ? Math.sin(Math.PI * smooth(9, 11, e)) : Math.sin(Math.PI * smooth(16, 18.5, e))
            leg.rotation.x = flying * -1.25 + (1 - flying) * 0.5 * step
        })
        // Wings: big slow beats on the way in and out, folded while it stands.
        const beat = Math.sin(clock.elapsedTime * 4.2)
        wings.current.forEach((wing, index) => {
            if (!wing) return
            const side = index ? -1 : 1
            wing.rotation.z = side * (flying * (0.15 + 0.6 * beat) + (1 - flying) * -0.15)
            wing.scale.set(side * (0.2 + 0.8 * flying), 1, 0.55 + 0.45 * flying)
        })
        // The neck: tucked in flight, raised while it watches, and a quick strike.
        if (neck.current) {
            const strike = Math.exp(-Math.pow((e - 13) * 3.2, 2))
            const watch = Math.sin(e * 0.6) * 0.08 * (1 - flying)
            neck.current.rotation.x = flying * -0.5 + strike * 1.5 + watch + (1 - flying) * 0.15
            neck.current.scale.y = 1 - 0.35 * flying
        }
        if (!active) return
        happeningMarks(now, marks.current, HERON_MARKS, mark => {
            playMuseumSound(mark.sound, { at: [point.x, point.y + 1, point.z], volume: mark.volume, reach: 40 })
            // The strike leaves rings on the pond.
            if (mark.sound === 'plip') garden.drop(point.x, point.z + 0.45, clock.elapsedTime, 1)
        })
    })
    return <group ref={heron} name="heron" visible={false}>
        <mesh geometry={parts.body} material={material} />
        <group ref={neck} position={[0, 1.06, 0.22]}><mesh geometry={parts.neck} material={material} /></group>
        {[-1, 1].map((side, index) => <group key={side} ref={element => { legs.current[index] = element }} position={[side * 0.05, 0.82, -0.02]}>
            <mesh geometry={parts.leg} material={material} />
        </group>)}
        {[0, 1].map(index => <group key={index} ref={element => { wings.current[index] = element }} position={[index ? -0.1 : 0.1, 0.94, 0.04]}>
            <mesh geometry={parts.wing} material={material} />
        </group>)}
    </group>
}

// ------------------------------------------------------------------- koi

// A koi leaping clear of the water and back in, with spray and rings.
const KOI_MARKS = [{ at: 1.9, sound: 'plip', volume: 0.7 }, { at: 3.05, sound: 'splash', volume: 0.35 }, { at: 5.4, sound: 'plip', volume: 0.5 }]

function KoiLeap({ life, active, garden }) {
    const koi = useRef(null)
    const tail = useRef(null)
    const { body, tail: fin } = useMemo(() => koiGeometry(0, 9.1), [])
    const material = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, side: THREE.DoubleSide, emissive: '#ffffff', emissiveIntensity: 0.05 }), [])
    useLayoutEffect(() => () => { body.dispose(); fin.dispose(); material.dispose() }, [body, fin, material])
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
            group.rotation.set(-Math.cos(Math.PI * t) * 0.9, Math.atan2(to.x - from.x, to.z - from.z) + Math.PI, 0, 'YXZ')
            if (tail.current) tail.current.rotation.y = Math.sin(clock.elapsedTime * 22) * 0.5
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
            <mesh geometry={body} material={material} />
            <group ref={tail} position={[0, 0, 0.27]}><mesh geometry={fin} material={material} /></group>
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

function Breeze({ life, active, garden, swaying, season }) {
    const chime = useRef(null)
    const colours = season.leaves ? ['#d8341e', '#ff8a3a'] : ['#f6c3d5', '#ffffff']
    const petals = usePuffs({ count: 80, color: colours[0], colorB: colours[1], size: 0.16, opacity: 0.95, emit: 4, life: 7, drift: [-15, -0.4, -2],
        spread: [2.5, 1.4, 4], lift: -0.04, grow: 0, seed: 51, petal: true })
    useLayoutEffect(() => { petals.material.uniforms.origin.value.set(7.5, 3.6, -10) }, [petals])
    const bases = useRef(null)
    const marks = useRef({})
    const reduced = useMemo(() => prefersReducedMotion(), [])
    useFrame(({ clock }) => {
        const now = life.get('zen-breeze')
        const gust = now && !reduced ? swell(now.progress, 0.18, 0.35) : 0
        garden.breeze = gust
        // Foliage sways more (its amount is a uniform once compiled).
        if (!bases.current && swaying.every(material => material.userData.shader)) bases.current = swaying.map(material => material.userData.shader.uniforms.swayAmount.value)
        if (bases.current) swaying.forEach((material, index) => { material.userData.shader.uniforms.swayAmount.value = bases.current[index] * (1 + 2.4 * gust) })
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
function FloatingLanterns() {
    const boxes = useRef([])
    const glows = useRef([])
    const material = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffc27a', toneMapped: false }), [])
    useLayoutEffect(() => () => material.dispose(), [material])
    useFrame(({ clock }) => {
        const t = clock.elapsedTime
        boxes.current.forEach((box, index) => {
            if (!box) return
            const a = t * 0.04 * (index % 2 ? 1 : -1) + index * 1.26
            const x = POND.x + Math.cos(a) * POND.rx * (0.45 + 0.08 * (index % 3))
            const z = POND.z + Math.sin(a) * POND.rz * (0.5 + 0.06 * (index % 2))
            box.position.set(x, WATER_Y + 0.05 + 0.008 * Math.sin(t * 1.3 + index), z)
            box.rotation.y = a
            glows.current[index]?.position.set(x, WATER_Y + 0.17, z)
        })
    })
    return <group>
        {Array.from({ length: 5 }, (_, index) => <group key={index}>
            <mesh ref={element => { boxes.current[index] = element }} material={material}><boxGeometry args={[0.16, 0.14, 0.16]} /></mesh>
            <Flare ref={element => { glows.current[index] = element; setFlare(element, 0.55) }} color="#ffb060" size={1.3} />
        </group>)}
    </group>
}

function Seasons({ season, quality, sky }) {
    const many = quality === 'high' ? 1 : 0.45
    // Petals, leaves and flakes are unlit: dimmed after dark like the rest of the garden.
    const holder = useRef(null)
    useNightShade(holder, sky, 0.5)
    return <group ref={holder}>
        {season.festive && <FloatingLanterns />}
        {season.blossom && <Particles kind="petal" count={Math.round(160 * many)} low={[-11, 0.1, -27]} high={[11, 6, -3]} size={0.09} speed={0.28}
            color="#fbd8e4" colorB="#ffffff" additive={false} seed={61} />}
        {season.leaves && <Particles kind="petal" count={Math.round(130 * many)} low={[-11, 0.1, -27]} high={[11, 6, -3]} size={0.1} speed={0.3}
            color="#d8341e" colorB="#ff9a3a" additive={false} seed={62} />}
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
}

// The sky, fog, lights, lanterns and pond by the visitor's clock. Night is
// the garden as designed; by day the lanterns burn low, the sky is blue and
// the sun stands behind the gate.
function Daylight({ sky, visible, garden, skyRef, glowsRef, firefliesRef, paper }) {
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
        const pond = garden.water
        if (pond) {
            pond.uniforms.skyLow.value.copy(DESIGN.pondLow).lerp(colour.copy(sky.horizon).multiplyScalar(0.45), day)
            pond.uniforms.skyHigh.value.copy(DESIGN.pondHigh).lerp(colour.copy(sky.top).multiplyScalar(0.7), day)
            pond.uniforms.moonColour.value.copy(DESIGN.moon).multiplyScalar(0.25 + 0.75 * night)
            pond.uniforms.breeze.value = garden.breeze ?? 0
        }
        paper.shoji.color.copy(DESIGN.shoji).lerp(DESIGN.shojiDay, day * 0.8)
        paper.chochin.color.copy(DESIGN.white).lerp(DESIGN.chochinDay, day * 0.7)
        if (visible) tintFog(scene, colour.copy(DESIGN.fog).lerp(DESIGN.dayFog, day).lerp(sky.horizon, sky.golden * 0.35))
        if (!lights.ready) return
        setLight(lights.ambient, 1 + 1.2 * day, sky.sun, day * 0.7)
        setLight(lights.hemi, 1 + 1.4 * day, DESIGN.daySky, day * 0.8)
        setLight(lights.sun, 1 + 2.6 * day, sky.sun, day)
        setLight(lights.spots[0], 0.55 + 0.45 * lamps)
        setLight(lights.spots[1], 0.4 + 0.6 * lamps)
        setLight(lights.points[2], 0.5 + 0.5 * lamps)
    })
    return <group ref={anchor} />
}

// ------------------------------------------------------------------ room

// The refs are groups round the theme's sky, its lantern glows and its
// fireflies; `paper` the shoji and
// chochin materials; `swaying` the foliage. `garden` is the theme's shared
// state (ZenProps reads `lampLevel`, the pond's water (`water`) is tinted here).
export function ZenLife({ world, visible, quality, garden, paper, swaying, skyRef, glowsRef, firefliesRef }) {
    const life = useHappenings(world, HAPPENINGS, visible)
    const sky = useDaylight(visible)
    const season = useSeason()
    return <group>
        <Daylight sky={sky} visible={visible} garden={garden} skyRef={skyRef} glowsRef={glowsRef} firefliesRef={firefliesRef} paper={paper} />
        <Seasons season={season} quality={quality} sky={sky} />
        <Heron life={life} active={visible} garden={garden} />
        <KoiLeap life={life} active={visible} garden={garden} />
        <Breeze life={life} active={visible} garden={garden} swaying={swaying} season={season} />
        <SkyLanterns life={life} active={visible} />
    </group>
}
