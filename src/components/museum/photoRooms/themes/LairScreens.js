import * as THREE from 'three'
import { GLSL_NOISE, paintedTexture } from '../kit'

// The Island Lair's lights and readouts (see LairTheme): what plays on the
// small monitors, the server racks' activity lamps and the consoles' keys.
// Each works from its own clock, so no two screens or lamps keep time.

// Small monitors: a crop of the photo, or live data (spectrum, radar, map
// with a satellite's track, a log being typed, ticker, seismograph, rocket).
export const MONITOR = /* glsl */`
uniform sampler2D map; uniform float time; uniform float alarm; uniform float calm; varying vec2 vScreenUv; varying float mode; varying vec4 crop; varying vec3 tint;
${GLSL_NOISE}
float line(float d, float w) { float e = fwidth(d) + 1e-5; return 1.0 - smoothstep(w, w + e * 1.5, abs(d)); }
// A block of letters at a column and row: a few strokes in a 3 x 5 cell.
float glyphs(vec2 p, float seed) {
    vec2 c = floor(p); vec2 f = fract(p);
    vec2 s = floor(f * vec2(4.0, 6.0));
    float on = step(0.42, kitHash(vec3(s + 0.5, kitHash(vec3(c, seed)) * 31.0)));
    return on * step(s.x, 2.5) * step(0.5, s.y);
}
void main() {
    // The alarm tears the picture: bands of rows jump sideways.
    vec2 vUv = vScreenUv;
    if (alarm > 0.0) {
        float band = kitHash(vec3(floor(vUv.y * 18.0), floor(time * 12.0), 5.0));
        vUv.x = fract(vUv.x + step(0.75, band) * (band - 0.87) * 0.9 * alarm);
    }
    float seed = floor(crop.x * 40.0 + crop.y * 90.0);
    float t = time + seed * 7.3;
    vec2 p = vUv * vec2(1.45, 1.0);
    vec3 colour;
    if (mode < 0.5) {
        // A security camera: the picture drifts and zooms by slow degrees, a tracking box on it.
        vec2 pan = 0.04 * vec2(sin(t * 0.13), cos(t * 0.17));
        colour = texture2D(map, crop.xy + pan + (vUv * 0.92 + 0.04) * crop.zw).rgb * tint;
        vec2 box = abs(vUv - vec2(0.5 + 0.16 * sin(t * 0.3), 0.5 + 0.12 * cos(t * 0.23)));
        float frame = max(line(box.x - 0.12, 0.003) * step(box.y, 0.17), line(box.y - 0.17, 0.004) * step(box.x, 0.12));
        colour += vec3(1.0, 0.3, 0.15) * frame * step(0.07, max(box.x - 0.05, box.y - 0.08));
        colour = mix(colour, vec3(1.0, 0.15, 0.1), step(length((vUv - vec2(0.06, 0.9)) * vec2(1.45, 1.0)), 0.022) * step(0.5, fract(t * 0.7)));
        colour += vec3(0.9) * glyphs((vUv - vec2(0.1, 0.87)) * vec2(44.0, 16.0), floor(t)) * step(0.1, vUv.x) * step(vUv.x, 0.33) * step(0.87, vUv.y) * step(vUv.y, 0.93);
    } else if (mode < 1.5) {
        // A spectrum, its peaks held a moment before they fall.
        float n = floor(vUv.x * 28.0);
        float beat = 0.55 + 0.45 * pow(0.5 + 0.5 * sin(t * 2.1), 3.0);
        float level = 0.08 + (0.75 * kitNoise(vec3(n * 0.35, t * 1.6, seed)) + 0.35 * kitNoise(vec3(n * 1.9, t * 3.7, seed))) * beat * (1.0 - 0.45 * n / 28.0);
        float held = 0.12 + (0.8 * kitNoise(vec3(n * 0.35, floor(t * 0.7) * 1.1, seed)) + 0.2) * (1.0 - 0.35 * n / 28.0) - 0.3 * fract(t * 0.7) * fract(t * 0.7);
        float bar = step(0.18, fract(vUv.x * 28.0)) * step(0.3, fract(vUv.y * 26.0)) * step(0.1, vUv.y);
        vec3 tone = mix(vec3(0.08, 0.85, 0.5), vec3(1.0, 0.36, 0.1), smoothstep(0.35, 0.85, vUv.y));
        colour = vec3(0.004, 0.022, 0.018) + tone * bar * (step(vUv.y, level) + 0.07) + vec3(0.7, 1.0, 0.8) * step(0.18, fract(vUv.x * 28.0)) * line(vUv.y - max(held, level + 0.03), 0.006);
        colour += vec3(0.1, 0.9, 0.5) * 0.6 * (line(vUv.y - 0.09, 0.002) + glyphs(vUv * vec2(40.0, 18.0), seed) * step(vUv.y, 0.055) * step(0.35, kitHash(vec3(floor(vUv.x * 8.0), 2.0, seed))));
    } else if (mode < 2.5) {
        // Radar: contacts flare as the sweep crosses them, then fade as it goes round; they creep.
        vec2 q = p - vec2(0.55, 0.5);
        float r = length(q);
        float angle = atan(q.y, q.x);
        float turn = t * 1.15;
        float behind = mod(turn - angle, 6.28318);
        float disc = step(r, 0.45);
        vec3 ink = vec3(0.12, 1.0, 0.6);
        colour = vec3(0.0, 0.028, 0.02) + ink * disc * (0.03 + 0.4 * exp(-behind * 2.6) + 0.9 * exp(-behind * 60.0));
        colour += ink * disc * 0.28 * (line(r - 0.15, 0.0012) + line(r - 0.3, 0.0012) + line(q.x, 0.001) + line(q.y, 0.001));
        colour += ink * (line(r - 0.45, 0.004) + step(0.42, r) * disc * line(fract(angle * 11.459) - 0.5, 0.06)) * 0.8;
        for (int i = 0; i < 6; i++) {
            float k = float(i) + seed;
            float a = kitHash(vec3(k, 1.0, 1.0)) * 6.28318 + t * 0.03 * (kitHash(vec3(k, 2.0, 1.0)) - 0.5);
            vec2 at = vec2(cos(a), sin(a)) * (0.1 + 0.32 * kitHash(vec3(k, 3.0, 1.0)));
            float seen = mod(turn - atan(at.y, at.x), 6.28318);
            colour += mix(ink, vec3(1.0, 0.45, 0.15), step(4.5, float(i))) * smoothstep(0.02, 0.008, length(q - at)) * exp(-seen * 0.8) * 2.0;
        }
        colour += ink * 0.7 * glyphs((p - vec2(1.05, 0.0)) * vec2(30.0, 20.0), seed + floor(t * 0.4)) * step(1.06, p.x) * step(p.x, 1.38) * step(0.45, fract(vUv.y * 5.0)) * step(0.12, vUv.y);
    } else if (mode < 3.5) {
        // The world, a satellite's track over it, and somewhere being watched.
        vec2 w = vec2(vUv.x + t * 0.004, vUv.y);
        float height = kitFbm(vec3(w * vec2(4.6, 2.8), 3.0 + seed));
        float land = smoothstep(0.5, 0.515, height);
        float coast = line(height - 0.507, 0.004);
        vec2 grid = abs(fract(vUv * vec2(14.0, 8.0)) - 0.5);
        colour = vec3(0.004, 0.016, 0.04) + vec3(0.03, 0.12, 0.24) * land * (0.7 + 0.6 * step(0.5, fract(vUv.y * 60.0))) + vec3(0.2, 0.75, 1.0) * coast * 0.75;
        colour += vec3(0.06, 0.2, 0.35) * smoothstep(0.485, 0.5, max(grid.x, grid.y));
        float track = 0.5 + 0.3 * sin(vUv.x * 7.0 + seed);
        float now = fract(t * 0.045);
        colour += vec3(1.0, 0.75, 0.3) * line(vUv.y - track, 0.003) * step(0.5, fract(vUv.x * 40.0)) * mix(0.25, 0.9, step(vUv.x, now));
        vec2 sat = (vUv - vec2(now, 0.5 + 0.3 * sin(now * 7.0 + seed))) * vec2(1.45, 1.0);
        colour += vec3(1.0, 0.85, 0.5) * (smoothstep(0.022, 0.012, length(sat)) + 0.8 * line(length(sat) - 0.045, 0.002));
        vec2 target = (vUv - vec2(0.3 + 0.4 * kitHash(vec3(seed, 1.0, 1.0)), 0.35 + 0.3 * kitHash(vec3(seed, 2.0, 1.0)))) * vec2(1.45, 1.0);
        float ping = fract(t * 0.42);
        colour += vec3(1.0, 0.2, 0.1) * (smoothstep(0.016, 0.008, length(target)) + line(length(target) - ping * 0.22, 0.003) * (1.0 - ping) * 1.4);
    } else if (mode < 4.5) {
        // A log: each line is typed out, then the whole page moves up one.
        float rows = 13.0;
        float turn = t * 0.8;
        float row = floor(vUv.y * rows);
        float n = floor(turn) - row;
        float typed = row < 0.5 ? smoothstep(0.0, 0.85, fract(turn)) : 1.0;
        float width = 0.25 + 0.65 * kitHash(vec3(n, 3.0, seed));
        vec2 cell = vec2(vUv.x * 44.0, vUv.y * rows);
        float word = step(0.16, kitHash(vec3(floor(cell.x / (3.0 + 4.0 * kitHash(vec3(n, 1.0, 1.0)))), n, seed)));
        float text = glyphs(vec2(floor(cell.x) + fract(cell.x), n + (fract(cell.y) - 0.1) * 1.25), seed) * step(0.1, fract(cell.y)) * step(fract(cell.y), 0.88) * word;
        float x = vUv.x - 0.04;
        text *= step(0.0, x) * step(x, width * typed);
        float cursor = step(row, 0.5) * step(abs(x - width * typed - 0.012), 0.009) * step(0.15, fract(cell.y)) * step(fract(cell.y), 0.85) * step(0.4, fract(t * 1.6) + step(typed, 0.99));
        vec3 ink = mix(vec3(1.0, 0.62, 0.18), vec3(1.0, 0.22, 0.12), step(0.88, kitHash(vec3(n, 8.0, seed))));
        colour = vec3(0.014, 0.009, 0.004) + ink * (text * 0.95 + cursor);
    } else if (mode < 5.5) {
        // Ticker: red lamps in a grid, blocks of text running along.
        vec2 lamp = vUv * vec2(150.0, 9.0) * vec2(crop.z, 1.0);
        float x = floor(lamp.x + time * 14.0);
        float row = floor(lamp.y) - 1.0;
        float letter = floor(x / 6.0);
        float on = step(0.5, kitHash(vec3(mod(x, 6.0), row, kitHash(vec3(letter, 4.0, 0.0)) * 40.0))) * step(mod(x, 6.0), 4.5) * step(0.0, row) * step(row, 6.5) * step(0.2, kitHash(vec3(floor(letter / 6.0) * 3.0 + letter, 4.0, 7.0)));
        float bulb = smoothstep(0.5, 0.25, length(fract(lamp) - 0.5));
        colour = vec3(0.025, 0.002, 0.001) + vec3(1.0, 0.16, 0.05) * bulb * (on * 1.05 + 0.05);
    } else if (mode < 6.5) {
        // Seismographs: three pens on moving paper, one of them in trouble.
        float lane = floor(vUv.y * 3.0);
        float at = vUv.x * 26.0 - t * 2.2;
        float shake = 0.12 + 0.9 * pow(kitNoise(vec3(vUv.x * 2.2 - t * 0.186, lane * 5.0, seed)), 3.0) * (1.0 + step(0.5, lane) * step(lane, 1.5) * 1.6);
        float pen = (kitNoise(vec3(at * 2.0, lane, 0.0)) + 0.5 * kitNoise(vec3(at * 5.0, lane, 1.0)) - 0.75) * shake;
        float d = fract(vUv.y * 3.0) - 0.5 - pen;
        vec2 grid = abs(fract(vec2(vUv.x * 13.0 - t * 1.1, vUv.y * 12.0)) - 0.5);
        colour = vec3(0.02, 0.008, 0.002) + vec3(0.2, 0.08, 0.02) * smoothstep(0.46, 0.5, max(grid.x, grid.y));
        colour += mix(vec3(1.0, 0.6, 0.2), vec3(1.0, 0.25, 0.1), step(0.5, lane) * step(lane, 1.5)) * (line(d, 0.012) + 0.25 * smoothstep(0.12, 0.0, abs(d))) + vec3(0.3, 0.12, 0.03) * line(fract(vUv.y * 3.0) - 0.02, 0.006);
    } else {
        // The rocket: its tanks topping up and boiling off, and the state of each stage.
        vec2 q = p - vec2(0.42, 0.5);
        float body = 0.085 * smoothstep(0.44, 0.24, q.y) * step(-0.36, q.y);
        float fin = step(-0.4, q.y) * step(q.y, -0.2) * step(abs(q.x), 0.085 + (-0.2 - q.y) * 0.35);
        float inside = step(abs(q.x), body);
        vec3 ink = vec3(0.35, 0.85, 1.0);
        colour = vec3(0.003, 0.014, 0.024) + ink * 0.13 * max(inside, fin) + ink * line(abs(q.x) - body, 0.004) * step(-0.36, q.y) * step(q.y, 0.42);
        float tank = step(0.0, fract((q.y + 0.34) * 3.6) - 0.08) * step(q.y, 0.2) * step(-0.34, q.y) * step(abs(q.x), 0.068);
        float which = floor((q.y + 0.34) * 3.6);
        float fill = 0.55 + 0.4 * sin(t * 0.11 + which * 2.0) + 0.02 * sin(q.x * 60.0 + t * 3.0);
        colour += mix(ink, vec3(1.0, 0.55, 0.2), step(0.5, which) * step(which, 1.5)) * tank * step(fract((q.y + 0.34) * 3.6), fill) * 0.7;
        float row = floor(vUv.y * 9.0);
        float label = glyphs((p - vec2(0.72, 0.0)) * vec2(26.0, 18.0), seed + row) * step(0.72, p.x) * step(p.x, 1.1 + 0.12 * kitHash(vec3(row, 1.0, 1.0))) * step(0.5, fract(vUv.y * 9.0));
        float lamp = smoothstep(0.022, 0.014, length(vec2(p.x - 1.34, (fract(vUv.y * 9.0) - 0.72) / 9.0)));
        float ok = step(0.2, kitHash(vec3(row, floor(t * 0.25 + row * 0.37), 5.0)));
        colour += ink * label * 0.8 + mix(vec3(1.0, 0.25, 0.1) * step(0.5, fract(t * 1.5)), vec3(0.2, 1.0, 0.45), ok) * lamp;
    }
    if (alarm > 0.0) {
        // Red alert: everything washed red, a band of warning chevrons
        // scrolling across the middle, the whole screen blinking.
        float blink = step(0.4, fract(time * 1.8));
        float chevron = step(0.5, fract(vUv.x * 5.0 + abs(vUv.y - 0.5) * 3.0 - time * 1.4));
        float band = step(abs(vUv.y - 0.5), 0.2);
        vec3 warning = mix(vec3(0.3, 0.0, 0.0), vec3(1.0, 0.1, 0.04), chevron * band) + vec3(0.6, 0.04, 0.02) * blink * (1.0 - band);
        colour = mix(colour, colour * vec3(1.2, 0.15, 0.1) * 0.5 + warning, alarm * (0.55 + 0.45 * blink));
    }
    // The tube: scan lines, a slow roll of brightness, darker corners, a catch of light on the glass.
    colour *= 1.0 - 0.16 * (0.5 + 0.5 * sin(vUv.y * 420.0));
    colour *= 0.94 + 0.12 * exp(-pow((fract(vUv.y + t * 0.11) - 0.5) * 7.0, 2.0));
    colour *= 1.0 - 0.6 * pow(length(vScreenUv - 0.5) * 1.3, 3.0);
    colour += vec3(0.02, 0.018, 0.016) * smoothstep(0.35, 0.0, abs(vScreenUv.x * 0.6 + vScreenUv.y - 1.15));
    // Fillers beside an odd-shaped photo (told by their dull tint) stay well in the background.
gl_FragColor = vec4(colour, 1.0);
gl_FragColor.rgb *= mix(calm, 1.0, alarm) * (tint.r < 0.2 ? 0.3 : 1.0);
    #include <colorspace_fragment>
}`

const PLAIN_VERTEX = 'varying vec2 vUv; varying float vSide; void main(){ vUv = uv; vSide = sign((modelMatrix * vec4(position, 1.0)).x); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'

// Activity lamps over the racks' fronts (three racks of the front's UVs, see
// ServerRacks): power lamps steady, drives and links chattering in bursts as
// jobs pass from rack to rack, and here and there a fault.
const RACK_LAMPS = /* glsl */`
uniform float time; uniform float alarm; varying vec2 vUv; varying float vSide;
${GLSL_NOISE}
void main() {
    float rack = floor(vUv.x * 4.0);
    vec2 px = vec2(fract(vUv.x * 4.0) * 256.0, vUv.y * 1024.0);
    float unit = floor(px.y / 16.0);
    float up = fract(px.y / 16.0) * 16.0;
    float id = unit + rack * 90.0 + vSide * 500.0;
    vec3 colour = vec3(0.0);
    float lit = step(0.22, kitHash(vec3(id, 1.0, 1.0))) * step(3.0, unit) * step(unit, 60.0);
    // A wave of work climbing the rack.
    float load = smoothstep(0.35, 0.8, kitNoise(vec3(unit * 0.12 - time * 0.9, rack * 3.0 + vSide, time * 0.25)));
    float lamp = floor((px.x - 188.0) / 8.0);
    if (px.x > 188.0 && lamp < 5.0) {
        vec2 q = vec2(px.x - 188.0 - lamp * 8.0 - 4.0, up - 8.0);
        float spot = smoothstep(3.2, 1.8, length(q * vec2(1.0, 0.8)));
        float halo = exp(-dot(q, q) * 0.045) * 0.22;
        float h = kitHash(vec3(id, lamp, 2.0));
        float chatter = step(1.0 - 0.75 * load, kitHash(vec3(id, lamp, floor(time * (9.0 + 9.0 * h)))));
        float on; vec3 tone;
        if (lamp < 0.5) { on = 1.0; tone = vec3(0.12, 1.0, 0.35); }
        else if (lamp < 1.5) { on = chatter; tone = vec3(0.2, 1.0, 0.45); }
        else if (lamp < 2.5) { on = chatter * step(0.45, h); tone = vec3(1.0, 0.55, 0.08); }
        else if (lamp < 3.5) { on = step(0.35, h) * (0.55 + 0.45 * sin(time * (0.8 + h) + h * 30.0)); tone = vec3(0.15, 0.6, 1.0); }
        else { on = step(0.93, h) * step(0.5, fract(time * 0.9 + h * 9.0)); tone = vec3(1.0, 0.12, 0.05); }
        colour = mix(tone, vec3(1.0, 0.1, 0.04), alarm) * (spot * 1.5 + halo) * mix(on, step(0.5, fract(time * 1.8 + unit * 0.04)), alarm) * lit;
    } else if (px.x > 34.0 && px.x < 178.0) {
        // Drive lamps under the bays.
        float bay = floor((px.x - 34.0) / 18.0);
        vec2 q = vec2(px.x - 34.0 - bay * 18.0 - 7.0, up - 3.0);
        float disk = step(0.6, kitHash(vec3(id, 5.0, 1.0)));
        float busy = step(1.0 - 0.6 * load, kitHash(vec3(id, bay, floor(time * 11.0 + bay))));
        colour = vec3(0.1, 0.75, 1.0) * smoothstep(2.6, 1.2, length(q)) * disk * lit * (0.16 + busy) * (1.0 - alarm);
    }
    gl_FragColor = vec4(colour, 1.0);
    #include <colorspace_fragment>
}`
export const rackLampMaterial = () => new THREE.ShaderMaterial({ uniforms: { time: { value: 0 }, alarm: { value: 0 } }, vertexShader: PLAIN_VERTEX, fragmentShader: RACK_LAMPS,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, userData: { batch: true } })

// The control desks: modules side by side, each a plate of its own with
// square keys, toggles under lamps, faders or a dial, labelled and lit.
const MODULE = 256
export const consoleTexture = () => paintedTexture('lair-console-2', 1024, (context, size, random) => {
    context.fillStyle = '#0c0d10'
    context.fillRect(0, 0, size, size)
    const lamps = ['#ff3b30', '#ffb020', '#38e8ff', '#6dff8a', '#fff2dc']
    const plate = (x, y, w, h) => {
        context.fillStyle = '#17191d'; context.fillRect(x + 5, y + 5, w - 10, h - 10)
        context.fillStyle = 'rgba(255,255,255,0.09)'; context.fillRect(x + 5, y + 5, w - 10, 2)
        context.fillStyle = '#000'; context.fillRect(x + 5, y + h - 7, w - 10, 2)
        for (const [sx, sy] of [[14, 14], [w - 14, 14], [14, h - 14], [w - 14, h - 14]]) { context.fillStyle = '#3c4046'; context.beginPath(); context.arc(x + sx, y + sy, 3.4, 0, 7); context.fill() }
    }
    const label = (x, y, w) => {
        context.fillStyle = 'rgba(214,206,190,0.5)'
        for (let at = 0; at < w; at += 5 + random() * 7) context.fillRect(x + at, y, 3 + random() * 3, 4)
    }
    const key = (x, y, w, h, colour, level) => {
        context.fillStyle = '#050506'; context.fillRect(x - 3, y - 3, w + 6, h + 6)
        context.globalAlpha = level; context.fillStyle = colour; context.fillRect(x, y, w, h)
        context.globalAlpha = level * 0.5; context.fillStyle = '#ffffff'; context.fillRect(x + 2, y + 2, w - 4, h * 0.3)
        context.globalAlpha = 1
    }
    for (let column = 0; column < 4; column += 1) for (let row = 0; row < 4; row += 1) {
        const x = column * MODULE
        const y = row * MODULE
        plate(x, y, MODULE, MODULE)
        const kind = (column * 3 + row * 2 + Math.floor(random() * 2)) % 4
        label(x + 30, y + 24, 80 + random() * 80)
        if (kind === 0) {
            const colour = lamps[Math.floor(random() * 5)]
            for (let r = 0; r < 4; r += 1) for (let c = 0; c < 5; c += 1) key(x + 28 + c * 42, y + 46 + r * 48, 32, 34, random() < 0.72 ? '#5a4636' : colour, random() < 0.25 ? 0.95 : 0.4)
        } else if (kind === 1) {
            for (let c = 0; c < 5; c += 1) {
                const at = x + 40 + c * 44
                context.fillStyle = lamps[Math.floor(random() * 5)]; context.globalAlpha = 0.9
                context.beginPath(); context.arc(at, y + 56, 7, 0, 7); context.fill(); context.globalAlpha = 1
                context.fillStyle = '#030304'; context.fillRect(at - 5, y + 78, 10, 130)
                context.fillStyle = 'rgba(214,206,190,0.35)'
                for (let tick = 0; tick < 9; tick += 1) context.fillRect(at + 9, y + 82 + tick * 15, tick % 4 ? 5 : 10, 2)
                context.fillStyle = '#8d9198'; context.fillRect(at - 13, y + 86 + random() * 100, 26, 16)
            }
        } else if (kind === 2) {
            for (let r = 0; r < 2; r += 1) for (let c = 0; c < 2; c += 1) {
                const at = [x + 76 + c * 104, y + 88 + r * 98]
                context.fillStyle = '#8f7a54'; context.beginPath(); context.arc(...at, 38, 0, 7); context.fill()
                context.strokeStyle = '#2a2420'; context.lineWidth = 3
                for (let tick = 0; tick < 11; tick += 1) { const a = 2.5 + tick / 10 * 4.4; context.beginPath(); context.moveTo(at[0] + Math.cos(a) * 34, at[1] + Math.sin(a) * 34); context.lineTo(at[0] + Math.cos(a) * 26, at[1] + Math.sin(a) * 26); context.stroke() }
                const a = 2.7 + random() * 3.8
                context.strokeStyle = '#b8210f'; context.lineWidth = 4; context.beginPath(); context.moveTo(...at); context.lineTo(at[0] + Math.cos(a) * 29, at[1] + Math.sin(a) * 29); context.stroke()
                context.strokeStyle = '#4b5057'; context.lineWidth = 6; context.beginPath(); context.arc(...at, 41, 0, 7); context.stroke()
            }
        } else {
            for (let r = 0; r < 3; r += 1) for (let c = 0; c < 4; c += 1) {
                const at = [x + 48 + c * 54, y + 74 + r * 62]
                const colour = lamps[Math.floor(random() * 5)]
                context.fillStyle = '#050506'; context.beginPath(); context.arc(...at, 19, 0, 7); context.fill()
                context.fillStyle = colour; context.globalAlpha = random() < 0.45 ? 0.95 : 0.22
                context.beginPath(); context.arc(...at, 14, 0, 7); context.fill()
                context.globalAlpha = 1
                label(at[0] - 16, at[1] + 26, 30)
            }
        }
    }
})
export const CONSOLE_TILE = 1.15

// The keys and lamps that are at work: patches of the desk's own picture
// brighten and go, each cell when it pleases, a run of them now and then.
const CONSOLE_LAMPS = /* glsl */`
uniform sampler2D map; uniform float time; uniform vec3 tone; uniform float alarm; varying vec2 vUv; varying float vSide;
${GLSL_NOISE}
void main() {
    vec3 lamp = texture2D(map, vUv).rgb;
    vec2 cell = floor(vUv * vec2(20.0, 20.0));
    float h = kitHash(vec3(cell, 1.0));
    float rate = 0.35 + 1.6 * kitHash(vec3(cell, 2.0));
    float beat = kitHash(vec3(cell, floor(time * rate + h * 9.0)));
    float edge = fract(time * rate + h * 9.0);
    float on = step(0.72, beat) * smoothstep(0.0, 0.08, edge) * smoothstep(1.0, 0.7, edge);
    // A run of tests along the desk.
    float run = exp(-pow((fract(vUv.x * 0.13 - time * 0.055) - 0.5) * 26.0, 2.0));
    float bright = smoothstep(0.12, 0.6, max(lamp.r, max(lamp.g, lamp.b)));
    vec3 colour = lamp * tone * bright * (on * 1.1 + run * 0.8);
    colour = mix(colour, vec3(1.0, 0.08, 0.03) * bright * (0.5 + 0.9 * step(0.5, fract(time * 1.8 + cell.x * 0.05))), alarm);
    gl_FragColor = vec4(colour, 1.0);
    #include <colorspace_fragment>
}`
export const consoleLampMaterial = map => new THREE.ShaderMaterial({ uniforms: { map: { value: map }, time: { value: 0 }, alarm: { value: 0 }, tone: { value: new THREE.Color('#ffffff') } },
    vertexShader: PLAIN_VERTEX, fragmentShader: CONSOLE_LAMPS, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, userData: { batch: true } })
