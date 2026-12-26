import { GLSL_NOISE } from '../kit'

// All that moves in the reef by itself, by one lit shader with a switch: what
// swims (ReefCreatures) and what sways, rooted, in the current (kelp, grass,
// sea fans, anemones: ReefTheme's swayMaterial). Lit shaders are the dearest a
// room builds, and these two differ only in how they bend and in the light
// that slides over a fish's back.
const VERTEX_PARS = /* glsl */`
uniform float reefSwims; uniform float time; uniform float swayAmount; uniform float swaySpeed;
attribute vec3 flex; attribute vec4 swim; varying vec3 vSwim;`
const VERTEX = /* glsl */`
if (reefSwims > 0.5) {
float swimWave = sin(swim.x - flex.z);
transformed.x += flex.x * swim.y * swimWave + swim.w * position.z * abs(position.z);
transformed.y += flex.y * swim.z * swimWave;
// A limb swung up or down reaches less far out.
transformed.x *= 1.0 - 0.1 * abs(flex.y * swim.z * swimWave);
} else {
vec3 swayRoot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
float swayHeight = max(position.y, 0.0);
// (However strong the current, a blade is only so long: it bows, it does not lie down.)
float swayBend = min(swayHeight * swayHeight * swayAmount, swayHeight * 0.36);
// One current through all of it: a long swell rolling across the sea floor, so a
// whole bed leans over together, the next a moment later, and all lift back in
// the slack. Its tops follow after their roots; each has a flutter of its own.
float swell = time * 0.62 - dot(swayRoot.xz, vec2(0.086, 0.05)) - position.y * 0.1;
float swayPush = 0.55 + 1.05 * (sin(swell) + 0.35 * sin(swell * 2.3 + 0.8)) * (0.75 + 0.25 * sin(time * 0.11));
vec3 swayWay = normalize(transpose(mat3(instanceMatrix)) * vec3(0.86, 0.0, 0.5));
float swayTime = time * swaySpeed * 1.6 + swayRoot.x * 1.3 + swayRoot.z * 1.7;
transformed += swayWay * swayPush * swayBend;
transformed.x += sin(swayTime + position.y * 2.2) * swayBend * 0.22;
transformed.z += sin(swayTime * 0.8 + position.y * 1.7 + 1.3) * swayBend * 0.18;
transformed.y -= 0.35 * abs(swayPush) * swayBend;
}`
const FRAGMENT = /* glsl */`
if (reefSwims > 0.5) {
// The light the surface nets together slides over every back; the sea lights the rest.
vec3 swimFace = inverseTransformDirection(normal, viewMatrix);
vec2 swimAt = vSwim.xz * 1.5 + vSwim.y * 0.4 + 0.5 * vec2(kitNoise(vec3(vSwim.xz * 1.1, swimTime * 0.4)), kitNoise(vec3(vSwim.xz * 1.1 + 6.0, swimTime * 0.4)));
float swimNet = pow(1.0 - abs(kitNoise(vec3(swimAt * 1.6, swimTime * 0.55)) * 2.0 - 1.0), 6.0);
totalEmissiveRadiance += diffuseColor.rgb * (vec3(0.1, 0.15, 0.17) + vec3(0.05, 0.12, 0.13) * (0.5 + 0.5 * swimFace.y)) * (0.45 + 0.55 * swimLight);
totalEmissiveRadiance += (diffuseColor.rgb * 0.8 + 0.12) * vec3(0.5, 0.95, 1.0) * swimNet * max(swimFace.y, 0.0) * swimLight * 0.5;
float swimEdge = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);
totalEmissiveRadiance += vec3(0.05, 0.75, 0.8) * swimTide * (swimEdge * 0.9 + 1.6 * step(0.8, kitNoise(vSwim * 17.0 + swimTime * 0.8)));
}`

const still = value => ({ value })
// `swims`: { time, light, tide }, uniforms every swimmer shares; or `sways`: { amount, speed }.
// (The line breaks after each include stay written out: a build trims the ones a
// piece of shader starts with, and its first line would join the include's last.)
export function reefMoves(material, { swims = null, sways = null }) {
    material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, {
            reefSwims: still(swims ? 1 : 0), time: still(0), swayAmount: still(sways?.amount ?? 0), swaySpeed: still(sways?.speed ?? 0),
            swimTime: swims?.time ?? still(0), swimLight: swims?.light ?? still(0), swimTide: swims?.tide ?? still(0),
        })
        material.userData.shader = shader
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX}`)
            .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSwim = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nuniform float reefSwims; uniform float swimTime; uniform float swimLight; uniform float swimTide; varying vec3 vSwim;\n${GLSL_NOISE}`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAGMENT}`)
    }
    material.customProgramCacheKey = () => 'reef-moves'
    return material
}
