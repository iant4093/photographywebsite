import { useLayoutEffect } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'

// Three builds a shader anew for every set of lights it is drawn under, even
// one that looks at none of them. The gallery and its album wings have a sun and
// one or two spots; a photo room has four lamps more, and shadows. So stepping
// into one built everything a visitor wears, and all they bring with them, a
// second time: half of what a room costs. These materials have one shader for
// every room: it has a place for each light there may be anywhere, and those
// that are out are passed over. It looks as three's own does.
const POINTS = 4
const SPOTS = 2
// How many there really are: phones, and Firefox, have fewer ceiling lamps
// (MuseumScene says so), and with them fewer in a photo room.
let ceilingLamps = SPOTS
export const setMuseumCeilingLamps = count => { ceilingLamps = count }
export const museumPhotoPointSlots = (lamps = ceilingLamps) => (lamps >= 2 ? POINTS : 2)
const lampsIn = place => ({ hall: [0, ceilingLamps], room: [museumPhotoPointSlots(), ceilingLamps] }[place] ?? [POINTS, SPOTS])
export const museumLampKey = place => lampsIn(place).join('')

// Three tells shaders apart by a key of everything it knows, lights and all. Only
// "raw" ones are told apart by what they say of themselves; these are raw as
// far as that key goes, and put together as usual (`shader.isRawShaderMaterial` below).
// So whatever else can differ between two uses has to be in what they say:
const page = { gl: null, scene: null }
export function useOneShaderPage() {
    const gl = useThree(state => state.gl)
    const scene = useThree(state => state.scene)
    useLayoutEffect(() => {
        Object.assign(page, { gl, scene })
    }, [gl, scene])
}
// Runs something as if `scene` were the gallery's (its fog and reflections are in what shaders are told apart by).
export function asMuseumPage(gl, scene, run) {
    const before = { ...page }
    Object.assign(page, { gl, scene })
    try {
        return run()
    } finally {
        Object.assign(page, before)
    }
}
const PICTURES = ['map', 'alphaMap', 'aoMap', 'bumpMap', 'normalMap', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'envMap', 'lightMap', 'anisotropyMap',
    'sheenColorMap', 'sheenRoughnessMap', 'specularColorMap', 'specularIntensityMap', 'clearcoatMap', 'transmissionMap', 'iridescenceMap']
const AMOUNTS = ['alphaTest', 'anisotropy', 'clearcoat', 'dispersion', 'iridescence', 'sheen', 'transmission']
const SWITCHES = ['vertexColors', 'flatShading', 'alphaToCoverage', 'alphaHash', 'premultipliedAlpha', 'dithering', 'sizeAttenuation', 'toneMapped', 'wireframe']
const SHARED_SWITCHES = ['alphaToCoverage', 'alphaHash', 'premultipliedAlpha', 'dithering', 'toneMapped']
// `shared`: for a shader that has all pictures, coats and sides in it already.
export function described(material, shared = false) {
    const { gl, scene } = page
    let bits = ''
    if (shared) bits = `${material.alphaTest > 0 ? 1 : 0}${SHARED_SWITCHES.map(name => (material[name] && !(shared === 'flat' && name === 'toneMapped') ? 1 : 0)).join('')}s${material.side === THREE.BackSide && shared !== 'flat' ? 1 : 0}`
    else {
        for (const name of PICTURES) bits += material[name] ? material[name].channel ?? 0 : '-'
        for (const name of AMOUNTS) bits += material[name] > 0 ? 1 : 0
        for (const name of SWITCHES) bits += material[name] ? 1 : 0
        bits += `s${material.side}${material.transparent === false && material.blending === THREE.NormalBlending ? 'o' : 't'}`
    }
    const target = gl?.getRenderTarget?.()
    return `${bits}|${scene?.environment ? 1 : 0}${material.fog && scene?.fog ? scene.fog.isFogExp2 ? 2 : 1 : 0}`
        + `|${target ? `t${target.texture.colorSpace}` : `c${gl?.outputColorSpace}.${gl?.toneMapping}`}|${gl?.shadowMap?.enabled ? gl.shadowMap.type : '-'}`
}

const OUT = new THREE.Color(0, 0, 0)
const NOWHERE = new THREE.Vector3(0, -1, 0)
const DARK_POINT = { position: NOWHERE, color: OUT, distance: 1, decay: 2 }
const DARK_SPOT = { position: NOWHERE, direction: NOWHERE, color: OUT, distance: 1, decay: 2, coneCos: 1, penumbraCos: 1 }
const DARK_SUN = { direction: NOWHERE, color: OUT }
const NO_SHADOW = { shadowIntensity: 0, shadowBias: 0, shadowNormalBias: 0, shadowRadius: 1, shadowMapSize: new THREE.Vector2(1, 1) }

// A list of lights as three hands it over, made up to as many as the shader has places for.
class Places {
    constructor(count, empty) {
        this.given = []
        this.all = Array(count).fill(empty)
        this.empty = empty
        this.needsUpdate = true
    }

    set value(given) { this.given = given }

    get value() {
        for (let place = 0; place < this.all.length; place += 1) this.all[place] = this.given?.[place] ?? this.empty
        return this.all
    }
}

// A map of no shadows, for rooms without: a sampler left pointing at any other
// picture has the browser refuse the draw.
let clear = null
class NoShadowMap {
    constructor(shadows) {
        this.shadows = shadows
        if (!clear) {
            clear = new THREE.DepthTexture(1, 1)
            clear.compareFunction = THREE.LessEqualCompare
            clear.needsUpdate = true
        }
        this.value = [clear]
    }

    // (With shadows in the room three sets the map itself, before anything else.)
    get needsUpdate() { return !this.shadows.given?.length }
}

// Lights that are out are not worked out at all.
const LIGHTS = (() => {
    const text = THREE.ShaderChunk.lights_fragment_begin
    const skipping = ['point', 'spot'].reduce((all, kind) => all.replace(
        new RegExp(`(${kind}Light\\s*=\\s*${kind}Lights\\[\\s*i\\s*\\];)([\\s\\S]*?RE_Direct\\([^;]*;)`),
        `$1\n\t\tif ( ${kind}Light.color != vec3( 0.0 ) ) {$2\n\t\t}`), text)
    return skipping.replace(/(\bdirectLight\.visible && receiveShadow)( \) \? getShadow\( directionalShadowMap)/, '$1 && directionalLightShadow.shadowIntensity > 0.0$2')
})()

// `place`: 'hall' has fewer lamps than there may be anywhere, and no shadows.
export function lightAnywhere(shader, renderer, { skipping = true, place = 'anywhere' } = {}) {
    const { uniforms } = shader
    const [points, spots] = lampsIn(place)
    shader.numDirLights = 1
    shader.numHemiLights = 1
    shader.numSpotLights = spots
    shader.numPointLights = points
    const shadows = place !== 'hall' && Boolean(renderer?.shadowMap?.enabled)
    shader.shadowMapEnabled = shadows
    shader.numDirLightShadows = shadows ? 1 : 0
    if (skipping) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', LIGHTS)
    if (uniforms.pointLights instanceof Places) return
    uniforms.directionalLights = new Places(1, DARK_SUN)
    uniforms.spotLights = new Places(spots, DARK_SPOT)
    uniforms.pointLights = new Places(points, DARK_POINT)
    uniforms.directionalLightShadows = new Places(1, NO_SHADOW)
    uniforms.directionalShadowMatrix = new Places(1, new THREE.Matrix4())
    if (shadows) uniforms.directionalShadowMap = new NoShadowMap(uniforms.directionalLightShadows)
}

const worn = new WeakSet()
// `name` goes for all the material's own shader code does, and `kind` for what
// only its meshes know (how many morphs). Call it once the material is
// finished; a clone needs it again, as it does its own shader code.
export function wearOneShader(material, name, kind = '') {
    if (worn.has(material)) return material
    worn.add(material)
    const compile = material.onBeforeCompile
    material.isRawShaderMaterial = true
    material.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer)
        shader.isRawShaderMaterial = false
        if (this.isMeshStandardMaterial) lightAnywhere(shader, renderer)
    }
    material.customProgramCacheKey = function () { return `${name}|${kind}|${described(this)}` }
    material.needsUpdate = true
    return material
}
