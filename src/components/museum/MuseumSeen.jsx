import { useRef } from 'react'
import { useWorldFrame } from './useWorldFrame'
import { updateVisibleGroupMatrices } from './visibleGroupMatrices'

// Part of an album's room, drawn while anything of its `boxes` (each: left,
// right, lowest edge, nearest and farthest z; none: its floor) can be seen
// from where the visitor is (createMuseumWingSight), in any of the rooms `bays`.
export default function MuseumSeen({ sight, bays, boxes = null, children }) {
    const group = useRef(null)
    useWorldFrame(({ camera }) => {
        sight.look(camera)
        group.current.visible = bays.some(bay => (boxes ? boxes.some(box => sight.sees(bay, ...box)) : sight.reaches(bay)))
    })
    return <group ref={group} updateMatrixWorld={updateVisibleGroupMatrices}>{children}</group>
}
