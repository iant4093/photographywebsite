/* eslint-disable react-hooks/immutability -- Lights, uniforms and per-room state are written in place every frame. */
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { museumHappeningAt, museumNow } from '../../../../utils/museumHappenings'
import { museumDaylight, museumSeason } from '../../../../utils/museumDaylight'
import { museumVisitorSpace } from '../../../../utils/museumVisitorMotion'

// What makes the Lair, Reef, Forest and Zen rooms feel lived in: shared
// happenings (from the wall clock, so everyone in a room sees them at once),
// the visitor's time of day and season, and gentle control of the room's
// existing lights. Nothing here adds lights or allocates per frame.

export const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

export const smooth = (edge0, edge1, value) => THREE.MathUtils.smoothstep(value, edge0, edge1)
// 0 → 1 → 0 over a happening: up over `rise` of it, down over the last `fall`.
export const swell = (progress, rise = 0.15, fall = 0.2) => smooth(0, rise, progress) * (1 - smooth(1 - fall, 1, progress))

// ------------------------------------------------------------ happenings

// The room's happenings (a module-level list), looked up four times a second
// (the lookup hashes strings) and read every frame from the cached start:
// `life.get(id)` is the occurrence under way ({ start, elapsed, progress,
// roll, seconds }, reused) or null. Nothing is under way while the room is
// not the one being walked.
export function useHappenings(world, happenings, active) {
    const key = useMemo(() => museumVisitorSpace(world), [world])
    const life = useMemo(() => {
        const slots = new Map(happenings.map(happening => [happening.id, { happening, live: false, start: 0, elapsed: 0, progress: 0, roll: 0, seconds: happening.seconds }]))
        return {
            slots,
            refreshed: -Infinity,
            active: false,
            get(id) {
                const slot = slots.get(id)
                if (!slot?.live || !this.active) return null
                slot.elapsed = museumNow() - slot.start
                if (slot.elapsed > slot.seconds || slot.elapsed < 0) return null
                slot.progress = slot.elapsed / slot.seconds
                return slot
            },
        }
    }, [happenings])
    useFrame(() => {
        life.active = active
        if (!active) return
        const now = museumNow()
        if (now - life.refreshed < 0.25) return
        life.refreshed = now
        for (const slot of life.slots.values()) {
            const occurrence = museumHappeningAt(key, slot.happening, now)
            slot.live = Boolean(occurrence)
            if (occurrence) {
                slot.start = occurrence.start
                slot.roll = occurrence.roll
            }
        }
    })
    return life
}

// Calls `fire(mark)` for each { at } (seconds into the occurrence) crossed
// since the last call, tracked in `tracker` ({}). Arriving mid-way, only
// marks from the last half second fire, so sounds never pile up.
export function happeningMarks(occurrence, tracker, marks, fire) {
    if (!occurrence) {
        tracker.start = null
        return
    }
    const from = tracker.start === occurrence.start ? tracker.elapsed : occurrence.elapsed - 0.5
    tracker.start = occurrence.start
    tracker.elapsed = occurrence.elapsed
    for (const mark of marks) if (from < mark.at && occurrence.elapsed >= mark.at) fire(mark)
}

// A stable 0..1 for an occurrence's details (which side, which way), by salt.
export function occurrenceRandom(occurrence, salt) {
    const value = Math.sin(occurrence.start * 0.0123 + salt * 78.233 + occurrence.roll * 437.585) * 43758.5453
    return value - Math.floor(value)
}

// ------------------------------------------------------------- daylight

// The visitor's time of day, asked of the clock every few seconds and eased
// toward, so nothing ever jumps: { strength (sun 0..1), lamps (0..1),
// night (0..1), golden (a low sun, 0..1), top, horizon, sun (THREE.Color,
// linear), phase, hour }.
export function useDaylight(active = true) {
    const sky = useMemo(() => {
        const read = museumDaylight()
        const colour = rgb => new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace)
        const state = {
            phase: read.phase, hour: read.hour, strength: read.strength, lamps: read.lamps, night: 0, golden: 0,
            top: colour(read.top), horizon: colour(read.horizon), sun: colour(read.sun),
            goal: { strength: read.strength, lamps: read.lamps, top: colour(read.top), horizon: colour(read.horizon), sun: colour(read.sun) },
            checked: 0,
        }
        shape(state)
        return state
    }, [])
    useFrame((_, delta) => {
        if (!active) return
        const now = performance.now() / 1000
        const { goal } = sky
        if (now - sky.checked > 4) {
            sky.checked = now
            const read = museumDaylight()
            sky.phase = read.phase
            sky.hour = read.hour
            goal.strength = read.strength
            goal.lamps = read.lamps
            goal.top.setRGB(read.top[0], read.top[1], read.top[2], THREE.SRGBColorSpace)
            goal.horizon.setRGB(read.horizon[0], read.horizon[1], read.horizon[2], THREE.SRGBColorSpace)
            goal.sun.setRGB(read.sun[0], read.sun[1], read.sun[2], THREE.SRGBColorSpace)
        }
        const ease = 1 - Math.exp(-Math.min(delta, 0.1) * 0.8)
        sky.strength += (goal.strength - sky.strength) * ease
        sky.lamps += (goal.lamps - sky.lamps) * ease
        sky.top.lerp(goal.top, ease)
        sky.horizon.lerp(goal.horizon, ease)
        sky.sun.lerp(goal.sun, ease)
        shape(sky)
    })
    return sky
}

function shape(sky) {
    sky.night = 1 - smooth(0.02, 0.32, sky.strength)
    sky.golden = smooth(0.04, 0.3, sky.strength) * (1 - smooth(0.6, 0.88, sky.strength))
}

// The season by the visitor's calendar, fixed for the visit.
export const useSeason = () => useMemo(() => museumSeason(), [])

// ------------------------------------------------------------ the room

// The room's own lights (MuseumPhotoRoom's ThemeLights, beside the theme in
// the room's scene), each with its theme intensity and colour. Callers only
// scale and tint them; they are put back when the theme unmounts.
export function useRoomLights(anchor) {
    const lights = useMemo(() => ({ ambient: null, hemi: null, sun: null, spots: [], points: [], ready: false }), [])
    useEffect(() => {
        let room = anchor.current
        while (room && !room.isScene) room = room.parent
        if (!room) return undefined
        const all = []
        for (const child of room.children) {
            child.traverse(object => {
                if (!object.isLight) return
                object.userData.roomAmbienceBase ??= { intensity: object.intensity, color: object.color.clone(), ground: object.groundColor?.clone() ?? null }
                const entry = { light: object, base: object.userData.roomAmbienceBase }
                all.push(entry)
                if (object.isAmbientLight) lights.ambient ??= entry
                else if (object.isHemisphereLight) lights.hemi ??= entry
                else if (object.isDirectionalLight) lights.sun ??= entry
                else if (object.isSpotLight) lights.spots.push(entry)
                else if (object.isPointLight) lights.points.push(entry)
            })
        }
        lights.ready = all.length > 0
        return () => {
            for (const { light, base } of all) {
                light.intensity = base.intensity
                light.color.copy(base.color)
                if (base.ground) light.groundColor.copy(base.ground)
            }
            lights.ambient = lights.hemi = lights.sun = null
            lights.spots = []
            lights.points = []
            lights.ready = false
        }
    }, [anchor, lights])
    return lights
}

// Sets a light to its theme level times `scale`, tinted toward `tint` by `amount`.
export function setLight(entry, scale, tint = null, amount = 0) {
    if (!entry) return
    entry.light.intensity = entry.base.intensity * scale
    if (tint) entry.light.color.copy(entry.base.color).lerp(tint, amount)
}

// The page's fog (the room draws with it), tinted while the room is on
// screen. Leaving, the page sets its own colour again.
export function tintFog(scene, color) {
    if (scene.fog?.color) scene.fog.color.copy(color)
}

// The kit SkyDome's uniforms inside `holder` (a group around it).
export function skyUniforms(holder) {
    let uniforms = null
    holder?.traverse(object => { if (!uniforms && object.material?.uniforms?.horizon && object.material.uniforms.moonOn) uniforms = object.material.uniforms })
    return uniforms
}

// Every distinct material under `root` that passes `test`.
export function findMaterials(root, test) {
    const found = []
    root?.traverse(object => {
        for (const material of [object.material].flat()) if (material && test(material, object) && !found.includes(material)) found.push(material)
    })
    return found
}

// ------------------------------------------------------------- shapes

const scratchColour = new THREE.Color()

// One geometry from coloured primitives: [geometry, colour (or
// (colour, x, y, z) => void), position?, rotation?, scale?]. Vertex colours,
// non-indexed, merged; the inputs are disposed.
export function bodyGeometry(parts) {
    const pieces = parts.map(([geometry, colour, position = [0, 0, 0], rotation = [0, 0, 0], scale = 1]) => {
        const piece = geometry.index ? geometry.toNonIndexed() : geometry
        if (piece !== geometry) geometry.dispose()
        piece.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
            new THREE.Vector3(...(Array.isArray(scale) ? scale : [scale, scale, scale]))))
        const where = piece.getAttribute('position')
        const colours = new Float32Array(where.count * 3)
        for (let index = 0; index < where.count; index += 1) {
            if (typeof colour === 'function') colour(scratchColour.set('#ffffff'), where.getX(index), where.getY(index), where.getZ(index))
            else scratchColour.set(colour)
            colours[index * 3] = scratchColour.r
            colours[index * 3 + 1] = scratchColour.g
            colours[index * 3 + 2] = scratchColour.b
        }
        piece.setAttribute('color', new THREE.BufferAttribute(colours, 3))
        for (const name of Object.keys(piece.attributes)) if (!['position', 'normal', 'color'].includes(name)) piece.deleteAttribute(name)
        return piece
    })
    const merged = mergeGeometries(pieces, false)
    pieces.forEach(piece => piece.dispose())
    return merged
}

// --------------------------------------------------------------- puffs

// A burst of soft points (steam, smoke, spray, bubbles) worked out on the GPU
// from each point's seed and the burst's age: each leaves `origin` within the
// first `emit` seconds, travels `drift` (easing off), scatters by `spread`,
// rises by `lift` (negative falls), grows by `grow` and fades over `life`.
// The caller sets `uniforms.age` (and moves the origin) every frame; the
// points hide themselves outside a burst.
const PUFF_VERTEX = /* glsl */`
attribute vec4 seed;
uniform float age; uniform float emit; uniform float life; uniform vec3 origin; uniform vec3 drift; uniform vec3 spread;
uniform float lift; uniform float size; uniform float grow; uniform float pixelRatio;
varying float vAlpha; varying float vSeed;
void main() {
    float t = age - seed.w * emit;
    float span = life * (0.7 + 0.6 * seed.x);
    float k = clamp(t / span, 0.0, 1.0);
    float travel = 1.0 - exp(-max(t, 0.0) * 3.0 / span);
    vec3 scatter = (seed.xyz - 0.5) * 2.0;
    vec3 p = origin + drift * travel * (0.6 + 0.8 * seed.y) + scatter * spread * (0.12 + travel) + vec3(0.0, lift * t * max(t, 0.0), 0.0);
    vAlpha = (t > 0.0 && t < span) ? smoothstep(0.0, 0.1, k) * pow(1.0 - k, 1.4) : 0.0;
    vSeed = seed.w;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = vAlpha > 0.001 ? size * pixelRatio * (1.0 + grow * k) * (0.7 + 0.6 * seed.z) * (240.0 / max(-mv.z, 0.5)) : 0.0;
}`

const PUFF_FRAGMENT = /* glsl */`
uniform vec3 colour; uniform vec3 colourB; uniform float opacity; uniform float petal;
varying float vAlpha; varying float vSeed;
void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c) * 2.0;
    float a = pow(max(0.0, 1.0 - r), 1.6);
    if (petal > 0.5) {
        // A small leaf or petal, turned by its seed.
        float turn = vSeed * 6.2832;
        c = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * c;
        a = smoothstep(0.3, 0.2, length(vec2(c.x * 1.8, c.y)));
    }
    gl_FragColor = vec4(mix(colour, colourB, vSeed), a * vAlpha * opacity);
    #include <colorspace_fragment>
}`

export function usePuffs({ count = 60, color = '#ffffff', colorB = null, size = 0.3, opacity = 0.5, additive = false, emit = 2, life = 4,
    drift = [0, 1, 0], spread = [0.2, 0.2, 0.2], lift = 0, grow = 2, seed = 5, petal = false }) {
    const puffs = useMemo(() => {
        let state = (Math.imul(seed, 2654435761) >>> 0) || 1
        const random = () => {
            state ^= state << 13
            state ^= state >>> 17
            state ^= state << 5
            return (state >>> 0) / 4294967296
        }
        const seeds = new Float32Array(count * 4)
        for (let index = 0; index < seeds.length; index += 1) seeds[index] = random()
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
        geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
        const material = new THREE.ShaderMaterial({
            uniforms: {
                age: { value: -1 }, emit: { value: emit }, life: { value: life }, origin: { value: new THREE.Vector3() },
                drift: { value: new THREE.Vector3(...drift) }, spread: { value: new THREE.Vector3(...spread) }, lift: { value: lift },
                size: { value: size }, grow: { value: grow }, colour: { value: new THREE.Color(color) }, colourB: { value: new THREE.Color(colorB ?? color) },
                opacity: { value: opacity }, petal: { value: petal ? 1 : 0 }, pixelRatio: { value: Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1) },
            },
            vertexShader: PUFF_VERTEX, fragmentShader: PUFF_FRAGMENT,
            transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        })
        const points = new THREE.Points(geometry, material)
        points.frustumCulled = false
        points.renderOrder = 5
        points.visible = false
        // Shown only while a burst is under way.
        points.userData.setAge = age => {
            material.uniforms.age.value = age
            points.visible = age > 0 && age < material.uniforms.emit.value + material.uniforms.life.value * 1.3
        }
        return points
    // Built once per mount: the options are fixed for a room.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    useEffect(() => () => {
        puffs.geometry.dispose()
        puffs.material.dispose()
    }, [puffs])
    return puffs
}

// A Flare's opacity (hidden when it has none).
export function setFlare(sprite, opacity) {
    if (!sprite) return
    sprite.visible = opacity > 0.004
    sprite.material.opacity = opacity
}

// Unlit particles (falling leaves, petals, snow) under `holder` darkened as
// night falls, so they don't glow in the dark: to `dim` of their colour at night.
export function useNightShade(holder, sky, dim = 0.3) {
    const found = useRef(null)
    useFrame(() => {
        if (!found.current) {
            if (!holder.current) return
            found.current = findMaterials(holder.current, material => material.uniforms?.colour)
                .map(material => [material, material.uniforms.colour.value.clone(), material.uniforms.colourB?.value.clone() ?? null])
        }
        const level = 1 - (1 - dim) * sky.night
        for (const [material, colour, colourB] of found.current) {
            material.uniforms.colour.value.copy(colour).multiplyScalar(level)
            if (colourB) material.uniforms.colourB.value.copy(colourB).multiplyScalar(level)
        }
    })
}
