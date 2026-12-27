import { earlyEffect } from './museumOneEffect'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { MUSEUM_DECAL_SHAPES } from '../../utils/museumDecals'

// Soft decals laid on floors and walls: contact shadows under furniture,
// ambient occlusion where walls meet floors and ceilings, and light falling
// from fixtures. The renderer runs without shadow maps, so these carry the
// grounding a real shadow pass would give, at one instanced draw per mode.
//
// 'shadow' darkens (black with alpha). 'light' brightens what is already
// there (dst * (1 + light)), so a pool lights the surface's own colour and
// texture the way a lamp would, instead of laying a glowing disc over it.
// 'glow' adds colour, for light that shows on black (lava, neon on a wet
// roof). Every falloff runs out smoothly with no flat core, and fades into
// the scene fog.
const VERTEX = /* glsl */`
    attribute vec4 decalColor;
    attribute float decalShape;
    varying vec2 vDecalUv;
    varying vec4 vDecalColor;
    varying float vDecalShape;
    varying vec3 vDecalWorld;
    #include <fog_pars_vertex>
    void main() {
        vDecalUv = uv;
        vDecalColor = decalColor;
        vDecalShape = decalShape;
        vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vDecalWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
    }
`

const FRAGMENT = /* glsl */`
    varying vec2 vDecalUv;
    varying vec4 vDecalColor;
    varying float vDecalShape;
    varying vec3 vDecalWorld;
    #include <fog_pars_fragment>
    float decalHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float decalNoise(vec3 x) {
        vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(decalHash(i), decalHash(i + vec3(1, 0, 0)), f.x), mix(decalHash(i + vec3(0, 1, 0)), decalHash(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(decalHash(i + vec3(0, 0, 1)), decalHash(i + vec3(1, 0, 1)), f.x), mix(decalHash(i + vec3(0, 1, 1)), decalHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
    }
    // 1 at the centre, easing to exactly 0 at the rim with no plateau.
    float falloff(float d) {
        float t = clamp(1.0 - d, 0.0, 1.0);
        return t * t * (3.0 - 2.0 * t) * t;
    }
    float decalMask() {
        vec2 p = vDecalUv * 2.0 - 1.0;
        if (vDecalShape < 0.5) return falloff(length(p));
        if (vDecalShape < 1.5) {
            // Box: rounded, for benches, desks and cars; soft all the way in.
            vec2 q = max(abs(p) - 0.35, 0.0) / 0.65;
            return falloff(length(q)) * falloff(length(p) * 0.55);
        }
        if (vDecalShape < 2.5) {
            // Edge: darkest along v = 0 (the corner), gone by v = 1.
            float fade = 1.0 - vDecalUv.y;
            return fade * fade * fade * (1.0 - smoothstep(0.75, 1.0, abs(p.x)));
        }
        // Wash: light from a fitting at v = 1, spreading and fading away from it.
        float drop = 1.0 - vDecalUv.y;
        float spread = 0.4 + drop * 0.75;
        float across = p.x / spread;
        float lateral = exp(-across * across * 1.8);
        float vertical = smoothstep(0.0, 0.18, drop) * falloff(max(drop - 0.12, 0.0) / 0.88);
        return lateral * vertical * (1.0 - smoothstep(0.7, 1.0, abs(p.x)));
    }
    void main() {
        float mask = decalMask() * vDecalColor.a;
        // A faint, broad unevenness so no pool is a perfect ellipse; fine
        // noise reads as blotches, so it is large-scale and gentle.
        mask *= 0.94 + 0.12 * decalNoise(vDecalWorld * 0.35 + 3.7);
        #ifdef USE_FOG
            #ifdef FOG_EXP2
                float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
            #else
                float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
            #endif
            mask *= 1.0 - fogFactor;
        #endif
        #if defined(DECAL_LIT)
            // Multiplied into the surface by the blend: dst * (1 + this).
            gl_FragColor = vec4(vDecalColor.rgb * mask * 3.2, 1.0);
        #elif defined(DECAL_GLOW)
            gl_FragColor = vec4(vDecalColor.rgb * mask, 1.0);
            #include <colorspace_fragment>
        #else
            gl_FragColor = vec4(vDecalColor.rgb, mask);
        #endif
    }
`

const PLANE = new THREE.PlaneGeometry(1, 1)

function decalMaterial(mode) {
    const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        defines: mode === 'light' ? { DECAL_LIT: '' } : mode === 'glow' ? { DECAL_GLOW: '' } : {},
        uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        fog: true,
        transparent: true,
        depthWrite: false,
        blending: mode === 'glow' ? THREE.AdditiveBlending : THREE.NormalBlending,
        // A constant bias only. A slope factor scaled with each pixel's depth
        // slope, so past a few metres (sooner at low resolution) floor pools
        // and shadows lying under the runners and rugs pulled through them,
        // with a hard edge that slid along ahead of the visitor. Decals sit
        // above the surface they shade (museumDecals.js) instead.
        polygonOffset: true,
        polygonOffsetFactor: 0,
        polygonOffsetUnits: -4,
        toneMapped: false,
    })
    if (mode === 'light') {
        // dst * src + dst: light scales the surface it lands on.
        Object.assign(material, {
            blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
            blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor,
            blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        })
    }
    return material
}
// Shared by every decal batch, so each mode is one shader program.
const early = mode => earlyEffect(decalMaterial(mode), 'repeated')
const MATERIALS = { shadow: early('shadow'), light: early('light'), glow: early('glow') }

const UP = new THREE.Vector3(0, 0, 1)

// decals: see museumDecals.js ({ position, normal, size, spin, shape, strength, color }).
export default function MuseumDecals({ decals, mode = 'shadow', renderOrder }) {
    const mesh = useRef(null)
    const count = decals.length
    const geometry = useMemo(() => {
        // Own instanced geometry so per-instance attributes stay with this batch.
        const next = new THREE.InstancedBufferGeometry()
        next.index = PLANE.index
        next.setAttribute('position', PLANE.getAttribute('position'))
        next.setAttribute('uv', PLANE.getAttribute('uv'))
        const color = new THREE.Color()
        const colors = new Float32Array(count * 4)
        const shapes = new Float32Array(count)
        decals.forEach((decal, index) => {
            color.set(decal.color ?? (mode === 'shadow' ? '#000000' : '#ffd9a6'))
            colors.set([color.r, color.g, color.b, decal.strength ?? 0.4], index * 4)
            shapes[index] = MUSEUM_DECAL_SHAPES[decal.shape] ?? 0
        })
        next.setAttribute('decalColor', new THREE.InstancedBufferAttribute(colors, 4))
        next.setAttribute('decalShape', new THREE.InstancedBufferAttribute(shapes, 1))
        return next
    }, [decals, count, mode])
    useEffect(() => () => geometry.dispose(), [geometry])
    useLayoutEffect(() => {
        const target = mesh.current
        if (!target) return
        const matrix = new THREE.Matrix4()
        const position = new THREE.Vector3()
        const facing = new THREE.Quaternion()
        const spin = new THREE.Quaternion()
        const normal = new THREE.Vector3()
        const scale = new THREE.Vector3()
        decals.forEach((decal, index) => {
            normal.set(...(decal.normal ?? [0, 1, 0])).normalize()
            facing.setFromUnitVectors(UP, normal)
            spin.setFromAxisAngle(UP, decal.spin ?? 0)
            facing.multiply(spin)
            matrix.compose(position.set(...decal.position), facing, scale.set(decal.size[0], decal.size[1], 1))
            target.setMatrixAt(index, matrix)
        })
        target.instanceMatrix.needsUpdate = true
        target.computeBoundingSphere()
    }, [decals])
    if (!count) return null
    return <instancedMesh ref={mesh} args={[geometry, MATERIALS[mode], count]}
        renderOrder={renderOrder ?? (mode === 'shadow' ? 1 : 2)} frustumCulled />
}

// Shadows, then lit pools, then glows (lights marked `glow: true`). A lit
// light with `bounce` also adds that fraction of itself as glow, so it still
// reads on near-black surfaces (dark damask, unlit corners).
export function MuseumDecalSet({ shadows = [], lights = [] }) {
    const [lit, glows] = useMemo(() => [
        lights.filter(light => !light.glow),
        [...lights.filter(light => light.glow),
            ...lights.filter(light => !light.glow && light.bounce).map(light => ({ ...light, strength: light.strength * light.bounce }))],
    ], [lights])
    return <>
        <MuseumDecals decals={shadows} />
        <MuseumDecals decals={lit} mode="light" />
        <MuseumDecals decals={glows} mode="glow" />
    </>
}
