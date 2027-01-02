import * as THREE from 'three'

// However a thing is laid over what is behind it (solid, see-through, as light),
// the graphics side makes its shader ready again for each way: a tenth of a
// second, with nothing else drawn. So all of a shared shader's are laid over one
// way, and the shader itself does the sum that tells them apart.
const SOLID = 0
const OVER = 1
const LIGHT = 2
const AS_IT_IS = 3

export const MUSEUM_BLEND_GLSL = /* glsl */`
uniform int museumBlend;
vec4 museumBlended( vec4 seen ) {
    if ( museumBlend == ${AS_IT_IS} ) return seen;
    vec4 kept = clamp( seen, 0.0, 1.0 );
    if ( museumBlend == ${SOLID} ) return vec4( kept.rgb, 1.0 );
    return vec4( kept.rgb * kept.a, museumBlend == ${OVER} ? kept.a : 0.0 );
}`

// For one that is laid over as it always was.
export const ownBlend = () => ({ value: AS_IT_IS })

// Sets the material's one way, and gives the uniform that says what it was.
export function oneBlend(material) {
    const { blending, premultipliedAlpha } = material
    const own = blending !== THREE.NoBlending && ((blending !== THREE.NormalBlending && blending !== THREE.AdditiveBlending) || premultipliedAlpha)
    if (own) return ownBlend()
    Object.assign(material, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        blendEquationAlpha: null, blendSrcAlpha: null, blendDstAlpha: null })
    // (Read when it is drawn: what fades in is solid once it is there.)
    return { get value() { return blending === THREE.NoBlending || (blending === THREE.NormalBlending && !material.transparent) ? SOLID : blending === THREE.NormalBlending ? OVER : LIGHT } }
}
