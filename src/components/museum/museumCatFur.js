import * as THREE from 'three'
import { museumTouch } from '../../utils/museumLayers'

// Fur drawn as shells: the same part again and again, each copy a little
// further out and combed back, with everything between the hairs cut away.
// The copies are instances (gl_InstanceID says how far out), so each part's
// whole coat is one draw; the cat hides them once hairs would be under a pixel.
export const CAT_FUR_SHELLS = 14
export const CAT_FUR_SHORT_SHELLS = 8

// How it is drawn from how far (m): how many copies of the coat, the long and
// the short, and past the last the plain cat (its parts' far shapes, as
// thick as with a coat on; nothing on it that is under a pixel).
export const CAT_DETAIL = Object.freeze([
    { within: 1.5, long: CAT_FUR_SHELLS, short: CAT_FUR_SHORT_SHELLS },
    { within: 2.6, long: 10, short: 6 },
    { within: 3.7, long: 7, short: 5 },
    { within: 5.2, long: 5, short: 4 },
    { within: Infinity, long: 0, short: 0, plain: true },
])
// Phones show it smaller.
const TOUCH = 0.7
// Back to the finer one only a little nearer, or it would flicker between two.
const SLACK = 0.25
export function catDetailAt(distance, now = null, scale = museumTouch() ? TOUCH : 1) {
    const at = CAT_DETAIL.findIndex((level, index) => distance < level.within * scale - (now !== null && now > index ? SLACK * scale : 0))
    return at < 0 ? CAT_DETAIL.length - 1 : at
}

const NOISE = /* glsl */`
float furHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float furNoise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(furHash(i), furHash(i + vec3(1,0,0)), f.x), mix(furHash(i + vec3(0,1,0)), furHash(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(furHash(i + vec3(0,0,1)), furHash(i + vec3(1,0,1)), f.x), mix(furHash(i + vec3(0,1,1)), furHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`

// `locks`: how many to the usual one (more, and smaller, on the head and paws).
// `length` in metres; `comb` the way the tips lie, in the part's own frame.
export function createCatFurMaterial({ length, comb = [0, 0, -1], shells = CAT_FUR_SHELLS, locks = 1, ...parameters }) {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.86, side: THREE.DoubleSide, ...parameters })
    const uniforms = { furLength: { value: length }, furComb: { value: new THREE.Vector3(...comb).normalize() }, furShells: { value: shells },
        furLocks: { value: locks } }
    material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms)
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec3 furRoot;\nuniform float furLength;\nuniform float furShells;\nuniform vec3 furComb;\nvarying float vFurHeight;\nvarying vec3 vFurRoot;')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
                vFurHeight = (float(gl_InstanceID) + 1.0) / furShells;
                // Parts may be stretched spheres: hairs stay the same length on all of them.
                vec3 furStretch = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
                // Rooted in the skin at rest, so the coat bends with it instead of swimming.
                vFurRoot = furRoot * furStretch;
                vec3 furOut = normalize(normal / furStretch);
                vec3 furLay = furComb - furOut * dot(furComb, furOut);
                transformed += (furOut * vFurHeight * 0.8 + furLay * vFurHeight * vFurHeight * 0.85) * furLength / furStretch;`)
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying float vFurHeight;\nvarying vec3 vFurRoot;\nuniform vec3 furComb;\nuniform float furLocks;\n${NOISE}`)
            .replace('#include <color_fragment>', `#include <color_fragment>
                float furTuft = furNoise(vFurRoot * 130.0);
                float furHair = furNoise(vFurRoot * 880.0) * 0.76 + furTuft * 0.24;
                // Hairs thin toward their tips, and gather in locks: each comes to a
                // point of its own, some well past the rest, so the outline is broken.
                // They lie the way the coat is combed, several times as long as they are wide.
                vec3 furLie = vFurRoot - 0.76 * furComb * dot(vFurRoot, furComb);
                float furLock = furNoise(furLie * 92.0 * furLocks + 5.0) * 0.68 + furNoise(furLie * 230.0 * furLocks) * 0.32;
                // On black, light and dark between the locks looks like holes in the coat:
                // there it is even, thick to the skin, and only the outline is broken.
                float furBlack = 1.0 - smoothstep(0.08, 0.4, max(diffuseColor.r, diffuseColor.g));
                float furReach = mix(mix(0.26, 0.6, furBlack), 1.3, smoothstep(0.3, 0.72, furLock)) * (0.72 + 0.56 * furHair);
                if (vFurHeight > furReach || furHair < 0.3 + 0.3 * vFurHeight) discard;
                float furShade = mix(0.46, 1.5, min(1.0, vFurHeight * 1.25) * (0.5 + 0.8 * furLock)) * (0.62 + 0.72 * furHair);
                float furEven = mix(0.82, 1.16, vFurHeight * (0.7 + 0.6 * furLock)) * (0.86 + 0.28 * furHair);
                diffuseColor.rgb *= mix(furShade, furEven, furBlack);`)
    }
    material.customProgramCacheKey = () => 'museum-cat-fur'
    material.userData.shells = uniforms.furShells
    material.userData.most = shells
    return material
}

const IDENTITY = new THREE.Matrix4()
export function growCatFur(mesh) {
    if (!mesh) return
    for (let index = 0; index < mesh.count; index += 1) mesh.setMatrixAt(index, IDENTITY)
    mesh.instanceMatrix.needsUpdate = true
    mesh.userData.grown = mesh.count
    seenUpClose(mesh)
}
// Drawn only when somebody is near enough to see it.
export function seenUpClose(mesh) {
    if (!mesh) return
    // Never in the way of a click or a look.
    mesh.raycast = () => {}
    mesh.visible = false
    mesh.userData.catFur = true
}
// Shows `cat` at one of the levels of CAT_DETAIL.
export function showCatDetail(cat, index) {
    const { long, short, plain = false } = CAT_DETAIL[index]
    cat.traverse(part => {
        const { catFur, shapes, tiny } = part.userData
        if (catFur) part.visible = long > 0
        if (shapes) part.geometry = plain && shapes[1] ? shapes[1] : shapes[0]
        if (tiny) part.visible = !plain
        if (!part.isInstancedMesh || !long) return
        // Fewer copies, further apart: the coat is as deep as ever. (An ear wears
        // the head's hair, cropped: only the first of its copies.)
        const { shells, most } = part.material.userData
        const copies = most === CAT_FUR_SHELLS ? long : short
        shells.value = copies
        part.count = Math.round(copies * part.userData.grown / most)
    })
}
