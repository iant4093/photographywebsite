import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GLSL_NOISE, paintedTexture, seeded } from '../kit'

// The Observation Deck's readouts and what shows through its windows (see
// StarshipTheme): crew station screens, the holograms over them and on the
// holotable, the desks' keys, asteroids, the ringed planet and passing traffic.

const TOOLS = /* glsl */`
${GLSL_NOISE}
// (Its softness is capped, so a jump in d never smears a line across the picture.)
float ln(float d, float w) { float e = min(fwidth(d), 0.05 + w) + 1e-5; return 1.0 - smoothstep(w, w + e * 1.4, abs(d)); }
// Letters: a few strokes in a cell, a row of them to a line.
float glyphs(vec2 p, float seed) {
    vec2 c = floor(p); vec2 s = floor(fract(p) * vec2(4.0, 6.0));
    float on = step(0.4, kitHash(vec3(s + 0.5, kitHash(vec3(c, seed)) * 31.0)));
    float soft = 1.0 - smoothstep(0.25, 0.6, fwidth(p.x) * 2.0);
    return mix(0.42, on, soft) * step(s.x, 2.5) * step(0.5, s.y);
}
vec2 turn(vec2 p, float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)) * p; }
float arc(vec2 q, float r, float w, float from, float to) { float a = mod(atan(q.y, q.x) - from, 6.28318); return ln(length(q) - r, w) * step(a, to); }
`

// The eight station screens, 1.84 x 0.64 m, each with a job of its own:
// plot, reactor, signals, sensors, decks, spectrum, orbit and power. A title
// and a column of figures run beside every one. A scan from a desk (`scan`
// seconds since, from `origin`) sweeps across them all.
export const STATION_SCREEN = /* glsl */`uniform float time; uniform float scan; uniform vec3 origin;
varying vec2 vUv; varying vec3 vWorld; varying float vSeed;
${TOOLS}
void main() {
    float mode = floor((vSeed - 2.0) / 5.0 + 0.5);
    vec3 ink = vec3(0.2, 0.82, 1.0); vec3 warm = vec3(1.0, 0.58, 0.2); vec3 rose = vec3(1.0, 0.3, 0.5);
    vec2 p = vec2(vUv.x * 2.875, vUv.y);
    float t = time + vSeed * 3.1;
    vec3 c = vec3(0.002, 0.012, 0.022) + vec3(0.0, 0.01, 0.016) * (ln(fract(p.x * 10.0) - 0.5, 0.02) + ln(fract(p.y * 10.0) - 0.5, 0.02));
    // The picture's own frame: 0.06..2.16 wide, 0.07..0.83 tall.
    vec2 m = p - vec2(1.11, 0.45);
    float inside = step(abs(m.x), 1.05) * step(abs(m.y), 0.38);
    vec3 pic = vec3(0.0);
    if (mode < 0.5) {
        // Plot: this ship in the middle, the stars going by, contacts with their headings, the course laid in.
        vec2 star = vec2(p.x * 9.0, p.y * 9.0 + t * 0.5);
        pic += vec3(0.5, 0.7, 0.9) * step(0.93, kitHash(vec3(floor(star), 1.0))) * smoothstep(0.12, 0.0, length(fract(star) - 0.5)) * 0.8;
        for (int i = 1; i < 4; i++) pic += ink * 0.35 * ln(length(m * vec2(0.8, 1.0)) - float(i) * 0.19, 0.0012);
        pic += ink * ln(abs(m.x) + m.y * 0.55 - 0.012, 0.007) * step(abs(m.y + 0.01), 0.055);
        float course = 0.22 * sin(m.y * 5.0 + 0.4);
        pic += warm * ln(m.x - course * step(0.0, m.y), 0.0025) * step(0.05, m.y) * step(0.35, fract(m.y * 22.0 - t * 0.9)) * 1.2;
        for (int i = 0; i < 7; i++) {
            float k = float(i);
            vec2 way = turn(vec2(0.05, 0.0), kitHash(vec3(k, 1.0, 9.0)) * 6.28);
            vec2 at = vec2(kitHash(vec3(k, 2.0, 9.0)) - 0.5, kitHash(vec3(k, 3.0, 9.0)) - 0.5) * vec2(2.0, 0.7) + way * 1.4 * sin(t * 0.09 + k);
            vec2 q = m - at;
            vec3 tone = k > 4.5 ? warm : ink;
            pic += tone * (ln(max(abs(q.x), abs(q.y)) - 0.018, 0.002) + ln(dot(q, vec2(-way.y, way.x)) * 20.0, 0.03) * step(0.0, dot(q, way)) * step(length(q), 0.09));
            pic += tone * glyphs((q - vec2(0.03, 0.012)) * vec2(40.0, 26.0), k) * step(0.03, q.x) * step(q.x, 0.13) * step(0.012, q.y) * step(q.y, 0.05) * 0.8;
        }
    } else if (mode < 1.5) {
        // Reactor: the core breathing in its containment, field coils firing round it, rods either side.
        vec2 q = m + vec2(0.42, 0.0);
        float r = length(q); float a = atan(q.y, q.x);
        float pulse = 0.5 + 0.5 * sin(t * 2.4);
        float swirl = kitNoise(vec3(cos(a) * 2.2, sin(a) * 2.2, r * 14.0 - t * 1.5));
        pic += mix(warm, vec3(1.0, 0.95, 0.8), smoothstep(0.12, 0.0, r)) * smoothstep(0.17 + 0.02 * pulse, 0.0, r) * (0.7 + 0.9 * swirl);
        float coil = floor(a / 0.5236 + 6.0);
        pic += ink * ln(r - 0.27, 0.035) * step(0.12, fract(a / 0.5236)) * (0.16 + 0.95 * pow(max(0.0, 1.0 - mod(coil - t * 5.0, 12.0) / 5.0), 2.0));
        pic += ink * (ln(r - 0.335, 0.002) + ln(r - 0.2, 0.002)) * 0.7 + warm * arc(turn(q, t * 0.4), 0.355, 0.007, 0.0, 1.3);
        float rod = floor((m.x - 0.08) / 0.085);
        float depth = 0.25 + 0.5 * kitNoise(vec3(rod * 3.0, t * 0.35, 1.0));
        float inRod = step(0.0, rod) * step(rod, 10.0) * step(0.25, fract((m.x - 0.08) / 0.085));
        float y = (m.y + 0.34) / 0.68;
        pic += inRod * step(0.0, y) * step(y, 1.0) * (ink * 0.1 + mix(ink, warm, smoothstep(0.55, 0.75, depth)) * step(y, depth) * (0.45 + 0.4 * step(0.4, fract(y * 24.0))) + vec3(1.0) * ln(y - depth, 0.008));
    } else if (mode < 2.5) {
        // Signals: four channels, each its own kind of wave, drawn by a pen running across.
        float lane = floor((m.y + 0.38) / 0.19);
        float pen = fract(t * 0.16 + lane * 0.13);
        float x = (m.x + 1.05) / 2.1;
        float age = fract(pen - x);
        float w = lane < 0.5 ? sin(x * 44.0 + floor(t * 0.16) * 2.0) * 0.6 + 0.3 * sin(x * 97.0) : lane < 1.5 ? pow(max(0.0, sin(x * 30.0)), 12.0) * 1.5 - 0.35 - 0.6 * pow(max(0.0, sin(x * 30.0 - 0.5)), 20.0)
            : lane < 2.5 ? (kitNoise(vec3(x * 70.0, floor(t * 0.16), 3.0)) - 0.5) * 2.0 * (0.3 + kitNoise(vec3(x * 6.0, 2.0, 2.0))) : sign(sin(x * 34.0 + 2.0 * sin(x * 9.0))) * 0.55;
        float d = m.y + 0.38 - (lane + 0.5) * 0.19 - w * 0.075;
        vec3 tone = lane < 0.5 ? ink : lane < 1.5 ? vec3(0.3, 1.0, 0.6) : lane < 2.5 ? warm : rose;
        pic += tone * (ln(d, 0.0035) + 0.3 * smoothstep(0.03, 0.0, abs(d))) * exp(-age * 1.9) * 1.3 + tone * smoothstep(0.012, 0.0, abs(x - pen)) * 0.5;
        pic += ink * 0.2 * ln(fract((m.y + 0.38) / 0.19), 0.02);
    } else if (mode < 3.5) {
        // Sensors: a sweep, what it finds, and a close look at the nearest rock turning.
        vec2 q = m + vec2(0.6, 0.0);
        float r = length(q); float behind = mod(t * 1.3 - atan(q.y, q.x), 6.28318); float disc = step(r, 0.36);
        pic += ink * disc * (0.05 + 0.5 * exp(-behind * 2.4) + exp(-behind * 70.0) + 0.3 * (ln(r - 0.12, 0.0015) + ln(r - 0.24, 0.0015) + ln(q.x, 0.0012) + ln(q.y, 0.0012))) + ink * ln(r - 0.36, 0.004);
        for (int i = 0; i < 6; i++) {
            float k = float(i); float ba = kitHash(vec3(k, vSeed, 1.0)) * 6.28 + t * 0.02;
            vec2 b = vec2(cos(ba), sin(ba)) * (0.07 + 0.26 * kitHash(vec3(k, vSeed, 2.0)));
            pic += warm * smoothstep(0.016, 0.007, length(q - b)) * exp(-mod(t * 1.3 - atan(b.y, b.x), 6.28318) * 0.7) * 1.6;
        }
        vec2 s = m - vec2(0.42, 0.02);
        float sr = length(s);
        float edge = 0.2 + 0.05 * kitNoise(vec3(turn(s / (sr + 1e-4), t * 0.35) * 1.6, 2.0)) + 0.03 * kitNoise(vec3(turn(s / (sr + 1e-4), t * 0.35) * 4.0, 4.0));
        float z = sqrt(max(0.0, 1.0 - sr * sr / (edge * edge)));
        vec3 g = vec3(turn(vec2(s.x, z * edge) / edge, t * 0.35), s.y / edge);
        pic += ink * step(sr, edge) * (0.14 + 0.5 * z * (0.4 + 0.6 * kitNoise(g * 3.4)) + 0.5 * ln(fract(g.z * 5.0) - 0.5, 0.05)) + ink * ln(sr - edge, 0.004);
        pic += warm * (ln(max(abs(s.x), abs(s.y)) - 0.32, 0.003) * step(0.22, min(abs(s.x), abs(s.y))));
    } else if (mode < 4.5) {
        // Decks: the ship from above, compartments lit by turns, someone's round walked through them.
        vec2 q = m * vec2(1.0, 1.6);
        float hull = 0.5 * pow(max(0.0, 1.0 - pow(abs(q.x + 0.05) / 1.0, 2.4)), 0.6) * (0.75 + 0.25 * step(q.x, 0.2));
        float in_ = step(abs(q.y), hull);
        vec2 room = vec2(floor((q.x + 1.0) * 7.0), floor((q.y + 0.6) * 5.0));
        vec2 rf = fract(vec2((q.x + 1.0) * 7.0, (q.y + 0.6) * 5.0));
        float wall = max(step(rf.x, 0.035), step(rf.y, 0.05)) * step(0.3, kitHash(vec3(room, 4.0)));
        float load = kitHash(vec3(room, floor(t * 0.18 + kitHash(vec3(room, 1.0)) * 4.0)));
        pic += in_ * (ink * 0.12 + ink * wall * 0.75 + mix(ink, warm, step(0.93, load)) * step(0.62, load) * 0.4 * (0.7 + 0.3 * sin(t * 2.0 + room.x)));
        pic += ink * ln(abs(q.y) - hull, 0.006) * step(abs(q.x + 0.05), 1.0);
        vec2 walk = vec2(0.8 * sin(t * 0.17), 0.12 * sin(t * 0.51));
        pic += vec3(1.0, 0.95, 0.7) * smoothstep(0.022, 0.01, length(q - walk));
        pic += rose * step(q.x, -0.93) * step(-1.05, q.x) * step(abs(abs(q.y) - 0.13), 0.05) * (0.6 + 0.4 * sin(t * 9.0));
    } else if (mode < 5.5) {
        // Spectrum: a waterfall of what the antennas hear, a carrier wandering through the noise.
        float y = (m.y + 0.38) / 0.76; float x = (m.x + 1.05) / 2.1;
        float row = floor((y + t * 0.06) * 60.0);
        float col = floor(x * 90.0) / 90.0;
        float s = kitNoise(vec3(col * 24.0, row * 0.13, 1.0)) * 0.4 + kitNoise(vec3(col * 90.0, row * 0.7, 2.0)) * 0.25;
        float carrier = 0.5 + 0.28 * sin(row * 0.045) + 0.06 * sin(row * 0.21);
        s += exp(-pow((col - carrier) * 34.0, 2.0)) * 0.8 + exp(-pow((col - 0.18) * 60.0, 2.0)) * 0.5 * step(0.4, fract(row * 0.07));
        pic += mix(mix(vec3(0.0, 0.03, 0.1), vec3(0.35, 0.1, 0.6), smoothstep(0.2, 0.5, s)), mix(rose, vec3(1.0, 0.9, 0.5), smoothstep(0.75, 1.1, s)), smoothstep(0.45, 0.8, s)) * 0.95 * step(0.16, y);
        pic += ink * step(y, 0.14) * step(y / 0.14, 0.15 + 0.8 * (exp(-pow((col - (0.5 + 0.28 * sin(floor(t * 3.6) * 0.045))) * 34.0, 2.0)) + 0.35 * kitNoise(vec3(col * 60.0, t * 4.0, 1.0))));
    } else if (mode < 6.5) {
        // Orbit: the world outside, its bands and ring, and where the ship rides round it.
        vec2 q = m;
        float r = length(q); vec2 tilt = turn(q, -0.32);
        float z = sqrt(max(0.0, 0.0484 - r * r));
        float front = step(0.0, -tilt.y) + step(0.22, r);
        float lit = clamp(dot(vec3(q, z) / 0.22, normalize(vec3(0.7, 0.35, 0.6))), 0.04, 1.0);
        pic += step(r, 0.22) * mix(vec3(0.62, 0.3, 0.16), vec3(1.0, 0.8, 0.52), 0.5 + 0.5 * sin(tilt.y * 85.0 + 2.0 * kitNoise(vec3(tilt.x * 9.0 + t * 0.25, tilt.y * 20.0, 1.0)))) * lit;
        float ring = length(tilt * vec2(1.0, 4.2));
        pic += vec3(0.9, 0.75, 0.55) * smoothstep(0.27, 0.29, ring) * smoothstep(0.42, 0.4, ring) * (0.3 + 0.5 * kitNoise(vec3(ring * 90.0, 0.0, 0.0))) * step(0.5, front);
        vec2 e = turn(q, 0.18) / vec2(0.92, 0.33);
        float course = length(e); float ea = atan(e.y, e.x); float ship = t * 0.12;
        pic += ink * ln((course - 1.0) * 0.4, 0.003) * (0.25 + 0.9 * exp(-mod(ship - ea, 6.28318) * 1.4));
        vec2 at = turn(vec2(cos(ship) * 0.92, sin(ship) * 0.33), -0.18);
        pic += vec3(0.8, 1.0, 1.0) * smoothstep(0.02, 0.009, length(q - at)) + ink * ln(length(q - at) - 0.035, 0.002);
        for (int i = 0; i < 3; i++) { float k = float(i); vec2 moon = turn(vec2(cos(t * 0.07 * (1.0 + k) + k * 2.0) * (0.55 + 0.17 * k), sin(t * 0.07 * (1.0 + k) + k * 2.0) * (0.13 + 0.05 * k)), 0.32); pic += vec3(0.7, 0.75, 0.8) * smoothstep(0.016, 0.01, length(q - moon)); }
    } else {
        // Power: buses fed from the left, charge running along them to each breaker.
        float bus = floor((m.y + 0.38) / 0.152);
        float y = m.y + 0.38 - (bus + 0.5) * 0.152;
        float speed = 0.25 + 0.4 * kitHash(vec3(bus, 1.0, 5.0));
        float tripped = step(0.93, kitHash(vec3(bus, floor(t * 0.06), 7.0)));
        vec3 tone = mix(ink, rose, tripped);
        pic += tone * ln(y, 0.004) * step(-0.95, m.x) * (0.4 + 1.5 * smoothstep(0.86, 1.0, fract(m.x * 1.6 - t * speed)) * (1.0 - tripped));
        float box = floor((m.x + 0.55) / 0.33); float bx = (fract((m.x + 0.55) / 0.33) - 0.5) * 0.33;
        if (box >= 0.0 && box < 4.5) {
            float h = kitHash(vec3(box, bus, 3.0));
            float shape = max(abs(bx) - 0.075, abs(y) - 0.042);
            float level = 0.2 + 0.75 * kitNoise(vec3(box * 5.0 + bus, t * 0.5, h));
            pic = mix(pic, vec3(0.0, 0.02, 0.035), step(shape, 0.0));
            pic += tone * ln(shape, 0.002) + mix(tone, warm, step(0.78, level)) * step(shape, -0.012) * step((bx + 0.063) / 0.126, level) * (0.35 + 0.35 * step(0.35, fract(bx * 90.0)));
        }
        pic += tone * smoothstep(0.03, 0.022, length(vec2(m.x + 0.95, y)));
    }
    c += pic * inside * 0.95 + ink * 0.45 * (ln(abs(m.x) - 1.06, 0.002) * step(abs(m.y), 0.39) + ln(abs(m.y) - 0.39, 0.002) * step(abs(m.x), 1.06)) ;
    // Title, clock and the column of figures, one changing now and then.
    c += ink * glyphs((p - vec2(0.07, 0.885)) * vec2(24.0, 14.0), vSeed) * step(0.07, p.x) * step(p.x, 0.62) * step(0.885, p.y) * step(p.y, 0.956);
    c += warm * glyphs((p - vec2(1.86, 0.885)) * vec2(24.0, 14.0), floor(t * 2.0)) * step(1.86, p.x) * step(p.x, 2.15) * step(0.885, p.y) * step(p.y, 0.956);
    float line = floor(p.y * 15.0); float stale = floor(t * 0.4 + kitHash(vec3(line, vSeed, 4.0)) * 9.0);
    vec2 g = vec2((p.x - 2.24) * 24.0, fract(p.y * 15.0) * 1.35);
    c += mix(ink, warm, step(0.86, kitHash(vec3(line, vSeed, stale)))) * glyphs(vec2(g.x, floor(line) + g.y), vSeed + stale * step(6.5, g.x)) * step(0.0, g.x) * step(g.x, 14.0) * step(g.y, 0.99) * step(0.3, abs(g.x - 6.0)) * (0.6 + 0.4 * exp(-fract(t * 0.4 + kitHash(vec3(line, vSeed, 4.0)) * 9.0) * 4.0));
    // They doze till somebody comes: a step nearer and a bank brightens, a line running up it.
    float near = smoothstep(5.6, 2.4, distance(vWorld.xz, cameraPosition.xz));
    c *= 0.62 + 0.62 * near;
    c += ink * exp(-pow((vUv.y - near * 1.25) / 0.05, 2.0)) * 0.55 * smoothstep(0.02, 0.15, near) * smoothstep(1.0, 0.8, near);
    float s = scan - distance(vWorld.xz, origin.xz) * 0.06;
    if (s > 0.0 && s < 3.0) {
        float x = s / 0.8; vec2 cell = floor(vUv * vec2(18.0, 7.0));
        c += vec3(0.55, 1.0, 1.0) * exp(-pow((vUv.x - x) / 0.012, 2.0)) * 1.4;
        c += vec3(0.15, 0.5, 0.7) * step(vUv.x, x) * exp(-max(s - 0.8, 0.0) * 1.4) * (0.5 + 0.5 * step(0.5, kitHash(vec3(cell, 2.0))));
    }
    c *= 0.93 + 0.07 * sin(vUv.y * 420.0);
    c *= 1.0 - 0.45 * pow(length(vUv - 0.5) * 1.3, 3.0);
    // Light from the ceiling lying across the glass.
    c += vec3(0.02, 0.026, 0.034) * smoothstep(0.5, 0.0, abs(vUv.x * 0.7 + vUv.y - 1.2));
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
}`

// The displays floating over the stations: a gauge that hunts for its mark,
// levels, a trace and figures, all live, thin light on air.
export const STATION_HOLO = /* glsl */`uniform float time; uniform float level; varying vec2 vUv; varying vec3 vWorld;
${TOOLS}
void main() {
    float seed = floor(vWorld.x * 0.2 + 5.0) * 3.0 + floor(vWorld.z * 0.2 + 9.0);
    float t = time + seed * 5.7;
    vec2 p = (vUv - 0.5) * vec2(2.2, 1.0);
    vec3 ink = vec3(0.3, 0.86, 1.0); vec3 warm = vec3(1.0, 0.62, 0.22);
    vec3 c = vec3(0.0);
    vec2 corner = abs(p) - vec2(1.04, 0.44);
    c += ink * (ln(corner.x, 0.004) * step(-0.13, corner.y) * step(corner.y, 0.004) + ln(corner.y, 0.004) * step(-0.13, corner.x) * step(corner.x, 0.004));
    // The gauge: its needle eases to a new reading every few seconds and rings a little.
    vec2 q = p + vec2(0.68, 0.0);
    float a = atan(q.x, q.y); float r = length(q);
    float beat = t * 0.23; float n = floor(beat); float f = fract(beat) * 4.3;
    float from = kitHash(vec3(n, seed, 1.0)); float to = kitHash(vec3(n + 1.0, seed, 1.0));
    float reading = mix(from, to, 1.0 - exp(-f * 3.0) * cos(f * 5.0));
    float at = a / 2.35;
    c += ink * ln(r - 0.29, 0.003) * step(abs(at), 1.0) + ink * ln(r - 0.25, 0.016) * step(abs(at), 1.0) * 0.14;
    c += mix(ink, warm, smoothstep(0.72, 0.9, reading)) * ln(r - 0.25, 0.016) * step(abs(at), 1.0) * step(at * 0.5 + 0.5, reading) * 0.95;
    c += ink * step(0.3, r) * step(r, 0.325) * step(abs(at), 1.01) * step(0.8, fract((at * 0.5 + 0.5) * 20.0 + 0.1)) * 0.8;
    vec2 needle = turn(q, (reading * 2.0 - 1.0) * 2.35);
    c += vec3(0.9, 1.0, 1.0) * ln(needle.x, 0.004) * step(0.06, needle.y) * step(needle.y, 0.22) + ink * ln(r - 0.045, 0.004);
    c += ink * arc(turn(q, t * 0.5), 0.36, 0.003, 0.0, 1.1) + ink * arc(turn(q, -t * 0.31), 0.36, 0.003, 0.0, 0.5) + warm * arc(turn(q, t * 0.17), 0.385, 0.004, 0.0, 0.25);
    // Levels, with the high mark each has left.
    float bar = floor((p.x + 0.22) / 0.062); float bx = fract((p.x + 0.22) / 0.062);
    if (bar >= 0.0 && bar < 9.0) {
        float h = 0.08 + 0.34 * kitNoise(vec3(bar * 2.7 + seed, t * 0.8, 1.0)) + 0.1 * kitNoise(vec3(bar * 5.0, t * 3.1, seed));
        float y = p.y + 0.16;
        c += mix(ink, warm, step(0.4, h)) * step(0.22, bx) * step(0.0, y) * (step(y, h) * (0.42 + 0.35 * step(0.35, fract(y * 34.0))) + 0.8 * ln(y - 0.12 - 0.36 * kitNoise(vec3(bar * 2.7 + seed, floor(t * 0.4), 1.0)), 0.004));
    }
    // A trace running under them.
    if (p.x > -0.22 && p.x < 0.34) {
        float x = p.x * 26.0 + t * 3.0;
        c += ink * ln(p.y + 0.3 - 0.05 * (sin(x) * 0.5 + (kitNoise(vec3(x * 1.7, seed, 2.0)) - 0.5) * 1.6 + 1.6 * pow(max(0.0, sin(x * 0.31)), 24.0)), 0.004);
    }
    // Figures, typed in a line at a time.
    vec2 g = vec2((p.x - 0.46) * 26.0, (p.y + 0.38) * 15.0);
    if (g.x > 0.0 && p.x < 1.0 && g.y > 0.0 && g.y < 11.5) {
        float row = floor(g.y); float page = floor(t * 0.12 + row * 0.04);
        float shown = clamp(fract(t * 0.12 + row * 0.04) * 60.0 - (11.0 - row) * 1.6, 0.0, 14.0);
        float width = 5.0 + 9.0 * kitHash(vec3(row, page, seed));
        c += mix(ink, warm, step(0.88, kitHash(vec3(row, page, 3.0)))) * glyphs(vec2(g.x, row + fract(g.y) * 1.4), seed + page) * step(fract(g.y), 0.7) * step(g.x, min(width, shown)) * 0.9;
    }
    // Drawn on air: a faint sheet, scan lines falling, a flicker.
    c += ink * 0.022 * step(corner.x, 0.0) * step(corner.y, 0.0);
    c *= 0.78 + 0.22 * sin(p.y * 260.0 + time * 5.0);
    c *= 1.0 + 0.5 * exp(-pow((fract(vUv.y + time * 0.16) - 0.5) * 16.0, 2.0));
    gl_FragColor = vec4(c * level, 1.0);
    #include <colorspace_fragment>
}`

// ------------------------------------------------------------ holotable

// The table's glass: rings of light turning at their own rates under it, a
// fine hexagonal weave, a pulse that runs out from the middle now and then.
const TABLE = /* glsl */`uniform float time; uniform float busy; uniform float speaking; uniform float voice; varying vec2 vAt;
${TOOLS}
float hex(vec2 p) { p = abs(p); return max(dot(p, vec2(0.5, 0.866)), p.x); }
void main() {
    float r = length(vAt); float a = atan(vAt.y, vAt.x); float h = hex(vAt);
    vec3 ink = mix(vec3(0.16, 0.76, 1.0), vec3(1.0, 0.5, 0.1), speaking);
    vec3 c = vec3(0.004, 0.022, 0.034) + ink * 0.05 * smoothstep(1.2, 0.0, r);
    vec2 s = vec2(1.0, 1.732); vec2 q = vAt * 15.0;
    vec2 ga = mod(q, s) - s * 0.5; vec2 gb = mod(q - s * 0.5, s) - s * 0.5;
    vec2 g = dot(ga, ga) < dot(gb, gb) ? ga : gb;
    vec2 id = q - g;
    float cell = max(abs(g.x), dot(abs(g), vec2(0.5, 0.866)));
    float wave = fract(time * 0.16); float front = wave * 1.9;
    float pulse = exp(-pow((r - front) * 5.0, 2.0)) * (1.0 - wave);
    c += ink * smoothstep(0.42, 0.5, cell) * (0.07 + 0.9 * pulse) * step(h, 1.17) + ink * step(0.9, kitHash(vec3(id, floor(time * 0.9 + kitHash(vec3(id, 1.0)) * 5.0)))) * 0.16 * step(h, 1.17);
    c += ink * (arc(turn(vAt, time * 0.12), 0.94, 0.008, 0.0, 5.2) + arc(turn(vAt, -time * 0.2), 0.86, 0.02, 0.0, 1.5) * 0.8 + arc(turn(vAt, -time * 0.2 + 3.14), 0.86, 0.02, 0.0, 0.8) * 0.8 + arc(turn(vAt, time * 0.34), 0.62, 0.006, 0.0, 2.6));
    c += ink * step(0.97, r) * step(r, 1.03) * step(0.72, fract(a * 11.459)) * 0.7 + ink * step(0.97, r) * step(r, 1.07) * step(0.93, fract(a * 1.9099 + 0.03)) * 1.2;
    c += vec3(0.6, 0.95, 1.0) * smoothstep(0.2, 0.0, abs(r - 0.4)) * 0.12 * (0.8 + 0.2 * sin(time * 3.0));
    // Its lit border: light running round the six sides.
    float rim = step(1.17, h) * step(h, 1.212);
    c += ink * step(1.13, h) * step(h, 1.142) * 0.9 + mix(ink, vec3(0.75, 1.0, 1.0), pow(0.5 + 0.5 * cos(a * 3.0 - time * 1.4), 6.0)) * rim * (0.55 + 0.8 * pow(0.5 + 0.5 * cos(a * 3.0 - time * 1.4), 6.0));
    // The ship's voice, drawn as a ring that quivers with it.
    float word = kitNoise(vec3(cos(a) * 5.0, sin(a) * 5.0, time * 9.0)) + 0.6 * kitNoise(vec3(cos(a) * 13.0, sin(a) * 13.0, time * 14.0)) - 0.8;
    c += vec3(1.0, 0.72, 0.36) * speaking * (smoothstep(0.03, 0.008, abs(r - 0.74 - word * 0.42 * voice)) * 1.6 + 0.5 * smoothstep(0.07, 0.0, abs(r - 0.74 + word * 0.3 * voice)));
    c *= 1.0 + 1.4 * busy;
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
}`
export const tableMaterial = () => new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, busy: { value: 0 }, speaking: { value: 0 }, voice: { value: 0 } }, fragmentShader: TABLE, fog: false, toneMapped: false,
    vertexShader: 'varying vec2 vAt; void main(){ vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }' })

// Things made of light: brightest at the edges, ruled by fine lines, a line
// of refreshing light rising through them, now and then a slip sideways.
// `globe` rules a sphere in latitude and longitude with weather over it.
const HOLOGRAM_VERTEX = /* glsl */`uniform float time; varying vec3 vLocal; varying vec3 vNormalView; varying vec3 vView; varying float vHeight;
void main() {
    vec4 local = vec4(position, 1.0); vec3 n = normal;
    #ifdef USE_INSTANCING
        local = instanceMatrix * local; n = mat3(instanceMatrix) * n;
    #endif
    vLocal = position;
    vec4 world = modelMatrix * local;
    vHeight = world.y;
    float slip = step(0.985, fract(sin(floor(time * 9.0) * 12.9898) * 43758.5)) * step(0.6, fract(world.y * 7.0 + time));
    world.x += slip * 0.02;
    vec4 mv = viewMatrix * world; vView = -mv.xyz; vNormalView = normalize(mat3(viewMatrix) * mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * mv;
}`
const HOLOGRAM = /* glsl */`uniform float time; uniform float opacity; uniform vec3 colour; uniform float globe;
varying vec3 vLocal; varying vec3 vNormalView; varying vec3 vView; varying float vHeight;
${TOOLS}
void main() {
    float facing = dot(normalize(vNormalView), normalize(vView));
    float edge = pow(1.0 - abs(facing), 2.0);
    float body = 0.045 + 0.75 * edge;
    vec3 tone = colour;
    if (globe > 0.5) {
        vec3 p = normalize(vLocal);
        float lat = asin(clamp(p.y, -1.0, 1.0)); float lon = atan(p.z, p.x);
        float grid = max(ln(fract(lat * 3.8197) - 0.5, 0.012), ln(fract(lon * 1.9099) - 0.5, 0.012) * step(abs(p.y), 0.97));
        float weather = kitFbm(vec3(p.x * 2.4 + time * 0.02, p.y * 7.0, p.z * 2.4) + 1.5 * kitNoise(p * 3.0));
        vec2 dots = fract(vec2(lon * 24.0, lat * 26.0)) - 0.5;
        float dotted = smoothstep(0.36, 0.2, length(dots)) * smoothstep(0.47, 0.62, weather);
        float near = facing > 0.0 ? 1.0 : 0.28;
        body = (facing > 0.0 ? 0.03 : 0.0) + edge * 0.42 + (grid * 0.3 + dotted * 0.5 * (0.2 + weather)) * near;
        tone = mix(colour, vec3(1.0, 0.72, 0.4), smoothstep(0.6, 0.72, weather) * 0.8 * dotted);
        // A place of interest, and the ripple from it.
        float mark = acos(clamp(dot(p, normalize(vec3(0.6, 0.45, 0.66))), -1.0, 1.0));
        float ring = fract(time * 0.45);
        body += (smoothstep(0.05, 0.03, mark) * 2.0 + ln(mark - ring * 0.6, 0.01) * (1.0 - ring) * 1.6) * near;
    } else body += 0.14 * ln(fract(vHeight * 60.0) - 0.5, 0.08);
    body *= 0.86 + 0.14 * sin(vHeight * 420.0 - time * 6.0);
    body *= 1.0 + 1.3 * exp(-pow((fract(vHeight * 0.9 - time * 0.32) - 0.5) * 22.0, 2.0));
    gl_FragColor = vec4(tone * body * opacity, 1.0);
    #include <colorspace_fragment>
}`
export function hologramMaterial(colour, globe = false) {
    return new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, opacity: { value: 1 }, colour: { value: new THREE.Color(colour) }, globe: { value: globe ? 1 : 0 } },
        vertexShader: HOLOGRAM_VERTEX, fragmentShader: HOLOGRAM, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: globe ? THREE.DoubleSide : THREE.FrontSide, fog: false, toneMapped: false })
}

// This ship in little, nose toward -z: a long delta of a hull with a raised
// spine, the bridge's windows, a fin and twin drives.
export function shipModel() {
    const flat = geometry => { const plain = geometry.index ? geometry.toNonIndexed() : geometry; plain.deleteAttribute('uv'); return plain }
    const outline = points => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
    const slab = (points, depth, y, bevel = 0.012) => new THREE.ExtrudeGeometry(outline(points), { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1 }).rotateX(-Math.PI / 2).translate(0, y, 0)
    const parts = [
        slab([[0, 0.5], [0.07, 0.3], [0.11, 0.02], [0.44, -0.27], [0.46, -0.36], [0.17, -0.31], [0.12, -0.4], [-0.12, -0.4], [-0.17, -0.31], [-0.46, -0.36], [-0.44, -0.27], [-0.11, 0.02], [-0.07, 0.3]], 0.03, -0.025),
        slab([[0, 0.34], [0.045, 0.1], [0.065, -0.3], [-0.065, -0.3], [-0.045, 0.1]], 0.045, 0.02),
        slab([[0, 0.02], [0.035, -0.03], [0.035, -0.15], [-0.035, -0.15], [-0.035, -0.03]], 0.035, 0.085, 0.008),
        ...[-1, 1].map(side => new THREE.CylinderGeometry(0.038, 0.05, 0.26, 12).rotateX(Math.PI / 2).translate(side * 0.2, 0.0, 0.33)),
        ...[-1, 1].map(side => new THREE.BoxGeometry(0.012, 0.1, 0.16).rotateX(-0.35).translate(side * 0.41, 0.045, 0.33)),
        new THREE.BoxGeometry(0.012, 0.15, 0.17).rotateX(-0.4).translate(0, 0.14, 0.3),
    ].map(flat)
    const model = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    model.computeVertexNormals()
    return model
}

// ------------------------------------------------------------- the desks

// Station desks: a metre-wide run of keys, pads, faders and dials, two
// different runs in the canvas's halves.
export const keysTexture = () => paintedTexture('ship-keys-2', 1024, (context, size, random) => {
    context.fillStyle = '#0b0e13'
    context.fillRect(0, 0, size, size)
    const lit = ['#3fd8ff', '#3fd8ff', '#9ff0ff', '#ffb347', '#ff5a6a', '#6dff9a']
    const pick = () => lit[Math.floor(random() * lit.length)]
    const well = (x, y, w, h) => {
        context.fillStyle = '#05070a'; context.fillRect(x, y, w, h)
        context.strokeStyle = 'rgba(120,190,220,0.35)'; context.lineWidth = 2; context.strokeRect(x, y, w, h)
    }
    const key = (x, y, w, h, colour, level) => {
        context.fillStyle = '#1c232c'; context.fillRect(x, y, w, h)
        context.globalAlpha = level; context.fillStyle = colour; context.fillRect(x + 2, y + 2, w - 4, h - 4); context.globalAlpha = 1
        context.fillStyle = 'rgba(255,255,255,0.14)'; context.fillRect(x, y, w, 2)
    }
    for (let half = 0; half < 2; half += 1) {
        const y = half * 512 + 128
        // A keyboard, its caps edge-lit.
        const kx = half ? 560 : 40
        well(kx - 12, y - 4, 424, 236)
        for (let row = 0; row < 5; row += 1) for (let at = 0, column = 0; at < 400; column += 1) {
            const w = row === 4 && column === 3 ? 168 : (column === 0 || at > 340) ? 44 : 30
            key(kx + at, y + 8 + row * 44, Math.min(w, 400 - at) - 4, 38, random() < 0.12 ? pick() : '#4a6a80', random() < 0.12 ? 0.9 : 0.35)
            at += w
        }
        // A pad of square keys.
        const px = half ? 40 : 500
        well(px - 10, y - 4, 214, 236)
        for (let row = 0; row < 4; row += 1) for (let column = 0; column < 4; column += 1) key(px + column * 50, y + 8 + row * 56, 42, 46, pick(), random() < 0.4 ? 0.95 : 0.22)
        // Faders, and a touch strip or dials.
        const fx = half ? 280 : 740
        well(fx - 10, y - 4, 250, 236)
        if (half) {
            for (const [cx, cy, r] of [[fx + 58, y + 60, 44], [fx + 172, y + 60, 44], [fx + 115, y + 166, 52]]) {
                context.strokeStyle = '#1f3a48'; context.lineWidth = 9; context.beginPath(); context.arc(cx, cy, r, 2.4, 7.0); context.stroke()
                context.strokeStyle = pick(); context.beginPath(); context.arc(cx, cy, r, 2.4, 3.2 + random() * 3.4); context.stroke()
                context.fillStyle = '#2b333d'; context.beginPath(); context.arc(cx, cy, r * 0.6, 0, 7); context.fill()
                context.fillStyle = '#dff6ff'; context.fillRect(cx - 2, cy - r * 0.55, 4, r * 0.3)
            }
        } else for (let column = 0; column < 6; column += 1) {
            const x = fx + 18 + column * 38
            context.fillStyle = '#10161c'; context.fillRect(x - 3, y + 14, 6, 200)
            const at = y + 30 + random() * 150
            context.fillStyle = pick(); context.globalAlpha = 0.7; context.fillRect(x - 3, at, 6, y + 214 - at); context.globalAlpha = 1
            context.fillStyle = '#c8d2da'; context.fillRect(x - 13, at - 8, 26, 16)
            context.fillStyle = '#20262d'; context.fillRect(x - 13, at - 1, 26, 2)
        }
    }
})

// Keys at work over that picture: some flick on and off, each in its own time.
const KEYS = /* glsl */`uniform sampler2D map; uniform float time; varying vec2 vUv; varying vec3 vWorld;
${GLSL_NOISE}
void main() {
    vec3 lamp = texture2D(map, vUv).rgb;
    vec2 cell = floor(vUv * vec2(20.0, 18.0)) + floor(vWorld.x) * 7.0;
    float rate = 0.3 + 1.7 * kitHash(vec3(cell, 2.0)); float at = time * rate + kitHash(vec3(cell, 1.0)) * 9.0;
    float on = step(0.66, kitHash(vec3(cell, floor(at)))) * smoothstep(0.0, 0.06, fract(at)) * smoothstep(1.0, 0.6, fract(at));
    float bright = smoothstep(0.14, 0.5, max(lamp.r, max(lamp.g, lamp.b)));
    gl_FragColor = vec4(lamp * bright * on * 1.5, 1.0);
    #include <colorspace_fragment>
}`
export const keyLampMaterial = map => new THREE.ShaderMaterial({ uniforms: { map: { value: map }, time: { value: 0 } }, vertexShader: WORLD_VERTEX, fragmentShader: KEYS,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 })

export const WORLD_VERTEX = `varying vec2 vUv; varying vec3 vWorld;
void main(){ vUv = uv; vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }`

// The runway lights: steady thin lines with beads of light running up them
// to the screen, faster and closer as the drive winds up.
const RUNWAY = /* glsl */`uniform float travel; uniform vec3 colour; varying vec2 vUv; varying vec3 vWorld;
void main() {
    // (Lines across the ship run outward from the middle.)
    float s = fract((abs(vWorld.x) - vWorld.z) * 0.21 - travel);
    float bead = pow(s, 14.0) + 0.6 * smoothstep(0.985, 1.0, s);
    float across = smoothstep(0.5, 0.36, abs(vUv.x - 0.5));
    gl_FragColor = vec4(colour * across * (0.5 + 2.2 * bead) + vec3(0.5) * bead * across, 1.0);
    #include <colorspace_fragment>
}`
export const runwayMaterial = colour => new THREE.ShaderMaterial({ uniforms: { travel: { value: 0 }, colour: { value: colour } }, vertexShader: WORLD_VERTEX, fragmentShader: RUNWAY, fog: false, toneMapped: false })

// ------------------------------------------------------------- outside

// A rock in space: lumpy, faceted by old collisions, pocked with craters.
export function asteroidGeometry(seed, detail = 6) {
    const random = seeded(seed)
    const geometry = new THREE.IcosahedronGeometry(1, detail)
    geometry.deleteAttribute('normal')
    geometry.deleteAttribute('uv')
    const smooth = mergeVertices(geometry)
    geometry.dispose()
    const way = () => new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize()
    const waves = Array.from({ length: 7 }, (_, index) => [way().multiplyScalar(1.3 + index * 0.9), random() * 6, 0.22 / (1 + index * 0.75)])
    const flats = Array.from({ length: 5 }, () => [way(), 0.72 + random() * 0.16])
    const craters = Array.from({ length: 13 }, (_, index) => [way(), index < 3 ? 0.42 + random() * 0.18 : 0.13 + random() * 0.17])
    const position = smooth.getAttribute('position')
    const point = new THREE.Vector3()
    for (let index = 0; index < position.count; index += 1) {
        point.fromBufferAttribute(position, index).normalize()
        let r = 1
        for (const [k, phase, size] of waves) r += Math.sin(point.dot(k) * 2 + phase) * size
        for (const [n, cut] of flats) { const d = point.dot(n) * r; if (d > cut) r -= (d - cut) * 0.8 }
        for (const [n, size] of craters) {
            const d = Math.acos(THREE.MathUtils.clamp(point.dot(n), -1, 1)) / size
            if (d < 1.5) r += size * (d < 1 ? -0.42 * (1 - d * d) + 0.1 * d ** 6 : 0.1 * (1 - (d - 1) * 2) ** 2)
        }
        position.setXYZ(index, point.x * r, point.y * r * 0.86, point.z * r)
    }
    smooth.computeVertexNormals()
    return smooth
}

// The gas giant: bands that shear past one another and curl at their edges,
// a great storm and its wake, lightning on the night side, the ring's shadow.
export const PLANET = /* glsl */`
uniform float time; uniform vec3 sunDirection; varying vec3 vNormalWorld; varying vec3 vLocal;
${GLSL_NOISE}
void main() {
    vec3 p = normalize(vLocal);
    float lat = p.y;
    // Each belt has a wind of its own.
    float wind = 0.012 * sin(lat * 19.0) * time;
    vec3 q = vec3(p.x * cos(wind) - p.z * sin(wind), p.y, p.x * sin(wind) + p.z * cos(wind));
    vec3 eye = normalize(vec3(0.62, -0.32, 0.72));
    vec3 off = p - eye; float storm = length(off * vec3(0.8, 1.7, 0.8));
    float swirl = exp(-storm * 7.0);
    q += cross(eye, off) * swirl * (3.0 + 0.4 * sin(time * 0.05)) ;
    float curl = kitFbm(q * vec3(4.0, 9.0, 4.0) + vec3(0.0, time * 0.008, 0.0));
    float fine = kitFbm(q * vec3(9.0, 26.0, 9.0) + curl * 2.2);
    float belt = sin(lat * 21.0 + (curl - 0.5) * 3.4) * 0.5 + 0.5;
    vec3 colour = mix(vec3(0.5, 0.24, 0.13), vec3(0.98, 0.8, 0.56), smoothstep(0.12, 0.88, belt));
    colour = mix(colour, vec3(0.86, 0.5, 0.28), smoothstep(0.55, 0.75, sin(lat * 9.0 + 2.0) * 0.5 + 0.5) * 0.55);
    colour *= 0.72 + 0.56 * fine;
    colour = mix(colour, vec3(0.95, 0.9, 0.82), smoothstep(0.6, 0.78, fine) * smoothstep(0.35, 0.75, belt) * 0.55);
    colour = mix(colour, vec3(0.78, 0.2, 0.08) * (0.7 + 0.7 * fine), smoothstep(0.24, 0.12, storm));
    colour = mix(colour, vec3(1.0, 0.86, 0.68), smoothstep(0.05, 0.0, abs(storm - 0.25)) * 0.7);
    colour = mix(colour, vec3(0.34, 0.3, 0.34), smoothstep(0.72, 0.98, abs(lat)) * 0.65);
    float day = dot(normalize(vNormalWorld), sunDirection);
    float light = smoothstep(-0.04, 0.7, day);
    // The rings' shadow, a dark band across the belly.
    float shade = 1.0 - 0.6 * smoothstep(0.075, 0.03, abs(lat - 0.16 - 0.1 * p.x)) * (0.6 + 0.4 * sin(lat * 240.0));
    colour = pow(colour, vec3(2.1)); colour *= 0.006 + 0.92 * light * shade;
    colour += vec3(0.62, 0.13, 0.02) * smoothstep(0.17, 0.0, abs(day - 0.04)) * 0.34;
    // Lightning, deep in the night side's cloud.
    vec3 cell = floor(p * 9.0); float when = floor(time * 1.4 + kitHash(cell) * 20.0);
    float flash = step(0.985, kitHash(cell + when)) * exp(-fract(time * 1.4 + kitHash(cell) * 20.0) * 7.0);
    colour += vec3(0.7, 0.8, 1.0) * flash * smoothstep(0.05, -0.15, day) * smoothstep(0.7, 0.1, length(fract(p * 9.0) - 0.5)) * (0.4 + fine);
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`

// Space outside the windows, in layers: a deep field of faint stars, the
// galaxy's pale river with dust lanes torn through it, great banks of cloud
// lit from within and dark in front, a few near stars burning with a cross of
// light, and the sun's own glare off to starboard.
export const SPACE = /* glsl */`
uniform vec3 top; uniform vec3 bottom; uniform vec3 horizon; uniform float time; uniform float stars; uniform float nebula;
varying vec3 vDirection;
${GLSL_NOISE}
float field(vec3 d, float scale, float rare, float size) {
    vec3 p = d * scale; vec3 cell = floor(p); float h = kitHash(cell);
    vec3 off = fract(p) - 0.5 - 0.3 * (vec3(fract(h * 41.0), fract(h * 73.0), fract(h * 97.0)) - 0.5);
    return step(rare, h) * smoothstep(size, 0.0, length(off)) * (0.35 + 0.65 * fract(h * 1313.0));
}
void main() {
    vec3 d = normalize(vDirection);
    vec3 colour = mix(bottom, top, smoothstep(-0.2, 0.7, d.y));
    colour = mix(colour, horizon, exp(-abs(d.y) * 7.0) * 0.35);
    // Banks of cloud, folded over themselves.
    vec3 q = d * 2.1 + vec3(0.0, 0.0, time * 0.003);
    vec3 fold = vec3(kitFbm(q + 1.7), kitFbm(q * 1.3 + 9.2), kitNoise(q * 1.1 + 4.0)) - 0.5;
    float bank = kitFbm(q * 1.4 + fold * 2.6);
    float wisp = kitFbm(q * 4.2 + fold * 4.0 + 3.0);
    float thick = smoothstep(0.48, 0.76, bank + (wisp - 0.5) * 0.3);
    float core = smoothstep(0.6, 0.86, bank + (wisp - 0.5) * 0.22);
    // Dark dust, nearer than the glow: it cuts edges into it.
    float dust = smoothstep(0.47, 0.63, kitFbm(q * 2.6 - fold * 2.0 + 21.0));
    // The river of the galaxy, across the view ahead and down to port.
    float river = dot(d, normalize(vec3(0.42, 0.78, -0.3)));
    float along = exp(-river * river * 26.0);
    vec3 hue = mix(vec3(0.04, 0.3, 0.52), vec3(0.42, 0.1, 0.5), smoothstep(0.3, 0.7, kitNoise(d * 1.5 + 11.0) + fold.x * 0.5));
    colour += hue * thick * (0.15 + 1.25 * wisp * wisp) * nebula * (1.0 - 0.8 * dust);
    colour += mix(vec3(1.0, 0.5, 0.35), vec3(0.7, 0.85, 1.0), wisp) * core * core * 0.75 * nebula * (1.0 - 0.75 * dust);
    colour += vec3(0.3, 0.33, 0.44) * along * (0.25 + 1.1 * wisp) * (1.0 - 0.7 * dust) * (0.3 + 0.7 * wisp) * 0.16 * stars;
    // Stars behind it all, thicker along the river, dimmed by the dust.
    float veil = 1.0 - 0.75 * max(dust * max(thick, along), core * 0.8);
    float far = field(d, 330.0, 0.985 - 0.02 * along, 0.5) * 0.5 + field(d, 190.0, 0.988, 0.42);
    colour += vec3(0.86, 0.92, 1.0) * far * veil * stars;
    // The near ones: coloured, twinkling not at all out here, each with its cross of light.
    vec3 p = d * 30.0; vec3 cell = floor(p); float h = kitHash(cell);
    if (h > 0.985) {
        vec3 to = fract(p) - 0.5;
        vec3 side = normalize(cross(d, vec3(0.0, 1.0, 0.0))); vec3 rise = cross(side, d);
        vec2 at = vec2(dot(to, side), dot(to, rise));
        float r = length(at);
        float flare = exp(-r * 26.0) * 3.0 + exp(-r * 9.0) * 0.35 + (exp(-abs(at.x) * 130.0) * exp(-abs(at.y) * 11.0) + exp(-abs(at.y) * 130.0) * exp(-abs(at.x) * 11.0)) * 0.9;
        colour += mix(vec3(0.6, 0.78, 1.0), vec3(1.0, 0.76, 0.5), step(0.6, fract(h * 517.0))) * flare * smoothstep(0.5, 0.2, r) * stars;
    }
    // The sun, by which the deck is lit.
    float sun = max(dot(d, normalize(vec3(14.0, 13.0, -30.0))), 0.0);
    colour += vec3(1.0, 0.82, 0.58) * (smoothstep(0.9985, 0.9993, sun) * 4.0 + pow(sun, 260.0) * 0.7 + pow(sun, 30.0) * 0.045) * stars;
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`

// Its rings: hundreds of ringlets and two clear gaps, dark where the planet's shadow falls.
export const RINGS = /* glsl */`varying vec2 vPosition;
${GLSL_NOISE}
void main() {
    float r = length(vPosition);
    float band = 0.35 + 0.65 * kitNoise(vec3(r * 0.55, 0.0, 0.0)); float fine = 0.55 + 0.45 * kitNoise(vec3(r * 7.0, 1.0, 0.0)) * (0.6 + 0.8 * kitNoise(vec3(r * 23.0, 2.0, 0.0)));
    float gap = smoothstep(0.35, 0.9, abs(r - 60.5)) * smoothstep(0.1, 0.4, abs(r - 67.8));
    float a = smoothstep(46.0, 48.0, r) * (1.0 - smoothstep(72.6, 74.0, r)) * band * fine * gap;
    vec2 away = normalize(vec2(-0.8, 0.5)); float along = dot(vPosition, away);
    float shadow = 1.0 - 0.93 * smoothstep(38.0, 34.0, abs(dot(vPosition, vec2(-away.y, away.x)))) * step(0.0, along);
    vec3 c = mix(vec3(0.7, 0.56, 0.44), vec3(1.0, 0.92, 0.8), kitNoise(vec3(r * 1.3, 4.0, 0.0))) * 0.95 * shadow;
    gl_FragColor = vec4(c, a * 0.92);
    #include <colorspace_fragment>
}`

// Specks of ice and dust sliding astern past the windows, and far off the
// lights of other ships about their business. All in one draw.
const PASSING = /* glsl */`
attribute vec4 way; attribute vec4 look; // mote: where and how quick; ship: see passingTraffic
uniform float time; uniform float travel; uniform float hide; uniform float pixelRatio;
varying vec4 vColour;
void main() {
    vec3 p; float size;
    if (look.w < 0.5) {
        p = vec3(way.x, way.y, 0.0);
        p.z = mod(way.z + travel * way.w, 90.0) - 76.0;
        size = look.x;
        float near = smoothstep(-76.0, -60.0, p.z) * smoothstep(14.0, 6.0, p.z);
        vColour = vec4(vec3(0.72, 0.84, 1.0), look.y * near);
    } else {
        // A long straight run across the sky, a pause, then another.
        float turn = time / look.x + look.y; float f = fract(turn); float lane = fract(sin(floor(turn) * 12.9 + look.y * 78.2) * 4375.5);
        float side = way.x;
        vec3 from = vec3(side * (62.0 + 50.0 * lane), -6.0 + 42.0 * fract(lane * 7.0), 20.0);
        vec3 to = vec3(side * (45.0 + 60.0 * fract(lane * 3.0)), -4.0 + 36.0 * fract(lane * 11.0), -120.0);
        float k = clamp(f / 0.8, 0.0, 1.0);
        vec3 dir = normalize(to - from);
        p = mix(from, to, fract(lane * 5.0) < 0.5 ? k : 1.0 - k) - (fract(lane * 5.0) < 0.5 ? 1.0 : -1.0) * dir * way.y;
        float there = smoothstep(0.0, 0.06, k) * smoothstep(1.0, 0.94, k) * step(f, 0.8);
        float blink = way.w < 0.5 ? 1.0 : step(fract(time * 0.8 + look.y * 3.0 + way.w * 0.37), 0.09);
        size = look.z * there; vColour = vec4(way.w < 0.5 ? (way.z < 0.5 ? vec3(0.55, 0.8, 1.0) : vec3(1.0, 0.72, 0.45)) : way.w < 1.5 ? vec3(1.0, 0.2, 0.15) : vec3(0.9, 1.0, 1.0), there * blink);
    }
    vColour.a *= 1.0 - hide;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = step(0.004, vColour.a) * max(1.2, size * pixelRatio * 240.0 / max(-mv.z, 0.5));
}`
export function passingTraffic(motes = 380, ships = 5) {
    const random = seeded(29)
    const way = []
    const look = []
    for (let index = 0; index < motes; index += 1) {
        const a = random() * Math.PI * 2
        const r = 10.5 + random() ** 1.6 * 34
        way.push(Math.cos(a) * r, 3 + Math.sin(a) * r, random() * 90, 0.09 + random() * 0.05)
        look.push(0.02 + random() ** 3 * 0.06, 0.35 + random() * 0.6, 0, 0)
    }
    for (let index = 0; index < ships; index += 1) {
        const period = 38 + random() * 40
        const phase = random()
        const side = index % 2 ? 1 : -1
        const warm = random() < 0.4 ? 1 : 0
        // The drive's glow and a tail of it, then a red light forward and a white one aft.
        for (let k = 0; k < 9; k += 1) { way.push(side, k * 0.75, warm, 0); look.push(period, phase, 0.95 * (1 - k / 10) ** 1.5, 1) }
        way.push(side, -2.2, warm, 1, side, -0.6, warm, 2)
        look.push(period, phase, 0.6, 1, period, phase, 0.75, 1)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(way.length / 4 * 3), 3))
    geometry.setAttribute('way', new THREE.Float32BufferAttribute(way, 4))
    geometry.setAttribute('look', new THREE.Float32BufferAttribute(look, 4))
    const material = new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, travel: { value: 0 }, hide: { value: 0 }, pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) } },
        vertexShader: PASSING, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
        fragmentShader: 'varying vec4 vColour; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vColour.rgb, vColour.a * pow(max(0.0, 1.0 - r), 1.5)); }' })
    const points = new THREE.Points(geometry, material)
    points.frustumCulled = false
    points.renderOrder = -4
    return points
}
