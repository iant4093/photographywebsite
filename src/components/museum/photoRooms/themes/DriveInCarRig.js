import * as THREE from 'three'
import { WHEEL } from './DriveInCarShapes'

// A car's body on its springs, and its wheels: poses the instances of its
// parts in the lot's batches. A parked car sleeps (nothing is written) until
// something rocks it.

// Natural frequency (rad/s) and damping of the body's roll, pitch and heave:
// soft old springs that take a few swings to settle.
const SPRINGS = [[8.2, 0.13], [9.4, 0.15], [11, 0.22]]
const REST = 2e-5
const [ROLL, PITCH, HEAVE] = [0, 1, 2]
export { ROLL, PITCH, HEAVE }

export function createCarRig(base = new THREE.Matrix4()) {
    const parts = { body: [], wheels: [] }
    const at = [0, 0, 0]
    const speed = [0, 0, 0]
    const target = [0, 0, 0]
    const body = base.clone()
    const inverse = new THREE.Matrix4()
    const matrix = new THREE.Matrix4()
    const euler = new THREE.Euler()
    const quaternion = new THREE.Quaternion()
    const position = new THREE.Vector3()
    const one = new THREE.Vector3(1, 1, 1)
    let awake = false
    const rig = {
        base, body, parts,
        // Swings now: radians either way, and metres up.
        at, target,
        // A shove: adds to a swing's speed.
        push(axis, amount) {
            speed[axis] += amount
            awake = true
        },
        wake() { awake = true },
        // How finely it is drawn: 0 close by, then plainer (plainer.js).
        level: 0,
        draw(level) {
            if (level === rig.level) return
            rig.level = level
            for (const { mesh, id } of [...parts.body, ...parts.wheels]) mesh.userData.level?.(id, level)
        },
        show(on) { for (const { mesh, id } of [...parts.body, ...parts.wheels]) mesh.setVisibleAt(id, on) },
        // Moves the springs on; true while the body is still moving.
        step(delta) {
            if (!awake) return false
            let still = true
            const steps = Math.max(1, Math.ceil(delta / 0.012))
            const dt = delta / steps
            for (let axis = 0; axis < 3; axis += 1) {
                const [rate, damping] = SPRINGS[axis]
                for (let index = 0; index < steps; index += 1) {
                    speed[axis] += ((target[axis] - at[axis]) * rate * rate - speed[axis] * 2 * damping * rate) * dt
                    at[axis] += speed[axis] * dt
                }
                if (Math.abs(at[axis] - target[axis]) > REST || Math.abs(speed[axis]) > REST * 6) still = false
            }
            if (still) {
                for (let axis = 0; axis < 3; axis += 1) { at[axis] = target[axis]; speed[axis] = 0 }
                awake = false
            }
            return true
        },
        // The body turns about a line low between the wheels.
        poseBody() {
            matrix.compose(position.set(0, 0.32 + at[HEAVE], 0), quaternion.setFromEuler(euler.set(at[PITCH], 0, at[ROLL])), one)
            body.multiplyMatrices(base, matrix).multiply(inverse.makeTranslation(0, -0.32, 0))
            for (const { mesh, id } of parts.body) mesh.setMatrixAt(id, body)
        },
        // Wheels: how far they have rolled (m), and the front pair's steering angle.
        poseWheels(rolled = 0, steer = 0) {
            for (const { mesh, id, side, front } of parts.wheels) {
                // The near side's wheel is the same one turned round, so it rolls the other way.
                euler.set(-side * rolled / 0.385, (front ? steer : 0) + (side < 0 ? Math.PI : 0), 0, 'YXZ')
                matrix.compose(position.set(side * WHEEL.x, WHEEL.y, front ? WHEEL.front : WHEEL.rear), quaternion.setFromEuler(euler), one)
                euler.order = 'XYZ'
                mesh.setMatrixAt(id, matrix.premultiply(base))
            }
        },
    }
    return rig
}
