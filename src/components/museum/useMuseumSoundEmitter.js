import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { createMuseumEmitter } from './museumSound'

// A loop that lives at `position` (a campfire, a stream) while `active`.
export function useMuseumSoundEmitter(kind, position, { reach = 10, active = true } = {}) {
    const emitter = useRef(null)
    const [x, y, z] = position
    useEffect(() => {
        if (!active) return undefined
        const next = createMuseumEmitter(kind, [x, y, z], reach)
        emitter.current = next
        return () => {
            next.stop()
            if (emitter.current === next) emitter.current = null
        }
    }, [active, kind, x, y, z, reach])
    const tick = useRef(0)
    useFrame(() => {
        tick.current = (tick.current + 1) % 6
        if (!tick.current) emitter.current?.update()
    })
}
