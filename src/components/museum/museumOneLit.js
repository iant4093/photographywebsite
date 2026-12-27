import * as THREE from 'three'
import { described, lightAnywhere } from './museumOneShader'
import { museumSurfaceFragment, museumSurfaceUniforms, museumSurfaceVertex } from './museumOneSurface'
import { litParts, mixLit, onlyMoves } from './museumOneMix'
import { museumTouch } from '../../utils/museumLayers'

// What a first visit waits for is the number of its shaders. Three writes a new
// one for every set of things a surface has: a picture, relief, gloss, a lacquer,
// a sheen, colours, one side or two, how many lamps there are. The hall had
// thirty that way, of which all but a line or two in a hundred was the same.
// Here every lit surface wears one, that knows all of it: what a surface does
// not have is there as nothing (a white dot, a lacquer of zero), and stepped
// over. The sums are three's own, so it looks the same.
const DOTS = ['map', 'aoMap', 'normalMap', 'emissiveMap', 'metalnessMap', 'roughnessMap']
// What would need code of its own.
const RARE = ['alphaMap', 'lightMap', 'displacementMap', 'bumpMap', 'anisotropyMap', 'iridescenceMap', 'transmissionMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap',
    'sheenColorMap', 'sheenRoughnessMap', 'specularColorMap', 'specularIntensityMap']
const RARE_AMOUNTS = ['anisotropy', 'dispersion', 'iridescence', 'transmission', 'retroreflectivity']
const WHITE = Object.freeze({ color: [1, 1, 1], instanceColor: [1, 1, 1] })

const dot = colorSpace => {
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    texture.colorSpace = colorSpace
    texture.needsUpdate = true
    return texture
}
const dots = {}
const NONE = Object.freeze(new THREE.Vector2(0, 0))
const dotFor = name => (name === 'map' || name === 'emissiveMap' ? dots.colour ??= dot(THREE.SRGBColorSpace) : dots.plain ??= dot(THREE.NoColorSpace))

const swap = (text, from, to) => {
    if (!text.includes(from)) throw new Error(`One lit shader: three no longer says "${from.trim().slice(0, 60)}"`)
    return text.replace(from, to)
}
// What a surface has none of is not worked out.
const SKIPS = {
    // (Facets are a matter of asking for them.)
    normal_fragment_begin: text => swap(text, 'normal *= faceDirection;', `normal *= faceDirection;
		if ( museumFacets > 0.5 ) normal = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );`),
    common: text => `${text}\nuniform float museumFacets;`,
    normal_fragment_maps: text => swap(swap(text, 'vec3 mapN = texture2D( normalMap', 'if ( normalScale != vec2( 0.0 ) ) {\n\tvec3 mapN = texture2D( normalMap'),
        'normal = normalize( tbn * mapN );', 'normal = normalize( tbn * mapN );\n\t}'),
    lights_fragment_maps: text => swap(text, 'clearcoatRadiance += getIBLRadiance(', 'if ( material.clearcoat > 0.0 ) clearcoatRadiance += getIBLRadiance('),
    lights_physical_pars_fragment: text => {
        const lacquer = swap(swap(swap(text, 'float dotNLcc = saturate(', 'if ( material.clearcoat > 0.0 ) {\n\t\tfloat dotNLcc = saturate('),
            'clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );',
            'clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );\n\t\t}'),
        'clearcoatSpecularIndirect += clearcoatRadiance *', 'if ( material.clearcoat > 0.0 ) clearcoatSpecularIndirect += clearcoatRadiance *')
        // (From where it is worked out: before that they are only named.)
        const from = lacquer.indexOf('void RE_Direct_Physical')
        return lacquer.slice(0, from) + lacquer.slice(from).replace(/#ifdef USE_SHEEN\n([\s\S]*?)#endif/g, (_, code) => `#ifdef USE_SHEEN\n\tif ( material.sheenColor != vec3( 0.0 ) ) {\n${code}\t}\n#endif`)
    },
}
const START = 'IncidentLight directLight;'
const LAMPS = /* glsl */`
	float sunShade = 1.0;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	{
		DirectionalLightShadow sunShadow = directionalLightShadows[ 0 ];
		if ( receiveShadow && sunShadow.shadowIntensity > 0.0 ) sunShade = getShadow( directionalShadowMap[ 0 ], sunShadow.shadowMapSize, sunShadow.shadowIntensity, sunShadow.shadowBias, sunShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] );
	}
	#endif
	for ( int lamp = 0; lamp < NUM_POINT_LIGHTS + NUM_SPOT_LIGHTS + NUM_DIR_LIGHTS; lamp ++ ) {
		directLight.visible = false;
		if ( lamp < NUM_POINT_LIGHTS ) {
			if ( pointLights[ lamp ].color != vec3( 0.0 ) ) getPointLightInfo( pointLights[ lamp ], geometryPosition, directLight );
		} else if ( lamp < NUM_POINT_LIGHTS + NUM_SPOT_LIGHTS ) {
			if ( spotLights[ lamp - NUM_POINT_LIGHTS ].color != vec3( 0.0 ) ) getSpotLightInfo( spotLights[ lamp - NUM_POINT_LIGHTS ], geometryPosition, directLight );
		} else if ( directionalLights[ 0 ].color != vec3( 0.0 ) ) {
			getDirectionalLightInfo( directionalLights[ 0 ], directLight );
			directLight.color *= sunShade;
		}
		if ( directLight.visible ) RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
`
SKIPS.lights_fragment_begin = text => {
    const from = text.indexOf(START)
    const to = text.lastIndexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )')
    if (from < 0 || to < from) throw new Error('One lit shader: three lays its lights out differently')
    return `${text.slice(0, from + START.length)}\n${LAMPS}\n${text.slice(to)}`
}
let skipping = null
const skipped = () => (skipping ??= new Map(Object.entries(SKIPS).map(([name, edit]) => [name, edit(THREE.ShaderChunk[name])])))
const skipWhatIsNot = fragmentShader => [...skipped()].reduce((text, [name, code]) => text.replace(`#include <${name}>`, () => code), fragmentShader)
const litChunk = name => skipped().get(name) ?? THREE.ShaderChunk[name]

// What only the things that wear it know: how often they are repeated, and from what.
export function litKind(object) {
    const { geometry } = object
    if (object.isSkinnedMesh || object.isSprite || Object.keys(geometry?.morphAttributes ?? {}).length || object.morphTexture) return null
    return (object.isBatchedMesh ? `b${object._colorsTexture ? 1 : 0}` : object.isInstancedMesh ? 'i' : 'm') + (geometry?.attributes.normal ? '' : 'n') + (geometry?.attributes.tangent ? 't' : '')
}

const plain = THREE.Material.prototype.onBeforeCompile
export function canWearOneLit(material) {
    return Boolean(material?.isMeshStandardMaterial) && !material.isRawShaderMaterial && material.normalMapType === THREE.TangentSpaceNormalMap
        && !material.wireframe && !RARE.some(name => material[name]) && !RARE_AMOUNTS.some(name => material[name] > 0)
}

const texts = new Map()
const worn = new WeakSet()
// Shapes that are moved alike have one half of a shader, whatever they are called.
const corners = new Map()
const cornersOf = new Map()
function cornerKey(material, compile, ownKey) {
    if (compile === plain) return 0
    const id = `${ownKey.call(material)}|${Object.keys(material.defines ?? {})}`
    if (!cornersOf.has(id)) {
        const { vertexShader, fragmentShader } = THREE.ShaderLib.physical
        const shader = { uniforms: {}, vertexShader, fragmentShader }
        compile.call(material, shader)
        const text = `${Object.entries(material.defines ?? {}).filter(([name]) => name !== 'STANDARD' && name !== 'PHYSICAL')}${museumSurfaceVertex(shader.vertexShader)}`
        if (!corners.has(text)) corners.set(text, corners.size + 1)
        cornersOf.set(id, corners.get(text))
    }
    return cornersOf.get(id)
}
// Those with code of their own: what each adds, and the shader several share.
const FINISH = Object.freeze({ surface: 'finish' })
const partsOf = new Map()
const adds = material => {
    const key = material.customProgramCacheKey()
    if (!partsOf.has(key)) {
        const extra = Object.keys(material.defines ?? {}).some(name => name !== 'STANDARD' && name !== 'PHYSICAL')
        partsOf.set(key, extra ? null : litParts(material.onBeforeCompile, material))
    }
    return partsOf.get(key)
}
// (In one order: the same few read the same, whoever was found first.)
const mixOf = (own, id) => {
    try {
        return { ...mixLit([...own].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, parts]) => ({ key, parts })), litChunk), id }
    } catch {
        // Each keeps its own.
        return null
    }
}
// What many rooms have, as one that is the same everywhere; and for the rest, the
// one they were first put into, with whoever was there with them.
let commons = null
let commonParts = null
export function setCommonLit(materials) {
    commonParts = materials
}
const common = () => {
    if (commonParts) {
        commons = mixOf(new Map(commonParts().map(material => [material.customProgramCacheKey(), adds(material)])), 'common')
        commonParts = null
    }
    return commons
}
const placed = new Map()
let made = 0
const placeOf = material => `${material.alphaTest > 0 ? 'cut' : ''}${material.customProgramCacheKey()}`
function placeTogether(materials) {
    for (const cutOut of [false, true]) {
        const fresh = new Map()
        for (const material of materials) {
            if (material.alphaTest > 0 !== cutOut || placed.has(placeOf(material)) || (!cutOut && common()?.of.has(material.customProgramCacheKey()))) continue
            const parts = adds(material)
            if (parts && !onlyMoves(parts)) fresh.set(material.customProgramCacheKey(), parts)
        }
        if (!fresh.size) continue
        const mix = fresh.size > 1 ? mixOf(fresh, made += 1) : null
        for (const key of fresh.keys()) placed.set(`${cutOut ? 'cut' : ''}${key}`, mix)
    }
}
const mixFor = material => {
    if (!(material.alphaTest > 0) && commons?.of.has(material.customProgramCacheKey())) return commons
    return placed.get(placeOf(material)) ?? null
}
export function wearOneLit(material, kind) {
    if (worn.has(material)) return material
    worn.add(material)
    const compile = material.onBeforeCompile
    const ownKey = material.customProgramCacheKey
    // One of the gallery's own surfaces, or one with code nobody else has.
    const mix = compile === plain || compile.oneSurface ? null : mixFor(material)
    const mixed = mix?.of.get(ownKey.call(material))
    const surface = compile === plain ? FINISH : compile.oneSurface ?? (compile !== plain && onlyMoves(adds(material)) ? FINISH : undefined)
    const detail = surface ? surface.detail ?? !museumTouch() : false
    const body = surface ? `museum${detail ? '+' : ''}|${cornerKey(material, compile, ownKey)}` : mixed ? `mix${mix.id}|${mixed.number}` : ownKey.call(material)
    material.vertexColors = true
    material.defaultAttributeValues = WHITE
    material.isRawShaderMaterial = true
    // Three writes a plain material's (which has none) over the shader's own 1.5.
    material.ior ??= 1.5
    material.defines = { ...material.defines, STANDARD: '', PHYSICAL: '' }
    material.customProgramCacheKey = function () {
        const channels = DOTS.map(name => this[name]?.channel ?? 0).join('')
        return `one-lit|${body}|${kind}|${channels}${this.normalMap?.format === THREE.RGFormat ? 'p' : ''}|${described(this, true)}`
    }
    material.onBeforeCompile = function (shader, renderer) {
        const { fragmentShader } = shader
        compile.call(this, shader, renderer)
        const { uniforms } = shader
        if (surface) {
            museumSurfaceUniforms(uniforms, surface)
            shader.vertexShader = museumSurfaceVertex(shader.vertexShader)
            shader.fragmentShader = museumSurfaceFragment(fragmentShader, detail)
        } else if (mixed) {
            shader.vertexShader = mixed.vertexShader
            shader.fragmentShader = mix.fragmentShader
            for (const name of mixed.uniforms) if (uniforms[name]) uniforms[name + mixed.suffix] = uniforms[name]
            for (const name of mix.pictures) uniforms[name] ??= { value: null }
            uniforms.museumMix = { value: mixed.number }
        }
        shader.isRawShaderMaterial = false
        const wearer = this
        for (const name of DOTS) {
            shader[name] = true
            shader[`${name}Uv`] = this[name]?.channel ? `uv${this[name].channel}` : 'uv'
            // (Read when it is drawn: one may come later, or be let go of.)
            uniforms[name] = { get value() { return wearer[name] ?? dotFor(name) }, set value(_) { /* three sets the material's own */ } }
        }
        uniforms.normalScale = { get value() { return wearer.normalMap ? wearer.normalScale : NONE } }
        uniforms.museumFacets = { get value() { return wearer.flatShading ? 1 : 0 } }
        Object.assign(shader, { flatShading: false, normalMapTangentSpace: true, clearcoat: true, sheen: true, vertexColors: true, vertexAlphas: true, doubleSided: false, opaque: false })
        if (shader.instancing) shader.instancingColor = true
        lightAnywhere(shader, renderer, false)
        const text = surface ? detail : mixed ? `mix${mix.id}` : body
        if (!texts.has(text)) texts.set(text, skipWhatIsNot(shader.fragmentShader))
        shader.fragmentShader = texts.get(text)
    }
    return material
}

// Every lit surface of a scene. One worn by things of two kinds (a lone chair
// and a row of them) becomes one for each, the second living off the first.
export function shareOneLit(scene) {
    const wearers = new Map()
    scene.traverse(object => {
        if (!object.isMesh || object.userData.standIn) return
        for (const material of [object.material].flat()) {
            if (!canWearOneLit(material)) continue
            const kind = litKind(object)
            if (!wearers.has(material)) wearers.set(material, new Map())
            const kinds = wearers.get(material)
            kinds.set(kind, [...kinds.get(kind) ?? [], object])
        }
    })
    placeTogether([...wearers.keys()].filter(material => material.onBeforeCompile !== plain && !material.onBeforeCompile.oneSurface))
    for (const [material, kinds] of wearers) {
        // (Colours a material leaves out on purpose must stay unseen.)
        if (kinds.has(null) || (!material.vertexColors && [...kinds.values()].flat().some(({ geometry }) => geometry?.attributes.color))) continue
        const [first, ...others] = [...kinds.keys()].sort()
        for (const [index, kind] of others.entries()) {
            const twin = Object.create(material, { id: { value: material.id + (index + 1) / 8 } })
            for (const object of kinds.get(kind)) object.material = Array.isArray(object.material) ? object.material.map(each => (each === material ? twin : each)) : twin
            wearOneLit(twin, kind)
        }
        wearOneLit(material, first)
        material.needsUpdate = true
    }
}
