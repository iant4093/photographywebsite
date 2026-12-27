import { applyMuseumFinishShader, FINISH_GLSL, FINISH_SURFACE } from '../../utils/museumGalleryFinish'
import { MUSEUM_PARQUET_GLSL } from '../../utils/museumParquet'
import { MUSEUM_SURFACE_GLSL } from '../../utils/museumSurfaceFinish'

// Everything the gallery is made of, written into one surface: plain things and
// their finishes (museumGalleryFinish), what stands in the cases, plaster, the
// hung cloth and the floors. A number says which a thing is; the rest is passed
// over. Each part's sums are its own file's, word for word. A material says what
// it is on its `onBeforeCompile` (`oneSurface`), which still gives it its
// uniforms and whatever moves its corners.
export const MUSEUM_SURFACES = Object.freeze({ finish: 0, plaster: 1, wallcovering: 2, parquet: 3 })

// The floor works its board out once and uses it in five places: named outside,
// so that each of those can be inside an `if` of its own.
const named = new Set()
function outside(code) {
    let depth = 0
    return code.split('\n').map(line => {
        const at = depth
        depth += line.split('{').length - line.split('}').length
        return at ? line : line.replace(/^\s*(float|vec2|bool) (\w+) = /, (_, type, name) => {
            named.add(`${type} ${name};`)
            return `${name} = `
        })
    }).join('\n')
}
const resolve = outside(MUSEUM_PARQUET_GLSL.resolve)
const inner = (code, declared) => {
    if (!code.includes(declared)) throw new Error(`One surface: "${declared}" is gone`)
    return code.replace(declared, '')
}
const { hash, wallcovering, plaster, wallcoveringRoughness, wallcoveringSheen } = MUSEUM_SURFACE_GLSL
const cloth = inner(inner(wallcovering, 'float msFinish = 1.0;'), 'float msMotif = 0.0;')
const wall = inner(plaster, 'float msFinish = 1.0;')
const without = (code, include) => inner(code, `#include <${include}>`)

const HOOKS = {
    common: `#include <common>
uniform int museumSurface;
uniform float museumBounce;
uniform float museumFinishLocal;
uniform vec4 damaskDye;
varying vec2 vMuseumSurfaceResponse;
float msFinish = 1.0;
float msMotif = 0.0;
${[...named].join('\n')}
${hash}
${FINISH_GLSL}
${MUSEUM_PARQUET_GLSL.common}`,
    map_fragment: `
if ( museumSurface == 3 ) {
${resolve}
${MUSEUM_PARQUET_GLSL.map}
} else {
    #include <map_fragment>
    if ( museumSurface == 2 ) {
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.r * damaskDye.rgb, damaskDye.w );
${without(cloth, 'map_fragment')}
    } else if ( museumSurface == 1 ) {
${without(wall, 'map_fragment')}
    }
}`,
    roughnessmap_fragment: `
float roughnessFactor = roughness;
if ( museumSurface == 3 ) {
${inner(MUSEUM_PARQUET_GLSL.roughness, 'float roughnessFactor = roughness;')}
} else {
    roughnessFactor *= texture2D( roughnessMap, vRoughnessMapUv ).g;
    if ( museumSurface == 2 ) {
${without(wallcoveringRoughness, 'roughnessmap_fragment')}
    }
    roughnessFactor *= vMuseumSurfaceResponse.x;
}`,
    metalnessmap_fragment: '#include <metalnessmap_fragment>\nmetalnessFactor *= vMuseumSurfaceResponse.y;',
    normal_fragment_maps: `
if ( museumSurface == 3 ) {
${MUSEUM_PARQUET_GLSL.normal}
} else {
    #include <normal_fragment_maps>
}
${FINISH_SURFACE}`,
    emissivemap_fragment: `#include <emissivemap_fragment>
if ( museumSurface == 2 ) totalEmissiveRadiance = mix( totalEmissiveRadiance, totalEmissiveRadiance.r * damaskDye.rgb, damaskDye.w );
totalEmissiveRadiance *= msFinish;
if ( museumBounce > 0.5 ) totalEmissiveRadiance *= vColor.rgb;
totalEmissiveRadiance *= mfTint;`,
    lights_physical_fragment: `#include <lights_physical_fragment>
if ( museumSurface == 3 ) {
    if ( ! pqStone ) {
        material.specularColor *= vec3( 0.2, 0.16, 0.12 );
        material.specularF90 *= 0.15;
        material.clearcoat *= 0.35;
    }
${without(MUSEUM_PARQUET_GLSL.clearcoat, 'lights_physical_fragment')}
} else if ( museumSurface == 2 ) {
${without(wallcoveringSheen, 'lights_physical_fragment')}
}`,
    opaque_fragment: `
if ( museumSurface == 3 ) {
${without(MUSEUM_PARQUET_GLSL.reflections, 'opaque_fragment')}
}
#include <opaque_fragment>`,
}

// (Every part's look-ups take the coarse way on a phone, all at once.)
const texts = new Map()
export function museumSurfaceFragment(fragmentShader, detail) {
    if (!texts.has(detail)) {
        const text = Object.entries(HOOKS).reduce((all, [name, code]) => {
            if (!all.includes(`#include <${name}>`)) throw new Error(`One surface: three has no ${name}`)
            return all.replace(`#include <${name}>`, () => code)
        }, fragmentShader)
        texts.set(detail, `${detail ? '#define MUSEUM_SURFACE_DETAIL\n' : ''}${text}`)
    }
    return texts.get(detail)
}

// The corners' half: the material's own, and what all surfaces hand on.
export function museumSurfaceVertex(vertexShader) {
    let text = vertexShader
    if (!text.includes('vMfPos')) {
        const shader = { uniforms: {}, vertexShader: text, fragmentShader: '' }
        applyMuseumFinishShader(shader)
        text = shader.vertexShader
    }
    if (!text.includes('vMuseumSurfaceResponse')) {
        text = text.replace('#include <common>', '#include <common>\nvarying vec2 vMuseumSurfaceResponse;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMuseumSurfaceResponse = vec2(1.0);')
    }
    return text
}

export function museumSurfaceUniforms(uniforms, { surface = 'finish', bounce = false } = {}) {
    uniforms.museumSurface = { value: MUSEUM_SURFACES[surface] }
    uniforms.museumBounce = { value: bounce ? 1 : 0 }
    uniforms.museumFinishKind ??= { value: 0 }
    uniforms.museumFinishLocal ??= { value: 0 }
}
