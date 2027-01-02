import { useRef } from 'react'
import { museumDuskReach } from '../../utils/museumHallReach'
import { useWorldFrame } from './useWorldFrame'
import { updateVisibleGroupMatrices } from './visibleGroupMatrices'

// Children drawn only while the camera is between `from` and `to` metres of a
// place in the hall, looked at along the floor, and (`half` its length) not yet
// lost in the dusk at the end of it. (They start out shown, so that whatever
// they need is on the card before the start screen goes: warmMuseumView.)
export default function MuseumWithinReach({ x, z, from = 0, to = Infinity, half = 8.3, children }) {
    const group = useRef(null)
    useWorldFrame(({ camera }) => {
        const away = Math.hypot(camera.position.x - x, camera.position.z - z)
        // (A metre's slack: standing on the line does not make it flicker.)
        const slack = group.current.visible ? 1 : 0
        const { along, reach } = museumDuskReach(camera)
        group.current.visible = away >= from - slack && away < to + slack && Math.abs(z - along) - half <= reach
    })
    return <group ref={group} updateMatrixWorld={updateVisibleGroupMatrices}>{children}</group>
}
