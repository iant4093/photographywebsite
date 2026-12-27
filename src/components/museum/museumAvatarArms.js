import { MathUtils, Quaternion, Vector3 } from 'three'

const { clamp } = MathUtils

// Arms that stay out of the body. Swings, postures and dances are made of
// angles, and the same angles that carry one person's hand past the hip take
// another's through the belly. So every model has a map of its own surface,
// clothes and all, and of its arms; and once a pose is done, a shoulder turns
// as far as it takes to bring its arm out of it.
export const MUSEUM_ARMS = Object.freeze({
    // How finely the body is mapped: so high (m) and so many round it.
    high: 0.032,
    round: 34,
    // Points along an arm, and how far down the upper arm they begin (the
    // shoulder itself is always in the body).
    points: 72,
    begin: 0.42,
    // Of those, how many of the nearest to it are looked at again after a turn.
    again: 16,
    // An arm keeps this far off (m), and gives way over about this far before that.
    clear: 0.003,
    soft: 0.008,
    // Points of the surface further than this from an arm have no say (m).
    reach: 0.13,
    // The other arm only counts from closer by.
    armReach: 0.07,
    // How often a pose is gone over at most, from which time on the elbow helps, and the most a joint turns each time.
    passes: 8,
    elbow: 2,
    most: 0.6,
})

const plain = name => name.replace(/^mixamorig:?/, '')
const TORSO = /^(Hips|Spine\d?|Neck|(Left|Right)Shoulder)$/
const ARM = /^(Left|Right)(Arm|ForeArm|Hand\w*)$/

const plans = new WeakMap()

// What of a model lies where, standing as it was made: which of its points are
// the surface, which the arms, and what each hangs from. Once per model.
function planOf(scene, standScale) {
    const meshes = []
    scene.traverse(mesh => {
        if (mesh.isSkinnedMesh && mesh.name !== 'scarf' && !mesh.material.transparent && !mesh.material.alphaTest) meshes.push(mesh)
    })
    const key = meshes[0]?.geometry
    if (!key) return null
    if (plans.has(key)) return plans.get(key)
    const point = new Vector3()
    const normal = new Vector3()
    const joint = new Vector3()
    const names = []
    const nameOf = name => {
        const at = names.indexOf(name)
        return at < 0 ? names.push(name) - 1 : at
    }
    // The outermost point in each direction round a limb's axis, at each height.
    const cells = new Map()
    const arms = [[], []]
    const jointAt = new Map()
    for (const { skeleton } of meshes) skeleton.bones.forEach((bone, index) => jointAt.set(plain(bone.name), joint.setFromMatrixPosition(skeleton.boneInverses[index].clone().invert()).clone()))
    const scaleOf = 1 / standScale
    for (const mesh of meshes) {
        const { position, skinIndex, skinWeight } = mesh.geometry.attributes
        const bones = mesh.skeleton.bones.map(bone => plain(bone.name))
        for (let index = 0; index < position.count; index += 1) {
            let main = null
            let most = 0
            let ofArm = 0
            for (let k = 0; k < 4; k += 1) {
                const weight = skinWeight.getComponent(index, k)
                const name = bones[skinIndex.getComponent(index, k)]
                if (weight > 0 && ARM.test(name)) ofArm += weight
                if (weight > most) {
                    most = weight
                    main = name
                }
            }
            if (!main) continue
            point.fromBufferAttribute(position, index).applyMatrix4(mesh.bindMatrix)
            const entry = { mesh, index, main, x: point.x, y: point.y, z: point.z, far: 0 }
            if (ofArm > 0.985) {
                arms[main.startsWith('Left') ? 0 : 1].push(entry)
                continue
            }
            if (ofArm > 0.35) continue
            const part = TORSO.test(main) ? 'torso' : /(Up)?Leg$/.test(main) ? main : /^Head/.test(main) ? 'head' : null
            if (!part) continue
            const axis = jointAt.get(part === 'torso' ? 'Spine1' : part === 'head' ? 'Head' : part) ?? jointAt.get('Hips')
            const [dx, dz] = [point.x - axis.x, point.z - axis.z]
            entry.far = Math.hypot(dx, dz)
            entry.part = part
            const cell = `${part}|${Math.floor(point.y / (MUSEUM_ARMS.high * (part.endsWith('Leg') && !part.endsWith('UpLeg') ? 2 : 1) * scaleOf))}|${Math.floor((Math.atan2(dx, dz) / Math.PI + 1) * (part === 'torso' ? MUSEUM_ARMS.round : 14) / 2)}`
            if (!(cells.get(cell)?.far >= entry.far)) cells.set(cell, entry)
        }
    }
    const shell = [...cells.values()].sort((a, b) => (a.part < b.part ? -1 : a.part > b.part ? 1 : 0))
    // One solid after another: where they fold over each other, each is itself.
    const parts = [...new Set(shell.map(one => one.part))].map(part => [shell.findIndex(one => one.part === part), shell.findLastIndex(one => one.part === part) + 1])
    // Arm points as far from one another as may be, the fingers' ends among them.
    const chosen = arms.map((list, which) => {
        const side = which ? 'Right' : 'Left'
        const [from, to] = [jointAt.get(`${side}Arm`), jointAt.get(`${side}ForeArm`)]
        if (!from || !to) return []
        const long = to.clone().sub(from)
        const able = list.filter(one => one.main !== `${side}Arm` || point.set(one.x, one.y, one.z).sub(from).dot(long) / long.lengthSq() > MUSEUM_ARMS.begin)
        const apart = able.map(() => Infinity)
        const out = []
        let next = able.reduce((best, one, index) => (Math.hypot(one.x - from.x, one.y - from.y, one.z - from.z) > Math.hypot(able[best].x - from.x, able[best].y - from.y, able[best].z - from.z) ? index : best), 0)
        while (out.length < MUSEUM_ARMS.points && able.length > out.length) {
            const one = able[next]
            out.push(one)
            // (A hand has more ways to be in the way than a forearm.)
            able.forEach((other, index) => { apart[index] = Math.min(apart[index], ((other.x - one.x) ** 2 + (other.y - one.y) ** 2 + (other.z - one.z) ** 2) * (other.main.includes('Hand') ? 3 : 1)) })
            next = apart.reduce((best, value, index) => (value > apart[best] ? index : best), 0)
        }
        return out
    })
    // Each point as so much of itself seen from every bone it hangs on.
    const pack = list => {
        const starts = new Uint16Array(list.length + 1)
        const hung = []
        list.forEach(({ mesh, index }, at) => {
            const { position, normal: normals, skinIndex, skinWeight } = mesh.geometry.attributes
            for (let k = 0; k < 4; k += 1) {
                const weight = skinWeight.getComponent(index, k)
                if (weight < 0.03) continue
                const bone = skinIndex.getComponent(index, k)
                const inverse = mesh.skeleton.boneInverses[bone]
                point.fromBufferAttribute(position, index).applyMatrix4(mesh.bindMatrix).applyMatrix4(inverse)
                normal.fromBufferAttribute(normals, index).transformDirection(mesh.bindMatrix).transformDirection(inverse)
                hung.push([nameOf(plain(mesh.skeleton.bones[bone].name)), weight, ...point, ...normal])
            }
            const own = hung.slice(starts[at])
            const all = own.reduce((sum, one) => sum + one[1], 0)
            own.forEach(one => { one[1] /= all })
            starts[at + 1] = hung.length
        })
        return { count: list.length, starts, bone: Uint8Array.from(hung, one => one[0]), local: Float32Array.from(hung.flatMap(one => one.slice(1))) }
    }
    // How far down each arm point is: 0 the upper arm, 1 the forearm, 2 the hand.
    const along = chosen.map(list => Uint8Array.from(list, one => (one.main.includes('Hand') ? 2 : one.main.endsWith('ForeArm') ? 1 : 0)))
    const plan = { names, parts, along, shell: pack(shell), arms: chosen.map(pack), usual: null }
    plans.set(key, plan)
    return plan
}

export function createMuseumAvatarArms(scene, pose, bones, standScale) {
    const plan = planOf(scene, standScale)
    const config = MUSEUM_ARMS
    const near = config.reach / standScale
    const armNear = config.armReach / standScale
    const clear = config.clear / standScale
    const soft = config.soft / standScale
    const joints = plan?.names.map(name => bones[name] ?? null) ?? []
    const limbs = ['Left', 'Right'].map((side, which) => ({ arm: bones[side + 'Arm'], elbow: bones[side + 'ForeArm'], points: plan?.arms[which], along: plan?.along[which],
        saved: new Quaternion(), savedElbow: new Quaternion(), turned: 0, at: new Float32Array(config.points * 6) }))
    const available = Boolean(plan) && limbs.every(({ arm, elbow, points }) => arm && elbow && points.count)
    const surface = available ? new Float32Array(plan.shell.count * 6) : null
    const close = available ? new Uint16Array(plan.shell.count + config.points) : null
    // The solids an arm could meet now, as stretches of `close`.
    const solids = available ? Array.from({ length: plan.parts.length + 1 }, () => [0, 0]) : null
    const pivot = new Vector3()
    const out = new Vector3()
    const lever = new Vector3()
    const axis = new Vector3()
    const turn = new Quaternion()
    const held = new Quaternion()
    const matrices = []
    // How far each shoulder had to turn aside just now (radians), and whose hand is in a pocket, for tests.
    const state = { turned: [0, 0], pocket: [false, false] }
    let solidCount = 0
    let otherArm = null
    let applied = false
    const depths = new Float32Array(config.points)
    const list = new Uint8Array(config.again)
    let listed = 0

    function carry({ count, starts, bone, local }, to) {
        for (let index = 0; index < count; index += 1) {
            let x = 0
            let y = 0
            let z = 0
            let nx = 0
            let ny = 0
            let nz = 0
            for (let k = starts[index]; k < starts[index + 1]; k += 1) {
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
    function outside(x, y, z) {
        let nearest = Infinity
        for (let solid = 0; solid < solidCount; solid += 1) {
            const from = solid === solidCount - 1 && otherArm ? otherArm : surface
            const [start, end] = solids[solid]
            let sum = 0
            let far = 0
            let gx = 0
            let gy = 0
            let gz = 0
            let closest = Infinity
            for (let k = start; k < end; k += 1) {
                const at = close[k] * 6
                const dx = x - from[at]
                const dy = y - from[at + 1]
                const dz = z - from[at + 2]
                const d = dx * dx + dy * dy + dz * dz + least
                const w = 1 / (d * d)
                if (d < closest) closest = d
                sum += w
                far += w * (dx * from[at + 3] + dy * from[at + 4] + dz * from[at + 5])
                gx += w * from[at + 3]
                gy += w * from[at + 4]
                gz += w * from[at + 5]
            }
            // (A surface speaks for what is near it, not for all that lies behind its plane.)
            if (!sum || closest > beyond) continue
            const depth = far / sum
            if (depth >= nearest) continue
            // Past the end of a solid (below a sleeve, beyond a knee) it only looks to be inside.
            if (depth < 0 && closest > edge && depth * depth < closest * 0.35) continue
            nearest = depth
            out.set(gx, gy, gz)
        }
        out.normalize()
        return nearest
    }

    function readMatrices() {
        for (let index = 0; index < joints.length; index += 1) matrices[index] = joints[index] ? pose.matrix(joints[index]).elements : null
    }

    // The part of the body's surface that this arm could meet, or of the other arm's.
    const box = [0, 0, 0, 0, 0, 0]
    const within = (from, at, reach) => from[at] > box[0] - reach && from[at] < box[1] + reach && from[at + 1] > box[2] - reach && from[at + 1] < box[3] + reach
        && from[at + 2] > box[4] - reach && from[at + 2] < box[5] + reach
    function gather({ points, at }, other = null) {
        for (let k = 0; k < 6; k += 1) box[k] = k % 2 ? -Infinity : Infinity
        for (let index = 0; index < points.count; index += 1) {
            for (let k = 0; k < 3; k += 1) {
                box[k * 2] = Math.min(box[k * 2], at[index * 6 + k])
                box[k * 2 + 1] = Math.max(box[k * 2 + 1], at[index * 6 + k])
            }
        }
        solidCount = 0
        otherArm = null
        let filled = 0
        for (const [start, end] of other ? [] : plan.parts) {
            const from = filled
            for (let index = start; index < end; index += 1) if (within(surface, index * 6, near)) close[filled++] = index
            if (filled === from) continue
            solids[solidCount][0] = from
            solids[solidCount][1] = filled
            solidCount += 1
        }
        if (other) {
            const from = filled
            for (let index = 0; index < other.points.count; index += 1) if (within(other.at, index * 6, armNear)) close[filled++] = index
            if (filled > from) {
                otherArm = other.at
                solids[solidCount][0] = from
                solids[solidCount][1] = filled
                solidCount += 1
            }
        }
        return filled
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

    // Brings one arm out of the body.
    function keepOut(which, passes, gently) {
        const limb = limbs[which]
        const { at, along, points } = limb
        const usual = plan.usual?.[which]
        for (let pass = 0; pass < passes; pass += 1) {
            readMatrices()
            carry(points, at)
            if (!pass && !gather(limb)) return
            let worst = -Infinity
            let index = 0
            if (pass === 1) shortlist(points.count)
            for (let n = 0; n < (pass ? listed : points.count); n += 1) {
                const k = pass ? list[n] : n
                if (state.pocket[which] && along[k] === 2) {
                    depths[k] = -1
                    continue
                }
                const inside = depths[k] = clear + (usual ? usual[k] : 0) - outside(at[k * 6], at[k * 6 + 1], at[k * 6 + 2])
                if (inside <= worst) continue
                worst = inside
                index = k
                axis.copy(out)
            }
            // Giving way begins gently, a little before they touch.
            const by = pass ? worst : (worst + Math.sqrt(worst * worst + gently * gently)) / 2
            if (!(by > 0.0004 / standScale)) return
            // The shoulder does it; what it cannot do alone, the elbow helps with.
            const share = pass >= config.elbow && along[index] ? 0.5 : 0
            limb.turned += turnAside(limb.arm, at, index, by * (1 - share), config.most)
            if (share) turnAside(limb.elbow, at, index, by * share, config.most)
        }
    }

    // Whether the arms were in one another.
    function partArms() {
        const [left, right] = limbs
        let parted = false
        for (let pass = 0; pass < 3; pass += 1) {
            readMatrices()
            carry(left.points, left.at)
            carry(right.points, right.at)
            if (!gather(right, left)) return parted
            let worst = -Infinity
            let index = 0
            for (let k = 0; k < right.points.count; k += 1) {
                const inside = clear - outside(right.at[k * 6], right.at[k * 6 + 1], right.at[k * 6 + 2])
                if (inside <= worst) continue
                worst = inside
                index = k
                axis.copy(out)
            }
            if (!(worst > 0.0015 / standScale)) return parted
            parted = true
            turnAside(right.arm, right.at, index, worst * 0.55, 0.14)
            axis.negate()
            turnAside(left.arm, right.at, index, worst * 0.55, 0.14)
        }
        return parted
    }

    return {
        state,
        available,
        // The rig stands with its arms hanging: what touches now may.
        stand() {
            if (!available || plan.usual) return
            readMatrices()
            carry(plan.shell, surface)
            plan.usual = limbs.map(limb => {
                carry(limb.points, limb.at)
                gather(limb)
                return Float32Array.from({ length: limb.points.count }, (_, index) => Math.min(0, outside(limb.at[index * 6], limb.at[index * 6 + 1], limb.at[index * 6 + 2]) - clear))
            })
        },
        // How deep (m) each arm lies in the body as it is posed now (- clear of it), for
        // whoever makes a movement: `[left, right]`.
        depths(into = [0, 0]) {
            if (!available) return into
            readMatrices()
            carry(plan.shell, surface)
            limbs.forEach((limb, which) => {
                const usual = plan.usual?.[which]
                carry(limb.points, limb.at)
                into[which] = -Infinity
                if (!gather(limb)) return
                for (let k = 0; k < limb.points.count; k += 1) into[which] = Math.max(into[which], (usual ? usual[k] : 0) - outside(limb.at[k * 6], limb.at[k * 6 + 1], limb.at[k * 6 + 2]))
                into[which] *= standScale
            })
            return into
        },
        clear() {
            if (!applied) return
            for (const { arm, elbow, saved, savedElbow } of limbs) {
                arm.quaternion.copy(saved)
                elbow.quaternion.copy(savedElbow)
            }
            applied = false
        },
        // Once the pose is done. `pocket`: which hands (0 left, 1 right) are in one, and may be.
        update(pocket = null) {
            if (!available) return
            for (const { arm, elbow, saved, savedElbow } of limbs) {
                saved.copy(arm.quaternion)
                savedElbow.copy(elbow.quaternion)
            }
            applied = true
            readMatrices()
            carry(plan.shell, surface)
            for (let which = 0; which < 2; which += 1) {
                limbs[which].turned = 0
                state.pocket[which] = Boolean(pocket?.[which])
                keepOut(which, config.passes, soft)
            }
            // One arm out of the other, both of them giving a little; the body goes before.
            if (partArms()) for (let which = 0; which < 2; which += 1) keepOut(which, 3, 0)
            limbs.forEach(({ turned }, which) => { state.turned[which] = turned })
        },
    }
}
