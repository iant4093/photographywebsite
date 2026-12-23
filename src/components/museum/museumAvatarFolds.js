import { BufferAttribute, MathUtils, Matrix4, Vector3 } from 'three'

const { smoothstep } = MathUtils

// What the clothes' shader (museumAvatarLook) needs to know to fold them: for
// every point, how far along its limb it lies (m), which way round it (cosine and
// sine from the front), and what it is: 0 a shoe, 1 cloth, up to 2 cloth on the
// inner side of a joint, where it is pushed together. How sharply the joint is bent
// the shader sees for itself, from the bones.
const LIMBS = [
    { of: /^(Left)(Arm|ForeArm|Hand)/, from: 'LeftArm', to: 'LeftHand', cap: true },
    { of: /^(Right)(Arm|ForeArm|Hand)/, from: 'RightArm', to: 'RightHand', cap: true },
    { of: /^(Left)(UpLeg|Leg|Foot|ToeBase)/, from: 'LeftUpLeg', to: 'LeftFoot' },
    { of: /^(Right)(UpLeg|Leg|Foot|ToeBase)/, from: 'RightUpLeg', to: 'RightFoot' },
]
const SHOE = /^(Left|Right)(Foot|ToeBase)/
// The inner side of each joint as the rig stands: the crook of the elbow and the
// groin ahead, the back of the knee behind, the armpit below.
const CROOKS = [
    [/ForeArm/, new Vector3(0, 0, 1)], [/(Left|Right)Arm/, new Vector3(0, -1, 0.25).normalize()],
    [/(Left|Right)(Leg|Foot)/, new Vector3(0, 0, -1)], [/UpLeg/, new Vector3(0, 0, 1)], [/./, new Vector3(0, 0, 1)],
]
// Most of a frame it may take (ms).
const LACE_MS = 2

const jobs = []
let lastSlice = -Infinity

// Asks for a model's clothes to be laced, once per model, while the rig stands in
// the pose it was bound in, when one matrix takes every point of a mesh to its
// place. Only that is noted here; stepMuseumLacing does the work. Until it
// has, the cloth is plain (a point without the attribute reads as 0, 0, 0, 1).
export function laceMuseumClothes(scene, bones) {
    const joint = name => bones[name]?.getWorldPosition(new Vector3())
    const names = new Map(Object.entries(bones).map(([name, bone]) => [bone, name]))
    let limbs = null
    scene.traverse(mesh => {
        if (!mesh.isSkinnedMesh || !/_body$/.test(mesh.material?.name)) return
        const { geometry, skeleton } = mesh
        if (geometry.getAttribute('foldAt') || jobs.some(job => job.geometry === geometry)) return
        limbs ??= [...LIMBS.map(limb => {
            const start = joint(limb.from)
            const end = joint(limb.to)
            return start && end ? { ...limb, start, axis: end.sub(start).normalize() } : null
        }).filter(Boolean), { of: /./, start: joint('Hips') ?? new Vector3(), axis: new Vector3(0, 1, 0) }]
            // Round the limb from its front (or its top, for an arm held out to the side).
            .map(limb => ({ ...limb, front: new Vector3(0, 0, 1).addScaledVector(limb.axis, -limb.axis.z).normalize() }))
            .map(limb => ({ ...limb, side: limb.front.clone().cross(limb.axis) }))
        jobs.push({ geometry, vertex: 0, values: new Float32Array(geometry.attributes.position.count * 4),
            place: new Matrix4().multiplyMatrices(skeleton.bones[0].matrixWorld, skeleton.boneInverses[0]).multiply(mesh.bindMatrix),
            kinds: skeleton.bones.map(bone => {
                const name = names.get(bone) ?? ''
                return { limb: limbs.find(limb => limb.of.test(name)) ?? limbs.at(-1), shoe: SHOE.test(name),
                    rank: CROOKS.findIndex(([of]) => of.test(name)) }
            }) })
    })
}

const at = new Vector3()

function lace({ geometry, kinds, place, values }, vertex) {
    const { position, skinIndex, skinWeight } = geometry.attributes
    const main = skinIndex.getX(vertex)
    const { limb, shoe } = kinds[main]
    at.fromBufferAttribute(position, vertex).applyMatrix4(place).sub(limb.start)
    const along = at.dot(limb.axis)
    at.addScaledVector(limb.axis, -along)
    const ahead = at.dot(limb.front)
    const side = at.dot(limb.side)
    const far = Math.hypot(ahead, side) || 1
    // Shorter near the limb's own axis and over its cap (a shoulder), where round it
    // means nothing and rings would close on a point.
    const sure = smoothstep(far, .012, .04) * (limb.cap ? smoothstep(along, .03, .12) : 1) / far
    // The joint is the one of whichever of its bones lies further out.
    let rank = kinds[main].rank
    if (skinWeight && skinWeight.getY(vertex) > .02) {
        const other = kinds[skinIndex.getY(vertex)].rank
        // Elbow before shoulder, knee before hip, either before the trunk.
        rank = Math.min(rank, other)
    }
    const inner = smoothstep(at.dot(CROOKS[Math.max(0, rank)][1]) / far, -.15, .6)
    values.set([along, ahead * sure, side * sure, shoe ? 0 : 1 + inner], vertex * 4)
}

// A slice of whatever is still to be laced; true once nothing is. Every visitor may
// ask: one slice a frame is done between them.
export function stepMuseumLacing(now = performance.now()) {
    if (!jobs.length) return true
    if (now - lastSlice < 7) return false
    lastSlice = now
    const until = performance.now() + LACE_MS
    while (jobs.length) {
        const job = jobs[0]
        const { count } = job.geometry.attributes.position
        while (job.vertex < count) {
            lace(job, job.vertex)
            job.vertex += 1
            if (job.vertex % 128 === 0 && performance.now() > until) return false
        }
        job.geometry.setAttribute('foldAt', new BufferAttribute(job.values, 4))
        jobs.shift()
    }
    return true
}
