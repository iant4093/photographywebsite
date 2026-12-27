import * as THREE from 'three'
import { MUSEUM_BLEND_GLSL, oneBlend } from './museumOneBlend'
import { described } from './museumOneShader'
import { MUSEUM_RIPPLED_MAP } from '../../utils/museumPaintingRipple'

// What museumOneLit is for lit surfaces, for those that are not: photographs and
// the ripple that runs over them, the sharper print fading in, the shade under a
// frame, signs, lamps. One shader; a picture, colours, fog and the gallery's own
// tone are each there or as good as not.
const OWN_KEYS = new Set(['museum-print-ripple', 'museum-artwork-blend-v1', 'album-photo'])
const RARE = ['alphaMap', 'aoMap', 'lightMap', 'specularMap', 'envMap']
const WHITE = Object.freeze({ color: [1, 1, 1], instanceColor: [1, 1, 1] })
const FAR = 1e9
let dot = null
function whiteDot() {
    if (dot) return dot
    dot = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    dot.colorSpace = THREE.SRGBColorSpace
    dot.needsUpdate = true
    return dot
}
const plain = THREE.Material.prototype.onBeforeCompile
const known = material => material.onBeforeCompile === plain || material.onBeforeCompile.oneFlat || OWN_KEYS.has(material.customProgramCacheKey())
export function canWearOneFlat(material) {
    return Boolean(material?.isMeshBasicMaterial) && !material.isRawShaderMaterial && !material.wireframe && !(material.alphaTest > 0) && !RARE.some(name => material[name]) && known(material)
}

let text = null
function flatFragment(fragmentShader) {
    if (text) return text
    const hooks = {
        common: `#include <common>
uniform float museumRipple;
uniform float museumRippleAspect;
uniform float museumDetailBlend;
uniform sampler2D museumPreviousMap;
uniform float museumFrameShade;
uniform float museumToned;
varying vec2 vMuseumFrameShadowUv;
${MUSEUM_BLEND_GLSL}`,
        map_fragment: `${MUSEUM_RIPPLED_MAP}
if ( museumDetailBlend < 1.0 ) diffuseColor.rgb = mix( texture2D( museumPreviousMap, museumPrintUV ).rgb, diffuseColor.rgb, museumDetailBlend );`,
        color_fragment: `#include <color_fragment>
if ( museumFrameShade > 0.5 ) {
    vec2 edgeDistance = min( vMuseumFrameShadowUv, 1.0 - vMuseumFrameShadowUv );
    float edge = min( edgeDistance.x * 3.54, edgeDistance.y * 2.64 );
    diffuseColor.a *= smoothstep( 0.0, 0.095, edge ) * ( 0.50 + smoothstep( 0.055, 0.115, edge ) * 0.50 );
}`,
        tonemapping_fragment: `#if defined( TONE_MAPPING )
if ( museumToned > 0.5 ) gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif`,
        dithering_fragment: '#include <dithering_fragment>\ngl_FragColor = museumBlended( gl_FragColor );',
    }
    text = Object.entries(hooks).reduce((all, [name, code]) => {
        if (!all.includes(`#include <${name}>`)) throw new Error(`One flat shader: three has no ${name}`)
        return all.replace(`#include <${name}>`, () => code)
    }, fragmentShader)
    return text
}
const flatVertex = vertexShader => vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vMuseumFrameShadowUv;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMuseumFrameShadowUv = uv;')

const worn = new WeakSet()
function wearOneFlat(material, kind) {
    if (worn.has(material)) return
    worn.add(material)
    const compile = material.onBeforeCompile
    const blend = oneBlend(material)
    material.vertexColors = true
    material.defaultAttributeValues = WHITE
    material.isRawShaderMaterial = true
    material.customProgramCacheKey = function () { return `one-flat|${kind}|${this.map?.channel ?? 0}|${described(this, 'flat')}` }
    material.onBeforeCompile = function (shader, renderer) {
        const { fragmentShader, vertexShader, uniforms } = shader
        compile.call(this, shader, renderer)
        shader.vertexShader = flatVertex(vertexShader)
        shader.fragmentShader = flatFragment(fragmentShader)
        // (Read when it is drawn: a painting far away lets go of its picture.)
        const wearer = this
        uniforms.map = { get value() { return wearer.map ?? whiteDot() }, set value(_) { /* three sets the material's own */ } }
        uniforms.museumRipple ??= { value: -1 }
        uniforms.museumRippleAspect ??= { value: 1 }
        uniforms.museumDetailBlend ??= { value: 1 }
        const previous = uniforms.museumPreviousMap
        uniforms.museumPreviousMap = { get value() { return previous?.value ?? whiteDot() } }
        uniforms.museumBlend = blend
        uniforms.museumFrameShade = { value: compile.oneFlat === 'frame shade' ? 1 : 0 }
        uniforms.museumToned = { get value() { return wearer.toneMapped ? 1 : 0 } }
        if (!this.fog) {
            uniforms.fogNear.value = FAR
            uniforms.fogFar.value = FAR * 2
            uniforms.fogDensity.value = 0
        }
        Object.assign(shader, { isRawShaderMaterial: false, map: true, mapUv: this.map?.channel ? `uv${this.map.channel}` : 'uv', vertexColors: true, vertexAlphas: true, doubleSided: false, opaque: false,
            useFog: shader.fog, toneMapping: renderer.getRenderTarget?.() ? THREE.NoToneMapping : renderer.toneMapping })
        if (shader.instancing) shader.instancingColor = true
    }
    material.needsUpdate = true
}

// For what joins a scene that has been through this already: as a `ref`, so that it
// wears the shader that is there before it is first drawn.
export const joinsOneFlat = mesh => { if (mesh) shareOneFlat(mesh) }
// (Always the same functions: fiber puts a new one back over what is worn.)
export const PRINT_RIPPLE_KEY = () => 'museum-print-ripple'
export const ARTWORK_BLEND_KEY = () => 'museum-artwork-blend-v1'
export const ALBUM_PHOTO_KEY = () => 'album-photo'

export function shareOneFlat(scene) {
    const wearers = new Map()
    scene.traverse(object => {
        if (!object.isMesh || object.isSkinnedMesh || object.userData.standIn) return
        for (const material of [object.material].flat()) {
            if (!canWearOneFlat(material)) continue
            const kind = Object.keys(object.geometry?.morphAttributes ?? {}).length || (!material.vertexColors && object.geometry?.attributes.color) ? null
                : object.isBatchedMesh ? `b${object._colorsTexture ? 1 : 0}` : object.isInstancedMesh ? 'i' : 'm'
            wearers.set(material, (wearers.get(material) ?? new Set()).add(kind))
        }
    })
    // (One worn by things of two kinds keeps its own.)
    for (const [material, kinds] of wearers) if (kinds.size === 1 && !kinds.has(null)) wearOneFlat(material, [...kinds][0])
}
