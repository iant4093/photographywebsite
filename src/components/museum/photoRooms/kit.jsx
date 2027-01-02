/* eslint-disable react-refresh/only-export-components -- A toolkit of scene parts and helpers shared by every theme. */
/* eslint-disable react-hooks/immutability -- Shader uniforms are animated in place every frame. */
import { prebuildWhenIdle, whenStill } from './themes/roomPrebuild'
import { ROOM_GUST, roomWindUniform } from './themes/roomWind'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ALBUM_HANG_HEIGHT } from '../../../utils/museumAlbumWing'
import { onMuseumKitRenderer } from './kitRenderer'
import { paintingRipple } from '../../../utils/museumPaintingRipple'
import { fitPlate } from './signFit'
import { museumStandsStill } from '../../../utils/museumStill'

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
// for the session. `draw(context, size, random)` paints it; what it was painted
// on can be had from `texture.userData.canvas`.
//
// Drawing only records commands: the canvas is rasterised when it is first
// read, which for a big blurred texture takes 100 ms or more. So the pixels
// are taken with createImageBitmap, off the main thread, and the texture
// shows a flat tone until they arrive (a frame or two, while the visitor is
// still in the passage). `texture.userData.ready` resolves once they have.
//
// Off this thread, but on the one that draws everything, for up to 45 ms: so while
// somebody walks or flies it is left for when they stand still, or rest before the
// photograph (whenStill; MuseumPhotoRoom sees to it that none is missing on arrival).
// Whoever looks at the canvas has it painted there and then. `atOnce`: what the
// gallery itself wears as well.
// What was left for later, by what it is for; and for the room that asks now as well:
// left to the one it was first made for, a picture two rooms wear was never painted for
// whoever stepped into the other.
const left = new Map()
function nowOrLater(what, task) {
    if (museumStandsStill()) return void task()
    const later = () => { if (left.delete(what)) task() }
    left.set(what, later)
    whenStill(later)
}
function hereAsWell(what) {
    if (left.has(what)) whenStill(left.get(what))
    return what
}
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
export function paintedTexture(key, size, draw, { repeat = [1, 1], color = true, seed = 7, atOnce = false } = {}) {
    const id = `${key}:${size}:${repeat.join('x')}`
    if (textures.has(id)) return hereAsWell(textures.get(id))
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d')
    const texture = new THREE.Texture(canvas)
    const placeholder = typeof createImageBitmap === 'function' ? pendingImage() : null
    if (placeholder) texture.image = placeholder
    let painted = null
    texture.userData.ready = new Promise(resolve => { painted = resolve })
    const paint = () => {
        if (!painted) return
        const done = painted
        painted = null
        try {
            draw(context, size, seeded(seed))
        } catch (error) {
            done(texture)
            throw error
        }
        texture.needsUpdate = true
        if (!placeholder) return void done(texture)
        void createImageBitmap(canvas, { imageOrientation: 'flipY' }).then(bitmap => {
            texture.image = bitmap
            texture.flipY = false
            letGoOfCanvas(texture, canvas, bitmap)
        }, () => {
            texture.image = canvas
        }).then(() => {
            texture.needsUpdate = true
            done(texture)
        })
    }
    Object.assign(texture.userData, { paint, size })
    Object.defineProperty(texture.userData, 'canvas', { configurable: true, get() { paint(); return canvas } })
    if (atOnce) paint()
    else nowOrLater(texture, paint)
    texture.needsUpdate = true
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.repeat.set(...repeat)
    texture.anisotropy = 8
    if (color) texture.colorSpace = THREE.SRGBColorSpace
    textures.set(id, texture)
    return texture
}

// Once the picture has its pixels the canvas is only the same ones again, and a
// phone has room for so many canvases and no more: a few rooms' worth reached it.
// Whoever paints something else from it gets a fresh one, painted from the picture.
function letGoOfCanvas(texture, canvas, bitmap) {
    const { width, height } = canvas
    canvas.width = canvas.height = 0
    Object.defineProperty(texture.userData, 'canvas', { configurable: true, enumerable: false, get: () => {
        const again = document.createElement('canvas')
        again.width = width
        again.height = height
        const context = again.getContext('2d')
        // (It lies upside down, as the graphics card wants it.)
        context.setTransform(1, 0, 0, -1, 0, height)
        context.drawImage(bitmap, 0, 0)
        context.resetTransform()
        return again
    } })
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
    if (!renderer) return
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
    // What the one before had drawn went with it: whoever left the gallery and came back,
    // or lost the graphics side as phones do, found rooms that shone like tin. Drawn again
    // into the same pictures, which some materials keep for good.
    prebuildWhenIdle([...reliefs.values()].map(relief => () => drawnHere(relief)))
}
const drawnHere = relief => { if (kitRenderer && relief.by !== kitRenderer) relief.draw() }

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
// `roughness` is [in the dark parts, in the light ones], in a picture of its own.
// One number is how rough it is on the whole: then the relief stands in for
// that picture (its green is a half wherever the surface is flat, and a little
// more or less on every slope), a pass and a picture fewer. On rough things
// nobody can tell; what shines (ice, brass, louvres) shows it, and keeps its own.
export function reliefMaps(texture, { strength = 2.2, roughness = [0.95, 0.6], invert = false } = {}) {
    const one = typeof roughness === 'number'
    const id = `${texture.uuid}:${strength}:${roughness}:${invert}`
    if (reliefs.has(id)) {
        drawnHere(reliefs.get(id))
        return reliefs.get(id).maps
    }
    const flatRoughness = one ? roughness : (roughness[0] + roughness[1]) / 2
    if (!kitRenderer) return { roughness: flatRoughness }
    const size = Math.min(512, texture.userData.size ?? texture.image?.width ?? 512)
    const flats = [[0.5, 0.5, 1], ...(one ? [] : [[flatRoughness, flatRoughness, flatRoughness]])]
        .map(flat => new THREE.Color().setRGB(...flat, THREE.LinearSRGBColorSpace))
    const targets = flats.map(() => {
        const next = new THREE.WebGLRenderTarget(size, size, {
            wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true,
            minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8, depthBuffer: false,
        })
        next.texture.repeat.copy(texture.repeat)
        return next
    })
    const clear = (renderer, target, flat) => {
        const previous = renderer.getRenderTarget()
        const previousColor = renderer.getClearColor(new THREE.Color())
        const previousAlpha = renderer.getClearAlpha()
        renderer.setRenderTarget(target)
        renderer.setClearColor(flat, 1)
        renderer.clear(true, false, false)
        renderer.setRenderTarget(previous)
        renderer.setClearColor(previousColor, previousAlpha)
    }
    const draw = (renderer, target, material) => {
        material.uniforms.source.value = texture
        material.uniforms.texel.value.set(1 / size, 1 / size)
        material.uniforms.strength.value = strength
        if (!one) material.uniforms.roughness.value.set(...roughness)
        material.uniforms.invert.value = invert ? 1 : 0
        reliefQuad.material = material
        const previous = renderer.getRenderTarget()
        renderer.setRenderTarget(target)
        renderer.render(reliefScene, reliefCamera)
        renderer.setRenderTarget(previous)
        material.uniforms.source.value = null
    }
    const relief = {
        maps: { normalMap: targets[0].texture, roughnessMap: targets.at(-1).texture, roughness: one ? roughness * 2 : 1 },
        // Flat until the painted pixels arrive.
        draw() {
            const renderer = relief.by = kitRenderer
            targets.forEach((target, index) => clear(renderer, target, flats[index]))
            Promise.all([texture.userData.ready, reliefCompiled]).then(() => {
                if (renderer === kitRenderer) targets.forEach((target, index) => draw(renderer, target, reliefMaterials[index]))
            })
        },
    }
    relief.draw()
    reliefs.set(id, relief)
    return relief.maps
}

// What a room's chrome, glass and puddles mirror, worked out from a painted
// picture for every gloss there is. three does the same as it meets the first
// thing that shines, with somebody waiting to step in: a sixth of a second. Done
// with the picture it is there ahead of the visit (roomPrebuild).
// (Two shaders of three's own hold the picture up for it: only when nothing moves.
// Till then it mirrors the dark.)
// (A renderer that takes another's place draws it again, into the same: what shines
// may be kept from visit to visit.)
const mirrors = new Map()
let mirrorMaker = null
// How large such a picture is painted. (One size: one pair of shaders.)
export const MIRROR_SIZE = [1024, 512]
export function mirrored(picture) {
    const renderer = kitRenderer
    if (!renderer) return picture
    if (mirrorMaker?.renderer !== renderer) mirrorMaker = { renderer, maker: new THREE.PMREMGenerator(renderer) }
    const { maker } = mirrorMaker
    if (!mirrors.has(picture)) mirrors.set(picture, { target: mirrorFor(maker, picture), by: null })
    const mirror = mirrors.get(picture)
    if (mirror.by !== renderer) {
        mirror.by = renderer
        // (Laid out again: another picture's may have been of another size.)
        const make = () => { mirrorFor(maker, picture); maker.fromEquirectangular(picture, mirror.target) }
        nowOrLater(mirror, make)
    } else hereAsWell(mirror)
    return mirror.target.texture
}
// Room for it, as three lays it out itself, which has no other name for that.
export function mirrorFor(maker, { image }) {
    maker._setSize(image.width / 4)
    return maker._allocateTargets()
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
    layer.width = layer.height = 0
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

// Text or a sign face drawn on a canvas, as an emissive (neon) texture. (Left for
// when nothing moves, as above.)
export function signTexture(key, width, height, draw) {
    const id = `sign:${key}`
    if (textures.has(id)) return hereAsWell(textures.get(id))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const texture = new THREE.CanvasTexture(canvas)
    const write = () => {
        draw(canvas.getContext('2d'), width, height)
        texture.needsUpdate = true
    }
    nowOrLater(texture, write)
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
    if (stars > 0.0 && up > 0.0) {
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
        if (disc > 0.0) colour = mix(colour, vec3(0.92, 0.93, 0.88) * (0.85 - kitFbm(d * 220.0) * 0.25), disc);
        colour += vec3(0.55, 0.6, 0.75) * pow(max(c, 0.0), 900.0) * 0.6 + vec3(0.2, 0.24, 0.35) * pow(max(c, 0.0), 40.0) * 0.25;
    }
    if (sunOn > 0.0) {
        float c = max(dot(d, normalize(sun)), 0.0);
        colour += sunColor * (smoothstep(0.9993, 0.9997, c) * 6.0 + pow(c, 220.0) * 1.4 + pow(c, 12.0) * 0.35);
    }
    if (water > 0.0) colour += vec3(0.16, 0.5, 0.58) * pow(max(up, 0.0), 2.0) * water * 0.55;
    if (water > 0.0 && up > 0.16) {
        // The surface from below: a moving net of light where waves focus the
        // day, seen on a ceiling of water, and overhead the bright round
        // window through which all the sky above is squeezed.
        vec2 sheet = d.xz / max(up, 0.12);
        vec2 drift = sheet + 0.22 * vec2(kitNoise(vec3(sheet * 1.7, time * 0.25)), kitNoise(vec3(sheet * 1.7 + 9.0, time * 0.25)));
        float net = 1.0 - abs(kitNoise(vec3(drift * 5.0, time * 0.45)) * 2.0 - 1.0);
        float fine = 1.0 - abs(kitNoise(vec3(drift * 11.0 + 4.0, time * 0.7)) * 2.0 - 1.0);
        float focus = pow(net, 9.0) + pow(fine, 8.0) * 0.45;
        float ceiling = smoothstep(0.16, 0.6, up);
        float window = smoothstep(0.62, 0.86, up + (kitNoise(vec3(drift * 3.0, time * 0.3)) - 0.5) * 0.16);
        colour += vec3(0.5, 0.95, 1.0) * focus * ceiling * mix(0.2, 0.75, window) * water;
        colour += vec3(0.4, 0.75, 0.8) * window * water * 0.38;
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
        // As far off as anything can be, and drawn once everything solid is: only the sky that shows is worked out.
        vertexShader: 'varying vec3 vDirection; void main(){ vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }',
        fragmentShader: SKY_FRAGMENT,
        side: THREE.BackSide, depthWrite: false, fog: false,
    }), [top, bottom, horizon, stars, moon, sun, sunColor, nebula, aurora, water])
    useTime([material])
    useLayoutEffect(() => () => material.dispose(), [material])
    // Follows the viewer so the sky never shows an edge.
    const dome = useRef(null)
    useFrame(({ camera }) => dome.current?.position.copy(camera.position))
    return <mesh ref={dome} material={material} renderOrder={1000} frustumCulled={false}>
        <sphereGeometry args={[radius, 48, 24]} />
    </mesh>
}

// --------------------------------------------------------------- particles

const PARTICLE_VERTEX = /* glsl */`
attribute vec4 seed;
#ifdef PARTICLE_WIND
${ROOM_GUST}
#endif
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
    #ifdef PARTICLE_WIND
        // The room's gust takes them along: what rises bends over, what falls slants.
        vec3 at = (modelMatrix * vec4(p, 1.0)).xyz;
        float reach = clamp((p.y - low.y) / span.y, 0.0, 1.0);
        #ifdef KIND_FALL
            reach = 1.0 - reach;
        #endif
        p.xz += vec2(PARTICLE_WIND, PARTICLE_WIND * 0.35) * reach * roomGust(at.xz, museumAmbientTime) * (0.6 + 0.8 * seed.w);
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
    opacity = 1, additive = true, seed = 3, wind = 0 }) {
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
        // `wind`: how far (m) a gust carries them, in rooms under an open sky.
        defines: { ...KIND_DEFINES[kind], ...(wind ? { PARTICLE_WIND: wind.toFixed(2) } : {}) },
        uniforms: {
            ...(wind ? { museumAmbientTime: roomWindUniform } : {}),
            time: { value: 0 }, low: { value: new THREE.Vector3(...lowKey.split(',').map(Number)) },
            high: { value: new THREE.Vector3(...highKey.split(',').map(Number)) },
            size: { value: size }, speed: { value: speed }, colour: { value: new THREE.Color(color) },
            colourB: { value: new THREE.Color(colorB ?? color) }, opacity: { value: opacity },
            pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) },
        },
        vertexShader: PARTICLE_VERTEX, fragmentShader: PARTICLE_FRAGMENT,
        transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }), [kind, lowKey, highKey, size, speed, color, colorB, opacity, additive, wind])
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
// `melt`: how much of its far end fades away (0 to 1), for one seen from inside or against the sky.
export function LightBeam({ from, to, radiusFrom = 0.05, radiusTo = 2, color = '#fff2d8', opacity = 0.12, melt = 0 }) {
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
        uniforms: { colour: { value: new THREE.Color(color) }, opacity: { value: opacity }, time: { value: 0 }, melt: { value: melt } },
        vertexShader: `varying vec2 vUv; varying vec3 vNormalView; varying vec3 vView;
            void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = normalize(-mv.xyz);
            vNormalView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform vec3 colour; uniform float opacity; uniform float time; uniform float melt; varying vec2 vUv; varying vec3 vNormalView; varying vec3 vView;
            ${GLSL_NOISE}
            void main(){
                float edge = pow(abs(dot(vNormalView, vView)), 1.4);
                float along = smoothstep(0.0, 0.15, vUv.y) * (0.35 + 0.65 * vUv.y) * (melt > 0.0 ? smoothstep(1.0, 1.0 - melt, vUv.y) : 1.0);
                float dust = 0.75 + 0.25 * kitNoise(vec3(vUv * vec2(12.0, 6.0), time * 0.3));
                gl_FragColor = vec4(colour, edge * along * dust * opacity);
            }`,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    }), [color, opacity, melt])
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
    // Two sheets of drawn-out cloud turning at different depths, the inner one faster.
    float turn = angle + 2.2 * log(r + 0.05) - time * 0.35;
    vec3 far = vec3(cos(turn), sin(turn), 0.0) * 1.7 + vec3(0.0, 0.0, r * 4.0 - time * 0.22);
    float broad = kitFbm(far);
    float inner = angle + 3.1 * log(r + 0.04) - time * 0.6;
    vec3 close = vec3(cos(inner), sin(inner), 0.0) * 4.6 + vec3(broad * 1.6, 0.0, r * 9.0 - time * 0.5);
    float strands = 1.0 - abs(kitFbm(close) * 2.0 - 1.0);
    vec3 colour = mix(colourA * 0.55, colourB, smoothstep(0.32, 0.72, broad));
    colour = mix(colour, mix(colourB, vec3(1.0, 0.93, 0.8), 0.55), pow(strands, 8.0) * (0.2 + 0.5 * smoothstep(0.5, 0.1, r)));
    colour += colourA * 0.5 * pow(strands, 3.0) * smoothstep(0.1, 0.45, r);
    // Motes drawn in along the arms.
    vec2 mote = vec2(turn * 9.0, log(r + 0.05) * 7.0 + time * 0.7);
    vec2 cell = floor(mote);
    float seed = kitHash(vec3(cell, 3.0));
    float dotted = smoothstep(0.16, 0.0, length((fract(mote) - 0.5 - 0.3 * (vec2(seed, fract(seed * 7.0)) - 0.5)) * vec2(1.0, 0.8)));
    colour += vec3(1.0, 0.94, 0.8) * dotted * step(0.8, seed) * smoothstep(0.03, 0.12, r) * 0.9;
    colour += vec3(1.0, 0.95, 0.85) * (pow(max(0.0, 1.0 - r * 2.6), 5.0) * 0.9 + 0.012 / (r + 0.03));
    // Falling away into the case at its edges.
    vec2 rim = min(vUv, 1.0 - vUv) * vec2(0.72, 1.0);
    colour *= mix(0.42, 1.0, smoothstep(0.0, 0.11, min(rim.x, rim.y)));
    if (ripple >= 0.0) colour += vec3(1.0) * exp(-30.0 * abs(r - ripple * 0.7)) * 1.5;
    gl_FragColor = vec4(colour * (0.95 + 0.07 * sin(time * 1.1)), 1.0);
    #include <colorspace_fragment>
}`

// The way out's case: a walnut frame with corner blocks and a keystone, on a
// stepped, panelled plinth, trimmed in brass. Two draws in all.
const PORTAL_SIZE = { width: 1.5, height: 2.3, centre: ALBUM_HANG_HEIGHT - 0.25 }
const portalWood = () => surfaceDetail(new THREE.MeshStandardMaterial({ color: '#4d2d1a', roughness: 0.44 }), 'wood', { scale: 5, axis: [1, 0, 0], grime: 0.2, bump: 0.35 })
const PORTAL_BRASS = new THREE.MeshStandardMaterial({ color: '#d0a561', metalness: 0.9, roughness: 0.3 })
function portalGeometry() {
    const { width, height, centre } = PORTAL_SIZE
    const wood = []
    const brass = []
    const slab = (into, [w, h, d], [x, y, z], radius = 0.012) => into.push(new RoundedBoxGeometry(w, h, d, 1, Math.min(radius, w / 2.2, h / 2.2, d / 2.2)).translate(x, y, z))
    const plinth = centre - height / 2 - 0.18
    // Plinth: a wide foot, the panelled body and an overhanging cap.
    slab(wood, [width + 0.8, 0.09, 0.68], [0, 0.045, 0])
    slab(wood, [width + 0.7, 0.05, 0.6], [0, 0.115, 0])
    slab(wood, [width + 0.62, plinth - 0.2, 0.5], [0, 0.14 + (plinth - 0.2) / 2, 0])
    slab(wood, [width + 0.72, 0.05, 0.6], [0, plinth - 0.055, 0])
    slab(wood, [width + 0.8, 0.045, 0.67], [0, plinth - 0.01, 0])
    const panel = (width + 0.62) / 3
    const tall = plinth - 0.34
    for (const face of [-1, 1]) {
        slab(brass, [width + 0.64, 0.012, 0.012], [0, 0.152, face * 0.252], 0.004)
        slab(brass, [width + 0.64, 0.012, 0.012], [0, plinth - 0.09, face * 0.252], 0.004)
        for (const column of [-1, 0, 1]) {
            const x = column * panel
            const y = 0.14 + (plinth - 0.2) / 2
            slab(wood, [panel - 0.18, Math.max(0.04, tall - 0.06), 0.03], [x, y, face * 0.25], 0.014)
            for (const side of [-1, 1]) {
                slab(brass, [0.01, tall, 0.012], [x + side * (panel / 2 - 0.05), y, face * 0.252], 0.004)
                slab(brass, [panel - 0.09, 0.01, 0.012], [x, y + side * tall / 2, face * 0.252], 0.004)
            }
        }
    }
    // Frame: stepped posts and rails, square blocks at the corners, a keystone.
    for (const side of [-1, 1]) {
        slab(wood, [0.15, height, 0.18], [side * (width / 2 + 0.085), centre, 0])
        slab(wood, [0.075, height, 0.24], [side * (width / 2 + 0.115), centre, 0], 0.02)
        slab(wood, [width, 0.15, 0.18], [0, centre + side * (height / 2 + 0.085), 0])
        slab(wood, [width, 0.075, 0.24], [0, centre + side * (height / 2 + 0.115), 0], 0.02)
        slab(brass, [0.022, height, 0.05], [side * (width / 2 + 0.004), centre, 0.055], 0.008)
        slab(brass, [width, 0.022, 0.05], [0, centre + side * (height / 2 + 0.004), 0.055], 0.008)
        for (const end of [-1, 1]) {
            const at = [end * (width / 2 + 0.09), centre + side * (height / 2 + 0.09), 0]
            slab(wood, [0.2, 0.2, 0.27], at, 0.016)
            for (const face of [-1, 1]) brass.push(new THREE.SphereGeometry(0.045, 14, 8).scale(1, 1, 0.4).translate(at[0], at[1], face * 0.135),
                new THREE.TorusGeometry(0.066, 0.007, 6, 20).translate(at[0], at[1], face * 0.137))
        }
    }
    slab(wood, [0.2, 0.22, 0.28], [0, centre + height / 2 + 0.1, 0], 0.03)
    const merge = parts => {
        const flat = parts.map(part => (part.index ? part.toNonIndexed() : part))
        const merged = mergeGeometries(flat, false)
        flat.forEach(part => part.dispose())
        return merged
    }
    return { wood: merge(wood), brass: merge(brass) }
}
// Made with the first room, then shared.
let portalCase = null
const portalFrame = () => portalCase ??= { ...portalGeometry(), walnut: portalWood() }
// (In every room: made once, ahead of the first.)
prebuildWhenIdle([portalFrame])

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
// (Not made afresh with every render: its material, and with it its shader, would be too.)
const PORTAL_COLOURS = ['#2a3f66', '#b98a4e']
export function ExitPortal({ portal, label = 'Back to the album', colors = PORTAL_COLOURS }) {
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
    const { width, height } = PORTAL_SIZE
    const frame = useMemo(() => portalFrame(), [])
    return <group position={[x, 0, z]} rotation={[0, portal.rotationY, 0]}>
        <group position={[0, y, 0]}>
            <mesh material={material} position={[0, 0, 0.02]}><planeGeometry args={[width, height]} /></mesh>
            {/* Its foot stays just above the lintel; a longer name makes it wider, then taller. */}
            <mesh position={[0, height / 2 + 0.23 + plaque.height / 2, 0.08]}>
                <planeGeometry args={[plaque.width, plaque.height]} />
                <meshBasicMaterial map={plaque.texture} toneMapped={false} />
            </mesh>
            <Glow position={[0, 0, 0.25]} color={colors[1]} size={3.4} opacity={0.35} />
        </group>
        <mesh geometry={frame.wood} material={frame.walnut} dispose={null} />
        <mesh geometry={frame.brass} material={PORTAL_BRASS} dispose={null} />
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
// Built while rendering, not in an effect: a room rehearsed out of sight runs
// no effects, and its instance colours decide which shader it needs.
// A crowd of heavy shapes standing all round the room is drawn as four, by the
// quarter it stands in: those behind the visitor are then skipped whole.
const HEAVY = 24000
export function instanceQuarters(geometry, items) {
    const triangles = (geometry.index?.count ?? geometry.getAttribute('position').count) / 3
    if (items.length < 12 || triangles * items.length < HEAVY) return [items]
    const x = items.reduce((sum, item) => sum + item.position[0], 0) / items.length
    const z = items.reduce((sum, item) => sum + item.position[2], 0) / items.length
    const quarters = [[], [], [], []]
    for (const item of items) quarters[(item.position[0] > x ? 1 : 0) + (item.position[2] > z ? 2 : 0)].push(item)
    return quarters.filter(quarter => quarter.length)
}

function instanced(geometry, material, items) {
    const target = new THREE.InstancedMesh(geometry, material, items.length)
    const matrix = new THREE.Matrix4()
    const quaternion = new THREE.Quaternion()
    const euler = new THREE.Euler()
    const scale = new THREE.Vector3()
    const position = new THREE.Vector3()
    const color = new THREE.Color()
    items.forEach((item, index) => {
        euler.set(...(item.rotation ?? [0, 0, 0]))
        quaternion.setFromEuler(euler)
        const s = item.scale ?? 1
        scale.set(...(Array.isArray(s) ? s : [s, s, s]))
        position.set(...item.position)
        matrix.compose(position, quaternion, scale)
        target.setMatrixAt(index, matrix)
        if (item.color) target.setColorAt(index, color.set(item.color))
    })
    target.computeBoundingSphere()
    // Room for foliage that sways in its shader.
    target.boundingSphere.radius += 1
    return target
}

export function Instances({ geometry, material, items, castShadow = false }) {
    const meshes = useMemo(() => instanceQuarters(geometry, items).map(quarter => instanced(geometry, material, quarter)), [geometry, material, items])
    useLayoutEffect(() => () => { meshes.forEach(mesh => mesh.dispose()) }, [meshes])
    return meshes.map(mesh => <primitive key={mesh.uuid} object={mesh} castShadow={castShadow} />)
}

// Instance colours for an <instancedMesh> whose own effect fills them in, there from its first render (as above).
export function InstanceColors({ count }) {
    const colors = useMemo(() => new Float32Array(count * 3).fill(1), [count])
    return <instancedBufferAttribute attach="instanceColor" args={[colors, 3]} />
}

// ---------------------------------------------------------- surface detail
//
// surfaceDetail(material, preset, overrides?) gives a plain-coloured
// MeshStandardMaterial / MeshPhysicalMaterial (colour or vertex colours, no
// map needed) a procedural surface computed in the shader from position,
// so it needs no UVs, no texture and no download, and reads the same on a
// 20 m rail and a 5 cm knob:
//   - mottle: broad tone and roughness variation (nothing is one flat colour)
//   - grime: dark blotches, heavier near the floor (world y < ~0.8 m)
//   - chips: patches where paint has flaked to bare metal (chipColor, shinier)
//   - rust: streaks running down vertical faces from fixings and seams
//   - grain: fibres stretched along `axis` (wood, brushed metal)
//   - weave: a fine cross-hatch (canvas, upholstery, wool)
//   - sparkle: specks of near-zero roughness that glint (snow, frost, sand)
//   - pits: fine pitting / pores (concrete, cast iron, coral, rubber)
//   - bump: how strongly all of that tilts the normal
// Every preset compiles to the SAME program (only uniforms differ), so a
// room pays for one extra program per base material variant at most
// (e.g. instanced or not), whichever presets it uses. Detail fades out with
// distance to avoid shimmer. The material's colour, roughness and metalness
// stay the base; the detail varies around them.
//
// Patterns run in world space (good for static and StaticBatch-ed meshes);
// pass { local: true } for anything that moves, so the detail moves with it.
// `scale` is pattern cells a metre (bigger = finer). Composes with an existing
// onBeforeCompile (its key is kept in the cache key). Returns the material.
//
//   surfaceDetail(new THREE.MeshStandardMaterial({ color: '#3a3c41', metalness: 0.8, roughness: 0.4 }), 'paintedMetal')
//   surfaceDetail(material, 'wood', { axis: [0, 1, 0] })
export const SURFACE_PRESETS = {
    // Painted steel: grime, flaked paint showing bright steel, rust streaks.
    paintedMetal: { scale: 5, mottle: 0.18, grime: 0.55, chips: 0.5, rust: 0.4, bump: 0.5, pits: 0.15,
        grimeColor: '#2a2420', chipColor: '#76787c', rustColor: '#6a3418', chipMetal: 0.9, roughness: [0.85, 1.3] },
    // Bare, used structural steel: tone variation, a little grime and rust, scuffs.
    bareMetal: { scale: 4, mottle: 0.25, grime: 0.4, chips: 0.18, rust: 0.18, bump: 0.35, pits: 0.2,
        grimeColor: '#1e1a17', chipColor: '#b8bcc2', rustColor: '#5a3420', chipMetal: 1, roughness: [0.75, 1.35] },
    // Brushed / machined metal: fine lines along `axis`, faint fingerprints.
    brushedMetal: { scale: 6, mottle: 0.12, grime: 0.15, grain: 0.35, bump: 0.15, axis: [1, 0, 0],
        grimeColor: '#4a4a4c', roughness: [0.8, 1.25] },
    // Anodised / satin trim: subtle tone, very fine brushing, edge-light scuffs.
    anodised: { scale: 8, mottle: 0.1, grime: 0.12, chips: 0.12, grain: 0.18, bump: 0.12, axis: [0, 1, 0],
        grimeColor: '#3a3c40', chipColor: '#c8ccd2', chipMetal: 1, roughness: [0.85, 1.2] },
    // Rubber and cable jackets: dust, scuffs, fine pores, matte variation.
    rubber: { scale: 9, mottle: 0.2, grime: 0.35, pits: 0.4, bump: 0.35, grimeColor: '#8a8478', roughness: [0.9, 1.1] },
    // Painted / moulded plastic: soft tone variation, light grime, faint scuffs.
    plastic: { scale: 6, mottle: 0.12, grime: 0.25, chips: 0.1, bump: 0.12, grimeColor: '#4a443c', chipColor: '#e8e4dc',
        chipMetal: 0, roughness: [0.8, 1.3] },
    // Timber: grain along `axis` (default up), knots of tone, weathered grey.
    wood: { scale: 3, mottle: 0.3, grime: 0.3, grain: 0.8, pits: 0.1, bump: 0.6, axis: [0, 1, 0],
        grimeColor: '#3a3028', roughness: [0.85, 1.15] },
    // Woven cloth (canvas, sacking, upholstery): weave, sun fade and dirt.
    canvas: { scale: 4, mottle: 0.22, grime: 0.35, weave: 0.6, bump: 0.45, weaveScale: 90, grimeColor: '#4a4034', roughness: [0.95, 1.05] },
    // Wool and fur: soft clumps and fibre noise, no shine.
    wool: { scale: 14, mottle: 0.3, pits: 0.55, grain: 0.3, bump: 0.6, axis: [0, 1, 0], grimeColor: '#6a6050', grime: 0.15, roughness: [0.95, 1.05] },
    // Sea-worn metal or wood: pale salt crust, verdigris/rust streaks, pitting.
    seaworn: { scale: 4, mottle: 0.3, grime: 0.45, chips: 0.35, rust: 0.45, pits: 0.4, bump: 0.6,
        grimeColor: '#1e2e2c', chipColor: '#a8b8a8', rustColor: '#3a6a58', chipMetal: 0.2, roughness: [0.85, 1.3] },
    // Stone, concrete, cast and coral: pits, mottling and grime.
    stone: { scale: 3, mottle: 0.35, grime: 0.35, pits: 0.6, bump: 0.7, grimeColor: '#2e2a26', roughness: [0.9, 1.1] },
    // Ice: frosty milky patches (rougher), hairline cracks, a little glint.
    ice: { scale: 2.5, mottle: 0.25, grime: 0.4, cracks: 0.6, sparkle: 0.35, bump: 0.25, grimeColor: '#f4fbff', roughness: [0.6, 3.5] },
    // Snow: soft drifts of tone, and a sparkle of glinting grains.
    snow: { scale: 5, mottle: 0.12, sparkle: 0.7, pits: 0.25, bump: 0.35, roughness: [0.9, 1.05] },
}

const SURFACE_VERTEX_PARS = 'uniform float surfaceLocal;\nvarying vec3 vSurfacePos;\nvarying vec3 vSurfaceNormal;\nvarying float vSurfaceHeight;'
const SURFACE_VERTEX = /* glsl */`
{
    vec4 surfaceLocalPos = vec4(transformed, 1.0);
    vec3 surfaceN = objectNormal;
    #ifdef USE_INSTANCING
        surfaceLocalPos = instanceMatrix * surfaceLocalPos;
        surfaceN = mat3(instanceMatrix) * surfaceN;
    #endif
    vec4 surfaceWorld = modelMatrix * surfaceLocalPos;
    vSurfacePos = mix(surfaceWorld.xyz, surfaceLocalPos.xyz, surfaceLocal);
    vSurfaceNormal = normalize(mix(mat3(modelMatrix) * surfaceN, surfaceN, surfaceLocal));
    vSurfaceHeight = surfaceWorld.y;
}`
const SURFACE_FRAGMENT_PARS = /* glsl */`
uniform vec4 surfaceA; // scale, mottle, grime, chips
uniform vec4 surfaceB; // rust, grain, weave, bump
uniform vec4 surfaceC; // sparkle, pits, cracks, weaveScale
uniform vec4 surfaceD; // chipMetal, roughness low, roughness high, -
uniform vec3 surfaceAxis; uniform vec3 surfaceGrime; uniform vec3 surfaceChip; uniform vec3 surfaceRust;
varying vec3 vSurfacePos; varying vec3 vSurfaceNormal; varying float vSurfaceHeight;
const mat3 surfaceTilt = mat3(0.7131, 0.6325, -0.3024, -0.3099, 0.6714, 0.6732, 0.6288, -0.3864, 0.6748);`
// Each mark is only worked out on a surface that has it, and where it is near
// enough to show: a painted panel across the room costs two lookups, not nine.
const SURFACE_COLOR = /* glsl */`
vec3 surfaceP = vSurfacePos * surfaceA.x;
// The noise's own grid, tilted: square to a wall or floor its cells show as blocks.
vec3 surfaceQ = surfaceTilt * surfaceP;
vec3 surfaceN = normalize(vSurfaceNormal);
// How many pattern cells a pixel spans: fine detail fades out before it shimmers.
float surfacePixel = length(fwidth(surfaceP));
float surfaceFine = 1.0 - smoothstep(0.25, 0.9, surfacePixel * 3.0);
float surfaceMid = 1.0 - smoothstep(0.35, 1.2, surfacePixel);
float surfaceBroad = kitNoise(surfaceQ * 0.23 + 5.1);
float surfaceDetailNoise = kitNoise(surfaceQ * 1.7 + 1.3);
// Grime: blotches, gathering low down (dirt splashed up from the floor) and in hollows.
float surfaceLow = 1.0 - smoothstep(0.0, 0.8, vSurfaceHeight);
float surfaceGrimeMask = smoothstep(0.45, 0.85, surfaceBroad * 0.55 + surfaceDetailNoise * 0.45 + surfaceLow * 0.25) * surfaceA.z;
// Chips: small flakes of paint gone, with a crisp edge, in clusters (knocks).
float surfaceChipMask = 0.0;
if (surfaceA.w > 0.0) {
    float surfaceChipFade = 1.0 - smoothstep(0.12, 0.5, surfacePixel * 4.5);
    float surfaceChipNoise = 0.125;
    if (surfaceChipFade > 0.0) surfaceChipNoise = kitNoise(surfaceQ * 4.5 + 17.0) * 0.75 + (surfaceFine > 0.0 ? mix(0.125, kitNoise(surfaceQ * 14.0 + 3.0) * 0.25, surfaceFine) : 0.125);
    float surfaceChipAt = 0.8 - 0.2 * surfaceA.w;
    surfaceChipMask = smoothstep(surfaceChipAt, surfaceChipAt + 0.025 + fwidth(surfaceChipNoise), surfaceChipNoise) * smoothstep(0.4, 0.7, surfaceBroad + surfaceLow * 0.2)
        * min(1.0, surfaceA.w * 4.0) * surfaceChipFade;
}
// Rust streaks: noise stretched tall, on faces that are not floors or ceilings.
float surfaceRustMask = 0.0;
if (surfaceB.x > 0.0) surfaceRustMask = smoothstep(0.55, 0.9, kitNoise(vec3(surfaceP.x * 2.6, surfaceP.y * 0.22, surfaceP.z * 2.6) + 9.0))
    * smoothstep(0.35, 0.75, surfaceBroad + 0.25) * (1.0 - abs(surfaceN.y)) * surfaceB.x;
// Grain along an axis (wood fibres, brushing).
float surfaceGrain = 0.0;
if (surfaceB.y * surfaceMid > 0.0) {
    vec3 surfaceAlong = normalize(surfaceAxis);
    vec3 surfaceAcross = surfaceP - surfaceAlong * dot(surfaceP, surfaceAlong);
    float surfaceGrainNoise = kitNoise(surfaceAcross * 7.0 + surfaceAlong * dot(surfaceP, surfaceAlong) * 0.35);
    float surfaceGrainLine = 0.5 + 0.5 * sin(length(surfaceAcross.xz + surfaceAcross.y) * 22.0 + surfaceGrainNoise * 6.0);
    surfaceGrain = mix(surfaceGrainNoise, surfaceGrainLine, 0.45) * surfaceB.y * surfaceMid;
}
// Weave: two sets of threads across the surface.
float surfaceWeave = 0.0;
if (surfaceB.z > 0.0) {
    vec3 surfaceU = normalize(cross(surfaceN, abs(surfaceN.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 surfaceV = cross(surfaceN, surfaceU);
    vec2 surfaceThread = vec2(dot(vSurfacePos, surfaceU), dot(vSurfacePos, surfaceV)) * surfaceC.w;
    surfaceWeave = (0.5 + 0.25 * (sin(surfaceThread.x) + sin(surfaceThread.y)) * sign(sin(surfaceThread.x * 0.5) * sin(surfaceThread.y * 0.5)))
        * surfaceB.z * (1.0 - smoothstep(0.4, 1.2, length(fwidth(surfaceThread)) * 0.35));
}
// Pits and pores; hairline cracks.
float surfacePits = surfaceC.y * surfaceFine;
if (surfacePits > 0.0) surfacePits *= smoothstep(0.62, 0.8, kitNoise(surfaceQ * 11.0 + 7.0));
float surfaceCrack = surfaceC.z * surfaceMid;
if (surfaceCrack > 0.0) surfaceCrack *= 1.0 - smoothstep(0.0, 0.035, abs(kitNoise(surfaceQ * 1.3 + 2.0) - 0.5));
// Sparkle: rare grains that turn mirror-smooth.
float surfaceSpark = step(1.0 - 0.06 * surfaceC.x, kitHash(floor(vSurfacePos * 70.0))) * surfaceFine;
vec3 surfaceColour = diffuseColor.rgb * (1.0 + (surfaceBroad - 0.5) * surfaceA.y * 1.6 + (surfaceDetailNoise - 0.5) * surfaceA.y * 0.6);
surfaceColour *= 1.0 + (surfaceGrain - 0.5 * surfaceB.y) * 0.55 - surfaceWeave * 0.28 - surfacePits * 0.35;
surfaceColour = mix(surfaceColour, surfaceColour * surfaceGrime * 2.2, surfaceGrimeMask * 0.7);
surfaceColour = mix(surfaceColour, surfaceRust * (0.7 + 0.6 * surfaceDetailNoise), surfaceRustMask * 0.75);
surfaceColour = mix(surfaceColour, surfaceGrime, surfaceCrack * 0.5);
surfaceColour = mix(surfaceColour, surfaceChip * (0.85 + 0.3 * surfaceDetailNoise), surfaceChipMask);
diffuseColor.rgb = max(surfaceColour, vec3(0.0));
// Height for the bump: chips and pits sunk, grime and rust a little proud.
float surfaceHeight = -surfaceChipMask * 0.6 - surfacePits * 0.5 - surfaceCrack * 0.4 + surfaceRustMask * 0.25 + surfaceGrimeMask * 0.15
    + surfaceGrain * 0.5 - surfaceWeave * 0.8 + (surfaceDetailNoise - 0.5) * 0.25 * surfaceFine;`
const SURFACE_ROUGHNESS = /* glsl */`
roughnessFactor *= mix(surfaceD.y, surfaceD.z, clamp(surfaceBroad * 0.6 + surfaceDetailNoise * 0.4 + surfaceGrimeMask * 0.5, 0.0, 1.0));
roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.55, surfaceChipMask);
roughnessFactor = mix(roughnessFactor, 0.95, surfaceRustMask * 0.8);
roughnessFactor = mix(roughnessFactor, 0.06, surfaceSpark);
roughnessFactor = clamp(roughnessFactor, 0.03, 1.0);`
const SURFACE_METALNESS = /* glsl */`
metalnessFactor = mix(metalnessFactor, surfaceD.x, surfaceChipMask);
metalnessFactor = mix(metalnessFactor, 0.1, max(surfaceRustMask * 0.8, surfaceGrimeMask * 0.4));`
const SURFACE_NORMAL = /* glsl */`
{
    // Bump from the procedural height (as three's bump map, from derivatives).
    vec3 surfaceSigmaX = dFdx(-vViewPosition);
    vec3 surfaceSigmaY = dFdy(-vViewPosition);
    vec3 surfaceR1 = cross(surfaceSigmaY, normal);
    vec3 surfaceR2 = cross(normal, surfaceSigmaX);
    float surfaceDet = dot(surfaceSigmaX, surfaceR1) * faceDirection;
    float surfaceH = surfaceHeight * surfaceB.w * 0.004 / max(surfaceA.x, 0.001) * surfaceA.x;
    vec3 surfaceGrad = sign(surfaceDet) * (dFdx(surfaceH) * surfaceR1 + dFdy(surfaceH) * surfaceR2);
    vec3 surfaceBumped = normalize(abs(surfaceDet) * normal - surfaceGrad);
    normal = normalize(mix(normal, surfaceBumped, surfaceMid));
    // Bumps finer than a pixel would flash as single bright dots: spread
    // their highlight over a wider lobe instead (not for snow's glints).
    vec3 surfaceVary = fwidth(normal);
    roughnessFactor = mix(min(1.0, sqrt(roughnessFactor * roughnessFactor + min(0.5 * dot(surfaceVary, surfaceVary), 0.4))), roughnessFactor, surfaceSpark);
}`

function surfaceUniforms(options) {
    const o = { scale: 4, mottle: 0, grime: 0, chips: 0, rust: 0, grain: 0, weave: 0, bump: 0.3, sparkle: 0, pits: 0, cracks: 0, weaveScale: 80,
        chipMetal: 0.9, roughness: [0.9, 1.1], axis: [1, 0, 0], grimeColor: '#2a2420', chipColor: '#9a9ca0', rustColor: '#6a3418', ...options }
    return {
        surfaceLocal: { value: o.local ? 1 : 0 },
        surfaceA: { value: new THREE.Vector4(o.scale, o.mottle, o.grime, o.chips) },
        surfaceB: { value: new THREE.Vector4(o.rust, o.grain, o.weave, o.bump) },
        surfaceC: { value: new THREE.Vector4(o.sparkle, o.pits, o.cracks, o.weaveScale) },
        surfaceD: { value: new THREE.Vector4(o.chipMetal, o.roughness[0], o.roughness[1], 0) },
        surfaceAxis: { value: new THREE.Vector3(...o.axis) },
        surfaceGrime: { value: new THREE.Color(o.grimeColor) },
        surfaceChip: { value: new THREE.Color(o.chipColor) },
        surfaceRust: { value: new THREE.Color(o.rustColor) },
    }
}

export function surfaceDetail(material, preset = 'bareMetal', overrides = {}) {
    const options = { ...(SURFACE_PRESETS[preset] ?? {}), ...overrides }
    const uniforms = surfaceUniforms(options)
    material.userData.surface = uniforms
    const previous = material.onBeforeCompile
    const previousKey = material.customProgramCacheKey?.()
    const chained = previous && previous !== THREE.Material.prototype.onBeforeCompile
    material.onBeforeCompile = (shader, renderer) => {
        if (chained) previous.call(material, shader, renderer)
        Object.assign(shader.uniforms, uniforms)
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${SURFACE_VERTEX_PARS}`)
            .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n${SURFACE_VERTEX}`)
        const noise = shader.fragmentShader.includes('float kitHash(') ? '' : GLSL_NOISE
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${SURFACE_FRAGMENT_PARS}\n${noise}`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${SURFACE_COLOR}`)
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${SURFACE_ROUGHNESS}`)
            .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${SURFACE_METALNESS}`)
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${SURFACE_NORMAL}`)
    }
    const key = chained ? `${previousKey}+kit-surface` : 'kit-surface'
    material.customProgramCacheKey = () => key
    return material
}

// The gallery's canvas usually exists before this module loads; take its
// renderer now, so idle-time prebuilds (before any room mounts) get relief.
onMuseumKitRenderer(setKitRenderer)

// ------------------------------------------------------------ rock and ice

// Natural stone worked out in the shader from position, so a boulder has no
// seams or stretched texels and stays crisp from across the room to arm's
// length: broad tone, weathered clefts, grain, and moss (or snow, or weed)
// settling on whatever faces up. The material's colour (and vertex paint)
// tints it. One program whatever the numbers.
//   stoneSurface(new THREE.MeshStandardMaterial({ color: '#8d897c' }), { moss: 0.7 })
const ROCK_PARS = /* glsl */`
uniform vec4 rockShape; // scale, cleft depth, bump, moss amount
uniform vec3 rockDark; uniform vec3 rockLight; uniform vec3 rockMoss; uniform float rockLocal;
varying vec3 vRockPos; varying vec3 vRockNormal;
float rockFbm(vec3 p) { return kitNoise(p) * 0.55 + kitNoise(p * 2.1 + 3.7) * 0.29 + kitNoise(p * 4.3 + 9.1) * 0.16; }`
const ROCK_COLOR = /* glsl */`
vec3 rockP = mat3(0.7131, 0.6325, -0.3024, -0.3099, 0.6714, 0.6732, 0.6288, -0.3864, 0.6748) * vRockPos * rockShape.x; // (Tilted, as the noise's grid is above.)
float rockPixel = length(fwidth(rockP));
float rockBroad = rockFbm(rockP * 0.55 + 11.0);
float rockMid = rockFbm(rockP * 2.4 + rockBroad * 1.3);
// Finer than a pixel from here, it is not worked out at all.
float rockFine = 1.0 - smoothstep(0.08, 0.3, rockPixel);
rockFine = rockFine > 0.0 ? mix(0.5, rockFbm(rockP * 10.0), rockFine) : 0.5;
float rockGrain = 1.0 - smoothstep(0.02, 0.07, rockPixel);
rockGrain = rockGrain > 0.0 ? mix(0.5, kitNoise(rockP * 46.0), rockGrain) : 0.5;
// Clefts: where a warped noise crosses its middle, wide ones and hairlines.
float rockWarp = rockBroad * 2.2 + rockMid * 0.5;
float rockCleft = 1.0 - smoothstep(0.0, 0.045 + rockPixel * 0.05, abs(kitNoise(rockP * vec3(0.9, 1.3, 0.9) + rockWarp) - 0.5));
float rockHair = 1.0 - smoothstep(0.1, 0.35, rockPixel);
if (rockHair > 0.0) rockHair *= 1.0 - smoothstep(0.0, 0.03, abs(kitNoise(rockP * 2.9 + rockWarp + 7.0) - 0.5));
rockCleft = max(rockCleft * smoothstep(0.35, 0.65, rockMid + 0.1), rockHair * 0.55) * rockShape.y;
float rockTone = clamp(rockBroad * 0.45 + rockMid * 0.45 + rockFine * 0.35 - 0.12 + (rockGrain - 0.5) * 0.22, 0.0, 1.0);
vec3 rockColour = mix(rockDark, rockLight, smoothstep(0.22, 0.82, rockTone));
rockColour *= 1.0 - rockCleft * 0.62;
float rockGrown = smoothstep(0.42, 0.78, normalize(vRockNormal).y * 0.75 + (rockMid - 0.5) * 0.9 + (rockFine - 0.5) * 0.5 + rockCleft * 0.15) * rockShape.w;
diffuseColor.rgb *= mix(rockColour, rockMoss * (0.6 + 0.8 * rockFine), rockGrown);
float rockHeight = rockBroad * 0.02 + rockMid * 0.018 + rockFine * 0.007 + rockGrain * 0.0016 - rockCleft * 0.02 + rockGrown * (0.004 + rockFine * 0.006);`
const ROCK_NORMAL = /* glsl */`
{
    vec3 rockX = dFdx(-vViewPosition);
    vec3 rockY = dFdy(-vViewPosition);
    vec3 rockR1 = cross(rockY, normal);
    vec3 rockR2 = cross(normal, rockX);
    float rockDet = dot(rockX, rockR1) * faceDirection;
    float rockH = rockHeight * rockShape.z / rockShape.x * 2.0;
    vec3 rockBumped = normalize(abs(rockDet) * normal - sign(rockDet) * (dFdx(rockH) * rockR1 + dFdy(rockH) * rockR2));
    normal = normalize(mix(normal, rockBumped, 1.0 - smoothstep(0.35, 1.1, rockPixel)));
}`
export function stoneSurface(material, { scale = 1.6, cleft = 0.8, bump = 1, moss = 0, mossColor = '#4d6128', dark = '#6d6a62', light = '#d6d1c2', local = false } = {}) {
    const uniforms = {
        rockShape: { value: new THREE.Vector4(scale, cleft, bump, moss) }, rockLocal: { value: local ? 1 : 0 },
        rockDark: { value: new THREE.Color(dark) }, rockLight: { value: new THREE.Color(light) }, rockMoss: { value: new THREE.Color(mossColor) },
    }
    // Over whatever the material already patches (snow lying on it, lava light under it).
    const previous = material.onBeforeCompile === THREE.Material.prototype.onBeforeCompile ? null : material.onBeforeCompile
    const previousKey = previous ? material.customProgramCacheKey() : ''
    material.onBeforeCompile = (shader, renderer) => {
        previous?.call(material, shader, renderer)
        Object.assign(shader.uniforms, uniforms)
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float rockLocal;\nvarying vec3 vRockPos;\nvarying vec3 vRockNormal;')
            .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
            {
                vec4 rockAt = vec4(transformed, 1.0);
                vec3 rockN = objectNormal;
                #ifdef USE_INSTANCING
                    rockAt = instanceMatrix * rockAt;
                    rockN = mat3(instanceMatrix) * rockN;
                #endif
                vRockPos = mix((modelMatrix * rockAt).xyz, position, rockLocal);
                vRockNormal = normalize(mat3(modelMatrix) * rockN);
            }`)
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${shader.fragmentShader.includes('float kitHash(') ? '' : GLSL_NOISE}\n${ROCK_PARS}`)
            .replace('#include <color_fragment>', `#include <color_fragment>\n${ROCK_COLOR}`)
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * mix(1.12, 0.8, rockTone) + rockCleft * 0.15 + rockGrown * 0.2, 0.05, 1.0);')
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${ROCK_NORMAL}`)
    }
    material.customProgramCacheKey = () => `kit-rock${previousKey}`
    return material
}

// Clear ice: light caught inside it. Fractures and bubbles are looked up a
// little behind the surface, along the view, so they slide against the faces
// as you move; edges brighten where you look along them.
export function iceSurface(material, { scale = 2.4, depth = 0.22, glow = '#9fe6ff', local = false } = {}) {
    const uniforms = { iceShape: { value: new THREE.Vector3(scale, depth, local ? 1 : 0) }, iceGlow: { value: new THREE.Color(glow) } }
    material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms)
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform vec3 iceShape;\nvarying vec3 vIcePos;\nvarying vec3 vIceEye;')
            .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
            {
                vec4 iceAt = vec4(transformed, 1.0);
                #ifdef USE_INSTANCING
                    iceAt = instanceMatrix * iceAt;
                #endif
                vec3 iceWorld = (modelMatrix * iceAt).xyz;
                vIcePos = mix(iceWorld, position, iceShape.z);
                vIceEye = iceWorld - cameraPosition;
            }`)
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${GLSL_NOISE}\nuniform vec3 iceShape; uniform vec3 iceGlow; varying vec3 vIcePos; varying vec3 vIceEye;
            float iceSheet(vec3 p) { float n = kitNoise(p + kitNoise(p * 0.7 + 4.0) * 1.6); return 1.0 - smoothstep(0.0, 0.05, abs(n - 0.5)); }`)
            .replace('#include <color_fragment>', `#include <color_fragment>
            vec3 iceIn = normalize(vIceEye) * iceShape.y;
            float iceNear = iceSheet((vIcePos + iceIn * 0.5) * iceShape.x * vec3(1.6, 0.8, 1.6));
            float iceFar = iceSheet((vIcePos + iceIn * 1.6) * iceShape.x * vec3(1.1, 0.6, 1.1) + 8.0);
            float iceCloud = kitNoise((vIcePos + iceIn) * iceShape.x * 1.3 + 2.0) * 0.6 + kitNoise((vIcePos + iceIn * 2.2) * iceShape.x * 3.1) * 0.4;
            float iceBubble = smoothstep(0.8, 0.88, kitNoise((vIcePos + iceIn * 0.8) * iceShape.x * 16.0)) * (1.0 - smoothstep(0.15, 0.5, length(fwidth(vIcePos)) * iceShape.x * 16.0));
            diffuseColor.rgb *= 0.5 + iceCloud * 0.85;
            diffuseColor.rgb += iceGlow * (iceNear * 0.42 + iceFar * 0.2 + iceBubble * 0.35);`)
            .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            float iceEdge = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 2.6);
            totalEmissiveRadiance *= 0.35 + iceCloud * 0.9;
            totalEmissiveRadiance += iceGlow * (iceEdge * 0.55 + iceNear * 0.12 + iceFar * 0.07);`)
    }
    material.customProgramCacheKey = () => 'kit-ice'
    return material
}
