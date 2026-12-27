import { Matrix4, Texture, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

// How far an arm lies inside the body it hangs from: for tests (nothing in the
// gallery loads this). The real models are posed by the real animation code, the
// points of each arm are skinned as the graphics card does it, and each is held
// against the outermost surface of everything else the person is made of.

const PARTS = [
    [/^(Left|Right)Arm$/, 'upper arm'], [/^(Left|Right)ForeArm$/, 'forearm'], [/^(Left|Right)Hand$/, 'hand'], [/^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)\d$/, 'fingers'],
    [/^Hips$/, 'hips'], [/^Spine\d?$|^(Left|Right)Shoulder$|^Neck$/, 'torso'], [/^(Left|Right)UpLeg$/, 'thigh'], [/^(Left|Right)Leg$/, 'shin'], [/^Head|Eye|Jaw|Tongue|Teeth/, 'head'],
]
const ARM = new Set(['upper arm', 'forearm', 'hand', 'fingers'])
const plain = name => name.replace(/^mixamorig:?/, '')
function partOf(name) {
    const found = PARTS.find(([pattern]) => pattern.test(plain(name)))
    return found && { part: found[1], side: /^Left/.test(plain(name)) ? 0 : /^Right/.test(plain(name)) ? 1 : -1 }
}

// A model without its pictures, which there is nothing to draw with here.
export async function loadMuseumModel(bytes) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    loader.register(parser => {
        parser.loadTextureImage = async () => new Texture()
        return { name: 'no-pictures' }
    })
    await MeshoptDecoder.ready
    // (Node's buffers belong to another realm than the page's.)
    const own = new Uint8Array(new ArrayBuffer(bytes.byteLength))
    own.set(bytes)
    return loader.parseAsync(own.buffer, '')
}

// Everything of one person that can be in an arm's way, and the arms.
// `every`: only each so-manieth point of an arm. `known`: what another body of
// the same model found out standing (its `known`): make the first one of those.
export function createMuseumArmDepth(root, { every = 1, metres = 1, known = null } = {}) {
    const point = new Vector3()
    const meshes = []
    root.traverse(mesh => { if (mesh.isSkinnedMesh) meshes.push(mesh) })
    const arms = []
    const body = []
    const hair = []
    // The top of an arm is the armpit, one skin with the chest: it begins below that.
    const joint = new Vector3()
    const past = (first, second, share) => [0, 1].map(side => {
        const { bones, boneInverses } = meshes[0].skeleton
        const [from, to] = [first, second].map(name => {
            const at = bones.findIndex(bone => plain(bone.name) === `${side ? 'Right' : 'Left'}${name}`)
            return joint.setFromMatrixPosition(boneInverses[at].clone().invert()).clone()
        })
        const long = to.sub(from)
        return place => place.sub(from).dot(long) / long.lengthSq() > share
    })
    const begins = past('Arm', 'ForeArm', 0.42)
    const ends = past('ForeArm', 'Hand', 0.6)
    meshes.forEach((mesh, which) => {
        const { position, normal, skinIndex, skinWeight } = mesh.geometry.attributes
        const kinds = mesh.skeleton.bones.map(bone => partOf(bone.name))
        const isHair = /hair/i.test(mesh.name) || /opacity/.test(mesh.material.name ?? '')
        for (let index = 0; index < position.count; index += 1) {
            const by = new Map()
            for (let k = 0; k < 4; k += 1) {
                const weight = skinWeight.getComponent(index, k)
                const kind = weight > 0 && kinds[skinIndex.getComponent(index, k)]
                if (kind) by.set(`${kind.part}${kind.side}`, { ...kind, weight: (by.get(`${kind.part}${kind.side}`)?.weight ?? 0) + weight })
            }
            const list = [...by.values()].sort((a, b) => b.weight - a.weight)
            if (!list.length) continue
            const ofArm = list.reduce((sum, one) => sum + (ARM.has(one.part) ? one.weight : 0), 0)
            const entry = { id: which * 1000000 + index, mesh, index, part: list[0].part, side: list[0].side, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, usual: 0,
                p: point.fromBufferAttribute(position, index).toArray(), n: point.fromBufferAttribute(normal, index).toArray(),
                joints: [0, 1, 2, 3].map(k => skinIndex.getComponent(index, k)), weights: [0, 1, 2, 3].map(k => skinWeight.getComponent(index, k)) }
            if (isHair) hair.push(entry)
            else if (ofArm > 0.985 && ARM.has(entry.part)) {
                arms.push(entry)
                entry.wrist = entry.part === 'hand' || entry.part === 'fingers' || (entry.part === 'forearm' && ends[entry.side](point.fromBufferAttribute(position, index).applyMatrix4(mesh.bindMatrix)))
                entry.root = entry.part === 'upper arm' && !begins[entry.side](point.fromBufferAttribute(position, index).applyMatrix4(mesh.bindMatrix))
            }
            else if (ofArm < 0.35 && !ARM.has(entry.part)) body.push(entry)
        }
    })

    const bindMatrices = new Map()
    function settle() {
        root.updateMatrixWorld(true)
        for (const mesh of meshes) {
            const { bones, boneInverses } = mesh.skeleton
            const list = bindMatrices.get(mesh) ?? bones.map(() => new Matrix4())
            bindMatrices.set(mesh, list)
            bones.forEach((bone, index) => list[index].multiplyMatrices(bone.matrixWorld, boneInverses[index]).multiply(mesh.bindMatrix))
        }
    }
    function place(entry) {
        const matrices = bindMatrices.get(entry.mesh)
        const [px, py, pz] = entry.p
        const [mx, my, mz] = entry.n
        let x = 0
        let y = 0
        let z = 0
        let nx = 0
        let ny = 0
        let nz = 0
        for (let k = 0; k < 4; k += 1) {
            const w = entry.weights[k]
            if (!w) continue
            const e = matrices[entry.joints[k]].elements
            x += w * (e[0] * px + e[4] * py + e[8] * pz + e[12])
            y += w * (e[1] * px + e[5] * py + e[9] * pz + e[13])
            z += w * (e[2] * px + e[6] * py + e[10] * pz + e[14])
            nx += w * (e[0] * mx + e[4] * my + e[8] * mz)
            ny += w * (e[1] * mx + e[5] * my + e[9] * mz)
            nz += w * (e[2] * mx + e[6] * my + e[10] * mz)
        }
        const length = Math.hypot(nx, ny, nz) || 1
        entry.x = x * metres
        entry.y = y * metres
        entry.z = z * metres
        entry.nx = nx / length
        entry.ny = ny / length
        entry.nz = nz / length
    }

    // Skin under clothes, a shirt under a jacket and the insides of cloth are no
    // surface: only what nothing else lies over within a hand's breadth.
    if (!known) {
        settle()
        for (const list of [arms, body]) list.forEach(place)
    }
    function outermost(list) {
        const cells = grid(list, 0.03)
        return list.filter(one => {
            let covered = false
            for (const reach of [0.008, 0.025, 0.045]) {
                near(cells, one.x + one.nx * reach, one.y + one.ny * reach, one.z + one.nz * reach, 0.02, other => {
                    if (covered || other === one) return
                    const dx = other.x - one.x
                    const dy = other.y - one.y
                    const dz = other.z - one.z
                    const out = dx * one.nx + dy * one.ny + dz * one.nz
                    if (out > 0.0035 && out < 0.055 && dx * dx + dy * dy + dz * dz - out * out < 0.0001) covered = true
                })
            }
            return !covered
        })
    }
    const shell = known ? body.filter(one => known.shell.has(one.id)) : outermost(body)
    const sleeves = [0, 1].map(side => arms.filter(one => one.side === side)).map(list => (known ? list.filter(one => known.usual.has(one.id)) : outermost(list)))
    if (known) for (const one of sleeves.flat()) one.usual = known.usual.get(one.id)
    const tested = sleeves.map(list => list.filter((one, index) => !one.root && index % every === 0))
    // The triangles between those points, and whose they are.
    const trianglesOf = list => {
        const known = new Map()
        for (const one of list) known.set(one.mesh, (known.get(one.mesh) ?? new Map()).set(one.index, one))
        const out = []
        for (const [mesh, points] of known) {
            const { index } = mesh.geometry
            for (let k = 0; k < index.count; k += 3) {
                const [a, b, c] = [points.get(index.getX(k)), points.get(index.getX(k + 1)), points.get(index.getX(k + 2))]
                if (a && b && c) out.push({ a, b, c, x: 0, y: 0, z: 0, reach: 0 })
            }
        }
        return out
    }
    const skin = trianglesOf(shell)
    const armSkin = sleeves.map(trianglesOf)
    const surfaces = [0, 1].map(side => [...skin, ...armSkin[1 - side]])
    const centre = tri => {
        const { a, b, c } = tri
        tri.x = (a.x + b.x + c.x) / 3
        tri.y = (a.y + b.y + c.y) / 3
        tri.z = (a.z + b.z + c.z) / 3
        tri.reach = Math.sqrt(Math.max(apart(tri, a), apart(tri, b), apart(tri, c)))
    }

    // How deep (m) a point lies under the surface, and of what.
    const answer = { depth: 0, what: null }
    function under(cells, widest, everything, one) {
        answer.depth = 0
        answer.what = null
        let best = Infinity
        let nearest = null
        for (const reach of [0.04, 0.1, 0.16]) {
            near(cells, one.x, one.y, one.z, reach + widest, tri => {
                if (apart(tri, one) > (Math.sqrt(best) + tri.reach) ** 2) return
                const d = toTriangle(one, tri)
                if (d < best) {
                    best = d
                    nearest = tri
                }
            })
            if (best < reach * reach) break
        }
        // (A millimetre or two is nobody's business. And in front of the nearest
        // triangle is out, for certain unless it is at an edge that it is nearest.)
        if (!nearest || best < 0.0015 ** 2 || clearlyOut(one, nearest, best) || winding(everything, one) < 0.5) return answer
        answer.depth = Math.sqrt(best)
        answer.what = nearest.a
        return answer
    }

    function each(visit) {
        settle()
        shell.forEach(place)
        sleeves.forEach(list => list.forEach(place))
        skin.forEach(centre)
        armSkin.forEach(list => list.forEach(centre))
        for (const side of [0, 1]) {
            if (!tested[side].length) continue
            // Only what an arm could be in.
            const box = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]
            for (const { x, y, z } of tested[side]) [x, y, z].forEach((v, axis) => {
                box[axis * 2] = Math.min(box[axis * 2], v - 0.2)
                box[axis * 2 + 1] = Math.max(box[axis * 2 + 1], v + 0.2)
            })
            const list = surfaces[side].filter(({ x, y, z }) => x > box[0] && x < box[1] && y > box[2] && y < box[3] && z > box[4] && z < box[5])
            const widest = list.reduce((most, { reach }) => Math.max(most, reach), 0)
            const cells = grid(list, 0.05)
            for (const one of tested[side]) visit(one, under(cells, widest, surfaces[side], one), side)
        }
    }

    return {
        counts: { arms: tested.map(list => list.length), body: shell.length, of: body.length, triangles: skin.length, hair: hair.length },
        // Remembers how they stand now: arms hanging, clothes lying over each other.
        stand() {
            // (Clothes over clothes, that is, and not a hand that is in a pocket already.)
            each((one, { depth }) => { one.usual = Math.max(one.usual, Math.min(depth, 0.012)) })
        },
        get known() { return { shell: new Set(shell.map(one => one.id)), usual: new Map(sleeves.flat().map(one => [one.id, one.usual])) } },
        // The deepest any arm part lies now beyond that: { depth (m), part, what, side }, and by part.
        // (`pocket`: whose hand, left and right, is in one, and the wrist with it.)
        measure(pocket = null) {
            const worst = { depth: 0, part: null, what: null, side: 0, by: {} }
            each((one, found, side) => {
                const depth = found.depth - one.usual
                if (depth <= 0 || (pocket?.[side] > 0.5 && one.wrist && !ARM.has(found.what.part))) return
                const what = ARM.has(found.what.part) ? 'other arm' : found.what.part
                const key = `${one.part} in ${what}`
                if (depth > (worst.by[key] ?? 0)) worst.by[key] = depth
                if (depth <= worst.depth) return
                Object.assign(worst, { depth, part: one.part, what, side, at: [one.x, one.y, one.z] })
            })
            return worst
        },
    }
}

function grid(list, size) {
    const cells = new Map()
    for (const one of list) {
        const key = keyOf(Math.floor(one.x / size), Math.floor(one.y / size), Math.floor(one.z / size))
        const cell = cells.get(key)
        if (cell) cell.push(one)
        else cells.set(key, [one])
    }
    return { cells, size }
}
const keyOf = (x, y, z) => (x + 512) * 1048576 + (y + 512) * 1024 + (z + 512)
function near({ cells, size }, x, y, z, reach, visit) {
    for (let i = Math.floor((x - reach) / size); i <= Math.floor((x + reach) / size); i += 1) {
        for (let j = Math.floor((y - reach) / size); j <= Math.floor((y + reach) / size); j += 1) {
            for (let k = Math.floor((z - reach) / size); k <= Math.floor((z + reach) / size); k += 1) cells.get(keyOf(i, j, k))?.forEach(visit)
        }
    }
}

const apart = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2

// The square of the way from a point to the nearest place on a triangle.
function toTriangle(p, { a, b, c }) {
    const [abx, aby, abz, acx, acy, acz] = [b.x - a.x, b.y - a.y, b.z - a.z, c.x - a.x, c.y - a.y, c.z - a.z]
    const [apx, apy, apz] = [p.x - a.x, p.y - a.y, p.z - a.z]
    const d1 = abx * apx + aby * apy + abz * apz
    const d2 = acx * apx + acy * apy + acz * apz
    if (d1 <= 0 && d2 <= 0) return apart(p, a)
    const [bpx, bpy, bpz] = [p.x - b.x, p.y - b.y, p.z - b.z]
    const d3 = abx * bpx + aby * bpy + abz * bpz
    const d4 = acx * bpx + acy * bpy + acz * bpz
    if (d3 >= 0 && d4 <= d3) return apart(p, b)
    const [cpx, cpy, cpz] = [p.x - c.x, p.y - c.y, p.z - c.z]
    const d5 = abx * cpx + aby * cpy + abz * cpz
    const d6 = acx * cpx + acy * cpy + acz * cpz
    if (d6 >= 0 && d5 <= d6) return apart(p, c)
    const vc = d1 * d4 - d3 * d2
    const vb = d5 * d2 - d1 * d6
    const va = d3 * d6 - d5 * d4
    let v
    let w
    if (vc <= 0 && d1 >= 0 && d3 <= 0) [v, w] = [d1 / (d1 - d3), 0]
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) [v, w] = [0, d2 / (d2 - d6)]
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
        w = (d4 - d3) / (d4 - d3 + (d5 - d6))
        v = 1 - w
    } else {
        const all = 1 / (va + vb + vc)
        v = vb * all
        w = vc * all
    }
    return (apx - abx * v - acx * w) ** 2 + (apy - aby * v - acy * w) ** 2 + (apz - abz * v - acz * w) ** 2
}

// In front of the triangle nearest to it, looking straight down on it.
function clearlyOut(p, { a, b, c }, d) {
    const nx = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y)
    const ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)
    const nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
    const above = ((p.x - a.x) * nx + (p.y - a.y) * ny + (p.z - a.z) * nz) / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
    return above > 0.9 * Math.sqrt(d)
}

// How far round a point the surface closes: about 1 inside, about 0 outside,
// also where there are holes in it (the neck of a shirt).
function winding(triangles, p) {
    let sum = 0
    for (const { a, b, c } of triangles) {
        const [ax, ay, az] = [a.x - p.x, a.y - p.y, a.z - p.z]
        const [bx, by, bz] = [b.x - p.x, b.y - p.y, b.z - p.z]
        const [cx, cy, cz] = [c.x - p.x, c.y - p.y, c.z - p.z]
        const la = Math.sqrt(ax * ax + ay * ay + az * az)
        const lb = Math.sqrt(bx * bx + by * by + bz * bz)
        const lc = Math.sqrt(cx * cx + cy * cy + cz * cz)
        const solid = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)
        sum += Math.atan2(solid, la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (bx * cx + by * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb)
    }
    return sum / (2 * Math.PI)
}
