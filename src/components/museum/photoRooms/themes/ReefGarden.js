import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { rockGeometry, seeded } from '../kit'

// The Reef Dome's living ground (see ReefTheme): vertex-coloured live rock
// for the planters, sea grass tufts for the sand, and little rubble gardens
// along the foot of the glass. Every builder returns one merged geometry
// with position, normal, uv and colour.

const C = hex => new THREE.Color(hex)

// Merge parts into one geometry with vertex colours. A part is
// [geometry, colour] where colour is a THREE.Color or (point, normal) => THREE.Color.
export function bake(parts) {
    const point = new THREE.Vector3()
    const normal = new THREE.Vector3()
    return mergeGeometries(parts.map(([source, colour]) => {
        const geometry = source.index ? source.toNonIndexed() : source
        if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
        if (!geometry.getAttribute('uv')) geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2))
        const position = geometry.getAttribute('position')
        const normals = geometry.getAttribute('normal')
        const colours = new Float32Array(position.count * 3)
        for (let index = 0; index < position.count; index += 1) {
            point.fromBufferAttribute(position, index)
            normal.fromBufferAttribute(normals, index)
            const value = typeof colour === 'function' ? colour(point, normal) : colour
            colours.set([value.r, value.g, value.b], index * 3)
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) geometry.deleteAttribute(name)
        return geometry
    }), false)
}

// A cylinder from `a` to `b`.
export function limb(a, b, radiusA, radiusB, sides = 5) {
    const direction = new THREE.Vector3().subVectors(b, a)
    const geometry = new THREE.CylinderGeometry(radiusB, radiusA, direction.length(), sides, 1)
    geometry.translate(0, direction.length() / 2, 0)
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize()))
    geometry.translate(a.x, a.y, a.z)
    return geometry
}

// Cheap 3D value-ish noise for colouring vertices: patchy, smooth, 0..1.
function patches(p, scale, seed) {
    return 0.5 + 0.5 * Math.sin(p.x * scale * 1.7 + seed) * Math.sin(p.y * scale * 2.3 + seed * 1.3) * Math.sin(p.z * scale * 1.9 + seed * 0.7)
}

// Live rock: crusted with pink coralline algae and tufts of green on top,
// grey-brown and sponge-spotted down the sides, sandy where it meets the
// floor. Colours are multipliers for the rock texture (which is dark).
function liveRockColour(seed) {
    const base = C('#9a8f80')
    const coralline = C('#e08aa8')
    const lilac = C('#b48ad8')
    const algae = C('#8ab45a')
    const sand = C('#e6d6b0')
    const sponge = C('#f0a050')
    const out = new THREE.Color()
    return (p, n) => {
        out.copy(base)
        const top = THREE.MathUtils.smoothstep(n.y, 0.15, 0.8)
        const crust = patches(p, 3.2, seed)
        out.lerp(crust > 0.55 ? coralline : lilac, top * THREE.MathUtils.smoothstep(crust, 0.25, 0.6) * 0.85)
        out.lerp(algae, top * THREE.MathUtils.smoothstep(patches(p, 5.1, seed + 4), 0.72, 0.9) * 0.9)
        out.lerp(sponge, (1 - top) * THREE.MathUtils.smoothstep(patches(p, 7.3, seed + 9), 0.86, 0.95) * 0.8)
        out.lerp(sand, 1 - THREE.MathUtils.smoothstep(p.y, 0.02, 0.16))
        return out.clone().multiplyScalar(1.9)
    }
}

// A heap of live rock filling a `width` × `depth` footprint about a metre
// high: a broad base stone with smaller ones piled against and on it.
// Local origin on the sand at the heap's middle.
export function liveRockGeometry(seed, width, depth) {
    const random = seeded(seed)
    const parts = []
    const hw = width / 2
    const hd = depth / 2
    const stone = (x, y, z, sx, sy, sz, turn) => {
        const geometry = rockGeometry(seed * 7 + parts.length, 1, 3, 0.85)
        geometry.scale(sx, sy, sz).rotateY(turn).translate(x, y, z)
        parts.push([geometry, liveRockColour(seed + parts.length)])
    }
    stone(0, 0.08, 0, hw * 0.62, 0.42, hd * 0.62, random() * 6)
    for (let index = 0; index < 6; index += 1) {
        const angle = index / 6 * Math.PI * 2 + random() * 0.6
        const reach = 0.45 + random() * 0.25
        const s = 0.32 + random() * 0.22
        stone(Math.cos(angle) * hw * reach, 0.05, Math.sin(angle) * hd * reach, s * 1.3, s * 0.85, s, random() * 6)
    }
    // A crown of stones on top, so the heap stands proud.
    for (let index = 0; index < 3; index += 1) {
        const s = 0.28 + random() * 0.18
        stone((random() - 0.5) * hw * 0.6, 0.38 + random() * 0.18, (random() - 0.5) * hd * 0.6, s * 1.2, s, s, random() * 6)
    }
    const geometry = bake(parts)
    // Nothing reaches past the footprint (the walking body keeps outside it).
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        position.setX(index, THREE.MathUtils.clamp(position.getX(index), -hw - 0.12, hw + 0.12))
        position.setZ(index, THREE.MathUtils.clamp(position.getZ(index), -hd - 0.12, hd + 0.12))
    }
    geometry.computeVertexNormals()
    return geometry
}

// A tuft of sea grass: thin ribbons fanning from one root, bending over as
// they rise, dark at the root and pale where the tips catch the light.
// Rooted at the origin (so the sway shader bends it from there).
export function seagrassGeometry(seed, blades = 34) {
    const random = seeded(seed)
    const parts = []
    const root = C('#2e4a1e')
    const tip = C('#a8b85a')
    for (let blade = 0; blade < blades; blade += 1) {
        const angle = random() * Math.PI * 2
        const spread = Math.sqrt(random()) * 0.22
        const height = 0.22 + random() * 0.38
        const width = 0.012 + random() * 0.01
        const lean = 0.15 + random() * 0.35
        const twist = random() * Math.PI
        const rows = 5
        const positions = []
        const indices = []
        const x0 = Math.cos(angle) * spread
        const z0 = Math.sin(angle) * spread
        for (let row = 0; row <= rows; row += 1) {
            const t = row / rows
            const bend = lean * t * t * height
            const cx = x0 + Math.cos(angle) * bend
            const cz = z0 + Math.sin(angle) * bend
            const w = width * (1 - 0.7 * t)
            const a = twist + t * 0.8
            positions.push(cx - Math.cos(a) * w, height * t, cz - Math.sin(a) * w, cx + Math.cos(a) * w, height * t, cz + Math.sin(a) * w)
            if (row < rows) indices.push(row * 2, row * 2 + 1, row * 2 + 2, row * 2 + 1, row * 2 + 3, row * 2 + 2)
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        geometry.setIndex(indices)
        geometry.computeVertexNormals()
        const shade = 0.8 + random() * 0.4
        parts.push([geometry, p => root.clone().lerp(tip, Math.min(1, p.y / 0.5)).multiplyScalar(shade)])
    }
    return bake(parts)
}

// A little rubble garden for the foot of the glass: a few stones, a finger
// coral (`finger` its colour), a small round head of coral (`dome`) and a
// tuft of grass; about 0.6 m across.
export function rubbleGardenGeometry(seed, finger = '#e8788a', dome = '#d8c088') {
    const random = seeded(seed)
    const parts = []
    const stone = C('#b8b0a0')
    for (let index = 0; index < 4; index += 1) {
        const s = 0.1 + random() * 0.1
        parts.push([rockGeometry(seed * 3 + index, 1, 1, 0.6).scale(s * 1.4, s, s).translate((random() - 0.5) * 0.5, 0.02, (random() - 0.5) * 0.4),
            p => stone.clone().multiplyScalar(0.75 + 0.25 * Math.min(1, p.y / 0.1))])
    }
    // Finger coral: blunt, gently forking fingers with pale rounded tips.
    const base = new THREE.Vector3((random() - 0.5) * 0.15, 0.04, (random() - 0.5) * 0.15)
    for (let index = 0; index < 7; index += 1) {
        const angle = index / 7 * Math.PI * 2 + random()
        const lean = 0.15 + random() * 0.4
        const mid = base.clone().add(new THREE.Vector3(Math.cos(angle) * lean * 0.12, 0.12 + random() * 0.06, Math.sin(angle) * lean * 0.12))
        const tip = mid.clone().add(new THREE.Vector3(Math.cos(angle) * lean * 0.1, 0.1 + random() * 0.1, Math.sin(angle) * lean * 0.1))
        const tint = p => C(finger).lerp(C('#fff0e0'), Math.max(0, (p.y - 0.12) / 0.2) * 0.6).multiplyScalar(0.7 + 0.3 * Math.min(1, (p.y - 0.04) / 0.25))
        parts.push([limb(base, mid, 0.026, 0.022, 6), tint], [limb(mid, tip, 0.022, 0.018, 6), tint],
            [new THREE.SphereGeometry(0.019, 6, 4).translate(tip.x, tip.y, tip.z), C('#fff0e0')])
    }
    // A round coral head, ridged.
    const head = new THREE.SphereGeometry(0.11, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.7, 1)
    const p = head.getAttribute('position')
    for (let index = 0; index < p.count; index += 1) {
        const ridge = 1 + 0.06 * Math.sin(Math.atan2(p.getZ(index), p.getX(index)) * 9 + p.getY(index) * 60)
        p.setXYZ(index, p.getX(index) * ridge, p.getY(index), p.getZ(index) * ridge)
    }
    head.computeVertexNormals()
    parts.push([head.translate(0.2 * (random() < 0.5 ? -1 : 1), 0, 0.12), point => C(dome).multiplyScalar(0.75 + 0.35 * point.y / 0.08)])
    // The grass keeps its own greens (the instance tint is pale enough).
    return mergeGeometries([bake(parts), seagrassGeometry(seed + 50, 10).translate(-0.18, 0, -0.12)], false)
}
