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
export function createMuseumAvatarPose(model) {
    const inverseModel = new Matrix4()
    const relative = new Matrix4()
    const origin = new Vector3()
    const joint = new Vector3()
    const endpoint = new Vector3()
    const direction = new Vector3()
    const bendDirection = new Vector3()
    const segment = new Vector3()
    const aim = new Vector3()
    const boneAxis = new Vector3()
    const boneOrigin = new Vector3()
    const scale = new Vector3()
    const rotation = new Quaternion()
    const turn = new Quaternion()
    const parentRotation = new Quaternion()

    function refresh() {
        model.updateWorldMatrix(true, false)
        inverseModel.copy(model.matrixWorld).invert()
    }

    function position(bone, target = new Vector3()) {
        bone.updateWorldMatrix(true, false)
        return target.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inverseModel)
    }

    function orientation(bone, target = new Quaternion()) {
        bone.updateWorldMatrix(true, false)
        relative.multiplyMatrices(inverseModel, bone.matrixWorld).decompose(boneOrigin, target, scale)
        return target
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

    refresh()
    return { refresh, position, orientation, setOrientation, aimBone, bendLimb }
}
