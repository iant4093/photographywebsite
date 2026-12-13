/* eslint-disable react-refresh/only-export-components -- A toolkit of scene parts and helpers shared by every theme. */
/* eslint-disable react-hooks/immutability -- Shader uniforms are animated in place every frame. */
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { onMuseumKitRenderer } from './kitRenderer'
import { paintingRipple } from '../../../utils/museumPaintingRipple'
import { fitPlate } from './signFit'

// ------------------------------------------------------------------ random

// Deterministic: every visitor builds the same scatter of trees, cars and stars.
export function seeded(seed = 1) {
    let state = (Math.imul(seed, 2654435761) >>> 0) || 1
    return () => {
        state ^= state << 13
        state ^= state >>> 17
        state ^= state << 5
        return (state >>> 0) / 4294967296
    }
}

export const GLSL_NOISE = /* glsl */`
float kitHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float kitHash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float kitNoise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(kitHash(i), kitHash(i + vec3(1, 0, 0)), f.x), mix(kitHash(i + vec3(0, 1, 0)), kitHash(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(kitHash(i + vec3(0, 0, 1)), kitHash(i + vec3(1, 0, 1)), f.x), mix(kitHash(i + vec3(0, 1, 1)), kitHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float kitFbm(vec3 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { v += a * kitNoise(p); p = p * 2.03 + 11.7; a *= 0.5; } return v; }
`

// ---------------------------------------------------------- canvas textures

const textures = new Map()

// A texture painted once on a canvas (stone, tarmac, panels, signs) and kept
// for the session. `draw(context, size, random)` paints it; the canvas stays
// on `texture.userData.canvas`.
//
// Drawing only records commands: the canvas is rasterised when it is first
// read, which for a big blurred texture takes 100 ms or more. So the pixels
// are taken with createImageBitmap, off the main thread, and the texture
// shows a flat tone until they arrive (a frame or two, while the visitor is
// still in the passage). `texture.userData.ready` resolves once they have.
let pending = null
function pendingImage() {
    if (pending) return pending
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d')
    if (!context) return null
    context.fillStyle = '#808080'
    context.fillRect(0, 0, 1, 1)
    pending = canvas
    return pending
}
export function paintedTexture(key, size, draw, { repeat = [1, 1], color = true, seed = 7 } = {}) {
    const id = `${key}:${size}:${repeat.join('x')}`
    if (textures.has(id)) return textures.get(id)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d')
    draw(context, size, seeded(seed))
    const texture = new THREE.Texture(canvas)
    texture.userData.canvas = canvas
    const placeholder = typeof createImageBitmap === 'function' ? pendingImage() : null
    if (placeholder) {
        texture.image = placeholder
        texture.userData.ready = createImageBitmap(canvas, { imageOrientation: 'flipY' }).then(bitmap => {
            texture.image = bitmap
            texture.flipY = false
        }, () => {
            texture.image = canvas
        }).then(() => {
            texture.needsUpdate = true
            return texture
        })
    }
    texture.needsUpdate = true
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.repeat.set(...repeat)
    texture.anisotropy = 8
    if (color) texture.colorSpace = THREE.SRGBColorSpace
    textures.set(id, texture)
    return texture
}

// Surface relief for a painted texture: a normal map from its brightness
// (dark cracks, grout and grain read as recessed) and a roughness map (light
// patches a little glossier, so wet tarmac, polished stone and ice catch the
// lights), with the texture's own repeat. Use:
// <meshStandardMaterial map={t} {...reliefMaps(t)} />.
//
// Both maps are drawn on the GPU (one quad each into a mipmapped target),
// so a room's dozen relief maps cost well under a millisecond instead of a
// CPU pass over every pixel during the room's first frame. Without a
// renderer (tests), the maps fall back to flat defaults.
let kitRenderer = null
const reliefCompileTarget = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })
let reliefCompiled = Promise.resolve()
export function setKitRenderer(renderer) {
    if (kitRenderer === renderer) return
    kitRenderer = renderer
    // Link the two relief programs in the background, before any map needs them.
    const scene = new THREE.Scene()
    for (const material of reliefMaterials) {
        const quad = new THREE.Mesh(reliefQuad.geometry, material)
        quad.frustumCulled = false
        scene.add(quad)
    }
    // Compiled for a render target (linear output), as the maps are drawn.
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(reliefCompileTarget)
    reliefCompiled = renderer.compileAsync?.(scene, reliefCamera).catch(() => {}) ?? Promise.resolve()
    renderer.setRenderTarget(previous)
}

const RELIEF_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
const RELIEF_FRAGMENT = /* glsl */`
    uniform sampler2D source; uniform vec2 texel; uniform float strength; uniform vec2 roughness; uniform float invert;
    varying vec2 vUv;
    float heightAt(vec2 offset) {
        vec3 colour = texture2D(source, vUv + offset * texel).rgb;
        float value = dot(colour, vec3(0.3, 0.55, 0.15));
        return mix(value, 1.0 - value, invert);
    }
    void main() {
        #ifdef RELIEF_NORMAL
            // Sobel; v runs up the image, so "below" is -v.
            float dx = (heightAt(vec2(1, 1)) + 2.0 * heightAt(vec2(1, 0)) + heightAt(vec2(1, -1)))
                - (heightAt(vec2(-1, 1)) + 2.0 * heightAt(vec2(-1, 0)) + heightAt(vec2(-1, -1)));
            float dy = (heightAt(vec2(-1, -1)) + 2.0 * heightAt(vec2(0, -1)) + heightAt(vec2(1, -1)))
                - (heightAt(vec2(-1, 1)) + 2.0 * heightAt(vec2(0, 1)) + heightAt(vec2(1, 1)));
            vec3 normal = normalize(vec3(-dx * strength, dy * strength, 1.0));
            gl_FragColor = vec4(normal * 0.5 + 0.5, 1.0);
        #else
            float r = mix(roughness.x, roughness.y, heightAt(vec2(0.0)));
            gl_FragColor = vec4(r, r, r, 1.0);
        #endif
    }
`
const reliefQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
reliefQuad.frustumCulled = false
const reliefScene = new THREE.Scene().add(reliefQuad)
const reliefCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
const reliefMaterials = ['normal', 'rough'].map(kind => new THREE.ShaderMaterial({
    vertexShader: RELIEF_VERTEX, fragmentShader: RELIEF_FRAGMENT, defines: kind === 'normal' ? { RELIEF_NORMAL: '' } : {},
    uniforms: { source: { value: null }, texel: { value: new THREE.Vector2() }, strength: { value: 1 }, roughness: { value: new THREE.Vector2() }, invert: { value: 0 } },
    depthTest: false, depthWrite: false, toneMapped: false,
}))

const reliefs = new Map()
export function reliefMaps(texture, { strength = 2.2, roughness = [0.95, 0.6], invert = false } = {}) {
    const id = `${texture.uuid}:${strength}:${roughness.join(',')}:${invert}`
    if (reliefs.has(id)) return reliefs.get(id)
    const renderer = kitRenderer
    if (!renderer) return { roughness: (roughness[0] + roughness[1]) / 2 }
    const size = Math.min(512, (texture.userData.canvas ?? texture.image)?.width ?? 512)
    const target = clear => {
        const next = new THREE.WebGLRenderTarget(size, size, {
            wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true,
            minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8, depthBuffer: false,
        })
        next.texture.repeat.copy(texture.repeat)
        // Flat until the painted pixels arrive.
        const previous = renderer.getRenderTarget()
        const previousColor = renderer.getClearColor(new THREE.Color())
        const previousAlpha = renderer.getClearAlpha()
        renderer.setRenderTarget(next)
        renderer.setClearColor(clear, 1)
        renderer.clear(true, false, false)
        renderer.setRenderTarget(previous)
        renderer.setClearColor(previousColor, previousAlpha)
        return next
    }
    const flatRoughness = (roughness[0] + roughness[1]) / 2
    const targets = [target(new THREE.Color().setRGB(0.5, 0.5, 1, THREE.LinearSRGBColorSpace)),
        target(new THREE.Color().setRGB(flatRoughness, flatRoughness, flatRoughness, THREE.LinearSRGBColorSpace))]
    const draw = (material, target) => {
        material.uniforms.source.value = texture
        material.uniforms.texel.value.set(1 / size, 1 / size)
        material.uniforms.strength.value = strength
        material.uniforms.roughness.value.set(...roughness)
        material.uniforms.invert.value = invert ? 1 : 0
        reliefQuad.material = material
        const previous = renderer.getRenderTarget()
        renderer.setRenderTarget(target)
        renderer.render(reliefScene, reliefCamera)
        renderer.setRenderTarget(previous)
        material.uniforms.source.value = null
    }
    const drawBoth = () => {
        draw(reliefMaterials[0], targets[0])
        draw(reliefMaterials[1], targets[1])
    }
    Promise.all([texture.userData.ready, reliefCompiled]).then(drawBoth)
    const maps = { normalMap: targets[0].texture, roughnessMap: targets[1].texture, roughness: 1 }
    reliefs.set(id, maps)
    return maps
}

// Soft strokes for a tiling texture: `draw(layer)` paints sharp onto a layer
// that is then blurred onto `context` in one pass (wrapped, so it tiles).
// Blurring every stroke as it is drawn costs a filter pass per stroke when
// the canvas is rasterised, enough to stall the GPU for a quarter second.
export function blurredLayer(context, size, blur, draw) {
    const layer = document.createElement('canvas')
    layer.width = layer.height = size
    draw(layer.getContext('2d'))
    context.save()
    context.filter = `blur(${blur}px)`
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) context.drawImage(layer, dx, dy)
    context.restore()
}

// Speckled, blotchy noise for stone, gravel, snow, sand and bark.
export function speckle(context, size, random, { base, flecks, blotches = [], count = 4000, flecksSize = [0.6, 2.2] }) {
    context.fillStyle = base
    context.fillRect(0, 0, size, size)
    for (const [colour, number, radius] of blotches) {
        for (let index = 0; index < number; index += 1) {
            const x = random() * size
            const y = random() * size
            const r = radius * (0.4 + random())
            const gradient = context.createRadialGradient(x, y, 0, x, y, r)
            gradient.addColorStop(0, colour)
            gradient.addColorStop(1, 'rgba(0,0,0,0)')
            context.fillStyle = gradient
            for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
                context.translate(dx, dy)
                context.fillRect(x - r, y - r, 2 * r, 2 * r)
                context.translate(-dx, -dy)
            }
        }
    }
    // Colour strings are parsed on every assignment: set one only when it changes.
    let colour = null
    for (let index = 0; index < count; index += 1) {
        const next = flecks[Math.floor(random() * flecks.length)]
        if (next !== colour) context.fillStyle = colour = next
        const s = flecksSize[0] + random() * (flecksSize[1] - flecksSize[0])
        context.fillRect(random() * size, random() * size, s, s)
    }
}

const radial = new Map()
export function glowTexture(softness = 1.6) {
    if (radial.has(softness)) return radial.get(softness)
    const size = 128
    const pixels = new Uint8Array(size * size * 4).fill(255)
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
        const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2)
        pixels[(y * size + x) * 4 + 3] = Math.round(255 * Math.max(0, 1 - r) ** softness)
    }
    const texture = new THREE.DataTexture(pixels, size, size)
    texture.needsUpdate = true
    radial.set(softness, texture)
    return texture
}

// Text or a sign face drawn on a canvas, as an emissive (neon) texture.
export function signTexture(key, width, height, draw) {
    const id = `sign:${key}`
    if (textures.has(id)) return textures.get(id)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    draw(canvas.getContext('2d'), width, height)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 8
    textures.set(id, texture)
    return texture
}

// --------------------------------------------------------------- animation

// Theme parts animate (fire, water, particles): keep frames coming while the
// room is on screen, and only then.
export function useLiveFrames(visible, requestFrames) {
    useFrame(() => { if (visible) requestFrames(2) })
}

export function useTime(materials) {
    useFrame(({ clock }) => {
        for (const material of materials) if (material?.uniforms?.time) material.uniforms.time.value = clock.elapsedTime
    })
}

// --------------------------------------------------------------------- sky

const SKY_FRAGMENT = /* glsl */`
uniform vec3 top; uniform vec3 bottom; uniform vec3 horizon; uniform float time;
uniform float stars; uniform vec3 moon; uniform float moonOn; uniform vec3 sun; uniform float sunOn; uniform vec3 sunColor;
uniform float nebula; uniform float aurora; uniform float water;
varying vec3 vDirection;
${GLSL_NOISE}
void main() {
    vec3 d = normalize(vDirection);
    float up = d.y;
    vec3 colour = mix(bottom, top, smoothstep(-0.08, 0.65, up));
    colour = mix(colour, horizon, exp(-abs(up) * 9.0) * 0.55);
    if (stars > 0.0) {
        vec3 p = d * 420.0;
        vec3 cell = floor(p);
        float h = kitHash(cell);
        float star = step(0.9965, h) * smoothstep(0.42, 0.0, length(fract(p) - 0.5));
        float twinkle = 0.6 + 0.4 * sin(time * (1.5 + 4.0 * fract(h * 91.0)) + h * 60.0);
        colour += vec3(0.95, 0.97, 1.0) * star * twinkle * stars * smoothstep(0.0, 0.25, up) * 2.2;
        // A faint band of the galaxy.
        float band = exp(-pow(dot(d, normalize(vec3(0.4, 0.55, -0.73))) * 3.2, 2.0));
        colour += vec3(0.35, 0.38, 0.5) * band * kitFbm(d * 6.0) * 0.22 * stars * smoothstep(0.0, 0.3, up);
    }
    if (nebula > 0.0) {
        float n = kitFbm(d * 3.0 + vec3(0.0, 0.0, time * 0.005));
        float m = kitFbm(d * 5.0 + 7.3);
        colour += (vec3(0.42, 0.12, 0.55) * smoothstep(0.45, 0.85, n) + vec3(0.05, 0.35, 0.55) * smoothstep(0.5, 0.9, m)) * nebula * 0.9;
    }
    if (aurora > 0.0 && up > 0.0) {
        float a = 0.0;
        for (int i = 0; i < 3; i++) {
            float fi = float(i);
            vec2 q = d.xz / (up + 0.25) * (1.2 + 0.35 * fi);
            float curtain = kitNoise(vec3(q.x * 1.4 + time * 0.05 + fi * 3.0, q.y * 0.4, time * 0.08 + fi));
            float bandShape = exp(-pow((q.y + 1.5 - 0.6 * fi + 0.8 * (curtain - 0.5)) * 1.6, 2.0));
            a += bandShape * (0.5 + 0.5 * kitNoise(vec3(q.x * 9.0, time * 0.6, fi)));
        }
        float rise = smoothstep(0.02, 0.35, up) * (1.0 - smoothstep(0.75, 1.0, up));
        colour += mix(vec3(0.15, 1.0, 0.55), vec3(0.55, 0.25, 0.95), smoothstep(0.25, 0.8, up)) * a * rise * aurora * 0.85;
    }
    if (moonOn > 0.0) {
        float c = dot(d, normalize(moon));
        float disc = smoothstep(0.99955, 0.99975, c);
        float crater = kitFbm(d * 220.0) * 0.25;
        colour = mix(colour, vec3(0.92, 0.93, 0.88) * (0.85 - crater), disc);
        colour += vec3(0.55, 0.6, 0.75) * pow(max(c, 0.0), 900.0) * 0.6 + vec3(0.2, 0.24, 0.35) * pow(max(c, 0.0), 40.0) * 0.25;
    }
    if (sunOn > 0.0) {
        float c = max(dot(d, normalize(sun)), 0.0);
        colour += sunColor * (smoothstep(0.9993, 0.9997, c) * 6.0 + pow(c, 220.0) * 1.4 + pow(c, 12.0) * 0.35);
    }
    if (water > 0.0) {
        float rays = pow(max(up, 0.0), 2.0) * (0.55 + 0.45 * kitNoise(vec3(d.x * 14.0, d.z * 14.0, time * 0.4)));
        colour += vec3(0.25, 0.75, 0.85) * rays * water * 0.7;
        colour += vec3(0.6, 0.95, 1.0) * smoothstep(0.92, 1.0, up) * kitNoise(vec3(d.xz * 30.0, time)) * water;
    }
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`

export function SkyDome({ top, bottom, horizon = null, stars = 0, moon = null, sun = null, sunColor = '#ffd9a0', nebula = 0, aurora = 0, water = 0, radius = 175 }) {
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: {
            top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) },
            horizon: { value: new THREE.Color(horizon ?? bottom) }, time: { value: 0 },
            stars: { value: stars }, moon: { value: new THREE.Vector3(...(moon ?? [0, 1, 0])) }, moonOn: { value: moon ? 1 : 0 },
            sun: { value: new THREE.Vector3(...(sun ?? [0, 1, 0])) }, sunOn: { value: sun ? 1 : 0 }, sunColor: { value: new THREE.Color(sunColor) },
            nebula: { value: nebula }, aurora: { value: aurora }, water: { value: water },
        },
        vertexShader: 'varying vec3 vDirection; void main(){ vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: SKY_FRAGMENT,
        side: THREE.BackSide, depthWrite: false, fog: false,
    }), [top, bottom, horizon, stars, moon, sun, sunColor, nebula, aurora, water])
    useTime([material])
    useLayoutEffect(() => () => material.dispose(), [material])
    // Follows the viewer so the sky never shows an edge.
    const dome = useRef(null)
    useFrame(({ camera }) => dome.current?.position.copy(camera.position))
    return <mesh ref={dome} material={material} renderOrder={-10} frustumCulled={false}>
        <sphereGeometry args={[radius, 48, 24]} />
    </mesh>
}

// --------------------------------------------------------------- particles

const PARTICLE_VERTEX = /* glsl */`
attribute vec4 seed;
uniform float time; uniform vec3 low; uniform vec3 high; uniform float size; uniform float speed; uniform float pixelRatio;
varying float vAlpha; varying float vSeed;
void main() {
    vec3 span = high - low;
    vec3 p = low + seed.xyz * span;
    float t = time * speed * (0.6 + 0.8 * seed.w);
    vAlpha = 1.0;
    vSeed = seed.w;
    #if defined(KIND_FIREFLY)
        p += vec3(sin(t * 0.7 + seed.x * 40.0), 0.6 * sin(t * 0.9 + seed.y * 30.0), cos(t * 0.6 + seed.z * 50.0)) * 0.9;
        vAlpha = pow(0.5 + 0.5 * sin(time * (1.2 + seed.w * 2.0) + seed.x * 80.0), 4.0);
    #elif defined(KIND_FALL)
        p.y = high.y - mod(t + seed.y * span.y, span.y);
        p.x += sin(t * 0.8 + seed.x * 30.0) * 0.6;
        p.z += cos(t * 0.6 + seed.z * 30.0) * 0.4;
        vAlpha = smoothstep(low.y, low.y + 0.6, p.y);
    #elif defined(KIND_RISE)
        p.y = low.y + mod(t + seed.y * span.y, span.y);
        p.x += sin(t * 1.3 + seed.x * 30.0) * 0.25;
        p.z += cos(t * 1.1 + seed.z * 30.0) * 0.25;
        float life = (p.y - low.y) / span.y;
        vAlpha = smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.55, 1.0, life));
    #elif defined(KIND_DRIFT)
        p += vec3(sin(t * 0.21 + seed.x * 20.0), sin(t * 0.17 + seed.y * 20.0) * 0.5, cos(t * 0.19 + seed.z * 20.0)) * 0.7;
        vAlpha = 0.5 + 0.5 * sin(t + seed.w * 40.0);
    #endif
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = size * pixelRatio * (0.6 + 0.8 * fract(seed.w * 13.0)) * (240.0 / max(-mv.z, 0.5));
}`

const PARTICLE_FRAGMENT = /* glsl */`
uniform vec3 colour; uniform vec3 colourB; uniform float opacity;
varying float vAlpha; varying float vSeed;
void main() {
    vec2 c = gl_PointCoord - 0.5;
    #if defined(SHAPE_STREAK)
        float a = smoothstep(0.08, 0.0, abs(c.x)) * smoothstep(0.5, 0.1, abs(c.y));
    #elif defined(SHAPE_RING)
        float r = length(c);
        float a = smoothstep(0.5, 0.42, r) * (0.25 + 0.75 * smoothstep(0.3, 0.45, r));
    #elif defined(SHAPE_PETAL)
        vec2 q = vec2(c.x * 1.7 + c.y * 0.6, c.y * 1.1);
        float a = smoothstep(0.32, 0.22, length(q));
    #else
        float a = pow(max(0.0, 1.0 - length(c) * 2.0), 1.8);
    #endif
    gl_FragColor = vec4(mix(colour, colourB, vSeed), a * vAlpha * opacity);
    #include <colorspace_fragment>
}`

const KIND_DEFINES = {
    firefly: { KIND_FIREFLY: '' }, snow: { KIND_FALL: '' }, rain: { KIND_FALL: '', SHAPE_STREAK: '' }, petal: { KIND_FALL: '', SHAPE_PETAL: '' },
    ember: { KIND_RISE: '' }, bubble: { KIND_RISE: '', SHAPE_RING: '' }, dust: { KIND_DRIFT: '' },
}

export function Particles({ kind = 'dust', count = 200, low, high, size = 0.08, speed = 1, color = '#ffffff', colorB = null,
    opacity = 1, additive = true, seed = 3 }) {
    const geometry = useMemo(() => {
        const random = seeded(seed)
        const seeds = new Float32Array(count * 4)
        for (let index = 0; index < seeds.length; index += 1) seeds[index] = random()
        const result = new THREE.BufferGeometry()
        result.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        result.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
        return result
    }, [count, seed])
    // Keyed by value: themes pass the box as fresh array literals on every
    // render, and a new material each time would free and relink its program.
    const lowKey = low.join(',')
    const highKey = high.join(',')
    const material = useMemo(() => new THREE.ShaderMaterial({
        defines: KIND_DEFINES[kind] ?? {},
        uniforms: {
            time: { value: 0 }, low: { value: new THREE.Vector3(...lowKey.split(',').map(Number)) },
            high: { value: new THREE.Vector3(...highKey.split(',').map(Number)) },
            size: { value: size }, speed: { value: speed }, colour: { value: new THREE.Color(color) },
            colourB: { value: new THREE.Color(colorB ?? color) }, opacity: { value: opacity },
            pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) },
        },
        vertexShader: PARTICLE_VERTEX, fragmentShader: PARTICLE_FRAGMENT,
        transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }), [kind, lowKey, highKey, size, speed, color, colorB, opacity, additive])
    useTime([material])
    useLayoutEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])
    return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={5} />
}

// -------------------------------------------------------------------- glow

export function Glow({ position, color = '#ffffff', size = 1, opacity = 1, softness = 1.6 }) {
    return <sprite position={position} scale={[size, size, 1]} renderOrder={4}>
        <spriteMaterial map={glowTexture(softness)} color={color} transparent opacity={opacity} depthWrite={false}
            blending={THREE.AdditiveBlending} toneMapped={false} fog={false} />
    </sprite>
}

// A soft cone of light (a projector beam, a sunbeam, a hologram emitter).
export function LightBeam({ from, to, radiusFrom = 0.05, radiusTo = 2, color = '#fff2d8', opacity = 0.12 }) {
    const { position, quaternion, length } = useMemo(() => {
        const a = new THREE.Vector3(...from)
        const b = new THREE.Vector3(...to)
        const direction = b.clone().sub(a)
        return {
            length: direction.length(),
            position: a.clone().add(b).multiplyScalar(0.5),
            quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()),
        }
    }, [from, to])
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { colour: { value: new THREE.Color(color) }, opacity: { value: opacity }, time: { value: 0 } },
        vertexShader: `varying vec2 vUv; varying vec3 vNormalView; varying vec3 vView;
            void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz);
            vNormalView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform vec3 colour; uniform float opacity; uniform float time; varying vec2 vUv; varying vec3 vNormalView; varying vec3 vView;
            ${GLSL_NOISE}
            void main(){
                float edge = pow(abs(dot(vNormalView, vView)), 1.4);
                float along = smoothstep(0.0, 0.15, vUv.y) * (0.35 + 0.65 * vUv.y);
                float dust = 0.75 + 0.25 * kitNoise(vec3(vUv * vec2(12.0, 6.0), time * 0.3));
                gl_FragColor = vec4(colour, edge * along * dust * opacity);
            }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    }), [color, opacity])
    useTime([material])
    return <mesh position={position} quaternion={quaternion} material={material} renderOrder={6}>
        {/* Wide end at the target (top of the cylinder points along `to - from`). */}
        <cylinderGeometry args={[radiusTo, radiusFrom, length, 32, 1, true]} />
    </mesh>
}

// ------------------------------------------------------------- photo screen

const SCREEN_FRAGMENT = /* glsl */`
uniform sampler2D map; uniform float time; uniform float brightness; uniform float vignette; uniform float scanlines;
uniform float flicker; uniform float hologram; uniform vec3 tint; uniform float ripple; uniform float aspect;
varying vec2 vUv;
${GLSL_NOISE}
void main() {
    vec2 uv = vUv;
    if (ripple >= 0.0) {
        vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
        float d = length(p);
        float wave = d - ripple * (length(vec2(aspect, 1.0)) * 0.5 + 0.22);
        float bend = sin(wave * 58.0) * exp(-8.5 * abs(wave)) * smoothstep(0.0, 0.08, ripple);
        uv = clamp(uv + (p / max(d, 0.001)) / vec2(aspect, 1.0) * bend * 0.044, 0.0, 1.0);
    }
    if (hologram > 0.0) uv.x += (kitNoise(vec3(uv.y * 40.0, time * 3.0, 0.0)) - 0.5) * 0.006 * hologram;
    vec3 colour = texture2D(map, uv).rgb;
    if (hologram > 0.0) {
        float r = texture2D(map, uv + vec2(0.003, 0.0) * hologram).r;
        float b = texture2D(map, uv - vec2(0.003, 0.0) * hologram).b;
        colour = mix(colour, vec3(r, colour.g, b), 0.6);
    }
    colour *= tint;
    float lines = 1.0 - scanlines * (0.5 + 0.5 * sin(vUv.y * 900.0 + time * 4.0));
    float pulse = 1.0 - flicker * (0.5 + 0.5 * sin(time * 47.0)) * step(0.97, kitNoise(vec3(time * 6.0, 0.0, 0.0)));
    float v = 1.0 - vignette * pow(length((vUv - 0.5) * vec2(1.0, 1.15)) * 1.35, 2.2);
    colour *= brightness * lines * pulse * clamp(v, 0.0, 1.0);
    gl_FragColor = vec4(colour, 1.0 - hologram * 0.12);
    #include <colorspace_fragment>
}`

// The photograph itself, shown on a theme's screen. `effect` tunes it for a
// monitor (scanlines), a projector (soft vignette) or a hologram.
export function PhotoScreen({ photo, width, height, effect = {}, portal = null, renderOrder = 0 }) {
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: {
            map: { value: null }, time: { value: 0 }, brightness: { value: effect.brightness ?? 1 },
            vignette: { value: effect.vignette ?? 0 }, scanlines: { value: effect.scanlines ?? 0 },
            flicker: { value: effect.flicker ?? 0 }, hologram: { value: effect.hologram ?? 0 },
            tint: { value: new THREE.Color(effect.tint ?? '#ffffff') }, ripple: { value: -1 }, aspect: { value: width / height },
        },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: SCREEN_FRAGMENT,
        transparent: Boolean(effect.hologram), fog: false, toneMapped: false,
    }), [effect.brightness, effect.vignette, effect.scanlines, effect.flicker, effect.hologram, effect.tint, width, height])
    useLayoutEffect(() => () => material.dispose(), [material])
    material.uniforms.map.value = photo?.texture ?? null
    useFrame(({ clock }) => {
        material.uniforms.time.value = clock.elapsedTime
        material.uniforms.ripple.value = portal ? paintingRipple(portal).value : -1
    })
    return <mesh material={material} renderOrder={renderOrder}>
        <planeGeometry args={[width, height]} />
    </mesh>
}

// ------------------------------------------------------------- exit portal

const PORTAL_FRAGMENT = /* glsl */`
uniform float time; uniform float ripple; uniform vec3 colourA; uniform vec3 colourB;
varying vec2 vUv;
${GLSL_NOISE}
void main() {
    vec2 p = (vUv - 0.5) * vec2(0.72, 1.0);
    float r = length(p);
    float angle = atan(p.y, p.x);
    float swirl = kitFbm(vec3(cos(angle + r * 6.0 - time * 0.8) * 2.0, sin(angle + r * 6.0 - time * 0.8) * 2.0, r * 3.0 - time * 0.4));
    vec3 colour = mix(colourA, colourB, smoothstep(0.3, 0.75, swirl));
    colour += vec3(1.0, 0.95, 0.85) * pow(max(0.0, 1.0 - r * 2.6), 3.0) * 1.4;
    if (ripple >= 0.0) colour += vec3(1.0) * exp(-30.0 * abs(r - ripple * 0.7)) * 1.5;
    gl_FragColor = vec4(colour * (0.85 + 0.25 * sin(time * 1.7)), 1.0);
    #include <colorspace_fragment>
}`

const FRAME_DARK = new THREE.MeshStandardMaterial({ color: '#1d1a17', metalness: 0.6, roughness: 0.38 })
const FRAME_GOLD = new THREE.MeshStandardMaterial({ color: '#c39a5a', metalness: 0.9, roughness: 0.28 })

// The portal's name plate, sized to its text (see fitPlate): canvas pixels
// per metre, so the lettering is equally sharp on every size of plate.
const PLAQUE_PX = 440
const PLAQUE_FONT = size => `500 ${size}px Georgia, serif`
let plaqueMeasure = null
function portalPlaque(label) {
    if (!plaqueMeasure) plaqueMeasure = document.createElement('canvas').getContext('2d')
    plaqueMeasure.font = PLAQUE_FONT(100)
    const fit = fitPlate(label, text => plaqueMeasure.measureText(text).width / 100)
    const texture = signTexture(`portal:${label}`, Math.round(fit.width * PLAQUE_PX), Math.round(fit.height * PLAQUE_PX), (context, width, height) => {
        context.fillStyle = '#16120e'
        context.fillRect(0, 0, width, height)
        const inset = 0.016 * PLAQUE_PX
        context.strokeStyle = '#b98a4e'
        context.lineWidth = 0.011 * PLAQUE_PX
        context.strokeRect(inset, inset, width - 2 * inset, height - 2 * inset)
        context.fillStyle = '#f1dfbf'
        const size = fit.font * PLAQUE_PX
        context.font = PLAQUE_FONT(size)
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        const step = size * 1.22
        fit.lines.forEach((line, index) => context.fillText(line, width / 2, height / 2 + (index - (fit.lines.length - 1) / 2) * step + size * 0.05))
    })
    return { texture, width: fit.width, height: fit.height }
}

// The way back to the album: a standing doorway of light behind the spawn.
export function ExitPortal({ portal, label = 'Back to the album', colors = ['#2a3f66', '#b98a4e'] }) {
    const material = useMemo(() => new THREE.ShaderMaterial({
        uniforms: { time: { value: 0 }, ripple: { value: -1 }, colourA: { value: new THREE.Color(colors[0]) }, colourB: { value: new THREE.Color(colors[1]) } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: PORTAL_FRAGMENT, fog: false, toneMapped: false,
    }), [colors])
    useLayoutEffect(() => () => material.dispose(), [material])
    useFrame(({ clock }) => {
        material.uniforms.time.value = clock.elapsedTime
        material.uniforms.ripple.value = paintingRipple(portal).value
    })
    const plaque = useMemo(() => portalPlaque(label), [label])
    const [x, y, z] = portal.position
    const width = 1.5
    const height = 2.3
    const floorY = y - height / 2 - 0.12
    return <group position={[x, 0, z]} rotation={[0, portal.rotationY, 0]}>
        <group position={[0, y, 0]}>
            <mesh material={material} position={[0, 0, 0.02]}><planeGeometry args={[width, height]} /></mesh>
            {/* Frame: posts, lintel and a gold inner bead. */}
            {[-1, 1].map(side => <mesh key={side} material={FRAME_DARK} position={[side * (width / 2 + 0.09), 0, 0]}>
                <boxGeometry args={[0.18, height + 0.36, 0.22]} />
            </mesh>)}
            <mesh material={FRAME_DARK} position={[0, height / 2 + 0.09, 0]}><boxGeometry args={[width + 0.36, 0.18, 0.22]} /></mesh>
            <mesh material={FRAME_DARK} position={[0, -height / 2 - 0.09, 0]}><boxGeometry args={[width + 0.36, 0.18, 0.22]} /></mesh>
            {[-1, 1].map(side => <mesh key={`bead${side}`} material={FRAME_GOLD} position={[side * (width / 2 + 0.005), 0, 0.06]}>
                <boxGeometry args={[0.03, height, 0.04]} />
            </mesh>)}
            {[-1, 1].map(side => <mesh key={`beadh${side}`} material={FRAME_GOLD} position={[0, side * (height / 2 + 0.005), 0.06]}>
                <boxGeometry args={[width, 0.03, 0.04]} />
            </mesh>)}
            {/* Its foot stays just above the lintel; a longer name makes it wider, then taller. */}
            <mesh position={[0, height / 2 + 0.23 + plaque.height / 2, 0.08]}>
                <planeGeometry args={[plaque.width, plaque.height]} />
                <meshBasicMaterial map={plaque.texture} toneMapped={false} />
            </mesh>
            <Glow position={[0, 0, 0.25]} color={colors[1]} size={3.4} opacity={0.35} />
        </group>
        {/* Plinth it stands on. */}
        <mesh material={FRAME_DARK} position={[0, Math.max(0.06, floorY / 2), 0]}>
            <boxGeometry args={[width + 0.7, Math.max(0.12, floorY), 0.6]} />
        </mesh>
    </group>
}

// ------------------------------------------------------------------ meshes

// A rock: an icosahedron pushed out by noise, flattened a little at the base.
export function rockGeometry(seed, radius = 1, detail = 2, squash = 0.7) {
    const geometry = new THREE.IcosahedronGeometry(radius, detail)
    const random = seeded(seed)
    const offsets = Array.from({ length: 6 }, () => [random() * 10, random() * 10, random() * 10])
    const position = geometry.getAttribute('position')
    const point = new THREE.Vector3()
    for (let index = 0; index < position.count; index += 1) {
        point.fromBufferAttribute(position, index)
        const direction = point.clone().normalize()
        let bump = 0
        offsets.forEach(([a, b, c], octave) => {
            bump += Math.sin(direction.x * (2 + octave) + a) * Math.sin(direction.y * (3 + octave) + b) * Math.sin(direction.z * (2.5 + octave) + c) / (octave + 1.5)
        })
        point.multiplyScalar(1 + bump * 0.35)
        point.y *= point.y < 0 ? 0.35 : squash
        position.setXYZ(index, point.x, point.y, point.z)
    }
    geometry.computeVertexNormals()
    return geometry
}

// Instances from a list of { position, rotation?, scale? }, culled as a set
// by the bounds of every instance (so a scatter behind the visitor is skipped).
export function Instances({ geometry, material, items, castShadow = false }) {
    const mesh = useRef(null)
    useLayoutEffect(() => {
        const target = mesh.current
        if (!target) return
        const matrix = new THREE.Matrix4()
        const quaternion = new THREE.Quaternion()
        const euler = new THREE.Euler()
        const scale = new THREE.Vector3()
        const position = new THREE.Vector3()
        items.forEach((item, index) => {
            euler.set(...(item.rotation ?? [0, 0, 0]))
            quaternion.setFromEuler(euler)
            const s = item.scale ?? 1
            scale.set(...(Array.isArray(s) ? s : [s, s, s]))
            position.set(...item.position)
            matrix.compose(position, quaternion, scale)
            target.setMatrixAt(index, matrix)
            if (item.color) target.setColorAt(index, new THREE.Color(item.color))
        })
        target.instanceMatrix.needsUpdate = true
        if (target.instanceColor) target.instanceColor.needsUpdate = true
        target.computeBoundingSphere()
        // Room for foliage that sways in its shader.
        target.boundingSphere.radius += 1
    }, [items])
    return <instancedMesh ref={mesh} args={[geometry, material, items.length]} castShadow={castShadow} />
}

// The gallery's canvas usually exists before this module loads; take its
// renderer now, so idle-time prebuilds (before any room mounts) get relief.
onMuseumKitRenderer(setKitRenderer)
