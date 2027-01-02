import { createContext, useContext, useLayoutEffect, useState } from 'react'
import { useFrame } from '@react-three/fiber'

// The world something stands in: `left` while nobody can see it, because the
// visitor is in another one (the gallery from inside an album, both from a photo room).
export const MuseumWorld = createContext(null)

// One inside another: a room of the gallery, left while its curtain is closed.
export function useInnerWorld(shown) {
    const outer = useContext(MuseumWorld)
    const [world] = useState(() => ({ shown, outer, get left() { return !this.shown || Boolean(this.outer?.left) } }))
    useLayoutEffect(() => { Object.assign(world, { shown, outer }) }, [outer, shown, world])
    return world
}

// Fiber's useFrame for what only shows: rests while its world is left. Not for
// what has to go on unseen (clocks, curtains falling shut, sounds).
export function useWorldFrame(callback) {
    const world = useContext(MuseumWorld)
    useFrame((state, delta) => { if (!world?.left) callback(state, delta) })
}
