import * as THREE from 'three'

// The light a photo throws into its room: its own hue, and as much of it as
// there is in the picture. A night scene leaves the floor nearly dark; a
// snowfield lights it, but never past `most`, so the floor is not what is looked at.
export function lightOfPhoto(material, tint, most = 0.3) {
    if (!tint) { material.opacity = 0; return }
    const strongest = Math.max(tint.r, tint.g, tint.b)
    material.color.copy(tint).multiplyScalar(1 / Math.max(0.0001, strongest))
    material.opacity = most * photoLight(tint)
}

// How light an ordinary photo is (a middling grey-brown), as photoLight has it.
export const ORDINARY_LIGHT = 0.5

// How light a photo is, 0 to 1, as the eye has it (its average colour is linear).
export const photoLight = tint => THREE.MathUtils.clamp((0.2126 * tint.r + 0.7152 * tint.g + 0.0722 * tint.b) ** 0.45, 0.06, 1)
