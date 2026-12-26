// When something may hold up a frame without anybody noticing: once the view has
// been still for `still` seconds, and not within `apart` seconds of the last time.
export function createMuseumQuietMoments({ still = 0.3, apart = 0.1 } = {}) {
    let seenAt = -Infinity
    let movedAt = -Infinity
    let drewAt = -Infinity
    const last = { x: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 0 }

    // (Not its height: somebody standing still breathes.)
    function look(now, { position, quaternion }) {
        if (now === seenAt) return
        const moved = Math.hypot(position.x - last.x, position.z - last.z) > 0.002
            || Math.abs(quaternion.x * last.qx + quaternion.y * last.qy + quaternion.z * last.qz + quaternion.w * last.qw) < 1 - 1e-7
        // Not looked at for a while: nobody knows what went on since.
        if (moved || now - seenAt > 0.25) movedAt = now
        seenAt = now
        last.x = position.x
        last.z = position.z
        last.qx = quaternion.x
        last.qy = quaternion.y
        last.qz = quaternion.z
        last.qw = quaternion.w
    }

    return {
        // `overdue`: do not wait for the view any longer, only for the last draw.
        may(now, camera, overdue = false) {
            look(now, camera)
            return now - drewAt >= apart && (overdue || now - movedAt >= still)
        },
        drew(now) {
            drewAt = now
        },
    }
}

// Which lights there are, as a number. Shaders are got ready for one room's, and
// whoever waits for a quiet moment may have been taken into another by then,
// where they would be drawn for lamps that are not there.
export function museumLightsOf(scene) {
    let sum = 0
    scene.traverse(object => { if (object.isLight) sum = (sum * 31 + object.id) % 1000000007 })
    return sum
}
