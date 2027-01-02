import { createElement, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { mediaDisplayUrl, mediaPreviewCandidates, mediaThumbnailUrl } from '../../../utils/mediaUrls'
import { museumPhotoTheme } from '../../../utils/museumPhotoRooms'
import { museumOriginalWorthwhile } from '../../../utils/museumPictures'
import { museumPhotoRoomDecals } from '../../../utils/museumDecals'
import { museumPhotoPointSlots } from '../museumOneShader'
import { ORDINARY_LIGHT, photoLight } from './themes/roomPhotoLight'
import { MuseumDecalSet } from '../MuseumDecals'
import { MUSEUM_PHOTO_THEME_COMPONENTS, museumPhotoRoomWarmup } from './museumPhotoThemeLoader'
import { shareRoomPrograms } from './sharePrograms'
import { evenShapes } from './themes/shaderFamily'
import { finishAside } from './themes/roomPrebuild'
import { createRoomShadows, createRoomSun } from './roomShadows'
import { createGraphicsPace } from './graphicsPace'
import MuseumStage from '../MuseumStage'
import { createRoomWarmer } from './roomWarmer'
import { ExitPortal, setKitRenderer, useLiveFrames } from './kit'
import { MuseumFlashBursts } from '../MuseumGalleryProps'
import { MUSEUM_ROOM_BUILT } from '../MuseumRoomWarmup'
import { compileInSlices, museumSceneTextures } from '../museumCompileSlices'

const MAX_EDGE = 2048
const MAX_EDGE_TOUCH = 1280

// The photograph at screen size, plus its average colour for the room's
// light spill. A blurred placeholder shows until it arrives.
function usePhoto(image, maxEdge, loadImage, uploadTexture, requestFrames, drawPlaceholder) {
    const gl = useThree(state => state.gl)
    const [photo, setPhoto] = useState(null)
    const placeholder = useMemo(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 32
        canvas.height = 24
        drawPlaceholder?.(canvas.getContext('2d'), { id: image?.id, album: { coverBlurhash: image?.blurhash } }, 0, 0, 32, 24, 0)
        const texture = new THREE.CanvasTexture(canvas)
        texture.colorSpace = THREE.SRGBColorSpace
        return { texture, tint: new THREE.Color('#8a8078'), placeholder: true }
    }, [image, drawPlaceholder])
    useEffect(() => () => placeholder.texture.dispose(), [placeholder])
    useEffect(() => {
        const controller = new AbortController()
        let texture = null
        const load = async () => {
            const preview = mediaPreviewCandidates(image).filter(item => item.width >= maxEdge * 0.6).sort((a, b) => a.width - b.width)[0]?.url
            let failure = null
            for (const url of new Set([preview, mediaDisplayUrl(image), mediaThumbnailUrl(image)])) {
                if (!url || (url === mediaDisplayUrl(image) && url !== mediaThumbnailUrl(image) && !museumOriginalWorthwhile(failure))) continue
                try {
                    // Decoded at the size it is shown, off the main thread where the browser can.
                    const decoded = await loadImage(url, true, maxEdge, controller.signal, true)
                    if (controller.signal.aborted) return
                    const bitmap = typeof ImageBitmap !== 'undefined' && decoded instanceof ImageBitmap
                    const ratio = Math.min(1, maxEdge / Math.max(decoded.width, decoded.height))
                    let source = decoded
                    if (ratio < 1) {
                        source = document.createElement('canvas')
                        source.width = Math.round(decoded.width * ratio)
                        source.height = Math.round(decoded.height * ratio)
                        const context = source.getContext('2d')
                        // Bitmaps arrive flipped for WebGL; a canvas is flipped on upload.
                        if (bitmap) context.setTransform(1, 0, 0, -1, 0, source.height)
                        context.drawImage(decoded, 0, 0, source.width, source.height)
                        if (bitmap) decoded.close?.()
                    }
                    // Average colour from a 4x4 reduction, decoded that small (reading
                    // back a full-size picture stalled the passage for a frame).
                    const tiny = await loadImage(url, false, 4, controller.signal, true).catch(() => source)
                    if (controller.signal.aborted) {
                        if (tiny !== source) tiny.close?.()
                        source.close?.()
                        return
                    }
                    const probe = document.createElement('canvas')
                    probe.width = probe.height = 4
                    const probeContext = probe.getContext('2d', { willReadFrequently: true })
                    probeContext.drawImage(tiny, 0, 0, 4, 4)
                    if (tiny !== source) tiny.close?.()
                    const pixels = probeContext.getImageData(0, 0, 4, 4).data
                    const sum = [0, 0, 0]
                    for (let index = 0; index < pixels.length; index += 4) for (let channel = 0; channel < 3; channel += 1) sum[channel] += pixels[index + channel]
                    const tint = new THREE.Color().setRGB(sum[0] / 4080, sum[1] / 4080, sum[2] / 4080, THREE.SRGBColorSpace)
                    texture = new THREE.Texture(source)
                    texture.colorSpace = THREE.SRGBColorSpace
                    texture.anisotropy = 8
                    texture.generateMipmaps = true
                    texture.minFilter = THREE.LinearMipmapLinearFilter
                    texture.needsUpdate = true
                    await uploadTexture(gl, texture, maxEdge, true, controller.signal)
                    if (controller.signal.aborted) return
                    setPhoto({ texture, tint, aspect: source.width / source.height })
                    requestFrames(3)
                    return
                } catch (error) {
                    if (controller.signal.aborted) return
                    failure = error
                }
            }
        }
        load()
        return () => {
            controller.abort()
            texture?.dispose()
        }
    }, [image, maxEdge, loadImage, uploadTexture, gl, requestFrames])
    return photo ?? placeholder
}

// The room's light: ambient, hemisphere, directional and `spotlightSlots`
// spots as in the gallery, plus a fixed number of point lights for its
// practical sources (lamps, fire, lava, neon, screens) so walls, props and
// floors fall off smoothly from each one. A fixed count per device keeps one
// shader variant per material across every theme; unused slots stay dark.
// Their programs compile a few per frame during the passage
// (compileInSlices), so the extra variants cost no hitch on arrival.

function ThemeLights({ theme, sun, spotlightSlots }) {
    const { light, spots, points = [] } = theme
    const targets = useRef([])
    const lights = useRef([])
    useLayoutEffect(() => {
        lights.current.forEach((spot, index) => {
            const target = targets.current[index]
            if (!spot || !target) return
            spot.target = target
            target.updateMatrixWorld()
        })
    }, [theme])
    return <>
        <ambientLight color={light.ambient} intensity={light.ambientIntensity} />
        <hemisphereLight args={[light.sky, light.ground, light.hemiIntensity]} />
        <primitive object={sun} />
        {Array.from({ length: spotlightSlots }, (_, index) => {
            const spot = spots[index] ?? spots[0]
            return <group key={index}>
                <object3D ref={element => { targets.current[index] = element }} position={spot.target} />
                <spotLight ref={element => { lights.current[index] = element }} position={spot.position} color={spot.color}
                    intensity={spots[index] ? spot.intensity : 0} angle={spot.angle} penumbra={1} distance={spot.distance} decay={2}
                    castShadow={false} />
            </group>
        })}
        {/* Points are listed most important first; phones light the first two. */}
        {Array.from({ length: museumPhotoPointSlots(spotlightSlots) }, (_, index) => {
            const point = points[index]
            return <pointLight key={`point-${index}`} position={point?.position ?? [0, -50, 0]} color={point?.color ?? '#000000'}
                intensity={point ? point.intensity : 0} distance={point?.distance ?? 1} decay={2} castShadow={false} />
        })}
    </>
}

// Raises a scene's reflections; returns how to put them back.
function strengthenReflections(scene, factor) {
    const before = scene.environmentIntensity
    scene.environmentIntensity = before * factor
    return () => { scene.environmentIntensity = before }
}

// How the last of a room is got ready (roomWarmer): in the passage every frame is
// seen, and a new shader holds one up for a tenth of a second; while it rests before
// the photograph (museumPassagePace), or only holds for the room, sooner is better.
const FLYING = { line: 1, light: true }
const WAITING = { line: 2, hurried: true }
// (While they wait: so long at a time, and looked after between frames as well. The
// graphics side does one thing after the other, and stood idle till the next frame.)
const WAITING_MS = 12
const LOOK_MS = 4
// The way out's own light. (One list for good: a fresh one at every render had its shader built again each time.)
const PORTAL_COLORS = ['#2a3f66', '#b98a4e']

function Ready({ onReady }) {
    useLayoutEffect(() => { onReady() }, [onReady])
    return null
}

export default function MuseumPhotoRoom({ world, visible, spotlightSlots, touchMode, loadImage, uploadTexture, requestFrames, drawPlaceholder }) {
    const theme = museumPhotoTheme(world.theme)
    const quality = touchMode ? 'low' : 'high'
    const photo = usePhoto(world.image, touchMode ? MAX_EDGE_TOUCH : MAX_EDGE, loadImage, uploadTexture, requestFrames, drawPlaceholder)
    const gl = useThree(state => state.gl)
    const scene = useThree(state => state.scene)
    const camera = useThree(state => state.camera)
    // Theme materials draw their relief maps with this renderer as they build.
    useMemo(() => setKitRenderer(gl), [gl])
    const room = useRef(null)
    // The screen's light on the floor, in the photo's hue: as strong as the
    // theme sets it for an ordinary photo, less for a dark one, a little more for a bright one.
    const decals = useMemo(() => {
        const tint = photo.tint.clone()
        tint.multiplyScalar(Math.min(1.35, photoLight(photo.tint) / ORDINARY_LIGHT) / Math.max(0.0001, tint.r, tint.g, tint.b))
        return museumPhotoRoomDecals(world, theme, tint)
    }, [world, theme, photo.tint])
    useLiveFrames(visible, requestFrames)
    // Its sun casts real shadows (roomShadows); phones keep the contact decals only.
    const { sun, shadows, shadowData } = useMemo(() => {
        const cast = !touchMode && theme.light.shadows !== false
        const light = createRoomSun(theme, cast)
        const run = cast ? createRoomShadows(light) : null
        return { sun: light, shadows: run, shadowData: { prepareShadows: run?.prepare ?? null, warmShadows: run?.warm ?? null, gallery: scene } }
    }, [theme, touchMode, scene])
    useFrame((_, delta) => {
        if (!room.current || !shadows) return
        if (visible) shadows.update(gl, room.current, delta)
        else shadows.hide()
    })
    // The room is drawn and compiled as its own scene: same environment and fog
    // as the page's, so it shares their shader variants.
    useLayoutEffect(() => {
        if (!room.current) return
        room.current.environment = scene.environment
        room.current.environmentIntensity = scene.environmentIntensity
        room.current.fog = scene.fog
        shareRoomPrograms(room.current, 'room')
    }, [scene])
    // Shown, the room is drawn as part of the page's scene, whose one
    // reflection map is all its metal and glass have to mirror: as strong as
    // the room's own light suits while a visitor is inside.
    useLayoutEffect(() => {
        return visible ? strengthenReflections(scene, theme.light.reflections ?? 1) : undefined
    }, [scene, theme, visible])
    useLayoutEffect(() => { if (room.current) evenShapes(room.current) }, [photo])
    const warmed = useRef(false)
    const warmer = useRef(null)
    // How many of its pictures are still being painted.
    const painting = useRef(0)
    // The passage moves the camera every frame until it rests, or is only holding
    // for the room: once the camera stands still, somebody is waiting.
    const flight = useRef({ at: new THREE.Vector3(Infinity, 0, 0), waiting: false })
    // Counted as warming from mount until its first view is prepared.
    const warming = useRef(false)
    const release = useCallback(() => {
        if (!warming.current) return
        warming.current = false
        museumPhotoRoomWarmup.pending -= 1
        museumPhotoRoomWarmup.ready.add(world)
    }, [world])
    useLayoutEffect(() => {
        warming.current = true
        museumPhotoRoomWarmup.pending += 1
        return release
    }, [release])
    const warm = useCallback(() => {
        // Shown again (the room was kept, hidden, after a visit): already prepared.
        if (warmed.current) {
            release()
            return
        }
        warmed.current = true
        const arrival = camera.clone()
        arrival.position.set(...world.spawn)
        arrival.rotation.set(0, 0, 0)
        // The view the passage ends on, to compile what it shows first.
        const view = arrival.clone()
        view.updateMatrixWorld()
        // Wide, to take in most of the room.
        arrival.fov = 110
        arrival.updateProjectionMatrix()
        // A task later, so the theme's mount and the compile are separate tasks
        // (and the room's own ref, attached after its children's effects, is set).
        window.setTimeout(() => {
            const target = room.current
            if (!target) {
                release()
                return
            }
            // Whatever MuseumRoomWarmup did not get to while the visitor
            // looked at the print. Drawn as each shader links, while the rest
            // are still at it.
            let linked = false
            // A shader's first draw asks the graphics side for its uniforms, and the
            // page stands still until that is through with what else it was given: so
            // asking for more shaders waits for the one being made, but not the other
            // way round (that would let nobody get started until all were asked for).
            // While the picture rests nobody sees that: then all are asked for at once.
            const [pace, links] = [createGraphicsPace(gl), createGraphicsPace(gl)]
            const hurried = () => flight.current.waiting || museumPhotoRoomWarmup.resting
            const run = createRoomWarmer(gl, target, arrival, { shadows: how => (shadows ? shadows.warm(gl, target, how) : true), linked: () => linked, pace })
            warmer.current = run
            if (hurried()) shadows?.prepare(gl, target)
            // Painted textures rasterise off the main thread; each goes up once it has.
            for (const texture of museumSceneTextures(target)) {
                painting.current += 1
                void Promise.resolve(texture.userData.ready).then(() => run.picture(texture), () => {}).then(() => {
                    painting.current -= 1
                    requestFrames(2)
                })
            }
            void compileInSlices(gl, target, arrival, view, { programsPerSlice: 2, hurried, pace: { mark: links.mark, behind: () => !hurried() && (run.making() || links.behind(1)) } }).then(() => {
                // (All asked for: each is waited for as it comes to be drawn.)
                linked = true
                requestFrames(2)
            }).catch(release)
        }, 0)
        requestFrames(2)
    }, [camera, gl, release, requestFrames, shadows, world.spawn])
    const looks = useRef(0)
    const leave = useCallback(() => {
        window.clearInterval(looks.current)
        looks.current = 0
        warmer.current?.cancel()
        warmer.current = null
    }, [])
    useEffect(() => leave, [leave])
    const getOn = useCallback(() => {
        const run = warmer.current
        if (!run) return
        // What was left for when nothing moves (roomPrebuild), one a time.
        const more = flight.current.waiting && finishAside(world.theme)
        // (Not while the last are still being made: they would hold up the first step in.)
        if (!(flight.current.waiting ? run.steps(WAITING, WAITING_MS) : run.step(FLYING)) || more || painting.current || !run.through()) return
        leave()
        release()
    }, [leave, release, world.theme])
    useFrame(() => {
        if (!warmer.current || !room.current) return
        if (visible) {
            leave()
            release()
            return
        }
        requestFrames(2)
        const { at } = flight.current
        flight.current.waiting ||= museumPhotoRoomWarmup.resting || at.equals(camera.position)
        at.copy(camera.position)
        if (flight.current.waiting) looks.current ||= window.setInterval(getOn, LOOK_MS)
        getOn()
    })
    return <MuseumStage ref={room} userData={shadowData}>
        <ThemeLights theme={theme} sun={sun} spotlightSlots={spotlightSlots} />
        <MuseumDecalSet {...decals} />
        <ExitPortal portal={world.portals[0]} colors={PORTAL_COLORS} label={`Back to ${world.album.title ?? 'the album'}`} />
        <MuseumFlashBursts active={visible} />
        {/* The room always mounts inside a hidden <Activity> (MuseumScene), so
            React builds the theme at idle priority, a slice at a time, before
            it is shown: while the visitor looks at the print, or in the
            passage. */}
        <Suspense fallback={null}>
            {MUSEUM_PHOTO_THEME_COMPONENTS[world.theme] && createElement(MUSEUM_PHOTO_THEME_COMPONENTS[world.theme],
                { world, theme, photo, quality, visible, requestFrames })}
            <Ready onReady={warm} />
            {/* In place as soon as the theme is built, shown or not (MuseumRoomWarmup looks for it). */}
            <group name={MUSEUM_ROOM_BUILT} />
        </Suspense>
    </MuseumStage>
}
