import { Color, Quaternion, SphereGeometry, MeshBasicMaterial, Mesh, Vector2, Vector3, Vector4 } from 'three'

const TUNED = new WeakSet()
const SKIN_SHEEN = new Color('#a8553c')
const HAIR_ANISOTROPY = .7
// Strands run down the hair texture (along v), across the tangent.
const HAIR_STRAND_ROTATION = Math.PI / 2
const GLINT = new SphereGeometry(1, 10, 8)
const GLINT_MATERIAL = new MeshBasicMaterial({ color: '#fffaf2', transparent: true, opacity: .9, depthWrite: false, toneMapped: false })

// Some models wear their hair cropped, painted straight onto the scalp in
// the head's own texture, so it took the skin's shine and looked like a
// polished helmet. For each: how bright (linear) a texel may be and still be hair
// rather than that model's skin, and how tightly it curls into tufts (the
// straight crops already have their strands painted in). The rest show such a
// scalp between their locks.
export const MUSEUM_CROPPED_HAIR = Object.freeze({ m007_head: [.036, 1], m025_head: [.14, .22], m001_head: [.36, .16],
    m008_head: [.12, .3], m002_head: [.12, .3], f014_head: [.04, .2], f003_head: [.1, .2], f008_head: [.1, .2], f018_head: [.13, .14] })

const CROP_HEAD = /* glsl */`
uniform vec2 cropHair;
uniform vec4 screenGlow;
uniform vec3 bodyDetail;
float bodyWeave;
float bodySkin;
float faceEye;
float faceLips;
float cropMask;
varying vec4 vFoldAt;
varying float vFoldBend;
float foldCloth;
float foldCrease;
float cropCell(vec2 p) {
    return fract(sin(dot(floor(p), vec2(127.1, 311.7))) * 43758.5453);
}
// Tufts: a jittered cell pattern, faded out before it gets finer than a pixel.
float cropNap(vec2 uv, float size) {
    vec2 p = uv * size;
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float nap = mix(mix(cropCell(p), cropCell(p + vec2(1, 0)), f.x), mix(cropCell(p + vec2(0, 1)), cropCell(p + 1.0), f.x), f.y);
    vec2 wide = fwidth(p);
    return (nap - 0.5) * (1.0 - smoothstep(0.35, 1.1, max(wide.x, wide.y)));
}
`
// The scalp in the models' shared head layout: above the nape, outside the face.
const CROP_MAP = /* glsl */`
// The heads share one layout: the face about (0.5, 0.33), the mouth at (0.5, 0.41),
// both eyeballs drawn from one picture at (0.2635, 0.932).
bool isHead = bodyDetail.x > 0.5;
vec2 pictured = vMapUv;
if (isHead) {
    // A hairline is ragged. Painted ones end like the rim of a cap, so along it the
    // picture is pulled in and out, strand by strand, away from the face's middle.
    vec2 fromFace = vMapUv - vec2(0.5, 0.33);
    float edge = smoothstep(0.62, 0.95, length(fromFace / vec2(0.19, 0.225))) * (1.0 - smoothstep(0.36, 0.42, vMapUv.y)) * step(vMapUv.y, 0.6)
        * smoothstep(0.95, 1.25, length((vec2(abs(vMapUv.x - 0.5), vMapUv.y) - vec2(0.25, 0.348)) / vec2(0.05, 0.066)));
    float round = atan(fromFace.y, fromFace.x);
    float strand = cropCell(vec2(round * 210.0, 3.0)) * 0.6 + cropCell(vec2(round * 97.0, 7.0)) * 0.4 - 0.5;
    pictured += normalize(fromFace + 1e-5) * strand * edge * 0.017;
}
vec4 sampledDiffuseColor = textureGrad(map, pictured, dFdx(vMapUv), dFdy(vMapUv));
diffuseColor *= sampledDiffuseColor;
faceEye = 0.0;
faceLips = 0.0;
if (isHead) {
    vec2 fromEye = (vMapUv - vec2(0.2635, 0.932)) / 0.0165;
    float out1 = length(fromEye);
    faceEye = 1.0 - smoothstep(3.1, 3.4, out1);
    // The white of an eye is in the lids' shade and never white; the iris is
    // lit through, with a dark ring round it.
    vec3 eye = diffuseColor.rgb * mix(vec3(1.0), vec3(0.62, 0.5, 0.47), smoothstep(1.2, 3.0, out1));
    eye *= mix(1.0, 1.48 - 0.25 * fromEye.y, smoothstep(0.34, 0.5, out1) * (1.0 - smoothstep(0.78, 0.98, out1)));
    eye *= 1.0 - 0.6 * smoothstep(0.78, 0.95, out1) * (1.0 - smoothstep(0.98, 1.14, out1));
    diffuseColor.rgb = mix(diffuseColor.rgb, eye, faceEye);
    // Blood nearer the skin on cheeks, nose and ears, less under the eyes and at the brow.
    vec2 fold = vec2(abs(vMapUv.x - 0.5), vMapUv.y);
    float blush = exp(-dot((fold - vec2(0.092, 0.352)) / vec2(0.05, 0.032), (fold - vec2(0.092, 0.352)) / vec2(0.05, 0.032)))
        + 0.9 * exp(-dot((fold - vec2(0.0, 0.342)) / vec2(0.024, 0.02), (fold - vec2(0.0, 0.342)) / vec2(0.024, 0.02)))
        + 0.5 * exp(-dot((fold - vec2(0.25, 0.345)) / vec2(0.03, 0.05), (fold - vec2(0.25, 0.345)) / vec2(0.03, 0.05)));
    float pale = exp(-dot((fold - vec2(0.066, 0.312)) / vec2(0.035, 0.014), (fold - vec2(0.066, 0.312)) / vec2(0.035, 0.014)))
        + 0.6 * exp(-dot((fold - vec2(0.0, 0.2)) / vec2(0.1, 0.05), (fold - vec2(0.0, 0.2)) / vec2(0.1, 0.05)));
    // (The men were scanned ruddier to begin with.)
    float patchy = (1.0 - 0.42 * bodyDetail.z) * (1.0 + 0.7 * cropNap(vMapUv, 60.0));
    diffuseColor.rgb *= mix(vec3(1.0), vec3(1.10, 0.82, 0.78), min(1.0, blush) * patchy) * mix(vec3(1.0), vec3(0.95, 0.97, 0.93), pale);
    // A shaved jaw is a shade greyer.
    float jaw = bodyDetail.z * smoothstep(0.375, 0.42, vMapUv.y) * (1.0 - smoothstep(0.49, 0.53, vMapUv.y)) * (1.0 - smoothstep(0.13, 0.19, fold.x));
    // Lips: fuller in colour, damp, and dark where they meet.
    vec2 lip = (vMapUv - vec2(0.5, 0.411)) / vec2(0.052, 0.021);
    faceLips = 1.0 - smoothstep(0.72, 1.0, length(lip));
    jaw *= 1.0 - faceLips;
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.86, 0.9, 0.95) * (1.0 + 0.35 * cropNap(vMapUv, 520.0)), jaw);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(1.04, 0.84, 0.86), faceLips);
    diffuseColor.rgb *= 1.0 - 0.35 * faceLips * exp(-pow((vMapUv.y - 0.4075) / 0.0022, 2.0));
}
cropMask = 0.0;
if (cropHair.x > 0.0) {
    vec2 face = (vMapUv - vec2(0.5, 0.33)) / vec2(0.19, 0.225);
    float bright = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    cropMask = smoothstep(0.92, 1.08, length(face)) * (1.0 - smoothstep(0.40, 0.47, vMapUv.y))
        * (1.0 - smoothstep(cropHair.x * 0.7, cropHair.x * 1.3, bright));
    float tufts = cropHair.y * (0.9 * cropNap(vMapUv, 420.0) + 0.9 * cropNap(vMapUv.yx, 150.0));
    // The tips catch a little light of their own, or black hair is a hole.
    diffuseColor.rgb = mix(diffuseColor.rgb, (diffuseColor.rgb + vec3(0.021, 0.017, 0.015) * cropHair.y) * (1.0 + 1.5 * tufts), cropMask);
}
// Long hair and ponytails have a solid body modelled on to the head, drawn in a
// corner of its picture, beside the neck and darker than it. It shows between
// the swinging cards, and lit as skin it was a smooth pink plank.
if (isHead && bodyDetail.z < 0.5 && cropHair.x > 0.0 && vMapUv.x > 0.345 && vMapUv.y > 0.6) {
    float solid = 1.0 - smoothstep(cropHair.x * 1.1, cropHair.x * 1.7, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
    cropMask = max(cropMask, solid);
    float combed = cropNap(vec2(vMapUv.x + 0.4 * vMapUv.y, vMapUv.y * 0.16), 640.0) + cropNap(vec2(vMapUv.x + 0.4 * vMapUv.y, vMapUv.y * 0.12), 210.0);
    diffuseColor.rgb *= mix(1.0, 0.62 * (1.0 + 0.8 * combed), solid);
}
// Cloth: threads over and under (a twill, leaning), which fade before they get
// finer than a pixel. The photographed clothes are soft up close without them.
bodyWeave = 0.0;
bodySkin = bodyDetail.x * (1.0 - cropMask);
if (bodyDetail.y > 0.0) {
    // Bare arms and hands share the clothes' picture: told apart by colour.
    vec3 tone = diffuseColor.rgb + 0.004;
    bodySkin = smoothstep(1.3, 1.45, tone.r / tone.g) * (1.0 - smoothstep(3.0, 3.6, tone.r / tone.g))
        * smoothstep(1.08, 1.2, tone.g / tone.b) * (1.0 - smoothstep(2.5, 3.0, tone.g / tone.b)) * smoothstep(0.03, 0.07, tone.r);
    vec2 thread = vMapUv * bodyDetail.z;
    float seen = 1.0 - smoothstep(0.25, 0.8, max(fwidth(thread.x), fwidth(thread.y)));
    bodyWeave = seen * (sin(6.2832 * (thread.x + thread.y * 0.5)) * 0.6 + 0.4 * sin(6.2832 * thread.y)) + 0.7 * cropNap(vMapUv, bodyDetail.z * 0.31);
    bodyWeave *= 1.0 - bodySkin;
    diffuseColor.rgb *= 1.0 + 0.17 * bodyDetail.y * bodyWeave;
}
foldCloth = 0.0;
foldCrease = 0.0;
float foldHeight = 0.0;
float shoe = 0.0;
if (bodyDetail.y > 0.0) {
    shoe = (1.0 - smoothstep(0.15, 0.6, vFoldAt.w)) * (1.0 - bodySkin);
    foldCloth = (1.0 - bodySkin) * (1.0 - shoe);
    float round = atan(vFoldAt.z, vFoldAt.y);
    float along = vFoldAt.x;
    // Cloth pushed together in the crook of a joint buckles into rings, never
    // quite level, running into each other; more of them the further it bends.
    float ring = along * 27.0 + 0.5 * sin(round * 1.0 + along * 7.0) + 0.38 * sin(round * 2.0 - along * 15.0 + 1.3);
    float fold = floor(ring);
    // Each runs only part of the way round, and is as deep as it happens to be.
    float reach = 0.5 + 0.5 * cos(round + 6.2832 * cropCell(vec2(fold, 9.0)));
    float buckle = pow(abs(sin(3.1416 * ring)), 0.95) * mix(0.45, 1.0, cropCell(vec2(fold, 5.0))) * smoothstep(0.02, 0.45, reach);
    // (Where one limb's measure gives way to another's there is nothing to follow.)
    float followed = (1.0 - smoothstep(0.1, 0.22, fwidth(along * 27.0))) * smoothstep(0.55, 0.92, length(vFoldAt.yz)) * (1.0 - smoothstep(0.12, 0.3, fwidth(round)));
    float bent = smoothstep(0.05, 0.6, vFoldBend) * followed * mix(0.1, 1.0, clamp(vFoldAt.w - 1.0, 0.0, 1.0));
    // Hanging, it falls in long soft pleats.
    float drape = sin(round * 3.0 + 1.7 * sin(along * 5.0 + round)) * 0.6 + 0.4 * sin(round * 5.0 - along * 11.0);
    foldHeight = foldCloth * (0.0145 * bent * buckle + 0.0021 * drape * followed);
    foldCrease = foldCloth * bent * smoothstep(0.05, 0.5, reach) * (1.0 - smoothstep(0.0, 0.75, pow(abs(sin(3.1416 * ring)), 0.95)));
    // The seam down the outside of a sleeve or a leg.
    float seam = (1.0 - smoothstep(0.0010, 0.0034 + 0.6 * fwidth(round) * 0.07, abs(abs(round) - 1.5708) * 0.07)) * foldCloth * followed;
    foldHeight -= 0.0012 * seam;
    diffuseColor.rgb *= (1.0 - 0.46 * foldCrease) * (1.0 - 0.28 * seam) * (1.0 + 0.10 * foldCloth * drape);
    // Black cloth is not a hole: lint and nap lift it.
    diffuseColor.rgb += foldCloth * vec3(0.0055, 0.0055, 0.006);
}`
const CROP_NORMAL = /* glsl */`
#include <normal_fragment_maps>
if (cropMask > 0.0) normal = normalize(normal + cropMask * cropHair.y * (1.5 * vec3(cropNap(vMapUv, 380.0), cropNap(vMapUv + 0.31, 380.0), 0.0)
    + 1.5 * vec3(cropNap(vMapUv + 0.17, 140.0), cropNap(vMapUv + 0.53, 140.0), 0.0)));
// Pores and fine lines on skin, so a lamp breaks up on it instead of lying there like wax.
if (bodySkin > 0.0) normal = normalize(normal + bodySkin * (1.0 - cropMask) * (1.0 - faceEye) * (1.0 + 1.5 * faceLips)
    * (vec3(cropNap(vMapUv, 760.0), cropNap(vMapUv + 0.31, 760.0), 0.0) * 0.13 + vec3(cropNap(vMapUv + 0.17, 290.0), cropNap(vMapUv + 0.53, 290.0), 0.0) * 0.05));
if (bodyDetail.y > 0.0) normal = normalize(normal + 0.12 * bodyDetail.y * vec3(dFdx(bodyWeave), dFdy(bodyWeave), 0.0));
if (foldCloth > 0.0) {
    vec3 acrossX = dFdx(-vViewPosition);
    vec3 acrossY = dFdy(-vViewPosition);
    vec3 r1 = cross(acrossY, normal);
    vec3 r2 = cross(normal, acrossX);
    float area = dot(acrossX, r1);
    normal = normalize(abs(area) * normal - sign(area) * clamp(vec2(dFdx(foldHeight), dFdy(foldHeight)), -0.004, 0.004).x * r1
        - sign(area) * clamp(vec2(dFdx(foldHeight), dFdy(foldHeight)), -0.004, 0.004).y * r2);
}`
const CROP_ROUGH = /* glsl */`
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.72, cropMask);
// Oilier here, drier there; and drier on the whole than the scans have it.
roughnessFactor = clamp(roughnessFactor + bodySkin * (0.05 + 0.12 * cropNap(vMapUv, 34.0)), 0.05, 1.0);
roughnessFactor = mix(mix(roughnessFactor, 0.36, 0.8 * faceLips), 0.09, faceEye);
// Shoes are polished, now and then.
roughnessFactor = mix(roughnessFactor, 0.3 + 0.25 * cropNap(vMapUv, 90.0), 0.85 * shoe);`
const CROP_LIGHT = /* glsl */`
#include <lights_physical_fragment>
material.specularColor *= (1.0 - 0.3 * cropMask) * (1.0 + 0.6 * faceLips + 1.1 * faceEye + 1.4 * shoe);
material.specularF90 *= 1.0 - 0.5 * cropMask;
#ifdef USE_SHEEN
    material.sheenColor *= (1.0 - 0.7 * cropMask) * (1.0 - faceEye);
    // The nap catches light edge on: shoulders, collars, the rim of a sleeve.
    material.sheenColor += foldCloth * (0.05 + 0.16 * diffuseColor.rgb);
#endif`

// Light goes a little way into skin and comes out red: where it falls off into
// shade the edge is warm, not grey. Worked out once from all the lamps' sum.
const SKIN_LIGHT = /* glsl */`
#include <lights_fragment_end>
if (bodySkin > 0.0) {
    float lit = dot(reflectedLight.directDiffuse / max(diffuseColor.rgb, vec3(0.02)), vec3(0.2126, 0.7152, 0.0722));
    float edge = smoothstep(0.0, 0.05, lit) * (1.0 - smoothstep(0.05, 0.36, lit));
    float thin = pow(1.0 - saturate(dot(normal, geometryViewDir)), 3.0);
    vec3 through = diffuseColor.rgb * vec3(1.0, 0.28, 0.14);
    reflectedLight.directDiffuse *= 1.0 + bodySkin * (1.0 - cropMask) * (1.0 - faceEye) * edge * vec3(0.55, 0.06, -0.1);
    reflectedLight.directDiffuse += bodySkin * (1.0 - cropMask) * (1.0 - faceEye) * through * (0.05 * edge + 0.16 * thin * smoothstep(0.0, 0.3, lit));
}
// The phone in their own hands: too faint to see but in the dark.
if (screenGlow.w > 0.0) {
    vec3 toScreen = (viewMatrix * vec4(screenGlow.xyz, 1.0)).xyz + vViewPosition;
    float off = dot(toScreen, toScreen);
    reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.66, 0.84, 1.0) * screenGlow.w * saturate(dot(normal, toScreen / sqrt(off + 1e-6))) * 0.05 / (off + 0.05);
}`

// How far the two bones that share a point have turned from each other since the
// rig was bound (0 straight, about 1 a right angle), where they share it evenly.
const FOLD_VERTEX = /* glsl */`
#include <skinning_vertex>
vFoldAt = foldAt;
vFoldBend = 0.0;
#ifdef USE_SKINNING
{
    float shared = 4.0 * skinWeight.x * skinWeight.y / max(1e-4, (skinWeight.x + skinWeight.y) * (skinWeight.x + skinWeight.y));
    float same = dot(normalize(boneMatX[0].xyz), normalize(boneMatY[0].xyz)) + dot(normalize(boneMatX[1].xyz), normalize(boneMatY[1].xyz))
        + dot(normalize(boneMatX[2].xyz), normalize(boneMatY[2].xyz));
    vFoldBend = sqrt(max(0.0, (3.0 - same) * 0.5)) * min(1.0, 1.7 * shared);
}
#endif`

// How each part is finished: x a head, y clothes, z threads across their texture (or, on a head, a jaw that is shaved).
const SKIN = new Vector3(1, 0, 0)
const SHAVED = new Vector3(1, 0, 1)
const CLOTH = new Vector3(0, 1, 760)

// Heads and bodies both carry this (with nothing to do on most), so they go
// on sharing one shader.
function cropHair(material, detail = SKIN) {
    const finish = { value: detail }
    material.userData.bodyDetail = finish
    const amount = { value: new Vector2(...(MUSEUM_CROPPED_HAIR[material.name] ?? [0, 0])) }
    material.userData.cropHair = amount
    // Where a lit screen is held before them (world), and how bright.
    const glow = { value: new Vector4() }
    material.userData.screenGlow = glow
    material.onBeforeCompile = shader => {
        shader.uniforms.cropHair = amount
        shader.uniforms.screenGlow = glow
        shader.uniforms.bodyDetail = finish
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>
attribute vec4 foldAt;
varying vec4 vFoldAt;
varying float vFoldBend;`)
            .replace('#include <skinning_vertex>', FOLD_VERTEX)
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${CROP_HEAD}`)
            .replace('#include <map_fragment>', CROP_MAP)
            .replace('#include <roughnessmap_fragment>', CROP_ROUGH)
            .replace('#include <normal_fragment_maps>', CROP_NORMAL)
            .replace('#include <lights_physical_fragment>', CROP_LIGHT)
            .replace('#include <lights_fragment_end>', SKIN_LIGHT)
    }
    material.customProgramCacheKey = () => 'museum-avatar-crop'
}

// Anything else worn over the body: the clothes' shader with neither skin nor threads in it.
export function plainMuseumCloth(material) {
    cropHair(material, new Vector3())
}

// Some of the models carry a colour for every point, all of them white: the
// same picture, but a shader of its own in every room for those that do.
function dropWhiteColours({ geometry, material }) {
    const colours = geometry.getAttribute('color')
    if (!colours || Array.isArray(material)) return
    for (let index = 0; index < colours.count; index += 1) for (let part = 0; part < colours.itemSize; part += 1) {
        if (colours.getComponent(index, part) < .999) return
    }
    geometry.deleteAttribute('color')
}

// The source materials glow with a copy of their own colour so they read in a
// dim room, which flattens every face. Trade most of that for real highlights:
// a soft sheen on skin, a tighter shine on hair and less glow on fabric.
export function tuneMuseumAvatarMaterials(scene) {
    scene.traverse(object => {
        if (!object.isMesh) return
        dropWhiteColours(object)
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
            if (!material?.isMeshPhysicalMaterial || TUNED.has(material)) continue
            TUNED.add(material)
            if (!object.geometry.getAttribute('color')) material.vertexColors = false
            if (/_(head|body)$/.test(material.name)) cropHair(material, /_body$/.test(material.name) ? CLOTH : /^m/.test(material.name) ? SHAVED : SKIN)
            if (/_head$/.test(material.name)) {
                material.roughness = .5
                material.specularIntensity = .8
                material.sheenColor.copy(SKIN_SHEEN)
                material.sheenRoughness = .42
                material.emissiveIntensity = .6
            } else if (/_opacity$/.test(material.name)) {
                // Hair: a highlight stretched across the strands (anisotropic,
                // as light runs along each fibre) and less of the flat glow, so
                // locks read with depth instead of as one painted sheet.
                // Broad and soft: any tighter and the parting shines like lacquer.
                material.roughness = .6
                material.specularIntensity = .6
                material.anisotropy = HAIR_ANISOTROPY
                material.anisotropyRotation = HAIR_STRAND_ROTATION
                material.sheenRoughness = .42
                material.emissiveIntensity = .52
            } else if (/_body$/.test(material.name)) {
                material.emissiveIntensity = .66
                material.sheenRoughness = .6
            }
            material.needsUpdate = true
        }
    })
}

// A tiny catchlight on each cornea. It rides the eye bone, so it follows
// glances, and hides while the lids are closed.
function eyeRadius(scene, eye) {
    const centre = eye.getWorldPosition(new Vector3())
    const point = new Vector3()
    let radius = 0
    scene.traverse(mesh => {
        if (!mesh.isSkinnedMesh) return
        const index = mesh.skeleton.bones.indexOf(eye)
        if (index < 0) return
        const { skinIndex, skinWeight } = mesh.geometry.attributes
        for (let vertex = 0; vertex < skinIndex.count; vertex++) {
            let weight = 0
            for (let slot = 0; slot < 4; slot++) if (skinIndex.getComponent(vertex, slot) === index) weight += skinWeight.getComponent(vertex, slot)
            if (weight > .5) radius = Math.max(radius, mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld).distanceTo(centre))
        }
    })
    return radius || .016
}

export function addMuseumEyeGlints(bones, scene) {
    scene.updateMatrixWorld(true)
    const glints = []
    for (const eye of [bones.LeftEye, bones.RightEye]) {
        if (!eye) continue
        const toEye = eye.getWorldQuaternion(new Quaternion()).invert()
        const scale = eye.getWorldScale(new Vector3()).x || 1
        const glint = new Mesh(GLINT, GLINT_MATERIAL)
        glint.name = 'eye-glint'
        // Sit on the cornea, up and to the side where the gallery lights are.
        const surface = eyeRadius(scene, eye) + .0004
        glint.position.set(.0042, .0052, 0)
        glint.position.z = Math.sqrt(Math.max(0, surface * surface - glint.position.lengthSq()))
        glint.position.applyQuaternion(toEye).divideScalar(scale)
        glint.scale.setScalar(.0017 / scale)
        glint.renderOrder = 3
        eye.add(glint)
        glints.push(glint)
    }
    return {
        update(closed) {
            for (const glint of glints) glint.visible = closed < .35
        },
    }
}
