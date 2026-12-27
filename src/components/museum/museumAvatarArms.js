import { MathUtils, Quaternion, Vector3 } from 'three'

const { clamp } = MathUtils

// Arms that stay out of the body. Swings, postures and dances are made of
// angles, and the same angles that carry one person's hand past the hip take
// another's through the belly. So every model has a map of its own surface,
// clothes and all, and of its arms; and once a pose is done, a shoulder turns
// as far as it takes to bring its arm out of it.
export const MUSEUM_ARMS = Object.freeze({
    // How finely the body is mapped: so high (m) and so many round it.
    high: 0.036,
    round: 30,
    roundLeg: 14,
    // Points along an arm, and how far down the upper arm they begin (the
    // shoulder itself is always in the body).
    points: 96,
    begin: 0.42,
    // The first so many of them, well apart, are asked first; the rest only
    // where one of those is near something (it moves so much against them, m).
    sentinels: 26,
    play: 0.012,
    // Of those, how many of the nearest to it are looked at again after a turn.
    again: 16,
    // An arm keeps this far off (m), and gives way over about this far before that.
    clear: 0.003,
    // Standing, clothes may lie over one another by this much (m); a hand in a pocket is something else.
    usual: 0.012,
    soft: 0.012,
    // Points of the surface further than this from an arm have no say (m).
    reach: 0.13,
    // The other arm only counts from closer by.
    armReach: 0.07,
    // How often a pose is gone over at most, from which time on the elbow helps, and the most a joint turns each time.
    // Nearer than `enough` (m) to where it should be, or turned less than `little` since, nobody asks again.
    passes: 12,
    enough: 0.0011,
    little: 0.02,
    // A pose is worked out this often (s) at most; between, what was found is eased on.
    every: 0.024,
    elbow: 2,
    most: 0.6,
    // What it did a frame ago is where it begins: that is let go of so fast (per
    // second), and a joint is turned aside no faster than this (radians a second).
    release: 7,
    quickest: 11,
})

const plain = name => name.replace(/^mixamorig:?/, '')
const TORSO = /^(Hips|Spine\d?|Neck|(Left|Right)Shoulder)$/
const ARM = /^(Left|Right)(Arm|ForeArm|Hand\w*)$/

const plans = new WeakMap()

// What of a model lies where, standing as it was made: which of its points are
// the surface, which the arms, and what each hangs from. Once per model, a
// slice at a time (each `yield` is a place to leave off until the next frame).
function* planOf(scene, standScale) {
    const meshes = []
    scene.traverse(mesh => {
        if (mesh.isSkinnedMesh && mesh.name !== 'scarf' && !mesh.material.transparent && !mesh.material.alphaTest) meshes.push(mesh)
    })
    const key = meshes[0]?.geometry
    if (!key) return null
    if (plans.has(key)) return plans.get(key)
    const point = new Vector3()
    const normal = new Vector3()
    const names = []
    const nameOf = name => {
        const at = names.indexOf(name)
        return at < 0 ? names.push(name) - 1 : at
    }
    const jointAt = new Map()
    for (const { skeleton } of meshes) skeleton.bones.forEach((bone, index) => jointAt.set(plain(bone.name), new Vector3().setFromMatrixPosition(skeleton.boneInverses[index].clone().invert())))
    const high = MUSEUM_ARMS.high / standScale
    // The solids: torso, each leg (its thigh and its shin looked for apart), head.
    const PARTS = ['torso', 'head', 'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg']
    const axes = PARTS.map(part => jointAt.get(part === 'torso' ? 'Spine1' : part === 'head' ? 'Head' : part) ?? jointAt.get('Hips'))
    const partOf = name => (TORSO.test(name) ? 0 : /^Head/.test(name) ? 1 : PARTS.indexOf(name))
    // The outermost point in each direction round a limb's axis, at each height.
    const cells = new Map()
    const arms = [[], []]
    const offer = (part, x, y, z, nx, ny, nz, entry) => {
        const dx = x - axes[part].x
        const dz = z - axes[part].z
        const far = dx * dx + dz * dz
        const around = part ? MUSEUM_ARMS.roundLeg : MUSEUM_ARMS.round
        const cell = (part * 1000 + Math.floor(y / high) + 500) * 64 + Math.floor((Math.atan2(dx, dz) / Math.PI + 1) * around / 2)
        const known = cells.get(cell)
        if (known && known.far >= far) return
        // (The inside of a skirt or a jacket is no surface.)
        if (ny < 0.6 && nx * dx + nz * dz < -0.05 * Math.sqrt(far)) return
        cells.set(cell, { ...entry, part, far })
    }
    for (const mesh of meshes) {
        const { position, normal: normals, skinIndex, skinWeight } = mesh.geometry.attributes
        const bones = mesh.skeleton.bones.map(bone => plain(bone.name))
        const kinds = bones.map(name => (ARM.test(name) ? -1 : partOf(name)))
        const { count } = position
        const at = new Float32Array(count * 6)
        const part = new Int8Array(count).fill(-1)
        for (let index = 0; index < count; index += 1) {
            let main = -1
            let most = 0
            let ofArm = 0
            for (let k = 0; k < 4; k += 1) {
                const weight = skinWeight.getComponent(index, k)
                const bone = skinIndex.getComponent(index, k)
                if (weight > 0 && kinds[bone] === -1 && ARM.test(bones[bone])) ofArm += weight
                if (weight > most) {
                    most = weight
                    main = bone
                }
            }
            point.fromBufferAttribute(position, index).applyMatrix4(mesh.bindMatrix).toArray(at, index * 6)
            normal.fromBufferAttribute(normals, index).transformDirection(mesh.bindMatrix).toArray(at, index * 6 + 3)
            if (main < 0) continue
            if (ofArm > 0.985) arms[bones[main].startsWith('Left') ? 0 : 1].push({ mesh, from: [index], main: bones[main], x: point.x, y: point.y, z: point.z })
            if (ofArm > 0.35 || kinds[main] < 0) continue
            part[index] = kinds[main]
            offer(part[index], point.x, point.y, point.z, normal.x, normal.y, normal.z, { mesh, from: [index] })
        }
        yield
        // The middles of the triangles too: a jacket is made of few and large ones.
        const { index: corners } = mesh.geometry
        for (let k = 0; k < (corners?.count ?? 0); k += 3) {
            const [a, b, c] = [corners.getX(k), corners.getX(k + 1), corners.getX(k + 2)]
            if (part[a] < 0 || part[b] < 0 || part[c] < 0) continue
            const middle = slot => (at[a * 6 + slot] + at[b * 6 + slot] + at[c * 6 + slot]) / 3
            offer(part[a], middle(0), middle(1), middle(2), middle(3), middle(4), middle(5), { mesh, from: [a, b, c] })
        }
        yield
    }
    const shell = [...cells.values()].sort((a, b) => a.part - b.part)
    // One solid after another: where they fold over each other, each is itself.
    // [first point, last, which solid, the joints it lies along]
    const parts = PARTS.map((name, part) => {
        const from = shell.findIndex(one => one.part === part)
        return [from, shell.findLastIndex(one => one.part === part) + 1, part < 2 ? part : part < 4 ? 2 : 3,
            part === 0 ? null : part === 1 ? ['Head', 'Head'] : [name, name.endsWith('UpLeg') ? name.replace('UpLeg', 'Leg') : name.replace('Leg', 'Foot')]]
    }).filter(([from]) => from >= 0)
    // Arm points as far from one another as may be, the fingers' ends among them.
    const chosen = []
    const wards = []
    for (const which of [0, 1]) {
        yield
        const side = which ? 'Right' : 'Left'
        const [from, to] = [jointAt.get(`${side}Arm`), jointAt.get(`${side}ForeArm`)]
        const picked = []
        // Which sentinel each point stands with, and how far from it.
        const ward = new Uint8Array(MUSEUM_ARMS.points)
        const reach = new Float32Array(MUSEUM_ARMS.points)
        chosen.push(picked)
        wards.push({ ward, reach })
        if (!from || !to) continue
        const long = to.clone().sub(from)
        const able = arms[which].filter(one => one.main !== `${side}Arm` || point.set(one.x, one.y, one.z).sub(from).dot(long) / long.lengthSq() > MUSEUM_ARMS.begin)
        const { length } = able
        const apart = new Float64Array(length).fill(Infinity)
        const weight = Float64Array.from(able, one => (one.main.includes('Hand') ? 2 : 1))
        const nearest = new Uint8Array(length)
        let next = 0
        for (let k = 1, most = 0; k < length; k += 1) {
            const far = (able[k].x - from.x) ** 2 + (able[k].y - from.y) ** 2 + (able[k].z - from.z) ** 2
            if (far > most) {
                most = far
                next = k
            }
        }
        while (picked.length < MUSEUM_ARMS.points && length > picked.length) {
            const one = able[next]
            const number = picked.length
            if (number >= MUSEUM_ARMS.sentinels) {
                ward[number] = nearest[next]
                const { x, y, z } = picked[nearest[next]]
                reach[number] = Math.hypot(one.x - x, one.y - y, one.z - z)
            }
            picked.push(one)
            let most = -1
            for (let k = 0; k < length; k += 1) {
                const other = able[k]
                // (A hand has more ways to be in the way than a forearm.)
                const far = ((other.x - one.x) ** 2 + (other.y - one.y) ** 2 + (other.z - one.z) ** 2) * weight[k]
                if (far < apart[k]) {
                    apart[k] = far
                    if (number < MUSEUM_ARMS.sentinels) nearest[k] = number
                }
                if (apart[k] > most) {
                    most = apart[k]
                    next = k
                }
            }
        }
    }
    yield
    // Each point as so much of itself seen from every bone it hangs on.
    const pack = list => {
        const starts = new Uint16Array(list.length + 1)
        const hung = []
        list.forEach(({ mesh, from }, at) => {
            const { position, normal: normals, skinIndex, skinWeight } = mesh.geometry.attributes
            const by = new Map()
            for (const index of from) {
                for (let k = 0; k < 4; k += 1) {
                    const weight = skinWeight.getComponent(index, k) / from.length
                    if (weight < 0.02) continue
                    const bone = skinIndex.getComponent(index, k)
                    const one = by.get(bone) ?? [nameOf(plain(mesh.skeleton.bones[bone].name)), 0, 0, 0, 0, 0, 0, 0]
                    const inverse = mesh.skeleton.boneInverses[bone]
                    point.fromBufferAttribute(position, index).applyMatrix4(mesh.bindMatrix).applyMatrix4(inverse)
                    normal.fromBufferAttribute(normals, index).transformDirection(mesh.bindMatrix).transformDirection(inverse)
                    one[1] += weight
                    ;[...point, ...normal].forEach((value, slot) => { one[slot + 2] += weight * value })
                    by.set(bone, one)
                }
            }
            const own = [...by.values()]
            const all = own.reduce((sum, one) => sum + one[1], 0)
            for (const one of own) {
                for (let slot = 2; slot < 8; slot += 1) one[slot] /= one[1]
                one[1] /= all
                hung.push(one)
            }
            starts[at + 1] = hung.length
        })
        return { count: list.length, starts, bone: Uint8Array.from(hung, one => one[0]), local: Float32Array.from(hung.flatMap(one => one.slice(1))) }
    }
    // How far down each arm point is: 0 the upper arm, 1 the forearm, 2 the hand.
    const along = chosen.map(list => Uint8Array.from(list, one => (one.main.includes('Hand') ? 2 : one.main.endsWith('ForeArm') ? 1 : 0)))
    const packed = pack(shell)
    yield
    const plan = { names, parts, along, wards, shell: packed, arms: chosen.map(pack), usual: null }
    plans.set(key, plan)
    return plan
}

// All of it at once, for tests; a rig takes it in slices (museumAvatarRig).
export function createMuseumAvatarArms(...rig) {
    const making = makeMuseumAvatarArms(...rig)
    let step = making.next()
    while (!step.done) step = making.next()
    return step.value
}

export function* makeMuseumAvatarArms(scene, pose, bones, standScale) {
    const plan = yield* planOf(scene, standScale)
    const config = MUSEUM_ARMS
    const near = config.reach / standScale
    const armNear = config.armReach / standScale
    const clear = config.clear / standScale
    const soft = config.soft / standScale
    const play = config.play / standScale
    const enough = config.enough / standScale
    const joints = plan?.names.map(name => bones[name] ?? null) ?? []
    const limbs = ['Left', 'Right'].map((side, which) => ({ arm: bones[side + 'Arm'], elbow: bones[side + 'ForeArm'], hand: bones[side + 'Hand'],
        points: plan?.arms[which], along: plan?.along[which], ward: plan?.wards[which].ward, reach: plan?.wards[which].reach,
        saved: new Quaternion(), savedElbow: new Quaternion(), aside: new Quaternion(), asideElbow: new Quaternion(),
        wanted: new Quaternion(), wantedElbow: new Quaternion(), turned: 0, at: new Float32Array(config.points * 6) }))
    const available = Boolean(plan) && limbs.every(({ arm, elbow, points }) => arm && elbow && points.count)
    const size = available ? plan.shell.count : 0
    const surface = new Float32Array(size * 6)
    // What of the surface upper arm, forearm and hand could each meet now: which
    // points, and where each solid's begin and end among them.
    const room = size + config.points
    const close = [new Uint16Array(room), new Uint16Array(room), new Uint16Array(room)]
    const bounds = [new Uint16Array(12), new Uint16Array(12), new Uint16Array(12)]
    const counts = [0, 0, 0]
    // Low and high corner of each of those three, in turn.
    const boxes = new Float64Array(18)
    const shown = new Uint8Array(available ? plan.parts.length : 0)
    const partJoints = available ? plan.parts.map(([, , , along]) => along?.map(name => bones[name])) : []
    const pivot = new Vector3()
    const out = new Vector3()
    const lever = new Vector3()
    const axis = new Vector3()
    const turn = new Quaternion()
    const held = new Quaternion()
    const matrices = []
    // How far each shoulder had to turn aside just now (radians), and whose hand is in a pocket, for tests.
    const state = { turned: [0, 0], pocket: [0, 0] }
    const depths = new Float32Array(config.points)
    const list = new Uint8Array(config.again)
    let listed = 0
    let from = surface
    let applied = false
    let owed = Infinity

    function carry({ starts, bone, local }, first, last, to) {
        for (let index = first; index < last; index += 1) {
            let x = 0
            let y = 0
            let z = 0
            let nx = 0
            let ny = 0
            let nz = 0
            for (let k = starts[index], end = starts[index + 1]; k < end; k += 1) {
                const e = matrices[bone[k]]
                if (!e) continue
                const at = k * 7
                const w = local[at]
                const px = local[at + 1]
                const py = local[at + 2]
                const pz = local[at + 3]
                const mx = local[at + 4]
                const my = local[at + 5]
                const mz = local[at + 6]
                x += w * (e[0] * px + e[4] * py + e[8] * pz + e[12])
                y += w * (e[1] * px + e[5] * py + e[9] * pz + e[13])
                z += w * (e[2] * px + e[6] * py + e[10] * pz + e[14])
                nx += w * (e[0] * mx + e[4] * my + e[8] * mz)
                ny += w * (e[1] * mx + e[5] * my + e[9] * mz)
                nz += w * (e[2] * mx + e[6] * my + e[10] * mz)
            }
            const at = index * 6
            const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
            to[at] = x
            to[at + 1] = y
            to[at + 2] = z
            to[at + 3] = nx / length
            to[at + 4] = ny / length
            to[at + 5] = nz / length
        }
    }

    // How far a place is outside the nearest solid (- inside), smoothly, from the
    // points of its surface round about; `out` is the way out.
    const least = (0.012 / standScale) ** 2
    const beyond = (0.12 / standScale) ** 2
    const edge = (0.04 / standScale) ** 2
    // (Further than anything asked about.)
    const farthest = 0.12 / standScale
    function outside(x, y, z, stretch) {
        const picked = close[stretch]
        const bound = bounds[stretch]
        let nearest = Infinity
        let ox = 0
        let oy = 0
        let oz = 0
        for (let solid = 0; solid < counts[stretch]; solid += 1) {
            let sum = 0
            let far = 0
            let gx = 0
            let gy = 0
            let gz = 0
            let closest = Infinity
            for (let k = bound[solid], end = bound[solid + 1]; k < end; k += 1) {
                const at = picked[k] * 6
                const dx = x - from[at]
                const dy = y - from[at + 1]
                const dz = z - from[at + 2]
                const d = dx * dx + dy * dy + dz * dz + least
                if (d > beyond) continue
                const w = 1 / (d * d)
                if (d < closest) closest = d
                sum += w
                const nx = from[at + 3]
                const ny = from[at + 4]
                const nz = from[at + 5]
                far += w * (dx * nx + dy * ny + dz * nz)
                gx += w * nx
                gy += w * ny
                gz += w * nz
            }
            // (A surface speaks for what is near it, not for all that lies behind its plane.)
            if (!sum) continue
            const depth = far / sum
            if (depth >= nearest) continue
            // Past the end of a solid (below a sleeve, beyond a knee) it only looks to be inside.
            if (depth < 0 && closest > edge && depth * depth < closest * 0.35) continue
            nearest = depth
            ox = gx
            oy = gy
            oz = gz
        }
        out.set(ox, oy, oz)
        return nearest
    }

    // Where every joint is, or (after a turn) only those of one arm.
    const ofArm = ['Left', 'Right'].map(side => (plan?.names ?? []).flatMap((name, slot) => (ARM.test(name) && name.startsWith(side) ? [slot] : [])))
    function readMatrices(which = -1) {
        if (which < 0) {
            for (let slot = 0; slot < joints.length; slot += 1) matrices[slot] = joints[slot] ? pose.matrix(joints[slot]).elements : null
            return
        }
        for (let n = 0; n < ofArm[which].length; n += 1) {
            const slot = ofArm[which][n]
            matrices[slot] = joints[slot] ? pose.matrix(joints[slot]).elements : null
        }
    }

    // The body's surface as it is posed now, but for limbs that neither arm is near.
    function carryBody() {
        for (let part = 0; part < plan.parts.length; part += 1) {
            const [first, last] = plan.parts[part]
            const lies = partJoints[part]
            shown[part] = 1
            if (lies?.[0] && lies[1]) {
                pose.position(lies[0], pivot)
                pose.position(lies[1], lever)
                const about = (lies[0] === lies[1] ? 0.34 : 0.3) / standScale
                shown[part] = 0
                for (const { elbow, hand } of limbs) {
                    // (The elbow, and the hand with its fingers.)
                    if (nearSegment(pose.position(elbow, out), about) || (hand && nearSegment(pose.position(hand, out), about + 0.1 / standScale))) shown[part] = 1
                }
                if (!shown[part]) continue
            }
            carry(plan.shell, first, last, surface)
        }
    }
    // Whether a place is so near the line from `pivot` to `lever`.
    function nearSegment(place, reach) {
        axis.copy(lever).sub(pivot)
        place.sub(pivot)
        const long = axis.lengthSq()
        const share = long ? clamp(place.dot(axis) / long, 0, 1) : 0
        return place.addScaledVector(axis, -share).lengthSq() < reach * reach
    }

    // The part of the body's surface that this arm could meet, or of the other arm's.
    function gather({ points, along, at }, other = null) {
        for (let k = 0; k < 18; k += 1) boxes[k] = k % 6 < 3 ? Infinity : -Infinity
        for (let index = 0; index < points.count; index += 1) {
            const box = along[index] * 6
            for (let k = 0; k < 3; k += 1) {
                const value = at[index * 6 + k]
                if (value < boxes[box + k]) boxes[box + k] = value
                if (value > boxes[box + 3 + k]) boxes[box + 3 + k] = value
            }
        }
        const reach = other ? armNear : near
        from = other ? other.at : surface
        let any = 0
        for (let stretch = 0; stretch < 3; stretch += 1) {
            const box = stretch * 6
            const x0 = boxes[box] - reach
            const y0 = boxes[box + 1] - reach
            const z0 = boxes[box + 2] - reach
            const x1 = boxes[box + 3] + reach
            const y1 = boxes[box + 4] + reach
            const z1 = boxes[box + 5] + reach
            const picked = close[stretch]
            const bound = bounds[stretch]
            let filled = 0
            let solids = 0
            let solid = -1
            const parts = other ? 1 : plan.parts.length
            for (let part = 0; part < parts; part += 1) {
                if (!other && !shown[part]) continue
                const first = other ? 0 : plan.parts[part][0]
                const last = other ? other.points.count : plan.parts[part][1]
                const own = other ? 0 : plan.parts[part][2]
                const before = filled
                for (let index = first; index < last; index += 1) {
                    const k = index * 6
                    if (from[k] > x0 && from[k] < x1 && from[k + 1] > y0 && from[k + 1] < y1 && from[k + 2] > z0 && from[k + 2] < z1) picked[filled++] = index
                }
                if (filled === before) continue
                if (own !== solid) bound[solids++] = before
                solid = own
            }
            bound[solids] = filled
            counts[stretch] = solids
            any += filled
        }
        return any
    }

    // Those deepest in, in no order.
    function shortlist(count) {
        listed = 0
        for (let k = 0; k < count; k += 1) {
            if (listed < config.again) {
                list[listed++] = k
                continue
            }
            let lowest = 0
            for (let n = 1; n < listed; n += 1) if (depths[list[n]] < depths[list[lowest]]) lowest = n
            if (depths[k] > depths[list[lowest]]) list[lowest] = k
        }
    }

    // Turns a joint until a place on what hangs from it has moved so far along `axis`.
    function turnAside(bone, at, index, by, most) {
        pose.position(bone, pivot)
        lever.set(at[index * 6], at[index * 6 + 1], at[index * 6 + 2]).sub(pivot).cross(axis)
        const long = lever.length()
        if (long < 0.02 / standScale) return 0
        const angle = clamp(by / long, 0, most)
        turn.setFromAxisAngle(lever.multiplyScalar(1 / long), angle)
        pose.setOrientation(bone, turn.multiply(pose.orientation(bone, held)))
        return angle
    }

    let index = 0
    // How deep the deepest of an arm's points is, which it is (`index`) and its way out (`axis`).
    function deepest({ at, along, points, ward, reach }, usual, pocketed, full, margin) {
        let worst = -Infinity
        const count = full ? points.count : listed
        for (let n = 0; n < count; n += 1) {
            const k = full ? n : list[n]
            // Whoever stands beside a sentinel that sees nothing near is as safe.
            if (full && k >= config.sentinels && depths[ward[k]] + reach[k] + play < -soft) {
                depths[k] = depths[ward[k]] + reach[k]
                continue
            }
            const allowed = margin + (usual ? usual[k] : 0) - pocketed * along[k]
            const inside = depths[k] = Math.max(-farthest, allowed - outside(at[k * 6], at[k * 6 + 1], at[k * 6 + 2], along[k]))
            if (inside <= worst) continue
            worst = inside
            index = k
            axis.copy(out)
        }
        axis.normalize()
        return worst
    }

    // Brings one arm out of the body.
    function keepOut(which, passes, gently, again = false) {
        const limb = limbs[which]
        const { at, along, points } = limb
        const usual = plan.usual?.[which]
        // (A hand in a pocket goes in as deep as it is long, the wrist half as far.)
        const pocketed = state.pocket[which] * 0.08 / standScale
        let full = true
        // What it has been turned by since every point was last looked at.
        let since = 0
        for (let pass = 0; pass < passes; pass += 1) {
            if (pass || again) readMatrices(which)
            carry(points, 0, points.count, at)
            // (It may have swung to where there is something else to meet.)
            if (full && !gather(limb)) return
            // Every point, then twice only those that were nearest, for as long as it takes.
            if (!full) shortlist(points.count)
            else since = 0
            const worst = deepest(limb, usual, pocketed, full, clear)
            // Giving way begins gently, a little before they touch.
            const by = pass ? worst : (worst + Math.sqrt(worst * worst + gently * gently)) / 2
            if (!(by > (pass ? enough : 0.0004 / standScale))) {
                if (full || since < config.little) return
                // (Clear, as far as those go: what of the others, now that they have moved?)
                full = true
                continue
            }
            full = !full && (pass + 1) % 3 === 0
            // The shoulder does it; what it cannot do alone, the elbow helps with.
            const share = pass >= config.elbow && along[index] ? 0.5 : 0
            const angle = turnAside(limb.arm, at, index, by * (1 - share), config.most)
            limb.turned += angle
            since += angle
            if (share) since += turnAside(limb.elbow, at, index, by * share, config.most)
        }
    }

    // Whether the arms were in one another. Each gives half.
    function partArms() {
        const [left, right] = limbs
        let parted = false
        for (let pass = 0; pass < 7; pass += 1) {
            readMatrices(0)
            readMatrices(1)
            carry(left.points, 0, left.points.count, left.at)
            carry(right.points, 0, right.points.count, right.at)
            let most = 0.001 / standScale
            let which = -1
            let point = 0
            for (let mine = 0; mine < 2; mine += 1) {
                if (!gather(limbs[mine], limbs[1 - mine])) return parted
                const worst = deepest(limbs[mine], null, 0, true, 0)
                if (worst <= most) continue
                most = worst
                which = mine
                point = index
                way.copy(axis)
            }
            if (which < 0) return parted
            parted = true
            axis.copy(way)
            turnAside(limbs[which].arm, limbs[which].at, point, most * 0.6, 0.12)
            axis.negate()
            turnAside(limbs[1 - which].arm, limbs[which].at, point, most * 0.6, 0.12)
        }
        return parted
    }
    const way = new Vector3()

    return {
        state,
        available,
        // The rig stands with its arms hanging: what touches now may.
        stand() {
            if (!available || plan.usual) return
            readMatrices()
            carryBody()
            plan.usual = limbs.map(limb => {
                carry(limb.points, 0, limb.points.count, limb.at)
                gather(limb)
                return Float32Array.from({ length: limb.points.count }, (_, k) => clamp(outside(limb.at[k * 6], limb.at[k * 6 + 1], limb.at[k * 6 + 2], limb.along[k]) - clear, -config.usual / standScale, 0))
            })
        },
        // How deep (m) each arm lies in the body as it is posed now (- clear of it), for
        // whoever makes a movement: `[left, right]`.
        depths(into = [0, 0]) {
            if (!available) return into
            readMatrices()
            carryBody()
            for (let which = 0; which < 2; which += 1) {
                const limb = limbs[which]
                carry(limb.points, 0, limb.points.count, limb.at)
                into[which] = gather(limb) ? deepest(limb, plan.usual?.[which], 0, true, 0) * standScale : -Infinity
            }
            return into
        },
        // Not looked at for a while: nothing to go on from.
        reset() {
            owed = Infinity
            for (const limb of limbs) {
                limb.aside.identity()
                limb.asideElbow.identity()
                limb.wanted.identity()
                limb.wantedElbow.identity()
            }
        },
        clear() {
            if (!applied) return
            for (const limb of limbs) {
                limb.arm.quaternion.copy(limb.saved)
                limb.elbow.quaternion.copy(limb.savedElbow)
            }
            applied = false
        },
        // Once the pose is done. `pocket`: how far each hand (left, right) is in one, and may be (0..1).
        // `haste`: how much quicker than usual it may be, in the middle of a somersault.
        update(delta, pocket = null, haste = 1) {
            if (!available) return
            for (const limb of limbs) {
                limb.saved.copy(limb.arm.quaternion)
                limb.savedElbow.copy(limb.elbow.quaternion)
            }
            applied = true
            owed += delta
            if (owed >= config.every) {
                // Begun from what it did last, some of that let go of.
                const keep = Math.exp(-config.release * Math.min(owed, 0.1))
                for (const limb of limbs) {
                    limb.arm.quaternion.multiply(held.identity().slerp(limb.aside, keep))
                    limb.elbow.quaternion.multiply(held.identity().slerp(limb.asideElbow, keep))
                }
                owed = 0
                readMatrices()
                carryBody()
                for (let which = 0; which < 2; which += 1) {
                    limbs[which].turned = 0
                    state.pocket[which] = pocket?.[which] ?? 0
                    keepOut(which, config.passes, soft)
                }
                // One arm out of the other, both of them giving a little; the body goes before.
                if (partArms()) for (let which = 0; which < 2; which += 1) keepOut(which, 6, 0, true)
                for (let which = 0; which < 2; which += 1) {
                    const limb = limbs[which]
                    state.turned[which] = limb.turned
                    limb.wanted.copy(limb.saved).invert().multiply(limb.arm.quaternion)
                    limb.wantedElbow.copy(limb.savedElbow).invert().multiply(limb.elbow.quaternion)
                }
            }
            const quickest = config.quickest * haste * delta
            for (const limb of limbs) {
                limb.aside.rotateTowards(limb.wanted, quickest)
                limb.arm.quaternion.copy(limb.saved).multiply(limb.aside)
                limb.asideElbow.rotateTowards(limb.wantedElbow, quickest)
                limb.elbow.quaternion.copy(limb.savedElbow).multiply(limb.asideElbow)
            }
        },
    }
}
