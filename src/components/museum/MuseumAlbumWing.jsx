import { ALBUM_PHOTO_KEY, joinsOneFlat, PRINT_RIPPLE_KEY } from './museumOneFlat'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { ALBUM_FRAME_BORDER, RETURN_PRINT_ASPECT, ALBUM_ARCH_DEPTH, ALBUM_DOOR_HALF_WIDTH, ALBUM_HANG_HEIGHT, albumBayAt, albumBayDye, albumPrintWidth } from '../../utils/museumAlbumWing'
import { mediaDisplayUrl, mediaPreviewCandidates, mediaThumbnailUrl } from '../../utils/mediaUrls'
import { museumOriginalWorthwhile } from '../../utils/museumPictures'

import { albumFrameGeometry, albumPhotoPlaque } from '../../utils/museumAlbumFrame'
import { museumFrameStyle } from '../../utils/museumFrameStyles'
import { applyPaintingRipple } from '../../utils/museumPaintingRipple'
import { createMuseumDecodeQueue } from '../../utils/museumDecodeQueue'
import { letGoOfPixels } from '../../utils/museumPixels'
import { InstancedPlants, InstancedRoomBenches, InstancedWallSconces, MuseumDisplayBatch, MuseumBayGarlands, MuseumCentreRugs } from './MuseumDressing'
import { MuseumExhibitProps, MuseumPlantRustle } from './MuseumGalleryProps'
import MuseumChandeliers from './MuseumChandeliers'
import { MuseumDecalSet } from './MuseumDecals'
import { museumCeilingFor } from './museumCeilingPainting'
import { MuseumLunette } from './MuseumHallWindow'
import { MuseumWingWallDressing } from './MuseumWallDressing'
import { museumAlbumWingDecals } from '../../utils/museumDecals'
import { ArchitectureBatch, MuseumCeilingPaintings, MuseumFrieze } from './MuseumAtmosphere'
import { ALBUM_CROWN, ALBUM_RAIL_DROP, museumAlbumCoffers } from '../../utils/museumMoldings'
import { MuseumAlbumWingMoldings } from './MuseumMoldings'
import { museumFinish } from '../../utils/museumGalleryFinish'
import { createMuseumWingSight } from '../../utils/museumWingSight'
import MuseumSeen from './MuseumSeen'
import { shareRoomPrograms } from './photoRooms/sharePrograms'

// Gilt frames with their patina, dark wood plaque blocks and a plaster
// archivolt (museumGalleryFinish: shader detail, no textures).
// (`leaf`: no finish, in the same shader as those with one.)
const LEAF = new THREE.Color('#fff1d6').multiplyScalar(1.25)
const WING_FINISH = { leaf: museumFinish('none'), gilt: museumFinish('brass'), wood: museumFinish('wood'), plaster: museumFinish('plaster') }

// What every print and arch of an album wears is one material: whatever wears the
// same as the thing before it is drawn without setting all of it up again.
function useWingMaterials() {
    const materials = useMemo(() => ({
        // Leaf laid smooth: brushed like a fitting, it looked like bare pine from close up.
        frame: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.6, color: LEAF, ...WING_FINISH.leaf }),
        plate: new THREE.MeshStandardMaterial({ color: '#2b2018', roughness: 0.55, metalness: 0.25, ...WING_FINISH.wood }),
        arch: new THREE.MeshStandardMaterial({ color: '#c9bda8', roughness: 0.86, ...WING_FINISH.plaster }),
    }), [])
    useEffect(() => () => Object.values(materials).forEach(material => material.dispose()), [materials])
    return materials
}

const hallView = '/assets/museum/gallery-return.webp'
// Prints decode one at a time, a frame apart (museumDecodeQueue): the arrival
// bay's first, then the closer look at the print in front of the visitor.
const printDecodes = createMuseumDecodeQueue()

function usePrintTexture(image, maxEdge, detail, loadImage, uploadTexture, requestFrames, priority = false) {
    const gl = useThree(state => state.gl)
    const [print, setPrint] = useState(null)
    useEffect(() => {
        const controller = new AbortController()
        let texture
        let bitmap
        const release = () => {
            texture?.dispose()
            bitmap?.close()
            texture = bitmap = null
        }
        const load = async () => {
            const previews = mediaPreviewCandidates(image)
            const preview = previews.find(item => item.width === maxEdge)?.url
            const sources = detail ? [preview, mediaDisplayUrl(image)]
                : [preview, mediaThumbnailUrl(image), mediaDisplayUrl(image)]
            let failure = null
            for (const url of new Set(sources)) {
                if (!url || (url === mediaDisplayUrl(image) && url !== mediaThumbnailUrl(image) && !museumOriginalWorthwhile(failure))) continue
                try {
                    // A preview of the frame's width is used as it is (its long edge may
                    // be longer); anything else is decoded no bigger than the frame needs.
                    const decoded = await printDecodes(() => loadImage(url, detail || priority, url === preview ? 0 : maxEdge, controller.signal, true),
                        { priority: detail ? 2 : priority ? 1 : 0, signal: controller.signal })
                    bitmap = typeof ImageBitmap !== 'undefined' && decoded instanceof ImageBitmap ? decoded : null
                    if (controller.signal.aborted) {
                        release()
                        return
                    }
                    const aspect = decoded.width / decoded.height
                    const ratio = Math.min(1, maxEdge / Math.max(decoded.width, decoded.height))
                    let source = decoded
                    if (ratio < 1 && (url !== preview || ratio < 0.62)) {
                        source = document.createElement('canvas')
                        source.width = Math.max(1, Math.round(decoded.width * ratio))
                        source.height = Math.max(1, Math.round(decoded.height * ratio))
                        const context = source.getContext('2d')
                        // Bitmap sources are already flipped for WebGL. A canvas
                        // texture gets flipped during upload, so restore it here.
                        if (bitmap) context.setTransform(1, 0, 0, -1, 0, source.height)
                        context.drawImage(decoded, 0, 0, source.width, source.height)
                        bitmap?.close()
                        bitmap = null
                    }
                    texture = new THREE.Texture(source)
                    texture.colorSpace = THREE.SRGBColorSpace
                    texture.anisotropy = 4
                    texture.needsUpdate = true
                    await uploadTexture(gl, texture, maxEdge, detail || priority, controller.signal)
                    if (controller.signal.aborted) return
                    letGoOfPixels(texture)
                    bitmap = null
                    setPrint({ texture, aspect })
                    requestFrames(2)
                    return
                } catch (error) {
                    if (controller.signal.aborted) return
                    failure = error
                    release()
                }
            }
            setPrint({ failed: true })
            requestFrames(2)
        }
        load()
        return () => { controller.abort(); release() }
    }, [image, loadImage, uploadTexture, gl, maxEdge, requestFrames, detail, priority])
    return print
}

function usePrintPlaceholder(image, drawPlaceholder, ready) {
    const texture = useMemo(() => {
        if (ready) return null
        const canvas = document.createElement('canvas')
        canvas.width = 32
        canvas.height = 24
        drawPlaceholder(canvas.getContext('2d'), { id: image?.id, album: { coverBlurhash: image?.blurhash } },
            0, 0, canvas.width, canvas.height, 0)
        const map = new THREE.CanvasTexture(canvas)
        map.colorSpace = THREE.SRGBColorSpace
        return map
    }, [image, drawPlaceholder, ready])
    useEffect(() => () => texture?.dispose(), [texture])
    return texture
}

// `ripple`: the print (or return portal) whose jump ripples this surface.
function PrintSurface({ texture, width, height, ripple }) {
    const prepare = useCallback(shader => {
        if (ripple) applyPaintingRipple(shader, ripple, width / height)
    }, [ripple, width, height])
    return <mesh ref={joinsOneFlat} position={[0, 0, 0.052]}>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial map={texture} toneMapped={false} onBeforeCompile={prepare}
            customProgramCacheKey={ripple ? PRINT_RIPPLE_KEY : ALBUM_PHOTO_KEY} />
    </mesh>
}

function InspectedPrint({ image, inspectionWidth, loadImage, uploadTexture, requestFrames, base, width, height, ripple }) {
    const detail = usePrintTexture(image, inspectionWidth, true, loadImage, uploadTexture, requestFrames)
    return <PrintSurface texture={detail?.texture || base.texture} width={width} height={height} ripple={ripple} />
}

// The strip inside a frame's picture light, found by the pale tint its builder
// gives it, is redrawn unlit: the lamp over every print is on.
const LAMP_STRIP_MATERIAL = new THREE.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false })
const lampStrips = new WeakMap()
function lampStripGeometry(frame) {
    if (lampStrips.has(frame)) return lampStrips.get(frame)
    const { position, color } = frame.attributes
    const strip = []
    for (let index = 0; index < position.count; index += 3) {
        if (color.getX(index) > 0.99 && color.getZ(index) > 0.35 && color.getZ(index) < 0.45) {
            for (let corner = 0; corner < 3; corner += 1) strip.push(position.getX(index + corner), position.getY(index + corner) - 0.0015, position.getZ(index + corner) + 0.0015)
        }
    }
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(strip, 3))
    lampStrips.set(frame, geometry)
    return geometry
}

// `ripple`: the print object itself (or the return portal), so stepping into it ripples the picture.
function FramedPrint({ position, rotationY, image, loadImage, uploadTexture, requestFrames, Label, inspectionWidth, portal, worn,
    drawPlaceholder, arrivalPrint = false, ripple = portal, frameStyle = 0 }) {
    const base = usePrintTexture(image, 960, false, loadImage, uploadTexture, requestFrames, arrivalPrint)
    const placeholder = usePrintPlaceholder(image, drawPlaceholder, Boolean(base?.texture))
    const aspect = portal ? RETURN_PRINT_ASPECT : (image?.width / image?.height) || base?.aspect || 1.5
    const width = albumPrintWidth(aspect)
    const height = width / aspect
    // Shared per print size (cached in museumAlbumFrame); never disposed here.
    const geometry = useMemo(() => albumFrameGeometry(width, height, frameStyle), [width, height, frameStyle])
    const plaque = portal ? 'Return to gallery' : albumPhotoPlaque(image)
    // The settings plate is sized to its print: a narrow portrait frame gets a
    // narrower plate (same proportions, so the lettering is not squashed), and
    // it hangs a steady 10 cm under the frame so it never crowds the wainscot.
    const plateWidth = portal ? 1.75 : Math.min(1.64, (width + ALBUM_FRAME_BORDER) * 0.72)
    const plateHeight = portal ? 0.36 : plateWidth * (0.29 / 1.64)
    const plateY = portal ? -height / 2 - 0.45 : -height / 2 - ALBUM_FRAME_BORDER / 2 - 0.1 - plateHeight / 2
    return <group position={position} rotation={[0, rotationY, 0]}>
        <mesh geometry={geometry} material={worn.frame} />
        <mesh geometry={lampStripGeometry(geometry)} material={LAMP_STRIP_MATERIAL} />
        {inspectionWidth && base?.texture
            ? <InspectedPrint image={image} inspectionWidth={inspectionWidth} base={base}
                loadImage={loadImage} uploadTexture={uploadTexture} requestFrames={requestFrames} width={width} height={height} ripple={ripple} />
            : <PrintSurface texture={base?.texture || placeholder} width={width} height={height} ripple={ripple} />}
        {plaque && <>
            {/* A mounting block back to the wall, so the plate is not a label in mid-air. */}
            <mesh position={[0, plateY, -0.0085]} material={worn.plate}>
                <boxGeometry args={[plateWidth + 0.05, plateHeight + 0.05, 0.093]} />
            </mesh>
            <Label title={plaque} position={[0, plateY, 0.042]} size={[plateWidth, plateHeight]} photoPlaque={!portal} />
        </>}
    </group>
}

// Bake each picture light's pool into the plaster. Even a long album then
// needs only the scene lights, independent of the number of framed prints.
function SalonWall({ bay, side, wing, materials, Wallpaper, dye }) {
    const x = side * bay.width / 2
    const geometry = useMemo(() => {
        const height = wing.height
        const surface = new THREE.PlaneGeometry(bay.length, height, Math.ceil(bay.length * 3), 18)
        const positions = surface.attributes.position
        const colors = new Float32Array(positions.count * 3)
        const centers = bay.prints.filter(print => print.position[0] * side > 0)
            .map(print => print.position[2])
        for (let i = 0; i < positions.count; i++) {
            const z = (bay.front + bay.back) / 2 + side * positions.getX(i)
            const y = positions.getY(i) + height / 2
            const pool = centers.reduce((sum, center) => sum + Math.exp(
                -((z - center) ** 2) / 1.35 - ((y - ALBUM_HANG_HEIGHT - 0.46) ** 2) / 1.45
            ), 0)
            const daylight = Math.sin(Math.PI * y / height)
            const base = 0.52 + 0.24 * daylight
            colors.set([base + pool * 0.83, base + pool * 0.62, base + pool * 0.39], i * 3)
        }
        surface.setAttribute('color', new THREE.BufferAttribute(colors, 3))
        return surface
    }, [bay, side, wing.height])
    useEffect(() => () => geometry.dispose(), [geometry])
    return <mesh geometry={geometry} position={[x, wing.height / 2, (bay.front + bay.back) / 2]}
        rotation={[0, -side * Math.PI / 2, 0]}>
        <Wallpaper materials={materials} width={bay.length} height={wing.height} centerZ={(bay.front + bay.back) / 2}
            reverseU={side < 0} vertexColors dye={dye} />
    </mesh>
}

// Both extrusions use the exact same sampled outer curve. The U-shaped
// surround owns the whole reveal, including the jambs down to the floor.
function archOutline(radius) {
    const points = [new THREE.Vector2(-radius, 0)]
    for (let segment = 0; segment <= 48; segment++) {
        const angle = Math.PI * (1 - segment / 48)
        points.push(new THREE.Vector2(radius * Math.cos(angle), 2.95 + radius * Math.sin(angle)))
    }
    points.push(new THREE.Vector2(radius, 0))
    return points
}

// Every arch has the same surround, so triangulate it once for all albums.
const ARCH_SURROUND_GEOMETRY = new THREE.ExtrudeGeometry(
    new THREE.Shape([...archOutline(ALBUM_DOOR_HALF_WIDTH + 0.17), ...archOutline(ALBUM_DOOR_HALF_WIDTH).reverse()]),
    { depth: ALBUM_ARCH_DEPTH, bevelEnabled: false },
)

function ArchWall({ width, height, z, materials, Wallpaper, dyes, worn }) {
    const wall = useMemo(() => {
        const half = width / 2
        return new THREE.Shape([new THREE.Vector2(-half, 0), ...archOutline(ALBUM_DOOR_HALF_WIDTH + 0.17),
            new THREE.Vector2(half, 0), new THREE.Vector2(half, height), new THREE.Vector2(-half, height)])
    }, [width, height])
    return <group position={[0, 0, z]}>
        {/* Each face is papered for the room it looks into. */}
        {dyes.map((dye, face) => <mesh key={face} position={[0, 0, face ? 0 : -0.12]}>
            <extrudeGeometry args={[wall, { depth: 0.12, bevelEnabled: false }]} />
            <Wallpaper materials={materials} width={width} height={height} shapeUv dye={dye} />
        </mesh>)}
        <mesh position={[0, 0, -ALBUM_ARCH_DEPTH / 2]} geometry={ARCH_SURROUND_GEOMETRY} material={worn.arch} />
    </group>
}

function EndWall({ width, height, z, rotationY, materials, Wallpaper, dye }) {
    return <group position={[0, 0, z]} rotation={[0, rotationY, 0]}>
        <mesh position={[0, height / 2, 0]}>
            <planeGeometry args={[width, height]} />
            <Wallpaper materials={materials} width={width} height={height} dye={dye} />
        </mesh>
        <MuseumLunette y={height - ALBUM_CROWN.height - 0.1} />
    </group>
}

const Salon = memo(function Salon({ wing, bay, index, sight, hang, focus, inspectionWidth, materials, Wallpaper, Floor, worn, ...printProps }) {
    const { width: w, length: d } = bay
    const z = (bay.front + bay.back) / 2
    const h = wing.height
    const previous = wing.bays[index - 1]
    const last = index === wing.bays.length - 1
    const next = !last
    const dye = albumBayDye(index, wing.bays.length)
    // Skirting, wainscot, crown and arch joinery are wing-level moulding
    // batches (MuseumAlbumWingMoldings): one draw each for every built bay.
    const ceiling = useMemo(() => [
        { position: [0, h + 0.1, z], size: [w, 0.2, d], color: '#8c8172' },
    ], [h, z, w, d])
    const paintings = useMemo(() => museumAlbumCoffers(bay, h, index > 0, last).fields
        .map(({ position: [x, y, fieldZ], size: [width, thickness, depth] }) => ({ x, y: y - thickness / 2 - 0.004, z: fieldZ, width: width - 0.12, depth: depth - 0.12 })), [bay, h, index, last])
    // A painted frieze over the picture rail, along both walls and over the arches.
    const friezes = useMemo(() => {
        const [low, high] = [h - ALBUM_CROWN.height - ALBUM_RAIL_DROP + 0.045, h - ALBUM_CROWN.height - 0.02]
        const band = (position, facing, length) => ({ position, facing, length, height: high - low })
        const y = (low + high) / 2
        return [...[-1, 1].map(side => band([side * (w / 2 - 0.014), y, z], -side * Math.PI / 2, d - 0.3)),
            ...(previous ? [band([0, y, bay.front - 0.134], Math.PI, w - 0.06)] : []), ...(next ? [band([0, y, bay.back + 0.134], 0, w - 0.06)] : [])]
    }, [bay.back, bay.front, d, h, next, previous, w, z])
    // Mirrored in the boards: the chandelier, and the lamps over the prints.
    const lamps = useMemo(() => ({ axis: 'z', rows: [
        { at: 0, y: h - 1.36, size: 0.95, gain: 0.9, along: [z] },
        ...[-1, 1].map(side => ({ at: side * (w / 2 - 0.4), y: ALBUM_HANG_HEIGHT + 1.15, size: 0.42, gain: 0.6,
            along: bay.prints.filter(print => print.position[0] * side > 0).map(print => print.position[2]) })),
    ] }), [bay, h, w, z])
    // From another room only what shows through the arches is drawn: the
    // ceiling, either wall with what hangs on it and stands along it, or the
    // floor and the next arch alone.
    const rooms = useMemo(() => [index], [index])
    const box = (left, right, under) => [left, right, under, bay.front, bay.back]
    const alongWalls = (deep, under) => [box(-w / 2 - 0.2, deep - w / 2, under), box(w / 2 - deep, w / 2 + 0.2, under)]
    return <group>
        <MuseumSeen sight={sight} bays={rooms}>
            <mesh position={[0, 0, z]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[w, d]} />
                <Floor materials={materials} color="#96816e" width={w} depth={d} centerX={0} centerZ={z} lamps={lamps} />
            </mesh>
            {last && <EndWall width={w} height={h} z={bay.back} rotationY={0} Wallpaper={Wallpaper} materials={materials} dye={dye} />}
        </MuseumSeen>
        <MuseumSeen sight={sight} bays={previous ? [index - 1, index] : rooms}>
            {previous ? <ArchWall width={Math.max(w, previous.width)} height={h} z={bay.front} materials={materials} Wallpaper={Wallpaper} dyes={[dye, albumBayDye(index - 1, wing.bays.length)]} worn={worn} />
                : <EndWall width={w} height={h} z={bay.front} rotationY={Math.PI} Wallpaper={Wallpaper} materials={materials} dye={dye} />}
        </MuseumSeen>
        <MuseumSeen sight={sight} bays={rooms} boxes={[box(-w / 2, w / 2, h - 1.1)]}>
            <ArchitectureBatch items={ceiling} roughness={0.8} />
            <MuseumCeilingPaintings fields={paintings} theme={museumCeilingFor(dye)} />
            <MuseumFrieze friezes={friezes} theme={museumCeilingFor(dye)} />
        </MuseumSeen>
        <MuseumSeen sight={sight} bays={rooms} boxes={alongWalls(0.5, h - 2.4)}>
            <MuseumBayGarlands bay={bay} height={h - ALBUM_CROWN.height - ALBUM_RAIL_DROP} />
        </MuseumSeen>
        <MuseumSeen sight={sight} bays={rooms} boxes={alongWalls(2.3, 0)}>
            {bay.displays?.length > 0 && <MuseumDisplayBatch displays={bay.displays} materials={materials} />}
        </MuseumSeen>
        {[-1, 1].map(side => <MuseumSeen key={side} sight={sight} bays={rooms} boxes={[alongWalls(0.4, 0)[side < 0 ? 0 : 1]]}>
            <SalonWall bay={bay} side={side} wing={wing} materials={materials} Wallpaper={Wallpaper} dye={dye} />
            {hang && bay.prints.filter(print => print.position[0] * side > 0).map(print => <FramedPrint key={print.index} {...print} {...printProps} worn={worn} ripple={print} arrivalPrint={index === 1}
                inspectionWidth={focus === print.index ? inspectionWidth : 0} />)}
        </MuseumSeen>)}
    </group>
})

// Bays built per frame after the first commit. A long album otherwise built
// every visible bay's walls, arches and floor in one commit, which landed in
// the middle of the portal flight (or a walk past its painting).
const BAYS_PER_FRAME = 2

const showWhatIsSeen = (sight, shut) => { sight.shut = shut }

export default function MuseumAlbumWing({ wing, visible, preparingArrival, inspectionWidth, ...props }) {
    const camera = useThree(state => state.camera)
    const [activeBay, setActiveBay] = useState(0)
    const [built, setBuilt] = useState(BAYS_PER_FRAME + 1)
    const [focus, setFocus] = useState(null)
    const probe = useRef({ time: -1, candidate: null, since: 0 })
    const sight = useMemo(() => createMuseumWingSight(wing), [wing])
    const shown = useRef(0)
    const direction = useMemo(() => new THREE.Vector3(), [])
    const offset = useMemo(() => new THREE.Vector3(), [])
    const bay = wing.bays[Math.min(activeBay, wing.bays.length - 1)]
    const first = albumBayAt(wing.bays, bay.front + camera.far)
    const last = albumBayAt(wing.bays, bay.back - camera.far)
    useFrame(({ clock }) => {
        if (built <= last) {
            setBuilt(count => count + BAYS_PER_FRAME)
            props.requestFrames(2)
        }
        // Everything is drawn a few times on arriving, seen or not, so that nothing
        // has to go to the card in the middle of a walk; then only what shows.
        shown.current = visible && built > last ? shown.current + 1 : 0
        showWhatIsSeen(sight, shown.current > 6)
        if (!visible) {
            // A previous visit may have ended at the far portal. Hang the
            // arrival bay again while the next departure morph is still running.
            if (preparingArrival && activeBay !== 0) setActiveBay(0)
            if (preparingArrival && focus !== null) setFocus(null)
            return
        }
        const index = albumBayAt(wing.bays, camera.position.z)
        if (index !== activeBay) setActiveBay(index)
        const now = clock.elapsedTime
        const state = probe.current
        if (now - state.time < 0.16) return
        state.time = now
        camera.getWorldDirection(direction)
        let candidate = null
        let bestFacing = 0.68
        let retain = false
        for (const print of wing.bays[index].prints) {
            offset.set(...print.position).sub(camera.position)
            const distance = offset.length()
            const facing = direction.dot(offset.normalize())
            if (print.index === focus && distance <= 14 && facing > 0.25) retain = true
            if (distance < 12 && facing > bestFacing) {
                bestFacing = facing
                candidate = print.index
            }
        }
        if (state.candidate !== candidate) {
            state.candidate = candidate
            state.since = now
        }
        if (candidate !== null && now - state.since >= 0.16) {
            if (focus !== candidate) setFocus(candidate)
        } else if (!retain && focus !== null) setFocus(null)
    })
    // The same frame as the album's painting out in the gallery.
    const frameStyle = museumFrameStyle(wing.album.albumId)
    const worn = useWingMaterials()
    const rooms = useMemo(() => wing.bays.slice(first, last + 1), [wing, first, last])
    const exhibits = useMemo(() => wing.bays.flatMap(room => room.displays ?? []), [wing])
    const plants = useMemo(() => rooms.flatMap(room => room.plants), [rooms])
    const builtRooms = useMemo(() => rooms.filter((_, i) => first + i < built), [rooms, first, built])
    const fixtures = useMemo(() => rooms.map(room => [0, (room.front + room.back) / 2]), [rooms])
    const decals = useMemo(() => museumAlbumWingDecals(wing, builtRooms), [wing, builtRooms])
    // Bays built after the first ones were got ready must wear the same shaders,
    // or each adds a few of its own, built as the visitor walks by.
    const group = useRef(null)
    useLayoutEffect(() => { if (group.current) shareRoomPrograms(group.current) })
    return <group ref={group} name="museum-album-wing">
        <MuseumChandeliers positions={fixtures} ceilingY={wing.height} materials={props.materials} sight={sight} />
        <InstancedRoomBenches rooms={rooms} materials={props.materials} sight={sight} />
        <InstancedPlants plants={plants} materials={props.materials} sight={sight} />
        <MuseumCentreRugs bays={rooms} wing={wing} materials={props.materials} sight={sight} />
        <MuseumAlbumWingMoldings wing={wing} bays={builtRooms} sight={sight} />
        <MuseumDecalSet {...decals} />
        <MuseumWingWallDressing wing={wing} bays={builtRooms} Sconces={InstancedWallSconces} sight={sight} />
        {rooms.map((bay, i) => first + i < built && <Salon key={first + i} index={first + i}
            bay={bay} wing={wing} sight={sight} focus={first + i === activeBay ? focus : null} inspectionWidth={inspectionWidth}
            hang={Math.abs(first + i - activeBay) <= 2} frameStyle={frameStyle} worn={worn} {...props} />)}
        {wing.portals.map((portal, i) => (i === 0 ? first === 0 : last === wing.bays.length - 1)
            && <FramedPrint key={portal.id} {...portal} image={hallView} portal={portal} arrivalPrint={i === 0} frameStyle={frameStyle} worn={worn} {...props} />)}
        <MuseumExhibitProps displays={exhibits} scope={wing} active={visible} />
        <MuseumPlantRustle plants={plants} active={visible} />
    </group>
}
