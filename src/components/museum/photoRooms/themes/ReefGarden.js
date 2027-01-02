import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { rockGeometry, seeded } from '../kit'
import { allOf } from './roomPrebuild'

// The Reef Dome's living ground (see ReefTheme): vertex-coloured live rock
// for the planters, sea grass tufts for the sand, and little rubble gardens
// along the foot of the glass. Every builder returns one merged geometry
// with position, normal, uv and colour.

const C = hex => new THREE.Color(hex)

// Merge parts into one geometry with vertex colours. A part is
// [geometry, colour] where colour is a THREE.Color or (point, normal) => THREE.Color.
export const bake = parts => allOf(bakeInParts(parts))
// (So many points to a part of the work: see roomPrebuild.)
const POINTS = 1200
export function* bakeInParts(parts) {
    const point = new THREE.Vector3()
    const normal = new THREE.Vector3()
    const made = []
    let points = 0
    for (const [source, colour] of parts) {
        if (points > POINTS) {
            points = 0
            yield
        }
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
        made.push(geometry)
        points += position.count
    }
    yield
    return mergeGeometries(made, false)
}

// A cylinder from `a` to `b` (a cone if radiusB is 0). Its foot is always
// sunk in a parent limb, a body or the ground, so it has no cap there.
export function limb(a, b, radiusA, radiusB, sides = 5) {
    const direction = new THREE.Vector3().subVectors(b, a)
    const geometry = new THREE.CylinderGeometry(radiusB, radiusA, direction.length(), sides, 1)
    geometry.setIndex(Array.from(geometry.index.array.slice(0, geometry.groups.at(-1).start)))
    geometry.clearGroups()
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
        return out.clone().multiplyScalar(4.6)
    }
}

// A heap of live rock filling a `width` × `depth` footprint about a metre
// high: a broad base stone with smaller ones piled against and on it.
// Local origin on the sand at the heap's middle.
// (In parts, for roomPrebuild.)
export function* liveRockGeometry(seed, width, depth) {
    const random = seeded(seed)
    const parts = []
    const hw = width / 2
    const hd = depth / 2
    const stone = (x, y, z, sx, sy, sz, turn) => {
        // Smooth-shaded (the seams of the shared icosahedron welded).
        const faceted = rockGeometry(seed * 7 + parts.length, 1, 3, 0.85)
        faceted.deleteAttribute('normal')
        const geometry = mergeVertices(faceted)
        geometry.computeVertexNormals()
        geometry.scale(sx, sy, sz).rotateY(turn).translate(x, y, z)
        parts.push([geometry, liveRockColour(seed + parts.length)])
    }
    stone(0, 0.08, 0, hw * 0.62, 0.42, hd * 0.62, random() * 6)
    for (let index = 0; index < 6; index += 1) {
        const angle = index / 6 * Math.PI * 2 + random() * 0.6
        const reach = 0.45 + random() * 0.25
        const s = 0.32 + random() * 0.22
        stone(Math.cos(angle) * hw * reach, 0.05, Math.sin(angle) * hd * reach, s * 1.3, s * 0.85, s, random() * 6)
        yield
    }
    // A crown of stones on top, so the heap stands proud.
    for (let index = 0; index < 3; index += 1) {
        const s = 0.28 + random() * 0.18
        stone((random() - 0.5) * hw * 0.6, 0.38 + random() * 0.18, (random() - 0.5) * hd * 0.6, s * 1.2, s, s, random() * 6)
        yield
    }
    const geometry = yield* bakeInParts(parts)
    yield
    // Nothing reaches past the footprint (the walking body keeps outside it).
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        position.setX(index, THREE.MathUtils.clamp(position.getX(index), -hw - 0.12, hw + 0.12))
        position.setZ(index, THREE.MathUtils.clamp(position.getZ(index), -hd - 0.12, hd + 0.12))
    }
    geometry.computeVertexNormals()
    return geometry
}

// A tuft of sea grass: shoots of three to five broad, flat strap blades from
// a pale sheath, splayed a little and arching over in the current, some
// lying almost flat; green with paler bases and browned, spotted old tips.
// Rooted at the origin (so the sway shader bends it from there).
export function seagrassGeometry(seed, shoots = 9) {
    const random = seeded(seed)
    const parts = []
    const sheath = C('#b8c08a')
    const blade = C('#4d7a2a')
    const young = C('#7aa03a')
    const old = C('#8a7a3a')
    for (let shoot = 0; shoot < shoots; shoot += 1) {
        const angle = random() * Math.PI * 2
        const spread = Math.sqrt(random()) * 0.24
        const x0 = Math.cos(angle) * spread
        const z0 = Math.sin(angle) * spread
        const facing = random() * Math.PI
        const across = [Math.cos(facing), Math.sin(facing)]
        const lean = random() < 0.5 ? 1 : -1
        const blades = 3 + Math.floor(random() * 3)
        parts.push([new THREE.CylinderGeometry(0.008, 0.012, 0.05, 5, 1, true).translate(x0, 0.025, z0), sheath])
        for (let index = 0; index < blades; index += 1) {
            const splay = (index - (blades - 1) / 2) * (0.12 + random() * 0.1)
            const height = 0.2 + random() * 0.34
            const width = 0.011 + random() * 0.006
            const arch = (0.35 + random() * 0.75) * lean
            const twist = (random() - 0.5) * 0.6
            const age = random()
            const rows = 7
            const positions = []
            const indices = []
            for (let row = 0; row <= rows; row += 1) {
                const t = row / rows
                // Up, then over: the blade's length bends from vertical toward the floor.
                const bend = arch * t * t
                const out = Math.sin(bend) * height * t
                const up = height * t * Math.cos(bend * 0.8)
                const side = splay * t * height
                const cx = x0 + across[0] * side - across[1] * out
                const cz = z0 + across[1] * side + across[0] * out
                const w = width * (row === rows ? 0.35 : 1 - 0.15 * t)
                const a = facing + twist * t
                positions.push(cx - Math.cos(a) * w, 0.04 + up, cz - Math.sin(a) * w, cx + Math.cos(a) * w, 0.04 + up, cz + Math.sin(a) * w)
                if (row < rows) indices.push(row * 2, row * 2 + 1, row * 2 + 2, row * 2 + 1, row * 2 + 3, row * 2 + 2)
            }
            const geometry = new THREE.BufferGeometry()
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
            geometry.setIndex(indices)
            geometry.computeVertexNormals()
            const tip = age > 0.6 ? old : young
            const shade = 0.75 + random() * 0.4
            parts.push([geometry, p => {
                const t = Math.min(1, (p.y - 0.04) / height)
                const colour = sheath.clone().lerp(blade, Math.min(1, t * 5)).lerp(tip, Math.max(0, t - 0.55) / 0.45 * (0.4 + age * 0.6))
                // Epiphyte flecks on the older blades.
                if (age > 0.5 && Math.sin(p.x * 211 + p.z * 157) > 0.8) colour.lerp(C('#d8d0b0'), 0.35)
                return colour.multiplyScalar(shade)
            }])
        }
    }
    return bake(parts)
}

// A stand of giant kelp, its tallest stipe about `height` metres: three to
// five stipes from one holdfast, each its own height and lean, with broad
// crinkled blades set alternately along it on gas-filled floats, small and
// ragged low down, long and crowded in a drooping canopy at the top.
export function giantKelpGeometry(seed, height) {
    const random = seeded(seed)
    const parts = [[rockGeometry(seed, 0.2, 0, 0.5), C('#4a3a1a')]]
    const bladeColour = C('#59661a')
    const tipColour = C('#b9a93c')
    const rust = C('#8a5420')
    const floatColour = C('#a8963a')
    const stipes = 3 + Math.floor(random() * 2.99)
    for (let stem = 0; stem < stipes; stem += 1) {
        const tall = height * (stem ? 0.42 + random() * 0.5 : 1)
        const way = stem / stipes * Math.PI * 2 + random()
        const lean = (stem ? 0.5 + random() * 0.8 : 0.2) * (0.5 + tall / 12)
        const twist = random() * 6
        const path = []
        for (let step = 0; step <= 7; step += 1) {
            const t = step / 7
            path.push(new THREE.Vector3(Math.cos(way) * (0.08 + lean * t ** 1.4) + Math.sin(t * 5 + twist) * 0.22 * t, t * tall, Math.sin(way) * (0.08 + lean * t ** 1.4) + Math.cos(t * 4 + twist) * 0.2 * t))
        }
        const curve = new THREE.CatmullRomCurve3(path)
        parts.push([new THREE.TubeGeometry(curve, Math.round(6 + tall), 0.024, 3), C('#6a5a20')])
        let angle = random() * 6
        for (let y = 0.5; y < tall + 0.3; y += (y > tall - 1.4 ? 0.2 : 0.4) + random() * 0.22) {
            const t = Math.min(1, y / tall)
            const at = curve.getPointAt(t)
            angle += 2.4 + random() * 0.8
            const out = [Math.cos(angle), Math.sin(angle)]
            // The canopy's blades hang over; lower down they reach up and out.
            const droop = y > tall - 1.4 ? 1.0 + random() * 0.7 : 0.45 + random() * 0.4
            const length = (0.55 + 0.75 * t) * (0.8 + random() * 0.6)
            const width = (0.11 + random() * 0.09) * (0.7 + 0.5 * t)
            const old = random() < 0.16
            parts.push([new THREE.SphereGeometry(0.045, 4, 2).scale(1, 1.6, 1).translate(at.x + out[0] * 0.05, at.y, at.z + out[1] * 0.05), floatColour])
            const rows = 4
            const positions = []
            const indices = []
            const tilt = (random() - 0.5) * 0.9
            for (let row = 0; row <= rows; row += 1) {
                const s = row / rows
                const reach = 0.05 + s * length * Math.sin(droop)
                const rise = s * length * Math.cos(droop) - (droop > 0.95 ? s * s * length * 0.7 : s * s * length * 0.25)
                const cx = at.x + out[0] * reach
                const cz = at.z + out[1] * reach
                const w = width * Math.sin(Math.PI * Math.min(1, 0.1 + s * 0.9)) ** 0.7 + 0.006
                const ruffle = Math.sin(row * 2.6 + y * 3) * 0.05 * (0.4 + s)
                for (const side of [-1, 0, 1]) {
                    positions.push(cx - out[1] * w * side, at.y + rise + (side ? ruffle * side + tilt * w * side : 0.03), cz + out[0] * w * side)
                }
                if (row < rows) {
                    const i = row * 3
                    indices.push(i, i + 1, i + 3, i + 1, i + 4, i + 3, i + 1, i + 2, i + 4, i + 2, i + 5, i + 4)
                }
            }
            const geometry = new THREE.BufferGeometry()
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
            geometry.setIndex(indices)
            geometry.computeVertexNormals()
            parts.push([geometry, p => bladeColour.clone().lerp(old ? rust : tipColour, Math.min(1, 0.75 * Math.hypot(p.x - at.x, p.z - at.z) / length + (old ? 0.45 : t * 0.25)))])
        }
    }
    return bake(parts)
}

// A sea-floor boulder about a unit across: a lumpy stone cut by a few
// weathered planes and split by cracks, coloured with dark hollows, green
// algae and pink coralline over the top, orange sponge on the flanks, a
// sandy foot and pale barnacle flecks.
export function boulderGeometry(seed) {
    const random = seeded(seed)
    const source = new THREE.IcosahedronGeometry(1, 6)
    source.deleteAttribute('normal')
    source.deleteAttribute('uv')
    const geometry = mergeVertices(source)
    const offsets = Array.from({ length: 5 }, () => [random() * 10, random() * 10, random() * 10])
    const cuts = Array.from({ length: 4 }, () => {
        const normal = new THREE.Vector3(random() - 0.5, random() * 0.9, random() - 0.5).normalize()
        return [normal, 0.62 + random() * 0.2]
    })
    const position = geometry.getAttribute('position')
    const point = new THREE.Vector3()
    const lows = new Float32Array(position.count)
    for (let index = 0; index < position.count; index += 1) {
        point.fromBufferAttribute(position, index)
        const d = point.clone().normalize()
        let bump = 0
        offsets.forEach(([a, b, c], octave) => {
            bump += Math.sin(d.x * (2 + octave * 1.7) + a) * Math.sin(d.y * (3 + octave * 1.9) + b) * Math.sin(d.z * (2.5 + octave * 1.6) + c) / (octave + 1.4)
        })
        const crack = Math.abs(Math.sin(d.x * 5.3 + d.z * 3.1 + offsets[0][0]) + Math.sin(d.y * 6.1 - d.x * 2.2 + offsets[1][1]) * 0.6)
        const split = crack < 0.07 ? (0.07 - crack) * 0.7 : 0
        point.multiplyScalar(1 + bump * 0.3 - split)
        for (const [normal, distance] of cuts) {
            const over = point.dot(normal) - distance
            if (over > 0) point.addScaledVector(normal, -over * 0.92)
        }
        point.y = point.y < 0 ? point.y * 0.3 : point.y * 0.72
        position.setXYZ(index, point.x, point.y, point.z)
        lows[index] = bump - split * 6
    }
    geometry.computeVertexNormals()
    const normals = geometry.getAttribute('normal')
    const colours = new Float32Array(position.count * 3)
    const out = new THREE.Color()
    for (let index = 0; index < position.count; index += 1) {
        point.fromBufferAttribute(position, index)
        const ny = normals.getY(index)
        const top = THREE.MathUtils.smoothstep(ny, 0.2, 0.85)
        out.set('#8a8478').multiplyScalar(0.7 + 0.45 * THREE.MathUtils.clamp(lows[index] + 0.5, 0, 1))
        out.lerp(C('#5f7a3a'), top * THREE.MathUtils.smoothstep(patches(point, 2.6, seed), 0.45, 0.75) * 0.8)
        out.lerp(C('#c882a0'), top * THREE.MathUtils.smoothstep(patches(point, 4.1, seed + 3), 0.7, 0.9) * 0.8)
        out.lerp(C('#d88a40'), (1 - top) * THREE.MathUtils.smoothstep(patches(point, 6.3, seed + 7), 0.82, 0.95) * 0.85)
        if (Math.sin(point.x * 97 + point.y * 131 + point.z * 113) > 0.93) out.lerp(C('#e8e0d0'), 0.6)
        out.lerp(C('#c8b994'), 1 - THREE.MathUtils.smoothstep(point.y, -0.05, 0.12)).multiplyScalar(1.35)
        colours.set([out.r, out.g, out.b], index * 3)
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
    // A seamless oblique projection for the stone's texture.
    const uv = new Float32Array(position.count * 2)
    for (let index = 0; index < position.count; index += 1) {
        const [x, y, z] = [position.getX(index), position.getY(index), position.getZ(index)]
        uv.set([x * 1.2 + z * 0.8, y * 1.4 + (x - z) * 0.5], index * 2)
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    return geometry
}

// Grit for the sand: pebbles (a rounded stone a unit across) and broken
// shell (a thin curved shard, its outside ridged).
export function pebbleGeometry() {
    return rockGeometry(3, 1, 1, 0.5)
}
export function shellShardGeometry() {
    const geometry = new THREE.SphereGeometry(1, 6, 3, 0, 1.3, 0.2, 0.9)
    const position = geometry.getAttribute('position')
    for (let index = 0; index < position.count; index += 1) {
        const ridge = 1 + 0.06 * Math.sin(Math.atan2(position.getZ(index), position.getX(index)) * 14)
        position.setXYZ(index, position.getX(index) * ridge, (position.getY(index) - 0.7) * 0.45, position.getZ(index) * ridge)
    }
    geometry.computeVertexNormals()
    return geometry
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
    return mergeGeometries([bake(parts), seagrassGeometry(seed + 50, 3).translate(-0.18, 0, -0.12)], false)
}

// Sand drifted against the foot of the glass, one geometry for them all:
// each a long low bank (local x out toward the glass, z along it), steep on
// the glass side, feathering into the floor toward the room and at its ends,
// with a few swells along it. Its uv continue the floor's, so the sand's
// grain runs on across it. Items are { position, rotation: [0, y, 0], scale }.
export function driftsGeometry(items) {
    const matrix = new THREE.Matrix4()
    return mergeGeometries(items.map(({ position, rotation, scale: [sx, sy, sz] }, index) => {
        const geometry = new THREE.PlaneGeometry(2, 2, 12, 10).rotateX(-Math.PI / 2)
        const p = geometry.getAttribute('position')
        for (let i = 0; i < p.count; i += 1) {
            const x = p.getX(i)
            const z = p.getZ(i)
            const height = THREE.MathUtils.smoothstep(x, -1, 0.55) ** 1.3 * (1 - z * z) ** 1.2 * (1 + 0.12 * Math.sin(z * 7 + index * 1.7 + x * 2))
            p.setXYZ(i, x * sx, height * sy - 0.01, z * sz)
        }
        geometry.applyMatrix4(matrix.compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(1, 1, 1)))
        geometry.computeVertexNormals()
        // The floor: a 160 m plane centred at z -12.
        const uv = geometry.getAttribute('uv')
        for (let i = 0; i < p.count; i += 1) uv.setXY(i, (p.getX(i) + 80) / 160, (68 - p.getZ(i)) / 160)
        return geometry
    }))
}

// Eel grass for the tank: a tuft a metre tall of narrow blades, each folded
// down its middle, bowing out as it rises to a fine tip.
export function tankWeedGeometry(blades = 13, steps = 6) {
    const random = seeded(31)
    const position = []
    const index = []
    for (let blade = 0; blade < blades; blade += 1) {
        const turn = blade / blades * Math.PI * 2 + random() * 0.6
        const [out, tall, wide, root] = [0.1 + random() * 0.42, 0.5 + random() * 0.5, 0.055 + random() * 0.035, random() * 0.14]
        const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
        const from = position.length / 3
        for (let step = 0; step <= steps; step += 1) {
            const up = step / steps
            const r = root + out * up * up
            const half = wide * Math.min(1, 0.45 + up * 2) * (1 - up ** 3)
            // Its two edges, and the fold between them.
            for (const [side, fold] of [[-1, 0], [0, 0.018], [1, 0]]) position.push(cos * (r - fold) - sin * half * side, up * tall, sin * (r - fold) + cos * half * side)
        }
        for (let step = 0; step < steps; step += 1) for (const k of [0, 1]) {
            const a = from + step * 3 + k
            index.push(a, a + 1, a + 3, a + 1, a + 4, a + 3)
        }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(position.length / 3 * 2), 2))
    geometry.setIndex(index)
    geometry.computeVertexNormals()
    return geometry
}
