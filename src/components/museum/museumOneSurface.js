import { applyMuseumFinishShader, FINISH_GLSL, FINISH_SURFACE } from '../../utils/museumGalleryFinish'
import { MUSEUM_PARQUET_GLSL } from '../../utils/museumParquet'
import { MUSEUM_SURFACE_GLSL } from '../../utils/museumSurfaceFinish'

// What the gallery is made of, in as few shaders as there can be: plain things and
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

// Three shaders rather than one: what a shader could do costs every pixel a
// little even where it does not (the chip keeps room for its longest way), and
// all in one was a third dearer to draw. The floor, things, and the walls.
// (A photo room has no papered walls: what is plain there is just that.)
export const museumSurfaceBody = ({ surface }, finished, place) => (surface === 'parquet' ? 'floor' : surface !== 'finish' ? 'walls' : finished ? 'things' : place === 'room' ? 'plain' : 'walls')
const pieces = body => {
    const [floor, things, walls] = ['floor', 'things', 'walls'].map(name => name === body)
    return {
        common: `#include <common>
uniform float museumBounce;
varying vec2 vMuseumSurfaceResponse;
varying vec3 vMfPos;
varying float vMfKind;
${walls ? `uniform int museumSurface;
uniform vec4 damaskDye;
float msFinish = 1.0;
float msMotif = 0.0;
${hash}` : ''}
${floor ? `${[...named].join('\n')}
${MUSEUM_PARQUET_GLSL.common}` : ''}
${things ? `uniform float museumFinishLocal;
${FINISH_GLSL.replace('varying vec3 vMfPos;', '').replace('varying float vMfKind;', '')}` : ''}`,
        map_fragment: floor ? `
${resolve}
${MUSEUM_PARQUET_GLSL.map}` : walls ? `
#include <map_fragment>
if ( museumSurface == 2 ) {
    diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.r * damaskDye.rgb, damaskDye.w );
${without(cloth, 'map_fragment')}
} else if ( museumSurface == 1 ) {
${without(wall, 'map_fragment')}
}` : '#include <map_fragment>',
        roughnessmap_fragment: floor ? MUSEUM_PARQUET_GLSL.roughness : `
#include <roughnessmap_fragment>
${walls ? `if ( museumSurface == 2 ) {
${without(wallcoveringRoughness, 'roughnessmap_fragment')}
}` : 'roughnessFactor *= vMuseumSurfaceResponse.x;'}`,
        metalnessmap_fragment: things ? '#include <metalnessmap_fragment>\nmetalnessFactor *= vMuseumSurfaceResponse.y;' : '#include <metalnessmap_fragment>',
        normal_fragment_maps: floor ? MUSEUM_PARQUET_GLSL.normal : `#include <normal_fragment_maps>
${things ? FINISH_SURFACE : ''}`,
        emissivemap_fragment: `#include <emissivemap_fragment>
${walls ? `if ( museumSurface == 2 ) totalEmissiveRadiance = mix( totalEmissiveRadiance, totalEmissiveRadiance.r * damaskDye.rgb, damaskDye.w );
totalEmissiveRadiance *= msFinish;` : ''}
if ( museumBounce > 0.5 ) totalEmissiveRadiance *= vColor.rgb;
${things ? 'totalEmissiveRadiance *= mfTint;' : ''}`,
        lights_physical_fragment: `#include <lights_physical_fragment>
${floor ? `if ( ! pqStone ) {
    material.specularColor *= vec3( 0.2, 0.16, 0.12 );
    material.specularF90 *= 0.15;
    material.clearcoat *= 0.35;
}
${without(MUSEUM_PARQUET_GLSL.clearcoat, 'lights_physical_fragment')}` : ''}
${walls ? `if ( museumSurface == 2 ) {
${without(wallcoveringSheen, 'lights_physical_fragment')}
}` : ''}`,
        opaque_fragment: `${floor ? without(MUSEUM_PARQUET_GLSL.reflections, 'opaque_fragment') : ''}
#include <opaque_fragment>`,
    }
}

// (Every part's look-ups take the coarse way on a phone, all at once.)
const texts = new Map()
export function museumSurfaceFragment(fragmentShader, detail, body) {
    const id = `${body}${detail}`
    if (!texts.has(id)) {
        const text = Object.entries(pieces(body)).reduce((all, [name, code]) => {
            if (!all.includes(`#include <${name}>`)) throw new Error(`One surface: three has no ${name}`)
            return all.replace(`#include <${name}>`, () => code)
        }, fragmentShader)
        texts.set(id, `${detail ? '#define MUSEUM_SURFACE_DETAIL\n' : ''}${text}`)
    }
    return texts.get(id)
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
