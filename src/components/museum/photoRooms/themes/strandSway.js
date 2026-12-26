// How a string of lights or flags swings: the whole of it on its two ends, each
// thing on it on its own short thread, and cloth rippling down its length.
// (Wants ROOM_GUST before it.) `swing`: how far below the line between the ends,
// its own beat, which way is across; `hang`: how far below the string, its own beat, 1 for cloth.
export const STRAND_SWAY = /* glsl */`
attribute vec4 swing; attribute vec3 hang;
uniform float time; uniform float wind;
vec3 swayed(vec3 p) {
    float gust = 0.16 + 0.95 * roomGust(p.xz, museumAmbientTime);
    float angle = wind * gust * (0.2 + 0.24 * sin(time * 1.55 + swing.y) + 0.07 * sin(time * 3.7 + swing.y * 2.3 + swing.x * 6.0));
    p.xz += swing.zw * sin(angle) * swing.x;
    p.y += (1.0 - cos(angle)) * swing.x;
    float own = angle * 0.8 + wind * gust * (0.3 * sin(time * 3.1 + hang.y) + 0.14 * sin(time * 5.3 + hang.y * 1.7));
    // Cloth ripples down its length.
    own += hang.z * wind * (0.3 * gust + (0.16 + 0.3 * gust) * sin(time * 6.5 + hang.y - hang.x * 9.0));
    p.xz += swing.zw * sin(own) * hang.x;
    p.y += (1.0 - cos(own)) * hang.x;
    return p;
}
`
