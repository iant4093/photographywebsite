import { BufferAttribute, MathUtils, Matrix4, Vector3 } from 'three'

// What the clothes' shader (museumAvatarLook) needs to know to fold them: for
// every point, how far along its limb it lies (m), which way round it (cosine and
// sine from the front), and what it is (0 cloth, 1 a shoe). How sharply the
// joint under it is bent the shader sees for itself, from the bones.
const LIMBS = [
    { of: /^(Left)(Arm|ForeArm|Hand)/, from: 'LeftArm', to: 'LeftHand', cap: true },
    { of: /^(Right)(Arm|ForeArm|Hand)/, from: 'RightArm', to: 'RightHand', cap: true },
    { of: /^(Left)(UpLeg|Leg|Foot|ToeBase)/, from: 'LeftUpLeg', to: 'LeftFoot' },
    { of: /^(Right)(UpLeg|Leg|Foot|ToeBase)/, from: 'RightUpLeg', to: 'RightFoot' },
]
const SHOE = /^(Left|Right)(Foot|ToeBase)/

// Once per model, while the rig stands in the pose it was bound in, when one
// matrix takes every point of a mesh to its place.
export function laceMuseumClothes(scene, bones) {
    const place = new Matrix4()
    const at = new Vector3()
    const away = new Vector3()
    const front = new Vector3()
    const joint = name => bones[name]?.getWorldPosition(new Vector3())
    const names = new Map(Object.entries(bones).map(([name, bone]) => [bone, name]))
    let limbs = null
    scene.traverse(mesh => {
        if (!mesh.isSkinnedMesh || !/_body$/.test(mesh.material?.name) || mesh.geometry.getAttribute('foldAt')) return
        limbs ??= [...LIMBS.map(limb => {
            const start = joint(limb.from)
            const end = joint(limb.to)
            return start && end ? { ...limb, start, axis: end.sub(start).normalize() } : null
        }).filter(Boolean), { of: /./, start: joint('Hips') ?? new Vector3(), axis: new Vector3(0, 1, 0) }]
        const { geometry, skeleton } = mesh
        const { position, skinIndex } = geometry.attributes
        const kinds = skeleton.bones.map(bone => {
            const name = names.get(bone) ?? ''
            return { limb: limbs.find(limb => limb.of.test(name)) ?? limbs.at(-1), shoe: SHOE.test(name) ? 1 : 0 }
        })
        place.multiplyMatrices(skeleton.bones[0].matrixWorld, skeleton.boneInverses[0]).multiply(mesh.bindMatrix)
        const values = new Float32Array(position.count * 4)
        for (let vertex = 0; vertex < position.count; vertex += 1) {
            const { limb, shoe } = kinds[skinIndex.getX(vertex)]
            away.copy(at.fromBufferAttribute(position, vertex).applyMatrix4(place)).sub(limb.start)
            const along = away.dot(limb.axis)
            away.addScaledVector(limb.axis, -along)
            // Round the limb from its front (or its top, for an arm held out to the side).
            front.set(0, 0, 1).addScaledVector(limb.axis, -limb.axis.z).normalize()
            const ahead = away.dot(front)
            const side = away.dot(front.cross(limb.axis))
            const far = Math.hypot(ahead, side) || 1
            // Shorter near the limb's own axis and over its cap (a shoulder), where round it
            // means nothing and rings would close on a point.
            const sure = MathUtils.smoothstep(far, .012, .04) * (limb.cap ? MathUtils.smoothstep(along, .03, .12) : 1) / far
            values.set([along, ahead * sure, side * sure, shoe], vertex * 4)
        }
        geometry.setAttribute('foldAt', new BufferAttribute(values, 4))
    })
}
