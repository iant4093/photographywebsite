import * as THREE from 'three'
import { GLSL_NOISE } from '../kit'
import { oneShader } from './roomShaders'
import { HOLOGRAM, HOLOGRAM_VERTEX, PLANET, RINGS, STATION_HOLO, STATION_SCREEN, TABLE, TOOLS } from './starshipDisplays'

// The Observation Deck's own shaders, in five families (roomShaders.js): what
// is drawn in the same way is one program with a switch.

const PLAIN = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
const WORLD_VERTEX = `varying vec2 vUv; varying vec3 vWorld;
void main(){ vUv = uv; vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }`
const LIBRARIES = [TOOLS, GLSL_NOISE]
const light = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }

// ------------------------------------------------------------------ in the glass

// The screens carry a per-screen `seed` (Stations).
const SCREEN_VERTEX = `attribute float seed; varying vec2 vUv; varying vec3 vWorld; varying float vSeed;
void main(){ vUv = uv; vSeed = seed; vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }`
// (By itself: eight pictures are as much as one shader should carry.)
const screenShader = oneShader({ screen: { vertex: SCREEN_VERTEX, fragment: STATION_SCREEN } }, { libraries: LIBRARIES, culled: true })
export const screenMaterial = () => screenShader('screen', { uniforms: { time: { value: 0 }, scan: { value: 99 }, origin: { value: new THREE.Vector3() } } })

// ------------------------------------------------------------------ thin light

// Keys at work over the desk's picture: some flick on and off, each in its own time.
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

// The scan over the floating displays: a line sweeps down each one, then a
// contact is marked, an amber ring pulsing somewhere on the readout.
const SCAN_OVERLAY = /* glsl */`uniform float scan; uniform vec3 origin; varying vec2 vUv; varying vec3 vWorld; ${GLSL_NOISE}
void main(){
    float t = scan - distance(vWorld.xz, origin.xz) * 0.06;
    float d = vUv.y - (1.0 - t / 0.9);
    float edge = smoothstep(0.0, 0.04, vUv.x) * smoothstep(1.0, 0.96, vUv.x);
    float sweep = (exp(-pow(d / 0.018, 2.0)) * 1.5 + step(0.0, d) * exp(-d * 5.0) * 0.3) * step(0.0, t) * (1.0 - smoothstep(0.9, 1.3, t));
    vec2 seed = floor(vWorld.xz * 0.5);
    vec2 contact = vec2(0.55 + 0.3 * kitHash(vec3(seed, 1.0)), 0.3 + 0.4 * kitHash(vec3(seed, 2.0)));
    float r = length((vUv - contact) * vec2(2.0, 1.0));
    float pulse = fract((t - 0.9) * 1.4);
    float ring = smoothstep(0.02, 0.0, abs(r - 0.04 - pulse * 0.16)) * (1.0 - pulse) + smoothstep(0.03, 0.018, r);
    float found = step(0.9, t) * (1.0 - smoothstep(2.6, 3.2, t));
    gl_FragColor = vec4(vec3(0.5, 0.95, 1.0) * sweep * edge + vec3(1.0, 0.62, 0.2) * ring * found * 1.6, 1.0);
}`

// A sensor ping: a ring racing out across the deck from the station.
const SCAN_PING = /* glsl */`uniform float scan; uniform vec3 origin; varying vec2 vUv; varying vec3 vWorld;
void main(){
    float r = distance(vWorld.xz, origin.xz);
    float front = scan * 10.0;
    float ring = exp(-pow((r - front) / 0.1, 2.0)) + step(r, front) * exp(-(front - r) * 0.9) * 0.18;
    float fade = (1.0 - smoothstep(1.0, 1.7, scan)) * smoothstep(0.3, 0.8, r);
    gl_FragColor = vec4(vec3(0.3, 0.85, 1.0) * ring * fade, 1.0);
}`

// Plasma climbing the core's glass: twisted ropes of light round a white-hot heart,
// with a knot of charge riding up each column in its own time.
const CORE_VERTEX = /* glsl */`varying vec2 vUv; varying vec3 vPlace; varying vec3 vNormalView; varying vec3 vView;
void main(){ vUv = uv; vPlace = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz); vNormalView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`
const CORE_FRAGMENT = /* glsl */`uniform float flow; uniform float power; uniform vec3 colour; varying vec2 vUv; varying vec3 vPlace; varying vec3 vNormalView; varying vec3 vView;
${GLSL_NOISE}
void main(){
    float column = floor(vPlace.x * 1.25 + 20.0);
    float facing = abs(dot(vNormalView, vView));
    float climb = vPlace.y * 1.6 - flow * (0.9 + 0.25 * kitHash(vec3(column, 1.0, 2.0)));
    float turn = vUv.x * 6.2832;
    float rope = pow(0.5 + 0.5 * sin(turn * 2.0 + climb * 2.4 + 2.0 * kitNoise(vec3(climb, column, 0.0))), 4.0) + 0.7 * pow(0.5 + 0.5 * sin(turn * 3.0 - climb * 1.7), 7.0);
    float cloud = kitNoise(vec3(vUv.x * 5.0, climb * 1.3, column));
    float heart = pow(facing, 3.0);
    float knot = exp(-pow((fract((vUv.y - flow * 0.11) * 0.8 + column * 0.37) - 0.5) * 14.0, 2.0));
    float glass = pow(1.0 - facing, 3.0);
    float ends = smoothstep(0.0, 0.07, vUv.y) * smoothstep(1.0, 0.93, vUv.y);
    vec3 light = colour * (0.05 + 0.8 * rope * facing + 0.4 * cloud * cloud * heart) + vec3(0.75, 0.95, 1.0) * (rope * rope * heart * 0.3 + knot * heart * (0.5 + cloud)) + vec3(0.35, 0.5, 0.6) * glass * 0.5;
    gl_FragColor = vec4(light * power + vec3(0.6, 0.9, 1.0) * (1.0 - ends) * 0.5 * power, 1.0);
    #include <colorspace_fragment>
}`
// The holotable's glass is drawn with them.
const TABLE_VERTEX = 'varying vec2 vAt; void main(){ vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
const lightShader = oneShader({
    keys: { vertex: WORLD_VERTEX, fragment: KEYS }, runway: { vertex: WORLD_VERTEX, fragment: RUNWAY }, holo: { vertex: WORLD_VERTEX, fragment: STATION_HOLO },
    overlay: { vertex: WORLD_VERTEX, fragment: SCAN_OVERLAY }, ping: { vertex: WORLD_VERTEX, fragment: SCAN_PING }, core: { vertex: CORE_VERTEX, fragment: CORE_FRAGMENT }, table: { vertex: TABLE_VERTEX, fragment: TABLE },
}, { libraries: LIBRARIES })
export const keyLampMaterial = map => lightShader('keys', { ...light, uniforms: { map: { value: map }, time: { value: 0 } }, polygonOffset: true, polygonOffsetFactor: -2 })
export const tableMaterial = () => lightShader('table', { uniforms: { time: { value: 0 }, busy: { value: 0 }, speaking: { value: 0 }, voice: { value: 0 } } })
export const runwayMaterial = colour => lightShader('runway', { uniforms: { travel: { value: 0 }, colour: { value: colour } } })
export const stationHoloMaterial = time => lightShader('holo', { ...light, side: THREE.DoubleSide, uniforms: { time, level: { value: 0.9 } } })
export const scanOverlayMaterial = ({ scan, origin }) => lightShader('overlay', { ...light, side: THREE.DoubleSide, uniforms: { scan, origin } })
export const scanPingMaterial = ({ scan, origin }) => lightShader('ping', { ...light, uniforms: { scan, origin } })
export const coreMaterial = () => lightShader('core', { uniforms: { flow: { value: 0 }, power: { value: 1 }, colour: { value: new THREE.Color('#1c9dff') } } })

// ------------------------------------------------------------------ holograms

// (Everything made of it is a repeated piece, if only of one: see Hologram.)
const hologramShader = oneShader({ hologram: { vertex: HOLOGRAM_VERTEX, fragment: HOLOGRAM } }, { libraries: LIBRARIES })
export const hologramMaterial = (colour, globe = false) => hologramShader('hologram', { ...light, side: globe ? THREE.DoubleSide : THREE.FrontSide,
    uniforms: { time: { value: 0 }, opacity: { value: 1 }, colour: { value: new THREE.Color(colour) }, globe: { value: globe ? 1 : 0 } } })

// ------------------------------------------------------------------ outside

// Hyperspace: a long tube of streaking starlight round the ship, seen through
// the windows. Lanes of dashes race astern; `warp` stretches them from points
// into long streaks with bright heads, and tints the tube blue.
// How far the far end has wandered off, by the distance travelled (Hyperspace moves its bloom the same way).
const WIND = 'vec2(34.0 * sin(travel * 0.0021), 20.0 * sin(travel * 0.0033 + 1.0))'
const TUNNEL = /* glsl */`uniform float travel; uniform float warp; uniform float opacity; varying vec2 vUv; ${GLSL_NOISE}
// One depth of starlight: \`lanes\` round the tube, each star its own length, brightness and pace.
vec3 stars(float lanes, float pace, float thin, float seed) {
    float u = vUv.x * lanes; float lane = floor(u);
    float h = kitHash(vec3(lane, 1.3, seed)); float g = kitHash(vec3(lane, 2.9, seed));
    float q = (vUv.y * 220.0 - travel * pace * (0.6 + 0.8 * h)) / (18.0 + 34.0 * g) + h * 17.0;
    float f = fract(q); float star = kitHash(vec3(lane, floor(q), seed + 2.0));
    float len = mix(0.012, 0.35 + 0.6 * g, warp);
    float streak = smoothstep(1.0 - len, 1.0, f) * (1.0 - smoothstep(0.992, 1.0, f));
    float across = abs(fract(u) - 0.5 - 0.3 * (g - 0.5));
    // Each splits a little, blue before and gold behind, as it is drawn out.
    float body = smoothstep(thin * (0.35 + 0.65 * streak), 0.0, across);
    vec3 tint = mix(vec3(0.35, 0.55, 1.0), vec3(1.0, 0.86, 0.7), pow(streak, 5.0) * (0.4 + 0.6 * h));
    return tint * body * streak * streak * step(0.5, star) * (0.4 + 1.9 * star * star * star);
}
void main(){
    float far = smoothstep(0.0, 0.35, vUv.y);
    vec3 colour = stars(230.0, 1.0, 0.2, 3.0) * 1.6 + stars(610.0, 0.7, 0.3, 11.0) * 0.8 + stars(97.0, 1.5, 0.075, 23.0) * 2.4;
    // Folded space: sheets of blue and violet wrung round the tube.
    float a = vUv.x * 6.28318 + vUv.y * 2.2 - travel * 0.0011;
    float wisp = kitNoise(vec3(cos(a) * 2.4, sin(a) * 2.4, vUv.y * 5.0 - travel * 0.008)) * 0.6 + kitNoise(vec3(cos(a) * 7.0, sin(a) * 7.0, vUv.y * 13.0 - travel * 0.02)) * 0.4;
    colour += (mix(vec3(0.005, 0.02, 0.11), vec3(0.12, 0.3, 0.95), smoothstep(0.4, 0.85, wisp)) + vec3(0.34, 0.07, 0.5) * smoothstep(0.55, 0.9, 1.0 - wisp)) * warp;
    // Every so often a fold goes by: a hoop of light down the whole length of the tube, bright at its lip.
    float fold = fract(vUv.y * 0.8 - travel * 0.0024);
    colour *= 1.0 + 1.6 * exp(-fold * 9.0) * warp;
    colour += vec3(0.25, 0.5, 1.0) * exp(-fold * 60.0) * (0.35 + 0.65 * wisp) * warp;
    gl_FragColor = vec4(colour * far, opacity);
}`
// The way ahead winds, and the tube with it: hardly at all by the ship, far over at the end of it.
const TUNNEL_VERTEX = /* glsl */`varying vec2 vUv; uniform float travel; uniform float warp; void main(){ vUv = uv; float ahead = clamp(0.5 - position.z / 220.0, 0.0, 1.0);
vec3 p = position; p.xy += ${WIND} * ahead * ahead * warp; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`

// A comet's tail.
const TAIL_FRAGMENT = /* glsl */`
uniform float opacity; uniform float time; varying vec2 vUv;
${GLSL_NOISE}
void main() {
    // u: 0 at the head, 1 at the tail's end; v across it.
    float u = vUv.x;
    float across = abs(vUv.y - 0.5) * 2.0;
    float width = mix(0.18, 1.0, pow(u, 0.6));
    float body = smoothstep(width, 0.0, across) * pow(1.0 - u, 1.4);
    float streaks = 0.7 + 0.3 * kitNoise(vec3(u * 6.0 - time * 0.05, vUv.y * 18.0, 0.0));
    vec3 colour = mix(vec3(0.75, 0.9, 1.0), vec3(0.35, 0.55, 1.0), u);
    gl_FragColor = vec4(colour, body * streaks * opacity * 0.9);
}`
const RINGS_VERTEX = 'varying vec2 vPosition; void main(){ vPosition = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
// The air round a world, seen edge on.
const RIM_VERTEX = 'varying vec3 vNormalView; void main(){ vNormalView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
const RIM = /* glsl */`varying vec3 vNormalView; uniform vec3 colour; uniform float opacity;
void main() { float rim = pow(1.0 - abs(vNormalView.z), 3.0); gl_FragColor = vec4(colour * rim, rim * opacity); }`
const voidShader = oneShader({ tunnel: { vertex: TUNNEL_VERTEX, fragment: TUNNEL }, tail: { vertex: PLAIN, fragment: TAIL_FRAGMENT }, rings: { vertex: RINGS_VERTEX, fragment: RINGS }, rim: { vertex: RIM_VERTEX, fragment: RIM } })
export const tunnelMaterial = () => voidShader('tunnel', { ...light, side: THREE.BackSide, uniforms: { travel: { value: 0 }, warp: { value: 0 }, opacity: { value: 0 } } })
export const tailMaterial = () => voidShader('tail', { ...light, side: THREE.DoubleSide, uniforms: { opacity: { value: 0 }, time: { value: 0 } } })
export const ringsMaterial = () => voidShader('rings', { transparent: true, depthWrite: false, side: THREE.DoubleSide })
export const rimMaterial = (colour, strength) => voidShader('rim', { ...light, side: THREE.BackSide, uniforms: { colour: { value: new THREE.Color(colour).multiplyScalar(strength) }, opacity: { value: 1 } } })

const WORLD_FRAGMENT = /* glsl */`
uniform float time; uniform vec3 sunDirection; varying vec3 vNormalWorld; varying vec3 vLocal;
${GLSL_NOISE}
void main() {
    vec3 p = normalize(vLocal);
    // Dark seas under plates of blue ice, the ice split by long rust-stained cracks.
    float land = kitFbm(p * 2.3 + 4.0);
    float grain = kitFbm(p * 11.0 + land * 3.0);
    float ice = smoothstep(0.44, 0.54, land + (grain - 0.5) * 0.25);
    vec3 colour = mix(vec3(0.004, 0.03, 0.085), vec3(0.16, 0.34, 0.46) * (0.55 + 0.9 * grain), ice);
    float crack = min(abs(kitNoise(p * 7.0 + grain) - 0.5), abs(kitNoise(p * 13.0 + 7.0) - 0.5) * 1.4);
    colour = mix(colour, vec3(0.3, 0.1, 0.035), smoothstep(0.035, 0.004, crack) * ice * 0.85);
    // Snow at the poles, ragged at its edge.
    colour = mix(colour, vec3(0.62, 0.7, 0.78), smoothstep(0.7, 0.84, abs(p.y) + (grain - 0.5) * 0.3));
    // Weather: bands of cloud drawn into long curls, their shadow a little to one side.
    vec3 wind = p + 0.16 * vec3(kitNoise(p * 3.0 + time * 0.01), 0.0, kitNoise(p * 3.0 + 8.0));
    float cloud = smoothstep(0.5, 0.74, kitFbm(vec3(wind.x * 3.0 + time * 0.012, wind.y * 7.5, wind.z * 3.0)));
    colour = mix(colour, vec3(0.6, 0.68, 0.76), cloud * 0.85);
    float day = dot(normalize(vNormalWorld), sunDirection);
    float light = smoothstep(-0.03, 0.85, day);
    colour *= 0.008 + 0.8 * light;
    // Sunset round the terminator, and lights on the ice in the dark.
    colour += vec3(0.55, 0.16, 0.05) * smoothstep(0.16, 0.0, abs(day - 0.03)) * (0.12 + 0.3 * cloud);
    colour += vec3(1.0, 0.62, 0.25) * smoothstep(0.02, -0.12, day) * ice * step(0.84, kitNoise(p * 60.0)) * smoothstep(0.5, 0.7, kitNoise(p * 8.0)) * 0.9;
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`
const GLOBE_VERTEX = 'varying vec3 vNormalWorld; varying vec3 vLocal; void main(){ vLocal = position; vNormalWorld = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
const worldShader = oneShader({ planet: { vertex: GLOBE_VERTEX, fragment: PLANET }, ice: { vertex: GLOBE_VERTEX, fragment: WORLD_FRAGMENT } }, { culled: true })
// `name`: 'planet' (the gas giant) or 'ice' (the one that slides past).
export const worldMaterial = (name, sunDirection) => worldShader(name, { toneMapped: true, uniforms: { time: { value: 0 }, sunDirection: { value: sunDirection } } })
