import { MathUtils, Quaternion, Vector3 } from 'three'
import { museumEmoteReach } from '../../utils/museumEmotes'

function tangent(a, b) {
    return a * b > 0 ? (2 * a * b) / (a + b) : 0
}

// Carry velocity through each sample while keeping the result inside the
// captured range. This keeps elbows and feet from overshooting their marks.
export function museumEmoteFrame(frames, frame, loop = false) {
    const index = Math.floor(frame)
    const getFrame = step => {
        const at = loop ? MathUtils.euclideanModulo(step, frames.length) : MathUtils.clamp(step, 0, frames.length - 1)
        return frames[at]
    }
    const previous = getFrame(index - 1)
    const left = getFrame(index)
    const right = getFrame(index + 1)
    const next = getFrame(index + 2)
    const t = frame - index
    return channel => {
        const difference = right[channel] - left[channel]
        const from = tangent(left[channel] - previous[channel], difference)
        const to = tangent(difference, next[channel] - right[channel])
        return left[channel] + t * (from + t * (3 * difference - 2 * from - to + t * (from + to - 2 * difference)))
    }
}

const rotationCurves = new WeakMap()

function quaternionLog(rotation) {
    const axis = new Vector3(rotation.x, rotation.y, rotation.z)
    const sine = axis.length()
    return sine ? axis.multiplyScalar(Math.atan2(sine, rotation.w) / sine) : axis
}

// Spherical cubic interpolation preserves angular velocity between mocap
// samples. Align the quaternion signs first so a full turn stays continuous.
export function museumCaptureRotation(samples, frame, rotation, tangentRotation) {
    if (!rotationCurves.has(samples)) {
        const keys = samples.map(sample => new Quaternion().fromArray(sample).normalize())
        for (let index = 1; index < keys.length; index++) {
            const q = keys[index]
            if (keys[index - 1].dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w)
        }
        const tangents = keys.map((key, index) => {
            if (index === 0 || index === keys.length - 1) return key
            const inverse = key.clone().conjugate()
            const axis = quaternionLog(inverse.clone().multiply(keys[index - 1]))
                .add(quaternionLog(inverse.multiply(keys[index + 1]))).multiplyScalar(-.25)
            const angle = axis.length()
            return angle ? key.clone().multiply(new Quaternion().setFromAxisAngle(axis.divideScalar(angle), 2 * angle)) : key
        })
        rotationCurves.set(samples, { keys, tangents })
    }
    const { keys, tangents } = rotationCurves.get(samples)
    const cursor = MathUtils.clamp(frame, 0, keys.length - 1)
    const before = Math.floor(cursor)
    const after = Math.min(before + 1, keys.length - 1)
    const t = cursor - before
    return rotation.copy(keys[before]).slerp(keys[after], t)
        .slerp(tangentRotation.copy(tangents[before]).slerp(tangents[after], t), 2 * t * (1 - t))
}

const BLEND_SECONDS = .28
const FOLLOW_THROUGH_SECONDS = .055
const FLOOR_POSES = new Set(['backflip', 'worm'])

export function museumEmoteOnFloor(emote) {
    return FLOOR_POSES.has(emote?.id)
}

// Whether `last` ({ emote, seconds }) stopped before it had come back to rest.
export function museumEmoteCutShort(last, action) {
    if (last.emote === action?.emote && action.seconds >= last.seconds - .05) return false
    return !last.emote.duration || last.seconds < last.emote.duration - .12
}

export function createMuseumEmoteBlend(bones) {
    const joints = Object.entries(bones)
        .filter(([name]) => /^(Spine|Neck|Head|LeftShoulder|RightShoulder|LeftArm|RightArm|LeftForeArm|RightForeArm|LeftHand|RightHand)/.test(name))
        .map(([, bone]) => ({ bone, base: new Quaternion(), rendered: new Quaternion(), outgoing: new Quaternion(),
            motion: new Quaternion(), releaseMotion: new Quaternion(), continuation: 0 }))
    const extra = new Quaternion()
    const movingPose = new Quaternion()
    let previous = null
    let release = null
    let elapsed = 0
    let applied = false
    let sampleTime = 0

    return {
        get footprint() {
            const active = previous?.emote
            return release && museumEmoteReach(release) >= museumEmoteReach(active) ? release : active ?? null
        },
        get releasing() { return release },
        get releaseWeight() { return release ? 1 - MathUtils.smootherstep(elapsed, 0, BLEND_SECONDS) : 0 },
        clear() {
            if (!applied) return
            for (const { bone, base } of joints) bone.quaternion.copy(base)
            applied = false
        },
        update(action, delta, safe) {
            const interrupted = previous && (previous.emote !== action?.emote || previous.seconds > action.seconds + .05)
            if (!safe || FLOOR_POSES.has(previous?.emote.id) || FLOOR_POSES.has(action?.emote.id)) release = null
            else if (interrupted) {
                release = previous.emote
                elapsed = 0
                for (const joint of joints) {
                    joint.outgoing.copy(joint.rendered)
                    joint.releaseMotion.copy(joint.motion)
                    const angle = 2 * Math.acos(MathUtils.clamp(Math.abs(joint.releaseMotion.w), 0, 1))
                    joint.continuation = sampleTime > .001 && angle > .0001
                        ? Math.min(.082 / angle, .62 * FOLLOW_THROUGH_SECONDS / sampleTime) : 0
                }
            }
            if (release) {
                const weight = 1 - MathUtils.smootherstep(elapsed, 0, BLEND_SECONDS)
                if (weight <= 0) release = null
                else {
                    for (const { bone, base, outgoing, releaseMotion, continuation } of joints) {
                        base.copy(bone.quaternion)
                        // Preserve a small amount of the measured rotation on
                        // release, then blend it out with the old pose.
                        extra.identity().slerp(releaseMotion, continuation * Math.min(elapsed / FOLLOW_THROUGH_SECONDS, 1))
                        bone.quaternion.slerp(movingPose.copy(outgoing).multiply(extra), weight)
                    }
                    applied = true
                }
                elapsed += delta
            }
            const sampleDelta = action && previous?.emote === action.emote ? action.seconds - previous.seconds : 0
            sampleTime = sampleDelta > 0 && sampleDelta <= .085 ? sampleDelta : 0
            if (action || release) for (const joint of joints) {
                if (sampleTime > 0) joint.motion.copy(joint.rendered).conjugate().multiply(joint.bone.quaternion).normalize()
                else joint.motion.identity()
                joint.rendered.copy(joint.bone.quaternion)
            }
            previous = action
        },
    }
}
