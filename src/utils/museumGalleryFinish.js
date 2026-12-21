// Procedural surface finishes for the main gallery, lobby and album wings:
// brushed and tarnished brass, nickel, cast iron, veined stone, paper, woven
// cloth, leather, glaze, fur, bakelite, painted plaster, turned wood, leaves,
// potting grit, smudged glass and lamp silk.
//
// Everything is arithmetic in the fragment shader: no texture is painted,
// decoded or uploaded, so mounting an album wing or a room costs no main-thread
// work. The finish is chosen by a uniform (or, for the merged display batches,
// a per-vertex attribute), so every material sharing a base feature set shares
// one program whatever its finish. Detail is measured in metres (world space,
// or the object's own space for things that move) and fades out once it gets
// smaller than a pixel, so it never shimmers at distance. Relief perturbs the
// normal from a height in metres, so bumps keep their size at any distance.

export const MUSEUM_FINISH = Object.freeze({
    none: 0,
    brass: 1,
    nickel: 2,
    iron: 3,
    stone: 4,
    paper: 5,
    cloth: 6,
    leather: 7,
    glaze: 8,
    fur: 9,
    bakelite: 10,
    plaster: 11,
    wood: 12,
    leaf: 13,
    soil: 14,
    glass: 15,
    silk: 16,
})

export function museumFinishKind(name) {
    return MUSEUM_FINISH[name] ?? MUSEUM_FINISH.none
}

// Per finish (GLSL below, comments kept out of the shipped string):
// brass: duller, browner tarnish in soft patches, bright where hands polish
//   it, and fine turning/brushing lines. nickel: a faint cloud and fine
//   brushing. iron: fine pitting and a scaly, uneven sheen. stone: warped
//   veins, a cloudy body and a fine grain. paper: crossed fibres and a soft
//   mottle. cloth: plain weave (threads over and under) with slubs. leather:
//   pebbled grain, softer creases, a waxy sheen on the raised grain. glaze:
//   pooled thicker and thinner, the odd pinhole. fur: strands along the
//   body (local z), in clumps. bakelite: a faint brown marbling. plaster:
//   trowel clouding and an orange-peel paint skin. wood: wavy grain and
//   pores across the face. leaf: in the leaf's unit frame (x across, z
//   tip-ward), offset per instance: mottle, parallel venation, a waxy
//   cuticle. soil: grit and bark chips. glass: wiped smudges and fingerprint
//   haze (rougher, a little more opaque). silk: vertical warp, horizontal
//   slubs. museumFinish() returns tint (albedo and emission), rough
//   (roughness multiplier) and height (metres) for mfPerturb, which bumps the
//   normal in an unnormalised screen-space frame so relief keeps its true
//   slope at any distance; mfFade drops detail once it is under a pixel.
const FINISH_GLSL = /* glsl */`
varying vec3 vMfPos;
varying float vMfKind;
float mfHash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float mfNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(mfHash(i), mfHash(i + vec3(1.0, 0.0, 0.0)), f.x),
            mix(mfHash(i + vec3(0.0, 1.0, 0.0)), mfHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
        mix(mix(mfHash(i + vec3(0.0, 0.0, 1.0)), mfHash(i + vec3(1.0, 0.0, 1.0)), f.x),
            mix(mfHash(i + vec3(0.0, 1.0, 1.0)), mfHash(i + vec3(1.0)), f.x), f.y), f.z);
}
float mfFbm(vec3 p) {
    return mfNoise(p) * 0.55 + mfNoise(p * 2.03 + 5.1) * 0.3 + mfNoise(p * 4.11 + 1.7) * 0.15;
}
float mfFade(vec3 p) {
    return 1.0 - smoothstep(0.3, 0.9, length(fwidth(p)));
}
vec3 mfPerturb(vec3 position, vec3 normal, vec2 slope, float faceDirection) {
    vec3 sigmaX = dFdx(position);
    vec3 sigmaY = dFdy(position);
    vec3 r1 = cross(sigmaY, normal);
    vec3 r2 = cross(normal, sigmaX);
    float determinant = dot(sigmaX, r1) * faceDirection;
    if (abs(determinant) < 1e-12) return normal;
    vec3 gradient = sign(determinant) * (slope.x * r1 + slope.y * r2);
    return normalize(abs(determinant) * normal - gradient);
}

void museumFinish(float kind, vec3 P, vec3 N, inout vec3 tint, inout float rough, inout float height, inout float alpha) {
    vec3 an = abs(N);
    vec2 uv = an.y > max(an.x, an.z) ? P.xz : (an.x > an.z ? P.zy : P.xy);
    if (kind < 0.5) return;
    if (kind < 1.5) {
        float tarnish = mfFbm(P * 5.0 + 3.0);
        float lines = mfNoise(P * vec3(14.0, 900.0, 14.0));
        float fade = mfFade(P * 900.0);
        tint = mix(vec3(0.70, 0.66, 0.56), vec3(1.05, 1.03, 1.0), smoothstep(0.25, 0.72, tarnish));
        tint *= 1.0 + (lines - 0.5) * 0.12 * fade;
        rough = mix(1.35, 0.85, smoothstep(0.25, 0.72, tarnish)) * (1.0 + (lines - 0.5) * 0.6 * fade);
        height = (lines - 0.5) * 0.000012 * fade;
    } else if (kind < 2.5) {
        float cloud = mfFbm(P * 4.0 + 1.0);
        float lines = mfNoise(P * vec3(20.0, 1100.0, 20.0));
        float fade = mfFade(P * 1100.0);
        tint = vec3(0.95 + cloud * 0.08) * (1.0 + (lines - 0.5) * 0.08 * fade);
        rough = (0.85 + cloud * 0.3) * (1.0 + (lines - 0.5) * 0.7 * fade);
        height = (lines - 0.5) * 0.00001 * fade;
    } else if (kind < 3.5) {
        float scale = mfFbm(P * 14.0);
        float pits = mfNoise(P * 380.0);
        float fade = mfFade(P * 380.0);
        tint = vec3(0.86 + scale * 0.24) * (1.0 - smoothstep(0.7, 0.95, pits) * 0.25 * fade);
        rough = (0.85 + scale * 0.35) * (1.0 + (pits - 0.5) * 0.4 * fade);
        height = (pits - 0.5) * 0.00006 * fade;
    } else if (kind < 4.5) {
        float warp = mfFbm(P * 2.2);
        float band = abs(sin((P.x * 1.7 + P.y * 2.9 + P.z * 1.3) * 3.2 + warp * 7.0));
        float vein = (1.0 - smoothstep(0.0, 0.09, band)) * smoothstep(0.3, 0.7, mfNoise(P * 3.1 + 4.0));
        float cloud = mfFbm(P * 6.0 + 9.0);
        float grain = mfNoise(P * 260.0);
        float fade = mfFade(P * 260.0);
        tint = vec3(mix(0.9, 1.05, cloud)) * (vec3(1.0) - vein * vec3(0.2, 0.21, 0.19));
        tint *= 1.0 + (grain - 0.5) * 0.1 * fade;
        rough = mix(1.12, 0.84, cloud);
        height = (grain - 0.5) * 0.00005 * fade - vein * 0.00003;
    } else if (kind < 5.5) {
        float fibres = mfNoise(vec3(uv * vec2(1400.0, 380.0), 0.0)) * 0.5 + mfNoise(vec3(uv * vec2(380.0, 1400.0), 3.0)) * 0.5;
        float mottle = mfNoise(vec3(uv * 40.0, 7.0));
        float fade = mfFade(vec3(uv * 1400.0, 0.0));
        tint = vec3(0.965 + mottle * 0.05) * (1.0 + (fibres - 0.5) * 0.07 * fade);
        rough = 1.0 + (fibres - 0.5) * 0.1 * fade;
        height = (fibres - 0.5) * 0.000008 * fade;
    } else if (kind < 6.5) {
        vec2 w = uv * 900.0;
        float warp = 0.5 + 0.5 * sin(w.x * 6.2832);
        float weft = 0.5 + 0.5 * sin(w.y * 6.2832);
        float over = step(0.5, fract((floor(w.x) + floor(w.y)) * 0.5));
        float thread = mix(warp, weft, over);
        float slub = mfNoise(vec3(uv.x * 30.0, uv.y * 900.0, 1.0)) * 0.5 + mfNoise(vec3(uv.x * 900.0, uv.y * 30.0, 2.0)) * 0.5;
        float fade = mfFade(vec3(w, 0.0));
        float wear = mfFbm(P * 9.0);
        tint = vec3(0.94 + wear * 0.1) * (1.0 + ((thread - 0.5) * 0.22 + (slub - 0.5) * 0.12) * fade);
        rough = 1.0 + (0.5 - thread) * 0.12 * fade;
        height = thread * 0.00008 * fade;
    } else if (kind < 7.5) {
        float pebble = mfNoise(P * 420.0);
        float coarse = mfNoise(P * 170.0 + 3.0);
        float crease = mfFbm(P * 26.0);
        float fade = mfFade(P * 420.0);
        tint = vec3(0.88 + crease * 0.18) * (1.0 + (pebble - 0.5) * 0.14 * fade);
        rough = (0.82 + coarse * 0.36) * (1.0 + (0.5 - pebble) * 0.2 * fade);
        height = (pebble * 0.6 + coarse * 0.4) * 0.00012 * fade;
    } else if (kind < 8.5) {
        float pool = mfFbm(P * 8.0 + 2.0);
        float pin = smoothstep(0.9, 0.97, mfNoise(P * 300.0)) * mfFade(P * 300.0);
        tint = vec3(0.93 + pool * 0.11) * (1.0 - pin * 0.3);
        rough = 0.8 + mfNoise(P * 25.0) * 0.4 + pin * 0.6;
        height = -pin * 0.00004 + pool * 0.0002;
    } else if (kind < 9.5) {
        float strand = mfNoise(P * vec3(700.0, 700.0, 90.0));
        float clump = mfNoise(P * vec3(90.0, 90.0, 22.0) + 5.0);
        float fade = mfFade(P * 700.0);
        tint = vec3(0.86 + clump * 0.2) * (1.0 + (strand - 0.5) * 0.3 * fade);
        rough = 0.9 + (strand - 0.5) * 0.3 * fade;
        height = (strand * 0.7 + clump * 0.3) * 0.00025 * fade;
    } else if (kind < 10.5) {
        float swirl = mfFbm(vec3(P.x * 30.0 + mfFbm(P * 12.0) * 2.5, P.y * 30.0, P.z * 30.0));
        tint = mix(vec3(0.86), vec3(1.55, 1.22, 0.98), smoothstep(0.45, 0.8, swirl) * 0.5);
        rough = 0.85 + mfNoise(P * 400.0) * 0.3 * mfFade(P * 400.0);
    } else if (kind < 11.5) {
        float cloud = mfFbm(P * 1.3) * 0.6 + mfNoise(P * 6.0) * 0.4;
        float peel = mfNoise(P * 150.0);
        float fade = mfFade(P * 150.0);
        tint = vec3(0.955 + cloud * 0.08);
        rough = 0.95 + cloud * 0.1;
        height = (peel - 0.5) * 0.00012 * fade;
    } else if (kind < 12.5) {
        float figure = mfFbm(vec3(uv * vec2(3.0, 14.0), 2.0));
        float grain = 0.5 + 0.5 * sin(uv.y * 380.0 + figure * 9.0);
        float pores = mfNoise(vec3(uv * vec2(90.0, 900.0), 4.0));
        float fade = mfFade(vec3(uv * 380.0, 0.0));
        tint = vec3(0.82 + figure * 0.18 + (grain - 0.5) * 0.18 * fade) * (1.0 - smoothstep(0.8, 1.0, pores) * 0.2 * fade);
        rough = 0.9 + (grain - 0.5) * 0.2 * fade;
        height = (grain - 0.5) * 0.00002 * fade;
    } else if (kind < 13.5) {
        float mottle = mfNoise(P * vec3(14.0, 14.0, 7.0));
        float veins = 0.5 + 0.5 * sin((P.z * 46.0 - abs(P.x) * 58.0) * 3.1416);
        float cells = mfNoise(P * vec3(240.0, 240.0, 120.0));
        float fade = mfFade(P * 120.0);
        tint = vec3(0.86 + mottle * 0.22) * (1.0 + ((veins - 0.5) * 0.06 + (cells - 0.5) * 0.08) * fade);
        tint *= vec3(1.0 + (mottle - 0.5) * 0.08, 1.0, 1.0 - (mottle - 0.5) * 0.1);
        rough = (0.82 + cells * 0.3) * (1.0 + (mottle - 0.5) * 0.25);
        height = (veins * 0.4 + cells * 0.6) * 0.00025 * fade;
    } else if (kind < 14.5) {
        float grit = mfNoise(P * 300.0);
        float chips = mfNoise(P * 90.0 + 2.0);
        float fade = mfFade(P * 300.0);
        tint = vec3(0.62 + chips * 0.55) * (0.85 + grit * 0.3);
        rough = 1.0;
        height = (grit * 0.4 + chips * 0.6) * 0.0012 * fade;
    } else if (kind < 15.5) {
        float smudge = smoothstep(0.55, 0.8, mfFbm(P * 6.0 + 7.0));
        float print = smoothstep(0.62, 0.86, mfNoise(P * 28.0)) * smoothstep(0.4, 0.7, mfNoise(P * 3.0 + 1.0));
        float haze = max(smudge, print);
        rough = 1.0 + haze * 2.0;
        alpha = 1.0 + haze * 0.4;
    } else {
        float slub = mfNoise(P * vec3(30.0, 1200.0, 30.0));
        float warp = mfNoise(P * vec3(900.0, 60.0, 900.0));
        float fade = mfFade(P * 900.0);
        tint = vec3(0.93 + slub * 0.1) * (1.0 + (warp - 0.5) * 0.08 * fade);
        height = (warp - 0.5) * 0.00002 * fade;
    }
}
`

function patchShader(shader, { local, attribute }) {
    if (!attribute) shader.uniforms.museumFinishKind = shader.uniforms.museumFinishKind ?? { value: 0 }
    const source = attribute
        ? 'attribute float museumFinish;\nvarying vec3 vMfPos;\nvarying float vMfKind;'
        : 'uniform float museumFinishKind;\nvarying vec3 vMfPos;\nvarying float vMfKind;'
    // Local: the object's own frame (things that move, or leaves offset by
    // instance so each varies). World: static props, continuous across parts.
    const position = local
        ? `vMfPos = position;
            #ifdef USE_INSTANCING
                vMfPos += instanceMatrix[3].xyz * 7.31;
            #endif`
        : `vec4 mfWorld = vec4(transformed, 1.0);
            #ifdef USE_BATCHING
                mfWorld = batchingMatrix * mfWorld;
            #endif
            #ifdef USE_INSTANCING
                mfWorld = instanceMatrix * mfWorld;
            #endif
            vMfPos = (modelMatrix * mfWorld).xyz;`
    shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${source}`)
        .replace('#include <project_vertex>', `#include <project_vertex>
            ${position}
            vMfKind = ${attribute ? 'museumFinish' : 'museumFinishKind'};`)
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FINISH_GLSL}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            vec3 mfTint = vec3(1.0);
            {
                float mfRough = 1.0;
                float mfHeight = 0.0;
                float mfAlpha = 1.0;
                vec3 mfNormal = ${local ? 'vec3(0.0, 1.0, 0.0)' : 'inverseTransformDirection(normal, viewMatrix)'};
                museumFinish(floor(vMfKind + 0.5), vMfPos, mfNormal, mfTint, mfRough, mfHeight, mfAlpha);
                diffuseColor.rgb *= mfTint;
                diffuseColor.a = clamp(diffuseColor.a * mfAlpha, 0.0, 1.0);
                roughnessFactor = clamp(roughnessFactor * mfRough, 0.03, 1.0);
                normal = mfPerturb(-vViewPosition, normal, vec2(dFdx(mfHeight), dFdy(mfHeight)), faceDirection);
            }`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mfTint;')
}

const finishes = new Map()
// Material props for a finish: spread into a material (JSX or constructor),
// e.g. <meshStandardMaterial {...museumFinish('brass')} />. Shared and stable
// per combination, so React never re-sets them. `chain` runs an existing
// onBeforeCompile first (its own cache key in `chainKey`); `local` uses the
// object's own frame; `attribute` reads the finish from the geometry's
// `museumFinish` attribute instead of the name given.
export function museumFinish(name, { local = false, attribute = false, chain = null, chainKey = '' } = {}) {
    const id = `${name}|${local}|${attribute}|${chainKey}`
    if (finishes.has(id)) return finishes.get(id)
    if (chain && !chainKey) throw new Error('museumFinish: a chained onBeforeCompile needs its own chainKey')
    const kind = museumFinishKind(name)
    const key = `museum-finish-v1${local ? '-local' : ''}${attribute ? '-attribute' : ''}${chainKey ? `-${chainKey}` : ''}`
    const props = Object.freeze({
        onBeforeCompile(shader, renderer) {
            chain?.(shader, renderer)
            patchShader(shader, { local, attribute })
            if (!attribute) shader.uniforms.museumFinishKind.value = kind
        },
        customProgramCacheKey: () => key,
    })
    finishes.set(id, props)
    return props
}

// Apply a finish to an existing material object (module-level shared ones).
export function applyMuseumFinish(material, name, options) {
    const { onBeforeCompile, customProgramCacheKey } = museumFinish(name, options)
    material.onBeforeCompile = onBeforeCompile
    material.customProgramCacheKey = customProgramCacheKey
    return material
}
