import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { createMuseumRoundedBox } from '../../utils/museumPlainGeometry'
import { museumHappeningAt, museumNow } from '../../utils/museumHappenings'
import { registerMuseumProp } from '../../utils/museumProps'
import { MUSEUM_DESK_PHONE, museumPhoneRinging } from '../../utils/museumDeskPhone'
import { playMuseumSound } from './museumSound'
import { mergeMuseumPlacedParts } from './museumHallFinish'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'
import './museumGalleryLifeSounds'

// A black bakelite desk telephone at the end of the reception counter. Every
// so often it rings for everyone in the gallery (a shared happening): a few
// soft double rings, the handset shivering on its cradle, then quiet.
// Picking it up is this visitor's own business: a far-off voice if it was
// ringing, a dial tone if not, then the handset goes back down.

const BAKELITE = { color: '#141215', roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.25 }
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// The dial: a cream face with ten finger holes round a paper centre.
function dialTexture() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const context = canvas.getContext('2d')
    context.fillStyle = '#e9e0cc'
    context.beginPath()
    context.arc(64, 64, 63, 0, Math.PI * 2)
    context.fill()
    for (let index = 0; index < 10; index += 1) {
        const angle = Math.PI * 0.62 + index * (Math.PI * 1.55 / 9)
        const x = 64 + Math.cos(angle) * 44
        const y = 64 + Math.sin(angle) * 44
        context.fillStyle = '#1b181a'
        context.beginPath()
        context.arc(x, y, 11, 0, Math.PI * 2)
        context.fill()
        context.fillStyle = '#6d655a'
        context.beginPath()
        context.arc(x, y, 7, 0, Math.PI * 2)
        context.fill()
    }
    context.fillStyle = '#f6f1e4'
    context.beginPath()
    context.arc(64, 64, 22, 0, Math.PI * 2)
    context.fill()
    // Age on the enamel and the paper centre: faint flecks and a warm wear
    // ring where fingers sweep round.
    let seed = 0x3b9
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 4294967296
    }
    context.fillStyle = 'rgba(90, 72, 48, 0.12)'
    for (let fleck = 0; fleck < 160; fleck += 1) {
        const angle = random() * Math.PI * 2
        const radius = random() * 62
        context.fillRect(64 + Math.cos(angle) * radius, 64 + Math.sin(angle) * radius, 1 + random(), 1 + random())
    }
    context.strokeStyle = 'rgba(120, 92, 60, 0.12)'
    context.lineWidth = 5
    context.beginPath()
    context.arc(64, 64, 56, 0, Math.PI * 2)
    context.stroke()
    context.fillStyle = '#8e3b32'
    context.fillRect(50, 60, 28, 3)
    context.fillRect(54, 67, 20, 2)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    return texture
}

// The body seen from the side: a deep base sloping up to a narrower top,
// rounded over, extruded across the phone's width.
function bodyGeometry() {
    const shape = new THREE.Shape()
    shape.moveTo(-0.11, 0)
    shape.lineTo(0.11, 0)
    shape.lineTo(0.1, 0.022)
    shape.quadraticCurveTo(0.075, 0.07, 0.035, 0.082)
    shape.lineTo(-0.045, 0.085)
    shape.quadraticCurveTo(-0.09, 0.08, -0.1, 0.03)
    shape.lineTo(-0.11, 0)
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.17, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 3, curveSegments: 10 })
    // Profile in (z, y); extruded along x.
    geometry.rotateY(-Math.PI / 2).translate(0.085, 0, 0)
    geometry.computeVertexNormals()
    return geometry
}

// The handset, lying across the cradle along x: earpiece and mouthpiece
// cups joined by a handle that arches up between them.
function handleGeometry() {
    const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.1, 0, 0), new THREE.Vector3(-0.055, 0.026, 0), new THREE.Vector3(0, 0.034, 0),
        new THREE.Vector3(0.055, 0.026, 0), new THREE.Vector3(0.1, 0, 0),
    ])
    return new THREE.TubeGeometry(curve, 24, 0.011, 10, false)
}

// One draw per material for the cradle (base, body, prongs and forks), the
// dial's nickel, and the handset's bakelite and nickel.
function usePhoneKit() {
    const kit = useMemo(() => {
        const prong = new THREE.CylinderGeometry(0.007, 0.009, 0.05, 10)
        const fork = new THREE.TorusGeometry(0.014, 0.004, 6, 14, Math.PI)
        const cup = new THREE.CylinderGeometry(0.022, 0.03, 0.036, 20)
        const cap = new THREE.CircleGeometry(0.016, 16)
        const pin = new THREE.BoxGeometry(1, 1, 1)
        const ring = new THREE.TorusGeometry(0.047, 0.004, 8, 32)
        const sides = place => [-1, 1].map(place)
        const kit = {
            // Marbled bakelite (in world space, so it shares the desk's
            // lacquered-wood program; the handset only lifts a few
            // centimetres) and brushed nickel in the phone's own frame, which
            // shares the cat's program.
            bakelite: applyMuseumFinish(new THREE.MeshPhysicalMaterial(BAKELITE), 'bakelite'),
            nickel: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#c9c2b4', metalness: 0.9, roughness: 0.22 }), 'nickel', { local: true }),
            dialMap: dialTexture(),
            cord: new THREE.MeshStandardMaterial({ color: '#2a2422', roughness: 0.7, side: THREE.DoubleSide }),
            cradle: mergeMuseumPlacedParts([[createMuseumRoundedBox(0.2, 0.02, 0.24, 3, 0.008), [0, 0.01, 0]], [bodyGeometry(), [0, 0.012, 0]],
                ...sides(side => [prong, [side * 0.075, 0.113, -0.035]]), ...sides(side => [fork, [side * 0.075, 0.152, -0.035], undefined, [0, Math.PI / 2, Math.PI]])]),
            dialTrim: mergeMuseumPlacedParts([[ring], [pin, [0.03, -0.034, 0.006], [0.004, 0.018, 0.004], [0, 0, 0.7]]]),
            handset: mergeMuseumPlacedParts([[handleGeometry()], ...sides(side => [cup, [side * 0.1, -0.012, 0]])]),
            caps: mergeMuseumPlacedParts(sides(side => [cap, [side * 0.1, -0.0305, 0], undefined, [Math.PI / 2, 0, 0]])),
            face: new THREE.CircleGeometry(0.046, 32),
            // A unit cord segment along y, from 0 to 1.
            segment: new THREE.CylinderGeometry(0.0035, 0.0035, 1, 6).translate(0, 0.5, 0),
        }
        for (const part of [prong, fork, cup, cap, pin, ring]) part.dispose()
        return kit
    }, [])
    useEffect(() => () => {
        for (const value of Object.values(kit)) value.dispose?.()
    }, [kit])
    return kit
}

const UP = new THREE.Vector3(0, 1, 0)
// Scratch for the cord (one phone).
const FROM = new THREE.Vector3()
const TO = new THREE.Vector3()
const CORD_LINKS = 28
const cordAt = (t, out) => {
    // Hangs between its ends, with the loose spring of a coiled flex.
    const slack = 4 * t * (1 - t)
    out.lerpVectors(FROM, TO, t)
    out.x += 0.05 * slack + 0.0052 * Math.cos(t * 40) * Math.min(1, slack * 3)
    out.y += -0.03 * slack + 0.0052 * Math.sin(t * 40) * Math.min(1, slack * 3)
    out.y = Math.max(0.005, out.y)
    return out
}
const HERE = new THREE.Vector3()
const NEXT = new THREE.Vector3()
const DIRECTION = new THREE.Vector3()
const TURN = new THREE.Quaternion()
const SIZE = new THREE.Vector3()
const CORD = new THREE.Matrix4()
const HANDSET_Y = 0.138

export default function MuseumDeskPhone({ scope, desk, active }) {
    const kit = usePhoneKit()
    const [deskX, , deskZ] = desk.position
    const top = desk.surfaceY
    const place = useMemo(() => {
        const x = deskX + MUSEUM_DESK_PHONE.offset[0]
        const z = deskZ + MUSEUM_DESK_PHONE.offset[1]
        return { x, z, position: [x, top, z], sound: [x, top + 0.1, z] }
    }, [deskX, deskZ, top])
    const handset = useRef(null)
    const body = useRef(null)
    const cords = useRef(null)
    const state = useRef({ lift: 0, rise: 0, lifted: 0, sounded: new Set(), answered: null, lastElapsed: -1, start: null, busy: false })

    useEffect(() => {
        if (!active || !scope) return undefined
        // Local only: nothing is relayed, so nobody else hears this call.
        return registerMuseumProp({
            id: 'prop:reception-phone',
            scope,
            position: [place.x, top + 0.1, place.z],
            radius: 0.2,
            get label() { return state.current.busy ? null : 'Pick up the phone' },
            use: () => {
                const phone = state.current
                if (phone.busy) return
                phone.busy = true
                const ringing = museumHappeningAt('gallery', MUSEUM_DESK_PHONE.happening, museumNow())
                if (ringing) phone.answered = ringing.start
                phone.lifted = ringing ? 4.2 : 3.2
                playMuseumSound('desk-phone-click', { at: place.sound })
                window.setTimeout(() => playMuseumSound(ringing ? 'desk-phone-murmur' : 'desk-phone-tone', { at: place.sound, volume: 0.9, reach: 6 }), 250)
            },
        })
    }, [active, scope, place, top])

    useFrame(({ clock }, frameDelta) => {
        if (!active || !handset.current || !body.current) return
        const delta = Math.min(frameDelta, 0.05)
        const phone = state.current
        const now = museumNow()
        const occurrence = museumHappeningAt('gallery', MUSEUM_DESK_PHONE.happening, now)
        // Ring when each ring comes round (not all at once on arriving mid-way).
        if (occurrence && occurrence.start !== phone.start) {
            phone.start = occurrence.start
            phone.lastElapsed = occurrence.elapsed
        }
        let shiver = 0
        if (occurrence && phone.answered !== occurrence.start) {
            for (const at of MUSEUM_DESK_PHONE.rings) {
                if (phone.lastElapsed < at && at <= occurrence.elapsed && occurrence.elapsed - at < 0.5) {
                    playMuseumSound('desk-phone-ring', { at: place.sound, reach: 18 })
                }
            }
            shiver = museumPhoneRinging(occurrence.elapsed)
            phone.lastElapsed = occurrence.elapsed
        }
        // Lifted by this visitor: up off the cradle, then back down with a click.
        if (phone.lifted > 0) {
            phone.lifted = Math.max(0, phone.lifted - delta)
            if (phone.lifted === 0) {
                playMuseumSound('desk-phone-click', { at: place.sound, volume: 0.8 })
                window.setTimeout(() => { phone.busy = false }, 400)
            }
        }
        const target = phone.lifted > 0.35 ? 1 : 0
        // Off the cradle with a swing that settles, and back down with a bump.
        phone.rise += ((target - phone.lift) * 90 - phone.rise * 11) * delta
        phone.lift += phone.rise * delta
        if (phone.lift < 0) {
            phone.lift = 0
            phone.rise *= -0.25
        }
        const buzz = shiver && !reducedMotion() ? shiver : 0
        const t = clock.elapsedTime
        // The bells inside shake the whole set on its feet; the handset jumps
        // in the forks, one end and then the other.
        body.current.rotation.set(buzz * 0.012 * Math.sin(t * 57), buzz * 0.02 * Math.sin(t * 43), buzz * 0.022 * Math.sin(t * 71))
        body.current.position.y = buzz * 0.0035 * Math.abs(Math.sin(t * 71))
        const held = Math.min(1, phone.lift) * (target ? 1 : 0.6)
        handset.current.position.set(held * 0.006 * Math.sin(t * 1.7), HANDSET_Y + phone.lift * 0.15 + held * 0.006 * Math.sin(t * 2.3) + buzz * 0.007 * Math.abs(Math.sin(t * 61)), -0.035 + phone.lift * 0.07)
        handset.current.rotation.set(phone.lift * 0.75, phone.lift * 0.2 + held * 0.05 * Math.sin(t * 1.3), phone.lift * 0.42 + buzz * 0.085 * Math.sin(t * 61))

        // The cord, link by link from the base to the mouthpiece.
        FROM.set(0.1, 0.03, -0.06)
        TO.set(0.1, -0.03, 0).applyEuler(handset.current.rotation).add(handset.current.position)
        cordAt(0, HERE)
        for (let index = 0; index < CORD_LINKS; index += 1) {
            cordAt((index + 1) / CORD_LINKS, NEXT)
            DIRECTION.subVectors(NEXT, HERE)
            const length = Math.max(DIRECTION.length(), 1e-5)
            CORD.compose(HERE, TURN.setFromUnitVectors(UP, DIRECTION.divideScalar(length)), SIZE.set(1, length * 1.08, 1))
            cords.current.setMatrixAt(index, CORD)
            HERE.copy(NEXT)
        }
        cords.current.instanceMatrix.needsUpdate = true
    })

    return (
        <group position={place.position} rotation-y={MUSEUM_DESK_PHONE.yaw} scale={MUSEUM_DESK_PHONE.scale} name="reception-phone">
            <group ref={body}>
            <mesh geometry={kit.cradle} material={kit.bakelite} castShadow receiveShadow />
            {/* The dial on the sloping front, a nickel ring round a cream face. */}
            <group position={[0, 0.082, 0.08]} rotation-x={-0.82}>
                <mesh geometry={kit.face} position={[0, 0, 0.001]}>
                    <meshStandardMaterial map={kit.dialMap} roughness={0.5} />
                </mesh>
                <mesh geometry={kit.dialTrim} material={kit.nickel} />
            </group>
            {/* The cradle's two forked prongs either side, at the back, are in kit.cradle. */}
            <group ref={handset}>
                <mesh geometry={kit.handset} material={kit.bakelite} castShadow />
                <mesh geometry={kit.caps} material={kit.nickel} />
            </group>
            <instancedMesh ref={cords} args={[kit.segment, kit.cord, CORD_LINKS]} frustumCulled={false} />
            </group>
        </group>
    )
}
