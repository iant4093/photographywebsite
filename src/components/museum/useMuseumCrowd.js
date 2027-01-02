import { useLayoutEffect, useRef } from 'react'
import { useWorldFrame } from './useWorldFrame'

// Instanced things of which only some are drawn, and those further off in a
// plainer version: `near()` gives the meshes with every instance written in
// them, `far()` their plainer counterparts (or nothing: then the near ones do
// for all). One of `places` ({ x, z, rx, rz, under }) may own several
// instances: `owners` lists, for each mesh, whose each instance is (left out:
// one each, in order). `sight` says which places cannot be seen at all
// (MUSEUM_HALL_SIGHT, or an album's). Everything is kept aside once written
// (whenever `made` changes) and shared out anew when a place changes sides.
export function useMuseumCrowd({ near, far = null, places, owners = null, made, reach = Infinity, sight = null }) {
    const state = useRef({ sides: null, sets: [] })
    const wanted = Boolean(places.length) && (Boolean(far) || Boolean(sight))
    useLayoutEffect(() => {
        if (!wanted) return
        const plain = far?.() ?? []
        state.current = { sides: new Int8Array(places.length).fill(-1), sets: near().map((mesh, index) => (mesh ? keep(mesh, plain[index], owners?.[index]) : null)).filter(Boolean) }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- always the same meshes; `made` says when what is in them changes.
    }, [made, wanted])
    useWorldFrame(({ camera }) => {
        if (!wanted || !state.current.sides) return
        const { sides, sets } = state.current
        sight?.look(camera)
        const { x, z } = camera.position
        let changed = false
        for (let place = 0; place < places.length; place += 1) {
            const at = places[place]
            const side = sight?.hides(at) ? 0 : far && Math.hypot(at.x - x, at.z - z) > reach + (sides[place] === 1 ? 1.5 : 0) ? 2 : 1
            if (side !== sides[place]) { sides[place] = side; changed = true }
        }
        if (changed) for (const set of sets) share(set, sides)
    })
}

function keep(mesh, plain, owner) {
    const count = mesh.count
    if (plain) {
        // Sized for everything, and tinted wherever the near one is.
        if (mesh.instanceColor && !plain.instanceColor) plain.setColorAt(0, WHITE)
        mesh.computeBoundingSphere()
        plain.boundingSphere = mesh.boundingSphere
    }
    return { mesh, plain, owner, count, matrices: mesh.instanceMatrix.array.slice(0, count * 16), colours: mesh.instanceColor?.array.slice(0, count * 3) }
}
const WHITE = { toArray: (array, at) => { array[at] = array[at + 1] = array[at + 2] = 1 } }

function share({ mesh, plain, owner, count, matrices, colours }, sides) {
    const drawn = [0, 0]
    for (let index = 0; index < count; index += 1) {
        const side = sides[owner ? owner[index] : index]
        if (!side) continue
        const which = side === 2 && plain ? 1 : 0
        const to = which ? plain : mesh
        to.instanceMatrix.array.set(matrices.subarray(index * 16, index * 16 + 16), drawn[which] * 16)
        if (colours) to.instanceColor.array.set(colours.subarray(index * 3, index * 3 + 3), drawn[which] * 3)
        drawn[which] += 1
    }
    for (const [which, to] of [mesh, plain].entries()) {
        if (!to) continue
        to.count = drawn[which]
        to.visible = drawn[which] > 0
        to.instanceMatrix.needsUpdate = true
        if (to.instanceColor) to.instanceColor.needsUpdate = true
    }
}
