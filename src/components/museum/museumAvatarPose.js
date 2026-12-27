import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'

// The spine bones that carry only the upper body, lowest first. Some rigs
// hang the thighs from the first one: turning that one for a lean or a look
// over the shoulder would swing the planted legs with it.
export function museumTorsoBones(bones) {
    const spine = [bones.Spine, bones.Spine1, bones.Spine2].filter(Boolean)
    const carriesLegs = bone => {
        for (let up = bones.LeftUpLeg?.parent; up; up = up.parent) if (up === bone) return true
        return false
    }
    const torso = spine.filter(bone => !carriesLegs(bone))
    return torso.length ? torso : spine
}

// The avatar can be scaled or twisted by the portal. Solve joints in the
// rig's own coordinates so those render transforms never move a contact.
//
// A pose asks where the same few joints are dozens of times a frame. Each
// one's place in the rig is kept, and worked out afresh only when it, or one it
// hangs from, has moved since: asking three for world matrices walked the whole
// way up to the scene every time.
export function createMuseumAvatarPose(model) {
    const entries = new Map()
    const scale = new Vector3()
    const origin = new Vector3()
    const joint = new Vector3()
    const endpoint = new Vector3()
    const direction = new Vector3()
    const bendDirection = new Vector3()
    const segment = new Vector3()
    const aim = new Vector3()
    const boneAxis = new Vector3()
    const boneOrigin = new Vector3()
    const rotation = new Quaternion()
    const turn = new Quaternion()
    const parentRotation = new Quaternion()

    function entryOf(node) {
        if (!node || node === model) return null
        let entry = entries.get(node)
        if (!entry) {
            entry = { node, parent: entryOf(node.parent), matrix: new Matrix4(), turned: new Quaternion(), version: 0, parentVersion: -1,
                skewed: false, px: NaN, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 0, sx: 0, sy: 0, sz: 0 }
            entries.set(node, entry)
        }
        return entry
    }

    function settle(entry) {
        const { node, parent } = entry
        const above = parent ? settle(parent).version : 0
        const { position: p, quaternion: q, scale: s } = node
        if (above === entry.parentVersion && p.x === entry.px && p.y === entry.py && p.z === entry.pz
            && q.x === entry.qx && q.y === entry.qy && q.z === entry.qz && q.w === entry.qw && s.x === entry.sx && s.y === entry.sy && s.z === entry.sz) return entry
        entry.parentVersion = above
        entry.px = p.x
        entry.py = p.y
        entry.pz = p.z
        entry.qx = q.x
        entry.qy = q.y
        entry.qz = q.z
        entry.qw = q.w
        entry.sx = s.x
        entry.sy = s.y
        entry.sz = s.z
        entry.version += 1
        entry.matrix.compose(p, q, s)
        entry.turned.copy(q)
        // Turns simply add up along the chain, unless something on it is stretched one way.
        entry.skewed = Math.abs(s.x - s.y) > 1e-5 * Math.abs(s.x) || Math.abs(s.x - s.z) > 1e-5 * Math.abs(s.x) || s.x <= 0
        if (parent) {
            entry.matrix.premultiply(parent.matrix)
            entry.turned.premultiply(parent.turned)
            entry.skewed ||= parent.skewed
        }
        if (entry.skewed) entry.matrix.decompose(boneOrigin, entry.turned, scale)
        return entry
    }

    function position(bone, target = new Vector3()) {
        const entry = entryOf(bone)
        return entry ? target.setFromMatrixPosition(settle(entry).matrix) : target.set(0, 0, 0)
    }

    function orientation(bone, target = new Quaternion()) {
        const entry = entryOf(bone)
        return entry ? target.copy(settle(entry).turned) : target.identity()
    }

    // Where a bone is and how it lies, all in one (to be read, not written).
    function matrix(bone) {
        return settle(entryOf(bone)).matrix
    }

    function setOrientation(bone, target) {
        orientation(bone.parent, parentRotation).invert()
        bone.quaternion.copy(parentRotation).multiply(target)
    }

    function aimBone(bone, child, targetDirection) {
        position(child, boneAxis).sub(position(bone, boneOrigin)).normalize()
        turn.setFromUnitVectors(boneAxis, aim.copy(targetDirection).normalize())
        turn.multiply(orientation(bone, rotation))
        setOrientation(bone, turn)
    }

    function bendLimb(upper, lower, end, target, bend) {
        position(upper, origin)
        position(lower, joint)
        const first = joint.distanceTo(origin)
        const second = position(end, endpoint).distanceTo(joint)
        direction.copy(target).sub(origin)
        const reach = MathUtils.clamp(direction.length(), Math.abs(first - second) + 0.001, first + second - 0.001)
        direction.normalize()
        const along = (first * first - second * second + reach * reach) / (2 * reach)
        const height = Math.sqrt(Math.max(0, first * first - along * along))
        bendDirection.copy(bend).addScaledVector(direction, -bend.dot(direction)).normalize()
        aimBone(upper, lower, segment.copy(direction).multiplyScalar(along).addScaledVector(bendDirection, height))
        segment.copy(origin).addScaledVector(direction, reach).sub(position(lower, joint))
        aimBone(lower, end, segment)
    }

    return { position, orientation, matrix, setOrientation, aimBone, bendLimb }
}
