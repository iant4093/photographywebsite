import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

// What brass, glass and polished wood mirror: a lamplit salon, the same for
// everyone. three makes it from a little scene with seven shaders of its own,
// one after the other, with the page standing still for close to half a second
// of a first visit. So it comes ready made, as a picture of what three makes
// (scripts/bake-museum-reflections.mjs), unpacked by one small shader. Every lit
// material's shader depends on there being one, but not on what is in it: its
// place is there from the start, and filled when the picture is.
export const MUSEUM_REFLECTIONS_URL = '/assets/museum/textures/salon-reflections.webp'
// Of the picture (three's own layout of a 256-pixel cube and its blurred copies).
export const MUSEUM_REFLECTIONS_SIZE = [768, 1024]
// Brightness 0 to 40, as eight bits of its logarithm.
export const MUSEUM_REFLECTIONS_RANGE = { fine: 64, octaves: Math.log2(1 + 64 * 40) }

let picture = null
export function loadMuseumReflections() {
    picture ??= new THREE.TextureLoader().loadAsync(MUSEUM_REFLECTIONS_URL).then(texture => {
        texture.flipY = false
        texture.generateMipmaps = false
        texture.minFilter = texture.magFilter = THREE.NearestFilter
        return texture
    })
    // (Who asked for it hears of it; asking again tries again.)
    picture.catch(() => { picture = null })
    return picture
}

const unpack = () => new THREE.ShaderMaterial({
    uniforms: { picture: { value: null } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
        uniform sampler2D picture;
        void main() {
            vec3 packed3 = texelFetch(picture, ivec2(gl_FragCoord.xy), 0).rgb;
            gl_FragColor = vec4((exp2(packed3 * ${MUSEUM_REFLECTIONS_RANGE.octaves.toFixed(6)}) - 1.0) / ${MUSEUM_REFLECTIONS_RANGE.fine.toFixed(1)}, 1.0);
        }
    `,
    depthTest: false, depthWrite: false, toneMapped: false,
})

// { texture, ready, giveUp, dispose }: a place for the reflections, when they are
// there (or will not be), and a way to stop waiting for them.
export function createMuseumReflections(gl) {
    const [width, height] = MUSEUM_REFLECTIONS_SIZE
    const target = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace,
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false,
    })
    target.texture.mapping = THREE.CubeUVReflectionMapping
    target.texture.name = 'museum-reflections'
    gl.initRenderTarget(target)
    const quad = new FullScreenQuad(unpack())
    let disposed = false
    const into = run => {
        const before = gl.getRenderTarget()
        gl.setRenderTarget(target)
        try {
            return run()
        } finally {
            gl.setRenderTarget(before)
        }
    }
    // Its shader is asked for with everybody else's, and built beside them.
    const built = into(() => gl.compileAsync(quad._mesh, new THREE.Camera()))
    let giveUp
    const given = new Promise((_, reject) => { giveUp = () => reject(new Error('The reflections are too long in coming')) })
    const filled = Promise.all([loadMuseumReflections(), built]).then(([texture]) => {
        if (disposed) return
        quad.material.uniforms.picture.value = texture
        into(() => quad.render(gl))
        texture.dispose()
        quad.material.dispose()
        quad.dispose()
    })
    return {
        texture: target.texture, ready: Promise.race([filled, given]), giveUp,
        dispose() {
            disposed = true
            target.dispose()
            quad.material.dispose()
            quad.dispose()
        },
    }
}

// The same, made here and now: what the picture is taken from, and what there
// is without it. Authored as a lamplit salon: darker surroundings and small warm
// sources give brass and polished timber highlights without another runtime
// light or reflection pass.
export function makeMuseumReflections(gl) {
    const pmrem = new THREE.PMREMGenerator(gl)
    const salon = new RoomEnvironment()
    salon.traverse(object => {
        if (object.isLight) {
            object.color.set('#f2cea0')
            object.intensity *= 0.75
        }
        const material = object.material
        if (!material) return
        if (material.emissiveIntensity > 1) {
            // The entrance panels read as daylight through frosted glass:
            // a cool blue one washed the whole parquet grey at grazing angles.
            material.emissive.set(object.position.z > 14 ? '#d2cbbd' : '#ffd49b')
            material.emissiveIntensity *= object.position.z > 14 ? 0.36 : 0.85
        } else {
            material.color.set(object.isInstancedMesh ? '#46342c' : '#9a8872')
        }
    })
    const target = pmrem.fromScene(salon, 0.035)
    salon.dispose?.()
    pmrem.dispose()
    return { texture: target.texture, dispose: () => target.dispose() }
}
