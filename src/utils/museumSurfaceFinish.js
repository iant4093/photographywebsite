// Shader finishes for the museum's wall coverings and plaster ceilings. They
// add only arithmetic to the existing materials (no textures or draws), keep a
// fixed program key per device class, and fade their fine detail with screen
// footprint so it can never shimmer at distance.

export const MUSEUM_WALLCOVERING = Object.freeze({
    // Damask repeat across one authored wallpaper tile; each printed roll is one
    // repeat wide, so the hairline joints land in the same place on the motif.
    rollsPerTile: 4,
})

const HASH_GLSL = /* glsl */`
float msHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
float msNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(msHash(i), msHash(i + vec2(1.0, 0.0)), f.x),
        mix(msHash(i + vec2(0.0, 1.0)), msHash(i + vec2(1.0)), f.x), f.y);
}
`

// Hung wallpaper: each roll is a slightly different print batch, joints show
// as a hairline with the overlapping edge catching a little light, and the
// paper is faintly paler toward the top where it has faded.
const WALLCOVERING_FRAGMENT = /* glsl */`
    #include <map_fragment>
    float msFinish = 1.0;
    float msMotif = 0.0;
    #ifdef USE_MAP
    {
        // Damask is woven/printed tone-on-tone: the motif is the satin part.
        msMotif = smoothstep(0.0055, 0.0095, dot(sampledDiffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
        float rolls = vMapUv.x * ${MUSEUM_WALLCOVERING.rollsPerTile.toFixed(1)};
        float rollWidth = max(fwidth(rolls), 1e-5);
        float roll = floor(rolls);
        float joint = min(fract(rolls), 1.0 - fract(rolls));
        float jointCoverage = clamp(0.015 / rollWidth, 0.0, 1.0);
        float hairline = (1.0 - smoothstep(0.004, 0.004 + rollWidth, joint)) * jointCoverage;
        float lip = (1.0 - smoothstep(0.004, 0.012 + rollWidth, abs(fract(rolls) - 0.012))) * jointCoverage;
        float batch = 1.0 + (msHash(vec2(roll, 7.0)) - 0.5) * 0.05;
        msFinish = batch * (1.0 - 0.32 * hairline) * (1.0 + 0.1 * lip);
        #ifdef MUSEUM_SURFACE_DETAIL
            // Soft hand-printed density variation within a roll.
            msFinish *= 0.965 + 0.07 * msNoise(vec2(rolls * 1.7, vMapUv.y * 3.1));
        #endif
        diffuseColor.rgb *= msFinish;
    }
    #endif
`

const PLASTER_FRAGMENT = /* glsl */`
    #include <map_fragment>
    float msFinish = 1.0;
    #ifdef MUSEUM_SURFACE_DETAIL
    #ifdef USE_NORMALMAP
    {
        // Lime-plaster clouding at trowel and hand scale.
        vec2 plasterP = vNormalMapUv;
        float cloud = msNoise(plasterP * 0.55) * 0.6 + msNoise(plasterP * 1.9 + 3.7) * 0.4;
        msFinish = 0.955 + 0.09 * cloud;
        diffuseColor.rgb *= msFinish;
    }
    #endif
    #endif
`

// Satin motif against a matte ground: the pattern glints as the visitor
// moves past a sconce instead of reading as flat print.
const WALLCOVERING_ROUGHNESS = /* glsl */`
    #include <roughnessmap_fragment>
    roughnessFactor *= mix(1.08, 0.7, msMotif);
`
const WALLCOVERING_SHEEN = /* glsl */`
    #include <lights_physical_fragment>
    #ifdef USE_SHEEN
        material.sheenColor *= mix(0.7, 1.6, msMotif);
    #endif
`

// Baked bounce light is carried by the emissive term, so it gets the same finish.
const EMISSIVE_FINISH = /* glsl */`
    #include <emissivemap_fragment>
    totalEmissiveRadiance *= msFinish;
`

// For the surface that is all of the gallery's in one (museumOneSurface).
export const MUSEUM_SURFACE_GLSL = Object.freeze({ hash: HASH_GLSL, wallcovering: WALLCOVERING_FRAGMENT, plaster: PLASTER_FRAGMENT, wallcoveringRoughness: WALLCOVERING_ROUGHNESS, wallcoveringSheen: WALLCOVERING_SHEEN })

function withDetail(shader, detail) {
    if (detail) shader.fragmentShader = `#define MUSEUM_SURFACE_DETAIL\n${shader.fragmentShader}`
}

export function applyMuseumWallcoveringFinish(shader, { detail = true } = {}) {
    withDetail(shader, detail)
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${HASH_GLSL}`)
        .replace('#include <map_fragment>', WALLCOVERING_FRAGMENT)
        .replace('#include <emissivemap_fragment>', EMISSIVE_FINISH)
        .replace('#include <roughnessmap_fragment>', WALLCOVERING_ROUGHNESS)
        .replace('#include <lights_physical_fragment>', WALLCOVERING_SHEEN)
}

export function applyMuseumPlasterFinish(shader, { detail = true } = {}) {
    withDetail(shader, detail)
    shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${HASH_GLSL}`)
        .replace('#include <map_fragment>', PLASTER_FRAGMENT)
        .replace('#include <emissivemap_fragment>', EMISSIVE_FINISH)
}

export const MUSEUM_SURFACE_FINISH_KEYS = Object.freeze({
    wallcovering: { detail: () => 'museum-wallcovering-v1-detail', base: () => 'museum-wallcovering-v1' },
    plaster: { detail: () => 'museum-plaster-v1-detail', base: () => 'museum-plaster-v1' },
})
