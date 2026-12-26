import { useMemo } from 'react'
import { noPhoto } from './snowDrifts'
import { photoLight } from './roomPhotoLight'

// The light a photograph throws on the snow or the leaves before it: its own
// hue, and as much of it as there is in the picture, whatever its shape.
const MOST = 1.3
export function setPhotoWash(wash, photo, { position: [x, , z], width, height }) {
    wash.frame.value.set(x, z, width / 2, 2.2 + height * 0.55)
    const { tint } = photo ?? {}
    if (!tint) wash.light.value.setRGB(0, 0, 0)
    else wash.light.value.copy(tint).multiplyScalar(MOST * photoLight(tint) / Math.max(0.0001, tint.r, tint.g, tint.b))
    return wash
}
export function usePhotoWash(photo, screen) {
    const wash = useMemo(() => noPhoto(), [])
    useMemo(() => { if (screen) setPhotoWash(wash, photo, screen) }, [wash, photo, screen])
    return wash
}
