import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
    MUSEUM_CAT, MUSEUM_CAT_DESK, MUSEUM_CAT_HIND, MUSEUM_CAT_KNOCK, MUSEUM_CAT_MOTH, MUSEUM_CAT_MOTH_BATS, MUSEUM_PEN, museumCatAt, museumCatClear,
    museumCatDeskAt, museumCatDeskPlaces, museumCatFloorY, museumCatHindLeg, museumCatKnocks, museumCatMothAt, museumCatMothChase, museumCatPenAt, museumCatPenFall,
    museumCatPenLands, museumCatRoute, museumCatSchedule,
} from '../../utils/museumCat'
import { museumHappeningAt, museumHappeningRandom, nextMuseumHappening } from '../../utils/museumHappenings'
import { createMuseumWheelchairs } from '../../utils/museumWheelchairs'
import { registerMuseumProp, relayMuseumProp } from '../../utils/museumProps'
import { playMuseumSound } from './museumSound'
import './museumGalleryLifeSounds'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'
import { CAT_FUR_RANGE, CAT_FUR_SHELLS, createCatFurMaterial, growCatFur, showCatFur } from './museumCatFur'

// The gallery cat: a tuxedo cat that walks the hall on its own schedule
// (museumCat.js), sits, washes and naps, turns its head and eyes to visitors
// who come close, steps out of their way, and purrs when petted; then, for
// the visitor who petted it, trots after them for a while before wandering
// back to its round. Now and then it hops onto the reception desk and bats
// the guestbook pen onto the floor, and about once an hour it chases a moth
// (both from the clock, so everyone sees them together). A smooth lathed
// body and a shaped head painted with vertex colours (white bib, blaze and
// socks), big eyes with a glint, ears, whiskers and a jointed, all-black tail: a few
// dozen small meshes sharing a handful of materials; no lights, no textures
// but its shadow (and the moth's wings).

// reach: front paws raised; lift: body raised off its haunches.
const POSES = {
    walk: { pitch: 0, low: 0, rear: 0, head: 0.08, tail: 1, curl: 0, eyes: 1, groom: 0, reach: 0, lift: 0 },
    sit: { pitch: -0.62, low: 0, rear: 1, head: -0.12, tail: 0, curl: 1, eyes: 1, groom: 0, reach: 0, lift: 0 },
    groom: { pitch: -0.62, low: 0, rear: 1, head: 0.5, tail: 0, curl: 1, eyes: 0.35, groom: 1, reach: 0, lift: 0 },
    loaf: { pitch: 0, low: 1, rear: 0, head: 0.06, tail: 0, curl: 1, eyes: 0.08, groom: 0, reach: 0, lift: 0 },
    petted: { pitch: -0.62, low: 0, rear: 1, head: -0.25, tail: 0.25, curl: 0.75, eyes: 0.15, groom: 0, reach: 0, lift: 0 },
    // Gathered to spring, or to pounce: low at the front, tail out.
    crouch: { pitch: 0.08, low: 0.5, rear: 0, head: 0.14, tail: 0.35, curl: 0, eyes: 1, groom: 0, reach: 0, lift: 0 },
    stalk: { pitch: 0.05, low: 0.32, rear: 0, head: 0.12, tail: 0.55, curl: 0, eyes: 1, groom: 0, reach: 0, lift: 0 },
    // Peering down over the counter's edge.
    perch: { pitch: 0.12, low: 0.3, rear: 0, head: 0.5, tail: 0.2, curl: 0.4, eyes: 1, groom: 0, reach: 0, lift: 0 },
    // Up on its hind legs, batting at the moth.
    bat: { pitch: -1.1, low: 0, rear: 1, head: -0.35, tail: 0.7, curl: 0, eyes: 1, groom: 0, reach: 1, lift: 1 },
}
const KEYS = Object.keys(POSES.walk)
const TAIL_SEGMENTS = 7
const TAIL_STEP = 0.054
const LEG_LENGTH = 0.2
const PET_SECONDS = 5
// Extra clock speed after a pet: back on the shared schedule in about 8 s.
const CATCH_UP = 0.6
// After a pet it trots after that visitor this long, this far off.
const FOLLOW = Object.freeze({ seconds: 17, near: 0.8, far: 1.2, keep: 1.0, leash: 6 })
const MOTH_LOOKBACK = MUSEUM_CAT_MOTH.seconds * (1 + 1 / CATCH_UP) + 1
const WORLD = 'gallery'
const CRUMBS = 160
const FUR = new THREE.Color('#3a342e')
const WHITE = new THREE.Color('#ece4d6')
// Development: ?museum-happening=gallery-cat-pen sends it to the desk every half minute.
// ?museum-cat-clock=<seconds> starts it that far into its loop (to photograph a moment).
const DEV_PARAMS = import.meta.env?.DEV && typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null
const FORCED = DEV_PARAMS?.get('museum-happening') ?? null
const DEV_CLOCK = DEV_PARAMS?.has('museum-cat-clock') ? Number(DEV_PARAMS.get('museum-cat-clock')) : null

const smooth = (edge0, edge1, x) => {
    const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1)
    return t * t * (3 - 2 * t)
}

// Fur colour per vertex: `whiteness(x, y, z)` is 0 for black fur, 1 for white.
function paint(geometry, whiteness) {
    const position = geometry.attributes.position
    const colors = new Float32Array(position.count * 3)
    const color = new THREE.Color()
    for (let index = 0; index < position.count; index += 1) {
        const amount = whiteness(position.getX(index), position.getY(index), position.getZ(index), index)
        color.copy(FUR).lerp(WHITE, THREE.MathUtils.clamp(amount, 0, 1)).toArray(colors, index * 3)
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geometry
}

const profile = (points, divisions) => new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(divisions)

// Body: lathed round the spine (+z forward from the hips), a round rump, a
// slimmer waist and a deep chest, a little narrower than it is tall; white
// bib and belly.
function bodyGeometry() {
    const geometry = new THREE.LatheGeometry(profile([
        [0, -0.13], [0.052, -0.122], [0.086, -0.1], [0.105, -0.06], [0.11, -0.01], [0.104, 0.06],
        [0.096, 0.14], [0.1, 0.22], [0.104, 0.28], [0.097, 0.34], [0.074, 0.385], [0.038, 0.41], [0, 0.418],
    ], 30), 18)
    geometry.rotateX(Math.PI / 2)
    geometry.deleteAttribute('uv')
    geometry.deleteAttribute('normal')
    const merged = mergeVertices(geometry)
    const position = merged.attributes.position
    for (let index = 0; index < position.count; index += 1) {
        const y = position.getY(index)
        const z = position.getZ(index)
        // The belly tucks up towards the hind legs; the chest is deeper.
        const under = y < 0 ? 1 - 0.2 * Math.exp(-(((z - 0.06) / 0.1) ** 2)) + 0.06 * Math.exp(-(((z - 0.27) / 0.08) ** 2)) : 1
        position.setXYZ(index, position.getX(index) * 0.86, y * 0.92 * under, z)
    }
    merged.computeVertexNormals()
    return paint(merged, (x, y, z) => {
        const chest = smooth(0.25, 0.33, z) * (1 - smooth(-0.02, 0.03, y + 0.75 * Math.abs(x)))
        const belly = smooth(0.0, 0.12, z) * (1 - smooth(-0.088, -0.07, y))
        return Math.max(chest, belly)
    })
}

// Head: a sphere with full cheeks, a flatter brow and face, and a white
// blaze running up between the eyes from the muzzle and chin.
function headGeometry() {
    let geometry = new THREE.SphereGeometry(1, 28, 20)
    geometry.deleteAttribute('uv')
    geometry = mergeVertices(geometry)
    const position = geometry.attributes.position
    const whiteness = new Float32Array(position.count)
    for (let index = 0; index < position.count; index += 1) {
        const nx = position.getX(index)
        const ny = position.getY(index)
        const nz = position.getZ(index)
        const front = smooth(0.12, 0.4, nz)
        const blaze = 1 - smooth(-0.05, 0.05, ny - (0.14 - 1.3 * Math.abs(nx)))
        const chin = (1 - smooth(-0.62, -0.5, ny)) * smooth(-0.45, -0.1, nz)
        whiteness[index] = Math.max(front * blaze, chin)
        const cheek = 1 + 0.16 * Math.exp(-(((ny + 0.28) / 0.36) ** 2))
        position.setXYZ(index,
            nx * 0.09 * cheek,
            ny * 0.077 * (ny > 0 ? 0.9 : 1),
            nz * 0.08 * (nz > 0 ? 0.88 : 1))
    }
    geometry.computeVertexNormals()
    return paint(geometry, (x, y, z, index) => whiteness[index])
}

// Legs hang from their hip or shoulder; white socks at the foot.
function legGeometry(sock) {
    const geometry = new THREE.LatheGeometry(profile([
        [0.019, -LEG_LENGTH], [0.0185, -0.15], [0.021, -0.1], [0.025, -0.05], [0.028, 0.01],
    ], 10), 10)
    return paint(geometry, (x, y) => 1 - smooth(sock - 0.012, sock + 0.012, y))
}

// A hind leg's thigh, shin and foot, each hanging from its own joint
// (MUSEUM_CAT_HIND). In line they make the same tapered leg as before.
function hindGeometry(points, sock = null) {
    const geometry = new THREE.LatheGeometry(profile(points, 6), 10)
    return paint(geometry, (x, y) => sock === null ? 0 : 1 - smooth(sock - 0.012, sock + 0.012, y))
}

// A triangular ear, flat at the front; `inner` is where a smaller copy sits
// just proud of that face, for the pink inside.
const EAR = { radius: 0.042, height: 0.078, inner: 0.66 }
function earGeometry() {
    const geometry = new THREE.ConeGeometry(EAR.radius, EAR.height, 3, 1).rotateY(Math.PI).toNonIndexed()
    geometry.computeVertexNormals()
    return geometry
}
function innerEarOffset() {
    const { radius, height, inner } = EAR
    const normal = new THREE.Vector3(0, radius / 2, height).normalize()
    const y = -(1 - inner) * height * 0.22
    const apexY = inner * height / 2 + y
    // Its front face parallel to the outer one, 1.5 mm in front of it.
    const z = (0.0015 - (apexY - height / 2) * normal.y) / normal.z
    return [0, y, z]
}

function whiskerGeometry() {
    const points = []
    for (const side of [-1, 1]) {
        for (const [rise, droop] of [[0.006, 0.012], [0, -0.004], [-0.006, -0.02]]) {
            points.push(side * 0.026, -0.028 + rise, 0.08)
            points.push(side * 0.105, -0.024 + droop, 0.058)
        }
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
}

function shadowTexture() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, 'rgba(0,0,0,0.75)')
    gradient.addColorStop(0.6, 'rgba(0,0,0,0.3)')
    gradient.addColorStop(1, 'rgba(0,0,0,0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 64, 64)
    return new THREE.CanvasTexture(canvas)
}

// A faint warm halo, so the moth reads against the dark walls.
function glowTexture() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, 'rgba(255,236,200,0.9)')
    gradient.addColorStop(0.35, 'rgba(255,226,180,0.3)')
    gradient.addColorStop(1, 'rgba(255,226,180,0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 64, 64)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    return texture
}

function heartTexture() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')
    context.fillStyle = '#ff8fa3'
    context.beginPath()
    context.moveTo(32, 54)
    context.bezierCurveTo(4, 34, 8, 8, 32, 20)
    context.bezierCurveTo(56, 8, 60, 34, 32, 54)
    context.fill()
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    return texture
}


// A moth's forewing and hindwing, fawn with darker bands, on a transparent ground.
function mothWingTexture() {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')
    context.fillStyle = '#d4c7ad'
    context.beginPath()
    context.moveTo(2, 30)
    context.bezierCurveTo(18, 4, 50, 2, 62, 10)
    context.bezierCurveTo(58, 26, 40, 36, 2, 36)
    context.fill()
    context.fillStyle = '#c3b394'
    context.beginPath()
    context.moveTo(2, 36)
    context.bezierCurveTo(30, 36, 46, 44, 40, 58)
    context.bezierCurveTo(24, 62, 8, 52, 2, 40)
    context.fill()
    context.strokeStyle = 'rgba(110, 94, 70, 0.75)'
    context.lineWidth = 2.5
    for (const [x, y, r] of [[30, 22, 12], [44, 18, 9]]) {
        context.beginPath()
        context.arc(x, y, r, Math.PI * 0.95, Math.PI * 1.8)
        context.stroke()
    }
    context.fillStyle = 'rgba(96, 80, 60, 0.8)'
    context.beginPath()
    context.arc(38, 22, 3, 0, Math.PI * 2)
    context.fill()
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    return texture
}

function useCatKit() {
    const kit = useMemo(() => {
        const tail = new THREE.CapsuleGeometry(0.02, 0.04, 4, 8).rotateX(Math.PI / 2).translate(0, 0, -TAIL_STEP / 2)
        const r = MUSEUM_PEN.radius
        const half = MUSEUM_PEN.length / 2
        // The pen lies along z: nib at -z, cap at +z.
        const along = (geometry, z) => geometry.rotateX(Math.PI / 2).translate(0, 0, z)
        // Wings hinge on the moth's body (x = 0), lying flat.
        const wing = new THREE.PlaneGeometry(0.075, 0.075).translate(0.0375, 0, 0).rotateX(-Math.PI / 2)
        const wingMap = mothWingTexture()
        return {
            // Short fur (strands along the body, in clumps) in the cat's own
            // frame, so it moves with it; bare skin on the nose and ears.
            coat: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.74 }), 'fur', { local: true }),
            // The hairs standing off them, seen from close by (museumCatFur.js):
            // a full coat on the body, close-cropped on the face and legs.
            longHair: createCatFurMaterial({ vertexColors: true, length: 0.017 }),
            faceHair: createCatFurMaterial({ vertexColors: true, length: 0.0075 }),
            legHair: createCatFurMaterial({ vertexColors: true, length: 0.009, comb: [0, -1, -0.3] }),
            haunchHair: createCatFurMaterial({ color: FUR, length: 0.015, comb: [0, -0.8, -0.6] }),
            tailHair: createCatFurMaterial({ color: FUR, length: 0.017 }),
            pawHair: createCatFurMaterial({ color: WHITE, length: 0.0055, comb: [0, -0.4, -0.8] }),
            fur: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: FUR, roughness: 0.72 }), 'fur', { local: true }),
            white: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.85 }), 'fur', { local: true }),
            pink: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#c98a84', roughness: 0.6 }), 'leather', { local: true }),
            eye: new THREE.MeshStandardMaterial({ color: '#c8c055', roughness: 0.2, emissive: '#3a3610', emissiveIntensity: 0.6 }),
            pupil: new THREE.MeshStandardMaterial({ color: '#0b0a08', roughness: 0.15 }),
            glint: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
            whisker: new THREE.LineBasicMaterial({ color: '#f4efe4', transparent: true, opacity: 0.65 }),
            // Jade lacquer, so it shows against the dark desk and the red runner.
            lacquer: new THREE.MeshStandardMaterial({ color: '#2f7a5f', roughness: 0.2, metalness: 0.1, emissive: '#0c2a1f', emissiveIntensity: 0.6 }),
            gold: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#b9a066', roughness: 0.3, metalness: 0.85 }), 'brass', { local: true }),
            mothWing: new THREE.MeshStandardMaterial({ map: wingMap, roughness: 0.9, transparent: true, alphaTest: 0.2, side: THREE.DoubleSide,
                emissive: '#6e624b', emissiveIntensity: 0.9, depthWrite: false }),
            mothBody: new THREE.MeshStandardMaterial({ color: '#8a7a62', roughness: 0.9, transparent: true, emissive: '#3a3226', emissiveIntensity: 0.5 }),
            sphere: new THREE.SphereGeometry(1, 18, 12),
            body: bodyGeometry(),
            head: headGeometry(),
            frontLeg: legGeometry(-0.152),
            thigh: hindGeometry([[0.0215, -MUSEUM_CAT_HIND.thigh - 0.006], [0.026, -0.05], [0.028, 0.01]]),
            shin: hindGeometry([[0.0186, -MUSEUM_CAT_HIND.shin - 0.004], [0.0195, -0.04], [0.021, 0.006]]),
            foot: hindGeometry([[0.019, -MUSEUM_CAT_HIND.foot], [0.0185, -0.025], [0.0187, 0.004]], -0.018),
            ear: earGeometry(),
            whiskers: whiskerGeometry(),
            tail,
            shadow: shadowTexture(),
            glow: glowTexture(),
            heart: heartTexture(),
            penBarrel: along(new THREE.CylinderGeometry(r, r * 0.92, half * 1.25, 16), -half * 0.375),
            penCap: along(new THREE.CylinderGeometry(r * 1.06, r * 1.1, half * 0.75, 16), half * 0.625),
            penBand: along(new THREE.CylinderGeometry(r * 1.14, r * 1.14, 0.008, 16), half * 0.25),
            penNib: along(new THREE.ConeGeometry(r * 0.9, 0.032, 12).rotateX(Math.PI), -half - 0.012),
            penClip: new THREE.BoxGeometry(0.005, 0.004, half * 0.55).translate(0, r * 1.16, half * 0.62),
            wing,
            wingMap,
        }
    }, [])
    useEffect(() => () => {
        for (const value of Object.values(kit)) value.dispose?.()
    }, [kit])
    return kit
}

const INNER_EAR = innerEarOffset()

function Fur({ kit, geometry, hair, ...props }) {
    return <instancedMesh args={[geometry, kit[hair], CAT_FUR_SHELLS]} {...props} ref={growCatFur} />
}

function Ball({ kit, material, position, scale, ...props }) {
    return <mesh geometry={kit.sphere} material={kit[material]} position={position} scale={scale} {...props} />
}

// Index 0, 1: front legs (right, left: +x is the cat's left); 2, 3: hind legs.
function Leg({ kit, side, onRef, onPaw }) {
    const index = side > 0 ? 1 : 0
    return (
        <group ref={group => onRef(index, group)} position={[side * 0.05, -0.005, 0.3]}>
            <mesh geometry={kit.frontLeg} material={kit.coat} />
            <Fur kit={kit} geometry={kit.frontLeg} hair="legHair" />
            <Ball kit={kit} material="white" position={[0, -LEG_LENGTH, 0.009]} scale={[0.025, 0.015, 0.031]}
                ref={paw => onPaw(index, paw)}>
                <Fur kit={kit} geometry={kit.sphere} hair="pawHair" />
            </Ball>
        </group>
    )
}

// A hind leg: the haunch rides on the thigh, then the stifle, hock and toes
// joints (onJoints), the paw kept level by the last of them.
function HindLeg({ kit, side, onRef, onPaw, onJoints }) {
    const index = 2 + (side > 0 ? 1 : 0)
    return (
        <group ref={group => onRef(index, group)} position={[side * 0.056, 0, 0]}>
            <mesh geometry={kit.thigh} material={kit.coat} />
            <Fur kit={kit} geometry={kit.sphere} hair="haunchHair" position={[side * 0.014, -0.04, -0.004]} scale={[0.046, 0.085, 0.074]} />
            <Ball kit={kit} material="fur" position={[side * 0.014, -0.04, -0.004]} scale={[0.046, 0.085, 0.074]} />
            <group ref={group => onJoints(index, 0, group)} position={[0, -MUSEUM_CAT_HIND.thigh, 0]}>
                <Ball kit={kit} material="fur" scale={0.021} />
                <mesh geometry={kit.shin} material={kit.coat} />
                <Fur kit={kit} geometry={kit.shin} hair="legHair" />
                <group ref={group => onJoints(index, 1, group)} position={[0, -MUSEUM_CAT_HIND.shin, 0]}>
                    <Ball kit={kit} material="fur" scale={0.0165} />
                    <mesh geometry={kit.foot} material={kit.coat} />
                    <Fur kit={kit} geometry={kit.foot} hair="legHair" />
                    <group ref={group => onJoints(index, 2, group)} position={[0, -MUSEUM_CAT_HIND.foot, 0]}>
                        <Ball kit={kit} material="white" position={[0, 0, 0.009]} scale={[0.025, 0.015, 0.031]}
                            ref={paw => onPaw(index, paw)}>
                            <Fur kit={kit} geometry={kit.sphere} hair="pawHair" />
                        </Ball>
                    </group>
                </group>
            </group>
        </group>
    )
}
const HIND_ANGLES = [0, 0, 0]

function Ear({ kit, side }) {
    return (
        <group position={[side * 0.05, 0.058, -0.012]} rotation={[-0.12, side * 0.2, -side * 0.36]} scale={[1, 1, 0.8]}>
            <mesh geometry={kit.ear} material={kit.fur} />
            <mesh geometry={kit.ear} material={kit.pink} position={INNER_EAR} scale={EAR.inner} />
        </group>
    )
}

// An eye on the face: a gold iris, a slit pupil (which slides across the
// iris to follow what the cat watches, and widens when it is interested)
// and a glint. Its group is what blinks (scaled in y).
const PUPIL = { x: 0.0052, y: 0.0128, z: 0.0055 }
function Eye({ kit, side, onRef, onPupil }) {
    const index = side > 0 ? 1 : 0
    return (
        <group ref={eye => onRef(index, eye)} position={[side * 0.036, 0.013, 0.066]} rotation={[-0.08, side * 0.42, 0]}>
            <Ball kit={kit} material="eye" scale={[0.0165, 0.016, 0.009]} />
            <Ball kit={kit} material="pupil" position={[0, 0, 0.0045]} scale={[PUPIL.x, PUPIL.y, PUPIL.z]} ref={pupil => onPupil(index, pupil)} />
            <Ball kit={kit} material="glint" position={[0.0045, 0.0055, 0.0085]} scale={0.0032} />
        </group>
    )
}

// The guestbook pen: jade lacquer with a gold band, clip and nib.
function Pen({ kit, onRef }) {
    return (
        <group ref={onRef} rotation-order="YXZ" name="museum-cat-pen">
            <mesh geometry={kit.penBarrel} material={kit.lacquer} castShadow />
            <mesh geometry={kit.penCap} material={kit.lacquer} castShadow />
            <mesh geometry={kit.penBand} material={kit.gold} />
            <mesh geometry={kit.penNib} material={kit.gold} />
            <mesh geometry={kit.penClip} material={kit.gold} />
        </group>
    )
}

// Nose up, as a moth flutters; the wings beat about its body.
function Moth({ kit, onRef, onWing, onGlow }) {
    return (
        <group ref={onRef} visible={false} name="museum-cat-moth" rotation-order="YXZ" rotation-x={-0.5}>
            <Ball kit={kit} material="mothBody" scale={[0.009, 0.009, 0.03]} />
            <sprite ref={onGlow} scale={0.26} renderOrder={27}>
                <spriteMaterial map={kit.glow} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} opacity={0} />
            </sprite>
            <mesh ref={wing => onWing(0, wing)} geometry={kit.wing} material={kit.mothWing} renderOrder={26} />
            <mesh ref={wing => onWing(1, wing)} geometry={kit.wing} material={kit.mothWing} scale={[-1, 1, 1]} renderOrder={26} />
        </group>
    )
}

const SOUND_AT = [0, 0, 0]
function sound(name, x, y, z, volume = 1) {
    SOUND_AT[0] = x
    SOUND_AT[1] = y
    SOUND_AT[2] = z
    playMuseumSound(name, { at: SOUND_AT, volume, reach: 14 })
}

const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle))

// Whether either place is on screen and near enough to notice.
const FRUSTUM = new THREE.Frustum()
const VIEW = new THREE.Matrix4()
const POINT = new THREE.Vector3()
function inView(camera, here, there) {
    VIEW.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    FRUSTUM.setFromProjectionMatrix(VIEW)
    for (const place of [here, there]) {
        POINT.set(place.x, place.y, place.z)
        if (POINT.distanceTo(camera.position) < 18 && FRUSTUM.containsPoint(POINT)) return true
    }
    return false
}

// `pose`: the page's ref to this visitor's own body ({ world, x, z, height,
// crouch }), so in third person the cat watches and follows the avatar, not
// the camera behind it. Without one (or in another world) it uses the camera.
export default function MuseumCat({ layout, active, pose: player }) {
    const kit = useCatKit()
    const schedule = useMemo(() => museumCatSchedule(museumCatRoute(layout)), [layout])
    const chairs = useMemo(() => createMuseumWheelchairs(layout), [layout])
    const places = useMemo(() => museumCatDeskPlaces(layout.desk), [layout])
    const events = useMemo(() => {
        const k = MUSEUM_CAT_KNOCK
        return {
            desk: [[k.up[1], 'cat-land', 'cat', 0.7], [k.nudges[0] - 0.05, 'cat-pen-tap', 'pen', 1], [k.nudges[1] - 0.05, 'cat-pen-tap', 'pen', 1],
                [k.hit - 0.04, 'cat-pen-tap', 'pen', 1.4], [museumCatPenLands(places), 'cat-pen-clatter', 'pen', 1], [k.down[1], 'cat-land', 'cat', 0.7]],
            moth: [[2.7, 'cat-chatter', 'cat', 1], ...MUSEUM_CAT_MOTH_BATS.map(at => [at + 0.45, 'cat-land', 'cat', 0.35]), [9.2, 'cat-chatter', 'cat', 0.8]],
        }
    }, [places])
    const root = useRef(null)
    const body = useRef(null)
    const head = useRef(null)
    const eyes = useRef([])
    const pupils = useRef([])
    const legs = useRef([])
    const paws = useRef([])
    const tail = useRef([])
    const tailRoot = useRef(null)
    const shadow = useRef(null)
    const hearts = useRef([])
    const pen = useRef(null)
    const moth = useRef(null)
    const wings = useRef([])
    // `hold`: the cat's own clock is wall time, held back while it is petted
    // (and while it follows whoever petted it) and then caught up again, so
    // every visitor soon sees it in the same place.
    const state = useRef({
        pose: { ...POSES.walk }, heading: 0, offsetX: 0, offsetZ: 0, phase: 0, hold: 0,
        petted: 0, lastMeow: -Infinity, near: false, hearts: [],
        ready: false, x: 0, z: 0, prevX: 0, prevZ: 0, vx: 0, vz: 0, speed: 0, still: 0,
        mode: 'route', follow: 0, penOnFloor: false, localPet: false, crumbs: new Float32Array(CRUMBS * 2), crumbCount: 0, lineCheck: 0,
        lookWeight: 0, lookYaw: 0, lookPitch: 0, pupilX: 0, pupilY: 0, pupilWide: PUPIL.x,
        devShift: null, mothStart: null, mothChase: null, mothCheck: -Infinity, busy: false, scriptKey: null, scriptTime: 0, pen: null, penCheck: -Infinity,
    })
    const live = useRef({ position: [0, 0.3, 0] })
    const setLeg = (index, group) => { legs.current[index] = group }
    const setPaw = (index, paw) => { paws.current[index] = paw }
    const hindJoints = useRef([])
    const setJoints = (index, slot, group) => { (hindJoints.current[index] ??= [])[slot] = group }
    const setEye = (index, eye) => { eyes.current[index] = eye }
    const setPupil = (index, pupil) => { pupils.current[index] = pupil }
    const setTail = (index, group) => { tail.current[index] = group }
    const setWing = (index, wing) => { wings.current[index] = wing }
    const setPen = group => { pen.current = group }
    const setMoth = group => { moth.current = group }
    const mothGlow = useRef(null)
    const setGlow = sprite => { mothGlow.current = sprite }

    useEffect(() => {
        if (!active) return undefined
        const spot = live.current.position
        // `mine`: this visitor's own pet (it follows them after); others'
        // pets arrive through `receive` and only purr.
        const pet = mine => {
            const cat = state.current
            if (cat.petted > 1.5 || cat.busy) return false
            cat.petted = PET_SECONDS
            cat.localPet = mine
            playMuseumSound('purr', { at: spot })
            if (Math.random() < 0.35) window.setTimeout(() => playMuseumSound('meow', { at: spot }), 900)
            cat.hearts = [0, 0.35, 0.7].map((delay, index) => ({ age: -delay, side: (index - 1) * 0.08 }))
            return true
        }
        return registerMuseumProp({
            id: 'prop:gallery-cat',
            scope: layout,
            position: spot,
            radius: 0.35,
            // Not while it is up on the desk or after a moth.
            get label() { return state.current.busy ? null : 'Pet the cat' },
            // Petted by anyone, the cat purrs for everyone.
            use: () => { if (pet(true)) relayMuseumProp(layout, 'prop:gallery-cat') },
            receive: () => pet(false),
        })
    }, [active, layout])

    useFrame((frame, frameDelta) => {
        if (!active || !root.current) return
        const delta = Math.min(frameDelta, 0.05)
        if (!(delta > 0)) return
        const cat = state.current
        const now = Date.now() / 1000
        const time = frame.clock.elapsedTime
        const furred = frame.camera.position.distanceToSquared(root.current.position) < CAT_FUR_RANGE ** 2
        if (furred !== cat.furred) {
            cat.furred = furred
            showCatFur(root.current, furred)
        }
        const own = player?.current
        const self = own && own.world === layout && Number.isFinite(own.x) ? own : null
        const eye = layout.spawn?.[1] ?? 1.6
        const clear = (x, z) => museumCatClear(layout, chairs, x, z)
        if (cat.devShift === null) cat.devShift = Number.isFinite(DEV_CLOCK) ? now - DEV_CLOCK : 0

        if (cat.petted > 0) {
            cat.petted = Math.max(0, cat.petted - delta)
            if (cat.petted === 0 && cat.localPet) {
                // Now it wants to see where this visitor goes.
                cat.localPet = false
                if (cat.mode === 'route') {
                    cat.crumbs[0] = cat.x
                    cat.crumbs[1] = cat.z
                    cat.crumbCount = 1
                }
                cat.mode = 'follow'
                cat.follow = FOLLOW.seconds
            }
        }
        if (cat.petted > 0 || cat.mode !== 'route') {
            cat.hold += delta
        } else if (cat.hold > 0) {
            // Trot a little faster (or rest a little less) until back on time.
            cat.hold = Math.max(0, cat.hold - delta * CATCH_UP)
        }

        // The moth: its slot comes from the clock; the chase is worked out
        // once per moth, from where the cat was when it appeared.
        if (now - cat.mothCheck > 0.5) {
            cat.mothCheck = now
            const under = museumHappeningAt(WORLD, MUSEUM_CAT_MOTH, now)
            let start = under ? under.start : nextMuseumHappening(WORLD, MUSEUM_CAT_MOTH, now - MOTH_LOOKBACK)
            if (start !== null && start > now) start = null
            if (start !== cat.mothStart) {
                cat.mothStart = start
                cat.mothChase = null
                if (start !== null) {
                    const anchor = museumCatAt(schedule, start - cat.hold - cat.devShift)
                    if (!anchor.desk) cat.mothChase = museumCatMothChase(layout, chairs, anchor, museumHappeningRandom({ id: MUSEUM_CAT_MOTH.id, start }, 'way'))
                }
            }
        }
        const mothElapsed = cat.mothChase ? now - cat.mothStart : Infinity
        const mothOn = mothElapsed <= MUSEUM_CAT_MOTH.seconds
        // The chase stops the cat's clock; afterwards it catches up.
        const mothShift = mothOn ? mothElapsed
            : cat.mothChase ? Math.max(0, MUSEUM_CAT_MOTH.seconds - (mothElapsed - MUSEUM_CAT_MOTH.seconds) * CATCH_UP) : 0

        const forcedDesk = FORCED === MUSEUM_CAT_DESK.id && schedule.deskStart !== null
        const catTime = forcedDesk
            ? schedule.deskStart - 4 + (now % (MUSEUM_CAT_DESK.seconds + 9))
            : now - cat.hold - mothShift - cat.devShift
        const where = museumCatAt(schedule, catTime)
        let script = null
        let mothAt = null
        let knock = false
        if (mothOn) {
            const chase = museumCatMothAt(cat.mothChase, mothElapsed)
            script = chase.cat
            mothAt = chase.moth
        } else if (where.desk) {
            knock = forcedDesk || museumCatKnocks(schedule, catTime)
            script = museumCatDeskAt(layout.desk, where.elapsed, knock)
        }
        cat.busy = mothOn || (knock && where.elapsed > 1.2 && where.elapsed < MUSEUM_CAT_KNOCK.down[1] + 0.6)

        // ---- Where it is: its round (or a happening), plus this visitor's own business with it.
        const baseX = script ? script.x : where.x
        const baseZ = script ? script.z : where.z
        const baseY = script ? script.y : 0
        if (!cat.ready) {
            cat.ready = true
            cat.x = cat.prevX = baseX
            cat.z = cat.prevZ = baseZ
            cat.heading = script ? script.heading : where.heading
        }
        if (script && cat.mode !== 'route') {
            cat.mode = 'route'
            cat.follow = 0
            cat.offsetX = cat.x - baseX
            cat.offsetZ = cat.z - baseZ
        }
        const vx = self ? self.x : frame.camera.position.x
        const vz = self ? self.z : frame.camera.position.z
        const toX = vx - cat.x
        const toZ = vz - cat.z
        const distance = Math.hypot(toX, toZ)
        const ease = 1 - Math.exp(-delta * 4)
        // Steps towards (gx, gz) over open floor, sliding along whatever is in the way.
        const step = (gx, gz, speed) => {
            cat.speed += (speed - cat.speed) * ease
            const dx = gx - cat.x
            const dz = gz - cat.z
            const length = Math.hypot(dx, dz)
            if (length < 1e-4) return true
            const move = Math.min(length, cat.speed * delta)
            const nx = cat.x + dx / length * move
            const nz = cat.z + dz / length * move
            if (clear(nx, nz)) {
                cat.x = nx
                cat.z = nz
            } else if (clear(nx, cat.z)) {
                cat.x = nx
            } else if (clear(cat.x, nz)) {
                cat.z = nz
            }
            return length <= move + 1e-3
        }
        if (cat.petted > 0 && cat.mode !== 'route') {
            // Petted again on the way: holds still for it.
            cat.speed = 0
        } else if (cat.mode === 'follow') {
            cat.follow -= delta
            let goalX = cat.x
            let goalZ = cat.z
            let speed = 0
            if (distance > FOLLOW.far || distance < FOLLOW.near) {
                goalX = vx - toX / Math.max(distance, 0.01) * FOLLOW.keep
                goalZ = vz - toZ / Math.max(distance, 0.01) * FOLLOW.keep
                speed = distance > 2.6 ? 1.5 : distance < FOLLOW.near ? 0.7 : 0.95
            }
            // On a leash from where everyone else sees it.
            const leashX = goalX - baseX
            const leashZ = goalZ - baseZ
            const leash = Math.hypot(leashX, leashZ)
            if (leash > FOLLOW.leash) {
                goalX = baseX + leashX / leash * FOLLOW.leash
                goalZ = baseZ + leashZ / leash * FOLLOW.leash
            }
            step(goalX, goalZ, speed)
            // Breadcrumbs, to find its way back round anything it went past.
            const last = (cat.crumbCount - 1) * 2
            if (Math.hypot(cat.x - cat.crumbs[last], cat.z - cat.crumbs[last + 1]) > 0.3) {
                if (cat.crumbCount >= CRUMBS) {
                    for (let index = 1; index < CRUMBS / 2; index += 1) {
                        cat.crumbs[index * 2] = cat.crumbs[index * 4]
                        cat.crumbs[index * 2 + 1] = cat.crumbs[index * 4 + 1]
                    }
                    cat.crumbCount = CRUMBS / 2
                }
                cat.crumbs[cat.crumbCount * 2] = cat.x
                cat.crumbs[cat.crumbCount * 2 + 1] = cat.z
                cat.crumbCount += 1
            }
            if (cat.follow <= 0) cat.mode = 'return'
        } else if (cat.mode === 'return') {
            // Loses interest: straight back to its round if the way is
            // open, else back the way it came.
            cat.lineCheck -= delta
            if (cat.lineCheck <= 0 && cat.crumbCount > 0) {
                cat.lineCheck = 0.3
                const dx = baseX - cat.x
                const dz = baseZ - cat.z
                const length = Math.hypot(dx, dz)
                let open = true
                for (let along = 0.2; along < length && open; along += 0.2) open = clear(cat.x + dx / length * along, cat.z + dz / length * along)
                if (open) cat.crumbCount = 0
            }
            if (cat.crumbCount > 0) {
                const index = (cat.crumbCount - 1) * 2
                if (step(cat.crumbs[index], cat.crumbs[index + 1], 1.0)) cat.crumbCount -= 1
            } else if (step(baseX, baseZ, 1.0) || Math.hypot(baseX - cat.x, baseZ - cat.z) < 0.2) {
                cat.mode = 'route'
                cat.offsetX = cat.x - baseX
                cat.offsetZ = cat.z - baseZ
            }
        }
        if (cat.mode === 'route') {
            // Step aside from a visitor in the way; drift back afterwards.
            let aimX = 0
            let aimZ = 0
            if (distance < 0.95 && !cat.petted && baseY === 0 && !script?.air) {
                const push = (0.95 - distance) / Math.max(distance, 0.05)
                aimX = -toX * push
                aimZ = -toZ * push
            }
            const drift = 1 - Math.exp(-delta * 3)
            cat.offsetX += (THREE.MathUtils.clamp(aimX, -0.7, 0.7) - cat.offsetX) * drift
            cat.offsetZ += (THREE.MathUtils.clamp(aimZ, -0.7, 0.7) - cat.offsetZ) * drift
            if (baseY === 0 && Math.abs(cat.offsetX) + Math.abs(cat.offsetZ) > 0.01) {
                for (let tries = 0; tries < 4 && !clear(baseX + cat.offsetX, baseZ + cat.offsetZ); tries += 1) {
                    cat.offsetX *= 0.6
                    cat.offsetZ *= 0.6
                }
            }
            cat.x = baseX + cat.offsetX
            cat.z = baseZ + cat.offsetZ
            cat.speed = 0
        }
        const x = cat.x
        const z = cat.z
        // On the runner carpet it stands on the pile, not in it.
        const y = baseY + museumCatFloorY(x) * Math.max(0, 1 - baseY / places.top)

        // How fast it is really going, whichever way it is moving.
        const smoothing = 1 - Math.exp(-delta * 8)
        cat.vx += ((x - cat.prevX) / delta - cat.vx) * smoothing
        cat.vz += ((z - cat.prevZ) / delta - cat.vz) * smoothing
        cat.prevX = x
        cat.prevZ = z
        const speed = Math.min(2, Math.hypot(cat.vx, cat.vz))
        const airborne = script?.air ?? 0
        cat.still = speed > 0.12 ? 0 : cat.still + delta

        // Say hello, now and then, to someone who walks up.
        const near = distance < 1.7
        if (near && !cat.near && time - cat.lastMeow > 40 && Math.random() < 0.4 && !cat.busy) {
            cat.lastMeow = time
            sound('meow', x, y + 0.3, z)
        }
        cat.near = near

        // Sounds of the happenings, as their moments pass (not when arriving mid-way).
        const key = mothOn ? -cat.mothStart : knock ? Math.floor(catTime / schedule.length) : null
        const scriptTime = mothOn ? mothElapsed : where.elapsed
        // The pen only moves around the cat's visit (and when it is tidied), so
        // between those it is looked up twice a second.
        if (where.desk || forcedDesk || !cat.pen || now - cat.penCheck > 0.5) {
            cat.penCheck = now
            cat.pen = forcedDesk
                ? { ...museumCatPenFall(places, where.desk ? where.elapsed : 0), presence: 1 }
                : museumCatPenAt(schedule, layout.desk, catTime, WORLD)
        }
        const penState = cat.pen
        if (key && key === cat.scriptKey && scriptTime > cat.scriptTime && scriptTime - cat.scriptTime < 0.5) {
            for (const [at, name, from, volume] of events[mothOn ? 'moth' : 'desk']) {
                if (cat.scriptTime < at && at <= scriptTime) {
                    if (from === 'pen') sound(name, penState.x, penState.y, penState.z, volume)
                    else sound(name, x, y + 0.2, z, volume)
                }
            }
        }
        cat.scriptKey = key
        cat.scriptTime = scriptTime

        const poseName = cat.petted ? 'petted'
            : script ? script.pose
                : cat.mode !== 'route' ? (speed > 0.12 || cat.still < 1.2 ? 'walk' : 'sit')
                    : where.pose
        const target = POSES[poseName]
        const blend = 1 - Math.exp(-delta * (script ? 7 : 4))
        for (const name of KEYS) cat.pose[name] += (target[name] - cat.pose[name]) * blend
        const pose = cat.pose

        let facing
        if (cat.mode !== 'route' && !cat.petted) facing = speed > 0.15 ? Math.atan2(cat.vx, cat.vz) : Math.atan2(toX, toZ)
        else facing = script ? script.heading : where.heading
        const turning = wrap(facing - cat.heading) * (1 - Math.exp(-delta * (script || cat.mode !== 'route' ? 7 : 5)))
        cat.heading = wrap(cat.heading + turning)
        // Steps round when it turns on the spot, rather than sliding its feet.
        if (!cat.petted && !airborne) cat.phase += delta * speed * 15 + Math.min(0.3, Math.abs(turning)) * 2.2
        const walking = 1 - Math.min(1, pose.rear + pose.low)

        root.current.position.set(x, y, z)
        root.current.rotation.y = cat.heading
        const spot = live.current.position
        spot[0] = x
        spot[1] = y + 0.28 - pose.low * 0.1
        spot[2] = z

        const breathe = 1 + Math.sin(time * (pose.low > 0.5 ? 1.6 : 2.6)) * 0.018
        // Sitting settles the rump onto the floor; batting rises off it.
        // Half-crouched (stalking, gathering to spring), the bent legs are
        // shorter: the body sinks with them so its paws stay on the ground.
        const bent = 4 * pose.low * (1 - pose.low)
        body.current.position.y = 0.215 - pose.low * 0.105 - bent * 0.03 - pose.rear * 0.085 + pose.lift * 0.075
            + Math.abs(Math.sin(cat.phase)) * 0.008 * walking + airborne * 0.03
        // Raising a forepaw lifts the chest a little.
        const paw = script?.paw
        const pawUp = paw?.amount ?? 0
        body.current.position.y += pawUp * 0.025
        body.current.rotation.x = pose.pitch + (script?.lean ?? 0) - pawUp * 0.2
        body.current.scale.set(breathe, breathe, 1)

        // Legs: diagonal pairs swing when walking; tuck under when sitting
        // or lying down; stretch out in a leap; reach up to bat.
        const swing = Math.sin(cat.phase) * 0.5 * walking
        legs.current.forEach((leg, index) => {
            if (!leg) return
            const front = index < 2
            const pair = index === 0 || index === 3 ? 1 : -1
            leg.rotation.z = 0
            if (front) {
                leg.rotation.x = swing * pair - pose.pitch - pose.low * 1.35 - pose.reach * (2.3 + 0.35 * Math.sin(time * 9 + index * 2))
                    - airborne * 0.9 - (script?.lean ?? 0)
                if (index === 0 && paw) {
                    // The right forepaw rises high and comes down on the pen.
                    // (forward and up to about chin height, whatever the crouch).
                    leg.rotation.x += (-1.75 - leg.rotation.x) * paw.amount
                    leg.rotation.z = -paw.amount * 0.4 * paw.sweep
                }
            } else {
                // Sitting folds the hind leg (museumCatHindLeg): thigh forward
                // along the body, hock on the floor, foot flat beside the rump.
                const tilt = body.current.rotation.x
                const fold = pose.rear * (1 - pose.reach)
                museumCatHindLeg(fold, swing * pair + pose.reach * 1.1 - pose.low * 1.45 + airborne * 0.8 + tilt,
                    body.current.position.y, HIND_ANGLES)
                leg.position.x = (index === 3 ? 1 : -1) * (0.056 + MUSEUM_CAT_HIND.out * fold)
                leg.rotation.x = HIND_ANGLES[0] - tilt
                const joints = hindJoints.current[index]
                if (joints?.[0] && joints[1] && joints[2]) {
                    joints[0].rotation.x = HIND_ANGLES[1] - HIND_ANGLES[0]
                    joints[1].rotation.x = HIND_ANGLES[2] - HIND_ANGLES[1]
                    // The paw stays level, flat on whatever it stands on.
                    joints[2].rotation.x = -HIND_ANGLES[2]
                }
            }
            // Front legs straighten to reach the floor from the raised chest.
            leg.scale.y = 1 - pose.low * 0.35 + (front ? pose.rear * 0.43 * (1 - pose.reach) : 0)
            const footPad = paws.current[index]
            if (footPad) footPad.scale.y = 0.015 / leg.scale.y
        })

        // Head and eyes: turn to what it is watching (a happening's pen or
        // moth, else a visitor close by), the head within its limits and the
        // eyes the rest of the way; washing keeps the head to its work.
        let lookX
        let lookY
        let lookZ
        let wanted
        if (script?.look) {
            [lookX, lookY, lookZ] = script.look
            wanted = 1
        } else {
            lookX = vx
            lookY = self ? eye + (self.height ?? 0) - (self.crouch ? 0.55 : 0) : frame.camera.position.y
            lookZ = vz
            const resting = cat.petted || speed < 0.2
            wanted = distance < (resting ? 3.2 : 2.3) ? 1 : 0
        }
        const sin = Math.sin(cat.heading)
        const cos = Math.cos(cat.heading)
        const dx = lookX - x
        const dz = lookZ - z
        const sideways = dx * cos - dz * sin
        const ahead = dx * sin + dz * cos - 0.32
        const yaw = Math.atan2(sideways, ahead)
        const pitch = Math.atan2(lookY - (y + 0.42 - pose.low * 0.14 + pose.lift * 0.15), Math.hypot(sideways, ahead))
        if (Math.abs(yaw) > 2.4) wanted = 0
        cat.lookWeight += (wanted - cat.lookWeight) * (1 - Math.exp(-delta * 3))
        const turnable = (1 - pose.groom) * (pose.low > 0.6 ? 0.55 : 1)
        const limit = speed > 0.2 && !script ? 0.7 : 1.05
        const headEase = 1 - Math.exp(-delta * 4.5)
        cat.lookYaw += (THREE.MathUtils.clamp(yaw, -limit, limit) * cat.lookWeight * turnable - cat.lookYaw) * headEase
        cat.lookPitch += (THREE.MathUtils.clamp(pitch, script?.look ? -1 : -0.6, 0.75) * cat.lookWeight * turnable - cat.lookPitch) * headEase
        const wash = pose.groom * Math.sin(time * 5) * 0.18
        // A little nod down with each pat, eyes on its paw.
        head.current.rotation.set(pose.head - pose.pitch * 0.85 + wash - cat.lookPitch - (script?.lean ?? 0) * 0.6 + pawUp * 0.3,
            cat.lookYaw + pose.groom * 0.35, pose.groom * 0.25)
        const eyeEase = 1 - Math.exp(-delta * 14)
        cat.pupilX += (THREE.MathUtils.clamp((yaw * cat.lookWeight - cat.lookYaw) / 0.7, -1, 1) - cat.pupilX) * eyeEase
        cat.pupilY += (THREE.MathUtils.clamp((pitch * cat.lookWeight - cat.lookPitch) / 0.45, -1, 1) - cat.pupilY) * eyeEase
        const wide = script?.hunt ? 0.0105 : PUPIL.x + 0.003 * cat.lookWeight
        cat.pupilWide += (wide - cat.pupilWide) * (1 - Math.exp(-delta * 3))
        const px = cat.pupilX * 0.0085
        const py = cat.pupilY * 0.0062
        const depth = 0.0045 * Math.sqrt(Math.max(0.25, 1 - (px / 0.0165) ** 2 - (py / 0.016) ** 2))
        for (const pupil of pupils.current) {
            if (!pupil) continue
            pupil.position.set(px, py, depth)
            pupil.scale.x = cat.pupilWide
        }
        // A loafing or washing cat opens its eyes (half way) for a visitor.
        const open = Math.max(pose.eyes, cat.lookWeight * (pose.low > 0.6 ? 0.55 : pose.groom > 0.5 ? 0.7 : 1))
        const blink = (time % 4.3) < 0.12 ? 0.1 : 1
        for (const eye of eyes.current) if (eye) eye.scale.y = Math.max(0.08, open * blink)

        // Tail: raised with a hooked tip and swaying when walking; at rest it
        // drops to the floor and curls round the cat's side; it lashes when
        // the cat is hunting.
        tailRoot.current.position.y = 0.035 * (1 - pose.curl)
        tailRoot.current.rotation.x = -pose.pitch + 0.8 * pose.tail - 1.0 * pose.curl
        const lash = script?.hunt || knock ? 1.8 : 1
        tail.current.forEach((segment, index) => {
            if (!segment) return
            const k = index / TAIL_SEGMENTS
            const sway = Math.sin(time * (cat.petted ? 1.4 : 2.2 * lash) - index * 0.6) * (0.12 + 0.12 * k)
            // The tip flicks up with each pat.
            segment.rotation.x = pose.tail * (0.05 - 0.45 * k * k) + pose.curl * (index === 0 ? 0.3 : index === 1 ? 0.7 : 0) - pawUp * 0.35 * k
            segment.rotation.y = sway * (0.5 + walking) + pose.curl * (index >= 2 ? 0.36 : 0) + pawUp * 0.3 * k * Math.sin(time * 16 - index)
        })

        shadow.current.visible = airborne < 0.05
        shadow.current.scale.set(0.42 + pose.low * 0.08, 0.7 - pose.rear * 0.12, 1)

        // The pen: on the counter, falling, or on the floor. Put back on the
        // desk (someone tidied it) only while this visitor is not looking.
        if (pen.current) {
            // (Never past the cat's next visit to the desk, though.)
            const tidying = !penState.floor && cat.penOnFloor && !where.desk && !forcedDesk
            if (!tidying || !inView(frame.camera, pen.current.position, penState)) {
                pen.current.position.set(penState.x, penState.y, penState.z)
                pen.current.rotation.set(penState.tilt, penState.yaw, penState.spin)
                cat.penOnFloor = penState.floor
            }
        }

        // The moth: flutters on its path, wings beating.
        if (moth.current) {
            const shown = Boolean(mothAt && mothAt.opacity > 0.01)
            moth.current.visible = shown
            if (shown) {
                const previous = moth.current.position
                const travel = Math.atan2(mothAt.x - previous.x, mothAt.z - previous.z)
                if (Math.hypot(mothAt.x - previous.x, mothAt.z - previous.z) > 1e-4) moth.current.rotation.y += wrap(travel - moth.current.rotation.y) * 0.3
                moth.current.position.set(mothAt.x, mothAt.y, mothAt.z)
                const beat = 0.15 + 0.95 * Math.abs(Math.sin(time * 22 + Math.sin(time * 3) * 2))
                if (wings.current[0]) wings.current[0].rotation.z = beat
                if (wings.current[1]) wings.current[1].rotation.z = -beat
                // Wings and body: their own materials, shared by nothing else.
                if (wings.current[0]) wings.current[0].material.opacity = mothAt.opacity
                moth.current.children[0].material.opacity = mothAt.opacity
                if (mothGlow.current) mothGlow.current.material.opacity = mothAt.opacity * 0.32
            }
        }

        // Hearts rise and fade after a pet.
        hearts.current.forEach((sprite, index) => {
            const heart = cat.hearts[index]
            if (!sprite) return
            if (!heart) {
                sprite.visible = false
                return
            }
            heart.age += delta
            const t = heart.age / 1.6
            sprite.visible = heart.age > 0 && t < 1
            if (!sprite.visible) return
            sprite.position.set(x + heart.side, y + 0.5 + t * 0.45, z)
            sprite.material.opacity = Math.sin(Math.PI * t)
            sprite.scale.setScalar(0.1 + t * 0.05)
        })
        if (cat.hearts.length && cat.hearts.every(heart => heart.age > 1.6)) cat.hearts = []
    })

    if (!active) return null
    return (
        <>
            <group ref={root} name="museum-cat" scale={1.15}>
                <mesh ref={shadow} rotation-x={-Math.PI / 2} position={[0, 0.004, 0.02]} renderOrder={1}>
                    <planeGeometry args={[1, 1]} />
                    <meshBasicMaterial map={kit.shadow} transparent depthWrite={false} opacity={0.5} />
                </mesh>
                {/* Pivot at the hips, so sitting tips the front up. */}
                <group ref={body} position={[0, 0.215, -0.16]}>
                    <mesh geometry={kit.body} material={kit.coat} />
                    <Fur kit={kit} geometry={kit.body} hair="longHair" />
                    <group ref={head} position={[0, 0.122, 0.395]} scale={1.07}>
                        <mesh geometry={kit.head} material={kit.coat} />
                        <Fur kit={kit} geometry={kit.head} hair="faceHair" />
                        {[-1, 1].map(side => (
                            <Ball key={side} kit={kit} material="white" position={[side * 0.016, -0.03, 0.068]} scale={[0.02, 0.016, 0.02]}>
                                <Fur kit={kit} geometry={kit.sphere} hair="pawHair" />
                            </Ball>
                        ))}
                        <Ball kit={kit} material="white" position={[0, -0.046, 0.062]} scale={[0.017, 0.011, 0.016]}>
                            <Fur kit={kit} geometry={kit.sphere} hair="pawHair" />
                        </Ball>
                        <Ball kit={kit} material="pink" position={[0, -0.015, 0.085]} scale={[0.0105, 0.0072, 0.007]} />
                        <lineSegments geometry={kit.whiskers} material={kit.whisker} />
                        {[-1, 1].map(side => <Ear key={side} kit={kit} side={side} />)}
                        {[-1, 1].map(side => <Eye key={side} kit={kit} side={side} onRef={setEye} onPupil={setPupil} />)}
                    </group>
                    {[-1, 1].map(side => <Leg key={`f${side}`} kit={kit} side={side} onRef={setLeg} onPaw={setPaw} />)}
                    {[-1, 1].map(side => <HindLeg key={`r${side}`} kit={kit} side={side} onRef={setLeg} onPaw={setPaw} onJoints={setJoints} />)}
                    <group ref={tailRoot} position={[0, 0.035, -0.105]}>
                        <TailChain kit={kit} onRef={setTail} index={0} />
                    </group>
                </group>
            </group>
            {[0, 1, 2].map(index => (
                <sprite key={index} ref={sprite => { hearts.current[index] = sprite }} visible={false} renderOrder={25} name="museum-cat-heart">
                    <spriteMaterial map={kit.heart} transparent depthWrite={false} toneMapped={false} />
                </sprite>
            ))}
            <Pen kit={kit} onRef={setPen} />
            <Moth kit={kit} onRef={setMoth} onWing={setWing} onGlow={setGlow} />
        </>
    )
}

// Each tail segment hangs off the end of the one before.
function TailChain({ kit, onRef, index }) {
    if (index >= TAIL_SEGMENTS) return null
    return (
        <group ref={segment => onRef(index, segment)} position={[0, 0, index ? -TAIL_STEP : 0]}>
            <mesh geometry={kit.tail} material={kit.fur} scale={[1 - index * 0.065, 1 - index * 0.065, 1]} />
            <Fur kit={kit} geometry={kit.tail} hair="tailHair" scale={[1 - index * 0.065, 1 - index * 0.065, 1]} />
            <TailChain kit={kit} onRef={onRef} index={index + 1} />
        </group>
    )
}
