import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seeded } from '../kit'

// A broadleaf in winter: bare limbs forking into fine twigs, dark below and
// white along the top of each. A unit tree, as treeCards' are (about 1.4 tall),
// wearing the bark along the foot of the same leaf picture, so it takes their
// place in the same batch.
const UP = new THREE.Vector3(0, 1, 0)
const BARK = 0.08

export function bareTree(seed, { near = true } = {}) {
    const random = seeded(seed)
    const parts = []
    const turn = new THREE.Quaternion()
    const limb = (from, way, length, thick, thin, sides) => {
        const geometry = new THREE.CylinderGeometry(thin, thick, length, sides, 1, true).translate(0, length / 2, 0).applyQuaternion(turn.setFromUnitVectors(UP, way)).translate(from.x, from.y, from.z)
        const [normal, uv] = [geometry.getAttribute('normal'), geometry.getAttribute('uv')]
        const colours = new Float32Array(normal.count * 3)
        // Snow only stays on what is near enough level.
        const level = 1 - Math.abs(way.y) ** 3
        for (let index = 0; index < normal.count; index += 1) {
            uv.setXY(index, uv.getX(index) * 2, 0.01 + uv.getY(index) * (BARK - 0.02))
            const lying = THREE.MathUtils.smoothstep(normal.getY(index), -0.05, 0.4) * level
            const frost = thick < 0.008 ? 0.5 : 0
            const tone = THREE.MathUtils.lerp(0.26 + frost * 0.5, 1.5, Math.max(lying, frost * 0.55))
            colours.set([tone * 0.97, tone, tone * 1.04], index * 3)
        }
        geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        parts.push(geometry.toNonIndexed())
        geometry.dispose()
    }
    const forks = near ? [5, 4, 4, 3] : [4, 3, 3]
    const grow = (from, way, length, thick, depth) => {
        const end = depth === forks.length
        limb(from, way, length, thick, end ? thick * 0.3 : thick * 0.66, depth < 2 ? (near ? 6 : 4) : 3)
        if (end) return
        const side = new THREE.Vector3(way.z, 0.13, -way.x).cross(way).normalize()
        const spin = random() * 6
        for (let fork = 0; fork < forks[depth]; fork += 1) {
            const along = depth ? 0.42 + 0.58 * (fork + 0.6 * random()) / forks[depth] : 0.66 + 0.34 * fork / forks[depth]
            const lean = depth ? 0.55 + random() * 0.45 : 0.5 + random() * 0.4
            const next = side.clone().applyAxisAngle(way, spin + fork * 2.4).multiplyScalar(Math.sin(lean)).addScaledVector(way, Math.cos(lean))
            // Reaching for the light.
            next.y += 0.16
            next.normalize()
            grow(from.clone().addScaledVector(way, length * Math.min(1, along)), next, length * (depth ? 0.62 : 0.78) * (0.8 + random() * 0.4), thick * (depth ? 0.55 : 0.6), depth + 1)
        }
    }
    grow(new THREE.Vector3(0, -0.02, 0), new THREE.Vector3(0.04, 1, 0.02).normalize(), 0.55, 0.045, 0)
    const merged = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    return merged
}
