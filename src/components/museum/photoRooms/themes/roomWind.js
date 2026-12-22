import { MUSEUM_AMBIENT_UNIFORMS } from '../../../../utils/museumAmbient'

// One wind for a whole outdoor room: a gust is a broad front that crosses it,
// and everything it passes obeys it in turn: trees (treeCards' treeMaterial
// leans by the same swell), grass and leaves (forestFoliage), strung lights,
// snow shaken off boughs, spindrift. 0 is still, 1 the height of a gust.
const swell = (x, z, t) => 0.5 + 0.5 * Math.sin(t * 0.42 + x * 0.09 + z * 0.06) * Math.sin(t * 0.23 + x * 0.05 - z * 0.08)
export const roomGust = (x, z, t = MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime.value) => {
    const s = Math.min(1, Math.max(0, (swell(x, z, t) - 0.35) / 0.6))
    return s * s * (3 - 2 * s)
}
export const ROOM_GUST = /* glsl */`
uniform float museumAmbientTime;
float roomGust(vec2 at, float t) {
    return smoothstep(0.35, 0.95, 0.5 + 0.5 * sin(t * 0.42 + at.x * 0.09 + at.y * 0.06) * sin(t * 0.23 + at.x * 0.05 - at.y * 0.08));
}`
export const roomWindUniform = MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime
