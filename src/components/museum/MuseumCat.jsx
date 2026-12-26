import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
    MUSEUM_CAT_DESK, MUSEUM_CAT_KNOCK, MUSEUM_CAT_MOTH, MUSEUM_CAT_MOTH_BATS, MUSEUM_PEN, museumCatAt, museumCatClear,
    museumCatDeskAt, museumCatDeskPlaces, museumCatFloorY, museumCatKnocks, museumCatMothAt, museumCatMothChase, museumCatPenAt, museumCatPenFall,
    museumCatPenLands, museumCatRestPose, museumCatRoute, museumCatSchedule,
} from '../../utils/museumCat'
import {
    CAT_BONES, CAT_SCALE, CAT_SPINE, catFrame, catPointAt, catSpineAt, createCatFeet, createCatPose, createCatSpine, layCatSpine, plantCatFeet, solveCatHindLeg,
    solveCatLimb, stepCatFeet, stepCatPose,
} from '../../utils/museumCatRig'
import { CAT_LATE, CAT_MANNERS, catChased, catGuest, catLateness, catVisitSpot, catWatches } from '../../utils/museumCatManners'
import { museumHappeningAt, museumHappeningRandom, nextMuseumHappening } from '../../utils/museumHappenings'
import { createMuseumWheelchairs } from '../../utils/museumWheelchairs'
import { registerMuseumProp, relayMuseumProp } from '../../utils/museumProps'
import { playMuseumSound } from './museumSound'
import './museumGalleryLifeSounds'
import { applyMuseumFinish } from '../../utils/museumGalleryFinish'
import { museumPeople, reportMuseumCompany } from './museumAvatarCompany'
import { museumLaidOver } from './museumGroundShadows'
import { useOneShaderPage } from './museumOneShader'
import { CAT_DETAIL, CAT_FUR_SHELLS, CAT_FUR_SHORT_SHELLS, catDetailAt, createCatFurMaterial, growCatFur, seenUpClose, showCatDetail } from './museumCatFur'

// The gallery cat: a tuxedo cat that walks the hall on its own schedule
// (museumCat.js), sits, washes and naps, turns its head and eyes to visitors
// who come close, steps out of their way, and purrs when petted; then, for
// the visitor who petted it, trots after them for a while before wandering
// back to its round. Now and then it hops onto the reception desk and bats
// the guestbook pen onto the floor, and about once an hour it chases a moth
// (both from the clock, so everyone sees them together). A smooth lathed
// body laid along a bending spine, a shaped head painted with vertex colours
// (white bib, blaze and socks), big eyes with a glint, cupped ears, whiskers,
// jointed legs that plant their paws and a jointed, all-black tail: a few dozen
// small meshes sharing a handful of materials; no lights, no textures but its
// shadow (and the moth's wings). How it stands and steps is museumCatRig.js.

const TAIL_SEGMENTS = 7
const TAIL_STEP = 0.054
const PET_SECONDS = 5
// After a moth it trots this much faster until it is back on time.
const CATCH_UP = 0.6
// After a pet it trots after that visitor this long, this far off.
const FOLLOW = Object.freeze({ seconds: 17, near: 0.8, far: 1.2, keep: 1.0, leash: 6 })
// How close (m) it comes to be stroked, sitting up and on its feet.
const STROKED = [0.45, 0.58]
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

// Body: lathed round the spine (+z forward from the hips): a round rump, a
// slimmer waist, deep ribs, and a neck rising to the head; white bib, throat
// and belly. Its rings are laid along the bent spine every frame (bendBody).
function bodyGeometry() {
    const geometry = new THREE.LatheGeometry(profile([
        [0, -0.135], [0.044, -0.13], [0.077, -0.112], [0.094, -0.08], [0.1, -0.035], [0.095, 0.025], [0.085, 0.09],
        [0.088, 0.15], [0.096, 0.21], [0.093, 0.26], [0.078, 0.31], [0.063, 0.35], [0.056, 0.39], [0.053, 0.43], [0.04, 0.462], [0, 0.475],
    ], 30), 16)
    geometry.rotateX(Math.PI / 2)
    geometry.deleteAttribute('uv')
    geometry.deleteAttribute('normal')
    const merged = mergeVertices(geometry)
    const position = merged.attributes.position
    for (let index = 0; index < position.count; index += 1) {
        const y = position.getY(index)
        const z = position.getZ(index)
        // The belly tucks up towards the hind legs; the chest is deeper.
        const under = y < 0 ? 1 - 0.2 * Math.exp(-(((z - 0.07) / 0.09) ** 2)) + 0.12 * Math.exp(-(((z - 0.22) / 0.08) ** 2)) : 1
        position.setXYZ(index, position.getX(index) * 0.84, y * 0.96 * under, z)
    }
    merged.computeVertexNormals()
    paint(merged, (x, y, z) => {
        const chest = smooth(0.2, 0.29, z) * (1 - smooth(-0.03, 0.02, y + 0.6 * Math.abs(x)))
        const belly = smooth(0.0, 0.12, z) * (1 - smooth(-0.088, -0.07, y))
        return Math.max(chest, belly)
    })
    // Every lathe ring shares one distance along the spine.
    const rings = [...new Set(Array.from({ length: position.count }, (_, index) => position.getZ(index).toFixed(5)))].map(Number).sort((a, b) => a - b)
    merged.userData.ring = Uint8Array.from({ length: position.count }, (_, index) => rings.indexOf(Number(position.getZ(index).toFixed(5))))
    merged.userData.rest = position.array.slice()
    merged.userData.restNormal = merged.attributes.normal.array.slice()
    merged.userData.spine = createCatSpine(rings)
    position.setUsage(THREE.DynamicDrawUsage)
    merged.attributes.normal.setUsage(THREE.DynamicDrawUsage)
    // It bends about: bounds that hold it in any pose.
    merged.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.2, 0), 0.75)
    return merged
}

// The same points joined up more plainly: every `ringStep`th ring, every
// `sideStep`th point round it. It bends with the body, being the body.
function plainerBody(body, ringStep, sideStep) {
    const { ring, rest } = body.userData
    const rings = []
    ring.forEach((at, vertex) => (rings[at] ??= []).push(vertex))
    for (const points of rings) points.sort((a, b) => Math.atan2(rest[a * 3 + 1], rest[a * 3]) - Math.atan2(rest[b * 3 + 1], rest[b * 3]))
    const kept = rings.filter((_, at) => at % ringStep === 0 || at === rings.length - 1).map(points => (points.length > 1 ? points.filter((_, side) => side % sideStep === 0) : points))
    const index = []
    for (let at = 1; at < kept.length; at += 1) {
        const [back, front] = [kept[at - 1], kept[at]]
        const round = Math.max(back.length, front.length)
        for (let side = 0; side < round; side += 1) {
            const [a, b, c, d] = [back[side % back.length], back[(side + 1) % back.length], front[side % front.length], front[(side + 1) % front.length]]
            if (a !== b) index.push(a, b, d)
            if (c !== d) index.push(a, d, c)
        }
    }
    const view = new THREE.BufferGeometry()
    for (const [name, attribute] of Object.entries(body.attributes)) view.setAttribute(name, attribute)
    view.setIndex(index)
    view.boundingSphere = body.boundingSphere
    return view
}

// The body's skin along the spine as it lies now. `breath` swells the ribs,
// `flat` spreads it on the floor when it lies down; `coat` makes up for hairs not drawn.
function bendBody(geometry, breath, flat, coat = 0) {
    const { ring, rest, restNormal, spine } = geometry.userData
    const position = geometry.attributes.position
    const normal = geometry.attributes.normal
    const at = position.array
    const facing = normal.array
    // The points of a ring all turn alike.
    const turned = geometry.userData.turned ??= new Float32Array(spine.rings.length * 7)
    for (let r = 0; r < spine.rings.length; r += 1) {
        turned[r * 7] = Math.cos(spine.pitch[r])
        turned[r * 7 + 1] = Math.sin(spine.pitch[r])
        turned[r * 7 + 2] = Math.cos(spine.yaw[r])
        turned[r * 7 + 3] = Math.sin(spine.yaw[r])
        turned[r * 7 + 4] = Math.cos(spine.roll[r])
        turned[r * 7 + 5] = Math.sin(spine.roll[r])
        turned[r * 7 + 6] = Math.max(0, 1 - Math.abs(spine.rings[r] - 0.18) / 0.2)
    }
    for (let v = 0; v < ring.length; v += 1) {
        const r = ring[v]
        const i = v * 3
        const cp = turned[r * 7]
        const sp = turned[r * 7 + 1]
        const cw = turned[r * 7 + 2]
        const sw = turned[r * 7 + 3]
        const cr = turned[r * 7 + 4]
        const sr = turned[r * 7 + 5]
        const chest = turned[r * 7 + 6]
        const rx = rest[i] * (1 + breath * chest + 0.13 * flat + coat)
        const ry = rest[i + 1] * (1 + breath * 0.7 * chest - 0.09 * flat + coat)
        const x = rx * cr - ry * sr
        const y = rx * sr + ry * cr
        at[i] = spine.x[r] + x * cw + y * sp * sw
        at[i + 1] = spine.y[r] + y * cp
        at[i + 2] = spine.z[r] - x * sw + y * sp * cw
        const nx = restNormal[i] * cr - restNormal[i + 1] * sr
        const ny = restNormal[i] * sr + restNormal[i + 1] * cr
        const nz = restNormal[i + 2]
        facing[i] = nx * cw + (ny * sp + nz * cp) * sw
        facing[i + 1] = ny * cp - nz * sp
        facing[i + 2] = -nx * sw + (ny * sp + nz * cp) * cw
    }
    position.needsUpdate = true
    normal.needsUpdate = true
}

// Head: a sphere with full cheeks, a flatter brow and face, and a white
// blaze running up between the eyes from the muzzle and chin.
function headGeometry(round = 28, tall = 20) {
    let geometry = new THREE.SphereGeometry(1, round, tall)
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

// Leg bones hang from their joint, tapering; `sock` is where the white begins.
function boneGeometry(points, sock = null, rings = 6, round = 8) {
    const geometry = new THREE.LatheGeometry(profile(points, rings), round)
    return paint(geometry, (x, y) => sock === null ? 0 : 1 - smooth(sock - 0.012, sock + 0.012, y))
}

// A paw: a low pad with four toes at the front.
function pawGeometry(plain = false) {
    const toe = (x, z, r) => new THREE.SphereGeometry(r, plain ? 5 : 6, plain ? 3 : 4).scale(0.92, 0.95, 1.25).translate(x, -0.002, z)
    const merged = mergeGeometries([new THREE.SphereGeometry(1, plain ? 8 : 10, plain ? 5 : 6).scale(0.0235, 0.0155, 0.028),
        toe(-0.0165, 0.018, 0.009), toe(-0.0058, 0.025, 0.0098), toe(0.0058, 0.025, 0.0098), toe(0.0165, 0.018, 0.009)])
    merged.deleteAttribute('uv')
    return merged
}

// A cupped ear, hinged at its base: a rounded triangle bowed backward, black
// outside; `inner` is the pink hollow, just proud of its front; `back` only
// the side that fur grows on.
function earGeometry(inner = false, back = false, plain = false) {
    const across = plain ? 4 : 8
    const rows = plain ? 3 : 7
    const positions = []
    const indices = []
    const sheet = (front, start) => {
        for (let row = 0; row <= rows; row += 1) {
            const v = row / rows
            const half = (inner ? 0.026 : 0.0345) * (1 - v ** 1.35) ** 0.8 + 0.0008
            for (let column = 0; column <= across; column += 1) {
                const u = column / across * 2 - 1
                const bow = 0.021 * (1 - u * u) * (1 - 0.62 * v)
                positions.push(u * half, (inner ? 0.007 : 0) + v * (inner ? 0.058 : 0.072), -bow + (front ? 0.0022 : 0) + (inner ? 0.003 : 0) - 0.006 * v)
            }
        }
        for (let row = 0; row < rows; row += 1) for (let column = 0; column < across; column += 1) {
            const a = start + row * (across + 1) + column
            const b = a + across + 1
            indices.push(...(front ? [a, a + 1, b + 1, a, b + 1, b] : [a, b + 1, a + 1, a, b, b + 1]))
        }
    }
    if (!back) sheet(true, 0)
    if (!inner) sheet(false, positions.length / 3)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
}

// Where each hair is rooted, however the skin under it bends.
function rooted(geometry) {
    geometry.setAttribute('furRoot', geometry.attributes.position.clone())
    return geometry
}

// The iris (facing +z): gold round the pupil, greener outward, and a black rim,
// so the eye sits in the face instead of on it.
function irisGeometry(round = 16, tall = 11) {
    const geometry = new THREE.SphereGeometry(1, round, tall)
    geometry.deleteAttribute('uv')
    const position = geometry.attributes.position
    const colors = new Float32Array(position.count * 3)
    const [gold, green, rim, color] = ['#e2bf3c', '#a3b03c', '#0d0b06', '#000000'].map(value => new THREE.Color(value))
    for (let index = 0; index < position.count; index += 1) {
        const out = Math.hypot(position.getX(index), position.getY(index))
        color.copy(gold).lerp(green, smooth(0.25, 0.7, out)).lerp(rim, position.getZ(index) > 0 ? smooth(0.78, 0.94, out) : 1).toArray(colors, index * 3)
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    return geometry
}

// Fine tapering hairs, bowed by their own weight. (Drawn as lines they had a
// shader to themselves; these wear the coat's.)
function whiskerGeometry() {
    const positions = []
    const normals = []
    const index = []
    const [from, to, middle, along, out, up] = Array.from({ length: 6 }, () => new THREE.Vector3())
    const across = new THREE.Vector3()
    const RINGS = 4
    for (const side of [-1, 1]) for (const [rise, droop] of [[0.006, 0.012], [0, -0.004], [-0.006, -0.02]]) {
        const first = positions.length / 3
        from.set(side * 0.026, -0.028 + rise, 0.08)
        to.set(side * 0.105, -0.024 + droop, 0.058)
        along.copy(to).sub(from).normalize()
        across.crossVectors(along, up.set(0, 1, 0)).normalize()
        up.crossVectors(across, along)
        for (let ring = 0; ring <= RINGS; ring += 1) {
            const t = ring / RINGS
            middle.lerpVectors(from, to, t)
            middle.y += 0.007 * Math.sin(Math.PI * t)
            for (let corner = 0; corner < 3; corner += 1) {
                const angle = corner / 3 * Math.PI * 2
                out.copy(across).multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle))
                normals.push(out.x, out.y, out.z)
                positions.push(...middle.clone().addScaledVector(out, 0.00055 * (1 - 0.8 * t)).toArray())
                if (ring < RINGS) {
                    const [here, next] = [first + ring * 3 + corner, first + ring * 3 + (corner + 1) % 3]
                    index.push(here, next, here + 3, next, next + 3, here + 3)
                }
            }
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geometry.setIndex(index)
    return geometry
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

// The skin pushed out (m) to where the hairs on it end, more or less.
function puffed(geometry, by) {
    const { position, normal } = geometry.attributes
    for (let index = 0; index < position.count; index += 1) {
        position.setXYZ(index, position.getX(index) + by * normal.getX(index), position.getY(index) + by * normal.getY(index), position.getZ(index) + by * normal.getZ(index))
    }
    return geometry
}

// Each leg bone: its outline from joint to joint, and where the white sock begins.
const BONES = {
    upper: [[[0.0212, -CAT_BONES.upper - 0.004], [0.025, -0.06], [0.03, -0.005], [0.024, 0.02]], null],
    fore: [[[0.018, -CAT_BONES.fore], [0.0165, -0.08], [0.0185, -0.04], [0.0212, 0.005]], -0.052],
    thigh: [[[0.0215, -CAT_BONES.thigh - 0.005], [0.028, -0.05], [0.03, 0.01]], null],
    shin: [[[0.0162, -CAT_BONES.shin - 0.003], [0.0185, -0.05], [0.0215, 0.005]], null],
    foot: [[[0.0185, -CAT_BONES.foot], [0.0162, -0.032], [0.0165, 0.004]], -0.014],
}

// A part of the cat: `name` in the kit, and its plain self from further off,
// where a `tiny` one is not drawn at all.
function Part({ kit, name, material, tiny = false, ...props }) {
    return <mesh geometry={kit[name]} material={kit[material]} userData={{ shapes: [kit[name], kit[`${name}Far`]], tiny }} {...props} />
}

function useCatKit() {
    useOneShaderPage()
    const kit = useMemo(() => {
        const tail = new THREE.CapsuleGeometry(0.0195, 0.042, 3, 8).rotateX(Math.PI / 2).translate(0, 0, -TAIL_STEP / 2)
        const r = MUSEUM_PEN.radius
        const half = MUSEUM_PEN.length / 2
        // The pen lies along z: nib at -z, cap at +z.
        const along = (geometry, z) => geometry.rotateX(Math.PI / 2).translate(0, 0, z)
        // Wings hinge on the moth's body (x = 0), lying flat.
        // (Painted on both faces: a sheet seen from behind is another shader.)
        const wing = mergeGeometries([0, Math.PI].map(turned => {
            const face = new THREE.PlaneGeometry(0.075, 0.075).translate(0.0375, 0, 0).rotateX(-Math.PI / 2)
            if (!turned) return face
            face.index.array.forEach((_, i, all) => { if (i % 3 === 0) [all[i], all[i + 1]] = [all[i + 1], all[i]] })
            return face
        }))
        // The dark of the eye on the wing, for all of the body.
        const mothBody = new THREE.SphereGeometry(1, 10, 7)
        mothBody.attributes.uv.array.forEach((_, i, all) => { all[i] = i % 2 ? 1 - 22 / 64 : 38 / 64 })
        const wingMap = mothWingTexture()
        const body = rooted(bodyGeometry())
        return {
            // Short fur (strands along the body, in clumps) in the cat's own
            // frame, so it moves with it; bare skin on the nose and ears.
            coat: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.74 }), 'fur', { local: true }),
            // The hairs standing off them, seen from close by (museumCatFur.js):
            // a full coat on the body, close-cropped on the face and legs.
            longHair: createCatFurMaterial({ vertexColors: true, length: 0.0235 }),
            faceHair: createCatFurMaterial({ vertexColors: true, length: 0.0095, locks: 1.9 }),
            legHair: createCatFurMaterial({ vertexColors: true, length: 0.0115, shells: CAT_FUR_SHORT_SHELLS, comb: [0, -1, -0.3] }),
            haunchHair: createCatFurMaterial({ color: FUR, length: 0.021, comb: [0, -0.8, -0.6] }),
            tailHair: createCatFurMaterial({ color: FUR, length: 0.024 }),
            pawHair: createCatFurMaterial({ color: WHITE, length: 0.0075, locks: 1.5, shells: CAT_FUR_SHORT_SHELLS, comb: [0, -0.4, -0.8] }),
            fur: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: FUR, roughness: 0.72 }), 'fur', { local: true }),
            white: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.85 }), 'fur', { local: true }),
            pink: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#c98a84', roughness: 0.6 }), 'leather', { local: true }),
            strap: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#a3182a', roughness: 0.5 }), 'leather', { local: true }),
            eye: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, emissive: '#3a3610', emissiveIntensity: 0.35 }),
            pupil: new THREE.MeshStandardMaterial({ color: '#0b0a08', roughness: 0.15 }),
            glint: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
            // Jade lacquer, so it shows against the dark desk and the red runner.
            lacquer: new THREE.MeshStandardMaterial({ color: '#2f7a5f', roughness: 0.2, metalness: 0.1, emissive: '#0c2a1f', emissiveIntensity: 0.6 }),
            gold: applyMuseumFinish(new THREE.MeshStandardMaterial({ color: '#b9a066', roughness: 0.3, metalness: 0.85 }), 'brass', { local: true }),
            // One paint for the whole moth, which gives its own light, as the shadows on
            // the floor do: their shader, and not two more for ten seconds an hour.
            mothPaint: museumLaidOver(new THREE.MeshBasicMaterial({ map: wingMap, color: '#8d8470', transparent: true, depthWrite: false })),
            sphere: rooted(new THREE.SphereGeometry(1, 14, 9)),
            bead: rooted(new THREE.SphereGeometry(1, 10, 7)),
            body,
            head: rooted(headGeometry()),
            upper: rooted(boneGeometry(...BONES.upper)),
            fore: rooted(boneGeometry(...BONES.fore)),
            thigh: rooted(boneGeometry(...BONES.thigh)),
            shin: rooted(boneGeometry(...BONES.shin)),
            foot: rooted(boneGeometry(...BONES.foot)),
            paw: rooted(pawGeometry()),
            // What hairs grow from: under them nobody sees how round a part is,
            // and each is drawn a dozen times over.
            bodyFur: plainerBody(body, 2, 1),
            headFur: rooted(headGeometry(20, 13)),
            sphereFur: rooted(new THREE.SphereGeometry(1, 11, 7)),
            beadFur: rooted(new THREE.SphereGeometry(1, 8, 5)),
            upperFur: rooted(boneGeometry(...BONES.upper, 4, 7)),
            foreFur: rooted(boneGeometry(...BONES.fore, 4, 7)),
            thighFur: rooted(boneGeometry(...BONES.thigh, 4, 7)),
            shinFur: rooted(boneGeometry(...BONES.shin, 4, 7)),
            footFur: rooted(boneGeometry(...BONES.foot, 4, 7)),
            pawFur: rooted(pawGeometry(true)),
            tailFur: rooted(new THREE.CapsuleGeometry(0.0195, 0.042, 2, 7).rotateX(Math.PI / 2).translate(0, 0, -TAIL_STEP / 2)),
            // And the whole cat from across the hall, as thick as it is with its coat on.
            bodyFar: plainerBody(body, 3, 2),
            headFar: puffed(headGeometry(14, 9), 0.005),
            sphereFar: new THREE.SphereGeometry(1.14, 8, 6),
            beadFar: new THREE.SphereGeometry(1.14, 6, 4),
            upperFar: puffed(boneGeometry(...BONES.upper, 2, 5), 0.007),
            foreFar: puffed(boneGeometry(...BONES.fore, 3, 5), 0.0055),
            thighFar: puffed(boneGeometry(...BONES.thigh, 2, 5), 0.007),
            shinFar: puffed(boneGeometry(...BONES.shin, 2, 5), 0.0055),
            footFar: puffed(boneGeometry(...BONES.foot, 3, 5), 0.0055),
            pawFar: new THREE.SphereGeometry(1, 6, 4).scale(0.0285, 0.018, 0.037).translate(0, 0, 0.006),
            earFar: earGeometry(false, false, true),
            lidFar: new THREE.SphereGeometry(1, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2),
            collarFar: new THREE.TorusGeometry(0.0675, 0.0085, 4, 12).scale(0.94, 1, 1.7),
            irisFar: irisGeometry(8, 6),
            tailFar: new THREE.CapsuleGeometry(0.033, 0.042, 1, 6).rotateX(Math.PI / 2).translate(0, 0, -TAIL_STEP / 2),
            iris: irisGeometry(),
            lid: new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2),
            ear: earGeometry(),
            earBack: rooted(paint(earGeometry(false, true), () => 0)),
            collar: new THREE.TorusGeometry(0.0675, 0.0066, 8, 28).scale(0.94, 1, 1.7),
            innerEar: earGeometry(true),
            whiskers: whiskerGeometry(),
            tail: rooted(tail),
            shadow: museumLaidOver(new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: 0.5 })),
            glow: glowTexture(),
            heart: heartTexture(),
            penBarrel: along(new THREE.CylinderGeometry(r, r * 0.92, half * 1.25, 16), -half * 0.375),
            penCap: along(new THREE.CylinderGeometry(r * 1.06, r * 1.1, half * 0.75, 16), half * 0.625),
            penBand: along(new THREE.CylinderGeometry(r * 1.14, r * 1.14, 0.008, 16), half * 0.25),
            penNib: along(new THREE.ConeGeometry(r * 0.9, 0.032, 12).rotateX(Math.PI), -half - 0.012),
            penClip: new THREE.BoxGeometry(0.005, 0.004, half * 0.55).translate(0, r * 1.16, half * 0.62),
            wing,
            mothBody,
            wingMap,
        }
    }, [])
    useEffect(() => () => {
        kit.shadow.map.dispose()
        for (const value of Object.values(kit)) value.dispose?.()
    }, [kit])
    return kit
}

// Short coats (legs, paws, muzzle) need fewer shells for the same length.
function Fur({ kit, on, hair, short = false, ...props }) {
    return <instancedMesh args={[kit[`${on}Fur`] ?? kit[on], kit[hair], short ? CAT_FUR_SHORT_SHELLS : CAT_FUR_SHELLS]} {...props} ref={growCatFur} />
}

// `shape`: 'bead' for the small ones, which need fewer facets.
function Ball({ kit, material, position, scale, shape = 'sphere', ...props }) {
    return <Part kit={kit} name={shape} material={material} position={position} scale={scale} {...props} />
}

// Index 0, 1: front legs (right, left: +x is the cat's left); 2, 3: hind legs.
// Each hangs from its joint on the spine; `onJoint(index, slot, group)` hands
// over the joints below (elbow and wrist, or stifle, hock and toes).
function Paw({ kit }) {
    return (
        <Part kit={kit} name="paw" material="white" position={[0, 0, 0.008]}>
            <Fur kit={kit} on="paw" hair="pawHair" short />
        </Part>
    )
}
function Bone({ kit, name, hair = 'legHair' }) {
    return (
        <>
            <Part kit={kit} name={name} material="coat" />
            <Fur kit={kit} on={name} hair={hair} short />
        </>
    )
}
function Haunch({ kit, position, scale }) {
    return (
        <>
            <Ball kit={kit} material="fur" position={position} scale={scale} />
            <Fur kit={kit} on="sphere" hair="haunchHair" position={position} scale={scale} />
        </>
    )
}
function Leg({ kit, side, onRef, onJoint }) {
    const index = side > 0 ? 1 : 0
    return (
        <group ref={group => onRef(index, group)} rotation-order="YZX">
            <Bone kit={kit} name="upper" />
            <Haunch kit={kit} position={[side * -0.004, -0.022, 0]} scale={[0.031, 0.062, 0.043]} />
            <group ref={group => onJoint(index, 0, group)} position={[0, -CAT_BONES.upper, 0]}>
                <Ball kit={kit} shape="bead" material="fur" scale={0.0208} />
                <Bone kit={kit} name="fore" />
                <group ref={group => onJoint(index, 1, group)} position={[0, -CAT_BONES.fore, 0]}><Paw kit={kit} /></group>
            </group>
        </group>
    )
}

function HindLeg({ kit, side, onRef, onJoint }) {
    const index = 2 + (side > 0 ? 1 : 0)
    return (
        <group ref={group => onRef(index, group)} rotation-order="YZX">
            <Bone kit={kit} name="thigh" />
            <Haunch kit={kit} position={[side * 0.006, -0.034, -0.006]} scale={[0.043, 0.08, 0.064]} />
            <group ref={group => onJoint(index, 0, group)} position={[0, -CAT_BONES.thigh, 0]}>
                <Ball kit={kit} shape="bead" material="fur" scale={0.0212} />
                <Bone kit={kit} name="shin" />
                <group ref={group => onJoint(index, 1, group)} position={[0, -CAT_BONES.shin, 0]}>
                    <Ball kit={kit} shape="bead" material="fur" scale={0.0162} />
                    <Bone kit={kit} name="foot" />
                    <group ref={group => onJoint(index, 2, group)} position={[0, -CAT_BONES.foot, 0]}><Paw kit={kit} /></group>
                </group>
            </group>
        </group>
    )
}

const EAR = { x: 0.047, y: 0.05, z: -0.004, pitch: -0.1, yaw: 0.42, roll: 0.3 }
function Ear({ kit, side, onRef }) {
    return (
        <group ref={ear => onRef(side > 0 ? 1 : 0, ear)} position={[side * EAR.x, EAR.y, EAR.z]} rotation={[EAR.pitch, side * EAR.yaw, -side * EAR.roll]}>
            <Part kit={kit} name="ear" material="fur" />
            <Fur kit={kit} on="earBack" hair="faceHair" short />
            <Part kit={kit} tiny name="innerEar" material="pink" />
        </group>
    )
}

// An eye on the face: a gold iris ringed in black, a slit pupil (which slides
// across the iris to follow what the cat watches, and widens when it is
// interested) and a glint, between two furred lids that roll over it to blink,
// to doze and to smile (`onRef` hands them over).
const PUPIL = { x: 0.0048, y: 0.012, z: 0.0055 }
function Eye({ kit, side, onRef, onPupil }) {
    const index = side > 0 ? 1 : 0
    return (
        <group position={[side * 0.036, 0.013, 0.066]} rotation={[-0.08, side * 0.42, side * 0.16]}>
            <Ball kit={kit} shape="iris" material="eye" scale={[0.0158, 0.015, 0.009]} />
            <group scale={[0.018, 0.0176, 0.0116]} ref={lids => onRef(index, lids)}>
                <Part kit={kit} name="lid" material="fur" />
                <Part kit={kit} name="lid" material="fur" />
            </group>
            <Ball kit={kit} tiny material="pupil" position={[0, 0, 0.0045]} scale={[PUPIL.x, PUPIL.y, PUPIL.z]} ref={pupil => onPupil(index, pupil)} />
            <Ball kit={kit} tiny shape="bead" material="glint" position={[0.0045, 0.0055, 0.0085]} scale={0.0032} />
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
            <Ball kit={kit} shape="mothBody" material="mothPaint" scale={[0.009, 0.009, 0.03]} />
            <sprite ref={onGlow} scale={0.26} renderOrder={27}>
                <spriteMaterial map={kit.glow} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} fog={false} opacity={0} />
            </sprite>
            <mesh ref={wing => onWing(0, wing)} geometry={kit.wing} material={kit.mothPaint} renderOrder={26} />
            <mesh ref={wing => onWing(1, wing)} geometry={kit.wing} material={kit.mothPaint} scale={[-1, 1, 1]} renderOrder={26} />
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

// Scratch for its limbs (one cat).
const LAID = {}
const NECK = catFrame()
const FRAME = catFrame()
const JOINT = new THREE.Vector3()
const AIM = new THREE.Vector3()
const SPARE = new THREE.Vector3()
const LIMB = { a: 0, b: 0, c: 0 }
const WASH = { x: 0, y: 0, z: 0, toes: 0, nod: 0, turn: 0, tilt: 0, lick: 0 }
const chance = slot => {
    const value = Math.sin(slot * 127.1 + 3.7) * 43758.5453
    return value - Math.floor(value)
}

// Hangs a leg from JOINT so its paw is at AIM: it swings out to the side as a
// whole, and its bones (LIMB) bend in the plane the body faces.
function reachLeg(leg, yaw, foot) {
    const dx = AIM.x - JOINT.x
    const dz = AIM.z - JOINT.z
    const down = JOINT.y - AIM.y
    const ahead = dx * Math.sin(yaw) + dz * Math.cos(yaw)
    const side = dx * Math.cos(yaw) - dz * Math.sin(yaw)
    const out = down > 0.03 ? Math.atan2(side, down) : THREE.MathUtils.clamp(side * 5, -0.6, 0.6)
    const drop = down > 0.03 ? Math.hypot(down, side) : down
    if (foot === null) solveCatLimb(CAT_BONES.upper, CAT_BONES.fore, drop, ahead, -1, LIMB)
    else solveCatHindLeg(drop, ahead, foot, LIMB)
    leg.position.copy(JOINT)
    leg.rotation.set(-LIMB.a, yaw, THREE.MathUtils.clamp(out, -0.8, 0.8))
    // A last finger's breadth of reach comes from the leg stretching.
    leg.scale.y = foot === null ? THREE.MathUtils.clamp(Math.hypot(drop, ahead) / (CAT_BONES.upper + CAT_BONES.fore), 1, 1.1) : 1
}

// Washing: a few licks of the paw, then it wipes from behind its ear down over
// its cheek three times, tipping its head into each stroke. Offsets of the
// paw from its head, and how the head moves with it.
function catWash(time, out) {
    const cycle = time % 6.6
    const wiping = cycle < 3.6 ? 0 : smooth(3.6, 4, cycle) * (1 - smooth(6.3, 6.6, cycle))
    const bob = Math.sin(time * 9)
    const stroke = ((cycle - 3.8) / 0.85 + 10) % 1
    // Down the face slowly, back up behind the ear quickly.
    const down = stroke < 0.65 ? smooth(0, 0.65, stroke) : 1 - smooth(0.65, 1, stroke)
    const lerp = THREE.MathUtils.lerp
    out.x = lerp(-0.012, lerp(-0.066, -0.026, down), wiping)
    out.y = lerp(-0.085, lerp(0.045, -0.05, down), wiping)
    out.z = lerp(0.07 + bob * 0.008, lerp(0.012, 0.088, down), wiping)
    out.toes = lerp(-0.9, -0.5 + 0.6 * down, wiping)
    out.nod = lerp(0.28 + bob * 0.13, 0.12 + down * 0.3, wiping)
    out.turn = lerp(-0.12, -0.32 + down * 0.2, wiping)
    out.tilt = lerp(0.05, 0.42 - down * 0.5, wiping)
    out.lick = (1 - wiping) * Math.max(0, bob)
    return out
}

const lerpTo = THREE.MathUtils.lerp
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
    const head = useRef(null)
    const tongue = useRef(null)
    const collar = useRef(null)
    const roller = useRef(null)
    const ears = useRef([])
    const eyes = useRef([])
    const pupils = useRef([])
    const legs = useRef([])
    const joints = useRef([])
    const tail = useRef([])
    const tailRoot = useRef(null)
    const shadow = useRef(null)
    const hearts = useRef([])
    const pen = useRef(null)
    const moth = useRef(null)
    const wings = useRef([])
    // `hold`: the cat's own clock is wall time, held back while somebody keeps
    // it from its round (petting, a visit, following) and then caught up again,
    // so every visitor soon sees it in the same place.
    const state = useRef({
        pose: createCatPose('walk'), feet: createCatFeet(), body: { x: 0, z: 0, heading: 0, vx: 0, vz: 0, spin: 0 }, stride: 0, wag: 0, wagSpeed: 0, petPose: null,
        heading: 0, offsetX: 0, offsetZ: 0, hold: 0, where: null,
        petted: 0, lastMeow: -Infinity, near: false, hearts: [],
        ready: false, x: 0, z: 0, prevX: 0, prevZ: 0, vx: 0, vz: 0, speed: 0, still: 0,
        mode: 'route', follow: 0, guest: null, visit: 0, from: 0, slot: null, spot: {}, fled: null, flight: 0, people: [], back: { x: 0, y: 0, z: 0 }, showAt: null, penOnFloor: false, localPet: false, crumbs: new Float32Array(CRUMBS * 2), crumbCount: 0, lineCheck: 0,
        air: 0, give: 0, giveSpeed: 0, lean: 0, lookWeight: 0, lookYaw: 0, lookPitch: 0, pupilX: 0, pupilY: 0, pupilWide: PUPIL.x,
        devShift: null, mothStart: null, mothChase: null, mothCheck: -Infinity, busy: false, scriptKey: null, scriptTime: 0, pen: null, penCheck: -Infinity,
    })
    const live = useRef({ position: [0, 0.3, 0] })
    const setLeg = (index, group) => { legs.current[index] = group }
    const setJoint = (index, slot, group) => { (joints.current[index] ??= [])[slot] = group }
    const setEar = (index, ear) => { ears.current[index] = ear }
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
        const detail = catDetailAt(frame.camera.position.distanceTo(root.current.position), cat.detail)
        if (detail !== cat.detail) {
            cat.detail = detail
            showCatDetail(root.current, detail)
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
        // A visit costs its round only what it would not have spent sitting there
        // anyway; and then it trots, and rests less, until it is back on time.
        cat.hold = catLateness(cat.hold, cat.where, delta, cat.petted > 0 || cat.mode !== 'route')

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
        const where = cat.where = museumCatAt(schedule, catTime)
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
        where.busy = knock
        cat.busy = mothOn || (knock && where.elapsed > 1.2 && where.elapsed < MUSEUM_CAT_KNOCK.down[1] + 0.6)

        // ---- Where it is: its round (or a happening), plus this visitor's own business with it.
        const baseX = script ? script.x : where.x
        const baseZ = script ? script.z : where.z
        const baseY = script ? script.y : 0
        if (!cat.ready) {
            cat.ready = true
            cat.snapped = true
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
        // Everybody about, this visitor too.
        const people = museumPeople(layout, performance.now(), cat.people)
        const vx = self ? self.x : frame.camera.position.x
        const vz = self ? self.z : frame.camera.position.z
        const toX = vx - cat.x
        const toZ = vz - cat.z
        const distance = Math.hypot(toX, toZ)
        const ease = 1 - Math.exp(-delta * 4)
        // From the round it is on, with a way back to it.
        const leaveRound = mode => {
            if (cat.mode === 'route' || !cat.crumbCount) {
                cat.crumbs[0] = cat.x
                cat.crumbs[1] = cat.z
                cat.crumbCount = 1
            }
            cat.mode = mode
        }
        // Off, from whoever comes tearing at it; and somebody standing still
        // near one of its stops is worth a visit (museumCatManners).
        if (!script && cat.mode !== 'follow' && !(cat.petted > 0)) {
            const chaser = catChased(people, cat.x, cat.z)
            if (chaser) {
                leaveRound('flee')
                cat.fled = chaser
                cat.flight = 0
                cat.guest = null
            }
            const slot = Math.round(catTime - where.elapsed)
            if (cat.mode === 'route' && slot !== cat.slot && where.elapsed > 1.2 && !where.desk) {
                cat.slot = slot
                const guest = cat.hold < CAT_LATE.patient ? catGuest(people, baseX, baseZ, slot, where.moving) : null
                if (guest) {
                    leaveRound('visit')
                    cat.guest = guest
                    cat.visit = 0
                    cat.from = Math.atan2(cat.x - guest.x, cat.z - guest.z)
                }
            }
        }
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
        const dropCrumb = () => {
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
        }
        if (cat.petted > 0 && cat.mode !== 'route') {
            // Petted again on the way: up to the hand, and holds still for it.
            const hand = catWatches(people, cat.x, cat.z)
            const reach = STROKED[cat.pose.value.wrap > 0.5 ? 0 : 1]
            const off = hand ? Math.hypot(hand.x - cat.x, hand.z - cat.z) : 0
            if (off > reach + 0.06 && off < 2.6 && cat.crumbCount) {
                step(hand.x + (cat.x - hand.x) / off * reach, hand.z + (cat.z - hand.z) / off * reach, 0.8)
                dropCrumb()
            } else cat.speed = 0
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
            dropCrumb()
            if (cat.follow <= 0) cat.mode = 'return'
        } else if (cat.mode === 'visit') {
            cat.visit += delta
            const { guest } = cat
            // Up to them, round their legs, and down beside them; and away again
            // when they go, or when it has had enough.
            if (!people.includes(guest) || guest.speed > 0.7 || cat.visit > CAT_MANNERS.seconds) cat.mode = 'return'
            else {
                const spot = catVisitSpot(guest.x, guest.z, cat.from, cat.visit, cat.spot)
                const short = Math.hypot(spot.x - cat.x, spot.z - cat.z)
                step(spot.x, spot.z, short > 0.07 || cat.speed > 0.1 ? Math.min(spot.speed, 0.12 + short * 2.4) : 0)
                dropCrumb()
            }
        } else if (cat.mode === 'flee') {
            cat.flight += delta
            const { fled } = cat
            const dx = cat.x - fled.x
            const dz = cat.z - fled.z
            const off = Math.max(0.01, Math.hypot(dx, dz))
            // Out of the way at a run, then a look back to see what that was.
            if (off < CAT_MANNERS.safe && cat.flight < 1.6 && fled.speed > 0.5) {
                step(cat.x + dx / off, cat.z + dz / off, 2)
                dropCrumb()
            } else if (cat.flight > 4.5) cat.mode = 'return'
            else cat.speed = 0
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
            // Stroked, it comes within reach of the hand.
            const hand = cat.petted && baseY === 0 && cat.pose.value.flat < 0.5 ? catWatches(people, cat.x, cat.z) : null
            if (hand) {
                const hx = hand.x - baseX
                const hz = hand.z - baseZ
                const off = Math.hypot(hx, hz)
                const reach = STROKED[cat.pose.value.wrap > 0.5 ? 0 : 1]
                if (off > reach && off < 2.6) {
                    aimX = hx / off * (off - reach)
                    aimZ = hz / off * (off - reach)
                }
            }
            // (A resting cat only gives way when someone all but steps on it.)
            if (distance < (where.moving ? 0.95 : 0.5) && !cat.petted && baseY === 0 && !script?.air) {
                const push = (0.95 - distance) / Math.max(distance, 0.05)
                aimX = -toX * push
                aimZ = -toZ * push
            }
            const drift = 1 - Math.exp(-delta * 3)
            const most = hand ? 2.1 : 0.7
            cat.offsetX += (THREE.MathUtils.clamp(aimX, -most, most) - cat.offsetX) * drift
            cat.offsetZ += (THREE.MathUtils.clamp(aimZ, -most, most) - cat.offsetZ) * drift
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

        let poseName
        if (script) poseName = script.pose
        else if (cat.mode !== 'route') poseName = speed > 0.12 || cat.still < 0.5 ? 'walk' : cat.still < 1.2 ? 'stand' : 'sit'
        else if (where.moving || speed > 0.2) poseName = 'walk'
        else poseName = museumCatRestPose(where.pose, where.elapsed, where.seconds)
        // Petted lying down it stays put and kneads; sitting, it pushes its head
        // up; on its feet, it arches into the hand.
        if (cat.petted) {
            cat.petPose ??= cat.pose.value.flat > 0.5 ? 'pettedLoaf' : cat.pose.value.wrap > 0.5 ? 'pettedSit' : 'petted'
            poseName = cat.petPose
        } else cat.petPose = null
        // Tail up, it pushes along their legs.
        const rubbing = cat.mode === 'visit' && cat.spot.rubbing && speed > 0.1
        const watched = catWatches(people, x, z, cat.mode === 'visit' ? cat.guest : cat.mode === 'flee' ? cat.fled : null)
        const pose = stepCatPose(cat.pose, poseName, delta, airborne ? 2.4 : script ? 1.5 : 1)

        let facing
        if (cat.mode !== 'route' && !cat.petted) facing = speed > 0.15 ? Math.atan2(cat.vx, cat.vz) : cat.mode !== 'follow' && watched ? Math.atan2(watched.x - x, watched.z - z) : Math.atan2(toX, toZ)
        else facing = script ? script.heading : where.heading
        const turning = wrap(facing - cat.heading) * (1 - Math.exp(-delta * (script || cat.mode !== 'route' ? 7 : 8)))
        cat.heading = wrap(cat.heading + turning)

        // Its paws: planted, stepping as it goes; loose in the air.
        const { body, feet } = cat
        body.x = x
        body.z = z
        body.heading = cat.heading
        body.vx = cat.vx
        body.vz = cat.vz
        body.spin += (turning / delta - body.spin) * smoothing
        if (airborne || cat.snapped) plantCatFeet(feet, pose, body)
        else stepCatFeet(feet, pose, body, delta)
        cat.snapped = false
        cat.stride += ((feet.moving && !airborne ? 1 : 0) - cat.stride) * (1 - Math.exp(-delta * 7))
        const { stride } = cat
        const beat = feet.phase * Math.PI * 2

        root.current.position.set(x, y, z)
        root.current.rotation.y = cat.heading
        // Over it goes, about the middle of its body, and squirms there from side to side.
        const over = pose.roll + 0.38 * smooth(1.6, 2.4, pose.roll) * Math.sin(time * 2.7) * (0.6 + 0.4 * Math.sin(time * 0.9))
        const deep = 0.1 * Math.min(1, pose.roll)
        // (Leaning into the hand of whoever strokes it.)
        const onto = (cat.petted || rubbing) && watched ? Math.sign(wrap(Math.atan2(watched.x - x, watched.z - z) - cat.heading)) * (pose.flat > 0.5 ? 0.06 : 0.15) : 0
        cat.lean += (onto - cat.lean) * (1 - Math.exp(-delta * 3))
        roller.current.rotation.z = over + cat.lean
        roller.current.position.set(deep * Math.sin(over), deep * (1 - Math.cos(over)) - 0.028 * Math.sin(Math.min(Math.PI, over)), 0)
        const spot = live.current.position
        spot[0] = x
        spot[1] = y + 0.28 - pose.flat * 0.1
        spot[2] = z
        // Visitors near it look down and smile.
        // (Stroked, it says where its back is, for the hand.)
        const { back } = cat
        // Sitting, that is the top of its head and down its neck.
        const sitting = Math.min(1, pose.wrap) * (1 - pose.flat)
        const crown = 0.03 + 0.1 * sitting
        back.x = x + Math.sin(cat.heading) * crown
        back.y = y + (0.29 - 0.12 * pose.flat + 0.15 * sitting) * CAT_SCALE
        back.z = z + Math.cos(cat.heading) * crown
        back.sitting = sitting
        reportMuseumCompany('museum-cat', layout, 'cat', x, y + 0.3, z, cat.heading, 0, null, performance.now(), cat.petted > 0.6 ? back : null)

        // The spine: hips and shoulders roll against each other as it walks, the
        // back bends into a turn, and it rides a little on every step.
        const paw = script?.paw
        const pawUp = paw?.amount ?? 0
        const lean = script?.lean ?? 0
        const sleeping = pose.flat * (1 - pose.eyes)
        const wiggle = poseName === 'crouch' && cat.busy && !airborne ? Math.sin(time * 15) : 0
        // Landing, its weight comes down through all four legs and up again: elbows and
        // hocks fold, the head dips after them, the tail whips over.
        if (airborne) cat.air = Math.min(1, cat.air + delta * 3)
        else if (cat.air) {
            cat.giveSpeed += 1.5 * cat.air
            cat.air = 0
        }
        cat.giveSpeed += (-190 * cat.give - 15 * cat.giveSpeed) * delta
        cat.give += cat.giveSpeed * delta
        const give = Math.min(0.085, cat.give) * (1 - pose.flat)
        // Stroked, it rises under the hand from the shoulders to the tail and leans on whoever it is.
        const stroked = cat.petted ? 1 - pose.flat : 0
        const under = stroked * Math.sin(time * 2.3)
        Object.assign(LAID, pose)
        LAID.hy -= give
        LAID.sh -= give * 0.55
        LAID.pelvis += give * 1.4 - 0.13 * Math.max(0, stroked * Math.sin(time * 2.3 - 1.1))
        LAID.chest += give * 0.8 + 0.1 * Math.max(0, under)
        LAID.neck += give * 3.2
        LAID.hy += 0.011 * under
        LAID.hy += stride * (0.009 + 0.007 * feet.trot) * Math.cos(beat * 2 + 0.6)
        LAID.hx += stride * 0.013 * Math.sin(beat) + wiggle * 0.011
        LAID.hz += pawUp * 0.1
        LAID.pelvis += lean + stride * 0.045 * Math.sin(beat * 2) - airborne * 0.12
        LAID.chest += lean - stride * 0.03 * Math.sin(beat * 2 + 0.5) + airborne * 0.1 - pawUp * 0.12
        LAID.neck += lean * 0.5 + stride * 0.085 * Math.sin(beat * 2 + 1.2) + cat.lookPitch * -0.35
        LAID.curl += THREE.MathUtils.clamp(body.spin * 0.22, -0.7, 0.7) * (1 - pose.flat)
        const { spine } = kit.body.userData
        layCatSpine(spine, LAID, cat.lookYaw * 0.4 + pose.groom * -0.25, stride * 0.15 * Math.sin(beat + 0.4) + wiggle * 0.08, stride * 0.15 * Math.sin(beat + 1))
        // Slow, deep breaths asleep; petted, a purr runs through it.
        const breath = sleeping > 0.6 ? 0.055 * Math.sin(time * 1.45) : 0.022 * Math.sin(time * 2.7)
        bendBody(kit.body, breath + (cat.petted ? 0.012 * Math.sin(time * 46) : 0), pose.flat, CAT_DETAIL[cat.detail].plain ? 0.13 : 0)

        // Legs: each reaches from its joint on the spine to its paw.
        const headingSin = Math.sin(cat.heading)
        const headingCos = Math.cos(cat.heading)
        catSpineAt(spine, CAT_SPINE.neck, NECK)
        for (let index = 0; index < 4; index += 1) {
            const leg = legs.current[index]
            const [first, second, third] = joints.current[index] ?? []
            if (!leg || !first || !second) continue
            const front = index < 2
            const side = index % 2 ? 1 : -1
            const step = feet.paws[index]
            catSpineAt(spine, front ? CAT_SPINE.shoulder : 0, FRAME)
            // Shoulder blades ride up and down under the skin as each paw takes weight.
            const blade = front ? pose.sh + stride * 0.02 * Math.cos((step.beat - 0.32) * Math.PI * 2) : -0.012 * (1 - pose.flat)
            catPointAt(FRAME, side * (front ? 0.044 : 0.052 + 0.014 * pose.flat), blade, JOINT)
            const dx = (step.x - x) / CAT_SCALE
            const dz = (step.z - z) / CAT_SCALE
            AIM.set(dx * headingCos - dz * headingSin, CAT_BONES.pad + step.y / CAT_SCALE, dx * headingSin + dz * headingCos)
            let toes = step.swing >= 0 ? 0.75 * Math.sin(Math.PI * step.swing) : 0
            // Folded under, along the body wherever that points.
            const ahead = front ? 0.085 : 0.095
            SPARE.set(JOINT.x + Math.sin(FRAME.yaw) * ahead - side * 0.008 * Math.cos(FRAME.yaw), 0.02, JOINT.z + Math.cos(FRAME.yaw) * ahead + side * 0.008 * Math.sin(FRAME.yaw))
            AIM.lerp(SPARE, pose.tuck)
            if (pose.roll > 0.05) {
                // On its back: paws held up over it, curled at the wrist, each batting at nothing in its own time.
                const bat = Math.sin(time * (front ? 5.1 : 2.6) + index * 2.1) * (0.5 + 0.5 * Math.sin(time * 0.8 + index))
                SPARE.set(JOINT.x + side * 0.02, JOINT.y - (front ? 0.125 : 0.15) - 0.035 * bat, JOINT.z + (front ? 0.075 + 0.05 * bat : 0.06 - 0.03 * bat))
                const up = Math.min(1, pose.roll / 1.6)
                AIM.lerp(SPARE, up)
                toes = lerpTo(toes, front ? 0.9 + 0.4 * bat : 0.5, up)
            }
            if (airborne) {
                // Stretched out in the leap; the front paws reach for the landing.
                SPARE.set(JOINT.x, JOINT.y - (front ? 0.13 : 0.15), JOINT.z + (front ? 0.15 : -0.15))
                AIM.lerp(SPARE, smooth(0, 0.4, airborne))
                toes = 0.5
            }
            if (front) {
                if (pose.knead > 0.01) {
                    // Treading: one paw presses as the other lifts.
                    const tread = Math.sin(time * 4.2 + index * Math.PI)
                    AIM.y += Math.max(0, tread) * 0.026 * pose.knead
                    AIM.z += tread * 0.012 * pose.knead
                    toes += Math.max(0, tread) * 0.5 * pose.knead
                }
                if (pose.reach > 0.01) {
                    const swat = Math.sin(time * 10 + index * 2.4)
                    SPARE.set(JOINT.x - side * 0.012, JOINT.y + 0.03 + 0.075 * swat, JOINT.z + 0.15 + 0.045 * Math.cos(time * 10 + index * 2.4))
                    AIM.lerp(SPARE, pose.reach)
                    toes += pose.reach * (0.5 + swat * 0.7)
                }
            }
            if (index === 0 && paw) {
                // The right forepaw rises, hangs over the pen, and comes down on it.
                SPARE.set(JOINT.x - 0.02 - paw.sweep * 0.1, JOINT.y + 0.02 - paw.strike * 0.12, JOINT.z + 0.16 + paw.strike * 0.045)
                AIM.lerp(SPARE, paw.amount)
                toes = paw.amount * (0.2 + 0.7 * paw.strike)
            }
            if (index === 0 && pose.groom > 0.01) {
                catWash(time, WASH)
                // Its paw comes to its mouth, or wipes from behind the ear down its face.
                SPARE.set(NECK.x + WASH.x, NECK.y + 0.03 + WASH.y, NECK.z + 0.03 + WASH.z)
                AIM.lerp(SPARE, pose.groom)
                toes = pose.groom * WASH.toes
            }
            reachLeg(leg, FRAME.yaw * (0.35 + 0.65 * pose.flat), front ? null : pose.foot * (1 - airborne * 0.6) + (step.swing >= 0 ? 0.55 * Math.sin(Math.PI * step.swing) * (1 - pose.flat) : 0))
            first.rotation.x = LIMB.a - LIMB.b
            if (front) second.rotation.x = LIMB.b + toes
            else {
                second.rotation.x = LIMB.b - LIMB.c
                third.rotation.x = LIMB.c + toes
            }
        }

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
            lookX = watched?.x ?? vx
            lookY = watched?.y ?? (self ? eye + (self.height ?? 0) - (self.crouch ? 0.55 : 0) : frame.camera.position.y)
            lookZ = watched?.z ?? vz
            const resting = cat.petted || speed < 0.2
            const minded = cat.mode === 'visit' || cat.mode === 'flee' || watched?.emote
            wanted = !rubbing && Math.hypot(lookX - x, lookZ - z) < (minded ? CAT_MANNERS.hears : resting ? 3.2 : 2.3) ? 1 : 0
        }
        const sin = Math.sin(cat.heading)
        const cos = Math.cos(cat.heading)
        const dx = lookX - x
        const dz = lookZ - z
        const sideways = dx * cos - dz * sin
        const ahead = dx * sin + dz * cos - 0.3
        const yaw = Math.atan2(sideways, ahead)
        const pitch = Math.atan2(lookY - (y + NECK.y * CAT_SCALE), Math.hypot(sideways, ahead))
        if (Math.abs(yaw) > 2.4 || pose.curl > 0.8) wanted = 0
        cat.lookWeight += (wanted - cat.lookWeight) * (1 - Math.exp(-delta * 3))
        const turnable = (1 - pose.groom) * (1 - Math.min(1, pose.curl)) * (pose.flat > 0.6 ? 0.7 : 1)
        // Nobody to watch: it glances about, now one way, now another.
        const glance = Math.floor(time / 2.7)
        const idle = speed < 0.1 && !cat.petted ? (1 - cat.lookWeight) * (chance(glance) > 0.35 ? (chance(glance + 57) - 0.5) * 1.7 : 0) : 0
        const limit = speed > 0.2 && !script ? 0.7 : 1.05
        const headEase = 1 - Math.exp(-delta * 4.5)
        cat.lookYaw += ((THREE.MathUtils.clamp(yaw, -limit, limit) * cat.lookWeight + idle) * turnable - cat.lookYaw) * headEase
        cat.lookPitch += (THREE.MathUtils.clamp(pitch, script?.look ? -1 : -0.6, 0.75) * cat.lookWeight * turnable - cat.lookPitch) * headEase
        // Petted, it rubs its head from side to side under the hand; washing, it
        // nods to its paw. (cat.lookYaw is shared between the neck and the head.)
        const nuzzle = cat.petted ? Math.sin(time * 2.3) : rubbing ? 0.8 * Math.sin(time * 3.4) : 0
        const wash = pose.groom > 0.01 ? catWash(time, WASH) : WASH
        head.current.position.set(NECK.x, NECK.y + 0.008, NECK.z)
        head.current.rotation.set(pose.head + lean * 0.4 - cat.lookPitch * (cat.petted ? 0.2 : 0.75) + stride * 0.065 * Math.sin(beat * 2 + 2.4) + pose.groom * wash.nod + pawUp * 0.28,
            NECK.yaw + cat.lookYaw * 0.6 + pose.groom * wash.turn + nuzzle * 0.22,
            pose.groom * wash.tilt + nuzzle * 0.3 + sleeping * 0.22 - cat.lookYaw * 0.12 - pose.roll * 0.52, 'YXZ')
        // Its collar sits where the neck narrows, the bell swinging a little with each step.
        catSpineAt(spine, CAT_SPINE.neck - 0.045, FRAME)
        collar.current.position.set(FRAME.x, FRAME.y, FRAME.z)
        collar.current.rotation.set(FRAME.pitch + 0.12, FRAME.yaw, stride * 0.16 * Math.sin(beat + 0.7))
        if (tongue.current) {
            const lick = pose.groom * wash.lick
            tongue.current.visible = lick > 0.05
            tongue.current.position.z = 0.068 + lick * 0.024
        }
        // Ears: forward to what it hunts, back under a hand, and now and then one
        // flicks by itself.
        const following = cat.mode === 'follow' || rubbing
        const fleeing = cat.mode === 'flee' && cat.flight < 1.8 ? 1 : 0
        for (let index = 0; index < 2; index += 1) {
            const ear = ears.current[index]
            if (!ear) continue
            const side = index ? 1 : -1
            const slot = time / 2.9 + index * 0.37
            const into = (slot - Math.floor(slot)) * 2.9
            const flick = chance(Math.floor(slot) * 2 + index) > 0.5 && into < 0.42 ? Math.sin(into * 45) * (1 - into / 0.42) : 0
            const turn = side * cat.lookYaw > 0 ? 0.2 : -0.1
            // Pricked while it trots after somebody, flat in the air and as it lands.
            const pricked = Math.max(-1, pose.ears + (following ? 0.45 * (1 - pose.flat) : 0) - 1.1 * fleeing - 0.9 * airborne - 9 * Math.max(0, cat.give))
            ear.rotation.set(EAR.pitch + pricked * 0.22 + flick * 0.3, side * (EAR.yaw - pricked * 0.3 - turn * Math.abs(cat.lookYaw) - Math.min(0, pricked) * 0.9 + flick * 0.55),
                -side * (EAR.roll - pricked * 0.28 + sleeping * 0.12))
        }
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
        const open = Math.max(pose.eyes, cat.lookWeight * (cat.petted || poseName === 'bow' || poseName === 'arch' ? 0 : pose.flat > 0.6 ? 0.7 : pose.groom > 0.5 ? 0.45 : 1))
        // Blinks: quick ones at odd moments, and a slow one for a friend.
        const blinkSlot = time / 3.1
        const blinkAt = (blinkSlot - Math.floor(blinkSlot)) * 3.1 - chance(Math.floor(blinkSlot) + 9) * 1.8
        const slow = cat.lookWeight > 0.7 && chance(Math.floor(blinkSlot) + 31) > 0.6 ? 0.9 : 0.14
        const blink = blinkAt > 0 && blinkAt < slow ? 1 - 0.92 * Math.sin(Math.PI * blinkAt / slow) ** 0.6 : 1
        // Never quite wide open unless something has its attention.
        const shut = 1 - open * blink * (0.86 + 0.14 * Math.max(cat.lookWeight, script?.hunt ? 1 : 0))
        for (const lids of eyes.current) {
            if (!lids) continue
            lids.children[0].rotation.x = -0.95 + 1.4 * shut
            lids.children[1].rotation.x = Math.PI + 1.05 - 0.75 * shut
        }

        // Tail: carried up with a hooked tip, swinging behind each turn; at rest it
        // drops to the floor and is laid round its feet; it lashes in a hunt and
        // quivers upright under a hand.
        catPointAt(catSpineAt(spine, CAT_SPINE.tail, FRAME), 0, 0.03 * (1 - pose.wrap) - 0.01, JOINT)
        tailRoot.current.position.copy(JOINT)
        const pull = -body.spin * 0.3
        cat.wagSpeed += ((pull - cat.wag) * 60 - cat.wagSpeed * 7) * delta
        cat.wag += cat.wagSpeed * delta
        tailRoot.current.rotation.set(0, FRAME.yaw + cat.wag * (1 - pose.wrap), 0)
        // Down to the floor over its first two joints, then level along it.
        const drop = Math.asin(THREE.MathUtils.clamp((JOINT.y - 0.024) / (TAIL_STEP * 1.9), 0, 0.95))
        const hunting = script?.hunt || knock
        const pace = hunting ? 5.2 : cat.petted ? 3.2 : sleeping > 0.6 ? 0.8 : 1.9
        tail.current.forEach((segment, index) => {
            if (!segment) return
            const k = index / (TAIL_SEGMENTS - 1)
            // A wave that runs down to the tip, growing as it goes.
            const wave = Math.sin(time * pace - index * 0.75) * (0.05 + 0.2 * k) * (hunting ? 1.5 : 1) + stride * Math.sin(beat - index * 0.6) * 0.05
            const twitch = k > 0.6 ? Math.max(0, Math.sin(time * 0.9 + 1.7 * Math.sin(time * 0.31)) - 0.7) * Math.sin(time * 9) * 1.6 * k : 0
            // Straight up with the tip hooked over when it follows a friend; a counterweight in the air.
            const lifted = pose.tail + (following ? 0.42 : 0) + 0.5 * airborne + 7 * cat.give
            const raised = index === 0 ? lifted : ((following ? 0.16 : 0.1) - (following ? 0.8 : 0.52) * k * k) * lifted
            const laid = index === 0 ? -drop : index === 2 ? drop : 0
            segment.rotation.x = raised * (1 - pose.wrap) + laid * pose.wrap + (cat.petted ? 0.05 * Math.sin(time * 38) * k : 0) + pawUp * 0.2 * k
            segment.rotation.y = wave * (1 - pose.wrap * 0.75) + cat.wag * 0.25 * (1 - pose.wrap) - pose.wrap * (index >= 1 ? 0.27 + 0.2 * k : 1.05) + twitch * (0.4 + 0.6 * (1 - pose.wrap))
        })

        shadow.current.visible = airborne < 0.05
        shadow.current.scale.set(0.4 + pose.flat * 0.14 + Math.min(1, pose.curl) * 0.12, 0.66 - Math.min(1, pose.wrap) * 0.08 - Math.min(1, pose.curl) * 0.08, 1)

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
                // (Its wings and body wear one paint, and nothing else does.)
                if (wings.current[0]) wings.current[0].material.opacity = mothAt.opacity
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
            <group ref={root} name="museum-cat" scale={CAT_SCALE}>
                <mesh ref={shadow} rotation-x={-Math.PI / 2} position={[0, 0.004, 0.02]} renderOrder={1} material={kit.shadow}>
                    <planeGeometry args={[1, 1]} />
                </mesh>
                <group ref={roller}>
                <Part kit={kit} name="body" material="coat" />
                <Fur kit={kit} on="body" hair="longHair" />
                <group ref={head}>
                    <Part kit={kit} name="head" material="coat" />
                    <Fur kit={kit} on="head" hair="faceHair" />
                    {[-1, 1].map(side => (
                        <Ball key={side} kit={kit} shape="bead" material="white" position={[side * 0.016, -0.03, 0.068]} scale={[0.02, 0.016, 0.02]}>
                            <Fur kit={kit} on="bead" hair="pawHair" short />
                        </Ball>
                    ))}
                    <Ball kit={kit} tiny shape="bead" material="white" position={[0, -0.046, 0.062]} scale={[0.017, 0.011, 0.016]}>
                        <Fur kit={kit} on="bead" hair="pawHair" short />
                    </Ball>
                    <Ball kit={kit} shape="bead" material="pink" position={[0, -0.015, 0.085]} scale={[0.0105, 0.0072, 0.007]} />
                    <Ball kit={kit} shape="bead" material="pink" position={[0, -0.043, 0.07]} scale={[0.0085, 0.004, 0.018]} rotation={[0.5, 0, 0]} visible={false} ref={tongue} />
                    <mesh geometry={kit.whiskers} material={kit.white} ref={seenUpClose} />
                    {[-1, 1].map(side => <Ear key={side} kit={kit} side={side} onRef={setEar} />)}
                    {[-1, 1].map(side => <Eye key={side} kit={kit} side={side} onRef={setEye} onPupil={setPupil} />)}
                </group>
                <group ref={collar} rotation-order="YXZ">
                    <Part kit={kit} name="collar" material="strap" />
                    <Ball kit={kit} tiny shape="bead" material="gold" position={[0, -0.079, 0.004]} scale={0.0115} />
                </group>
                {[-1, 1].map(side => <Leg key={`f${side}`} kit={kit} side={side} onRef={setLeg} onJoint={setJoint} />)}
                {[-1, 1].map(side => <HindLeg key={`r${side}`} kit={kit} side={side} onRef={setLeg} onJoint={setJoint} />)}
                <group ref={tailRoot}>
                    <TailChain kit={kit} onRef={setTail} index={0} />
                </group>
                </group>
            </group>
            {[0, 1, 2].map(index => (
                <sprite key={index} ref={sprite => { hearts.current[index] = sprite }} visible={false} renderOrder={25} name="museum-cat-heart">
                    <spriteMaterial map={kit.heart} transparent depthWrite={false} toneMapped={false} fog={false} />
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
            <Part kit={kit} name="tail" material="fur" scale={[1 - index * 0.065, 1 - index * 0.065, 1]} />
            <Fur kit={kit} on="tail" hair="tailHair" scale={[1 - index * 0.065, 1 - index * 0.065, 1]} />
            <TailChain kit={kit} onRef={onRef} index={index + 1} />
        </group>
    )
}
