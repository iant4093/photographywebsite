import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MUSEUM_DIMENSIONS } from '../../utils/museumLayout'
import { boughTexture, firGeometry, treeMaterial } from './photoRooms/themes/treeCards'
import { seeded } from './photoRooms/kit'
import { GARLAND, GARLAND_MATERIAL } from './museumFestiveLights'

// The end of the year in the lobby: a dressed fir either side of the front
// doors (each stands exactly where a potted plant does, and is no wider, so
// nobody's way changes), evergreen round the doors and along the strings of
// lights, and wreaths. Loaded only in season: greenery, trimmings and
// lights, a draw each.

const TREE = { high: 3.05, reach: 0.7, foot: 0.34 }
const Z = MUSEUM_DIMENSIONS.lobbyFrontZ
// A tree's reach at a height from 0 (its lowest boughs) to 1.
const reachAt = t => TREE.reach * (0.95 * (1 - t) ** 0.86 + 0.05)

const compose = (position, rotation = [0, 0, 0], scale = 1) => new THREE.Matrix4().compose(new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), Array.isArray(scale) ? new THREE.Vector3(...scale) : new THREE.Vector3(scale, scale, scale))
function tinted(geometry, colour, matrix) {
    const part = geometry.index ? geometry.toNonIndexed() : geometry.clone()
    if (matrix) part.applyMatrix4(matrix)
    const tone = new THREE.Color(colour)
    const count = part.getAttribute('position').count
    if (!part.getAttribute('uv')) part.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2))
    part.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => tone.toArray()).flat(), 3))
    geometry.dispose()
    return part
}
const merged = parts => {
    const all = mergeGeometries(parts, false)
    parts.forEach(part => part.dispose())
    all.computeBoundingSphere()
    return all
}

// Sprigs of fir laid along a line of points, each turned a little further round it.
function evergreen(into, points, random, { size = 0.3, each = 0.1, outward = null } = {}) {
    const [along, out, side, at] = Array.from({ length: 4 }, () => new THREE.Vector3())
    const basis = new THREE.Matrix4()
    const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)))
    const count = Math.round(curve.getLength() / each)
    for (let index = 0; index <= count; index += 1) {
        const t = index / count
        curve.getPointAt(t, at)
        curve.getTangentAt(t, along)
        for (let sprig = 0; sprig < 3; sprig += 1) {
            const card = new THREE.PlaneGeometry(size * (0.85 + random() * 0.4), size * 0.72, 2, 1).translate(size * 0.35, 0, 0)
            const uv = card.getAttribute('uv')
            for (let corner = 0; corner < uv.count; corner += 1) uv.setY(corner, 0.14 + uv.getY(corner) * 0.84)
            const turn = sprig * 2.1 + index * 0.9 + random() * 0.6
            side.crossVectors(along, outward ?? out.set(0, 0, -1)).normalize()
            const face = (outward ?? out.set(0, 0, -1)).clone().multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn))
            if (face.dot(outward ?? out) < -0.35) face.multiplyScalar(-1)
            const way = along.clone().multiplyScalar(index % 2 ? 1 : -1).addScaledVector(face, 0.55).normalize()
            const flat = new THREE.Vector3().crossVectors(face, way).normalize()
            basis.makeBasis(way, flat, new THREE.Vector3().crossVectors(way, flat))
            const shade = 0.75 + random() * 0.5
            into.push(tinted(card, new THREE.Color(shade, shade, shade), basis.setPosition(at)))
        }
    }
    return curve
}

const RED = '#a3161c'
const GOLD = '#e0a93c'
function bow(into, [x, y, z], size, turn = 0) {
    const place = matrix => compose([x, y, z], [0, turn, 0], size).multiply(matrix)
    for (const side of [-1, 1]) {
        into.push(tinted(new THREE.TorusGeometry(0.5, 0.15, 6, 16), RED, place(compose([side * 0.55, 0.12, 0], [0, 0, side * 0.5], [1, 0.62, 0.8]))))
        into.push(tinted(new THREE.BoxGeometry(0.26, 1.5, 0.05), RED, place(compose([side * 0.32, -0.85, 0], [0, 0, side * 0.3]))))
    }
    into.push(tinted(new THREE.SphereGeometry(0.24, 10, 8), RED, place(compose([0, 0.08, 0.06]))))
}

function star(points = 5, outer = 0.15, inner = 0.062) {
    const shape = new THREE.Shape()
    for (let index = 0; index < points * 2; index += 1) {
        const angle = index / points * Math.PI + Math.PI / 2
        const r = index % 2 ? inner : outer
        shape[index ? 'lineTo' : 'moveTo'](Math.cos(angle) * r, Math.sin(angle) * r)
    }
    return new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.012, bevelSegments: 1 })
}

function build(plants) {
    const random = seeded(1225)
    const green = []
    const trim = []
    const lights = []
    const light = (x, y, z) => lights.push(x, y, z)
    plants.forEach(({ position: [px, , pz] }, number) => {
        // The tree, in a red-wrapped pot tied with gold.
        const fir = firGeometry(400 + number, { near: true, spread: 0.3 })
        fir.applyMatrix4(compose([px, TREE.foot - 0.12, pz], [0, number * 2.2, 0], [2.2, TREE.high - TREE.foot, 2.2]))
        green.push(fir)
        trim.push(tinted(new THREE.CylinderGeometry(0.27, 0.2, 0.4, 24), RED, compose([px, 0.2, pz])))
        trim.push(tinted(new THREE.CylinderGeometry(0.262, 0.262, 0.05, 24), GOLD, compose([px, 0.33, pz])))
        const low = TREE.foot + 0.16
        const tall = TREE.high - low - 0.16
        // Baubles hung over it on the golden angle, bigger low down.
        for (let index = 0; index < 62; index += 1) {
            const t = (index + 0.5) / 62 * 0.93
            const angle = index * 2.39996 + number
            const r = reachAt(t) * (0.78 + random() * 0.14)
            const size = 0.052 - 0.02 * t + random() * 0.008
            const at = [px + Math.cos(angle) * r, low + t * tall - 0.03, pz + Math.sin(angle) * r]
            trim.push(tinted(new THREE.SphereGeometry(size, 12, 9), [RED, GOLD, '#e9e2d2', RED, '#2c6a50'][index % 5], compose(at)))
            trim.push(tinted(new THREE.CylinderGeometry(size * 0.2, size * 0.2, size * 0.4, 6), GOLD, compose([at[0], at[1] + size * 1.1, at[2]])))
        }
        // Lights wound up it.
        for (let index = 0; index < 190; index += 1) {
            const t = index / 190 * 0.96
            const angle = index * 0.31 + number * 2
            const r = reachAt(t) * (0.84 + 0.12 * Math.sin(index * 2.3))
            light(px + Math.cos(angle) * r, low + t * tall, pz + Math.sin(angle) * r)
        }
        // Two stars crossed, one of them square to the middle of the lobby.
        const facing = Math.atan2(-px, -6)
        for (const cross of [0, Math.PI / 2]) trim.push(tinted(star().translate(0, 0, -0.006), '#ffd566', compose([px, TREE.high + 0.09, pz], [0, facing + cross, 0])))
        for (let index = 0; index < 5; index += 1) light(px, TREE.high + 0.09, pz - 0.03)
        // Presents, tucked in under the boughs.
        for (const [angle, away, w, h, d, paper, ribbon] of [[2.3, 0.44, 0.3, 0.2, 0.24, '#24483e', GOLD], [3.7, 0.46, 0.24, 0.26, 0.24, '#d8cdb8', RED], [5.1, 0.43, 0.32, 0.14, 0.22, RED, '#f0e6cc'], [0.6, 0.42, 0.2, 0.16, 0.2, '#28406a', '#e8e0cc']]) {
            const at = compose([px + Math.cos(angle) * away, 0, pz + Math.sin(angle) * away], [0, -angle + 0.3 * Math.sin(angle * 5), 0])
            trim.push(tinted(new THREE.BoxGeometry(w, h, d), paper, at.clone().multiply(compose([0, h / 2, 0]))))
            trim.push(tinted(new THREE.BoxGeometry(w + 0.006, h + 0.006, 0.035), ribbon, at.clone().multiply(compose([0, h / 2, 0]))))
            trim.push(tinted(new THREE.BoxGeometry(0.035, h + 0.006, d + 0.006), ribbon, at.clone().multiply(compose([0, h / 2, 0]))))
            for (const side of [-1, 1]) trim.push(tinted(new THREE.TorusGeometry(0.035, 0.009, 5, 12), ribbon, at.clone().multiply(compose([side * 0.03, h + 0.025, 0], [0, 0.6 * side, side * 0.7]))))
        }
    })
    // Round the front doors, looped over their head.
    const door = [[-2.46, 0.5, 0], [-2.46, 1.8, 0], [-2.45, 3.2, 0], [-2.42, 4.45, 0], [-2.3, 4.72, 0], [-1.6, 4.5, 0], [-0.8, 4.5, 0], [0, 4.74, 0], [0.8, 4.5, 0], [1.6, 4.5, 0], [2.3, 4.72, 0], [2.42, 4.45, 0], [2.45, 3.2, 0], [2.46, 1.8, 0], [2.46, 0.5, 0]]
        .map(([x, y]) => [x, y, Z - 0.23])
    const round = evergreen(green, door, random, { size: 0.3, each: 0.085 })
    const spots = Math.round(round.getLength() / 0.09)
    for (let index = 0; index < spots; index += 1) {
        const at = round.getPointAt(index / spots)
        light(at.x + (random() - 0.5) * 0.12, at.y + (random() - 0.5) * 0.12, at.z - 0.08)
        if (index % 6 === 3) trim.push(tinted(new THREE.SphereGeometry(0.04, 10, 8), index % 12 === 3 ? RED : GOLD, compose([at.x + (random() - 0.5) * 0.08, at.y - 0.03, at.z - 0.09])))
    }
    bow(trim, [0, 4.74, Z - 0.36], 0.17, Math.PI)
    for (const side of [-1, 1]) bow(trim, [side * 2.32, 4.72, Z - 0.36], 0.13, Math.PI)
    // A wreath over each notice board.
    for (const side of [-1, 1]) {
        const [x, y, z] = [side * 3.65, 3.42, Z - 0.21]
        const ring = Array.from({ length: 13 }, (_, step) => [x + Math.cos(step / 12 * Math.PI * 2) * 0.34, y + Math.sin(step / 12 * Math.PI * 2) * 0.34, z])
        evergreen(green, ring, random, { size: 0.24, each: 0.06 })
        for (let berry = 0; berry < 26; berry += 1) {
            const a = berry * 2.39996
            const r = 0.34 + (random() - 0.5) * 0.16
            if (berry % 3) trim.push(tinted(new THREE.SphereGeometry(0.02, 8, 6), RED, compose([x + Math.cos(a) * r, y + Math.sin(a) * r, z - 0.09])))
            else light(x + Math.cos(a) * r, y + Math.sin(a) * r, z - 0.1)
        }
        bow(trim, [x, y - 0.36, z - 0.1], 0.14, Math.PI)
    }
    // Greenery along the strings of lights under the cornice (garlandPositions), a bow where they meet.
    const wallX = MUSEUM_DIMENSIONS.hallHalfWidth - MUSEUM_DIMENSIONS.hallWallThickness / 2 - GARLAND.inset + 0.02
    const front = Z - 0.7
    const back = MUSEUM_DIMENSIONS.firstBayZ + MUSEUM_DIMENSIONS.baySpacing / 2 + 0.75
    const length = (front - back) / GARLAND.swags
    for (const side of [-1, 1]) for (let swag = 0; swag < GARLAND.swags; swag += 1) {
        const line = Array.from({ length: 9 }, (_, step) => [side * wallX, GARLAND.top - GARLAND.sag * Math.sin(Math.PI * step / 8), front - (swag + step / 8) * length])
        evergreen(green, line, random, { size: 0.26, each: 0.11, outward: new THREE.Vector3(-side, 0, 0) })
        bow(trim, [side * (wallX - 0.1), GARLAND.top - 0.02, front - swag * length], 0.12, -side * Math.PI / 2)
    }
    const glow = new THREE.BufferGeometry()
    glow.setAttribute('position', new THREE.Float32BufferAttribute(lights, 3))
    glow.computeBoundingSphere()
    return { green: merged(green), trim: merged(trim), glow }
}

export default function MuseumFestiveDecor({ plants }) {
    const { green, trim, glow } = useMemo(() => build(plants), [plants])
    const materials = useMemo(() => ({
        green: treeMaterial(boughTexture(false), { roughness: 0.8, color: new THREE.Color(1.5, 1.6, 1.35) }, { wind: false }),
        trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.35 }),
    }), [])
    useEffect(() => () => { green.dispose(); trim.dispose(); glow.dispose() }, [green, trim, glow])
    useEffect(() => () => { materials.green.dispose(); materials.trim.dispose() }, [materials])
    return <group name="museum-festive-decor">
        <mesh geometry={green} material={materials.green} castShadow receiveShadow />
        <mesh geometry={trim} material={materials.trim} receiveShadow />
        <points geometry={glow} material={GARLAND_MATERIAL} renderOrder={6} />
    </group>
}
