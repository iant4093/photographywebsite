import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { museumDaylight, museumSeason } from '../../utils/museumDaylight'
import { museumHappeningAt, museumHappeningRandom, museumNow } from '../../utils/museumHappenings'
import { MUSEUM_DIMENSIONS } from '../../utils/museumLayout'
import { MUSEUM_SKYLIGHT, museumRoomSkylights } from '../../utils/museumSkylights'
import {
    GALLERY_HAPPENINGS, MUSEUM_SKY_STATE, MUSEUM_SKY_UNIFORMS, museumCloudShadow, museumFlickerLevel, museumGalleryLightTargets,
    museumGalleryRoomAt, museumGustAmount, museumMeteorProgress, museumPigeonPose, museumPigeonSheltering, museumRainAmount,
} from '../../utils/museumGallerySky'
import { MUSEUM_AMBIENT_UNIFORMS } from '../../utils/museumAmbient'
import { createMuseumEmitter, playMuseumSound } from './museumSound'
import { releaseGalleryRain, setGalleryRainMix } from './museumGallerySounds'

const HAPPENINGS = Object.values(GALLERY_HAPPENINGS)
// One-shot cues through each happening: [happening id, seconds in, sound].
const CUES = [
    ['gallery-gust', 0, 'gallery-gust'],
    ['gallery-flicker', 0, 'gallery-buzz'],
    ['gallery-pigeon', 0.1, 'gallery-flutter'],
    ['gallery-pigeon', 2.6, 'gallery-coo'],
    ['gallery-pigeon', 13.2, 'gallery-coo'],
    ['gallery-pigeon', 24.8, 'gallery-flutter'],
    ['gallery-footsteps', 0, 'gallery-steps'],
    ['gallery-footsteps', 6.9, 'gallery-door'],
]
const EASE_SECONDS = 2.5

const ease = (current, target, rate) => current + (target - current) * rate

function easeColor(color, [r, g, b], rate) {
    color.r = ease(color.r, r, rate)
    color.g = ease(color.g, g, rate)
    color.b = ease(color.b, b, rate)
}

function easeVector(vector, [x, y, z], rate) {
    vector.x = ease(vector.x, x, rate)
    vector.y = ease(vector.y, y, rate)
    vector.z = ease(vector.z, z, rate)
}

function reducedMotionPreferred() {
    return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

// Drives the gallery's sky, weather and lights (see museumGallerySky.js).
// `place`: 'gallery' (lobby, hall, side rooms), 'wing' (an album wing) or
// 'away' (a photo room: nothing here plays). Always mounted with the
// gallery, so the sky keeps time while a wing is open.
export default function MuseumGalleryHappenings({ layout, place, motionSuppressed }) {
    const skylights = useMemo(() => layout.rooms.flatMap(room => museumRoomSkylights(room).map(skylight => ({
        room, x: skylight.position[0], z: skylight.position[2],
    }))), [layout])
    const live = useRef({
        // Sampled every few seconds.
        sky: null, season: null, skyAt: -Infinity,
        // Sampled four times a second.
        occurrences: {}, probeAt: -Infinity, room: null, skylight: null, skylightRoom: [],
        // Sounds.
        played: new Set(), rain: null, steps: [0, 0, 0],
        pose: {}, seeds: [0, 0, 0, 0], seedsFor: null, sheltering: false, first: true,
    })
    const [festive, setFestive] = useState(() => museumSeason().festive)

    useEffect(() => () => {
        live.current.rain?.stop()
        live.current.rain = null
        releaseGalleryRain()
    }, [])

    useFrame(({ camera, scene }, delta) => {
        const state = live.current
        const now = museumNow()
        const away = place === 'away'
        const still = motionSuppressed || reducedMotionPreferred()
        if (now - state.skyAt > 3) {
            state.skyAt = now
            state.sky = museumDaylight()
            state.season = museumSeason()
            if (state.season.festive !== festive) setFestive(state.season.festive)
        }
        const uniforms = MUSEUM_SKY_UNIFORMS
        const { sky, season } = state

        // Which happenings are under way, where the visitor is, and which
        // skylight is theirs. Strings are hashed here, so not every frame.
        if (now - state.probeAt > 0.25) {
            state.probeAt = now
            for (const happening of HAPPENINGS) {
                state.occurrences[happening.id] = museumHappeningAt('gallery', happening, now)
            }
            state.room = place === 'gallery' ? museumGalleryRoomAt(layout.rooms, camera.position.x, camera.position.z) : null
            let best = null
            let bestDistance = Infinity
            for (const skylight of skylights) {
                const distance = Math.hypot(skylight.room.centerX - camera.position.x, skylight.room.centerZ - camera.position.z)
                if (distance < bestDistance) {
                    bestDistance = distance
                    best = skylight.room
                }
            }
            state.skylightRoom = best ? skylights.filter(skylight => skylight.room === best) : []
        }
        const elapsedOf = id => elapsedIn(state.occurrences[id], now)

        // Weather.
        const rainElapsed = elapsedOf('gallery-rain')
        const shower = rainElapsed >= 0 ? museumRainAmount(rainElapsed / GALLERY_HAPPENINGS.rain.seconds) : 0
        const flurry = season.snow ? shower : 0
        const rain = season.snow ? 0 : shower
        const gustElapsed = elapsedOf('gallery-gust')
        const gust = gustElapsed >= 0 && !still ? museumGustAmount(gustElapsed) : 0
        const flickerElapsed = elapsedOf('gallery-flicker')
        const flicker = flickerElapsed >= 0 && !still ? museumFlickerLevel(flickerElapsed) : 1

        // Targets allocate a little, so they follow the four-a-second probe.
        if (state.nextAt !== state.probeAt) {
            state.nextAt = state.probeAt
            state.next = museumGalleryLightTargets(sky, { overcast: shower * 0.85, festive: season.festive })
        }
        const next = state.next
        // Ease toward the targets (first frame: jump there).
        const rate = state.first ? 1 : 1 - Math.exp(-Math.min(delta, 0.1) / EASE_SECONDS)
        state.first = false
        const skyState = MUSEUM_SKY_STATE
        skyState.ambient = ease(skyState.ambient, next.ambient, rate)
        skyState.hemisphere = ease(skyState.hemisphere, next.hemisphere, rate)
        skyState.directional = ease(skyState.directional, next.directional, rate)
        skyState.lampsSteady = ease(skyState.lampsSteady ?? next.lamps, next.lamps, rate)
        // Bright fittings saturate: the dips go deeper than linear so a stutter reads.
        skyState.lamps = skyState.lampsSteady * flicker ** 2.5
        skyState.flicker = flicker
        easeColor(skyState.ambientTint, next.ambientTint, rate)
        easeColor(skyState.hemisphereTint, next.hemisphereTint, rate)
        easeColor(skyState.directionalTint, next.directionalTint, rate)
        easeVector(uniforms.skyTop.value, sky.top, rate)
        easeVector(uniforms.skyHorizon.value, sky.horizon, rate)
        easeVector(uniforms.skySun.value, sky.sun, rate)
        easeVector(uniforms.skyShaftColor.value, next.shaftColor, rate)
        uniforms.skyShaftStrength.value = ease(uniforms.skyShaftStrength.value, next.shaftStrength, rate) * (0.4 + 0.6 * flicker)
        uniforms.skyMotes.value = ease(uniforms.skyMotes.value, next.motes, rate)
        uniforms.lampGain.value = skyState.lampsSteady * flicker * flicker
        uniforms.lampWarmth.value = ease(uniforms.lampWarmth.value, next.lampWarmth, rate)
        const light = uniforms.skyLight.value
        light.set(
            ease(light.x, sky.strength, rate),
            ease(light.y, next.night, rate),
            ease(light.z, shower * 0.9, rate),
            ease(light.w, sky.lamps, rate),
        )
        const weather = uniforms.skyWeather.value
        weather.set(
            rain,
            ease(weather.y, season.snow ? 0.75 + 0.25 * flurry : 0, rate),
            season.snow ? 0.3 + 0.7 * flurry : 0,
            gust,
        )
        uniforms.skySeason.value.set(season.leaves ? 1 : 0, season.blossom ? 1 : 0, season.festive ? 1 : 0, flicker)

        // A rattle of the glass in its frame (never under reduced motion).
        if (gust > 0.05) {
            const t = now * 1000 % 100000 / 1000
            const amount = gust * 0.0035 * (0.6 + 0.4 * Math.sin(t * 2.3))
            skyState.shake.set(Math.sin(t * 41) * amount, Math.sin(t * 29 + 1) * amount * 0.6, Math.sin(t * 47 + 2) * amount)
        } else {
            skyState.shake.set(0, 0, 0)
        }

        // Room lights come up a little while the visitor is in a side room.
        const presenceRate = 1 - Math.exp(-Math.min(delta, 0.1) / 0.9)
        for (const room of layout.rooms) {
            const current = skyState.presence.get(room.id) ?? 0
            skyState.presence.set(room.id, ease(current, state.room === room ? 1 : 0, presenceRate))
        }

        // The pigeon: daytime only, on the visitor's nearest skylit room.
        const pigeonElapsed = elapsedOf('gallery-pigeon')
        const pigeonOccurrence = state.occurrences['gallery-pigeon']
        const pigeonSkylight = pigeonOccurrence && state.skylightRoom.length
            ? state.skylightRoom[Math.floor(pigeonOccurrence.roll * state.skylightRoom.length) % state.skylightRoom.length]
            : null
        const daytime = sky.strength > 0.12
        if (pigeonOccurrence && state.seedsFor !== pigeonOccurrence.start) {
            state.seedsFor = pigeonOccurrence.start
            for (let salt = 0; salt < 4; salt += 1) state.seeds[salt] = museumHappeningRandom(pigeonOccurrence, salt)
            // Pigeons shelter from the rain: a visit that any shower overlaps never happens.
            state.sheltering = museumPigeonSheltering(pigeonOccurrence.start,
                seconds => museumHappeningAt('gallery', GALLERY_HAPPENINGS.rain, seconds))
        }
        state.pigeonVisible = pigeonElapsed >= 0 && pigeonSkylight && daytime && place === 'gallery' && !state.sheltering
        if (state.pigeonVisible) {
            const pose = museumPigeonPose(pigeonElapsed, state.seeds, state.pose)
            uniforms.skyPigeon.value.set(pigeonSkylight.x + pose.x, pigeonSkylight.z + pose.z, pose.heading, pose.visible)
            uniforms.skyPigeonPose.value.set(pose.peck, pose.wings, pose.lift, still ? 0 : pose.beat)
        } else {
            uniforms.skyPigeon.value.w = 0
        }

        // A shooting star, when it is dark enough to see one.
        const starElapsed = elapsedOf('gallery-shooting-star')
        const starOccurrence = state.occurrences['gallery-shooting-star']
        const starSkylight = state.skylightRoom[0]
        const meteor = uniforms.skyMeteor.value
        if (starElapsed >= 0 && starSkylight && next.night > 0.4) {
            meteor.set(starSkylight.x, starSkylight.z, museumMeteorProgress(starElapsed),
                museumHappeningRandom(starOccurrence, 'angle') * Math.PI * 2)
        } else {
            meteor.z = -1
        }

        // A cloud's shadow drifting across the beams, by day and in fair weather.
        const cloudElapsed = elapsedOf('gallery-cloud')
        const shade = uniforms.skyShade.value
        if (cloudElapsed >= 0 && sky.strength > 0.3 && shower < 0.05) {
            const cloudOccurrence = state.occurrences['gallery-cloud']
            const { position, depth } = museumCloudShadow(cloudElapsed / GALLERY_HAPPENINGS.cloud.seconds)
            const angle = cloudOccurrence.roll * Math.PI * 2
            shade.set(Math.cos(angle), Math.sin(angle), position, depth)
        } else {
            shade.w = 0
        }
        skyState.cloud = shade.w
        // The floor and wall pool follows the beam (and the cloud's shadow).
        const pool = uniforms.skylightPool.value
        const cloudDim = 1 - 0.45 * shade.w
        pool.set(ease(pool.x, next.pool[0] * cloudDim, rate * 2), ease(pool.y, next.pool[1] * cloudDim, rate * 2), ease(pool.z, next.pool[2] * cloudDim, rate * 2))

        // Reflections follow the light too (a uniform, no recompiles): the
        // room's sheen is the strongest cue of day or lamplit night. Whoever
        // sets the environment (the dressing) owns its base value; a photo
        // room gets that base back untouched.
        if (scene.environmentIntensity !== state.environmentWritten) state.environmentBase = scene.environmentIntensity
        state.environmentScale = away ? 1 : ease(state.environmentScale ?? next.environment, next.environment, rate)
        scene.environmentIntensity = state.environmentBase * state.environmentScale
        state.environmentWritten = scene.environmentIntensity

        // Sound: nothing plays in a photo room.
        if (away) {
            if (state.rain) {
                state.rain.stop()
                state.rain = null
                releaseGalleryRain()
            }
            return
        }
        for (const [id, at, sound] of CUES) {
            const occurrence = state.occurrences[id]
            if (!occurrence) continue
            const elapsed = now - occurrence.start
            if (elapsed < at || elapsed - at > 0.5) continue
            const key = `${id}|${occurrence.start}|${at}`
            if (state.played.has(key)) continue
            state.played.add(key)
            if (state.played.size > 64) state.played.clear()
            if (id === 'gallery-pigeon' && !state.pigeonVisible) continue
            playCue(sound, occurrence, { camera, place, still, daytime, pigeonSkylight, nearest: state.skylightRoom[0], room: state.room })
        }
        // The shower: one quiet loop above the visitor; the skylight patter
        // comes up in a skylit room.
        if (shower > 0.001 && !state.rain) {
            state.rain = createMuseumEmitter('gallery-rain', [camera.position.x, camera.position.y + 1, camera.position.z], 10)
        }
        if (state.rain) {
            const position = state.rain.position
            position[0] = camera.position.x
            position[1] = camera.position.y + 1
            position[2] = camera.position.z
            state.rain.update()
            const underGlass = state.room && state.skylightRoom[0]?.room === state.room ? 1 : 0
            setGalleryRainMix(rain * (place === 'wing' ? 0.6 : 1), underGlass)
            if (shower <= 0.001) {
                state.rain.stop()
                state.rain = null
                releaseGalleryRain()
            }
        }
    })

    return festive && place === 'gallery' ? <MuseumFestiveGarland /> : null
}

function elapsedIn(occurrence, now) {
    if (!occurrence) return -1
    const elapsed = now - occurrence.start
    return elapsed <= occurrence.end - occurrence.start ? elapsed : -1
}

const cueAt = new THREE.Vector3()

function playCue(sound, occurrence, { camera, place, still, daytime, pigeonSkylight, nearest, room }) {
    const random = salt => museumHappeningRandom(occurrence, salt)
    if (sound === 'gallery-buzz') {
        if (still) return
        // From the nearest light fitting overhead.
        playMuseumSound(sound, { at: [camera.position.x, room ? MUSEUM_DIMENSIONS.roomFixtureY : 7.6, camera.position.z], volume: 0.8, reach: 12, wet: 0.35 })
        return
    }
    if (sound === 'gallery-gust') {
        if (still || place !== 'gallery' || !nearest) return
        playMuseumSound(sound, { at: [nearest.x, MUSEUM_SKYLIGHT.paneY, nearest.z], volume: 0.9, reach: 26, wet: 0.4 })
        return
    }
    if (sound === 'gallery-flutter' || sound === 'gallery-coo') {
        if (!pigeonSkylight || !daytime || place !== 'gallery') return
        playMuseumSound(sound, { at: [pigeonSkylight.x, MUSEUM_SKYLIGHT.paneY + 0.1, pigeonSkylight.z], volume: 0.9, reach: 14, wet: 0.3 })
        return
    }
    // Footsteps and a door, somewhere unseen: behind a wall, well down the hall.
    const along = (random('along') < 0.5 ? -1 : 1) * (11 + random('far') * 7)
    const across = (random('side') < 0.5 ? -1 : 1) * (MUSEUM_DIMENSIONS.hallHalfWidth + 2.5)
    cueAt.set(camera.position.x + across, 1.2, camera.position.z + along)
    if (place === 'gallery') cueAt.x = across
    if (sound === 'gallery-door') cueAt.z += Math.sign(along) * 4
    playMuseumSound(sound, { at: [cueAt.x, cueAt.y, cueAt.z], volume: sound === 'gallery-door' ? 0.75 : 0.9, reach: 34, wet: 0.75 })
}

// Late December: strings of small warm lights swagged along the lobby walls
// under the cornice, gently twinkling. One additive point draw.
const GARLAND = Object.freeze({ top: 5.78, sag: 0.36, spacing: 0.085, swags: 4, inset: 0.1 })

function garlandPositions() {
    const wallX = MUSEUM_DIMENSIONS.hallHalfWidth - MUSEUM_DIMENSIONS.hallWallThickness / 2 - GARLAND.inset
    const front = MUSEUM_DIMENSIONS.lobbyFrontZ - 0.7
    const back = MUSEUM_DIMENSIONS.firstBayZ + MUSEUM_DIMENSIONS.baySpacing / 2 + 0.75
    const length = (front - back) / GARLAND.swags
    const points = []
    for (const side of [-1, 1]) {
        for (let swag = 0; swag < GARLAND.swags; swag += 1) {
            const count = Math.round(length / GARLAND.spacing)
            for (let index = 0; index < count; index += 1) {
                const s = index / count
                points.push(side * wallX, GARLAND.top - GARLAND.sag * Math.sin(Math.PI * s), front - (swag + s) * length)
            }
            // A short drop of lights where two swags meet.
            for (let index = 1; index <= 4; index += 1) {
                points.push(side * wallX, GARLAND.top - index * 0.09, front - swag * length)
            }
        }
    }
    return new Float32Array(points)
}

// Built directly so it shares the ambient clock and the lamps' gain.
const GARLAND_MATERIAL = new THREE.ShaderMaterial({
    uniforms: {
        museumAmbientTime: MUSEUM_AMBIENT_UNIFORMS.museumAmbientTime,
        lampGain: MUSEUM_SKY_UNIFORMS.lampGain,
    },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
    uniform float museumAmbientTime;
    uniform float lampGain;
    varying float vGlow;
    varying float vTone;
    void main() {
        vec4 view = viewMatrix * modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        float seed = fract(sin(dot(position, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        vTone = seed;
        float twinkle = 0.7 + 0.3 * sin(museumAmbientTime * (0.6 + seed * 0.9) + seed * 40.0);
        float distance = -view.z;
        vGlow = twinkle * lampGain * (1.0 - smoothstep(18.0, 40.0, distance));
        gl_PointSize = clamp(44.0 / max(1.0, distance), 2.5, 10.0);
    }
`,
    fragmentShader: `
    varying float vGlow;
    varying float vTone;
    void main() {
        float radius = length(gl_PointCoord - 0.5) * 2.0;
        float core = 1.0 - smoothstep(0.0, 0.32, radius);
        float halo = exp(-radius * radius * 5.0) * (1.0 - smoothstep(0.7, 1.0, radius));
        vec3 warm = mix(vec3(1.0, 0.78, 0.46), vec3(1.0, 0.6, 0.3), step(0.62, vTone));
        gl_FragColor = vec4(warm, (core * 0.9 + halo * 0.35) * vGlow);
    }
`,
})

function MuseumFestiveGarland() {
    const geometry = useMemo(() => {
        const next = new THREE.BufferGeometry()
        next.setAttribute('position', new THREE.BufferAttribute(garlandPositions(), 3))
        next.computeBoundingSphere()
        return next
    }, [])
    useEffect(() => () => geometry.dispose(), [geometry])
    return (
        <points geometry={geometry} material={GARLAND_MATERIAL} renderOrder={6} />
    )
}

