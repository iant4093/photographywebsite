import { useLayoutEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import { museumDuskReach } from '../../utils/museumHallReach'

// Instances put in order down the hall, front first, so that those lost in the
// dusk at the far end are the last ones and need only not be counted.
export function museumFrontFirst(mesh) {
    const count = mesh.count
    const matrices = mesh.instanceMatrix.array.slice()
    const colours = mesh.instanceColor?.array.slice()
    const order = Array.from({ length: count }, (_, index) => index).sort((a, b) => matrices[b * 16 + 14] - matrices[a * 16 + 14] || a - b)
    order.forEach((from, to) => {
        mesh.instanceMatrix.array.set(matrices.subarray(from * 16, from * 16 + 16), to * 16)
        if (colours) mesh.instanceColor.array.set(colours.subarray(from * 3, from * 3 + 3), to * 3)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (colours) mesh.instanceColor.needsUpdate = true
    return Float32Array.from(order, from => matrices[from * 16 + 14])
}

const settle = (meshes) => { for (const mesh of meshes) if (mesh) mesh.userData.down = museumFrontFirst(mesh) }
function trim(meshes, last) {
    for (const mesh of meshes) {
        const down = mesh?.userData.down
        if (!down) continue
        let count = down.length
        while (count > 1 && down[count - 1] < last) count -= 1
        mesh.count = count
    }
}

// `meshes()`: the instanced meshes, whose places never change until `made`
// (whatever they are made from) does. Only for the hall, when `hall`.
export function useMuseumTail(meshes, made, hall) {
    useLayoutEffect(() => {
        if (!hall) return
        settle(meshes())
        // eslint-disable-next-line react-hooks/exhaustive-deps -- always the same meshes; `made` says when their places change.
    }, [hall, made])
    useFrame(({ camera }) => {
        if (!hall) return
        const world = camera.matrixWorld.elements
        const { along, reach } = museumDuskReach(camera)
        // Looking back up the hall the far end is behind you, and the frustum's affair.
        trim(meshes(), world[10] > 0 ? along - reach - 2 : -Infinity)
    })
}
