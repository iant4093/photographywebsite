import * as THREE from 'three'

// One clock for every ambient shader (dust, skylight shafts, plant leaves).
// Materials share these uniform objects by reference, so advancing the clock
// is a single number write per frame: no React state, allocations or uniform
// uploads beyond the programs that are actually drawn. The museum only draws
// continuously while the visitor is exploring, so the clock costs nothing
// while the scene is idle and simply resumes from where it stopped.
export const MUSEUM_AMBIENT_UNIFORMS = {
    museumAmbientTime: { value: 0 },
    // 0 under reduced motion and on touch devices: shaders hold every
    // ambient element still and hide the purely decorative motes.
    museumAmbientMotion: { value: 1 },
    // The visitor (x, y, z) and how briskly they are moving (w, 0-1): plant
    // leaves within reach rustle as someone brushes past.
    museumVisitor: { value: new THREE.Vector4(0, -100, 0, 0) },
}

// Follows the camera; a brisk walk past a plant shakes its leaves.
export function trackMuseumVisitor(position, delta, uniforms = MUSEUM_AMBIENT_UNIFORMS) {
    const visitor = uniforms.museumVisitor.value
    if (!(delta > 0)) return
    const speed = Math.hypot(position.x - visitor.x, position.z - visitor.z) / delta
    const target = Math.min(1, speed / 2.2) * (speed < 12 ? 1 : 0)
    visitor.w += (target - visitor.w) * Math.min(1, delta * (target > visitor.w ? 6 : 1.6))
    visitor.set(position.x, position.y, position.z, visitor.w)
}

export const MUSEUM_AMBIENT_MAX_STEP = 0.05
// Wrap so long sessions never lose float precision and make sin(time)
// visibly stepped. The hourly wrap is a one-frame phase change of motions
// that are a few centimetres at most.
export const MUSEUM_AMBIENT_CYCLE = 3600

export function advanceMuseumAmbient(delta, motionSuppressed, uniforms = MUSEUM_AMBIENT_UNIFORMS) {
    uniforms.museumAmbientMotion.value = motionSuppressed ? 0 : 1
    if (motionSuppressed || !(delta > 0)) return uniforms.museumAmbientTime.value
    const step = Math.min(delta, MUSEUM_AMBIENT_MAX_STEP)
    uniforms.museumAmbientTime.value = (uniforms.museumAmbientTime.value + step) % MUSEUM_AMBIENT_CYCLE
    return uniforms.museumAmbientTime.value
}
