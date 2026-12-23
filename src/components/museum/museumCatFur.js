import * as THREE from 'three'

// Fur drawn as shells: the same part again and again, each copy a little
// further out and combed back, with everything between the hairs cut away.
// The copies are instances (gl_InstanceID says how far out), so each part's
// whole coat is one draw; the cat hides them once hairs would be under a pixel.
export const CAT_FUR_SHELLS = 14
export const CAT_FUR_SHORT_SHELLS = 8
export const CAT_FUR_RANGE = 5

const NOISE = /* glsl */`
float furHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float furNoise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(furHash(i), furHash(i + vec3(1,0,0)), f.x), mix(furHash(i + vec3(0,1,0)), furHash(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(furHash(i + vec3(0,0,1)), furHash(i + vec3(1,0,1)), f.x), mix(furHash(i + vec3(0,1,1)), furHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`

// `length` in metres; `comb` the way the tips lie, in the part's own frame.
export function createCatFurMaterial({ length, comb = [0, 0, -1], shells = CAT_FUR_SHELLS, ...parameters }) {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.86, side: THREE.DoubleSide, ...parameters })
    const uniforms = { furLength: { value: length }, furComb: { value: new THREE.Vector3(...comb) }, furShells: { value: shells } }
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
            .replace('#include <common>', `#include <common>\nvarying float vFurHeight;\nvarying vec3 vFurRoot;\n${NOISE}`)
            .replace('#include <color_fragment>', `#include <color_fragment>
                float furTuft = furNoise(vFurRoot * 130.0);
                float furHair = furNoise(vFurRoot * 880.0) * 0.76 + furTuft * 0.24;
                // Hairs thin toward their tips, and gather in locks: each comes to a
                // point of its own, some well past the rest, so the outline is broken.
                float furLock = furNoise(vFurRoot * vec3(74.0, 74.0, 40.0) + 5.0) * 0.72 + furNoise(vFurRoot * vec3(190.0, 190.0, 96.0)) * 0.28;
                float furReach = mix(0.26, 1.3, smoothstep(0.3, 0.72, furLock)) * (0.72 + 0.56 * furHair);
                if (vFurHeight > furReach || furHair < 0.3 + 0.3 * vFurHeight) discard;
                diffuseColor.rgb *= mix(0.46, 1.5, min(1.0, vFurHeight * 1.25) * (0.5 + 0.8 * furLock)) * (0.62 + 0.72 * furHair);`)
    }
    material.customProgramCacheKey = () => 'museum-cat-fur'
    return material
}

const IDENTITY = new THREE.Matrix4()
export function growCatFur(mesh) {
    if (!mesh) return
    for (let index = 0; index < mesh.count; index += 1) mesh.setMatrixAt(index, IDENTITY)
    mesh.instanceMatrix.needsUpdate = true
    // Never in the way of a click or a look.
    mesh.raycast = () => {}
    mesh.visible = false
    mesh.userData.catFur = true
}
export function showCatFur(cat, visible) {
    cat.traverse(part => { if (part.userData.catFur) part.visible = visible })
}
