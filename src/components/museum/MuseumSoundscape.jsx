import { useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import { setMuseumBed, setMuseumListener, setMuseumSoundLevel } from './museumSound'
import { useMuseumSoundEmitter } from './useMuseumSoundEmitter'

// The background sound of whichever world is being walked (`kind`: gallery,
// wing or a photo theme; null for silence). The audio context unlocks on the
// visitor's first key or tap, so this keeps asking until it can start.
export function MuseumSoundscape({ kind, level }) {
    useEffect(() => { setMuseumSoundLevel(level) }, [level])
    useEffect(() => {
        let timer = 0
        const attempt = () => {
            if (!setMuseumBed(kind)) timer = window.setTimeout(attempt, 700)
        }
        attempt()
        return () => window.clearTimeout(timer)
    }, [kind])
    useEffect(() => () => { setMuseumBed(null) }, [])
    useFrame(({ camera }) => setMuseumListener(camera))
    return null
}

// A loop at a place (a campfire, a stream), while `active`.
export function MuseumSoundEmitter({ kind, position, reach, active }) {
    useMuseumSoundEmitter(kind, position, { reach, active })
    return null
}
