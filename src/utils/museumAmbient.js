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

// Leaves flutter in the building's gentle air movement. The blade's local z
// runs from its stem (0) to its tip (1), so a squared weight keeps every
// root attached to its petiole. Each leaf instance gets its own phase from
// its world position: no per-instance attributes, CPU work or matrix updates.
export const MUSEUM_LEAF_SWAY = Object.freeze({ lift: 0.04, side: 0.025 })

// Three calls onBeforeCompile(shader, renderer): take no optional arguments.
export function applyMuseumLeafSway(shader) {
    shader.uniforms.museumAmbientTime = MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime
    shader.vertexShader = `uniform float museumAmbientTime;\n${shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
            float swayPhase = dot(instanceMatrix[3].xz, vec2(1.7, 2.3)) + instanceMatrix[3].y * 3.1;
            float swayTip = transformed.z * transformed.z;
            float swayTime = museumAmbientTime;
            transformed.y += (sin(swayTime * 1.1 + swayPhase) * 0.6 + sin(swayTime * 2.3 + swayPhase * 1.7) * 0.4)
                * swayTip * ${MUSEUM_LEAF_SWAY.lift.toFixed(3)};
            transformed.x += cos(swayTime * 0.9 + swayPhase) * swayTip * ${MUSEUM_LEAF_SWAY.side.toFixed(3)};
        #endif`)}`
}
