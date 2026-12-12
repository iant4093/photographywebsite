import { createElement, startTransition, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { mediaDisplayUrl, mediaPreviewCandidates, mediaThumbnailUrl } from '../../../utils/mediaUrls'
import { museumPhotoTheme } from '../../../utils/museumPhotoRooms'
import { museumPhotoRoomDecals } from '../../../utils/museumDecals'
import { MuseumDecalSet } from '../MuseumDecals'
import { MUSEUM_PHOTO_THEME_COMPONENTS, museumPhotoRoomWarmup } from './museumPhotoThemeLoader'
import { ExitPortal, setKitRenderer, useLiveFrames } from './kit'
import { MuseumFlashBursts } from '../MuseumGalleryProps'

const MAX_EDGE = 2048
const MAX_EDGE_TOUCH = 1280

// The photograph at screen size, plus its average colour for the room's
// light spill. A blurred placeholder shows until it arrives.
function usePhoto(image, maxEdge, loadImage, uploadTexture, requestFrames, drawPlaceholder) {
    const { gl } = useThree()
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
            for (const url of new Set([preview, mediaDisplayUrl(image), mediaThumbnailUrl(image)])) {
                if (!url) continue
                try {
                    const decoded = await loadImage(url, true, 0, controller.signal)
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
                    // Average colour from a 4x4 reduction.
                    const probe = document.createElement('canvas')
                    probe.width = probe.height = 4
                    const probeContext = probe.getContext('2d', { willReadFrequently: true })
                    probeContext.drawImage(source, 0, 0, 4, 4)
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
                } catch {
                    if (controller.signal.aborted) return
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
function museumPhotoPointSlots(spotlightSlots) {
    return spotlightSlots >= 2 ? 4 : 2
}

function ThemeLights({ theme, spotlightSlots }) {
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
        <directionalLight color={light.sun} intensity={light.sunIntensity} position={light.sunPosition} castShadow={false} />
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

const TEXTURE_UPLOADS_PER_FRAME = 3
const PROGRAMS_PER_SLICE = 3

// Compile a room's shaders a handful of draws at a time, a frame apart. All at
// once, a themed room's twenty-odd new programs keep the GPU process busy
// for a quarter of a second, and the passage's frames wait on it. Each slice
// compiles stand-in objects that share the real ones' geometry and material,
// lit by the room (three keys programs by material, object kind and lights).
// Programs link in parallel (KHR_parallel_shader_compile): a slice starts
// the next couple and moves on rather than waiting for each to finish, so the
// room is ready within the passage on a slow machine too; the caller then
// waits for them all.
async function compileInSlices(gl, room, camera, view) {
    const seen = new Set()
    const proxies = []
    // What the arrival view shows goes first: if the passage ends before the
    // rest is ready, only the unseen part is left, and it is not drawn yet.
    room.updateMatrixWorld(true)
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4()
        .multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse))
    const later = []
    room.traverse(object => {
        if (!(object.isMesh || object.isPoints || object.isLine || object.isSprite) || object.isSkinnedMesh || object.isBatchedMesh) return
        for (const material of [object.material].flat()) {
            if (!material) continue
            const key = `${material.uuid}:${object.type}:${object.geometry?.uuid}:${Boolean(object.instanceColor)}`
            if (seen.has(key)) continue
            seen.add(key)
            let proxy = null
            if (object.isInstancedMesh) {
                proxy = new THREE.InstancedMesh(object.geometry, material, 1)
                proxy.instanceColor = object.instanceColor
            } else if (object.isMesh) proxy = new THREE.Mesh(object.geometry, material)
            else if (object.isPoints) proxy = new THREE.Points(object.geometry, material)
            else if (object.isLineSegments) proxy = new THREE.LineSegments(object.geometry, material)
            else if (object.isLine) proxy = new THREE.Line(object.geometry, material)
            else if (object.isSprite) proxy = new THREE.Sprite(material)
            if (proxy) (!object.frustumCulled || frustum.intersectsObject(object) ? proxies : later).push(proxy)
        }
    })
    proxies.push(...later)
    // One stand-in at a time (already-compiled ones cost nothing), and a
    // frame's pause after every couple of new programs.
    const slice = new THREE.Scene()
    let compiledAt = gl.info.programs?.length ?? 0
    for (const proxy of proxies) {
        slice.add(proxy)
        gl.compile(slice, camera, room)
        slice.remove(proxy)
        const programs = gl.info.programs?.length ?? 0
        if (programs - compiledAt >= PROGRAMS_PER_SLICE) {
            compiledAt = programs
            await new Promise(resolve => requestAnimationFrame(resolve))
        }
    }
}
const WARM_LAYER = 20
const WARM_SLICES = 6

// Every texture a room's materials use (maps and shader uniforms), except
// render targets, which already live on the GPU.
function roomTextures(root) {
    const found = new Set()
    const add = value => { if (value?.isTexture && !value.isRenderTargetTexture && value.image) found.add(value) }
    root.traverse(object => {
        for (const material of [object.material].flat()) {
            if (!material) continue
            for (const value of Object.values(material)) add(value)
            for (const uniform of Object.values(material.uniforms ?? {})) add(uniform?.value)
        }
    })
    return [...found]
}

function Ready({ onReady }) {
    useLayoutEffect(() => { onReady() }, [onReady])
    return null
}

export default function MuseumPhotoRoom({ world, visible, spotlightSlots, touchMode, loadImage, uploadTexture, requestFrames, drawPlaceholder }) {
    const theme = museumPhotoTheme(world.theme)
    const quality = touchMode ? 'low' : 'high'
    const photo = usePhoto(world.image, touchMode ? MAX_EDGE_TOUCH : MAX_EDGE, loadImage, uploadTexture, requestFrames, drawPlaceholder)
    const { gl, scene, camera } = useThree()
    // Theme materials draw their relief maps with this renderer as they build.
    useMemo(() => setKitRenderer(gl), [gl])
    const room = useRef(null)
    // The screen's light in the photo's hue at full strength (the average colour is dim).
    const decals = useMemo(() => {
        const tint = photo.tint.clone()
        tint.multiplyScalar(1 / Math.max(0.05, tint.r, tint.g, tint.b))
        return museumPhotoRoomDecals(world, theme, tint)
    }, [world, theme, photo.tint])
    useLiveFrames(visible, requestFrames)
    // The room is drawn and compiled as its own scene: same environment and fog
    // as the page's, so it shares their shader variants.
    useLayoutEffect(() => {
        if (!room.current) return
        room.current.environment = scene.environment
        room.current.environmentIntensity = scene.environmentIntensity
        room.current.fog = scene.fog
    }, [scene])
    const [built, setBuilt] = useState(false)
    useEffect(() => {
        startTransition(() => setBuilt(true))
        requestFrames(2)
    }, [requestFrames])
    const warmed = useRef(false)
    const warmView = useRef(null)
    const uploads = useRef([])
    // Counted as warming from mount until its first view is prepared.
    const warming = useRef(false)
    const release = useCallback(() => {
        if (!warming.current) return
        warming.current = false
        museumPhotoRoomWarmup.pending -= 1
    }, [])
    useLayoutEffect(() => {
        warming.current = true
        museumPhotoRoomWarmup.pending += 1
        return release
    }, [release])
    const warm = useCallback(() => {
        if (warmed.current || !room.current) return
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
        const target = room.current
        // A task later, so the theme's mount and the compile are separate tasks.
        window.setTimeout(() => {
            // Painted textures rasterise off the main thread; as each one
            // has, it joins the uploads, a few per frame, while the shaders
            // compile alongside.
            for (const texture of roomTextures(target)) {
                void Promise.resolve(texture.userData.ready).then(() => {
                    uploads.current.push(texture)
                    requestFrames(2)
                })
            }
            void compileInSlices(gl, target, arrival, view).then(() => gl.compileAsync(target, arrival)).then(() => {
                warmView.current = arrival
                requestFrames(2)
            }).catch(release)
        }, 0)
        requestFrames(2)
    }, [camera, gl, release, requestFrames, world.spawn])
    // Before the visitor arrives, upload the room's textures a few at a time,
    // then draw it into a single pixel, both ways round, a slice of its
    // objects per frame (lights in every slice, so the programs match): the
    // GPU prepares each draw's pipeline on first use, and a whole themed room
    // at once would be one long frame of the passage.
    const slices = useRef(null)
    useFrame(() => {
        if (!room.current) return
        if (visible) {
            warmView.current = null
            slices.current = null
            uploads.current.length = 0
            release()
            return
        }
        if (uploads.current.length) {
            for (const texture of uploads.current.splice(0, TEXTURE_UPLOADS_PER_FRAME)) gl.initTexture(texture)
            requestFrames(2)
            return
        }
        const arrival = warmView.current
        if (!arrival) return
        if (!slices.current) {
            const drawables = []
            room.current.traverse(object => {
                if (object.isLight) for (let slice = 0; slice < WARM_SLICES; slice += 1) object.layers.enable(WARM_LAYER + slice)
                else if (object.isMesh || object.isPoints || object.isSprite || object.isLine) drawables.push(object)
            })
            drawables.forEach((object, index) => object.layers.enable(WARM_LAYER + index % WARM_SLICES))
            slices.current = { next: 0 }
        }
        const slice = slices.current.next
        const scissor = gl.getScissor(new THREE.Vector4())
        const scissorTest = gl.getScissorTest()
        try {
            gl.setScissorTest(true)
            gl.setScissor(0, 0, 1, 1)
            arrival.layers.set(WARM_LAYER + slice)
            for (const yaw of [0, Math.PI]) {
                arrival.rotation.y = yaw
                arrival.updateMatrixWorld()
                gl.render(room.current, arrival)
            }
        } finally {
            gl.setScissor(scissor)
            gl.setScissorTest(scissorTest)
        }
        slices.current.next += 1
        if (slices.current.next < WARM_SLICES) {
            requestFrames(2)
            return
        }
        room.current.traverse(object => {
            for (let index = 0; index < WARM_SLICES; index += 1) object.layers.disable(WARM_LAYER + index)
        })
        warmView.current = null
        slices.current = null
        release()
    })
    return <scene ref={room}>
        <ThemeLights theme={theme} spotlightSlots={spotlightSlots} />
        <MuseumDecalSet {...decals} />
        <ExitPortal portal={world.portals[0]} label={`Back to ${world.album.title ?? 'the album'}`.slice(0, 34)} />
        <MuseumFlashBursts active={visible} />
        {/* The theme is built in a transition, so React can spread a big
            room's construction over several frames of the passage. */}
        {built && <Suspense fallback={null}>
            {MUSEUM_PHOTO_THEME_COMPONENTS[world.theme] && createElement(MUSEUM_PHOTO_THEME_COMPONENTS[world.theme],
                { world, theme, photo, quality, visible, requestFrames })}
            <Ready onReady={warm} />
        </Suspense>}
    </scene>
}
