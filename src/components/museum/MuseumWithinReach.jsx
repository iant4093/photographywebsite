import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { museumDuskReach } from '../../utils/museumHallReach'

// Children drawn only while the camera is between `from` and `to` metres of a
// place in the hall, looked at along the floor, and (`half` its length) not yet
// lost in the dusk at the end of it. Everything is drawn once soon after it
// arrives, one place a frame, so that its pictures and buffers are on the card
// long before anyone comes within reach.
let turns = 0
export default function MuseumWithinReach({ x, z, from = 0, to = Infinity, half = 8.3, children }) {
    const group = useRef(null)
    const wait = useRef(null)
    useFrame(({ camera }) => {
        const away = Math.hypot(camera.position.x - x, camera.position.z - z)
        const shown = group.current.visible
        // (A metre's slack: standing on the line does not make it flicker.)
        const { along, reach } = museumDuskReach(camera)
        const wanted = away >= from - (shown ? 1 : 0) && away < to + (shown ? 1 : 0) && Math.abs(z - along) - half <= reach
        if (wait.current === null) {
            turns = (turns + 1) % 240
            wait.current = 20 + turns
        }
        if (wait.current >= 0) wait.current -= 1
        group.current.visible = wanted || (wait.current === 0 && from === 0)
    })
    return <group ref={group}>{children}</group>
}
