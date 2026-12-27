import * as THREE from 'three'
import { described, lightAnywhere } from './museumOneShader'
import { museumSurfaceBody, museumSurfaceFragment, museumSurfaceUniforms, museumSurfaceVertex } from './museumOneSurface'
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
const PICTURES = new THREE.Vector4()
const NONE = Object.freeze(new THREE.Vector2(0, 0))
const dotFor = name => (name === 'map' || name === 'emissiveMap' ? dots.colour ??= dot(THREE.SRGBColorSpace) : dots.plain ??= dot(THREE.NoColorSpace))

const swap = (text, from, to) => {
    if (!text.includes(from)) throw new Error(`One lit shader: three no longer says "${from.trim().slice(0, 60)}"`)
    return text.replace(from, to)
}
// What a surface has none of is not worked out.
const uvOf = name => `v${name[0].toUpperCase()}${name.slice(1)}Uv`
// Which of these it has: ao, light of its own, metal, gloss.
const hasOf = name => `museumPictures.${{ aoMap: 'x', emissiveMap: 'y', metalnessMap: 'z', roughnessMap: 'w' }[name]}`
const SKIPS = {
    // (Facets are a matter of asking for them.)
    normal_fragment_begin: text => swap(text, 'normal *= faceDirection;', `normal *= faceDirection;
		if ( museumFacets > 0.5 ) normal = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );`),
    common: text => `${text}\nuniform float museumFacets;\nuniform vec4 museumPictures;\n#ifndef USE_CLEARCOAT\nuniform float clearcoat;\nuniform float clearcoatRoughness;\n#endif`,
    normal_fragment_maps: text => swap(swap(text, 'vec3 mapN = texture2D( normalMap', 'if ( normalScale != vec2( 0.0 ) ) {\n\tvec3 mapN = texture2D( normalMap'),
        'normal = normalize( tbn * mapN );', 'normal = normalize( tbn * mapN );\n\t}'),
    // One place on its picture for each point, not six the same: the rest are worked
    // out from it where they are asked for.
    uv_pars_fragment: () => `varying vec2 vMuseumUv;
${DOTS.map(name => `uniform mat3 ${name}Transform;\n#define ${uvOf(name)} ( ( ${name}Transform * vec3( vMuseumUv, 1.0 ) ).xy )`).join('\n')}`,
    ...Object.fromEntries([['aomap_fragment', 'aoMap'], ['emissivemap_fragment', 'emissiveMap'], ['metalnessmap_fragment', 'metalnessMap'], ['roughnessmap_fragment', 'roughnessMap']].map(([chunk, name]) => [chunk,
        text => swap(text, `texture2D( ${name}, ${uvOf(name)} )`, `( ${hasOf(name)} > 0.5 ? texture2D( ${name}, ${uvOf(name)} ) : vec4( 1.0 ) )`)])),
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
	LAMPS_HERE
		LAMP
		if ( directLight.visible ) RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
`
// (How many there are places for is fixed: told at the last moment, the chip cannot
// lay its steps out beforehand, and a frame takes half as long again.)
const LAMP = /* glsl */`directLight.visible = false;
		#if NUM_POINT_LIGHTS > 0
		if ( lamp < NUM_POINT_LIGHTS ) {
			if ( pointLights[ lamp ].color != vec3( 0.0 ) ) getPointLightInfo( pointLights[ lamp ], geometryPosition, directLight );
		} else
		#endif
		if ( lamp < NUM_POINT_LIGHTS + NUM_SPOT_LIGHTS ) {
			if ( spotLights[ lamp - NUM_POINT_LIGHTS ].color != vec3( 0.0 ) ) getSpotLightInfo( spotLights[ lamp - NUM_POINT_LIGHTS ], geometryPosition, directLight );
		} else if ( directionalLights[ 0 ].color != vec3( 0.0 ) ) {
			getDirectionalLightInfo( directionalLights[ 0 ], directLight );
			directLight.color *= sunShade;
		}`
const lit = text => text.replace('LAMPS_HERE', 'for ( int lamp = 0; lamp < NUM_POINT_LIGHTS + NUM_SPOT_LIGHTS + NUM_DIR_LIGHTS; lamp ++ ) {').replace(/\bLAMP\b/, LAMP)
// Lacquer, for all but the floor (which is all lacquer): three carries its sums
// along beside every other one, and that costs what has none as well. Here it is
// laid on at the end, the same, by what has some.
const LACQUER = /* glsl */`
	if ( clearcoat > 0.0 ) {
		float coat = saturate( clearcoat );
		float coatRoughness = min( max( clearcoatRoughness, 0.0525 ) + geometryRoughness, 1.0 );
		vec3 coatLight = vec3( 0.0 );
		LAMPS_HERE
			LAMP
			if ( ! directLight.visible ) continue;
			vec3 between = normalize( directLight.direction + geometryViewDir );
			float along = saturate( dot( nonPerturbedNormal, directLight.direction ) );
			vec3 coatF = F_Schlick( vec3( 0.04 ), 1.0, saturate( dot( geometryViewDir, between ) ) );
			float coatAlpha = pow2( coatRoughness );
			coatLight += along * directLight.color * ( coatF * ( V_GGX_SmithCorrelated( coatAlpha, along, saturate( dot( nonPerturbedNormal, geometryViewDir ) ) ) * D_GGX( coatAlpha, saturate( dot( nonPerturbedNormal, between ) ) ) ) );
		}
		vec3 coatMirror = getIBLRadiance( geometryViewDir, nonPerturbedNormal, coatRoughness ) * EnvironmentBRDF( nonPerturbedNormal, geometryViewDir, vec3( 0.04 ), 1.0, coatRoughness );
		#ifdef USE_AOMAP
			coatMirror *= ambientOcclusion;
		#endif
		vec3 coatOver = F_Schlick( vec3( 0.04 ), 1.0, saturate( dot( nonPerturbedNormal, geometryViewDir ) ) );
		outgoingLight = outgoingLight * ( 1.0 - coat * coatOver ) + ( coatLight + coatMirror ) * coat;
	}
`
function lacquerLast(fragmentShader) {
    const from = fragmentShader.search(/#ifdef USE_CLEARCOAT\s+float dotNVcc/)
    const to = fragmentShader.indexOf('#endif', from)
    if (from < 0) throw new Error('One lit shader: three lays its lacquer on differently')
    return `${fragmentShader.slice(0, from)}${lit(LACQUER)}${fragmentShader.slice(to + '#endif'.length)}`
}
SKIPS.lights_fragment_begin = text => {
    const from = text.indexOf(START)
    const to = text.lastIndexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )')
    if (from < 0 || to < from) throw new Error('One lit shader: three lays its lights out differently')
    return `${text.slice(0, from + START.length)}\n${lit(LAMPS)}\n${text.slice(to)}`
}
let skipping = null
const skipped = () => (skipping ??= new Map(Object.entries(SKIPS).map(([name, edit]) => [name, edit(THREE.ShaderChunk[name])])))
const CORNERS = { uv_pars_vertex: 'varying vec2 vMuseumUv;', uv_vertex: 'vMuseumUv = uv;' }
const oneUv = vertexShader => Object.entries(CORNERS).reduce((text, [name, code]) => text.replace(`#include <${name}>`, code), vertexShader)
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
        && !material.wireframe && !DOTS.some(name => material[name]?.channel) && !RARE.some(name => material[name]) && !RARE_AMOUNTS.some(name => material[name] > 0)
}

const texts = new Map()
const worn = new WeakSet()
const before = new WeakMap()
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
// `place`: 'hall' (and albums), or 'room': a photo room has four lamps more, and shadows.
export function wearOneLit(material, kind, place = 'hall') {
    if (worn.has(material)) return material
    worn.add(material)
    const compile = material.onBeforeCompile
    const ownKey = material.customProgramCacheKey
    before.set(material, { compile, ownKey })
    // One of the gallery's own surfaces, or one with code nobody else has.
    const mix = compile === plain || compile.oneSurface ? null : mixFor(material)
    const mixed = mix?.of.get(ownKey.call(material))
    const surface = compile === plain ? FINISH : compile.oneSurface ?? (compile !== plain && onlyMoves(adds(material)) ? FINISH : undefined)
    const detail = surface ? surface.detail ?? !museumTouch() : false
    // (One that only moves is as plain as one with no code at all.)
    const part = surface && museumSurfaceBody(surface, Boolean(compile.oneSurface))
    const body = surface ? `museum-${part}${detail ? '+' : ''}|${cornerKey(material, compile, ownKey)}` : mixed ? `mix${mix.id}|${mixed.number}` : ownKey.call(material)
    material.vertexColors = true
    material.defaultAttributeValues = WHITE
    material.isRawShaderMaterial = true
    // Three writes a plain material's (which has none) over the shader's own 1.5.
    material.ior ??= 1.5
    material.defines = { ...material.defines, STANDARD: '', PHYSICAL: '' }
    const wear = { now: kind }
    material.customProgramCacheKey = function () {
        const channels = DOTS.map(name => this[name]?.channel ?? 0).join('')
        return `one-lit|${place}|${body}|${wear.now}|${channels}${this.normalMap?.format === THREE.RGFormat ? 'p' : ''}|${described(this, true)}`
    }
    // Something new may wear it before it is shared again: known by what is drawn.
    const drawn = material.onBeforeRender
    material.onBeforeRender = function (renderer, scene, camera, geometry, object, group) {
        const same = object.isBatchedMesh ? 'b' : object.isInstancedMesh ? 'i' : 'm'
        wear.now = same === kind[0] ? kind : litKind(object) ?? kind
        drawn.call(this, renderer, scene, camera, geometry, object, group)
    }
    material.onBeforeCompile = function (shader, renderer) {
        const { fragmentShader } = shader
        compile.call(this, shader, renderer)
        const { uniforms } = shader
        if (surface) {
            museumSurfaceUniforms(uniforms, surface)
            shader.vertexShader = museumSurfaceVertex(shader.vertexShader)
            shader.fragmentShader = museumSurfaceFragment(fragmentShader, detail, part)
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
        uniforms.museumPictures = { get value() { return PICTURES.set(wearer.aoMap ? 1 : 0, wearer.emissiveMap ? 1 : 0, wearer.metalnessMap ? 1 : 0, wearer.roughnessMap ? 1 : 0) } }
        uniforms.normalScale = { get value() { return wearer.normalMap ? wearer.normalScale : NONE } }
        uniforms.museumFacets = { get value() { return wearer.flatShading ? 1 : 0 } }
        Object.assign(shader, { flatShading: false, normalMapTangentSpace: true, clearcoat: part === 'floor', sheen: part !== 'floor', vertexColors: true, vertexAlphas: true, doubleSided: false, opaque: false })
        if (shader.instancing) shader.instancingColor = true
        lightAnywhere(shader, renderer, { skipping: false, place })
        const text = surface ? `${part}${detail}` : mixed ? `mix${mix.id}` : body
        if (!texts.has(text)) texts.set(text, skipWhatIsNot(part === 'floor' ? shader.fragmentShader : lacquerLast(shader.fragmentShader)))
        shader.fragmentShader = texts.get(text)
        shader.vertexShader = oneUv(shader.vertexShader)
    }
    return material
}

// Every lit surface of a scene. One worn by things of two kinds (a lone chair
// and a row of them) becomes one for each, the second living off the first.
const twins = new WeakMap()
// The same material for another kind of thing, or another place: it lives off the first.
function twinOf(material, kind, place) {
    const first = Object.hasOwn(material, 'museumTwinOf') ? material.museumTwinOf : material
    if (!twins.has(first)) twins.set(first, new Map())
    const own = twins.get(first)
    const key = `${kind}${place}`
    if (!own.has(key)) {
        const twin = Object.create(first, { id: { value: first.id + (own.size + 1) / 32 }, museumTwinOf: { value: first } })
        // (As it was before it was given its shader.)
        const { compile, ownKey } = before.get(first) ?? { compile: first.onBeforeCompile, ownKey: first.customProgramCacheKey }
        Object.assign(twin, { onBeforeCompile: compile, customProgramCacheKey: ownKey, isRawShaderMaterial: false })
        own.set(key, twin)
    }
    return own.get(key)
}
const wornAs = new WeakMap()
export function shareOneLit(scene, place = 'hall') {
    const wearers = new Map()
    const wearing = (material, object) => {
        const kind = litKind(object)
        if (!wearers.has(material)) wearers.set(material, new Map())
        const kinds = wearers.get(material)
        kinds.set(kind, [...kinds.get(kind) ?? [], object])
    }
    scene.traverse(object => {
        if (!object.isMesh || object.userData.standIn) return
        for (const material of [object.material].flat()) {
            if (canWearOneLit(material) || (wornAs.has(material) && wornAs.get(material) !== `${litKind(object)}${place}`)) wearing(material, object)
        }
    })
    const swap = (objects, material, twin) => {
        for (const object of objects) object.material = Array.isArray(object.material) ? object.material.map(each => (each === material ? twin : each)) : twin
    }
    placeTogether([...wearers.keys()].filter(material => !wornAs.has(material) && material.onBeforeCompile !== plain && !material.onBeforeCompile.oneSurface))
    for (const [material, kinds] of wearers) {
        // (Colours a material leaves out on purpose must stay unseen.)
        if (kinds.has(null) || (!material.vertexColors && [...kinds.values()].flat().some(({ geometry }) => geometry?.attributes.color))) continue
        const all = [...kinds.keys()].sort()
        // One worn elsewhere already keeps what it has there.
        const [first, ...others] = wornAs.has(material) ? [null, ...all] : all
        for (const kind of others) {
            const twin = twinOf(material, kind, place)
            swap(kinds.get(kind), material, twin)
            wearOneLit(twin, kind, place)
            wornAs.set(twin, `${kind}${place}`)
        }
        if (first === null) continue
        wearOneLit(material, first, place)
        wornAs.set(material, `${first}${place}`)
        material.needsUpdate = true
    }
}
