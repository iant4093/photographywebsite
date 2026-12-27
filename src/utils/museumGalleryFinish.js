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
//   cuticle. The main features are centimetres across, so a finish reads from
//   a few steps away; the finest layer only shows close up. soil: grit and bark chips. glass: wiped smudges and fingerprint
//   haze (rougher, a little more opaque). silk: vertical warp, horizontal
//   slubs. museumFinish() returns tint (albedo and emission), rough
//   (roughness multiplier) and height (metres) for mfPerturb, which bumps the
//   normal in an unnormalised screen-space frame so relief keeps its true
//   slope at any distance; mfFade drops detail once it is under a pixel.
// A finish first says where it wants its noise (up to three clouds and four
// grains), all share the steps that look it up, and then it uses what came
// back. Written out in each finish, the noise was in every program eighty times
// over, and took a Mac a fifth of a second to build, for each of fifteen.
export const FINISH_GLSL = /* glsl */`
varying vec3 vMfPos;
varying float vMfKind;
float mfNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec3 low = fract(i * 0.3183099 + 0.1) * 17.0;
    vec3 high = fract((i + 1.0) * 0.3183099 + 0.1) * 17.0;
    vec4 across = vec4(low.x, high.x, low.x, high.x);
    vec4 up = vec4(low.yy, high.yy);
    vec4 near = fract(across * up * low.z * (across + up + low.z));
    vec4 far = fract(across * up * high.z * (across + up + high.z));
    vec4 level = mix(near, far, f.z);
    vec2 row = mix(level.xy, level.zw, f.y);
    return mix(row.x, row.y, f.x);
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
    vec3 a = P, b = P, c = P, p = P, q = P, r = P, s = P;
    float clouds = 1.0;
    float grains = 2.0;
    if (kind < 1.5) {
        a = P * 9.0 + 3.0;
        p = P * vec3(14.0, 420.0, 14.0);
        q = P * 85.0 + 2.0;
    } else if (kind < 2.5) {
        a = P * 4.0 + 1.0;
        p = P * vec3(20.0, 1100.0, 20.0);
        grains = 1.0;
    } else if (kind < 3.5) {
        a = P * 14.0;
        p = P * 380.0;
        grains = 1.0;
    } else if (kind < 4.5) {
        a = P * 2.2;
        b = P * 5.0 + 8.0;
        c = P * 6.0 + 9.0;
        p = P * 3.1 + 4.0;
        q = P * 5.3;
        r = P * 260.0;
        clouds = 3.0;
        grains = 3.0;
    } else if (kind < 5.5) {
        a = vec3(uv * 9.0, 2.0);
        p = vec3(uv * vec2(1400.0, 380.0), 0.0);
        q = vec3(uv * vec2(380.0, 1400.0), 3.0);
        r = vec3(uv * 40.0, 7.0);
        grains = 3.0;
    } else if (kind < 6.5) {
        a = P * 9.0;
        p = vec3(uv.x * 24.0, uv.y * 360.0, 1.0);
        q = vec3(uv.x * 360.0, uv.y * 24.0, 2.0);
        r = vec3(uv.x * 7.0, uv.y * 105.0, 5.0);
        s = vec3(uv.x * 105.0, uv.y * 7.0, 6.0);
        grains = 4.0;
    } else if (kind < 7.5) {
        a = P * 16.0;
        p = P * 260.0;
        q = P * 110.0 + 3.0;
    } else if (kind < 8.5) {
        a = P * 8.0 + 2.0;
        p = P * 170.0;
        q = P * 38.0;
        r = P * 38.0 + 11.0;
        s = P * 25.0;
        grains = 4.0;
    } else if (kind < 9.5) {
        p = P * vec3(420.0, 420.0, 55.0);
        q = P * vec3(90.0, 90.0, 22.0) + 5.0;
        clouds = 0.0;
    } else if (kind < 10.5) {
        a = P * 12.0;
        b = P * 30.0;
        p = P * 400.0;
        clouds = 2.0;
        grains = 1.0;
    } else if (kind < 11.5) {
        a = P * 1.3;
        b = P * 3.4 + 4.0;
        p = P * 6.0;
        q = P * 110.0;
        r = P * vec3(34.0, 90.0, 34.0) + 6.0;
        clouds = 2.0;
        grains = 3.0;
    } else if (kind < 12.5) {
        a = vec3(uv * vec2(3.0, 14.0), 2.0);
        p = vec3(uv * vec2(90.0, 900.0), 4.0);
        grains = 1.0;
    } else if (kind < 13.5) {
        p = P * vec3(14.0, 14.0, 7.0);
        q = P * vec3(240.0, 240.0, 120.0);
        clouds = 0.0;
    } else if (kind < 14.5) {
        p = P * 300.0;
        q = P * 90.0 + 2.0;
        clouds = 0.0;
    } else if (kind < 15.5) {
        a = P * 6.0 + 7.0;
        p = P * 28.0;
        q = P * 3.0 + 1.0;
    } else {
        p = P * vec3(30.0, 1200.0, 30.0);
        q = P * vec3(900.0, 60.0, 900.0);
        clouds = 0.0;
    }
    float cloudA = 0.0;
    float cloudB = 0.0;
    float cloudC = 0.0;
    float grainP = mfNoise(p);
    float grainQ = 0.0;
    float grainR = 0.0;
    float grainS = 0.0;
    if (clouds > 0.5) cloudA = mfFbm(a);
    if (clouds > 1.5) {
        if (kind > 9.5 && kind < 10.5) b.x += cloudA * 2.5;
        cloudB = mfFbm(b);
    }
    if (clouds > 2.5) cloudC = mfFbm(c);
    if (grains > 1.5) grainQ = mfNoise(q);
    if (grains > 2.5) grainR = mfNoise(r);
    if (grains > 3.5) grainS = mfNoise(s);
    if (kind < 1.5) {
        float tarnish = smoothstep(0.2, 0.74, cloudA);
        float fade = mfFade(P * 420.0);
        float spots = smoothstep(0.7, 0.86, grainQ) * (1.0 - tarnish) * mfFade(P * 85.0);
        tint = mix(vec3(0.82, 0.76, 0.64), vec3(1.16, 1.12, 1.04), tarnish) * (1.0 - spots * 0.3);
        tint *= 1.0 + (grainP - 0.5) * 0.2 * fade;
        rough = mix(1.35, 0.8, tarnish) * (1.0 + (grainP - 0.5) * 0.7 * fade);
        height = (grainP - 0.5) * 0.000012 * fade;
    } else if (kind < 2.5) {
        float fade = mfFade(P * 1100.0);
        tint = vec3(0.95 + cloudA * 0.08) * (1.0 + (grainP - 0.5) * 0.08 * fade);
        rough = (0.85 + cloudA * 0.3) * (1.0 + (grainP - 0.5) * 0.7 * fade);
        height = (grainP - 0.5) * 0.00001 * fade;
    } else if (kind < 3.5) {
        float fade = mfFade(P * 380.0);
        tint = vec3(0.66 + cloudA * 0.6) * (1.0 - smoothstep(0.7, 0.95, grainP) * 0.25 * fade);
        rough = (0.85 + cloudA * 0.35) * (1.0 + (grainP - 0.5) * 0.4 * fade);
        height = (grainP - 0.5) * 0.00006 * fade;
    } else if (kind < 4.5) {
        float band = abs(sin((P.x * 1.7 + P.y * 2.9 + P.z * 1.3) * 3.2 + cloudA * 7.0));
        float vein = (1.0 - smoothstep(0.0, 0.09, band)) * smoothstep(0.3, 0.7, grainP);
        float fine = abs(sin((P.x * 3.1 - P.y * 2.2 + P.z * 2.7) * 5.0 + cloudB * 9.0));
        float hair = (1.0 - smoothstep(0.0, 0.07, fine)) * smoothstep(0.42, 0.75, grainQ);
        float fade = mfFade(P * 260.0);
        tint = vec3(mix(0.76, 1.14, cloudC)) * (vec3(1.0) - vein * vec3(0.4, 0.43, 0.42)) * (vec3(1.0) - hair * vec3(0.2, 0.24, 0.28));
        tint *= 1.0 + (grainR - 0.5) * 0.1 * fade;
        rough = mix(1.2, 0.7, cloudC);
        height = (grainR - 0.5) * 0.00005 * fade - vein * 0.00003;
    } else if (kind < 5.5) {
        float fibres = grainP * 0.5 + grainQ * 0.5;
        float fade = mfFade(vec3(uv * 1400.0, 0.0));
        tint = vec3(0.9 + grainR * 0.05 + cloudA * 0.13) * (1.0 + (fibres - 0.5) * 0.07 * fade);
        rough = 1.0 + (fibres - 0.5) * 0.1 * fade;
        height = (fibres - 0.5) * 0.000008 * fade;
    } else if (kind < 6.5) {
        vec2 w = uv * 360.0;
        float warp = 0.5 + 0.5 * sin(w.x * 6.2832);
        float weft = 0.5 + 0.5 * sin(w.y * 6.2832);
        float over = step(0.5, fract((floor(w.x) + floor(w.y)) * 0.5));
        float thread = mix(warp, weft, over);
        float slub = grainP * 0.5 + grainQ * 0.5;
        float fade = mfFade(vec3(w, 0.0));
        // Uneven yarn: long streaks along both threads, seen across a room.
        float yarn = (grainR + grainS - 1.0) * mfFade(vec3(uv * 105.0, 0.0));
        tint = vec3(0.76 + cloudA * 0.46) * (1.0 + yarn * 0.34) * (1.0 + ((thread - 0.5) * 0.34 + (slub - 0.5) * 0.4) * fade);
        rough = 1.0 + (0.5 - thread) * 0.12 * fade;
        height = thread * 0.00022 * fade + yarn * 0.0003;
    } else if (kind < 7.5) {
        float fade = mfFade(P * 260.0);
        tint = vec3(0.68 + cloudA * 0.62) * (1.0 + (grainP - 0.5) * 0.35 * fade);
        rough = (0.82 + grainQ * 0.36) * (1.0 + (0.5 - grainP) * 0.2 * fade);
        height = (grainP * 0.6 + grainQ * 0.4) * 0.0003 * fade;
    } else if (kind < 8.5) {
        float pin = smoothstep(0.8, 0.9, grainP) * mfFade(P * 170.0);
        // Craquelure: thin lines where two noise fields cross their middle.
        vec2 cells = abs(vec2(grainQ, grainR) - 0.5);
        float craze = (1.0 - smoothstep(0.0, 0.035, min(cells.x, cells.y))) * mfFade(P * 150.0);
        tint = mix(vec3(0.78, 0.74, 0.66), vec3(1.08), smoothstep(0.3, 0.68, cloudA)) * (1.0 - pin * 0.45) * (1.0 - craze * vec3(0.16, 0.2, 0.26));
        rough = 0.8 + grainS * 0.4 + pin * 0.6;
        height = -pin * 0.00004 + cloudA * 0.0002;
    } else if (kind < 9.5) {
        float fade = mfFade(P * 420.0);
        tint = vec3(0.72 + grainQ * 0.5) * (1.0 + (grainP - 0.5) * 0.6 * fade);
        rough = 0.9 + (grainP - 0.5) * 0.3 * fade;
        height = (grainP * 0.7 + grainQ * 0.3) * 0.00025 * fade;
    } else if (kind < 10.5) {
        tint = mix(vec3(0.86), vec3(1.55, 1.22, 0.98), smoothstep(0.45, 0.8, cloudB) * 0.5);
        rough = 0.85 + grainP * 0.3 * mfFade(P * 400.0);
    } else if (kind < 11.5) {
        float cloud = cloudA * 0.6 + grainP * 0.4;
        float peel = grainQ * 0.6 + grainR * 0.4;
        float fade = mfFade(P * 110.0);
        tint = vec3(0.86 + cloud * 0.17 + cloudB * 0.12) * (1.0 + (peel - 0.5) * 0.1 * fade);
        rough = 0.86 + cloudB * 0.3;
        height = (peel - 0.5) * 0.0004 * fade;
    } else if (kind < 12.5) {
        float grain = 0.5 + 0.5 * sin(uv.y * 380.0 + cloudA * 9.0);
        float fade = mfFade(vec3(uv * 380.0, 0.0));
        tint = vec3(0.62 + cloudA * 0.6 + (grain - 0.5) * 0.24 * fade) * (1.0 - smoothstep(0.8, 1.0, grainP) * 0.2 * fade);
        rough = 0.9 + (grain - 0.5) * 0.2 * fade;
        height = (grain - 0.5) * 0.00002 * fade;
    } else if (kind < 13.5) {
        float veins = 0.5 + 0.5 * sin((P.z * 46.0 - abs(P.x) * 58.0) * 3.1416);
        float fade = mfFade(P * 120.0);
        tint = vec3(0.86 + grainP * 0.22) * (1.0 + ((veins - 0.5) * 0.06 + (grainQ - 0.5) * 0.08) * fade);
        tint *= vec3(1.0 + (grainP - 0.5) * 0.08, 1.0, 1.0 - (grainP - 0.5) * 0.1);
        rough = (0.82 + grainQ * 0.3) * (1.0 + (grainP - 0.5) * 0.25);
        height = (veins * 0.4 + grainQ * 0.6) * 0.00025 * fade;
    } else if (kind < 14.5) {
        tint = vec3(0.62 + grainQ * 0.55) * (0.85 + grainP * 0.3);
        rough = 1.0;
        height = (grainP * 0.4 + grainQ * 0.6) * 0.0012 * mfFade(P * 300.0);
    } else if (kind < 15.5) {
        float smudge = smoothstep(0.55, 0.8, cloudA);
        float print = smoothstep(0.62, 0.86, grainP) * smoothstep(0.4, 0.7, grainQ);
        float haze = max(smudge, print);
        rough = 1.0 + haze * 2.0;
        alpha = 1.0 + haze * 0.4;
    } else {
        float fade = mfFade(P * 900.0);
        tint = vec3(0.93 + grainP * 0.1) * (1.0 + (grainQ - 0.5) * 0.08 * fade);
        height = (grainQ - 0.5) * 0.00002 * fade;
    }
}
`

// What a finish does to a surface, once its normal is known.
export const FINISH_SURFACE = /* glsl */`
            vec3 mfTint = vec3(1.0);
            if (vMfKind > 0.5) {
                float mfRough = 1.0;
                float mfHeight = 0.0;
                float mfAlpha = 1.0;
                vec3 mfNormal = museumFinishLocal > 0.5 ? vec3(0.0, 1.0, 0.0) : inverseTransformDirection(normal, viewMatrix);
                museumFinish(floor(vMfKind + 0.5), vMfPos, mfNormal, mfTint, mfRough, mfHeight, mfAlpha);
                diffuseColor.rgb *= mfTint;
                diffuseColor.a = clamp(diffuseColor.a * mfAlpha, 0.0, 1.0);
                roughnessFactor = clamp(roughnessFactor * mfRough, 0.03, 1.0);
                normal = mfPerturb(-vViewPosition, normal, vec2(dFdx(mfHeight), dFdy(mfHeight)), faceDirection);
            }`

function patchShader(shader, { local, attribute }) {
    if (!attribute) shader.uniforms.museumFinishKind = shader.uniforms.museumFinishKind ?? { value: 0 }
    shader.uniforms.museumFinishLocal = { value: local ? 1 : 0 }
    const source = attribute
        ? 'attribute float museumFinish;\nuniform float museumFinishLocal;\nvarying vec3 vMfPos;\nvarying float vMfKind;'
        : 'uniform float museumFinishKind;\nuniform float museumFinishLocal;\nvarying vec3 vMfPos;\nvarying float vMfKind;'
    // Local: the object's own frame (things that move, or leaves offset by
    // instance so each varies). World: static props, continuous across parts.
    // (A switch in the shader, not a shader each.)
    const position = `vec4 mfWorld = vec4(transformed, 1.0);
            #ifdef USE_BATCHING
                mfWorld = batchingMatrix * mfWorld;
            #endif
            #ifdef USE_INSTANCING
                mfWorld = instanceMatrix * mfWorld;
            #endif
            vMfPos = (modelMatrix * mfWorld).xyz;
            if (museumFinishLocal > 0.5) {
                vMfPos = position;
                #ifdef USE_INSTANCING
                    vMfPos += instanceMatrix[3].xyz * 7.31;
                #endif
            }`
    shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${source}`)
        .replace('#include <project_vertex>', `#include <project_vertex>
            ${position}
            vMfKind = ${attribute ? 'museumFinish' : 'museumFinishKind'};`)
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float museumFinishLocal;\n${FINISH_GLSL}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
${FINISH_SURFACE}`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mfTint;')
}

// For a surface with none: it shares the shader of those that have one.
export function applyMuseumFinishShader(shader) {
    patchShader(shader, { local: false, attribute: false })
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
    const key = `museum-finish-v1${attribute ? '-attribute' : ''}${chainKey ? `-${chainKey}` : ''}`
    const onBeforeCompile = function (shader, renderer) {
        chain?.(shader, renderer)
        patchShader(shader, { local, attribute })
        if (!attribute) shader.uniforms.museumFinishKind.value = kind
    }
    // (See museumOneSurface. What it is chained to may only move corners there, or say so itself.)
    onBeforeCompile.oneSurface = { surface: 'finish' }
    const props = Object.freeze({ onBeforeCompile, customProgramCacheKey: () => key })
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
