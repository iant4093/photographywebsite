import { ShaderChunk } from 'three'

// three.js writes a surface's whole lighting equation out once per light, so
// a room with seven lamps has it in every lit shader seven times, and a first
// visit waits while the graphics driver works through each copy. This gives
// the same sums as one loop: find each light's colour and direction, then
// light the surface in one place. A light that does not reach the pixel is
// passed over, so frames are no dearer. Anything unusual (point or spot
// shadows, projected maps, area sun lights) still takes three's own code.
const START = 'IncidentLight directLight;'
const END = '#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )'
const NAME = 'MUSEUM_LIGHT_LOOP'

const LOOP = /* glsl */`
#define ${NAME}
#if defined( RE_Direct ) && ( NUM_POINT_LIGHTS + NUM_SPOT_LIGHTS + NUM_DIR_LIGHTS > 0 )
	float sunShade = 1.0;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	{
		DirectionalLightShadow sunShadow = directionalLightShadows[ 0 ];
		if ( receiveShadow ) sunShade = getShadow( directionalShadowMap[ 0 ], sunShadow.shadowMapSize, sunShadow.shadowIntensity, sunShadow.shadowBias, sunShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] );
	}
	#endif
	for ( int lamp = 0; lamp < NUM_POINT_LIGHTS + NUM_SPOT_LIGHTS + NUM_DIR_LIGHTS; lamp ++ ) {
		directLight.visible = false;
		#if NUM_POINT_LIGHTS > 0
		if ( lamp < NUM_POINT_LIGHTS ) getPointLightInfo( pointLights[ lamp ], geometryPosition, directLight );
		#endif
		#if NUM_SPOT_LIGHTS > 0
		if ( lamp >= NUM_POINT_LIGHTS && lamp < NUM_POINT_LIGHTS + NUM_SPOT_LIGHTS ) getSpotLightInfo( spotLights[ lamp - NUM_POINT_LIGHTS ], geometryPosition, directLight );
		#endif
		#if NUM_DIR_LIGHTS > 0
		if ( lamp >= NUM_POINT_LIGHTS + NUM_SPOT_LIGHTS ) {
			getDirectionalLightInfo( directionalLights[ lamp - NUM_POINT_LIGHTS - NUM_SPOT_LIGHTS ], directLight );
			if ( lamp == NUM_POINT_LIGHTS + NUM_SPOT_LIGHTS ) directLight.color *= sunShade;
		}
		#endif
		if ( directLight.visible ) RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
#endif
`

export function museumLightLoop(chunk) {
    const from = chunk.indexOf(START)
    const to = chunk.indexOf(END)
    // A later three.js laid out differently keeps its own code.
    if (chunk.includes(NAME) || from < 0 || to < from) return chunk
    const after = from + START.length
    return `${chunk.slice(0, after)}
#if NUM_SPOT_LIGHT_MAPS == 0 && NUM_SPOT_LIGHT_SHADOWS == 0 && NUM_POINT_LIGHT_SHADOWS == 0 && NUM_DIR_LIGHT_SHADOWS < 2 && NUM_SUN_LIGHTS == 0
${LOOP}
#else
${chunk.slice(after, to)}
#endif
${chunk.slice(to)}`
}

ShaderChunk.lights_fragment_begin = museumLightLoop(ShaderChunk.lights_fragment_begin)

// A face seen from the front reads the same either way, so one-sided
// materials can take the two-sided code: otherwise each pair of materials
// that differ only in this builds the whole surface shader twice.
export const FACING_CHUNKS = Object.freeze(['normal_fragment_begin', 'normal_fragment_maps', 'clearcoat_normal_fragment_begin'])
for (const name of FACING_CHUNKS) ShaderChunk[name] = ShaderChunk[name].replaceAll('#ifdef DOUBLE_SIDED', '#if 1 // either side')

// The gallery's canvas has no transparency of its own, so what a solid
// surface writes there is never read: solid and see-through share a shader.
ShaderChunk.opaque_fragment = ShaderChunk.opaque_fragment.replace('#ifdef OPAQUE', '#if 0 // solid')
